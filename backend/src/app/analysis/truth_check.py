"""Truth Check — what AI answers state about the brand, compared with facts the owner confirmed.

Pure and deterministic: no I/O, no LLM calls (same requirement as Scorer, CLAUDE.md). An
answer is only called wrong on a checkable statement: a place, a clock time, a rupee amount,
a weekday or a named service. Anything the rules can't settle is "unclear" and left out of
every rate, because telling an owner that a correct answer is wrong is the worst mistake
this module can make.

Whose fact is it? Answers also describe rivals, so each statement is attributed first:

- In a brand-named answer (the question names the brand and no rival) text is about the brand
  until a heading, list item, table cell or sentence names another business.
- In any other answer text is about the brand only where the brand has just been named.
- A sentence naming the brand *and* a rival is skipped.

Verdict per (answer, fact): wrong if any statement conflicts, else right if any matches, else
unclear. The headline per fact is wrong / (wrong + right): answers that don't state the fact
are not evidence either way. Its interval counts each question × AI pair as one independent
reading, because repeated samples of one question largely repeat each other.
"""

from __future__ import annotations

import re
from collections import defaultdict
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass
from typing import Literal

from app.analysis.mention_detector import find_spans
from app.analysis.places import ancestors, find_places, is_region_head, region
from app.analysis.rivals import business_name, category_words
from app.analysis.stats import r6, wilson_interval
from app.analysis.types import EntityAlias

SELF = "self"
Verdict = Literal["right", "wrong", "unclear"]
Subject = Literal["self", "other"] | None

WEEKDAYS = ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")
TIME_TOLERANCE_MIN = 15
PRICE_TOLERANCE = 0.10
MAX_EXAMPLES = 3
MAX_QUOTE = 240


@dataclass(frozen=True)
class Claim:
    """One checkable statement about the brand, with the span it was read from."""

    fact: str  # "location" | "hours" | "closed_days" | "price:<item>" | "service:<name>"
    verdict: Verdict
    said: str
    start: int
    end: int


@dataclass(frozen=True)
class _Segment:
    start: int
    end: int
    label: str  # list lead, row or column header this text belongs to ("" when none)
    subject: Subject


# ------------------------------------------------------------------ text preparation

_SAME_LENGTH = str.maketrans({
    "*": " ", "`": " ", "\u00a0": " ", "\u202f": " ", "\u2009": " ", "–": "-", "—": "-", "‑": "-", "−": "-",
    "’": "'", "‘": "'", "“": '"', "”": '"', **{chr(0x0966 + d): str(d) for d in range(10)},
})


def _plain(text: str) -> str:
    """Markdown emphasis and typographic variants flattened, one character for one, so offsets hold."""
    return text.translate(_SAME_LENGTH)


_SENTENCE_END = re.compile(r"[.!?]\s+(?=[A-Z\"'(₹])")
_ABBREVIATION = re.compile(r"(?:\b(?:rs|no|opp|nr|st|dr|mr|mrs|approx|e\.g|i\.e|a\.m|p\.m)|\b[A-Za-z])$", re.IGNORECASE)


def _sentences(text: str, start: int, end: int) -> Iterator[tuple[int, int]]:
    at = start
    for m in _SENTENCE_END.finditer(text, start, end):
        if _ABBREVIATION.search(text[at : m.start()]):
            continue
        yield at, m.start() + 1
        at = m.end()
    if at < end:
        yield at, end


_BREAK = re.compile(r"<br\s*/?>", re.IGNORECASE)
_HEADING = re.compile(r"^\s{0,3}#{1,6}\s+")
_BULLET = re.compile(r"^([ \t]*)(?:[-+•]|\d{1,3}[.)])[ \t]+|^([ \t]*)\*[ \t]+(?=\S)")
_LEAD = re.compile(r"^(?:\*\*|__)(.+?)(?:\*\*|__)|^([^:\n]{1,48}?)(?=:\s|\s[–—-]\s)")
_OTHERS_HEADING = re.compile(r"\b(?:alternativ|similar|other|others|nearby|compet|compar|versus|vs)\w*\b", re.IGNORECASE)
_FACT_LABEL = re.compile(
    r"\b(?:address|location|located|where|hours?|timings?|open|opening|closed|days?|prices?|pricing|cost|rates?|"
    r"menu|services?|delivery|area|branch|outlet)\b",
    re.IGNORECASE,
)


