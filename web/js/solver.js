// 2D Euler flow solver: JavaScript port of inletlab/solver.py, same operations in the same order.
// Arrays are flat: U and W hold 4 numbers per cell at (j*ni + i)*4, Y is (nj+2) rows of ni+1.
import { GAMMA as G } from "./theory.js";
export const GM = G - 1;
const EPS = 1e-4, RELAX = 0.01;
const { sqrt, abs, min, max } = Math;

const F = new Float64Array(4), A = new Float64Array(4), B = new Float64Array(4), O = new Float64Array(4);

function hllc(rl, ul, vl, pl, rr, ur, vr, pr, nx, ny, w) {
  const a = sqrt(nx * nx + ny * ny);
  nx /= a; ny /= a;
  const ql = ul * nx + vl * ny, qr = ur * nx + vr * ny;
  const cl = sqrt(G * pl / rl), cr = sqrt(G * pr / rr);
  const el = pl / GM + 0.5 * rl * (ul * ul + vl * vl), er = pr / GM + 0.5 * rr * (ur * ur + vr * vr);
  const sl = sqrt(rl), sr = sqrt(rr), s = sl + sr;
  const u = (sl * ul + sr * ur) / s, v = (sl * vl + sr * vr) / s;
  const h = (sl * (el + pl) / rl + sr * (er + pr) / rr) / s;
  const c = sqrt(GM * (h - 0.5 * (u * u + v * v))), q = u * nx + v * ny;
  const SL = min(ql - cl, q - c), SR = max(qr + cr, q + c);
  if (SL >= 0) {
    F[0] = a * rl * ql; F[1] = a * (rl * ql * ul + pl * nx); F[2] = a * (rl * ql * vl + pl * ny); F[3] = a * ql * (el + pl);
    return;
  }
  if (SR <= 0) {
    F[0] = a * rr * qr; F[1] = a * (rr * qr * ur + pr * nx); F[2] = a * (rr * qr * vr + pr * ny); F[3] = a * qr * (er + pr);
    return;
  }
  let f0 = 0, f1 = 0, f2 = 0, f3 = 0;
  if (w < 1) {
    const SM = (pr - pl + rl * ql * (SL - ql) - rr * qr * (SR - qr)) / (rl * (SL - ql) - rr * (SR - qr));
    if (SM >= 0) {
      const k = rl * (SL - ql) / (SL - SM);
      f0 = rl * ql + SL * (k - rl);
      f1 = rl * ql * ul + pl * nx + SL * (k * (ul + (SM - ql) * nx) - rl * ul);
      f2 = rl * ql * vl + pl * ny + SL * (k * (vl + (SM - ql) * ny) - rl * vl);
      f3 = ql * (el + pl) + SL * (k * (el / rl + (SM - ql) * (SM + pl / (rl * (SL - ql)))) - el);
    } else {
      const k = rr * (SR - qr) / (SR - SM);
      f0 = rr * qr + SR * (k - rr);
      f1 = rr * qr * ur + pr * nx + SR * (k * (ur + (SM - qr) * nx) - rr * ur);
      f2 = rr * qr * vr + pr * ny + SR * (k * (vr + (SM - qr) * ny) - rr * vr);
      f3 = qr * (er + pr) + SR * (k * (er / rr + (SM - qr) * (SM + pr / (rr * (SR - qr)))) - er);
    }
  }
  if (w > 0) {
    const d = 1 / (SR - SL), m = SL * SR;
    const g0 = (SR * rl * ql - SL * rr * qr + m * (rr - rl)) * d;
    const g1 = (SR * (rl * ql * ul + pl * nx) - SL * (rr * qr * ur + pr * nx) + m * (rr * ur - rl * ul)) * d;
    const g2 = (SR * (rl * ql * vl + pl * ny) - SL * (rr * qr * vr + pr * ny) + m * (rr * vr - rl * vl)) * d;
    const g3 = (SR * ql * (el + pl) - SL * qr * (er + pr) + m * (er - el)) * d;
    f0 += w * (g0 - f0); f1 += w * (g1 - f1); f2 += w * (g2 - f2); f3 += w * (g3 - f3);
  }
  F[0] = a * f0; F[1] = a * f1; F[2] = a * f2; F[3] = a * f3;
}

function slope(a, b) {
  return (a * (b * b + EPS) + b * (a * a + EPS)) / (a * a + b * b + 2 * EPS);
}

function keepPositive(face, W, c) {
  if (face[0] < 0.4 * W[c] || face[3] < 0.4 * W[c + 3]) for (let k = 0; k < 4; k++) face[k] = W[c + k];
}

function floor(U, c) {
  let r = U[c];
  if (r < 0.01) {
    const s = r > 0.001 ? 0.01 / r : 0;
    U[c + 1] *= s; U[c + 2] *= s;
    U[c] = r = 0.01;
  }
  const e = 0.5 * (U[c + 1] * U[c + 1] + U[c + 2] * U[c + 2]) / r + 0.01 / (G * GM);
  if (U[c + 3] < e) U[c + 3] = e;
}

