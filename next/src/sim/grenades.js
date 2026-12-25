// Thrown grenades: flight, detonation, smoke volumes, fire. Pure and deterministic. Owner: gunplay.
//
// sim.grenades = [{ gid, kind, by, team, pos, vel, t, state: 'fly'|'smoke'|'fire', rest, ... }] (plain JSON)
//   fly:   t = seconds since the throw; rest = lies still
//   smoke: t = seconds since it opened; time = life; holes = [{ pos, r, t }] torn by explosions, closing again
//   fire:  t = seconds burning; time = life; pts = [[x, y, z, delay]] flames on the ground
import { TICK, clamp, dirFrom, eyeHeight, lerp } from '../shared.js';
import { GRENADES, PROFILES } from './weapons.js';
import { damageScale, dealDamage } from './combat.js';
import { headPos, nodeAt, rayPlayer } from './hitboxes.js';

const GRAVITY = 320, BOUNCE = 0.45, SOFT = 0.22, RADIUS = 2.2, THROW = 680, DEG = Math.PI / 180;
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** strength 1 = far, 0.5 = medium, 0 = near. With predict only the event is raised (gid 0). */
export function throwGrenade(sim, p, { kind, strength = 1, from, yaw, pitch, predict = false }) {
  if (!GRENADES[kind]) return null;
  const up = Math.min(1.5, pitch + 10 * DEG * (1 - Math.abs(pitch) / (Math.PI / 2))), dir = dirFrom(yaw, up), v = THROW * (0.32 + 0.68 * strength);
  const start = [from[0], from[1] - 10 * (1 - strength), from[2]], k = 16 * roll(sim.world, start, dir.map((x) => x * 16)).frac;
  const g = { gid: predict ? 0 : sim.nextId++, kind, by: p.id, team: p.team, pos: start.map((x, i) => x + dir[i] * k), vel: dir.map((x, i) => x * v + p.vel[i] * 1.1), t: 0, state: 'fly', rest: false };
  sim.events.push({ t: 'throw', id: p.id, kind, gid: g.gid, strength, pos: g.pos.slice(), vel: g.vel.slice() });
  if (!predict) sim.grenades.push(g);
  return g;
}

// sweeps the grenade's own body, a small cube around `pos`, so it goes through gaps that it fits through and never hangs in an edge
function roll(world, pos, move) { const at = [pos[0], pos[1] - RADIUS, pos[2]]; return world.hull(at, at.map((x, i) => x + move[i]), RADIUS, RADIUS * 2, { shot: true }); }
// first player in the way: a soft bounce off the body
function body(sim, g, d, len) {
  let best = null; for (const q of sim.players.values()) {
    if (!q.alive || q.hidden || (q.id === g.by && g.t < 0.3)) continue; const k = rayPlayer(g.pos, d, best ? best.dist : len, q, RADIUS); if (!k) continue;
    const x = g.pos[0] + d[0] * k.dist - q.pos[0], z = g.pos[2] + d[2] * k.dist - q.pos[2], l = Math.hypot(x, z); if (l > 1e-3 && x * d[0] + z * d[2] < 0) best = { dist: k.dist, n: [x / l, 0, z / l] };
  }
  return best;
}
function fly(sim, g) {
  g.t += TICK; if (g.rest) return null;
  g.vel[1] -= GRAVITY * TICK; let left = TICK, floor = null;
  for (let i = 0; i < 4 && left > 1e-5; i++) {
    const sp = Math.hypot(g.vel[0], g.vel[1], g.vel[2]); if (sp < 1e-3) break;
    const step = g.vel.map((v) => v * left), len = sp * left, h = roll(sim.world, g.pos, step), q = body(sim, g, g.vel.map((v) => v / sp), len * h.frac), f = q ? q.dist / len : h.frac;
    for (let k = 0; k < 3; k++) g.pos[k] += step[k] * f; left *= 1 - f; if (!q && !h.n) break;
    const n = q ? q.n : h.n, vn = g.vel[0] * n[0] + g.vel[1] * n[1] + g.vel[2] * n[2], ground = n[1] > 0.7; if (vn >= 0) break;
    if (ground) floor = h;
    if (ground && vn > -70) { // too slow to jump again: slide and stop
      for (let k = 0; k < 3; k++) g.vel[k] = (g.vel[k] - vn * n[k]) * 0.86; if (Math.hypot(...g.vel) < 24) { g.vel = [0, 0, 0]; g.rest = true; break; }
    } else {
      for (let k = 0; k < 3; k++) g.vel[k] = (g.vel[k] - 2 * vn * n[k]) * (q ? SOFT : BOUNCE);
      sim.events.push({ t: 'bounce', gid: g.gid, pos: g.pos.slice(), mat: q ? 'dirt' : h.mat, kind: g.kind, speed: Math.round(-vn * (q ? 0.5 : 1)) });
    }
  }
  return floor;
}

