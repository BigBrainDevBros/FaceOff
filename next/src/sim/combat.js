// Weapon handling, bullets and damage. Pure and deterministic. Owner: gunplay.
//
// All timers in p.fire are countdowns that move once per command, never absolute times, so client prediction and the
// server agree whatever their clocks say. The random part of a bullet comes from player id + cmd.seq + shot counter.
//
// Fields other modules may read (all JSON):
//   p.punch [pitch, yaw]   recoil in radians; the bullet leaves along view angles + punch
//   p.tagMul 0..1          slow-down after being hit, multiply the top speed by it (recovers by itself)
//   p.blind                seconds of flash left (0 = sees)
//   p.scope 0|1|2          zoom level; statsFor(id, profile).scope.fov[level - 1] is the field of view
//   p.fire.wait            seconds until the weapon is ready again (<= 0 ready); p.fire.reload = seconds of reload left (0 = none), p.fire.reloadDur
//   p.fire.idx             position in the spray pattern; p.fire.heat = firing inaccuracy in mrad; p.fire.shots = shots fired so far
//   p.fire.pin             grenade in hand: 0 safe, 1 far throw ready, 2 near, 3 medium; p.fire.after > 0 right after the throw
import { BTN, MATERIALS, TICK, clamp, dirFrom, eyeHeight, lerp } from '../shared.js';
import { PROFILES, statsFor } from './weapons.js';
import { rayPlayer } from './hitboxes.js';
import { smokeBlocks, throwGrenade } from './grenades.js';

export const hitGroups = { head: 4, chest: 1, stomach: 1.25, arm: 1, leg: 0.75 };
const DEG = Math.PI / 180, QUEUE = 0.1, CLIP_AT = 0.78; // a click this early still fires; share of the reload after which the magazine is in
const push3 = (o, d, k) => [o[0] + d[0] * k, o[1] + d[1] * k, o[2] + d[2] * k];

/** Where the player really looks from: the smoothed eye that the camera draws, so a bullet starts exactly at the screen centre. */
export const eyeOf = (p) => [p.pos[0], p.pos[1] + eyeHeight(p) + ((p.move && p.move.stepOffset) || 0), p.pos[2]];

export function initCombat(p) {
  const shots = (p.fire && p.fire.shots) || 0; // keeps counting over respawns, so no two sprays share their random numbers
  p.fire = { cur: '', wait: 0, held: false, alt: false, queue: 0, reload: 0, reloadDur: 0, filled: false, want: false, idx: 0, since: 9, tgt: [0, 0], heat: 0, shots, scopeT: 0, rescope: 0, air: 0, eye: null, pin: 0, pinT: 0, after: 0, dmgBy: {} };
  p.punch = [0, 0]; p.tagMul = 1; p.blind = 0;
}

/** Id of the weapon or grenade in hand, '' when the hand is empty (just after a throw). */
export function heldId(p) { const w = p.weapons[p.slot]; return Array.isArray(w) ? w[0] || '' : w ? w.id : ''; }
const has = (p, s) => { const w = p.weapons[s]; return Array.isArray(w) ? w.length > 0 : !!w; };
const bestSlot = (p) => (has(p, 1) ? 1 : has(p, 2) ? 2 : 3);

// ---------------------------------------------------------------- accuracy
function accNow(p, S) {
  if (!S.scope || !S.scoped || !p.scope) return S.acc;
  const k = clamp(p.fire.scopeT / S.scope.time, 0, 1); if (k >= 1) return S.scoped;
  const o = {}; for (const key in S.acc) o[key] = lerp(S.acc[key], S.scoped[key], k * k); return o;
}
/** Current cone in thousandths of a radian: [inaccuracy, constant spread]. */
function cone(p, S) {
  const A = accNow(p, S), P = S.profile, max = p.scope && S.scopedSpeed ? S.scopedSpeed : S.speed, v = Math.hypot(p.vel[0], p.vel[2]) / max;
  // up to walking speed the penalty grows evenly, above it with the profile's power
  const x = clamp((v - P.moveFrom) / (0.95 - P.moveFrom), 0, 1), air = !p.onGround && p.fire.air > P.airGrace;
  return [lerp(A.stand, A.crouch, p.duck || 0) + (x > 0 ? A.move * (v < 0.55 ? x : Math.pow(x, P.movePow)) : 0) + (air ? A.jump : 0) + p.fire.heat, A.spread];
}
/** Largest angle in radians by which the next bullet can miss the aim line. */
export function spreadOf(p, sim) { const S = statsFor(heldId(p), sim.profile); if (!S || S.slot > 2) return 0; const c = cone(p, S); return Math.atan((c[0] + c[1]) * 1e-3); }
/** For the HUD. spreadDeg = cone radius in degrees. punch [pitch, yaw] (radians, up and left positive) = where the next bullet goes
 *  relative to the CENTRE OF THE SCREEN: zero in casual, because there the camera already shows the whole recoil. */
