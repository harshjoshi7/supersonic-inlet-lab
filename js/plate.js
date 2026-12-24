// The flow drawn flat, like a photographic plate from a wind tunnel. Every pixel looks up its place in the
// solver's grid once per shape and size; each new flow then only has to be coloured in.
export const MAPS = {
  mach: [[0, 13, 48, 110], [0.25, 52, 120, 190], [0.5, 236, 236, 228], [0.75, 222, 122, 72], [1, 130, 20, 32]],
  pressure: [[0, 20, 22, 60], [0.25, 74, 44, 130], [0.5, 176, 58, 118], [0.75, 240, 128, 76], [1, 252, 236, 170]],
  schlieren: [[0, 238, 238, 232], [1, 12, 14, 18]], // 3D view only: the plate has its own, signed, greys
};
export const LUT = Object.fromEntries(Object.entries(MAPS).map(([name, s]) => {
  const t = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const x = i / 255, k = Math.max(1, s.findIndex(q => q[0] >= x)), a = s[k - 1], b = s[k], f = (x - a[0]) / (b[0] - a[0]);
    for (let c = 0; c < 3; c++) t[3 * i + c] = Math.round(a[c + 1] + f * (b[c + 1] - a[c + 1]));
  }
  return [name, t];
}));
export const cssGradient = name => `linear-gradient(90deg, ${MAPS[name].map(q => `rgb(${q.slice(1)}) ${q[0] * 100}%`).join(", ")})`;

// Colour range of a mode in shown units, for flight Mach number M
export const range = (mode, M) => (mode === "mach" ? [0, Math.max(M, 1.5)] : mode === "pressure" ? [0, 0.95 * (1 + 0.2 * M * M) ** 3.5] : [0, 1]);

export const machAt = (f, c) => Math.sqrt((f.u[c] ** 2 + f.v[c] ** 2) * f.r[c] / (1.4 * f.p[c]));

// Relative density change across each cell, as a schlieren system with its knife edge set at an angle sees it.
// It is signed: compression goes dark, expansion goes light.
export function knifeEdge(field, grid, out) {
  const { r } = field, { X, Y, ni, njl, nj, ilip } = grid, N = ni + 1;
  for (let j = 0; j < nj; j++) {
    const upper = j >= njl, row = upper ? j + 1 : j;
    for (let i = 0; i < ni; i++) {
      const c = j * ni + i, joined = i < ilip;
      const down = j === 0 || (j === njl && !joined) ? 0 : 1, up = j === nj - 1 || (j === njl - 1 && !joined) ? 0 : 1;
      const left = i === 0 || (upper && i === ilip && j === njl) ? 0 : 1, right = i === ni - 1 ? 0 : 1;
      const dx = X[i + 1] - X[i], h = Y[(row + 1) * N + i] - Y[row * N + i];
      const gy = (r[c + up * ni] - r[c - down * ni]) / (h * Math.max(1, up + down));
      const slope = (Y[row * N + i + 1] - Y[row * N + i]) / dx;
      const gx = (r[c + right] - r[c - left]) / (dx * Math.max(1, left + right)) - slope * gy;
      out[c] = (0.8 * gx - 0.6 * gy) / r[c];
    }
  }
  return out;
}

export class Plate {
  constructor(canvas) {
    this.canvas = canvas;
    this.g = canvas.getContext("2d");
    this.mode = "schlieren";
  }

  // Fits the inlet to the canvas. The engine face touches the right edge; spare width on the left is
  // undisturbed air, and spare height is metal below the ramps.
  setShape(shape, grid) {
    this.shape = shape;
    this.grid = grid;
    this.field = null;
    const box = this.canvas.getBoundingClientRect(), k = Math.min(1, 1100 / box.width);
    this.cssW = box.width; this.cssH = box.height;
    const W = this.canvas.width = Math.max(1, Math.round(box.width * k)), H = this.canvas.height = Math.max(1, Math.round(box.height * k));
    const top = shape.cowlOutside(shape.xe) + 0.3, below = 0.3;
    this.scale = Math.min(W / (shape.xe + 0.3), H / (top + below));
    this.x0 = shape.xe - W / this.scale;
    this.y1 = Math.min(H / this.scale - below, shape.cowlOutside(shape.xe) + 0.85);
    this.k = k;
    this.map();
    this.image = this.g.createImageData(W, H);
    this.s = new Float32Array(grid.ni * grid.nj);
  }

  // Inlet coordinates to CSS pixels and back
  toPx(x, y) { const s = this.scale / this.k; return [(x - this.x0) * s, (this.y1 - y) * s]; }
  toInlet(px, py) { const s = this.scale / this.k; return [this.x0 + px / s, this.y1 - py / s]; }

