import pytest

from app import paths
from app.brands import facts, registry, rivals
from app.querysets import custom
from app.tracking import store

PILOT = "gajanan_vada_pav"


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)
    return tmp_path


def test_facts_round_trip_and_questions_follow_what_is_confirmed():
    brand = registry.get_brand(PILOT)
    assert facts.for_check(brand) is None and facts.extra_queries(brand) == []
    before = custom.get_questions(brand)
    facts.save(PILOT, {"areas": ["Thane"], "prices": [{"item": "vada pav", "min": 20}], "closed_days": ["Sunday"]})
    assert facts.load(PILOT)["prices"] == [{"item": "vada pav", "min": 20.0, "max": 20.0}]
    after = custom.get_questions(brand)
    assert len(after["fact_questions"]) == 3
    # the frozen, scored set is untouched, so the trend baseline is too
    assert after["content_hash"] == before["content_hash"] and after["scored_count"] == before["scored_count"]
    facts.save(PILOT, {"areas": ["Thane"], "ask_in_checks": False})
    assert facts.extra_queries(brand) == [] and facts.for_check(brand)["areas"] == ["Thane"]


@pytest.mark.parametrize("bad", [
    {"hours": {"open": "7am", "close": "22:00"}},
    {"closed_days": ["Funday"]},
    {"prices": [{"item": "vada pav", "min": 30, "max": 20}]},
    {"prices": [{"item": "", "min": 30}]},
    {"services": [{"name": "delivery"}]},
    {"services": [{"name": "Delivery", "offered": True}, {"name": "delivery", "offered": False}]},
    {"address": "x" * 500},
])
def test_invalid_facts_are_refused(bad):
    with pytest.raises(ValueError):
        facts.save(PILOT, bad)


def test_a_corrupt_file_reads_as_nothing_confirmed(data_dir):
    (data_dir / "facts").mkdir()
    (data_dir / "facts" / f"{PILOT}.json").write_text("[1]")
    assert facts.kinds(facts.load(PILOT)) == []


def test_tracking_a_rival_on_a_pilot_keeps_its_questions_and_can_be_undone():
    before = registry.get_brand(PILOT)
    hash_before = custom.build_query_set(before)[0].content_hash
    after = registry.track_rival(PILOT, "Shree Samarth")
    assert after.competitor_ids() - before.competitor_ids() == {"shree_samarth"}
    assert custom.build_query_set(after)[0].content_hash == hash_before
    with pytest.raises(ValueError, match="already"):
        registry.track_rival(PILOT, "Shree Samarth")
    assert registry.untrack_rival(PILOT, "Shree Samarth") == before


def test_tracking_on_a_user_brand_edits_its_own_list_and_keeps_the_rest():
    registry.create_brand({"name": "Test Cafe", "category": "cafe", "cities": ["Thane"], "tasks": ["host a party"],
                           "competitors": ["A Cafe"]})
    rivals.dismiss("test_cafe", "B Cafe")
    brand = registry.track_rival("test_cafe", "B Cafe")
    assert brand.params.competitors == ("A Cafe", "B Cafe") and brand.params.tasks == ("host a party",)
    assert rivals.load("test_cafe") == {"tracked": [], "dismissed": []}
    assert registry.untrack_rival("test_cafe", "B Cafe").params.competitors == ("A Cafe",)


def test_the_competitor_limit_holds():
    for i in range(registry.MAX_COMPETITORS - 5):
        registry.track_rival(PILOT, f"Rival {i}")
    with pytest.raises(ValueError, match="at most"):
        registry.track_rival(PILOT, "One More")


def test_deleting_a_brand_removes_its_facts_and_choices(data_dir):
    registry.create_brand({"name": "Test Cafe", "category": "cafe", "cities": ["Thane"]})
    facts.save("test_cafe", {"areas": ["Thane"]})
    rivals.dismiss("test_cafe", "B Cafe")
    registry.delete_brand("test_cafe")
    assert not list(data_dir.glob("facts/*")) and not list(data_dir.glob("rivals/*"))
    assert store.load_snapshots("test_cafe") == []
