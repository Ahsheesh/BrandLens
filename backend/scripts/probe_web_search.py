"""Small live test of one web-search provider, before the Source Map is built on it.

Asks Groq, Claude, OpenAI or Mistral a few of a brand's scored questions with the
provider's web search tool on and reports what the Source Map needs to know: did a search run, how
many billable searches each answer took, which pages were cited in the answer as opposed to only
returned by the search, whether the URLs are real page addresses, and the rate-limit headers.
Nothing is stored in the tracking history and no score is computed.

Run (from backend/, with the provider's key, e.g. GROQ_API_KEY, in .env.local):
    uv run python scripts/probe_web_search.py --provider groq --questions 5
    uv run python scripts/probe_web_search.py --provider tavily+groq
    uv run python scripts/probe_web_search.py --out /tmp/probe.json      # keep the raw responses

"groq" uses Groq's own browser search; whether its free plan includes that is not documented, so the
test is also how we find out. "tavily+groq" searches with Tavily (free; set the
TAVILY_API_KEY environment variable if keyless access is rate-limited) and has a Groq model
answer from the numbered results: free, but the pages are Tavily's choice, not an AI product's.
Claude and OpenAI charge about $0.01 per search plus tokens; Mistral's free mode has no API access.
Exit code: 0 when every request succeeded, 1 when any failed, 2 on bad usage. The key is never printed.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from app.brands.registry import get_brand
from app.config.settings import Settings
from app.querysets import custom as question_sets

DEFAULT_MODELS = {"anthropic": "claude-haiku-5-5", "openai": "gpt-6-luna",
                  "mistral": "mistral-medium-latest", "groq": "openai/gpt-oss-120b", "tavily+groq": "openai/gpt-oss-120b"}
KEY_FIELDS = {"tavily+groq": "groq_api_key"}  # otherwise "<provider>_api_key"
PAUSE_SECONDS = {"groq": 60, "tavily+groq": 60}  # free plan: 8K tokens a minute
USD_PER_SEARCH = {"anthropic": 0.01, "openai": 0.01}  # published prices, checked 2026-12-22
MAX_SEARCHES = 5  # per answer (Claude only: OpenAI has no such setting)
MAX_ANSWER_TOKENS = 4096
ANTHROPIC_URL = "https://api.anthropic.com/v1/messages"
ANTHROPIC_VERSION = "2023-06-01"
MISTRAL_URL = "https://api.mistral.ai/v1/conversations"
GROQ_URL = "https://api.groq.com/openai/v1/chat/completions"
TAVILY_URL = "https://api.tavily.com/search"
TAVILY_RESULTS = 5
_GROQ_MARKER = re.compile(r"【[^】]*】")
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


def parse_openai(data: dict) -> dict:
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
    return _result(data, "\n".join(text_parts), search_calls, queries, citations, consulted, offsets_ok=offsets_ok)


def parse_anthropic(data: dict) -> dict:
    """Reduce one Messages API body to the same shape. Claude attaches citations to a whole text
    block, so a citation's span is that block's place in the joined answer text."""
    text = ""
    citations: list[dict] = []
    consulted: list[str] = []
    queries: list[str] = []
    errors: list[str] = []
    for block in data.get("content") or []:
        kind = block.get("type")
        if kind == "server_tool_use" and block.get("name") == "web_search":
            if (block.get("input") or {}).get("query"):
                queries.append(block["input"]["query"])
        elif kind == "web_search_tool_result":
            content = block.get("content")
            if isinstance(content, dict):  # a failed search is one error object, inside a 200 response
                errors.append(content.get("error_code") or "unknown")
            else:
                consulted.extend(x["url"] for x in content or [] if x.get("url"))
        elif kind == "text":
            start = len(text)
            text += block.get("text") or ""
            citations.extend(
                {"url": c["url"], "title": c.get("title"), "start": start, "end": len(text), "cited_text": c.get("cited_text")}
                for c in block.get("citations") or [] if c.get("url")
            )
    billed = ((data.get("usage") or {}).get("server_tool_use") or {}).get("web_search_requests") or 0
    return _result(data, text, billed, queries, citations, consulted, errors=errors)


def parse_mistral(data: dict) -> dict:
    """Conversations API: the answer interleaves text chunks with `tool_reference` chunks, so a
    citation's span is the text chunk just before it."""
    text = ""
    citations: list[dict] = []
    last_start = 0
    for item in data.get("outputs") or []:
        if item.get("type") != "message.output":
            continue
        content = item.get("content")
        chunks = [{"type": "text", "text": content}] if isinstance(content, str) else content or []
        for chunk in chunks:
            if chunk.get("type") == "text":
                last_start = len(text)
                text += chunk.get("text") or ""
            elif chunk.get("type") == "tool_reference" and chunk.get("url"):
                citations.append({"url": chunk["url"], "title": chunk.get("title"), "start": last_start, "end": len(text)})
    connectors = (data.get("usage") or {}).get("connectors") or {}
    return _result(data, text, connectors.get("web_search") or 0, [], citations, [])