export function crosshairOf(p, sim) { const k = 1 - (PROFILES[sim.profile] || PROFILES.casual).view; return { spreadDeg: spreadOf(p, sim) / DEG, punch: [p.punch[0] * k, p.punch[1] * k] }; }

// four numbers in 0..1 that depend only on who shoots, which command and which shot
export function shotRandom(id, seq, shot) {
  let s = (Math.imul(id + 1, 0x9e3779b1) ^ Math.imul((seq | 0) + 11, 0x85ebca6b) ^ Math.imul(shot + 101, 0xc2b2ae35)) >>> 0; const out = [];
  for (let i = 0; i < 4; i++) { s = (s + 0x6d2b79f5) >>> 0; let z = Math.imul(s ^ (s >>> 15), s | 1); z ^= z + Math.imul(z ^ (z >>> 7), z | 61); out.push(((z ^ (z >>> 14)) >>> 0) / 4294967296); }
  return out;
}
function spreadDir(yaw, pitch, x, y) {
  const f = dirFrom(yaw, pitch), sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
  const d = [f[0] + cy * x + sy * sp * y, f[1] + cp * y, f[2] - sy * x + cy * sp * y], l = Math.hypot(d[0], d[1], d[2]); return [d[0] / l, d[1] / l, d[2] / l];
}

// ---------------------------------------------------------------- bullets
const PEN_UNITS = 34, MAX_WALLS = 3; // units of "pen 1" material that a pistol bullet can cross
/** Follows one bullet through the world and the enemies of `p`. Returns { impacts, end, hits: [{ id, group, part, pos, dist, dmg, wall }] } without changing anything. */
export function traceBullet(sim, p, from, dir, S) {
  const W = sim.world, impacts = [], hits = [], pad = S.profile.hitPad; let o = from, dist = 0, left = S.range, power = 1, walls = 0, last = null, end = null;
  const enter = (h, thick) => { // pays for `thick` units of a material, false = the bullet stays in it
    const max = PEN_UNITS * ((MATERIALS[h.mat] || {}).pen ?? 0.5) * S.wall; if (!(thick > 0) || thick > max || walls >= MAX_WALLS) return false;
    walls++; power *= 0.92 - 0.72 * (thick / max); return S.damage * power * Math.pow(S.rangeMod, dist / 500) >= 1;
  };
  for (let guard = 0; guard < 12; guard++) {
    let h = W.ray(o, dir, left);
    if (h && h.brush === last && h.dist < 0.1) { o = push3(o, dir, 0.1); left -= 0.1; h = W.ray(o, dir, left); if (h && h.brush === last && h.dist < 0.1) break; }
    const lim = h ? h.dist : left;
    if (last && lim > 0.4) { // overlapping brushes: the last wall may have ended inside another one, which a ray from the inside does not report
      const r = W.ray(push3(o, dir, lim - 0.05), [-dir[0], -dir[1], -dir[2]], lim - 0.2);
      if (r && r.brush !== last) { const t = lim - 0.05 - r.dist; if (!enter(r, t)) { break; } o = push3(o, dir, t - 0.02); left -= t; dist += t; last = r.brush; end = o; impacts.push({ pos: o, n: r.n.slice(), mat: r.mat, exit: true, player: 0 }); continue; }
    }
    let best = null;
    for (const q of sim.players.values()) {
      if (q.id === p.id || q.team === p.team || !q.alive || q.hidden) continue; // hidden: a guest does not know where this enemy really is
      const k = rayPlayer(o, dir, best ? best.dist : lim, q, pad); if (k) { best = k; best.q = q; }
    }
    if (best) {
      const pos = push3(o, dir, best.dist), full = dist + best.dist, group = best.part === 'neck' && S.profile.neckIsHead ? 'head' : best.group;
      impacts.push({ pos, n: best.n, mat: 'flesh', exit: false, player: best.q.id });
      hits.push({ id: best.q.id, group, part: best.part, pos, dist: full, wall: walls > 0, dmg: S.damage * power * Math.pow(S.rangeMod, full / 500) * (group === 'head' ? S.headMul : hitGroups[group]) });
      end = pos; break;
    }
    if (!h) { end = push3(o, dir, left); break; }
    dist += h.dist; left -= h.dist; end = h.pos.slice(); impacts.push({ pos: end, n: h.n.slice(), mat: h.mat, exit: false, player: 0 });
    const thick = S.wall ? W.exitDist(h.brush, h.pos, dir) : 0; if (!enter(h, thick)) break;
    const out = push3(h.pos, dir, thick), back = W.ray(push3(out, dir, 0.5), [-dir[0], -dir[1], -dir[2]], 1);
    impacts.push({ pos: out, n: back ? back.n.slice() : dir.slice(), mat: h.mat, exit: true, player: 0 });
    o = push3(out, dir, -0.02); dist += thick; left -= thick; last = h.brush; end = out; if (left <= 0) break;
  }
  return { impacts, end: end || push3(from, dir, S.range), hits };
}

