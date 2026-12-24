// The gloved hand: an anatomical skeleton, a smooth skin polygonised from signed distances, skin weights, a glove
// texture, and a grasp solver that closes the fingers onto simple proxy shapes. Owner: models.
// Right-hand frame, metres: wrist at the origin, fingers towards -Z, back of the hand +Y, thumb on the -X side.
// The left hand is the mirror image across X.
import * as THREE from 'three';
import { smin, cone, ellip, rbox, polygonize, Soup, extrude, lathe, norm, sub, cross, noise3, fbm, meshSoup } from './geo.js';
import { bake, tnoise, tfbm, materials } from './materials.js';

const V3 = THREE.Vector3, Q4 = THREE.Quaternion, X = new V3(1, 0, 0), Y = new V3(0, 1, 0), Z = new V3(0, 0, 1);
// index, middle, ring, little: knuckle position, bind spread, segment lengths, radii at knuckle / middle joint / end joint / tip
export const FINGERS = [
  { b: [-0.0285, 0.0035, -0.0905], a: 0.17, l: [0.0445, 0.0265, 0.0225], r: [0.0101, 0.0092, 0.0084, 0.0073] },
  { b: [-0.0085, 0.0062, -0.0955], a: 0.045, l: [0.0485, 0.0305, 0.0235], r: [0.0103, 0.0095, 0.0086, 0.0075] },
  { b: [0.0118, 0.0045, -0.0905], a: -0.085, l: [0.0455, 0.0285, 0.0235], r: [0.0099, 0.0090, 0.0082, 0.0072] },
  { b: [0.0305, 0.0, -0.0805], a: -0.24, l: [0.036, 0.0215, 0.021], r: [0.0092, 0.0081, 0.0074, 0.0065] },
];
export const THUMB = { b: [-0.0215, -0.0085, -0.021], dir: norm([-0.66, -0.26, -0.7]), pad: norm([0.55, -0.83, -0.1]), l: [0.0465, 0.0345, 0.0285], r: [0.0128, 0.0106, 0.0099, 0.0077] };
const thumbQ = (() => { const z = new V3(...THUMB.dir).negate(), y = new V3(...THUMB.pad).negate(); y.addScaledVector(z, -y.dot(z)).normalize(); const x = new V3().crossVectors(y, z); return new Q4().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)); })();
// bone order: 0 forearm, 1 half wrist, 2 hand, then per digit [half, segment] x 3
export const BONES = 3 + 5 * 6;
export const OPEN = { f: [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], t: [0, 0, 0, 0, 0] };
export const RELAX = { f: [[0.38, 0.5, 0.25, -0.05], [0.46, 0.56, 0.3, 0], [0.52, 0.62, 0.32, 0.04], [0.56, 0.66, 0.34, 0.1]], t: [0.12, 0.1, 0, 0.22, 0.3] };
export const lerpPose = (a, b, k) => ({ f: a.f.map((q, i) => q.map((v, j) => v + (b.f[i][j] - v) * k)), t: a.t.map((v, j) => v + (b.t[j] - v) * k) });

// forward kinematics in the right-hand frame. pose.f[i] = [knuckle curl, middle curl, end curl, spread], pose.t = [flex, abduct, twist, middle curl, end curl]
// out: BONES entries { p: Vector3, q: Quaternion }; digits' tips in out.tips
export function fk(pose, out = Array.from({ length: BONES }, () => ({ p: new V3(), q: new Q4() }))) {
  out.tips ||= Array.from({ length: 5 }, () => new V3()); const h = FKQ;
  for (let d = 0; d < 5; d++) {
    const th = d === 4, F = th ? THUMB : FINGERS[d], P = th ? pose.t : pose.f[d], curl = th ? [P[0], P[3], P[4]] : P; let i = 3 + d * 6;
    h.pos.set(...F.b); h.base.identity(); h.half.identity();
    if (th) { h.e.set(-P[0], P[1], P[2], 'YXZ'); h.base.copy(thumbQ); h.a.setFromEuler(h.e); h.half.copy(h.base).slerp(h.a.premultiply(h.base), 0.5); h.q.copy(h.a); } else { h.base.setFromAxisAngle(Y, F.a - P[3]); h.half.copy(h.base).multiply(h.a.setFromAxisAngle(X, -curl[0] / 2)); h.q.copy(h.base).multiply(h.a.setFromAxisAngle(X, -curl[0])); if (P[3]) { h.a.setFromAxisAngle(Y, F.a - P[3] / 2).multiply(h.b.setFromAxisAngle(X, -curl[0] / 2)); h.half.copy(h.a); } }
    for (let s = 0; s < 3; s++) {
      if (s) { h.half.copy(h.q).multiply(h.a.setFromAxisAngle(X, -curl[s] / 2)); h.q.multiply(h.a.setFromAxisAngle(X, -curl[s])); }
      out[i].p.copy(h.pos); out[i].q.copy(h.half); out[i + 1].p.copy(h.pos); out[i + 1].q.copy(h.q); i += 2;
      h.pos.add(h.v.set(0, 0, -F.l[s]).applyQuaternion(h.q));
    }
    out.tips[d].copy(h.pos);
  }
  return out;
}
const FKQ = { pos: new V3(), base: new Q4(), half: new Q4(), q: new Q4(), a: new Q4(), b: new Q4(), v: new V3(), e: new THREE.Euler() };

