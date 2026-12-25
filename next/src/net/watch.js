// Fair play without a referee. The host runs the match, so nobody can stop him from knowing where everybody is; but what he does has to fit
// the rules, and a guest can check that. The host in turn checks what a guest sends and keeps an eye on aim that no hand can produce.
//
// Two kinds of notes: `hard` = the rules of the game were broken (a player ran too fast, a bullet went through a wall), `soft` = only unlikely.
// Nothing here throws anybody out: a bad line must never look like cheating, so every limit leaves room for lag, and one note alone means nothing.
import { TICK, dirFrom, eyeHeight } from '../shared.js';
import { statsFor } from '../sim/weapons.js';
import { poseOf, setPose } from '../sim/sim.js';
import * as combat from '../sim/combat.js';

const turn = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b)), HARD = 3; // this many broken rules before the match counts as unfair

/** Collects notes. value = { level: 0 fine | 1 strange | 2 unfair, notes: [{ id, what, hard, n }] } */
export function createVerdict(changed = () => {}) {
  const V = { value: { level: 0, notes: [] }, add(id, what, hard) {
    const l = V.value.notes; let e = l.find((x) => x.id === id && x.what === what); if (!e) l.push(e = { id, what, hard: !!hard, n: 0 }); e.n++;
    const level = l.filter((x) => x.hard).reduce((n, x) => n + x.n, 0) >= HARD ? 2 : 1; if (e.n === 1 || level !== V.value.level) { V.value.level = Math.max(level, V.value.level); changed(V.value); }
  } }; return V;
}

