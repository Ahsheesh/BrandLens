"""Does the mention detector still find what the labels say is there? Run by CI (docs/DETECTOR_VALIDATION.md).

The labelled answers are real AI answers, so they are private: not in this repository, never printed.
Only counts and rates are printed. The dataset is pinned by its SHA-256 in eval/detector_baseline.json,
whose floors only go up.

    uv run python scripts/detector_gate.py pack --sheet labelling/sheet.csv --out ~/dataset --labelled-by ai
    uv run python scripts/detector_gate.py pin --dataset ~/dataset/detector_dataset.csv
    uv run python scripts/detector_gate.py check [--dataset FILE]
    uv run python scripts/detector_gate.py ratchet --old OLD_BASELINE.json

Without --dataset, `check` downloads it from DETECTOR_DATASET_URL (https), sending DETECTOR_DATASET_TOKEN
as a bearer header when set. With no address it skips. Exit codes: 0 passed or skipped, 1 below the
baseline, 2 could not run.
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import math
import os
import sys
from collections.abc import Mapping
from pathlib import Path

import httpx

_HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(_HERE.parent / "src"))
sys.path.insert(0, str(_HERE))

from validate_detector import _parse_label, _yn  # noqa: E402

from app.analysis.mention_detector import detect_mentions  # noqa: E402
from app.analysis.validation import precision_recall_f1  # noqa: E402
from app.brands.registry import get_brand  # noqa: E402

BASELINE = _HERE.parent / "eval" / "detector_baseline.json"
DATASET_NAME, CARD_NAME = "detector_dataset.csv", "DATASET_CARD.md"
COLUMNS = ["row_id", "brand_key", "run_id", "observation_id", "scored", "entity_id", "response_text", "label"]
MAX_BYTES = 50_000_000
csv.field_size_limit(MAX_BYTES)


class GateError(Exception):
    """A message of ours that is safe to print in a public log."""


def _rows(text: str) -> list[dict]:
    return list(csv.DictReader(io.StringIO(text, newline="")))


def _gold(row: Mapping[str, str]) -> bool | None:
    """The adjudicated label, else the one both gave, else the only one there is."""
    a, b, settled = (_parse_label(row.get(k, "")) for k in ("annotator_a", "annotator_b", "adjudicated"))
    if settled is not None:
        return settled
    return a if b is None or a == b else None


# --- the dataset


def pack(sheet: Path, out: Path, labelled_by: str) -> str:
    """Write the dataset and its card from a filled-in labelling sheet. Returns the dataset's SHA-256."""
    rows = [(row, _gold(row)) for row in _rows(sheet.read_text(encoding="utf-8"))]
    kept = [{**{k: row[k] for k in COLUMNS[:-1]}, "label": _yn(gold)} for row, gold in rows if gold is not None]
    if not kept:
        raise GateError("No row in the sheet has a settled label")
    brands = sorted({r["brand_key"] for r in kept})
    if len(brands) != 1:
        raise GateError(f"A dataset covers one brand; this sheet has {len(brands)}")
    kept.sort(key=lambda r: r["row_id"])
    buffer = io.StringIO(newline="")
    writer = csv.DictWriter(buffer, fieldnames=COLUMNS, lineterminator="\n")
    writer.writeheader()
    writer.writerows(kept)
    data = buffer.getvalue().encode("utf-8")
    digest = hashlib.sha256(data).hexdigest()

    by = (
        "**The labels were made by an AI, not by people.** Agreement with a human reader has not been measured."
        if labelled_by == "ai" else "The labels were made by people (docs/DETECTOR_VALIDATION.md)."
    )
    answers = len({(r["run_id"], r["observation_id"]) for r in kept})
    out.mkdir(parents=True, exist_ok=True)
    (out / DATASET_NAME).write_bytes(data)
    (out / CARD_NAME).write_text(
        f"# Mention detector dataset (private)\n\n{by}\n\n"
        f"It covers **one brand only** (`{brands[0]}`), so it says nothing about other brands, and nothing about "
        "Hindi or Marathi answers unless it was drawn from them.\n\n"
        f"- {answers} real AI answers, {len(kept)} yes/no rows ({len(rows) - len(kept)} unsettled rows left out)\n"
        f"- SHA-256 of `{DATASET_NAME}`: `{digest}`\n\n"
        "Holds real AI answers: never commit it to the public repository or print it in a log.\n",
        encoding="utf-8",
    )
    return digest


