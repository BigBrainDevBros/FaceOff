// Geometry kit: bevelled extrusions, lathes, sweeps, signed-distance surfaces, baked occlusion. Owner: models.
// Everything returns "soups": non-indexed arrays { p, n, c } (positions, normals, colours), 3 numbers per vertex.
// Works without a DOM, so the tests can build every model in Node.
import * as THREE from 'three';

const len3 = (x, y, z) => Math.sqrt(x * x + y * y + z * z); // Math.hypot is many times slower
export const TAU = Math.PI * 2;
export const rgb = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; }; // linear

// ---- noise -------------------------------------------------------------------------------------------------------
const hash = (x, y, z) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z); let u = x - xi, v = y - yi, w = z - zi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); w = w * w * (3 - 2 * w);
  const p = 1 - u, q = 1 - v, a = (hash(xi, yi, zi) * p + hash(xi + 1, yi, zi) * u) * q + (hash(xi, yi + 1, zi) * p + hash(xi + 1, yi + 1, zi) * u) * v, b = (hash(xi, yi, zi + 1) * p + hash(xi + 1, yi, zi + 1) * u) * q + (hash(xi, yi + 1, zi + 1) * p + hash(xi + 1, yi + 1, zi + 1) * u) * v;
  return a + (b - a) * w;
}
export const fbm = (x, y, z, o = 3) => { let s = 0, a = 0.5, t = 0; for (let i = 0; i < o; i++) { s += a * noise3(x, y, z); t += a; a *= 0.5; x = x * 2.03 + 7.1; y = y * 2.03 + 3.7; z = z * 2.03 + 1.3; } return s / t; };

