"""2D Euler equations, cell-centred finite volume, on a grid whose vertical lines are straight.

Second order in space (limited linear reconstruction), HLLC fluxes blended to the more
dissipative HLL flux at strong shocks (which prevents the "carbuncle" shock instability),
two-stage Runge-Kutta in time.

Two stacked blocks share one array. Rows 0..njl-1 lie under the cowl line and rows njl..nj-1
above it. For columns i >= ilip the line between them is the cowl: a solid wall on both sides.
The back pressure acts on the lower block, or on the whole outlet if there is no cowl.

Units: free-stream density and speed of sound are 1, so p = 1/gamma and velocity = Mach.
References: E. F. Toro, Riemann Solvers and Numerical Methods for Fluid Dynamics (HLLC, HLL,
MUSCL, exact Riemann relations); G. D. van Albada et al., Astron. Astrophys. 108 (1982), limiter.

The loops are written out one by one because web/js/solver.js is the same code in JavaScript.
"""
from math import sqrt

import numba
import numpy as np

G = 1.4
GM = G - 1
EPS = 1e-4
RELAX = 0.01  # per step


@numba.njit(cache=True, error_model="numpy")
def _hllc(rl, ul, vl, pl, rr, ur, vr, pr, nx, ny, w):
    """Flux through a face with area vector (nx, ny), from left to right. w=1 is pure HLL."""
    a = sqrt(nx * nx + ny * ny)
    nx /= a
    ny /= a
    ql = ul * nx + vl * ny
    qr = ur * nx + vr * ny
    cl = sqrt(G * pl / rl)
    cr = sqrt(G * pr / rr)
    el = pl / GM + 0.5 * rl * (ul * ul + vl * vl)
    er = pr / GM + 0.5 * rr * (ur * ur + vr * vr)
    # Einfeldt wave speeds from Roe averages
    sl = sqrt(rl)
    sr = sqrt(rr)
    s = sl + sr
    u = (sl * ul + sr * ur) / s
    v = (sl * vl + sr * vr) / s
    h = (sl * (el + pl) / rl + sr * (er + pr) / rr) / s
    c = sqrt(GM * (h - 0.5 * (u * u + v * v)))
    q = u * nx + v * ny
    SL = min(ql - cl, q - c)
    SR = max(qr + cr, q + c)
    if SL >= 0:
        return a * rl * ql, a * (rl * ql * ul + pl * nx), a * (rl * ql * vl + pl * ny), a * ql * (el + pl)
    if SR <= 0:
        return a * rr * qr, a * (rr * qr * ur + pr * nx), a * (rr * qr * vr + pr * ny), a * qr * (er + pr)
    f0 = f1 = f2 = f3 = 0.0
    if w < 1:
        SM = (pr - pl + rl * ql * (SL - ql) - rr * qr * (SR - qr)) / (rl * (SL - ql) - rr * (SR - qr))
        if SM >= 0:
            k = rl * (SL - ql) / (SL - SM)
            f0 = rl * ql + SL * (k - rl)
            f1 = rl * ql * ul + pl * nx + SL * (k * (ul + (SM - ql) * nx) - rl * ul)
            f2 = rl * ql * vl + pl * ny + SL * (k * (vl + (SM - ql) * ny) - rl * vl)
            f3 = ql * (el + pl) + SL * (k * (el / rl + (SM - ql) * (SM + pl / (rl * (SL - ql)))) - el)
        else:
            k = rr * (SR - qr) / (SR - SM)
            f0 = rr * qr + SR * (k - rr)
            f1 = rr * qr * ur + pr * nx + SR * (k * (ur + (SM - qr) * nx) - rr * ur)
            f2 = rr * qr * vr + pr * ny + SR * (k * (vr + (SM - qr) * ny) - rr * vr)
            f3 = qr * (er + pr) + SR * (k * (er / rr + (SM - qr) * (SM + pr / (rr * (SR - qr)))) - er)
    if w > 0:
        d = 1 / (SR - SL)
        m = SL * SR
        g0 = (SR * rl * ql - SL * rr * qr + m * (rr - rl)) * d
        g1 = (SR * (rl * ql * ul + pl * nx) - SL * (rr * qr * ur + pr * nx) + m * (rr * ur - rl * ul)) * d
        g2 = (SR * (rl * ql * vl + pl * ny) - SL * (rr * qr * vr + pr * ny) + m * (rr * vr - rl * vl)) * d
        g3 = (SR * ql * (el + pl) - SL * qr * (er + pr) + m * (er - el)) * d
        f0 += w * (g0 - f0)
        f1 += w * (g1 - f1)
        f2 += w * (g2 - f2)
        f3 += w * (g3 - f3)
    return a * f0, a * f1, a * f2, a * f3


