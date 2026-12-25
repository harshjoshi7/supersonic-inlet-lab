// The page: scrolling rides one parcel of air through the shocks; then the reader closes the throttle and bends the ramps.
// Shock theory answers at once, and the flow solver works in the background.
import { atmosphere, deg, optimumRamps, rad, rampSystem, R_AIR } from "./theory.js";
import { Shape, makeGrid, matchedMach, start, theory } from "./inlet.js";
import { Plate, machAt } from "./plate.js";
import { InletScene } from "./scene.js";

const $ = id => document.getElementById(id);
const pct = x => Number.isFinite(x) ? (100 * x).toFixed(1) + "%" : "no flow";

const PRESETS = {
  "Mach 3, two ramps": { Md: 3, n: 2, M: 3, demand: 112, drop: 6, margin: 3, alt: 20 },
  "Mach 2, two ramps": { Md: 2, n: 2, M: 2, demand: 101, drop: 6, margin: 3, alt: 15 },
  "Mach 2, one ramp": { Md: 2, n: 1, M: 2, demand: 103, drop: 6, margin: 3, alt: 15 },
  "Too slow for its ramps": { Md: 2.5, n: 1, M: 2, demand: 125, drop: 6, margin: 3, alt: 15 },
  "Too little demand": { Md: 2, n: 2, M: 2, demand: 85, drop: 6, margin: 3, alt: 15 },
};
const FORMAT = { M: v => v.toFixed(2), demand: v => v + "%" };


const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
let worker = null, id = 0, now = null, points = [], pending = 0;
let exact = null; // optimum angles without the slider's rounding, while they are in use

let game = null; // the five rounds, while they are being played

let scene = null;
try { scene = new InletScene($("canvas")); } catch { $("no3d").hidden = $("plate").hidden = false; document.body.classList.add("no3d"); }
const pic = scene ?? new Plate($("plate")); // without WebGL the flow is drawn flat
const all = (name, text) => { for (const e of document.getElementsByClassName(name)) e.textContent = text; };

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

function notice(text) { if (game) return; $("notice").textContent = text || "Pull a ring to bend a ramp or the cowl. The solver then works out the new flow."; }
function say(text) { if (game) return; $("finding").textContent = text; }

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
    say("This shape cannot be built");
    notice(e.message[0].toUpperCase() + e.message.slice(1).replace("reduce the cowl drop", "reduce the cowl angle below the last ramp")
      + (e.message.includes("detached") ? ". Use smaller ramp angles or press Find the best ramps." : "."));
    for (const k of ["t_rec", "t_cap", "t_me", "s_me", "s_cd", "p0", "T0", "mdot"]) $(k).textContent = ""; all("s_rec", ""); all("s_cap", "");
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
  if (!now.perf) say(`Mach ${now.M.toFixed(2)} air meets ${["one ramp", "two ramps", "three ramps"][now.angles.length - 1]}`);
}