/** Splits damage between health and armour. Legs have none; the head needs a helmet. */
export function armorSplit(q, dmg, group, pen) {
  if (q.armor <= 0 || group === 'leg' || (group === 'head' && !q.helmet)) return [dmg, 0];
  let hp = dmg * pen, ar = (dmg - hp) / 2; if (ar > q.armor) { ar = q.armor; hp = dmg - ar * 2; } return [hp, ar];
}
/** Applies damage and raises 'hurt' (and 'death' through sim.kill). info: { dmg, group, weapon, armorPen, pos, dir, wall, tag, ...extra event fields } */
export function dealDamage(sim, q, by, info) {
  if (!q || !q.alive || !(info.dmg > 0)) return 0;
  const { dmg: raw, group, weapon, armorPen = 1, pos, dir, wall = false, tag = 1, ...extra } = info, split = armorSplit(q, raw, group, armorPen);
  const dmg = Math.max(1, Math.floor(split[0] + 1e-6)), armorDmg = Math.min(q.armor, Math.ceil(split[1])), real = Math.min(q.hp, dmg), P = PROFILES[sim.profile] || PROFILES.casual, me = by && by.id !== q.id;
  const armoured = armorDmg > 0; q.armor -= armorDmg; q.hp = Math.max(0, q.hp - dmg); const kill = q.hp <= 0;
  if (me) { by.stats.damage += real; q.fire.dmgBy[by.id] = (q.fire.dmgBy[by.id] || 0) + real; }
  if (tag > 0) q.tagMul = Math.min(q.tagMul ?? 1, lerp(1, P.tag, clamp(tag, 0, 1)));
  if (P.flinch && group !== 'leg') { const r = shotRandom(q.id, by ? by.lastCmdSeq : 0, dmg), k = (group === 'head' ? 2.4 : 1.1) * (armoured ? 0.3 : 1) * DEG * P.flinch; q.fire.tgt[0] += k * (0.6 + 0.4 * r[0]); q.fire.tgt[1] += k * (r[1] - 0.5); }
  sim.events.push({ t: 'hurt', id: q.id, by: by ? by.id : 0, weapon, dmg, armorDmg, hp: q.hp, group, pos: pos.slice(), dir: dir.slice(), kill, wall, armored: armoured, ...extra });
  if (kill) {
    let assist = 0, most = 40; for (const k in q.fire.dmgBy) if (+k !== (by ? by.id : 0) && q.fire.dmgBy[k] >= most) { most = q.fire.dmgBy[k]; assist = +k; }
    sim.kill(q, by || null, { weapon, head: group === 'head', wall, pos: pos.slice(), dir: dir.slice(), assist, ...extra });
  }
  return dmg;
}

const rewound = (sim, p, cmd, fn) => (sim.rewind ? sim.rewind(p, cmd.viewTick, fn) : fn());