class _Attribution:
    """Decides which business each stretch of an answer is about."""

    def __init__(self, text: str, alias_table: tuple[EntityAlias, ...], category: str, default: Subject, own: Sequence[str]):
        self.text = text
        self.plain = _plain(text)
        self.spans = [(s, e, eid) for eid, spans in find_spans(text, alias_table).items() for s, e in spans]
        self.category = category_words(category)
        self.default = default
        self.own = [_phrase(x) for x in own]

    def named(self, start: int, end: int) -> tuple[bool, bool]:
        """(brand named, another tracked business named) inside a stretch."""
        ids = {eid for s, e, eid in self.spans if start <= s and e <= end}
        return SELF in ids, bool(ids - {SELF})

    def of(self, start: int, end: int, inherited: Subject) -> Subject:
        own, other = self.named(start, end)
        if own and other:
            return None
        return "self" if own else "other" if other else inherited

    def _lead_subject(self, start: int, end: int, inherited: Subject) -> Subject:
        """Subject of a list item or table row from the words that head it."""
        if any(self.named(start, end)):
            return self.of(start, end, inherited)
        lead = self.plain[start:end]
        if _FACT_LABEL.search(lead) or any(p.search(lead) for p in self.own):
            return inherited
        return "other" if business_name(self.text[start:end], self.category) else inherited

    def segments(self) -> Iterator[_Segment]:
        section: Subject = self.default
        items: list[tuple[int, Subject]] = []  # open list items: (indent, subject)
        table: list[tuple[int, str]] = []
        offset = 0
        for raw in [*self.text.splitlines(keepends=True), ""]:
            at, offset = offset, offset + len(raw)
            line = raw.rstrip("\r\n")
            if line.lstrip().startswith("|"):
                table.append((at, line))
                continue
            if table:
                yield from self._table(table, section)
                table = []
            if not line.strip():
                continue
            if m := _HEADING.match(line):
                items = []
                own, other = self.named(at, at + len(line))
                section = (
                    None if own and other else "self" if own else "other"
                    if other or _OTHERS_HEADING.search(line) else self.default
                )
                yield _Segment(at + m.end(), at + len(line), "", section)
                continue
            start, label, inherited = at, "", section
            if m := _BULLET.match(line):
                indent = len((m.group(1) or m.group(2) or "").expandtabs(4))
                while items and items[-1][0] >= indent:
                    items.pop()
                inherited = items[-1][1] if items else section
                start = at + m.end()
                if lead := _LEAD.match(line[m.end() :]):
                    label = _plain(lead.group(0)).strip(" :_-")
                    inherited = self._lead_subject(start, start + lead.end(), inherited)
                items.append((indent, inherited))
            elif not line[:1].isspace():
                items = []
            elif items:
                inherited = items[-1][1]
            running = inherited
            for s, e in _sentences(self.plain, start, at + len(line)):
                running = self.of(s, e, running)
                yield _Segment(s, e, label, running)

    def _table(self, rows: list[tuple[int, str]], section: Subject) -> Iterator[_Segment]:
        def cells(at: int, line: str) -> list[tuple[int, int]]:
            out, begin = [], None
            for i, ch in enumerate(line):
                if ch == "|":
                    if begin is not None:
                        out.append((at + begin, at + i))
                    begin = i + 1
            if begin is not None and line[begin:].strip():
                out.append((at + begin, at + len(line)))
            return out

        grid = [cells(at, line) for at, line in rows]
        separator = len(rows) > 1 and not rows[1][1].replace("|", "").replace(":", "").replace("-", "").strip()
        header = grid[0] if separator else []
        columns = [self.of(s, e, None) for s, e in header]
        for row in grid[2:] if separator else grid:
            if not row:
                continue
            first = self.plain[row[0][0] : row[0][1]].strip()
            by_column = any(c is not None for c in columns[1:])
            row_subject = section if by_column else self._lead_subject(*row[0], section)
            for i, (s, e) in enumerate(row[1:], start=1):
                heading = self.plain[header[i][0] : header[i][1]].strip() if i < len(header) else ""
                whole = self.of(s, e, row_subject)
                for a, b in self._cell_lines(s, e):
                    if by_column:
                        yield _Segment(a, b, first, columns[i] if i < len(columns) else None)
                    else:
                        yield _Segment(a, b, f"{first} {heading}".strip(), whole)

    def _cell_lines(self, start: int, end: int) -> Iterator[tuple[int, int]]:
        """A cell's own lines: answers put small lists in one cell with <br>."""
        at = start
        for m in _BREAK.finditer(self.text, start, end):
            yield at, m.start()
            at = m.end()
        yield at, end


