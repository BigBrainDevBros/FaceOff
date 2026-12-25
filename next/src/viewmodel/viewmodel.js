// First-person arms and weapon: authored clips layered with springs. Metres, in renderer.vmScene, camera at the origin. Owner: models.
import * as THREE from 'three';
import { buildWeapon, modelId, triangles } from './weapons.js';
import { makeEnvironment } from './materials.js';
import { gripsFor } from './grips.js';
import { createArms, lerpPose, RELAX } from './arms.js';
import { Spring, keys, handTrack, smooth, basis } from './spring.js';
import { RELOAD, DRAW, SWING, PIN, THROW, INSPECT, CYCLE, STILL, POSE, familyOf } from './clips.js';
import { clamp } from '../shared.js';
import { renderIcon } from './icons.js';

const V3 = THREE.Vector3, Q4 = THREE.Quaternion, BELT = { p: new V3(-0.16, -0.42, -0.2), q: basis([0.3, 0.45, -0.8], [-0.85, -0.3, -0.4]), pose: RELAX };
const KNIFE_Q = basis([-0.42, 0.66, -0.62], [0.12, 0.62, 0.78]);
const rnd = (i) => { const s = Math.sin(i * 127.1 + 11.7) * 43758.5453; return (s - Math.floor(s)) * 2 - 1; };

