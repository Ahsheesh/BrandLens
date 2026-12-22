"""What a request would cost at the provider's published list price — pure, no I/O.

An estimate, never a bill: on a free tier nothing is charged, and discounts (batch, cached input)
are ignored. A model that is not in the table has no known price, so its cost is None and callers
report it as unpriced instead of counting it as zero.

Prices are US dollars per million tokens for text, standard tier, read from each provider's
pricing page on 2026-12-22:
  Gemini     https://aistudio.google.com/docs/pricing (output price includes thinking tokens)
  Groq       https://console.groq.com/docs/models.md
  OpenAI     https://developers.openai.com/api/docs/pricing.md
  Anthropic  https://platform.claude.com/en/docs/about-claude/pricing
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from datetime import date

PRICES_CHECKED = date(2026, 12, 22)


@dataclass(frozen=True)
class Price:
    input_per_million: float
    output_per_million: float
    since: date | None = None  # None: the price in force when the table was checked


# (provider, model) -> prices, oldest first; the last one whose `since` has come applies.
_PRICES: dict[tuple[str, str], tuple[Price, ...]] = {
    ("gemini", "gemini-3.1-flash-lite"): (Price(0.25, 1.50),),
    ("gemini", "gemini-3.6-flash"): (Price(0.75, 3.75), Price(1.50, 7.50, since=date(2027, 1, 1))),
    ("groq", "openai/gpt-oss-120b"): (Price(0.33, 0.71),),
    ("groq", "openai/gpt-oss-20b"): (Price(0.17, 0.36),),
    ("qwen", "qwen/qwen3.8-27b"): (Price(0.80, 4.00),),
    ("openai", "gpt-4o-mini"): (Price(0.15, 0.60),),
    ("openai", "gpt-4.1-mini"): (Price(0.40, 1.60),),
    ("anthropic", "claude-haiku-4-5"): (Price(1.00, 5.00),),
}
_LOCAL = frozenset({"ollama"})  # runs on the user's own machine

# Providers report a dated version of the model that was asked for ("gpt-4o-mini-2024-07-18").
_DATED = re.compile(r"-(?:\d{8}|\d{4}-\d{2}-\d{2})$")


def price_for(provider_id: str, model: str | None, on: date) -> Price | None:
    if provider_id in _LOCAL:
        return Price(0.0, 0.0)
    name = _DATED.sub("", (model or "").removeprefix("models/"))
    current = None
    for price in _PRICES.get((provider_id, name), ()):
        if price.since is None or price.since <= on:
            current = price
    return current


def cost_usd(provider_id: str, model: str | None, usage: dict | None, on: date) -> float | None:
    """List-price cost of one answer from its normalised usage ({"prompt", "completion", "total"});
    None when the price or either token count is unknown."""
    price = price_for(provider_id, model, on)
    if price is None:
        return None
    if price.input_per_million == price.output_per_million == 0:
        return 0.0
    if not usage or not usage.get("prompt") or not usage.get("total"):
        return None
    return (usage["prompt"] * price.input_per_million + usage["completion"] * price.output_per_million) / 1_000_000
