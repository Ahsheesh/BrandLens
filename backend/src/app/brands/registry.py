"""Brand registry (CONTRACT §2, PRD §13.2 Brand Setup, AC-1).

Pilot brands (PRD §9.2) are defined in code; user-created brands are persisted to
the `brands` table (DATABASE_URL set) or `DATA_DIR/brands.json`. A `BrandConfig` bundles the template parameters that drive
query-set generation with the alias table MentionDetector needs.
"""

from __future__ import annotations

import functools
import hashlib
import itertools
import json
import re
import threading
import unicodedata
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any

from app import db, paths
from app.analysis.mention_detector import has_devanagari
from app.analysis.types import DEVANAGARI_RULE, EntityAlias
from app.brands import rivals
from app.db import tables
from app.querysets.templates import BrandParams
from app.tracking import store

SELF_ENTITY_ID = "self"

_MAX_NAME_LEN = 80
MAX_COMPETITORS = 10
_MAX_LIST_ITEM_LEN = 120


# AI answers (Groq's above all) often put a no-break space inside a name, "Ashok Vada\u202fPav".
_SPACES = (" ", "\u00a0", "\u202f")
_MAX_SPACED_WORDS = 4  # 3 gaps = 27 spellings; longer names get one spelling per kind of space


def _space_variants(alias: str) -> tuple[str, ...]:
    """The alias as written, then the same name with no-break spaces.

    This lives in the alias table rather than in MentionDetector because every run stores the
    table it was measured with: old runs keep re-checking exactly as recorded, and new ones get
    a new comparability key."""
    words = alias.split(" ")
    gaps = len(words) - 1
    if len(words) > _MAX_SPACED_WORDS:
        return tuple(space.join(words) for space in _SPACES)
    return tuple(
        words[0] + "".join(space + word for space, word in zip(combo, words[1:], strict=True))
        for combo in itertools.product(_SPACES, repeat=gaps)
    )


@dataclass(frozen=True)
class BrandConfig:
    brand_key: str
    params: BrandParams
    self_aliases: tuple[str, ...]
    competitors: dict[str, tuple[str, ...]]  # competitor entity_id -> aliases (first = display name)
    is_pilot: bool

    @property
    def name(self) -> str:
        return self.params.brand

    def alias_table(self, extra: Mapping[str, Sequence[str]] | None = None) -> tuple[EntityAlias, ...]:
        """The names to look for. `extra` adds names per entity id (the language check's Hindi and
        Marathi ones). Any Devanagari name switches the whole table to the matching rule that
        understands that script; without one the table is exactly what it always was."""
        names = {SELF_ENTITY_ID: self.self_aliases, **self.competitors}
        names = {eid: (*aliases, *(extra or {}).get(eid, ())) for eid, aliases in names.items()}
        rule = DEVANAGARI_RULE if any(has_devanagari(a) for aliases in names.values() for a in aliases) else ""

        def spelled(aliases: tuple[str, ...]) -> tuple[str, ...]:
            # The Devanagari pattern allows any space by itself.
            return tuple(dict.fromkeys(
                v for alias in aliases for v in ((alias,) if has_devanagari(alias) else _space_variants(alias))
            ))

        return tuple(
            EntityAlias(eid, "self" if eid == SELF_ENTITY_ID else "competitor", spelled(aliases), rule)
            for eid, aliases in names.items()
        )

    def competitor_ids(self) -> frozenset[str]:
        return frozenset(self.competitors)

    def entity_names(self) -> dict[str, str]:
        names = {SELF_ENTITY_ID: self.params.brand}
        names.update({cid: aliases[0] for cid, aliases in self.competitors.items()})
        return names


