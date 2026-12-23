"""Run every validation case and write results/validation.md. Exit code 1 if a target is missed."""
import sys
from concurrent.futures import ProcessPoolExecutor

from inletlab.inlet import Shape, design_run, performance, throttle_sweep
from inletlab.theory import normal_shock, optimum_ramps, p_ratio, ramp_system, ramps_to_mach
from inletlab.validation import expansion_corner, ramp_shock, shock_tube_error

# NACA TM-1140 Table 2: Mach, shocks in total, normal Mach of each ramp shock, Mach before the
# last shock, static pressure behind it / free-stream total pressure
TM1140 = [(2.0, 2, 1.308, 1.591, .650), (2.5, 2, 1.581, 1.784, .573), (3.0, 2, 1.837, 1.998, .460),
          (3.5, 2, 2.071, 2.211, .347), (4.0, 2, 2.289, 2.412, .260), (2.0, 3, 1.170, 1.520, .666),
          (2.5, 3, 1.342, 1.611, .624), (3.0, 3, 1.500, 1.729, .555), (3.5, 3, 1.665, 1.851, .471),
          (4.0, 3, 1.810, 1.975, .395), (2.0, 4, 1.115, 1.503, .668), (2.5, 4, 1.226, 1.550, .643),
          (3.0, 4, 1.353, 1.620, .594), (3.5, 4, 1.466, 1.697, .542), (4.0, 4, 1.573, 1.778, .495)]
SWEEP = [1.12, 1.08, 1.06, 1.04, 1.02, 1.0, 0.97, 0.94]


def optimum_shape(M, n=2):
    return Shape(M, optimum_ramps(M, n)["angles"])


def design(n):
    f, t = design_run(optimum_shape(2.0), 2.0, n=n, max_steps=14000)
    return performance(f), t


def one_ramp(_):
    """This flow keeps swinging, so return the lowest and highest recovery over 10,000 more steps."""
    f, t = design_run(optimum_shape(2.0, 1), 2.0, 1.03, n=30)
    swing = []
    for _ in range(20):
        f.run(500, 0.7)
        swing.append(performance(f)["recovery"])
    return min(swing), max(swing), t


def offdesign(M):
    f, t = design_run(optimum_shape(2.5, 1), M, 1.3, n=40, max_steps=20000)
    return performance(f), t


def sweep(M):
    return throttle_sweep(optimum_shape(M), M, SWEEP)