function receive({ data: m }) {
  if (!now || m.id !== now.id) return;
  if (m.error) { $("status").textContent = m.error; return; }
  const { perf } = m, t = now.theory;
  now.field = m;
  // the solver reports faster than the eye needs: draw about six pictures a second
  if (m.settled || performance.now() - now.painted > 160) { drawFlow(); now.painted = performance.now(); }
  all("s_rec", pct(perf.recovery));
  all("s_cap", pct(perf.capture));
  $("s_me").textContent = Number.isFinite(perf.mach_exit) ? perf.mach_exit.toFixed(3) : "no flow";
  $("s_cd").textContent = perf.cowl_drag.toFixed(3);
  now.perf = perf;
  dimensional();
  const out = t && m.steps > 500 && perf.capture < t.capture - 0.08;
  $("status").textContent = m.settled === "settled" ? "Flow settled" : m.settled === "unsteady" ? "Flow does not settle: it keeps surging" : `Calculating the flow, step ${m.steps}`;
  now.out = out;
  if (m.settled || out || !t || performance.now() - now.told > 900) {
    if (!t) say(`These ramps are too steep for Mach ${now.M.toFixed(2)}`); else if (out) say("The last shock is out");
    else if (m.steps >= 100 && Number.isFinite(perf.recovery)) say(`${pct(perf.recovery)} of the pressure survives`);
    now.told = performance.now();
  }
  choke(m);
  if (!t) notice("At this flight Mach number the ramps are too steep: their shocks detach, so shock theory has no answer. Real inlets lower their ramps here.");
  else if (out) notice("The last shock has left the inlet and air spills over the lip. The figures are only rough now. To recover, raise the air demand and start the inlet again.");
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
function drawShape() { pic.setShape(now.shape, now.grid); if (scene) scene.setShocks(now.shape, now.theory); drawMarks(); }
function drawFlow() { if (now?.field) { pic.setField(now.field, now.M); route(); drawMarks(); } }

// what happens when the engine asks for less air
function choke(m) {
  const d = value("demand");
  $("chokeSay").textContent = now.out ? "Unstart: the shock is out" : d < 98 ? "The shock is moving forward" : "Now close the throttle";
  $("chokeWhy").textContent = now.out ? "Air now spills around the inlet instead of going in. SR-71 crews knew the jolt this gives an aircraft. Opening the throttle alone may not bring the shock back." :
    d < 98 ? "The engine takes less air than the ramps deliver. Pressure builds up behind the last shock and pushes it towards the lip." : "The last shock sits just inside the lip. Ask for less air and watch where it goes.";
}

// One ring at the end of each ramp and one on the cowl. A ring is a slider for its angle.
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
    el("circle", { r: 22 }), el("circle", { r: 11, class: "line" }));
  g.onpointerdown = e => {
    if (!now) return;
    e.preventDefault();
    g.setPointerCapture(e.pointerId);
    g.focus({ focusVisible: false });
    const at = q => pic.toInlet(q.clientX, q.clientY - (scene ? 0 : $("plate").offsetTop));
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
  if (!now || (scene && !Number.isFinite(pic.toPx(0, 0)[0]))) return;
  const { shape, theory: t } = now, { cx, cy, angles, xl, yl, xf, yf } = shape, out = [], top = scene ? 0 : $("plate").offsetTop;
  const px = (x, y) => { const p = pic.toPx(x, y); return [p[0], p[1] + top]; }, P = p => p.map(v => v.toFixed(1)).join(" ");
  if (!scene) {
    for (const d of pic.metal()) out.push(el("path", { class: "metal", d, transform: `translate(0 ${top})` }));
    if ($("lines").checked && t) { let up = 0; const lines = t.stages.map((s, k) => { const a = up + s.beta, l = Math.min((xl - cx[k]) / Math.cos(a), 1.35 / Math.sin(a)); up += angles[k]; return [[cx[k], cy[k]], [cx[k] + l * Math.cos(a), cy[k] + l * Math.sin(a)]]; }); for (const [a, b] of [...lines, [[xl, yl], [xf, yf]]]) out.push(el("path", { class: "theory", d: `M${P(px(...a))}L${P(px(...b))}` })); }
  } else scene.shocks.visible = $("lines").checked;
  angles.forEach((a, k) => {
    const p = px(cx[k + 1], cy[k + 1]); rings["a" + (k + 1)].setAttribute("transform", `translate(${P(p)})`);
    out.push(el("text", { x: p[0] + 2, y: p[1] + 38, "text-anchor": "middle" }, `${deg(a).toFixed(1)}°`));
  });
  const xc = xl + 0.3 * (shape.xe - xl); rings.drop.setAttribute("transform", `translate(${P(px(xc, (shape.cowlInside(xc) + shape.cowlOutside(xc)) / 2))})`);
  for (const k in rings) {
    rings[k].style.display = (game && (k === "drop" || game.over)) || (k !== "drop" && k[1] > angles.length) ? "none" : "";
    rings[k].setAttribute("aria-valuenow", $(k).value); rings[k].setAttribute("aria-valuetext", $(k).value + " degrees");
  }
  marks.replaceChildren(...out);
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
  if (game) play(false);
  const p = PRESETS[name];
  for (const k in p) if (k !== "n") set(k, p[k]);
  document.querySelector(`input[name=n][value="${p.n}"]`).checked = true;
  for (const b of $("strip").children) b.setAttribute("aria-pressed", b.dataset.name === name);
  optimise();
  restart();
  drawCane();
}

