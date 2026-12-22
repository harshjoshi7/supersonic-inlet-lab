"""The browser code must reproduce freshly computed Python results."""
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]


@pytest.mark.skipif(shutil.which("node") is None, reason="Node.js is not installed")
def test_browser_code_matches_python(tmp_path):
    ref = tmp_path / "reference.json"
    subprocess.run([sys.executable, "tools/make_reference.py", str(ref)], cwd=ROOT, check=True)
    r = subprocess.run(["node", "tests/js/check_port.mjs", str(ref)], cwd=ROOT, capture_output=True, text=True, encoding="utf8")
    assert r.returncode == 0, r.stdout + r.stderr
