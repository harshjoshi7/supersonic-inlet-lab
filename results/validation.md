# Validation report

Written by `python validate.py`.

**32 of 32 scored checks pass.**

## Shock theory

NACA Report 1135 tables.

| Case | This project | Reference | Tolerance | Result |
|---|---|---|---|---|
| Mach 1.5 normal shock, Mach behind | 0.7011 | 0.7011 | 5.1e-05 | pass |
| Mach 1.5 normal shock, p2/p1 | 2.458 | 2.458 | 0.0051 | pass |
| Mach 1.5 normal shock, p02/p01 | 0.9298 | 0.9298 | 5.1e-05 | pass |
| Mach 2 normal shock, Mach behind | 0.5774 | 0.5774 | 5.1e-05 | pass |
| Mach 2 normal shock, p2/p1 | 4.500 | 4.500 | 0.0051 | pass |
| Mach 2 normal shock, p02/p01 | 0.7209 | 0.7209 | 5.1e-05 | pass |
| Mach 3 normal shock, Mach behind | 0.4752 | 0.4752 | 5.1e-05 | pass |
| Mach 3 normal shock, p2/p1 | 10.333 | 10.330 | 0.0051 | pass |
| Mach 3 normal shock, p02/p01 | 0.3283 | 0.3283 | 5.1e-05 | pass |

## Ramp losses against NASA SUPIN

Mach 1.7 slowed to 1.3 by equal-strength ramps. Reference: J. W. Slater, NTRS 20200000515, Table 3.

| Case | This project | Reference | Tolerance | Result |
|---|---|---|---|---|
| 1 ramp(s), total pressure kept | 0.9824 | 0.9824 | 0.0002 | pass |
| 2 ramp(s), total pressure kept | 0.9952 | 0.9952 | 0.0002 | pass |
| 3 ramp(s), total pressure kept | 0.9978 | 0.9979 | 0.0002 | pass |

## Best ramps against NACA TM-1140 (1947), Table 2

Static pressure behind the last shock over free-stream total pressure, at its maximum. The last
column puts the report's own printed shock strengths into the shock equations. Where it differs from
the printed pressure, the 1947 table does not agree with itself. These rows are shown, not scored.

| Mach | Ramps | This project | Printed | From printed shock strengths |
|---|---|---|---|---|
| 2.0 | 1 | 0.650 | 0.650 | 0.650 |
| 2.5 | 1 | 0.571 | 0.573 | 0.571 |
| 3.0 | 1 | 0.459 | 0.460 | 0.458 |
| 3.5 | 1 | 0.350 | 0.347 | 0.350 |
| 4.0 | 1 | 0.260 | 0.260 | 0.261 |
| 2.0 | 2 | 0.663 | 0.666 | 0.663 |
| 2.5 | 2 | 0.625 | 0.624 | 0.625 |
| 3.0 | 2 | 0.555 | 0.555 | 0.557 |
| 3.5 | 2 | 0.468 | 0.471 | 0.467 |
| 4.0 | 2 | 0.382 | 0.395 | 0.381 |
| 2.0 | 3 | 0.666 | 0.668 | 0.666 |
| 2.5 | 3 | 0.646 | 0.643 | 0.648 |
| 3.0 | 3 | 0.602 | 0.594 | 0.602 |
| 3.5 | 3 | 0.540 | 0.542 | 0.540 |
| 4.0 | 3 | 0.469 | 0.495 | 0.470 |

## Flow solver against exact solutions

| Case | This project | Reference | Tolerance | Result |
|---|---|---|---|---|
| Shock tube, mean density error, 400 cells | 0.0020 | 0.0000 | 0.004 | pass |
| Shock tube, error ratio 200 to 400 cells | 1.77 | 2.00 | 0.4 | pass |
| Mach 2, 10 deg ramp, wall pressure ratio | 1.7065 | 1.7066 | 0.0170658 | pass |
| Mach 2, 10 deg ramp, total pressure kept | 0.9825 | 0.9846 | 0.00984644 | pass |
| Mach 3, 20 deg ramp, wall pressure ratio | 3.7728 | 3.7713 | 0.0377126 | pass |
| Mach 3, 20 deg ramp, total pressure kept | 0.7938 | 0.7960 | 0.00796018 | pass |
| Mach 2, 10 deg expansion, wall pressure ratio | 0.5480 | 0.5480 | 0.00547969 | pass |
| Mach 2, 10 deg expansion, total pressure kept | 0.9919 | 1.0000 | 0.01 | pass |

