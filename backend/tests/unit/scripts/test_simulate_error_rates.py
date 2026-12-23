"""scripts/simulate_error_rates.py keeps running when the statistics code changes."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "simulate_error_rates.py"


def test_the_script_runs_and_prints_every_kind_of_figure():
    result = subprocess.run(
        [sys.executable, str(SCRIPT), "--trials", "2"], capture_output=True, text=True, timeout=60, check=False
    )
    assert result.returncode == 0, result.stderr
    for figure in ("false alarms", "power, simulated runs", "power, ideal differences", "95% interval contains"):
        assert figure in result.stdout