def parse_groq(data: dict) -> dict:
    """Chat completions with `browser_search`. Groq's docs show inline markers (【2†L6-L10】) but not
    how they map to pages, so markers are only counted; pages come from annotations if there are any."""
    message = ((data.get("choices") or [{}])[0]).get("message") or {}
    text = message.get("content") or ""
    citations = []
    for a in message.get("annotations") or []:
        c = a.get("url_citation") or a
        if c.get("url"):
            citations.append({"url": c["url"], "title": c.get("title"), "start": c.get("start_index"), "end": c.get("end_index")})
    tools = message.get("executed_tools") or []
    consulted = [x["url"] for t in tools for x in (t.get("search_results") or {}).get("results") or [] if x.get("url")]
    out = _result(data, text, len(tools), [], citations, consulted)
    out["unmapped_markers"] = len(_GROQ_MARKER.findall(text))
    return out


def tavily_headers() -> dict:
    key = os.environ.get("TAVILY_API_KEY")
    return {"Authorization": f"Bearer {key}"} if key else {"X-Tavily-Access-Mode": "keyless"}


def tavily_prompt(question: str, results: list[dict]) -> str:
    sources = "\n\n".join(f"[{i}] {x.get('title') or ''}\n{x['url']}\n{x.get('content') or ''}" for i, x in enumerate(results, 1))
    return (f"Answer the question using the web results below. After each claim, cite the result it came from "
            f"as [number].\n\nQuestion: {question}\n\nWeb results:\n{sources}")


def parse_tavily(data: dict) -> dict:
    """`data` is {"search": Tavily body, "answer": Groq body}. A [n] marker cites result n; a number
    with no such result is counted as unmapped."""
    results = [x for x in data["search"].get("results") or [] if x.get("url")]
    answer = data["answer"]
    text = (((answer.get("choices") or [{}])[0]).get("message") or {}).get("content") or ""
    citations, unmapped = [], 0
    for m in re.finditer(r"\[(\d+)\]", text):
        n = int(m.group(1))
        if 1 <= n <= len(results):
            x = results[n - 1]
            citations.append({"url": x["url"], "title": x.get("title"), "start": m.start(), "end": m.end()})
        else:
            unmapped += 1
    out = _result(answer, text, 1, [], citations, [x["url"] for x in results])
    out["unmapped_markers"] = unmapped
    return out


