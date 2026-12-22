"""Flow solver against exact solutions."""
import numpy as np
import pytest
from inletlab.solver import Flow, conserved, primitives, simple_grid
from inletlab.validation import expansion_corner, ramp_shock, shock_tube_error


def test_uniform_flow_is_preserved_on_a_distorted_grid():
    x = np.linspace(0, 1, 41)
    X, Y, njl, ilip = simple_grid(x, 0 * x, 1.0, 30)
    Y[1:njl] += 0.012 * np.sin(9 * x)  # wavy interior lines, flat walls
    f = Flow(X, Y, njl, ilip, (1, 2.0, 0, 1 / 1.4))
    f.run(200)
    assert np.abs(f.U - conserved(1, 2.0, 0, 1 / 1.4)).max() < 1e-12


def test_shock_tube_converges_to_exact_riemann():
    e = [shock_tube_error(n) for n in (100, 200, 400)]
    assert e[2] < 0.01
    assert e[0] / e[1] > 1.5 and e[1] / e[2] > 1.5


@pytest.mark.parametrize("M,d", [(2.0, 10), (3.0, 20)])
def test_ramp_wall_pressure(M, d):
    r = ramp_shock(M, d)
    assert abs(r["p"] / r["p_exact"] - 1) < 0.01
    assert abs(r["p0"] / r["p0_exact"] - 1) < 0.01


def test_expansion_wall_pressure():
    r = expansion_corner(2.0, 10)
    assert abs(r["p"] / r["p_exact"] - 1) < 0.01
    assert abs(r["p0"] - 1) < 0.01
