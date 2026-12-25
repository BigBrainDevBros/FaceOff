// Smoke clouds and flames. Owner: gunplay.
// A cloud is drawn as a sorted set of soft lobes placed in the same cells that the simulation uses to block sight, so what you
// see is what hides you. One draw call for all clouds, plus one full-screen veil while the camera stands inside one.
import * as THREE from 'three';
import { smokeCells, smokeDensity, smokeFade, smokeGrow, holeRadius } from '../sim/grenades.js';
import { FINISH, PREMULTIPLIED, quad } from './particles.js';

const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

export function createSmoke(scene, texture, light, dense = 1) {
  const MAX = 420, S = 10, data = new Float32Array(MAX * S), buf = new THREE.InstancedInterleavedBuffer(data, S, 1); buf.setUsage(THREE.DynamicDrawUsage); const g = quad(); g.instanceCount = 0;
  g.setAttribute('aPos', new THREE.InterleavedBufferAttribute(buf, 4, 0)); g.setAttribute('aLook', new THREE.InterleavedBufferAttribute(buf, 4, 4)); g.setAttribute('aEdge', new THREE.InterleavedBufferAttribute(buf, 2, 8));
  const U = { uMap: { value: texture }, uSun: { value: light.dir }, uSunColor: { value: light.color }, uSky: { value: light.sky } };
  const m = new THREE.ShaderMaterial({ ...PREMULTIPLIED, uniforms: U,
    vertexShader: `
      attribute vec4 aPos, aLook; attribute vec2 aEdge; varying vec2 vUv; varying vec4 vLook; varying vec3 vSun; varying float vNear, vUp, vFloor; uniform vec3 uSun; // aPos.w size; aLook: angle, light, alpha, tint; aEdge: height in the cloud 0..1, floor height
      void main() { vec4 q = viewMatrix * vec4(aPos.xyz, 1.); float c = cos(aLook.x), s = sin(aLook.x); mat2 R = mat2(c, s, -s, c); vec2 o = R * position.xy * aPos.w; q.xy += o; vFloor = aPos.y + dot(o, vec2(viewMatrix[1][0], viewMatrix[1][1])) - aEdge.y; vUv = position.xy * .5 + .5; vLook = aLook; vec3 sun = (viewMatrix * vec4(uSun, 0.)).xyz; vSun = vec3(sun.xy * R, sun.z); vNear = smoothstep(8., 70., -q.z); vUp = aEdge.x; gl_Position = projectionMatrix * q; }`,
    fragmentShader: `
      uniform sampler2D uMap; uniform vec3 uSunColor, uSky; varying vec2 vUv; varying vec4 vLook; varying vec3 vSun; varying float vNear, vUp, vFloor;
      void main() {
        vec4 t = texture2D(uMap, vUv); float a = t.a * vLook.z * vNear * smoothstep(-1., 13., vFloor); if (a < .006) discard;
        vec2 n = (t.rg - .5) * 3.2; float lit = .42 + .58 * clamp(dot(normalize(vec3(n, .8)), vSun), -1., 1.); float shade = vLook.y * (.75 + .45 * t.b);
        vec3 col = vec3(.82, .82, .82) * vLook.w * (uSky * (.42 + .4 * vUp + .25 * vLook.y) + uSunColor * 1.35 * lit * shade);
        gl_FragColor = vec4(col, 1.); ${FINISH} gl_FragColor = vec4(gl_FragColor.rgb * a, a);
      }` });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 12; mesh.visible = false; scene.add(mesh);
  // the veil covers the screen when the eye is inside
  const vm = new THREE.ShaderMaterial({ ...PREMULTIPLIED, depthTest: false, uniforms: { uA: { value: 0 }, uColor: { value: new THREE.Color() } }, vertexShader: 'void main() { gl_Position = vec4(position.xy, 0., 1.); }', fragmentShader: `uniform float uA; uniform vec3 uColor; void main() { gl_FragColor = vec4(uColor, 1.); ${FINISH} gl_FragColor = vec4(gl_FragColor.rgb * uA, uA); }` });
  const vg = new THREE.PlaneGeometry(2, 2), veil = new THREE.Mesh(vg, vm); veil.frustumCulled = false; veil.renderOrder = 30; veil.visible = false; scene.add(veil);
  const tmp = new THREE.Color(), clouds = new Map(), order = [], pool = Array.from({ length: MAX }, () => ({ d: 0, x: 0, y: 0, z: 0, s: 0, a: 0, l: 0, o: 0, r: 0, u: 0, f: 0 })); let veilA = 0, bright = 1;
  // lobes of one cloud: position, size, how much light reaches them
  function lobes(world, gr) {
    const { x: sx, y: sy, z: sz } = light.dir, c = smokeCells(world, gr.pos), out = [], have = new Set(c.cells.map((q) => q[4])), n = 13, every = dense < 0.75 ? 2 : 1; let top = -1e9, low = 1e9; for (const q of c.cells) { top = Math.max(top, q[1]); low = Math.min(low, q[1]); }
    c.cells.forEach((q, i) => {
      const id = q[4]; let open = 0; for (const s of [1, -1, n, -n, n * n, -n * n]) if (!have.has(id + s)) open++; if (open === 0 && i % 2) return; if (every > 1 && i % 3 === 2) return; // the core needs fewer
      let above = 0; for (let k = 1; k < 7; k++) { const X = Math.round((q[0] + sx * k * 30 - c.origin[0]) / 36), Y = Math.round((q[1] + sy * k * 30 - c.origin[1]) / 36), Z = Math.round((q[2] + sz * k * 30 - c.origin[2]) / 36); if (Math.abs(X) > 6 || Math.abs(Y) > 6 || Math.abs(Z) > 6) break; if (have.has((X + 6) + n * ((Y + 6) + n * (Z + 6)))) above++; } /* cells between this one and the sun */ const j = (k) => (hash(i * 7.3 + k) - 0.5) * 20;
      out.push({ x: q[0] + j(1), y: Math.max(low + 4, q[1] + j(2) * 0.7), z: q[2] + j(3), d: q[3], s: (open ? 44 : 52) + hash(i + 9) * 14, light: Math.exp(-above * 0.34), up: (q[1] - low) / Math.max(1, top - low), floor: low - Math.min(20, low - gr.pos[1] + 2), a: hash(i + 4) * 6.283, spin: (hash(i + 5) - 0.5) * 0.12, tint: 0.95 + hash(i + 6) * 0.1, c });
    });
    return out;
  }
  return {
    mesh, veil,
    update(dt, sim, camera, time, lit) {
      let n = 0; const list = sim.grenades || [], cx = camera.position.x, cy = camera.position.y, cz = camera.position.z, e = camera.matrixWorld.elements; order.length = 0; let any = false;
      for (const gr of list) {
        if (gr.state !== 'smoke') continue; any = true; let L = clouds.get(gr.gid); if (L) bright = L.bright; if (!L) { clouds.set(gr.gid, (L = lobes(sim.world, gr))); const o = L[0].c.origin; L.bright = lit ? lit([o[0], o[1] + 60, o[2]]) : 1; } const grow = smokeGrow(gr), fade = smokeFade(gr), o = L[0] ? L[0].c.origin : gr.pos;
        for (const q of L) {
          if (n >= MAX) break; const k = Math.min(1, Math.max(0, (grow * 1.12 - q.d) / 0.22)); if (k <= 0) continue; const pull = 0.45 + 0.55 * Math.min(1, grow + 0.05); let a = k * fade * 0.94;
          const x = o[0] + (q.x - o[0]) * pull, y = o[1] + (q.y - o[1]) * pull + Math.sin(time * 0.5 + q.a) * 2.5 + (1 - fade) * 14, z = o[2] + (q.z - o[2]) * pull; for (const h of gr.holes || []) { const r = Math.hypot(x - h.pos[0], y - h.pos[1], z - h.pos[2]), R = holeRadius(h); if (R > 1) a *= Math.min(1, Math.max(0, (r - R * 0.75) / 30)); } if (a < 0.02) continue;
          const p = pool[n++]; p.x = x; p.y = y; p.z = z; p.s = q.s * (0.55 + 0.45 * k) * (1 + (1 - fade) * 0.35); p.a = q.a + q.spin * time; p.l = q.light; p.o = a; p.r = q.tint * L.bright; p.u = q.up; p.f = q.floor; p.d = -(e[8] * (x - cx) + e[9] * (y - cy) + e[10] * (z - cz)); order.push(p);
        }
      }
      if (!any && clouds.size) clouds.clear(); else for (const id of clouds.keys()) if (!list.some((q) => q.gid === id)) clouds.delete(id);
      order.sort((a, b) => b.d - a.d); let w = 0; for (const p of order) { if (p.d < -40) continue; const i = w++ * S; data[i] = p.x; data[i + 1] = p.y; data[i + 2] = p.z; data[i + 3] = p.s; data[i + 4] = p.a; data[i + 5] = p.l; data[i + 6] = p.o; data[i + 7] = p.r; data[i + 8] = p.u; data[i + 9] = p.f; }
      g.instanceCount = w; mesh.visible = w > 0; if (w) { buf.clearUpdateRanges(); buf.addUpdateRange(0, w * S); buf.needsUpdate = true; }
      let target = 0; if (any) { const D = [[0, 0, 0], [14, 0, 0], [-14, 0, 0], [0, 0, 14], [0, 0, -14], [0, 12, 0]]; for (const q of D) target += smokeDensity(sim, [cx + q[0], cy + q[1], cz + q[2]]) / D.length; }
      veilA += (target - veilA) * (1 - Math.exp(-dt / 0.06)); veil.visible = veilA > 0.01; vm.uniforms.uA.value = Math.min(0.93, veilA); vm.uniforms.uColor.value.setRGB(0.8, 0.81, 0.82).multiply(U.uSky.value).multiplyScalar(0.75).add(tmp.setRGB(0.3, 0.3, 0.3).multiply(U.uSunColor.value)).multiplyScalar(bright);
    },
    dispose() { scene.remove(mesh); scene.remove(veil); g.dispose(); m.dispose(); vg.dispose(); vm.dispose(); },
  };
}

