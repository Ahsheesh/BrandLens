"""What the free Gemini, Groq and Tavily plans allow this account right now. Sends real requests.

    RUN_LIVE_TESTS=1 uv run python scripts/live_limits.py

A few requests only (three to Gemini, three to Groq, one Tavily search), each once: no retries, and a
service is left alone after its first refusal. They go through the request log, so they count towards
the daily limits like any other. A service without a key, or without room left today, is skipped.
Prints times, token counts and limits; never an answer, a key or an address.
"""

from __future__ import annotations

import os
import re
import sys
import time
from collections.abc import Callable
from datetime import UTC, datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

import httpx  # noqa: E402

from app.collection import registry, trace  # noqa: E402
from app.collection.sources import web_search  # noqa: E402
from app.collection.types import SamplingParams  # noqa: E402
from app.collection.usage import FREE_TIERS, normalize_usage, was_truncated  # noqa: E402
from app.config.settings import Settings  # noqa: E402
from app.orchestration import quota  # noqa: E402

REQUESTS = {"gemini": 3, "groq": 3, "tavily": 1}
TAVILY_MONTHLY_SEARCHES = 1000  # the free plan
PROMPT = "Name three common breakfast dishes, one per line."  # about no business, so no answer matters
_HEADER_VALUE = re.compile(r"[0-9.hms]{1,20}")


def _limits(headers: dict) -> str:
    """"requests 99 of 100 left, resets in 14m" from the headers that look like numbers and durations."""
    out = []
    for kind in ("requests", "tokens"):
        values = {what: headers.get(f"x-ratelimit-{what}-{kind}", "") for what in ("remaining", "limit", "reset")}
        values = {k: v for k, v in values.items() if _HEADER_VALUE.fullmatch(v)}
        if "remaining" in values and "limit" in values:
            reset = f", resets in {values['reset']}" if "reset" in values else ""
            out.append(f"{kind} {values['remaining']} of {values['limit']} left{reset}")
    return "; ".join(out)


def _refusal(exc: Exception) -> str:
    code, status = trace.error_code(exc)
    text = code.replace("_", " ") + (f" (HTTP {status})" if status else "")
    if isinstance(exc, httpx.HTTPStatusError):
        wait = exc.response.headers.get("retry-after", "")
        if _HEADER_VALUE.fullmatch(wait):
            text += f", asks to wait {wait}s"
    return text


def _room(account: str, now: datetime) -> str | None:
    """Why these requests shouldn't be sent, or None."""
    needed = REQUESTS[account]
    if account == "tavily":
        month = now.strftime("%Y-%m")
        sent = sum(c["provider_id"] == account and c["at"][:7] == month for c in trace.load())
        return None if sent + needed <= TAVILY_MONTHLY_SEARCHES else "this month's free searches are used up"
    limit = quota.daily_request_limit(account)
    if limit is None or quota.sent_today([account], now)[account] + needed <= limit:
        return None
    return "no room left in today's requests"


def _ask_ai(account: str, build: Callable, sleep: Callable[[float], None], context: trace.CallContext) -> tuple[list[str], bool]:
    provider, params, lines = build(account), SamplingParams(), []
    for number in range(1, REQUESTS[account] + 1):
        pace = getattr(provider, "pace_seconds", None)
        if pace and (wait := pace(PROMPT, params)) > 0:
            sleep(min(wait, 60.0))
        try:
            result = trace.traced_query(provider, account, PROMPT, params, context)
        except Exception as exc:  # noqa: BLE001 - reported as a code, never as its text
            lines.append(f"  request {number}: {_refusal(exc)}")
            return lines + _headers_line(provider), False
        usage = normalize_usage(result.token_usage)
        tokens = f", {usage['total']} tokens" if usage else ""
        cut = ", answer cut off at the length cap" if was_truncated(result.raw_meta) else ""
        lines.append(f"  request {number}: answered in {result.latency_ms} ms{tokens}{cut}")
    return lines + _headers_line(provider), True


def _headers_line(provider: object) -> list[str]:
    said = _limits(getattr(provider, "last_rate_limits", {}))
    return [f"  the service says: {said}"] if said else []


def _search(settings: Settings, context: trace.CallContext) -> tuple[list[str], bool]:
    start = time.monotonic()
    try:
        web_search._post(
            "tavily", None, web_search.TAVILY_URL, {"Authorization": f"Bearer {settings.tavily_api_key}"},
            {"query": "common breakfast dishes", "max_results": 1}, context, 1,
        )
    except Exception as exc:  # noqa: BLE001
        return [f"  search 1: {_refusal(exc)}"], False
    return [
        f"  search 1: answered in {int((time.monotonic() - start) * 1000)} ms",
        f"  published free plan: {TAVILY_MONTHLY_SEARCHES:,} searches a month",
    ], True


def run(build: Callable = registry.build_provider, sleep: Callable[[float], None] = time.sleep) -> tuple[list[str], int, bool]:
    """(report lines, requests sent, whether every one was answered)."""
    settings, context, now = Settings(), trace.CallContext(trace.LIMIT_CHECK), datetime.now(UTC)
    lines, sent, ok = [], 0, True
    for account in REQUESTS:
        lines.append(f"\n{registry.provider_label(account)}")
        if not getattr(settings, f"{account}_api_key"):
            lines.append(f"  skipped: {account.upper()}_API_KEY is not set")
            continue
        if why := _room(account, now):
            lines.append(f"  skipped: {why}")
            continue
        if account == "tavily":
            done, answered = _search(settings, context)
        else:
            if tier := FREE_TIERS.get(account):
                lines.append(f"  published free plan: {tier.note}")
            done, answered = _ask_ai(account, build, sleep, context)
        sent += sum(line.startswith(("  request ", "  search ")) for line in done)
        lines += done
        ok = ok and answered
    return lines, sent, ok


def main() -> int:
    if os.environ.get("RUN_LIVE_TESTS") != "1":
        print("This sends real requests that use your free allowance. To go ahead: RUN_LIVE_TESTS=1")
        return 2
    lines, sent, ok = run()
    print("\n".join(lines))
    print(f"\n{sent} request(s) sent.")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
