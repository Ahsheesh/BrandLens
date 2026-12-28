"""Rival discovery — businesses the answers keep listing that the brand doesn't track.

Pure and deterministic: no I/O, no LLM calls (same requirement as Scorer, CLAUDE.md).

The list parser already sees every option of an answer; metrics only look at the tracked
ones. This module reads the *names* of the others:

1. Candidate names come from item leads (`list_parser`): the emphasised part when there is
   one, without numbering, brackets or a "Best overall:" label.
2. A candidate must look like a business name (`business_name`), and must be listed as one:
   its own name carries the whole category ("Shree Samarth Vada Pav"; "Misal Pav" carries
   only half of "vada pav"), or at least half the items of its list are such names or
   tracked businesses. Real answers list dishes, areas and tips in the same markdown, and a
   dish list rarely has more than one shop in it.
3. Spelling variants are merged on the name without category words. A name within one edit
   of a tracked business ("Aram" / "Aaram") is reported as a spelling, not as a rival.
4. It is suggested once enough answers *list* it that way. Being merely mentioned doesn't
   qualify a name, or a common word listed once would be found everywhere.
5. Counts use the same alias matching as MentionDetector, over the scored (unprompted)
   answers only (PRD §10.1), so the number shown is the number tracking it would give.
   Answers to a question that itself names the business don't count.
"""

from __future__ import annotations

import re
from collections import Counter, defaultdict
from collections.abc import Collection, Iterable, Mapping, Sequence
from functools import lru_cache

from app.analysis.list_parser import OptionItem, parse_option_items
from app.analysis.mention_detector import find_spans, may_name
from app.analysis.places import find_places, is_region_head
from app.analysis.stats import r6, wilson_interval
from app.analysis.types import EntityAlias

MIN_ANSWERS = 3
MIN_QUESTIONS = 2
MAX_RIVALS = 8
_MAX_WORDS = 6
_CANDIDATE = "candidate"

_EMPH = re.compile(r"\*\*(?!\s)(.+?)(?<!\s)\*\*|__(?!\s)(.+?)(?<!\s)__|(?<![*\w])\*(?!\s)([^*\n]+?)(?<!\s)\*(?![*\w])")
_NUMBERING = re.compile(r"^\s*(?:\d{1,3}[.)]|#+)\s*")
_BRACKETS = re.compile(r"\([^()]*\)|\[[^\[\]]*\]")
_WORD = re.compile(r"[^\W_]+(?:['’.&-][^\W_]+)*", re.UNICODE)
_SMALL_WORDS = frozenset("and of the da de di ka ki ke la le & n by at in for".split())
_HONORIFIC = {"shri": "shree", "sri": "shree", "shree": "shree"}

# A lead starting with one of these is a tip, a label or a section title, not a business.
_LABEL_STARTS = frozenset(
    """a an my your our if for in on at to how why what when where which who best top most more other another
    popular famous hidden pro tip tips note key quick final bonus overall summary conclusion look check ask avoid
    try visit search use consider option options alternative alternatives category step number similar local online
    offline many some several any all this that these those it they he she we you google instagram facebook youtube
    zomato swiggy justdial tripadvisor reddit quora whatsapp maps""".split()
)
# A name made only of these (after dropping category words) describes a thing, not a business.
_GENERIC = frozenset(
    """address location area neighborhood neighbourhood landmark price prices pricing cost budget range rating ratings
    review reviews timing timings hours speciality specialty signature vibe ambience ambiance atmosphere taste flavor
    flavour texture quality quantity service services staff hygiene cleanliness location convenience variety menu
    pros cons features feature description details contact phone website delivery takeaway parking payment experience
    chutney garlic bread pav bun potato vada batata butter cheese schezwan masala spicy classic regular special extra
    fried grilled paneer corn chicken veg sweet dry green red tea chai coffee snack snacks breakfast lunch dinner
    street food traditional authentic modern premium affordable cheap cheapest fastest easiest luxury value men women
    unisex floral woody citrus fresh fragrance longevity projection notes frames lenses glasses sunglasses progressive
    eye test warranty material style fit comfort design city station railway market mall outlet outlets shop shops
    store stores brand brands stall stalls company chain chains restaurant restaurants cafe near new old the and of
    outlet type tier mid high low end north south east west central
    stuffed baked steamed roasted loaded wheat whole grain multigrain quinoa oats vegan jain gluten free healthy air
    mini slider sliders burst fusion gourmet deconstructed box combo platter pizza burger sandwich roll wrap homemade
    corner house hub junction express point center centre co no lane cart carts vendor vendors seller""".split()
)

