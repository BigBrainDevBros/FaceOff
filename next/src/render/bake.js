// Light bake at load. The GPU renders depth maps of the map from many sky directions and tests every vertex (and a grid
// of probes for characters and the first-person weapon) against them; the CPU then adds one soft bounce and the lamps.
import * as THREE from 'three';

const DIRS = 56, W = 512;
export function createBake(gl, scene, map, meshes, lamps, blocked, sunRadiance, skyRadiance) {
  const lo = map.bounds.min, hi = map.bounds.max, cell = [64, 48, 64], dim = cell.map((c, i) => Math.ceil((Math.min(hi[i], i === 1 ? 340 : 1e9) - Math.max(lo[i], i === 1 ? -8 : -1e9)) / c) + 1), org = [lo[0], -8, lo[2]], np = dim[0] * dim[1] * dim[2];
  const nv = meshes.reduce((s, m) => s + m.batch.count, 0), n = nv + np, H = Math.ceil(n / W), pos = new Float32Array(n * 3), nor = new Int8Array(n * 4); let o = 0;
  for (const m of meshes) { pos.set(m.batch.smp, o * 3); nor.set(m.mesh.geometry.attributes.normal.array, o * 4); o += m.batch.count; }
  for (let k = 0; k < dim[2]; k++) for (let j = 0; j < dim[1]; j++) for (let i = 0; i < dim[0]; i++, o++) { pos[o * 3] = org[0] + i * cell[0]; pos[o * 3 + 1] = org[1] + j * cell[1] + 12; pos[o * 3 + 2] = org[2] + k * cell[2]; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  const depth = new THREE.WebGLRenderTarget(1024, 1024); depth.depthTexture = new THREE.DepthTexture(1024, 1024, THREE.UnsignedIntType); depth.texture.minFilter = THREE.NearestFilter;
  const acc = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
  const mat = new THREE.ShaderMaterial({ uniforms: { uD: { value: depth.depthTexture }, uM: { value: new THREE.Matrix4() }, uDir: { value: new THREE.Vector3() }, uSun: { value: 0 } }, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `uniform highp sampler2D uD; uniform mat4 uM; uniform vec3 uDir; uniform float uSun; varying vec4 vC;
      void main(){ int i=gl_VertexID; vec2 c=(vec2(float(i%${W}),float(i/${W}))+.5)/vec2(${W}.,${H}.); gl_Position=vec4(c*2.-1.,0.,1.); gl_PointSize=1.; bool probe=dot(normal,normal)<.1; float nl=probe?1.:max(dot(normalize(normal),uDir),0.);
        vec3 p=(uM*vec4(position,1.)).xyz*.5+.5; float d=textureLod(uD,p.xy,0.).r; float v=p.z-.0009<=d?1.:0.; vC=uSun>.5?vec4(0.,0.,v,0.):vec4(v*nl,nl,0.,0.)/${DIRS}.; }`, fragmentShader: 'varying vec4 vC; void main(){ gl_FragColor=vC; }' });
  const pts = new THREE.Points(g, mat), ps = new THREE.Scene(); pts.frustumCulled = false; ps.add(pts); const pcam = new THREE.Camera();
  const cam = new THREE.OrthographicCamera(-1750, 1750, 1750, -1750, 10, 6000); cam.layers.set(3); const over = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide }), mid = new THREE.Vector3(0, 100, 0);
  let i = 0, done = false; const sun = new THREE.Vector3(...map.sun.dir).normalize(), dirs = [];
  for (let k = 0; k < DIRS; k++) { const y = Math.sqrt((k + 0.5) / DIRS) * 0.97 + 0.02, a = k * 2.399963, r = Math.sqrt(1 - Math.min(1, y * y)); dirs.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r)); }
  function pass(d, isSun) {
    cam.position.copy(mid).addScaledVector(d, 3000); cam.up.set(Math.abs(d.y) > 0.95 ? 1 : 0, Math.abs(d.y) > 0.95 ? 0 : 1, 0); cam.lookAt(mid); cam.updateMatrixWorld(); const ov = scene.overrideMaterial, bg = scene.background, sh = gl.shadowMap.needsUpdate; gl.shadowMap.needsUpdate = false; scene.overrideMaterial = over; scene.background = null; gl.setRenderTarget(depth); gl.clear(); gl.render(scene, cam); scene.overrideMaterial = ov; scene.background = bg; gl.shadowMap.needsUpdate = sh;
    mat.uniforms.uM.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); mat.uniforms.uDir.value.copy(d); mat.uniforms.uSun.value = isSun ? 1 : 0; gl.setRenderTarget(acc); gl.render(ps, pcam);
  }
  const probe = { sky: new Float32Array(np), rgb: new Float32Array(np * 3) };
  function finish() {
    const half = new Uint16Array(W * H * 4); gl.readRenderTargetPixels(acc, 0, 0, W, H, half); const f = THREE.DataUtils.fromHalfFloat, sky = new Float32Array(n), lit = new Float32Array(n);
    for (let v = 0; v < n; v++) { const w = f(half[v * 4 + 1]); sky[v] = w > 0.004 ? f(half[v * 4]) / w : 0; lit[v] = f(half[v * 4 + 2]); }
    // outgoing light of every surface, collected in a coarse grid and blurred through open space
    const G = np, sum = new Float32Array(G * 3), wgt = new Float32Array(G), idx = (x, y, z) => { const a = Math.round((x - org[0]) / cell[0]), b = Math.round((y - org[1]) / cell[1]), c = Math.round((z - org[2]) / cell[2]); return a < 0 || b < 0 || c < 0 || a >= dim[0] || b >= dim[1] || c >= dim[2] ? -1 : (c * dim[1] + b) * dim[0] + a; };
    const S = sunRadiance, K = skyRadiance; o = 0;
    for (const m of meshes) { const col = m.mesh.geometry.attributes.color.array, N = m.mesh.geometry.attributes.normal.array, P = m.batch.smp; if (m.look === 'glow') { o += m.batch.count; continue; }
      for (let v = 0; v < m.batch.count; v++, o++) { const nx = N[v * 4] / 127, ny = N[v * 4 + 1] / 127, nz = N[v * 4 + 2] / 127, g0 = idx(P[v * 3] + nx * 24, P[v * 3 + 1] + ny * 20, P[v * 3 + 2] + nz * 24); if (g0 < 0) continue; const nl = Math.max(0, nx * sun.x + ny * sun.y + nz * sun.z) * lit[o]; wgt[g0]++; for (let c = 0; c < 3; c++) { const a = col[v * 4 + c] / 255; sum[g0 * 3 + c] += a * a * 0.75 * (nl * S[c] + sky[o] * K[c]); } } }
    for (let q = 0; q < G; q++) if (wgt[q]) for (let c = 0; c < 3; c++) sum[q * 3 + c] /= wgt[q];
    const open = new Uint8Array(G); { let q = 0; for (let k = 0; k < dim[2]; k++) for (let j = 0; j < dim[1]; j++) for (let a = 0; a < dim[0]; a++, q++) open[q] = blocked(org[0] + a * cell[0], org[1] + j * cell[1] + 12, org[2] + k * cell[2]) ? 0 : 1; }
    let cur = sum, has = Float32Array.from(wgt, (w) => (w ? 1 : 0)); const st = [1, -1, dim[0], -dim[0], dim[0] * dim[1], -dim[0] * dim[1]];
    for (let it = 0; it < 5; it++) { const nx = new Float32Array(G * 3), nh = new Float32Array(G); for (let q = 0; q < G; q++) { if (!open[q] && !has[q]) continue; let w = has[q] * 2, r = cur[q * 3] * w, gg = cur[q * 3 + 1] * w, b = cur[q * 3 + 2] * w; for (const s of st) { const t = q + s; if (t < 0 || t >= G || !has[t] || !open[t]) continue; w++; r += cur[t * 3]; gg += cur[t * 3 + 1]; b += cur[t * 3 + 2]; } if (w) { nx[q * 3] = r / w; nx[q * 3 + 1] = gg / w; nx[q * 3 + 2] = b / w; nh[q] = 1; } } cur = nx; has = nh; }
    const at = (x, y, z, out) => { const fx = (x - org[0]) / cell[0], fy = (y - org[1]) / cell[1], fz = (z - org[2]) / cell[2], x0 = Math.floor(fx), y0 = Math.floor(fy), z0 = Math.floor(fz); let w = 0; out[0] = out[1] = out[2] = out[3] = 0; for (let k = 0; k < 8; k++) { const a = x0 + (k & 1), b = y0 + ((k >> 1) & 1), c = z0 + (k >> 2); if (a < 0 || b < 0 || c < 0 || a >= dim[0] || b >= dim[1] || c >= dim[2]) continue; const q = (c * dim[1] + b) * dim[0] + a; if (!has[q]) continue; const ww = (k & 1 ? fx - x0 : 1 - fx + x0) * ((k >> 1) & 1 ? fy - y0 : 1 - fy + y0) * (k >> 2 ? fz - z0 : 1 - fz + z0) + 1e-4; w += ww; out[0] += cur[q * 3] * ww; out[1] += cur[q * 3 + 1] * ww; out[2] += cur[q * 3 + 2] * ww; out[3] += sky[nv + q] * ww; } if (w) for (let c = 0; c < 4; c++) out[c] /= w; return out; };
    const lampAt = (x, y, z, nx, ny, nz, out) => { for (const L of lamps) { const dx = L.pos[0] - x, dy = L.pos[1] - y, dz = L.pos[2] - z, d2 = dx * dx + dy * dy + dz * dz; if (d2 > L.range * L.range) continue; const d = Math.sqrt(d2) + 1; if (L.dir && -(dx * L.dir[0] + dy * L.dir[1] + dz * L.dir[2]) / d < 0.05) continue; const nl = nx === null ? 0.5 : (dx * nx + dy * ny + dz * nz) / d; if (nl <= 0 || L.clear && !L.clear(x, y, z)) continue; const k = nl * L.power * Math.pow(1 - d / L.range, 2) / (1 + d2 / 3600); for (let c = 0; c < 3; c++) out[c] += L.color[c] * k; } };
    o = 0; const q4 = [0, 0, 0, 0];
    for (const m of meshes) { const L = m.mesh.geometry.attributes.aLight, A = L.array, P = m.batch.smp, N = m.mesh.geometry.attributes.normal.array;
      for (let v = 0; v < m.batch.count; v++, o++) { const x = P[v * 3], y = P[v * 3 + 1], z = P[v * 3 + 2], nx = N[v * 4] / 127, ny = N[v * 4 + 1] / 127, nz = N[v * 4 + 2] / 127; at(x + nx * 26, y + ny * 20, z + nz * 26, q4); const k = (1.05 - 0.55 * sky[o]) * 0.95; q4[0] *= k; q4[1] *= k; q4[2] *= k; q4[0] += 0.040; q4[1] += 0.042; q4[2] += 0.046; lampAt(x, y, z, nx, ny, nz, q4); for (let c = 0; c < 3; c++) A[v * 4 + c] = Math.min(255, Math.sqrt((q4[c] * Math.PI) / 6) * 255); A[v * 4 + 3] = Math.min(255, sky[o] * 255); }
      L.needsUpdate = true; m.batch.smp = null; }
    probe.sample = (x, y, z) => { const r = [0, 0, 0, 0]; at(x, y, z, r); lampAt(x, y, z, null, 0, 0, r); return r; };
    acc.dispose(); depth.depthTexture.dispose(); depth.dispose(); g.dispose(); mat.dispose(); over.dispose(); done = true;
  }
  return { probe, get done() { return done; }, vertices: nv,
    step(k) { if (done) return true; const rt = gl.getRenderTarget(), ac = gl.autoClear, cc = gl.getClearColor(new THREE.Color()), ca = gl.getClearAlpha(); gl.autoClear = false; gl.setClearColor(0, 0); if (i === 0) { gl.setRenderTarget(acc); gl.clear(); pass(sun, true); }
      for (let q = 0; q < k && i < DIRS; q++, i++) pass(dirs[i], false); if (i >= DIRS) { try { finish(); } catch (e) { console.warn('light bake skipped', e); done = true; } } gl.setRenderTarget(rt); gl.autoClear = ac; gl.setClearColor(cc, ca); return done; } };
}
