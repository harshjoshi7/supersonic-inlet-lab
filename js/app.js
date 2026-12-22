// Page logic: reads the controls, evaluates shock theory at once and drives the flow solver worker.
import { atmosphere, deg, optimumRamps, rad, R_AIR } from "./theory.js";
import { Shape, makeGrid, matchedMach, theory } from "./inlet.js";
import { InletScene, cssGradient } from "./scene.js";

const $ = id => document.getElementById(id);
const pct = x => Number.isFinite(x) ? (100 * x).toFixed(1) + "%" : "no flow";

const PRESETS = {
  "Mach 2, two ramps": { Md: 2, n: 2, M: 2, demand: 101, drop: 6, margin: 0.03, alt: 15 },
  "Mach 2, one ramp": { Md: 2, n: 1, M: 2, demand: 103, drop: 6, margin: 0.03, alt: 15 },
  "Mach 3, steep ramps": { Md: 3, n: 2, M: 3, demand: 112, drop: 6, margin: 0.03, alt: 20 },
  "Too slow for its ramps": { Md: 2.5, n: 1, M: 2, demand: 125, drop: 6, margin: 0.03, alt: 15 },
  "Too little demand: shock expelled": { Md: 2, n: 2, M: 2, demand: 85, drop: 6, margin: 0.03, alt: 15 },
};
const FORMAT = {
  Md: v => v.toFixed(2), M: v => v.toFixed(2), a1: v => v.toFixed(1) + "°", a2: v => v.toFixed(1) + "°", a3: v => v.toFixed(1) + "°",
  drop: v => v.toFixed(1) + "°", margin: v => (100 * v).toFixed(1) + "% of height", alt: v => v.toFixed(1) + " km", demand: v => v + "%",
};

const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
let scene = null, worker = null, id = 0, now = null, points = [], pending = 0;
let exact = null; // optimum angles without the slider's rounding, while they are in use

try { scene = new InletScene($("canvas"), { reducedMotion: calm }); }
catch { $("view").textContent = "This browser cannot show the 3D view (WebGL is off). The figures still work."; }

const value = k => +$(k).value;
const ramps = () => +document.querySelector("input[name=n]:checked").value;
function set(k, v) { $(k).value = v; }
function labels() {
  for (const k in FORMAT) $(k + "_o").textContent = FORMAT[k](value(k));
  for (let k = 1; k <= 3; k++) $("a" + k).parentElement.hidden = k > ramps();
}

function optimise() {
  exact = optimumRamps(value("Md"), ramps()).angles;
  exact.forEach((a, k) => set("a" + (k + 1), deg(a).toFixed(1)));
}

function design() {
  const angles = exact ?? [1, 2, 3].slice(0, ramps()).map(k => rad(value("a" + k)));
  return { M_design: value("Md"), angles, options: { cowl_drop: value("drop"), margin: value("margin") }, M: value("M"), cells: $("fine").checked ? 36 : 24 };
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
  worker?.terminate();
  worker = null;
  points = [];
  try { shape = new Shape(d.M_design, d.angles, d.options); }
  catch (e) {
    now = null;
    $("status").textContent = "This shape cannot be built";
    notice(e.message[0].toUpperCase() + e.message.slice(1).replace("reduce the cowl drop", "reduce the cowl angle below the last ramp")
      + (e.message.includes("detached") ? ". Use smaller ramp angles or press Optimise ramps." : "."));
    for (const k of ["t_rec", "t_cap", "t_me", "s_rec", "s_cap", "s_me", "s_cd", "p0", "T0", "mdot"]) $(k).textContent = "";
    drawCane();
    return;
  }
  const t = theory(shape, d.M), machE = engineMach(t, shape, d.M);
  now = { ...d, shape, theory: t, id: ++id };
  scene?.setShape(shape, makeGrid(shape, d.cells));
  scene?.setShocks(shape, t);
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
}

