// Smooth motion of the other players: between the last two ticks of a local simulation, or between snapshots that arrive unevenly.
import { TICK } from '../shared.js';
import { mixPose, poseOf, setPose } from '../sim/sim.js';

/** Players of a running sim other than `meId`, drawn between the previous and the current tick. */
export function createLocalView(sim, meId) {
  const map = new Map();
  return (alpha) => {
    const h = sim.hist, n = h.length, a = n > 1 ? h[n - 2] : null, b = n ? h[n - 1] : null;
    for (const [id, p] of sim.players) { if (id === meId) continue; const o = map.get(id) || {}; for (const k in o) if (!(k in p)) delete o[k]; Object.assign(o, p); const x = a && a.p[id], y = b && b.p[id]; if (x && y) { setPose(o, mixPose(x, y, alpha)); o.alive = p.alive; } map.set(id, o); }
    for (const id of map.keys()) if (id === meId || !sim.players.has(id)) map.delete(id);
    return map;
  };
}

const WINDOW = 64, COAST = 4; // arrivals remembered; ticks a player may coast on when data is late

/** Snapshot buffer with its own playback clock: about two snapshots behind the newest, further behind on an uneven line. */
export function createSnapshotView(meId) {
  const snaps = [], early = [], out = new Map(), dead = new Map(); let play = null, delay = 3, best = 0;
  const V = {
    grenades: [],
    get tick() { return play === null ? 0 : play; }, get delay() { return delay; }, players: out,
    reset() { snaps.length = 0; early.length = 0; play = null; dead.clear(); },
    /** timed false: the packet lay around in a page that was stuck, its arrival time means nothing. */
    add(tick, others, now, grenades = [], timed = true) {
      let i = snaps.length; while (i && snaps[i - 1].tick >= tick) i--; if (snaps[i] && snaps[i].tick === tick) return; snaps.splice(i, 0, { tick, others, grenades }); if (snaps.length > 96) snaps.shift();
      if (timed && i === snaps.length - 1) { early.push(tick - now / (TICK * 1000)); if (early.length > WINDOW) early.shift(); } if (!early.length) return;
      best = Math.max(...early.slice(-40)); const late = early.map((e) => best - e).sort((x, y) => x - y), gap = snaps.length > 8 ? (snaps[snaps.length - 1].tick - snaps[snaps.length - 9].tick) / 8 : 2;
      const want = Math.min(12, Math.max(2, gap + late[Math.floor((late.length - 1) * 0.96)] + 0.4)); delay += (want - delay) * (want > delay ? 0.25 : 0.03); // grows fast, shrinks slowly
    },
    /** The victim falls now, although the picture is a few ticks behind. */
    died(id, tick) { dead.set(id, tick); },
    advance(now, dt) {
      if (!snaps.length) return out; const goal = best + now / (TICK * 1000) - delay, off = play === null ? 99 : goal - play;
      play = Math.abs(off) > 16 ? goal : play + dt / TICK * (1 + Math.max(-0.1, Math.min(0.1, off * 0.05)));
      while (snaps.length > 2 && snaps[1].tick < play - 2) snaps.shift();
      let k = snaps.length - 1; while (k > 0 && snaps[k].tick > play) k--; const A = snaps[k], B = snaps[k + 1], newest = snaps[snaps.length - 1];
      V.grenades = mixGrenades(A.grenades, (B || A).grenades, B ? Math.max(0, Math.min(1, (play - A.tick) / (B.tick - A.tick))) : 0);
      for (const b of newest.others) {
        const id = b.id, a = A.others.find((q) => q.id === id), n = B && B.others.find((q) => q.id === id), o = out.get(id) || {}; let src = a || n || b, p;
        if (a && n && !a.hidden && !n.hidden) p = mixPose(poseOf(a), poseOf(n), Math.max(0, Math.min(1, (play - A.tick) / (B.tick - A.tick))));
        else if (n && !n.hidden) { src = n; p = poseOf(n); } // it comes into view: show it at once
        else { p = poseOf(src); if (!src.hidden && src.alive && !n && play > A.tick) { const s = Math.min(COAST, play - A.tick) * TICK; p[0] += p[3] * s; p[2] += p[5] * s; if (!src.onGround) p[1] += p[4] * s; } }
        if (dead.has(id)) { if (play < dead.get(id)) { src = b; p = poseOf(b); } else dead.delete(id); }
        for (const q in o) if (!(q in src)) delete o[q]; Object.assign(o, src); setPose(o, p); if (dead.has(id)) o.alive = false; out.set(id, o);
      }
      for (const id of out.keys()) if (!newest.others.some((q) => q.id === id)) out.delete(id);
      return out;
    },
  };
  return V;
}
// flying grenades between two snapshots, matched by id
function mixGrenades(a, b, k) { const old = new Map(a.map((g) => [g.gid, g])); return b.map((g) => { const o = old.get(g.gid); return o && o.state === g.state && g.state === 'fly' ? { ...g, pos: g.pos.map((v, i) => o.pos[i] + (v - o.pos[i]) * k) } : g; }); }