def slugify(text: str) -> str:
    # NFKD splits accented letters into base letter + mark, so "Café Mocha" -> "cafe_mocha"
    # instead of "caf_mocha"; scripts with no ASCII equivalent fall through to the hash below.
    ascii_text = unicodedata.normalize("NFKD", text.casefold()).encode("ascii", "ignore").decode("ascii")
    slug = re.sub(r"[^a-z0-9]+", "_", ascii_text).strip("_")
    if not slug and any(ch.isalnum() for ch in text):
        # Names written only in Devanagari (or any non-Latin script) still need a stable,
        # URL- and filename-safe key: derive one from the name itself.
        slug = "u" + hashlib.sha1(" ".join(text.casefold().split()).encode("utf-8")).hexdigest()[:10]
    return slug


def _competitor_map(*alias_groups: tuple[str, ...]) -> dict[str, tuple[str, ...]]:
    return {slugify(group[0]): group for group in alias_groups}


def _pilot(
    brand_key: str, params: BrandParams, self_aliases: tuple[str, ...], competitors: dict[str, tuple[str, ...]]
) -> BrandConfig:
    params = BrandParams(
        brand=params.brand,
        category=params.category,
        audiences=params.audiences,
        competitors=tuple(aliases[0] for aliases in competitors.values()),
        jobs_to_be_done=params.jobs_to_be_done,
        cities=params.cities,
        tasks=params.tasks,
        use_cases=params.use_cases,
    )
    return BrandConfig(brand_key, params, self_aliases, competitors, is_pilot=True)


# PRD §9.2 pilot roster. Each produces 20 unprompted queries (weights 4/4/3/3/3/3, §3.3).
_PILOTS: tuple[BrandConfig, ...] = (
    _pilot(
        "gajanan_vada_pav",
        BrandParams(
            brand="Gajanan Vada Pav",
            category="vada pav outlet",
            audiences=("street food lovers", "office-goers", "students"),
            jobs_to_be_done=(
                "find a quick, tasty street food snack in Mumbai",
                "find the best vada pav near a railway station in Mumbai",
                "get a cheap and filling breakfast in Mumbai",
                "find authentic Maharashtrian street food",
            ),
            cities=("Mumbai",),
            tasks=(
                "cater street food for a small event",
                "supply vada pav for an office party",
                "set up a live vada pav counter at a wedding",
            ),
            use_cases=("a quick breakfast", "office party catering"),
        ),
        ("Gajanan Vada Pav", "Gajanan"),
        _competitor_map(
            ("Ashok Vada Pav", "Kirti College Vada Pav"),
            ("Aaram Vada Pav", "Aaram", "Aram Vada Pav", "Aram"),
            ("Graduate Vada Pav",),
            ("Jumbo King", "Jumboking"),
            ("Goli Vada Pav", "Goli"),
        ),
    ),
    _pilot(
        "va_mayekar_opticians",
        BrandParams(
            brand="V.A. Mayekar Opticians",
            category="optician",
            audiences=("families", "senior citizens", "working professionals", "school children"),
            jobs_to_be_done=(
                "get my eyes tested and buy new glasses",
                "find progressive lenses that suit me",
                "choose spectacle frames for my face shape",
                "get my child's eyesight checked",
            ),
            cities=("Mumbai",),
            tasks=(
                "do a proper eye test and make prescription glasses",
                "fit progressive lenses for my parents",
                "supply safety eyewear for my office staff",
            ),
            use_cases=("progressive lenses", "kids' glasses"),
        ),
        ("V.A. Mayekar Opticians", "V.A. Mayekar", "VA Mayekar", "Mayekar Opticians"),
        _competitor_map(
            ("Lenskart",),
            ("Titan Eye Plus", "Titan Eyeplus", "Titan Eye+"),
            ("GKB Opticals", "GKB"),
            ("Lawrence & Mayo", "Lawrence and Mayo"),
        ),
    ),
    _pilot(
        "perfume_pilot",
        BrandParams(
            # Placeholder: the pilot perfume brand's real name isn't in the docs yet (CONTRACT §2).
            brand="Local Perfume Brand",
            category="perfume brand",
            audiences=("young professionals", "gift shoppers", "college students", "men"),
            jobs_to_be_done=(
                "find a long-lasting perfume under 1000 rupees",
                "choose a perfume as a gift",
                "find a perfume that works in humid Mumbai weather",
                "pick a signature fragrance for daily office wear",
            ),
            cities=("Mumbai",),
            tasks=(
                "curate perfume gift hampers for a corporate event",
                "create a custom fragrance for my wedding",
                "supply perfumes as return gifts for a party",
            ),
            use_cases=("daily office wear", "gifting"),
        ),
        ("Local Perfume Brand",),
        _competitor_map(
            ("Bella Vita", "Bella Vita Organic"),
            ("The Man Company",),
            ("Wild Stone", "Wildstone"),
            ("Fogg",),
        ),
    ),
)

