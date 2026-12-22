# Browser code against Python

Written by `node tests/js/check_port.mjs`. Largest difference (relative above 1, absolute below).

**30 of 30 checks pass** (limit 1e-9; 1e-6 for the best ramp angles, because recovery is flat at its maximum and fixes them no better).

| Check | Largest difference | Result |
|---|---|---|
| Standard atmosphere, 7 altitudes | 0.0e+0 | pass |
| Design Mach 2, 2 ramp(s), flown at 2: best ramp angles | 8.6e-10 | pass |
| Design Mach 2, 2 ramp(s), flown at 2: theory recovery, capture | 6.7e-16 | pass |
| Design Mach 2, 2 ramp(s), flown at 2: matched engine Mach | 8.5e-16 | pass |
| Design Mach 2, 2 ramp(s), flown at 2: flow field after 600 steps | 1.2e-14 | pass |
| Design Mach 2, 2 ramp(s), flown at 2: performance | 5.6e-16 | pass |
| Design Mach 2.5, 1 ramp(s), flown at 2.1: best ramp angles | 1.1e-8 | pass |
| Design Mach 2.5, 1 ramp(s), flown at 2.1: theory recovery, capture | 0.0e+0 | pass |
| Design Mach 2.5, 1 ramp(s), flown at 2.1: matched engine Mach | 0.0e+0 | pass |
| Design Mach 2.5, 1 ramp(s), flown at 2.1: flow field after 500 steps | 0.0e+0 | pass |
| Design Mach 2.5, 1 ramp(s), flown at 2.1: performance | 2.2e-16 | pass |
| Design Mach 3, 2 ramp(s), flown at 3: best ramp angles | 6.2e-10 | pass |
| Design Mach 3, 2 ramp(s), flown at 3: theory recovery, capture | 0.0e+0 | pass |
| Design Mach 3, 2 ramp(s), flown at 3: matched engine Mach | 1.4e-16 | pass |
| Design Mach 3, 2 ramp(s), flown at 3: flow field after 500 steps | 6.1e-15 | pass |
| Design Mach 3, 2 ramp(s), flown at 3: performance | 2.7e-16 | pass |
| Design Mach 1.6, 3 ramp(s), flown at 1.6: best ramp angles | 0.0e+0 | pass |
| Design Mach 1.6, 3 ramp(s), flown at 1.6: theory recovery, capture | 1.1e-16 | pass |
| Design Mach 1.6, 3 ramp(s), flown at 1.6: matched engine Mach | 1.4e-16 | pass |
| Design Mach 1.6, 3 ramp(s), flown at 1.6: flow field after 400 steps | 4.5e-15 | pass |
| Design Mach 1.6, 3 ramp(s), flown at 1.6: performance | 4.4e-16 | pass |
| Design Mach 3, 2 ramp(s), flown at 3: best ramp angles | 6.2e-10 | pass |
| Design Mach 3, 2 ramp(s), flown at 3: theory recovery, capture | 0.0e+0 | pass |
| Design Mach 3, 2 ramp(s), flown at 3: matched engine Mach | 0.0e+0 | pass |
| Design Mach 3, 2 ramp(s), flown at 3: flow field after 800 steps | 8.4e-15 | pass |
| Design Mach 3, 2 ramp(s), flown at 3: performance | 3.9e-16 | pass |
| Design Mach 2.5, 2 ramp(s), flown at 2: best ramp angles | 2.1e-11 | pass |
| Design Mach 2.5, 2 ramp(s), flown at 2: detached shock recognised | 0.0e+0 | pass |
| Design Mach 2.5, 2 ramp(s), flown at 2: flow field after 400 steps | 0.0e+0 | pass |
| Design Mach 2.5, 2 ramp(s), flown at 2: performance | 1.1e-16 | pass |