// ---- soups -------------------------------------------------------------------------------------------------------
export class Soup {
  constructor() { this.p = []; this.n = []; this.c = []; }
  // three vertices, three normals, three wear values; col = linear rgb
  tri(a, b, c, na, nb, nc, col, wa = 0, wb = wa, wc = wa) {
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]); this.n.push(na[0], na[1], na[2], nb[0], nb[1], nb[2], nc[0], nc[1], nc[2]);
    for (const w of [wa, wb, wc]) this.c.push(col[0] + w * WEAR[0], col[1] + w * WEAR[1], col[2] + w * WEAR[2]);
  }
  quad(a, b, c, d, na, nb, nc, nd, col, wa = 0, wb = wa, wc = wa, wd = wa) { this.tri(a, b, c, na, nb, nc, col, wa, wb, wc); this.tri(a, c, d, na, nc, nd, col, wa, wc, wd); }
  add(o) { for (const k of ['p', 'n', 'c']) { const A = this[k], B = o[k]; for (let i = 0; i < B.length; i++) A.push(B[i]); } return this; }
  // apply Matrix4; keeps the winding right when the matrix mirrors
  xf(m) {
    const e = m.elements, N = new THREE.Matrix3().getNormalMatrix(m).elements, P = this.p, Q = this.n;
    for (let i = 0; i < P.length; i += 3) {
      const x = P[i], y = P[i + 1], z = P[i + 2]; P[i] = e[0] * x + e[4] * y + e[8] * z + e[12]; P[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; P[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      const a = Q[i], b = Q[i + 1], c = Q[i + 2], nx = N[0] * a + N[3] * b + N[6] * c, ny = N[1] * a + N[4] * b + N[7] * c, nz = N[2] * a + N[5] * b + N[8] * c, l = Math.hypot(nx, ny, nz) || 1; Q[i] = nx / l; Q[i + 1] = ny / l; Q[i + 2] = nz / l;
    }
    if (m.determinant() < 0) for (const A of [this.p, this.n, this.c]) for (let i = 0; i < A.length; i += 9) for (let k = 0; k < 3; k++) { const t = A[i + 3 + k]; A[i + 3 + k] = A[i + 6 + k]; A[i + 6 + k] = t; }
    return this;
  }
  // move the vertices through f([x,y,z]) -> [x,y,z]; normals follow numerically
  warp(f) {
    const e = 1e-4, P = this.p, N = this.n;
    for (let i = 0; i < P.length; i += 3) {
      const a = [P[i], P[i + 1], P[i + 2]], n = [N[i], N[i + 1], N[i + 2]], t = Math.abs(n[0]) < 0.7 ? [1, 0, 0] : [0, 1, 0], u = norm(cross(n, t)), v = cross(n, u);
      const o = f(a), du = sub(f([a[0] + u[0] * e, a[1] + u[1] * e, a[2] + u[2] * e]), o), dv = sub(f([a[0] + v[0] * e, a[1] + v[1] * e, a[2] + v[2] * e]), o), m = norm(cross(du, dv));
      P[i] = o[0]; P[i + 1] = o[1]; P[i + 2] = o[2]; N[i] = m[0]; N[i + 1] = m[1]; N[i + 2] = m[2];
    }
    return this;
  }
  // turn the surface inside out (after a warp that swapped two axes)
  flip() { for (const A of [this.p, this.n, this.c]) for (let i = 0; i < A.length; i += 9) for (let k = 0; k < 3; k++) { const t = A[i + 3 + k]; A[i + 3 + k] = A[i + 6 + k]; A[i + 6 + k] = t; } for (let i = 0; i < this.n.length; i++) this.n[i] = -this.n[i]; return this; }
  get tris() { return this.p.length / 9; }
}
export const WEAR = [0.085, 0.082, 0.078];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a) => { const l = len3(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// round the corners of a polygon: points [a, b, r?]
export function roundPoly(pts, r0 = 0, seg = 4) {
  const out = [], n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i], a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], r = p[2] ?? r0;
    if (!(r > 0)) { out.push([p[0], p[1]]); continue; }
    const ax = a[0] - p[0], ay = a[1] - p[1], bx = b[0] - p[0], by = b[1] - p[1], la = Math.hypot(ax, ay), lb = Math.hypot(bx, by), ang = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb))));
    const d = Math.min(r / Math.tan(ang / 2), la * 0.49, lb * 0.49), s = [p[0] + ax / la * d, p[1] + ay / la * d], e = [p[0] + bx / lb * d, p[1] + by / lb * d], k = Math.max(1, Math.round(seg * (Math.PI - ang) / 1.6));
    for (let j = 0; j <= k; j++) { const t = j / k, u = 1 - t; out.push([u * u * s[0] + 2 * u * t * p[0] + t * t * e[0], u * u * s[1] + 2 * u * t * p[1] + t * t * e[1]]); }
  }
  return out.filter((p, i) => { const q = out[(i + 1) % out.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6; });
}
const area = (P) => { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };

