# Supersonic Inlet Lab: design

Status: approved and built on 22 December 2026. The build changed four things:

- The throttle sets the Mach number the engine demands, not the exit pressure. A fixed pressure
  start-up is harsh and unlike a real engine.
- The ramp shocks meet slightly above the lip (3% of the capture height). Without this gap the
  Mach 3 inlet swallowed the air behind the cowl's own shock and expelled its last shock.
- The internal contraction limit (Kantrowitz) was left out: the page has no control that needs it.
- The browser check allows 1e-6 for the optimum ramp angles, because recovery is flat at its maximum.
  Everything else is held to 1e-9.

Results are in `results/validation.md`.

## Purpose

An air-breathing engine at Mach 2 to 4 needs its intake to slow the air to subsonic speed while
losing as little total pressure as possible. This project designs a ramp inlet from shock theory,
then checks that design with its own flow solver. It shows where the theory holds and where it
does not.

## What the user sees

A browser page that opens on the flow drawn as a schlieren photograph (the black and white density-gradient
image used in wind tunnels), with a 3D cut-away view on request.

- **Design:** drag the red rings on the ramps and the cowl, or type exact values. Set flight Mach number, altitude, 1 to 3 ramps, ramp angles and cowl position.
  "Find the best ramps" sets the ramp angles for best pressure recovery.
- **Run:** the flow solver starts and the shocks form live. View the photograph, Mach
  number or pressure.
- **Throttle:** lower the engine air demand and watch the final shock move forward, leave the inlet and
  spill air.
- **Off-design:** change Mach number with the geometry fixed. The ramp shocks miss the cowl lip.
- **Results:** pressure recovery, captured air fraction and cowl pressure drag, with theory and
  flow solver side by side.

## Approaches considered

| Approach | For | Against |
|---|---|---|
| **A. Grid fitted to the ramps, in two joined blocks (chosen)** | Walls are exact, so results can be compared closely with theory | Only inlet-type shapes |
| B. Square grid with shapes cut out, on the graphics card | Any drawn shape, very fast | Blurred walls, weaker numbers |
| C. Shock formulas only | Small and quick | Largely repeats what pygasflow and the nozzle project do |

## Method

- **Theory:** oblique and normal shock relations, Prandtl-Meyer expansion, equal-strength ramp
  optimum (Oswatitsch).
- **Flow solver:** 2D Euler equations, finite volume, second order with a slope limiter, HLLC
  fluxes with extra damping at strong shocks. One block runs under the cowl and one above it,
  joined ahead of the lip.
- **Code:** Python with NumPy is the reference version. A JavaScript port runs in a background
  thread in the browser and is checked against Python. Three.js draws the 3D view.
- **Air:** perfect gas with a heat-capacity ratio of 1.4, and the 1976 Standard Atmosphere. SI units.

## Validation cases and targets

These are targets, not results.

| Case | Compared with | Target |
|---|---|---|
| Shock and isentropic relations | NACA Report 1135 tables; pygasflow | Table rounding |
| Best 1, 2 and 3 ramp designs | NACA TM-1140 (1947), Table 2, which maximises static pressure | 0.003 for one ramp; larger gaps at 2 and 3 ramps listed openly (see below) |
| Ramp losses, Mach 1.7 to 1.3 | NASA SUPIN results, NTRS 20200000515, Table 3 | 0.0002 |
| Uniform flow through the full grid | Must stay uniform | Round-off error |
| Shock tube | Exact Riemann solution | Error falls as the grid is refined |
| Single ramp shock | Exact oblique shock | Wall pressure within 1% |
| Expansion corner | Prandtl-Meyer | Wall pressure within 1% |
| Full inlet at its design point | Shock theory | Recovery within 0.01 |
| Air in equals air out plus spill | Conservation | 0.1% |
| Browser against Python | Same inputs | 1e-9 relative |

**Early check (scratch calculation, 22 December 2026):** the shock formulas gave 0.9824, 0.9952 and
0.9978 against SUPIN's 0.9824, 0.9952 and 0.9979. Against the 1947 table, one-ramp values agree
within 0.003. With more ramps most agree within 0.01, but at Mach 4 the table is higher by 0.013
(two ramps) and 0.026 (three ramps). The build found
the cause: at Mach 4 the printed pressures do not follow from the shock strengths printed beside them.

**Comparison with experiment:** NACA RM E56H23 tested a two-ramp inlet at Mach 3.07. It gives 72%
recovery from shock losses alone, but measured 55% without boundary-layer removal and 64% with it.
The solver has no friction, so it should land near 72%, not 55%. The README will show this gap
as the main limit of the model.

## Limits

No viscosity, boundary layer, bleed, shock-induced separation or inlet buzz. Two-dimensional flow
only: the 3D view is the 2D result extended sideways. No conical inlets. Air chemistry at high
temperature is ignored. It is a study tool, not a design-approval tool.

## Delivery

- Python package, tests, `validate.py` writing `results/validation.md`, web page, README and GitHub
  Actions tests.
- pygasflow (GPL-3.0) is installed for development checks only and is named in the README. None of
  its code is used.
- Public repository `harshjoshi7/supersonic-inlet-lab`, pushed once all checks pass.
- MIT licence. The live page is published from the `gh-pages` branch.

## Build order

1. Shock theory and optimiser, checked against the tables.
2. Python flow solver, from shock tube to ramp to full inlet.
3. JavaScript port and comparison with Python.
4. 3D page, then desktop and phone checks.
5. README, validation report, push.

**Main risk:** settling the flow with a subsonic exit can be slow or unsteady in the browser. If so,
the page starts from a stored Python solution and updates from there, and says so.