_PILOTS_BY_KEY: dict[str, BrandConfig] = {b.brand_key: b for b in _PILOTS}


# --- user-created brands ----------------------------------------------------------------


def _brands_path():
    return paths.DATA_DIR / "brands.json"


# One read-change-write of brands.json at a time.
_FILE_LOCK = threading.RLock()


def _locked(fn):
    @functools.wraps(fn)
    def wrapper(*args, **kwargs):
        with _FILE_LOCK:
            return fn(*args, **kwargs)

    return wrapper


def _specs_for_update() -> list[dict]:
    """The stored specs, for a caller about to rewrite the file. Unlike `_load_user_specs`, which
    lets the app keep showing the pilot brands, this refuses to continue on a damaged file."""
    path = _brands_path()
    if db.enabled() or not path.exists():
        return _load_user_specs()
    return read_brands_file(path)


def read_brands_file(path) -> list[dict]:
    """Every spec in the file; `paths.DamagedFileError` unless all of it is readable."""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except ValueError as exc:  # invalid JSON or invalid UTF-8
        raise paths.DamagedFileError(path) from exc
    if not isinstance(data, list) or not all(isinstance(d, dict) and d.get("brand_key") for d in data):
        raise paths.DamagedFileError(path)
    return data


def _write_specs(specs: list[dict]) -> None:
    path = _brands_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(specs, indent=2, ensure_ascii=False), encoding="utf-8")
    tmp.replace(path)


def _load_user_specs() -> list[dict]:
    if db.enabled():
        return tables.brand_specs()
    path = _brands_path()
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return []
    return [d for d in data if isinstance(d, dict) and d.get("brand_key")] if isinstance(data, list) else []


def _config_from_spec(spec: dict) -> BrandConfig:
    name = spec["name"]
    category = spec["category"]
    competitors = _competitor_map(*[(c,) for c in spec.get("competitors", [])])
    self_aliases = tuple(dict.fromkeys([name, *spec.get("aliases", [])]))
    params = BrandParams(
        brand=name,
        category=category,
        audiences=tuple(spec.get("audiences") or ("everyday customers",)),
        competitors=tuple(aliases[0] for aliases in competitors.values()),
        jobs_to_be_done=tuple(spec.get("jobs_to_be_done") or (f"find a good {category}",)),
        cities=tuple(spec["cities"]),
        tasks=tuple(spec.get("tasks") or (f"help me choose a {category}",)),
        use_cases=tuple(spec.get("use_cases") or ()),
    )
    return BrandConfig(spec["brand_key"], params, self_aliases, competitors, is_pilot=False)


def _clean_list(spec: dict, field: str, *, required: bool = False, max_items: int | None = None) -> list[str]:
    raw = spec.get(field)
    if raw is None:
        raw = []
    if isinstance(raw, str):
        raw = [raw]
    if not isinstance(raw, (list, tuple)):
        raise ValueError(f"'{field}' must be a list of strings")
    items: list[str] = []
    for item in raw:
        if not isinstance(item, str):
            raise ValueError(f"'{field}' must be a list of strings")
        item = item.strip()
        if not item:
            continue
        if len(item) > _MAX_LIST_ITEM_LEN:
            raise ValueError(f"'{field}' entries must be at most {_MAX_LIST_ITEM_LEN} characters")
        if item not in items:
            items.append(item)
    if required and not items:
        raise ValueError(f"'{field}' needs at least one non-empty entry")
    if max_items is not None and len(items) > max_items:
        raise ValueError(f"'{field}' can have at most {max_items} entries (got {len(items)})")
    return items


