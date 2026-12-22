"""Small live test of one web-search provider, before the Source Map is built on it.

Asks OpenAI's Responses API a few of a brand's scored questions with the `web_search` tool on and
reports what the Source Map needs to know: did a search run, how many billable search calls each
answer took, which pages were cited (inline `url_citation` annotations) as opposed to only
consulted (`web_search_call.action.sources`), whether the URLs are real page addresses, and the
rate-limit headers. Nothing is stored in the tracking history and no score is computed.

Run (from backend/, with OPENAI_API_KEY set):
    uv run python scripts/probe_web_search.py --brand gajanan_vada_pav --questions 5
    uv run python scripts/probe_web_search.py --out /tmp/probe.json      # keep the raw responses

Each question is one paid request: about $0.01 per search call plus tokens.
Exit code: 0 when every request succeeded, 1 when any failed, 2 on bad usage. The key is never printed.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from app.brands.registry import get_brand
from app.config.settings import Settings
from app.querysets import custom as question_sets

DEFAULT_MODEL = "gpt-6-luna"
USD_PER_SEARCH_CALL = 0.01  # published price, checked 2026-12-22
TIMEOUT_SECONDS = 120.0


def canonical_url(url: str) -> str:
    """One key per page: lower-case host without "www.", no fragment, tracking parameters or
    trailing slash. Other query parameters stay, because they can select a different page."""
    parts = urlsplit(url)
    host = (parts.hostname or "").removeprefix("www.")
    if parts.port and parts.port not in (80, 443):
        host = f"{host}:{parts.port}"
    query = urlencode([(k, v) for k, v in parse_qsl(parts.query, keep_blank_values=True)
                       if not k.lower().startswith("utm_") and k.lower() not in {"gclid", "fbclid"}])
    return urlunsplit(("https", host, parts.path.rstrip("/"), query, ""))


def parse_response(data: dict) -> dict:
    """Reduce one Responses API body to answer text, citations, consulted pages and search calls.
    Citation offsets are kept as sent; `offsets_ok` says whether they all fall inside the text."""
    text_parts: list[str] = []
    citations: list[dict] = []
    consulted: list[str] = []
    queries: list[str] = []
    search_calls = 0
    offsets_ok = True
    for item in data.get("output") or []:
        if item.get("type") == "web_search_call":
            action = item.get("action") or {}
            if action.get("type", "search") == "search":  # open_page / find_in_page are not searches
                search_calls += 1
                queries.extend(action.get("queries") or ([action["query"]] if action.get("query") else []))
            consulted.extend(s["url"] for s in action.get("sources") or [] if s.get("url"))
        elif item.get("type") == "message":
            for part in item.get("content") or []:
                if part.get("type") != "output_text":
                    continue
                text = part.get("text") or ""
                text_parts.append(text)
                for a in part.get("annotations") or []:
                    if a.get("type") != "url_citation" or not a.get("url"):
                        continue
                    start, end = a.get("start_index"), a.get("end_index")
                    if not (isinstance(start, int) and isinstance(end, int) and 0 <= start <= end <= len(text)):
                        offsets_ok = False
                    citations.append({"url": a["url"], "title": a.get("title"), "start": start, "end": end})
    return {
        "model_version": data.get("model"),
        "text": "\n".join(text_parts),
        "search_calls": search_calls,
        "queries": queries,
        "citations": citations,
        "cited_pages": sorted({canonical_url(c["url"]) for c in citations}),
        "consulted_pages": sorted({canonical_url(u) for u in consulted}),
        "offsets_ok": offsets_ok,
        "usage": data.get("usage"),
    }


def pick_questions(queries: list, n: int) -> list:
    """The first question of each intent, then the second of each, so a few cover many intents."""
    groups: dict[str, list] = {}
    for q in queries:
        groups.setdefault(q.intent_type, []).append(q)
    ordered: list = []
    while any(groups.values()):
        ordered.extend(g.pop(0) for g in groups.values() if g)
    return ordered[:n]


def request_body(question: str, *, model: str, city: str | None, tool_choice: str) -> dict:
    location = {"type": "approximate", "country": "IN", **({"city": city} if city else {})}
    return {
        "model": model,
        "input": question,
        "tools": [{"type": "web_search", "user_location": location}],
        "tool_choice": tool_choice,
        "include": ["web_search_call.action.sources"],
        "store": False,
    }


def _error(response: httpx.Response) -> str:
    """Status and error code only: OpenAI's error message can echo part of the key."""
    try:
        code = (response.json().get("error") or {}).get("code")
    except (ValueError, AttributeError):
        code = None
    return f"HTTP {response.status_code}" + (f" ({code})" if code else "")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--brand", default="gajanan_vada_pav")
    ap.add_argument("--questions", type=int, default=5)
    ap.add_argument("--model", default=DEFAULT_MODEL)
    ap.add_argument("--tool-choice", choices=("required", "auto"), default="required",
                    help='"auto" lets the model answer without searching, as a user would see')
    ap.add_argument("--out", type=Path, help="write the raw responses and parsed results here (JSON)")
    args = ap.parse_args(argv)

    settings = Settings()
    if not settings.openai_api_key:
        print("OPENAI_API_KEY is not set", file=sys.stderr)
        return 2
    try:
        brand = get_brand(args.brand)
    except KeyError:
        print(f"unknown brand {args.brand!r}", file=sys.stderr)
        return 2
    if args.questions < 1:
        print("--questions must be at least 1", file=sys.stderr)
        return 2
    _, scored, _ = question_sets.build_query_set(brand)
    questions = pick_questions(scored, args.questions)
    city = brand.params.cities[0] if brand.params.cities else None

    url = f"{settings.openai_base_url.rstrip('/')}/responses"
    headers = {"Authorization": f"Bearer {settings.openai_api_key}"}
    results, failures = [], 0
    for i, q in enumerate(questions, 1):
        print(f"\n[{i}/{len(questions)}] {q.text}")
        start = time.monotonic()
        try:
            response = httpx.post(
                url, headers=headers, timeout=TIMEOUT_SECONDS,
                json=request_body(q.text, model=args.model, city=city, tool_choice=args.tool_choice),
            )
        except httpx.HTTPError as exc:
            failures += 1
            print(f"  FAILED {type(exc).__name__}")
            continue
        if response.status_code != 200:
            failures += 1
            print(f"  FAILED {_error(response)}")
            continue
        raw = response.json()
        parsed = parse_response(raw)
        limits = {k: v for k, v in response.headers.items() if k.startswith("x-ratelimit-")}
        results.append({"question": q.text, "intent_type": q.intent_type, "parsed": parsed,
                        "latency_ms": int((time.monotonic() - start) * 1000), "rate_limits": limits, "raw": raw})
        print(f"  searches {parsed['search_calls']} · cited {len(parsed['cited_pages'])} pages · consulted "
              f"{len(parsed['consulted_pages'])} · offsets {'ok' if parsed['offsets_ok'] else 'OUT OF RANGE'}")
        for page in parsed["cited_pages"]:
            print(f"    {page}")

    calls = sum(r["parsed"]["search_calls"] for r in results)
    print(f"\n{len(results)} answered, {failures} failed · {calls} search calls (about ${calls * USD_PER_SEARCH_CALL:.2f} plus tokens)")
    if results:
        print(f"model {results[-1]['parsed']['model_version']} · limits {results[-1]['rate_limits'] or 'not reported'}")
    if args.out:
        args.out.write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"raw responses written to {args.out}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
