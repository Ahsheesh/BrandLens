"""What is set up, and what each missing setting would switch on. Never prints a key or part of one.

    uv run python scripts/check_setup.py            # reads settings only; no network
    uv run python scripts/check_setup.py --live     # also one tiny request to each configured AI
"""

from __future__ import annotations

import argparse
import os
import sys
from collections.abc import Callable, Mapping
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from pydantic import ValidationError  # noqa: E402

from app.collection import registry, trace  # noqa: E402
from app.collection.types import SamplingParams  # noqa: E402
from app.config.settings import Settings  # noqa: E402

# (what it switches on, the settings it needs, where to get them, cost)
AIS = [
    ("Google Gemini", ("gemini_api_key",), "https://aistudio.google.com/apikey", "free tier"),
    ("Groq", ("groq_api_key",), "https://console.groq.com/keys", "free tier"),
    ("OpenRouter", ("openrouter_api_key",), "https://openrouter.ai/keys", "some free models"),
    ("GitHub Models", ("github_models_token",), "https://github.com/settings/tokens (models:read)", "free, rate limited"),
    ("Cloudflare Workers AI", ("cloudflare_account_id", "cloudflare_api_token"), "https://dash.cloudflare.com", "free daily allowance"),
    ("OpenAI", ("openai_api_key",), "https://platform.openai.com/api-keys", "paid"),
    ("Anthropic Claude", ("anthropic_api_key",), "https://console.anthropic.com", "paid"),
    ("Mistral", ("mistral_api_key",), "https://console.mistral.ai", "needs credit"),
    ("Ollama (on this computer)", ("ollama_base_url",), "https://ollama.com", "free"),
    ("Another OpenAI-style server", ("custom_llm_base_url", "custom_llm_model"), "your server", "depends"),
]
OTHERS = {
    "Web search for sources": [
        ("Groq answering from Tavily search", ("tavily_api_key", "groq_api_key"), "https://app.tavily.com", "free, 1,000 a month"),
        ("Groq, Claude or OpenAI with their own web search", (("groq_api_key", "anthropic_api_key", "openai_api_key"),),
         "the AI keys above", "as for the AI"),
    ],
    "Campaign pictures (made on this computer without any key)": [
        ("Gemini pictures", ("gemini_api_key",), "https://aistudio.google.com/apikey", "may need billing"),
        ("Cloudflare pictures", ("cloudflare_account_id", "cloudflare_api_token"), "https://dash.cloudflare.com", "free daily allowance"),
    ],
    "Publishing (sandbox, export and WhatsApp work without any)": [
        ("Facebook Page", ("meta_page_id", "meta_page_token"), "docs/CHANNEL_SETUP.md", "free"),
        ("Instagram", ("ig_user_id", "meta_page_token", "public_base_url"), "docs/CHANNEL_SETUP.md", "free"),
        ("X", ("x_api_key", "x_api_secret", "x_access_token", "x_access_secret"), "https://developer.x.com", "limited or paid"),
        ("LinkedIn", ("linkedin_author_urn", "linkedin_access_token"), "docs/CHANNEL_SETUP.md", "free"),
        ("Google Business Profile", ("gbp_account_id", "gbp_location_id", "gbp_access_token"), "needs Google's approval", "free"),
    ],
    '"Connect" buttons (each also needs SECRET_KEY and OAUTH_REDIRECT_BASE)': [
        ("Facebook and Instagram", ("meta_app_id", "meta_app_secret"), "https://developers.facebook.com", "free"),
        ("LinkedIn", ("linkedin_client_id", "linkedin_client_secret"), "https://www.linkedin.com/developers", "free"),
        ("X", ("x_client_id", "x_client_secret"), "https://developer.x.com", "limited or paid"),
        ("Google Business Profile", ("google_client_id", "google_client_secret"), "https://console.cloud.google.com", "free"),
    ],
    "Server": [
        ("Lock on publishing, deleting and paid actions", ("admin_token",), "make one up, long", "free"),
        ("Stored account sign-ins (encrypted)", ("secret_key",), 'python -c "import secrets; print(secrets.token_urlsafe(48))"', "free"),
        ("Pictures at a public address (Instagram)", ("public_base_url",), "your server's address or a tunnel", "free"),
        ("Sign-in return address for Connect buttons", ("oauth_redirect_base",), "this server's address as the browser sees it", "free"),
        ("PostgreSQL storage (without it: files)", ("database_url",), "docker compose sets it", "free"),
    ],
}


