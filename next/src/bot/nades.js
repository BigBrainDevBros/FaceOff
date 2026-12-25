// Grenades: when to throw one, and the throw itself (draw, turn, pull, let go).
import { clamp } from '../shared.js';
import { graphOf, dist2d } from './nav.js';
import { wrap, yawTo } from './aim.js';
import { lob, nadeList, preferred } from './hands.js';

export function createNades(B, { progressOf }) {
  const { sim, lv, L, rng, aim, chance } = B;
  function choose({ p, now, rules, contactAt, contactPos, task }) {
    const { st } = B;
    // grenades: one try per contact, and sometimes one early in the round at a spot he is likely to pass
    if (!st.nade && L.nades && nadeList(p).length && p.onGround && rules.phase === 'live') {
      const age = now - contactAt, key = Math.floor(contactAt * 2);
      if (st.mode === 'hunt' && st.nadeFor !== key && age > 0.5 && age < 5) {
        st.nadeFor = key;
        const d = dist2d(p.pos, contactPos);
        if (d > 380 && d < 1400 && chance(L.nades)) st.nade = { at: now, stage: 0, t: 0, target: contactPos.slice() };
      } else if (task && task.retake && st.nadeTask !== task && dist2d(p.pos, task.target) > 380 && dist2d(p.pos, task.target) < 1100) { // they sit in the zone: throw first, then go in
        st.nadeTask = task; if (chance(L.nades)) st.nade = { at: now, stage: 0, t: 0, target: task.target.slice() };
      } else if (st.mode === 'roam' && st.openAt && now > st.openAt) {
        st.openAt = 0;
        const spots = graphOf(sim.map).nodes.filter((n) => { const d = dist2d(p.pos, n), k = progressOf(p, n); return d > 450 && d < 1200 && k > 0.45 && k < 0.8; });
        if (spots.length && chance(L.nades * 0.6)) st.nade = { at: now, stage: 0, t: 0, target: spots[Math.floor(rng.next() * spots.length)].slice() };
      }
    }
  }
  function act(A, { p, eye, now, engaged }) {
    const { st } = B;
    if (st.nade) {
      const n = st.nade;
      A.reload = false;
      if (n.stage < 3) {
        A.wish = null; A.jump = false; A.omega = L.omega * 0.8;
        A.goalYaw = yawTo(eye, n.target); A.goalPitch = lob(eye, [n.target[0], n.target[1] + 8, n.target[2]]);
        A.slot = p.slot === 4 ? 0 : 4;
      }
      if (n.stage === 0 && p.slot === 4) { n.stage = 1; n.t = now + 0.85; }
      else if (n.stage === 1 && now >= n.t && Math.abs(wrap(A.goalYaw - aim.yaw)) < 0.12 && Math.abs(A.goalPitch - aim.pitch) < 0.12) {
        const c = Math.cos(aim.pitch), dir = [-Math.sin(aim.yaw) * c, Math.sin(aim.pitch), -Math.cos(aim.yaw) * c];
        if (sim.world.ray(eye, dir, 260)) st.nade = null; // would bounce back at our own feet
        else { n.stage = 2; n.t = now + 0.2; }
      }
      if (st.nade && n.stage === 2) { A.fire = now < n.t; if (!A.fire) { n.stage = 3; n.t = now + 0.6; st.waitUntil = now + 1.7; } }
      else if (st.nade && n.stage === 3 && now >= n.t) st.nade = null;
    } else if (p.slot === 4 && !A.slot) A.slot = preferred(p, lv, engaged, 0);
  }
  return { choose, act };
}
