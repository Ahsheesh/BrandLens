"""Run bundles: export then verify recomputes everything; tampering is caught and named."""

from __future__ import annotations

import io
import json
import random
import zipfile
from dataclasses import asdict
from pathlib import Path

import pytest

from app import paths
from app.analysis.gap_detector import detect_gaps
from app.analysis.scorer import score
from app.brands.registry import get_brand
from app.recommendation.engine import recommend_detailed
from app.tracking import store
from app.tracking.bundle import _observation, build_bundle, verify_bundle

BRAND = "gajanan_vada_pav"


@pytest.fixture
def run(tmp_path, monkeypatch):
    from app.pipeline.runner import run_pipeline

    monkeypatch.setattr(paths, "DATA_DIR", tmp_path)
    run_pipeline(BRAND, providers="synthetic", samples=2, round=1)
    snap = run_pipeline(BRAND, providers="synthetic", samples=2, round=2)
    light = store.load_snapshots(BRAND)[-1]
    return light, store.load_observations(BRAND, snap["run_id"])


def _bundle(light, observations):
    return build_bundle(light, observations, current_alias_table=get_brand(BRAND).alias_table())


def _statuses(report):
    return {c["check"]: c["status"] for c in report["checks"]}


def _rewrite(data: bytes, name: str, change, *, fix_manifest: bool) -> bytes:
    import hashlib

    with zipfile.ZipFile(io.BytesIO(data)) as z:
        files = {n: z.read(n) for n in z.namelist()}
    files[name] = change(files[name])
    if fix_manifest:
        manifest = json.loads(files["manifest.json"])
        manifest["files"][name] = hashlib.sha256(files[name]).hexdigest()
        files["manifest.json"] = json.dumps(manifest).encode()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        for n, d in files.items():
            z.writestr(n, d)
    return buf.getvalue()


def test_a_fresh_run_verifies_completely(run):
    report = verify_bundle(_bundle(*run))
    assert report["ok"], report["checks"]
    assert set(_statuses(report).values()) == {"pass"}
    assert report["manifest"]["files"].keys() >= {"observations.jsonl", "metrics.json", "config.json"}


def test_a_tampered_answer_fails_integrity_and_names_the_file(run):
    data = _rewrite(_bundle(*run), "observations.jsonl", lambda b: b.replace(b"Vada", b"Vadaa", 1), fix_manifest=False)
    report = verify_bundle(data)
    assert not report["ok"]
    integrity = next(c for c in report["checks"] if c["check"] == "integrity")
    assert integrity["status"] == "fail" and "observations.jsonl" in integrity["detail"]


def test_a_changed_result_fails_recomputation_even_with_a_fixed_manifest(run):
    def bump(b: bytes) -> bytes:
        results = json.loads(b)
        results["v2"]["entities"]["self"]["vi"] += 1.0
        return json.dumps(results).encode()

    report = verify_bundle(_rewrite(_bundle(*run), "metrics.json", bump, fix_manifest=True))
    assert _statuses(report)["integrity"] == "pass"
    assert _statuses(report)["v2_metrics"] == "fail"


def test_an_old_run_without_stored_aliases_skips_detection_but_checks_the_rest(run):
    light, observations = run
    old = {k: v for k, v in light.items() if k not in ("alias_table", "alias_signature", "metrics_v2", "uptake_priors")}
    old["recommendations"], old["recommendation_status"] = [], "failed"
    report = verify_bundle(_bundle(old, observations))
    statuses = _statuses(report)
    assert statuses["detection"] == statuses["recommendations"] == "skipped"
    assert statuses["v1_score"] == statuses["v2_metrics"] == statuses["gaps"] == "pass"
    assert report["ok"]


def test_a_run_stored_under_metrics_v20_still_verifies_with_its_own_formulas():
    """Made by the code before v2.1 (commit 8880e5a), with prose answers, gaps and v2.0 gains."""
    data = (Path(__file__).parents[2] / "fixtures" / "run_metrics_v2_0.zip").read_bytes()
    report = verify_bundle(data)
    assert set(_statuses(report).values()) == {"pass"}, report["checks"]
    assert report["manifest"]["metric_version"] == "v2.0"


def _first_format(light, observations):
    """The run as it was stored before 30 September 2026: the first action table, no translatable
    reasoning, no Visibility Index and no alias table."""
    obs = [_observation(o) for o in observations if o.get("scored") is not False]
    rivals = get_brand(BRAND).competitor_ids()
    recs = recommend_detailed(detect_gaps(obs, "self", rivals), obs, "self", rivals, entity_names=light["entities"],
                              max_recommendations=50, first_action_table=True).passed
    newer = ("reasoning_key", "reasoning_params", "evidence_count")
    old = {k: v for k, v in light.items() if k not in (
        "alias_table", "alias_signature", "metrics_v2", "uptake_priors", "recommendation_status",
        "recommendation_error", "recommendations_total")}
    old["recommendations"] = [{k: v for k, v in asdict(r).items() if k not in newer} for r in recs][:10]
    return old


def _with_problem_first_gap(run):
    """Make the 'how do I' answers name nobody, so that intent has a presence gap."""
    light, observations = run
    observations = [{**o, "response_text": "", "mentions": []} if o["intent_type"] == "problem_first" else o
                    for o in observations]
    assert any(o["intent_type"] == "problem_first" for o in observations)
    obs = [_observation(o) for o in observations if o.get("scored") is not False]
    rivals = get_brand(BRAND).competitor_ids()
    boot = light["bootstrap"]
    result = score(obs, "self", rivals, n_bootstrap=boot["iterations"], rng=random.Random(boot["seed"]))
    light = {**light, "analysis_result": asdict(result), "gaps": [asdict(g) for g in detect_gaps(obs, "self", rivals)]}
    return light, observations


def test_a_run_from_before_the_action_table_changed_is_checked_against_its_own_table(run):
    light, observations = _with_problem_first_gap(run)
    old = _first_format(light, observations)
    problem_first = {g["gap_id"] for g in old["gaps"] if g["detail"].get("intent_type") == "problem_first"}
    assert any(r["action"] == "community_answer" and r["gap_id"] in problem_first for r in old["recommendations"])
    report = verify_bundle(_bundle(old, observations))
    assert _statuses(report)["recommendations"] == "pass", report["checks"]
    assert report["ok"], report["checks"]

    old["recommendations"][0] = {**old["recommendations"][0], "priority": 99.0}
    assert _statuses(verify_bundle(_bundle(old, observations)))["recommendations"] == "fail"


def test_an_old_run_whose_brand_setup_is_gone_still_checks_what_it_can(run):
    light, observations = run
    report = verify_bundle(build_bundle(_first_format(light, observations), observations))
    statuses = _statuses(report)
    assert statuses["detection"] == statuses["v2_metrics"] == "skipped"
    assert statuses["v1_score"] == statuses["gaps"] == statuses["recommendations"] == "pass", report["checks"]
