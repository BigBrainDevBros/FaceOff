#!/usr/bin/env node
// Deterministic verification for the dedicated 5v5 Airfield map, 10-player gameplay, AI coordination, penetration, and performance.
// Usage: node tools/map5v5-test.js [--game PATH] [--maps DIR]
const fs = require('fs');
const os = require('os');
const path = require('path');

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const gamePath = path.resolve(opt('--game', 'build/unpacked/assets/game.js'));
const mapsDir = path.resolve(opt('--maps', path.dirname(gamePath)));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'map5v5-'));
const src = fs.readFileSync(gamePath, 'utf8');
const i0 = src.indexOf('var Nr={');
const i1 = src.indexOf('var av={');
if (i0 < 0 || i1 < 0) {
  console.error('sim section markers not found in ' + gamePath);
  process.exit(2);
}
fs.writeFileSync(
  path.join(tmp, 'simmod.js'),
  src.slice(i0, i1) + '\nmodule.exports={Bi,vT,IT,Td,TT,sv5v5,ov,_foMode,_foCanBuy};\n'
);
const { Bi, vT, IT, Td, TT, sv5v5, ov, _foMode, _foCanBuy } = require(path.join(tmp, 'simmod.js'));

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) passed++;
  else {
    failed++;
    console.error('FAIL:', msg);
  }
}

// 1. Exclusive Map Registry Check
const idx = JSON.parse(fs.readFileSync(path.join(mapsDir, 'maps', 'index.json'), 'utf8'));
const afEntry = idx.maps.find((m) => m.id === 'airfield');
assert(!!afEntry, 'airfield registered in maps/index.json');
assert(Array.isArray(afEntry.modes) && afEntry.modes.length === 1 && afEntry.modes[0] === '5v5', 'airfield is exclusively tagged for 5v5 mode');
assert(_foMode('5v5') === '5v5' && _foCanBuy('5v5') === true, '5v5 mode and economy buy rules active');

// 2. Map Geometry, Spawns, Sightlines, Penetration & Navmesh Connectivity
const mapRaw = JSON.parse(fs.readFileSync(path.join(mapsDir, 'maps', 'airfield', 'map.json'), 'utf8'));
assert(mapRaw.spawns.attack.length === 5 && mapRaw.spawns.defend.length === 5, 'airfield has exactly 5 spawns per side');
let minSpawnSpacing = 999;
for (const side of ['attack', 'defend']) {
  const sp = mapRaw.spawns[side];
  for (let i = 0; i < sp.length; i++) {
    for (let j = i + 1; j < sp.length; j++) {
      const d = Math.hypot(sp[i].pos[0] - sp[j].pos[0], sp[i].pos[2] - sp[j].pos[2]);
      if (d < minSpawnSpacing) minSpawnSpacing = d;
    }
  }
}
assert(minSpawnSpacing >= 5.5, `5v5 spawns generously spaced to prevent congestion (${minSpawnSpacing.toFixed(2)}m >= 5.5m)`);

const map = Td(mapRaw);
const players = sv5v5(Bi, { spectate: true, seed: 77 });
assert(players.length === 10, 'sv5v5 creates exactly 10 players');
assert(players.filter((p) => p.team === 0).length === 5 && players.filter((p) => p.team === 1).length === 5, 'sv5v5 balances 5 players per team');

const sim = vT({ data: Bi, map, seed: 77, players, options: { firstAttackTeam: 0, gameMode: '5v5' } });
const w = sim.world;

// Spawn-to-spawn fairness: no direct spawn-to-spawn LOS at eye height
let directSpawnSight = 0;
for (const a of mapRaw.spawns.attack) {
  for (const d of mapRaw.spawns.defend) {
    if (sim.sightClear([a.pos[0], a.pos[1] + 1.62, a.pos[2]], [d.pos[0], d.pos[1] + 1.62, d.pos[2]])) {
      directSpawnSight++;
    }
  }
}
assert(directSpawnSight === 0, `zero direct spawn-to-spawn sightlines (${directSpawnSight})`);

