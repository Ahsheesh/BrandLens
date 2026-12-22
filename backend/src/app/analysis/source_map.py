"""Source Map — which web pages AI answers cite, and which of them leave the brand out.

Pure: no I/O, no LLM calls. The input is a *source check*: a brand's scored questions asked with
web search on, and what the cited pages say. It is a different measurement from a tracking run
(search off), so nothing here enters the Visibility Index. Definitions: docs/METRICS_v2.md §11.

**Influence** of a page = the share of a question's answers that cite it, averaged over questions,
so a question that happened to get more answers does not count more. The 95% range is the Wilson
score interval with n = the number of *questions*, not answers: answers to one question resemble
each other, and a per-question share can't vary more than a yes/no result with the same mean, so
the range errs on the wide side. It also stays honest at the ends, where a bootstrap would claim
certainty (a page cited for 5 of 5 questions gets 57% to 100%).

Few questions give wide, overlapping ranges, so every page also carries the best and worst place
its range allows; the list order alone is not evidence that one page matters more than the next.
"""

from __future__ import annotations

import math
import re
from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Literal

from app.analysis.stats import Z95, r6
from app.analysis.types import EntityAlias, SourcePage

METHOD_VERSION = "sources-v1"

PageStatus = Literal["names_you", "gap", "seen_once", "rival_page", "names_nobody", "partly_read", "unread"]
_MIN_NAME = 4  # a shorter squashed alias ("vp") turns up inside unrelated addresses


@dataclass(frozen=True)
class CitedAnswer:
    observation_id: str
    question: str
    cited: frozenset[str]  # page ids


@dataclass(frozen=True)
class PageFacts:
    """What we know about one cited page. `complete` is False when only its start was read."""

    page_id: str
    url: str
    read: bool
    complete: bool = True
    names_brand: bool = False
    competitor_ids: tuple[str, ...] = ()


def share_interval(share: float, n: int) -> tuple[float, float]:
    """95% Wilson score interval for a mean share over `n` questions."""
    if n <= 0:
        return 0.0, 1.0
    z2 = Z95 * Z95
    centre = share + z2 / (2 * n)
    half = Z95 * math.sqrt(max(0.0, share * (1 - share) / n + z2 / (4 * n * n)))
    scale = 1 + z2 / n
    return max(0.0, (centre - half) / scale), min(1.0, (centre + half) / scale)


def _squash(text: str) -> str:
    return re.sub(r"[^a-z0-9]", "", text.casefold())


def is_rival_page(url: str, competitor_ids: Sequence[str], alias_table: Sequence[EntityAlias]) -> bool:
    """Whether the page belongs to, or is only about, one rival: its site name carries the rival's
    name (jumboking.example), or its path does and no other tracked rival is on it (a directory's
    profile page). Asking such a page to add the brand makes no sense."""
    host, _, path = re.sub(r"^[a-z]+://", "", url.casefold()).partition("/")
    host, path = _squash(host), _squash(path)
    for entry in alias_table:
        if entry.entity_kind != "competitor":
            continue
        names = [n for n in map(_squash, entry.aliases) if len(n) >= _MIN_NAME]
        if any(n in host for n in names):
            return True
        if tuple(competitor_ids) == (entry.entity_id,) and any(n in path for n in names):
            return True
    return False


def _status(page: PageFacts, rival_page: bool, is_gap: bool) -> PageStatus:
    if not page.read:
        return "unread"
    if page.names_brand:
        return "names_you"
    if not page.complete:
        return "partly_read"
    if not page.competitor_ids:
        return "names_nobody"
    if rival_page:
        return "rival_page"
    return "gap" if is_gap else "seen_once"


def build_source_map(
    answers: Sequence[CitedAnswer], pages: Mapping[str, PageFacts], alias_table: Sequence[EntityAlias], min_questions: int
) -> tuple[list[dict], list[SourcePage]]:
    """(ranked page rows for display, the same pages for `gap_detector.source_gaps`)."""
    by_question: dict[str, list[CitedAnswer]] = defaultdict(list)
    for answer in answers:
        by_question[answer.question].append(answer)
    n_questions = len(by_question)

    rows: list[dict] = []
    for page_id in sorted({p for a in answers for p in a.cited}):
        page = pages[page_id]
        shares = [sum(page_id in a.cited for a in group) / len(group) for group in by_question.values()]
        influence = math.fsum(shares) / n_questions
        low, high = share_interval(influence, n_questions)
        questions = sorted(q for q, group in by_question.items() if any(page_id in a.cited for a in group))
        cited_by = tuple(sorted(a.observation_id for a in answers if page_id in a.cited))
        rows.append({
            "page_id": page_id,
            "influence": r6(influence),
            "ci95": [r6(low), r6(high)],
            "questions_cited": len(questions),
            "question_count": n_questions,
            "observation_ids": list(cited_by),
            "names_brand": page.names_brand,
            "competitor_ids": list(page.competitor_ids),
        })
    rows.sort(key=lambda r: (-r["influence"], -len(r["observation_ids"]), r["page_id"]))

    source_pages = []
    for row in rows:
        row["best_place"] = 1 + sum(other["ci95"][0] > row["ci95"][1] for other in rows)
        row["worst_place"] = len(rows) - sum(other["ci95"][1] < row["ci95"][0] for other in rows)
        page = pages[row["page_id"]]
        rival_page = is_rival_page(page.url, page.competitor_ids, alias_table)
        row["status"] = _status(page, rival_page, row["questions_cited"] >= min_questions)
        source_pages.append(SourcePage(
            page_id=page.page_id,
            url=page.url,
            observation_ids=tuple(row["observation_ids"]),
            questions_cited=row["questions_cited"],
            question_count=n_questions,
            readable=page.read and page.complete,
            names_brand=page.names_brand,
            competitor_ids=page.competitor_ids,
            rival_page=rival_page,
        ))
    return rows, source_pages
