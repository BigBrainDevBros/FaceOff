// What a bot sees and hears. Only what is in its field of view and not behind walls or smoke, and sounds within earshot.
import { clamp, eyeHeight } from '../shared.js';
import * as grenadeSim from '../sim/grenades.js';
import * as hitboxSim from '../sim/hitboxes.js';
import { dist3d } from './nav.js';
import { wrap, yawTo, pitchTo } from './aim.js';

export function createSenses(B) {
  const { sim, id, L, aim, rand, chance } = B;
  const clearSight = (a, b) => {
    const w = sim.world;
    if (w.visible ? !w.visible(a, b) : false) return false;
    return !(grenadeSim.smokeBlocks && grenadeSim.smokeBlocks(sim, a, b));
  };
  function headPoint(q) {
    const list = hitboxSim.hitboxesFor && hitboxSim.hitboxesFor(q), h = list && list.find((c) => c.group === 'head');
    return h ? [(h.a[0] + h.b[0]) / 2, (h.a[1] + h.b[1]) / 2, (h.a[2] + h.b[2]) / 2] : [q.pos[0], q.pos[1] + eyeHeight(q) + 1, q.pos[2]];
  }
  const chestPoint = (q) => [q.pos[0], q.pos[1] + 48 - 12 * (q.duck || 0), q.pos[2]];

  function look(p, eye, now) {
    const { see, mem, st } = B;
    let best = null, bd = Infinity, bestPoint = null, bestHead = false;
    if (now >= mem.blindUntil) for (const q of sim.players.values()) {
      if (q.team === p.team || !q.alive) continue;
      const chest = chestPoint(q), d = dist3d(eye, chest);
      const off = Math.abs(wrap(yawTo(eye, chest) - aim.yaw));
      if (d > 90 && (off > L.fov || Math.abs(pitchTo(eye, chest) - aim.pitch) > 0.95)) continue;
      if (d >= bd) continue;
      const head = headPoint(q), wantHead = st.head;
      const order = wantHead ? [head, chest] : [chest, head];
      let pt = null;
      for (const c of order) if (clearSight(eye, c)) { pt = c; break; }
      if (!pt) { const feet = [q.pos[0], q.pos[1] + 14, q.pos[2]]; if (clearSight(eye, feet)) pt = feet; }
      if (pt) { best = q; bd = d; bestPoint = pt; bestHead = pt === head; }
    }
    if (best) {
      if (!see.vis) {
        if (now - mem.seenAt > 0.5 || see.id !== best.id) {
          const off = Math.abs(wrap(yawTo(eye, bestPoint) - aim.yaw)), expected = off < 0.18 && now - Math.max(mem.seenAt, mem.heardAt, (B.team && B.team.callFor(p)?.seen) || -99) < 4;
          const t = L.reaction * rand(0.88, 1.18) * (off > 0.6 ? 1.3 : 1) * (expected ? 0.88 : 1);
          mem.reactAt = now + Math.max(0.18, t); mem.acqAt = mem.reactAt; mem.contactNo++;
          // caught by surprise, the flick goes to the body more often than to the head
          st.head = chance(L.headP * (off > 0.4 ? 0.7 : 1)); st.headAt = now + rand(0.8, 1.6); st.crouch = chance(L.crouch);
          // a fresh flick starts off the mark
          aim.ox = aim.gauss() * L.err * 0.5; aim.oy = aim.gauss() * L.err * 0.3;
        } else mem.reactAt = Math.min(mem.reactAt, now + 0.1);
      }
      see.vis = true; see.id = best.id; see.partHead = bestHead;
      mem.seenAt = now; mem.seenPos = best.pos.slice();
    } else see.vis = false;
  }

  function hearAt(p, pos, now, noise, spread) {
    const { mem } = B;
    const k = spread * clamp(dist3d(p.pos, pos) / 900, 0.25, 1.5);
    mem.heardPos = [pos[0] + aim.gauss() * k * noise, pos[1], pos[2] + aim.gauss() * k * noise]; mem.heardAt = now;
  }
  function listen(p, now) {
    const { mem } = B;
    for (const e of sim.events) {
      if (e.t === 'hurt') {
        if (e.id !== id) continue;
        const by = sim.players.get(e.by);
        if (by && by.team !== p.team && e.dir) { // the damage indicator gives a direction, not a distance
          const d = 600, pos = [p.pos[0] - e.dir[0] * d, p.pos[1], p.pos[2] - e.dir[2] * d];
          hearAt(p, pos, now, 0.4, L.hearErr); mem.alarmAt = now + Math.max(0.18, L.reaction * 0.9);
        }
        continue;
      }
      const range = e.t === 'step' ? (e.loud === false || e.loud === 0 ? 0 : 1100) : e.t === 'jump' ? 650 : e.t === 'land' ? (e.speed === undefined || e.speed === 0 || e.speed > 180 ? 800 : 0)
        : e.t === 'shot' ? (e.silenced ? 1100 : 3200) : e.t === 'reload' ? 500 : 0;
      if (!range || e.id === id) continue;
      const q = sim.players.get(e.id); if (!q || q.team === p.team) continue;
      const pos = e.pos || e.from || q.pos;
      if (dist3d(p.pos, pos) > range * L.hearing) continue;
      hearAt(p, pos, now, 1, L.hearErr);
    }
  }

  return { clearSight, headPoint, chestPoint, look, listen };
}
