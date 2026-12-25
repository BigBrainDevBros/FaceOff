// node tools/mapstats.mjs [map ...] [--matches 24] [--level 2] [--duo] [--picture folder]
// How a map plays, in numbers: sight lines, open ground, distances to the middle, and what bots do on it (wins per side,
// where they walk, where nobody ever goes, how far apart they fight). --picture also writes a plan with the walked paths.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import zlib from 'node:zlib';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { MAPS } from '../src/maps/index.js'; import { createWorld } from '../src/sim/world.js'; import { createWalker, flood } from '../src/maps/navgen.js';
import { createSim } from '../src/sim/sim.js'; import { createBot } from '../src/bot/bot.js';
import { arg, flag } from './lib.mjs';

const CELL = 50, cellOf = (x, z) => `${Math.round(x / CELL)},${Math.round(z / CELL)}`;

/** One bot match. Returns wins per side, the time spent per cell, fight distances and round lengths. */
export function playMatch(map, { seed, level = 2, duo = false, profile = 'casual' }) {
  const sim = createSim({ map, profile, seed, mode: duo ? 'duo' : 'duel' }), bots = new Map(), size = duo ? 2 : 1;
  for (let k = 0; k < size; k++) for (const team of [0, 1]) { const p = sim.addPlayer({ team, name: 'bot', bot: true }); bots.set(p.id, createBot(sim, p.id, level)); }
  const out = { wins: [0, 0, 0], heat: {}, fights: [], rounds: [], reasons: {}, meets: [], finished: false }; let live = 0, met = true;
  for (let i = 0; i < 64 * 60 * 25 && !out.finished; i++) {
    const cmds = {}; for (const [id, b] of bots) cmds[id] = b.think();
    for (const e of sim.step(cmds)) {
      if (e.t === 'phase' && e.phase === 'live') { live = sim.time; met = false; }
      else if (e.t === 'roundend') { out.wins[e.winner === 0 || e.winner === 1 ? e.winner : 2]++; out.rounds.push(sim.time - live); out.reasons[e.reason] = (out.reasons[e.reason] || 0) + 1; }
      else if (e.t === 'death' && e.by) { const a = sim.players.get(e.by), b = sim.players.get(e.id); if (a && b) out.fights.push([Math.round(Math.hypot(a.pos[0] - b.pos[0], a.pos[2] - b.pos[2])), ...a.pos.map(Math.round), ...b.pos.map(Math.round), a.team]); }
      else if (e.t === 'matchend') out.finished = true;
    }
    if (i % 8 === 0 && !met) { const alive = [...sim.players.values()].filter((p) => p.alive); if (alive.some((a) => a.team === 0 && alive.some((b) => b.team === 1 && sim.world.visible([a.pos[0], a.pos[1] + 64, a.pos[2]], [b.pos[0], b.pos[1] + 52, b.pos[2]])))) { met = true; out.meets.push(sim.time - live); } }
    if (i % 8 === 0 && sim.rules.state.phase === 'live') for (const p of sim.players.values()) if (p.alive) { const k = cellOf(p.pos[0], p.pos[2]) + ',' + (p.pos[1] > map.upper ? 1 : 0); out.heat[k] = (out.heat[k] || 0) + 1; }
  }
  return out;
}

