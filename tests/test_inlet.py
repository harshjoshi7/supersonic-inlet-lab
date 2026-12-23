"""Full inlet: shape, grid, and flow solver against shock theory."""
import numpy as np
import pytest
from inletlab.inlet import Shape, design_run, make_grid, matched_mach, performance, settle, theory, throttle_sweep
from inletlab.solver import primitives
from inletlab.theory import optimum_ramps, rad


def shape(M=2.0, n=2, **o):
    return Shape(M, optimum_ramps(M, n)["angles"], **o)


@pytest.mark.parametrize("M", [1.6, 2.0, 2.5, 3.0])
@pytest.mark.parametrize("n", [1, 2, 3])
def test_grid_has_positive_cells_and_a_solid_cowl(M, n):
    s = shape(M, n)
    X, Y, njl, ilip = make_grid(s, 24)
    assert (np.diff(X) > 0).all()
    assert (np.diff(Y[:njl + 1], axis=0) > 0).all() and (np.diff(Y[njl + 1:], axis=0) > 0).all()
    assert X[ilip] == pytest.approx(s.xl)
    assert np.allclose(Y[njl, :ilip + 1], Y[njl + 1, :ilip + 1])  # blocks joined ahead of the lip
    assert (Y[njl + 1, ilip + 1:] > Y[njl, ilip + 1:]).all()  # cowl has thickness behind it


def test_all_air_is_captured_when_shocks_meet_on_the_lip():
    assert theory(shape(margin=0.0), 2.0)["capture"] == pytest.approx(1, abs=1e-9)
    assert theory(shape(), 2.0)["capture"] < 1
    s = shape(2.5, 1)
    assert theory(s, 2.0)["capture"] < theory(s, 2.25)["capture"] < theory(s, 2.5)["capture"]
    assert theory(shape(2.5, 2), 2.0) is None  # ramps too steep for Mach 2: shock detached


def test_bad_shapes_are_refused():
    with pytest.raises(ValueError):
        Shape(2.0, [rad(15), rad(15)])
    with pytest.raises(ValueError):
        shape(cowl_drop=40)
    with pytest.raises(ValueError):
        shape(2.5, 1, cowl_drop=14)  # inside of the cowl would cross its outside


def test_design_point_mach2_matches_shock_theory():
    f, t = design_run(shape(), 2.0, n=25)
    p = performance(f)
    assert abs(p["recovery"] - t["recovery"]) < 0.01
    assert abs(p["capture"] - t["capture"]) < 0.01
    assert abs(p["mass_error"]) < 1e-3
    r, _, _, pr = primitives(f.U)
    assert r.min() > 0.1 and pr.min() > 0.1  # far from the safety floor of 0.01


def test_design_run_warns_when_the_flow_has_not_settled():
    with pytest.warns(RuntimeWarning, match="not settled"):
        design_run(shape(), 2.0, n=20, max_steps=500)


def test_expelled_shock_at_mach3_does_not_crash():
    rows, _ = throttle_sweep(shape(3.0), 3.0, [1.08, 0.9, 0.7], n=20)
    assert np.isfinite([r["capture"] for r in rows]).all()
    assert rows[-1]["capture"] < 0.9


def test_too_little_demand_expels_the_shock():
    rows, _ = throttle_sweep(shape(), 2.0, [1.08, 0.85], n=20)
    assert rows[0]["capture"] > 0.95
    assert rows[1]["capture"] < 0.85