def _validate_spec(spec: Any) -> dict:
    if not isinstance(spec, dict):
        raise ValueError("Brand spec must be an object")
    name = spec.get("name")
    if not isinstance(name, str) or not name.strip():
        raise ValueError("'name' is required and must be a non-empty string")
    name = " ".join(name.split())
    if len(name) > _MAX_NAME_LEN:
        raise ValueError(f"'name' must be at most {_MAX_NAME_LEN} characters (got {len(name)})")
    category = spec.get("category")
    if not isinstance(category, str) or not category.strip():
        raise ValueError("'category' is required and must be a non-empty string")
    category = " ".join(category.split())
    if len(category) > _MAX_NAME_LEN:
        raise ValueError(f"'category' must be at most {_MAX_NAME_LEN} characters")

    brand_key = slugify(name)
    if not brand_key:
        raise ValueError("'name' must contain at least one letter or digit")

    competitors = _clean_list(spec, "competitors", max_items=MAX_COMPETITORS)
    if any(c.casefold() == name.casefold() for c in competitors):
        raise ValueError("A brand cannot list itself as a competitor")
    if len({slugify(c) for c in competitors}) != len(competitors) or not all(slugify(c) for c in competitors):
        raise ValueError("Competitor names must be distinct and contain at least one letter or digit")

    return {
        "brand_key": brand_key,
        "name": name,
        "category": category,
        "cities": _clean_list(spec, "cities", required=True, max_items=10),
        "audiences": _clean_list(spec, "audiences", max_items=10),
        "competitors": competitors,
        "aliases": _clean_list(spec, "aliases", max_items=10),
        "jobs_to_be_done": _clean_list(spec, "jobs_to_be_done", max_items=10),
        "tasks": _clean_list(spec, "tasks", max_items=10),
        "use_cases": _clean_list(spec, "use_cases", max_items=10),
    }


# --- public API -----------------------------------------------------------------------


def _pilot_config(brand: BrandConfig) -> BrandConfig:
    """A pilot plus the rivals added to it from rival discovery. Its built-in setup is code, so
    the additions live in `app.brands.rivals`; they go last, which keeps its questions unchanged."""
    added = [n for n in rivals.load(brand.brand_key)["tracked"] if slugify(n) not in brand.competitors]
    if not added:
        return brand
    competitors = {**brand.competitors, **_competitor_map(*[(n,) for n in added])}
    params = replace(brand.params, competitors=tuple(aliases[0] for aliases in competitors.values()))
    return replace(brand, params=params, competitors=competitors)


def list_brands() -> list[BrandConfig]:
    """Pilots first, then user-created brands in creation order."""
    brands = [_pilot_config(b) for b in _PILOTS]
    for spec in _load_user_specs():
        if spec["brand_key"] in _PILOTS_BY_KEY:
            continue
        try:
            brands.append(_config_from_spec(spec))
        except (KeyError, TypeError):
            continue  # skip a hand-corrupted entry rather than breaking the whole listing
    return brands


def get_brand(brand_key: str) -> BrandConfig:
    if brand_key in _PILOTS_BY_KEY:
        return _pilot_config(_PILOTS_BY_KEY[brand_key])
    for brand in list_brands():
        if brand.brand_key == brand_key:
            return brand
    raise KeyError(brand_key)


class PilotBrandDeleteError(ValueError):
    """Raised when the caller tries to delete one of the built-in sample (pilot) brands."""


@_locked
def delete_brand(brand_key: str) -> None:
    """Remove a user-created brand's spec plus its stored runs/snapshots and saved
    question list. Raises `PilotBrandDeleteError` for one of the built-in pilots (they
    are not deletable) and `KeyError` if no such user brand spec exists."""
    if brand_key in _PILOTS_BY_KEY:
        raise PilotBrandDeleteError(brand_key)

    specs = _specs_for_update()
    remaining = [s for s in specs if s["brand_key"] != brand_key]
    if len(remaining) == len(specs):
        raise KeyError(brand_key)

    if db.enabled():
        tables.delete_brand(brand_key)
    else:
        _write_specs(remaining)
    store.delete_brand_data(brand_key)