// Penetration & vision consistency on airfield
assert(!sim.sightClear([-23.3, 1.2, 7.2], [-23.3, 1.2, 9.0]), 'west thin metal screen blocks vision');
assert(ov(w, [-23.3, 1.2, 7.2], [-23.3, 1.2, 9.0], 2, 0.35) === -1, 'west thin metal screen blocks USP/MAC-10');
assert(ov(w, [-23.3, 1.2, 7.2], [-23.3, 1.2, 9.0], 2, 0.55) === 1, 'west thin metal screen allows AK-47 penetration');
assert(sim.sightClear([-1.65, 2.0, -1.0], [-1.65, 2.0, 1.0]), 'central glass observation pane is transparent to vision');
assert(ov(w, [-1.65, 2.0, -1.0], [-1.65, 2.0, 1.0], 2, 0.35) >= 1, 'central glass pane penetrable by pistols');
assert(ov(w, [22.8, 0.9, 6.8], [22.8, 0.9, 10.2], 2, 0.55) >= 1, 'east wood cargo pallet allows rifle wallbang');
assert(ov(w, [0, 0.8, -4], [0, 0.8, 4], 2, 0.75) === -1, 'central solid concrete island base blocks AWP');

// Navmesh connectivity & 64-bit LOS bitmask check
const g = TT(sim.map.nav, w);
assert(g.N === 46 && g.N <= 64, `airfield navmesh (${g.N} nodes) fits in 64-bit LOS bitmask`);
const vis = new Set([0]);
const q = [0];
while (q.length) {
  const cur = q.shift();
  for (const eg of g.adj[cur]) if (!vis.has(eg[0])) { vis.add(eg[0]); q.push(eg[0]); }
}
assert(vis.size === g.N, `airfield navmesh is 100% single connected component (${vis.size}/${g.N})`);

// 3. Live 10-Player 5v5 Simulation & AI Coordination Benchmark (5x Pro vs 5x Hard)
const bots = IT(sim, {
  botIds: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
  difficulty: ['pro', 'pro', 'pro', 'pro', 'pro', 'hard', 'hard', 'hard', 'hard', 'hard'],
  seed: 77,
});
let totalShots = 0, illegalPen = 0, ffHE = 0;
sim.events.on('weapon:fire', (ev) => {
  totalShots++;
  const wDef = Bi.weapons[ev.weapon];
  const pen = wDef ? wDef.penetration : 0;
  for (const tr of ev.traces || []) {
    if (tr.through) {
      if (tr.surface === 'concrete') illegalPen++;
      if (tr.surface === 'metal' && pen < 0.45) illegalPen++;
    }
  }
});
sim.events.on('player:damage', (ev) => {
  if (ev.weapon === 'he' && ev.attacker != null && ev.victim != null) {
    const a = sim.state.players[ev.attacker], v = sim.state.players[ev.victim];
    if (a && v && a.id !== v.id && a.team === v.team) ffHE++;
  }
});

const TICKS = 3000;
const t0 = performance.now();
let maxIntelSeen = 0;
for (let t = 0; t < TICKS && sim.state.match.phase !== 'matchEnd'; t++) {
  sim.step(bots.commands({}));
  if (t % 60 === 0) {
    const k = Object.keys(bots.blackboards[0].intel).length + Object.keys(bots.blackboards[1].intel).length;
    if (k > maxIntelSeen) maxIntelSeen = k;
  }
}
const dtMs = performance.now() - t0;
const msPerTick = dtMs / TICKS;
const dbg = bots.debug();
const totalStuck = dbg.reduce((acc, b) => acc + (b.stats ? b.stats.stuck : 0), 0);
const tb0 = bots.blackboards[0], tb1 = bots.blackboards[1];

