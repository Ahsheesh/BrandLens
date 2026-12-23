import json
import re

from app.brands import facts
from app.collection.sources.page_markup import read_markup
from app.distribution.site_code import business_schema, faq_pairs, site_code

NAME = 'Raju\'s </script><script>alert(1)</script> & Sons'
FULL = {
    **facts.empty(), "address": "Shop 4, Thane", "areas": ["Naupada"], "hours": {"open": "07:00", "close": "22:00"},
    "closed_days": ["monday"], "prices": [{"item": "vada pav", "min": 20, "max": 30.5}],
    "services": [{"name": "delivery", "offered": True}, {"name": "catering", "offered": False}],
}


def test_nothing_confirmed_gives_no_code():
    code = site_code("X", "optician", None, facts.empty())
    assert code["business"] is None and code["faqs"] == []
    assert code["missing_facts"] == ["address", "hours", "closed_days", "prices", "services"]


def test_a_name_can_not_break_out_of_the_code():
    code = site_code(NAME, "vada pav outlet", "https://x.example/", FULL)
    for block in (code["business"], *(f["json_ld"] for f in code["faqs"])):
        assert block.lower().count("</script>") == 1
        (found,) = read_markup(block).json_ld[:1]
        assert NAME in json.dumps(found, ensure_ascii=False).replace('\\"', '"')
    assert "<script" not in code["faqs"][0]["html"]


def test_states_only_confirmed_facts():
    data = business_schema("X", "optician", None, FULL)
    assert data["@type"] == "Optician" and data["priceRange"] == "₹20-₹30.5"
    assert data["openingHoursSpecification"][0]["dayOfWeek"][0] == "Tuesday"
    assert [o["itemOffered"]["name"] for o in data["makesOffer"]] == ["delivery"]
    # Hours without confirmed days would leave a machine to assume every day.
    assert "openingHoursSpecification" not in business_schema("X", "optician", None, {**FULL, "closed_days": None})


def test_questions_in_three_languages_say_the_same_things():
    versions = {lang: faq_pairs("गजानन", FULL, lang) for lang in ("en", "hi", "mr")}
    assert {len(v) for v in versions.values()} == {6}
    for pairs in zip(*versions.values(), strict=True):
        assert len({tuple(re.findall(r"\d+(?:[:.]\d+)?", a)) for _, a in pairs}) == 1
    assert "सोमवार" in versions["hi"][2][1] and "{" not in str(list(versions.values()))
