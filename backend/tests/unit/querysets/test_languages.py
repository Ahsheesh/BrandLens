import json

import pytest

from app import paths
from app.analysis.mention_detector import find_spans, has_devanagari
from app.brands import registry
from app.querysets import custom, draft_translations, languages, translations

PILOTS = ["gajanan_vada_pav", "va_mayekar_opticians", "perfume_pilot"]


@pytest.fixture(autouse=True)
def data(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)


def _body(setup):
    return {"names": [{k: n[k] for k in ("entity_id", "names")} for n in setup["names"]],
            "translations": [{k: q[k] for k in ("concept_id", "hi", "mr")} for q in setup["questions"]]}


@pytest.mark.parametrize("key", PILOTS)
def test_every_pilot_question_has_two_drafts_that_name_the_same_businesses(key):
    brand = registry.get_brand(key)
    setup = languages.get(brand)
    assert setup["ready_count"] == len(setup["questions"]) >= 17
    assert setup["unapproved_count"] == 2 * setup["ready_count"]  # nobody has approved the AI's drafts
    table = languages.alias_table(brand)
    for c in languages.concepts(brand):
        assert len({frozenset(find_spans(t, table)) for t in c.texts.values()}) == 1, c.texts


def test_no_draft_is_unused_or_in_the_wrong_script():
    asked = {q["en"] for key in PILOTS for q in languages.get(registry.get_brand(key))["questions"]}
    assert set(translations.DRAFTS) == asked
    assert all(has_devanagari(t) for pair in translations.DRAFTS.values() for t in pair)


def test_editing_the_english_question_drops_its_translation():
    brand = registry.get_brand(PILOTS[0])
    items = custom.get_questions(brand)["questions"]
    items[0] = {**items[0], "text": "best vada pav for tourists"}
    custom.save_questions(brand, items)
    setup = languages.get(brand)
    assert [q["en"] for q in setup["questions"] if q["problem"] == "missing"] == ["best vada pav for tourists"]


def test_saving_approves_edits_and_catches_a_question_that_names_the_brand():
    brand = registry.get_brand(PILOTS[0])
    body = _body(languages.get(brand))
    body["translations"][0]["hi"] = {"text": body["translations"][0]["hi"]["text"], "source": "ai_draft", "approved": True}
    body["translations"][1]["mr"] = {"text": "गजाननचा वडापाव कसा आहे", "source": "owner", "approved": True}
    body["translations"][2]["mr"] = {"text": "", "source": "owner", "approved": True}
    saved = languages.save(brand, body)
    assert saved["questions"][0]["hi"] | {"text": ""} == {"text": "", "source": "ai_draft", "approved": True}
    assert [q["problem"] for q in saved["questions"][:3]] == [None, "names_brand", "missing"]
    assert saved["questions"][2]["mr"]["approved"] is False
    assert languages.get(brand) == saved


@pytest.mark.parametrize("change", [
    lambda b: b["names"].append({"entity_id": "nobody", "names": []}),
    lambda b: b["names"][0].update(names=["Gajanan"]),
    lambda b: b["names"][0].update(names=["ग"]),
    lambda b: b["translations"][0].update(hi={"text": "best vada pav", "approved": False}),
])
def test_bad_input_is_refused(change):
    brand = registry.get_brand(PILOTS[0])
    body = _body(languages.get(brand))
    change(body)
    with pytest.raises(ValueError):
        languages.save(brand, body)


def test_ai_drafts_fill_only_the_gaps_and_stay_unapproved():
    brand = registry.create_brand({"name": "Chai Corner", "category": "tea stall", "cities": ["Pune"], "competitors": ["Tea Post"]})
    seen = []

    def ask(prompt):
        seen.append(prompt)
        n = len(languages.get(brand)["questions"])
        return "```json\n" + json.dumps({
            "questions": [{"n": i, "hi": f"चाय कहां मिलेगी {i}", "mr": "in English" if i == 1 else f"चहा कुठे मिळेल {i}"} for i in range(1, n + 1)],
            "names": [{"n": 1, "name": "चाय कॉर्नर"}, {"n": 2, "name": "टी पोस्ट"}],
        }) + "\n```"

    out = draft_translations.draft(brand, ask=ask)
    assert out["translations"][0]["mr"]["text"] == "" and out["translations"][1]["mr"]["text"]
    assert not any(t[lang]["approved"] for t in out["translations"] for lang in ("hi", "mr"))
    assert languages.get(brand)["ready_count"] == 0  # nothing was saved
    saved = languages.save(brand, out)
    assert saved["ready_count"] == len(saved["questions"]) - 1 and saved["unapproved_count"] == 2 * saved["ready_count"]
    with pytest.raises(ValueError, match="could not be read"):
        languages.save(brand, {"names": [], "translations": []})
        draft_translations.draft(brand, ask=lambda _: "{broken}")
