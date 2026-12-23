import pytest

from app.analysis.types import EntityAlias
from app.analysis.website import CRAWLERS, Page, _shows_hours, check_site

TABLE = (EntityAlias("self", "self", ("Gajanan Vada Pav",)),)
FACTS = {"address": "Shop 4, Gokhale Road, Naupada", "areas": ["Thane West"], "hours": {"open": "07:00", "close": "22:30"}}
ALL = {c.token: True for c in CRAWLERS}
BUSINESS = {
    "@type": ["LocalBusiness"], "name": "Gajanan Vada Pav", "address": {"@type": "PostalAddress", "streetAddress": "Gokhale Road, Naupada"},
    "openingHoursSpecification": [{"opens": "07:00", "closes": "22:30"}],
}
TEXT = "Gajanan Vada Pav. Gokhale Road, Naupada. Open 7 am to 10:30 pm. " + "word " * 40


def run(pages=None, crawlers=ALL, facts=FACTS, status="ok", url="https://x.example/", http=200):
    found = check_site(read_status=status, http_status=http, final_url=url, crawlers=crawlers,
                       pages=[Page("u", TEXT, (BUSINESS,))] if pages is None else pages, facts=facts, alias_table=TABLE, self_id="self")
    return {f["check"]: f for f in found}


def statuses(found):
    return {k: f["status"] for k, f in found.items()}


def test_a_good_site_has_no_problems():
    assert set(statuses(run()).values()) <= {"ok", "info"}


def test_blocking_a_search_crawler_is_a_problem_but_blocking_training_is_only_information():
    found = run(crawlers={**ALL, "OAI-SearchBot": False, "GPTBot": False, "ChatGPT-User": False, "Google-Extended": False})
    assert statuses(found) | {} == {**statuses(run()), "crawlers_search": "problem", "crawlers_user": "warning",
                                    "crawlers_grounding": "warning", "crawlers_training": "info"}
    assert found["crawlers_search"]["detail"]["kept_out"] == ["OAI-SearchBot"]
    assert statuses(run(crawlers=None))["crawlers_search"] == "unknown"


def test_a_page_we_may_not_read_is_unknown_not_missing():
    found = statuses(run(pages=[], status="robots"))
    assert {found[k] for k in ("reachable", "markup", "name", "text", "indexing")} == {"unknown"}
    assert statuses(run(pages=[], status="failed", http=500))["reachable"] == "problem"


def test_an_empty_shell_hidden_from_search():
    found = statuses(run(pages=[Page("u", "Loading", directives=frozenset({"noindex"}))], url="http://x.example/"))
    for check in ("https", "indexing", "text", "name", "address", "hours"):
        assert found[check] == "problem", check
    assert found["markup"] == "warning"
    assert found["markup_facts"] == "unknown"
    assert statuses(run(pages=[Page("u", "Loading", truncated=True)]))["name"] == "unknown"


def test_unconfirmed_facts_are_never_called_missing():
    found = statuses(run(facts=None))
    assert (found["address"], found["hours"], found["markup"], found["markup_facts"]) == ("unknown", "unknown", "ok", "ok")


@pytest.mark.parametrize(("change", "wrong"), [
    ({"name": "Other Shop"}, ["name"]),
    ({"openingHoursSpecification": {"opens": "09:00", "closes": "21:00"}}, ["hours"]),
    ({"address": "MG Road, Pune"}, ["address"]),
    ({"openingHoursSpecification": None, "openingHours": "Mo-Su 07:00-22:30"}, []),
])
def test_markup_is_compared_with_the_confirmed_facts(change, wrong):
    found = run(pages=[Page("u", TEXT, ({**BUSINESS, **change},))])["markup_facts"]
    assert found["detail"]["wrong"] == wrong and found["status"] == ("problem" if wrong else "ok")


@pytest.mark.parametrize(("text", "shown"), [
    ("7 am - 10.30 pm", True), ("07:00-22:30", True), ("7:00 AM to 10:30 p.m.", True), ("7:00 pm - 10:30 pm", False),
    ("17:00 - 22:30", False), ("7 am to 10 pm", False), ("7 amazing things until 22:30", False),
])
def test_hours_in_the_usual_spellings(text, shown):
    assert _shows_hours(text, FACTS["hours"]) is shown