// ---- skin -----------------------------------------------------------------------------------------------------------
const bind = fk(OPEN), pt = (v) => [v.x, v.y, v.z], CH = [0, 1, 2, 3, 4].map((d) => [bind[3 + d * 6].p, bind[5 + d * 6].p, bind[7 + d * 6].p, bind.tips[d]].map(pt)), RR = [...FINGERS, THUMB].map((f) => f.r);
const M0 = [[-0.013, 0.001, -0.012], [-0.004, 0.003, -0.01], [0.006, 0.002, -0.01], [0.015, -0.001, -0.012]];
function digit(p, d) { const C = CH[d], r = RR[d], e = d === 4 ? 0 : 1; let v = cone(p, C[0], C[1], r[0], r[1]); v = smin(v, cone(p, C[1], C[2], r[1] + 0.0002 * e, r[2]), 0.004); return smin(v, cone(p, C[2], C[3].map((q, i) => q + (C[2][i] - q) * 0.3), r[2], r[3]), 0.004); }
function palm(p) {
  let v = 1; for (let i = 0; i < 4; i++) v = smin(v, cone(p, M0[i], FINGERS[i].b, 0.0135, FINGERS[i].r[0] + 0.0006), 0.012);
  v = smin(v, ellip(p, [0.0225, -0.0105, -0.043], [0.015, 0.0125, 0.036]), 0.014); // little-finger side pad
  v = smin(v, ellip(p, [0.001, -0.0085, -0.078], [0.034, 0.0098, 0.015]), 0.01); // pad below the fingers
  v = smin(v, cone(p, [-0.0165, -0.0085, -0.018], CH[4][1], 0.0142, 0.0108), 0.013); // thumb muscle
  v = smin(v, cone(p, [-0.03, -0.005, -0.05], [-0.024, -0.001, -0.074], 0.0085, 0.009), 0.016); // web between thumb and index
  // wrist and cuff: flattened
  const w = cone([p[0], p[1] * 1.34, p[2]], [0, 0, 0.062], [0, 0, -0.006], 0.03, 0.0265) * 0.86; v = smin(v, w, 0.018);
  return v + 0.0014;
}
export function skinSdf(p) {
  const P = palm(p); let v = 1;
  for (let d = 0; d < 4; d++) v = smin(v, smin(P, digit(p, d), 0.0075), 0.0016);
  v = smin(v, smin(P, digit(p, 4), 0.011), 0.002);
  // strap around the wrist, fabric folds on the cuff
  const z = p[2]; if (z > -0.002) { v -= 0.0014 * bump(z, 0.012, 0.036, 0.004); v += 0.0012 * (fbm(p[0] * 60, p[1] * 60, z * 130) - 0.5) * bump(z, 0.036, 0.07, 0.008); }
  return v;
}
const bump = (x, a, b, s) => { const f = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }; return f((x - a) / s + 0.5) * (1 - f((x - b) / s + 0.5)); };
const segD = (p, a, b) => { const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[1] - a[1]) * y + (p[2] - a[2]) * z) / (x * x + y * y + z * z))); const X = p[0] - a[0] - x * t, Y = p[1] - a[1] - y * t, Z = p[2] - a[2] - z * t; return Math.sqrt(X * X + Y * Y + Z * Z); };
const ss = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
// smooth weights: how much of each digit, then where along the digit
function weights(p) {
  const w = new Float32Array(BONES), D = CH.map((C, d) => Math.min(segD(p, C[0], C[1]), segD(p, C[1], C[2]), segD(p, C[2], C[3])) - RR[d][1]);
  const pa = Math.min(...M0.map((m, i) => segD(p, m, FINGERS[i].b) - 0.011), segD(p, [0.021, -0.008, -0.02], [0.024, -0.008, -0.06]) - 0.012);
  let sum = 0; const share = D.map((v, d) => { const F = CH[d], u = norm(sub(F[1], F[0])), s = sub(p, F[0]), ax = s[0] * u[0] + s[1] * u[1] + s[2] * u[2]; const k = d === 4 ? ss((ax + 0.012) / 0.03) * Math.exp(-Math.max(0, v - Math.min(pa, D[0])) / 0.0045) : ss((ax + 0.013) / 0.026) * Math.exp(-Math.max(0, v - Math.min(...D)) / 0.0016); sum += k; return k; });
  const rest = Math.max(0, 1 - sum), tot = sum + rest;
  for (let d = 0; d < 5; d++) {
    const k = share[d] / tot; if (k < 1e-4) continue; const C = CH[d], b = 3 + d * 6; let left = 1;
    for (let j = 2; j >= 0; j--) { const u = norm(sub(C[j + 1], C[j])), v = sub(p, C[j]), s = v[0] * u[0] + v[1] * u[1] + v[2] * u[2], R = RR[d][j] * (d === 4 && j === 0 ? 1.3 : 0.95), past = ss((s + R * 0.15) / R), start = ss((s + R) / (R * 0.95)); const seg = left * past, half = left * (start - past > 0 ? start - past : 0); w[b + j * 2 + 1] += k * seg; w[b + j * 2] += k * half; left = Math.max(0, left - seg - half); }
    w[2] += k * left;
  }
  const hand = w[2] + rest / tot, z = p[2], f = ss((z - 0.004) / 0.026), h = ss((z + 0.024) / 0.026) - f; w[2] = hand * (1 - f - h); w[1] = hand * h; w[0] = hand * f;
  return w;
}
// ---- glove texture: planar atlas, left half = back, right half = palm. x -0.085..0.05, z -0.205..0.07 --------------------
const AX = [-0.088, 0.052], AZ = [-0.21, 0.07];
export const handUv = (x, z, back) => [(back ? 0 : 0.5) + 0.5 * Math.max(0.004, Math.min(0.996, (x - AX[0]) / (AX[1] - AX[0]))), (z - AZ[0]) / (AZ[1] - AZ[0])];
const line = (d, w) => Math.max(0, 1 - Math.abs(d) / w);
const SEG2 = CH.flatMap((C, d) => [0, 1, 2].map((j) => { const ax = C[j + 1][0] - C[j][0], az = C[j + 1][2] - C[j][2]; return { d, j, x: C[j][0], z: C[j][2], ax, az, l: Math.hypot(ax, az), l2: ax * ax + az * az, r: RR[d][1] }; }));
let TEX = null;
export function gloveMaterial(tint) {
  TEX ||= bake(1024, 640, (u, v) => {
    const back = u < 0.5, x = AX[0] + (back ? u * 2 : u * 2 - 1) * (AX[1] - AX[0]), z = AZ[0] + v * (AZ[1] - AZ[0]);
    // nearest digit and where along / across it
    let bd = 1, bi = 0, t = 0, side = 0, seg = 0; if (z < 0) for (const G of SEG2) { const X = x - G.x, W = z - G.z, q = (X * G.ax + W * G.az) / G.l2, k = q < 0 ? 0 : q > 1 ? 1 : q, ex = X - G.ax * k, ez = W - G.az * k, D = Math.sqrt(ex * ex + ez * ez) / G.r; if (D < bd * 0.9999) { bd = D; bi = G.d; t = q; seg = G.j; side = (X * G.az - W * G.ax) / G.l / G.r; } }
    const onF = bd < 1.0, weave = (Math.sin(x * 5200) * Math.sin(z * 5200)) * 0.5 + 0.5, grain = tnoise(u, v, 260, 200, 5) * 0.6 + tnoise(u, v, 110, 90, 6) * 0.4, blot = tfbm(u, v, 7, 7, 2, 2); let h = 0, r = 0.88, a = 1, stitch = 0;
    const SET = (c, hh, rr) => { a = c; h = hh; r = rr; };
    if (back) { // stretch fabric back with panel seams
      SET(0.62 * ((0.8 + 0.22 * weave)), weave * 0.35, 0.93);
      if (onF && bi < 4 && Math.abs(side) > 0.74) SET(0.38 * ((0.8 + 0.34 * grain)), grain * 0.6 + 0.3, 0.8);
      if (onF) { if (bi < 4) stitch = Math.max(stitch, line(Math.abs(side) - 0.62, 0.07)); if (bi < 4) { // crease lines over the joints
        const e = Math.min(Math.abs(t) * (seg ? 1 : 9), Math.abs(1 - t) * (seg < 2 ? 1 : 9)); h -= 0.7 * Math.max(0, Math.cos(e * 70)) * Math.max(0, 1 - e * 6.5); } if (seg === 2 && t > 0.35) SET(0.6 * ((0.8 + 0.3 * grain)), 0.8 + grain * 0.5, 0.75); if (seg === 2) stitch = Math.max(stitch, line(t - 0.33, 0.03)); }
      const yk = z + 0.046 + 0.9 * (x + 0.01) ** 2 * 10; if (z > -0.09 && x > -0.045) stitch = Math.max(stitch, line(yk, 0.0009)); if (!onF && Math.abs(x - 0.002) < 0.0195 && z > -0.072 && z < -0.05) { SET(0.42, 0.9 + 0.35 * Math.max(0, Math.sin(z * 2200)), 0.7); }
      if (z > 0.012 && z < 0.036) SET(0.3 * ((0.85 + 0.3 * grain)), 0.8 + 0.25 * Math.sin(x * 4200) * Math.sin(z * 4200), 0.8); if (z > 0.0) stitch = Math.max(stitch, line(z - 0.0145, 0.0008), line(z - 0.0335, 0.0008)); if (z > 0.014 && z < 0.034 && x > 0.006 && x < 0.0095) { h -= 1; a = a * (0.5); }
    } else { // suede palm with reinforcement patches and creases
      SET(0.6 * ((0.74 + 0.42 * grain + 0.2 * (blot - 0.5))), grain * 0.35, 0.84);
      const px = Math.abs(x - 0.014) - 0.016, pz = Math.abs(z + 0.042) - 0.026, pd = Math.hypot(Math.max(px, 0), Math.max(pz, 0)) + Math.min(Math.max(px, pz), 0) - 0.006; if (pd < 0 && !onF) { h += 0.9; a = a * (0.72); } stitch = Math.max(stitch, line(pd + 0.0022, 0.0009));
      if (onF && bi < 4) { const e = Math.min(Math.abs(t), Math.abs(1 - t)); h -= 1.4 * Math.max(0, 1 - e / 0.035); a = a * ((1 - 0.3 * Math.max(0, 1 - e / 0.05))); if (seg === 2 && t > 0.2 && Math.abs(side) < 0.6) h += 0.55 * Math.max(0, Math.sin(t * 60)); }
      if (z > 0.012 && z < 0.036) SET(0.34 * (0.8 + 0.4 * grain), 0.9, 0.8); if (z > 0) stitch = Math.max(stitch, line(z - 0.0145, 0.0008), line(z - 0.0335, 0.0008));
    }
    if (z > 0.036) SET((0.42 + 0.2 * Math.max(0, Math.sin(x * 1900))) * ((0.8 + 0.22 * weave)), 0.35 * weave + 0.9 * Math.max(0, Math.sin(z * 1500)) * 0.4, 0.95);
    if (stitch > 0) { const dash = Math.sin((x + z) * 2600) > -0.35 ? 1 : 0; h += stitch * (dash ? 0.9 : -0.8); a = a * (1 - 0.6 * stitch) + (0.75 * stitch * dash); }
    if (onF && bi === 4) { h *= 0.3; if (!back) a = 0.42 + 0.3 * (a - 0.42); stitch = Math.max(stitch, line(Math.abs(side) - 0.45, 0.06), seg ? line(t - 0.12, 0.035) : 0); }
    const dirt = 1 - 0.28 * Math.max(0, blot - 0.52) * 3; return { h, r, a: a * (dirt) };
  }, 1.5, false);
  const m = new THREE.MeshStandardMaterial({ ...TEX, vertexColors: true, color: tint, metalness: 0, roughness: 1, normalScale: new THREE.Vector2(0.55, 0.55) }); m.name = 'vm-glove'; return m;
}

