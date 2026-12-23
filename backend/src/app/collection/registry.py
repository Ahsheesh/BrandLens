"""Bring-your-own-model provider registry (docs/CONTRACT.md §1).

Add any one key to the environment (or repo-root `.env.local`) and `resolve_provider_ids("auto")`
picks it up; with no keys at all the pipeline falls back to the offline `synthetic` provider.

`Settings()` is constructed fresh on every call so env changes (tests, a user editing
`.env.local` while the API runs) apply without a restart. Keys are read here and passed
straight to adapters — they never appear in `ProviderInfo`, logs or error messages.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Any, Literal

from app import paths
from app.collection.providers.anthropic import AnthropicAdapter
from app.collection.providers.gemini import GeminiAdapter
from app.collection.providers.openai_compat import OpenAICompatibleAdapter
from app.collection.providers.replay import ReplayProvider
from app.collection.providers.synthetic import MODEL_VERSION as SYNTHETIC_MODEL
from app.collection.providers.synthetic import SyntheticProvider
from app.collection.types import LLMProvider
from app.config.settings import OLLAMA_DEFAULT_BASE_URL, Settings

if TYPE_CHECKING:  # pragma: no cover
    from app.brands.registry import BrandConfig

GROQ_BASE_URL = "https://api.groq.com/openai/v1"
OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1"
MISTRAL_BASE_URL = "https://api.mistral.ai/v1"
GITHUB_MODELS_BASE_URL = "https://models.github.ai/inference"
CLOUDFLARE_AI_BASE_URL = "https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1"

LIVE_PROVIDER_IDS: tuple[str, ...] = (
    "gemini", "openai", "groq", "qwen", "openrouter", "mistral", "github", "cloudflare", "anthropic", "ollama", "custom",
)
OFFLINE_PROVIDER_IDS: tuple[str, ...] = ("synthetic", "replay")
ALL_PROVIDER_IDS: tuple[str, ...] = LIVE_PROVIDER_IDS + OFFLINE_PROVIDER_IDS

_LABELS = {
    "gemini": "Google Gemini",
    "openai": "OpenAI",
    "groq": "Groq",
    "qwen": "Qwen (via Groq)",
    "mistral": "Mistral",
    "github": "GitHub Models",
    "cloudflare": "Cloudflare Workers AI",
    "openrouter": "OpenRouter",
    "anthropic": "Anthropic Claude",
    "ollama": "Ollama (local)",
    "custom": "Custom OpenAI-compatible",
    "synthetic": "Synthetic demo data (offline)",
    "replay": "Replay recorded responses",
    "tavily": "Tavily web search",  # not an AI: appears in the request log only
}


def provider_label(provider_id: str) -> str:
    """Human-readable provider name for progress messages; unknown ids are returned as-is."""
    return _LABELS.get(provider_id, provider_id)


@dataclass(frozen=True)
class ProviderInfo:
    provider_id: str
    label: str
    configured: bool  # key/base-url present (synthetic/replay: always True)
    model: str | None  # model that will be used; never the key
    kind: Literal["live", "offline"]


def data_dir() -> Path:
    """The one data root, shared with the tracking store (so the replay recorder, which writes
    under `paths.DATA_DIR`, and the replay reader always agree — including when tests
    monkeypatch it). `app.paths` is a leaf module with no `app` imports of its own, so this
    no longer needs the lazy import that avoiding a cycle through `app.tracking.store` used
    to require."""
    return paths.DATA_DIR


def replay_cache_path(brand_key: str) -> Path:
    return data_dir() / "replay" / f"{brand_key}.json"


def _configured(provider_id: str, s: Settings) -> bool:
    return {
        "gemini": bool(s.gemini_api_key),
        "openai": bool(s.openai_api_key),
        "groq": bool(s.groq_api_key),
        "qwen": bool(s.groq_api_key and s.qwen_model and s.qwen_model.strip().lower() != "off"),
        "mistral": bool(s.mistral_api_key),
        "github": bool(s.github_models_token),
        "cloudflare": bool(s.cloudflare_account_id and s.cloudflare_api_token and s.cloudflare_text_model),
        "openrouter": bool(s.openrouter_api_key),
        "anthropic": bool(s.anthropic_api_key),
        # Ollama needs no key; it counts as configured (and joins "auto") only when the
        # user sets OLLAMA_BASE_URL, so a machine without Ollama never tries to reach it.
        "ollama": bool(s.ollama_base_url),
        "custom": bool(s.custom_llm_base_url and s.custom_llm_model),
        "synthetic": True,
        "replay": True,
    }[provider_id]


def _model(provider_id: str, s: Settings) -> str | None:
    return {
        "gemini": s.gemini_model,
        "openai": s.openai_model,
        "groq": s.groq_model,
        "qwen": s.qwen_model,
        "mistral": s.mistral_model,
        "github": s.github_models_model,
        "cloudflare": s.cloudflare_text_model,
        "openrouter": s.openrouter_model,
        "anthropic": s.anthropic_model,
        "ollama": s.ollama_model,
        "custom": s.custom_llm_model,
        "synthetic": SYNTHETIC_MODEL,
        "replay": None,
    }[provider_id]


def available_providers() -> list[ProviderInfo]:
    s = Settings()
    return [
        ProviderInfo(
            provider_id=pid,
            label=_LABELS[pid],
            configured=_configured(pid, s),
            model=_model(pid, s),
            kind="live" if pid in LIVE_PROVIDER_IDS else "offline",
        )
        for pid in ALL_PROVIDER_IDS
    ]


def resolve_provider_ids(spec: str) -> list[str]:
    """"auto" (or empty) -> every configured live provider, or ["synthetic"] if none are.
    "gemini,groq" -> that list, de-duplicated, order kept. ValueError on an unknown id or
    an unconfigured live provider (Ollama may be requested explicitly without
    OLLAMA_BASE_URL; it then uses http://localhost:11434)."""
    s = Settings()
    spec = (spec or "auto").strip().lower()
    if spec == "auto":
        live = [pid for pid in LIVE_PROVIDER_IDS if _configured(pid, s)]
        return live or ["synthetic"]

    ids: list[str] = []
    for raw in spec.split(","):
        pid = raw.strip()
        if not pid or pid in ids:
            continue
        if pid not in ALL_PROVIDER_IDS:
            raise ValueError(f"unknown provider {pid!r}; known: {', '.join(ALL_PROVIDER_IDS)}")
        if pid in LIVE_PROVIDER_IDS and pid != "ollama" and not _configured(pid, s):
            raise ValueError(f"provider {pid!r} is not configured (set its API key / base URL in .env.local)")
        ids.append(pid)
    if not ids:
        raise ValueError("no providers given")
    return ids


def build_provider(provider_id: str, *, brand: BrandConfig | Any | None = None, round: int = 1) -> LLMProvider:
    s = Settings()
    if provider_id == "synthetic":
        from app.brands import facts  # practice answers about the brand echo its confirmed facts, some wrongly

        if brand is None:
            return SyntheticProvider(None, round=round)
        from app.tracking import experiments, store

        lift = experiments.practice_lift(brand.brand_key, experiments.ANSWERS)
        drift_round = None
        if lift is not None:
            drift_round = 1 + sum(
                r.get("data_origin") == "synthetic" and r["collection_completed_at"] <= lift["since"]
                for r in store.load_snapshots(brand.brand_key)
            )
        return SyntheticProvider(
            brand, round=round, facts=facts.for_check(brand), drift_round=drift_round, boosted=lift["targets"] if lift else frozenset()
        )
    if provider_id == "replay":
        if brand is None:
            raise ValueError("replay provider needs a brand (the cache is per brand)")
        return ReplayProvider(replay_cache_path(brand.brand_key))
    if provider_id not in LIVE_PROVIDER_IDS:
        raise ValueError(f"unknown provider {provider_id!r}; known: {', '.join(ALL_PROVIDER_IDS)}")
    if provider_id != "ollama" and not _configured(provider_id, s):
        raise ValueError(f"provider {provider_id!r} is not configured")

    if provider_id == "gemini":
        return GeminiAdapter(api_key=s.gemini_api_key, model=s.gemini_model)
    if provider_id == "anthropic":
        return AnthropicAdapter(api_key=s.anthropic_api_key, model=s.anthropic_model)
    if provider_id == "openai":
        return OpenAICompatibleAdapter("openai", s.openai_base_url, s.openai_api_key, s.openai_model)
    if provider_id == "groq":
        extra: dict[str, Any] = {}
        if s.groq_reasoning_effort and s.groq_model.startswith("openai/gpt-oss"):
            extra["reasoning_effort"] = s.groq_reasoning_effort  # other Groq models reject it
        return OpenAICompatibleAdapter(
            "groq", GROQ_BASE_URL, s.groq_api_key, s.groq_model,
            max_tokens=s.groq_max_tokens or None, extra_body=extra, rpm=s.groq_rpm or None,
        )
    if provider_id == "qwen":
        # Max output stays under Groq's free 1,000 output-tokens/minute cap for Qwen (a request
        # asking for more is refused outright), and requests are spaced a minute apart.
        return OpenAICompatibleAdapter(
            "qwen", GROQ_BASE_URL, s.groq_api_key, s.qwen_model, max_tokens=min(s.groq_max_tokens or 1000, 1000), rpm=1,
        )
    if provider_id == "mistral":
        return OpenAICompatibleAdapter("mistral", MISTRAL_BASE_URL, s.mistral_api_key, s.mistral_model, rpm=50)
    if provider_id == "github":
        return OpenAICompatibleAdapter("github", GITHUB_MODELS_BASE_URL, s.github_models_token, s.github_models_model, rpm=15)
    if provider_id == "cloudflare":
        base = CLOUDFLARE_AI_BASE_URL.format(account=s.cloudflare_account_id)
        return OpenAICompatibleAdapter("cloudflare", base, s.cloudflare_api_token, s.cloudflare_text_model)
    if provider_id == "openrouter":
        return OpenAICompatibleAdapter(
            "openrouter",
            OPENROUTER_BASE_URL,
            s.openrouter_api_key,
            s.openrouter_model,
            extra_headers={"X-Title": "AI Visibility Platform"},
        )
    if provider_id == "ollama":
        base = (s.ollama_base_url or OLLAMA_DEFAULT_BASE_URL).rstrip("/")
        if not base.endswith("/v1"):
            base += "/v1"
        return OpenAICompatibleAdapter("ollama", base, None, s.ollama_model, timeout=180.0)
    # custom
    return OpenAICompatibleAdapter("custom", s.custom_llm_base_url, s.custom_llm_api_key, s.custom_llm_model)
