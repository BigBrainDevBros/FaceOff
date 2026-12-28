// HUD, buy-menu and kill-feed icons rendered once from the real models: light greyscale side view, muzzle to the left. Owner: models.
import * as THREE from 'three';
import { buildWeapon, modelId } from './weapons.js';
const CACHE = new Map(); let R = null;
function init() {
  const cv = document.createElement('canvas'), gl = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, preserveDrawingBuffer: true }); gl.setClearColor(0, 0); gl.toneMapping = THREE.NoToneMapping;
  const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 20); R = { gl, scene, cam, cv,
    // bright rim and form shading only: icons must read on dark panels at 20 px
    mat: new THREE.ShaderMaterial({ vertexColors: true, vertexShader: 'varying vec3 n; varying vec3 c; void main(){ n = normalize(mat3(modelMatrix) * normal); c = color; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'varying vec3 n; varying vec3 c; void main(){ vec3 m = normalize(n); float l = .60 + .30 * max(0., m.y) - .16 * max(0., -m.y) + .06 * abs(m.z); float a = sqrt(clamp(dot(c, vec3(.33)) * 2.2, 0., 1.)); gl_FragColor = vec4(vec3(clamp(l * (.62 + .55 * a), .30, 1.)), 1.); }' }) };
}
// renderIcon('ak47', { w: 256, h: 96, silhouette: false }) -> PNG data URL ('' without a DOM or for unknown ids)
export function renderIcon(id, { w = 256, h = 96, silhouette = false } = {}) {
  const mid = modelId(id); if (!mid || typeof document === 'undefined') return ''; const key = `${mid}|${w}|${h}|${silhouette}`; if (CACHE.has(key)) return CACHE.get(key); let url = '';
  try { // draw at 2x, then let the canvas shrink it: cheap, clean edges
    if (!R) init(); const g = buildWeapon(mid), S = R; const old = []; g.traverse((o) => { if (o.isMesh) { old.push(o); o.material = S.mat; } }); if (mid === 'knife') g.rotation.x = 0; S.scene.add(g); g.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(g), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()), k = Math.max(s.z / w, s.y / h) * 1.06 / 2;
    S.cam.left = -w * k; S.cam.right = w * k; S.cam.top = h * k; S.cam.bottom = -h * k; S.cam.position.set(c.x - 5, c.y, c.z); S.cam.lookAt(c.x, c.y, c.z); S.cam.updateProjectionMatrix(); S.gl.setSize(w * 2, h * 2, false); S.gl.render(S.scene, S.cam); S.scene.remove(g);
    const out = document.createElement('canvas'); out.width = w; out.height = h; const x = out.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(S.cv, 0, 0, w, h); if (silhouette) { x.globalCompositeOperation = 'source-in'; x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); } url = out.toDataURL('image/png');
  } catch { url = ''; }
  CACHE.set(key, url);
  if (typeof setTimeout === 'function') { clearTimeout(renderIcon._t); renderIcon._t = setTimeout(releaseIconRenderer, 1500); }
  return url;
}
// free the extra WebGL context once every icon has been drawn
export function releaseIconRenderer() { if (R) { R.gl.dispose(); R.gl.forceContextLoss(); R.mat.dispose(); R = null; } }