// hard pads: soups bound to one bone, authored in the bind pose of the right hand
function pads() {
  const out = [], g = [0.09, 0.093, 0.098];
  // moulded shell over the knuckle row, following the arc of the knuckles
  const K = FINGERS.map((f) => f.b), sh = (x) => { let y = 0, z = 0, w = 0; K.forEach((k) => { const q = Math.exp(-(((x - k[0]) / 0.011) ** 2)); y += q * k[1]; z += q * k[2]; w += q; }); return [y / w, z / w]; };
  const S = new Soup(); S.add(extrude(g, [[-0.013, -0.036, 0.004], [-0.0135, 0.036, 0.004], [0.009, 0.034, 0.005], [0.0125, 0.012, 0.01], [0.0125, -0.012, 0.01], [0.009, -0.034, 0.005]], 0.0052, { b: 0.0015, seg: 5, wear: 0.4 }));
  // extrude gives thickness along x, plate in (z, y): turn so that thickness is y and width is x, subdividing first
  const T = subdivide(S, 0.007); T.warp(([t, w, l]) => { const [y, z] = sh(w), bumpK = K.reduce((m, k) => Math.max(m, Math.exp(-(((w - k[0]) / 0.0068) ** 2 + ((l + 0.0005) / 0.0085) ** 2))), 0); return [w, y + 0.0142 - (t < 0 ? 0.004 : 0) + t * 0.55 + (t > 0 ? 0.0036 * bumpK : 0) - 2.2 * l * l * 10 - Math.max(0, Math.abs(w) - 0.026) * 0.35, z + l + 0.002]; }).flip();
  out.push([2, T]);
  FINGERS.forEach((f, d) => { const mk = (bone, len, off, w, r) => { const s = subdivide(extrude(g.map((v) => v * 1.25), [[off, -w, 0.0025], [off, w, 0.0025], [off - len, w * 0.86, 0.0025], [off - len, -w * 0.86, 0.0025]], 0.003, { b: 0.0009, wear: 0.4 }), 0.006); s.warp(([t, a, z]) => { const ang = a / r; return [Math.sin(ang) * (r + t), Math.cos(ang) * (r + t) + 0.0006, z]; }).flip(); s.xf(new THREE.Matrix4().compose(bind[bone].p, bind[bone].q, new V3(1, 1, 1))); out.push([bone, s]); }; const b = 3 + d * 6; mk(b + 1, f.l[0] * 0.42, -f.l[0] * 0.33, 0.0062, f.r[1] + 0.0008); if (d < 3) mk(b + 3, f.l[1] * 0.4, -f.l[1] * 0.3, 0.0052, f.r[2] + 0.0009); });
  return out;
}
function subdivide(S, max) { // split long edges so that warps bend smoothly
  let o = S; for (let it = 0; it < 5; it++) { const n = new Soup(); let any = false; for (let i = 0; i < o.p.length; i += 9) { const g = (A, k) => [A[i + k * 3], A[i + k * 3 + 1], A[i + k * 3 + 2]], P = [0, 1, 2].map((k) => g(o.p, k)), N = [0, 1, 2].map((k) => g(o.n, k)), Cc = [0, 1, 2].map((k) => g(o.c, k)), L = [0, 1, 2].map((k) => Math.hypot(...sub(P[(k + 1) % 3], P[k]))), m = L.indexOf(Math.max(...L)); const put = (a) => { for (const [p, nn, c] of a) { n.p.push(...p); n.n.push(...nn); n.c.push(...c); } }; if (L[m] <= max) { put([0, 1, 2].map((k) => [P[k], N[k], Cc[k]])); continue; } any = true; const a = m, b = (m + 1) % 3, c = (m + 2) % 3, mid = (A) => A[a].map((v, k) => (v + A[b][k]) / 2), Mi = [mid(P), norm(mid(N)), mid(Cc)]; put([[P[a], N[a], Cc[a]], Mi, [P[c], N[c], Cc[c]]]); put([Mi, [P[b], N[b], Cc[b]], [P[c], N[c], Cc[c]]]); } o = n; if (!any) break; } return o;
}

