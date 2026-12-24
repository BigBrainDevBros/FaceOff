// All effect textures, painted in code. Built once per page and shared. Owner: gunplay.
import * as THREE from 'three';

function rand(seed) { let s = seed >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let z = Math.imul(s ^ (s >>> 15), s | 1); z ^= z + Math.imul(z ^ (z >>> 7), z | 61); return ((z ^ (z >>> 14)) >>> 0) / 4294967296; }; }
const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
/** Tileable value noise with several octaves; returns f(x, y) in 0..1 for x, y in 0..1. */
function noise(seed, base = 4, octaves = 5) {
  const layers = []; for (let o = 0; o < octaves; o++) { const n = base << o, r = rand(seed + o * 97), g = new Float32Array(n * n); for (let i = 0; i < g.length; i++) g[i] = r(); layers.push([n, g]); }
  return (x, y) => {
    let v = 0, a = 0.5, sum = 0;
    for (const [n, g] of layers) { const X = x * n, Y = y * n, i = Math.floor(X), j = Math.floor(Y), u = X - i, w = Y - j, p = u * u * (3 - 2 * u), q = w * w * (3 - 2 * w), m = (k) => ((k % n) + n) % n, i0 = m(i), i1 = m(i + 1), j0 = m(j) * n, j1 = m(j + 1) * n; v += a * ((g[i0 + j0] * (1 - p) + g[i1 + j0] * p) * (1 - q) + (g[i0 + j1] * (1 - p) + g[i1 + j1] * p) * q); sum += a; a *= 0.5; }
    return v / sum;
  };
}

function sheet(cols, size) {
  const c = document.createElement('canvas'); c.width = c.height = cols * size; const g = c.getContext('2d');
  return {
    canvas: c, g, size,
    /** per-pixel painter: f(x, y, r, angle) with x, y in -1..1 -> [r, g, b, a] in 0..1 */
    pixels(cell, f) { const im = g.createImageData(size, size), d = im.data; for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) { const x = (i + 0.5) / size * 2 - 1, y = 1 - (j + 0.5) / size * 2, v = f(x, y, Math.hypot(x, y), Math.atan2(y, x)), k = (j * size + i) * 4; for (let m = 0; m < 4; m++) d[k + m] = Math.max(0, Math.min(255, v[m] * 255)); } g.putImageData(im, (cell % cols) * size, Math.floor(cell / cols) * size); },
    /** canvas painter with the origin in the middle of the cell and radius 1 */
    draw(cell, f) { g.save(); g.beginPath(); g.rect((cell % cols) * size, Math.floor(cell / cols) * size, size, size); g.clip(); g.translate(((cell % cols) + 0.5) * size, (Math.floor(cell / cols) + 0.5) * size); g.scale(size / 2, size / 2); f(g); g.restore(); },
  };
}
function toTexture(canvas, srgb, repeat) { const t = new THREE.CanvasTexture(canvas); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }

