// Particles and tracers that live on the GPU: written once when they are born, moved by the vertex shader. Owner: gunplay.
// One draw call for all particles (additive and covering ones share premultiplied blending) and one for all tracers.
import * as THREE from 'three';

const STRIDE = 24;
const quad = () => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); g.setIndex([0, 1, 2, 0, 2, 3]); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9); return g; };
const PREMULTIPLIED = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
// colours are tone mapped first and multiplied with alpha afterwards, so the result is the same with and without a post chain
export const FINISH = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
export { PREMULTIPLIED, quad };

export function createParticles(scene, texture, capacity = 1400) {
  const data = new Float32Array(capacity * STRIDE), buf = new THREE.InstancedInterleavedBuffer(data, STRIDE, 1); buf.setUsage(THREE.DynamicDrawUsage);
  const g = quad(); g.instanceCount = capacity; const at = (name, n, o) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(buf, n, o));
  at('aPos', 3, 0); at('aVel', 3, 3); at('aTime', 4, 6); at('aLook', 4, 10); at('aColor', 4, 14); at('aKind', 4, 18); at('aMore', 2, 22);
  const m = new THREE.ShaderMaterial({
    ...PREMULTIPLIED, uniforms: { uTime: { value: 0 }, uMap: { value: texture }, uMuzzle: { value: new THREE.Vector3() } },
    vertexShader: `
      attribute vec3 aPos, aVel; attribute vec4 aTime, aLook, aColor, aKind; attribute vec2 aMore; // aTime: birth, life, drag, gravity; aLook: size0, size1, angle, spin; aKind: cell, stretch, additive, fade power; aMore: floor height, 1 = hangs on the muzzle
      uniform float uTime; uniform vec3 uMuzzle; varying vec2 vUv; varying vec4 vColor; varying float vAdd, vGround;
      void main() {
        float t = uTime - aTime.x, k = t / aTime.y; if (k < 0. || k >= 1.) { gl_Position = vec4(2., 2., 2., 1.); return; }
        float d = aTime.z, e = d > 0. ? (1. - exp(-d * t)) / d : t; vec3 p = aPos + aVel * e, v = aVel * exp(-d * t); float fall = d > 0. ? (t - e) / d : .5 * t * t; p.y -= aTime.w * fall; v.y -= aTime.w * e;
        if (aMore.y > .5) p += uMuzzle; else if (p.y < aMore.x) { p.y = aMore.x; v.y = 0.; }
        float s = mix(aLook.x, aLook.y, 1. - (1. - k) * (1. - k)); vec4 q = viewMatrix * vec4(p, 1.); vec2 c = position.xy, was = q.xy;
        if (aKind.y > 0.) { vec3 w = (viewMatrix * vec4(v, 0.)).xyz; vec2 ax = w.xy - q.xy * (w.z / min(q.z, -1.)); float l = length(ax); ax = l > 1e-3 ? ax / l : vec2(1., 0.); q.xy += ax * c.x * (s + l * aKind.y) + vec2(-ax.y, ax.x) * c.y * s; }
        else { float a = aLook.z + aLook.w * t, cs = cos(a), sn = sin(a); q.xy += mat2(cs, sn, -sn, cs) * c * s; }
        vGround = s > 4. && aMore.x > -1e5 ? (p.y - aMore.x + dot(q.xy - was, vec2(viewMatrix[1][0], viewMatrix[1][1]))) / (s * .3) : 1.; // big puffs end softly at the floor
        gl_Position = projectionMatrix * q; float cell = aKind.x; vUv = (vec2(mod(cell, 4.), 3. - floor(cell / 4.)) + c * .496 + .5) / 4.;
        float near = aMore.y > .5 ? 1. : smoothstep(5., 26., -q.z); vColor = vec4(aColor.rgb, aColor.a * (1. - pow(k, aKind.w)) * near); vAdd = aKind.z;
      }`,
    fragmentShader: `
      uniform sampler2D uMap; varying vec2 vUv; varying vec4 vColor; varying float vAdd, vGround;
      void main() { vec4 t = texture2D(uMap, vUv); float a = t.a * vColor.a * smoothstep(0., 1., vGround); if (a < .004) discard; gl_FragColor = vec4(vColor.rgb * t.rgb, 1.); ${FINISH} gl_FragColor = vec4(gl_FragColor.rgb * a, a * (1. - vAdd)); }`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 20; mesh.visible = false; scene.add(mesh);
  let head = 0, lo = capacity, hi = -1, last = 0, now = 0;
  return {
    mesh,
    /** o: { life, drag, gravity, size, size2, angle, spin, color:[r,g,b], alpha, cell, stretch, add, fade, floor, muzzle, delay } */
    add(x, y, z, vx, vy, vz, o) {
      const i = head * STRIDE, c = o.color; head = (head + 1) % capacity; const born = now + (o.delay || 0), life = o.life;
      data[i] = x; data[i + 1] = y; data[i + 2] = z; data[i + 3] = vx; data[i + 4] = vy; data[i + 5] = vz; data[i + 6] = born; data[i + 7] = life; data[i + 8] = o.drag || 0; data[i + 9] = o.gravity || 0;
      data[i + 10] = o.size; data[i + 11] = o.size2 ?? o.size; data[i + 12] = o.angle ?? Math.random() * 6.283; data[i + 13] = o.spin || 0; data[i + 14] = c[0]; data[i + 15] = c[1]; data[i + 16] = c[2]; data[i + 17] = o.alpha ?? 1;
      data[i + 18] = o.cell; data[i + 19] = o.stretch || 0; data[i + 20] = o.add ?? 0; data[i + 21] = o.fade || 1; data[i + 22] = o.floor ?? -1e6; data[i + 23] = o.muzzle ? 1 : 0;
      const s = i / STRIDE; if (s < lo) lo = s; if (s > hi) hi = s; last = Math.max(last, born + life);
    },
    update(time, muzzle) {
      now = time; m.uniforms.uTime.value = time; if (muzzle) m.uniforms.uMuzzle.value.set(muzzle[0], muzzle[1], muzzle[2]); mesh.visible = time < last || hi >= 0;
      if (hi >= 0) { buf.clearUpdateRanges(); buf.addUpdateRange(lo * STRIDE, (hi - lo + 1) * STRIDE); buf.needsUpdate = true; lo = capacity; hi = -1; }
    },
    clear() { for (let i = 0; i < capacity; i++) data[i * STRIDE + 6] = -1e6; lo = 0; hi = capacity - 1; last = 0; },
    dispose() { scene.remove(mesh); g.dispose(); m.dispose(); },
  };
}

const TS = 12;
export function createTracers(scene, capacity = 64) {
  const data = new Float32Array(capacity * TS), buf = new THREE.InstancedInterleavedBuffer(data, TS, 1); buf.setUsage(THREE.DynamicDrawUsage); const g = quad(); g.instanceCount = capacity;
  g.setAttribute('aFrom', new THREE.InterleavedBufferAttribute(buf, 4, 0)); g.setAttribute('aTo', new THREE.InterleavedBufferAttribute(buf, 4, 4)); g.setAttribute('aLine', new THREE.InterleavedBufferAttribute(buf, 4, 8));
  const m = new THREE.ShaderMaterial({
    ...PREMULTIPLIED, uniforms: { uTime: { value: 0 }, uPixel: { value: 0.002 } },
    vertexShader: `
      attribute vec4 aFrom, aTo, aLine; uniform float uTime, uPixel; varying vec2 vP; varying vec4 vC; // aFrom.w birth, aTo.w speed (0 = the whole line at once), aLine: length or life, width, brightness, warmth
      void main() {
        float t = uTime - aFrom.w, L = distance(aFrom.xyz, aTo.xyz), h = L, b = 0., f = 1.; vec3 d = (aTo.xyz - aFrom.xyz) / max(L, .001);
        if (t < 0. || aLine.z <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; }
        if (aTo.w > 0.) { h = min(L, t * aTo.w + aLine.x * .6); b = t * aTo.w - aLine.x * .4; if (b >= L) { gl_Position = vec4(2., 2., 2., 1.); return; } b = max(b, 0.); } else { f = 1. - t / aLine.x; if (f <= 0.) { gl_Position = vec4(2., 2., 2., 1.); return; } }
        vec4 A = viewMatrix * vec4(aFrom.xyz + d * b, 1.), B = viewMatrix * vec4(aFrom.xyz + d * h, 1.); // keep both ends in front of the eye
        if (A.z > -2.) A = mix(A, B, clamp((A.z + 2.) / max(A.z - B.z, 1e-4), 0., 1.)); if (B.z > -2.) B = mix(B, A, clamp((B.z + 2.) / max(B.z - A.z, 1e-4), 0., 1.));
        vec2 a = B.xy / -B.z - A.xy / -A.z; float l = length(a); a = l > 1e-5 ? a / l : vec2(1., 0.); vec4 q = position.x < 0. ? A : B; float real = aLine.y, w = max(real, -q.z * uPixel * 1.6); q.xy += vec2(-a.y, a.x) * position.y * w;
        gl_Position = projectionMatrix * q; vP = vec2(position.x * .5 + .5, position.y); vC = vec4(mix(vec3(.85, .92, 1.), vec3(1., .72, .36), aLine.w), aLine.z * f * f * mix(1., real / w, .6)); if (aTo.w <= 0.) vP.x = -1.;
      }`,
    fragmentShader: `
      varying vec2 vP; varying vec4 vC;
      void main() { float a = exp(-vP.y * vP.y * 4.) * (vP.x < 0. ? .5 : smoothstep(0., .75, vP.x) * (1. - smoothstep(.94, 1., vP.x))) * vC.a; gl_FragColor = vec4(vC.rgb * (1. + 1.5 * exp(-vP.y * vP.y * 14.)), 1.); ${FINISH} gl_FragColor = vec4(gl_FragColor.rgb * a, 0.); }`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 21; mesh.visible = false; scene.add(mesh); let head = 0, now = 0, last = 0, dirty = false;
  return {
    mesh,
    /** speed 0 = a line that fades for `len` seconds */
    add(a, b, { speed = 11000, len = 170, width = 0.45, bright = 1, warm = 1 } = {}) { data.set([a[0], a[1], a[2], now, b[0], b[1], b[2], speed, len, width, bright, warm], head * TS); head = (head + 1) % capacity; dirty = true; last = Math.max(last, now + (speed ? (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) + len) / speed : len)); },
    update(time, camera, height) { now = time; m.uniforms.uTime.value = time; m.uniforms.uPixel.value = 2 * Math.tan(camera.fov * Math.PI / 360) / Math.max(1, height); mesh.visible = time < last || dirty; if (dirty) { buf.needsUpdate = true; dirty = false; } },
    clear() { data.fill(0); dirty = true; }, dispose() { scene.remove(mesh); g.dispose(); m.dispose(); },
  };
}