// sleeve along the forearm (+Z from the wrist), with folds; bound to the forearm bone
export function sleeveSoup(len = 0.44, seg = 34, rows = 56) {
  const pos = [], nor = [], idx = [], R = (a, z) => { const t = z / len, base = 0.0345 + 0.0135 * ss(z / 0.23), f = Math.sin(z * 150 + Math.sin(a + 1) * 2.4 + 7 * noise3(Math.cos(a) * 1.3 + 5, Math.sin(a) * 1.3, z * 14)) * (0.35 + 0.9 * noise3(Math.cos(a) * 2 + 9, Math.sin(a) * 2, z * 30 + 4)), near = Math.exp(-z / 0.07); return base + (z < 0.03 ? z / 0.03 : 1) * (0.0022 + 0.0024 * near) * Math.sign(f) * Math.pow(Math.abs(f), 1.4) + 0.006 * (fbm(Math.cos(a) * 1.7, Math.sin(a) * 1.7, z * 16, 3) - 0.5) - (z < 0.012 ? 0.0045 * (1 - z / 0.012) : 0); };
  for (let j = 0; j <= rows; j++) for (let i = 0; i <= seg; i++) { const a = i / seg * Math.PI * 2, z = Math.pow(j / rows, 1.15) * len, P = (A, q) => { const r = R(A, Math.max(0, q)); return [Math.cos(A) * r, Math.sin(A) * r * 0.86, q]; }, e = 1e-3, p = P(a, z), n = norm(cross(sub(P(a + 0.02, z), P(a - 0.02, z)), sub(P(a, z + e), P(a, z - e)))); pos.push(p[0], p[1], p[2] + 0.04); nor.push(...n); }
  // turned-in hem
  for (let j = 0; j < rows; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; idx.push(a, a + 1, b + 1, a, b + 1, b); }
  const S = new Soup(); for (const i of idx) { S.p.push(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]); S.n.push(nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]); S.c.push(1, 1, 1); }
  S.add(lathe([0.35, 0.35, 0.35], [[0.043, 0.024], [0.0405, 0.0295], [0.0405, 0.032]], seg, { b: 0, sy: 0.86 })); return S;
}

