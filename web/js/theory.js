// Shock theory for ramp inlets: JavaScript port of inletlab/theory.py. Angles in radians.
export const GAMMA = 1.4, R_AIR = 287.05287;
const g = GAMMA, { asin, atan, cos, sin, sqrt, tan, exp, PI } = Math;
export const deg = x => x * 180 / PI, rad = x => x * PI / 180;

export const pRatio = M => (1 + (g - 1) / 2 * M * M) ** (-g / (g - 1));
export const areaRatio = M => (2 / (g + 1) * (1 + (g - 1) / 2 * M * M)) ** ((g + 1) / (2 * (g - 1))) / M;

export function normalShock(M) {
  const m2 = M * M;
  const M2 = sqrt((1 + (g - 1) / 2 * m2) / (g * m2 - (g - 1) / 2));
  const p = 1 + 2 * g / (g + 1) * (m2 - 1);
  const p0 = ((g + 1) * m2 / ((g - 1) * m2 + 2)) ** (g / (g - 1)) * ((g + 1) / (2 * g * m2 - (g - 1))) ** (1 / (g - 1));
  return [M2, p, p0];
}

export function deflection(M, beta) {
  const n = M * sin(beta);
  return atan(2 / tan(beta) * (n * n - 1) / (M * M * (g + cos(2 * beta)) + 2));
}

export function maxDeflection(M) {
  const m2 = M * M;
  const s2 = ((g + 1) / 4 * m2 - 1 + sqrt((g + 1) * (1 + (g - 1) / 2 * m2 + (g + 1) / 16 * m2 * m2))) / (g * m2);
  const beta = asin(sqrt(s2));
  return [deflection(M, beta), beta];
}

export function shockAngle(M, delta) {
  if (M <= 1) return null;
  const [dmax, bmax] = maxDeflection(M);
  if (delta > dmax) return null;
  let lo = asin(1 / M), hi = bmax;
  for (let k = 0; k < 100; k++) {
    const mid = (lo + hi) / 2;
    if (deflection(M, mid) < delta) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

export function obliqueShock(M, beta) {
  const d = deflection(M, beta), [Mn2, p, p0] = normalShock(M * sin(beta));
  return [Mn2 / sin(beta - d), p, p0, d];
}

export function rampSystem(M, angles) {
  const stages = [];
  let p0 = 1, Mi = M;
  for (const d of angles) {
    const beta = shockAngle(Mi, d);
    if (beta === null) return null;
    const [M2, , r] = obliqueShock(Mi, beta);
    stages.push({ M_in: Mi, beta, M_out: M2, p0_ratio: r });
    p0 *= r;
    Mi = M2;
  }
  if (Mi <= 1) return null;
  const [M_sub, , rn] = normalShock(Mi);
  return { stages, M_last: Mi, p0_ramps: p0, M_sub, recovery: p0 * rn };
}

function equalStrength(M, Mn, n) {
  const angles = [];
  for (let k = 0; k < n; k++) {
    if (Mn >= M) return null;
    const beta = asin(Mn / M);
    if (beta > maxDeflection(M)[1]) return null;
    const [M2, , , d] = obliqueShock(M, beta);
    M = M2;
    if (M <= 1) return null;
    angles.push(d);
  }
  return [angles, M];
}

export function optimumRamps(M, n) {
  const score = Mn => {
    const s = equalStrength(M, Mn, n);
    return s === null ? -Infinity : normalShock(s[1])[2] * normalShock(Mn)[2] ** n;
  };
  const N = 400, grid = Array.from({ length: N }, (_, i) => 1 + (M - 1) * i / N);
  let k = 0;
  for (let i = 1; i < N; i++) if (score(grid[i]) > score(grid[k])) k = i;
  let lo = grid[Math.max(k - 1, 0)], hi = grid[Math.min(k + 1, N - 1)];
  for (let q = 0; q < 80; q++) {
    const a = lo + (hi - lo) / 3, b = hi - (hi - lo) / 3;
    if (score(a) < score(b)) lo = a; else hi = b;
  }
  const Mn = (lo + hi) / 2, [angles, M_last] = equalStrength(M, Mn, n);
  return { angles, Mn, M_last, score: score(Mn) };
}

export function atmosphere(h) {
  let T = 288.15, p = 101325, base = 0;
  for (const [top, lapse] of [[11000, -0.0065], [20000, 0], [32000, 0.001]]) {
    const z = Math.min(h, top) - base;
    if (lapse === 0) p *= exp(-9.80665 * z / (R_AIR * T));
    else {
      const T2 = T + lapse * z;
      p *= (T2 / T) ** (-9.80665 / (R_AIR * lapse));
      T = T2;
    }
    if (h <= top) break;
    base = top;
  }
  return [T, p];
}
