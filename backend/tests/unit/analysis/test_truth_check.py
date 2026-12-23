"""Truth Check: only checkable statements about the brand are judged, and rates count only
answers that state the fact."""

import pytest

from app.analysis.stats import wilson_interval
from app.analysis.truth_check import check_answer, check_run, fact_keys
from app.brands.registry import get_brand

BRAND = get_brand("gajanan_vada_pav")
ALIASES = BRAND.alias_table()
CATEGORY = BRAND.params.category
FACTS = {
    "address": "Ram Maruti Road, Naupada, Thane West", "areas": ["Thane"], "cities": ["Mumbai"], "category": CATEGORY,
    "hours": {"open": "07:00", "close": "22:00"}, "closed_days": [],
    "prices": [{"item": "vada pav", "min": 20, "max": 25}, {"item": "samosa pav", "min": 25, "max": 25}],
    "services": [{"name": "home delivery", "offered": False}, {"name": "takeaway", "offered": True}],
}
ASKED = "what is Gajanan Vada Pav"


def verdicts(text, question=ASKED, facts=FACTS):
    return [(c.fact, c.verdict) for c in check_answer(text, question, facts, ALIASES, CATEGORY)]


@pytest.mark.parametrize(("text", "expected"), [
    # places
    ("Gajanan Vada Pav is located in Dadar, Mumbai.", [("location", "wrong")]),
    ("It is based in Pune.", [("location", "wrong")]),
    ("It is located near Thane station.", [("location", "right")]),
    ("Gajanan Vada Pav is a popular stall in Mumbai.", [("location", "right")]),  # loose, but not wrong
    ("Address: Shop 2, Ram Maruti Road", [("location", "right")]),
    ("* **Address:** Opposite Gaondevi Maidan", [("location", "unclear")]),  # a place we don't know
    ("People travel from Dadar to eat here.", []),
    # hours
    ("* **Hours:** 7:00 AM – 10:00 PM", [("hours", "right")]),
    ("Open 07:00–22:00.", [("hours", "right")]),
    ("* **Timings:** 8 am to 11 pm", [("hours", "wrong")]),
    ("They are open 24/7.", [("hours", "wrong")]),
    ("Peak hours are 5 pm to 8 pm.", []),
    ("Mon–Sat hours: 7 am–10 pm; Sunday: 8 am–2 pm", [("hours", "right")]),
    ("Open 7 am to 11 am and 5 pm to 10 pm.", [("hours", "unclear")]),
    ("The queue takes 15 to 20 minutes when open.", []),
    # shapes from real answers that are not the opening hours
    ("Some outlets run happy-hour discounts between 4 pm and 6 pm.", []),
    ("Go when it's open: early mornings (6 am – 9 am), when the batter is fresh.", []),
    # closed days
    ("It is closed on Mondays.", [("closed_days", "wrong")]),
    ("Open daily.", [("closed_days", "right")]),
    # prices
    ("A single vada pav costs around ₹20–₹25, and a samosa pav is ₹40.",
     [("price:vada pav", "right"), ("price:samosa pav", "wrong")]),
    ("A vada pav costs between ₹12 and ₹15.", [("price:vada pav", "wrong")]),
    ("A vada pav is under ₹50.", [("price:vada pav", "right")]),
    ("Butter vada pav is ₹35.", []),  # not an item the owner priced
    ("Expect ₹200 for two.", []),
    ("Gajanan Vada Pav is about ₹80.", []),  # the brand's own name isn't the item
    # shapes from real answers that are not the price of one
    ("Vada pav for the team: 40 × ₹30 ≈ ₹1,200.", []),
    ("Add-ons: extra cheese adds ₹5–₹10 per vada pav.", []),
    ("Vada pav with a soft drink costs ₹55–₹70 as a meal.", []),
    ("| What | Details |\n|---|---|\n| Location | - Pune: FC Road<br>- Online: food apps |", [("location", "wrong")]),
    # services
    ("It offers takeaway and home delivery.", [("service:takeaway", "right"), ("service:home delivery", "wrong")]),
    ("No home delivery, takeaway available.", [("service:home delivery", "right"), ("service:takeaway", "right")]),
    ("If you need home delivery, check Zomato.", []),
])
def test_statements(text, expected):
    assert verdicts(text) == expected