// low-detail hand frozen in one pose (third person): soup in the hand's own frame, metres
export function posedHandSoup(pose, left, cell, col) {
  const J = fk(pose), C = [0, 1, 2, 3, 4].map((d) => [J[4 + d * 6].p, J[6 + d * 6].p, J[8 + d * 6].p, J.tips[d]].map(pt));
  const f = (p) => { let v = palm(p); const P = v; for (let d = 0; d < 5; d++) { const c = C[d], r = RR[d]; let q = Math.min(cone(p, c[0], c[1], r[0], r[1]), cone(p, c[1], c[2], r[1], r[2]), cone(p, c[2], c[3], r[2], r[3])); q = smin(P, q, 0.008); v = Math.min(v, q); } return v - 0.0006; };
  const S = meshSoup(polygonize(f, [-0.115, -0.125, -0.205], [0.066, 0.062, 0.062], cell), col); return left ? S.xf(new THREE.Matrix4().makeScale(-1, 1, 1)) : S;
}
let HG = null; // shared geometry data for the right hand
export function handData(cell = 0.0031) {
  if (HG) return HG; const m = polygonize(skinSdf, [-0.1, -0.064, -0.206], [0.064, 0.042, 0.064], cell), S = { p: [], n: [], c: [], uv: [], w: [], g: [] };
  const W = []; for (let i = 0; i < m.pos.length; i += 3) W.push(weights([m.pos[i], m.pos[i + 1], m.pos[i + 2]]));
  const push = (p, n, c, uv, w) => { S.p.push(p[0], p[1], p[2]); S.n.push(n[0], n[1], n[2]); S.c.push(c[0], c[1], c[2]); S.uv.push(uv[0], uv[1]); S.w.push(w); };
  for (let t = 0; t < m.idx.length; t += 3) { const I = [m.idx[t], m.idx[t + 1], m.idx[t + 2]], ny = m.nor[I[0] * 3 + 1] + m.nor[I[1] * 3 + 1] + m.nor[I[2] * 3 + 1]; for (const i of I) { const p = [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]], n = [m.nor[i * 3], m.nor[i * 3 + 1], m.nor[i * 3 + 2]], cav = Math.max(0.35, Math.min(1, 0.55 + 45 * skinSdf([p[0] + n[0] * 0.01, p[1] + n[1] * 0.01, p[2] + n[2] * 0.01]))); push(p, n, [cav, cav, cav], handUv(p[0], p[2], ny > 0), W[i]); } }
  S.g.push(S.p.length / 3);
  const add = (s, bone) => { const w = new Float32Array(BONES); w[bone] = 1; for (let i = 0; i < s.p.length; i += 3) { push(s.p.slice(i, i + 3), s.n.slice(i, i + 3), s.c.slice(i, i + 3), [(s.p[i] + s.p[i + 1]) / 0.09, s.p[i + 2] / 0.09], w); } };
  for (const [b, s] of pads()) add(s, b); S.g.push(S.p.length / 3);
  const sl = sleeveSoup(); const n0 = S.p.length / 3; add(sl, 0); for (let i = n0; i < S.p.length / 3; i++) { const a = Math.atan2(S.p[i * 3 + 1], S.p[i * 3]); S.uv[i * 2] = (a < -3.1 ? a + 2 * Math.PI : a) / (2 * Math.PI) * 5; S.uv[i * 2 + 1] = S.p[i * 3 + 2] / 0.055; } S.g.push(S.p.length / 3);
  return (HG = S);
}
// four strongest bones, then their normalised weights
export function top4(w) { const o = [0, 0, 0, 0, 0, 0, 0, 0]; let t = 0; for (let k = 0; k < 4; k++) { let b = -1, v = 0; for (let i = 0; i < w.length; i++) if (w[i] > v && (k < 1 || i !== o[0] || !o[4]) && (k < 2 || i !== o[1] || !o[5]) && (k < 3 || i !== o[2] || !o[6])) { v = w[i]; b = i; } if (b < 0) break; o[k] = b; o[4 + k] = v; t += v; } for (let k = 4; k < 8; k++) o[k] /= t || 1; return o; }
export function handGeometry(left) {
  const S = handData(), n = S.p.length / 3, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), p = new Float32Array(S.p), nn = new Float32Array(S.n), uv = new Float32Array(S.uv), c = new Float32Array(S.c);
  const memo = (S.top ||= new Map()); S.w.forEach((w, i) => { let o = memo.get(w); if (!o) memo.set(w, (o = top4(w))); for (let k = 0; k < 4; k++) { si[i * 4 + k] = o[k]; sw[i * 4 + k] = o[4 + k]; } });
  if (left) { for (let i = 0; i < n; i++) { p[i * 3] *= -1; nn[i * 3] *= -1; } for (let i = 0; i < n; i += 3) for (const [A, k] of [[p, 3], [nn, 3], [uv, 2], [c, 3], [si, 4], [sw, 4]]) for (let q = 0; q < k; q++) { const x = A[(i + 1) * k + q]; A[(i + 1) * k + q] = A[(i + 2) * k + q]; A[(i + 2) * k + q] = x; } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nn, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  g.addGroup(0, S.g[0], 0); g.addGroup(S.g[0], S.g[1] - S.g[0], 1); g.addGroup(S.g[1], S.g[2] - S.g[1], 2); return g;
}
export const LOOKS = [{ glove: '#5f6263', sleeve: rgbLin('#67707a') }, { glove: '#76674f', sleeve: rgbLin('#766647') }];
function rgbLin(h) { return new THREE.Color(h); }