# ------------------------------------------------------------------ hours

_T = r"(?:(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\b\.?|p\.?m\b\.?)?|(noon|midnight))"
_RANGE = re.compile(rf"(?<![\d₹:.]){_T}\s*(?:-|\bto\b|\btill?\b|\buntil\b|\band\b)\s*{_T}(?![\d:%])", re.IGNORECASE)
_OPENS = re.compile(rf"\b(?:opens?|starts?)\s+(?:at|from|by|around|as early as)?\s*{_T}(?!\d)", re.IGNORECASE)
_CLOSES = re.compile(rf"\b(?:closes?|open\s+(?:until|till?|up to))\s+(?:at|by|around|until)?\s*{_T}(?!\d)", re.IGNORECASE)
_ALL_DAY = re.compile(r"\b24\s*(?:x|/|×)\s*7\b|\b24[\s-]*hours?\b|\bround[\s-]the[\s-]clock\b", re.IGNORECASE)
_HOURS_CONTEXT = re.compile(r"\b(?:open|opens|opening|hours?|timings?|closes?|closing|operat\w*|daily)\b", re.IGNORECASE)
_NOT_HOURS = re.compile(
    r"\b(?:peak|rush|busy|busiest|crowd\w*|best time|avoid|deliver\w*|breakfast|lunch|dinner|happy hour|last order|"
    r"quiet\w*|queue\w*|minutes?|call|not|other|most|many|similar|some|happy-hour|early morning\w*|late[- ]night|time of day|"
    r"discounts?|sold out|risk|fresh)\b",
    re.IGNORECASE,
)


def _minutes(hour: str | None, minute: str | None, half: str | None, word: str | None) -> tuple[int, bool] | None:
    """(minutes after midnight, am/pm known). A 24-hour reading ("22:00") counts as known."""
    if word:
        return (12 * 60 if word.lower() == "noon" else 0), True
    h, m = int(hour or 0), int(minute or 0)
    if m > 59 or h > 24:
        return None
    if half:
        if not 1 <= h <= 12:
            return None
        return (h % 12 + (12 if half[0].lower() == "p" else 0)) * 60 + m, True
    return h % 24 * 60 + m, h > 12 or h == 0


def _clock(value: str) -> int:
    h, m = value.split(":")
    return int(h) % 24 * 60 + int(m)


def _near(a: int, b: int) -> bool:
    gap = abs(a - b) % 1440
    return min(gap, 1440 - gap) <= TIME_TOLERANCE_MIN


def _hours_claims(seg: str, label: str, facts: Mapping) -> Iterator[tuple[str, Verdict, str]]:
    hours = facts.get("hours")
    context = f"{label} {seg}"
    if not hours or not _HOURS_CONTEXT.search(context) or _NOT_HOURS.search(context):
        return
    opens, closes = _clock(hours["open"]), _clock(hours["close"])
    all_day = opens == closes
    if m := _ALL_DAY.search(seg):
        yield "hours", "right" if all_day else "wrong", m.group(0)
        return
    found: list[tuple[Verdict, str]] = []
    previous = 0
    for m in _RANGE.finditer(seg):
        lead_in, previous = seg[previous : m.start()].lower(), m.end()
        a, b = _minutes(*m.group(1, 2, 3, 4)), _minutes(*m.group(5, 6, 7, 8))
        written_24h = bool(m.group(2) and m.group(6))
        if a is None or b is None or not (b[1] or written_24h):
            continue  # "15 to 20" with no am/pm isn't a time
        if re.search(r"\bclosed\b", lead_in):
            continue  # an afternoon break, not the opening hours
        if re.search(r"\b(?:sun|sunday|sundays|sat|saturday|saturdays|weekends?)\b", lead_in) and not re.search(
            r"\b(?:mon|monday|daily|every)\b", lead_in
        ):
            continue  # that day's own hours; the owner confirmed one daily pair
        starts = [a[0]] if a[1] or written_24h else [a[0], (a[0] + 720) % 1440]  # "7 - 10 pm": am or pm?
        ok = not all_day and any(_near(s, opens) for s in starts) and _near(b[0], closes)
        found.append(("right" if ok else "wrong", m.group(0)))
    if len(found) > 1 and not any(v == "right" for v, _ in found):
        yield "hours", "unclear", "; ".join(said for _, said in found)  # split shifts
        return
    for v, said in found[:1] if len(found) == 1 else [f for f in found if f[0] == "right"][:1]:
        yield "hours", v, said
    if found:
        return
    for pattern, target in ((_OPENS, opens), (_CLOSES, closes)):
        if m := pattern.search(seg):
            t = _minutes(*m.group(1, 2, 3, 4))
            if t is not None and t[1]:
                yield "hours", "right" if not all_day and _near(t[0], target) else "wrong", m.group(0)


