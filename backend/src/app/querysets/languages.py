"""One question in three languages: which Hindi and Marathi versions a language check asks, and the
names it looks for in Devanagari (`app.brands.documents`, kind "languages").

A translation belongs to the exact English question (its key is `question_key(English text)`), so
editing the English drops the old translation instead of pairing two different questions. Until
someone approves it, a translation is counted and shown as unapproved. `translations.py` holds the
AI-written drafts for the pilot brands; what an owner saves takes their place.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any

from app.analysis.mention_detector import detect_mentions, has_devanagari
from app.analysis.types import EntityAlias
from app.analysis.visibility import question_key
from app.brands import documents
from app.brands.registry import SELF_ENTITY_ID, BrandConfig
from app.querysets import custom, translations

TRANSLATED = ("hi", "mr")
MAX_NAMES = 8
MAX_NAME_LEN = 80
AI_DRAFT, OWNER = "ai_draft", "owner"


@dataclass(frozen=True)
class Concept:
    """One question in every language."""

    concept_id: str
    intent_type: str
    texts: dict[str, str]  # language -> question


def _saved(brand_key: str) -> dict[str, Any]:
    data = documents.load(documents.LANGUAGES, brand_key) or {}
    return {
        "names": data["names"] if isinstance(data.get("names"), dict) else None,
        "translations": data["translations"] if isinstance(data.get("translations"), dict) else {},
        "updated_at": data.get("updated_at"),
    }


def names(brand: BrandConfig) -> dict[str, tuple[str, ...]]:
    """Devanagari names per entity: the owner's list once saved, else the drafts for a pilot."""
    saved = _saved(brand.brand_key)["names"]
    source = translations.NAMES.get(brand.brand_key, {}) if saved is None else saved
    return {eid: tuple(source.get(eid) or ()) for eid in brand.entity_names()}


def alias_table(brand: BrandConfig) -> tuple[EntityAlias, ...]:
    return brand.alias_table(names(brand))


def _draft(english: str, lang: str) -> str:
    pair = translations.DRAFTS.get(english)
    return pair[TRANSLATED.index(lang)] if pair else ""


def get(brand: BrandConfig) -> dict[str, Any]:
    """Every question a run would score, with its translations and why it can't be asked yet:
    `problem` is None (ready), "missing" or "names_brand"."""
    saved = _saved(brand.brand_key)
    table = alias_table(brand)
    questions = []
    for query in custom.build_query_set(brand)[1]:
        key = question_key(query.text)
        row = {}
        for lang in TRANSLATED:
            stored = (saved["translations"].get(key) or {}).get(lang)
            draft = _draft(query.text, lang)
            row[lang] = stored or {"text": draft, "source": AI_DRAFT if draft else OWNER, "approved": False}
        texts = [query.text, *(row[lang]["text"] for lang in TRANSLATED)]
        if not all(texts):
            problem = "missing"
        elif any(m.entity_id == SELF_ENTITY_ID for t in texts for m in detect_mentions(t, table)):
            problem = "names_brand"  # only unprompted questions are measured (PRD §10.1)
        else:
            problem = None
        questions.append({"concept_id": key, "intent_type": query.intent_type, "en": query.text, **row, "problem": problem})
    ready = [q for q in questions if q["problem"] is None]
    entity_names = names(brand)
    return {
        "questions": questions,
        "names": [
            {"entity_id": eid, "label": label, "names": list(entity_names[eid])} for eid, label in brand.entity_names().items()
        ],
        "ready_count": len(ready),
        "unapproved_count": sum(not q[lang]["approved"] for q in ready for lang in TRANSLATED),
        "updated_at": saved["updated_at"],
    }


def concepts(brand: BrandConfig) -> list[Concept]:
    """The questions ready to be asked in all three languages."""
    return [
        Concept(q["concept_id"], q["intent_type"], {"en": q["en"], **{lang: q[lang]["text"] for lang in TRANSLATED}})
        for q in get(brand)["questions"] if q["problem"] is None
    ]


def save(brand: BrandConfig, body: dict[str, Any]) -> dict[str, Any]:
    """Save the names and translations sent (whole lists). ValueError with a message safe to show."""
    known = set(brand.entity_names())
    clean_names: dict[str, list[str]] = {}
    for row in body["names"]:
        if row["entity_id"] not in known:
            raise ValueError("That business is not on this brand's list")
        values = list(dict.fromkeys(" ".join(n.split()) for n in row["names"] if n.strip()))
        if len(values) > MAX_NAMES or any(len(n) > MAX_NAME_LEN for n in values):
            raise ValueError(f"Give at most {MAX_NAMES} names per business, each up to {MAX_NAME_LEN} characters")
        if not all(has_devanagari(n) and sum(ch.isalpha() for ch in n) >= 2 for n in values):
            raise ValueError("Write these names in Devanagari letters, with at least two letters each")
        clean_names[row["entity_id"]] = values

    current = get(brand)
    before = {q["concept_id"]: q for q in current["questions"]}
    stored: dict[str, dict[str, Any]] = {}
    for row in body["translations"]:
        question = before.get(row["concept_id"])
        if question is None:
            continue  # the English question was edited in another tab: nothing to attach this to
        entry = {}
        for lang in TRANSLATED:
            text = " ".join(row[lang]["text"].split())
            if len(text) > custom.MAX_TEXT_LEN:
                raise ValueError(f"A question can have at most {custom.MAX_TEXT_LEN} characters")
            if text and not has_devanagari(text):
                raise ValueError("Write the Hindi and Marathi questions in Devanagari letters")
            source = question[lang]["source"] if text == question[lang]["text"] else row[lang].get("source") or OWNER
            entry[lang] = {"text": text, "source": source, "approved": bool(text and row[lang]["approved"])}
        stored[row["concept_id"]] = entry
    documents.save(documents.LANGUAGES, brand.brand_key, {
        "names": clean_names, "translations": stored, "updated_at": datetime.now(UTC).isoformat(),
    })
    return get(brand)
