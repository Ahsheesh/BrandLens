"""Provider usage and free-tier quota (PRD AC-11) — pure helpers, no I/O.

Each adapter returns its provider's own `usage` shape in `CollectionResult.token_usage`;
`normalize_usage` maps the three shapes we see onto one {prompt, completion, total} triple.
The pipeline stores that per answer and a per-provider tally per run (`provider_usage` on the
snapshot); `summarize` folds the request log (app.collection.trace) and, for runs older than the
log, those tallies into the Providers page.

`FREE_TIERS` are the providers' *published* free-tier limits (Groq and Mistral re-read
2026-12-22, the others 2026-10). Providers change
them without notice and none of them exposes "remaining today" over the API, so the page shows
calls made today against the published cap — an estimate, labelled as one — never a live balance.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass
from datetime import UTC, date, datetime


def normalize_usage(usage: object) -> dict[str, int] | None:
    """{"prompt": n, "completion": n, "total": n} from an OpenAI-style, Gemini or Anthropic
    usage object; None when there is nothing usable (offline providers, odd shapes)."""
    if not isinstance(usage, dict):
        return None

    def num(*keys: str) -> int | None:
        for k in keys:
            v = usage.get(k)
            if isinstance(v, int) and not isinstance(v, bool):
                return v
        return None

    prompt = num("prompt_tokens", "promptTokenCount", "input_tokens")
    completion = num("completion_tokens", "candidatesTokenCount", "output_tokens")
    thoughts = num("thoughtsTokenCount") or 0  # Gemini bills reasoning separately from the answer
    total = num("total_tokens", "totalTokenCount")
    if prompt is None and completion is None and total is None:
        return None
    if total is None:
        total = (prompt or 0) + (completion or 0) + thoughts
    return {"prompt": prompt or 0, "completion": (completion or 0) + thoughts, "total": total}


def was_truncated(raw_meta: object) -> bool:
    """True when the provider stopped because the answer hit its length cap (max_tokens), so the
    tail of the answer — often the end of a list of places — is missing."""
    if not isinstance(raw_meta, dict):
        return False
    if raw_meta.get("finish_reason") == "length" or raw_meta.get("stop_reason") == "max_tokens":
        return True
    candidates = raw_meta.get("candidates")  # Gemini returns the whole response as raw_meta
    if isinstance(candidates, list) and candidates and isinstance(candidates[0], dict):
        return candidates[0].get("finishReason") == "MAX_TOKENS"
    return False


@dataclass(frozen=True)
class FreeTier:
    requests_per_day: int | None
    tokens_per_day: int | None
    note: str


# Verify in each console before relying on these; DAILY_REQUEST_LIMITS overrides them.
# Groq: https://console.groq.com/docs/rate-limits (a summary; the account's own limits page decides).
# Mistral: https://docs.mistral.ai/admin/billing-usage/usage-limits
FREE_TIERS: dict[str, FreeTier] = {
    "groq": FreeTier(100, 200_000, "Per model: 10 requests/min, 100/day, 200K tokens/day"),
    "gemini": FreeTier(1000, None, "Flash-Lite free tier, per Google Cloud project; Pro models are paid-only"),
    "qwen": FreeTier(100, 200_000, "Groq free tier, counted apart from gpt-oss: 10 requests/min, 100/day, 200K tokens/day"),
    "mistral": FreeTier(None, None, "No free API use: requests fail (HTTP 402) without a paid plan or prepaid credit"),
    "github": FreeTier(150, None, "gpt-4.1-mini: about 15/min, 150/day; higher with a Copilot plan"),
    "cloudflare": FreeTier(None, None, "10,000 neurons/day (roughly a few hundred short answers on a 70B model)"),
    "openrouter": FreeTier(50, None, "':free' models: 20/min, 50/day (1,000/day after a one-off $10 top-up)"),
    "anthropic": FreeTier(None, None, "No free tier: a finite prepaid credit that does not renew"),
    "openai": FreeTier(None, None, "No free tier: pay as you go"),
    "ollama": FreeTier(None, None, "Runs on your own machine: no quota"),
}


def empty_tally() -> dict:
    return {"planned": 0, "succeeded": 0, "failed": 0, "truncated": 0, "prompt_tokens": 0, "completion_tokens": 0,
            "total_tokens": 0, "latency_ms": 0, "skip_reason": None}


def tally_answers(raws: Iterable[dict], status: dict) -> dict:
    """One provider's tally for one run, from its collected answers and its progress status."""
    t = empty_tally()
    t["planned"] = int(status.get("total") or 0)
    t["succeeded"] = int(status.get("succeeded") or 0)
    t["failed"] = int(status.get("failed") or 0)
    t["skip_reason"] = status.get("skip_reason")
    for raw in raws:
        u = raw.get("usage") or {}
        t["prompt_tokens"] += int(u.get("prompt") or 0)
        t["completion_tokens"] += int(u.get("completion") or 0)
        t["total_tokens"] += int(u.get("total") or 0)
        t["latency_ms"] += int(raw.get("latency_ms") or 0)
        t["truncated"] += 1 if raw.get("truncated") else 0
    return t


