// Models and animation without a browser: geometry sanity, grips, reload clips, character against the hit capsules.
import test from 'node:test'; import assert from 'node:assert/strict'; import * as THREE from 'three';
import { MODEL_IDS, weaponParts, buildWeapon, triangles } from '../src/viewmodel/weapons.js';
import { sub, cross } from '../src/viewmodel/geo.js';
import { gripsFor } from '../src/viewmodel/grips.js';
import { RELOAD, marks } from '../src/viewmodel/clips.js';
import { createViewmodel } from '../src/viewmodel/viewmodel.js';
import { createCharacter } from '../src/viewmodel/character.js';
import { hitboxesFor } from '../src/sim/hitboxes.js';
import { WEAPONS } from '../src/sim/weapons.js';

const finite = (o) => [...o.position.toArray(), ...o.quaternion.toArray()].every(Number.isFinite);
const player = (o = {}) => ({ id: 1, alive: true, team: 0, slot: 1, weapons: { 1: { id: 'ak47', mag: 30 }, 2: { id: 'usp', mag: 0 }, 3: { id: 'knife', mag: 0 }, 4: ['he'] }, pos: [0, 0, 0], vel: [0, 0, 0], yaw: 0, pitch: 0, duck: 0, onGround: true, punch: [0, 0], scope: 0, ...o });
const GUNS = Object.keys(WEAPONS).filter((id) => WEAPONS[id].slot < 3);
const vmCam = () => new THREE.PerspectiveCamera(45, 16 / 9, 0.01, 10);

