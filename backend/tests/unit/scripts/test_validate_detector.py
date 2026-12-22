"""The labelling round end to end: export -> merge -> score. Labels here are made up to exercise
the arithmetic; they say nothing about the detector's real accuracy."""

import csv
import importlib.util
import json
import sys
from pathlib import Path

import pytest

from app import paths

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "validate_detector.py"
BRAND = "gajanan_vada_pav"


@pytest.fixture
def tool(monkeypatch, tmp_path):
    spec = importlib.util.spec_from_file_location("validate_detector", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path / "data")

    def run(*argv):
        monkeypatch.setattr(sys, "argv", ["validate_detector.py", *map(str, argv)])
        return module.main()

    return run


def _store_run(run_id, answers):
    folder = paths.DATA_DIR / "tracking" / BRAND
    folder.mkdir(parents=True, exist_ok=True)
    name = f"{run_id}.observations.jsonl"
    rows = [
        {"observation_id": f"{provider}:q0-s{i}", "query_text": "best vada pav?", "provider_id": provider,
         "response_text": text, "scored": True}
        for i, (provider, text) in enumerate(answers)
    ]
    (folder / name).write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf-8")
    with (folder.parent / f"{BRAND}.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps({"brand_key": BRAND, "run_id": run_id, "observations_file": name}) + "\n")


def _rows(path):
    with path.open(newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def _labels(path, rows, yes):
    lines = [f'"{r["row_id"]}",{"yes" if (r["response_text"], r["entity_label"]) in yes else "no"}' for r in rows]
    path.write_text("row_id,label\n" + "\n".join(lines) + "\n", encoding="utf-8")
    return path


def test_export_samples_whole_real_answers_across_runs(tool, tmp_path):
    _store_run("run1", [("gemini", "Try Gajanan."), ("synthetic", "Demo: Ashok Vada Pav.")])
    _store_run("run2", [("gemini", "Go to Jumbo King."), ("replay", "Try Gajanan.")])
    sheet = tmp_path / "out" / "sheet.csv"
    assert tool("export", "--out", sheet, "--seed", 1) == 0

    rows = _rows(sheet)
    assert {r["response_text"] for r in rows} == {"Try Gajanan.", "Go to Jumbo King."}  # no demo, no repeat
    assert len(rows) == len({r["row_id"] for r in rows}) == 2 * 6  # every tracked business, unique ids


def test_export_refuses_when_only_demo_data_exists(tool, tmp_path):
    _store_run("run1", [("synthetic", "Demo: Ashok Vada Pav.")])
    assert tool("export", "--out", tmp_path / "sheet.csv") == 1


def test_labelling_page_hides_verdicts_and_escapes_answers(tool, tmp_path):
    _store_run("run1", [("gemini", "Gajanan </script><script>alert(1)</script>")])
    tool("export", "--out", tmp_path / "sheet.csv")
    page = (tmp_path / "sheet.label.html").read_text(encoding="utf-8")
    assert "verdict" not in page and "detected" not in page
    assert "<script>alert(1)" not in page


def test_merge_and_score(tool, tmp_path, capsys):
    good, missed = "Try Gajanan.", "Go to Arram Vada Pav."
    _store_run("run1", [("gemini", good), ("gemini", missed)])
    sheet = tmp_path / "sheet.csv"
    tool("export", "--out", sheet, "--seed", 1)
    rows = _rows(sheet)

    truth = {(good, "Gajanan Vada Pav"), (missed, "Aaram Vada Pav")}
    a = _labels(tmp_path / "a.csv", rows, truth)
    b = _labels(tmp_path / "b.csv", rows, {(good, "Gajanan Vada Pav")})
    assert tool("merge", "--sheet", sheet, "--a", a, "--b", b) == 0
    assert "1 disagreement(s) to settle" in capsys.readouterr().out
    assert (tmp_path / "sheet.disagreements.html").exists()

    c = _labels(tmp_path / "c.csv", [r for r in rows if r["entity_label"] == "Aaram Vada Pav"], truth)
    tool("merge", "--sheet", sheet, "--adjudicated", c)
    assert tool("score", "--sheet", sheet, "--out", tmp_path / "result.md") == 0
    result = (tmp_path / "result.md").read_text(encoding="utf-8")
    # Overall: 1 found, 0 false alarms, 1 missed. Competitor: precision is 0/0, shown as unknown.
    assert "| Overall | 12 | 1 / 0 / 1 | 1.00 (0.21–1.00) | 0.50 (0.09–0.91) | 0.67 |" in result
    assert "| Competitor | 10 | 0 / 0 / 1 | — | 0.00 (0.00–0.79) | 0.00 |" in result


def test_merge_rejects_labels_from_another_export(tool, tmp_path, capsys):
    _store_run("run1", [("gemini", "Try Gajanan.")])
    sheet = tmp_path / "sheet.csv"
    tool("export", "--out", sheet)
    other = tmp_path / "a.csv"
    other.write_text("row_id,label\nsomething-else,yes\n", encoding="utf-8")
    assert tool("merge", "--sheet", sheet, "--a", other) == 1
    assert "not in the sheet" in capsys.readouterr().out


def test_kappa_is_undefined_when_everyone_used_one_label(tool, tmp_path):
    _store_run("run1", [("gemini", "Which city are you in?")])
    sheet = tmp_path / "sheet.csv"
    tool("export", "--out", sheet)
    labels = _labels(tmp_path / "all_no.csv", _rows(sheet), set())
    tool("merge", "--sheet", sheet, "--a", labels, "--b", labels)
    tool("score", "--sheet", sheet, "--out", tmp_path / "result.md")
    assert "Cohen's kappa: **undefined**" in (tmp_path / "result.md").read_text(encoding="utf-8")