// Exit-face state for back pressure pb, written to O (density, u, v, pressure).
export function outlet(r, u, v, p, pb) {
  const c = sqrt(G * p / r);
  let ub = 0;
  O[0] = r; O[1] = u; O[2] = v; O[3] = p;
  if (pb > p) {
    const z = pb / p;
    if (u - c * sqrt(1 + (G + 1) / (2 * G) * (z - 1)) >= 0) return O;
    const k = GM / (G + 1);
    ub = u - (pb - p) * sqrt(2 / ((G + 1) * r) / (pb + k * p));
    if (ub >= 0) {
      O[0] = r * (z + k) / (k * z + 1); O[1] = ub; O[3] = pb;
      return O;
    }
  } else if (u >= c) return O;
  const J = u + 2 * c / GM;
  const cb = ub < 0 ? J * GM / 2 : min(max(c * (pb / p) ** (GM / (2 * G)), J * GM / (G + 1)), J * GM / 2);
  const t = cb / c, rb = r * t ** (2 / GM);
  O[0] = rb; O[1] = J - 2 * cb / GM; O[3] = rb * cb * cb / G;
  return O;
}

export class Flow {
  constructor(X, Y, ni, njl, nj, ilip, inflow, pb, machE) {
    Object.assign(this, { X, Y, ni, njl, nj, ilip, inflow, pb, machE });
    const n = ni * nj;
    this.U = new Float64Array(4 * n); this.W = new Float64Array(4 * n);
    this.R = new Float64Array(4 * n); this.V = new Float64Array(4 * n);
    this.S = new Float64Array(n); this.T = new Float64Array(n);
    for (let c = 0; c < n; c++) this.setCell(c, ...inflow);
  }

  setCell(c, r, u, v, p) {
    const U = this.U;
    c *= 4;
    U[c] = r; U[c + 1] = r * u; U[c + 2] = r * v; U[c + 3] = p / GM + 0.5 * r * (u * u + v * v);
  }

  primitives() {
    const { U, W } = this;
    for (let c = 0; c < U.length; c += 4) {
      const r = U[c], u = U[c + 1] / r, v = U[c + 2] / r;
      W[c] = r; W[c + 1] = u; W[c + 2] = v; W[c + 3] = GM * (U[c + 3] - 0.5 * r * (u * u + v * v));
    }
    return W;
  }