@numba.njit(cache=True, error_model="numpy")
def _slope(a, b):
    """van Albada limited slope from two neighbouring differences. EPS keeps it smooth where the
    differences vanish; without it the steady solution never settles."""
    return (a * (b * b + EPS) + b * (a * a + EPS)) / (a * a + b * b + 2 * EPS)


@numba.njit(cache=True, error_model="numpy")
def _keep_positive(face, cell):
    """Fall back to the cell average where the reconstructed density or pressure is extreme."""
    if face[0] < 0.4 * cell[0] or face[3] < 0.4 * cell[3]:
        for k in range(4):
            face[k] = cell[k]


@numba.njit(cache=True, error_model="numpy")
def _floor(U, j, i):
    """Last resort in violent transients: density and pressure may not fall below 1% of the
    free-stream values. Never active in the validated steady flows (checked by the tests)."""
    r = U[j, i, 0]
    if r < 0.01:
        U[j, i, 1] *= 0.01 / r if r > 0.001 else 0.0
        U[j, i, 2] *= 0.01 / r if r > 0.001 else 0.0
        U[j, i, 0] = r = 0.01
    e = 0.5 * (U[j, i, 1] * U[j, i, 1] + U[j, i, 2] * U[j, i, 2]) / r + 0.01 / (G * GM)
    if U[j, i, 3] < e:
        U[j, i, 3] = e


@numba.njit(cache=True, error_model="numpy")
def _outlet(r, u, v, p, pb):
    """State at an outflow face held at pressure pb: the interior state after the exact wave
    that raises or lowers its pressure to pb. If that wave is swept out, the interior state.
    If the flow would run back in, the exit acts as a closed end (no air enters from outside)."""
    c = sqrt(G * p / r)
    ub = 0.0
    if pb > p:
        z = pb / p
        if u - c * sqrt(1 + (G + 1) / (2 * G) * (z - 1)) >= 0:
            return r, u, v, p
        k = GM / (G + 1)
        ub = u - (pb - p) * sqrt(2 / ((G + 1) * r) / (pb + k * p))
        if ub >= 0:
            return r * (z + k) / (k * z + 1), ub, v, pb
    elif u >= c:
        return r, u, v, p
    J = u + 2 * c / GM
    if ub < 0:
        cb = J * GM / 2  # u = 0
    else:
        cb = min(max(c * (pb / p) ** (GM / (2 * G)), J * GM / (G + 1)), J * GM / 2)  # 0 <= u <= sonic
    t = cb / c
    rb = r * t ** (2 / GM)
    return rb, J - 2 * cb / GM, v, rb * cb * cb / G


