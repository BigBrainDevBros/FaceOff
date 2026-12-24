// Procedural PBR materials shared by weapons, hands and characters. Textures are DataTextures, no DOM needed. Owner: models.
import * as THREE from 'three';

// periodic value noise on a w x h lattice, u and v in 0..1
const rnd = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1442695041); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; };
export function tnoise(u, v, w, h, s = 1) { const x = u * w, y = v * h, xi = Math.floor(x), yi = Math.floor(y); let a = x - xi, b = y - yi; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b); const x0 = ((xi % w) + w) % w, y0 = ((yi % h) + h) % h, x1 = x0 + 1 === w ? 0 : x0 + 1, y1 = y0 + 1 === h ? 0 : y0 + 1; return (rnd(x0, y0, s) * (1 - a) + rnd(x1, y0, s) * a) * (1 - b) + (rnd(x0, y1, s) * (1 - a) + rnd(x1, y1, s) * a) * b; }
export const tfbm = (u, v, w, h, o = 4, s = 1) => { let r = 0, a = 0.5, t = 0; for (let i = 0; i < o; i++) { r += a * tnoise(u, v, w << i, h << i, s + i); t += a; a *= 0.55; } return r / t; };

function dataTex(w, h, px, srgb) { const t = new THREE.DataTexture(px, w, h, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; }
const GAM = Uint8Array.from({ length: 4096 }, (_, i) => { const x = i / 4095; return 255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055); });
// f(u, v) -> { h: height, r: roughness 0..1, a: albedo multiplier (linear) | [r,g,b] }. Returns the three maps.
export function bake(w, h, f, strength = 2, wrap = true) {
  const H = new Float32Array(w * h), N = new Uint8Array(w * h * 4), R = new Uint8Array(w * h * 4), A = new Uint8Array(w * h * 4), g = (x) => GAM[x <= 0 ? 0 : x >= 1 ? 4095 : (x * 4095) | 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = f((x + 0.5) / w, (y + 0.5) / h), i = (y * w + x), a = o.a; H[i] = o.h; R[i * 4] = 255; R[i * 4 + 1] = Math.max(0, Math.min(255, o.r * 255)); R[i * 4 + 2] = Math.max(0, Math.min(255, (o.m ?? 1) * 255)); R[i * 4 + 3] = 255; if (typeof a === 'number') A[i * 4] = A[i * 4 + 1] = A[i * 4 + 2] = g(a); else for (let k = 0; k < 3; k++) A[i * 4 + k] = g(a[k]); A[i * 4 + 3] = 255; }
  const at = (x, y) => (wrap ? H[((y + h) % h) * w + ((x + w) % w)] : H[Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const dx = (at(x - 1, y) - at(x + 1, y)) * strength, dy = (at(x, y - 1) - at(x, y + 1)) * strength, l = Math.sqrt(dx * dx + dy * dy + 1), i = (y * w + x) * 4; N[i] = (dx / l * 0.5 + 0.5) * 255; N[i + 1] = (dy / l * 0.5 + 0.5) * 255; N[i + 2] = (1 / l * 0.5 + 0.5) * 255; N[i + 3] = 255; }
  return { map: dataTex(w, h, A, true), normalMap: dataTex(w, h, N), roughnessMap: dataTex(w, h, R) };
}

let M = null;
export function materials() {
  if (M) return M;
  const steel = bake(256, 256, (u, v) => { const n = tfbm(u, v, 24, 24, 3, 3), s = tnoise(u, v, 4, 128, 9), p = tfbm(u, v, 5, 5, 4, 21), sc = tnoise(u, v, 3, 200, 31) > 0.93 ? tnoise(u, v, 12, 60, 8) : 0; return { h: n * 0.5 + s * 0.15 - sc * 0.3, r: 0.66 + 0.4 * (p - 0.5) + 0.2 * (n - 0.5) - sc * 0.25, a: 0.74 + 0.16 * (p - 0.5) + 0.12 * (n - 0.5) + sc * 0.28 }; }, 0.7);
  const poly = bake(256, 256, (u, v) => { const n = tnoise(u, v, 96, 96, 5), p = tfbm(u, v, 5, 5, 4, 11); return { h: n, r: 0.72 + 0.35 * (p - 0.5), a: 0.84 + 0.14 * (p - 0.5) + 0.05 * n }; }, 0.75);
  const wood = bake(512, 256, (u, v) => { const w = tfbm(u, v, 2, 6, 3, 4), g = Math.sin((v * 22 + w * 9) * Math.PI) * 0.5 + 0.5, f = tnoise(u, v, 10, 200, 7), d = Math.pow(tnoise(u, v, 24, 180, 17), 6); const k = 0.52 + 0.34 * g * (0.5 + w) + 0.16 * (f - 0.5) - 0.2 * d; return { h: -d * 0.6 + f * 0.2, r: 0.55 + 0.25 * d + 0.15 * (w - 0.5), a: [k, k * (0.93 - 0.08 * (1 - g)), k * (0.86 - 0.14 * (1 - g))] }; }, 1);
  const cloth = bake(256, 256, (u, v) => { const a = Math.abs(Math.sin(u * 64 * Math.PI)), b = Math.abs(Math.sin(v * 64 * Math.PI)), over = (Math.floor(u * 64) + Math.floor(v * 64)) & 1, h = over ? a * (0.6 + 0.4 * b) : b * (0.6 + 0.4 * a), p = tfbm(u, v, 4, 4, 4, 6); return { h: h + 0.7 * p, r: 0.92, a: 0.68 + 0.24 * h + 0.24 * (p - 0.5) }; }, 1.1);
  const S = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  M = {
    steel: S({ ...steel, metalness: 0.62, roughness: 0.68, normalScale: new THREE.Vector2(0.35, 0.35) }),
    poly: S({ ...poly, metalness: 0, roughness: 0.82, normalScale: new THREE.Vector2(0.24, 0.24) }),
    wood: S({ ...wood, metalness: 0, roughness: 0.85, normalScale: new THREE.Vector2(0.5, 0.5) }),
    cloth: S({ ...cloth, metalness: 0, roughness: 1, normalScale: new THREE.Vector2(0.8, 0.8) }),
    glass: S({ metalness: 0.55, roughness: 0.07 }),
    lod: S({ metalness: 0.15, roughness: 0.62 }),
  };
  for (const k in M) M[k].name = 'vm-' + k;
  return M;
}

// a small neutral studio/daylight environment so metal has something to reflect; used when the scene has none
export function makeEnvironment(gl) {
  const s = new THREE.Scene(), sky = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 16), new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: 'varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }', fragmentShader: 'varying vec3 d; void main(){ vec3 n = normalize(d); vec3 c = mix(vec3(.20,.17,.14), vec3(.46,.40,.33), smoothstep(-1.,-.05,n.y)); c = mix(c, vec3(.95,1.0,1.08), smoothstep(-.06,.12,n.y)); c = mix(c, vec3(.42,.60,.92), smoothstep(.12,.9,n.y)); c *= 1. - .55*smoothstep(.35,.0,abs(n.x+.35))*smoothstep(.35,.0,abs(n.y-.12)); float sun = max(0., dot(n, normalize(vec3(.45,.75,.35)))); c += vec3(9.,8.2,6.8)*smoothstep(.965,.99,sun); gl_FragColor = vec4(c,1.); }' }));
  s.add(sky); const pm = new THREE.PMREMGenerator(gl), t = pm.fromScene(s, 0.02).texture; pm.dispose(); sky.geometry.dispose(); sky.material.dispose(); return t;
}
