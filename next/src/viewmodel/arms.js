// Two arms for the first-person view: skinned hands on forearms whose elbows are solved from fixed shoulders. Owner: models.
import * as THREE from 'three';
import { createHand, lerpPose, RELAX } from './hand.js';
import { elbow } from './spring.js';
const SHOULDER = { right: new THREE.Vector3(0.2, -0.23, 0.08), left: new THREE.Vector3(-0.17, -0.25, -0.02) }, POLE = { right: new THREE.Vector3(0.55, -1, 0.1), left: new THREE.Vector3(-0.95, -0.8, 0.2) };
export function createArms(team = 0) {
  const right = createHand(false, team), left = createHand(true, team), root = new THREE.Group(), e = new THREE.Vector3(), q = new THREE.Quaternion(); root.add(right.group, left.group);
  return { root, right, left, setTeam(t) { right.setTeam(t); left.setTeam(t); },
    // wrist transform in camera space plus a finger pose
    place(hand, p, quat, pose) { const h = hand === 'left' ? left : right; h.group.position.copy(p); h.group.quaternion.copy(quat); elbow(SHOULDER[hand], p, 0.3, 0.27, POLE[hand], e); e.sub(p).applyQuaternion(q.copy(quat).invert()); h.set(pose, e); },
    dispose() { right.dispose(); left.dispose(); } };
}
export { lerpPose, RELAX };
