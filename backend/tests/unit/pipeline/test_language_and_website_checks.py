import pytest

from app import paths
from app.analysis.mention_detector import detect_mentions
from app.analysis.types import EntityAlias
from app.brands import facts, registry
from app.collection.sources.page_reader import PageReader, PageResult, RobotsFile
from app.collection.types import CollectionResult, QuotaExhausted
from app.orchestration import quota
from app.pipeline import language_check
from app.pipeline.language_check import run_language_check
from app.pipeline.website_check import clean_address, run_website_check
from app.querysets import languages
from app.tracking import store
from app.tracking.check_store import language_store, website_store

BRAND = "gajanan_vada_pav"


@pytest.fixture(autouse=True)
def data(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)


class Fake:
    model = "fake-1"

    def __init__(self, stop_after=10_000):
        self.asked, self.stop_after = [], stop_after

    def query(self, prompt, params):
        if len(self.asked) >= self.stop_after:
            raise QuotaExhausted()
        self.asked.append(prompt)
        return CollectionResult("fake", "llm", "fake-1", "1. Gajanan\n2. गजाननचा वडापाव", 1)


def test_an_offline_check_is_complete_repeatable_and_can_be_recomputed():
    first, second = run_language_check(BRAND, samples=2), run_language_check(BRAND, samples=2)
    n = len(first["questions"])
    assert first["counts"] == {"asked": 6 * n, "answers": 6 * n, "failed": 0, "unapproved_translations": 2 * n, "questions_left_out": 0}
    assert first["languages"] == second["languages"] and first["contrasts"] == second["contrasts"]
    table = tuple(EntityAlias.from_row(r) for r in first["alias_table"])
    answers = language_store.load_answers(BRAND, first["check_id"])
    assert all([m.entity_id for m in detect_mentions(a["response_text"], table)] == [m["entity_id"] for m in a["mentions"]] for a in answers)
    assert store.load_snapshots(BRAND) == []  # not a tracking run


def test_a_check_cut_short_keeps_whole_sets_and_rotates_the_language_order():
    fake = Fake(stop_after=30)
    r = run_language_check(BRAND, provider=fake)
    assert r["status"] == "partial" and r["stopped_early"]
    assert [c["questions"] for c in r["contrasts"]] == [10, 10]
    concepts = languages.concepts(registry.get_brand(BRAND))
    assert [fake.asked[3 * i] for i in range(3)] == [concepts[i].texts[lang] for i, lang in enumerate(("en", "hi", "mr"))]


def test_reasons_not_to_start(monkeypatch):
    brand = registry.get_brand(BRAND)
    assert "1 to 3" in language_check.why_not(brand, "synthetic", 4)
    with pytest.raises(ValueError):
        language_check.why_not(brand, "qwen", 1)
    monkeypatch.setenv("GROQ_API_KEY", "k")
    monkeypatch.setattr(quota, "daily_request_limit", lambda _: 100)
    assert language_check.why_not(brand, "groq", 1) is None
    assert "needs 153 requests" in language_check.why_not(brand, "groq", 3)
    new = registry.create_brand({"name": "Chai Corner", "category": "tea stall", "cities": ["Pune"]})
    assert "Devanagari" in language_check.why_not(new, "synthetic", 1)


class Site:
    def __init__(self, pages, robots=RobotsFile("missing")):
        self.pages, self._robots, self.asked = pages, robots, []

    def read(self, url):
        self.asked.append(url)
        return self.pages.get(url) or PageResult("failed", url, url, None)

    def robots(self, url):
        return self._robots


def page(url, html):
    return PageResult("ok", url, url, 200, html=html)


def by_check(record):
    return {f["check"]: f["status"] for f in record["findings"]}


def test_the_practice_site_shows_the_problems_without_any_network():
    facts.save(BRAND, {"areas": ["Thane"], "hours": {"open": "07:00", "close": "22:00"}})
    r = run_website_check(BRAND)
    found = by_check(r)
    assert r["data_origin"] == "synthetic" and len(r["pages"]) == 2
    assert (found["crawlers_search"], found["crawlers_training"], found["markup"]) == ("problem", "info", "warning")
    assert (found["name"], found["address"], found["hours"]) == ("ok", "ok", "problem")
    assert website_store.load_all(BRAND) == [r]
    store.delete_brand_data(BRAND)
    assert website_store.load_all(BRAND) == []


def test_reads_the_contact_page_but_never_judges_another_site():
    home, contact = "https://shop.example/", "https://shop.example/contact"
    site = Site({home: page(home, '<a href="/contact">Contact</a><a href="/about">About</a>'),
                 contact: page(contact, "Gajanan Vada Pav"),
                 "https://shop.example/about": PageResult("ok", "https://shop.example/about", "https://else.example/", 200, html="x")})
    r = run_website_check(BRAND, url="shop.example/", reader=site)
    assert by_check(r)["name"] == "ok" and [p["url"] for p in r["pages"]] == [home, contact, "https://else.example/"]


def test_falls_back_to_http_only_when_no_scheme_was_typed():
    http = "http://shop.example"
    r = run_website_check(BRAND, url="shop.example", reader=Site({http: page(http, "hi")}))
    assert r["final_url"] == http and by_check(r)["https"] == "problem"
    assert by_check(run_website_check(BRAND, url="https://shop.example", reader=Site({http: page(http, "hi")})))["reachable"] == "problem"


@pytest.mark.parametrize("url", ["", "localhost", "ftp://a.example", "a b.example", "http://u:p@a.example", "http://a.example:x/", "http://[::1"])
def test_addresses_that_are_not_websites(url):
    with pytest.raises(ValueError, match="address of a website"):
        clean_address(url)


@pytest.mark.parametrize("address", ["10.0.0.5", "127.0.0.1", "169.254.169.254", "::1", "64:ff9b::a00:5"])
def test_a_name_that_leads_to_a_private_address_is_never_contacted(address):
    class Dial:
        def connect_tcp(self, *a, **k):
            raise AssertionError("must not connect")

    r = run_website_check(BRAND, url="http://shop.example/", reader=PageReader(resolve=lambda h, p: [address], dial=Dial()))
    assert (r["findings"][0]["status"], r["findings"][0]["detail"]["reason"]) == ("problem", "blocked")
    assert r["robots_state"] == "blocked" and address not in str(r)
