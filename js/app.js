// Page logic: reads the controls and the handles on the picture, evaluates shock theory at once and drives the
// flow solver worker.
import { atmosphere, deg, optimumRamps, rad, R_AIR } from "./theory.js";
import { Shape, makeGrid, matchedMach, start, theory } from "./inlet.js";
import { Plate, cssGradient, lastShock, range } from "./plate.js";

const $ = id => document.getElementById(id);
const pct = x => Number.isFinite(x) ? (100 * x).toFixed(1) + "%" : "no flow";

const PRESETS = {
  "Mach 2, two ramps": { Md: 2, n: 2, M: 2, demand: 101, drop: 6, margin: 3, alt: 15 },
  "Mach 2, one ramp": { Md: 2, n: 1, M: 2, demand: 103, drop: 6, margin: 3, alt: 15 },
  "Mach 3, steep ramps": { Md: 3, n: 2, M: 3, demand: 112, drop: 6, margin: 3, alt: 20 },
  "Too slow for its ramps": { Md: 2.5, n: 1, M: 2, demand: 125, drop: 6, margin: 3, alt: 15 },
  "Too little demand: shock expelled": { Md: 2, n: 2, M: 2, demand: 85, drop: 6, margin: 3, alt: 15 },
};
const FORMAT = { M: v => v.toFixed(2), demand: v => v + "%" };
const PICTURES = ["two-ramps", "one-ramp", "mach-3", "too-slow", "expelled"];

const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
let scene = null, worker = null, id = 0, now = null, points = [], pending = 0;
let exact = null; // optimum angles without the slider's rounding, while they are in use

const plate = new Plate($("plate"));

const value = k => +$(k).value;
const ramps = () => +document.querySelector("input[name=n]:checked").value;
function set(k, v) { $(k).value = v; }
function labels() {
  for (const k in FORMAT) $(k + "_o").textContent = FORMAT[k](value(k));
  for (let k = 1; k <= 3; k++) {
    $("a" + k).parentElement.hidden = k > ramps();
    $("a" + k).disabled = k > ramps();
  }
}

function optimise() {
  exact = optimumRamps(value("Md"), ramps()).angles;
  exact.forEach((a, k) => set("a" + (k + 1), deg(a).toFixed(1)));
}

function design() {
  const angles = exact ?? [1, 2, 3].slice(0, ramps()).map(k => rad(value("a" + k)));
  return { M_design: value("Md"), angles, options: { cowl_drop: value("drop"), margin: value("margin") / 100 }, M: value("M"), cells: $("fine").checked ? 36 : 24 };
}

function engineMach(t, shape, M) {
  const match = t ? matchedMach(shape, M, t.recovery, t.capture) : 0.4;
  return Math.min(match * value("demand") / 100, 0.95);
}

function notice(text) { $("notice").hidden = !text; $("notice").textContent = text; }

// Rebuild the inlet and restart the flow
function restart() {
  clearTimeout(pending);
  labels();
  const d = design();
  let shape;
  if ([...document.querySelectorAll("#controls input")].some(e => !e.disabled && !e.validity.valid)) {
    $("status").textContent = "Correct the value marked in red to continue";
    return;
  }
  worker?.terminate();
  worker = null;
  points = [];
  try { shape = new Shape(d.M_design, d.angles, d.options); }
  catch (e) {
    now = null;
    $("status").textContent = "";
    $("finding").textContent = "This shape cannot be built";
    notice(e.message[0].toUpperCase() + e.message.slice(1).replace("reduce the cowl drop", "reduce the cowl angle below the last ramp")
      + (e.message.includes("detached") ? ". Use smaller ramp angles or press Find the best ramps." : "."));
    for (const k of ["t_rec", "t_cap", "t_me", "s_rec", "s_cap", "s_me", "s_cd", "p0", "T0", "mdot"]) $(k).textContent = "";
    drawCane();
    return;
  }
  const t = theory(shape, d.M), machE = engineMach(t, shape, d.M);
  now = { ...d, shape, theory: t, id: ++id, grid: makeGrid(shape, d.cells), field: null, painted: -1e9, told: 0 };
  notice("");
  drawShape();
  showTheory(machE);
  worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
  worker.onmessage = receive;
  worker.onerror = () => { $("status").textContent = "The flow solver could not start"; };
  worker.postMessage({ type: "start", id, machE, M_design: d.M_design, angles: d.angles, options: d.options, M: d.M, cells: d.cells });
}
function restartSoon() { labels(); clearTimeout(pending); pending = setTimeout(restart, 120); }

