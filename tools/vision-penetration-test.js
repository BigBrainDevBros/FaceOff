#!/usr/bin/env node
// Deterministic vision, visual-collision alignment, partial-cover, anti-seam, and material penetration tests across all 4 maps.
// Usage: node tools/vision-penetration-test.js [--game PATH] [--maps DIR]
const fs = require('fs');
const os = require('os');
const path = require('path');

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const gamePath = path.resolve(opt('--game', 'build/unpacked/assets/game.js'));
const mapsDir = path.resolve(opt('--maps', path.dirname(gamePath)));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vis-test-'));
const src = fs.readFileSync(gamePath, 'utf8');
const i0 = src.indexOf('var Nr={');
const i1 = src.indexOf('var av={');
if (i0 < 0 || i1 < 0) {
  console.error('sim section markers not found in ' + gamePath);
  process.exit(2);
}
fs.writeFileSync(
  path.join(tmp, 'simmod.js'),
  src.slice(i0, i1) + '\nmodule.exports={Bi,vT,IT,Td,sv,ov,Ih,_foPenRule,$S,Et};\n'
);
const { Bi, vT, IT, Td, sv, ov, Ih, _foPenRule } = require(path.join(tmp, 'simmod.js'));

let passed = 0;
let failed = 0;
function assert(cond, msg) {
  if (cond) {
    passed++;
  } else {
    failed++;
    console.error('FAIL:', msg);
  }
}

function makeBoxMesh(boxes) {
  const vertices = [];
  const indices = [];
  const surfaces = ['concrete', 'metal', 'wood', 'glass'];
  const triSurface = [];
  const triFlags = [];
  const tris = [
    [0, 2, 1], [0, 3, 2],
    [4, 5, 6], [4, 6, 7],
    [0, 4, 7], [0, 7, 3],
    [1, 2, 6], [1, 6, 5],
    [0, 1, 5], [0, 5, 4],
    [3, 7, 6], [3, 6, 2],
  ];
  for (const b of boxes) {
    const base = vertices.length / 3;
    const [x0, y0, z0] = b.min;
    const [x1, y1, z1] = b.max;
    vertices.push(
      x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0,
      x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1
    );
    const sidx = surfaces.indexOf(b.surface || 'concrete');
    const fl = b.flags || 0;
    for (const [a, c, d] of tris) {
      indices.push(base + a, base + c, base + d);
      triSurface.push(sidx >= 0 ? sidx : 0);
      triFlags.push(fl);
    }
  }
  const baseMap = loadMap('depot');
  return {
    ...baseMap,
    id: 'synth',
    name: 'Synth',
    collision: { vertices, indices, surfaces, triSurface, triFlags },
    breakables: [],
    areas: [],
  };
}

function makeSimFromMap(mapData, seed = 1) {
  const map = Td(mapData);
  const players = sv(Bi, { spectate: true, botName: 'B' });
  const sim = vT({ data: Bi, map, seed, players, options: { firstAttackTeam: 0, gameMode: 'classic' } });
  return sim;
}

function loadMap(id) {
  return JSON.parse(fs.readFileSync(path.join(mapsDir, 'maps', id, 'map.json'), 'utf8'));
}

// 1. Canonical Material Penetration Rules (_foPenRule)
assert(_foPenRule('concrete', 0, 0.75) === null, 'solid concrete blocks AWP');
assert(_foPenRule('metal', 0, 0.75) === null, 'solid metal blocks AWP');
assert(_foPenRule('wood', 0, 0.75) === null, 'solid wood crate blocks AWP');
assert(_foPenRule('concrete', 2, 0.75) === null, 'concrete never penetrates even if G0 flagged');
assert(_foPenRule('wood', 2, 0) === null, 'knife cannot penetrate wood');
assert(_foPenRule('glass', 2, 0.35) !== null && _foPenRule('glass', 2, 0.35).maxLayers === 2, 'USP penetrates glass');
assert(_foPenRule('wood', 2, 0.35) !== null && _foPenRule('wood', 2, 0.35).maxLayers === 1, 'USP penetrates 1 wood layer');
assert(_foPenRule('wood', 2, 0.55) !== null && _foPenRule('wood', 2, 0.55).maxLayers === 2, 'AK-47 penetrates 2 wood layers');
assert(_foPenRule('metal', 2, 0.35) === null, 'USP/MAC-10 blocked by thin metal screen');
assert(_foPenRule('metal', 2, 0.55) !== null && _foPenRule('metal', 2, 0.55).maxLayers === 1, 'AK-47/Deagle penetrates 1 thin metal layer');
assert(_foPenRule('metal', 2, 0.75) !== null && _foPenRule('metal', 2, 0.75).maxLayers === 1, 'AWP penetrates 1 thin metal layer');