export function createViewmodel(renderer, settings) {
  const scene = renderer.vmScene, cam = renderer.vmCamera, root = new THREE.Group(), gun = new THREE.Group(), get = (k, d) => { const v = settings && settings.get && settings.get(k); return v == null ? d : v; };
  scene.add(root); root.add(gun); if (renderer.gl && !scene.environment) { scene.environment = makeEnvironment(renderer.gl); scene.environmentIntensity = 0.7; }
  const arms = createArms(0); root.add(arms.root); root.visible = false;
  // view-fixed key (over the left shoulder) and rim light keep the hands readable when the sun is ahead; dimmed with the ambient light of the place
  const keyL = new THREE.DirectionalLight('#ffeedd', 1), rimL = new THREE.DirectionalLight('#dbe8ff', 1); keyL.position.set(-0.9, 1.3, 1.1); rimL.position.set(1.2, 0.9, -0.9); scene.add(keyL, rimL);
  const rigs = new Map(); let rig = null, id = '', team = -1, clip = null, clipT = 0, clipDur = 1, pending = null, hidden = false, lastSwing = 'b', shotN = 0, slideCyc = 0, trig = 0, triggerHeld = 0, slideLock = 0, pinned = false, bobPhase = 0, bobAmp = 0, yaw0 = 0, pitch0 = 0, first = true, airT = 0, idleT = 0, magDrop = -1, hitI = 0, moveX = 0, moveZ = 0, nearThrow = false, blend = 1, wasKeyI = false, holdK = 0, holdC = null;
  const kick = new Spring(6, 5, 0.6), sway = new Spring(4, 2.6, 0.72), body = new Spring(5, 2.3, 0.55), jolt = new Spring(6, 7.5, 0.4), from = { p: new V3(), q: new Q4(), lp: new V3(), lq: new Q4(), rp: new V3(), rq: new Q4(), ok: false };
  const tmp = { v: new V3(), q: new Q4(), q2: new Q4(), e: new THREE.Euler(0, 0, 0, 'YXZ'), m: new THREE.Matrix4(), m2: new THREE.Matrix4(), inv: new Q4() }, LH = { p: new V3(), q: new Q4(), pose: RELAX }, RH = { p: new V3(), q: new Q4(), pose: RELAX };

  function rigFor(mid) {
    let r = rigs.get(mid); if (r) return r; const model = buildWeapon(mid, { skin: get('skin', 'default') }), g = gripsFor(mid); r = { id: mid, model, grips: g, parts: model.userData.parts, travel: model.userData.travel, pose: POSE[mid], fam: familyOf(mid) };
    if (r.parts.trigger) r.trigger0 = r.parts.trigger.rotation.x; rigs.set(mid, r); return r;
  }
  function restParts() { for (const k in rig.parts) { const p = rig.parts[k]; p.position.set(...p.userData.rest); p.quaternion.identity(); p.visible = true; } }
  function equip(mid) { if (rig) gun.remove(rig.model); rig = mid ? rigFor(mid) : null; id = mid || ''; slideLock = 0; pinned = false; hidden = false; magDrop = -1; kick.reset(); jolt.reset(); if (rig) { gun.add(rig.model); restParts(); kick.w = rig.pose.freq * 2 * Math.PI; kick.z = rig.pose.damp; } }
  // a new clip blends out of whatever the hands were doing, so switching in the middle never pops
  function play(c, dur) { if (from.seen && !(c && c.fresh)) { from.p.copy(gun.position); from.q.copy(gun.quaternion); from.lp.copy(LH.p); from.lq.copy(LH.q); from.rp.copy(RH.p); from.rq.copy(RH.q); from.lpose = LH.pose; from.ok = true; blend = 0; } else blend = 1; clip = c; clipT = 0; clipDur = Math.max(0.05, dur); hitI = 0; magDrop = -1; if (rig) restParts(); }
  function draw(mid, dur) { equip(mid); if (!rig) return; from.seen = false; blend = 1; play({ ...DRAW[rig.fam], kind: 'draw', fresh: true }, Math.max(0.35, dur || 0.8)); }

  // transform of an anchor key in weapon space
  const anchorCache = [];
  function anchorAt(k, i, hand) {
    const a = (anchorCache[i] ||= { p: new V3(), q: new Q4(), pose: RELAX }), name = k[1], G = rig.grips;
    if (name === 'belt') { a.p.copy(BELT.p).sub(gun.position).applyQuaternion(tmp.inv.copy(gun.quaternion).invert()); a.q.copy(BELT.q).premultiply(tmp.inv); a.pose = RELAX; return a; }
    const g = G[name] || G[hand === 'left' ? 'left' : 'right'] || G.right; a.p.copy(g.p); a.q.copy(g.q); a.pose = g.pose;
    if (name === 'bolt' && rig.boltM) { tmp.v.set(0.0635, 0.019, 0.048); a.p.sub(tmp.v).add(tmp.v.applyMatrix4(rig.boltM)); a.q.premultiply(tmp.q2.setFromRotationMatrix(rig.boltM).slerp(tmp.inv.identity(), 0.72)); } // the wrist turns less than the handle
    if (k.length > 2) { if (k.length > 5) { tmp.q2.setFromEuler(tmp.e.set(k[5], k[6], k[7])); // turn about the magazine well, not about the wrist
        const pv = rig.parts.mag ? rig.parts.mag.userData.rest : [0, 0, 0]; a.p.x -= pv[0]; a.p.y -= pv[1]; a.p.z -= pv[2]; a.p.applyQuaternion(tmp.q2); a.p.x += pv[0]; a.p.y += pv[1]; a.p.z += pv[2]; a.q.premultiply(tmp.q2); } a.p.x += k[2]; a.p.y += k[3]; a.p.z += k[4]; }
    return a;
  }
  function hand(K, t, side, out) { // -> weapon space transform + pose
    if (!K) { const g = rig.grips[side]; if (!g) return anchorCopy(anchorAt([0, 'belt'], 0, side), out); out.p.copy(g.p); out.q.copy(g.q); out.pose = g.pose; return out; }
    return handTrack(K, t, (k, i) => anchorAt(k, i, side), out);
  }
  const anchorCopy = (a, out) => { out.p.copy(a.p); out.q.copy(a.q); out.pose = a.pose; return out; };

  const api = {
    // app.js may call this when BTN.INSPECT is pressed; the viewmodel also watches me.buttons / ctx.buttons
    inspect() { if (rig && !clip && !pinned && rig.fam !== 'grenade') play({ ...INSPECT[rig.fam === 'knife' ? 'knife' : 'gun'], kind: 'inspect' }, INSPECT[rig.fam === 'knife' ? 'knife' : 'gun'].dur); },
    onEvent(e, ctx) {
      if (e.id !== ctx.meId && !(ctx.spectating && e.id === ctx.spectating)) return; const me = ctx.me;
      switch (e.t) {
        case 'draw': draw(modelId(e.weapon), e.dur); break;
        case 'shot': {
          if (modelId(e.weapon) !== id) equip(modelId(e.weapon)); if (!rig) break; const k = rig.pose.kick, n = ++shotN, s = 1 - Math.min(0.25, (e.shotIndex || 0) * 0.03), w = kick.w; if (clip && clip.kind !== 'draw') { clip = null; restParts(); }
          kick.v[0] += k[0] * w * 1.5; kick.v[1] += k[1] * w * 1.35 * s * (1 + 0.18 * rnd(n)); kick.v[2] += k[2] * w * rnd(n + 50); kick.v[3] += k[3] * w * (0.5 * rnd(n + 90) + 0.8 * (n % 2 ? 1 : -1)); kick.v[4] += k[0] * 0.25 * w * rnd(n + 7); slideCyc = 1; trig = 1;
          const w0 = me.weapons && me.weapons[me.slot]; if (rig.fam === 'pistol' && w0 && w0.mag === 0) slideLock = 1; if (CYCLE[id]) play({ ...CYCLE[id], kind: 'cycle' }, CYCLE[id].dur); break; }
        case 'dryfire': trig = 1; jolt.v[1] += 0.25; break;
        case 'reload': { const R = RELOAD[modelId(e.weapon)]; if (!R) break; if (modelId(e.weapon) !== id) equip(modelId(e.weapon)); const w = me.weapons && me.weapons[me.slot], empty = slideLock || !!(w && w.mag === 0); play({ ...R[empty ? 'empty' : 'full'], kind: 'reload', empty }, e.dur); break; }
        case 'reloadcancel': if (clip && clip.kind === 'reload') play(null, 0.2); break;
        case 'swing': { const c = e.heavy ? SWING.stab : SWING[(lastSwing = lastSwing === 'a' ? 'b' : 'a')]; play({ ...c, kind: 'swing' }, c.dur); if (e.hit !== 'none') setTimeoutHit = e.heavy ? 0.26 : 0.13; break; }
        case 'pin': pinned = true; play({ ...PIN, kind: 'pin' }, PIN.dur); break;
        case 'throw': nearThrow = e.strength != null && e.strength < 0.3; pinned = false; play({ gun: nearThrow ? THROW.underhand : THROW.gun, kind: 'throw', fresh: true }, THROW.dur); blend = 0.6; break;
        case 'land': body.v[0] -= clamp((e.speed || 200) / 200, 0.3, 2.6) * 0.22; body.v[1] -= clamp((e.speed || 200) / 200, 0.3, 2.6) * 0.45; break;
        case 'jump': body.v[0] -= 0.14; body.v[1] += 0.35; break;
        case 'hurt': jolt.v[1] += 0.5; jolt.v[2] += 0.6 * rnd(++shotN); jolt.v[3] += 0.5 * rnd(shotN + 3); break;
        case 'scope': if (e.level) { body.v[0] += 0.1; } break;
        default:
      }
    },
    update(dt, ctx) {
      const me = ctx.me, W = me.weapons[me.slot], wid = me.slot === 4 ? (Array.isArray(W) ? W[0] : W && W.id) : W && W.id, mid = wid ? modelId(wid) : null; if (dt <= 0) dt = 1e-4;
      if (cam) { const f43 = clamp(get('vmFov', 60), 50, 75), f = 2 * Math.atan(Math.tan(f43 * Math.PI / 360) * 0.75) * 180 / Math.PI; if (Math.abs(cam.fov - f) > 0.01) { cam.fov = f; cam.updateProjectionMatrix(); } }
      if (me.team !== team) { team = me.team; arms.setTeam(team ? 1 : 0); }
      if (mid !== id && !(clip && clip.kind === 'throw' && clipT < clipDur)) { if (mid) draw(mid, 0.7); else equip(null); }
      root.visible = !!me.alive && !!rig; if (!me.alive) first = true; if (!root.visible) { from.seen = false; return; }
      const I = ctx.buttons != null ? ctx.buttons : me.buttons; if (I != null) { const k = !!(I & 2048); if (k && !wasKeyI) api.inspect(); wasKeyI = k; }

      const amb = clamp(scene.environmentIntensity ?? 1, 0.15, 1.2); keyL.intensity = 3.6 * amb; rimL.intensity = 2.4 * amb;

      // ---- clip ----
      let t = 1; if (clip) { clipT += dt; t = Math.min(1, clipT / clipDur); if (clip.hits) while (hitI < clip.hits.length && clip.hits[hitI][0] <= t) { const [, k, s] = clip.hits[hitI++]; jolt.v[0] += (k === 'boltback' ? 0.25 : -0.06) * s; jolt.v[1] += (k === 'magin' || k === 'tap' ? 0.5 : k === 'magout' ? -0.45 : 0.14) * s; jolt.v[2] += 0.7 * s * (k === 'magin' ? 1 : -0.5); jolt.v[3] += 1.1 * s * (k === 'magin' ? 1 : -0.6); jolt.v[4] += (k === 'magin' ? 0.9 : -0.5) * s; } }
      if (setTimeoutHit > 0 && (setTimeoutHit -= dt) <= 0) { jolt.v[0] += 0.5; jolt.v[2] += 1.6; jolt.v[4] -= 1.2; }
      const G = clip && clip.gun ? keys(clip.gun, t, 6) : pinned ? PIN.gun[PIN.gun.length - 1].slice(1) : [0, 0, 0, 0, 0, 0];
      // shells go in one by one: the tilt stays from the first to the last
      if (clip && clip.hold) holdC = clip.hold; holdK = clamp(holdK + (clip && clip.hold ? dt / 0.22 : -dt / (clip && clip.kind === 'draw' ? 0.01 : 0.2)), 0, 1); if (holdK > 0) { const k = smooth(holdK); for (let i = 0; i < 6; i++) G[i] += holdC[i] * k; }

      // ---- springs ----
      const v = ctx.view, sp = Math.hypot(me.vel[0], me.vel[2]), ground = me.onGround !== false; let dy = v.yaw - yaw0, dp = v.pitch - pitch0; yaw0 = v.yaw; pitch0 = v.pitch; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); if (first || Math.abs(dy) > 1.2) { dy = dp = 0; first = false; }
      // mouse sway: the weapon trails the turn, then catches up
      sway.g[0] = clamp(-dy / dt * 0.0135, -0.075, 0.075); sway.g[1] = clamp(-dp / dt * 0.0125, -0.06, 0.06); sway.g[2] = clamp(dy / dt * 0.02, -0.1, 0.1); const S = sway.step(dt);
      const cy = Math.cos(v.yaw), sy = Math.sin(v.yaw), side = (me.vel[0] * cy - me.vel[2] * sy) / 250, fwd = (-me.vel[0] * sy - me.vel[2] * cy) / 250, ease = 1 - Math.exp(-dt * 9); moveX += (side - moveX) * ease; moveZ += (fwd - moveZ) * ease;
      const amp = ground ? Math.min(1, sp / 230) : 0; bobAmp += (amp - bobAmp) * (1 - Math.exp(-dt * 8)); bobPhase += dt * (ground ? 2.2 + 6.6 * Math.min(1.1, sp / 230) : 1.5); airT = ground ? 0 : airT + dt; idleT += dt;
      body.g[0] = ground ? 0 : clamp(-me.vel[1] * 0.00006, -0.02, 0.02); body.g[1] = ground ? 0 : clamp(-me.vel[1] * 0.00018, -0.06, 0.06); const Bd = body.step(dt), K = kick.step(dt), J = jolt.step(dt), busy = clip && clip.kind !== 'draw' ? 0.65 : 1;
      const bob = get('vmBob', 1) * bobAmp * busy, bx = Math.sin(bobPhase) * 0.0085 * bob, by = (-Math.abs(Math.sin(bobPhase)) * 0.0075 + 0.003) * bob, br = Math.sin(bobPhase - 0.5), idle = Math.sin(idleT * 1.7), idle2 = Math.sin(idleT * 1.13 + 1), d = me.duck || 0, pn = me.punch || [0, 0], recoilUp = clamp(pn[0], 0, 0.2);
      const B = rig.pose, off = get('vmOffset', [0, 0, 0]), knife = rig.fam === 'knife';
      const climb = rig.fam === 'rifle' ? recoilUp * 0.22 : 0;
      gun.position.set(B.p[0] + off[0] + G[0] + S[0] * 0.09 + bx + moveX * -0.006 + J[4] * 0.004 + K[4] * 0.6, B.p[1] + off[1] + G[1] + S[1] * 0.1 + by - 0.006 * bobAmp + Bd[0] + idle * 0.0011 - d * 0.004 + J[1] * 0.012 + Math.max(0, K[1]) * 0.03, B.p[2] + off[2] + G[2] + K[0] + 0.01 * bobAmp + d * 0.012 + moveZ * 0.006 + J[0] * 0.03);
      tmp.e.set(B.r[0] + G[3] + K[1] + S[1] * 0.9 + Bd[1] * 0.6 + J[2] * 0.03 + climb + idle2 * 0.002 + br * br * 0.012 * bob, B.r[1] + G[4] + K[2] + S[0] * 0.9 + J[4] * 0.02 + br * 0.012 * bob, B.r[2] + G[5] + K[3] + S[2] * 0.9 - moveX * 0.045 + J[3] * 0.03 - d * 0.05 + br * 0.016 * bob, 'YXZ'); gun.quaternion.setFromEuler(tmp.e); if (knife) gun.quaternion.multiply(KNIFE_Q);

      // ---- moving parts ----
      slideCyc = Math.max(0, slideCyc - dt / 0.075); trig = Math.max(0, trig - dt / 0.12); const P = rig.parts, cyc = Math.sin(Math.min(1, slideCyc) * Math.PI) * (slideCyc > 0 ? 1 : 0); let slide = cyc, bolt = clip && clip.bolt ? keys(clip.bolt, t, 1)[0] : rig.fam === 'rifle' && !STILL.has(id) ? cyc : 0;
      if (clip && clip.kind === 'reload' && clip.slideOpen) { const s = clip.slideOpen; slide = t < s ? (t > s - 0.05 ? 1 : slideLock ? 0.92 : 0) : 0; if (t >= s) slideLock = 0; } else if (slideLock) slide = Math.max(slide, slideCyc > 0.5 ? slide : 0.92);
      if (P.slide) P.slide.position.set(P.slide.userData.rest[0], P.slide.userData.rest[1], P.slide.userData.rest[2] + slide * rig.travel.slide[2]);
      if (P.bolt) { const r = P.bolt.userData.rest, tv = rig.travel.bolt, turn = clip && clip.turn ? keys(clip.turn, t, 1)[0] : 0; P.bolt.position.set(r[0], r[1], r[2] + bolt * tv[2]); P.bolt.quaternion.setFromAxisAngle(tmp.v.set(0, 0, 1), turn * 1.05); if (rig.grips.bolt) { rig.boltM ||= new THREE.Matrix4(); tmp.m.makeTranslation(-r[0], -r[1], -r[2]); rig.boltM.compose(P.bolt.position, P.bolt.quaternion, tmp.v.set(1, 1, 1)).multiply(tmp.m); } }
      if (P.trigger) P.trigger.rotation.x = -0.24 * trig; if (P.hammer) P.hammer.rotation.x = slide > 0.15 || slideLock ? 0.75 : slideCyc > 0 ? 0.4 : 0;

      // ---- hands ----
      hand(clip && clip.rh, t, 'right', RH); if (trig > 0 && rig.grips.right.pose === RH.pose && rig.fam !== 'knife') { const f = RH.pose.f.map((q) => q.slice()); f[0][1] += 0.16 * trig; f[0][2] += 0.1 * trig; RH.pose = { f, t: RH.pose.t }; }
      hand(clip && clip.lh ? clip.lh : null, t, 'left', LH); if (rig.fam === 'grenade' && clip && clip.kind === 'throw') RH.pose = lerpPose(RH.pose, RELAX, smooth(t / 0.2));
      const showLeft = !!rig.grips.left || (clip && clip.lh); // weapon space -> camera space
      for (const h of [RH, LH]) { h.p.applyQuaternion(gun.quaternion).add(gun.position); h.q.premultiply(gun.quaternion); }
      // magazine: rides in the left hand while held, falls free after `drop`
      if (P.mag && clip && clip.kind === 'reload') { const m = P.mag, r = m.userData.rest, held = clip.held.findIndex((h) => t >= h[0] && t < h[1]), done = t >= clip.held[clip.held.length - 1][1]; let vis = true;
        if (held >= 0) { const g = rig.grips.mag; tmp.q.copy(gun.quaternion).invert(); const q = tmp.q2.copy(LH.q).premultiply(tmp.q).multiply(tmp.inv.copy(g.q).invert()); tmp.v.set(...r).sub(g.p).applyQuaternion(q); m.position.copy(LH.p).sub(gun.position).applyQuaternion(tmp.q).add(tmp.v); m.quaternion.copy(q); } else if (clip.drop && t >= clip.drop && !done) { const s = (t - clip.drop) * clipDur; m.position.set(r[0], r[1] - 0.3 * s - 4.9 * s * s, r[2] + 0.1 * s + 1.3 * s * s); m.rotation.set(-0.8 * s, 0, 0.5 * s); vis = s < 0.4; } else { m.position.set(...r); m.quaternion.identity(); vis = done || !clip.drop || t < clip.drop; } m.visible = vis; }
      // the thrown grenade already flies in the world: never draw it in the hand after the event
      if (rig.fam === 'grenade') { const out = clip && clip.kind === 'throw'; if (P.pin) { const off2 = pinned && (!clip || clip.kind !== 'pin' || t > 0.62); P.pin.visible = !off2 && !out; if (clip && clip.kind === 'pin' && t > PIN.pull) { P.pin.position.x = P.pin.userData.rest[0] - smooth((t - PIN.pull) / 0.14) * 0.05; } } rig.model.visible = !out; } else rig.model.visible = true;
      if (blend < 1) { blend = Math.min(1, blend + dt / 0.13); const k = smooth(blend); if (from.ok) { LH.p.lerpVectors(from.lp, LH.p, k); LH.q.slerpQuaternions(from.lq, LH.q.clone(), k); RH.p.lerpVectors(from.rp, RH.p, k); RH.q.slerpQuaternions(from.rq, RH.q.clone(), k); if (from.lpose && k < 1) LH.pose = lerpPose(from.lpose, LH.pose, k); const op = tmp.v.lerpVectors(from.p, gun.position, k); gun.position.copy(op); gun.quaternion.slerpQuaternions(from.q, gun.quaternion.clone(), k); } }
      from.seen = true; arms.place('right', RH.p, RH.q, RH.pose); arms.left.group.visible = !!showLeft; if (showLeft) arms.place('left', LH.p, LH.q, LH.pose);
      if (clip && t >= 1) { const k = clip.kind, soft = clip.soft; if (soft) play(null, 0.2); clip = null; restParts(); if (k === 'throw') { hidden = true; if (mid !== id) equip(null); } }
      if (hidden) { root.visible = false; }
    },
    // world position of the muzzle: same screen point and depth as the drawn weapon
    muzzleWorld(camera) { return project(camera, rig && rig.model.userData.muzzle); },
    ejectWorld(camera) { return project(camera, rig && rig.model.userData.eject); },
    renderIcon, get weapon() { return id; }, get busy() { return clip ? clip.kind : ''; }, get visible() { return root.visible; },
    prewarm(list = ['ak47', 'm4a4', 'm4a1s', 'usp', 'glock', 'knife']) { for (const m of list) rigFor(m); },
    dispose() { scene.remove(root, keyL, rimL); arms.dispose(); },
    dev: { THREE, buildWeapon, triangles, makeEnvironment, renderIcon, gun, arms, state: () => ({ clip: clip && clip.kind, clipT }) },
  };
  let setTimeoutHit = 0;
  function project(camera, pt) {
    if (!rig || !root.visible || !pt) return null; const p = new V3(...pt).applyQuaternion(gun.quaternion).add(gun.position), depth = -p.z, ty = Math.tan(cam.fov * Math.PI / 360), tx = ty * cam.aspect, wy = Math.tan(camera.fov * Math.PI / 360), wx = wy * camera.aspect, D = depth / 0.0254;
    return new V3(p.x / (depth * tx) * wx * D, p.y / (depth * ty) * wy * D, -D).applyQuaternion(camera.quaternion).add(camera.position).toArray();
  }
  return api;
}