// one hand: group at the wrist. set(pose, elbow) where elbow is a direction in the group's own frame
export function createHand(left, team = 0) {
  const g = new THREE.Group(), sg = left ? -1 : 1, bones = Array.from({ length: BONES }, () => new THREE.Bone()), M = materials(), pose = fk(OPEN), wr = [new V3(0, 0, 0.004)];
  bones.forEach((b, i) => { g.add(b); if (i > 2) { b.position.copy(pose[i].p); b.quaternion.copy(pose[i].q); mir(b); } else b.position.copy(wr[0]); }); g.updateMatrixWorld(true);
  function mir(b) { if (!left) return; b.position.x *= -1; b.quaternion.y *= -1; b.quaternion.z *= -1; }
  const cloth = M.cloth.clone(), look = (t) => { mesh.material[0].color.set(LOOKS[t].glove).multiplyScalar(2.2); mesh.material[2].color.copy(LOOKS[t].sleeve); };
  const mesh = new THREE.SkinnedMesh(handGeometry(left), [gloveMaterial('#fff'), M.poly, cloth]); mesh.frustumCulled = false; mesh.castShadow = mesh.receiveShadow = true; g.add(mesh); mesh.bind(new THREE.Skeleton(bones), mesh.matrixWorld); look(team);
  const q = new Q4(), v = new V3(), id = new Q4();
  return { group: g, left, mesh, setTeam: look, pose, set(p, elbow) {
    fk(p, pose); for (let i = 3; i < BONES; i++) { const b = bones[i]; b.position.copy(pose[i].p); b.quaternion.copy(pose[i].q); mir(b); }
    if (elbow) { v.copy(elbow).normalize(); q.setFromUnitVectors(Z, v); bones[0].quaternion.copy(q); bones[1].quaternion.copy(id).slerp(q, 0.5); }
  }, dispose() { mesh.geometry.dispose(); mesh.material[0].dispose(); cloth.dispose(); } , sign: sg };
}