Object.keys(PRESETS).forEach(name => {
  const b = Object.assign(document.createElement("button"), { type: "button", textContent: name }); b.dataset.name = name;
  b.onclick = () => { preset(name); scrollTo({ top: mix(...spot.yours, 0.6), behavior: calm ? "auto" : "smooth" }); }; $("strip").append(b);
});

// ---- the game: five inlets to shape by hand, a few tests each, scored against the best ramps there are ----
const ROUNDS = [[2.2, 2, 4], [2.6, 2, 4], [3, 2, 3], [2.4, 3, 4], [3.2, 3, 4]], COUNT = ["no", "one", "two", "three", "four"]; // Mach, ramps, tests
const kept = (M, angles) => rampSystem(M, angles)?.recovery ?? 0;
const record = v => { try { if (v !== undefined) localStorage.setItem("inlet-game", v); return +localStorage.getItem("inlet-game") || 0; } catch { return 0; } };
const inDegrees = angles => angles.map(a => deg(a).toFixed(1) + "°").join(", ");
function board(head, text) {
  $("finding").textContent = head; $("notice").textContent = text;
  $("points").textContent = game.sum; $("record").textContent = record() ? `${record()} of 500` : "none yet";
}
function round(k) {
  const [M, n, tests] = ROUNDS[k];
  Object.assign(game, { k, M, n, left: tests, best: 0, over: false }); exact = null;
  set("Md", M); set("M", M); set("demand", 112); set("drop", 6); set("margin", 3);
  document.querySelector(`input[name=n][value="${n}"]`).checked = true;
  for (let i = 1; i <= n; i++) set("a" + i, "5.0");
  $("tries").replaceChildren(); $("test").textContent = "Test it"; restart();
  board(`Mach ${M}, ${COUNT[n]} ramps`, `Round ${k + 1} of 5. Pull the rings to where you think the most pressure survives, then test it. You have ${COUNT[tests]} tests and the best one counts.`);
}
function test() {
  const last = game.k === ROUNDS.length - 1;
  if (game.over) { if (last) game.sum = 0; round(last ? 0 : game.k + 1); return; }
  const angles = [1, 2, 3].slice(0, game.n).map(k => rad(value("a" + k))), top = optimumRamps(game.M, game.n).angles;
  const got = kept(game.M, angles), most = kept(game.M, top);
  game.best = Math.max(game.best, got); game.left--;
  $("tries").append(Object.assign(document.createElement("li"), { textContent: `${inDegrees(angles)}: ${got ? pct(got) : "too steep"}` }));
  if (game.left && most - game.best > 0.0005) {
    const left = COUNT[game.left];
    board(got ? `${pct(got)} of the pressure survives` : "Too steep, the shocks detach", `${left[0].toUpperCase() + left.slice(1)} test${game.left > 1 ? "s" : ""} left. The best ramps keep more.`);
    return;
  }
  const points = Math.max(0, Math.round(100 - 1000 * (most - game.best))); // ten points for every percent of pressure lost against the best
  game.sum += points; game.over = true; drawMarks();
  const first = last && game.sum > record(); if (first) record(game.sum);
  $("test").textContent = last ? "Play again" : "Next round";
  board(last ? `${game.sum} of 500 points` : `${points} of 100 points`, `${last ? `${points} for this round. ` : ""}You kept ${pct(game.best)}. The best ramps keep ${pct(most)}, at ${inDegrees(top)}.${first ? " That is your best game." : ""}`);
}
function play(on) {
  game = on ? { sum: 0 } : null;
  $("game").hidden = !on; $("free").hidden = on;
  if (on) { own(); round(0); } else restart();
  $(on ? "test" : "play").focus({ preventScroll: true });
}
$("play").onclick = () => play(true); $("quit").onclick = () => play(false); $("test").onclick = test;
$("controls").addEventListener("input", () => { if (game) play(false); }); // typing exact values ends the game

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
$("again").onclick = () => { if (value("demand") < 105) set("demand", 112); restart(); };
let push = 0;
$("push").onclick = () => { clearInterval(push); push = setInterval(() => { const v = Math.max(84, value("demand") - 2); set("demand", v); throttle(); if (v === 84) clearInterval(push); }, 70); };
$("lines").onchange = drawMarks;

