// Runs the flow solver off the main thread and posts a picture of the flow several times a second.
import { performance as measure, start, Shape } from "./inlet.js";

let flow = null, id = 0, steps = 0, last = null, calm = 0, timer = null;
const BLOCK = 250; // steps between checks for a settled flow

function post(settled) {
  const W = flow.primitives(), n = flow.ni * flow.nj;
  const r = new Float32Array(n), u = new Float32Array(n), v = new Float32Array(n), p = new Float32Array(n);
  for (let c = 0; c < n; c++) { r[c] = W[4 * c]; u[c] = W[4 * c + 1]; v[c] = W[4 * c + 2]; p[c] = W[4 * c + 3]; }
  postMessage({ id, steps, settled, r, u, v, p, perf: measure(flow) }, [r.buffer, u.buffer, v.buffer, p.buffer]);
}

function tick() {
  const t0 = Date.now();
  let settled = false, res = 0;
  while (Date.now() - t0 < 60 && !settled) {
    res = flow.run(10);
    steps += 10;
    if (!Number.isFinite(res)) { postMessage({ id, error: "The flow calculation failed. Press Restart." }); return; }
    if (steps % BLOCK === 0) {
      const now = measure(flow);
      const same = last && ["recovery", "capture"].every(k => Math.abs(now[k] - last[k]) < 2e-4);
      calm = same && Math.abs(now.mass_error) < 2e-3 ? calm + 1 : 0;
      last = now;
      settled = calm === 3 || steps >= 30000;
    }
  }
  post(settled ? (calm === 3 ? "settled" : "unsteady") : "");
  timer = settled ? null : setTimeout(tick, 0);
}

onmessage = ({ data: m }) => {
  clearTimeout(timer);
  if (m.type === "start") {
    id = m.id;
    flow = start(new Shape(m.M_design, m.angles, m.options), m.M, m.machE, m.cells);
    post("");
  } else if (flow) flow.machE = m.machE;
  steps = 0; calm = 0; last = null;
  timer = setTimeout(tick, 0);
};
