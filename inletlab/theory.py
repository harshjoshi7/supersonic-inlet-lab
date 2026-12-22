"""Shock theory for ramp (external-compression) inlets. Perfect gas, angles in radians.

Equations: NACA Report 1135 (1953). Ramp optimum: K. Oswatitsch, NACA TM-1140 (1947).
Starting limit: A. Kantrowitz and C. Donaldson, NACA ACR L5D20 (1945).
"""
from math import asin, atan, cos, exp, inf, pi, sin, sqrt, tan

GAMMA = 1.4
R_AIR = 287.05287  # J/(kg K), US Standard Atmosphere 1976


def p_ratio(M, g=GAMMA):
    """Static to total pressure, isentropic."""
    return (1 + (g - 1) / 2 * M * M) ** (-g / (g - 1))


def area_ratio(M, g=GAMMA):
    """A/A* at Mach number M."""
    return (2 / (g + 1) * (1 + (g - 1) / 2 * M * M)) ** ((g + 1) / (2 * (g - 1))) / M


def prandtl_meyer(M, g=GAMMA):
    k = sqrt((g + 1) / (g - 1))
    b = sqrt(M * M - 1)
    return k * atan(b / k) - atan(b)


def mach_from_pm(nu, g=GAMMA):
    lo, hi = 1.0, 50.0
    for _ in range(100):
        mid = (lo + hi) / 2
        if prandtl_meyer(mid, g) < nu:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def normal_shock(M, g=GAMMA):
    """(Mach behind, p2/p1, p02/p01)."""
    m2 = M * M
    M2 = sqrt((1 + (g - 1) / 2 * m2) / (g * m2 - (g - 1) / 2))
    p = 1 + 2 * g / (g + 1) * (m2 - 1)
    p0 = (((g + 1) * m2 / ((g - 1) * m2 + 2)) ** (g / (g - 1))
          * ((g + 1) / (2 * g * m2 - (g - 1))) ** (1 / (g - 1)))
    return M2, p, p0


def deflection(M, beta, g=GAMMA):
    """Flow turning angle through an oblique shock at angle beta."""
    n = M * sin(beta)
    return atan(2 / tan(beta) * (n * n - 1) / (M * M * (g + cos(2 * beta)) + 2))


def max_deflection(M, g=GAMMA):
    """(largest attached turning angle, shock angle there); NACA 1135 eq. 168."""
    m2 = M * M
    s2 = ((g + 1) / 4 * m2 - 1
          + sqrt((g + 1) * (1 + (g - 1) / 2 * m2 + (g + 1) / 16 * m2 * m2))) / (g * m2)
    beta = asin(sqrt(s2))
    return deflection(M, beta, g), beta


def shock_angle(M, delta, g=GAMMA):
    """Weak-shock angle for a turning angle, or None if the shock is detached."""
    if M <= 1:
        return None
    dmax, bmax = max_deflection(M, g)
    if delta > dmax:
        return None
    lo, hi = asin(1 / M), bmax
    for _ in range(100):
        mid = (lo + hi) / 2
        if deflection(M, mid, g) < delta:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def oblique_shock(M, beta, g=GAMMA):
    """(Mach behind, p2/p1, p02/p01, turning angle) for a shock at angle beta."""
    d = deflection(M, beta, g)
    Mn2, p, p0 = normal_shock(M * sin(beta), g)
    return Mn2 / sin(beta - d), p, p0, d


def ramp_system(M, angles, g=GAMMA):
    """March through the ramp shocks and a final normal shock.

    angles: turning angle of each ramp. Returns None if a ramp shock is detached or the
    flow is no longer supersonic before the final shock.
    """
    stages, p0, Mi = [], 1.0, M
    for d in angles:
        b = shock_angle(Mi, d, g)
        if b is None:
            return None
        M2, _, r, _ = oblique_shock(Mi, b, g)
        stages.append({"M_in": Mi, "beta": b, "M_out": M2, "p0_ratio": r})
        p0 *= r
        Mi = M2
    if Mi <= 1:
        return None
    M_sub, _, rn = normal_shock(Mi, g)
    return {"stages": stages, "M_last": Mi, "p0_ramps": p0, "M_sub": M_sub, "recovery": p0 * rn}


def _equal_strength(M, Mn, n, g):
    """Ramp angles for n oblique shocks with the same normal Mach number Mn, or None."""
    angles = []
    for _ in range(n):
        if Mn >= M:
            return None
        beta = asin(Mn / M)
        if beta > max_deflection(M, g)[1]:
            return None
        M, _, _, d = oblique_shock(M, beta, g)
        if M <= 1:
            return None
        angles.append(d)
    return angles, M


def optimum_ramps(M, n, objective="total", g=GAMMA):
    """Ramp angles giving the best pressure recovery with n ramps.

    Oswatitsch showed that the oblique shocks must then have equal normal Mach numbers, which
    leaves one unknown. objective "total" maximises total pressure; "static" maximises the
    static pressure behind the last shock, as tabulated in TM-1140 Table 2.
    """
    def score(Mn):
        s = _equal_strength(M, Mn, n, g)
        if s is None:
            return -inf
        M_last = s[1]
        M_sub, _, rn = normal_shock(M_last, g)
        r = rn * normal_shock(Mn, g)[2] ** n
        return r * p_ratio(M_sub, g) if objective == "static" else r

    N = 400
    grid = [1 + (M - 1) * i / N for i in range(N)]
    k = max(range(N), key=lambda i: score(grid[i]))
    lo, hi = grid[max(k - 1, 0)], grid[min(k + 1, N - 1)]
    for _ in range(80):  # ternary search inside the best bracket
        a, b = lo + (hi - lo) / 3, hi - (hi - lo) / 3
        if score(a) < score(b):
            lo = a
        else:
            hi = b
    Mn = (lo + hi) / 2
    angles, M_last = _equal_strength(M, Mn, n, g)
    return {"angles": angles, "Mn": Mn, "M_last": M_last, "score": score(Mn)}


def ramps_to_mach(M, n, M_exit, g=GAMMA):
    """n equal-strength ramps that slow the flow from M to M_exit (still supersonic)."""
    lo, hi = 1.0, 1.0
    while True:  # find a normal Mach number that slows the flow too much
        hi += 0.01
        s = _equal_strength(M, hi, n, g)
        if s is None or s[1] < M_exit:
            break
    for _ in range(100):
        mid = (lo + hi) / 2
        s = _equal_strength(M, mid, n, g)
        if s is not None and s[1] > M_exit:
            lo = mid
        else:
            hi = mid
    return _equal_strength(M, lo, n, g)[0]


def kantrowitz_contraction(M, g=GAMMA):
    """Largest entrance/throat area ratio that still starts by itself at entrance Mach M."""
    M2, _, _ = normal_shock(M, g)
    return area_ratio(M2, g)


def atmosphere(h):
    """(T in K, p in Pa) from the US Standard Atmosphere 1976, 0 to 32 km geopotential."""
    g0, T, p, base = 9.80665, 288.15, 101325.0, 0.0
    if not 0 <= h <= 32000:
        raise ValueError("altitude must be between 0 and 32 km")
    for top, lapse in ((11000.0, -0.0065), (20000.0, 0.0), (32000.0, 0.001)):
        z = min(h, top) - base
        if lapse == 0:
            p *= exp(-g0 * z / (R_AIR * T))
        else:
            T2 = T + lapse * z
            p *= (T2 / T) ** (-g0 / (R_AIR * lapse))
            T = T2
        if h <= top:
            break
        base = top
    return T, p


def deg(x):
    return x * 180 / pi


def rad(x):
    return x * pi / 180