// side-view profile [[z, y, r?]...] extruded along x, width w, centred on x0, chamfer b with worn edges
export function extrude(col, prof, w, { b = 0.0008, x = 0, holes = [], r = 0, seg = 4, wear = 1, crease = 0.72 } = {}) {
  const S = new Soup(), loops = [roundPoly(prof, r, seg), ...holes.map((h) => roundPoly(h, r, seg))].map((P, i) => (area(P) > 0) === (i === 0) ? P : P.reverse());
  const h = w / 2, V = (q, X) => [x + X, q[1], q[0]], ins = [];
  // with (z, y) counter-clockwise the outside is to the right of travel
  loops.forEach((P) => {
    const n = P.length, en = P.map((p, i) => { const q = P[(i + 1) % n], dz = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dz, dy); return [dy / l, -dz / l]; }), I = [];
    const vn = P.map((p, i) => { const a = en[(i + n - 1) % n], c = en[i], d = a[0] * c[0] + a[1] * c[1], m = [a[0] + c[0], a[1] + c[1]], l = Math.hypot(m[0], m[1]) || 1; m[0] /= l; m[1] /= l; const k = Math.min(2.2, 1 / Math.max(0.3, m[0] * c[0] + m[1] * c[1])); I.push([p[0] - m[0] * b * k, p[1] - m[1] * b * k]); return d > crease ? [m, m] : [a, c]; });
    ins.push(I);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, n0 = vn[i][1], n1 = vn[j][0], N0 = [0, n0[1], n0[0]], N1 = [0, n1[1], n1[0]], hb = h - b;
      S.quad(V(P[i], -hb), V(P[i], hb), V(P[j], hb), V(P[j], -hb), N0, N0, N1, N1, col);
      if (b > 0) for (const s of [1, -1]) { const X = [s, 0, 0], q = [V(P[i], s * hb), V(P[j], s * hb), V(I[j], s * h), V(I[i], s * h)]; if (s < 0) S.quad(q[0], q[1], q[2], q[3], N0, N1, X, X, col, wear); else S.quad(q[1], q[0], q[3], q[2], N1, N0, X, X, col, wear); }
    }
  });
  const pts = ins.flat(), tri = THREE.ShapeUtils.triangulateShape(ins[0].map((p) => new THREE.Vector2(p[0], p[1])), ins.slice(1).map((I) => I.map((p) => new THREE.Vector2(p[0], p[1]))));
  for (const [i, j, k] of tri) { const a = pts[i], c = pts[j], d = pts[k], ccw = (c[0] - a[0]) * (d[1] - a[1]) - (c[1] - a[1]) * (d[0] - a[0]) > 0; for (const s of [1, -1]) { const N = [s, 0, 0], q = (s > 0) !== ccw ? [a, c, d] : [a, d, c]; S.tri(V(q[0], s * h), V(q[1], s * h), V(q[2], s * h), N, N, N, col); } }
  return S;
}
// box centred at c = [x, y, z], size [w, h, l]
export const box = (col, w, h, l, c = [0, 0, 0], o = {}) => extrude(col, [[c[2] - l / 2, c[1] - h / 2], [c[2] + l / 2, c[1] - h / 2], [c[2] + l / 2, c[1] + h / 2], [c[2] - l / 2, c[1] + h / 2]], w, { x: c[0], ...o });

