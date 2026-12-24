// Bullet holes, scorch marks and blood on the walls: one instanced, lit draw call with a ring buffer. Owner: gunplay.
import * as THREE from 'three';

export function createDecals(scene, texture, capacity = 220) {
  const g = new THREE.InstancedBufferGeometry(), plane = new THREE.PlaneGeometry(1, 1); g.setIndex(plane.index); g.setAttribute('position', plane.attributes.position); g.setAttribute('normal', plane.attributes.normal); g.setAttribute('uv', plane.attributes.uv);
  const look = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2); g.setAttribute('aLook', look); // sheet cell, alpha
  const m = new THREE.MeshLambertMaterial({ map: texture, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = 'attribute vec2 aLook; varying float vShow;\n' + s.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = (vec2(mod(aLook.x, 4.), 3. - floor(aLook.x / 4.)) + uv * .99 + .005) / 4.; vShow = aLook.y;');
    s.fragmentShader = 'varying float vShow;\n' + s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a *= vShow;');
  };
  const mesh = new THREE.InstancedMesh(g, m, capacity); mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.count = 0; mesh.frustumCulled = false; mesh.renderOrder = 5; mesh.receiveShadow = true; scene.add(mesh);
  let head = 0; const C = new THREE.Color(), M = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3(), R = new THREE.Quaternion();
  const slots = new Float32Array(capacity); // when each one was made, to fade the oldest
  return {
    mesh,
    /** Puts a mark on a surface. o: { cell, size, alpha, angle, color, along: direction of the long side, long: its factor } */
    add(pos, n, o) {
      Z.set(n[0], n[1], n[2]); if (o.along) { X.set(o.along[0], o.along[1], o.along[2]).addScaledVector(Z, -X.dot(Z)); if (X.lengthSq() < 1e-4) X.set(1, 0, 0).addScaledVector(Z, -Z.x); X.normalize(); } else { X.set(Math.abs(n[1]) > 0.8 ? 1 : 0, Math.abs(n[1]) > 0.8 ? 0 : 1, 0); X.crossVectors(X, Z).normalize(); }
      Y.crossVectors(Z, X); Q.setFromRotationMatrix(M.makeBasis(X, Y, Z)); if (!o.along) Q.multiply(R.setFromAxisAngle(P.set(0, 0, 1), o.angle ?? Math.random() * 6.283)); const lift = 0.04 + (head % 16) * 0.004;
      P.set(pos[0] + n[0] * lift, pos[1] + n[1] * lift, pos[2] + n[2] * lift); mesh.setMatrixAt(head, M.compose(P, Q, S.set(o.size * (o.long || 1), o.size, 1))); look.setXY(head, o.cell, o.alpha ?? 1); const c = o.color; mesh.setColorAt(head, c ? C.setRGB(c[0], c[1], c[2]) : C.setRGB(1, 1, 1)); mesh.instanceColor.needsUpdate = true; slots[head] = o.alpha ?? 1; look.needsUpdate = true; mesh.instanceMatrix.needsUpdate = true;
      head = (head + 1) % capacity; mesh.count = Math.min(capacity, Math.max(mesh.count, head || capacity)); if (mesh.count === capacity) for (let i = 0; i < 6; i++) { const k = (head + i) % capacity; look.setY(k, slots[k] * i / 6); } // the oldest ones fade before they are reused
    },
    clear() { head = 0; mesh.count = 0; }, dispose() { scene.remove(mesh); mesh.dispose(); g.dispose(); m.dispose(); },
  };
}