_DAY = r"(" + "|".join(WEEKDAYS) + r")s?"
_CLOSED = re.compile(rf"\bclosed\s+(?:on\s+|every\s+|all\s+day\s+)*{_DAY}\b|\b{_DAY}\s*(?::|-|is|are|\()?\s*closed\b", re.IGNORECASE)
_EVERY_DAY = re.compile(
    r"\bopen\s+(?:all\s+)?(?:7|seven)\s+days\b|\bopen\s+(?:every\s*day|daily|all\s+days|all\s+week|throughout the week)\b"
    r"|\b(?:mon(?:day)?)\s*(?:-|to|through)\s*sun(?:day)?\b",
    re.IGNORECASE,
)


def _closed_day_claims(seg: str, label: str, facts: Mapping) -> Iterator[tuple[str, Verdict, str]]:
    closed = facts.get("closed_days")
    if closed is None or _NOT_HOURS.search(seg):
        return
    text = f"{label}: {seg}" if label and label.lower().rstrip("s") in WEEKDAYS else seg
    hits = list(_CLOSED.finditer(text))
    for m in hits:
        day = (m.group(1) or m.group(2)).lower()
        yield "closed_days", "right" if day in closed else "wrong", m.group(0)
    if not hits and (m := _EVERY_DAY.search(text)):
        yield "closed_days", "wrong" if closed else "right", m.group(0)


# ------------------------------------------------------------------ location

_PLACED = re.compile(
    r"\b(?:located|situated|based|address|location|find (?:it|them)|(?:shop|store|stall|outlet|branch|clinic|showroom)\s+(?:is\s+)?(?:in|at|near))\b",
    re.IGNORECASE,
)
_LOCATION_LABEL = re.compile(r"\b(?:address|location|located|where|area|neighbou?rhood)\b", re.IGNORECASE)
_BY_NAME = re.compile(r"^(?:'s)?\s*(?:\(|,|-|in\b|at\b|near\b|of\b)\s*(?:is\s+)?", re.IGNORECASE)
_NOT_PLACED = re.compile(r"\b(?:not|never|isn't|aren't|unlike|don't|cannot|if|whether|which|unsure|unclear|may|might|charge\w*)\b", re.IGNORECASE)


def _judge_place(claimed: list[str], owner: set[str], cities: set[str]) -> Verdict:
    """`owner`: places in the confirmed address; `cities`: the brand's cities."""
    known = {x for p in owner for x in ancestors(p)}
    exact = {p for p in owner if not is_region_head(p)}
    regions = {region(p) for p in owner | cities}
    specific = [p for p in claimed if not is_region_head(p)]
    if any(p in known or exact & set(ancestors(p)) for p in specific):
        return "right"
    if specific:
        if exact or not any(region(p) in regions for p in specific):
            return "wrong"
        return "unclear"  # the owner only confirmed a street we can't place
    return "right" if any(p in regions for p in claimed) else "wrong"


def _location_claims(
    att: _Attribution, start: int, end: int, label: str, facts: Mapping
) -> Iterator[tuple[str, Verdict, str]]:
    confirmed = " , ".join([str(facts.get("address") or ""), *facts.get("areas", [])])
    if not confirmed.strip(" ,"):
        return
    seg = att.plain[start:end]
    if _NOT_PLACED.search(seg):
        return
    tail_at: int | None = None
    if _LOCATION_LABEL.search(label):
        tail_at = m.end() if (m := re.match(r"[^:]{0,48}:", seg)) else 0
    elif m := _PLACED.search(seg):
        tail_at = m.end()
    else:  # "Gajanan Vada Pav (Thane)", "Gajanan Vada Pav, Thane"
        for s, e, eid in att.spans:
            if eid == SELF and start <= s and e <= end and (m := _BY_NAME.match(att.plain[e:end].lstrip())):
                after = att.plain[e:end]
                at = len(after) - len(after.lstrip()) + m.end()
                if any(p_start == 0 for p_start, _, _ in find_places(after[at:])):
                    tail = re.split(r"[).;]", after[at:], maxsplit=1)[0]
                    yield from _place_verdict(tail, confirmed, facts)
                    return
    if tail_at is not None:
        yield from _place_verdict(seg[tail_at:], confirmed, facts)