/** Cells of the particle sheet, 4 x 4. */
export const CELL = { soft: 0, puffA: 1, puffB: 2, streak: 3, starA: 4, starB: 5, jet: 6, ring: 7, chip: 8, splinter: 9, mistA: 10, mistB: 11, ball: 12, glow: 13, shard: 14, drop: 15 };
function particleSheet() {
  const S = sheet(4, 128), n1 = noise(11, 3, 5), n2 = noise(29, 4, 5), n3 = noise(53, 5, 5), edge = (r) => 1 - ss(0.86, 0.98, r);
  S.pixels(CELL.soft, (x, y, r) => [1, 1, 1, Math.exp(-r * r * 4.5) * edge(r)]);
  S.pixels(CELL.glow, (x, y, r) => [1, 1, 1, (Math.exp(-r * r * 26) + 0.35 * Math.exp(-r * r * 5)) * edge(r)]);
  for (const [cell, n, o] of [[CELL.puffA, n1, 0], [CELL.puffB, n2, 0.3]]) S.pixels(cell, (x, y, r) => { const v = n(x * 0.5 + 0.5 + o, y * 0.5 + 0.5), a = ss(0.98, 0.15, r + (v - 0.5) * 0.95), l = 0.72 + 0.28 * ss(-0.6, 0.8, y + (v - 0.5) * 1.4); return [l, l, l, a * (0.35 + 0.65 * ss(0.25, 0.7, v)) * edge(r)]; });
  S.pixels(CELL.streak, (x, y) => { const w = Math.exp(-y * y * 90), l = ss(-0.98, 0.55, x) * (1 - ss(0.86, 0.98, x)); return [1, 1, 1, w * l]; });
  for (const [cell, spikes, seed] of [[CELL.starA, 5, 3], [CELL.starB, 4, 8]]) { const q = rand(seed), arms = Array.from({ length: spikes }, (_, i) => [(i + (q() - 0.5) * 0.5) / spikes * 2 * Math.PI, 0.55 + q() * 0.4, 10 + q() * 16]); S.pixels(cell, (x, y, r, a) => { let v = Math.exp(-r * r * 20); for (const [d, len, sharp] of arms) { const c = Math.cos(a - d); if (c > 0) v += Math.pow(c, sharp * (0.4 + r * 2.2)) * ss(len, 0.02, r) * 0.9; } v *= 0.75 + 0.5 * n3(x * 0.5 + 0.5, y * 0.5 + 0.5); return [1, 1, 1, Math.min(1, v) * edge(r)]; }); }
  S.pixels(CELL.jet, (x, y) => { const u = (x + 1) / 2, w = 0.06 + 0.24 * Math.sin(Math.min(1, u * 1.15) * Math.PI) * (0.7 + 0.6 * n2(u, y * 0.3 + 0.5)); return [1, 1, 1, Math.exp(-(y * y) / (w * w)) * ss(0, 0.08, u) * ss(0.98, 0.3, u)]; });
  S.pixels(CELL.ring, (x, y, r) => [1, 1, 1, Math.exp(-Math.pow((r - 0.8) / 0.075, 2)) + 0.16 * ss(0.1, 0.8, r) * ss(0.88, 0.8, r)]);
  const poly = (cell, seed, k, sx, sy, tones) => S.draw(cell, (g) => { const q = rand(seed), P = Array.from({ length: k }, (_, i) => { const a = i / k * 2 * Math.PI + q() * 0.5, r = 0.55 + q() * 0.4; return [Math.cos(a) * r * sx, Math.sin(a) * r * sy]; }); P.forEach((p, i) => { const b = P[(i + 1) % k]; g.fillStyle = tones[i % tones.length]; g.beginPath(); g.moveTo(0, 0); g.lineTo(...p); g.lineTo(...b); g.closePath(); g.fill(); g.strokeStyle = g.fillStyle; g.lineWidth = 0.02; g.stroke(); }); });
  poly(CELL.chip, 5, 7, 0.9, 0.7, ['#fff', '#cfcfcf', '#9a9a9a', '#e8e8e8', '#b4b4b4']); poly(CELL.splinter, 9, 6, 0.95, 0.16, ['#fff', '#c8c8c8', '#eee']); poly(CELL.shard, 13, 4, 0.9, 0.6, ['rgba(255,255,255,.95)', 'rgba(220,240,245,.35)', 'rgba(255,255,255,.7)']);
  for (const [cell, seed, n] of [[CELL.mistA, 21, n2], [CELL.mistB, 34, n3]]) { const q = rand(seed), dots = Array.from({ length: 26 }, () => { const a = q() * 6.283, r = 0.25 + q() * 0.62; return [Math.cos(a) * r, Math.sin(a) * r, 0.015 + q() * q() * 0.075]; }); S.pixels(cell, (x, y, r) => { const v = n(x * 0.5 + 0.5, y * 0.5 + 0.5); let a = ss(0.8, 0.05, r + (v - 0.5) * 1.3) * (0.4 + 0.6 * v); for (const d of dots) a = Math.max(a, ss(d[2], d[2] * 0.45, Math.hypot(x - d[0], y - d[1])) * 0.95); const l = 0.7 + 0.5 * (v - 0.3); return [l, l, l, a * edge(r)]; }); }
  S.pixels(CELL.ball, (x, y, r) => { const v = n1(x * 0.5 + 0.5, y * 0.5 + 0.2), h = ss(0.35, 0.75, v + 0.25 * (1 - r)); return [1, 0.35 + 0.65 * h, 0.1 + 0.6 * h * h, ss(0.95, 0.35, r + (v - 0.5) * 0.7) * edge(r)]; });
  S.pixels(CELL.drop, (x, y, r) => { const a = ss(0.95, 0.5, Math.hypot(x * 0.95, y * 2.2)); return [1, 1, 1, a * edge(r)]; });
  return toTexture(S.canvas, false);
}