const detonate = (sim, g, n) => sim.events.push({ t: 'detonate', gid: g.gid, kind: g.kind, pos: g.pos.slice(), n: n || [0, 1, 0], by: g.by });
const thrower = (sim, g) => sim.players.get(g.by) || null;
/** Eye, chest and pelvis: how much of a player an effect at `pos` can reach, 0..1. */
function exposure(sim, pos, q) { let c = 0; for (const s of [headPos(q), nodeAt(q, 'ribL'), nodeAt(q, 'hipR')]) if (sim.world.visible(pos, s)) c++; return c / 3; }

function explode(sim, g) {
  const G = GRENADES.he, at = [g.pos[0], g.pos[1] + 4, g.pos[2]], by = thrower(sim, g);
  detonate(sim, g);
  for (const q of [...sim.players.values()]) {
    const scale = damageScale(sim, by || { id: g.by, team: g.team }, q); if (!q.alive || !scale) continue;
    const mid = nodeAt(q, 'ribL'), d = dist3(at, [q.pos[0], clamp(at[1], q.pos[1], mid[1]), q.pos[2]]); if (d > G.radius) continue;
    const seen = exposure(sim, at, q); if (!seen) continue;
    const s = G.radius / 3, dmg = G.damage * Math.exp(-d * d / (2 * s * s)) * (0.55 + 0.45 * seen) * scale, l = dist3(mid, at) || 1;
    if (dmg >= 1) dealDamage(sim, q, by, { dmg, group: 'chest', weapon: 'he', armorPen: G.armorPen, pos: mid, dir: mid.map((v, i) => (v - at[i]) / l), tag: dmg / 60 });
  }
  for (const s of sim.grenades) if (s.state === 'smoke' && dist3(s.pos, at) < 260) (s.holes ||= []).push({ pos: at.slice(), r: 125, t: 0 });
}

function flash(sim, g) {
  const G = GRENADES.flash, P = PROFILES[sim.profile] || PROFILES.casual, at = [g.pos[0], g.pos[1] + 3, g.pos[2]];
  detonate(sim, g);
  for (const q of sim.players.values()) {
    if (!q.alive) continue;
    const eye = [q.pos[0], q.pos[1] + eyeHeight(q), q.pos[2]], d = dist3(at, eye); if (d > G.radius || !sim.world.visible(at, eye) || smokeDepth(sim, at, eye) > 90) continue;
    const v = dirFrom(q.yaw, q.pitch), dot = d < 1 ? 1 : (v[0] * (at[0] - eye[0]) + v[1] * (at[1] - eye[1]) + v[2] * (at[2] - eye[2])) / d;
    const angle = dot > 0.55 ? 1 : dot > 0 ? lerp(0.6, 1, dot / 0.55) : dot > -0.5 ? lerp(0.2, 0.6, (dot + 0.5) / 0.5) : 0.2, amount = angle * clamp(1.2 - d / G.radius, 0, 1); if (amount < 0.08) continue;
    const dur = G.blind * amount * P.blind; if (dur > (q.blind || 0)) q.blind = dur;
    sim.events.push({ t: 'blind', id: q.id, by: g.by, dur, amount });
  }
}

