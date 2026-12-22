// 3D view: the inlet with its near side wall removed and the cowl cut short, so that the computed
// flow can be seen on the far side wall.
import * as THREE from "three";
import { OrbitControls } from "../vendor/three/OrbitControls.js";

const DEPTH = 1.1, COWL = 0.4, PARTICLES = 700;

// Colour stops (position 0..1, r, g, b). Mach: blue below 1, pale at 1, red above.
const MAPS = {
  mach: [[0, 13, 48, 110], [0.25, 52, 120, 190], [0.5, 236, 236, 228], [0.75, 222, 122, 72], [1, 130, 20, 32]],
  pressure: [[0, 20, 22, 60], [0.25, 74, 44, 130], [0.5, 176, 58, 118], [0.75, 240, 128, 76], [1, 252, 236, 170]],
  schlieren: [[0, 238, 238, 232], [1, 12, 14, 18]],
};
const LUT = Object.fromEntries(Object.entries(MAPS).map(([name, s]) => {
  const t = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    const x = i / 255, k = Math.max(1, s.findIndex(q => q[0] >= x)), a = s[k - 1], b = s[k], f = (x - a[0]) / (b[0] - a[0]);
    for (let c = 0; c < 3; c++) t[3 * i + c] = Math.round(a[c + 1] + f * (b[c + 1] - a[c + 1]));
  }
  return [name, t];
}));
export const cssGradient = name => `linear-gradient(90deg, ${MAPS[name].map(q => `rgb(${q.slice(1)}) ${q[0] * 100}%`).join(", ")})`;