def _place_verdict(tail: str, confirmed: str, facts: Mapping) -> Iterator[tuple[str, Verdict, str]]:
    said = " ".join(tail.split()).strip(" :,-.")
    if not said:
        return
    claimed = [p for _, _, p in find_places(tail)]
    parts = [x.strip() for x in confirmed.split(",") if len(x.strip()) >= 4]
    if any(re.search(rf"(?<!\w){re.escape(x)}(?!\w)", tail, re.IGNORECASE) for x in parts if not find_places(x)):
        yield "location", "right", said  # names a confirmed street or landmark word for word
    elif claimed:
        owner = {p for _, _, p in find_places(confirmed)}
        cities = {p for c in facts.get("cities", []) for _, _, p in find_places(c)}
        yield "location", _judge_place(claimed, owner, cities), said
    elif re.search(r"\b[A-Z][a-z]+", tail):
        yield "location", "unclear", said


# ------------------------------------------------------------------ prices and services

_NUM = r"(\d(?:[\d,]*\d)?(?:\.\d+)?)"
_CUR = r"(?:₹|\brs\.?|\binr|\brupees)"
_MONEY = re.compile(
    rf"{_CUR}\s*{_NUM}(?:\s*(?:-|to|and)\s*(?:{_CUR}\s*)?{_NUM})?|(?<![\d,.]){_NUM}(?:\s*(?:-|to)\s*{_NUM})?\s*(?:rupees\b|rs\b|inr\b|/-)",
    re.IGNORECASE,
)
_NOT_UNIT_PRICE = re.compile(
    r"\b(?:for (?:two|2|three|3|four|4)|discount|off|combo|delivery|per (?:kg|person|head|dozen)|dozen|kg|budget|not|other|elsewhere|"
    r"extra|add-?ons?|additional|surcharge|toppings?|drink|beverage|meal|double|bulk|total|catering|party|pieces?)\b|[×≈±]",
    re.IGNORECASE,
)
_UPPER = re.compile(r"\b(?:under|below|less than|up ?to|within|maximum|max)\s*$", re.IGNORECASE)
_LOWER = re.compile(r"\b(?:from|starting(?: at| from)?|starts? at|above|over|more than|at least|minimum)\s*$", re.IGNORECASE)
_CLAUSE = re.compile(r";|,(?!\d)|\band\b|\bwhile\b|\bbut\b|\bhowever\b", re.IGNORECASE)
_PLAIN_BEFORE = frozenset(
    """a an the one single each per every regular classic plain basic standard normal simple of for their its is are
    signature famous iconic popular original usual average our your this that price cost and""".split()
)


def _phrase(name: str) -> re.Pattern[str]:
    words = [re.escape(w) for w in re.split(r"[\s-]+", _plain(name).strip()) if w]
    return re.compile(r"(?<!\w)" + r"[\s-]+".join(words) + r"(?:e?s)?(?!\w)", re.IGNORECASE)


def _mentions(text: str, patterns: Mapping[str, re.Pattern[str]]) -> list[tuple[int, int, str]]:
    """Occurrences of each item, longest match winning where they overlap."""
    found = [(m.start(), m.end(), key) for key, p in patterns.items() for m in p.finditer(text)]
    return sorted(
        f for f in found if not any(o[0] <= f[0] and f[1] <= o[1] and o[1] - o[0] > f[1] - f[0] for o in found)
    )


def _is_variant(text: str, start: int) -> bool:
    """"butter vada pav" isn't the "vada pav" the owner priced."""
    before = re.search(r"([^\W\d_][\w'-]*)\s*$", text[:start])
    return bool(before) and before.group(1).casefold() not in _PLAIN_BEFORE