// profile [[z, r]...] revolved around the z axis through (x0, y0); sharp corners get a worn chamfer. sx, sy squash
export function lathe(col, prof, seg = 16, { x = 0, y = 0, b = 0.0006, wear = 1, sx = 1, sy = 1, from = 0, to = TAU, phase = 0 } = {}) {
  const S = new Soup(), P = [];
  prof = prof.filter((p, i) => !i || Math.hypot(p[0] - prof[i - 1][0], p[1] - prof[i - 1][1]) > 1e-7);
  prof.forEach((p, i) => { // chamfer
    const a = prof[i - 1], c = prof[i + 1]; if (!a || !c || !b || p[1] < 1e-6) { P.push([p[0], p[1], 0]); return; }
    const u = [a[0] - p[0], a[1] - p[1]], v = [c[0] - p[0], c[1] - p[1]], lu = Math.hypot(...u), lv = Math.hypot(...v), cs = -(u[0] * v[0] + u[1] * v[1]) / (lu * lv);
    if (cs > 0.75) { P.push([p[0], p[1], 0]); return; }
    const k = Math.min(b, lu * 0.4, lv * 0.4); P.push([p[0] + u[0] / lu * k, p[1] + u[1] / lu * k, 1]); P.push([p[0] + v[0] / lv * k, p[1] + v[1] / lv * k, 2]);
  });
  const segN = []; for (let i = 0; i + 1 < P.length; i++) { const dz = P[i + 1][0] - P[i][0], dr = P[i + 1][1] - P[i][1], l = Math.hypot(dz, dr) || 1; segN.push([-dr / l, dz / l]); } // [nz, nr] for increasing z
  const at = (i, side) => { const a = segN[i - 1], c = segN[i]; if (!a) return c; if (!c) return a; const ca = P[i][2]; if (ca === 1) return a; if (ca === 2) return c; const d = a[0] * c[0] + a[1] * c[1]; if (d > 0.72) { const m = [a[0] + c[0], a[1] + c[1]], l = Math.hypot(...m); return [m[0] / l, m[1] / l]; } return side ? c : a; };
  const dirS = prof[prof.length - 1][0] >= prof[0][0] ? 1 : -1;
  for (let i = 0; i + 1 < P.length; i++) {
    const A = P[i], B = P[i + 1], nA = at(i, 1), nB = at(i + 1, 0), w = A[2] === 1 && B[2] === 2 ? wear : 0;
    for (let j = 0; j < seg; j++) {
      const t0 = phase + from + (to - from) * j / seg, t1 = phase + from + (to - from) * (j + 1) / seg, v = (Q, t) => [x + Math.cos(t) * Q[1] * sx, y + Math.sin(t) * Q[1] * sy, Q[0]], n = (N, t) => norm([Math.cos(t) * N[1] * dirS / sx, Math.sin(t) * N[1] * dirS / sy, N[0] * dirS]);
      const a = v(A, t0), c = v(A, t1), d = v(B, t1), e = v(B, t0), na = n(nA, t0), nc = n(nA, t1), nd = n(nB, t1), ne = n(nB, t0);
      if (dirS > 0) { if (A[1] > 1e-7) S.tri(a, c, d, na, nc, nd, col, w); if (B[1] > 1e-7) S.tri(a, d, e, na, nd, ne, col, w); } else { if (A[1] > 1e-7) S.tri(a, d, c, na, nd, nc, col, w); if (B[1] > 1e-7) S.tri(a, e, d, na, ne, nd, col, w); }
    }
  }
  return S;
}
export const cyl = (col, r, z0, z1, seg = 14, o = {}) => lathe(col, [[z0, 0], [z0, r], [z1, r], [z1, 0]], seg, o);
export const tube = (col, r, ri, z0, z1, seg = 14, o = {}) => lathe(col, [[z0 + 0.012, 0], [z0 + 0.012, ri], [z0, ri], [z0, r], [z1, r], [z1, 0]], seg, o); // open towards -z (a barrel)
export const mat4 = ({ pos = [0, 0, 0], rot = [0, 0, 0], scale = 1 } = {}) => new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), Array.isArray(scale) ? new THREE.Vector3(...scale) : new THREE.Vector3(scale, scale, scale));
export const place = (s, pos, rot, scale) => s.xf(mat4({ pos, rot, scale }));

// section (closed loop of [a, b]) swept along a 3D path; up = reference for the b axis
export function sweep(col, path, sec, { up = [1, 0, 0], closed = false, caps = true, scale = () => 1, smooth = true } = {}) {
  const S = new Soup(), n = path.length, m = sec.length, R = [];
  if (typeof sec === 'number') throw new Error('sweep needs a section');
  for (let i = 0; i < n; i++) {
    const a = path[closed ? (i + n - 1) % n : Math.max(0, i - 1)], b = path[closed ? (i + 1) % n : Math.min(n - 1, i + 1)], t = norm(sub(b, a)), s = norm(cross(up, t)), u = cross(t, s), k = scale(i / (n - 1));
    R.push({ o: path[i], t, s, u, v: sec.map((q) => [0, 1, 2].map((d) => path[i][d] + (s[d] * q[0] + u[d] * q[1]) * k)) });
  }
  const sn = sec.map((q, i) => { const a = sec[(i + m - 1) % m], b = sec[(i + 1) % m]; if (!smooth) { const c = [b[1] - q[1], -(b[0] - q[0])]; return c; } return [b[1] - a[1], -(b[0] - a[0])]; });
  const N = (r, i) => norm([0, 1, 2].map((d) => r.s[d] * sn[i][0] + r.u[d] * sn[i][1])), flip = area(sec) < 0;
  for (let i = 0; i < (closed ? n : n - 1); i++) { const A = R[i], B = R[(i + 1) % n]; for (let j = 0; j < m; j++) { const k = (j + 1) % m, g = (r, q) => { const o = N(r, q); return flip ? [-o[0], -o[1], -o[2]] : o; }, nj = (r) => g(r, j), nk = (r) => g(r, smooth ? k : j); if (flip) S.quad(A.v[k], A.v[j], B.v[j], B.v[k], nk(A), nj(A), nj(B), nk(B), col); else S.quad(A.v[j], A.v[k], B.v[k], B.v[j], nj(A), nk(A), nk(B), nj(B), col); } }
  if (caps && !closed) for (const [r, s] of [[R[0], -1], [R[n - 1], 1]]) { const nn = r.t.map((x) => x * s); for (let j = 0; j < m; j++) { const k = (j + 1) % m; if ((s > 0) !== flip) S.tri(r.o, r.v[j], r.v[k], nn, nn, nn, col); else S.tri(r.o, r.v[k], r.v[j], nn, nn, nn, col); } }
  return S;
}
export const circle = (r, n = 8, ry = r) => Array.from({ length: n }, (_, i) => [Math.cos(i / n * TAU) * r, Math.sin(i / n * TAU) * ry]);
export function spline(pts, n, closed = false) { return new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)), closed, 'centripetal').getPoints(n).slice(0, closed ? n : n + 1).map((v) => [v.x, v.y, v.z]); }

