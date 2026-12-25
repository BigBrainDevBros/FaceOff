// Surface materials: CC0 photo textures (credits.md) plus textures drawn here, and one shader patch shared by all of
// them that adds large-scale variation, dirt, wear, baked sky light and character shadows.
import * as THREE from 'three';
import plasterC from '../assets/tex/plaster_c.webp'; import plasterN from '../assets/tex/plaster_n.webp';
import concreteC from '../assets/tex/concrete_c.webp'; import concreteN from '../assets/tex/concrete_n.webp';
import planksC from '../assets/tex/planks_c.webp'; import planksN from '../assets/tex/planks_n.webp';
import roofC from '../assets/tex/roof_c.webp'; import roofN from '../assets/tex/roof_n.webp';
import metalC from '../assets/tex/metal_c.webp'; import plateN from '../assets/tex/plate_n.webp'; import roadC from '../assets/tex/road_c.webp';
import { rng } from './geometry.js';

const canvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function setup(t, srgb, aniso, later) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; if (!later) t.needsUpdate = true; return t; }

// tileable value noise, `cells` periods over the texture
function noiseLayer(size, cells, seed) {
  const R = rng(seed), g = new Float32Array(cells * cells).map(() => R()), out = new Float32Array(size * size), s = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) { const v = (y / size) * cells, j = v | 0, fy = s(v - j), j1 = (j + 1) % cells; for (let x = 0; x < size; x++) { const u = (x / size) * cells, i = u | 0, fx = s(u - i), i1 = (i + 1) % cells; const a = g[j * cells + i], b = g[j * cells + i1], c = g[j1 * cells + i], d = g[j1 * cells + i1]; out[y * size + x] = (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy; } }
  return out;
}
const fbm = (size, cells, seed, oct = 4) => { const out = new Float32Array(size * size); let amp = 0.5, sum = 0; for (let o = 0; o < oct && cells << o <= size / 2; o++) { const l = noiseLayer(size, cells << o, seed + o * 17); for (let i = 0; i < out.length; i++) out[i] += l[i] * amp; sum += amp; amp *= 0.5; } for (let i = 0; i < out.length; i++) out[i] /= sum; return out; };
function noiseTexture() {
  const n = 256, a = fbm(n, 4, 1, 5), b = fbm(n, 9, 40, 5), c = noiseLayer(n, 128, 77), d = fbm(n, 32, 90, 3), px = new Uint8Array(n * n * 4), st = (v) => Math.max(0, Math.min(255, ((v - 0.5) * 1.7 + 0.5) * 255));
  for (let i = 0; i < n * n; i++) { px[i * 4] = st(a[i]); px[i * 4 + 1] = st(b[i]); px[i * 4 + 2] = c[i] * 255; px[i * 4 + 3] = st(d[i]); }
  return setup(new THREE.DataTexture(px, n, n), false, 4);
}
// draws a colour picture and a height field at once; returns { map, normalMap }
function drawn(size, paint, strength, aniso) {
  const c = canvas(size), h = canvas(size), g = c.getContext('2d'), k = h.getContext('2d', { willReadFrequently: true }); k.fillStyle = '#808080'; k.fillRect(0, 0, size, size); paint(g, k, size);
  const H = k.getImageData(0, 0, size, size).data, out = canvas(size), o = out.getContext('2d'), img = o.createImageData(size, size), D = img.data, at = (x, y) => H[(((y + size) % size) * size + ((x + size) % size)) * 4];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { const nx = (at(x - 1, y) - at(x + 1, y)) * strength / 255, ny = (at(x, y + 1) - at(x, y - 1)) * strength / 255, l = Math.hypot(nx, ny, 1), i = (y * size + x) * 4; D[i] = (nx / l * 0.5 + 0.5) * 255; D[i + 1] = (ny / l * 0.5 + 0.5) * 255; D[i + 2] = (1 / l * 0.5 + 0.5) * 255; D[i + 3] = 255; }
  o.putImageData(img, 0, 0); return { map: setup(new THREE.CanvasTexture(c), true, aniso), normalMap: setup(new THREE.CanvasTexture(out), false, aniso) };
}
const grey = (v) => { v = Math.max(0, Math.min(255, v | 0)); return `rgb(${v},${v},${v})`; };
function speckle(g, k, s, n, R, a = 0.10) { for (let i = 0; i < n; i++) { const x = R() * s, y = R() * s, r = 0.4 + R() * 1.4, v = R() < 0.5 ? 0 : 255; g.fillStyle = `rgba(${v},${v},${v},${a * R()})`; g.fillRect(x, y, r, r); if (k && R() < 0.4) { k.fillStyle = `rgba(${v},${v},${v},${a * 1.2 * R()})`; k.fillRect(x, y, r * 1.5, r * 1.5); } } }
function blockRow(g, k, x, y, w, h, tone, r, gap, R, s, col) { // one stone, wrapped at the right edge
  for (const ox of [0, -s]) { const X = x + ox + gap / 2, Y = y + gap / 2, W = w - gap, H = h - gap; if (X > s || X + W < 0) continue;
    g.fillStyle = col ? col(tone) : grey(tone); g.beginPath(); g.roundRect(X, Y, W, H, r); g.fill(); const q = g.createLinearGradient(X, Y, X + W * 0.3, Y + H); q.addColorStop(0, 'rgba(255,255,255,.10)'); q.addColorStop(1, 'rgba(0,0,0,.10)'); g.fillStyle = q; g.fill();
    for (let i = 3; i >= 0; i--) { k.fillStyle = grey(130 + (4 - i) * 22 + (tone % 7)); k.beginPath(); k.roundRect(X + i * 1.2, Y + i * 1.2, W - i * 2.4, H - i * 2.4, r); k.fill(); } }
}
const brick = (g, k, s) => { const R = rng(5); g.fillStyle = '#a9a298'; g.fillRect(0, 0, s, s); k.fillStyle = '#404040'; k.fillRect(0, 0, s, s); const rows = 32, h = s / rows, w = s / 10; for (let j = 0; j < rows; j++) for (let i = 0; i < 10; i++) blockRow(g, k, i * w + (j % 2 ? w / 2 : 0), j * h, w, h, 150 + R() * 75, 1.5, 2.2, R, s); speckle(g, k, s, 26000, R, 0.22); };
const flag = (g, k, s) => { const R = rng(9); g.fillStyle = '#777066'; g.fillRect(0, 0, s, s); k.fillStyle = '#303030'; k.fillRect(0, 0, s, s); const hs = [0.2, 0.15, 0.18, 0.22, 0.25]; let y = 0; for (const f of hs) { const h = f * s, n = 3 + Math.floor(R() * 2), cuts = Array.from({ length: n }, () => 0.7 + R() * 0.7), sum = cuts.reduce((a, b) => a + b); let x = R() * s * 0.3; for (const c of cuts) { const w = (c / sum) * s; blockRow(g, k, x, y, w, h, 176 + R() * 46, 5, 4, R, s); x += w; } y += h; } speckle(g, k, s, 24000, R, 0.16); };
const sett = (g, k, s) => { const R = rng(21); g.fillStyle = '#6d675f'; g.fillRect(0, 0, s, s); k.fillStyle = '#303030'; k.fillRect(0, 0, s, s); const rows = 14, h = s / rows; for (let j = 0; j < rows; j++) { const n = 9 + (j % 3 === 0 ? 1 : 0), w = s / n, o = R() * w; for (let i = 0; i < n; i++) blockRow(g, k, i * w + o, j * h, w, h, 158 + R() * 70, 7, 4.5, R, s); } speckle(g, k, s, 20000, R, 0.16); };
const tileP = (g, k, s) => { const R = rng(2); g.fillStyle = '#8d867b'; g.fillRect(0, 0, s, s); k.fillStyle = '#404040'; k.fillRect(0, 0, s, s); for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) blockRow(g, k, i * s / 4, j * s / 4, s / 4, s / 4, 200 + R() * 25, 2, 4, R, s); };
function leafTexture(aniso) {
  const s = 256, c = canvas(s), g = c.getContext('2d'), R = rng(8); g.clearRect(0, 0, s, s);
  for (let q = 0; q < 4; q++) { const cx = (q % 2) * 128 + 64, cy = (q >> 1) * 128 + 64; for (let i = 0; i < 46; i++) { const a = R() * 6.28, d = Math.sqrt(R()) * 46, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d, l = 7 + R() * 9, v = 130 + R() * 110; g.save(); g.translate(x, y); g.rotate(a + (R() - 0.5) * 1.6); g.fillStyle = `rgb(${v * 0.96 | 0},${v | 0},${v * 0.86 | 0})`; g.beginPath(); g.ellipse(0, 0, l, l * 0.34, 0, 0, 6.29); g.fill(); g.strokeStyle = 'rgba(255,255,255,.25)'; g.beginPath(); g.moveTo(-l, 0); g.lineTo(l, 0); g.stroke(); g.restore(); } }
  const t = setup(new THREE.CanvasTexture(c), true, aniso); return t;
}
export function signTexture(map, aniso) {
  const texts = [...new Set(map.props.filter((p) => p.kind === 'sign').map((p) => p.text))].slice(0, 8), c = canvas(1024, 512), g = c.getContext('2d'); g.font = '600 46px Georgia, "Times New Roman", serif'; g.textBaseline = 'middle'; g.fillStyle = '#fff';
  for (const p of map.props) if (p.kind === 'sign') { p.row = Math.max(0, texts.indexOf(p.text)); const w = g.measureText(p.text).width + 16; p.span = Math.min(1, w / 1024); p.aspect = w / 64; }
  texts.forEach((t, i) => { g.fillText(t, 8, i * 64 + 34); const R = rng(i); g.globalCompositeOperation = 'destination-out'; for (let k = 0; k < 160; k++) { g.globalAlpha = R() * 0.7; g.fillRect(R() * 1024, i * 64 + R() * 64, 1 + R() * 5, 1 + R() * 2); } g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; });
  return setup(new THREE.CanvasTexture(c), true, aniso);
}

