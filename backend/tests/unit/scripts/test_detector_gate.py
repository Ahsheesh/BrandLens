"""The CI detector check, on made-up answers. Nothing here is a real AI answer."""

import csv
import hashlib
import importlib.util
import json
from pathlib import Path

import httpx
import pytest

from app import paths

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "detector_gate.py"
_SPEC = importlib.util.spec_from_file_location("detector_gate", SCRIPT)
gate = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(gate)

SECRET = "MARKERANSWER"
FIELDS = [*gate.COLUMNS[:-1], "entity_kind", "annotator_a", "annotator_b", "adjudicated"]


@pytest.fixture(autouse=True)
def data_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(paths, "DATA_DIR", tmp_path / "data")


def _sheet(path, rows):
    with path.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS)
        writer.writeheader()
        for i, (text, entity, a, b, settled) in enumerate(rows):
            writer.writerow({
                "row_id": f"r{i}", "brand_key": "gajanan_vada_pav", "run_id": "run", "observation_id": f"o{i}",
                "scored": "yes", "entity_id": entity, "response_text": text, "entity_kind": "",
                "annotator_a": a, "annotator_b": b, "adjudicated": settled,
            })
    return path


ROWS = [
    (f"Try Gajanan Vada Pav. {SECRET}", "self", "yes", "", ""),           # found
    (f"Try Ashok Vada Pav. {SECRET}", "ashok_vada_pav", "yes", "yes", ""),  # found
    (f"Try Ashok Vada Pav. {SECRET}", "self", "no", "", ""),              # rightly absent
    (f"A stall by the station. {SECRET}", "self", "yes", "", ""),         # missed
    (f"Unsettled. {SECRET}", "self", "yes", "no", ""),                    # left out
]


@pytest.fixture
def files(tmp_path):
    gate.pack(_sheet(tmp_path / "sheet.csv", ROWS), tmp_path / "dataset", "ai")
    baseline = tmp_path / "baseline.json"
    baseline.write_text(json.dumps({"dataset_sha256": None, "min_rows": 4, "floors": {"overall": {"precision": 0.9, "recall": 0.6}}}))
    return tmp_path / "dataset" / gate.DATASET_NAME, baseline


def test_the_card_says_who_labelled_and_what_it_covers(files):
    card = (files[0].parent / gate.CARD_NAME).read_text()
    assert "made by an AI, not by people" in card and "one brand only" in card
    assert hashlib.sha256(files[0].read_bytes()).hexdigest() in card
    assert SECRET not in card


def test_pin_then_check_prints_counts_and_never_an_answer(files, capsys):
    dataset, baseline = files
    assert gate.main(["--baseline", str(baseline), "pin", "--dataset", str(dataset)]) == 0
    stored = json.loads(baseline.read_text())
    assert stored["floors"]["overall"] == {"precision": 1.0, "recall": 0.6666}  # raised, never lowered
    assert gate.main(["--baseline", str(baseline), "check", "--dataset", str(dataset)], env={}) == 0
    out = capsys.readouterr().out
    assert "| overall | 4 | 2 / 0 / 1 |" in out and SECRET not in out and "Gajanan" not in out


def test_a_fall_in_accuracy_fails(files, capsys):
    dataset, baseline = files
    gate.main(["--baseline", str(baseline), "pin", "--dataset", str(dataset)])
    stored = json.loads(baseline.read_text())
    stored["floors"]["overall"]["recall"] = 0.9
    baseline.write_text(json.dumps(stored))
    assert gate.main(["--baseline", str(baseline), "check", "--dataset", str(dataset)], env={}) == 1
    assert "overall recall 0.6667 is below 0.9000" in capsys.readouterr().out


def test_pin_refuses_a_dataset_below_the_floors(files, capsys):
    dataset, baseline = files
    stored = json.loads(baseline.read_text())
    stored["floors"]["overall"]["recall"] = 0.99
    baseline.write_text(json.dumps(stored))
    assert gate.main(["--baseline", str(baseline), "pin", "--dataset", str(dataset)]) == 1
    assert json.loads(baseline.read_text()) == stored


def test_another_version_of_the_dataset_is_refused(files, capsys):
    dataset, baseline = files
    gate.main(["--baseline", str(baseline), "pin", "--dataset", str(dataset)])
    dataset.write_bytes(dataset.read_bytes() + b"\n")
    assert gate.main(["--baseline", str(baseline), "check", "--dataset", str(dataset)], env={}) == 2
    assert "not the pinned version" in capsys.readouterr().out


def test_not_configured_skips_with_a_notice(capsys):
    assert gate.main(["check"], env={"DETECTOR_DATASET_URL": ""}) == 0
    assert capsys.readouterr().out.startswith("::notice")


def test_download_failures_never_show_the_address_or_token(files, monkeypatch, capsys):
    env = {"DETECTOR_DATASET_URL": "https://host.example/private/contents/x", "DETECTOR_DATASET_TOKEN": "TOKENSECRET"}
    seen = {}

    def get(url, headers, **kwargs):
        seen.update(headers)
        raise httpx.ConnectError(f"cannot reach {url} with TOKENSECRET")

    monkeypatch.setattr(httpx, "get", get)
    assert gate.main(["--baseline", str(files[1]), "check"], env=env) == 2
    out = capsys.readouterr().out
    assert "host.example" not in out and "TOKENSECRET" not in out and "ConnectError" in out
    assert seen == {"Accept": "application/vnd.github.raw+json", "Authorization": "Bearer TOKENSECRET"}
    assert gate.main(["--baseline", str(files[1]), "check"], env={"DETECTOR_DATASET_URL": "http://x.example"}) == 2


def test_an_unexpected_error_is_named_but_not_quoted(files, capsys):
    dataset, baseline = files
    bad = dataset.read_text().replace(",yes\n", f",{SECRET}\n")
    dataset.write_text(bad)
    stored = json.loads(baseline.read_text())
    stored["dataset_sha256"] = hashlib.sha256(dataset.read_bytes()).hexdigest()
    baseline.write_text(json.dumps(stored))
    assert gate.main(["--baseline", str(baseline), "check", "--dataset", str(dataset)], env={}) == 2
    assert SECRET not in capsys.readouterr().out


def test_the_baseline_only_goes_up(tmp_path):
    old = {"dataset_sha256": "a", "min_rows": 10, "floors": {"overall": {"recall": 0.9}}}
    assert gate.loosened(old, old) == []
    assert gate.loosened(old, {**old, "floors": {"overall": {"recall": 0.95}, "self": {"recall": 1.0}}}) == []
    for worse in ({"min_rows": 9}, {"floors": {"overall": {"recall": 0.89}}}, {"floors": {}}, {"dataset_sha256": None}):
        assert gate.loosened(old, {**old, **worse})


def test_the_dataset_stays_outside_the_repository(tmp_path, capsys):
    sheet = _sheet(tmp_path / "sheet.csv", ROWS)
    out = SCRIPT.parents[1] / "labelling" / "x"
    assert gate.main(["pack", "--sheet", str(sheet), "--out", str(out), "--labelled-by", "ai"]) == 2
    assert not out.exists()
