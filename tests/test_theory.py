"""Shock theory against published tables and against a brute-force optimum."""
import pytest
from inletlab.theory import (area_ratio, atmosphere, deg, kantrowitz_contraction, mach_from_pm, max_deflection,
                             normal_shock, oblique_shock, optimum_ramps, p_ratio, prandtl_meyer, rad,
                             ramp_system, ramps_to_mach, shock_angle)


def test_isentropic_naca1135_mach2():
    assert p_ratio(2) == pytest.approx(0.1278, abs=5e-5)
    assert area_ratio(2) == pytest.approx(1.688, abs=5e-4)
    assert deg(prandtl_meyer(2)) == pytest.approx(26.38, abs=5e-3)
    assert mach_from_pm(prandtl_meyer(2.7)) == pytest.approx(2.7, abs=1e-12)


@pytest.mark.parametrize("M,M2,p,p0", [(1.5, .7011, 2.458, .9298), (2, .5774, 4.5, .7209), (3, .4752, 10.33, .3283)])
def test_normal_shock_naca1135(M, M2, p, p0):
    a = normal_shock(M)
    assert a[0] == pytest.approx(M2, abs=5.1e-5)
    assert a[1] == pytest.approx(p, abs=5.1e-3)
    assert a[2] == pytest.approx(p0, abs=5.1e-5)


def test_oblique_round_trip_and_detachment():
    b = shock_angle(2, rad(10))
    assert deg(b) == pytest.approx(39.31, abs=0.01)
    assert oblique_shock(2, b)[3] == pytest.approx(rad(10), abs=1e-12)
    assert deg(max_deflection(2)[0]) == pytest.approx(22.97, abs=0.01)
    assert shock_angle(2, rad(23)) is None
    assert ramp_system(2, [rad(15), rad(15)]) is None  # second ramp shock detached


@pytest.mark.parametrize("n,p0", [(1, .9824), (2, .9952), (3, .9979)])
def test_supin_table3(n, p0):
    s = ramp_system(1.7, ramps_to_mach(1.7, n, 1.3))
    assert s["M_last"] == pytest.approx(1.3, abs=1e-9)
    assert s["p0_ramps"] == pytest.approx(p0, abs=2e-4)


@pytest.mark.parametrize("M", [2.0, 2.5, 3.0])
def test_equal_strength_really_is_the_optimum(M):
    """Brute force over two free ramp angles must not beat the equal-strength optimum."""
    o = optimum_ramps(M, 2)
    best, at = 0, None
    for i in range(10, 260):
        for j in range(10, 260):
            s = ramp_system(M, [rad(i / 10), rad(j / 10)]) if (i + j) % 5 == 0 else None
            if s and s["recovery"] > best:
                best, at = s["recovery"], (i / 10, j / 10)
    assert best <= o["score"] + 1e-12
    assert o["score"] - best < 2e-4
    assert at[0] == pytest.approx(deg(o["angles"][0]), abs=0.5)


def test_atmosphere_1976():
    assert atmosphere(0) == (288.15, 101325.0)
    T, p = atmosphere(11000)
    assert T == pytest.approx(216.65) and p == pytest.approx(22632, rel=1e-4)
    T, p = atmosphere(20000)
    assert p == pytest.approx(5474.9, rel=1e-4)
    with pytest.raises(ValueError):
        atmosphere(40000)


def test_kantrowitz_limits():
    assert kantrowitz_contraction(1.0001) == pytest.approx(1, abs=1e-3)
    assert 1.2 < kantrowitz_contraction(2) < 1.25
