import math

import pytest

from app.analysis import language_gap
from app.analysis.language_gap import answer_language, compare, contrast
from app.analysis.types import DEVANAGARI_RULE, EntityAlias

TABLE = (
    EntityAlias("self", "self", ("Gajanan", "गजानन"), DEVANAGARI_RULE),
    EntityAlias("ashok", "competitor", ("Ashok", "अशोक"), DEVANAGARI_RULE),
)


def answer(concept, lang, text, sample=0, model="m1", question="where"):
    return {
        "observation_id": f"{concept}-{lang}-{sample}", "concept_id": concept, "language": lang, "query_text": question,
        "response_text": text, "provider_id": "p", "model_version": model, "intent_type": "local",
    }


@pytest.mark.parametrize(("text", "lang"), [
    ("Here are some options for you", "en"),
    ("यहां कुछ अच्छे विकल्प हैं और ये सस्ते भी हैं", "hi"),
    ("येथे काही चांगले पर्याय आहेत आणि ते स्वस्त आहेत", "mr"),
    ("1. **Jumbo King** है और 2. गजानन में अच्छा वड़ा पाव मिलता है", "hi"),
    ("गजानन वडा पाव", "unclear"), ("", "unclear"), ("₹20", "unclear"),
])
def test_answer_language(text, lang):
    assert answer_language(text) == lang


def test_a_clear_drop_is_lower_and_its_range_matches_the_t_interval():
    diffs = [-40.0, -50.0, -45.0, -55.0, -60.0, -50.0]
    r = contrast(diffs, never_named=False, seed_basis="x")
    assert r["verdict"] == "lower" and r["delta"] == -50
    half = 3.163 * r["sd"] / math.sqrt(6)  # t(0.9875, 5 df)
    assert r["ci"][0] == pytest.approx(-50 - half, abs=1e-4) and r["ci"][1] == pytest.approx(-50 + half, abs=1e-4)
    assert r["mde"] == pytest.approx(1.2 * (3.163 + 0.920) * r["sd"] / math.sqrt(6), abs=1e-4)
    assert contrast([-d for d in diffs], never_named=False, seed_basis="x")["verdict"] == "higher"
    assert contrast(diffs, never_named=False, seed_basis="x") == r  # seeded


def test_too_few_questions_and_never_named_give_no_verdict_on_the_gap():
    assert contrast([-90.0] * 3, never_named=False, seed_basis="x")["verdict"] == "insufficient_data"
    r = contrast([0.0] * 17, never_named=True, seed_basis="x")
    assert (r["verdict"], r["mde"]) == ("not_named", None)
    assert r["ci"] == pytest.approx([-21.699, 21.699], abs=1e-3)  # -ln(0.025) / 17


def test_identical_differences_are_not_read_as_perfect_precision():
    r = contrast([0.0] * 10, never_named=False, seed_basis="x")  # named first everywhere
    assert r["ci"][0] < 0 < r["ci"][1] and r["mde"] is None and r["verdict"] == "no_clear_difference"


def _set(n, english, hindi, marathi, **kw):
    return [answer(f"c{i}", lang, text, **kw) for i in range(n) for lang, text in
            (("en", english), ("hi", hindi), ("mr", marathi))]


def test_compare_pairs_by_question_and_counts_names_in_each_script():
    named, not_named = "1. Gajanan is good\n2. Ashok is good", "1. अशोक अच्छा है\n2. रॉयल अच्छा है"
    answers = _set(6, named, not_named, "1. गजाननचा वडापाव चांगला आहे\n2. अशोक चांगला आहे")
    r = compare(answers, TABLE, "self", {"ashok"}, simulated=True)
    assert [r["languages"][lang]["entities"]["self"]["named"] for lang in ("en", "hi", "mr")] == [6, 0, 6]
    assert [r["languages"][lang]["entities"]["ashok"]["named"] for lang in ("en", "hi", "mr")] == [6, 6, 6]
    hi, mr = r["contrasts"]
    assert (hi["verdict"], hi["questions"]) == ("lower", 6) and mr["verdict"] == "no_clear_difference"
    assert hi["visibility"] - hi["visibility_base"] == pytest.approx(hi["delta"])


def test_real_answers_get_no_verdict_until_detection_is_validated(monkeypatch):
    answers = _set(6, "1. Gajanan\n2. Ashok", "1. अशोक", "1. अशोक")
    hi = compare(answers, TABLE, "self", {"ashok"}, simulated=False)["contrasts"][0]
    assert hi["verdict"] == "not_validated" and hi["ci"][1] < 0
    monkeypatch.setattr(language_gap, "VALIDATED_LANGUAGES", frozenset({"en", "hi"}))
    hi, mr = compare(answers, TABLE, "self", {"ashok"}, simulated=False)["contrasts"]
    assert (hi["verdict"], mr["verdict"]) == ("lower", "not_validated")


def test_never_pairs_across_model_versions():
    answers = [answer(f"c{i}", lang, "Gajanan", model=lang) for i in range(6) for lang in ("en", "hi", "mr")]
    assert compare(answers, TABLE, "self", {"ashok"}, simulated=True)["contrasts"][0]["verdict"] == "insufficient_data"


def test_a_rival_named_in_the_question_is_left_out_of_its_count():
    answers = _set(5, "1. Ashok", "1. अशोक", "1. अशोक", question="alternatives to Ashok")
    assert compare(answers, TABLE, "self", {"ashok"}, simulated=True)["languages"]["en"]["entities"]["ashok"]["answers"] == 0