/** The earliest moment two players running straight for it can see each other, in seconds, and where. */
export function firstSight(map, speed = 250) {
  const world = createWorld(map), pick = (t) => [...flood(map, map.spawns[t][0].pos).values()].filter((s, i) => i % 3 === 0 && s.dist < 2200).sort((a, b) => a.dist - b.dist), A = pick(0), B = pick(1); let best = { t: Infinity };
  for (const a of A) { if (a.dist / speed >= best.t) break; for (const b of B) { const t = Math.max(a.dist, b.dist) / speed; if (t >= best.t) break; if (world.visible([a.x, a.y + 64, a.z], [b.x, b.y + 52, b.z])) best = { t, from: [a.x, a.y, a.z], to: [b.x, b.y, b.z] }; } }
  return best;
}
/** Sight lines and cover, from every place a player can stand. */
export function sightStats(map) {
  const world = createWorld(map), spots = [...flood(map, map.spawns[0][0].pos).values()], eye = [], bare = [], DIRS = 48; let longest = { d: 0 }, long = 0, seen = 0, n = 0;
  for (const s of spots) {
    let far = 0, near = Infinity;
    for (let k = 0; k < DIRS; k++) {
      const a = (k / DIRS) * 2 * Math.PI, d = [Math.cos(a), 0, Math.sin(a)], h = world.ray([s.x, s.y + 64, s.z], d, 6000), low = world.ray([s.x, s.y + 40, s.z], d, 6000), e = h ? h.dist : 6000;
      eye.push(e); if (e > far) far = e; if (low && low.dist < near) near = low.dist; if (e > longest.d) longest = { d: Math.round(e), from: [s.x, s.y, s.z], to: [Math.round(s.x + d[0] * e), Math.round(s.z + d[2] * e)] };
    }
    if (far > 1500) long++; if (near > 170) bare.push({ ...s, near: Math.round(near) });
  }
  for (let i = 0; i < 6000; i++) { const a = spots[(i * 7919) % spots.length], b = spots[(i * 104729 + 13) % spots.length]; if (a === b) continue; n++; if (world.visible([a.x, a.y + 64, a.z], [b.x, b.y + 52, b.z])) seen++; }
  eye.sort((a, b) => a - b); bare.sort((a, b) => b.near - a.near); const holes = []; for (const b of bare) if (!holes.some((h) => Math.hypot(h.x - b.x, h.z - b.z) < 300)) holes.push(b);
  return { spots, area: Math.round(spots.length * 1024 / 1e4) / 100, median: Math.round(eye[eye.length >> 1]), p90: Math.round(eye[Math.floor(eye.length * 0.9)]), p99: Math.round(eye[Math.floor(eye.length * 0.99)]), longest, long: long / spots.length, bare: bare.length / spots.length, holes: holes.slice(0, 6).map((h) => [h.x, h.z, h.near]), seen: seen / n };
}

// a plain PNG writer, so that no image library is needed
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function plan(map, heat, fights, file) {
  const S = 2, { min, max } = map.bounds, w = Math.ceil((max[0] - min[0]) / S), h = Math.ceil((max[2] - min[2]) / S), px = Buffer.alloc(w * h * 3), W = createWalker(map), world = createWorld(map), spots = flood(map, map.spawns[0][0].pos), peak = Math.max(1, ...Object.values(heat)) * 0.35;
  const on = new Map(); for (const s of spots.values()) { const k = `${s.x},${s.z}`; if (!on.has(k) || on.get(k) < s.y) on.set(k, s.y); }
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = min[0] + i * S, z = min[2] + j * S, y = on.get(`${Math.round(x / 32) * 32},${Math.round(z / 32) * 32}`); let c = [38, 42, 46];
    if (y !== undefined) { const top = world.ray([x, y + 70, z], [0, -1, 0], 200), t = top ? top.pos[1] - y : 0; if (t > 20) c = [150, 126, 92]; else { const k = Math.min(1, ((heat[cellOf(x, z) + ',0'] || 0) + (heat[cellOf(x, z) + ',1'] || 0)) / peak), g = 214 + Math.min(30, y * 0.3); c = [g - 20 * k, g - 120 * Math.sqrt(k), g - 150 * Math.sqrt(k)]; } }
    else if (W.floor(x, z, 0) !== null) c = [120, 120, 120];
    px.set(c.map((v) => Math.max(0, Math.min(255, Math.round(v)))), (j * w + i) * 3);
  }
  const dot = (x, z, r, c) => { for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (i * i + j * j <= r * r) { const a = Math.round((x - min[0]) / S) + i, b = Math.round((z - min[2]) / S) + j; if (a >= 0 && b >= 0 && a < w && b < h) px.set(c, (b * w + a) * 3); } };
  for (const f of fights) { dot(f[4], f[6], 3, f[7] ? [40, 90, 200] : [220, 120, 20]); }
  map.spawns.forEach((l, t) => l.forEach((s) => dot(s.pos[0], s.pos[2], 7, t ? [220, 120, 20] : [40, 90, 200])));
  fs.writeFileSync(file, png(w, h, px));
}

