// The inlet cut open: dark titanium above and below, and the computed flow glowing between, coloured by its pressure.
import * as THREE from "three";

export const DEPTH = 1.7;
const BEYOND = 7, LAYERS = 7, STREAKS = 620, RAD = Math.PI / 180;
export const HEAT = [[0, 26, 12, 52], [0.25, 84, 22, 120], [0.5, 206, 32, 88], [0.75, 255, 122, 26], [1, 255, 238, 176]];
const heat = HEAT.map(q => `vec3(${q.slice(1).map(c => (c / 255).toFixed(3)).join(",")})`);

const SHEET = `
  uniform sampler2D map; uniform float strength, deep, cells; varying vec2 at; varying float rim;
  vec3 heat(float s) { s *= 4.0; return s < 1.0 ? mix(${heat[0]}, ${heat[1]}, s) : s < 2.0 ? mix(${heat[1]}, ${heat[2]}, s - 1.0) : s < 3.0 ? mix(${heat[2]}, ${heat[3]}, s - 2.0) : mix(${heat[3]}, ${heat[4]}, min(s - 3.0, 1.0)); }
  float p(vec2 q) { return texture2D(map, q).r; }
  void main() {
    vec2 h = vec2(1.0 / float(textureSize(map, 0).x), 1.0 / cells);
    float s = (p(at) * 4.0 + p(at + vec2(h.x, 0.0) * 0.5) + p(at - vec2(h.x, 0.0) * 0.5) + p(at + vec2(0.0, h.y) * 0.5) + p(at - vec2(0.0, h.y) * 0.5)) / 8.0;
    float edge = length(vec2(p(at + vec2(h.x, 0.0)) - p(at - vec2(h.x, 0.0)), p(at + vec2(0.0, h.y)) - p(at - vec2(0.0, h.y))));
    float a = smoothstep(0.02, 0.30, s) * rim;
    vec3 c = heat(s) + vec3(1.0, 0.75, 0.6) * smoothstep(0.03, 0.30, edge) * (1.0 - deep) * 0.45;
    gl_FragColor = vec4(c, a * strength);
  }`;