@numba.njit(cache=True, error_model="numpy")
def residual(U, W, S, R, X, Y, ni, njl, nj, ilip, inflow, pb):
    """Net flux out of every cell. U, W, R are (nj, ni, 4); W holds r, u, v, p."""
    for j in range(nj):
        for i in range(ni):
            r = U[j, i, 0]
            u = U[j, i, 1] / r
            v = U[j, i, 2] / r
            W[j, i, 0] = r
            W[j, i, 1] = u
            W[j, i, 2] = v
            W[j, i, 3] = GM * (U[j, i, 3] - 0.5 * r * (u * u + v * v))
            for k in range(4):
                R[j, i, k] = 0.0
    # shock sensor: 0 in smooth flow, 1 next to a strong pressure jump
    for j in range(nj):
        for i in range(ni):
            p = W[j, i, 3]
            s = 0.0
            if i > 0:
                q = W[j, i - 1, 3]
                s = max(s, abs(p - q) / min(p, q))
            if i < ni - 1:
                q = W[j, i + 1, 3]
                s = max(s, abs(p - q) / min(p, q))
            if j > 0 and not (j == njl and i >= ilip):
                q = W[j - 1, i, 3]
                s = max(s, abs(p - q) / min(p, q))
            if j < nj - 1 and not (j == njl - 1 and i >= ilip):
                q = W[j + 1, i, 3]
                s = max(s, abs(p - q) / min(p, q))
            S[j, i] = min(max((s - 0.1) / 0.3, 0.0), 1.0)
    a = np.zeros(4)
    b = np.zeros(4)
    # faces between columns: vertical, area vector (dy, 0)
    for j in range(nj):
        row = j if j < njl else j + 1
        for i in range(ni + 1):
            dy = Y[row + 1, i] - Y[row, i]
            if i == 0:
                f0, f1, f2, f3 = _hllc(inflow[0], inflow[1], inflow[2], inflow[3], W[j, 0, 0], W[j, 0, 1],
                                       W[j, 0, 2], W[j, 0, 3], dy, 0.0, S[j, 0])
            elif i == ni:
                r, u, v, p = _outlet(W[j, i - 1, 0], W[j, i - 1, 1], W[j, i - 1, 2], W[j, i - 1, 3],
                                     pb if j < njl or ilip >= ni else 0.0)
                f0 = dy * r * u
                f1 = f0 * u + dy * p
                f2 = f0 * v
                f3 = dy * u * (p / GM + 0.5 * r * (u * u + v * v) + p)
            else:
                for k in range(4):
                    wm = W[j, i - 2, k] if i > 1 else inflow[k]
                    wl = W[j, i - 1, k]
                    wr = W[j, i, k]
                    wp = W[j, i + 1, k] if i < ni - 1 else wr
                    a[k] = wl + 0.5 * _slope(wl - wm, wr - wl)
                    b[k] = wr - 0.5 * _slope(wr - wl, wp - wr)
                _keep_positive(a, W[j, i - 1])
                _keep_positive(b, W[j, i])
                f0, f1, f2, f3 = _hllc(a[0], a[1], a[2], a[3], b[0], b[1], b[2], b[3],
                                       dy, 0.0, max(S[j, i - 1], S[j, i]))
            if i > 0:
                R[j, i - 1, 0] += f0
                R[j, i - 1, 1] += f1
                R[j, i - 1, 2] += f2
                R[j, i - 1, 3] += f3
            if i < ni:
                R[j, i, 0] -= f0
                R[j, i, 1] -= f1
                R[j, i, 2] -= f2
                R[j, i, 3] -= f3
    # faces between rows: area vector (-dy, dx), pointing up
    for i in range(ni):
        dx = X[i + 1] - X[i]
        for j in range(nj + 1):
            row = j if j <= njl else j + 1
            cowl = j == njl and i >= ilip
            if j == 0 or cowl:  # solid wall below cell j
                nx = -(Y[row + (1 if cowl else 0), i + 1] - Y[row + (1 if cowl else 0), i])
                p = W[j, i, 3] - 0.5 * _slope(W[j + 1, i, 3] - W[j, i, 3], W[j + 2, i, 3] - W[j + 1, i, 3])
                R[j, i, 1] -= p * nx
                R[j, i, 2] -= p * dx
            if cowl:  # and solid wall above cell j-1
                nx = -(Y[row, i + 1] - Y[row, i])
                p = W[j - 1, i, 3] - 0.5 * _slope(W[j - 2, i, 3] - W[j - 1, i, 3], W[j - 3, i, 3] - W[j - 2, i, 3])
                R[j - 1, i, 1] += p * nx
                R[j - 1, i, 2] += p * dx
            if j == 0 or cowl:
                continue
            nx = -(Y[row, i + 1] - Y[row, i])
            if j == nj:  # open top: the state outside equals the state inside
                r, u, v, p = W[j - 1, i, 0], W[j - 1, i, 1], W[j - 1, i, 2], W[j - 1, i, 3]
                q = u * nx + v * dx
                R[j - 1, i, 0] += r * q
                R[j - 1, i, 1] += r * q * u + p * nx
                R[j - 1, i, 2] += r * q * v + p * dx
                R[j - 1, i, 3] += q * (p / GM + 0.5 * r * (u * u + v * v) + p)
                continue
            for k in range(4):
                wl = W[j - 1, i, k]
                wr = W[j, i, k]
                low = j == 1 or (j == njl + 1 and i >= ilip)
                top = j == nj - 1 or (j == njl - 1 and i >= ilip)
                wm = wl if low else W[j - 2, i, k]
                wp = wr if top else W[j + 1, i, k]
                a[k] = wl + 0.5 * _slope(wl - wm, wr - wl)
                b[k] = wr - 0.5 * _slope(wr - wl, wp - wr)
            _keep_positive(a, W[j - 1, i])
            _keep_positive(b, W[j, i])
            f0, f1, f2, f3 = _hllc(a[0], a[1], a[2], a[3], b[0], b[1], b[2], b[3],
                                   nx, dx, max(S[j - 1, i], S[j, i]))
            R[j - 1, i, 0] += f0
            R[j - 1, i, 1] += f1
            R[j - 1, i, 2] += f2
            R[j - 1, i, 3] += f3
            R[j, i, 0] -= f0
            R[j, i, 1] -= f1
            R[j, i, 2] -= f2
            R[j, i, 3] -= f3


@numba.njit(cache=True, error_model="numpy")
def engine_pressure(U, Y, ni, njl, pb, mach_e):
    """Move the exit pressure a little towards the value at which the exit flow, at its present
    average total pressure, has the Mach number the engine demands."""
    m = 0.0
    m0 = 0.0
    for j in range(njl):
        r = U[j, ni - 1, 0]
        u = U[j, ni - 1, 1] / r
        v = U[j, ni - 1, 2] / r
        p = GM * (U[j, ni - 1, 3] - 0.5 * r * (u * u + v * v))
        f = max(r * u, 0.0) * (Y[j + 1, ni] - Y[j, ni])
        m += f
        m0 += f * p * (1 + GM / 2 * (u * u + v * v) * r / (G * p)) ** (G / GM)
    if m <= 0:
        return pb
    return pb + RELAX * (m0 / m * (1 + GM / 2 * mach_e * mach_e) ** (-G / GM) - pb)