if (!isMainThread && workerData && workerData.mapstats) { const { id, jobs } = workerData; for (const j of jobs) parentPort.postMessage(playMatch(MAPS[id], j)); }
else if (process.argv[1] && process.argv[1].endsWith('mapstats.mjs')) {
  const named = process.argv.slice(2).filter((a, i, l) => MAPS[a] && l[i - 1] !== '--picture'), matches = +arg('matches', 24), level = +arg('level', 2), duo = flag('duo'), pct = (v) => `${(100 * v).toFixed(1)} %`;
  for (const id of named.length ? named : Object.keys(MAPS)) {
    const map = MAPS[id], s = sightStats(map), cores = Math.min(os.cpus().length, matches || 1), jobs = Array.from({ length: matches }, (_, i) => ({ seed: 5000 + i * 17, level, duo }));
    console.log(`\n${id}: ${map.brushes.length} brushes, ${s.spots.length} spots, ${s.area} million square units`);
    console.log(`  sight: median ${s.median}, 90 % ${s.p90}, 99 % ${s.p99}, longest ${s.longest.d} (${s.longest.from} to ${s.longest.to}); spots with a line over 1500: ${pct(s.long)}; two random spots see each other: ${pct(s.seen)}`);
    console.log(`  no cover within 170: ${pct(s.bare)}, worst [x, z, distance]: ${JSON.stringify(s.holes)}`);
    const f = firstSight(map); console.log(`  two players running for it see each other after ${f.t.toFixed(1)} s at the earliest (${f.from} to ${f.to})`);
    if (!matches) continue;
    const results = (await Promise.all(Array.from({ length: cores }, (_, k) => new Promise((ok, no) => { const got = [], w = new Worker(new URL(import.meta.url), { workerData: { mapstats: true, id, jobs: jobs.filter((_, i) => i % cores === k) } }); w.on('message', (m) => got.push(m)); w.on('error', no); w.on('exit', () => ok(got)); })))).flat();
    const wins = [0, 0, 0], heat = {}, fights = results.flatMap((r) => r.fights), meets = results.flatMap((r) => r.meets).sort((a, b) => a - b), rounds = results.flatMap((r) => r.rounds).sort((a, b) => a - b), reasons = {};
    for (const r of results) { r.wins.forEach((v, i) => { wins[i] += v; }); for (const k in r.heat) heat[k] = (heat[k] || 0) + r.heat[k]; for (const k in r.reasons) reasons[k] = (reasons[k] || 0) + r.reasons[k]; }
    const n = wins[0] + wins[1], p = wins[0] / n, total = Object.values(heat).reduce((a, b) => a + b, 0), d = fights.map((f) => f[0]).sort((a, b) => a - b), at = (l, q) => l[Math.min(l.length - 1, Math.floor(l.length * q))];
    console.log(`  bots ${duo ? '2 v 2' : '1 v 1'} level ${level}: ${matches} matches, ${rounds.length} rounds, side 0 wins ${pct(p)} (+-${(196 * Math.sqrt(p * (1 - p) / n)).toFixed(1)}), undecided ${wins[2]}, round ${at(rounds, 0.5).toFixed(0)} s, first sight ${at(meets, 0.5).toFixed(1)} s (10 % under ${at(meets, 0.1).toFixed(1)}), ${JSON.stringify(reasons)}`);
    console.log(`  fights: median ${at(d, 0.5)}, 10 % under ${at(d, 0.1)}, 10 % over ${at(d, 0.9)}`);
    const use = (map.callouts || []).map((c) => { let t = 0; for (const k in heat) { const [i, j] = k.split(',').map(Number), x = i * CELL, z = j * CELL; if (x >= c.min[0] && x < c.max[0] && z >= c.min[2] && z < c.max[2]) t += heat[k]; } return [c.name.en, t / total]; });
    console.log(`  time per area: ${use.map(([k, v]) => `${k} ${pct(v)}`).join(', ')}`);
    const cold = s.spots.filter((q) => { let t = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const u of [0, 1]) t += heat[`${Math.round(q.x / CELL) + i},${Math.round(q.z / CELL) + j},${u}`] || 0; return t < total * 9 * 2e-6; }), spotsOf = []; for (const c of cold) if (!spotsOf.some((h) => Math.hypot(h[0] - c.x, h[1] - c.z) < 250)) spotsOf.push([c.x, c.z]);
    console.log(`  hardly ever visited: ${pct(cold.length / s.spots.length)} of the ground ${JSON.stringify(spotsOf.slice(0, 12))}`);
    if (arg('picture')) { const f = path.join(arg('picture'), `${id}${duo ? '-duo' : ''}.png`); plan(map, heat, fights, f); console.log('  ' + f); }
  }
}
