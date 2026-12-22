"""Rival discovery on real stored answers (tests/fixtures/answers) and made-up runs."""

from pathlib import Path

import pytest

from app.analysis.mention_detector import find_spans
from app.analysis.rivals import business_name, category_words, discover_rivals, names_in_answer
from app.analysis.types import EntityAlias
from app.brands.registry import get_brand

BRAND = get_brand("gajanan_vada_pav")
ALIASES = BRAND.alias_table()
WORDS = category_words(BRAND.params.category)
ANSWERS = Path(__file__).resolve().parents[2] / "fixtures" / "answers"


@pytest.mark.parametrize(("fixture", "names"), [
    ("gemini_alternatives_to_ashok", ["Aram Vada Pav", "Shree Samarth", "Shiv Vada Pav"]),
    ("gemini_category_bullets",
     ["Anand Vada Pav", "True Tramm Trunk", "SodaBottleOpenerWala", "Bhau Vada Pav", "Dheeraj Vada Pav"]),
    ("gemini_label_then_name", ["Dheeraj Vada Pav"]),
    ("gemini_numbered_headings", ["Aram Vada Pav", "A1 Vada Pav", "Shree Durga Sandwich & Vada Pav"]),
    ("groq_clarification", []),
])
def test_real_answers_yield_shops_and_no_tips_or_labels(fixture, names):
    assert names_in_answer((ANSWERS / f"{fixture}.md").read_text(encoding="utf-8"), ALIASES, WORDS) == names


@pytest.mark.parametrize("text", [
    "Best for students", "Pro Tip", "Address", "Vada Pav", "Cheese Vada Pav", "Dadar (West)", "Mumbai Vada Pav",
    "Your neighbourhood vada pav outlet", "₹20-₹25", "Google Maps", "The Chutney",
])
def test_not_a_business(text):
    assert business_name(text, WORDS) is None


def _run(answers):
    """answers: [(question number, [names])]"""
    return [
        {"observation_id": f"g:q{q}-s{i}", "query_text": f"question {q}", "provider_id": "gemini", "scored": True,
         "response_text": "\n".join(f"{n}. **{name}** – good" for n, name in enumerate(["Ashok Vada Pav", *names], 1))}
        for i, (q, names) in enumerate(answers)
    ]


def test_variants_merge_and_the_count_is_what_tracking_would_give():
    run = _run([(0, ["Shree Samarth Vada Pav"]), (0, ["Shri Samarth"]), (1, ["Shree Samarth"]), (2, ["Shree Samarth"]), (3, [])])
    found = discover_rivals(run, ALIASES, "vada pav outlet")
    (rival,) = found["rivals"]
    assert (rival["name"], rival["answers"], rival["questions"]) == ("Shree Samarth", 3, 3)
    assert rival["share"] == 0.6 and found["total_answers"] == 5
    table = (*ALIASES, EntityAlias("x", "competitor", (rival["name"],)))
    assert sum("x" in find_spans(o["response_text"], table) for o in run) == rival["answers"]
    assert rival["ci"][0] < rival["share"] < rival["ci"][1]


def test_needs_three_answers_and_two_questions():
    assert discover_rivals(_run([(0, ["Shree Samarth"])] * 5), ALIASES, "vada pav outlet")["rivals"] == []
    assert discover_rivals(_run([(0, ["Shree Samarth"]), (1, ["Shree Samarth"])]), ALIASES, "vada pav outlet")["rivals"] == []


def test_unscored_answers_and_dismissed_names_are_left_out():
    run = _run([(q, ["Shree Samarth"]) for q in range(3)])
    assert discover_rivals(run, ALIASES, "vada pav outlet", dismissed=["Shri Samarth Vada Pav"])["rivals"] == []
    assert discover_rivals([{**o, "scored": False} for o in run], ALIASES, "vada pav outlet")["rivals"] == []


def test_a_misspelt_tracked_rival_is_not_a_new_one():
    found = discover_rivals(_run([(q, ["Aram Vada Pav"]) for q in range(4)]), ALIASES, "vada pav outlet")
    assert found["rivals"] == []
    assert found["spellings"] == [{"name": "Aram Vada Pav", "entity_id": "aaram_vada_pav", "answers": 4}]


def test_a_dish_list_with_one_shop_in_it_yields_no_dishes():
    """Shape of real answers: dishes, areas and tips use the same bold bullets as shops."""
    text = "\n".join(f"- **{x}**: worth a try" for x in (
        "Ashok Vada Pav", "Pav Bhaji", "Misal Pav", "Kanda Poha", "Pani Puri", "Combo"))
    assert names_in_answer(text, ALIASES, WORDS) == []


def test_a_name_without_the_category_counts_in_a_list_of_shops():
    text = "\n".join(f"{i}. **{x}**" for i, x in enumerate(
        ("Ashok Vada Pav", "Kunj Vihar", "Shivaji Vada Pav", "Graduate Vada Pav"), 1))
    assert names_in_answer(text, ALIASES, WORDS) == ["Kunj Vihar", "Shivaji Vada Pav"]


def test_a_name_listed_too_rarely_is_not_suggested_however_often_the_word_appears():
    listed = "1. **Ashok Vada Pav**\n2. **Serve**\n3. **Goli Vada Pav**"
    answers = [{"observation_id": str(i), "query_text": f"q{i}", "provider_id": "groq",
                "response_text": listed if i == 0 else "They serve it hot."} for i in range(9)]
    assert discover_rivals(answers, ALIASES, BRAND.params.category)["rivals"] == []