function receive({ data: m }) {
  if (!now || m.id !== now.id) return;
  if (m.error) { $("status").textContent = m.error; return; }
  const { perf } = m, t = now.theory;
  scene?.setField(m, now.M);
  drawLegend();
  $("s_rec").textContent = pct(perf.recovery);
  $("s_cap").textContent = pct(perf.capture);
  $("s_me").textContent = Number.isFinite(perf.mach_exit) ? perf.mach_exit.toFixed(3) : "no flow";
  $("s_cd").textContent = perf.cowl_drag.toFixed(3);
  now.perf = perf;
  dimensional();
  const out = t && m.steps > 500 && perf.capture < t.capture - 0.08;
  $("status").textContent = m.settled === "settled" ? "Flow settled" : m.settled === "unsteady" ? "Flow does not settle: it keeps surging" : `Calculating the flow, step ${m.steps}`;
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

function drawLegend() {
  if (!scene) return;
  const mode = scene.mode, hi = scene.range()[1];
  $("bar").style.background = cssGradient(mode);
  const t = mode === "mach" ? ["Mach 0", "Mach 1", "Mach " + hi.toFixed(2)]
    : mode === "pressure" ? ["0", (hi / 2).toFixed(1) + " × outside pressure", hi.toFixed(1) + " ×"] : ["Smooth flow", "Sharp density change"];
  $("ticks").replaceChildren(...t.map(s => Object.assign(document.createElement("span"), { textContent: s })));
}

function drawCane() {
  const x = c => 40 + 250 * Math.min(Math.max((c - 0.4) / 0.65, 0), 1), y = r => 160 - 145 * Math.min(Math.max((r - 0.3) / 0.75, 0), 1);
  let s = "";
  for (const r of [0.4, 0.6, 0.8, 1]) s += `<line x1="40" x2="290" y1="${y(r)}" y2="${y(r)}" stroke="#34414a"/><text x="34" y="${y(r) + 4}" text-anchor="end">${r * 100}%</text>`;
  for (const c of [0.4, 0.6, 0.8, 1]) s += `<text x="${x(c)}" y="176" text-anchor="middle">${c * 100}%</text>`;
  if (points.length > 1) s += `<polyline fill="none" stroke="#14d6a4" stroke-width="1.5" points="${points.map(p => x(p[0]) + "," + y(p[1])).join(" ")}"/>`;
  points.forEach((p, k) => { s += `<circle cx="${x(p[0])}" cy="${y(p[1])}" r="${k === points.length - 1 ? 5 : 3}" fill="#14d6a4"/>`; });
  const t = now?.theory;
  if (t) { const a = x(t.capture), b = y(t.recovery); s += `<path d="M${a - 5} ${b - 5}l10 10m0-10l-10 10" stroke="#ffb35c" stroke-width="2"/>`; }
  $("cane").innerHTML = s;
}

function preset(name) {
  const p = PRESETS[name];
  for (const k in p) if (k !== "n") set(k, p[k]);
  document.querySelector(`input[name=n][value="${p.n}"]`).checked = true;
  optimise();
  restart();
  drawCane();
}

$("preset").append(...Object.keys(PRESETS).map(n => new Option(n)));
$("preset").append(Object.assign(new Option("Own design", ""), { hidden: true }));
const own = () => { $("preset").value = ""; };
$("preset").onchange = e => preset(e.target.value);
$("Md").oninput = () => { own(); set("M", value("Md")); optimise(); restartSoon(); };
$("ramps").onchange = () => { own(); optimise(); restartSoon(); };
for (const k of ["a1", "a2", "a3"]) $(k).oninput = () => {
  own();
  if (exact) { exact.forEach((a, i) => { if (k !== "a" + (i + 1)) set("a" + (i + 1), deg(a).toFixed(1)); }); exact = null; }
  restartSoon();
};
for (const k of ["drop", "margin", "M"]) $(k).oninput = () => { own(); restartSoon(); };
$("optimise").onclick = () => { optimise(); restart(); };
$("demand").oninput = throttle;
$("alt").oninput = () => { labels(); dimensional(); };
$("fine").onchange = restart;
$("restart").onclick = restart;
$("home").onclick = () => scene?.home();
$("modes").onchange = e => { scene?.setMode(e.target.value); drawLegend(); };
$("lines").onchange = e => { if (scene) scene.shocks.visible = e.target.checked; };
$("dots").checked = !calm;
$("dots").onchange = e => { if (scene) scene.particlesOn = e.target.checked; };
preset(Object.keys(PRESETS)[0]);