/** Cells of the decal sheet, 4 x 4. */
export const MARK = { stone: [0, 1, 2], crater: [3], wood: [4, 5], metal: [6, 7], dirt: [8], glass: [9], blood: [10, 11, 12], scorch: [13], slash: [14], burn: [15] };
function decalSheet() {
  const S = sheet(4, 256), a = noise(71, 4, 6), b = noise(83, 6, 5), N = (n, x, y, o) => n(x * 0.5 + 0.5 + o, y * 0.5 + 0.5 + o * 0.7);
  // hole: dark core, broken light rim, dust stain around it
  const hole = (cell, o, core, rim, stain, dark, light) => S.pixels(cell, (x, y, r, ang) => {
    const v = N(a, x, y, o), w = N(b, x, y, o + 0.31), k = r + (v - 0.5) * 0.34 + 0.018 * Math.sin(ang * 3 + o * 40) + 0.014 * Math.sin(ang * 7 + o * 90), inner = ss(core, core * 0.55, k), chip = ss(rim, rim * 0.78, k + (w - 0.5) * 0.46), soot = ss(stain, rim * 0.7, k) * 0.34;
    const top = Math.max(0, -y * 0.9 + 0.1) * chip * (1 - inner), l = light * (0.86 + 0.28 * w) * (1 - 0.35 * Math.max(0, y) * chip) + top * 0.12; let R = dark, A = soot * (1 - ss(0.8, 1, r)); if (chip > 0.01) { R = dark * (1 - chip) + l * chip; A = Math.max(A, chip * 0.92); } R = R * (1 - inner) + 0.015 * inner; A = Math.max(A, inner); return [R, R * 0.97, R * 0.93, A];
  });
  hole(0, 0.1, 0.17, 0.44, 0.95, 0.1, 0.5); hole(1, 0.45, 0.15, 0.5, 0.95, 0.1, 0.46); hole(2, 0.77, 0.19, 0.4, 0.9, 0.1, 0.54); hole(3, 0.62, 0.24, 0.72, 1, 0.12, 0.45);
  for (const [cell, o] of [[4, 0.2], [5, 0.66]]) S.pixels(cell, (x, y, r) => { const v = N(a, x * 0.4, y * 1.6, o), w = N(b, x * 0.25, y * 2, o), k = Math.hypot(x * 0.55, y * 1.25) + (v - 0.5) * 0.3, inner = ss(0.17, 0.1, r + (v - 0.5) * 0.1), torn = ss(0.42, 0.26, k + (w - 0.5) * 0.45), soot = ss(0.6, 0.15, r) * 0.45, l = 0.45 + 0.4 * w; const A = Math.max(inner, torn * 0.95, soot); return inner > 0.4 ? [0.02, 0.012, 0.008, A] : torn > soot ? [l * 0.95, l * 0.72, l * 0.45, A] : [0.09, 0.06, 0.04, A]; });
  for (const [cell, o] of [[6, 0.15], [7, 0.55]]) S.pixels(cell, (x, y, r) => { const v = N(a, x, y, o), k = r + (v - 0.5) * 0.07, inner = ss(0.17, 0.13, k), dent = ss(0.36, 0.2, k), scratch = ss(0.62, 0.9, N(b, x * 3, y * 0.6, o)) * ss(0.6, 0.2, r), soot = ss(0.75, 0.2, k) * 0.4; const l = 0.55 + 0.45 * ss(-0.25, 0.25, -y * 1.2 - x * 0.4); let c = dent * l, A = Math.max(inner, dent * 0.9, soot, scratch * 0.6); if (dent < 0.15) c = scratch > soot ? 0.7 : 0.08; if (inner > 0.4) c = 0.012; return [c * 0.97, c, c * 1.04, A]; });
  S.pixels(8, (x, y, r) => { const v = N(a, x, y, 0.3), k = r + (v - 0.5) * 0.5, inner = ss(0.42, 0.05, k), out = ss(0.95, 0.4, k); return [0.12 + 0.12 * v, 0.095 + 0.095 * v, 0.07 + 0.07 * v, Math.max(inner * 0.85, out * 0.4)]; });
  S.draw(9, (g) => { const q = rand(6); g.lineCap = 'round'; const line = (w, c) => { g.lineWidth = w; g.strokeStyle = c; g.stroke(); }; for (let i = 0; i < 13; i++) { const d = i / 13 * 6.283 + q() * 0.3, L = 0.45 + q() * 0.5; g.beginPath(); g.moveTo(Math.cos(d) * 0.08, Math.sin(d) * 0.08); let e = d; for (let k = 1; k < 5; k++) { e += (q() - 0.5) * 0.18; g.lineTo(Math.cos(e) * L * k / 4, Math.sin(e) * L * k / 4); } line(0.016, 'rgba(240,250,255,.75)'); } for (const r of [0.2, 0.36, 0.55]) { g.beginPath(); for (let i = 0; i <= 13; i++) { const d = i / 13 * 6.283, k = r * (0.85 + q() * 0.3); if (q() < 0.72) g.lineTo(Math.cos(d) * k, Math.sin(d) * k); else g.moveTo(Math.cos(d) * k, Math.sin(d) * k); } line(0.012, 'rgba(230,245,250,.5)'); } g.fillStyle = 'rgba(8,12,14,.95)'; g.beginPath(); for (let i = 0; i < 9; i++) g.lineTo(Math.cos(i / 9 * 6.283) * (0.07 + q() * 0.05), Math.sin(i / 9 * 6.283) * (0.07 + q() * 0.05)); g.fill(); });
  for (const [cell, seed] of [[10, 41], [11, 57], [12, 73]]) { const q = rand(seed), dots = Array.from({ length: 44 }, () => { const d = q() * 6.283, r = Math.pow(q(), 0.7) * 0.85; return [Math.cos(d) * r, Math.sin(d) * r, (0.012 + 0.06 * q() * q()) * (1.3 - r), 0.6 + q()]; }), o = q(); S.pixels(cell, (x, y, r) => { const v = N(a, x, y, o); let A = ss(0.42, 0.22, r + (v - 0.5) * 0.75) * 0.95; for (const d of dots) A = Math.max(A, ss(d[2], d[2] * 0.6, Math.hypot((x - d[0]) * d[3], y - d[1])) * 0.92); const l = 0.17 + 0.1 * v; return [l, l * 0.09, l * 0.08, A * (1 - ss(0.88, 0.98, r))]; }); }
  S.pixels(13, (x, y, r, ang) => { const v = N(a, x, y, 0.4), ray = 0.05 * Math.sin(ang * 9 + 3) + 0.05 * Math.sin(ang * 17), k = r + (v - 0.5) * 0.55 + ray * r, A = ss(0.95, 0.1, k) * 0.88 * (1 - ss(0.88, 1, r)); return [0.035 + 0.03 * v, 0.03 + 0.027 * v, 0.027 + 0.022 * v, A]; });
  S.draw(14, (g) => { const G = g.createLinearGradient(-0.9, 0, 0.9, 0); G.addColorStop(0, 'rgba(20,20,20,0)'); G.addColorStop(0.35, 'rgba(15,15,15,.9)'); G.addColorStop(0.8, 'rgba(25,25,25,.7)'); G.addColorStop(1, 'rgba(20,20,20,0)'); g.fillStyle = G; g.beginPath(); g.moveTo(-0.9, 0.05); g.quadraticCurveTo(0, -0.14, 0.9, -0.02); g.quadraticCurveTo(0, 0.02, -0.9, 0.05); g.fill(); g.strokeStyle = 'rgba(210,205,195,.55)'; g.lineWidth = 0.02; g.beginPath(); g.moveTo(-0.7, 0.05); g.quadraticCurveTo(0, 0.0, 0.8, 0.0); g.stroke(); });
  S.pixels(15, (x, y, r) => { const v = N(b, x, y, 0.2), A = ss(0.95, 0.2, r + (v - 0.5) * 0.9) * 0.7 * (1 - ss(0.85, 1, r)); return [0.05, 0.042, 0.036, A]; });
  return toTexture(S.canvas, true);
}