function shoot(sim, p, cmd, S, w, from, yaw, pitch, predict) {
  const f = p.fire, c = cone(p, S), r = shotRandom(p.id, cmd.seq, f.shots), a = r[0] * c[0] * 1e-3, b = r[2] * c[1] * 1e-3, ta = r[1] * 2 * Math.PI, tb = r[3] * 2 * Math.PI;
  const dir = spreadDir(yaw + p.punch[1], pitch + p.punch[0], Math.cos(ta) * a + Math.cos(tb) * b, Math.sin(ta) * a + Math.sin(tb) * b);
  const shotIndex = Math.round(f.idx), T = rewound(sim, p, cmd, () => traceBullet(sim, p, from, dir, S));
  sim.events.push({ t: 'shot', id: p.id, weapon: w.id, from: from.slice(), dir, shotIndex, seq: cmd.seq, impacts: T.impacts, end: T.end, silenced: !!S.silenced, spread: +(c[0] + c[1]).toFixed(2), predicted: predict });
  if (!predict) for (const h of T.hits) dealDamage(sim, sim.players.get(h.id), p, { dmg: h.dmg, group: h.group, weapon: w.id, armorPen: S.armorPen, pos: h.pos, dir, wall: h.wall, tag: S.damage / 33, dist: Math.round(h.dist), smoke: smokeBlocks(sim, from, h.pos), blind: p.blind > 0.6, noscope: !!S.scope && !p.scope, air: !p.onGround });
  // recoil: walk one step along the pattern, starting from wherever the spray has recovered to
  const R = S.recoil, n = R.length - 1, at = (i) => { const k = Math.min(n, Math.floor(i)), u = Math.min(1, i - k), q = R[Math.min(n, k + 1)]; return [lerp(R[k][0], q[0], u), lerp(R[k][1], q[1], u)]; }, A = at(Math.min(n, f.idx)), B = at(Math.min(n, f.idx + 1));
  f.tgt[0] += B[0] - A[0]; f.tgt[1] += B[1] - A[1]; for (const i of [0, 1]) p.punch[i] += (f.tgt[i] - p.punch[i]) * 0.3;
  f.idx = Math.min(n, f.idx + 1); f.shots++; f.heat += accNow(p, S).fire; w.mag--;
}

function swing(sim, p, cmd, S, w, heavy, from, predict) {
  const f = p.fire, M = heavy ? S.melee.heavy : S.melee.light, dir = dirFrom(p.yaw, p.pitch);
  const T = rewound(sim, p, cmd, () => {
    let best = null;
    for (const q of sim.players.values()) {
      if (q.id === p.id || q.team === p.team || !q.alive || q.hidden) continue;
      const k = rayPlayer(from, dir, M.reach, q, 1) || rayPlayer(from, dir, M.reach - 6, q, S.melee.width); if (!k || (best && k.dist >= best.dist)) continue;
      const pos = push3(from, dir, k.dist), wall = sim.world.ray(from, dir, Math.max(0, k.dist - 1)); if (wall) continue;
      const dx = q.pos[0] - p.pos[0], dz = q.pos[2] - p.pos[2], l = Math.hypot(dx, dz) || 1, v = dirFrom(q.yaw, 0); best = { q: q.id, dist: k.dist, pos, group: k.group === 'head' ? 'chest' : k.group, back: (dx * v[0] + dz * v[2]) / l > 0.475 };
    }
    return best;
  });
  const h = T ? null : sim.world.ray(from, dir, M.reach), first = f.since > M.cycle + 0.45;
  sim.events.push({ t: 'swing', id: p.id, heavy, hit: T ? 'player' : h ? 'world' : 'none', pos: T ? T.pos : h ? h.pos.slice() : null, n: h ? h.n.slice() : null, mat: h ? h.mat : '', back: !!(T && T.back), dir });
  if (T && !predict) dealDamage(sim, sim.players.get(T.q), p, { dmg: T.back ? M.back : first ? M.first : M.next, group: T.group, weapon: w.id, armorPen: S.armorPen, pos: T.pos, dir, tag: 1, back: T.back });
  return M.cycle;
}

