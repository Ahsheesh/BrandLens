import json

import pytest

from app import paths
from app.brands.registry import get_brand
from app.collection.sources import web_search
from app.collection.sources.page_reader import PageResult
from app.collection.sources.web_search import Citation, SearchAnswer
from app.distribution import service
from app.orchestration import quota
from app.pipeline import source_check
from app.pipeline.source_check import run_source_check
from app.querysets import custom
from app.tracking import board, store
from app.tracking.check_store import source_store

BRAND = "gajanan_vada_pav"
LIST = "https://www.guide.example/best?utm_source=x"


@pytest.fixture(autouse=True)
def _data(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)


class Search:
    """Answers question i with `answers(i)`: a SearchAnswer, or an exception to raise."""

    provider_id = "groq-search"

    def __init__(self, answers):
        self._answers = answers
        self.asked = []

    def pace_seconds(self):
        return 0.0

    def ask(self, question, context, *, attempt=1):
        self.asked.append(question)
        out = self._answers(len(self.asked) - 1)
        if isinstance(out, Exception):
            raise out
        return out


class Reader:
    def __init__(self, pages):
        self.pages = pages
        self.read_urls = []

    def read(self, url):
        self.read_urls.append(url)
        html = self.pages.get(url)
        return PageResult("robots", url, url) if html is None else PageResult("ok", url, url, 200, html=html)


@pytest.fixture
def run(monkeypatch):
    monkeypatch.setattr(source_check, "why_not", lambda *a: None)

    def go(answers, pages=(), **kw):
        search, reader = Search(answers), Reader(dict(pages))
        return run_source_check(BRAND, provider_id="groq-search", provider=search, reader=reader, **kw), search, reader

    return go


def cites(*urls, text="Try Ashok Vada Pav."):
    return SearchAnswer(text, "m-1", 1, tuple(Citation(u, "Guide", 0, 3) for u in urls))


def test_a_cited_page_that_names_rivals_but_not_the_brand_becomes_one_fixable_gap(run):
    urls = [LIST, "https://guide.example/best/"]  # two ways of writing one address
    check, _, reader = run(lambda i: cites(urls[i % 2]), {"https://www.guide.example/best": "<title>Best</title><p>Ashok Vada Pav</p>"})
    [page] = check["pages"]
    assert reader.read_urls == ["https://www.guide.example/best"]  # as cited: some sites only answer on "www."
    assert (page["influence"], page["status"], page["title"]) == (1.0, "gap", "Best")
    [gap], [rec] = check["gaps"], check["recommendations"]
    assert page["gap_id"] == gap["gap_id"] == rec["gap_id"]
    assert page["recommendation_id"] == rec["recommendation_id"] and rec["action"] == "get_listed_on_page"
    assert set(rec["evidence_refs"]) <= {a["observation_id"] for a in source_store.load_answers(BRAND, check["check_id"])}
    assert "Ashok Vada Pav" in page["excerpt"]


def test_an_unread_page_is_reported_and_never_called_a_gap(run):
    check, _, _ = run(lambda i: cites(LIST))
    assert (check["pages"][0]["status"], check["pages"][0]["read_status"]) == ("unread", "robots")
    assert check["gaps"] == [] and check["recommendations"] == []


def test_answers_without_pages_still_count_towards_influence(run):
    n = source_check.question_count(get_brand(BRAND))
    check, _, _ = run(lambda i: cites(LIST) if i == 0 else SearchAnswer("No idea 【1†L2】", "m-1", 0, unmapped_markers=1))
    assert check["pages"][0]["influence"] == pytest.approx(1 / n, abs=1e-6)
    assert check["counts"]["answers_with_unmapped_marks"] == n - 1
    assert check["counts"]["answers_that_searched"] == 1


def test_it_stops_after_three_failures_in_a_row_and_keeps_what_it_has(run):
    check, search, _ = run(lambda i: cites(LIST) if i < 2 else ValueError("secret detail"))
    assert (len(search.asked), check["counts"]["answers"], check["counts"]["failed"]) == (5, 2, 3)
    assert check["status"] == "partial" and "secret" not in json.dumps(check)


def test_nothing_is_saved_when_no_question_was_answered(run):
    with pytest.raises(RuntimeError):
        run(lambda i: ValueError())
    assert source_store.load_all(BRAND) == []


def test_only_the_most_cited_pages_are_read(run, monkeypatch):
    monkeypatch.setattr(source_check, "MAX_PAGES_READ", 1)
    check, _, reader = run(lambda i: cites(LIST, f"https://once.example/{i}"))
    assert len(reader.read_urls) == 1
    assert {p["read_status"] for p in check["pages"][1:]} == {"not_read"}


def test_cells_have_the_shape_of_a_tracking_run(run):
    check, _, _ = run(lambda i: cites(LIST), samples=2)
    cell = check["cells"][0]
    assert set(cell) >= {"q", "provider", "model", "intent", "n", "answered", "excluded", "e", "h2h"}
    assert (cell["provider"], cell["n"]) == ("groq-search", 2)


def test_the_demo_is_repeatable_labelled_and_touches_no_run():
    first, second = run_source_check(BRAND), run_source_check(BRAND)
    assert first["data_origin"] == "synthetic"
    assert first["pages"] == [{**p, "read_at": q["read_at"]} for p, q in zip(second["pages"], first["pages"], strict=True)]
    assert all(".example" in p["url"] for p in first["pages"])
    assert {p["status"] for p in first["pages"]} >= {"gap", "names_you", "unread", "rival_page"}
    assert store.load_snapshots(BRAND) == []
    for a in source_store.load_answers(BRAND, first["check_id"]):
        assert all(a["response_text"][c["start"]:c["end"]].startswith("[") for c in a["citations"])


@pytest.mark.parametrize("key", ["gajanan_vada_pav", "va_mayekar_opticians", "perfume_pilot"])
def test_every_pilot_brand_has_a_demo_with_something_to_fix(key):
    assert run_source_check(key)["recommendations"]


def test_fix_this_opens_a_campaign_about_that_page_and_leaves_the_board_alone(monkeypatch):
    monkeypatch.setattr("app.distribution.copywriter.resolve_copy_provider", lambda *a: None)
    monkeypatch.setenv("IMAGE_PROVIDERS", "template")
    check = run_source_check(BRAND)
    page = next(p for p in check["pages"] if p["status"] == "gap")
    campaign, _ = service.create_campaign(BRAND, page["recommendation_id"])
    assert campaign.gap_id == page["gap_id"]
    email = next(d for d in campaign.deliverables if d.kind == "outreach_email")
    assert page["url"] in email.body and "Gajanan Vada Pav" in email.body
    assert board.load_board(BRAND)["cards"] == {}


def test_a_check_that_does_not_fit_todays_limit_is_refused_before_it_starts(monkeypatch):
    monkeypatch.setattr(web_search, "is_configured", lambda s: True)
    monkeypatch.setattr(quota, "daily_request_limit", lambda pid: 100)
    monkeypatch.setattr(quota, "sent_today", lambda ids, now: dict.fromkeys(ids, 95))
    brand = get_brand(BRAND)
    assert "only 5 of today's 100" in source_check.why_not(brand, "groq-search", 1)
    assert source_check.why_not(brand, "demo", 1) is None
    assert custom.get_questions(brand)["scored_count"] > 5


def test_deleting_a_brands_data_deletes_its_checks():
    run_source_check(BRAND)
    store.delete_brand_data(BRAND)
    assert source_store.load_all(BRAND) == []
