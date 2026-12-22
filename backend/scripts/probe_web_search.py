"""Small live test of one web-search service, before the Source Map relies on it.

Asks a few of a brand's scored questions through the same adapters the app uses
(app/collection/sources/web_search.py) and reports what the Source Map needs to know: did a search
run, which pages were cited in the answer as opposed to only returned by the search, and whether
every citation mark leads to a page address. No source check or score is saved; the requests are
in the AI request log like any other.

Run (from backend/, with the service's keys in .env.local):
    uv run python scripts/probe_web_search.py --provider groq-search --questions 5
    uv run python scripts/probe_web_search.py --provider tavily-groq --out /tmp/probe.json

`--out` keeps the raw responses: compare them with the parser, fix it if needed, then add the
service to `TESTED` in web_search.py. Claude and OpenAI charge about $0.01 per search plus tokens.
Exit code: 0 when every request succeeded, 1 when any failed, 2 on bad usage. No key is ever printed.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from app.brands.registry import get_brand
from app.collection.sources import web_search
from app.collection.trace import SOURCE_CHECK, CallContext
from app.querysets import custom as question_sets


def pick_questions(queries: list, n: int) -> list:
    """The first question of each intent, then the second of each, so a few cover many intents."""
    groups: dict[str, list] = {}
    for q in queries:
        groups.setdefault(q.intent_type, []).append(q)
    ordered: list = []
    while any(groups.values()):
        ordered.extend(g.pop(0) for g in groups.values() if g)
    return ordered[:n]


def error_text(exc: Exception) -> str:
    """Status and error code only: a provider's error message can echo part of the key."""
    if not isinstance(exc, httpx.HTTPStatusError):
        return type(exc).__name__
    try:
        error = exc.response.json().get("error") or {}
        code = (error.get("code") or error.get("type")) if isinstance(error, dict) else None
    except (ValueError, AttributeError):
        code = None
    return f"HTTP {exc.response.status_code}" + (f" ({code})" if code else "")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    live = [s.provider_id for s in web_search.SERVICES if s.adapter]
    ap.add_argument("--provider", choices=live, default=live[0])
    ap.add_argument("--brand", default="gajanan_vada_pav")
    ap.add_argument("--questions", type=int, default=5)
    ap.add_argument("--model", help="instead of the service's default model")
    ap.add_argument("--out", type=Path, help="write the raw responses here (JSON)")
    args = ap.parse_args(argv)
    if args.questions < 1:
        print("--questions must be at least 1", file=sys.stderr)
        return 2
    try:
        brand = get_brand(args.brand)
        provider = web_search.build(args.provider, city=next(iter(brand.params.cities), None), model=args.model)
    except KeyError:
        print(f"unknown brand {args.brand!r}", file=sys.stderr)
        return 2
    except ValueError as exc:
        print(exc, file=sys.stderr)
        return 2
    _, scored, _ = question_sets.build_query_set(brand)
    questions = pick_questions(scored, args.questions)

    results, failures = [], 0
    for i, q in enumerate(questions, 1):
        print(f"\n[{i}/{len(questions)}] {q.text}")
        time.sleep(provider.pace_seconds())
        try:
            answer = provider.ask(q.text, CallContext(SOURCE_CHECK, brand.brand_key))
        except Exception as exc:  # noqa: BLE001 - report it and ask the next question
            failures += 1
            print(f"  FAILED {error_text(exc)}")
            continue
        cited = sorted({web_search.canonical_url(c.url) for c in answer.citations})
        results.append({"question": q.text, "intent_type": q.intent_type, "cited": cited, "raw": answer.raw})
        without_span = sum(c.start is None for c in answer.citations)
        print(f"  searches {answer.searches} · cited {len(cited)} pages · returned by search {len(set(answer.consulted))}")
        if answer.unmapped_markers:
            print(f"    {answer.unmapped_markers} citation marks with no page address")
        if without_span:
            print(f"    {without_span} citations without a usable position in the text")
        if answer.search_errors:
            print(f"    search errors: {', '.join(answer.search_errors)}")
        for page in cited:
            print(f"    {page}")

    print(f"\n{len(results)} answered, {failures} failed")
    if args.out:
        args.out.write_text(json.dumps(results, ensure_ascii=False, indent=1), encoding="utf-8")
        print(f"raw responses written to {args.out}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