def fetch(env: Mapping[str, str]) -> bytes:
    url = env["DETECTOR_DATASET_URL"].strip()
    if not url.startswith("https://"):
        raise GateError("DETECTOR_DATASET_URL must start with https://")
    # GitHub's contents API returns the file itself only with this Accept; release assets with the other.
    headers = {"Accept": "application/vnd.github.raw+json" if "/contents/" in url else "application/octet-stream"}
    if token := env.get("DETECTOR_DATASET_TOKEN", "").strip():
        headers["Authorization"] = f"Bearer {token}"  # httpx drops it if redirected to another host
    try:
        response = httpx.get(url, headers=headers, timeout=60.0, follow_redirects=True)
    except (httpx.HTTPError, httpx.InvalidURL) as exc:  # their messages hold the address
        raise GateError(f"The dataset could not be downloaded ({type(exc).__name__})") from None
    if response.status_code != 200:
        raise GateError(f"The dataset could not be downloaded (HTTP {response.status_code})")
    if len(response.content) > MAX_BYTES:
        raise GateError("The dataset is larger than expected")
    return response.content


# --- measuring


def measure(data: bytes) -> dict[str, dict]:
    """Per scope: rows, correct / false alarm / missed, precision, recall. The detector and the
    brand's alias table are the ones in this checkout."""
    rows = _rows(data.decode("utf-8"))
    if not rows or set(COLUMNS) - set(rows[0]):
        raise GateError("The dataset is empty or not in the expected form")
    tables: dict[str, tuple] = {}
    found: dict[tuple, set[str]] = {}
    pairs = []
    for row in rows:
        brand = row["brand_key"]
        if brand not in tables:
            try:
                tables[brand] = get_brand(brand).alias_table()
            except KeyError:
                raise GateError("The dataset is about a brand this checkout does not have") from None
        kinds = {a.entity_id: a.entity_kind for a in tables[brand]}
        if row["entity_id"] not in kinds:
            raise GateError("The dataset names a business the brand no longer tracks")
        answer = (brand, row["run_id"], row["observation_id"])
        if answer not in found:
            found[answer] = {m.entity_id for m in detect_mentions(row["response_text"], tables[brand])}
        pairs.append((row, kinds[row["entity_id"]], row["entity_id"] in found[answer], _parse_label(row["label"])))

    scopes = {
        "overall": pairs,
        "scored": [p for p in pairs if p[0]["scored"] == "yes"],
        "self": [p for p in pairs if p[1] == "self"],
        "competitor": [p for p in pairs if p[1] == "competitor"],
    }
    out = {}
    for name, subset in scopes.items():
        if not subset:
            continue
        r = precision_recall_f1([p[2] for p in subset], [bool(p[3]) for p in subset])
        tp, fp, fn = r.true_positive, r.false_positive, r.false_negative
        out[name] = {
            "rows": r.support, "correct": tp, "false_alarm": fp, "missed": fn,
            "precision": r.precision if tp + fp else None,
            "recall": r.recall if tp + fn else None,
        }
    return out


# --- the baseline


def load_baseline(path: Path) -> dict:
    return json.loads(path.read_text(encoding="utf-8"))


def _floor(value: float) -> float:
    return math.floor(value * 10_000) / 10_000


def shortfalls(results: dict, baseline: dict) -> list[str]:
    out = []
    if results.get("overall", {}).get("rows", 0) < baseline["min_rows"]:
        out.append(f"fewer rows than the baseline's {baseline['min_rows']}")
    for scope, floors in baseline["floors"].items():
        for rate, floor in floors.items():
            value = results.get(scope, {}).get(rate)
            if value is None or value < floor:
                out.append(f"{scope} {rate} {'unknown' if value is None else f'{value:.4f}'} is below {floor:.4f}")
    return out


def loosened(old: dict, new: dict) -> list[str]:
    """What `new` asks for less of than `old`."""
    out = []
    if new["min_rows"] < old["min_rows"]:
        out.append(f"min_rows went from {old['min_rows']} to {new['min_rows']}")
    for scope, floors in old["floors"].items():
        for rate, floor in floors.items():
            now = new["floors"].get(scope, {}).get(rate)
            if now is None or now < floor:
                out.append(f"{scope} {rate} floor went from {floor} to {now}")
    if old.get("dataset_sha256") and not new.get("dataset_sha256"):
        out.append("the dataset is no longer pinned")
    return out