function throttle() {
  labels();
  if (!now) return;
  const machE = engineMach(now.theory, now.shape, now.M);
  showTheory(machE);
  worker?.postMessage({ type: "throttle", machE });
}

function showTheory(machE) {
  const t = now.theory;
  $("t_rec").textContent = t ? pct(t.recovery) : "no solution";
  $("t_cap").textContent = t ? pct(t.capture) : "no solution";
  $("t_me").textContent = machE.toFixed(3) + " set";
  $("status").textContent = "Calculating the flow";
  if (!now.perf) $("finding").textContent = `Mach ${now.M.toFixed(2)} air meets ${["one ramp", "two ramps", "three ramps"][now.angles.length - 1]}`;
}

function receive({ data: m }) {
  if (!now || m.id !== now.id) return;
  if (m.error) { $("status").textContent = m.error; return; }
  const { perf } = m, t = now.theory;
  now.field = m;
  // the solver reports faster than the eye needs: draw about six pictures a second
  if (m.settled || performance.now() - now.painted > 160) { drawFlow(); now.painted = performance.now(); }
  $("s_rec").textContent = pct(perf.recovery);
  $("s_cap").textContent = pct(perf.capture);
  $("s_me").textContent = Number.isFinite(perf.mach_exit) ? perf.mach_exit.toFixed(3) : "no flow";
  $("s_cd").textContent = perf.cowl_drag.toFixed(3);
  now.perf = perf;
  dimensional();
  const out = t && m.steps > 500 && perf.capture < t.capture - 0.08;
  $("status").textContent = m.settled === "settled" ? "Flow settled" : m.settled === "unsteady" ? "Flow does not settle: it keeps surging" : `Calculating the flow, step ${m.steps}`;
  if (m.settled || out || !t || performance.now() - now.told > 900) $("finding").textContent = !t ? `These ramps are too steep for Mach ${now.M.toFixed(2)}`
    : out ? "The last shock is pushed out, and air spills past the inlet"
      : m.steps < 100 || !Number.isFinite(perf.recovery) ? $("finding").textContent
        : `Mach ${now.M.toFixed(2)} air reaches the engine at Mach\u00a0${perf.mach_exit.toFixed(2)}, with ${pct(perf.recovery)} of its total pressure`;
  if (performance.now() - now.told > 900) now.told = performance.now();
  if (!t) notice("At this flight Mach number the ramps are too steep: their shocks detach, so shock theory has no answer. Real inlets lower their ramps here.");
  else if (out) notice("The last shock has left the inlet and air spills over the lip. The figures are only rough now. To recover, raise the air demand and press Restart flow.");
  else if (!t.cowl_attached) notice("The outside of the cowl is too steep for an attached shock at this Mach number. Expect spill or an expelled shock.");
  else notice("");
  if (m.settled === "settled") {
    points.push([perf.capture, perf.recovery]);
    drawCane();
  }
}

function dimensional() {
  if (!now?.perf) return;
  const [T, p] = atmosphere(1000 * value("alt")), M = now.M, k = 1 + 0.2 * M * M;
  $("p0").textContent = Number.isFinite(now.perf.recovery) ? (now.perf.recovery * p * k ** 3.5 / 1000).toFixed(1) + " kPa" : "no flow";
  $("T0").textContent = (T * k).toFixed(0) + " K";
  $("mdot").textContent = (now.perf.capture * p / (R_AIR * T) * M * Math.sqrt(1.4 * R_AIR * T)).toFixed(1) + " kg/s";
}

// ---- the picture ---------------------------------------------------------------------------------------------------
const mode = () => document.querySelector("input[name=mode]:checked").value;

