"""Ramp inlet: shape, grid, theory estimate and flow-solver run.

All lengths are in capture heights: the ramp tip is at (0, 0) and the cowl lip at height 1.
"""
import warnings
from math import cos, sin, sqrt, tan

import numpy as np

from .solver import GM, G, Flow, _outlet, conserved, primitives
from .theory import area_ratio, normal_shock, p_ratio, rad, ramp_system, shock_angle

DEFAULTS = {
    "margin": 0.03,       # height of the point where the ramp shocks meet, above the lip
    "cowl_drop": 6.0,     # inside cowl angle at the lip, deg below the last ramp's angle
    "cowl_wedge": 3.0,    # lip wedge angle, deg (outside angle minus inside angle)
    "throat": 1.0,        # throat area / entrance area
    "shoulder": 1.0,      # shoulder length / entrance height
    "exit": 1.35,         # diffuser exit area / throat area
    "diffuser": 3.0,      # diffuser length / entrance height
}


class Shape:
    """Ramps whose shocks all meet just above the cowl lip at the design Mach number, then a
    shoulder that turns the duct back to horizontal and a short subsonic diffuser. The margin
    keeps the low-pressure air behind the cowl's own shock out of the inlet, for a small spill."""

    def __init__(self, M_design, angles, **options):
        o = {**DEFAULTS, **options}
        s = ramp_system(M_design, angles)
        if s is None:
            raise ValueError("a ramp shock is detached at the design Mach number")
        self.angles, self.M_design = list(angles), M_design
        # corners: ramp k starts where its shock line, run back from the meeting point, meets ramp k-1
        th, px, py = 0.0, 0.0, 0.0
        ym = 1 + o["margin"]
        self.xl, self.yl = ym / tan(s["stages"][0]["beta"]), 1.0
        cx, cy = [0.0], [0.0]
        for d, st in zip(angles[:-1], s["stages"][1:]):
            th += d
            a = th + st["beta"]
            t = ((ym - py) * cos(a) - (self.xl - px) * sin(a)) / (sin(th) * cos(a) - cos(th) * sin(a))
            px, py = px + t * cos(th), py + t * sin(th)
            cx.append(px)
            cy.append(py)
        th += angles[-1]
        self.theta = th
        # entrance: perpendicular from the lip to the last ramp
        h = (self.xl - px) * -sin(th) + (self.yl - py) * cos(th)
        self.h = h
        fx, fy = self.xl + h * sin(th), self.yl - h * cos(th)
        self.xf, self.yf = fx, fy
        self.cx, self.cy = cx + [fx], cy + [fy]
        # shoulder: parabola from the ramp slope to horizontal
        self.Ls = o["shoulder"] * h
        self.xs = fx + self.Ls
        self.ytop = fy + self.Ls * tan(th) / 2
        self.yc = self.ytop + o["throat"] * h
        cowl = th - rad(o["cowl_drop"])
        if cowl < 0:
            raise ValueError("the cowl lip would point downwards: reduce the cowl drop")
        self.tin, self.tout = tan(cowl), tan(cowl + rad(o["cowl_wedge"]))
        if self.yc <= self.yl:
            raise ValueError("the cowl would have to turn downwards: lengthen the shoulder")
        self.xe = self.xs + o["diffuser"] * h
        self.drop = (o["exit"] - 1) * o["throat"] * h
        self.y_exit = self.yc - self.ytop + self.drop
        for k in range(1, 101):
            x = self.xl + (self.xe - self.xl) * k / 100
            if self.cowl_outside(x) <= self.cowl_inside(x):
                raise ValueError("the inside of the cowl would cross its outside: reduce the cowl drop")

    def body(self, x):
        """Height of the ramp, shoulder and diffuser floor."""
        if x <= 0:
            return 0.0
        for k in range(len(self.cx) - 1):
            if x <= self.cx[k + 1]:
                t = (x - self.cx[k]) / (self.cx[k + 1] - self.cx[k])
                return self.cy[k] + t * (self.cy[k + 1] - self.cy[k])
        if x <= self.xs:
            t = x - self.xf
            return self.yf + tan(self.theta) * (t - t * t / (2 * self.Ls))
        t = (x - self.xs) / (self.xe - self.xs)
        return self.ytop - self.drop * t * t * (3 - 2 * t)

    def cowl_inside(self, x):
        """Cubic from the lip (slope tin) to horizontal at the end of the shoulder."""
        if x <= self.xl:
            return self.yl
        if x >= self.xs:
            return self.yc
        L = self.xs - self.xl
        t = (x - self.xl) / L
        return self.yl + (self.yc - self.yl) * t * t * (3 - 2 * t) + self.tin * L * t * (1 - t) ** 2

    def cowl_outside(self, x):
        """Parabola from the lip to horizontal at the exit plane."""
        if x <= self.xl:
            return self.yl
        t = x - self.xl
        return self.yl + self.tout * (t - t * t / (2 * (self.xe - self.xl)))