// ---- grasp solver --------------------------------------------------------------------------------------------------
// proxies: rounded boxes in weapon space { c, h, r, q? } ; hand: { p, q } wrist transform in weapon space; left mirrors.
export function proxySdf(prox) { const P = prox.map((b) => ({ ...b, iq: b.q ? b.q.clone().invert() : null, C: new V3(...b.c) })), v = new V3(); return (x, y, z) => { let d = 1; for (const b of P) { v.set(x, y, z).sub(b.C); if (b.iq) v.applyQuaternion(b.iq); const k = rbox([v.x, v.y, v.z], [0, 0, 0], b.h, b.r); if (k < d) d = k; } return d; }; }
export function solveGrip({ p, q, left = false, prox, start = null, trigger = null, seat = null, thumb = [0.1, 0, 0], thumbMax = [0.75, 0.9], open = 0, splay = [0.09, 0.02, -0.05, -0.13], maxCurl = [1.55, 1.75, 1.1], pen = 0.001, thumbClose = true }) {
  const f = proxySdf(prox), wp = p.clone(), v = new V3(), dist = (h) => { v.copy(h); if (left) v.x *= -1; v.applyQuaternion(q).add(wp); return f(v.x, v.y, v.z); };
  if (seat) { // slide the open hand along `seat` until the palm touches
    const pts = [[0.012, -0.0225, -0.045], [0.0, -0.018, -0.075], [-0.012, -0.0175, -0.06], [0.02, -0.0225, -0.03]].map((a) => new V3(...a)); for (let i = 0; i < 160; i++) { if (Math.min(...pts.map(dist)) < 0.0004) break; wp.addScaledVector(seat, 0.0005); } }
  const pose = { f: [0, 1, 2, 3].map((i) => [open, open, open * 0.6, splay[i]]), t: [...thumb, 0.05, 0.05] }, S = fk(pose), a = new V3(), free = [0, 1, 2, 3, 4].map(() => 0), R = [...FINGERS, THUMB].map((F) => F.r); if (start) { pose.f = start.f.map((x) => x.slice()); pose.t = start.t.slice(); }
  const touch = (d) => { for (let s = 2; s >= free[d]; s--) { const A = S[4 + d * 6 + s * 2].p, B = s < 2 ? S[6 + d * 6 + s * 2].p : S.tips[d]; for (const k of s === 2 ? [0.25, 0.55, 0.72] : [0.35, 0.65, 0.95]) { a.lerpVectors(A, B, k); if (dist(a) < R[d][s] * (1 - k) + R[d][s + 1] * k - pen) return s; } } return -1; };
  for (let d = 0; d < 5; d++) { if (d === 4 && !thumbClose) continue; for (let it = 0; it < 90 && free[d] < 3; it++) { const c = d === 4 ? pose.t : pose.f[d], was = c.slice(), st = [0.028, 0.034, 0.02]; if (d === 4) { if (free[4] <= 1) c[3] = Math.min(thumbMax[0], c[3] + 0.02); c[4] = Math.min(thumbMax[1], c[4] + 0.022); } else for (let j = free[d]; j < 3; j++) c[j] = Math.min(maxCurl[j], c[j] + st[j]); fk(pose, S); const h = touch(d); if (h >= 0) { for (let j = 0; j < c.length; j++) c[j] = was[j]; fk(pose, S); free[d] = h + 1; } } }
  if (trigger) { // index pad on the trigger
    let best = 1; const c = pose.f[0], T = new V3(...trigger); for (let m = 0; m <= 1.2; m += 0.05) for (let k = 0.1; k <= 1.5; k += 0.05) for (let s = -0.25; s <= 0.3; s += 0.05) { const t = pose.f[0]; t[0] = m; t[1] = k; t[2] = k * 0.45; t[3] = s; fk(pose, S); a.lerpVectors(S[8].p, S.tips[0], 0.45); v.set(0, -0.007, 0).applyQuaternion(S[8].q); a.add(v); if (left) a.x *= -1; a.applyQuaternion(q).add(wp); const e = a.distanceTo(T) + 0.0015 * Math.abs(s); if (e < best) { best = e; pose.best = [m, k, k * 0.45, s]; } } pose.f[0] = pose.best; pose.err = best; delete pose.best; void c; fk(pose, S); }
  let worst = 0; for (let d = 0; d < 5; d++) for (let s = 0; s < 3; s++) { const A = S[4 + d * 6 + s * 2].p, B = s < 2 ? S[6 + d * 6 + s * 2].p : S.tips[d]; a.lerpVectors(A, B, 0.5); worst = Math.max(worst, R[d][s + 1] - dist(a)); }
  return { p: wp, q: q.clone(), pose: { f: pose.f, t: pose.t }, contacts: free, penetration: worst, triggerError: pose.err };
}