// ---------------------------------------------------------------- one command
function setScope(sim, p, level) { if (p.scope === level) return; p.scope = level; p.fire.scopeT = 0; sim.events.push({ t: 'scope', id: p.id, level }); }
function pickSlot(p, slot) {
  if (slot < 1 || slot > 4 || !has(p, slot)) return;
  if (slot === 4 && p.slot === 4) { const g = p.weapons[4], i = g.findIndex((x) => x !== g[0]); if (i > 0) p.weapons[4] = [...g.slice(i), ...g.slice(0, i)]; return; } // same key again: next kind of grenade
  if (slot !== p.slot) { p.lastSlot = p.slot; p.slot = slot; }
}
function recover(p, S) {
  const f = p.fire, P = S.profile; f.since = Math.min(9, f.since + TICK);
  const wait = S.auto ? S.cycle * 1.15 : Math.min(0.11, (S.cycle || 0.2) * 0.5);
  if (f.since > wait) {
    const k = Math.exp(-TICK / P.settleTo), l = Math.hypot(f.tgt[0], f.tgt[1]) * k, s = l > 0 ? k * Math.max(0, l - 3 * DEG * TICK) / l : 0; f.tgt[0] *= s; f.tgt[1] *= s;
    f.idx = Math.max(0, f.idx - TICK * (5 + f.idx * 8));
  }
  const g = 1 - Math.exp(-55 * TICK); for (const i of [0, 1]) { p.punch[i] += (f.tgt[i] - p.punch[i]) * g; if (Math.abs(p.punch[i]) < 1e-5 && !f.tgt[i]) p.punch[i] = 0; }
  const A = accNow(p, S); f.heat *= Math.pow(10, -TICK / lerp(A.rec, A.recDuck, p.duck || 0)); if (f.heat < 0.03) f.heat = 0;
  if (p.onGround) { if (f.air > 0.12) f.heat += A.land; f.air = 0; } else f.air = Math.min(9, f.air + TICK);
}