def table(results: dict, baseline: dict) -> str:
    def rate(scope: str, name: str) -> str:
        value, floor = results[scope][name], baseline["floors"].get(scope, {}).get(name)
        text = "-" if value is None else f"{value:.4f}"
        return text if floor is None else f"{text} (floor {floor:.4f})"

    lines = ["| Scope | Rows | Correct / false alarm / missed | Precision | Recall |", "|---|---:|---:|---:|---:|"]
    for scope, r in results.items():
        lines.append(
            f"| {scope} | {r['rows']} | {r['correct']} / {r['false_alarm']} / {r['missed']} | "
            f"{rate(scope, 'precision')} | {rate(scope, 'recall')} |"
        )
    return "\n".join(lines)


def pin(data: bytes, path: Path) -> list[str]:
    """Pin this dataset and raise the floors to what it measures. Refused, listing why, if it falls short."""
    baseline, results = load_baseline(path), measure(data)
    if short := shortfalls(results, baseline):
        return short
    for scope, r in results.items():
        floors = baseline["floors"].setdefault(scope, {})
        for rate in ("precision", "recall"):
            if r[rate] is not None:
                floors[rate] = max(floors.get(rate, 0.0), _floor(r[rate]))
    baseline["min_rows"] = max(baseline["min_rows"], results["overall"]["rows"])
    baseline["dataset_sha256"] = hashlib.sha256(data).hexdigest()
    path.write_text(json.dumps(baseline, indent=2) + "\n", encoding="utf-8")
    return []


def check(dataset: Path | None, path: Path, env: Mapping[str, str]) -> int:
    if dataset is None and not env.get("DETECTOR_DATASET_URL", "").strip():
        print("::notice title=Detector accuracy not checked::No private dataset is configured "
              "(DETECTOR_DATASET_URL). See docs/DETECTOR_VALIDATION.md.")
        return 0
    baseline = load_baseline(path)
    data = dataset.read_bytes() if dataset else fetch(env)
    pinned = baseline.get("dataset_sha256")
    if not pinned:
        raise GateError("No dataset is pinned yet: run `detector_gate.py pin` and commit the baseline")
    if hashlib.sha256(data).hexdigest() != pinned:
        raise GateError("The dataset is not the pinned version (SHA-256 differs)")
    results = measure(data)
    print("Mention detector against the private labelled answers (see the dataset card for who labelled them).")
    print(table(results, baseline))
    short = shortfalls(results, baseline)
    for problem in short:
        print(f"::error title=Detector accuracy fell::{problem}")
    return 1 if short else 0


def main(argv: list[str] | None = None, env: Mapping[str, str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--baseline", type=Path, default=BASELINE)
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("pack", help="make the private dataset and its card from a filled-in sheet")
    p.add_argument("--sheet", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True, help="a folder outside this repository")
    p.add_argument("--labelled-by", choices=("ai", "human"), required=True)
    for name in ("pin", "check"):
        p = sub.add_parser(name)
        p.add_argument("--dataset", type=Path, required=name == "pin")
    p = sub.add_parser("ratchet", help="fail if the baseline asks for less than an older one")
    p.add_argument("--old", type=Path, required=True)
    args = parser.parse_args(argv)

    try:
        if args.command == "pack":
            if args.out.resolve().is_relative_to(_HERE.parents[1]):
                raise GateError("Write the dataset outside the repository: it holds real AI answers")
            print(f"Dataset written. SHA-256 {pack(args.sheet, args.out, args.labelled_by)}")
            return 0
        if args.command == "pin":
            short = pin(args.dataset.read_bytes(), args.baseline)
            for problem in short:
                print(f"Not pinned: {problem}")
            if not short:
                print(f"Pinned. Commit {args.baseline.name}.")
            return 1 if short else 0
        if args.command == "ratchet":
            found = loosened(load_baseline(args.old), load_baseline(args.baseline))
            for problem in found:
                print(f"::error title=Detector baseline loosened::{problem}")
            return 1 if found else 0
        return check(args.dataset, args.baseline, os.environ if env is None else env)
    except GateError as exc:
        print(f"::error title=Detector accuracy not checked::{exc}")
    except Exception as exc:  # noqa: BLE001 - any other message could quote an answer
        print(f"::error title=Detector accuracy not checked::{type(exc).__name__}")
    return 2


if __name__ == "__main__":
    sys.exit(main())
