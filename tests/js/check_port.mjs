// The browser code against Python (tests/js/reference.json). Exit code 1 on failure.
//   node tests/js/check_port.mjs      writes results/js_port_check.md
import fs from "node:fs";
import { atmosphere, optimumRamps } from "../../web/js/theory.js";
import { Shape, matchedMach, performance, start, theory } from "../../web/js/inlet.js";

const ref = JSON.parse(fs.readFileSync(process.argv[2] ?? "tests/js/reference.json", "utf8")), TOL = 1e-9;
let bad = 0;
const rows = [], diff = (a, b) => Math.abs(a - b) / Math.max(1, Math.abs(b));
const worst = (a, b) => a.length !== b.length ? Infinity : a.reduce((m, x, i) => Math.max(m, Number.isFinite(x) ? diff(x, b[i]) : Infinity), 0);
function check(name, value, tol = TOL) {
  const ok = value <= tol;
  if (!ok) bad++;
  rows.push(`| ${name} | ${value.toExponential(1)} | ${ok ? "pass" : "FAIL"} |`);
}
check("Standard atmosphere, 7 altitudes", worst(ref.atmosphere.flatMap(a => atmosphere(a[0])), ref.atmosphere.flatMap(a => a.slice(1))));
for (const c of ref.cases) {
  const name = `Design Mach ${c.M_design}, ${c.ramps} ramp(s), flown at ${c.M}`;
  check(`${name}: best ramp angles`, worst(optimumRamps(c.M_design, c.ramps).angles, c.angles), 1e-6);
  const s = new Shape(c.M_design, c.angles, c.options), t = theory(s, c.M);
  if (c.recovery === null) check(`${name}: detached shock recognised`, t === null ? 0 : Infinity);
  else {
    check(`${name}: theory recovery, capture`, worst([t.recovery, t.capture, +t.cowl_attached], [c.recovery, c.capture, +c.cowl_attached]));
    const k = c.mach_e / matchedMach(s, c.M, t.recovery, t.capture);
    check(`${name}: matched engine Mach`, Math.abs(k * 100 - Math.round(k * 100)) / 100);
  }
  const f = start(s, c.M, c.mach_e, c.cells);
  if (f.ni !== c.ni || f.nj !== c.nj || f.ilip !== c.ilip) { check(`${name}: grid size`, Infinity); continue; }
  f.run(c.steps);
  const U = [];
  for (let q = 0; q < f.ni * f.nj; q += 23) U.push(...f.U.slice(4 * q, 4 * q + 4));
  check(`${name}: flow field after ${c.steps} steps`, worst([...U, f.pb], [...c.U, c.pb]));
  const p = performance(f);
  check(`${name}: performance`, worst(Object.keys(c.performance).map(k => p[k]), Object.values(c.performance)));
}
const text = ["# Browser code against Python", "", "Written by `node tests/js/check_port.mjs`. Largest difference (relative above 1, absolute below).",
  "", `**${rows.length - bad} of ${rows.length} checks pass** (limit ${TOL}; 1e-6 for the best ramp angles, because recovery is flat at its maximum and fixes them no better).`, "", "| Check | Largest difference | Result |", "|---|---|---|", ...rows, ""].join("\n");
fs.writeFileSync("results/js_port_check.md", text);
console.log(text);
process.exit(bad ? 1 : 0);