def make_grid(shape, n=40):
    """n is the number of cells across the duct. Returns X, Y, njl, ilip."""
    ends = [-0.3] + shape.cx[:-1] + [shape.xl, shape.xs, shape.xe]
    d = 1.0 / n
    X = [ends[0]]
    ilip = 0
    for k in range(len(ends) - 1):
        a, b = ends[k], ends[k + 1]
        m = max(2, round((b - a) / d))
        X += [a + (b - a) * i / m for i in range(1, m + 1)]
        if b == shape.xl:
            ilip = len(X) - 1
    top = shape.cowl_outside(shape.xe) + 0.9
    nu = round(0.8 * n)
    q = 1.03
    Y = np.empty((n + nu + 2, len(X)))
    for i, x in enumerate(X):
        y0, y1, y2 = shape.body(x), shape.cowl_inside(x), shape.cowl_outside(x)
        for j in range(n + 1):
            Y[j, i] = y0 + (y1 - y0) * j / n
        for j in range(nu + 1):
            Y[n + 1 + j, i] = y2 + (top - y2) * (q ** j - 1) / (q ** nu - 1)
    return np.array(X), Y, n, ilip


def theory(shape, M):
    """Shock-theory estimate at flight Mach M for this shape, or None if a ramp shock detaches.

    Captured air: the streamline that reaches the lip is traced back through the ramp shocks.
    Above the design Mach number the ramp shocks fall inside the lip, all air in front of the
    inlet is captured, and the recovery figure is only indicative.
    """
    s = ramp_system(M, shape.angles)
    if s is None:
        return None
    x, y = shape.xl, shape.yl
    th = shape.theta
    for k in range(len(shape.angles) - 1, -1, -1):
        up = th - shape.angles[k]
        a = up + s["stages"][k]["beta"]
        cx, cy = shape.cx[k], shape.cy[k]
        if (y - cy) * cos(a) < (x - cx) * sin(a):  # the lip is still behind this shock
            t = ((y - cy) * cos(a) - (x - cx) * sin(a)) / (sin(th) * cos(a) - cos(th) * sin(a))
            x, y = x - t * cos(th), y - t * sin(th)
        th = up
    s["capture"] = min(y, 1.0)
    b = shock_angle(M, np.arctan(shape.tout))
    s["cowl_attached"] = b is not None
    return s


def matched_mach(shape, M, recovery, capture=1.0):
    """Engine-face Mach number that swallows exactly the captured air at this recovery."""
    need = capture / (area_ratio(M) * shape.y_exit * recovery)  # A*/A at the exit
    if need >= 1:
        return 1.0
    lo, hi = 1e-6, 1.0
    for _ in range(100):
        mid = (lo + hi) / 2
        if 1 / area_ratio(mid) < need:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def start(shape, M, mach_e, n=40):
    """Flow object ready to run. mach_e is the Mach number the engine demands at the diffuser
    exit. The first guess is the shock-theory flow field with the last shock at the lip; starting
    from plain free stream would throw the last shock out of the inlet at high Mach numbers. If a
    ramp shock is detached, free stream is used."""
    X, Y, njl, ilip = make_grid(shape, n)
    f = Flow(X, Y, njl, ilip, (1.0, M, 0.0, 1 / G), 1 / G, mach_e)
    s = theory(shape, M)
    if s is None:
        return f
    zones = [(1.0, M, 0.0, 1 / G)]  # density, u, v, pressure ahead of and behind each shock
    r, p, a = 1.0, 1 / G, 0.0
    for st, d in zip(s["stages"], shape.angles):
        k = normal_shock(st["M_in"] * sin(st["beta"]))[1]
        r *= (k + GM / (G + 1)) / (k * GM / (G + 1) + 1)
        p *= k
        a += d
        q = st["M_out"] * sqrt(G * p / r)
        zones.append((r, q * cos(a), q * sin(a), p))
    k = normal_shock(s["M_last"])[1]
    r *= (k + GM / (G + 1)) / (k * GM / (G + 1) + 1)
    p *= k
    q = s["M_sub"] * sqrt(G * p / r)
    f.pb = p
    xc, yc = f.centres()
    for i in range(f.ni):
        x = xc[i]
        for j in range(f.nj):
            y = yc[j, i]
            if j < njl and (x - shape.xl) * cos(a) + (y - shape.yl) * sin(a) > 0:
                slope = (Y[0, i + 1] - Y[0, i] + Y[njl, i + 1] - Y[njl, i]) / (2 * (X[i + 1] - X[i]))
                c = 1 / sqrt(1 + slope * slope)
                f.U[j, i] = conserved(r, q * c, q * c * slope, p)
            elif j < njl or i < ilip:
                z, up = 0, 0.0
                for m, st in enumerate(s["stages"]):
                    b = up + st["beta"]
                    if (x - shape.cx[m]) * sin(b) > (y - shape.cy[m]) * cos(b):
                        z = m + 1
                    up += shape.angles[m]
                f.U[j, i] = conserved(*zones[z])
    return f


