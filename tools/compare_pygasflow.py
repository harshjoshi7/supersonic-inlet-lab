"""Independent cross-check of inletlab/theory.py against pygasflow (GPL-3.0, github.com/Davide-sd/pygasflow).

pygasflow is only run here for comparison; none of its code is used in this project.
    pip install -r requirements-dev.txt
    python tools/compare_pygasflow.py
"""
import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import pygasflow  # noqa: E402
from pygasflow.solvers import isentropic_solver, normal_shockwave_solver, oblique_shockwave_solver  # noqa: E402
from inletlab import theory as t  # noqa: E402

worst = {}


def note(name, a, b):
    worst[name] = max(worst.get(name, 0), abs(float(a) / float(b) - 1))


cases = 0
for i in range(41):
    M = 1.2 + 0.07 * i
    s = isentropic_solver("m", M, to_dict=True)
    note("isentropic p/p0", t.p_ratio(M), s["pr"])
    note("area ratio A/A*", t.area_ratio(M), s["ars"])
    note("Prandtl-Meyer angle", t.deg(t.prandtl_meyer(M)), s["pm"])
    n, own = normal_shockwave_solver("mu", M, to_dict=True), t.normal_shock(M)
    note("normal shock, Mach behind", own[0], n["md"])
    note("normal shock, p02/p01", own[2], n["tpr"])
    for k in (0.2, 0.5, 0.8):
        d = k * t.max_deflection(M)[0]
        b = t.shock_angle(M, d)
        o, own = oblique_shockwave_solver("mu", M, "theta", t.deg(d), to_dict=True), t.oblique_shock(M, b)
        note("oblique shock, angle", t.deg(b), o["beta"])
        note("oblique shock, Mach behind", own[0], o["md"])
        note("oblique shock, p02/p01", own[2], o["tpr"])
        cases += 1
rows = [f"| {k} | {v:.1e} |" for k, v in worst.items()]
ok = max(worst.values()) < 1e-6
text = ["# Cross-check against pygasflow", "", f"pygasflow {pygasflow.__version__}, Mach 1.2 to 4.0, {cases} oblique shocks. "
        "Written by `python tools/compare_pygasflow.py`.", "", "| Quantity | Largest relative difference |", "|---|---|", *rows, "",
        "Target 1e-6: " + ("pass." if ok else "MISSED.")]
Path("results/pygasflow_check.md").write_text("\n".join(text) + "\n", encoding="utf8")
print("\n".join(text))
sys.exit(0 if ok and not math.isnan(sum(worst.values())) else 1)
