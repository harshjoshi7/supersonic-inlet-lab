"""Write tests/js/reference.json: Python results that the browser code must reproduce."""
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from inletlab.inlet import Shape, matched_mach, performance, start, theory  # noqa: E402
from inletlab.theory import atmosphere, optimum_ramps  # noqa: E402

# design Mach, ramps, flight Mach, demand, cells across, steps, options
CASES = [(2.0, 2, 2.0, 1.0, 20, 600, {}), (2.5, 1, 2.1, 1.3, 16, 500, {}), (3.0, 2, 3.0, 1.12, 20, 500, {}),
         (1.6, 3, 1.6, 1.1, 16, 400, {"margin": 0.05, "cowl_drop": 4, "exit": 1.5}),
         (3.0, 2, 3.0, 0.8, 16, 800, {}), (2.5, 2, 2.0, 1.0, 16, 400, {})]


def build():
    out = {"atmosphere": [[h, *atmosphere(h)] for h in (0, 5000, 11000, 15000, 20000, 25000, 32000)], "cases": []}
    for Md, n, M, demand, cells, steps, opts in CASES:
        o = optimum_ramps(Md, n)
        s = Shape(Md, o["angles"], **opts)
        t = theory(s, M)
        me = demand * (matched_mach(s, M, t["recovery"], t["capture"]) if t else 0.4)
        f = start(s, M, me, cells)
        f.run(steps, 0.7)
        out["cases"].append({
            "M_design": Md, "ramps": n, "M": M, "cells": cells, "steps": steps, "options": opts, "mach_e": me,
            "angles": o["angles"], "recovery": t and t["recovery"], "capture": t and t["capture"],
            "cowl_attached": t and t["cowl_attached"], "ni": f.ni, "nj": f.nj, "ilip": f.ilip, "pb": f.pb,
            "U": f.U.reshape(-1, 4)[::23].ravel().tolist(), "performance": performance(f)})
    return out


if __name__ == "__main__":
    path = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "tests/js/reference.json"
    path.write_text(json.dumps(build()), encoding="utf8")
