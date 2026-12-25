// A small software renderer for still pictures: flat-shaded triangles, one sun with shadows, thin ink lines. Owner: ui+audio.
//
// The menu draws the chosen map with it (see diorama.js). It has no DOM and no WebGL, so it also runs in Node and can be tested there.
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const rgb = (hex) => { const n = parseInt(String(hex).replace('#', ''), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

// faces: { pts: [[x,y,z]...] convex and counter-clockwise from outside, color: [r,g,b], glow }
export function createScene() {
  const faces = [];
  const S = {
    faces,
    poly(pts, color, o) { faces.push({ pts, color, ...o }); return S; },
    box(a, b, color, o) {
      const [x0, y0, z0] = a, [x1, y1, z1] = b;
      S.poly([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], color, o); S.poly([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], color, o);
      S.poly([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], color, o); S.poly([[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], color, o);
      S.poly([[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]], color, o); return S.poly([[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], color, o);
    },
    // upright prism over a convex outline [[x,z]...]
    prism(outline, y0, y1, color, o) {
      let area = 0; outline.forEach((p, i) => { const q = outline[(i + 1) % outline.length]; area += p[0] * q[1] - q[0] * p[1]; });
      const P = area > 0 ? outline.slice().reverse() : outline; // top face counter-clockwise from above
      S.poly(P.map(([x, z]) => [x, y1, z]), color, o);
      P.forEach((p, i) => { const q = P[(i + 1) % P.length]; S.poly([[p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]]], color, o); });
      return S;
    },
  };
  return S;
}

// view: { eye, target, fov (vertical, degrees), near } -> camera space with z forward
export function camera({ eye, target, fov = 30, near = 8 }) {
  const f = unit(sub(target, eye)), r = unit(cross(f, [0, 1, 0])), u = cross(r, f);
  return { eye, f, r, u, k: 1 / Math.tan(fov * Math.PI / 360), near, to: (p) => { const d = sub(p, eye); return [dot(d, r), dot(d, u), dot(d, f)]; } };
}
function clipNear(P, near) {
  const out = [];
  for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length], ia = a[2] >= near, ib = b[2] >= near; if (ia) out.push(a); if (ia !== ib) { const k = (near - a[2]) / (b[2] - a[2]); out.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, near]); } }
  return out;
}
// Fills a convex polygon of [x, y, d]; d is linear on the screen and larger is nearer.
function fill(P, w, h, depth, id, n) {
  for (let i = 1; i + 1 < P.length; i++) {
    const a = P[0], b = P[i], c = P[i + 1], det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]); if (Math.abs(det) < 1e-9) continue;
    const y0 = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5)), y1 = Math.min(h - 1, Math.floor(Math.max(a[1], b[1], c[1]) - 0.5));
    const dx = ((b[2] - a[2]) * (c[1] - a[1]) - (c[2] - a[2]) * (b[1] - a[1])) / det, dy = ((c[2] - a[2]) * (b[0] - a[0]) - (b[2] - a[2]) * (c[0] - a[0])) / det;
    for (let y = y0; y <= y1; y++) {
      const Y = y + 0.5; let lo = 1e9, hi = -1e9;
      for (const [p, q] of [[a, b], [b, c], [c, a]]) if ((p[1] <= Y) !== (q[1] <= Y)) { const x = p[0] + (q[0] - p[0]) * (Y - p[1]) / (q[1] - p[1]); if (x < lo) lo = x; if (x > hi) hi = x; }
      const x0 = Math.max(0, Math.ceil(lo - 0.5)), x1 = Math.min(w - 1, Math.floor(hi - 0.5)); let o = y * w + x0, d = a[2] + (x0 + 0.5 - a[0]) * dx + (Y - a[1]) * dy;
      for (let x = x0; x <= x1; x++, o++, d += dx) if (d > depth[o]) { depth[o] = d; if (id) id[o] = n; }
    }
  }
}