def _price_claims(seg: str, label: str, facts: Mapping) -> Iterator[tuple[str, Verdict, str]]:
    priced = {p["item"]: p for p in facts.get("prices", [])}
    if not priced or _NOT_UNIT_PRICE.search(f"{label} {seg}"):
        return
    patterns = {item: _phrase(item) for item in priced}
    money = list(_MONEY.finditer(seg))
    cuts = [m.start() for m in _CLAUSE.finditer(seg) if not any(x.start() <= m.start() < x.end() for x in money)]
    from_label = _mentions(label, patterns)
    label_item = from_label[0][2] if len(from_label) == 1 and not _is_variant(label, from_label[0][0]) else None
    for m in money:
        lo_at = max((c for c in cuts if c < m.start()), default=0)
        hi_at = min((c for c in cuts if c >= m.end()), default=len(seg))
        here = _mentions(seg[lo_at:hi_at], patterns)
        if here:
            nearest = min(here, key=lambda h: abs(h[0] + lo_at - m.start()))
            if _is_variant(seg[lo_at:hi_at], nearest[0]):
                continue
            item = nearest[2]
        elif label_item:
            item = label_item
        else:
            continue
        first, second = m.group(1) or m.group(3), m.group(2) or m.group(4)
        low = float(first.replace(",", ""))
        high = float(second.replace(",", "")) if second else low
        before = seg[:m.start()]
        if _UPPER.search(before):
            low = 0.0
        elif _LOWER.search(before):
            high = float("inf")
        own_low, own_high = float(priced[item]["min"]), float(priced[item]["max"])
        ok = low <= own_high * (1 + PRICE_TOLERANCE) and high >= own_low * (1 - PRICE_TOLERANCE)
        yield f"price:{item}", "right" if ok else "wrong", m.group(0).strip()


_HEDGE = re.compile(
    r"\b(?:if|whether|may|might|could|should|check|confirm|verify|call|ask|contact|unsure|unclear|likely|probably|possibly|"
    r"perhaps|some|most|many|looking for|depends?)\b|\?",
    re.IGNORECASE,
)
_NEGATED = re.compile(r"\b(?:no|not|never|without|unavailable|cannot|lacks?)\b|n't\b", re.IGNORECASE)
_NOT_ONLY = re.compile(r"\bnot\s+(?:only|just)\b", re.IGNORECASE)
_AFFIRMS = re.compile(r"\b(?:offers?|offering|available|provides?|providing|has|have|accepts?|does|do|yes|includes?|including)\b", re.IGNORECASE)
_SERVICE_CLAUSE = re.compile(r";|,|\bwhile\b|\bbut\b|\bhowever\b|\bthough\b", re.IGNORECASE)


def _service_claims(seg: str, label: str, facts: Mapping) -> Iterator[tuple[str, Verdict, str]]:
    offered = {s["name"]: bool(s["offered"]) for s in facts.get("services", [])}
    if not offered or _HEDGE.search(seg):
        return
    patterns = {name: _phrase(name) for name in offered}
    bounds = [0, *(m.end() for m in _SERVICE_CLAUSE.finditer(seg)), len(seg)]
    negated = False
    for a, b in zip(bounds, bounds[1:], strict=False):
        clause = seg[a:b]
        # "does not offer delivery, online orders or catering": the "not" carries on until
        # something is affirmed again or the sentence turns ("but ...").
        turned = a > 0 and not seg[:a].rstrip().endswith(",")
        if _NEGATED.search(clause) and not _NOT_ONLY.search(clause):
            negated = True
        elif turned or _AFFIRMS.search(clause):
            negated = False
        for _, _, name in _mentions(clause, patterns):
            yield f"service:{name}", "right" if offered[name] != negated else "wrong", " ".join(clause.split()).strip(" ,;")
    for _, _, name in _mentions(label, patterns):  # "**Home delivery:** Not available" / "| Home delivery | Yes |"
        first = re.match(r"\s*:?\s*(yes|no|not|available|unavailable|offered|none)\b", seg, re.IGNORECASE)
        if first:
            says = first.group(1).lower() in ("yes", "available", "offered")
            yield f"service:{name}", "right" if offered[name] == says else "wrong", " ".join(seg.split())


# ------------------------------------------------------------------ one answer, then a run


def fact_keys(facts: Mapping) -> list[str]:
    """Every fact the owner confirmed, in display order."""
    keys = ["location"] if facts.get("address") or facts.get("areas") else []
    keys += ["hours"] if facts.get("hours") else []
    keys += ["closed_days"] if facts.get("closed_days") is not None else []
    keys += [f"price:{p['item']}" for p in facts.get("prices", [])]
    keys += [f"service:{s['name']}" for s in facts.get("services", [])]
    return keys