function drawShape() {
  if ($("solid").checked) { scene?.setShape(now.shape, now.grid); scene?.setShocks(now.shape, now.theory); return; }
  plate.setShape(now.shape, now.grid);
  drawMarks();
}

function drawFlow() {
  if (!now?.field) return;
  if ($("solid").checked) scene?.setField(now.field, now.M); else { plate.setField(now.field, now.M); drawMarks(); }
  drawLegend();
}

function drawLegend() {
  const m = mode(), photo = m === "schlieren", hi = range(m, now?.M ?? 2)[1];
  $("key").hidden = !photo; $("bar").hidden = $("ticks").hidden = photo;
  $("view").classList.toggle("colour", !photo);
  if (photo) return;
  $("bar").style.background = cssGradient(m);
  const t = m === "mach" ? ["Mach 0", "Mach 1", "Mach " + hi.toFixed(2)] : ["0", (hi / 2).toFixed(1) + " × outside pressure", hi.toFixed(1) + " ×"];
  $("ticks").replaceChildren(...t.map(s => Object.assign(document.createElement("span"), { textContent: s })));
}

// Red pencil on the plate: one ring at the end of each ramp and one on the cowl. A ring is a slider for its angle.
const NS = "http://www.w3.org/2000/svg";
const el = (name, attributes, ...children) => {
  const e = document.createElementNS(NS, name);
  for (const k in attributes) e.setAttribute(k, attributes[k]);
  e.append(...children);
  return e;
};
const rings = {};
for (const k of ["a1", "a2", "a3", "drop"]) {
  const g = rings[k] = el("g", { class: "ring", role: "slider", tabindex: 0, "aria-label": $(k).labels[0].textContent, "aria-valuemin": $(k).min, "aria-valuemax": $(k).max },
    el("circle", { r: 22 }), el("circle", { r: 11, class: "under" }), el("circle", { r: 11, class: "line" }));
  g.onpointerdown = e => {
    if (!now) return;
    e.preventDefault();
    g.setPointerCapture(e.pointerId);
    g.focus({ focusVisible: false });
    const box = $("view").getBoundingClientRect(), at = q => plate.toInlet(q.clientX - box.left, q.clientY - box.top);
    const from = value(k), first = angleAt(k, at(e)); // keep the grip where the finger landed on the ring
    let next = null;
    g.onpointermove = q => {
      const to = turn(k, from + angleAt(k, at(q)) - first);
      if (next === null) requestAnimationFrame(() => { const v = next; next = null; move(k, v); });
      next = to;
    };
    g.onpointerup = g.onpointercancel = () => { g.onpointermove = g.onpointerup = g.onpointercancel = null; };
  };
  g.onkeydown = e => {
    const step = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (!step) return;
    e.preventDefault();
    move(k, turn(k, value(k) + step * $(k).step));
  };
}
const marks = el("g", {});
$("marks").append(marks, ...Object.values(rings));

// Angle in degrees that a point on the picture stands for
function angleAt(k, [x, y]) {
  const { cx, cy, xl, yl, theta, angles } = now.shape;
  if (k === "drop") return deg(theta - Math.atan2(y - yl, Math.max(x - xl, 0.05)));
  const n = k[1] - 1, before = angles.slice(0, n).reduce((a, b) => a + b, 0);
  return deg(Math.atan2(y - cy[n], Math.max(x - cx[n], 0.05)) - before);
}
const turn = (k, v) => { const { min, max, step } = $(k); return Math.min(Math.max(Math.round(v / step) * step, +min), +max).toFixed(1); };

function move(k, v) {
  if (+v === value(k)) return;
  const old = $(k).value;
  exact = null;
  set(k, v);
  const d = design();
  let shape;
  try { shape = new Shape(d.M_design, d.angles, d.options); } catch { set(k, old); return; } // the ring stops where the shape does
  own();
  labels();
  // Until the solver catches up, show the shocks of the theory in the new shape
  const t = theory(shape, d.M), f = start(shape, d.M, engineMach(t, shape, d.M), d.cells), W = f.primitives(), n = W.length / 4;
  const field = { r: new Float32Array(n), u: new Float32Array(n), v: new Float32Array(n), p: new Float32Array(n) };
  for (let c = 0; c < n; c++) { field.r[c] = W[4 * c]; field.u[c] = W[4 * c + 1]; field.v[c] = W[4 * c + 2]; field.p[c] = W[4 * c + 3]; }
  worker?.terminate();
  worker = null;
  now = { ...d, shape, theory: t, id: ++id, grid: makeGrid(shape, d.cells), field };
  drawShape();
  drawFlow();
  restartSoon();
}