assert(totalShots > 20, `10-player 5v5 combat actively engaged (${totalShots} shots)`);
assert(illegalPen === 0, `zero illegal penetrations in 5v5 match (${illegalPen})`);
assert(ffHE === 0, `zero friendly-fire HE incidents in 5v5 match (${ffHE})`);
assert(totalStuck === 0, `zero stuck bots across all 10 players (${totalStuck})`);
assert(tb0.threat && tb1.threat && maxIntelSeen >= 1, `5v5 shared team threat map and intel active (peak intel=${maxIntelSeen})`);
assert(msPerTick < 6.0, `10-player 5v5 tick performance smooth (${msPerTick.toFixed(2)} ms/tick)`);

// 4. Airfield Geometry Integrity: 0 Degenerate & 0 Coplanar Z-Fighting Pairs
{
  const col = mapRaw.collision;
  const verts = col.vertices, idx = col.indices;
  const tc = idx.length / 3;
  let degen = 0, zfight = 0;
  const planes = new Map();
  for (let ti = 0; ti < tc; ti++) {
    const i0 = idx[ti * 3] * 3, i1 = idx[ti * 3 + 1] * 3, i2 = idx[ti * 3 + 2] * 3;
    const p0 = [verts[i0], verts[i0 + 1], verts[i0 + 2]];
    const p1 = [verts[i1], verts[i1 + 1], verts[i1 + 2]];
    const p2 = [verts[i2], verts[i2 + 1], verts[i2 + 2]];
    const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
    const e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1], ny = e1[2] * e2[0] - e1[0] * e2[2], nz = e1[0] * e2[1] - e1[1] * e2[0];
    const ln = Math.hypot(nx, ny, nz);
    if (ln < 1e-6) { degen++; continue; }
    nx /= ln; ny /= ln; nz /= ln;
    const dist = nx * p0[0] + ny * p0[1] + nz * p0[2];
    const key = `${nx.toFixed(2)},${ny.toFixed(2)},${nz.toFixed(2)},${dist.toFixed(2)}`;
    const mn = [Math.min(p0[0], p1[0], p2[0]), Math.min(p0[1], p1[1], p2[1]), Math.min(p0[2], p1[2], p2[2])];
    const mx = [Math.max(p0[0], p1[0], p2[0]), Math.max(p0[1], p1[1], p2[1]), Math.max(p0[2], p1[2], p2[2])];
    const c = [(p0[0] + p1[0] + p2[0]) / 3, (p0[1] + p1[1] + p2[1]) / 3, (p0[2] + p1[2] + p2[2]) / 3];
    if (!planes.has(key)) planes.set(key, []);
    planes.get(key).push({ p0, p1, p2, mn, mx, c, n: [nx, ny, nz] });
  }
  const ptIn2D = (px, py, ax, ay, bx, by, cx, cy) => {
    const v0x = cx - ax, v0y = cy - ay, v1x = bx - ax, v1y = by - ay, v2x = px - ax, v2y = py - ay;
    const d00 = v0x * v0x + v0y * v0y, d01 = v0x * v1x + v0y * v1y, d02 = v0x * v2x + v0y * v2y;
    const d11 = v1x * v1x + v1y * v1y, d12 = v1x * v2x + v1y * v2y;
    const den = d00 * d11 - d01 * d01;
    if (Math.abs(den) < 1e-9) return false;
    const u = (d11 * d02 - d01 * d12) / den, v = (d00 * d12 - d01 * d02) / den;
    return u > 1e-3 && v > 1e-3 && u + v < 1 - 1e-3;
  };
  for (const items of planes.values()) {
    if (items.length < 2) continue;
    const [nx, ny, nz] = items[0].n;
    const [a0, a1] = Math.abs(ny) >= Math.abs(nx) && Math.abs(ny) >= Math.abs(nz) ? [0, 2] : Math.abs(nx) >= Math.abs(nz) ? [1, 2] : [0, 1];
    for (let i = 0; i < items.length; i++) {
      for (let j = i + 1; j < items.length; j++) {
        const A = items[i], B = items[j];
        if (A.mx[a0] <= B.mn[a0] + 1e-3 || B.mx[a0] <= A.mn[a0] + 1e-3) continue;
        if (A.mx[a1] <= B.mn[a1] + 1e-3 || B.mx[a1] <= A.mn[a1] + 1e-3) continue;
        if (ptIn2D(A.c[a0], A.c[a1], B.p0[a0], B.p0[a1], B.p1[a0], B.p1[a1], B.p2[a0], B.p2[a1]) ||
            ptIn2D(B.c[a0], B.c[a1], A.p0[a0], A.p0[a1], A.p1[a0], A.p1[a1], A.p2[a0], A.p2[a1])) zfight++;
      }
    }
  }
  assert(degen === 0, `zero degenerate collision triangles on airfield (${degen})`);
  assert(zfight === 0, `zero coplanar Z-fighting triangle pairs on airfield (${zfight})`);
}

