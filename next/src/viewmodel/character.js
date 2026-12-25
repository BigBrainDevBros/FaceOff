// Third-person operator: one skinned body, a weapon held by both hands with two-bone IK, procedural gait, light ragdoll. World units. Owner: models.
// The joints follow the hit capsules in src/sim/hitboxes.js, so what you see is what you can hit.
import * as THREE from 'three';
import { bodyGeometry, BIND, B, NB, LEN } from './body.js';
import { materials } from './materials.js';
import { buildWeapon, modelId } from './weapons.js';
import { gripsFor } from './grips.js';
import { posedHandSoup, RELAX, LOOKS } from './hand.js';
import { toGeometry } from './geo.js';
import { Spring, keys, handTrack, smooth, basis } from './spring.js';
import { RELOAD, SWING, familyOf } from './clips.js';
import { HITBOX_DIMS } from '../sim/hitboxes.js';
import { clamp, lerp } from '../shared.js';

const V3 = THREE.Vector3, Q4 = THREE.Quaternion, v3 = (a) => new V3(a[0], a[1], a[2]), IN = 1 / 0.0254, N = HITBOX_DIMS.nodes, PV = HITBOX_DIMS.pivot;
const HAND = new Map(), KNIFE_Q = basis([-0.25, 0.8, -0.55], [0.1, 0.5, 0.8]);
function handGeo(id, side, team) { // hand frozen in its grip, metres, merged into one small mesh
  const key = id + side + team; if (!HAND.has(key)) { const g = gripsFor(id)[side], c = new THREE.Color(LOOKS[team].glove).multiplyScalar(0.7); HAND.set(key, toGeometry(posedHandSoup(g ? g.pose : RELAX, side === 'left', 0.0096, [c.r, c.g, c.b]))); } return HAND.get(key);
}
const HOLD = { rifle: [3.5, -3.1, 10.6], pistol: [0.9, 0.2, 19], knife: [6, -4.5, 12.5], grenade: [7.6, -2.2, 10.5] };
const M0 = new THREE.Matrix4();
// rotation that carries the frame (axis a, side b) onto (axis c, side d)
const frame = (a, b, out) => { const y = FA.copy(a).normalize(), x = FB.copy(b).addScaledVector(y, -b.dot(y)).normalize(), z = FC.crossVectors(x, y); return out.setFromRotationMatrix(M0.makeBasis(x, y, z)); };
const FA = new V3(), FB = new V3(), FC = new V3(), Q0 = new Q4(), Q1 = new Q4();
const orient = (a, b, c, d, out) => { frame(a, b, Q0); frame(c, d, Q1); return out.copy(Q1).multiply(Q0.invert()); };
const XR = new V3(1, 0, 0), UP = new V3(0, 1, 0), FWD = new V3(0, 0, -1), BACK = new V3(0, 0, 1);