// opt: { sun: direction towards the sun, ambient: [r,g,b], light: [r,g,b], ink, shadow: map size, fog: { color, from, to }, lineDepth }
// Returns RGBA bytes; pixels without geometry stay transparent.
export function render(scene, cam, w, h, opt = {}) {
  const sun = unit(opt.sun || [0.4, 0.8, 0.3]), amb = opt.ambient || [0.42, 0.46, 0.6], light = opt.light || [0.75, 0.68, 0.56], ink = opt.ink ?? 0.55, N = opt.shadow || 1024;
  const depth = new Float32Array(w * h), id = new Uint32Array(w * h), F = scene.faces, info = new Array(F.length + 1), s = h / 2 * cam.k;
  // sun space, fitted to the scene
  const sr = unit(cross([0, 1, 0.001], sun)), su = cross(sun, sr); let b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
  for (const f of F) for (const p of f.pts) { const q = [dot(p, sr), dot(p, su), dot(p, sun)]; for (let i = 0; i < 3; i++) { if (q[i] < b[i]) b[i] = q[i]; if (q[i] > b[i + 3]) b[i + 3] = q[i]; } }
  const kx = N / (b[3] - b[0] + 1), ky = N / (b[4] - b[1] + 1), shade = new Float32Array(N * N).fill(-1e9);
  F.forEach((f, i) => {
    const n = unit(cross(sub(f.pts[1], f.pts[0]), sub(f.pts[2], f.pts[0])));
    info[i + 1] = { n, lit: Math.max(0, dot(n, sun)), f };
    if (!f.glow) fill(f.pts.map((p) => [(dot(p, sr) - b[0]) * kx, (dot(p, su) - b[1]) * ky, dot(p, sun)]), N, N, shade);
    if (dot(n, sub(cam.eye, f.pts[0])) <= 0) return;
    const P = clipNear(f.pts.map(cam.to), cam.near); if (P.length < 3) return;
    fill(P.map((p) => [w / 2 + p[0] / p[2] * s, h / 2 - p[1] / p[2] * s, 1 / p[2]]), w, h, depth, id, i + 1);
  });
  const out = new Uint8ClampedArray(w * h * 4), fog = opt.fog, bias = opt.bias || 6;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = y * w + x, i = id[o]; if (!i) continue;
    const I = info[i], z = 1 / depth[o], cx = (x + 0.5 - w / 2) / s * z, cy = (h / 2 - y - 0.5) / s * z;
    let r, g, bl;
    if (I.f.glow) [r, g, bl] = I.f.color;
    else {
      let l = 0;
      if (I.lit > 0) {
        const X = cam.eye[0] + cam.r[0] * cx + cam.u[0] * cy + cam.f[0] * z, Y = cam.eye[1] + cam.r[1] * cx + cam.u[1] * cy + cam.f[1] * z, Z = cam.eye[2] + cam.r[2] * cx + cam.u[2] * cy + cam.f[2] * z;
        const q = [X, Y, Z], u = Math.min(N - 1, Math.max(0, (dot(q, sr) - b[0]) * kx | 0)), v = Math.min(N - 1, Math.max(0, (dot(q, su) - b[1]) * ky | 0));
        l = shade[v * N + u] > dot(q, sun) + bias ? 0 : I.lit;
      }
      const up = 0.82 + 0.18 * I.n[1], c = I.f.color; r = c[0] * (amb[0] * up + light[0] * l); g = c[1] * (amb[1] * up + light[1] * l); bl = c[2] * (amb[2] * up + light[2] * l);
    }
    // ink: where the next pixel to the right or below belongs to another plane
    if (ink) {
      let e = 0;
      for (const p of [x + 1 < w ? o + 1 : -1, y + 1 < h ? o + w : -1]) { if (p < 0 || id[p] === i) continue; const J = info[id[p]]; if (!J) { e = 1; break; } const dz = Math.abs(1 / depth[p] - z); if (dot(J.n, I.n) < 0.95 || dz > z * 0.004 + 3) e = Math.max(e, J.f.group && J.f.group === I.f.group ? 0.45 : 1); }
      if (e) { const k = 1 - ink * e; r *= k; g *= k; bl *= k; }
    }
    if (fog) { const k = Math.min(1, Math.max(0, (z - fog.from) / (fog.to - fog.from))); r += (fog.color[0] - r) * k; g += (fog.color[1] - g) * k; bl += (fog.color[2] - bl) * k; }
    out[o * 4] = r * 255; out[o * 4 + 1] = g * 255; out[o * 4 + 2] = bl * 255; out[o * 4 + 3] = 255;
  }
  return out;
}
