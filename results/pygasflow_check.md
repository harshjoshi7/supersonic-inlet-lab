# Cross-check against pygasflow

pygasflow 1.4.1, Mach 1.2 to 4.0, 123 oblique shocks. Written by `python tools/compare_pygasflow.py`.

| Quantity | Largest relative difference |
|---|---|
| isentropic p/p0 | 6.7e-16 |
| area ratio A/A* | 6.7e-16 |
| Prandtl-Meyer angle | 8.9e-16 |
| normal shock, Mach behind | 0.0e+00 |
| normal shock, p02/p01 | 0.0e+00 |
| oblique shock, angle | 1.2e-14 |
| oblique shock, Mach behind | 1.7e-14 |
| oblique shock, p02/p01 | 2.4e-15 |

Target 1e-6: pass.
