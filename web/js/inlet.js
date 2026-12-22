// Ramp inlet shape, grid, theory estimate and performance: JavaScript port of inletlab/inlet.py.
// Lengths are in capture heights: ramp tip at (0, 0), cowl lip at height 1.
import { GAMMA as G, areaRatio, normalShock, pRatio, rad, rampSystem, shockAngle } from "./theory.js";
import { Flow, GM, outlet } from "./solver.js";
const { cos, sin, sqrt, tan, atan } = Math;

export const DEFAULTS = { margin: 0.03, cowl_drop: 6, cowl_wedge: 3, throat: 1, shoulder: 1, exit: 1.35, diffuser: 3 };

export class Shape {
  constructor(M_design, angles, options = {}) {
    const o = { ...DEFAULTS, ...options }, s = rampSystem(M_design, angles);
    if (s === null) throw new RangeError("a ramp shock is detached at the design Mach number");
    this.angles = [...angles];
    this.M_design = M_design;
    let th = 0, px = 0, py = 0;
    const ym = 1 + o.margin, cx = [0], cy = [0];
    this.xl = ym / tan(s.stages[0].beta);
    this.yl = 1;
    for (let k = 0; k < angles.length - 1; k++) {
      th += angles[k];
      const a = th + s.stages[k + 1].beta;
      const t = ((ym - py) * cos(a) - (this.xl - px) * sin(a)) / (sin(th) * cos(a) - cos(th) * sin(a));
      px += t * cos(th); py += t * sin(th);
      cx.push(px); cy.push(py);
    }
    th += angles[angles.length - 1];
    this.theta = th;
    const h = this.h = (this.xl - px) * -sin(th) + (this.yl - py) * cos(th);
    this.xf = this.xl + h * sin(th); this.yf = this.yl - h * cos(th);
    this.cx = [...cx, this.xf]; this.cy = [...cy, this.yf];
    this.Ls = o.shoulder * h;
    this.xs = this.xf + this.Ls;
    this.ytop = this.yf + this.Ls * tan(th) / 2;
    this.yc = this.ytop + o.throat * h;
    const cowl = th - rad(o.cowl_drop);
    if (cowl < 0) throw new RangeError("the cowl lip would point downwards: reduce the cowl drop");
    this.tin = tan(cowl); this.tout = tan(cowl + rad(o.cowl_wedge));
    if (this.yc <= this.yl) throw new RangeError("the cowl would have to turn downwards: lengthen the shoulder");
    this.xe = this.xs + o.diffuser * h;
    this.drop = (o.exit - 1) * o.throat * h;
    this.y_exit = this.yc - this.ytop + this.drop;
    for (let k = 1; k <= 100; k++) {
      const x = this.xl + (this.xe - this.xl) * k / 100;
      if (this.cowlOutside(x) <= this.cowlInside(x)) throw new RangeError("the inside of the cowl would cross its outside: reduce the cowl drop");
    }
  }

  body(x) {
    const { cx, cy } = this;
    if (x <= 0) return 0;
    for (let k = 0; k < cx.length - 1; k++) if (x <= cx[k + 1]) {
      const t = (x - cx[k]) / (cx[k + 1] - cx[k]);
      return cy[k] + t * (cy[k + 1] - cy[k]);
    }
    if (x <= this.xs) {
      const t = x - this.xf;
      return this.yf + tan(this.theta) * (t - t * t / (2 * this.Ls));
    }
    const t = (x - this.xs) / (this.xe - this.xs);
    return this.ytop - this.drop * t * t * (3 - 2 * t);
  }

  cowlInside(x) {
    if (x <= this.xl) return this.yl;
    if (x >= this.xs) return this.yc;
    const L = this.xs - this.xl, t = (x - this.xl) / L;
    return this.yl + (this.yc - this.yl) * t * t * (3 - 2 * t) + this.tin * L * t * (1 - t) ** 2;
  }

  cowlOutside(x) {
    if (x <= this.xl) return this.yl;
    const t = x - this.xl;
    return this.yl + this.tout * (t - t * t / (2 * (this.xe - this.xl)));
  }
}

// Python rounds halves to even; Math.round rounds them up.
function round(x) {
  const r = Math.round(x);
  return Math.abs(x % 1) === 0.5 && r % 2 ? r - 1 : r;
}

export function makeGrid(shape, n) {
  const ends = [-0.3, ...shape.cx.slice(0, -1), shape.xl, shape.xs, shape.xe], d = 1 / n, X = [ends[0]];
  let ilip = 0;
  for (let k = 0; k < ends.length - 1; k++) {
    const a = ends[k], b = ends[k + 1], m = Math.max(2, round((b - a) / d));
    for (let i = 1; i <= m; i++) X.push(a + (b - a) * i / m);
    if (b === shape.xl) ilip = X.length - 1;
  }
  const top = shape.cowlOutside(shape.xe) + 0.9, nu = round(0.8 * n), q = 1.03, N = X.length;
  const Y = new Float64Array((n + nu + 2) * N);
  X.forEach((x, i) => {
    const y0 = shape.body(x), y1 = shape.cowlInside(x), y2 = shape.cowlOutside(x);
    for (let j = 0; j <= n; j++) Y[j * N + i] = y0 + (y1 - y0) * j / n;
    for (let j = 0; j <= nu; j++) Y[(n + 1 + j) * N + i] = y2 + (top - y2) * (q ** j - 1) / (q ** nu - 1);
  });
  return { X: Float64Array.from(X), Y, ni: N - 1, njl: n, nj: n + nu, ilip };
}

