// What a guest is allowed to know. The host only sends an enemy's position while the guest could see or hear him, with room to spare so
// that nobody pops into view; health, armour, money and spare weapons are never sent. A modified client therefore finds nothing to show.
import { TICK, eyeHeight } from '../shared.js';
import { clone } from './codec.js';

const LEAD = 0.25, SIDE = 48, HOLD = 0.6, HEARD = 0.45; // s of movement looked ahead, units of sidestep, s an enemy stays known after sight and sound
// how far a sound of another player carries (a little more than the audio module plays it)
const RANGE = { step: 1400, land: 1200, jump: 900, reload: 900, reloadcancel: 900, draw: 700, scope: 700, pin: 700, dryfire: 700, swing: 900, throw: 900, bounce: 1600 };
const OWN = new Set(['step', 'jump', 'land', 'draw', 'scope', 'dryfire', 'reload', 'reloadcancel', 'pin']); // the guest has already predicted its own
const NOWHERE = [0, -8192, 0];

/** Could `me` see `foe` within the next moments? Tests a few eye positions around the guest against points on and beside the enemy. */
export function couldSee(world, me, foe) {
  const e = [me.pos[0], me.pos[1] + eyeHeight(me), me.pos[2]], dx = foe.pos[0] - e[0], dz = foe.pos[2] - e[2], l = Math.sqrt(dx * dx + dz * dz) || 1, sx = -dz / l, sz = dx / l;
  const f = foe.pos, v = foe.vel, at = (s, y, t = 0) => [f[0] + sx * s + v[0] * t, f[1] + y, f[2] + sz * s + v[2] * t], from = (s, y, t = 0) => [e[0] + sx * s + me.vel[0] * t, e[1] + y, e[2] + sz * s + me.vel[2] * t];
  const body = [at(0, 40), at(0, 70), at(22, 50), at(-22, 50), at(0, 4)], around = [at(0, 60, LEAD), at(SIDE, 60), at(-SIDE, 60), at(0, 110)], see = (a, b) => world.visible(a, b);
  for (const b of body) if (see(e, b)) return true; for (const b of around) if (see(e, b)) return true;
  for (const a of [from(0, 0, LEAD), from(SIDE, 0), from(-SIDE, 0), from(0, 50)]) if (see(a, body[1]) || see(a, body[2]) || see(a, body[3]) || see(a, around[0]) || see(a, around[1]) || see(a, around[2])) return true;
  return false;
}

export function createFog(sim, guestId) {
  const known = new Map(); // id -> time until which the guest knows where this player is
  const open = () => { const g = sim.players.get(guestId); return !g || !g.alive || sim.rules.state.phase === 'end' || sim.rules.state.phase === 'over'; }; // the round is decided or the guest is dead: nothing left to hide
  const near = (pos, range) => { const g = sim.players.get(guestId); return !!g && Math.hypot(pos[0] - g.pos[0], pos[1] - g.pos[1], pos[2] - g.pos[2]) < range; };
  const knows = (q) => (known.get(q.id) || -1) >= sim.time;
  const learn = (id, s) => known.set(id, Math.max(known.get(id) || 0, sim.time + s));
  let turn = 0;
  const F = {
    /** Once per tick, before events and snapshot are built. */
    look() {
      const g = sim.players.get(guestId); if (!g) return; const all = open(); turn++;
      for (const q of sim.players.values()) if (q.id !== guestId) { if (all || !q.alive || q.team === g.team) learn(q.id, HOLD); else if ((known.get(q.id) || 0) < sim.time + HOLD - 6 * TICK || turn % 4 === 0) { if (couldSee(sim.world, g, q)) learn(q.id, HOLD); } } // while he is in plain view, a look every few ticks is enough
    },
    /** The event as the guest may receive it, or null. */
    event(e) {
      if (e.id === guestId && OWN.has(e.t)) return null; const q = e.id && e.id !== guestId ? sim.players.get(e.id) : null;
      if (e.t === 'bounce') return near(e.pos, RANGE.bounce) ? e : null; if (!q) return e;
      if (e.t === 'buy') return null; if (e.t === 'shot' || e.t === 'death' || e.t === 'chat') { if (e.t === 'shot') learn(q.id, HEARD); return e; }
      if (e.t === 'hurt') { if (e.by !== guestId && !knows(q)) return null; const dealt = (q.fire && q.fire.dmgBy && q.fire.dmgBy[guestId]) || 0; return { ...e, hp: e.kill ? 0 : Math.max(1, 100 - dealt), armorDmg: 0 }; } // only what the guest did himself
      if (e.t === 'blind') return e.by === guestId ? e : null;
      const r = RANGE[e.t]; if (r && near(q.pos, r)) { learn(q.id, HEARD); return e; } return knows(q) ? e : null;
    },
    /** Another player as the guest may see him. */
    player(q) {
      const show = open(), base = { id: q.id, team: q.team, name: q.name, bot: q.bot, alive: q.alive, stats: clone(q.stats), hp: show ? q.hp : q.alive ? 100 : 0, armor: show ? q.armor : 0, helmet: false, money: 0, lastSlot: 3, punch: [0, 0], scope: 0, lastCmdSeq: 0, tagMul: 1, blind: 0 };
      if (!knows(q)) return { ...base, hidden: true, pos: NOWHERE, vel: [0, 0, 0], yaw: 0, pitch: 0, onGround: true, duck: 0, slot: 3, weapons: { 1: null, 2: null, 3: { id: 'knife', mag: 0, reserve: 0 }, 4: [] }, fire: {}, move: { stepOffset: 0 } };
      const r = (x, k) => Math.round(x * k) / k, w = q.weapons[q.slot], one = Array.isArray(w) ? w.slice(0, 1) : w ? { id: w.id, mag: 1, reserve: 0 } : null, f = q.fire || {};
      return { ...base, pos: q.pos.map((x) => r(x, 64)), vel: q.vel.map((x) => r(x, 8)), yaw: Math.fround(r(q.yaw, 4096)), pitch: Math.fround(r(q.pitch, 4096)), onGround: q.onGround, duck: r(q.duck, 64), slot: q.slot, scope: q.scope, weapons: { 1: q.slot === 1 ? one : null, 2: q.slot === 2 ? one : null, 3: { id: q.weapons[3] ? q.weapons[3].id : 'knife', mag: 0, reserve: 0 }, 4: q.slot === 4 ? one || [] : [] },
        fire: { cur: f.cur || '', pin: f.pin || 0, after: f.after > 0 ? 1 : 0, reload: f.reload > 0 ? 1 : 0 }, move: { stepOffset: r((q.move && q.move.stepOffset) || 0, 8) } };
    },
    /** Match state without the other side's purse and purchases. */
    rules(s) { const o = {}; for (const k in s) o[k] = k === 'stash' ? [null, null] : k === 'queue' ? [] : k === 'bought' ? (s.bought[guestId] ? { [guestId]: clone(s.bought[guestId]) } : {}) : clone(s[k]); return o; },
    knows,
  };
  return F;
}