def settle(f, block=500, tol=2e-4, max_steps=20000, cfl=0.7):
    """Run until recovery and capture change by less than tol per block, twice in a row.
    Returns (steps used, settled?)."""
    last, calm = performance(f), 0
    for k in range(max_steps // block):
        f.run(block, cfl)
        new = performance(f)
        same = all(abs(new[q] - last[q]) < tol for q in ("recovery", "capture"))
        calm = calm + 1 if same and abs(new["mass_error"]) < 2e-3 else 0
        last = new
        if calm == 2:
            return (k + 1) * block, True
    return max_steps, False


def performance(f):
    """Recovery, captured air fraction, exit Mach, cowl drag coefficient and mass error."""
    r, u, v, p = primitives(f.U)
    M = f.inflow[1]
    dy = np.diff(f.Y[:, -1])
    nl = f.njl
    exit_state = [_outlet(r[j, -1], u[j, -1], v[j, -1], p[j, -1], f.pb) for j in range(nl)]
    re, ue, ve, pe = np.array(exit_state).T
    mf = re * ue * dy[:nl]
    m2 = (ue * ue + ve * ve) * re / (G * pe)
    p0 = pe * (1 + GM / 2 * m2) ** (G / GM) * G * p_ratio(M)
    out = float(mf.sum())
    up = float((r[nl:, -1] * u[nl:, -1] * dy[nl + 1:]).sum())
    dx = np.diff(f.X)
    slope = np.diff(f.Y[-1]) / dx
    top = float((r[-1] * (v[-1] - u[-1] * slope) * dx).sum())
    into = M * float(f.Y[-1, 0] - f.Y[0, 0])
    rise = np.diff(f.Y[nl + 1])[f.ilip:]
    drag = float(((p[nl, f.ilip:] - 1 / G) * rise).sum()) / (0.5 * M * M)
    if out > 0:
        recovery, mach_exit = float((p0 * mf).sum() / out), float((np.sqrt(m2) * mf).sum() / out)
    else:  # a surge has stopped the outflow for the moment
        recovery = mach_exit = float("nan")
    return {"recovery": recovery, "capture": out / M, "mach_exit": mach_exit,
            "cowl_drag": drag, "mass_error": (into - out - up - top) / into}


def design_run(shape, M, demand=1.0, n=40, max_steps=9000):
    """Settle the flow with the engine demanding `demand` times the Mach number that would swallow
    exactly the theoretical airflow at the theoretical recovery. Warns if the flow has not settled."""
    t = theory(shape, M)
    f = start(shape, M, demand * matched_mach(shape, M, t["recovery"], t["capture"]), n)
    if not settle(f, max_steps=max_steps)[1]:
        warnings.warn(f"flow not settled after {max_steps} steps at Mach {M:g}", RuntimeWarning, stacklevel=2)
    return f, t


def throttle_sweep(shape, M, demands, n=30, steps=3000):
    """Lower the engine demand step by step from one settled flow. Returns one row per demand."""
    f, t = design_run(shape, M, demands[0], n)
    me = matched_mach(shape, M, t["recovery"], t["capture"])
    rows = []
    for d in demands:
        f.mach_e = d * me
        f.run(steps, 0.7)
        rows.append({"demand": d, **performance(f)})
    return rows, t