def main():
    out, bad = [], []

    def check(name, got, want, tol, fmt="{:.4f}"):
        ok = abs(got - want) <= tol
        if not ok:
            bad.append(name)
        out.append(f"| {name} | {fmt.format(got)} | {fmt.format(want)} | {tol:g} | {'pass' if ok else 'MISS'} |")

    def table(title, note=""):
        out.extend(["", f"## {title}", ""] + ([note, ""] if note else [])
                   + ["| Case | This project | Reference | Tolerance | Result |", "|---|---|---|---|---|"])

    with ProcessPoolExecutor(7) as ex:
        tube = [ex.submit(shock_tube_error, n) for n in (100, 200, 400)]
        ramps = [ex.submit(ramp_shock, 2, 10), ex.submit(ramp_shock, 3, 20), ex.submit(expansion_corner, 2, 10)]
        sweeps = {M: ex.submit(sweep, M) for M in (3.0, 2.5, 2.0)}
        designs = {n: ex.submit(design, n) for n in (45, 30, 20)}
        single = ex.submit(one_ramp, 0)
        off = {M: ex.submit(offdesign, M) for M in (2.5, 2.25, 2.0)}
    tube, ramps = [j.result() for j in tube], [j.result() for j in ramps]

    table("Shock theory", "NACA Report 1135 tables.")
    for M, m2, p, p0 in ((1.5, .7011, 2.458, .9298), (2, .5774, 4.5, .7209), (3, .4752, 10.33, .3283)):
        a = normal_shock(M)
        check(f"Mach {M} normal shock, Mach behind", a[0], m2, 5.1e-5)
        check(f"Mach {M} normal shock, p2/p1", a[1], p, 5.1e-3, "{:.3f}")
        check(f"Mach {M} normal shock, p02/p01", a[2], p0, 5.1e-5)
    table("Ramp losses against NASA SUPIN",
          "Mach 1.7 slowed to 1.3 by equal-strength ramps. Reference: J. W. Slater, NTRS 20200000515, Table 3.")
    for n, p0 in ((1, .9824), (2, .9952), (3, .9979)):
        check(f"{n} ramp(s), total pressure kept", ramp_system(1.7, ramps_to_mach(1.7, n, 1.3))["p0_ramps"], p0, 2e-4)

    out.extend(["", "## Best ramps against NACA TM-1140 (1947), Table 2", "",
                "Static pressure behind the last shock over free-stream total pressure, at its maximum. The last",
                "column puts the report's own printed shock strengths into the shock equations. Where it differs from",
                "the printed pressure, the 1947 table does not agree with itself. These rows are shown, not scored.", "",
                "| Mach | Ramps | This project | Printed | From printed shock strengths |", "|---|---|---|---|---|"])
    for M, n, Mn, Ml, p in TM1140:
        m2, _, rn = normal_shock(Ml)
        own = normal_shock(Mn)[2] ** (n - 1) * rn * p_ratio(m2)
        out.append(f"| {M} | {n - 1} | {optimum_ramps(M, n - 1, 'static')['score']:.3f} | {p:.3f} | {own:.3f} |")

    table("Flow solver against exact solutions")
    check("Shock tube, mean density error, 400 cells", tube[2], 0, 0.004)
    check("Shock tube, error ratio 200 to 400 cells", tube[1] / tube[2], 2, 0.4, "{:.2f}")
    for name, r in zip(("Mach 2, 10 deg ramp", "Mach 3, 20 deg ramp", "Mach 2, 10 deg expansion"), ramps):
        check(f"{name}, wall pressure ratio", r["p"], r["p_exact"], 0.01 * r["p_exact"])
        check(f"{name}, total pressure kept", r["p0"], r["p0_exact"], 0.01 * r["p0_exact"])
    out.extend(["", "The single cell next to the wall holds a thin layer of wrong total pressure that starts at the sharp "
                "corner (" + ", ".join(f"{r['p0_wall_cell']:.3f}" for r in ramps) + " in the three cases). Refining the "
                "grid makes the layer thinner but does not remove it."])

    table("Full inlet at its design point", "Two optimum ramps, Mach 2, engine demand matched to shock theory.")
    for n, j in sorted(designs.items()):
        p, t = j.result()
        check(f"Recovery, {n} cells across the duct", p["recovery"], t["recovery"], 0.01)
        check(f"Air captured, {n} cells", p["capture"], t["capture"], 0.01)
        check(f"Air in minus air out, {n} cells", p["mass_error"], 0, 1e-3)
    low, high, t = single.result()
    out.append("")
    out.append(f"One optimum ramp at Mach 2 with 3% extra demand does not settle: recovery swings between "
               f"{low:.3f} and {high:.3f} (theory limit {t['recovery']:.3f}).")

    table("Air captured away from the design Mach number",
          "One-ramp inlet designed for Mach 2.5. Reference: lip streamline traced back through the ramp "
          "shocks. The engine demands 30% more than the matched Mach number, which keeps the last shock inside the "
          "duct; with 10% extra this one-ramp inlet expels it at Mach 2.5, and the reference no longer applies.")
    for M, j in sorted(off.items()):
        p, t = j.result()
        check(f"Flight Mach {M}", p["capture"], t["capture"], 0.02)

    out.extend(["", "## Lowering the engine demand", "",
                "Demand 1.00 is the engine-face Mach number that matches shock theory exactly. Each cell shows",
                "recovery / air captured. A sudden drop in air captured means the last shock has been expelled.", "",
                "| Demand | " + " | ".join(f"Mach {M}" for M in sorted(sweeps)) + " |", "|---|---|---|---|"])
    res = {M: j.result() for M, j in sorted(sweeps.items())}
    for k, d in enumerate(SWEEP):
        out.append(f"| {d:.2f} | " + " | ".join(f"{r[0][k]['recovery']:.3f} / {r[0][k]['capture']:.3f}" for r in res.values()) + " |")
    out.append("")
    for M, (rows, t) in res.items():
        held = []
        for r in rows:
            if r["capture"] < t["capture"] - 0.03:
                break
            held.append(r)
        best = held[-1]
        out.append(f"- Mach {M}: theory {t['recovery']:.3f} / {t['capture']:.3f}. Last point with the shock held: demand "
                   f"{best['demand']:.2f}, recovery {best['recovery']:.3f}, {best['recovery'] - t['recovery']:+.3f} from theory.")
    text = ["# Validation report", "", "Written by `python validate.py`.", "",
            f"**{sum('| pass |' in x for x in out)} of {sum('| pass |' in x or '| MISS |' in x for x in out)} scored checks pass.**"
            + (f" Missed: {'; '.join(bad)}." if bad else "")] + out
    open("results/validation.md", "w", encoding="utf8", newline="\n").write("\n".join(text) + "\n")
    print("\n".join(text))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