export class InletScene {
  constructor(canvas) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    r.setPixelRatio(Math.min(devicePixelRatio, 2)); r.toneMapping = THREE.NoToneMapping;
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(24, 1, 0.05, 200); this.W = this.H = 1;
    // a dim violet room with a few lamps, for the reflections on the metal
    const room = new THREE.Scene(), lamp = (w, h, x, y, z, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(...c), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); room.add(m); };
    room.background = new THREE.Color(0.05, 0.035, 0.09); lamp(14, 2, 0, 7, -4, [3.4, 3.2, 4.2]); lamp(3, 9, -9, 3, 4, [2.2, 1.9, 3.2]); lamp(12, 3, 3, -6, 5, [2.4, 0.8, 0.35]); lamp(5, 2, 6, 3, 8, [1.6, 1.3, 1.8]);
    this.scene.environment = new THREE.PMREMGenerator(r).fromScene(room, 0.03).texture;
    const key = new THREE.DirectionalLight(0xcfc4ff, 1.5); key.position.set(-4, 6, 3); this.scene.add(key);
    this.glow = new THREE.PointLight(0xff7a2a, 3.2, 4, 1.6); this.scene.add(this.glow);
    this.metal = new THREE.MeshStandardMaterial({ color: 0x4a4656, metalness: 0.92, roughness: 0.34, side: THREE.DoubleSide });
    this.cut = new THREE.MeshStandardMaterial({ color: 0x1d1a26, metalness: 0.2, roughness: 0.75, side: THREE.DoubleSide });
    this.parts = new THREE.Group(); this.shocks = new THREE.Group(); this.scene.add(this.parts, this.shocks);
    const g = new THREE.BufferGeometry(), col = new Float32Array(STREAKS * 8);
    for (let k = 0; k < STREAKS; k++) col.set([1, 0.93, 0.88, 0.75, 1, 0.8, 0.75, 0], 8 * k);
    this.seg = new Float32Array(STREAKS * 6); this.pt = new Float32Array(STREAKS * 3); this.vel = [0, 0];
    g.setAttribute("position", new THREE.BufferAttribute(this.seg, 3).setUsage(THREE.DynamicDrawUsage)); g.setAttribute("color", new THREE.BufferAttribute(col, 4));
    this.streaks = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false })); this.streaks.frustumCulled = false; this.streaks.renderOrder = 5; this.scene.add(this.streaks);
    // the parcel of air that the page follows
    const c = document.createElement("canvas"); c.width = c.height = 128; const q = c.getContext("2d"), f = q.createRadialGradient(64, 64, 0, 64, 64, 64);
    f.addColorStop(0, "#fff"); f.addColorStop(0.16, "#fff"); f.addColorStop(0.24, "#ffffff70"); f.addColorStop(1, "#ffffff00"); q.fillStyle = f; q.fillRect(0, 0, 128, 128);
    this.parcel = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false })); this.parcel.scale.setScalar(0.13); this.parcel.renderOrder = 9; this.scene.add(this.parcel);
  }

  setShape(shape, grid) {
    for (const o of [...this.parts.children]) { o.geometry.dispose(); this.parts.remove(o); if (o.userData.own) o.material.dispose(); }
    this.sheets?.forEach(s => s.tex.dispose()); this.shape = shape; this.grid = grid; this.field = null;
    const { X, Y, ni, njl, nj, ilip } = grid, N = ni + 1, far = shape.xe + BEYOND, floor = [], under = [], over = [];
    const solid = (pts, depth) => { const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(p => new THREE.Vector2(...p))), { depth, bevelEnabled: false }); g.translate(0, 0, -depth); this.parts.add(new THREE.Mesh(g, [this.cut, this.metal])); };
    for (let i = 0; i < N; i++) { if (X[i] >= 0) floor.push([X[i], Y[i]]); if (i >= ilip) { under.push([X[i], Y[njl * N + i]]); over.push([X[i], Y[(njl + 1) * N + i]]); } }
    floor.push([far, floor.at(-1)[1]]); under.push([far, under.at(-1)[1]]); over.push([far, over.at(-1)[1] + 0.25]);
    solid([...floor, [far, -0.9], [1.6, -0.34]], DEPTH); solid([...under, ...over.slice(1).reverse()], DEPTH);
    // the flow: one sharp sheet at the cut, and faint ones behind it that add up to a glow
    this.sheets = [[0, 0, njl], [njl + 1, njl, nj - njl]].map(([row0, cell0, cells]) => {
      const M = N + 1, pos = new Float32Array((cells + 1) * M * 3), uv = new Float32Array((cells + 1) * M * 2), rim = new Float32Array((cells + 1) * M), idx = [];
      for (let j = 0; j <= cells; j++) for (let i = 0; i < M; i++) {
        const k = j * M + i, e = Math.min(i, ni); pos.set([i > ni ? far : X[e], Y[(row0 + j) * N + e] + (i > ni && cell0 ? 0.25 : 0), 0], 3 * k); uv.set([(Math.min(e, ni - 0.5) + (e ? 0 : 0.5)) / ni, j / cells], 2 * k); rim[k] = cell0 ? Math.min(1, 3 * (1 - j / cells)) : 1;
        if (j < cells && i < N) idx.push(k, k + 1, k + M, k + 1, k + M + 1, k + M);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); g.setAttribute("edge", new THREE.BufferAttribute(rim, 1)); g.setIndex(idx);
      const data = new Uint8Array(4 * ni * cells), tex = new THREE.DataTexture(data, ni, cells); tex.minFilter = tex.magFilter = THREE.LinearFilter;
      for (let k = 0; k < LAYERS; k++) {
        const mat = new THREE.ShaderMaterial({ uniforms: { map: { value: tex }, strength: { value: k ? 0.085 : 0.97 }, deep: { value: k ? 1 : 0 }, cells: { value: cells } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: k ? THREE.AdditiveBlending : THREE.NormalBlending,
          vertexShader: "attribute float edge; varying vec2 at; varying float rim; void main() { at = uv; rim = edge; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: SHEET });
        const m = new THREE.Mesh(g, mat); m.position.z = k ? -DEPTH * k / LAYERS : 0.002; m.renderOrder = k ? 1 : 3; m.userData.own = true; this.parts.add(m);
      }
      return { tex, data, cell0, cells };
    });
    this.glow.position.set(shape.xs, (shape.body(shape.xs) + shape.cowlInside(shape.xs)) / 2, -0.4);
    for (let k = 0; k < STREAKS; k++) this.spawn(k, -3 + Math.random() * (shape.xe + 5));
  }

  setShocks(shape, theory) {                                          // where theory puts the shocks, as thin lines on the cut
    for (const o of [...this.shocks.children]) { o.geometry.dispose(); o.material.dispose(); this.shocks.remove(o); }
    if (!theory) return; let up = 0; const lines = [];
    theory.stages.forEach((s, k) => { const a = up + s.beta, x = shape.cx[k], y = shape.cy[k], t = Math.min((shape.xl - x) / Math.cos(a), 1.35 / Math.sin(a)); lines.push([x, y, x + t * Math.cos(a), y + t * Math.sin(a)]); up += shape.angles[k]; });
    lines.push([shape.xl, shape.yl, shape.xf, shape.yf]);
    for (const [a, b, c, d] of lines) { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(a, b, 0.01), new THREE.Vector3(c, d, 0.01)]), new THREE.LineDashedMaterial({ color: 0xffffff, dashSize: 0.03, gapSize: 0.02, depthTest: false, transparent: true })); l.computeLineDistances(); l.renderOrder = 6; this.shocks.add(l); }
  }

  setField(field, M) {
    this.field = field; this.M = M; const { ni } = this.grid, top = Math.log(0.95 * (1 + 0.2 * M * M) ** 3.5);
    for (const { tex, data, cell0, cells } of this.sheets) { for (let k = 0; k < ni * cells; k++) data[4 * k] = 255 * Math.min(1, Math.max(0, Math.log(1.4 * field.p[cell0 * ni + k]) / top)); tex.needsUpdate = true; }
  }

  cell(x, y) {                                                        // the solver cell at a point, or -1
    const { X, Y, ni, njl, nj } = this.grid, N = ni + 1; if (x < X[0] || x >= X[ni]) return -1;
    let lo = 0, hi = ni; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (X[m] <= x) lo = m; else hi = m; }
    const t = (x - X[lo]) / (X[lo + 1] - X[lo]), line = r => Y[r * N + lo] * (1 - t) + Y[r * N + lo + 1] * t;
    for (let q = 0; q < nj; q++) { const row = q < njl ? q : q + 1; if (y >= line(row) && y <= line(row + 1)) return q * ni + lo; }
    return -1;
  }

  spawn(k, x) {
    const s = this.shape, y0 = x > 0 ? s.body(Math.min(x, s.xe)) : -0.2, y1 = x > s.xl ? s.cowlInside(x) : 1.7;
    this.pt.set([x, y0 + Math.random() * (y1 - y0), -DEPTH * Math.random()], 3 * k);
  }
  move(dt) {
    const { pt, seg, shape, field, M } = this;
    for (let k = 0; k < STREAKS; k++) {
      let x = pt[3 * k], y = pt[3 * k + 1], u = M, v = 0; const c = this.cell(x, y);
      if (c >= 0) { u = field.u[c]; v = field.v[c]; } else if (x > shape.xe) { u = 0.4; } else if (x > this.grid.X[0] && y < 1.5) { this.spawn(k, -3 + Math.random() * 2.4); continue; }
      x += u * dt; y += v * dt; if (x > shape.xe + 1.5 || x < -3.5) { this.spawn(k, -3 + Math.random() * 0.4); continue; }
      if (x > 0 && x < shape.xe) y = Math.max(y, shape.body(x) + 0.006); if (x > shape.xl && y < shape.cowlInside(x) + 0.03) y = Math.min(y, shape.cowlInside(x) - 0.006);
      pt[3 * k] = x; pt[3 * k + 1] = y; seg.set([x, y, pt[3 * k + 2], x - u * 0.045, y - v * 0.045, pt[3 * k + 2]], 6 * k);
    }
    this.streaks.geometry.attributes.position.needsUpdate = true;
  }

  size(w, h) { this.W = w; this.H = h; this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }
  // v: x, y, z (looked at), az, el (seen from, degrees), wide, tall (what must fit), ox, oy (shift, half screens), parcel (0..1)
  show(v, dt, at) {
    const c = this.camera, a = v.az * RAD, e = v.el * RAD, t = Math.tan(c.fov * RAD / 2), d = Math.max(v.wide / (2 * t * c.aspect), v.tall / (2 * t));
    c.position.set(v.x + Math.sin(a) * Math.cos(e) * d, v.y + Math.sin(e) * d, v.z + Math.cos(a) * Math.cos(e) * d); c.lookAt(v.x, v.y, v.z);
    c.setViewOffset(this.W, this.H, -v.ox * this.W / 2, v.oy * this.H / 2, this.W, this.H); c.updateMatrixWorld();
    if (this.field && dt) this.move(dt * 0.3); this.parcel.material.opacity = v.parcel; this.parcel.visible = v.parcel > 0.01; if (at) this.parcel.position.set(at[0], at[1], 0.03);
    this.renderer.render(this.scene, c);
  }
  toPx(x, y) { const p = new THREE.Vector3(x, y, 0).project(this.camera); return [(p.x + 1) / 2 * this.W, (1 - p.y) / 2 * this.H]; }
  toInlet(px, py) { const r = new THREE.Raycaster(); r.setFromCamera(new THREE.Vector2(2 * px / this.W - 1, 1 - 2 * py / this.H), this.camera); const p = r.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), new THREE.Vector3()) ?? new THREE.Vector3(); return [p.x, p.y]; }
}
