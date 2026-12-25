// Ejected cases: a small pool of brass that falls, bounces once or twice and lies there for a while. Owner: gunplay.
import * as THREE from 'three';

export function createShells(scene, world, capacity = 28) {
  const g = new THREE.LatheGeometry([[0, -0.9], [0.2, -0.9], [0.2, -0.8], [0.16, -0.76], [0.19, -0.7], [0.19, 0.45], [0.12, 0.62], [0.12, 0.9], [0.09, 0.9], [0.09, 0.5]].map((p) => new THREE.Vector2(...p)), 10);
  const m = new THREE.MeshStandardMaterial({ color: '#b08a48', metalness: 0.7, roughness: 0.42, emissive: '#1d1406', side: THREE.DoubleSide }), mesh = new THREE.InstancedMesh(g, m, capacity); mesh.frustumCulled = false; mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(mesh);
  const L = Array.from({ length: capacity }, () => ({ t: 1e9, p: new THREE.Vector3(), v: new THREE.Vector3(), q: new THREE.Quaternion(), w: new THREE.Vector3(), s: 1, floor: 0, rest: true })), M = new THREE.Matrix4(), D = new THREE.Quaternion(), S = new THREE.Vector3(), flat = new THREE.Quaternion(), A = new THREE.Vector3(); let head = 0, busy = 0;
  const zero = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < capacity; i++) mesh.setMatrixAt(i, zero); mesh.visible = false;
  return {
    mesh, add(pos, vel, size) {
      const s = L[head]; head = (head + 1) % capacity; s.t = 0; s.p.set(...pos); s.v.set(...vel); s.s = size * 0.8; s.rest = false; s.q.setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6)); s.w.set(Math.random() * 30 - 15, Math.random() * 20 - 10, Math.random() * 30 - 15); const h = world.ray(pos, [0, -1, 0], 400); s.floor = h ? h.pos[1] + 0.2 * size : -1e6; busy = 1; mesh.visible = true;
    },
    update(dt) {
      if (!busy) return; busy = 0;
      for (let i = 0; i < capacity; i++) {
        const s = L[i]; if (s.t > 9) continue; s.t += dt; busy++;
        if (!s.rest) { s.v.y -= 800 * dt; s.p.addScaledVector(s.v, dt); const w = s.w.length(); if (w > 0.01) s.q.premultiply(D.setFromAxisAngle(A.copy(s.w).divideScalar(w), w * dt)); if (s.p.y < s.floor) { s.p.y = s.floor; if (Math.abs(s.v.y) > 60) { s.v.y *= -0.32; s.v.x *= 0.55; s.v.z *= 0.55; s.w.multiplyScalar(0.6); } else { s.rest = true; flat.setFromEuler(new THREE.Euler(Math.PI / 2, 0, Math.random() * 6.283, 'YXZ')); s.q.copy(flat); } } }
        const k = s.s * (s.t > 8 ? Math.max(0, 9 - s.t) : 1); mesh.setMatrixAt(i, s.t > 9 ? zero : M.compose(s.p, s.q, S.set(k, k, k)));
      }
      mesh.instanceMatrix.needsUpdate = true; if (!busy) mesh.visible = false;
    },
    dispose() { scene.remove(mesh); mesh.dispose(); g.dispose(); m.dispose(); },
  };
}
