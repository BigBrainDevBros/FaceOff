// Scene, light, quality levels and the frame itself. See architecture.md for who uses what.
//   setQuality('auto'|'low'|'medium'|'high')   showMenu(true|false|null: automatic, on while render gets no ctx)
//   flash(pos, colour, intensity, range, life)  short light (muzzle, explosion) from a fixed pool: no shader rebuilds
//   sampleLight(pos) -> { sun 0..1, sky 0..1, rgb }   stats() -> draw calls, triangles, load times
import * as THREE from 'three';
import { createSky } from './sky.js';
import { createPost } from './post.js';
import { buildMapView } from './mapview.js';
import { lookOf } from './look.js';
import { MAPS, DEFAULT_MAP } from '../maps/index.js';

// one filmic curve for the world, characters, weapon and effects
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', `vec3 CustomToneMapping( vec3 color ) {
  color *= toneMappingExposure; float l = dot( color, vec3( .2126, .7152, .0722 ) ); color = max( mix( vec3( l ), color, .95 ), 0. );
  vec3 x = color * .92; vec3 y = ( x * ( 2.35 * x + .06 ) ) / ( x * ( 2.18 * x + .72 ) + .115 ); return clamp( y, 0., 1. ); }`);

const LEVEL = { low: { ratio: 1, shadow: 2048 }, medium: { ratio: 1.25, shadow: 4096 }, high: { ratio: 2, shadow: 4096 } };
const DYN = 1024, TILE = 150;

export function createRenderer(canvas, settings) {
  const get = (k, d) => { const v = settings && settings.get && settings.get(k); return v === undefined || v === null ? d : v; };
  const mobile = (typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '')) || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches);
  const gl = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: mobile ? 'default' : 'high-performance', stencil: false }), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(59, 1, 1, 8192), vmScene = new THREE.Scene(), vmCamera = new THREE.PerspectiveCamera(45, 1, 0.01, 10);
  gl.toneMapping = THREE.CustomToneMapping; gl.autoClear = false; gl.info.autoReset = false; gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFShadowMap; gl.shadowMap.autoUpdate = false; camera.rotation.order = 'YXZ';
  let shown = MAPS[DEFAULT_MAP], def = shown.sun, look = lookOf(shown); const sunDir = new THREE.Vector3(...def.dir).normalize();
  const gpu = (() => { try { const x = gl.getContext().getExtension('WEBGL_debug_renderer_info'); return x ? String(gl.getContext().getParameter(x.UNMASKED_RENDERER_WEBGL)) : ''; } catch { return ''; } })();
  const soft = /swiftshader|llvmpipe|software/i.test(gpu), weak = mobile || soft || /intel.*(hd|uhd) graphics|mali|adreno|powervr/i.test(gpu), strong = !mobile && /nvidia|geforce|rtx|radeon (rx|pro)|apple m[1-9]/i.test(gpu);
  const pick = (q) => (LEVEL[q] ? q : weak ? 'low' : strong ? 'high' : 'medium');
  let quality = pick(get('quality', 'auto')), scale = 1, view = null, menuView = null, menuMode = null, menuT = 0, w = 1, h = 1, post = null, lost = false, needShadow = false, aux = 0, skip = 0;

  const shared = { uDynMap: { value: null }, uDynM: { value: [0, 1, 2, 3].map(() => new THREE.Matrix4()) }, uDynN: { value: 0 } };
  const dyn = new THREE.WebGLRenderTarget(DYN, DYN); dyn.depthTexture = new THREE.DepthTexture(DYN, DYN, THREE.UnsignedIntType); dyn.depthTexture.compareFunction = THREE.LessEqualCompare; dyn.depthTexture.minFilter = dyn.depthTexture.magFilter = THREE.LinearFilter; shared.uDynMap.value = dyn.depthTexture; gl.initRenderTarget(dyn);
  const dynCam = new THREE.OrthographicCamera(-TILE / 2, TILE / 2, TILE / 2, -TILE / 2, 10, 700); dynCam.layers.set(1); const dynMat = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide });

  const sun = new THREE.DirectionalLight(def.color, def.intensity); sun.castShadow = true; sun.layers.enableAll(); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 1.1; sun.shadow.radius = 1.3; scene.add(sun, sun.target);
  { const c = sun.shadow.camera; c.left = -1720; c.right = 1720; c.top = 1450; c.bottom = -1450; c.near = 100; c.far = 5200; sun.target.position.set(0, 60, 0); }
  const placeSun = () => sun.position.copy(sunDir).multiplyScalar(2600).add(sun.target.position); placeSun();
  scene.fog = new THREE.FogExp2(look.fog.color, look.fog.density); const flashes = [0, 1].map(() => { const l = new THREE.PointLight('#ffffff', 0, 400, 1.2); Object.assign(l.userData, { life: 0, dur: 1, power: 0 }); scene.add(l); return l; });
  const vmSun = new THREE.DirectionalLight(def.color, def.intensity), vmFlash = new THREE.PointLight('#ffcf8a', 0, 3, 1.5); vmFlash.position.set(0.05, 0, -0.9); vmScene.add(vmSun, vmSun.target, vmFlash); vmScene.add(new THREE.HemisphereLight('#000000', '#000000', 0));
  const sky = createSky(gl, look.sky, sunDir, soft); scene.add(sky.dome); scene.environment = vmScene.environment = sky.env; const env = { sun: 1, sky: 1, amb: 1 };

  // sun, sky and fog follow the map that is on screen; the sky is painted again only when the map changes
  function wear(map) {
    if (map === shown) return; shown = map; def = map.sun; look = lookOf(map); sunDir.set(...def.dir).normalize(); placeSun();
    for (const l of [sun, vmSun]) { l.color.set(def.color); l.intensity = def.intensity; } scene.fog.color.set(look.fog.color); scene.fog.density = look.fog.density;
    sky.paint(look.sky); scene.environment = vmScene.environment = sky.env; menuT = 0;
  }
  // near things first: what they hide is then never shaded. three sorts by material and by centre, both poor guesses for big static pieces
  const near = (item) => item.object.userData.reach || 0, reach = (b) => { const p = camera.position, d = (v, lo, hi) => (v < lo ? lo - v : v > hi ? v - hi : 0); return Math.hypot(d(p.x, b.min.x, b.max.x), d(p.y, b.min.y, b.max.y), d(p.z, b.min.z, b.max.z)); };
  gl.setOpaqueSort((a, b) => a.renderOrder - b.renderOrder || near(a) - near(b) || a.material.id - b.material.id || a.z - b.z || a.id - b.id);
  const order = (g) => { for (const m of g.children) m.userData.reach = reach(m.userData.box); };
  function shadowBake() { if (!view || !view.loaded || !scene.children.includes(view.group)) return; const s = LEVEL[quality].shadow; if (sun.shadow.mapSize.x !== s) { sun.shadow.mapSize.set(s, s); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } } const cam = aux || (aux = new THREE.PerspectiveCamera(1, 1, 1, 2)); cam.layers.set(2); cam.position.set(0, -9000, 0); cam.updateMatrixWorld(); gl.shadowMap.needsUpdate = true; const rt = gl.getRenderTarget(); gl.setRenderTarget(shadowBake.rt || (shadowBake.rt = new THREE.WebGLRenderTarget(4, 4))); gl.render(scene, cam); gl.setRenderTarget(rt); needShadow = false; }
  // characters and other moving things: up to four tiles of one small depth map around the nearest players
  const flat = new THREE.Vector3(), tmp = new THREE.Matrix4(), BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1), up = new THREE.Vector3(0, 1, 0), envSeen = new WeakSet();
  function moving(ctx) {
    const list = []; for (const c of scene.children) { if (c === sky.dome || c === sun || c === sun.target || c.isLight || (view && c === view.group) || c.userData.noShadow) continue; let any = false; c.traverseVisible((m) => { if (m.isMesh && m.castShadow) { m.layers.enable(1); any = true; } if (m.isMesh && m.receiveShadow === false && m.castShadow) m.receiveShadow = true; }); if (any) list.push(c); }
    for (const c of list) { const L = lightAt(c.position.x, c.position.y + 40, c.position.z), k = Math.max(0.7, Math.min(1.35, L.sky * 0.85 + (L.rgb[0] + L.rgb[1] + L.rgb[2]) * 0.55)); c.userData.amb = c.userData.amb === undefined ? k : c.userData.amb + (k - c.userData.amb) * 0.15; c.traverse((m) => { const a = m.isMesh && m.material && (Array.isArray(m.material) ? m.material : [m.material]); if (a) for (const t of a) if (t.isMeshStandardMaterial) { if (t.envMap !== sky.env) { if (!envSeen.has(t)) { envSeen.add(t); t.needsUpdate = true; } t.envMap = sky.env; } t.envMapIntensity = c.userData.amb; } }); }
    let n = 0; if (quality !== 'low' && list.length) {
      const near = list.map((c) => ({ c, d: c.position.distanceToSquared(camera.position) })).filter((a) => a.d < 2.6e6).sort((a, b) => a.d - b.d).slice(0, 4), fog = scene.fog; scene.overrideMaterial = dynMat; scene.fog = null; gl.setRenderTarget(dyn); dyn.scissorTest = true; const vis = scene.children.map((c) => c.visible);
      for (const { c } of near) { const ox = (n % 2) * DYN / 2, oy = (n >> 1) * DYN / 2; dyn.viewport.set(ox, oy, DYN / 2, DYN / 2); dyn.scissor.set(ox, oy, DYN / 2, DYN / 2); gl.setRenderTarget(dyn); gl.clear(); flat.copy(c.position); flat.y += 36; dynCam.position.copy(flat).addScaledVector(sunDir, 120); dynCam.up.copy(up); dynCam.lookAt(flat); dynCam.updateMatrixWorld(); gl.render(scene, dynCam); shared.uDynM.value[n].copy(BIAS).multiply(tmp.multiplyMatrices(dynCam.projectionMatrix, dynCam.matrixWorldInverse)); n++; }
      scene.overrideMaterial = null; scene.fog = fog; gl.setRenderTarget(null); vis.forEach((v, i) => { scene.children[i].visible = v; });
    }
    shared.uDynN.value = n;
  }
  function lightAt(x, y, z) { const p = view && view.probe; if (!p) return { sky: 0.8, rgb: [0.2, 0.2, 0.2] }; const r = p.sample(x, y, z); return { sky: r[3], rgb: r }; }
  let sunRay = 1, tick = 0;
  function lightVm(dt, ctx) {
    const e = camera.position, W = ctx && ctx.sim && ctx.sim.world; if (W && W.ray && tick++ % 4 === 0) { sunRay = 0; for (const [dx, dz] of [[0, 0], [9, 5], [-9, -5]]) if (!W.ray([e.x + dx, e.y - 6, e.z + dz], [sunDir.x, sunDir.y, sunDir.z], 3000)) sunRay += 1 / 3; }
    const L = lightAt(e.x, e.y - 4, e.z), k = 1 - Math.exp(-9 * dt), amb = Math.max(0.28, Math.min(1.2, L.sky * 0.8 + (L.rgb[0] + L.rgb[1] + L.rgb[2]) * 0.6)); env.sun += (sunRay - env.sun) * k; env.amb += (amb - env.amb) * k; env.sky = L.sky;
    tmp.copy(camera.matrixWorld).setPosition(0, 0, 0).transpose(); flat.copy(sunDir).applyMatrix4(tmp); vmSun.position.copy(flat); vmSun.intensity = def.intensity * env.sun * 0.9; vmScene.environmentIntensity = env.amb; vmScene.environmentRotation.setFromRotationMatrix(tmp);
    vmFlash.intensity = flashes[0].userData.own ? flashes[0].intensity * 0.00004 : 0;
  }
  // slow walk past a few good views while no match runs
  function menuCam(dt) {
    const PATH = look.menu; menuT += Math.max(0, dt) / 16; const n = PATH.length, i = Math.floor(menuT) % n, t = menuT - Math.floor(menuT), s = t * t * (3 - 2 * t), cr = (a, b, c, d) => 0.5 * (2 * b + (c - a) * s + (2 * a - 5 * b + 4 * c - d) * s * s + (3 * b - a - 3 * c + d) * s * s * s), g = (k, q) => cr(PATH[(i + n - 1) % n][k][q], PATH[i][k][q], PATH[(i + 1) % n][k][q], PATH[(i + 2) % n][k][q]);
    camera.position.set(g(0, 0), g(0, 1), g(0, 2)); camera.lookAt(g(1, 0), g(1, 1), g(1, 2)); R.setFov(78); camera.updateMatrixWorld();
  }
  // medium lowers the resolution when frames take too long; high and low keep what the player chose
  const dy = { acc: 0, n: 0, good: 0, ups: 0 };
  function adapt(dt) { if (quality !== 'medium' || dt <= 0 || dt > 0.09 || document.hidden) return; dy.acc += dt; if (++dy.n < 90) return; const f = dy.acc / dy.n; dy.acc = dy.n = 0; if (f > 0.0195 && scale > 0.65) { scale = Math.max(0.65, scale - 0.1); dy.good = 0; R.resize(); } else if (f < 0.0172 && scale < 1 && dy.ups < 3 && ++dy.good > 8) { scale = Math.min(1, scale + 0.1); dy.good = 0; dy.ups++; R.resize(); } }

  const R = {
    gl, scene, camera, vmScene, vmCamera, shared, sunDir, soft, get low() { return quality === 'low'; }, get quality() { return quality; },
    resize() {
      const vv = typeof window !== 'undefined' && window.visualViewport;
      const isCoarse = (() => { try { return matchMedia('(pointer: coarse)').matches; } catch { return false; } })();
      w = Math.max(1, vv ? vv.width : innerWidth); h = Math.max(1, vv ? vv.height : innerHeight);
      const maxDpr = isCoarse ? Math.min(2, LEVEL[quality].ratio) : LEVEL[quality].ratio;
      gl.setPixelRatio(Math.min(devicePixelRatio || 1, maxDpr) * scale * get('renderScale', 1)); gl.setSize(w, h, false); camera.aspect = vmCamera.aspect = w / h; camera.updateProjectionMatrix(); vmCamera.updateProjectionMatrix();
    },
    // takes the horizontal field of view of a 4:3 picture (90 = default) as shooters quote it; wider screens see more at the sides
    setFov(h43) { const f = 2 * Math.atan(Math.tan((h43 * Math.PI) / 360) * 0.75) * 180 / Math.PI; if (Math.abs(f - camera.fov) > 0.01) { camera.fov = f; camera.updateProjectionMatrix(); } },
    setQuality(q) { const n = pick(q); if (n === quality) return; const was = quality; quality = n; scale = 1; dy.ups = dy.good = 0; if ((was === 'low') !== (n === 'low')) for (const v of R.views ? R.views.values() : []) v.setLow(n === 'low'); needShadow = true; if (post && n !== 'high') { post.dispose(); post = null; } R.resize(); },
    showMenu(on) { menuMode = on === undefined ? null : on; }, mapShown(v) { view = v; if (v) wear(v.map); needShadow = true; }, shadowsDirty() { needShadow = true; },
    flash(pos, color = '#ffd29a', intensity = 1, range = 420, life = 0.06, own = false) { const l = flashes.reduce((a, b) => (b.userData.life < a.userData.life ? b : a)); l.position.set(pos[0], pos[1], pos[2]); l.color.set(color); l.distance = range; l.userData.life = l.userData.dur = life; l.userData.power = intensity * 900; l.userData.own = own; },
    sampleLight(p) { const l = lightAt(p[0], p[1], p[2]); return { ...l, sun: env.sun }; },
    finishLoading() { while (view && view.loaded && !view.ready) view.prepare(60); if (needShadow) shadowBake(); return R.stats(); },
    stats: () => ({ calls: R.calls, triangles: R.tris, quality, scale, gpu, ...(view ? view.stats : {}) }),
    render(dt, ctx, showVm = true) {
      if (lost) return; dt = Math.max(0, dt || 0); /* the first frame can carry a stale timestamp */ const menu = menuMode === null ? !ctx : menuMode; if (menu && soft && skip++ % 40) return; // software rendering: the backdrop is a slow slide show
      if (menu) { if (!view && !menuView) menuView = buildMapView(MAPS[DEFAULT_MAP], R); menuCam(dt); showVm = false; } else if (menuView) { menuView.dispose(); menuView = null; }
      if (view && !view.ready) view.prepare(soft ? 20 : 6); if (needShadow) shadowBake();
      for (const l of flashes) { l.userData.life = Math.max(0, l.userData.life - dt); l.intensity = l.userData.life > 0 ? l.userData.power * (l.userData.life / l.userData.dur) : 0; }
      adapt(dt); moving(ctx); if (showVm) lightVm(dt, ctx); gl.toneMappingExposure = 1.0 * get('brightness', 1); gl.info.reset();
      canvas.style.filter = menu && quality !== 'high' ? 'blur(2px)' : '';
      const usePost = quality === 'high'; let rt = null; if (usePost) { if (!post) post = createPost(gl); const s = gl.getPixelRatio(); rt = post.target(Math.round(w * s), Math.round(h * s), 4); }
      if (view) order(view.group); gl.setRenderTarget(rt); gl.clear(); gl.render(scene, camera); if (showVm) { gl.clearDepth(); gl.render(vmScene, vmCamera); } R.calls = gl.info.render.calls; R.tris = gl.info.render.triangles; if (usePost) { post.finish(camera, menu ? 0.85 : 0, 330); gl.setRenderTarget(null); }
    },
  };
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lost = true; }); canvas.addEventListener('webglcontextrestored', () => { lost = false; gl.initRenderTarget(dyn); sky.paint(); scene.environment = vmScene.environment = sky.env; needShadow = true; });
  addEventListener('resize', R.resize); if (settings && settings.on) settings.on((k, v) => { if (k === 'quality') R.setQuality(v); else if (k === 'renderScale') R.resize(); }); // brightness is read every frame
  R.resize(); return R;
}