@_locked
def create_brand(spec: dict) -> BrandConfig:
    """Validate (AC-1), persist to DATA_DIR/brands.json and return the new brand.
    Raises ValueError with a human-readable message on invalid input or a duplicate key."""
    clean = _validate_spec(spec)
    existing = {b.brand_key for b in list_brands()}
    duplicate = ValueError(f"A brand named {clean['name']!r} already exists (key {clean['brand_key']!r})")
    if clean["brand_key"] in existing:
        raise duplicate

    if db.enabled():
        if not tables.insert_brand(clean):
            raise duplicate
    else:
        _write_specs([*_specs_for_update(), clean])
    return _config_from_spec(clean)


class PilotBrandUpdateError(ValueError):
    """Raised when the caller tries to edit one of the built-in sample (pilot) brands."""


@_locked
def update_brand(brand_key: str, spec: dict) -> BrandConfig:
    """Edit a user-created brand's setup in place: validated exactly like `create_brand`
    (AC-1), but `brand_key` never changes even when `spec["name"]` does — it stays the
    stable identifier used by stored snapshots, saved questions and the recommendation
    board. `tasks`/`use_cases` aren't part of the edit surface (PRD's brand-details UI
    doesn't expose them), so whatever was last saved for them is carried over unchanged.

    Raises `PilotBrandUpdateError` for a pilot brand, `KeyError` if `brand_key` isn't a
    user-created brand, or `ValueError` with a human-readable message on invalid input.
    """
    if brand_key in _PILOTS_BY_KEY:
        raise PilotBrandUpdateError(brand_key)

    specs = _specs_for_update()
    existing = next((s for s in specs if s["brand_key"] == brand_key), None)
    if existing is None:
        raise KeyError(brand_key)

    clean = _validate_spec(spec)
    clean["brand_key"] = brand_key  # stable identifier — never derived from the (possibly new) name
    clean["tasks"] = existing.get("tasks", [])
    clean["use_cases"] = existing.get("use_cases", [])

    if db.enabled():
        tables.update_brand(clean)
    else:
        _write_specs([clean if s["brand_key"] == brand_key else s for s in specs])
    return _config_from_spec(clean)


def _full_spec(brand_key: str) -> dict:
    return next(s for s in _load_user_specs() if s["brand_key"] == brand_key)


def track_rival(brand_key: str, name: str) -> BrandConfig:
    """Start tracking a discovered rival. A user brand gets it in its own competitor list; a pilot
    in its rival overlay. ValueError when it is already tracked, invalid, or the list is full."""
    brand = get_brand(brand_key)
    name = " ".join(name.split())
    if not name or not slugify(name) or len(name) > _MAX_NAME_LEN:
        raise ValueError("That isn't a usable business name")
    if slugify(name) in brand.competitors or name.casefold() in {a.casefold() for a in brand.self_aliases}:
        raise ValueError(f"{name} is already tracked")
    if len(brand.competitors) >= MAX_COMPETITORS:
        raise ValueError(f"You can track at most {MAX_COMPETITORS} rivals. Remove one first")
    if brand.is_pilot:
        rivals.track(brand_key, name)
    else:
        spec = _full_spec(brand_key)
        update_brand(brand_key, {**spec, "competitors": [*spec.get("competitors", []), name]})
        rivals.reset(brand_key, name)
    return get_brand(brand_key)


def untrack_rival(brand_key: str, name: str) -> BrandConfig:
    """Undo `track_rival` or a dismissal. Rivals from the brand's original setup stay."""
    brand = get_brand(brand_key)
    if not brand.is_pilot and slugify(name) in brand.competitors:
        spec = _full_spec(brand_key)
        kept = [c for c in spec.get("competitors", []) if slugify(c) != slugify(name)]
        update_brand(brand_key, {**spec, "competitors": kept})
    rivals.reset(brand_key, name)
    return get_brand(brand_key)
