// What makes a map worth playing: fair starts and zones, several ways round, cover for both sides, no line across it all.
import test from 'node:test'; import assert from 'node:assert/strict';
import { MAPS } from '../src/maps/index.js'; import { createWorld } from '../src/sim/world.js';
import { createWalker, flood, zonePoints } from '../src/maps/navgen.js'; import { initMove, moveStep } from '../src/sim/movement.js'; import { BTN } from '../src/shared.js';

const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]), named = (n) => assert.ok(n && n.zh && n.en, JSON.stringify(n));
for (const map of Object.values(MAPS)) {
  const world = createWorld(map), W = createWalker(map), floods = map.spawns.map((t) => flood(map, t[1].pos)), cells = [...floods[0].values()], eye = (s, h = 64) => [s.x, s.y + h, s.z];
  const N = map.nav.nodes, nearNode = (p, r) => N.some((n) => Math.abs(n[1] - p[1]) < 60 && flat(n, p) < r);

  test(`${map.id}: ready for one against one and two against two`, () => {
    assert.deepEqual(map.modes, ['duel', 'duo']); named(map.name);
    for (const team of map.spawns) for (let i = 0; i < team.length; i++) for (let j = 0; j < i; j++) assert.ok(flat(team[i].pos, team[j].pos) >= 48, 'starts too close');
    for (const team of map.spawns) assert.ok(flat(team[0].pos, team[1].pos) < 260, 'partners start next to each other');
  });
  test(`${map.id}: zones are fair, open and have cover`, () => {
    assert.ok(map.zones.length >= 1 && map.zones.length <= 3);
    for (const z of map.zones) {
      named(z.name); const inside = zonePoints(map, z, cells); assert.ok(inside.length > 25, `${z.id}: ${inside.length} spots`);
      const near = floods.map((f, t) => Math.min(...map.spawns[t].map(() => Math.min(...zonePoints(map, z, [...f.values()]).map((s) => s.dist))))); assert.ok(Math.abs(near[0] - near[1]) / Math.min(...near) <= 0.08, `${z.id}: ${near}`);
      // entrances: separate stretches of walkable border
      const key = (s) => `${s.x},${Math.round(s.y / 24)},${s.z}`, isIn = new Set(inside.map(key)), edge = cells.filter((s) => !isIn.has(key(s)) && inside.some((q) => Math.abs(q.x - s.x) <= 32 && Math.abs(q.z - s.z) <= 32 && Math.abs(q.y - s.y) < 60)), left = new Set(edge); let doors = 0;
      while (left.size) { doors++; const q = [left.values().next().value]; left.delete(q[0]); while (q.length) { const c = q.pop(); for (const s of left) if (Math.abs(s.x - c.x) <= 32 && Math.abs(s.z - c.z) <= 32) { left.delete(s); q.push(s); } } }
      assert.ok(doors >= 2, `${z.id}: ${doors} entrances`);
      const out = cells.filter((s) => !isIn.has(key(s)) && flat([s.x, 0, s.z], [(z.min[0] + z.max[0]) / 2, 0, (z.min[2] + z.max[2]) / 2]) < 900).filter((_, i) => i % 7 === 0), seen = inside.filter((s) => out.some((o) => world.visible(eye(o), eye(s, 50)))).length / inside.length, bare = inside.reduce((n, s) => n + out.filter((o) => world.visible(eye(o), eye(s, 50))).length / out.length, 0) / inside.length;
      assert.ok(seen > 0.6, `${z.id}: only ${seen} of it can be seen from outside`); assert.ok(bare < 0.5, `${z.id}: no cover, ${bare}`);
      for (const side of [0, 1]) { const list = map.cover.filter((c) => c.zone === z.id && c.side === side); assert.ok(list.length >= 3, `${z.id}: ${list.length} cover spots for team ${side}`); for (const c of list) assert.ok(inside.some((q) => world.visible([c.peek[0][0], c.peek[0][1] + 64, c.peek[0][2]], eye(q, 44))), `${z.id}: cover ${c.pos} does not look into it`); }
    }
  });
  test(`${map.id}: bots know the same ways on both sides`, () => { // each node and link has its counterpart on the other half, wherever a player can walk there
    const twin = (p) => (map.twin === 'turn' ? [-p[0], p[1], -p[2]] : [p[0], p[1], -p[2]]), next = N.map(() => []); for (const [i, j, kind] of map.nav.links) { next[i].push(j); if (kind === 'walk') next[j].push(i); }
    const across = N.map((n) => { const q = twin(n), y = W.floor(q[0], q[2], q[1]); if (y === null || Math.abs(y - q[1]) > 1) return -1; let best = -1; for (const [k, m] of N.entries()) if (Math.abs(m[1] - q[1]) < 1 && flat(m, q) < 24 && (best < 0 || flat(m, q) < flat(N[best], q))) best = k; assert.ok(best >= 0, `no node across from ${n}`); return best; });
    const way = (a, b, most) => { const cost = new Map([[a, 0]]), open = [a]; while (open.length) { open.sort((x, y) => cost.get(y) - cost.get(x)); const c = open.pop(); if (c === b) return true; for (const t of next[c]) { const l = cost.get(c) + flat(N[c], N[t]); if (l < most && l < (cost.get(t) ?? Infinity)) { cost.set(t, l); open.push(t); } } } return false; };
    for (const [i, j, kind] of map.nav.links) {
      const a = across[i], b = across[j]; if (kind !== 'walk' || a < 0 || b < 0 || a === b) continue; const y = W.walk(N[a], N[b]), back = W.walk(N[b], N[a]);
      if (y !== null && back !== null) assert.ok(way(a, b, flat(N[i], N[j]) * 1.25 + 60), `no link across from ${N[i]} - ${N[j]}`);
    }
  });
  test(`${map.id}: at least three ways from start to start`, () => {
    assert.ok(map.routes.length >= 3); const lens = [];
    for (const r of map.routes) {
      named(r.name); let L = 0; assert.ok(flat(r.pts[0], map.spawns[0][1].pos) < 260 && flat(r.pts.at(-1), map.spawns[1][1].pos) < 260, r.id);
      for (let i = 1; i < r.pts.length; i++) { const y = W.walk(r.pts[i - 1], r.pts[i]), back = W.walk(r.pts[i], r.pts[i - 1]); assert.ok(y !== null && back !== null && Math.abs(y - r.pts[i][1]) < 6, `${r.id}: ${r.pts[i - 1]} -> ${r.pts[i]}`); L += flat(r.pts[i - 1], r.pts[i]); }
      for (const p of r.pts) assert.ok(nearNode(p, 240), `${r.id}: bots have no node near ${p}`); lens.push(Math.round(L));
    }
    // different ground: most of each route lies away from every other one
    for (const a of map.routes) for (const b of map.routes) if (a !== b) { const mid = a.pts.filter((p) => Math.abs(p[2]) < 700 && Math.abs(p[0]) < 5000), far = mid.filter((p) => !b.pts.some((q, i) => i && seg(p, b.pts[i - 1], q) < 90)).length; assert.ok(far / mid.length > 0.4, `${a.id} and ${b.id} share the same ground`); }
    assert.ok(Math.max(...lens) / Math.min(...lens) < 1.7, `route lengths ${lens}`);
  });
  test(`${map.id}: time to choose a place before the first shot`, () => { // two players who run straight for it
    const [A, B] = floods.map((f, t) => [...flood(map, map.spawns[t][0].pos).values()].filter((s, i) => i % 2 === 0 && s.dist < 250 * 2.9)); let open = 0;
    for (const a of A) for (const b of B) if (world.visible(eye(a), eye(b, 52))) open++;
    assert.equal(open, 0, `${open} pairs of places see each other within 2.9 s`);
  });
  test(`${map.id}: a player can run every route both ways`, () => {
    for (const r of map.routes) for (const pts of [r.pts, [...r.pts].reverse()]) {
      const p = { id: 1, pos: [pts[0][0], pts[0][1] + 0.05, pts[0][2]], vel: [0, 0, 0], yaw: 0, pitch: 0, duck: 0, onGround: true }; let k = 1; initMove(p);
      for (let i = 0; i < 64 * 40 && k < pts.length; i++) { const dx = pts[k][0] - p.pos[0], dz = pts[k][2] - p.pos[2]; if (Math.hypot(dx, dz) < 14) { k++; continue; } p.yaw = Math.atan2(-dx, -dz); moveStep(world, p, { buttons: BTN.FWD, yaw: p.yaw, pitch: 0 }, 250, 1 / 64, []); }
      assert.equal(k, pts.length, `${r.id}: stuck at ${p.pos.map(Math.round)} on the way to ${pts[k]}`);
    }
  });
  test(`${map.id}: nobody watches the whole map from one spot`, () => {
    const eyes = cells.filter((_, i) => i % 3 === 0), far = 0.86 * Math.max(...map.spawns[0].flatMap((a) => map.spawns[1].map((b) => flat(a.pos, b.pos)))); let long = 0;
    for (const s of eyes) for (let a = 0; a < 48; a++) { const d = [Math.cos(a * Math.PI / 24), 0, Math.sin(a * Math.PI / 24)], h = world.ray(eye(s), d, 6000); if (h && h.dist > far) { long++; break; } }
    assert.ok(long / eyes.length < 0.03, `${(100 * long / eyes.length).toFixed(1)} % of the ground has a line of ${Math.round(far)}`);
    let seen = 0, n = 0; for (let i = 0; i < 6000; i++) { const a = cells[(i * 7919) % cells.length], b = cells[(i * 104729 + 13) % cells.length]; n++; if (world.visible(eye(a), eye(b))) seen++; } assert.ok(seen / n < 0.2, `open ground: ${seen / n}`);
  });
}
function seg(p, a, b) { const x = b[0] - a[0], z = b[2] - a[2], k = Math.max(0, Math.min(1, ((p[0] - a[0]) * x + (p[2] - a[2]) * z) / (x * x + z * z || 1))); return Math.hypot(p[0] - a[0] - x * k, p[2] - a[2] - z * k); }