# Category words that name a kind of business rather than what it sells.
_KINDS_OF_BUSINESS = frozenset(
    "outlet shop store brand stall company chain restaurant cafe seller maker service business dealer place".split()
)


def _words(text: str) -> list[str]:
    return [w.replace("’", "'") for w in _WORD.findall(text)]


@lru_cache(maxsize=8192)
def _stem(word: str) -> str:
    w = word.casefold()
    return w[:-2] if w.endswith("'s") else w[:-1] if len(w) > 3 and w.endswith("s") and not w.endswith("ss") else w


def category_words(category: str) -> frozenset[str]:
    return frozenset(_stem(w) for w in _words(category)) - _SMALL_WORDS


def _carries_category(name: str, category: Collection[str]) -> bool:
    """Has every category word that says what is sold ("vada pav outlet" -> vada, pav)."""
    sold = set(category) - _KINDS_OF_BUSINESS or set(category)
    return bool(sold) and sold <= {_stem(w) for part in _words(name) for w in re.split(r"[-‑]", part)}


@lru_cache(maxsize=8192)
def name_core(name: str, category: frozenset[str]) -> str:
    """The distinctive part of a name: casefolded, without category words, "the" or possessives."""
    kept = [_HONORIFIC.get(w.casefold(), _stem(w)) for w in _words(name) if _stem(w) not in category]
    return " ".join(w for w in kept if w not in ("the", "and"))


def business_name(text: str, category: Collection[str] = frozenset()) -> str | None:
    """`text` cleaned up when it looks like a business name, else None."""
    name = _BRACKETS.sub(" ", text)
    name = re.sub(r"[*_`\"“”]", "", name).split(" – ")[0].split(" - ")[0]
    name = " ".join(name.split()).strip(" :,.;–—-‑")
    words = _words(name)
    if not words or len(words) > _MAX_WORDS or "?" in name or "!" in name or re.search(r"[₹$%:]", name):
        return None
    if words[0].casefold() in _LABEL_STARTS:
        return None
    # Every word that carries meaning starts with a capital or a digit (scripts without case pass).
    if any(w[0].islower() and w.casefold() not in _SMALL_WORDS for w in words):
        return None
    if not any(ch.isalpha() for ch in name):
        return None
    core = [w for w in name_core(name, category).split() if w not in _SMALL_WORDS]
    if not core or all(w in _GENERIC or _stem(w) in _GENERIC or w.isdigit() for w in core):
        return None
    places = find_places(name)
    has_category = any(_stem(w) in category for w in words)
    covered = sum(end - start for start, end, _ in places)
    letters = sum(len(w) for w in words if _stem(w) not in category)
    if places and covered >= letters and (not has_category or any(is_region_head(p) for _, _, p in places)):
        return None  # "Dadar", "Mumbai Vada Pav": a place, or a style, not one shop
    return name


def lead_names(text: str, item: OptionItem, category: Collection[str]) -> list[str]:
    """Business names in one item's lead ("Label: **Name** (Area)" -> Name)."""
    out: list[str] = []
    for start, end in item.leads:
        lead = _NUMBERING.sub("", text[start:end])
        emphasised = [next(g for g in m.groups() if g) for m in _EMPH.finditer(lead)]
        for part in emphasised or [lead]:
            part = _NUMBERING.sub("", part).strip()
            head, colon, tail = part.partition(":")
            part = tail if colon and tail.strip() else head  # "The Iconic Legend: Ashok Vada Pav"
            for piece in re.split(r"\s+/\s+", part):
                name = business_name(piece, category)
                if name and name not in out:
                    out.append(name)
    return out


def _blocks(items: Sequence[OptionItem]) -> Iterable[list[OptionItem]]:
    """Lists a reader sees as one: numbered headings of a level, and same-kind items between headings."""
    numbered: dict[str, list[OptionItem]] = defaultdict(list)
    current: dict[str, list[OptionItem]] = defaultdict(list)
    for item in items:
        if item.kind.startswith("h"):
            if item.kind.endswith("n"):
                numbered[item.kind].append(item)
            yield from current.values()
            current = defaultdict(list)
        elif not item.kind.startswith("col"):  # header cells are mostly "Price", "Area"
            current[item.kind].append(item)
    yield from current.values()
    yield from numbered.values()