function ignite(sim, g, n) {
  const G = GRENADES.fire, W = sim.world, c = [g.pos[0], g.pos[1] + 14, g.pos[2]], pts = [], N = 24;
  for (let i = 0; i < N; i++) {
    const r = G.radius * Math.sqrt(i / (N - 1)), a = i * 2.39996 + g.gid, d = [Math.cos(a), 0, Math.sin(a)], w = r > 1 ? W.ray(c, d, r + 8) : null, k = w ? Math.max(0, w.dist - 10) : r; if (w && k < r * 0.35 && i) continue;
    const s = [c[0] + d[0] * k, c[1], c[2] + d[2] * k], f = W.ray(s, [0, -1, 0], 96); if (!f || f.n[1] < 0.6) continue;
    pts.push([+f.pos[0].toFixed(1), +f.pos[1].toFixed(1), +f.pos[2].toFixed(1), +(k / G.radius * 0.9).toFixed(2)]);
  }
  detonate(sim, g, n);
  if (!pts.length || smokeDensity(sim, c) > 0.3) { sim.events.push({ t: 'expire', gid: g.gid, kind: 'fire', pos: g.pos.slice(), smoked: true }); return false; }
  Object.assign(g, { state: 'fire', t: 0, time: G.time, pts, vel: [0, 0, 0], rest: true, tick: 0 }); return true;
}
function burn(sim, g) {
  g.t += TICK; g.tick += TICK; if (g.tick < 0.2) return; g.tick -= 0.2;
  const by = thrower(sim, g);
  for (const q of sim.players.values()) {
    const scale = damageScale(sim, by || { id: g.by, team: g.team }, q); if (!q.alive || !scale) continue;
    const on = g.pts.some((f) => f[3] < g.t && Math.hypot(f[0] - q.pos[0], f[2] - q.pos[2]) < 38 && q.pos[1] - f[1] > -20 && q.pos[1] - f[1] < 50); if (!on) continue;
    dealDamage(sim, q, by, { dmg: scale * GRENADES.fire.damage * Math.min(1, 0.4 + g.t * 0.6), group: 'leg', weapon: 'fire', pos: [q.pos[0], q.pos[1] + 12, q.pos[2]], dir: [0, 1, 0], tag: 0.35 });
  }
}

/** Runs every grenade by one tick. */
export function grenadeStep(sim) {
  const L = sim.grenades; if (!L || !L.length) return;
  const low = sim.map.bounds ? sim.map.bounds.min[1] - 400 : -4000, keep = [];
  const drop = (g) => sim.events.push({ t: 'expire', gid: g.gid, kind: g.kind, pos: g.pos.slice() });
  for (const g of L) {
    if (g.state === 'smoke') { g.t += TICK; if (g.holes) { for (const h of g.holes) h.t += TICK; g.holes = g.holes.filter((h) => h.t < HOLE); } if (g.t >= g.time) drop(g); else keep.push(g); continue; }
    if (g.state === 'fire') { if (!g.out) burn(sim, g); if (g.out || g.t >= g.time) drop(g); else keep.push(g); continue; }
    const G = GRENADES[g.kind], floor = fly(sim, g); if (g.pos[1] < low) { drop(g); continue; }
    if (g.kind === 'fire') {
      if (floor) { if (ignite(sim, g, floor.n.slice())) keep.push(g); } else if (g.t >= G.fuse) { const h = sim.world.ray(g.pos, [0, -1, 0], 110); if (h) g.pos = [g.pos[0], h.pos[1] + 2, g.pos[2]]; if (ignite(sim, g, [0, 1, 0])) keep.push(g); } else keep.push(g);
    } else if (g.t < G.fuse) keep.push(g);
    else if (g.kind === 'he') explode(sim, g);
    else if (g.kind === 'flash') flash(sim, g);
    else if (g.rest || g.t > 4) {
      detonate(sim, g); Object.assign(g, { state: 'smoke', t: 0, time: G.time, vel: [0, 0, 0], rest: true, holes: [] }); keep.push(g);
      for (const x of L) if (x.state === 'fire' && dist3(x.pos, g.pos) < G.radius + 90) x.out = true; // smoke puts fire out
    } else keep.push(g);
  }
  sim.grenades = keep;
}