// ---- signed distance surfaces --------------------------------------------------------------------------------------
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
export const smax = (a, b, k) => -smin(-a, -b, k);
// tapered capsule a..b, radii ra, rb (cheap approximation: linear radius along the axis)
export function cone(p, a, b, ra, rb) { const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], u = p[0] - a[0], v = p[1] - a[1], w = p[2] - a[2], t = Math.max(0, Math.min(1, (u * x + v * y + w * z) / (x * x + y * y + z * z))); return len3(u - x * t, v - y * t, w - z * t) - (ra + (rb - ra) * t); }
export const ellip = (p, c, r) => { const x = (p[0] - c[0]) / r[0], y = (p[1] - c[1]) / r[1], z = (p[2] - c[2]) / r[2], k = len3(x, y, z), g = len3(x / r[0], y / r[1], z / r[2]); return g > 1e-9 ? k * (k - 1) / g : -Math.min(...r); };
export const rbox = (p, c, h, r) => { const x = Math.abs(p[0] - c[0]) - h[0] + r, y = Math.abs(p[1] - c[1]) - h[1] + r, z = Math.abs(p[2] - c[2]) - h[2] + r; return len3(Math.max(x, 0), Math.max(y, 0), Math.max(z, 0)) + Math.min(Math.max(x, y, z), 0) - r; };
// surface nets over [min, max] with cell size h; returns indexed { pos, nor, idx } with vertices pulled onto the surface
export function polygonize(f, min, max, h) {
  const N = [0, 1, 2].map((i) => Math.ceil((max[i] - min[i]) / h) + 1), [X, Y, Z] = N, D = new Float32Array(X * Y * Z).fill(NaN), at = (x, y, z) => x + X * (y + Y * z), P = [0, 0, 0];
  // coarse pass first: skip blocks that are far from the surface
  const B = 4, val = (x, y, z) => { P[0] = min[0] + x * h; P[1] = min[1] + y * h; P[2] = min[2] + z * h; return f(P); };
  for (let z = 0; z < Z; z += B) for (let y = 0; y < Y; y += B) for (let x = 0; x < X; x += B) {
    const c = val(x + B / 2 - 0.5, y + B / 2 - 0.5, z + B / 2 - 0.5), far = Math.abs(c) > h * B * 1.35;
    for (let k = z; k < Math.min(Z, z + B); k++) for (let j = y; j < Math.min(Y, y + B); j++) for (let i = x; i < Math.min(X, x + B); i++) D[at(i, j, k)] = far ? c : val(i, j, k);
  }
  const id = new Int32Array(X * Y * Z).fill(-1), pos = [], idx = [];
  for (let z = 0; z < Z - 1; z++) for (let y = 0; y < Y - 1; y++) for (let x = 0; x < X - 1; x++) {
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (let e = 0; e < 12; e++) { const [a, b] = EDGES[e], p = D[at(x + a[0], y + a[1], z + a[2])], q = D[at(x + b[0], y + b[1], z + b[2])]; if ((p < 0) === (q < 0)) continue; const t = p / (p - q); sx += a[0] + (b[0] - a[0]) * t; sy += a[1] + (b[1] - a[1]) * t; sz += a[2] + (b[2] - a[2]) * t; n++; }
    if (n) { id[at(x, y, z)] = pos.length / 3; pos.push(min[0] + (x + sx / n) * h, min[1] + (y + sy / n) * h, min[2] + (z + sz / n) * h); }
  }
  for (let z = 1; z < Z - 1; z++) for (let y = 1; y < Y - 1; y++) for (let x = 1; x < X - 1; x++) {
    const s = D[at(x, y, z)] < 0;
    const Q = (a, b, c, d) => { if (s) idx.push(a, b, c, a, c, d); else idx.push(a, c, b, a, d, c); };
    if (s !== D[at(x + 1, y, z)] < 0) Q(id[at(x, y - 1, z - 1)], id[at(x, y, z - 1)], id[at(x, y, z)], id[at(x, y - 1, z)]);
    if (s !== D[at(x, y + 1, z)] < 0) Q(id[at(x - 1, y, z - 1)], id[at(x - 1, y, z)], id[at(x, y, z)], id[at(x, y, z - 1)]);
    if (s !== D[at(x, y, z + 1)] < 0) Q(id[at(x - 1, y - 1, z)], id[at(x, y - 1, z)], id[at(x, y, z)], id[at(x - 1, y, z)]);
  }
  const nor = new Float32Array(pos.length), e = h * 0.35, g = [0, 0, 0];
  for (let i = 0; i < pos.length; i += 3) for (let it = 0; it < 3; it++) {
    const p = [pos[i], pos[i + 1], pos[i + 2]]; for (let k = 0; k < 3; k++) { p[k] += e; const a = f(p); p[k] -= 2 * e; g[k] = (a - f(p)) / (2 * e); p[k] += e; }
    const l = len3(g[0], g[1], g[2]) || 1; if (it < 2) { const d = Math.max(-h * 0.6, Math.min(h * 0.6, f(p) / l)); for (let k = 0; k < 3; k++) pos[i + k] -= g[k] / l * d; } else for (let k = 0; k < 3; k++) nor[i + k] = g[k] / l;
  }
  return { pos, nor, idx };
}
const EDGES = []; for (let a = 0; a < 8; a++) for (const b of [1, 2, 4]) if (!(a & b)) EDGES.push([[a & 1, (a >> 1) & 1, a >> 2], [(a | b) & 1, ((a | b) >> 1) & 1, (a | b) >> 2]]);
// indexed surface -> soup; colour from col(p, n) or a constant
export function meshSoup({ pos, nor, idx }, col) {
  const S = new Soup(), v = (i) => [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]], m = (i) => [nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]], fn = typeof col === 'function';
  for (const i of idx) { const p = v(i), n = m(i), c = fn ? col(p, n) : col; S.p.push(...p); S.n.push(...n); S.c.push(c[0], c[1], c[2]); }
  return S;
}

