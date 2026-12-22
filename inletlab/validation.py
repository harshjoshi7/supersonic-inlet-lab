"""Solver test cases with exact answers. Used by the tests and by validate.py."""
from math import sqrt, tan

import numpy as np

from .solver import GM, G, Flow, conserved, primitives, simple_grid
from .theory import mach_from_pm, oblique_shock, p_ratio, prandtl_meyer, rad, shock_angle


def exact_riemann(left, right, s):
    """Density of the exact 1D Riemann solution at speeds s = x/t. States are (r, u, p)."""
    def wave(p, r, pk):
        c = sqrt(G * pk / r)
        if p > pk:
            return (p - pk) * sqrt(2 / ((G + 1) * r) / (p + GM / (G + 1) * pk))
        return 2 * c / GM * ((p / pk) ** (GM / (2 * G)) - 1)

    (rl, ul, pl), (rr, ur, pr) = left, right
    lo, hi = 1e-9, 100 * max(pl, pr)
    for _ in range(200):
        p = (lo + hi) / 2
        if wave(p, rl, pl) + wave(p, rr, pr) + ur - ul < 0:
            lo = p
        else:
            hi = p
    u = 0.5 * (ul + ur + wave(p, rr, pr) - wave(p, rl, pl))

    def side(s, r, uk, pk, sign):  # sign -1: left wave, +1: right wave, seen from outside in
        c = sqrt(G * pk / r)
        if p > pk:
            S = uk + sign * c * sqrt((G + 1) / (2 * G) * p / pk + GM / (2 * G))
            k = GM / (G + 1)
            return r if sign * (s - S) > 0 else r * (p / pk + k) / (k * p / pk + 1)
        cs = c * (p / pk) ** (GM / (2 * G))
        if sign * (s - (uk + sign * c)) > 0:
            return r
        if sign * (s - (u + sign * cs)) < 0:
            return r * (p / pk) ** (1 / G)
        return r * (2 / (G + 1) - sign * GM / ((G + 1) * c) * (uk - s)) ** (2 / GM)

    return np.array([side(x, rl, ul, pl, -1) if x < u else side(x, rr, ur, pr, 1) for x in s])


def shock_tube_error(n):
    """Mean absolute density error of Sod's shock tube at t = 0.2 with n cells."""
    x = np.linspace(0, 1, n + 1)
    X, Y, njl, ilip = simple_grid(x, 0 * x, 6 / n, 6)
    f = Flow(X, Y, njl, ilip, (1, 0, 0, 1), pb=0.1)
    xc = (x[1:] + x[:-1]) / 2
    f.U[:, xc > 0.5] = conserved(0.125, 0.0, 0.0, 0.1)
    steps = 5 * n // 4
    f.run(steps, dt=0.2 / steps)
    return float(np.abs(f.U[2, :, 0] - exact_riemann((1, 0, 1), (0.125, 0, 0.1), (xc - 0.5) / 0.2)).mean())


def _corner(M, angle, height, p_exact, p0_exact):
    """Flow over a wall that turns by angle at x = 0; wall pressure, and total pressure
    averaged by mass flow over the uniform region. The wall cell itself carries a one or two cell
    layer of wrong total pressure that starts at the corner; it is reported separately."""
    x = np.linspace(-0.2, 1, 145)
    X, Y, njl, ilip = simple_grid(x, np.where(x > 0, x * tan(angle), 0), height, 96)
    f = Flow(X, Y, njl, ilip, (1, M, 0, 1 / G))
    f.run(1200)
    r, u, v, p = primitives(f.U)
    m = np.sqrt((u * u + v * v) * r / (G * p))
    p0 = p / (1 + GM / 2 * m * m) ** (-G / GM) / ((1 / G) / p_ratio(M))
    xc, yc = f.centres()
    k = (xc > 0.6) & (xc < 0.9)
    layer = (yc - xc * tan(angle) < 0.2)[:, k]  # inside the uniform region
    flux = (r * u)[:, k] * np.diff(Y, axis=0)[np.r_[0:njl, njl + 1:f.nj + 1]][:, :-1][:, k] * layer
    return {"p": float(p[0, k].mean() * G), "p_exact": p_exact, "p0": float((p0[:, k] * flux).sum() / flux.sum()),
            "p0_wall_cell": float(p0[0, k].mean()), "p0_exact": p0_exact}


def ramp_shock(M, ramp_deg):
    _, p, p0, _ = oblique_shock(M, shock_angle(M, rad(ramp_deg)))
    return _corner(M, rad(ramp_deg), 1.2, p, p0)


def expansion_corner(M, turn_deg):
    M2 = mach_from_pm(prandtl_meyer(M) + rad(turn_deg))
    return _corner(M, -rad(turn_deg), 1.0, p_ratio(M2) / p_ratio(M), 1.0)
