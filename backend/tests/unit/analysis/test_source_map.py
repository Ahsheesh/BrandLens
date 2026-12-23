"""Expected numbers are worked out by hand in the comments, not copied from the code's output."""

import pytest

from app.analysis.gap_detector import source_gaps
from app.analysis.source_map import CitedAnswer, PageFacts, build_source_map, is_rival_page, share_interval
from app.analysis.types import EntityAlias

ALIASES = (
    EntityAlias("self", "self", ("Gajanan Vada Pav", "Gajanan")),
    EntityAlias("jumbo_king", "competitor", ("Jumbo King", "Jumboking")),
    EntityAlias("ashok", "competitor", ("Ashok Vada Pav",)),
    EntityAlias("vp", "competitor", ("VP",)),
)


def answer(oid, question, *cited):
    return CitedAnswer(oid, question, frozenset(cited))


def page(pid, **kw):
    return PageFacts(**{"page_id": pid, "url": f"https://{pid}.example/list", "read": True, **kw})


def build(answers, *pages, min_questions=2):
    rows, source_pages = build_source_map(answers, {p.page_id: p for p in pages}, ALIASES, min_questions)
    return {r["page_id"]: r for r in rows}, rows, source_pages


def test_influence_averages_questions_not_answers():
    # q1: 1 of 1 answers cite a; q2: 0 of 3. By question (1 + 0) / 2 = 50%; by answer it would be 25%.
    by_id, _, _ = build([answer("o1", "q1", "a"), answer("o2", "q2"), answer("o3", "q2"), answer("o4", "q2")], page("a"))
    assert by_id["a"]["influence"] == 0.5
    assert (by_id["a"]["questions_cited"], by_id["a"]["question_count"]) == (1, 2)
    assert by_id["a"]["observation_ids"] == ["o1"]


@pytest.mark.parametrize(("share", "n", "low", "high"), [
    # z² = 3.841459. All 5 of 5: low = 5 / (5 + 3.841459) = 0.565518.
    (1.0, 5, 0.565518, 1.0),
    # None of 20: high = 3.841459 / 23.841459 = 0.161125.
    (0.0, 20, 0.0, 0.161125),
    # Half of 10: 0.5 ± 1.959964 × √(0.025 + 0.009604) / 1.384146 → half-width 0.263407.
    (0.5, 10, 0.236593, 0.763407),
])
def test_interval_by_hand(share, n, low, high):
    assert share_interval(share, n) == pytest.approx((low, high), abs=2e-6)


def test_no_questions_means_no_information():
    assert share_interval(0.0, 0) == (0.0, 1.0)


def test_places_say_when_the_order_is_not_settled():
    # a: 20/20 -> 83.9% to 100%. b: 2/20 and c: 1/20 -> at most 30.1%. So a is first for sure, b and c tie.
    answers = [answer(f"o{i}", f"q{i}", "a", *(["b"] if i < 2 else []), *(["c"] if i == 2 else [])) for i in range(20)]
    _, rows, _ = build(answers, page("a"), page("b"), page("c"))
    assert [(r["page_id"], r["best_place"], r["worst_place"]) for r in rows] == [("a", 1, 1), ("b", 2, 3), ("c", 2, 3)]


@pytest.mark.parametrize(("facts", "status"), [
    ({"competitor_ids": ("ashok",)}, "gap"),
    ({"competitor_ids": ("ashok",), "names_brand": True}, "names_you"),
    ({"competitor_ids": ("ashok",), "complete": False}, "partly_read"),
    ({"competitor_ids": ("ashok",), "complete": False, "names_brand": True}, "names_you"),
    ({"competitor_ids": ("jumbo_king",), "url": "https://www.jumboking.example/menu"}, "rival_page"),
    ({}, "names_nobody"),
    ({"read": False}, "unread"),
])
def test_status_and_gap_always_agree(facts, status):
    by_id, _, source_pages = build([answer("o1", "q1", "a"), answer("o2", "q2", "a")], page("a", **facts))
    assert by_id["a"]["status"] == status
    assert bool(source_gaps(source_pages)) == (status == "gap")


def test_cited_for_one_question_only_is_not_a_gap_yet():
    # Two answers, but to the same question: one odd question must not send anyone to work.
    by_id, _, source_pages = build([answer("o1", "q1", "a"), answer("o2", "q1", "a"), answer("o3", "q2")],
                                   page("a", competitor_ids=("ashok",)))
    assert by_id["a"]["status"] == "seen_once"
    assert source_gaps(source_pages) == []


@pytest.mark.parametrize(("url", "on_page", "expected"), [
    ("https://jumboking.example/", ("jumbo_king", "ashok"), True),
    ("https://food.example/mumbai/jumbo-king-dadar", ("jumbo_king",), True),
    ("https://food.example/jumbo-king-vs-ashok", ("ashok", "jumbo_king"), False),
    ("https://food.example/best-vada-pav", ("jumbo_king",), False),
    ("https://vpnews.example/", ("vp",), False),  # two-letter names match too much
])
def test_rival_page(url, on_page, expected):
    assert is_rival_page(url, on_page, ALIASES) is expected


def test_no_answers_gives_an_empty_map():
    assert build([]) == ({}, [], [])