def _missing(settings: Settings, needs: tuple) -> list[str]:
    """The variable names still to be set; a nested tuple means "any one of"."""
    out = []
    for need in needs:
        options = need if isinstance(need, tuple) else (need,)
        if not any(getattr(settings, name) for name in options):
            out.append(" or ".join(name.upper() for name in options))
    return out


def report(settings: Settings) -> list[str]:
    lines = []
    for title, rows in {"AIs (one is enough; with none, practice answers only)": AIS, **OTHERS}.items():
        lines.append(f"\n{title}")
        for label, needs, where, cost in rows:
            missing = _missing(settings, needs)
            lines.append(f"  [set]     {label}" if not missing else f"  [not set] {label}: add {', '.join(missing)} ({cost}; {where})")
    lines.append(f"\nFRONTEND_BASE_URL (where sign-ins send the browser back): {_origin(settings.frontend_base_url)}")
    return lines


def _origin(url: str | None) -> str:
    """Scheme and host only, so a password in an address is never shown."""
    parts = urlsplit(url or "")
    return f"{parts.scheme}://{parts.hostname}{f':{parts.port}' if parts.port else ''}" if parts.hostname else "(not an address)"


def _local(url: str | None) -> bool:
    return (urlsplit(url or "").hostname or "") in ("localhost", "127.0.0.1", "0.0.0.0", "::1")