  map() {
    const { X, Y, ni, njl, nj } = this.grid, { shape, scale, x0, y1 } = this, N = ni + 1;
    const { width: W, height: H } = this.canvas;
    this.fi = new Float32Array(W);
    this.fj = new Float32Array(W * H);
    this.upper = new Uint8Array(W * H);
    const mid = new Float64Array(nj), xc = i => (X[i] + X[i + 1]) / 2;
    let i = 0;
    for (let px = 0; px < W; px++) {
      const x = x0 + (px + 0.5) / scale;
      while (i < ni - 2 && xc(i + 1) < x) i++;
      this.fi[px] = Math.max(-2, Math.min(ni - 1, i + (x - xc(i)) / (xc(i + 1) - xc(i))));
      let e = Math.min(Math.max(i, 0), ni - 1);
      if (X[e + 1] < x && e < ni - 1) e++;
      const t = Math.min(Math.max((x - X[e]) / (X[e + 1] - X[e]), 0), 1), line = r => Y[r * N + e] * (1 - t) + Y[r * N + e + 1] * t;
      for (let j = 0; j < nj; j++) { const r = j < njl ? j : j + 1; mid[j] = (line(r) + line(r + 1)) / 2; }
      const roof = shape.cowlInside(x), cowl = shape.cowlOutside(x), inside = x > shape.xl;
      let j = nj - 1;
      for (let py = 0; py < H; py++) {
        const y = y1 - (py + 0.5) / scale, q = py * W + px;
        while (j > 0 && mid[j] > y) j--;
        const a = j, b = Math.min(j + 1, nj - 1);
        this.fj[q] = b === a ? a : Math.min(Math.max(a + (y - mid[a]) / (mid[b] - mid[a]), 0), nj - 1);
        this.upper[q] = inside ? (y >= (roof + cowl) / 2 ? 2 : 1) : 0;
      }
    }
    // fixed film grain, so that the picture does not flicker while the flow settles
    if (this.grain?.length !== W * H) {
      let n = 7;
      this.grain = Float32Array.from({ length: W * H }, () => { n = (n * 16807) % 2147483647; return (n / 2147483647 - 0.5) * 0.07; });
    }
  }

  // Outlines of the two metal parts as SVG paths, drawn over the picture so that their edges stay sharp
  metal() {
    const { shape, cssH } = this, n = 160, floor = [], roof = [], cowl = [];
    for (let k = 0; k <= n; k++) {
      const x = shape.xl + (shape.xe - shape.xl) * k / n;
      roof.push(this.toPx(x, shape.cowlInside(x))); cowl.push(this.toPx(x, shape.cowlOutside(x)));
    }
    floor.push([-2, this.toPx(0, 0)[1]], this.toPx(0, 0), ...shape.cx.slice(1).map((x, k) => this.toPx(x, shape.cy[k + 1])));
    for (let k = 1; k <= n; k++) { const x = shape.xf + (shape.xe - shape.xf) * k / n; floor.push(this.toPx(x, shape.body(x))); }
    const at = p => p.map(q => q[0].toFixed(1) + " " + q[1].toFixed(1)).join("L");
    return [`M${at(floor)}V${cssH + 2}H-2Z`, `M${at(roof)}h4L${at(cowl.reverse())}Z`];
  }

  setField(field, M) { this.field = field; this.M = M; this.paint(); }
  setMode(mode) { this.mode = mode; this.paint(); }

  paint() {
    if (!this.field) return;
    const { field, grid, s, image, fi, fj, upper, grain, mode } = this, { ni, njl, nj, ilip } = grid;
    const { width: W, height: H } = this.canvas, out = image.data, photo = mode === "schlieren";
    if (photo) knifeEdge(field, grid, s);
    else {
      const top = range(mode, this.M)[1];
      for (let c = 0; c < s.length; c++) {
        if (mode === "mach") { const m = machAt(field, c); s[c] = m < 1 ? m / 2 : 0.5 + 0.5 * (m - 1) / (top - 1); } else s[c] = 1.4 * field.p[c] / top;
      }
    }
    const lut = LUT[mode], w = new Float64Array(4), v = new Float64Array(4);
    for (let px = 0; px < W; px++) {
      const x = fi[px], i0 = Math.floor(x);
      spline(x - i0, w);
      for (let py = 0; py < H; py++) {
        const q = py * W + px, d = 4 * q;
        out[d + 3] = 255;
        const y = fj[q], j0 = Math.floor(y), side = upper[q];
        spline(y - j0, v);
        let sum = 0;
        for (let a = 0; a < 4; a++) {
          const ia = i0 - 1 + a, i = ia < 0 ? 0 : ia > ni - 1 ? ni - 1 : ia;
          const lo = side === 2 && i >= ilip ? njl : 0, hi = side === 1 && i >= ilip ? njl - 1 : nj - 1;
          let col = 0;
          for (let b = 0; b < 4; b++) { const jb = j0 - 1 + b; col += v[b] * s[(jb < lo ? lo : jb > hi ? hi : jb) * ni + i]; }
          sum += w[a] * (photo && ia < 0 ? 0 : col);
        }
        if (photo) {
          const g = 255 * (0.6 - 0.43 * Math.tanh(Math.sign(sum) * Math.abs(sum / 1.8) ** 1.4) + grain[q]);
          out[d] = out[d + 1] = out[d + 2] = g < 12 ? 12 : g;
        } else {
          const k = 3 * Math.round(255 * Math.min(Math.max(sum, 0), 1));
          out[d] = lut[k]; out[d + 1] = lut[k + 1]; out[d + 2] = lut[k + 2];
        }
      }
    }
    this.g.putImageData(image, 0, 0);
  }
}

// Cubic B-spline weights: smooth across cells, so the grid does not show as steps along a shock
function spline(t, w) {
  const u = 1 - t;
  w[0] = u * u * u / 6; w[1] = (4 - 6 * t * t + 3 * t * t * t) / 6; w[2] = (4 - 6 * u * u + 3 * u * u * u) / 6; w[3] = t * t * t / 6;
}

// Where the air under the cowl last drops through Mach 1: the last shock. Null if it has left the inlet.
export function lastShock(field, grid, shape) {
  const { X, ni, njl, ilip } = grid, j = njl >> 1;
  for (let i = ni - 1; i > ilip; i--) {
    if (machAt(field, j * ni + i) < 1 && machAt(field, j * ni + i - 1) >= 1) {
      const x = X[i];
      return { x, y: (shape.body(x) + shape.cowlInside(x)) / 2 };
    }
  }
  return null;
}