  residual() {
    const { W, S, R, X, Y, ni, njl, nj, ilip, inflow, pb } = this, N = ni + 1, J = 4 * ni;
    this.primitives();
    R.fill(0);
    for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) {
      const c = (j * ni + i) * 4, p = W[c + 3];
      let s = 0, q;
      if (i > 0) { q = W[c - 1]; s = max(s, abs(p - q) / min(p, q)); }
      if (i < ni - 1) { q = W[c + 7]; s = max(s, abs(p - q) / min(p, q)); }
      if (j > 0 && !(j === njl && i >= ilip)) { q = W[c - J + 3]; s = max(s, abs(p - q) / min(p, q)); }
      if (j < nj - 1 && !(j === njl - 1 && i >= ilip)) { q = W[c + J + 3]; s = max(s, abs(p - q) / min(p, q)); }
      S[j * ni + i] = min(max((s - 0.1) / 0.3, 0), 1);
    }
    for (let j = 0; j < nj; j++) {
      const row = j < njl ? j : j + 1;
      for (let i = 0; i <= ni; i++) {
        const dy = Y[(row + 1) * N + i] - Y[row * N + i], c = (j * ni + i) * 4;
        if (i === 0) {
          hllc(inflow[0], inflow[1], inflow[2], inflow[3], W[c], W[c + 1], W[c + 2], W[c + 3], dy, 0, S[j * ni]);
        } else if (i === ni) {
          outlet(W[c - 4], W[c - 3], W[c - 2], W[c - 1], j < njl || ilip >= ni ? pb : 0);
          const r = O[0], u = O[1], v = O[2], p = O[3];
          F[0] = dy * r * u; F[1] = F[0] * u + dy * p; F[2] = F[0] * v;
          F[3] = dy * u * (p / GM + 0.5 * r * (u * u + v * v) + p);
        } else {
          for (let k = 0; k < 4; k++) {
            const wl = W[c - 4 + k], wr = W[c + k];
            const wm = i > 1 ? W[c - 8 + k] : inflow[k], wp = i < ni - 1 ? W[c + 4 + k] : wr;
            A[k] = wl + 0.5 * slope(wl - wm, wr - wl);
            B[k] = wr - 0.5 * slope(wr - wl, wp - wr);
          }
          keepPositive(A, W, c - 4);
          keepPositive(B, W, c);
          hllc(A[0], A[1], A[2], A[3], B[0], B[1], B[2], B[3], dy, 0, max(S[c / 4 - 1], S[c / 4]));
        }
        if (i > 0) { R[c - 4] += F[0]; R[c - 3] += F[1]; R[c - 2] += F[2]; R[c - 1] += F[3]; }
        if (i < ni) { R[c] -= F[0]; R[c + 1] -= F[1]; R[c + 2] -= F[2]; R[c + 3] -= F[3]; }
      }
    }
    for (let i = 0; i < ni; i++) {
      const dx = X[i + 1] - X[i];
      for (let j = 0; j <= nj; j++) {
        const row = j <= njl ? j : j + 1, cowl = j === njl && i >= ilip, c = (j * ni + i) * 4;
        if (j === 0 || cowl) {
          const b = (row + (cowl ? 1 : 0)) * N + i, nx = -(Y[b + 1] - Y[b]);
          const p = W[c + 3] - 0.5 * slope(W[c + J + 3] - W[c + 3], W[c + 2 * J + 3] - W[c + J + 3]);
          R[c + 1] -= p * nx; R[c + 2] -= p * dx;
        }
        const nx = -(Y[row * N + i + 1] - Y[row * N + i]);
        if (cowl) {
          const d = c - J;
          const p = W[d + 3] - 0.5 * slope(W[d - J + 3] - W[d + 3], W[d - 2 * J + 3] - W[d - J + 3]);
          R[d + 1] += p * nx; R[d + 2] += p * dx;
        }
        if (j === 0 || cowl) continue;
        if (j === nj) {
          const d = c - J, r = W[d], u = W[d + 1], v = W[d + 2], p = W[d + 3], q = u * nx + v * dx;
          R[d] += r * q; R[d + 1] += r * q * u + p * nx; R[d + 2] += r * q * v + p * dx;
          R[d + 3] += q * (p / GM + 0.5 * r * (u * u + v * v) + p);
          continue;
        }
        const low = j === 1 || (j === njl + 1 && i >= ilip), top = j === nj - 1 || (j === njl - 1 && i >= ilip);
        for (let k = 0; k < 4; k++) {
          const wl = W[c - J + k], wr = W[c + k];
          const wm = low ? wl : W[c - 2 * J + k], wp = top ? wr : W[c + J + k];
          A[k] = wl + 0.5 * slope(wl - wm, wr - wl);
          B[k] = wr - 0.5 * slope(wr - wl, wp - wr);
        }
        keepPositive(A, W, c - J);
        keepPositive(B, W, c);
        hllc(A[0], A[1], A[2], A[3], B[0], B[1], B[2], B[3], nx, dx, max(S[c / 4 - ni], S[c / 4]));
        const d = c - J;
        R[d] += F[0]; R[d + 1] += F[1]; R[d + 2] += F[2]; R[d + 3] += F[3];
        R[c] -= F[0]; R[c + 1] -= F[1]; R[c + 2] -= F[2]; R[c + 3] -= F[3];
      }
    }
  }

  enginePressure() {
    const { U, Y, ni, njl, machE } = this, N = ni + 1;
    let m = 0, m0 = 0;
    for (let j = 0; j < njl; j++) {
      const c = (j * ni + ni - 1) * 4, r = U[c], u = U[c + 1] / r, v = U[c + 2] / r;
      const p = GM * (U[c + 3] - 0.5 * r * (u * u + v * v));
      const f = max(r * u, 0) * (Y[(j + 1) * N + ni] - Y[j * N + ni]);
      m += f;
      m0 += f * p * (1 + GM / 2 * (u * u + v * v) * r / (G * p)) ** (G / GM);
    }
    if (m > 0) this.pb += RELAX * (m0 / m * (1 + GM / 2 * machE * machE) ** (-G / GM) - this.pb);
  }

  // Steady-state iteration: every cell takes its own time step.
  run(steps, cfl = 0.7) {
    const { U, W, R, V, T, X, Y, ni, njl, nj } = this, N = ni + 1;
    let res = 0;
    for (let s = 0; s < steps; s++) {
      if (this.machE > 0) this.enginePressure();
      this.residual();
      res = 0;
      for (let j = 0; j < nj; j++) {
        const a = (j < njl ? j : j + 1) * N;
        for (let i = 0; i < ni; i++) {
          const dx = X[i + 1] - X[i], y0 = Y[a + i], y1 = Y[a + i + 1], y2 = Y[a + N + i], y3 = Y[a + N + i + 1];
          const h0 = y2 - y0, h1 = y3 - y1, area = 0.5 * (h0 + h1) * dx, q = j * ni + i, c = 4 * q;
          const cs = sqrt(G * W[c + 3] / W[c]), nx = 0.5 * (y0 - y1 + y2 - y3);
          T[q] = cfl / ((abs(W[c + 1]) + cs) * 0.5 * (h0 + h1) + abs(W[c + 1] * nx + W[c + 2] * dx) + cs * sqrt(nx * nx + dx * dx));
          res += abs(R[c]) / area;
          for (let k = c; k < c + 4; k++) { V[k] = U[k]; U[k] -= T[q] * R[k]; }
          floor(U, c);
        }
      }
      this.residual();
      for (let q = 0; q < ni * nj; q++) {
        const c = 4 * q;
        for (let k = c; k < c + 4; k++) U[k] = 0.5 * (V[k] + U[k] - T[q] * R[k]);
        floor(U, c);
      }
    }
    return res / (ni * nj);
  }
}