@numba.njit(cache=True, error_model="numpy")
def advance(U, X, Y, ni, njl, nj, ilip, inflow, pb, mach_e, steps, cfl, dt):
    """Take steps of two-stage Runge-Kutta. dt = 0 gives every cell its own time step (steady
    problems only); otherwise all cells use dt. mach_e > 0 lets the exit pressure follow the
    engine's demand. Returns the last mean density change rate and the exit pressure."""
    W = np.zeros((nj, ni, 4))
    R = np.zeros((nj, ni, 4))
    S = np.zeros((nj, ni))
    V = np.zeros((nj, ni, 4))
    T = np.zeros((nj, ni))
    res = 0.0
    for _ in range(steps):
        if mach_e > 0:
            pb = engine_pressure(U, Y, ni, njl, pb, mach_e)
        residual(U, W, S, R, X, Y, ni, njl, nj, ilip, inflow, pb)
        res = 0.0
        for j in range(nj):
            row = j if j < njl else j + 1
            for i in range(ni):
                dx = X[i + 1] - X[i]
                h0 = Y[row + 1, i] - Y[row, i]
                h1 = Y[row + 1, i + 1] - Y[row, i + 1]
                area = 0.5 * (h0 + h1) * dx
                if dt > 0:
                    T[j, i] = dt / area
                else:
                    c = sqrt(G * W[j, i, 3] / W[j, i, 0])
                    nx = 0.5 * (Y[row, i] - Y[row, i + 1] + Y[row + 1, i] - Y[row + 1, i + 1])
                    T[j, i] = cfl / ((abs(W[j, i, 1]) + c) * 0.5 * (h0 + h1)
                                     + abs(W[j, i, 1] * nx + W[j, i, 2] * dx) + c * sqrt(nx * nx + dx * dx))
                res += abs(R[j, i, 0]) / area
                for k in range(4):
                    V[j, i, k] = U[j, i, k]
                    U[j, i, k] -= T[j, i] * R[j, i, k]
                _floor(U, j, i)
        residual(U, W, S, R, X, Y, ni, njl, nj, ilip, inflow, pb)
        for j in range(nj):
            for i in range(ni):
                for k in range(4):
                    U[j, i, k] = 0.5 * (V[j, i, k] + U[j, i, k] - T[j, i] * R[j, i, k])
                _floor(U, j, i)
    return res / (ni * nj), pb


def primitives(U):
    """(density, u, v, pressure) arrays."""
    r, u, v = U[..., 0], U[..., 1] / U[..., 0], U[..., 2] / U[..., 0]
    return r, u, v, GM * (U[..., 3] - 0.5 * r * (u * u + v * v))


def conserved(r, u, v, p):
    return np.stack([r, r * u, r * v, p / GM + 0.5 * r * (u * u + v * v)], axis=-1)


class Flow:
    """A grid, its flow state and its boundary conditions."""

    def __init__(self, X, Y, njl, ilip, inflow, pb=0.0, mach_e=0.0):
        self.X, self.Y = np.asarray(X, float), np.asarray(Y, float)
        self.ni, self.nj, self.njl, self.ilip = len(X) - 1, len(Y) - 2, njl, ilip
        self.inflow, self.pb = np.asarray(inflow, float), float(pb)
        self.mach_e = float(mach_e)
        self.U = np.empty((self.nj, self.ni, 4))
        self.U[:] = conserved(*self.inflow)

    def run(self, steps, cfl=0.8, dt=0.0):
        r, self.pb = advance(self.U, self.X, self.Y, self.ni, self.njl, self.nj, self.ilip, self.inflow,
                             self.pb, self.mach_e, steps, cfl, dt)
        if not np.isfinite(r):
            raise FloatingPointError("the flow solution diverged")
        return r

    def centres(self):
        low = np.r_[0:self.njl, self.njl + 1:self.nj + 1]
        yc = self.Y[:, :-1] + self.Y[:, 1:]
        return (self.X[:-1] + self.X[1:]) / 2, (yc[low] + yc[low + 1]) / 4


def simple_grid(xw, yw, height, nj):
    """Grid above a wall polyline up to a flat top, with no cowl."""
    njl = nj // 2
    t = np.linspace(0, 1, nj + 1)[:, None]
    y = np.asarray(yw)[None, :] * (1 - t) + height * t
    return np.asarray(xw), np.vstack([y[:njl + 1], y[njl:]]), njl, len(xw) - 1