def _result(
    data: dict, text: str, search_calls: int, queries: list[str], citations: list[dict], consulted: list[str],
    *, offsets_ok: bool = True, errors: list[str] | None = None,
) -> dict:
    return {
        "model_version": data.get("model"),
        "text": text,
        "search_calls": search_calls,
        "search_errors": errors or [],
        "queries": queries,
        "citations": citations,
        "cited_pages": sorted({canonical_url(c["url"]) for c in citations}),
        "consulted_pages": sorted({canonical_url(u) for u in consulted}),
        "offsets_ok": offsets_ok,
        "stop_reason": data.get("stop_reason") or data.get("status"),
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


def build_request(
    provider: str, question: str, *, settings: Settings, model: str, city: str | None, tool_choice: str
) -> tuple[str, dict, dict]:
    """(url, headers, JSON body) for one question. The key goes in a header only."""
    location = {"type": "approximate", "country": "IN", **({"city": city} if city else {})}
    if provider == "anthropic":
        body: dict = {
            "model": model,
            "max_tokens": MAX_ANSWER_TOKENS,
            "messages": [{"role": "user", "content": question}],
            # The basic tool version: every result page comes back, not only what a filter kept.
            "tools": [{"type": "web_search_20250305", "name": "web_search", "max_uses": MAX_SEARCHES,
                       "user_location": location}],
        }
        if tool_choice == "required":
            body["tool_choice"] = {"type": "tool", "name": "web_search"}
        return ANTHROPIC_URL, {"x-api-key": settings.anthropic_api_key, "anthropic-version": ANTHROPIC_VERSION}, body
    if provider == "mistral":
        body = {"model": model, "inputs": question, "tools": [{"type": "web_search"}], "stream": False, "store": False}
        return MISTRAL_URL, {"Authorization": f"Bearer {settings.mistral_api_key}"}, body
    if provider in ("groq", "tavily+groq"):
        body = {
            "model": model,
            "messages": [{"role": "user", "content": question}],
            "reasoning_effort": "low",
            "max_completion_tokens": MAX_ANSWER_TOKENS,
        }
        if provider == "groq":
            body |= {"tools": [{"type": "browser_search"}], "tool_choice": tool_choice}
        return GROQ_URL, {"Authorization": f"Bearer {settings.groq_api_key}"}, body
    body = {
        "model": model,
        "input": question,
        "tools": [{"type": "web_search", "user_location": location}],
        "tool_choice": tool_choice,
        "include": ["web_search_call.action.sources"],
        "store": False,
    }
    url = f"{settings.openai_base_url.rstrip('/')}/responses"
    return url, {"Authorization": f"Bearer {settings.openai_api_key}"}, body


def _error(response: httpx.Response) -> str:
    """Status and error code only: a provider's error message can echo part of the key."""
    try:
        error = response.json().get("error") or {}
        code = (error.get("code") or error.get("type")) if isinstance(error, dict) else None
    except (ValueError, AttributeError):
        code = None
    return f"HTTP {response.status_code}" + (f" ({code})" if code else "")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--provider", choices=tuple(DEFAULT_MODELS), default="groq")
    ap.add_argument("--brand", default="gajanan_vada_pav")
    ap.add_argument("--questions", type=int, default=5)
    ap.add_argument("--model", help="default: " + ", ".join(f"{m} ({p})" for p, m in DEFAULT_MODELS.items()))
    ap.add_argument("--tool-choice", choices=("required", "auto"), default="auto",
                    help='"auto" lets the model answer without searching, as a user would see; "required" forces a search (Mistral ignores this)')
    ap.add_argument("--out", type=Path, help="write the raw responses and parsed results here (JSON)")
    args = ap.parse_args(argv)

    settings = Settings()
    key_name = KEY_FIELDS.get(args.provider, f"{args.provider}_api_key")
    if not getattr(settings, key_name):
        print(f"{key_name.upper()} is not set (put it in .env.local)", file=sys.stderr)
        return 2
    model = args.model or DEFAULT_MODELS[args.provider]
    parse = {"anthropic": parse_anthropic, "openai": parse_openai, "mistral": parse_mistral, "groq": parse_groq,
             "tavily+groq": parse_tavily}[args.provider]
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

    results, failures = [], 0
    for i, q in enumerate(questions, 1):
        print(f"\n[{i}/{len(questions)}] {q.text}")
        if i > 1:
            time.sleep(PAUSE_SECONDS.get(args.provider, 0))
        prompt, search = q.text, None
        if args.provider == "tavily+groq":
            try:
                found = httpx.post(TAVILY_URL, headers=tavily_headers(), timeout=TIMEOUT_SECONDS,
                                   json={"query": q.text, "max_results": TAVILY_RESULTS, "country": "india"})
            except httpx.HTTPError as exc:
                failures += 1
                print(f"  FAILED search: {type(exc).__name__}")
                continue
            if found.status_code != 200:
                failures += 1
                print(f"  FAILED search: {_error(found)}")
                continue
            search = found.json()
            prompt = tavily_prompt(q.text, [x for x in search.get("results") or [] if x.get("url")])
        url, headers, body = build_request(
            args.provider, prompt, settings=settings, model=model, city=city, tool_choice=args.tool_choice
        )
        start = time.monotonic()
        try:
            response = httpx.post(url, headers=headers, json=body, timeout=TIMEOUT_SECONDS)
        except httpx.HTTPError as exc:
            failures += 1
            print(f"  FAILED {type(exc).__name__}")
            continue
        if response.status_code != 200:
            failures += 1
            print(f"  FAILED {_error(response)}")
            continue
        raw = response.json()
        if search is not None:
            raw = {"search": search, "answer": raw}
        parsed = parse(raw)
        limits = {k: v for k, v in response.headers.items() if "ratelimit" in k}
        results.append({"question": q.text, "intent_type": q.intent_type, "parsed": parsed,
                        "latency_ms": int((time.monotonic() - start) * 1000), "rate_limits": limits, "raw": raw})
        print(f"  searches {parsed['search_calls']} · cited {len(parsed['cited_pages'])} pages · consulted "
              f"{len(parsed['consulted_pages'])} · offsets {'ok' if parsed['offsets_ok'] else 'OUT OF RANGE'} · {parsed['stop_reason']}")
        if parsed.get("unmapped_markers"):
            print(f"    {parsed['unmapped_markers']} citation markers with no page address")
        if parsed["search_errors"]:
            print(f"    search errors: {', '.join(parsed['search_errors'])}")
        for page in parsed["cited_pages"]:
            print(f"    {page}")

    calls = sum(r["parsed"]["search_calls"] for r in results)
    price = USD_PER_SEARCH.get(args.provider)
    cost = f"about ${calls * price:.2f} plus tokens" if price else "price not documented for the free plan"
    print(f"\n{len(results)} answered, {failures} failed · {calls} searches ({cost})")
    if results:
        print(f"model {results[-1]['parsed']['model_version']} · limits {results[-1]['rate_limits'] or 'not reported'}")
    if args.out:
        args.out.write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"raw responses written to {args.out}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
