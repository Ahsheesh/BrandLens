"""Recommendation board storage (PRD §11.4: approve / reject / save-for-later): one document per
brand (`app.brands.documents`, kind "boards").

Shape validation (columns, `updated_at`) happens in the Pydantic `BoardState`/`BoardCardState`
schemas at the API layer; the limits below (card count, key length) aren't expressible as
simple field constraints on a dict, so they're checked here instead.
"""

from __future__ import annotations

import logging
import threading
from collections.abc import Callable
from pathlib import Path

from app.brands import documents

MAX_CARDS = 500
MAX_KEY_LEN = 300

# Serialises board writes within this process: the API's PUT and the Campaign Studio's
# automatic card moves (service._set_board_column) both write the same file, and a
# load-modify-save racing another write would silently drop one of the moves.
_LOCK = threading.RLock()


def board_path(brand_key: str) -> Path:
    return documents.path_for(documents.BOARDS, brand_key)


def _empty(brand_key: str) -> dict:
    return {"brand_key": brand_key, "cards": {}}


def load_board(brand_key: str) -> dict:
    """The stored board, or an empty one (`cards: {}`) if nothing was ever saved. A
    corrupt file falls back to empty rather than breaking the page."""
    cards = (documents.load(documents.BOARDS, brand_key) or {}).get("cards")
    if not isinstance(cards, dict):
        return _empty(brand_key)
    return {"brand_key": brand_key, "cards": cards}


def validate_cards(cards: dict) -> None:
    """Raises ValueError (surfaced as a 422) for limits a Pydantic field type can't express
    on a dict: too many cards, or a card key that's unreasonably long."""
    if len(cards) > MAX_CARDS:
        raise ValueError(f"A board can have at most {MAX_CARDS} cards (got {len(cards)})")
    for key in cards:
        if not isinstance(key, str) or not key:
            raise ValueError("Card keys must be non-empty strings")
        if len(key) > MAX_KEY_LEN:
            raise ValueError(f"Card key is too long (at most {MAX_KEY_LEN} characters): {key[:40]!r}…")


def _notify_ledger(brand_key: str, before: dict, after: dict, context: dict | None) -> None:
    """Cards entering / leaving "done" open / close impact-ledger entries. Best-effort: the
    board save has already succeeded and must never fail because of the ledger."""
    try:
        from app.tracking import impact_ledger

        impact_ledger.on_board_change(brand_key, before, after, context)
    except Exception:
        logging.getLogger(__name__).warning("Impact ledger not updated for %s", brand_key, exc_info=True)


def save_board(brand_key: str, cards: dict, *, context: dict | None = None) -> dict:
    """Validate and persist in one step (`app.brands.documents`). Returns the stored state, same shape as `load_board`.

    Every save also tells the impact ledger which cards entered or left "done" (`context`:
    {"source": "board" | "campaign", "campaign_id"?}); this is the single choke point both the
    board API and Campaign Studio's automatic moves go through."""
    validate_cards(cards)
    payload = {"brand_key": brand_key, "cards": cards}
    with _LOCK:
        before = load_board(brand_key)["cards"]
        documents.save(documents.BOARDS, brand_key, payload)
        _notify_ledger(brand_key, before, cards, context)
    return payload


def update_board(brand_key: str, fn: Callable[[dict], dict | None], *, context: dict | None = None) -> dict:
    """Load, change and save the board as one step with respect to other board writes in this
    process. `fn` gets a copy of the cards and returns the new cards, or None for no change.
    Returns the stored state."""
    with _LOCK:
        state = load_board(brand_key)
        cards = fn(dict(state["cards"]))
        if cards is None:
            return state
        return save_board(brand_key, cards, context=context)


def delete_board(brand_key: str) -> None:
    """Remove the brand's saved board, if any. Idempotent, like `store.delete_brand_data`."""
    documents.delete(documents.BOARDS, brand_key)