The single cell next to the wall holds a thin layer of wrong total pressure that starts at the sharp corner (1.006, 0.889, 0.887 in the three cases). Refining the grid makes the layer thinner but does not remove it.

## Full inlet at its design point

Two optimum ramps, Mach 2, engine demand matched to shock theory.

| Case | This project | Reference | Tolerance | Result |
|---|---|---|---|---|
| Recovery, 20 cells across the duct | 0.9504 | 0.9570 | 0.01 | pass |
| Air captured, 20 cells | 0.9769 | 0.9861 | 0.01 | pass |
| Air in minus air out, 20 cells | 0.0001 | 0.0000 | 0.001 | pass |
| Recovery, 30 cells across the duct | 0.9536 | 0.9570 | 0.01 | pass |
| Air captured, 30 cells | 0.9812 | 0.9861 | 0.01 | pass |
| Air in minus air out, 30 cells | -0.0000 | 0.0000 | 0.001 | pass |
| Recovery, 45 cells across the duct | 0.9555 | 0.9570 | 0.01 | pass |
| Air captured, 45 cells | 0.9831 | 0.9861 | 0.01 | pass |
| Air in minus air out, 45 cells | -0.0001 | 0.0000 | 0.001 | pass |

One optimum ramp at Mach 2 with 3% extra demand does not settle: recovery swings between 0.887 and 0.919 (theory limit 0.903).

## Air captured away from the design Mach number

One-ramp inlet designed for Mach 2.5. Reference: lip streamline traced back through the ramp shocks. The engine demands 30% more than the matched Mach number, which keeps the last shock inside the duct; with 10% extra this one-ramp inlet expels it at Mach 2.5, and the reference no longer applies.

| Case | This project | Reference | Tolerance | Result |
|---|---|---|---|---|
| Flight Mach 2.0 | 0.8037 | 0.8114 | 0.02 | pass |
| Flight Mach 2.25 | 0.8992 | 0.9017 | 0.02 | pass |
| Flight Mach 2.5 | 0.9768 | 0.9805 | 0.02 | pass |

## Lowering the engine demand

Demand 1.00 is the engine-face Mach number that matches shock theory exactly. Each cell shows
recovery / air captured. A sudden drop in air captured means the last shock has been expelled.

| Demand | Mach 2.0 | Mach 2.5 | Mach 3.0 |
|---|---|---|---|
| 1.12 | 0.881 / 0.981 | 0.801 / 0.966 | 0.691 / 0.948 |
| 1.08 | 0.901 / 0.979 | 0.816 / 0.966 | 0.701 / 0.948 |
| 1.06 | 0.914 / 0.979 | 0.827 / 0.965 | 0.751 / 0.891 |
| 1.04 | 0.926 / 0.979 | 0.841 / 0.963 | 0.594 / 0.225 |
| 1.02 | 0.937 / 0.979 | 0.874 / 0.953 | 0.279 / 0.294 |
| 1.00 | 0.951 / 0.976 | 0.749 / 0.458 | 0.578 / 0.395 |
| 0.97 | 0.965 / 0.966 | 0.542 / 0.127 | 0.330 / 0.121 |
| 0.94 | 0.900 / 0.620 | 0.498 / 0.532 | 0.496 / 0.377 |

- Mach 2.0: theory 0.957 / 0.986. Last point with the shock held: demand 0.97, recovery 0.965, +0.008 from theory.
- Mach 2.5: theory 0.868 / 0.973. Last point with the shock held: demand 1.02, recovery 0.874, +0.005 from theory.
- Mach 3.0: theory 0.744 / 0.958. Last point with the shock held: demand 1.08, recovery 0.701, -0.042 from theory.