// ---- the parcel of air: its way through the computed flow, from far ahead to the engine ----
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t, ease = t => t * t * (3 - 2 * t);
let path = [], stops = [];
function route() {
  if (!scene) return; const { field: f, shape, theory: t, M } = now; let x = -0.75, y = 0.62 * (t?.capture ?? 1); path = [];
  for (let n = 0; n < 900 && x < shape.xe - 0.02; n++) {
    const c = scene.cell(x, y), u = c < 0 ? M : f.u[c], v = c < 0 ? 0 : f.v[c], q = Math.hypot(u, v); path.push([x, y, c < 0 ? M : machAt(f, c), c < 0 ? 1 : 1.4 * f.p[c]]);
    if (!(u > 0.05)) break; x += 0.012 * u / q; y += 0.012 * v / q; if (x > 0) y = Math.max(y, shape.body(x) + 0.02); if (x > shape.xl && y < shape.cowlInside(x) + 0.05) y = Math.min(y, shape.cowlInside(x) - 0.02);
  }
  for (let k = 0; k < 2; k++) path = path.map((p, i) => { const a = path[Math.max(0, i - 2)], b = path[Math.min(path.length - 1, i + 2)]; return [p[0], p[1], (a[2] + p[2] + b[2]) / 3, (a[3] + p[3] + b[3]) / 3]; });
  stops = (t?.stages ?? []).map(s => path.findIndex(p => p[2] < (s.M_in + s.M_out) / 2)); stops.push(path.findIndex(p => p[2] < 1));
}
const NTH = ["first", "second", "third"];
let told = null;
function story(i) {
  const p = path[i]; $("mach").textContent = p[2].toFixed(2); $("squeeze").textContent = `Mach, at ${p[3] < 1.05 ? "the outside pressure" : `${p[3].toFixed(1)} times the outside pressure`}`;
  const n = now.angles.length; let k = 0; stops.forEach((s, j) => { if (s >= 0 && i >= s) k = j + 1; }); if (k === n + 1 && i > stops[n] + (path.length - stops[n]) * 0.4) k = n + 2;
  const key = k + $("s_me").textContent; if (key === told) return; told = key;
  const [head, text] = k === 0 ? ["The air has no warning", "News of an obstacle travels at the speed of sound. This inlet arrives faster than that."]
    : k <= n ? [`Through the ${NTH[k - 1]} shock`, `The ${NTH[k - 1]} ramp turns the air by ${deg(now.angles[k - 1]).toFixed(1)}°. A shock forms where it starts, and the air behind it is slower and denser.`]
      : k === n + 1 ? ["Below the speed of sound", "The last shock stands across the duct. Behind it the engine can breathe. A few weak shocks waste less pressure than one strong one."]
        : ["Ready for the engine", `The air reaches it at Mach ${$("s_me").textContent}, with ${document.querySelector(".s_rec").textContent} of its total pressure. The rest was lost in the shocks.`];
  $("step").textContent = head; $("why").textContent = text;
}

