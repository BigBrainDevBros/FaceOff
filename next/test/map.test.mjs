import test from 'node:test'; import assert from 'node:assert/strict';
import { MAPS } from '../src/maps/index.js'; import { createWorld } from '../src/sim/world.js'; import { MATERIALS } from '../src/shared.js';
import { createWalker, flood } from '../src/maps/navgen.js';

for (const map of Object.values(MAPS)) {
  const world = createWorld(map), W = createWalker(map), N = map.nav.nodes, spots = flood(map, map.spawns[0][0].pos), all = [...spots.values()];
  const pathTo = (from, zone) => { let best = Infinity; for (const s of flood(map, from).values()) if (zone(s) && s.dist < best) best = s.dist; return best; };
  test(`${map.id}: brushes are well formed`, () => {
    for (const b of map.brushes) { assert.ok(b.min.every((v, i) => v < b.max[i]), JSON.stringify(b)); assert.ok(MATERIALS[b.mat], 'material ' + b.mat); }
    for (const c of map.callouts) { assert.ok(c.name.zh && c.name.en); assert.ok(c.min.every((v, i) => v < c.max[i])); }
  });
  test(`${map.id}: starts are free, on the floor and connected`, () => {
    assert.equal(map.spawns.length, 2);
    for (const team of map.spawns) { assert.ok(team.length >= 4); for (const s of team) { assert.equal(W.floor(...[s.pos[0], s.pos[2], s.pos[1]]), s.pos[1]); assert.equal(world.hull(s.pos.map((v, i) => v + (i === 1 ? 0.1 : 0)), s.pos.map((v, i) => v + (i === 1 ? 0.2 : 0)), 16, 72).startSolid, false); } }
    for (const s of map.spawns[1]) assert.ok(all.some((q) => Math.hypot(q.x - s.pos[0], q.z - s.pos[2]) < 40), 'other start reachable');
  });
  test(`${map.id}: no start sees the other start area`, () => {
    const pts = (t) => t.flatMap((s) => [-60, 0, 60].flatMap((dx) => [-50, 0, 50].flatMap((dz) => [20, 64, 110].map((y) => [s.pos[0] + dx, s.pos[1] + y, s.pos[2] + dz]))));
    for (const a of pts(map.spawns[0])) for (const b of pts(map.spawns[1])) assert.equal(world.visible(a, b), false, `${a} sees ${b}`);
  });
  test(`${map.id}: everywhere a player can walk lies inside the bounds, with a wall behind it`, () => {
    assert.ok(all.length > 1500, `${all.length} spots`);
    for (const s of all) { assert.ok(s.y > -1, `hole at ${s.x},${s.z}`); assert.ok(s.x > map.bounds.min[0] + 60 && s.x < map.bounds.max[0] - 60 && s.z > map.bounds.min[2] + 60 && s.z < map.bounds.max[2] - 60); }
    // from anywhere, a flat ray always ends on something solid, also at the height of a jump on the tallest crate
    for (const s of all.filter((_, i) => i % 23 === 0)) for (const h of [40, 200]) for (let a = 0; a < 16; a++) assert.ok(world.ray([s.x, h > 100 ? h : s.y + h, s.z], [Math.cos(a * Math.PI / 8), 0, Math.sin(a * Math.PI / 8)], 4000), `opening at ${s.x},${h},${s.z}`);
  });
  test(`${map.id}: navigation graph`, () => {
    assert.ok(N.length >= 60 && N.length <= 150, `${N.length} nodes`);
    const out = N.map(() => []);
    for (const [a, b, k] of map.nav.links) {
      const A = N[a], B = N[b], flat = Math.hypot(A[0] - B[0], A[2] - B[2]); out[a].push(b);
      if (k === 'walk') { out[b].push(a); assert.ok(Math.abs(W.walk(A, B) - B[1]) < 4 && Math.abs(W.walk(B, A) - A[1]) < 4, `walk ${A} -> ${B}`); }
      else if (k === 'drop') assert.ok(Math.abs(W.walk(A, B, 70) - B[1]) < 4, `drop ${A} -> ${B}`);
      else { assert.equal(k, 'jump'); assert.ok(B[1] - A[1] <= 57 && flat < 150); }
    }
    const reach = (g) => { const seen = new Set([0]), q = [0]; while (q.length) for (const j of g[q.pop()]) if (!seen.has(j)) { seen.add(j); q.push(j); } return seen.size; };
    const inv = N.map(() => []); out.forEach((l, i) => l.forEach((j) => inv[j].push(i)));
    assert.equal(reach(out), N.length); assert.equal(reach(inv), N.length);
    for (const s of map.spawns.flat()) assert.ok(N.some((n) => Math.hypot(n[0] - s.pos[0], n[2] - s.pos[2]) < 260), 'node near start');
    for (const c of map.cover) for (const p of [c.pos, ...c.peek]) assert.ok(Math.abs(W.floor(p[0], p[2], p[1]) - p[1]) < 4 && W.floor(p[0], p[2], p[1]) !== null, `cover ${p}`);
  });
  test(`${map.id}: both teams need the same time to every lane`, () => {
    const lanes = { rail: (s) => s.x < -700 && Math.abs(s.z) < 20, court: (s) => s.x > -420 && s.x < 200 && Math.abs(s.z) < 20, hall: (s) => s.x > 400 && Math.abs(s.z) < 20 };
    const best = [0, 1].map((t) => Object.fromEntries(Object.entries(lanes).map(([k, f]) => [k, Math.min(...map.spawns[t].map((s) => pathTo(s.pos, f)))])));
    for (const k of Object.keys(lanes)) { const [a, b] = [best[0][k], best[1][k]]; assert.ok(Math.abs(a - b) / Math.min(a, b) < 0.05, `${k}: ${a} vs ${b}`); }
    console.log('distance to mid:', JSON.stringify(best));
  });
}

test('every walk and drop link works with the real movement code', async () => {
  const { initMove, moveStep } = await import('../src/sim/movement.js'); const { BTN } = await import('../src/shared.js');
  for (const map of Object.values(MAPS)) {
    const world = createWorld(map), N = map.nav.nodes, bad = [];
    const go = (a, b) => {
      const p = { id: 1, pos: [a[0], a[1] + 0.05, a[2]], vel: [0, 0, 0], yaw: 0, pitch: 0, duck: 0, onGround: true }; initMove(p);
      for (let i = 0, n = Math.ceil((Math.hypot(b[0] - a[0], b[2] - a[2]) / 200 + 1.5) * 64); i < n; i++) { const dx = b[0] - p.pos[0], dz = b[2] - p.pos[2]; if (Math.hypot(dx, dz) < 12 && Math.abs(p.pos[1] - b[1]) < 6) return true; p.yaw = Math.atan2(-dx, -dz); moveStep(world, p, { buttons: BTN.FWD, yaw: p.yaw, pitch: 0 }, 250, 1 / 64, []); }
      return false;
    };
    for (const [a, b, k] of map.nav.links) { if (k === 'jump') continue; if (!go(N[a], N[b])) bad.push([k, N[a], N[b]]); if (k === 'walk' && !go(N[b], N[a])) bad.push([k, N[b], N[a]]); }
    assert.deepEqual(bad, []);
  }
});
