import pytest

from app import paths
from app.analysis.mention_detector import detect_mentions
from app.brands import registry
from app.brands.registry import _space_variants, get_brand
from app.querysets.generator import generate_draft


@pytest.fixture(autouse=True)
def tmp_data_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)
    return tmp_path


def test_pilots_produce_about_twenty_distinct_unprompted_queries():
    for key in ("gajanan_vada_pav", "va_mayekar_opticians", "perfume_pilot"):
        brand = registry.get_brand(key)
        unprompted = [q.text for q in generate_draft(brand.params).queries if not q.is_brand_named]
        # Up to 20 slots (§3.3); repeats are dropped, so pilots land at 17-18 distinct questions.
        assert 15 <= len(unprompted) <= 20, key
        assert len(set(unprompted)) == len(unprompted), key
        assert brand.alias_table()[0].entity_id == "self"
        assert "lenskart" in registry.get_brand("va_mayekar_opticians").competitor_ids()


def test_create_brand_validates_and_persists(tmp_data_dir):
    for bad, msg in [
        ({"name": "", "category": "cafe", "cities": ["Pune"]}, "name"),
        ({"name": "x" * 81, "category": "cafe", "cities": ["Pune"]}, "80"),
        ({"name": "Chai Point", "category": " ", "cities": ["Pune"]}, "category"),
        ({"name": "Chai Point", "category": "cafe", "cities": []}, "cities"),
        ({"name": "Chai Point", "category": "cafe", "cities": ["Pune"], "competitors": [f"c{i}" for i in range(11)]}, "10"),
    ]:
        with pytest.raises(ValueError, match=msg):
            registry.create_brand(bad)

    brand = registry.create_brand(
        {"name": "Chai Point", "category": "cafe", "cities": ["Pune"], "competitors": ["Chaayos", "Starbucks"]}
    )
    assert brand.brand_key == "chai_point" and not brand.is_pilot
    assert brand.competitor_ids() == frozenset({"chaayos", "starbucks"})
    assert (tmp_data_dir / "brands.json").exists()
    assert registry.get_brand("chai_point").params.cities == ("Pune",)
    with pytest.raises(ValueError, match="already exists"):
        registry.create_brand({"name": "chai point", "category": "cafe", "cities": ["Pune"]})
    with pytest.raises(KeyError):
        registry.get_brand("nope")


def test_update_brand_keeps_key_and_preserves_tasks_use_cases(tmp_data_dir):
    registry.create_brand({
        "name": "Chai Point", "category": "cafe", "cities": ["Pune"],
        "competitors": ["Chaayos"], "tasks": ["cater a corporate meeting"], "use_cases": ["a quick tea break"],
    })

    updated = registry.update_brand("chai_point", {
        "name": "Chai Point Renamed",
        "category": "tea cafe",
        "cities": ["Pune", "Mumbai"],
        "audiences": ["students"],
        "competitors": ["Chaayos", "Starbucks"],
        "aliases": ["CP"],
        "jobs_to_be_done": ["get a hot chai quickly"],
    })

    assert updated.brand_key == "chai_point"  # never changes, even though the name did
    assert updated.name == "Chai Point Renamed"
    assert updated.params.category == "tea cafe"
    assert updated.params.cities == ("Pune", "Mumbai")
    assert updated.params.audiences == ("students",)
    assert updated.competitor_ids() == frozenset({"chaayos", "starbucks"})
    assert updated.self_aliases == ("Chai Point Renamed", "CP")
    assert updated.params.jobs_to_be_done == ("get a hot chai quickly",)
    # tasks/use_cases aren't part of the edit surface — carried over from creation.
    assert updated.params.tasks == ("cater a corporate meeting",)
    assert updated.params.use_cases == ("a quick tea break",)

    # get_brand reflects the change (no caching), still under the original key.
    assert registry.get_brand("chai_point").name == "Chai Point Renamed"
    with pytest.raises(KeyError):
        registry.get_brand("chai_point_renamed")


def test_update_brand_pilot_and_unknown_and_invalid(tmp_data_dir):
    with pytest.raises(registry.PilotBrandUpdateError):
        registry.update_brand("gajanan_vada_pav", {"name": "x", "category": "y", "cities": ["Mumbai"]})

    with pytest.raises(KeyError):
        registry.update_brand("does_not_exist", {"name": "x", "category": "y", "cities": ["Mumbai"]})

    registry.create_brand({"name": "Chai Point", "category": "cafe", "cities": ["Pune"], "competitors": ["Chaayos"]})
    with pytest.raises(ValueError, match="cities"):
        registry.update_brand("chai_point", {"name": "Chai Point", "category": "cafe", "cities": []})


def test_devanagari_only_names_get_a_stable_ascii_key(tmp_data_dir):
    brand = registry.create_brand(
        {"name": "शर्मा किराणा", "category": "किराणा दुकान", "cities": ["मुंबई"], "competitors": ["पटेल स्टोअर्स"]}
    )
    assert brand.brand_key.isascii() and brand.brand_key.startswith("u")
    assert registry.get_brand(brand.brand_key).name == "शर्मा किराणा"
    assert registry.slugify("शर्मा किराणा") == registry.slugify("  शर्मा   किराणा ")
    assert registry.slugify("Sharma Kirana") == "sharma_kirana"
    assert registry.slugify("!!!") == ""
    # Accents fold to their base letters instead of being dropped.
    assert registry.slugify("Café Mocha") == "cafe_mocha"
    assert registry.slugify("Crème Brûlée Co.") == "creme_brulee_co"


def test_a_damaged_brands_file_is_never_overwritten(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)
    spec = {"name": "First Cafe", "category": "cafe", "cities": ["Pune"]}
    registry.create_brand(spec)
    path = tmp_path / "brands.json"
    path.write_text(path.read_text(encoding="utf-8")[:-10], encoding="utf-8")
    damaged = path.read_bytes()
    assert all(b.is_pilot for b in registry.list_brands())  # the app still works
    for change in (
        lambda: registry.create_brand({**spec, "name": "Second Cafe"}),
        lambda: registry.update_brand("first_cafe", spec),
        lambda: registry.delete_brand("first_cafe"),
    ):
        with pytest.raises(paths.DamagedFileError):
            change()
    assert path.read_bytes() == damaged


def test_brands_created_at_the_same_moment_are_all_kept(tmp_path, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor

    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)
    names = [f"Cafe {i}" for i in range(12)]
    with ThreadPoolExecutor(12) as pool:
        list(pool.map(lambda n: registry.create_brand({"name": n, "category": "cafe", "cities": ["Pune"]}), names))
    assert {b.name for b in registry.list_brands() if not b.is_pilot} == set(names)


def _found(brand_key: str, text: str) -> set[str]:
    return {m.entity_id for m in detect_mentions(text, get_brand(brand_key).alias_table())}


@pytest.mark.parametrize("name", ["Ashok Vada\u202fPav", "Ashok\u202fVada\u202fPav", "Ashok\u00a0Vada Pav"])
def test_names_with_no_break_spaces_are_found(name):
    assert _found("gajanan_vada_pav", f"Try **{name}** first.") == {"ashok_vada_pav"}


def test_common_ai_spellings_of_rivals_are_found():
    assert _found("gajanan_vada_pav", "Aram Vada Pav (CST), or chains like Goli.") == {"aaram_vada_pav", "goli_vada_pav"}


def test_long_names_do_not_explode_the_alias_table():
    assert len(_space_variants("one two three four five six seven eight")) == 3
    assert _space_variants("Lenskart") == ("Lenskart",)