function drawMarks() {
  if (!now) return;
  const { shape, theory: t, field } = now, { cx, cy, angles, xl, yl, xf, yf } = shape, out = [];
  const px = (x, y) => plate.toPx(x, y), small = plate.cssW < 640, P = p => p.map(v => v.toFixed(1)).join(" ");
  for (const d of plate.metal()) out.push(el("path", { class: "metal", d }));
  if ($("lines").checked && t) {
    let up = 0;
    const lines = t.stages.map((s, k) => {
      const a = up + s.beta, l = Math.min((xl - cx[k]) / Math.cos(a), 1.35 / Math.sin(a));
      up += angles[k];
      return [[cx[k], cy[k]], [cx[k] + l * Math.cos(a), cy[k] + l * Math.sin(a)]];
    });
    lines.push([[xl, yl], [xf, yf]]);
    for (const [a, b] of lines) { const d = `M${P(px(...a))}L${P(px(...b))}`; out.push(el("path", { class: "theory", d }), el("path", { class: "theory", d })); }
  }
  let before = 0;
  angles.forEach((a, k) => {
    const [x, y] = px(cx[k], cy[k]), [x1, y1] = px(cx[k + 1], cy[k + 1]), l = small ? 34 : 62 + 14 * (angles.length === 1), g = 1 + 0.35 * k * (angles.length > 2);
    const ex = x + l * g * Math.cos(before), ey = y - l * g * Math.sin(before) + 8;
    out.push(el("path", { class: "dash", d: `M${P([x + 14, y - 14 * Math.tan(before) + 8])}L${P([ex, ey])}` }));
    out.push(el("text", { x: (ex + 8).toFixed(1), y: (ey + (small ? 14 : 18)).toFixed(1) }, `${deg(a).toFixed(1)}°`));
    rings["a" + (k + 1)].setAttribute("transform", `translate(${P([x1, y1])})`);
    before += a;
  });
  const xc = xl + 0.22 * (shape.xe - xl);
  rings.drop.setAttribute("transform", `translate(${P(px(xc, (shape.cowlInside(xc) + shape.cowlOutside(xc)) / 2))})`);
  for (const k in rings) {
    rings[k].style.display = k !== "drop" && k[1] > angles.length ? "none" : "";
    rings[k].setAttribute("aria-valuenow", $(k).value);
    rings[k].setAttribute("aria-valuetext", $(k).value + " degrees");
  }
  const s = field && (field.settled || field.steps > 500) ? lastShock(field, now.grid, shape) : null; // not while it is still on its way
  if (s && now.perf.capture > (t?.capture ?? 1) - 0.08) {
    const [x, y] = px(s.x, s.y), l = small ? 22 : 62, side = x + l + (small ? 100 : 145) < plate.cssW ? 1 : -1;
    const at = (a, b) => P([side * a, b]);
    out.push(el("g", { transform: `translate(${P([x, y])})` },
      el("path", { class: "onphoto", d: `M${at(l + 14, 0)}Q${at(l * 0.6, 12)} ${at(16, 2)}l${at(10, -9)}M${at(16, 2)}l${at(11, 7)}` }),
      el("text", { class: "onphoto", x: side * (l + 20), y: 8, "text-anchor": side > 0 ? "start" : "end" }, "last shock")));
  }
  marks.replaceChildren(...out);
}