def check_answer(
    text: str, question: str, facts: Mapping, alias_table: tuple[EntityAlias, ...], category: str
) -> list[Claim]:
    """Every checkable statement one answer makes about the brand."""
    asked = set(find_spans(question, alias_table))
    default: Subject = "self" if asked == {SELF} else None
    own = [*(p["item"] for p in facts.get("prices", [])), *(s["name"] for s in facts.get("services", []))]
    att = _Attribution(text, alias_table, category, default, own)
    # The brand's own name must not read as an item ("Gajanan Vada Pav" contains "vada pav").
    masked = list(att.plain)
    for s, e, _ in att.spans:
        masked[s:e] = "\x00" * (e - s)
    hidden = "".join(masked)
    claims: list[Claim] = []
    for seg in att.segments():
        if seg.subject != "self":
            continue
        body = hidden[seg.start : seg.end]
        found = [
            *_location_claims(att, seg.start, seg.end, seg.label, facts),
            *_hours_claims(body, seg.label, facts),
            *_closed_day_claims(body, seg.label, facts),
            *_price_claims(body, seg.label, facts),
            *_service_claims(body, seg.label, facts),
        ]
        claims.extend(Claim(f, v, said.replace("\x00", "")[:MAX_QUOTE], seg.start, seg.end) for f, v, said in found)
    return claims


def _verdict(claims: Sequence[Claim]) -> Verdict:
    verdicts = {c.verdict for c in claims}
    return "wrong" if "wrong" in verdicts else "right" if "right" in verdicts else "unclear"


def check_run(
    observations: Sequence[Mapping],
    facts: Mapping,
    alias_table: tuple[EntityAlias, ...],
    category: str,
    *,
    by_name_only: bool = False,
) -> list[dict]:
    """One summary per confirmed fact over a run's stored answers, in `fact_keys` order.

    {fact, wrong, right, unclear, stated (= wrong + right), wrong_share, ci, readings, answers,
     evidence_refs (the wrong answers), examples}. `wrong_share` and `ci` are None when no
    answer settles the fact. `by_name_only` keeps just the answers to brand-named questions
    (`scored: false`), the prompted subset the REPRESENTATION gap is defined on (DESIGN §5.2).
    """
    answers = [
        o for o in observations if o.get("response_text") and (not by_name_only or o.get("scored") is False)
    ]
    per_fact: dict[str, list[tuple[Mapping, Verdict, Claim]]] = defaultdict(list)
    for o in answers:
        grouped: dict[str, list[Claim]] = defaultdict(list)
        for c in check_answer(o["response_text"], str(o.get("query_text") or ""), facts, alias_table, category):
            grouped[c.fact].append(c)
        for fact, claims in grouped.items():
            verdict = _verdict(claims)
            per_fact[fact].append((o, verdict, next(c for c in claims if c.verdict == verdict)))

    out = []
    for fact in fact_keys(facts):
        rows = per_fact.get(fact, [])
        settled = [r for r in rows if r[1] != "unclear"]
        wrong = [r for r in settled if r[1] == "wrong"]
        readings = len({(str(o.get("query_text")).casefold(), o.get("provider_id")) for o, _, _ in settled})
        share = len(wrong) / len(settled) if settled else None
        ci = wilson_interval(share, readings) if share is not None else None
        out.append({
            "fact": fact,
            "wrong": len(wrong),
            "right": len(settled) - len(wrong),
            "unclear": len(rows) - len(settled),
            "stated": len(settled),
            "wrong_share": r6(share),
            "ci": [r6(ci[0]), r6(ci[1])] if ci else None,
            "readings": readings,
            "answers": len(answers),
            "evidence_refs": [str(o.get("observation_id")) for o, _, _ in wrong],
            "examples": [
                {
                    "observation_id": str(o.get("observation_id")),
                    "provider_id": str(o.get("provider_id") or ""),
                    "question": str(o.get("query_text") or ""),
                    "verdict": verdict,
                    "said": claim.said,
                    "quote": " ".join(_plain(o["response_text"])[claim.start : claim.end].split())[:MAX_QUOTE],
                }
                for o, verdict, claim in sorted(rows, key=lambda r: ("wrong", "unclear", "right").index(r[1]))[:MAX_EXAMPLES]
            ],
        })
    return out