// 2. Visual-vs-Collision Fixes (depot steel doors & patio fountain upper column)
{
  const depotSim = makeSimFromMap(loadMap('depot'));
  const w = depotSim.world;
  // Left door [3.37..3.56, 0..2.61, 0.30..1.40]
  assert(!depotSim.sightClear([2.8, 1.5, 0.85], [4.2, 1.5, 0.85]), 'depot VIS_cont_3 left steel door blocks vision');
  assert(ov(w, [2.8, 1.5, 0.85], [4.2, 1.5, 0.85], 2, 0.75) === -1, 'depot VIS_cont_3 left steel door blocks AWP');
  // Right door [5.64..5.83, 0..2.61, 0.30..1.40]
  assert(!depotSim.sightClear([5.0, 1.5, 0.85], [6.5, 1.5, 0.85]), 'depot VIS_cont_3 right steel door blocks vision');
  assert(ov(w, [5.0, 1.5, 0.85], [6.5, 1.5, 0.85], 2, 0.75) === -1, 'depot VIS_cont_3 right steel door blocks AWP');
  // Thin metal screen on depot [0.4..2.6, 0..2, 5.5..5.58]
  assert(!depotSim.sightClear([1.5, 1.2, 4.5], [1.5, 1.2, 6.5]), 'depot thin metal screen blocks vision (opaque)');
  assert(ov(w, [1.5, 1.2, 4.5], [1.5, 1.2, 6.5], 2, 0.35) === -1, 'depot thin metal screen blocks USP/MAC-10');
  assert(ov(w, [1.5, 1.2, 4.5], [1.5, 1.2, 6.5], 2, 0.55) === 1, 'depot thin metal screen allows AK-47 penetration');
}

{
  const patioSim = makeSimFromMap(loadMap('patio'));
  const w = patioSim.world;
  // Central fountain upper stone column [0.35..0.65, 0.80..1.85, -0.15..0.15]
  assert(!patioSim.sightClear([-0.5, 1.5, 0.0], [1.5, 1.5, 0.0]), 'patio fountain upper column blocks vision');
  assert(ov(w, [-0.5, 1.5, 0.0], [1.5, 1.5, 0.0], 2, 0.75) === -1, 'patio fountain upper column blocks AWP');
  // Find a penetrable wood screen on patio
  const pCol = loadMap('patio').collision;
  const woodIdx = pCol.surfaces.indexOf('wood');
  assert(woodIdx >= 0 && pCol.triFlags.some((fl, i) => fl === 2 && pCol.triSurface[i] === woodIdx), 'patio has penetrable wood screens');
}

{
  const skylineSim = makeSimFromMap(loadMap('skyline'));
  const w = skylineSim.world;
  // Glass skylight [-2.8..-0.6, 0..0.8, 4..6]
  const a = [-1.7, 1.5, 3.2];
  const b = [-1.7, 0.35, 5.0];
  assert(!w.lineClear(a, b), 'skyline glass skylight registers physical hit on lineClear');
  assert(w.lineClear(a, b, { vision: true }), 'skyline glass skylight is transparent to vision lineClear');
  assert(skylineSim.sightClear(a, b), 'skyline glass skylight is transparent to sim.sightClear');
  assert(ov(w, a, b, 2, 0.35) >= 1, 'skyline glass skylight allows USP penetration');
  assert(ov(w, a, b, 2, 0.55) >= 1, 'skyline glass skylight allows AK-47 penetration');
}

// 3. Synthetic Geometry Tests: Corner Peek, Full Cover, Hairline 1cm Seam, 20cm Window, Smoke Occlusion, Glass Cover Check
{
  // Solid wall blocking x <= 0.05 at z = 0 (height 0..3)
  const cornerSim = makeSimFromMap(makeBoxMesh([
    { min: [-4, 0, -0.1], max: [0.05, 3, 0.1], surface: 'concrete', flags: 0 },
  ]));
  const [p0, p1] = cornerSim.state.players;
  p0.pos = [0.0, 0, -4.0]; p0.alive = true; p0.crouched = false;
  // Target behind full cover (x = -1.0)
  p1.pos = [-1.0, 0, 4.0]; p1.alive = true; p1.crouched = false;
  assert(!cornerSim.canSee(p0, p1), 'canSee returns false behind full solid cover');
  // Target whose center is behind wall (x = 0.02) but right shoulder (+0.18m -> x = 0.20) peeks past x = 0.05 corner
  p1.pos = [0.02, 0, 4.0];
  assert(cornerSim.canSee(p0, p1), 'canSee detects lateral corner shoulder peek when center is hidden');
  // Smoke placed between p0 and p1 blocks both sightClear and canSee
  p1.pos = [1.5, 0, 4.0];
  assert(cornerSim.canSee(p0, p1), 'canSee returns true on open sightline');
  cornerSim.state.smokes.push({ id: 1, pos: [0.75, 1.0, 0.0], radius: 2.5, until: 999 });
  assert(!cornerSim.sightClear([0, 1.6, -4], [1.5, 1.6, 4]), 'sightClear returns false through smoke');
  assert(!cornerSim.canSee(p0, p1), 'canSee returns false through smoke');
}

