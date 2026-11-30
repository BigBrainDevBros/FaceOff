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

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`map5v5-test: ${passed}/${passed + failed} passed (${msPerTick.toFixed(2)} ms/tick across 10 bots)`);
if (failed > 0) process.exit(1);
