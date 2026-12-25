// Where a bot goes when nothing is happening: places not looked at for a while, cover to hold, spots to hide in.
import { graphOf, dist2d } from './nav.js';

const centre = (list) => { const c = [0, 0, 0]; for (const s of list) for (let i = 0; i < 3; i++) c[i] += s.pos[i] / list.length; return c; };

export function createPlaces(B, { goTo, dropGoal }, { clearSight }) {
  const { sim, lv, rng, rand } = B;
  const enemySpawn = (p) => { const s = sim.map.spawns && sim.map.spawns[1 - p.team]; return s && s.length ? centre(s) : [0, 0, 0]; };
  function progressOf(p, node) {
    const own = sim.map.spawns && sim.map.spawns[p.team], a = own && own.length ? centre(own) : p.pos, b = enemySpawn(p), x = dist2d(node, a);
    return x / (x + dist2d(node, b) || 1);
  }
  function pickRoam(p, now) {
    const { st } = B;
    const nodes = graphOf(sim.map).nodes; if (!nodes.length) return enemySpawn(p);
    if (!st.via) {
      st.via = true;
      const mid = nodes.filter((n) => { const k = progressOf(p, n); return k > 0.32 && k < 0.68; });
      if (mid.length) return mid[Math.floor(rng.next() * mid.length)];
    }
    let best = 0, bs = -Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const age = Math.min(60, now - st.visited[i]), s = age * (0.35 + rng.next()) * (progressOf(p, nodes[i]) > 0.4 ? 1.5 : 1) - dist2d(p.pos, nodes[i]) * 0.004;
      if (s > bs) { bs = s; best = i; }
    }
    return nodes[best];
  }
  function markVisited(p, now) {
    const { st } = B;
    const nodes = graphOf(sim.map).nodes;
    for (let i = 0; i < nodes.length; i++) if (dist2d(p.pos, nodes[i]) < 260 && Math.abs(nodes[i][1] - p.pos[1]) < 80) st.visited[i] = now;
  }
  // map.cover: { pos = feet when hidden, peek = [places to step out to], yaw = towards the likely enemy, crouch = low cover }
  function coverFor(p, r) {
    const to = enemySpawn(p);
    const list = (sim.map.cover || []).map((c) => (Array.isArray(c) ? { pos: c } : c)).filter((c) => {
      if (!c || !c.pos || dist2d(c.pos, p.pos) > r || Math.abs(c.pos[1] - p.pos[1]) > 90) return false;
      return c.yaw === undefined || -Math.sin(c.yaw) * (to[0] - c.pos[0]) - Math.cos(c.yaw) * (to[2] - c.pos[2]) > 0; // made for this side
    });
    return list.length ? list[Math.floor(rng.next() * list.length)] : null;
  }
  function startHold(p, now, c) {
    const { st } = B;
    const peeks = c.peek && c.peek.length ? c.peek : [c.pos];
    st.hold = { c, phase: 'go', until: now + rand(5, 7 + 2 * lv), next: 0, peek: peeks[Math.floor(rng.next() * peeks.length)] };
  }
  // go to the cover, then step out to look and back again
  function holdCover(p, now) {
    const { nav, st } = B;
    const h = st.hold, c = h.c;
    if (h.phase === 'go') {
      const wish = goTo(p, c.pos, now);
      if (dist2d(p.pos, c.pos) < 34 || nav.arrived) { h.phase = 'peek'; h.next = now + rand(1, 2.5); h.until = now + rand(3, 5 + lv); dropGoal(); }
      else if (now > h.until) st.hold = null;
      return { wish, duck: false };
    }
    if (now >= h.next) { h.phase = h.phase === 'peek' && lv > 0 ? 'hide' : 'peek'; h.next = now + (h.phase === 'hide' ? rand(0.5, 1.3) : rand(1, 2.6)); }
    const at = h.phase === 'peek' ? h.peek : c.pos, d = dist2d(p.pos, at);
    if (now > h.until) st.hold = null;
    return { wish: d > 14 ? [(at[0] - p.pos[0]) / d, (at[2] - p.pos[2]) / d] : null, duck: h.phase === 'hide' && !!c.crouch };
  }
  // a spot close by that the enemy (last known place) cannot see
  function hideSpot(p, threat) {
    const nodes = graphOf(sim.map).nodes, te = [threat[0], threat[1] + 60, threat[2]];
    const cands = [...(sim.map.cover || []).map((c) => (Array.isArray(c) ? c : c && c.pos)).filter(Boolean), ...nodes]
      .map((n) => [dist2d(p.pos, n) - dist2d(threat, n) * 0.4, n]).filter((c) => dist2d(p.pos, c[1]) < 900 && dist2d(p.pos, c[1]) > 90).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < Math.min(8, cands.length); i++) { const n = cands[i][1]; if (!clearSight(te, [n[0], n[1] + 50, n[2]])) return n; }
    return null;
  }

  return { enemySpawn, progressOf, pickRoam, markVisited, coverFor, startHold, holdCover, hideSpot };
}