export class InletScene {
  constructor(canvas, { reducedMotion }) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x11171b);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.62;
    this.controls.minDistance = 1.5;
    this.controls.maxDistance = 14;
    this.scene.add(new THREE.HemisphereLight(0xe8f0f4, 0x2a3034, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 2.4);
    sun.position.set(-3, 5, 6);
    this.scene.add(sun);
    this.metal = new THREE.MeshStandardMaterial({ color: 0x8d979c, metalness: 0.35, roughness: 0.5, side: THREE.DoubleSide });
    this.cut = new THREE.MeshStandardMaterial({ color: 0x59646a, metalness: 0.1, roughness: 0.85, side: THREE.DoubleSide });
    this.parts = new THREE.Group();
    this.shocks = new THREE.Group();
    this.scene.add(this.parts, this.shocks);
    this.particlesOn = !reducedMotion;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(PARTICLES * 3), 3));
    this.points = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 0.014, transparent: true, opacity: 0.75, depthWrite: false }));
    this.points.frustumCulled = false;
    this.scene.add(this.points);
    this.mode = "mach";
    this.clock = performance.now();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // shape: Shape from inlet.js; grid: makeGrid result
  setShape(shape, grid) {
    for (const o of [...this.parts.children]) { o.geometry.dispose(); this.parts.remove(o); }
    this.shape = shape;
    this.grid = grid;
    this.field = null;
    const { X, Y, ni, njl, nj, ilip } = grid, N = ni + 1, base = -0.22;
    const outline = pts => new THREE.Shape(pts.map(p => new THREE.Vector2(...p)));
    const solid = (pts, depth) => {
      const g = new THREE.ExtrudeGeometry(outline(pts), { depth, bevelEnabled: false });
      g.translate(0, 0, -DEPTH);
      this.parts.add(new THREE.Mesh(g, [this.cut, this.metal]));
    };
    const floor = [], under = [], over = [];
    for (let i = 0; i < N; i++) {
      if (X[i] >= 0) floor.push([X[i], Y[i]]);
      if (i >= ilip) { under.push([X[i], Y[njl * N + i]]); over.push([X[i], Y[(njl + 1) * N + i]]); }
    }
    solid([...floor, [X[ni], base], [0.35, base]], DEPTH);
    solid([...under, ...over.slice(1).reverse()], COWL);
    // one textured sheet per block, on the far side wall
    this.sheets = [[0, 0, njl], [njl + 1, njl, nj - njl]].map(([row0, cell0, cells]) => {
      const pos = new Float32Array((cells + 1) * N * 3), uv = new Float32Array((cells + 1) * N * 2), idx = [];
      for (let j = 0; j <= cells; j++) for (let i = 0; i < N; i++) {
        const k = j * N + i;
        pos.set([X[i], Y[(row0 + j) * N + i], 0.002 - DEPTH], 3 * k);
        uv.set([i / ni, j / cells], 2 * k);
        if (j < cells && i < ni) idx.push(k, k + 1, k + N, k + 1, k + N + 1, k + N);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
      g.setIndex(idx);
      const data = new Uint8Array(4 * ni * cells).fill(255), tex = new THREE.DataTexture(data, ni, cells);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.minFilter = tex.magFilter = THREE.LinearFilter;
      const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }));
      this.parts.add(m);
      return { tex, data, cell0, cells };
    });
    this.seed(true);
    this.resize();
  }

  // Shock lines of the theory, as thin sheets through the depth of the inlet
  setShocks(shape, theory) {
    for (const o of [...this.shocks.children]) { o.geometry.dispose(); o.material.dispose(); this.shocks.remove(o); }
    if (!theory) return;
    const lines = [];
    let up = 0;
    theory.stages.forEach((s, k) => {
      const a = up + s.beta, x0 = shape.cx[k], y0 = shape.cy[k];
      const t = Math.min((shape.xl - x0) / Math.cos(a), 1.35 / Math.sin(a));
      lines.push([x0, y0, x0 + t * Math.cos(a), y0 + t * Math.sin(a)]);
      up += shape.angles[k];
    });
    lines.push([shape.xl, shape.yl, shape.xf, shape.yf]);
    for (const [x0, y0, x1, y1] of lines) {
      const g = new THREE.BufferGeometry().setFromPoints([[x0, y0, 0.006 - DEPTH], [x1, y1, 0.006 - DEPTH]].map(p => new THREE.Vector3(...p)));
      this.shocks.add(new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x14d6a4 })));
      const q = new THREE.BufferGeometry();
      q.setAttribute("position", new THREE.BufferAttribute(new Float32Array([x0, y0, 0, x1, y1, 0, x0, y0, -DEPTH, x1, y1, -DEPTH]), 3));
      q.setIndex([0, 1, 2, 1, 3, 2]);
      this.shocks.add(new THREE.Mesh(q, new THREE.MeshBasicMaterial({ color: 0x14d6a4, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false })));
    }
  }

  // field: {r, u, v, p} per cell; M: flight Mach number
  setField(field, M) {
    this.field = field;
    this.M = M;
    this.paint();
  }

  paint() {
    if (!this.field) return;
    const { r, u, v, p } = this.field, { X, Y, ni, njl, ilip } = this.grid, N = ni + 1, lut = LUT[this.mode];
    const pTop = this.range()[1];
    for (const { tex, data, cell0, cells } of this.sheets) {
      for (let j = 0; j < cells; j++) for (let i = 0; i < ni; i++) {
        const c = (cell0 + j) * ni + i;
        let s;
        if (this.mode === "mach") {
          const m = Math.sqrt((u[c] * u[c] + v[c] * v[c]) * r[c] / (1.4 * p[c]));
          s = m < 1 ? m / 2 : 0.5 + 0.5 * (m - 1) / (Math.max(this.M, 1.5) - 1);
        } else if (this.mode === "pressure") s = (p[c] * 1.4 - 0) / pTop;
        else {
          const row = cell0 + j + (cell0 ? 1 : 0), i0 = Math.max(i - 1, 0), i1 = Math.min(i + 1, ni - 1);
          const join = i < ilip, j0 = j > 0 || (cell0 && join) ? c - ni : c, j1 = j < cells - 1 || (!cell0 && join) ? c + ni : c;
          const h = Y[(row + 1) * N + i] - Y[row * N + i], dx = X[i + 1] - X[i];
          const gy = (r[j1] - r[j0]) / (h * Math.max(1, (j1 - j0) / ni));
          const slope = (Y[row * N + i + 1] - Y[row * N + i]) / dx;
          const gx = (r[c - i + i1] - r[c - i + i0]) / (dx * Math.max(1, i1 - i0)) - slope * gy;
          s = 1 - Math.exp(-0.12 * Math.hypot(gx, gy) / r[c]);
        }
        const k = 3 * Math.round(255 * Math.min(Math.max(s, 0), 1)), d = 4 * (j * ni + i);
        data[d] = lut[k]; data[d + 1] = lut[k + 1]; data[d + 2] = lut[k + 2];
      }
      tex.needsUpdate = true;
    }
  }

  // Colour range of the present mode, in shown units
  range() {
    const M = this.M ?? 2;
    return this.mode === "mach" ? [0, Math.max(M, 1.5)] : this.mode === "pressure" ? [0, 0.95 * (1 + 0.2 * M * M) ** 3.5] : [0, 1];
  }

  setMode(mode) { this.mode = mode; this.paint(); }

  seed(all) {
    const a = this.points.geometry.attributes.position.array, X = this.grid.X;
    for (let k = 0; k < PARTICLES; k++) if (all) this.spawn(a, k, X[0] + Math.random() * (X[X.length - 1] - X[0]));
  }

  spawn(a, k, x) {
    const s = this.shape, y0 = s.body(x), y1 = x > s.xl ? s.cowlInside(x) : 1.25;
    a[3 * k] = x; a[3 * k + 1] = y0 + Math.random() * (y1 - y0); a[3 * k + 2] = -DEPTH * Math.random() * 0.98 + 0.012;
  }

  moveParticles(dt) {
    const { X, Y, ni, njl, nj, ilip } = this.grid, N = ni + 1, { u, v } = this.field;
    const a = this.points.geometry.attributes.position.array;
    for (let k = 0; k < PARTICLES; k++) {
      const x = a[3 * k], y = a[3 * k + 1];
      let lo = 0, hi = ni;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (X[m] <= x) lo = m; else hi = m; }
      let j = -1;
      for (let q = 0; q < nj; q++) { const row = q < njl ? q : q + 1; if (y >= Y[row * N + lo] && y <= Y[(row + 1) * N + lo + 1] + 0.02) { j = q; break; } }
      if (j < 0 || x >= X[ni] || x < X[0]) { this.spawn(a, k, X[0] + 0.01); continue; }
      const c = j * ni + lo;
      a[3 * k] = x + u[c] * dt;
      let yn = y + v[c] * dt;
      const under = j < njl, nx = a[3 * k];
      yn = Math.max(yn, this.shape.body(nx) + 0.004);
      if (under && lo >= ilip) yn = Math.min(yn, this.shape.cowlInside(nx) - 0.004);
      a[3 * k + 1] = yn;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }

  resize() {
    const box = this.canvas.parentElement, w = box.clientWidth, h = box.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (!this.moved) this.home();
  }

  home() {
    if (!this.shape) return;
    const x = (this.shape.xe - 0.3) / 2, t = Math.tan(this.camera.fov * Math.PI / 360);
    const d = Math.max((this.shape.xe + 1.1) / (2 * t * this.camera.aspect), 1.25 / t);
    this.controls.target.set(x, 0.62, -0.55);
    this.camera.position.set(x - 0.3 * d, 0.62 + 0.3 * d, 0.88 * d);
    this.controls.update();
    this.moved = false;
    this.controls.addEventListener("start", () => { this.moved = true; }, { once: true });
  }

  frame() {
    const now = performance.now(), dt = Math.min((now - this.clock) / 1000, 0.05);
    this.clock = now;
    this.points.visible = this.particlesOn && !!this.field;
    if (this.points.visible) this.moveParticles(dt * 0.28);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }
}