/** Smoke lobe: rg = slope of the billow (-1..1 packed), b = thickness, a = alpha. */
function smokeTexture() {
  const S = sheet(1, 256), n = noise(131, 3, 4), h = (x, y) => { const r = Math.hypot(x, y); return Math.sqrt(Math.max(0, 1 - r * r)) * 0.75 + n(x * 0.5 + 0.5, y * 0.5 + 0.5) * 0.8; }, e = 0.05;
  S.pixels(0, (x, y, r) => { const v = n(x * 0.5 + 0.5, y * 0.5 + 0.5), gx = (h(x - e, y) - h(x + e, y)) / (2 * e), gy = (h(x, y - e) - h(x, y + e)) / (2 * e), a = ss(0.96, 0.2, r + (v - 0.5) * 0.7) * (1 - ss(0.88, 0.99, r)); return [0.5 + gx * 0.2, 0.5 + gy * 0.2, v, a]; });
  return toTexture(S.canvas, false);
}
/** Tileable noise for the flames: r = large billows, g = fine detail. */
function flameTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), im = g.createImageData(128, 128), a = noise(201, 4, 4), b = noise(223, 8, 4); for (let i = 0; i < 128 * 128; i++) { const x = (i % 128) / 128, y = Math.floor(i / 128) / 128; im.data[i * 4] = a(x, y) * 255; im.data[i * 4 + 1] = b(x, y) * 255; im.data[i * 4 + 2] = 0; im.data[i * 4 + 3] = 255; } g.putImageData(im, 0, 0); return toTexture(c, false, true);
}

let made = null;
export function fxTextures() { return (made ||= { particles: particleSheet(), decals: decalSheet(), smoke: smokeTexture(), flame: flameTexture() }); }