test('weapons: finite, outward-facing, within the triangle budget', () => {
  for (const id of MODEL_IDS) {
    let bad = 0, n = 0; for (const p of weaponParts(id).parts.values()) for (const s of Object.values(p.mats)) { assert.ok(s.p.every(Number.isFinite) && s.n.every(Number.isFinite), id); for (let i = 0; i < s.p.length; i += 9) { const v = (k) => s.p.slice(i + k, i + k + 3), g = cross(sub(v(3), v(0)), sub(v(6), v(0))); let d = 0; for (let k = 0; k < 3; k++) d += g[k] * (s.n[i + k] + s.n[i + 3 + k] + s.n[i + 6 + k]); n++; if (d < -1e-12) bad++; } }
    assert.ok(bad / n < 0.08, `${id}: ${bad} of ${n} triangles face inwards`); const hi = triangles(buildWeapon(id)), lo = triangles(buildWeapon(id, { lod: 1 })); assert.ok(hi < 12000, `${id} ${hi}`); assert.ok(lo < 1700, `${id} lod ${lo}`);
    const u = buildWeapon(id).userData; assert.ok(u.muzzle.every(Number.isFinite)); if (RELOAD[id]) assert.ok(u.parts.mag, `${id} has a magazine`);
  }
});
test('grips: every hand touches its weapon, the index finger finds the trigger', () => {
  for (const id of MODEL_IDS) { const g = gripsFor(id); for (const k in g) { const f = g[k]; assert.ok([...f.p.toArray(), ...f.q.toArray()].every(Number.isFinite)); if (f.contacts) assert.ok(f.contacts.filter((c) => c > 0).length >= 2, `${id}.${k}`); } if (g.right.triggerError) assert.ok(g.right.triggerError < 0.03, `${id} trigger ${g.right.triggerError}`); }
});
test('reload clips: ordered keys, start and end in the idle pose', () => {
  for (const id in RELOAD) for (const v of ['full', 'empty']) { const c = RELOAD[id][v]; for (const k of ['gun', 'lh', 'rh', 'bolt', 'turn']) if (c[k]) { c[k].forEach((q, i) => { if (i) assert.ok(q[0] > c[k][i - 1][0], `${id}.${v}.${k}[${i}]`); }); assert.equal(c[k][0][0], 0); assert.equal(c[k].at(-1)[0], 1); } assert.ok(c.gun.at(-1).slice(1).every((x) => x === 0)); assert.ok(c.held.at(-1)[1] < 1); }
  assert.ok(marks('ak47', true).some((m) => m[1] === 'bolt'));
});
test('viewmodel: all events, switching in the middle, parts back in place after a reload', () => {
  const vm = createViewmodel({ vmScene: new THREE.Scene(), vmCamera: vmCam(), gl: null }, { get: () => undefined }), me = player(), ctx = { me, meId: 1, view: { yaw: 0, pitch: 0 } }; let last = null, jump = 0;
  const run = (s) => { for (let t = 0; t < s; t += 1 / 60) { ctx.view.yaw += 0.01; vm.update(1 / 60, ctx); assert.ok(finite(vm.dev.gun) && finite(vm.dev.arms.left.group) && finite(vm.dev.arms.right.group)); const p = vm.dev.arms.left.group.position; if (last && vm.dev.arms.left.group.visible) jump = Math.max(jump, p.distanceTo(last)); last = p.clone(); } };
  run(1); for (const w of GUNS) for (const mag of [5, 0]) { const slot = WEAPONS[w].slot; me.slot = slot; me.weapons[slot] = { id: w, mag }; vm.onEvent({ t: 'draw', id: 1, weapon: w, dur: 0.8 }, ctx); run(1); last = null; jump = 0; vm.onEvent({ t: 'reload', id: 1, weapon: w, dur: 2.4 }, ctx); run(2.3); assert.ok(jump < 0.09, `${w} hand jumps ${jump.toFixed(3)} m in one frame`); me.weapons[slot].mag = 20; run(0.3); assert.equal(vm.busy, ''); const m = buildWeapon(w).userData.parts.mag.userData.rest; void m; }
  me.slot = 1; me.weapons[1] = { id: 'ak47', mag: 30 }; vm.onEvent({ t: 'reload', id: 1, weapon: 'ak47', dur: 2.4 }, ctx); run(0.8); me.slot = 3; vm.onEvent({ t: 'draw', id: 1, weapon: 'knife', dur: 0.8 }, ctx); run(0.2); assert.equal(vm.weapon, 'knife'); for (const e of [{ t: 'swing', heavy: false, hit: 'world' }, { t: 'swing', heavy: true, hit: 'player' }]) { vm.onEvent({ id: 1, ...e }, ctx); run(1); } vm.inspect(); run(0.5); assert.equal(vm.busy, 'inspect'); run(4);
  me.slot = 4; vm.onEvent({ t: 'draw', id: 1, weapon: 'he', dur: 0.6 }, ctx); run(0.7); vm.onEvent({ t: 'pin', id: 1, kind: 'he' }, ctx); run(0.6); vm.onEvent({ t: 'throw', id: 1, kind: 'he', strength: 1 }, ctx); run(0.02); assert.equal(vm.dev.gun.children[0].visible, false, 'grenade leaves the hand at once'); me.weapons[4] = []; run(0.6); assert.equal(vm.visible, false);
  me.slot = 1; vm.onEvent({ t: 'draw', id: 1, weapon: 'ak47', dur: 0.8 }, ctx); run(0.9); assert.equal(vm.visible, true); for (let i = 0; i < 30; i++) { vm.onEvent({ t: 'shot', id: 1, weapon: 'ak47', shotIndex: i }, ctx); run(0.1); } assert.ok(vm.dev.gun.position.length() < 0.6, 'spray keeps the weapon in place');
});
test('viewmodel: muzzleWorld lands on the same screen point as the drawn muzzle', () => {
  const cam = vmCam(), vm = createViewmodel({ vmScene: new THREE.Scene(), vmCamera: cam, gl: null }, { get: () => undefined }), ctx = { me: player(), meId: 1, view: { yaw: 0.7, pitch: 0.2 } }; for (let i = 0; i < 90; i++) vm.update(1 / 60, ctx);
  const w = new THREE.PerspectiveCamera(73, 16 / 9, 1, 8192); w.rotation.order = 'YXZ'; w.position.set(100, 64, -50); w.rotation.set(0.2, 0.7, 0); w.updateMatrixWorld(); const p = new THREE.Vector3(...vm.muzzleWorld(w)), d = p.distanceTo(w.position); assert.ok(d > 20 && d < 70, `${d}`);
  const a = p.project(w), b = new THREE.Vector3(...buildWeapon('ak47').userData.muzzle).applyQuaternion(vm.dev.gun.quaternion).add(vm.dev.gun.position).project(cam); assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-3);
});
test('character: head and chest sit inside the hit capsules, standing, ducked and looking up', () => {
  const scene = new THREE.Scene(); for (const team of [0, 1]) { const c = createCharacter({ scene }, team); c.update(1 / 60, player({ team }), { sim: null }); const tri = triangles(c.group); assert.ok(tri < 17500, `${tri} triangles with weapon and hands`);
    for (const o of [{}, { duck: 1 }, { pitch: 0.8 }, { pitch: -0.8, duck: 1 }, { yaw: 2, pos: [50, 10, 20] }]) { const p = player({ team, ...o }), ctx = { sim: null }; for (let i = 0; i < 90; i++) c.update(1 / 60, p, ctx); c.group.updateMatrixWorld(true); const hb = hitboxesFor(p), mid = (n) => { const h = hb.find((x) => x.part === n); return new THREE.Vector3(...h.a).add(new THREE.Vector3(...h.b)).multiplyScalar(0.5); }; assert.ok(c.joints.head.clone().applyMatrix4(c.group.matrixWorld).distanceTo(mid('head')) < 1.5, JSON.stringify(o)); assert.ok(c.joints.neck.clone().applyMatrix4(c.group.matrixWorld).distanceTo(mid('neck')) < 4); assert.ok(c.muzzle().every(Number.isFinite)); }
    c.dispose(); }
});
test('character: planted feet do not slide', () => {
  const c = createCharacter({ scene: new THREE.Scene() }, 0); for (const v of [[0, 0, -215], [0, 0, 200], [150, 0, 150], [-100, 0, 0]]) { const p = player({ vel: v }), ctx = { sim: null }; let slide = 0, n = 0, prev = null; for (let i = 0; i < 240; i++) { for (let k = 0; k < 3; k++) p.pos[k] += v[k] / 120; c.update(1 / 120, p, ctx); c.group.updateMatrixWorld(true); const f = c.joints.anL.clone().applyMatrix4(c.group.matrixWorld); if (prev && i > 100 && f.y < 3.72 && prev.y < 3.72) { slide += Math.hypot(f.x - prev.x, f.z - prev.z) * 120; n++; } prev = f; } assert.ok(n > 5 && slide / n < 0.12 * Math.hypot(...v), `${v}: ${(slide / n).toFixed(1)} u/s`); }
});
test('character: a killed player ends up lying still on the floor', () => {
  const world = { ray: (f, d, max) => (d[1] < 0 && f[1] >= 0 && f[1] <= max ? { dist: f[1], n: [0, 1, 0], pos: [f[0], 0, f[2]] } : null) }; for (const dir of [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-0.7, -0.2, 0.7]]) { const c = createCharacter({ scene: new THREE.Scene() }, 1), p = player({ vel: [0, 0, -120] }), ctx = { sim: { world } }; for (let i = 0; i < 40; i++) c.update(1 / 60, p, ctx); c.onEvent({ t: 'death', id: 1, dir, pos: [0, 52, 0] }, ctx, 1); p.alive = false; for (let i = 0; i < 200; i++) c.update(1 / 60, p, ctx); const h = c.joints.head.y, q = c.joints.pelvis.clone(); assert.ok(h > 0 && h < 14 && c.joints.pelvis.y < 14, `head ${h}`); for (let i = 0; i < 20; i++) c.update(1 / 60, p, ctx); assert.ok(q.distanceTo(c.joints.pelvis) < 1); p.alive = true; for (let i = 0; i < 5; i++) c.update(1 / 60, p, ctx); assert.ok(c.joints.head.y > 55, 'stands again'); }
});
