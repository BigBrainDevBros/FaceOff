#!/usr/bin/env node
// Deterministic tactical AI intelligence, threat-map, anti-omniscience, squad coordination, and clutch tests across all 4 maps.
// Usage: node tools/ai-tactics-test.js [--game PATH] [--maps DIR]
const fs = require('fs');
const os = require('os');
const path = require('path');

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const gamePath = path.resolve(opt('--game', 'build/unpacked/assets/game.js'));
const mapsDir = path.resolve(opt('--maps', path.dirname(gamePath)));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ai-tactics-'));
const src = fs.readFileSync(gamePath, 'utf8');
const i0 = src.indexOf('var Nr={');
const i1 = src.indexOf('var av={');
if (i0 < 0 || i1 < 0) {
  console.error('sim section markers not found in ' + gamePath);
  process.exit(2);
}
fs.writeFileSync(
  path.join(tmp, 'simmod.js'),
  src.slice(i0, i1) + '\nmodule.exports={Bi,vT,IT,Td,TT,sv};\n'
);
const { Bi, vT, IT, Td, TT, sv } = require(path.join(tmp, 'simmod.js'));

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) passed++;
  else {
    failed++;
    console.error('FAIL:', msg);
  }
}

function loadMap(id) {
  return JSON.parse(fs.readFileSync(path.join(mapsDir, 'maps', id, 'map.json'), 'utf8'));
}

function make3v3Sim(mapId, seed = 11) {
  const map = Td(loadMap(mapId));
  const players = [];
  for (let i = 0; i < 6; i++) {
    players.push({ id: i, name: 'B' + i, team: i < 3 ? 0 : 1, isBot: true });
  }
  return vT({ data: Bi, map, seed, players, options: { firstAttackTeam: 0, gameMode: '3v3' } });
}

// 1. P0: Precomputed 64-bit LOS bitmasks match x.seen(u, p) across all 4 maps
for (const mapId of ['depot', 'patio', 'range', 'skyline']) {
  const sim = make3v3Sim(mapId, 7);
  const g = TT(sim.map.nav, sim.world);
  assert(g.N <= 64, `${mapId}: nav nodes (${g.N}) fit in 64-bit LOS bitmask`);
  let mismatch = 0;
  for (let u = 0; u < g.N; u++) {
    for (let p = 0; p < g.N; p++) {
      const bit = p < 32 ? ((g.visLo[u] >>> p) & 1) !== 0 : ((g.visHi[u] >>> (p - 32)) & 1) !== 0;
      if (bit !== g.seen(u, p)) mismatch++;
    }
  }
  assert(mismatch === 0, `${mapId}: visLo/visHi bitmasks match seen(u,p) with 0 mismatches`);
  assert(Array.isArray(g.adj) && g.adj.length === g.N, `${mapId}: fast adjacency list initialized`);
}

// 2. P0 & P1: Honesty (no initial omniscience) + threat diffusion + sight clearing + intel population
{
  const sim = make3v3Sim('depot', 19);
  const bots = IT(sim, {
    botIds: [0, 1, 2, 3, 4, 5],
    difficulty: ['pro', 'pro', 'pro', 'hard', 'hard', 'hard'],
    seed: 19,
  });
  // Step 1 tick during buy phase: bots must NOT have omniscient enemy intel before seeing/hearing anyone
  sim.step(bots.commands({}));
  const tb0 = bots.blackboards[0];
  const tb1 = bots.blackboards[1];
  assert(Object.keys(tb0.intel).length === 0, 'team 0 has zero omniscient intel at round start');
  assert(Object.keys(tb1.intel).length === 0, 'team 1 has zero omniscient intel at round start');

  // Step through buy phase + early combat so De() runs for all 6 bots and threat map diffuses
  let maxCleared0 = 0, maxCleared1 = 0, intelSeen = 0, oppCommitted = false;
  for (let t = 0; t < 4500 && sim.state.match.phase !== 'matchEnd'; t++) {
    sim.step(bots.commands({}));
    if (t % 60 === 0) {
      if (tb0.clearedAt) {
        let c0 = 0;
        for (let i = 0; i < tb0.clearedAt.length; i++) if (tb0.clearedAt[i] > 0) c0++;
        if (c0 > maxCleared0) maxCleared0 = c0;
      }
      if (tb1.clearedAt) {
        let c1 = 0;
        for (let i = 0; i < tb1.clearedAt.length; i++) if (tb1.clearedAt[i] > 0) c1++;
        if (c1 > maxCleared1) maxCleared1 = c1;
      }
      const k0 = Object.keys(tb0.intel).length;
      if (k0 > intelSeen) intelSeen = k0;
      if (Object.keys(tb0.opp).length > 0 || Object.keys(tb1.opp).length > 0) oppCommitted = true;
    }
  }
  assert(tb0.threat && tb0.threat.length === sim.map.nav.nodes.length, 'team 0 dynamic threat map allocated');
  assert(tb1.threat && tb1.threat.length === sim.map.nav.nodes.length, 'team 1 dynamic threat map allocated');
  let badVals = 0;
  for (let i = 0; i < tb0.threat.length; i++) {
    if (!Number.isFinite(tb0.threat[i]) || tb0.threat[i] < 0) badVals++;
    if (!Number.isFinite(tb1.threat[i]) || tb1.threat[i] < 0) badVals++;
  }
  assert(badVals === 0, 'threat probability maps contain zero NaN/negative values');
  assert(maxCleared0 >= 8, `team 0 cleared >= 8 nav nodes via shared sight (${maxCleared0})`);
  assert(maxCleared1 >= 8, `team 1 cleared >= 8 nav nodes via shared sight (${maxCleared1})`);
  assert(intelSeen >= 1, `shared team intel populated from legitimate encounters (${intelSeen})`);
  assert(oppCommitted, 'cross-round opponent habits (_tb.opp) committed across rounds');
}

// 3. P2 & P3: All 4 maps 3v3 stability & zero stuck bots across multi-round Pro vs Hard skirmish
for (const mapId of ['depot', 'patio', 'range', 'skyline']) {
  const sim = make3v3Sim(mapId, 31);
  const bots = IT(sim, {
    botIds: [0, 1, 2, 3, 4, 5],
    difficulty: ['pro', 'pro', 'pro', 'hard', 'hard', 'hard'],
    seed: 31,
  });
  const t0 = performance.now();
  const TICKS = 1800;
  for (let t = 0; t < TICKS && sim.state.match.phase !== 'matchEnd'; t++) {
    sim.step(bots.commands({}));
  }
  const dtMs = performance.now() - t0;
  const dbg = bots.debug();
  const totalStuck = dbg.reduce((acc, b) => acc + (b.stats ? b.stats.stuck : 0), 0);
  assert(totalStuck === 0, `${mapId}: 3v3 Pro vs Hard had 0 stuck bots (${totalStuck})`);
  assert(dtMs / TICKS < 5.0, `${mapId}: 3v3 avg tick time well within budget (${(dtMs / TICKS).toFixed(2)} ms/tick)`);
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`ai-tactics-test: ${passed}/${passed + failed} passed`);
if (failed > 0) process.exit(1);