// ---------------------------------------------------------------- smoke volume
// The cloud fills free space from the detonation point outwards, cell by cell, so it follows walls and doorways. The cells are
// not part of the state: they depend only on the map and the position, and are computed once per place on every machine.
export const SMOKE = { cell: 36, half: 6, count: 150, reach: 210 };
const HOLE = 3.2, stores = new WeakMap();
/** { origin, cells: [[x, y, z, d]], d: Float32Array(n^3) with -1 = no smoke, else 0 (centre) .. 1 (edge) } */
export function smokeCells(world, pos) {
  let store = stores.get(world); if (!store) stores.set(world, (store = new Map()));
  const key = pos.map((v) => v.toFixed(1)).join(','), old = store.get(key); if (old) return old;
  const { cell, half, count, reach } = SMOKE, n = half * 2 + 1, roof = world.ray([pos[0], pos[1] + 1, pos[2]], [0, 1, 0], 60), c = [pos[0], pos[1] + (roof ? Math.max(4, Math.min(20, roof.dist * 0.5)) : 20), pos[2]];
  const d = new Float32Array(n * n * n).fill(-1), queued = new Uint8Array(n * n * n), cells = [], buckets = Array.from({ length: 48 }, () => []), at = (x, y, z) => (x + half) + n * ((y + half) + n * (z + half));
  const metric = (x, y, z) => Math.hypot(x, y > 0 ? y * 1.12 : y * 1.3, z) * cell, put = (x, y, z) => { const m = metric(x, y, z); if (m <= reach) buckets[Math.min(47, Math.floor(m / reach * 47))].push([x, y, z, m]); };
  put(0, 0, 0); queued[at(0, 0, 0)] = 1; let most = 1;
  for (let b = 0; b < 48 && cells.length < count;) {
    const q = buckets[b].shift(); if (!q) { b++; continue; }
    const [x, y, z, m] = q, p = [c[0] + x * cell, c[1] + y * cell, c[2] + z * cell]; cells.push([p[0], p[1], p[2], m, at(x, y, z)]); most = Math.max(most, m);
    for (const [i, j, k] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const X = x + i, Y = y + j, Z = z + k; if (Math.abs(X) > half || Math.abs(Y) > half || Math.abs(Z) > half) continue; const u = at(X, Y, Z); if (queued[u]) continue;
      if (world.ray(p, [i, j, k], cell)) continue; // a wall between the two cells; the cell may still be reached another way
      queued[u] = 1; const m2 = metric(X, Y, Z); if (m2 <= reach) buckets[Math.max(b, Math.min(47, Math.floor(m2 / reach * 47)))].push([X, Y, Z, m2]);
    }
  }
  for (const q of cells) { q[3] /= most; d[q[4]] = q[3]; }
  const out = { origin: c, cells, d, reach: most + cell }; if (store.size > 24) store.delete(store.keys().next().value); store.set(key, out); return out;
}
/** How far a smoke has opened, 0..1, and how dense it still is, 0..1. */
export const smokeGrow = (g) => { const k = clamp(g.t / 0.9, 0, 1); return 0.3 + 0.7 * (1 - (1 - k) * (1 - k)); };
export const smokeFade = (g) => clamp((g.time - g.t) / 1.6, 0, 1);
/** Smoke density at a point, 0..1. */
export function smokeDensity(sim, p) { let m = 0; for (const g of sim.grenades || []) if (g.state === 'smoke') m = Math.max(m, density(sim.world, g, p[0], p[1], p[2])); return m; }
function density(world, g, x, y, z) {
  const S = smokeCells(world, g.pos), { cell, half } = SMOKE, n = half * 2 + 1, i = Math.round((x - S.origin[0]) / cell) + half, j = Math.round((y - S.origin[1]) / cell) + half, k = Math.round((z - S.origin[2]) / cell) + half;
  if (i < 0 || j < 0 || k < 0 || i >= n || j >= n || k >= n) return 0; const d = S.d[i + n * (j + n * k)]; if (d < 0 || d > smokeGrow(g)) return 0;
  for (const h of g.holes || []) if (Math.hypot(x - h.pos[0], y - h.pos[1], z - h.pos[2]) < holeRadius(h)) return 0;
  return smokeFade(g);
}
/** Radius of a hole torn by an explosion: opens at once, closes over about three seconds. */
export const holeRadius = (h) => h.r * Math.min(1, h.t / 0.08 + 0.3) * (1 - clamp((h.t - 0.9) / (HOLE - 0.9), 0, 1));
/** Units of dense smoke on the line a-b. */
export function smokeDepth(sim, a, b) {
  let sum = 0; const L = dist3(a, b) || 1, d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L, (b[2] - a[2]) / L], step = 12;
  for (const g of sim.grenades || []) {
    if (g.state !== 'smoke') continue;
    const S = smokeCells(sim.world, g.pos), o = S.origin, t = clamp((o[0] - a[0]) * d[0] + (o[1] - a[1]) * d[1] + (o[2] - a[2]) * d[2], 0, L), R = S.reach, near = Math.hypot(a[0] + d[0] * t - o[0], a[1] + d[1] * t - o[1], a[2] + d[2] * t - o[2]); if (near > R) continue;
    const h = Math.sqrt(R * R - near * near), t1 = Math.min(L, t + h); for (let s = Math.max(0, t - h) + step / 2; s < t1; s += step) sum += step * density(sim.world, g, a[0] + d[0] * s, a[1] + d[1] * s, a[2] + d[2] * s);
  }
  return sum;
}
/** True if smoke hides b from a. Used by the bots, by the kill info and by the flash. */
export const smokeBlocks = (sim, a, b) => smokeDepth(sim, a, b) > 54;