/** Runs one command. opts.predict: same shots and events, but nobody is hurt and no grenade is created. */
export function combatStep(sim, p, cmd, opts = {}) {
  const f = p.fire, predict = !!opts.predict, b = cmd.buttons, eye = eyeOf(p), P = PROFILES[sim.profile] || PROFILES.casual;
  const was = f.eye && Math.hypot(eye[0] - f.eye[0], eye[1] - f.eye[1], eye[2] - f.eye[2]) < 40 ? f.eye : eye; f.eye = eye;
  const down = !!(b & BTN.FIRE), alt = !!(b & BTN.ALT), frac = cmd.fireFrac >= 0 && cmd.fireFrac <= 1 ? cmd.fireFrac : -1, fresh = down && (!f.held || frac >= 0), altFresh = alt && !f.alt;
  f.wait = Math.max(-TICK, f.wait - TICK); f.queue = fresh ? QUEUE : Math.max(0, f.queue - TICK);
  if ((p.tagMul ?? 1) < 1) p.tagMul = Math.min(1, p.tagMul + TICK * (1 - P.tag) / P.tagTime);
  if (p.blind > 0) p.blind = Math.max(0, p.blind - TICK);
  f.held = down; f.alt = alt;

  // what is in the hand
  if (cmd.slot) pickSlot(p, cmd.slot);
  if (f.after > 0) { f.after -= TICK; if (f.after <= 0) { f.after = 0; f.cur = ''; if (!has(p, 4)) p.slot = has(p, p.lastSlot) && p.lastSlot !== 4 ? p.lastSlot : bestSlot(p); } else if (p.slot === 4) return; else f.after = 0; }
  if (!has(p, p.slot)) p.slot = bestSlot(p);
  const id = heldId(p), S = statsFor(id, sim.profile), w = p.slot === 4 ? null : p.weapons[p.slot]; if (!S) return;
  if (id !== f.cur) {
    f.cur = id; f.wait = S.draw; f.reload = 0; f.want = false; f.queue = 0; f.idx = 0; f.rescope = 0; f.pin = 0; f.pinT = 0; f.heat = Math.min(f.heat, 4); if (p.scope) setScope(sim, p, 0);
    sim.events.push({ t: 'draw', id: p.id, weapon: id, dur: S.draw });
  }
  recover(p, S);

  if (p.slot === 4) { grenadeInHand(sim, p, cmd, S, eye, down, alt, predict); return; }

  // reload
  if (S.mag) {
    if (f.reload > 0) {
      if (P.reloadBreak && fresh && w.mag > 0 && !f.filled && f.reload < f.reloadDur - 0.15) { f.reload = 0; f.wait = Math.min(f.wait, 0.12); sim.events.push({ t: 'reloadcancel', id: p.id }); }
      else {
        f.reload -= TICK;
        if (!f.filled && f.reload <= f.reloadDur * (1 - CLIP_AT)) { const n = Math.min(S.mag - w.mag, w.reserve); w.mag += n; w.reserve -= n; f.filled = true; }
        if (f.reload <= 0) f.reload = 0;
      }
    }
    if (b & BTN.RELOAD) f.want = true;
    if (!f.reload && f.wait <= 0 && w.reserve > 0 && w.mag < S.mag && (f.want || w.mag <= 0)) {
      f.reload = f.reloadDur = S.reload; f.filled = false; f.want = false; f.queue = 0; f.rescope = 0; if (p.scope) setScope(sim, p, 0);
      sim.events.push({ t: 'reload', id: p.id, weapon: w.id, dur: S.reload });
    }
    if (f.want && (w.mag >= S.mag || w.reserve <= 0)) f.want = false;
  }

  // scope
  if (S.scope) {
    f.scopeT = Math.min(9, f.scopeT + TICK);
    if (altFresh && !f.reload) { if (f.wait > 0) { if (f.since < S.cycle) f.rescope = f.rescope ? 0 : 1; } else setScope(sim, p, (p.scope + 1) % (S.scope.fov.length + 1)); }
    if (f.rescope && f.wait <= 0 && !f.reload) { setScope(sim, p, f.rescope); f.rescope = 0; }
  }

  // trigger
  if (!sim.canFire) { f.queue = 0; return; }
  if (S.melee) {
    if ((down || f.queue > 0 || alt) && f.wait <= 0) { const heavy = alt && !down; f.wait = swing(sim, p, cmd, S, w, heavy, eye, predict); f.since = 0; f.queue = 0; }
    return;
  }
  if (fresh && w.mag <= 0) { if (!f.reload) sim.events.push({ t: 'dryfire', id: p.id }); f.queue = 0; return; }
  if (!((S.auto && down) || f.queue > 0) || f.wait > 0 || f.reload || w.mag <= 0) return;
  // moment of the shot inside this tick, as seconds before its end
  const s = Math.max(f.wait, fresh ? (frac >= 0 ? (frac - 1) * TICK : 0) : -TICK), sub = fresh && frac >= 0 && f.wait <= s, k = 1 + s / TICK;
  shoot(sim, p, cmd, S, w, sub ? [lerp(was[0], eye[0], k), lerp(was[1], eye[1], k), lerp(was[2], eye[2], k)] : eye, sub && Number.isFinite(cmd.fireYaw) ? cmd.fireYaw : cmd.yaw, sub && Number.isFinite(cmd.firePitch) ? cmd.firePitch : cmd.pitch, predict);
  f.wait = s + S.cycle; f.since = -s; f.queue = 0;
  if (S.scope && p.scope) { f.rescope = w.mag > 0 ? p.scope : 0; setScope(sim, p, 0); }
}

function grenadeInHand(sim, p, cmd, S, eye, down, alt, predict) {
  const f = p.fire; f.queue = 0;
  if (f.wait > 0) return;
  if (sim.canFire && (down || alt)) { if (!f.pin) sim.events.push({ t: 'pin', id: p.id, kind: S.id }); f.pin |= (down ? 1 : 0) | (alt ? 2 : 0); f.pinT = Math.min(9, f.pinT + TICK); return; }
  if (!f.pin) return;
  if (!sim.canFire) return; // round is over or frozen: keep it in the hand
  const strength = f.pin === 1 ? 1 : f.pin === 2 ? 0 : 0.5, kind = p.weapons[4][0];
  p.weapons[4] = p.weapons[4].slice(1); f.pin = 0; f.pinT = 0; f.after = 0.35; f.cur = ''; f.wait = 0;
  throwGrenade(sim, p, { kind, strength, from: eye, yaw: cmd.yaw, pitch: cmd.pitch, predict });
}