const VIEW = 4, AIM = 0.12, STEADY = 0.0035, MOVING = 0.002, RUN = 32; // ticks; rad beside the sweep of the view; rad off the target; rad per tick the target moves; ticks in a row
/** The host's side: one per guest. Corrects commands to what an honest client can produce and watches the aim. */
export function createGuard(sim, id, verdict) {
  let lags = [], a = null, b = null, steady = 0, runs = 0, snaps = 0, old = null;
  return {
    reset() { lags = []; a = b = old = null; steady = 0; },
    /**
     * How far back in time a shot looks is a property of the line and changes slowly. Without this a client could choose the best
     * moment of the last 200 ms for every single bullet.
     */
    view(c) {
      const lag = c.tick - c.viewTick; lags.push(lag); if (lags.length > 48) lags.shift(); const s = lags.slice().sort((x, y) => x - y), mid = s[s.length >> 1];
      if (lags.length > 8) c.viewTick = c.tick - Math.max(mid - VIEW, Math.min(mid + VIEW, lag));
    },
    /** The aim of a click lies between the views before and after it. */
    fire(c, last) {
      if (c.fireYaw === undefined || !last) return; const lim = (from, to, x, d) => { const span = d(to, from), k = d(x, from), lo = Math.min(0, span) - AIM, hi = Math.max(0, span) + AIM; return k < lo ? from + lo : k > hi ? from + hi : x; };
      c.fireYaw = Math.fround(lim(last.yaw, c.yaw, c.fireYaw, turn)); c.firePitch = Math.fround(lim(last.pitch, c.pitch, c.firePitch, (x, y) => x - y));
    },
    /** Every command that was really sent, after it was run. */
    look(c) {
      const p = sim.players.get(id); if (a && b && a.tick === b.tick - 1 && b.tick === c.tick - 1 && b.shot) { const out = turn(b.yaw, a.yaw), back = turn(c.yaw, b.yaw); if (Math.abs(out) > 0.35 && Math.abs(back) > 0.35 && out * back < 0 && Math.abs(turn(c.yaw, a.yaw)) < 0.03 && ++snaps % 3 === 0) verdict.add(id, 'snap'); } // looks away for exactly the one tick of the shot
      a = b; b = { tick: c.tick, yaw: c.yaw, shot: c.fireFrac >= 0 }; if (!p || !p.alive || sim.rules.state.phase !== 'live') { steady = 0; old = null; return; }
      let best = null; const eye = [p.pos[0], p.pos[1] + eyeHeight(p), p.pos[2]], d = dirFrom(c.yaw, c.pitch);
      for (const q of sim.players.values()) {
        if (!q.alive || q.team === p.team) continue; const s = sim.poseAt(q.id, c.viewTick); if (!s) continue; const h = 64 - 18 * s[8];
        for (const y of [h, h * 0.72]) { const v = [s[0] - eye[0], s[1] + y - eye[1], s[2] - eye[2]], l = Math.hypot(...v) || 1, off = Math.acos(Math.min(1, (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / l)); if (l > 120 && (!best || off < best.off)) best = { key: q.id + ':' + (y === h), off, yaw: Math.atan2(-v[0], -v[2]), at: [s[0], s[1] + y, s[2]] }; }
      }
      if (best && old && old.key === best.key && best.off < STEADY) { if (Math.abs(turn(best.yaw, old.yaw)) > MOVING && ++steady % RUN === 0 && sim.world.visible(eye, best.at) && ++runs % 3 === 0) verdict.add(id, 'lock'); } else if (!best || best.off >= STEADY) steady = 0; // glued to a target that moves past, for half a second, again and again
      old = best;
    },
  };
}

const WAIT = 40, KEEP = 24, FAST = 400, REACH = 170; // ticks until everything of a moment has arrived; ticks of poses kept; units per second on foot; units for a knife with lag on both sides
/** A guest's side: checks the host's story. feed() takes snapshots and events as they come; they are looked at in order a little later. */
export function createHostWatch(sim, meId, hostId, verdict) {
  const queue = [], poses = new Map(), shots = [], fired = new Map(), mine = new Map(); let newest = 0, count = 0, hp = 100, alive = true, freeze = null, short = null, seen = 0, refused = 0, team = 0, up = true;
  const strict = (id) => { const p = sim.players.get(id); return id === hostId || (p && p.bot); }; // other guests may be late, and catching up looks like haste
  const at = (id) => poses.get(id) || [], near = (id, tick, d) => at(id).filter((x) => Math.abs(x.tick - tick) <= d);
  function snapshot(tick, s) {
    for (const q of [s.me, ...s.others]) {
      let l = poses.get(q.id); if (!l) poses.set(q.id, l = []); if (q.hidden || !q.alive) { l.length = 0; continue; } const p = poseOf(q);
      const o = l.find((x) => tick - x.tick <= 16 && tick - x.tick >= 12); if (o && q.id !== meId && strict(q.id)) { const v = Math.hypot(p[0] - o.p[0], p[2] - o.p[2]) / ((tick - o.tick) * TICK); if (v > FAST) { verdict.add(q.id, 'speed', true); l.length = 0; } }
      l.push({ tick, p }); while (l.length && l[0].tick < tick - KEEP) l.shift();
    }
    // the wound may be told a little later than it shows, so wait a second before calling it a lie
    if (s.me.alive && !alive) hp = 100; if (s.me.alive && s.me.hp < hp - 0.5) { if (!short) short = { tick, hp: s.me.hp }; hp = s.me.hp; } if (short && tick - short.tick > 64) { verdict.add(hostId, 'health', true); short = null; } if (s.me.alive && s.me.hp > hp) hp = s.me.hp; alive = s.me.alive; team = s.me.team; up = s.me.alive;
  }
  function shot(tick, e) {
    shots.push({ tick, e }); if (shots.length > 60) shots.shift(); if (!strict(e.id)) return; const S = statsFor(e.weapon, sim.profile); if (!S || !S.cycle || S.slot > 2) return;
    let f = fired.get(e.id); if (!f || f.gun !== e.weapon) fired.set(e.id, f = { gun: e.weapon, at: [] }); f.at.push(tick); if (f.at.length > 5) f.at.shift(); if (f.at.length === 5 && f.at[4] - f.at[0] < 4 * S.cycle / TICK - 4) { verdict.add(e.id, 'rate', true); f.at.length = 0; }
    const p = near(e.id, tick, 6); if (p.length > 3 && !p.some((x) => Math.hypot(x.p[0] - e.from[0], x.p[2] - e.from[2]) < 120)) verdict.add(e.id, 'origin', true);
  }
  /** Could this bullet have hit me, wherever I was in the last moments? */
  function reaches(e, tick) {
    const S = statsFor(e.weapon, sim.profile), list = near(meId, tick, 16); if (!S || list.length < 4 || !combat.traceBullet) return true; const me = { ...sim.players.get(meId), alive: true, hidden: false }, cone = S.pellets ? S.pellets.cone * 1e-3 : 0, wide = (x) => ({ ...S, profile: { ...S.profile, hitPad: (S.profile.hitPad || 0) + 5 + cone * Math.hypot(x.p[0] - e.from[0], x.p[1] - e.from[1], x.p[2] - e.from[2]) } }), by = { id: e.id, team: 1 - me.team };
    try { for (const x of list) { setPose(me, x.p); if (combat.traceBullet({ ...sim, players: new Map([[meId, me]]) }, by, e.from, e.dir, wide(x)).hits.length) return true; } } catch { return true; } return false;
  }
  function event(tick, e) {
    if (e.t === 'shot') shot(tick, e);
    else if (e.t === 'death') { if (e.id === meId) up = false; }
    else if (e.t === 'draw') fired.delete(e.id);
    else if (e.t === 'phase') { if (freeze && e.phase === 'live' && tick < freeze) verdict.add(hostId, 'clock', true); freeze = e.phase === 'freeze' && e.dur > 0 ? tick + e.dur / TICK - 8 : null; poses.clear(); fired.clear(); if (e.phase === 'freeze') { hp = 100; short = null; } }
    else if (e.t === 'roundend') { if (e.reason === 'elim' && e.winner >= 0 && e.winner !== team && up) verdict.add(hostId, 'score', true); }
    else if (e.t === 'hurt' && e.id === meId) {
      hp = Math.min(hp, e.hp); short = null; const S = statsFor(e.weapon, sim.profile), by = e.by; if (!by || by === meId || !S || S.grenade) return;
      if (S.slot === 3) { const p = near(by, tick, 14), m = near(meId, tick, 14); if (p.length > 3 && m.length > 3 && !p.some((x) => m.some((y) => Math.hypot(x.p[0] - y.p[0], x.p[2] - y.p[2]) < REACH))) verdict.add(by, 'reach', true); return; }
      const s = shots.filter((x) => x.e.id === by && Math.abs(x.tick - tick) <= 1); if (!s.length || e.dmg > S.damage * S.headMul * (S.pellets ? S.pellets.n : 1) + 1) verdict.add(by, 'damage', true); else if (!s.some((x) => reaches(x.e, x.tick))) verdict.add(by, 'wall', true);
    }
  }
  return {
    reset() { queue.length = 0; poses.clear(); shots.length = 0; fired.clear(); mine.clear(); freeze = short = null; hp = 100; newest = 0; },
    feed(tick, kind, x) { newest = Math.max(newest, tick); queue.push({ tick, kind, x, n: ++count }); },
    /** One of my own shots as I saw it, and what the host made of it. Only asked while the line is good. */
    shown(seq, hit) { if (hit) mine.set(seq, true); if (mine.size > 40) mine.delete(mine.keys().next().value); },
    judged(seq, hit, good) { if (!mine.delete(seq) || !good) return; seen++; if (!hit) refused++; if (seen >= 12 && refused / seen > 0.6) { verdict.add(hostId, 'hits'); seen = refused = 0; } },
    step() { if (!queue.length || newest - queue[0].tick < WAIT) return; queue.sort((a, b) => a.tick - b.tick || (a.kind === 's') - (b.kind === 's') || a.n - b.n); while (queue.length && newest - queue[0].tick >= WAIT) { const q = queue.shift(); if (q.kind === 's') snapshot(q.tick, q.x); else event(q.tick, q.x); } },
  };
}