// ---- the scroll: where the camera stands along the page ----
const spot = {}, hand = { az: 0, el: 0, v: 0, on: false };
let W = 1, H = 1, views = [], pos = scrollY, before = performance.now(), ready = "";
function measure() {
  W = $("stage").clientWidth; H = $("stage").clientHeight; scene?.size(W, H);
  for (const s of document.querySelectorAll("main > section")) spot[s.id] = [s.offsetTop, s.offsetTop + s.offsetHeight - innerHeight];
  if (now && !scene) { drawShape(); drawFlow(); } aim();
}
function aim() {
  const { xe, xl } = now?.shape ?? { xe: 3.2, xl: 1.6 }, big = W > 760, V = (y, x, h, z, az, el, wide, tall, ox, oy, parcel = 0, follow = 0) => ({ y, x, h, z, az, el, wide, tall, ox, oy, parcel, follow }), at = (id, f) => mix(...spot[id], f);
  const side = [0, 0, 0, big ? xe + 1.1 : xl + 1.1, big ? 2.2 : 1.8];
  views = [V(0, xl, 0.5, -0.8, big ? -42 : -50, 16, big ? 4.6 : 3.3, 2.5, big ? 0.26 : 0.05, big ? -0.2 : -0.12), V(at("ride", 0), 0.2, 0.55, -0.5, -30, 12, 4, 2.4, 0, -0.2, 1, 0.5),
    V(at("ride", 0.14), 0, 0.55, -0.2, -16, 7, big ? 3.4 : 2.2, 2.3, big ? 0.2 : 0, big ? -0.36 : -0.34, 1, 1), V(at("ride", 0.92), 0, 0.7, -0.1, -7, 4, big ? 3 : 1.7, 2.3, big ? 0.1 : 0, big ? -0.56 : -0.4, 1, 1),
    ...["choke", "yours"].flatMap(id => [V(at(id, 0.1), big ? xe / 2 - 0.05 : xl * 0.62, 0.62, ...side, big ? 0 : 0, big ? -0.1 : -0.06), V(at(id, 1), big ? xe / 2 - 0.05 : xl * 0.62, 0.62, ...side, 0, big ? -0.1 : -0.06)])];
}
function viewAt(y) {
  if (y <= views[0].y) return { ...views[0] };
  for (let i = 1; i < views.length; i++) if (y <= views[i].y) { const a = views[i - 1], b = views[i], t = ease((y - a.y) / Math.max(1, b.y - a.y)), v = {}; for (const k in a) v[k] = mix(a[k], b[k], t); return v; }
  return { ...views.at(-1) };
}
const cv = $("canvas");
cv.onpointerdown = e => { hand.on = true; hand.x = e.clientX; hand.y = e.clientY; cv.setPointerCapture(e.pointerId); };
cv.onpointermove = e => { if (!hand.on) return; hand.v = (e.clientX - hand.x) * 0.2; hand.az = clamp(hand.az - hand.v, -70, 70); hand.el = clamp(hand.el + (e.clientY - hand.y) * 0.15, -20, 50); hand.x = e.clientX; hand.y = e.clientY; };
cv.onpointerup = cv.onpointercancel = () => { hand.on = false; };
function frame(t) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (t - before) / 1000); before = t;
  pos = calm ? scrollY : pos + (scrollY - pos) * (1 - Math.exp(-dt * 8)); if (Math.abs(scrollY - pos) < 0.3) pos = scrollY;
  if (!hand.on) { hand.az *= Math.exp(-dt * 0.8); hand.el *= Math.exp(-dt * 0.8); }
  const f = id => (pos - spot[id][0]) / Math.max(1, spot[id][1] - spot[id][0]), mine = clamp((f("yours") + 0.05) / 0.12);
  $("marks").style.opacity = scene ? mine : clamp((f("choke") + 0.1) / 0.1); $("marks").classList.toggle("live", mine > 0.5); if (!scene) $("plate").style.opacity = $("marks").style.opacity;
  if (!scene || !now || pos > spot.more[0] + 4) return;
  const v = viewAt(pos); let at = null;
  if (path.length) { const i = Math.round(clamp((f("ride") - 0.02) / 0.94) * (path.length - 1)); at = path[i]; story(i); }
  scene.show({ ...v, x: v.x + v.follow * ((at?.[0] ?? 0) - v.x), y: v.h + v.follow * 0.4 * ((at?.[1] ?? 0.6) - v.h), az: v.az + hand.az, el: v.el + hand.el }, calm ? 0 : dt, at);
  if (mine > 0) { const key = [v, W, H, now.id, hand.az.toFixed(2), hand.el.toFixed(2)].map(x => JSON.stringify(x)).join(); if (key !== ready) { ready = key; drawMarks(); } }
}
preset("Mach 3, two ramps");
measure(); addEventListener("resize", measure); document.fonts?.ready.then(measure);
requestAnimationFrame(frame);
window.__app = { at: spot };
