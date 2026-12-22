"""AC-12 detector validation tool (PRD §11.7, §17 AC-12; DESIGN §1.6).

Determinism is not the same thing as accuracy: MentionDetector is a deterministic alias-table
matcher (same input -> same output, every time), which is what makes it testable and auditable,
but says nothing about whether its verdicts match what a human would call a "mention". This
script builds the human-labelling workflow that closes that gap — sampling stored observations,
producing a blind labelling sheet for two annotators, and scoring the filled sheet against the
detector with the pure functions in `app.analysis.validation`.

Run:
    uv run python scripts/validate_detector.py export --out labelling/sheet.csv --seed 1
    # each labeller opens labelling/sheet.label.html and sends back a labels_A.csv / labels_B.csv
    uv run python scripts/validate_detector.py merge --sheet labelling/sheet.csv --a labels_A.csv --b labels_B.csv
    # if they disagreed anywhere, a third person opens labelling/sheet.disagreements.html, then:
    uv run python scripts/validate_detector.py merge --sheet labelling/sheet.csv --adjudicated labels_adjudicator.csv
    uv run python scripts/validate_detector.py score --sheet labelling/sheet.csv

`export` draws a simple random sample of whole *answers* and asks about every tracked business in
each one. Do not go back to sampling "half detected, half not detected" rows: that makes misses
look rarer than they are, so recall comes out too high.

It writes the sheet, a labelling page that never contains the detector's verdicts, and (unless
`--no-blind`) a sidecar JSON file holding those verdicts for `score`. Synthetic demo answers are
never sampled: they are built from the same names the detector looks for.

See docs/DETECTOR_VALIDATION.md for the labelling guidelines and how to read the results.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import json
import random
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "src"))

from app.analysis.mention_detector import detect_mentions  # noqa: E402  (stdlib+local only)
from app.analysis.validation import (  # noqa: E402
    cohens_kappa,
    consensus_labels,
    kappa_band,
    precision_recall_f1,
    wilson_interval,
)
from app.brands.registry import BrandConfig, get_brand, list_brands  # noqa: E402
from app.tracking import store  # noqa: E402
from app.tracking.snapshot import legacy_run_id  # noqa: E402

PAGE_TEMPLATE = Path(__file__).resolve().parent / "labelling_page.html"

FIELDNAMES = [
    "row_id",
    "brand_key",
    "run_id",
    "observation_id",
    "provider_id",
    "scored",
    "script",
    "entity_id",
    "entity_kind",
    "entity_label",
    "query_text",
    "response_text",
    "annotator_a",
    "annotator_b",
    "adjudicated",
    "notes",
]
# Present only when the sheet is exported with --no-blind.
VERDICT_FIELDNAMES = ["detector_verdict", "detected_alias"]

_TRUE = {"y", "yes", "true", "1", "mentioned"}
_FALSE = {"n", "no", "false", "0", "not mentioned"}


def _parse_label(raw: str) -> bool | None:
    """Blank -> not yet labelled (`None`); otherwise yes/no (several spellings accepted)."""
    s = (raw or "").strip().lower()
    if not s:
        return None
    if s in _TRUE:
        return True
    if s in _FALSE:
        return False
    raise ValueError(f"unrecognized label {raw!r} — use yes/no")


def _yn(value: bool) -> str:
    return "yes" if value else "no"


def _sidecar_path(out: Path) -> Path:
    return out.with_suffix(".verdicts.json")


# ---------------------------------------------------------------------------
# export
# ---------------------------------------------------------------------------


def _brand_configs(brand_arg: str) -> list[BrandConfig]:
    if brand_arg == "all":
        keys_with_data = store.brand_keys_with_data()
        brands = [b for b in list_brands() if b.brand_key in keys_with_data]
        # A copied tracking folder doesn't include brands.json, where user-added brands live.
        for key in sorted(keys_with_data - {b.brand_key for b in brands}):
            print(f"Skipping {key}: it has stored answers but no brand settings here (DATA_DIR/brands.json).")
        return brands
    return [get_brand(brand_arg)]


def _script(text: str) -> str:
    """"devanagari" (Hindi/Marathi) or "latin", by which letters the answer mostly uses."""
    letters = [ch for ch in text if ch.isalpha()]
    devanagari = sum("\u0900" <= ch <= "\u097f" for ch in letters)
    return "devanagari" if devanagari * 2 > len(letters) else "latin"


def _stored_answers(brand: BrandConfig, run_prefix: str | None) -> list[dict]:
    """Every distinct real answer stored for the brand, across all its runs (or one run).

    Synthetic answers are dropped per observation, and a replayed copy of an answer already
    seen counts once."""
    answers: list[dict] = []
    seen: set[tuple[str, str]] = set()
    for snapshot in store.load_snapshots(brand.brand_key, include_raw=True):
        run_id = snapshot.get("run_id") or legacy_run_id(snapshot)
        if run_prefix and not run_id.startswith(run_prefix):
            continue
        for obs in snapshot["raw_observations"]:
            text = obs.get("response_text") or ""
            key = (obs.get("query_text", ""), text)
            if not text.strip() or obs.get("provider_id") == "synthetic" or key in seen:
                continue
            seen.add(key)
            answers.append({**obs, "run_id": run_id})
    return answers


def _candidate_rows(brand: BrandConfig, observations: list[dict]) -> list[dict]:
    """One candidate row per (observation, tracked entity), with a freshly computed detector
    verdict — re-running `detect_mentions` read-only rather than trusting whatever verdict was
    stored at collection time, so this always validates the *current* detector code."""
    alias_table = brand.alias_table()
    names = brand.entity_names()
    rows: list[dict] = []
    for obs in observations:
        text = obs.get("response_text") or ""
        if not text.strip():
            continue
        mentions = {m.entity_id: m for m in detect_mentions(text, alias_table)}
        for entry in alias_table:
            mention = mentions.get(entry.entity_id)
            verdict = mention is not None
            alias_text = text[mention.char_start : mention.char_end] if verdict and mention.char_start >= 0 else ""
            # Observation ids repeat from run to run ("gemini:q0-s0"), so the run id is needed.
            row_id = f"{brand.brand_key}:{obs['run_id']}:{obs['observation_id']}:{entry.entity_id}"
            rows.append(
                {
                    "row_id": row_id,
                    "brand_key": brand.brand_key,
                    "run_id": obs["run_id"],
                    "observation_id": obs["observation_id"],
                    "provider_id": obs.get("provider_id", "?"),
                    "scored": _yn(obs.get("scored", True)),
                    "script": _script(text),
                    "entity_id": entry.entity_id,
                    "entity_kind": entry.entity_kind,
                    "entity_label": names.get(entry.entity_id, entry.entity_id),
                    "query_text": obs.get("query_text", ""),
                    "response_text": text,
                    "annotator_a": "",
                    "annotator_b": "",
                    "adjudicated": "",
                    "notes": "",
                    "_verdict": verdict,
                    "_alias_text": alias_text,
                }
            )
    return rows


def _write_page(path: Path, rows: list[dict], *, roles: list[str]) -> None:
    """Self-contained labelling page: answers and business names only, never a verdict."""
    answers: dict[tuple[str, str, str], dict] = {}
    for r in rows:
        key = (r["brand_key"], r["run_id"], r["observation_id"])
        answer = answers.setdefault(key, {"question": r["query_text"], "answer": r["response_text"], "names": []})
        answer["names"].append({"row_id": r["row_id"], "label": r["entity_label"]})
    ids = "\n".join(r["row_id"] for r in rows)
    data = {
        "id": hashlib.sha256(ids.encode("utf-8")).hexdigest()[:12],
        "roles": roles,
        "answers": list(answers.values()),
    }
    # "<" is escaped so an answer containing "</script>" cannot break out of the data block.
    blob = json.dumps(data, ensure_ascii=False).replace("<", "\\u003c")
    path.write_text(PAGE_TEMPLATE.read_text(encoding="utf-8").replace("__DATA__", blob), encoding="utf-8")


def _write_sheet(path: Path, rows: list[dict], fieldnames: list[str]) -> None:
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(rows)


def cmd_export(args: argparse.Namespace) -> int:
    brands = _brand_configs(args.brand)
    if not brands:
        print(f"No stored data for brand {args.brand!r}. Run scripts/run_tracking_loop.py first.")
        return 1

    pool = [(brand, obs) for brand in brands for obs in _stored_answers(brand, args.run)]
    if not pool:
        print("No real answers found to sample from (synthetic demo answers are never used).")
        return 1
    chosen = random.Random(args.seed).sample(pool, min(args.answers, len(pool)))
    sample = [row for brand, obs in chosen for row in _candidate_rows(brand, [obs])]

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)

    split = FIELDNAMES.index("annotator_a")
    fieldnames = list(FIELDNAMES) if args.blind else [*FIELDNAMES[:split], *VERDICT_FIELDNAMES, *FIELDNAMES[split:]]
    visible_rows = []
    for row in sample:
        visible = {k: row[k] for k in FIELDNAMES}
        if not args.blind:
            visible["detector_verdict"] = _yn(row["_verdict"])
            visible["detected_alias"] = row["_alias_text"]
        visible_rows.append(visible)
    _write_sheet(out, visible_rows, fieldnames)
    page = out.with_suffix(".label.html")
    _write_page(page, sample, roles=["A", "B"])
    # The detected / not-detected split is deliberately not printed: whoever exports may also label.
    print(f"Sampled {len(chosen)} of {len(pool)} real answers -> {len(sample)} yes/no questions in {out}")
    print(f"Send this page to both labellers: {page}")

    if args.blind:
        sidecar = _sidecar_path(out)
        payload = {
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "sheet": str(out),
            "seed": args.seed,
            "answers_sampled": len(chosen),
            "answers_available": len(pool),
            "rows": {
                r["row_id"]: {"detector_verdict": r["_verdict"], "detected_alias": r["_alias_text"]} for r in sample
            },
        }
        sidecar.write_text(json.dumps(payload, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"Detector verdicts hidden from annotators — written to {sidecar} for `score` to read later.")
    else:
        print("--no-blind: detector verdicts are visible in the sheet itself (not suitable for real labelling).")

    return 0


# ---------------------------------------------------------------------------
# score
# ---------------------------------------------------------------------------


def _load_sheet(path: Path) -> list[dict]:
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def _apply_labels(rows: list[dict], labels_path: Path, column: str) -> None:
    """Copy one downloaded labels file (row_id,label) into `column`. Ids must match the sheet."""
    by_id = {row["row_id"]: row for row in rows}
    for entry in _load_sheet(labels_path):
        row = by_id.get(entry["row_id"])
        if row is None:
            raise ValueError(f"{labels_path}: {entry['row_id']} is not in the sheet (labels from another export?)")
        label = _parse_label(entry["label"])
        row[column] = "" if label is None else _yn(label)


def cmd_merge(args: argparse.Namespace) -> int:
    sheet_path = Path(args.sheet)
    rows = _load_sheet(sheet_path)
    if not rows:
        print(f"{sheet_path} has no rows.")
        return 1
    try:
        for labels, column in ((args.a, "annotator_a"), (args.b, "annotator_b"), (args.adjudicated, "adjudicated")):
            if labels:
                _apply_labels(rows, Path(labels), column)
    except ValueError as exc:
        print(f"  ! {exc}")
        return 1
    _write_sheet(sheet_path, rows, list(rows[0]))

    both = [r for r in rows if r["annotator_a"] and r["annotator_b"]]
    open_rows = [r for r in both if r["annotator_a"] != r["annotator_b"] and not r["adjudicated"]]
    print(f"{len(both)} of {len(rows)} rows labelled by both people; {len(open_rows)} disagreement(s) to settle.")
    if open_rows:
        page = sheet_path.with_suffix(".disagreements.html")
        _write_page(page, open_rows, roles=["adjudicator"])
        print(f"Send this page to a third person: {page}")
    return 0


def _load_verdicts(sheet_path: Path, rows: list[dict], sidecar_arg: str | None) -> dict[str, bool]:
    """Verdict per row_id, from the sidecar file (blind export) or the sheet's own
    `detector_verdict` column (non-blind export)."""
    sidecar_path = Path(sidecar_arg) if sidecar_arg else _sidecar_path(sheet_path)
    if sidecar_path.exists():
        payload = json.loads(sidecar_path.read_text(encoding="utf-8"))
        return {row_id: entry["detector_verdict"] for row_id, entry in payload["rows"].items()}
    if rows and "detector_verdict" in rows[0]:
        return {row["row_id"]: _parse_label(row["detector_verdict"]) or False for row in rows}
    raise FileNotFoundError(
        f"No sidecar verdicts file at {sidecar_path} and no 'detector_verdict' column in the sheet. "
        "Pass --sidecar, or re-export with --no-blind."
    )


def _rate(value: float, hits: int, total: int) -> str:
    """"0.92 (0.81–0.97)": the rate and its 95% Wilson interval; a dash when nothing was counted,
    because 0/0 is "unknown", not zero."""
    if total == 0:
        return "—"
    low, high = wilson_interval(hits, total)
    return f"{value:.2f} ({low:.2f}–{high:.2f})"


def _table_row(name: str, subset: list[dict]) -> str:
    r = precision_recall_f1([x["_predicted"] for x in subset], [x["_gold"] for x in subset])
    tp, fp, fn = r.true_positive, r.false_positive, r.false_negative
    f1 = f"{r.f1:.2f}" if tp + fp + fn else "—"
    return (
        f"| {name} | {r.support} | {tp} / {fp} / {fn} | {_rate(r.precision, tp, tp + fp)} "
        f"| {_rate(r.recall, tp, tp + fn)} | {f1} |"
    )


def cmd_score(args: argparse.Namespace) -> int:
    sheet_path = Path(args.sheet)
    rows = _load_sheet(sheet_path)
    if not rows:
        print(f"{sheet_path} has no rows.")
        return 1

    verdicts = _load_verdicts(sheet_path, rows, args.sidecar)

    labelled: list[dict] = []
    incomplete = 0
    for row in rows:
        try:
            a = _parse_label(row.get("annotator_a", ""))
            b = _parse_label(row.get("annotator_b", ""))
            adjudicated = _parse_label(row.get("adjudicated", ""))
        except ValueError as exc:
            print(f"  ! {row.get('row_id', '?')}: {exc}")
            return 1
        if a is None or b is None:
            incomplete += 1
            continue
        labelled.append({**row, "_a": a, "_b": b, "_adjudicated": adjudicated})

    if incomplete:
        print(f"{incomplete} row(s) missing annotator_a/annotator_b — skipped.")
    if not labelled:
        print("No fully-labelled rows to score yet.")
        return 1

    labels_a = [r["_a"] for r in labelled]
    labels_b = [r["_b"] for r in labelled]
    kappa = cohens_kappa(labels_a, labels_b)
    consensus = consensus_labels(labels_a, labels_b)

    gold_rows = []
    unresolved = 0
    for row, label in zip(labelled, consensus.labels, strict=True):
        gold = row["_adjudicated"] if label is None else label
        if gold is None:
            unresolved += 1
            continue
        gold_rows.append({**row, "_gold": gold, "_predicted": verdicts[row["row_id"]]})

    if unresolved:
        print(f"{unresolved} disagreement(s) still need adjudication (no 'adjudicated' value) — excluded from precision/recall.")

    if not gold_rows:
        print("Every labelled row is an unsettled disagreement — nothing to score yet.")
        return 1

    scopes = [
        ("Overall", gold_rows),
        ("Self", [r for r in gold_rows if r["entity_kind"] == "self"]),
        ("Competitor", [r for r in gold_rows if r["entity_kind"] == "competitor"]),
        ("Scored questions only", [r for r in gold_rows if r.get("scored", "yes") == "yes"]),
    ]
    scripts = sorted({r.get("script") or "latin" for r in gold_rows})
    if len(scripts) > 1:
        scopes += [(f"{x.title()} script", [r for r in gold_rows if (r.get("script") or "latin") == x]) for x in scripts]
    table = "\n".join(
        [
            "| Scope | N | Correct / false alarm / missed | Precision (95% CI) | Recall (95% CI) | F1 |",
            "|---|---:|---:|---:|---:|---:|",
            *(_table_row(name, subset) for name, subset in scopes if subset),
        ]
    )

    print()
    # When both people gave every row the same label, kappa is 0/0: undefined, not perfect.
    kappa_value = "undefined" if kappa.degenerate else f"{kappa.kappa:.2f}"
    band = "both used a single label throughout" if kappa.degenerate else kappa_band(kappa.kappa)
    kappa_detail = f"n={kappa.n}, po={kappa.observed_agreement:.2f}, pe={kappa.expected_agreement:.2f}"
    print(f"Cohen's kappa: {kappa_value} ({band}) — {kappa_detail}")
    print(f"Disagreements between annotator_a/annotator_b: {consensus.disagreement_count} of {kappa.n}")

    markdown = [
        f"<!-- generated by scripts/validate_detector.py score --sheet {sheet_path} on "
        f"{datetime.now(timezone.utc).isoformat()} -->",
        "",
        table,
        "",
        f"Cohen's kappa: **{kappa_value}** ({band}) — {kappa_detail}",
        "",
        f"Disagreements: {consensus.disagreement_count} of {kappa.n} rows "
        f"({unresolved} still unresolved / not yet adjudicated).",
        "",
    ]
    md_text = "\n".join(markdown)
    if args.out:
        Path(args.out).write_text(md_text, encoding="utf-8")
        print(f"\nMarkdown table written to {args.out}")
    else:
        print("\n--- markdown (paste into docs) ---")
        print(md_text)

    return 0


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------


def main() -> int:
    parser = argparse.ArgumentParser(description="AC-12 detector validation: sample, blind-label, score.")
    sub = parser.add_subparsers(dest="command", required=True)

    p_export = sub.add_parser("export", help="sample stored observations into a blind labelling sheet")
    p_export.add_argument("--out", required=True, help="path to write the labelling sheet (CSV)")
    p_export.add_argument("--brand", default="all", help="brand key, or 'all' brands with stored data (default)")
    p_export.add_argument("--run", metavar="RUN_ID", help="only this run, instead of every stored run (prefix ok)")
    p_export.add_argument("--answers", type=int, default=50, help="number of answers to sample (default 50)")
    p_export.add_argument("--seed", type=int, default=None, help="random seed, for a reproducible sample")
    p_export.add_argument(
        "--blind", dest="blind", action="store_true", default=True,
        help="hide the detector verdict in a sidecar file (default)",
    )
    p_export.add_argument(
        "--no-blind", dest="blind", action="store_false",
        help="put the detector verdict directly in the sheet (not for real labelling)",
    )
    p_export.set_defaults(func=cmd_export)

    p_merge = sub.add_parser("merge", help="copy the labellers' downloaded files into the sheet")
    p_merge.add_argument("--sheet", required=True, help="the sheet `export` wrote (updated in place)")
    p_merge.add_argument("--a", help="labels file from labeller A")
    p_merge.add_argument("--b", help="labels file from labeller B")
    p_merge.add_argument("--adjudicated", help="labels file from the person settling disagreements")
    p_merge.set_defaults(func=cmd_merge)

    p_score = sub.add_parser("score", help="score a filled-in labelling sheet against the detector")
    p_score.add_argument("--sheet", required=True, help="the filled-in labelling sheet (CSV)")
    p_score.add_argument("--sidecar", default=None, help="path to the verdicts sidecar (default: <sheet>.verdicts.json)")
    p_score.add_argument("--out", default=None, help="write the markdown results table here (default: print only)")
    p_score.set_defaults(func=cmd_score)

    args = parser.parse_args()
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