def test_nothing_is_checked_that_the_owner_did_not_confirm():
    text = "Located in Dadar. Open 9 am to 5 pm, closed on Mondays. A vada pav is ₹90. It offers home delivery."
    none = {"address": "", "areas": [], "hours": None, "closed_days": None, "prices": [], "services": []}
    assert verdicts(text, facts=none) == [] and fact_keys(none) == []
    assert verdicts(text, facts={**none, "areas": ["Thane"]}) == [("location", "wrong")]


def test_other_businesses_facts_are_not_held_against_the_brand():
    listing = "1. **Shree Samarth**: located in Dadar, open 9 am to 5 pm\n2. **Gajanan Vada Pav**: located in Thane"
    assert verdicts(listing) == [("location", "right")]
    assert verdicts("Ashok Vada Pav is located in Dadar. It is open from 11 am to 9 pm.") == []
    assert verdicts("### Similar places\n- It is located in Dadar") == []
    table = "| Feature | Gajanan Vada Pav | Ashok Vada Pav |\n|---|---|---|\n| Location | Thane | Dadar |"
    assert verdicts(table, "Gajanan Vada Pav vs Ashok Vada Pav") == [("location", "right")]


def test_unprompted_answers_only_count_where_the_brand_was_just_named():
    q = "best vada pav for students"
    assert verdicts("The best stall is located in Dadar.", q) == []
    assert verdicts("- **Gajanan Vada Pav (Dadar)** – great chutney", q) == [("location", "wrong")]


def test_a_place_inside_the_confirmed_area_is_right_both_ways():
    dadar = {**FACTS, "address": "Shivaji Park", "areas": []}
    assert verdicts("It is located in Dadar.", facts=dadar) == [("location", "right")]
    assert verdicts("It is located in Shivaji Park.", facts={**FACTS, "address": "", "areas": ["Dadar"]}) == [
        ("location", "right")
    ]


def _obs(i, text, *, q="q", provider="gemini", scored=False):
    return {"observation_id": f"{provider}:p0-s{i}", "query_text": f"{q} Gajanan Vada Pav", "provider_id": provider,
            "response_text": text, "scored": scored}


def test_the_share_ignores_answers_that_do_not_state_the_fact():
    run = [_obs(0, "Open 9 am to 9 pm."), _obs(1, "Open 7 am to 10 pm."), _obs(2, "A lovely stall."),
           _obs(3, "Open 7 am to 11 am and 5 pm to 10 pm.")]
    hours = next(f for f in check_run(run, FACTS, ALIASES, CATEGORY) if f["fact"] == "hours")
    assert (hours["wrong"], hours["right"], hours["unclear"], hours["stated"], hours["answers"]) == (1, 1, 1, 2, 4)
    assert hours["wrong_share"] == 0.5
    assert hours["evidence_refs"] == ["gemini:p0-s0"]
    assert hours["examples"][0]["quote"] == "Open 9 am to 9 pm."


def test_repeats_of_one_question_do_not_narrow_the_interval():
    def ci(run):
        return next(f for f in check_run(run, FACTS, ALIASES, CATEGORY) if f["fact"] == "hours")["ci"]

    one = ci([_obs(0, "Open 9 am to 9 pm.")])
    assert ci([_obs(i, "Open 9 am to 9 pm.") for i in range(10)]) == one
    two_ais = ci([_obs(0, "Open 9 am to 9 pm."), _obs(1, "Open 9 am to 9 pm.", provider="groq")])
    assert two_ais[0] > one[0]


def test_by_name_only_keeps_the_prompted_answers():
    run = [_obs(0, "Open 9 am to 9 pm.", scored=True), _obs(1, "Open 9 am to 9 pm.")]
    hours = next(f for f in check_run(run, FACTS, ALIASES, CATEGORY, by_name_only=True) if f["fact"] == "hours")
    assert hours["evidence_refs"] == ["gemini:p0-s1"]


def test_wilson_interval_against_published_values():
    assert wilson_interval(0.0, 10) == pytest.approx((0.0, 0.2775), abs=1e-4)
    assert wilson_interval(0.5, 10) == pytest.approx((0.2366, 0.7634), abs=1e-4)
    assert wilson_interval(1.0, 10) == pytest.approx((0.7225, 1.0), abs=1e-4)
    assert wilson_interval(0.3, 0) == (0.0, 1.0)