// ---- shader patch ----------------------------------------------------------------------------------------------------------
const VERT_PARS = `attribute vec4 aLight; varying vec4 vLight; varying vec3 vW; varying vec3 vWN; varying float vDirt;`;
const VERT = `vLight = aLight; vW = position; vWN = normal; vDirt = color.a; vColor.rgb *= vColor.rgb;`;
const FRAG_PARS = `varying vec4 vLight; varying vec3 vW; varying vec3 vWN; varying float vDirt; uniform sampler2D uNoise;
float gWear = 1.0, gRough = 0.0;
#ifdef DYN_SHADOW
uniform highp sampler2DShadow uDynMap; uniform mat4 uDynM[4]; uniform int uDynN;
float dynShadow(){ float s = 1.0; for(int i=0;i<4;i++){ if(i>=uDynN) break; vec3 c=(uDynM[i]*vec4(vW,1.)).xyz; if(all(greaterThan(c,vec3(0.01)))&&all(lessThan(c,vec3(.99)))){ vec2 b=vec2(float(i-(i/2)*2),float(i/2))*.5; float t=0.; const float r=.0016;
  t+=texture(uDynMap,vec3(b+c.xy*.5+vec2(-r,-r*.4),c.z-.004)); t+=texture(uDynMap,vec3(b+c.xy*.5+vec2(r,r*.4),c.z-.004)); t+=texture(uDynMap,vec3(b+c.xy*.5+vec2(-r*.4,r),c.z-.004)); t+=texture(uDynMap,vec3(b+c.xy*.5+vec2(r*.4,-r),c.z-.004)); s=min(s,t*.25); } } return s; }
#endif
`;
const MAP_FRAG = `
bool gFloor = abs(vWN.y) > .7; vec2 gP = gFloor ? vW.xz : vec2(vW.x + vW.z, vW.y);
vec4 gA = texture2D(uNoise, gP / 1100.), gB = texture2D(uNoise, gP / 230. + .37), gC = texture2D(uNoise, gP / 26.);
#ifdef SURF_STUCCO
{ vec4 t = texture2D(map, vMapUv);
  float n = gA.r * .55 + gB.g * .45 + vDirt * .20 + (gC.b - .5) * .06; float chip = smoothstep(.665, .69, n); gWear = chip; gRough = chip * .05;
  float mask = t.a, lum = dot(t.rgb, vec3(.3, .55, .15));
  vec3 paint = diffuseColor.rgb * (.90 + .16 * gB.r + .07 * (gC.b - .5)) ; paint *= mix(vec3(1.), vec3(.86, .84, .80), smoothstep(.45, .8, gA.g));
  vec3 under = mix(vec3(.46, .42, .35) * (.55 + 1.6 * lum), vec3(.50, .23, .14) * (.4 + 3.2 * lum), mask);
  float rim = smoothstep(.645, .665, n) * (1. - chip); paint *= 1. - .18 * rim; diffuseColor.rgb = mix(paint, under, chip);
  if (!gFloor) { float s = texture2D(uNoise, vec2(gP.x / 60., vW.y / 900.)).g; diffuseColor.rgb *= 1. - .20 * smoothstep(.52, .8, s); } }
#else
#ifdef USE_MAP
  vec4 t = texture2D(map, vMapUv);
  #ifdef SURF_LEAF
    diffuseColor.a *= t.a; diffuseColor.rgb *= t.rgb * 1.25;
  #elif defined(SURF_SIGN)
    diffuseColor *= t;
  #else
    vec3 d = t.rgb * TEXGAIN; diffuseColor.rgb *= mix(vec3(1.), d, TEXAMT);
  #endif
#endif
  diffuseColor.rgb *= .84 + .24 * gA.r + .12 * gB.g;
  #ifdef SURF_METAL
    float rust = smoothstep(.70, .80, gB.g * .62 + gC.a * .26 + vDirt * .30 + gA.r * .1); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.20, .085, .035) * (.6 + .8 * gC.b), rust * .85); gRough = rust * .35; gWear = 1. - rust;
  #endif
  #ifdef SURF_SNOW
    diffuseColor.rgb *= mix(vec3(.88, .93, 1.02), vec3(1.05, 1.04, 1.02), smoothstep(.3, .7, gA.g * .6 + gB.r * .4)) * (.95 + .08 * gC.b); gRough = -.25 * step(.93, gC.b);
  #endif
  #ifdef SURF_CLAY
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.62, .40, .24) * (.6 + .4 * gC.b), .35 * smoothstep(.5, .75, gB.g)); gRough = -.22 * smoothstep(.6, .78, gA.g);
  #endif
  #ifdef SURF_GROUND
    diffuseColor.rgb *= mix(1., .74, smoothstep(.50, .78, gA.g * .6 + gB.r * .4)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42, .36, .27) * (.75 + .5 * gC.b), .42 * smoothstep(.52, .74, gB.g * .55 + gA.r * .45)); gRough = -.10 * smoothstep(.55, .75, gA.g);
  #endif
#endif
#ifndef SURF_LEAF
{ float d = clamp(vDirt * (.55 + 1.1 * gB.g) + (1. - vLight.a) * .10, 0., 1.); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.56, .50, .42), d * .75); }
#endif
`;
export function createMaterials(R, map) {
  const aniso = R.soft ? 2 : Math.min(8, R.gl.capabilities.getMaxAnisotropy()), noise = noiseTexture(), all = [], loads = [], shared = R.shared;
  const img = (url, srgb, post) => { const t = setup(new THREE.Texture(), srgb, aniso, true), im = new Image(); loads.push(new Promise((ok) => { im.onload = () => { t.image = post ? post(im) : im; t.needsUpdate = true; ok(); }; im.onerror = ok; })); im.src = url; return t; };
  // plaster photo: alpha marks the bare bricks (red enough)
  const bricks = (im) => { const c = canvas(im.width, im.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); const q = g.getImageData(0, 0, c.width, c.height), d = q.data, o = new Uint8Array(d.length); for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) { const i = (y * c.width + x) * 4, j = ((c.height - 1 - y) * c.width + x) * 4; o[j] = d[i]; o[j + 1] = d[i + 1]; o[j + 2] = d[i + 2]; o[j + 3] = Math.max(0, Math.min(255, (d[i] - d[i + 1] - 18) * 7)); } return { data: o, width: c.width, height: c.height }; };
  const plaster = img(plasterC, true, bricks); plaster.isDataTexture = true; plaster.premultiplyAlpha = false; plaster.flipY = false;
  const T = { concrete: img(concreteC, true), concreteN: img(concreteN), planks: img(planksC, true), planksN: img(planksN), roof: img(roofC, true), roofN: img(roofN), metal: img(metalC, true), plateN: img(plateN), road: img(roadC, true), plasterN: img(plasterN), brick: drawn(512, brick, 2.2, aniso), flag: drawn(512, flag, 2.2, aniso), sett: drawn(512, sett, 2.6, aniso), tile: drawn(256, tileP, 1.5, aniso) };
  const make = (name, o, defs = {}) => {
    const { gain = 1.45, amt = 0.8, nrm = 1, ...p } = o;
    const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, normalScale: new THREE.Vector2(nrm, nrm), ...p }); m.name = 'map-' + name;
    m.defines = { ...m.defines, TEXGAIN: gain.toFixed(3), TEXAMT: amt.toFixed(3), ...defs }; m.userData.normalMap = m.normalMap;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uNoise: { value: noise }, uDynMap: shared.uDynMap, uDynM: shared.uDynM, uDynN: shared.uDynN });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + VERT_PARS).replace('#include <color_vertex>', '#include <color_vertex>\n' + VERT);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_PARS).replace('#include <color_fragment>', '#ifdef USE_COLOR_ALPHA\ndiffuseColor.rgb *= vColor.rgb;\n#else\ndiffuseColor.rgb *= vColor.rgb;\n#endif\n' + MAP_FRAG).replace('#include <map_fragment>', '')
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(roughness + gRough + (gC.b - .5) * .10, .05, 1.);')
        .replace('#include <normal_fragment_maps>', '#ifdef USE_NORMALMAP_TANGENTSPACE\nvec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0; mapN.xy *= normalScale * gWear; normal = normalize( tbn * mapN );\n#endif')
        // static shadow comes from the directional light itself, characters from a small extra map
        .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(/(vDirectionalShadowCoord\[ i \] \) : 1\.0;\s*#endif)/, '$1\n#ifdef DYN_SHADOW\nif ( dot( directLight.color, vec3( 1. ) ) > 0. ) directLight.color *= dynShadow();\n#endif\n'))
        // sky light and bounce are baked per vertex: rgb = bounce, a = share of the sky that is visible
        .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#if defined( USE_ENVMAP )\n irradiance = irradiance * vLight.a + vLight.rgb * vLight.rgb * 6.0; radiance *= smoothstep( .05, .75, vLight.a );\n#endif');
    };
    m.customProgramCacheKey = () => 'faceoff-map'; all.push(m); return m;
  };
  const M = {
    stucco: make('stucco', { map: plaster, normalMap: T.plasterN, roughness: 0.93 }, { SURF_STUCCO: 1 }),
    brick: make('brick', { ...T.brick, gain: 1.75, amt: 0.8, roughness: 0.92 }), stone: make('stone', { map: T.road, normalMap: T.concreteN, gain: 2.2, amt: 0.75, nrm: 0.8, roughness: 0.86 }),
    conc: make('conc', { map: T.concrete, normalMap: T.concreteN, gain: 2.1, amt: 0.35, roughness: 0.88 }, { SURF_GROUND: 1 }), asphalt: make('asphalt', { map: T.concrete, normalMap: T.concreteN, gain: 1.7, amt: 0.6, nrm: 1.4, roughness: 0.93 }, { SURF_GROUND: 1 }),
    flag: make('flag', { ...T.flag, gain: 1.75, amt: 0.95, roughness: 0.84 }, { SURF_GROUND: 1 }), sett: make('sett', { ...T.sett, gain: 1.8, amt: 0.95, roughness: 0.86 }, { SURF_GROUND: 1 }), tile: make('tile', { ...T.tile, roughness: 0.5 }),
    wood: make('wood', { map: T.planks, normalMap: T.planksN, gain: 1.6, amt: 0.62, roughness: 0.82 }), paint: make('paint', { map: T.metal, gain: 2.1, amt: 0.6, roughness: 0.52, metalness: 0.15 }, { SURF_METAL: 1 }),
    plate: make('plate', { map: T.metal, normalMap: T.plateN, gain: 2.1, roughness: 0.45, metalness: 0.6 }, { SURF_METAL: 1 }), roof: make('roof', { map: T.roof, normalMap: T.roofN, gain: 2.1, amt: 0.9, nrm: 1.2, roughness: 0.88 }),
    glass: make('glass', { roughness: 0.12, metalness: 0.0, envMapIntensity: 1.3 }), fabric: make('fabric', { map: T.road, normalMap: T.concreteN, gain: 2.1, amt: 0.6, nrm: 0.7, roughness: 0.97 }),
    leaf: make('leaf', { map: leafTexture(aniso), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75 }, { SURF_LEAF: 1 }), sign: make('sign', { map: signTexture(map, aniso), transparent: true, alphaTest: 0.05, polygonOffset: true, polygonOffsetFactor: -1 }, { SURF_SIGN: 1 }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, name: 'map-glow' }),
  };
  M.planks = make('planks', { map: T.planks, normalMap: null, gain: 1.5, amt: 0.45, roughness: 0.8 }); all.push(M.glow); M.grate = M.plate;
  M.dirt = make('dirt', { map: T.road, normalMap: T.concreteN, gain: 2.1, amt: 0.85, nrm: 1.6, roughness: 0.95 }, { SURF_CLAY: 1 }); M.sand = M.conc;
  M.snow = make('snow', { map: T.concrete, normalMap: T.concreteN, gain: 2.1, amt: 0.10, nrm: 0.45, roughness: 0.9 }, { SURF_SNOW: 1 });
  const contact = new THREE.MeshBasicMaterial({ color: 0x000000, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, name: 'map-contact' }); all.push(contact);
  // low: no normal maps and no character shadows on the ground
  const setLow = (low) => { for (const m of all) if (m.isMeshStandardMaterial) { m.normalMap = low ? null : m.userData.normalMap; if (low) delete m.defines.DYN_SHADOW; else m.defines.DYN_SHADOW = 1; m.needsUpdate = true; } };
  setLow(R.low);
  return { M, contact, setLow, ready: Promise.all(loads), dispose() { for (const m of all) { for (const t of [m.map, m.userData.normalMap]) if (t) t.dispose(); m.dispose(); } noise.dispose(); } };
}