{
  // Hairline 1cm seam between two solid walls (gap y in [1.175, 1.185], height = 0.01m)
  const seamSim = makeSimFromMap(makeBoxMesh([
    { min: [-4, 0, -0.1], max: [4, 1.175, 0.1], surface: 'concrete', flags: 0 },
    { min: [-4, 1.185, -0.1], max: [4, 3.0, 0.1], surface: 'concrete', flags: 0 },
  ]));
  const [p0, p1] = seamSim.state.players;
  p0.pos = [0, 0, -3]; p0.alive = true; p0.crouched = false;
  p1.pos = [0, 0, 3]; p1.alive = true; p1.crouched = false;
  assert(!seamSim.canSee(p0, p1), 'canSee rejects 1cm hairline horizontal seam between solid walls');
}

{
  // Hairline 1cm vertical slit between two solid walls (gap x in [-0.005, 0.005])
  const vSeamSim = makeSimFromMap(makeBoxMesh([
    { min: [-4, 0, -0.1], max: [-0.005, 3.0, 0.1], surface: 'concrete', flags: 0 },
    { min: [0.005, 0, -0.1], max: [4, 3.0, 0.1], surface: 'concrete', flags: 0 },
  ]));
  const [p0, p1] = vSeamSim.state.players;
  p0.pos = [0, 0, -3]; p0.alive = true; p0.crouched = false;
  p1.pos = [0, 0, 3]; p1.alive = true; p1.crouched = false;
  assert(vSeamSim.world.lineClear([0, 1.62, -3], [0, 1.62, 3]), 'raw lineClear passes through 1cm vertical slit');
  assert(!vSeamSim.canSee(p0, p1), 'canSee rejects 1cm vertical hairline slit via anti-seam clearance');
}

{
  // Playable 20cm vertical doorway/window opening (gap x in [-0.10, 0.10])
  const winSim = makeSimFromMap(makeBoxMesh([
    { min: [-4, 0, -0.1], max: [-0.10, 3.0, 0.1], surface: 'concrete', flags: 0 },
    { min: [0.10, 0, -0.1], max: [4, 3.0, 0.1], surface: 'concrete', flags: 0 },
  ]));
  const [p0, p1] = winSim.state.players;
  p0.pos = [0, 0, -3]; p0.alive = true; p0.crouched = false;
  p1.pos = [0, 0, 3]; p1.alive = true; p1.crouched = false;
  assert(winSim.canSee(p0, p1), 'canSee detects target through playable 20cm window/doorway gap');
}

{
  // Glass wall should NOT count as visual cover in Ih()
  const glassSim = makeSimFromMap(makeBoxMesh([
    { min: [-4, 0, -0.05], max: [4, 3.0, 0.05], surface: 'glass', flags: 2 },
  ]));
  assert(!Ih(glassSim.world, [0, 0, 3], [0, 1.62, -3]), 'Ih() does not treat transparent glass as visual cover');
}

// 4. Live 4-Map Simulation Invariant Audit (depot, patio, range, skyline)
for (const mapId of ['depot', 'patio', 'range', 'skyline']) {
  const sim = makeSimFromMap(loadMap(mapId), 42);
  const bots = IT(sim, { botIds: [0, 1], difficulty: ['hard', 'hard'], seed: 42 });
  let illegalPen = 0;
  let totalShots = 0;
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
  let t = 0;
  while (t++ < 12000 && sim.state.match.phase !== 'matchEnd') {
    sim.step(bots.commands({}));
  }
  assert(totalShots > 0, `${mapId}: live bot match fired shots (${totalShots})`);
  assert(illegalPen === 0, `${mapId}: zero illegal penetrations through solid concrete or low-pen metal (${illegalPen})`);
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`vision-penetration-test: ${passed}/${passed + failed} passed`);
if (failed > 0) process.exit(1);
