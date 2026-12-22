// Every combination of extreme page settings must give either a clear refusal or a valid grid and a
// finite flow.   node tests/js/check_controls.mjs [part of parts]
import { optimumRamps, rad } from "../../web/js/theory.js";
import { Shape, makeGrid, matchedMach, performance, start, theory } from "../../web/js/inlet.js";

const [part, parts] = [+(process.argv[2] ?? 0), +(process.argv[3] ?? 1)];
const cases = [], angleSets = [[2], [32], [2, 2], [2, 32], [32, 2], [12, 8], [2, 2, 2], [8, 8, 8], [2, 2, 32]];
for (const Md of [1.5, 1.8, 2.5, 3.2]) for (const cowl_drop of [0, 6, 14]) for (const margin of [0, 0.1]) {
  for (const n of [1, 2, 3]) cases.push([Md, optimumRamps(Md, n).angles, { cowl_drop, margin }]);
  for (const a of angleSets) cases.push([Md, a.map(rad), { cowl_drop, margin }]);
}
let refused = 0, ran = 0, bad = 0;
cases.forEach(([Md, angles, options], k) => {
  if (k % parts !== part) return;
  const name = `Md ${Md} angles ${angles.map(a => (a * 180 / Math.PI).toFixed(1))} ${JSON.stringify(options)}`;
  let s;
  try { s = new Shape(Md, angles, options); } catch (e) {
    if (!(e instanceof RangeError)) { bad++; console.log("CRASH", name, e.message); }
    refused++;
    return;
  }
  const g = makeGrid(s, 24), N = g.ni + 1;
  let low = Infinity;
  for (let i = 0; i < N; i++) for (let r = 0; r < g.nj + 1; r++) {
    const gap = g.Y[(r + 1) * N + i] - g.Y[r * N + i];
    if (r !== g.njl) low = Math.min(low, gap); else if (gap < -1e-12) low = -1; // the cowl may not turn inside out
  }
  if (!(low > 0)) { bad++; console.log("FOLDED GRID", name, low); return; }
  for (const [M, d] of [[1.5, 1], [Md, 0.8], [3.4, 1.4]]) {
    const t = theory(s, M), f = start(s, M, Math.min((t ? matchedMach(s, M, t.recovery, t.capture) : 0.4) * d, 0.95), 12);
    const res = f.run(400), p = performance(f);
    ran++;
    if (!Number.isFinite(res) || !Number.isFinite(p.capture)) { bad++; console.log("NOT FINITE", name, "M", M, "demand", d); }
  }
});
console.log(`part ${part}: ${ran} flows run, ${refused} shapes refused with a message, ${bad} failures`);
process.exit(bad ? 1 : 0);