def names_in_answer(text: str, alias_table: tuple[EntityAlias, ...], category: Collection[str]) -> list[str]:
    """Untracked business names one answer lists as options, in reading order."""
    tracked = [span for spans in find_spans(text, alias_table).values() for span in spans]
    out: list[str] = []
    for block in _blocks(parse_option_items(text)):
        named: list[tuple[str, bool]] = []
        shops = 0
        for item in block:
            if any(a <= s and e <= b for a, b in item.leads for s, e in tracked):
                shops += 1
                continue
            names = [(n, _carries_category(n, category)) for n in lead_names(text, item, category)]
            shops += any(in_category for _, in_category in names)
            named.extend(names)
        list_of_shops = shops * 2 >= len(block)
        out.extend(n for n, in_category in named if (list_of_shops or in_category) and n not in out)
    return out


def _within_one_edit(a: str, b: str) -> bool:
    if a == b:
        return True
    if abs(len(a) - len(b)) > 1:
        return False
    i = 0
    while i < min(len(a), len(b)) and a[i] == b[i]:
        i += 1
    if len(a) == len(b):
        return a[i + 1 :] == b[i + 1 :]
    longer, shorter = (a, b) if len(a) > len(b) else (b, a)
    return longer[i + 1 :] == shorter[i:]


def _tracked_spelling(core: str, alias_table: Iterable[EntityAlias], category: Collection[str]) -> str | None:
    """The tracked entity `core` is a spelling of, if any (one letter added, dropped or changed)."""
    for entry in alias_table:
        for alias in entry.aliases:
            other = name_core(alias, category)
            squashed, target = core.replace(" ", ""), other.replace(" ", "")
            if len(target) >= 4 and _within_one_edit(squashed, target):
                return entry.entity_id
    return None


def discover_rivals(
    observations: Sequence[Mapping],
    alias_table: tuple[EntityAlias, ...],
    category: str,
    *,
    dismissed: Collection[str] = (),
) -> dict:
    """Untracked businesses in one run's scored answers.

    Returns {"total_answers", "total_questions", "rivals": [{name, answers, questions, share,
    ci, providers, evidence_refs}], "spellings": [{name, entity_id, answers}]}. `share` is
    answers / total_answers; its 95% interval treats each *question* as one independent
    reading (answers to one question repeat each other), so it is wide for small sets.
    """
    words = category_words(category)
    scored = [o for o in observations if o.get("scored") is not False and o.get("response_text")]
    questions = {" ".join(str(o.get("query_text") or "").casefold().split()) for o in scored}

    variants: dict[str, Counter[str]] = defaultdict(Counter)
    listing: dict[str, set[int]] = defaultdict(set)
    for i, o in enumerate(scored):
        for name in names_in_answer(o["response_text"], alias_table, words):
            core = name_core(name, words)
            variants[core][name] += 1
            listing[core].add(i)

    skip = {name_core(n, words) for n in dismissed}
    rivals: list[dict] = []
    spellings: list[dict] = []
    for core, names in sorted(variants.items()):
        spelling_of = _tracked_spelling(core, alias_table, words)
        if spelling_of is not None and all(find_spans(n, alias_table) for n in names):
            continue  # already matched as the tracked business
        if spelling_of is None and (core in skip or len(listing[core]) < MIN_ANSWERS):
            continue
        name = min(names, key=lambda n: (-names[n], -len(n), n))
        rule = alias_table[0].match_rule if alias_table else ""
        table = (*alias_table, EntityAlias(_CANDIDATE, "discovered", (name,), rule))
        hits = [
            o for o in scored
            if may_name(o["response_text"], (name,))  # only skips answers that can't match
            and _CANDIDATE in find_spans(o["response_text"], table)
            and _CANDIDATE not in find_spans(str(o.get("query_text") or ""), table)
        ]
        if not hits:
            continue
        if spelling_of is not None:
            spellings.append({"name": name, "entity_id": spelling_of, "answers": len(hits)})
            continue
        asked = {" ".join(str(o.get("query_text") or "").casefold().split()) for o in hits}
        if len(hits) < MIN_ANSWERS or len(asked) < MIN_QUESTIONS:
            continue
        share = len(hits) / len(scored)
        low, high = wilson_interval(share, len(questions))
        rivals.append({
            "name": name,
            "answers": len(hits),
            "questions": len(asked),
            "share": r6(share),
            "ci": [r6(low), r6(high)],
            "providers": sorted({str(o.get("provider_id") or "") for o in hits}),
            "evidence_refs": [str(o.get("observation_id")) for o in hits],
        })
    rivals.sort(key=lambda r: (-r["answers"], -r["questions"], r["name"]))
    spellings.sort(key=lambda s: (-s["answers"], s["name"]))
    return {
        "total_answers": len(scored),
        "total_questions": len(questions),
        "rivals": rivals[:MAX_RIVALS],
        "spellings": spellings,
    }