export function theory(shape, M) {
  const s = rampSystem(M, shape.angles);
  if (s === null) return null;
  let x = shape.xl, y = shape.yl, th = shape.theta;
  for (let k = shape.angles.length - 1; k >= 0; k--) {
    const up = th - shape.angles[k], a = up + s.stages[k].beta, cx = shape.cx[k], cy = shape.cy[k];
    if ((y - cy) * cos(a) < (x - cx) * sin(a)) {
      const t = ((y - cy) * cos(a) - (x - cx) * sin(a)) / (sin(th) * cos(a) - cos(th) * sin(a));
      x -= t * cos(th); y -= t * sin(th);
    }
    th = up;
  }
  s.capture = Math.min(y, 1);
  s.cowl_attached = shockAngle(M, atan(shape.tout)) !== null;
  return s;
}

export function matchedMach(shape, M, recovery, capture = 1) {
  const need = capture / (areaRatio(M) * shape.y_exit * recovery);
  if (need >= 1) return 1;
  let lo = 1e-6, hi = 1;
  for (let k = 0; k < 100; k++) {
    const mid = (lo + hi) / 2;
    if (1 / areaRatio(mid) < need) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

export function start(shape, M, machE, n) {
  const { X, Y, ni, njl, nj, ilip } = makeGrid(shape, n), N = ni + 1;
  const f = new Flow(X, Y, ni, njl, nj, ilip, [1, M, 0, 1 / G], 1 / G, machE), s = theory(shape, M);
  if (s === null) return f;
  const zones = [[1, M, 0, 1 / G]], k0 = GM / (G + 1);
  let r = 1, p = 1 / G, a = 0;
  s.stages.forEach((st, m) => {
    const k = normalShock(st.M_in * sin(st.beta))[1];
    r *= (k + k0) / (k * GM / (G + 1) + 1);
    p *= k;
    a += shape.angles[m];
    const q = st.M_out * sqrt(G * p / r);
    zones.push([r, q * cos(a), q * sin(a), p]);
  });
  const k = normalShock(s.M_last)[1];
  r *= (k + k0) / (k * GM / (G + 1) + 1);
  p *= k;
  const q = s.M_sub * sqrt(G * p / r);
  f.pb = p;
  for (let i = 0; i < ni; i++) {
    const x = (X[i] + X[i + 1]) / 2;
    for (let j = 0; j < nj; j++) {
      const b = (j < njl ? j : j + 1) * N + i, y = (Y[b] + Y[b + 1] + Y[b + N] + Y[b + N + 1]) / 4;
      if (j < njl && (x - shape.xl) * cos(a) + (y - shape.yl) * sin(a) > 0) {
        const t = njl * N + i, slope = (Y[i + 1] - Y[i] + Y[t + 1] - Y[t]) / (2 * (X[i + 1] - X[i]));
        const c = 1 / sqrt(1 + slope * slope);
        f.setCell(j * ni + i, r, q * c, q * c * slope, p);
      } else if (j < njl || i < ilip) {
        let z = 0, up = 0;
        s.stages.forEach((st, m) => {
          const e = up + st.beta;
          if ((x - shape.cx[m]) * sin(e) > (y - shape.cy[m]) * cos(e)) z = m + 1;
          up += shape.angles[m];
        });
        f.setCell(j * ni + i, ...zones[z]);
      }
    }
  }
  return f;
}

export function performance(f) {
  const { X, Y, ni, njl, nj, ilip } = f, N = ni + 1, W = f.primitives(), M = f.inflow[1];
  let out = 0, rec = 0, mach = 0, up = 0, top = 0, drag = 0;
  for (let j = 0; j < nj; j++) {
    const c = (j * ni + ni - 1) * 4, row = j < njl ? j : j + 1, dy = Y[(row + 1) * N + ni] - Y[row * N + ni];
    if (j >= njl) { up += W[c] * W[c + 1] * dy; continue; }
    const [r, u, v, p] = outlet(W[c], W[c + 1], W[c + 2], W[c + 3], f.pb), mf = r * u * dy, m2 = (u * u + v * v) * r / (G * p);
    out += mf;
    rec += p * (1 + GM / 2 * m2) ** (G / GM) * G * pRatio(M) * mf;
    mach += sqrt(m2) * mf;
  }
  for (let i = 0; i < ni; i++) {
    const dx = X[i + 1] - X[i], b = (nj + 1) * N + i, c = ((nj - 1) * ni + i) * 4;
    top += W[c] * (W[c + 2] - W[c + 1] * (Y[b + 1] - Y[b]) / dx) * dx;
    if (i >= ilip) drag += (W[(njl * ni + i) * 4 + 3] - 1 / G) * (Y[(njl + 1) * N + i + 1] - Y[(njl + 1) * N + i]);
  }
  const into = M * (Y[(nj + 1) * N] - Y[0]);
  return { recovery: out > 0 ? rec / out : NaN, capture: out / M, mach_exit: out > 0 ? mach / out : NaN,
    cowl_drag: drag / (0.5 * M * M), mass_error: (into - out - up - top) / into };
}