// The 3D view is loaded only when someone asks for it
async function solid(on) {
  for (const id of ["plate", "marks"]) $(id).toggleAttribute("hidden", on);
  $("canvas").hidden = $("dots_l").hidden = $("home").hidden = !on;
  if (on && !scene) {
    try {
      const { InletScene } = await import("./scene.js");
      scene = new InletScene($("canvas"), { reducedMotion: calm });
      scene.shocks.visible = $("lines").checked;
    } catch {
      $("solid").checked = false; $("solid").disabled = true;
      solid(false);
      notice("This browser cannot show the 3D view (WebGL is off). Everything else still works.");
      return;
    }
  }
  if (scene) { scene.mode = mode(); scene.renderer.setAnimationLoop($("solid").checked ? () => scene.frame() : null); }
  if (now) { drawShape(); drawFlow(); }
}

function drawCane() {
  const x = c => 40 + 250 * Math.min(Math.max((c - 0.4) / 0.65, 0), 1), y = r => 160 - 145 * Math.min(Math.max((r - 0.3) / 0.75, 0), 1);
  let s = "";
  for (const r of [0.4, 0.6, 0.8, 1]) s += `<line x1="40" x2="290" y1="${y(r)}" y2="${y(r)}" /><text x="34" y="${y(r) + 4}" text-anchor="end">${r * 100}%</text>`;
  for (const c of [0.4, 0.6, 0.8, 1]) s += `<text x="${x(c)}" y="176" text-anchor="middle">${c * 100}%</text>`;
  if (points.length > 1) s += `<polyline points="${points.map(p => x(p[0]) + "," + y(p[1])).join(" ")}"/>`;
  points.forEach((p, k) => { s += `<circle cx="${x(p[0])}" cy="${y(p[1])}" r="${k === points.length - 1 ? 5 : 3}"/>`; });
  const t = now?.theory;
  if (t) { const a = x(t.capture), b = y(t.recovery); s += `<path d="M${a - 5} ${b - 5}l10 10m0-10l-10 10"/>`; }
  $("cane").innerHTML = s;
}

function preset(name) {
  const p = PRESETS[name];
  for (const k in p) if (k !== "n") set(k, p[k]);
  document.querySelector(`input[name=n][value="${p.n}"]`).checked = true;
  for (const b of $("strip").children) b.setAttribute("aria-pressed", b.dataset.name === name);
  optimise();
  restart();
  drawCane();
}

Object.keys(PRESETS).forEach((name, k) => {
  const b = document.createElement("button"), i = new Image(480, 225);
  i.src = `img/${PICTURES[k]}.jpg`; i.alt = "";
  b.type = "button"; b.dataset.name = name; b.append(i, name);
  b.onclick = () => { preset(name); if ($("view").getBoundingClientRect().top < 0) $("view").scrollIntoView({ behavior: calm ? "auto" : "smooth" }); };
  $("strip").append(b);
});
const own = () => { for (const b of $("strip").children) b.setAttribute("aria-pressed", false); };
$("Md").oninput = () => { own(); if (!$("Md").validity.valid) return; set("M", value("Md")); optimise(); restartSoon(); };
$("ramps").onchange = () => { own(); optimise(); restartSoon(); };
for (const k of ["a1", "a2", "a3"]) $(k).oninput = () => {
  own();
  exact = null;
  restartSoon();
};
for (const k of ["drop", "margin", "M"]) $(k).oninput = () => { own(); restartSoon(); };
$("optimise").onclick = () => { optimise(); restart(); };
$("demand").oninput = throttle;
$("alt").oninput = () => { labels(); dimensional(); };
$("fine").onchange = restart;
$("restart").onclick = restart;
$("home").onclick = () => scene?.home();
$("modes").onchange = () => { plate.mode = mode(); if (scene) scene.mode = mode(); drawFlow(); };
$("solid").onchange = e => solid(e.target.checked);
$("lines").onchange = e => { if (scene) scene.shocks.visible = e.target.checked; if (!$("solid").checked) drawMarks(); };
new ResizeObserver(() => {
  const box = $("view").getBoundingClientRect();
  if (now && !$("solid").checked && (box.width !== plate.cssW || box.height !== plate.cssH)) { drawShape(); drawFlow(); }
}).observe($("view"));
$("dots").checked = !calm;
$("dots").onchange = e => { if (scene) scene.particlesOn = e.target.checked; };
drawLegend();
preset(Object.keys(PRESETS)[0]);