export function createCharacter(renderer, team = 0) {
  team = team ? 1 : 0; const M = materials(), group = new THREE.Group(), bones = Array.from({ length: NB }, () => new THREE.Bone()), A = {}; // A = bind anchors
  const set = (i, p) => { A[i] = v3(p); bones[i].position.copy(A[i]); group.add(bones[i]); };
  set(B.pelvis, BIND.pelvis); set(B.waist, BIND.waist); set(B.chest, BIND.chest); set(B.neck, BIND.neck); set(B.head, BIND.head);
  for (const [s, u, t] of [['L', B.upL, B.thL], ['R', B.upR, B.thR]]) { const a = BIND['arm' + s], l = BIND['leg' + s]; set(u, a[0]); set(u + 1, a[1]); set(u + 2, a[1]); set(t, l[0]); set(t + 1, l[1]); set(t + 2, l[1]); set(t + 3, l[2]); }
  const mesh = new THREE.SkinnedMesh(bodyGeometry(team), [M.cloth, M.lod]); mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; group.add(mesh); group.updateMatrixWorld(true); mesh.bind(new THREE.Skeleton(bones), mesh.matrixWorld);
  const arms = new THREE.Group(); arms.scale.setScalar(IN); group.add(arms); const wpn = new THREE.Group(), hR = new THREE.Mesh(undefined, M.lod), hL = new THREE.Mesh(undefined, M.lod); hR.castShadow = hL.castShadow = true; arms.add(wpn, hR, hL); renderer.scene.add(group);
  let id = '', model = null, G = null, fam = 'rifle', phase = 0, gait = 0, fy = null, stepping = false, stepT = 0, air = 0, clip = null, clipT = 0, clipDur = 1, dead = null, last = null, yawV = 0, swing = 'b', lastYaw = 0, visId = '';
  const kick = new Spring(3, 5, 0.6), flinch = new Spring(3, 2.6, 0.5), dip = new Spring(1, 2.4, 0.6), dirL = new V3(0, 0, -1);
  const T = Array.from({ length: 24 }, () => new V3()), J = {}; for (const k of ['pelvis', 'waist', 'chest', 'neck', 'head', 'shL', 'shR', 'elL', 'elR', 'haL', 'haR', 'hipL', 'hipR', 'knL', 'knR', 'anL', 'anR']) J[k] = new V3();
  const q1 = new Q4(), q2 = new Q4(), q3 = new Q4(), eul = new THREE.Euler(0, 0, 0, 'YXZ'), up = new V3(), rt = new V3(), LH = { p: new V3(), q: new Q4(), pose: RELAX }, wM = { p: new V3(), q: new Q4() }, muzzlePt = new V3();

  // hit-box joint in the group's frame: x right, y up, z back
  const node = (n, k, pitch, out) => { const q = N[n], s = q.stand, d = q.duck; let r = lerp(s[0], d[0], k), u = lerp(s[1], d[1], k), f = lerp(s[2], d[2], k); if (q.bend) { const pu = lerp(PV.stand[1], PV.duck[1], k), pf = lerp(PV.stand[2], PV.duck[2], k), a = clamp(pitch, -1.2, 1.2) * q.bend, c = Math.cos(a), sn = Math.sin(a), du = u - pu, df = f - pf; u = pu + du * c + df * sn; f = pf + df * c - du * sn; } return out.set(r, u, -f); };
  const mid = (a, b, k, p, out) => { node(a, k, p, T[20]); node(b, k, p, T[21]); return out.addVectors(T[20], T[21]).multiplyScalar(0.5); };
  // two-bone limb: writes joint positions j (middle) and sets bones [first, half, second]
  function limb(root, end, l1, l2, pole, j, b, bindA, side0) {
    const d = T[10].subVectors(end, root), L0 = d.length(), L = Math.min(L0, (l1 + l2) * 0.998); d.multiplyScalar(1 / (L0 || 1)); if (L < L0) end.copy(root).addScaledVector(d, L);
    const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)), p = T[11].copy(pole).addScaledVector(d, -pole.dot(d)).normalize(); j.copy(root).addScaledVector(d, x).addScaledVector(p, h); pose3(root, j, end, p, b, bindA, side0);
  }
  function pose3(root, j, end, p, b, bindA, side0) { const s = T[13].copy(p); bones[b].position.copy(root); orient(bindA[0], side0, T[12].subVectors(j, root), s, bones[b].quaternion); bones[b + 2].position.copy(j); orient(bindA[1], side0, T[12].subVectors(end, j), s, bones[b + 2].quaternion); bones[b + 1].position.copy(j); bones[b + 1].quaternion.copy(bones[b].quaternion).slerp(bones[b + 2].quaternion, 0.5); }
  const armDir = { L: [v3(BIND.armL[1]).sub(v3(BIND.armL[0])).normalize(), null], R: [v3(BIND.armR[1]).sub(v3(BIND.armR[0])).normalize(), null] }; armDir.L[1] = armDir.L[0]; armDir.R[1] = armDir.R[0]; const legDir = [new V3(0, -1, 0), new V3(0, -1, 0)];
  // pelvis..head from joints; right vectors decide the twist
  function spine(hipR, shR, headQ) {
    up.subVectors(J.chest, J.pelvis); orient(UP, XR, up, hipR, bones[B.pelvis].quaternion); bones[B.pelvis].position.copy(J.pelvis);
    rt.addVectors(hipR, shR); orient(UP, XR, up.subVectors(J.chest, J.pelvis), rt, bones[B.waist].quaternion); bones[B.waist].position.copy(J.waist);
    orient(UP, XR, up.subVectors(J.neck, J.waist), shR, bones[B.chest].quaternion); bones[B.chest].position.copy(J.chest); bones[B.head].position.copy(J.head); bones[B.head].quaternion.copy(headQ); bones[B.neck].position.copy(J.neck); bones[B.neck].quaternion.copy(bones[B.chest].quaternion).slerp(headQ, 0.5);
  }
  function equip(mid) { id = mid; if (model) wpn.remove(model); model = buildWeapon(mid, { lod: 1 }); model.traverse((o) => { o.castShadow = true; }); wpn.add(model); G = gripsFor(mid); fam = familyOf(mid); hR.geometry = handGeo(mid, 'right', team); hL.geometry = handGeo(mid, 'left', team); clip = null; }

  const anchors = Array.from({ length: 4 }, () => ({ p: new V3(), q: new Q4(), pose: RELAX }));
  const anchor = (k, i) => { const a = anchors[i], g = G[k[1]]; if (k[1] === 'belt' || !g) { a.p.set(-3.6, J.waist.y + 1.5, -7).multiplyScalar(1 / IN).sub(wM.p).applyQuaternion(q3.copy(wM.q).invert()); a.q.copy(basis([0.55, -0.2, -0.8], [-0.7, 0.2, -0.6], q2)).premultiply(q3); return a; } a.p.copy(g.p); a.q.copy(g.q); if (k.length > 2) { a.p.x += k[2]; a.p.y += k[3]; a.p.z += k[4]; } return a; };

  function die(e, p) { const vel = p && p.vel ? v3(p.vel).multiplyScalar(0.55) : new V3(), d = e && e.dir ? v3(e.dir) : new V3(0, 0, 0), hit = e && e.pos ? v3(e.pos) : null; dead = { t: 0, e, vel, d, hit, P: null }; }

  const api = { group, mesh, team,
    onEvent(e, ctx, pid) {
      if (e.id !== pid) return;
      if (e.t === 'shot') { const s = fam === 'pistol' ? 1.6 : id === 'awp' ? 2.4 : id === 'nova' || id === 'ssg08' ? 2 : 1; kick.v[0] += 26 * s; kick.v[1] += 1.1 * s; if (clip && clip.kind === 'reload') clip = null; }
      else if (e.t === 'reload' && RELOAD[modelId(e.weapon)]) { clip = { ...RELOAD[modelId(e.weapon)].full, kind: 'reload' }; clipT = 0; clipDur = e.dur; }
      else if (e.t === 'reloadcancel') clip = null;
      else if (e.t === 'swing') { swing = swing === 'a' ? 'b' : 'a'; const c = e.heavy ? SWING.stab : SWING[swing]; clip = { gun: c.gun, kind: 'swing' }; clipT = 0; clipDur = c.dur; }
      else if (e.t === 'draw') { clip = { gun: [[0, 0, -0.16, 0.08, -0.8, 0, 0], [0.45, 0, 0.004, 0, 0.03, 0, 0], [1, 0, 0, 0, 0, 0, 0]], kind: 'draw' }; clipT = 0; clipDur = Math.max(0.3, e.dur * 0.8); }
      else if (e.t === 'pin') { clip = { gun: [[0, 0, 0, 0, 0, 0, 0], [1, 0.05, 0.16, 0.2, 0.6, 0, 0]], kind: 'pin', hold: true }; clipT = 0; clipDur = 0.3; }
      else if (e.t === 'throw') { clip = { gun: [[0, 0.05, 0.16, 0.2, 0.6, 0, 0], [0.35, -0.05, 0.2, -0.25, -0.6, 0, 0], [1, -0.05, -0.1, 0, 0, 0, 0]], kind: 'throw' }; clipT = 0; clipDur = 0.35; }
      else if (e.t === 'land') dip.v[0] -= clamp((e.speed || 200) / 200, 0.3, 2.4) * 34;
      else if (e.t === 'hurt' && e.dir) { // push away from the bullet, in the body's frame
        const c = Math.cos(yawV), s = Math.sin(yawV), x = e.dir[0] * c - e.dir[2] * s, z = e.dir[0] * s + e.dir[2] * c, k = clamp((e.dmg || 20) / 40, 0.4, 1.6) * (e.group === 'head' ? 1.5 : e.group === 'leg' ? 0.5 : 1), si = e.pos && last ? clamp(((e.pos[0] - last.pos[0]) * c - (e.pos[2] - last.pos[2]) * s) / 6, -1, 1) : 0; flinch.v[0] += z * 2.6 * k; flinch.v[2] -= x * 2.6 * k; flinch.v[1] += si * z * 2.2 * k; }
      else if (e.t === 'death') die(e, last);
    },
    update(dt, p, ctx) {
      last = p; dt = Math.min(dt || 0, 0.1); const world = ctx && ctx.sim && ctx.sim.world;
      if (!p.alive) { if (!dead) die(null, p); ragdoll(dt, world); return; }
      if (dead) { dead = null; fy = null; wpn.visible = true; kick.reset(); flinch.reset(); dip.reset(); clip = null; arms.add(wpn); }
      group.visible = true; group.position.set(p.pos[0], p.pos[1], p.pos[2]); group.rotation.y = yawV = p.yaw;
      const W = p.weapons && p.weapons[p.slot], wid = modelId(p.slot === 4 ? (Array.isArray(W) ? W[0] || visId : W && W.id) : (W && W.id) || 'knife') || 'knife'; if (wid !== id) equip(wid);
      const k = clamp(p.duck || 0, 0, 1), pitch = clamp(p.pitch || 0, -1.4, 1.4), cy = Math.cos(p.yaw), sy = Math.sin(p.yaw), vx = p.vel[0] * cy - p.vel[2] * sy, vz = p.vel[0] * sy + p.vel[2] * cy, sp = Math.hypot(vx, vz), ground = p.onGround !== false;
      if (clip) { clipT += dt; if (clipT >= clipDur && !clip.hold) clip = null; } const t = clip ? Math.min(1, clipT / clipDur) : 0;
      const K = kick.step(dt), F = flinch.step(dt), D = dip.step(dt); air += ((ground ? 0 : 1) - air) * (1 - Math.exp(-dt * 11)); gait += ((sp > 12 ? Math.min(1, sp / 45) : 0) - gait) * (1 - Math.exp(-dt * 10));
      // stride: during stance the foot travels backwards exactly as fast as the body moves, so it stays planted
      if (sp > 8) { dirL.x += (vx / sp - dirL.x) * (1 - Math.exp(-dt * 12)); dirL.z += (vz / sp - dirL.z) * (1 - Math.exp(-dt * 12)); }
      const run = clamp(sp / 230, 0, 1.1), beta = lerp(0.6, 0.34, run), S = lerp(15, 40, Math.min(1, run)) * lerp(1, 0.66, k); if (sp > 8) phase = (phase + dt * sp * beta / S) % 1;
      // body yaw: the feet wait until the view has turned far enough, then step round
      if (fy === null) fy = p.yaw; let df = Math.atan2(Math.sin(p.yaw - fy), Math.cos(p.yaw - fy)); if (gait > 0.3 || !ground) { fy += df * (1 - Math.exp(-dt * 14)); stepping = false; } else { if (Math.abs(df) > 0.75) stepping = true; if (Math.abs(df) > 1.3) fy += df - Math.sign(df) * 1.3; if (stepping) { fy += df * (1 - Math.exp(-dt * 9)); stepT += dt; if (Math.abs(df) < 0.04) { stepping = false; stepT = 0; } } } df = Math.atan2(Math.sin(fy - p.yaw), Math.cos(fy - p.yaw)); lastYaw = p.yaw;
      // hips turn towards the direction of travel (folded, so that running backwards does not flip them)
      let td = Math.atan2(-dirL.x, -dirL.z); if (td > Math.PI / 2) td -= Math.PI; if (td < -Math.PI / 2) td += Math.PI; const hipYaw = lerp(df * 0.6 - 0.22 * (1 - k), clamp(td * 0.55, -0.8, 0.8), gait), bob = -Math.cos(phase * 4 * Math.PI) * 0.9 * gait * run;

      // ---- joints ----
      const lean = 0.05 * gait * run, FX = F[0] + lean * dirL.z, FZ = F[2] - lean * dirL.x; mid('hipL', 'hipR', k, 0, J.pelvis); J.pelvis.y += bob - 0.8 * gait + D[0] * 0.6; mid('waistL', 'waistR', k, pitch, J.waist); J.waist.y += bob * 0.7 - 0.4 * gait + D[0] * 0.5; mid('ribL', 'ribR', k, pitch, T[0]); mid('chestL', 'chestR', k, pitch, T[1]); J.chest.lerpVectors(T[0], T[1], 0.5); node('neckLo', k, pitch, J.neck); mid('headLo', 'headHi', k, pitch, J.head);
      eul.set(FX, F[1], FZ, 'YXZ'); q1.setFromEuler(eul); for (const n of ['chest', 'neck', 'head']) { J[n].sub(J.waist).applyQuaternion(q1).add(J.waist); J[n].y += D[0] * 0.4 + bob * 0.3; }
      const hipR = T[2].set(Math.cos(hipYaw), 0, -Math.sin(hipYaw)), blade = fam === 'rifle' ? -0.3 : fam === 'pistol' ? 0 : -0.1, shR = T[3].set(Math.cos(blade), 0, -Math.sin(blade)).applyQuaternion(q1);
      if (gait > 0.05) hipR.y += Math.sin(phase * 2 * Math.PI) * 0.05 * gait; eul.set(pitch * 0.72 + F[0] * 1.2, F[1] * 1.3, F[2] * 1.2 + (fam === 'rifle' ? -0.07 : 0), 'YXZ'); q2.setFromEuler(eul); const headQ = q3.copy(q2).clone(); spine(hipR, shR, headQ);
      // ---- legs ----
      for (const s of [-1, 1]) {
        const n = s < 0 ? 'L' : 'R', b = s < 0 ? B.thL : B.thR, hip = J['hip' + n].copy(A[b]).sub(A[B.pelvis]).applyQuaternion(bones[B.pelvis].quaternion).add(J.pelvis), an = J['an' + n], u = (phase + (s < 0 ? 0 : 0.5)) % 1; let off, lift = 0, tip = 0;
        if (u < beta) { off = S * (0.5 - u / beta); tip = u < 0.12 * beta ? 0.25 * (1 - u / (0.12 * beta)) : -0.75 * smooth((u / beta - 0.62) / 0.38) * (0.4 + 0.6 * run); lift = u / beta > 0.62 ? 2.3 * smooth((u / beta - 0.62) / 0.38) * (0.4 + 0.6 * run) : 0; } else { const w = (u - beta) / (1 - beta); off = -S / 2 + S * smooth(w); lift = Math.sin(Math.PI * w) * (2.4 + 6.5 * run) * lerp(1, 0.6, k) + (1 - smooth(w * 2.2)) * 2.3 * (0.4 + 0.6 * run); tip = -0.75 * (1 - smooth(w * 1.4)) * (0.4 + 0.6 * run) + 0.25 * smooth(w * 3 - 2); }
        node('foot' + n, k, 0, T[4]); T[4].y = s > 0 ? lerp(3.7, 4.6, k) : 3.7; const c = Math.cos(df), si = Math.sin(df), ix = T[4].x * c + T[4].z * si, iz = -T[4].x * si + T[4].z * c; let ty = stepping ? Math.max(0, Math.sin(stepT * 16 + (s < 0 ? 0 : Math.PI))) * 1.8 : 0;
        an.set(lerp(ix, s * 3.3 + dirL.x * off, gait), lerp(T[4].y + ty, 3.7 + lift, gait), lerp(iz, dirL.z * off + (s > 0 ? 0.6 : -0.6) + 3 * k * (s > 0 ? 1 : -1), gait));
        if (world && world.ray && air < 0.5) { const gx = p.pos[0] + an.x * cy + an.z * sy, gz = p.pos[2] - an.x * sy + an.z * cy, h = world.ray([gx, p.pos[1] + 17, gz], [0, -1, 0], 30); if (h && h.dist > 0.01) an.y += clamp(17 - h.dist, -9, 14) * (1 - air); }
        if (air > 0.01) an.lerp(T[5].set(s * 4, J.pelvis.y - (s < 0 ? 25 : 27), s < 0 ? -5 : 6.5), air * lerp(1, 0.4, k)); tip = lerp(lerp(s > 0 ? -0.95 * k : 0, tip, gait), -0.5, air);
        const kneel = k * (1 - gait) * (1 - air), pole = T[6].set(s * lerp(0.18, 0.3, k) - Math.sin(hipYaw) * 0.6, s > 0 ? -0.9 * kneel : 0.7 * k, -1); limb(hip, an, LEN.thigh, LEN.shin, pole, J['kn' + n], b, legDir, FWD); if (J['kn' + n].y < 2.8) J['kn' + n].y = 2.8;
        const f = bones[b + 3], fo = lerp(df + (s < 0 ? 0.12 : -0.42 * (1 - k)), hipYaw + (s < 0 ? 0.08 : -0.08), gait); f.position.copy(an); f.quaternion.setFromEuler(eul.set(tip, fo, 0, 'YXZ'));
      }
      // ---- weapon and arms (metres, `arms` is scaled to units) ----
      for (const s of ['L', 'R']) J['sh' + s].copy(A[s === 'L' ? B.upL : B.upR]).sub(A[B.chest]).applyQuaternion(bones[B.chest].quaternion).add(J.chest);
      const H = HOLD[fam], O = clip && clip.gun ? keys(clip.gun, t, 6) : null, oS = clip && clip.kind === 'reload' ? 0.55 : 1; mid('shoulderL', 'shoulderR', k, pitch, T[7]); T[7].sub(J.waist).applyQuaternion(q1).add(J.waist); T[7].y += D[0] * 0.4 + bob * 0.4;
      const low = fam === 'rifle' ? gait * run * 0.35 * (1 - clamp(Math.abs(kick.x[0]) * 2, 0, 1)) : 0; T[8].set(H[0], H[1] - low, -H[2] + K[0] * 1).applyAxisAngle(XR, pitch); wM.p.copy(T[7]).add(T[8]).multiplyScalar(1 / IN); eul.set(pitch + K[1] + (fam === 'grenade' ? 0.1 : 0), 0, Math.sin(phase * 2 * Math.PI) * 0.03 * gait, 'YXZ'); wM.q.setFromEuler(eul);
      if (O) { T[8].set(O[0], O[1], O[2]).multiplyScalar(clip.kind === 'reload' ? 0.8 : 1).applyQuaternion(wM.q); wM.p.add(T[8]); wM.q.multiply(q2.setFromEuler(eul.set(O[3] * oS, O[4] * oS, O[5] * oS, 'YXZ'))); } if (fam === 'knife') wM.q.multiply(KNIFE_Q);
      wpn.position.copy(wM.p); wpn.quaternion.copy(wM.q); model.visible = !(clip && clip.kind === 'throw');
      const R = G.right, wr = T[9].copy(R.p).applyQuaternion(wM.q).add(wM.p); hR.position.copy(wr); hR.quaternion.copy(R.q).premultiply(wM.q); J.haR.copy(wr).multiplyScalar(IN); limb(J.shR, J.haR, LEN.upper, LEN.fore, T[6].set(0.95, -0.9, 0.25), J.elR, B.upR, armDir.R, BACK); hR.position.copy(J.haR).multiplyScalar(1 / IN);
      const m = model.userData.parts.mag; if (G.left && (fam === 'rifle' || fam === 'pistol')) { if (clip && clip.lh) handTrack(clip.lh, t, anchor, LH); else { LH.p.copy(G.left.p); LH.q.copy(G.left.q); }
        if (m) { const r = m.userData.rest, held = clip && clip.held ? clip.held.findIndex((h) => t >= h[0] && t < h[1]) : -1; m.visible = !(clip && clip.drop && t > clip.drop + 0.12 && held < 0 && t < clip.held[0][1]); if (held >= 0) { q2.copy(LH.q).multiply(q3.copy(G.mag.q).invert()); T[8].set(...r).sub(G.mag.p).applyQuaternion(q2); m.position.copy(LH.p).add(T[8]); m.quaternion.copy(q2); } else { m.position.set(...r); m.quaternion.identity(); } }
        LH.p.applyQuaternion(wM.q).add(wM.p); LH.q.premultiply(wM.q); } else { LH.p.set(-6.4 - J.waist.x, lerp(46, 30, k) + bob + Math.sin(phase * 2 * Math.PI) * 1.5 * gait, -11.5 + Math.sin(phase * 2 * Math.PI) * 3 * gait).multiplyScalar(1 / IN); basis([0.45, 0.35, -0.85], [-0.85, 0.2, -0.35], LH.q); if (m) m.visible = true; }
      J.haL.copy(LH.p).multiplyScalar(IN); limb(J.shL, J.haL, LEN.upper, LEN.fore, T[6].set(-0.75, -1, 0.1), J.elL, B.upL, armDir.L, BACK); hL.position.copy(J.haL).multiplyScalar(1 / IN); hL.quaternion.copy(LH.q);
      visId = id;
    },
    muzzle() { if (!model) return null; group.updateMatrixWorld(true); return muzzlePt.set(...model.userData.muzzle).applyMatrix4(model.matrixWorld).toArray(); },
    joints: J,
    dispose() { renderer.scene.remove(group); mesh.skeleton.dispose(); },
  };

  // ---- light ragdoll: verlet points on the joints, braced torso, soft limits, floor and wall contact ------------------
  const RP = ['pelvis', 'neck', 'head', 'shL', 'shR', 'hipL', 'hipR', 'elL', 'elR', 'haL', 'haR', 'knL', 'knR', 'anL', 'anR'], RAD = { pelvis: 4.4, neck: 4, head: 3.9, shL: 3, shR: 3, hipL: 3.8, hipR: 3.8, elL: 2, elR: 2, haL: 1.7, haR: 1.7, knL: 2.7, knR: 2.7, anL: 2.6, anR: 2.6 };
  const LINK = [['pelvis', 'neck'], ['pelvis', 'shL'], ['pelvis', 'shR'], ['neck', 'shL'], ['neck', 'shR'], ['shL', 'shR'], ['hipL', 'hipR'], ['pelvis', 'hipL'], ['pelvis', 'hipR'], ['neck', 'hipL'], ['neck', 'hipR'], ['shL', 'hipR'], ['shR', 'hipL'], ['shL', 'hipL'], ['shR', 'hipR'], ['neck', 'head'], ['shL', 'elL'], ['elL', 'haL'], ['shR', 'elR'], ['elR', 'haR'], ['hipL', 'knL'], ['knL', 'anL'], ['hipR', 'knR'], ['knR', 'anR']];
  const FAR = [['head', 'shL', 7.4], ['head', 'shR', 7.4], ['head', 'pelvis', 24], ['hipL', 'anL', 15, 24], ['hipR', 'anR', 15, 27], ['shL', 'haL', 7], ['shR', 'haR', 7], ['knL', 'knR', 5.5], ['anL', 'anR', 5], ['haL', 'pelvis', 8], ['haR', 'pelvis', 8], ['elL', 'pelvis', 9], ['elR', 'pelvis', 9], ['knL', 'neck', 16, 24], ['knR', 'neck', 16, 27]];
  function ragdoll(dt, world) {
    group.visible = true; group.updateMatrixWorld(true); const R = dead;
    if (!R.P) { if (!id) equip('knife'); J.neck.y ||= 57; R.P = {}; for (const n of RP) { const w = J[n].clone().applyMatrix4(group.matrixWorld); R.P[n] = { p: w, o: w.clone() }; }
      R.L = LINK.map(([a, b]) => [R.P[a], R.P[b], J[a].distanceTo(J[b])]); R.F = FAR.map(([a, b, d, e = d]) => [R.P[a], R.P[b], d, e]); R.inv = group.matrixWorld.clone().invert(); R.fwd = new V3(-Math.sin(yawV), 0, -Math.cos(yawV)); const push = R.d.clone(); push.y = Math.min(push.y, 0.1) * 0.3; const h0 = group.position.y;
      for (const n of RP) { const P = R.P[n], near = R.hit ? Math.exp(-P.p.distanceToSquared(R.hit) / 180) : 0.3, hgt = (P.p.y - h0) / 64, v = T[0].copy(R.vel).addScaledVector(push, 34 * hgt + 170 * near); if (n[0] === 'k') v.addScaledVector(R.fwd, 34); v.x += (n.endsWith('L') ? 1 : -1) * 6 * Math.sin(group.position.x); P.o.copy(P.p).addScaledVector(v, -1 / 120); }
      const wp = wpn.getWorldPosition(new V3()), wq = wpn.getWorldQuaternion(new Q4()); R.w = { p: wp, q: wq, v: R.vel.clone().add(new V3(0, 20, 0)), rest: false, yaw: Math.atan2(2 * (wq.x * wq.z + wq.w * wq.y), 1 - 2 * (wq.x * wq.x + wq.y * wq.y)) }; R.acc = 0; }
    R.t += dt; if (R.t < 5) {
      const floor = (P, r) => { if (!world || !world.ray) return group.position.y; const h = world.ray([P.p.x, P.p.y + 12, P.p.z], [0, -1, 0], 90); return h && h.dist > 0.01 ? P.p.y + 12 - h.dist : -1e9; };
      for (const n of RP) { const P = R.P[n]; P.fl = floor(P); if (world && world.ray) { const mv = T[0].subVectors(P.p, P.o), l = mv.length(); if (l > 0.2) { mv.multiplyScalar(1 / l); const h = world.ray([P.p.x, P.p.y, P.p.z], [mv.x, 0, mv.z], RAD[n] + 2); if (h && h.dist < RAD[n] && Math.abs(h.n[1]) < 0.5) { P.p.addScaledVector(T[1].set(...h.n), RAD[n] - h.dist); P.o.lerp(P.p, 0.8); } } } }
      R.acc = Math.min(R.acc + dt, 0.05); while (R.acc >= 1 / 120) { R.acc -= 1 / 120; const damp = R.t < 0.25 ? 0.996 : R.t < 1.4 ? 0.988 : 0.94;
        for (const n of RP) { const P = R.P[n], x = P.p.x, y = P.p.y, z = P.p.z; P.p.set(x + (x - P.o.x) * damp, y + (y - P.o.y) * damp - 800 / 14400, z + (z - P.o.z) * damp); P.o.set(x, y, z); }
        for (let it = 0; it < 7; it++) { for (const [a, b, d] of R.L) { const e = T[0].subVectors(b.p, a.p), l = e.length() || 1e-3; e.multiplyScalar((l - d) / l * 0.5); a.p.add(e); b.p.sub(e); } for (const [a, b, d0, d1] of R.F) { const d = lerp(d0, d1, smooth(R.t / 0.7)), e = T[0].subVectors(b.p, a.p), l = e.length() || 1e-3; if (l < d) { e.multiplyScalar((l - d) / l * 0.35); a.p.add(e); b.p.sub(e); } }
          // knees bend forwards, seen from the pelvis
          const PP = R.P, x = T[1].subVectors(PP.hipR.p, PP.hipL.p), u = T[2].subVectors(PP.neck.p, PP.pelvis.p), f = T[3].crossVectors(u, x).normalize(); for (const s of ['L', 'R']) { const m = T[4].addVectors(PP['hip' + s].p, PP['an' + s].p).multiplyScalar(0.5), g = T[5].subVectors(PP['kn' + s].p, m).dot(f); if (g < 1) { PP['kn' + s].p.addScaledVector(f, (1 - g) * 0.3); PP['an' + s].p.addScaledVector(f, -(1 - g) * 0.15); } }
          for (const n of RP) { const P = R.P[n], y = P.fl + RAD[n]; if (P.p.y < y) { P.p.y = y; const fr = 0.35; P.o.x += (P.p.x - P.o.x) * fr; P.o.z += (P.p.z - P.o.z) * fr; P.o.y = Math.max(P.o.y, y - 0.05); } } } }
      const w = R.w; if (!w.rest) { w.v.y -= 800 * dt; w.p.addScaledVector(w.v, dt); const h = world && world.ray ? world.ray([w.p.x, w.p.y + 10, w.p.z], [0, -1, 0], 80) : null, y = (h ? w.p.y + 10 - h.dist : group.position.y) + 1.1; w.q.slerp(q1.setFromEuler(eul.set(0, w.yaw, Math.PI / 2 * 0.98, 'YXZ')), 1 - Math.exp(-dt * 5)); if (w.p.y < y) { w.p.y = y; w.v.multiplyScalar(Math.exp(-dt * 14)); w.v.y = 0; if (R.t > 1.6) w.rest = true; } }
    }
    // joints -> bones
    for (const n of RP) J[n].copy(R.P[n].p).applyMatrix4(R.inv); J.chest.lerpVectors(J.pelvis, J.neck, 0.64); J.waist.lerpVectors(J.pelvis, J.neck, 0.22); const hr = T[2].subVectors(J.hipR, J.hipL), sr = T[3].subVectors(J.shR, J.shL), hu = T[4].subVectors(J.head, J.neck); const hq = orient(UP, XR, T[5].subVectors(J.neck, J.pelvis).normalize().multiplyScalar(0.8).add(hu.normalize()), sr, new Q4()); spine(hr.clone(), sr.clone(), hq);
    for (const s of ['L', 'R']) { const right = T[14].subVectors(J.shR, J.shL), fw = T[15].crossVectors(T[16].subVectors(J.neck, J.pelvis), right).normalize(), kb = s === 'L' ? B.thL : B.thR, ub = s === 'L' ? B.upL : B.upR; const kp = T[17].subVectors(J['kn' + s], T[18].addVectors(J['hip' + s], J['an' + s]).multiplyScalar(0.5)); kp.normalize().add(fw).normalize(); pose3(J['hip' + s], J['kn' + s], J['an' + s], kp.clone(), kb, legDir, FWD); const ft = bones[kb + 3]; ft.position.copy(J['an' + s]); ft.quaternion.copy(bones[kb + 2].quaternion); if (T[18].copy(FWD).applyQuaternion(ft.quaternion).y < -0.25 || T[18].y > 0.9) ft.quaternion.slerp(q1.setFromEuler(eul.set(-0.9, 0, 0)).premultiply(bones[kb + 2].quaternion), 0.6);
      const ep = T[17].copy(fw).negate(); pose3(J['sh' + s], J['el' + s], J['ha' + s], ep.clone(), ub, armDir[s], BACK); const h = s === 'L' ? hL : hR, d = T[18].subVectors(J['ha' + s], J['el' + s]); h.position.copy(J['ha' + s]).multiplyScalar(1 / IN); basis([d.x, d.y, d.z], [T[19].copy(fw).negate().x, 0.4 - fw.y, -fw.z], h.quaternion); }
    wpn.visible = true; T[0].copy(R.w.p).applyMatrix4(R.inv).multiplyScalar(1 / IN); wpn.position.copy(T[0]); wpn.quaternion.copy(q1.setFromRotationMatrix(R.inv)).multiply(R.w.q);
  }
  return api;
}