def _day(ts: str | None) -> date | None:
    if not ts:
        return None
    try:
        dt = datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except ValueError:
        return None
    return (dt if dt.tzinfo else dt.replace(tzinfo=UTC)).astimezone(UTC).date()


def _empty_usage(provider_id: str) -> dict:
    return {
        "provider_id": provider_id, "runs": 0, "calls": 0, "failed": 0, "truncated": 0, "total_tokens": 0,
        "prompt_tokens": 0, "completion_tokens": 0, "tokens_known_runs": 0, "calls_today": 0, "tokens_today": 0,
        "image_calls": 0, "cost_usd": None, "priced_answers": 0, "last_used_at": None,
        "_latency_ms": 0, "_timed_answers": 0,
    }


def summarize(snapshots: Iterable[dict], *, today: date, calls: Iterable[dict] = ()) -> dict[str, dict]:
    """Per provider: requests, failures, tokens, list-price cost and average latency, plus today's
    (UTC) requests and tokens.

    `calls` is the request log (app.collection.trace): every request actually sent, so retries,
    cancelled runs and campaign drafting count. Runs older than the log fall back to the tally
    saved with the run, which counts one request per answer, and runs older than the tally to
    their answer counts with tokens unknown (`tokens_known_runs` says how many runs the token
    totals cover). A run is counted from the log or from its tally, never both.

    Campaign images use a different model with its own quota, so they are only in `image_calls`.
    `cost_usd` covers `priced_answers` answers; it is None when no answer has a known price."""
    out: dict[str, dict] = {}

    def usage_of(provider_id: str) -> dict:
        return out.setdefault(provider_id, _empty_usage(provider_id))

    def used_at(agg: dict, ts: str | None) -> None:
        if ts and (agg["last_used_at"] is None or ts > agg["last_used_at"]):
            agg["last_used_at"] = ts

    logged: set[tuple[str, str]] = set()
    for call in calls:
        pid = call["provider_id"]
        agg = usage_of(pid)
        used_at(agg, call["at"])
        if call["purpose"] == "campaign_image":
            agg["image_calls"] += 1
            continue
        if call.get("run_id"):
            logged.add((call["run_id"], pid))
        tokens = int(call.get("total_tokens") or 0)
        agg["calls"] += 1
        agg["total_tokens"] += tokens
        agg["prompt_tokens"] += int(call.get("prompt_tokens") or 0)
        agg["completion_tokens"] += int(call.get("completion_tokens") or 0)
        agg["truncated"] += 1 if call.get("truncated") else 0
        if call["ok"]:
            agg["_latency_ms"] += int(call["latency_ms"])
            agg["_timed_answers"] += 1
            if call.get("cost_usd") is not None:
                agg["cost_usd"] = (agg["cost_usd"] or 0.0) + call["cost_usd"]
                agg["priced_answers"] += 1
        else:
            agg["failed"] += 1
        if _day(call["at"]) == today:
            agg["calls_today"] += 1
            agg["tokens_today"] += tokens

    for snap in snapshots:
        ts = snap.get("collection_completed_at")
        usage = snap.get("provider_usage")
        if isinstance(usage, dict):
            rows = {pid: (t, True) for pid, t in usage.items() if isinstance(t, dict)}
        else:
            per = (snap.get("analysis_result") or {}).get("per_provider_coverage") or []
            rows = {
                p["provider_id"]: ({**empty_tally(), "succeeded": int(p.get("observation_count") or 0)}, False)
                for p in per if isinstance(p, dict) and p.get("provider_id")
            }
        for pid, (t, known) in rows.items():
            agg = usage_of(pid)
            agg["runs"] += 1
            agg["tokens_known_runs"] += 1 if known else 0
            used_at(agg, ts)
            if (snap.get("run_id"), pid) in logged:
                continue
            requests = int(t.get("succeeded") or 0) + int(t.get("failed") or 0)
            agg["calls"] += requests
            agg["failed"] += int(t.get("failed") or 0)
            agg["truncated"] += int(t.get("truncated") or 0)
            if known:
                agg["_latency_ms"] += int(t.get("latency_ms") or 0)
                agg["_timed_answers"] += int(t.get("succeeded") or 0)
                for k in ("prompt_tokens", "completion_tokens", "total_tokens"):
                    agg[k] += int(t.get(k) or 0)
            if _day(ts) == today:
                agg["calls_today"] += requests
                agg["tokens_today"] += int(t.get("total_tokens") or 0)

    for agg in out.values():
        timed, latency = agg.pop("_timed_answers"), agg.pop("_latency_ms")
        agg["avg_latency_ms"] = round(latency / timed) if timed and latency else None
        tier = FREE_TIERS.get(agg["provider_id"])
        agg["free_tier"] = (
            {"requests_per_day": tier.requests_per_day, "tokens_per_day": tier.tokens_per_day, "note": tier.note}
            if tier else None
        )
    return out