def warnings(s: Settings, env: Mapping[str, str]) -> list[str]:
    out = []
    pairs = [
        ("meta_page_id", "meta_page_token"), ("x_api_key", "x_api_secret", "x_access_token", "x_access_secret"),
        ("linkedin_author_urn", "linkedin_access_token"), ("gbp_account_id", "gbp_location_id", "gbp_access_token"),
        ("cloudflare_account_id", "cloudflare_api_token"), ("meta_app_id", "meta_app_secret"),
        ("linkedin_client_id", "linkedin_client_secret"), ("x_client_id", "x_client_secret"),
        ("google_client_id", "google_client_secret"), ("custom_llm_base_url", "custom_llm_model"),
    ]
    for names in pairs:
        have = [n for n in names if getattr(s, n)]
        if have and len(have) < len(names):
            out.append(f"{', '.join(n.upper() for n in have)} set without {', '.join(n.upper() for n in names if n not in have)}.")
    for name, value in s:
        if isinstance(value, str) and name.endswith(("_key", "_token", "_secret", "_id")) and any(c in value for c in " \"'"):
            out.append(f"{name.upper()} contains a space or a quote mark: check how it was pasted.")

    live_channels = s.meta_page_token or s.x_access_token or s.linkedin_access_token or s.gbp_access_token
    connect = s.meta_app_id or s.linkedin_client_id or s.x_client_id or s.google_client_id
    if (live_channels or connect) and not s.admin_token:
        out.append("Publishing keys are set without ADMIN_TOKEN, so only sandbox, export and WhatsApp can publish.")
    if s.admin_token and len(s.admin_token) < 16:
        out.append("ADMIN_TOKEN is short; use 16 characters or more.")
    if s.secret_key and len(s.secret_key) < 32:
        out.append("SECRET_KEY is short; use 32 characters or more.")
    if connect and not (s.secret_key and s.oauth_redirect_base):
        out.append("Connect buttons need both SECRET_KEY and OAUTH_REDIRECT_BASE.")
    if s.ig_user_id and (not s.public_base_url or _local(s.public_base_url)):
        out.append("Instagram fetches pictures itself: PUBLIC_BASE_URL must be an address reachable from the internet.")
    if s.oauth_redirect_base:
        if _local(s.oauth_redirect_base) != _local(s.frontend_base_url):
            out.append("One of OAUTH_REDIRECT_BASE and FRONTEND_BASE_URL is on this computer and the other is not.")
        elif urlsplit(s.oauth_redirect_base).path.startswith("/api") and _origin(s.oauth_redirect_base) != _origin(s.frontend_base_url):
            out.append("OAUTH_REDIRECT_BASE goes through the app's /api, so FRONTEND_BASE_URL should be the same address.")
    if s.public_base_url and not _local(s.public_base_url) and not s.admin_token:
        out.append("The server has a public address but no ADMIN_TOKEN: anyone who finds it can spend your AI allowance.")
    if s.copy_provider not in ("auto", "gemini", "groq", "template"):
        out.append("COPY_PROVIDER must be auto, gemini, groq or template.")
    elif s.copy_provider in ("gemini", "groq") and not getattr(s, f"{s.copy_provider}_api_key"):
        out.append(f"COPY_PROVIDER={s.copy_provider} but {s.copy_provider.upper()}_API_KEY is not set.")
    if any(p.strip() not in ("gemini", "cloudflare", "template") for p in s.image_providers.split(",") if p.strip()):
        out.append("IMAGE_PROVIDERS may only list gemini, cloudflare and template.")
    if s.qwen_model and s.qwen_model.lower() != "off" and not s.groq_api_key:
        out.append("QWEN_MODEL needs GROQ_API_KEY.")
    if s.database_url and not s.database_url.startswith(("postgres://", "postgresql://", "postgresql+psycopg://")):
        out.append("DATABASE_URL must start with postgresql:// or postgres://.")
    if env.get("CORS_ORIGIN_REGEX", "").strip() in (".*", "^.*$", ".+"):
        out.append("CORS_ORIGIN_REGEX lets every website call this server.")
    return out


def _verdict(exc: Exception) -> str:
    """Plain words for a failed request, built from the status only, never from the message."""
    code, status = trace.error_code(exc)
    if status in (401, 403):
        return "key refused"
    if status == 429:
        return "limit reached"
    if status == 404:
        return "not found: check the model name and address"
    if status == 402:
        return "the account needs credit"
    if code in ("timeout", "network"):
        return "not reachable"
    if code == "server_error":
        return f"their server had a problem ({status}); try again later"
    if status is not None:
        return f"refused ({status}): check the key and the model name"
    return "answered, but not in a form the app can read"


def live_check(build: Callable = registry.build_provider) -> list[str]:
    lines = ["\nOne request to each configured AI"]
    live = [p for p in registry.available_providers() if p.configured and p.kind == "live"]
    for info in live:
        try:
            trace.traced_query(
                build(info.provider_id), info.provider_id, "Reply with the single word OK.",
                SamplingParams(), trace.CallContext(trace.SETUP_CHECK),
            )
            outcome = "works"
        except Exception as exc:  # noqa: BLE001 - every failure is reported in plain words
            outcome = _verdict(exc)
        lines.append(f"  {info.label} ({info.model}): {outcome}")
    if not live:
        lines.append("  No AI is configured, so nothing was sent.")
    return lines


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--live", action="store_true", help="send one tiny request to each configured AI")
    args = parser.parse_args(argv)
    try:
        settings = Settings()
    except ValidationError as exc:  # its own message would repeat the value
        print("These settings can't be read: " + ", ".join(sorted(str(e["loc"][0]).upper() for e in exc.errors())))
        return 1
    print("\n".join(report(settings)))
    problems = warnings(settings, os.environ)
    print("\nWarnings" if problems else "\nNo warnings.")
    for problem in problems:
        print(f"  ! {problem}")
    if args.live:
        print("\n".join(live_check()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