export function createFire(scene, texture) {
  const MAX = 150, S = 8, data = new Float32Array(MAX * S), buf = new THREE.InstancedInterleavedBuffer(data, S, 1); buf.setUsage(THREE.DynamicDrawUsage); const g = quad(); g.instanceCount = 0;
  g.setAttribute('aPos', new THREE.InterleavedBufferAttribute(buf, 4, 0)); g.setAttribute('aLook', new THREE.InterleavedBufferAttribute(buf, 4, 4));
  const m = new THREE.ShaderMaterial({ ...PREMULTIPLIED, uniforms: { uMap: { value: texture }, uTime: { value: 0 } },
    vertexShader: `
      attribute vec4 aPos, aLook; varying vec2 vUv; varying vec3 vL; // aPos.w height; aLook: width, seed, strength
      void main() { vec3 f = aPos.xyz - cameraPosition; f.y = 0.; f = normalize(f); vec3 r = vec3(-f.z, 0., f.x); vec3 p = aPos.xyz + r * position.x * aLook.x + vec3(0., (position.y * .5 + .36) * aPos.w, 0.); vUv = position.xy * .5 + .5; vL = aLook.yzw; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.); }`,
    fragmentShader: `
      uniform sampler2D uMap; uniform float uTime; varying vec2 vUv; varying vec3 vL;
      void main() {
        float y = vUv.y, x = vUv.x * 2. - 1.; vec2 w = texture2D(uMap, vec2(vUv.x * .5 + vL.x, y * .5 - uTime * .7 + vL.x * 3.)).rg; x += (w.g - .5) * y * .9;
        float n = texture2D(uMap, vec2(x * .34 + vL.x, y * .42 - uTime * .95 + vL.x * 7.)).r * .75 + texture2D(uMap, vec2(x * .7 - vL.x, y * .8 - uTime * 1.7)).g * .45;
        float v = clamp((n * 1.75 - .38 - y * 1.05 - x * x * 1.25 + .1 * vL.y) * 1.25, 0., 1.) * vL.y * (1. - smoothstep(.82, 1., y)) * (1. - smoothstep(.75, 1., abs(vUv.x * 2. - 1.))); if (v < .01) discard;
        vec3 col = mix(vec3(.5, .05, .008), vec3(1.25, .3, .03), smoothstep(.06, .4, v)); col = mix(col, vec3(1.9, .82, .16), smoothstep(.42, .85, v)); col = mix(col, vec3(2.3, 1.5, .6), smoothstep(.85, 1., v));
        gl_FragColor = vec4(col, 1.); ${FINISH} float a = smoothstep(0., .34, v) * .88 * smoothstep(.02, .34, y); gl_FragColor = vec4(gl_FragColor.rgb * a, a * .86);
      }` });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 14; mesh.visible = false; scene.add(mesh); const L = [];
  return {
    mesh,
    update(sim, camera, time) {
      let n = 0; L.length = 0; for (const f of sim.grenades || []) { if (f.state !== 'fire') continue; const out = Math.min(1, (f.time - f.t) / 0.9); f.pts.forEach((p, i) => { const on = Math.min(1, Math.max(0, (f.t - p[3]) / 0.35)) * out; if (on <= 0) return; for (let k = 0; k < 2 && L.length < MAX; k++) { const s = i * 3.7 + k * 11.3 + (f.gid % 97), x = p[0] + (hash(s) - 0.5) * 34, z = p[2] + (hash(s + 1) - 0.5) * 34, h = (34 + hash(s + 2) * 42) * (0.8 + 0.2 * Math.sin(time * 5 + s)) * (0.4 + 0.6 * on); L.push([x, p[1], z, h, 19 + hash(s + 3) * 11, hash(s + 4), on, (x - camera.position.x) ** 2 + (z - camera.position.z) ** 2]); } }); }
      L.sort((a, b) => b[7] - a[7]); for (const q of L) data.set(q.slice(0, 7), n++ * S); g.instanceCount = n; mesh.visible = n > 0; m.uniforms.uTime.value = time; if (n) buf.needsUpdate = true;
    },
    dispose() { scene.remove(mesh); g.dispose(); m.dispose(); },
  };
}
