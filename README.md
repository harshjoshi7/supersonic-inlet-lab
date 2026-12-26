# Supersonic Inlet Lab

Design a ramp inlet for Mach 1.5 to 3.2 from shock theory, then check it with a 2D flow solver that
runs in the browser.

An engine needs subsonic air. A supersonic inlet slows the air through shock waves, and every shock
loses total pressure, which costs thrust. A few weak shocks lose far less than one strong one, so the
inlet uses ramps to make them. This project finds the best ramps, shows the flow, and shows what
happens when the engine asks for too little air and the last shock is pushed out.

**[Open the live page](https://harshjoshi7.github.io/supersonic-inlet-lab/)**

![Mach 3 inlet with two ramps, the computed pressure glowing from purple to orange, with rings to bend the ramps and the cowl](results/explorer.png)

## What it does

- **Design:** one to three ramps, with the angles that lose the least total pressure (Oswatitsch's rule:
  all ramp shocks equally strong).
- **Flow solver:** 2D Euler equations, written for this project in Python and again in JavaScript.
- **Throttle:** lower the engine's air demand and follow pressure recovery against air captured, as in a
  wind-tunnel inlet test.
- **Off-design:** fly the same inlet at another Mach number and see the spill.
- **The ride:** scroll to follow one parcel of air through the shocks and read its Mach number as it slows.
- **The game:** shape five inlets by hand with a few tests each. The score compares your pressure recovery with the best
  ramps that shock theory can find.
- **The picture:** the computed pressure glows inside a cut-open inlet. Drag the rings to bend the ramps and the cowl, and
  switch on the shock lines of the theory to compare.

## Quick start

```powershell
py -3.12 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
.venv\Scripts\python.exe -m http.server 8772 --bind 127.0.0.1 --directory web
```

Open http://127.0.0.1:8772. The page needs no internet connection.

```powershell
.venv\Scripts\python.exe -m pytest -q      # tests
.venv\Scripts\python.exe validate.py       # writes results/validation.md (about 40 s on a desktop PC)
```

## Validation

All 32 scored checks pass: [results/validation.md](results/validation.md).

| Compared with | Result |
|---|---|
| NACA Report 1135 shock tables | Agree to the printed digits |
| NASA SUPIN ramp losses, Mach 1.7 to 1.3 (NTRS 20200000515, Table 3) | Within 0.0001 for 1, 2 and 3 ramps |
| Exact shock tube, ramp shocks and expansion | Wall pressures within 0.1%; shock-tube error falls 1.8 times when the grid is doubled |
| Shock theory, full Mach 2 inlet | Recovery 0.950, 0.954, 0.956 on finer and finer grids; theory 0.957 |
| Shock theory, air captured at Mach 2.0, 2.25 and 2.5 | Within 0.008 |
| pygasflow 1.4.1 | Shock formulas agree to about 14 digits: [results/pygasflow_check.md](results/pygasflow_check.md) |
| Browser code against Python | Flow fields agree to about 1e-14: [results/js_port_check.md](results/js_port_check.md) |

Two findings:

- **NACA TM-1140 (1947), Table 2, contradicts itself at Mach 4.** With two and three ramps, the printed
  pressures (0.395 and 0.495) do not follow from the shock strengths printed beside them, which give 0.381
  and 0.470. This project gets 0.382 and 0.469.
- **The theoretical best cannot be held at Mach 3.** The solver holds the last shock down to 8% above
  the matched engine demand, with recovery 0.701 against 0.744 in theory. Below that the shock is expelled.
  At Mach 2 it is held down to a recovery of 0.965, slightly above the 0.957 of theory. Theory assumes one
  straight normal shock, while the computed shock is curved; part of the difference may also be grid error.

## Method

- **Theory:** oblique and normal shock relations and Prandtl-Meyer expansion (NACA Report 1135). The best
  ramps come from a one-variable search, confirmed by trying a grid of ramp angles.
- **Solver:** cell-centred finite volume, second order, van Albada limiter, HLLC fluxes blended to HLL at
  strong shocks, two-stage Runge-Kutta. The grid follows the ramps and the cowl exactly. Each cell takes
  its own time step, so the picture shows the calculation settling, not real time.
- **Engine:** the exit pressure follows the engine-face Mach number that the user demands.
- **Units:** lengths are in capture heights, pressures relative to the free stream. Altitude uses the US
  Standard Atmosphere 1976, in SI units.

## Assumptions and limits

- **No friction.** There is no boundary layer, bleed or separation. This is the largest gap to real inlets:
  NACA RM E56H23 tested a two-ramp inlet at Mach 3.07 whose shock losses alone allow 72% recovery. It
  measured 55% without boundary-layer removal and 64% with it.
- **Two-dimensional.** The 3D view is the 2D result extended sideways. No sidewall or conical effects.
- **Perfect air** with a heat-capacity ratio of 1.4. At Mach 3 this is already approximate.
- **After the shock is expelled** the figures are rough: the shock reaches the edge of the grid and the flow
  keeps surging. The surge is not a prediction of real inlet buzz.
- **Fixed ramps.** Real inlets move their ramps when the Mach number changes.
- **Sharp corners** leave a thin layer of wrong total pressure along the wall, one or two cells thick.
- The checks above cover the cases listed. They do not make this a design-approval tool.

## Sources

- Ames Research Staff, *Equations, Tables, and Charts for Compressible Flow*, NACA Report 1135, 1953.
- K. Oswatitsch, *Pressure Recovery for Missiles with Reaction Propulsion at High Supersonic Speeds*, NACA TM-1140, 1947.
- J. W. Slater, *Design Factors for Two-Dimensional, External-Compression Supersonic Inlets*, NASA, NTRS 20200000515.
- *Performance of Variable Two-Dimensional Inlet Designed for Engine-Inlet Matching, I*, NACA RM E56H23.
- E. F. Toro, *Riemann Solvers and Numerical Methods for Fluid Dynamics*, Springer (HLL, HLLC, MUSCL).
- G. D. van Albada, B. van Leer, W. W. Roberts, *A comparative study of computational methods in cosmic gas
  dynamics*, Astronomy and Astrophysics 108, 1982.
- *U.S. Standard Atmosphere, 1976*.

## Third-party software

- [three.js](https://threejs.org/) r187 (MIT), unmodified in `web/vendor/three/`, draws the 3D view.
- [Saira](https://github.com/Omnibus-Type/Saira) (SIL Open Font License 1.1) is the page's typeface. Its licence is in
  `web/fonts/`.
- NumPy and Numba run the Python version.
- [pygasflow](https://github.com/Davide-sd/pygasflow) (GPL-3.0) covers the same area of gas dynamics. It is
  used only as an independent check (`tools/compare_pygasflow.py`, `requirements-dev.txt`). None of its code is
  included here.

## Layout

| Path | Content |
|---|---|
| `inletlab/theory.py` | Shock relations, best ramps, atmosphere |
| `inletlab/solver.py` | Flow solver |
| `inletlab/inlet.py` | Inlet shape, grid, performance, throttle sweep |
| `web/` | The page; `web/js/theory.js`, `solver.js` and `inlet.js` mirror the Python files, `scene.js` draws the 3D view and `plate.js` a flat picture where WebGL is off |
| `tests/`, `validate.py`, `tools/` | Tests, validation report, cross-checks |
| `docs/design.md` | Design decisions |

## Licence

MIT, see [LICENSE](LICENSE). three.js keeps its own MIT licence in `web/vendor/three/LICENSE`,
and the fonts keep the licences in `web/fonts/`.