// ---- baked ambient occlusion: surface voxels + a few short rays per vertex -------------------------------------------
const DIRS = (() => { const o = []; for (let i = 0; i < 26; i++) { const y = 1 - (i + 0.5) / 13, r = Math.sqrt(1 - y * y), a = i * 2.39996; o.push([Math.cos(a) * r, y, Math.sin(a) * r]); } return o; })();
export function bakeAO(soups, cell = 0.005, reach = 0.05, strength = 0.75) {
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const s of soups) for (let i = 0; i < s.p.length; i++) { const k = i % 3; lo[k] = Math.min(lo[k], s.p[i]); hi[k] = Math.max(hi[k], s.p[i]); }
  lo = lo.map((v) => v - cell * 2); const N = hi.map((v, i) => Math.ceil((v - lo[i]) / cell) + 3), G = new Uint8Array(N[0] * N[1] * N[2]), ix = (x, y, z) => Math.floor((x - lo[0]) / cell) + N[0] * (Math.floor((y - lo[1]) / cell) + N[1] * Math.floor((z - lo[2]) / cell));
  for (const s of soups) for (let i = 0; i < s.p.length; i += 9) {
    const P = s.p, e = Math.max(Math.hypot(P[i + 3] - P[i], P[i + 4] - P[i + 1], P[i + 5] - P[i + 2]), Math.hypot(P[i + 6] - P[i], P[i + 7] - P[i + 1], P[i + 8] - P[i + 2]), Math.hypot(P[i + 6] - P[i + 3], P[i + 7] - P[i + 4], P[i + 8] - P[i + 5])), n = Math.min(200, Math.ceil(e / cell * 1.3));
    for (let a = 0; a <= n; a++) for (let b = 0; b <= n - a; b++) { const u = n ? a / n : 0, v = n ? b / n : 0, w = 1 - u - v; G[ix(P[i] * w + P[i + 3] * u + P[i + 6] * v, P[i + 1] * w + P[i + 4] * u + P[i + 7] * v, P[i + 2] * w + P[i + 5] * u + P[i + 8] * v)] = 1; }
  }
  const memo = new Map(), steps = Math.round(reach / cell);
  for (const s of soups) for (let i = 0; i < s.p.length; i += 3) {
    const n = [s.n[i], s.n[i + 1], s.n[i + 2]], key = `${Math.round(s.p[i] * 2000)},${Math.round(s.p[i + 1] * 2000)},${Math.round(s.p[i + 2] * 2000)},${Math.round(n[0] * 3)},${Math.round(n[1] * 3)},${Math.round(n[2] * 3)}`; let k = memo.get(key);
    if (k === undefined) {
      const o = [0, 1, 2].map((d) => s.p[i + d] + n[d] * cell * 1.9); let occ = 0, sum = 0;
      for (const d of DIRS) { const c = d[0] * n[0] + d[1] * n[1] + d[2] * n[2]; if (c < 0.15) continue; sum += c; for (let t = 1; t <= steps; t++) { const x = o[0] + d[0] * t * cell, y = o[1] + d[1] * t * cell, z = o[2] + d[2] * t * cell; if (x < lo[0] || y < lo[1] || z < lo[2] || x >= lo[0] + N[0] * cell || y >= lo[1] + N[1] * cell || z >= lo[2] + N[2] * cell) break; if (G[ix(x, y, z)]) { occ += c * (1 - (t - 1) / steps); break; } } }
      k = 1 - strength * occ / (sum || 1); memo.set(key, k);
    }
    for (let d = 0; d < 3; d++) s.c[i + d] *= k;
  }
}

// ---- to BufferGeometry ---------------------------------------------------------------------------------------------
// box-projected uv: 1 uv = `scale` metres
export function toGeometry(S, scale = 0.1) {
  const n = S.p.length / 3, uv = new Float32Array(n * 2), P = S.p, N = S.n;
  for (let t = 0; t < n; t += 3) {
    const i = t * 3, a = Math.abs(N[i] + N[i + 3] + N[i + 6]), b = Math.abs(N[i + 1] + N[i + 4] + N[i + 7]), c = Math.abs(N[i + 2] + N[i + 5] + N[i + 8]);
    for (let k = 0; k < 3; k++) { const j = i + k * 3, x = P[j], y = P[j + 1], z = P[j + 2]; const u = a >= b && a >= c ? [z, y] : b >= c ? [z, x] : [x, y]; uv[(t + k) * 2] = u[0] / scale; uv[(t + k) * 2 + 1] = u[1] / scale; }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(S.c), 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