// 5. Visual Rendering & Lighting Pipeline Verification in game.js
assert(src.includes('function _foMakeTex(') && src.includes('function _foAddAirfieldEnv('), 'procedural texture generator and Airfield environmental details present');
assert(src.includes('airfield:{sunAz:24,sunEl:46'), 'dedicated SE.airfield lighting preset registered');
assert(src.includes('Ae.hemi=new _p(') && src.includes('shadow.normalBias=.028'), 'HemisphereLight bounce fill and shadow bias tuning active');
assert(src.includes('polygonOffsetFactor=-3') && src.includes('smoothstep( 0.9968, 0.9982, sd )'), 'GLB decal anti-Z-fight offset and atmospheric sky shader present');

// 6. AI Geometry-Accurate visProfile & Multi-Lane Squad Coordination
{
  const simV = vT({ data: Bi, map: Td(mapRaw), seed: 99, players: sv5v5(Bi), options: { firstAttackTeam: 0, gameMode: '5v5' } });
  const obs = simV.state.players[0], tgt = simV.state.players[5];
  obs.alive = tgt.alive = true; obs.crouched = tgt.crouched = false;
  obs.flashUntil = tgt.flashUntil = -1;
  // Open runway sightline: ratio === 1
  obs.pos = [0, 0, -14]; tgt.pos = [0, 0, -6];
  const pOpen = simV.visProfile(obs, tgt);
  assert(pOpen.vis && pOpen.ratio === 1 && pOpen.head && pOpen.chest && pOpen.legs, `visProfile full open sightline (${pOpen.ratio})`);
  // Behind solid concrete bunker (y=1.55): head exposed, chest/legs blocked -> partial visibility
  obs.pos = [-7.8, 0, -14]; tgt.pos = [-7.8, 0, -7.8];
  const pHead = simV.visProfile(obs, tgt);
  assert(pHead.vis && pHead.head && !pHead.legs && pHead.ratio > 0 && pHead.ratio < 0.6, `visProfile detects partial head-glitch cover (${pHead.ratio.toFixed(2)})`);
  // Behind solid 2.5m blast deflector: completely occluded
  obs.pos = [0, 0, 23]; tgt.pos = [0, 0, 16];
  const pWall = simV.visProfile(obs, tgt);
  assert(!pWall.vis && pWall.ratio === 0, `visProfile blocks solid concrete wall (${pWall.ratio})`);
  // Multi-lane distribution check in 5v5 sim
  const lanesSeen = new Set();
  for (const pl of sim.state.players) {
    const ln = pl.pos[0] < -9 ? 0 : pl.pos[0] > 9 ? 2 : 1;
    lanesSeen.add(ln);
  }
  assert(lanesSeen.size >= 2, `5v5 squads spread across multiple tactical lanes (${lanesSeen.size}/3 lanes active)`);
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`map5v5-test: ${passed}/${passed + failed} passed (${msPerTick.toFixed(2)} ms/tick across 10 bots)`);
if (failed > 0) process.exit(1);
