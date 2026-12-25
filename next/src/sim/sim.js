// The authoritative simulation. Also the code behind client prediction: both sides run playerStep.
import { TICK, HULL, BTN, hullHeight } from '../shared.js';
import { createWorld } from './world.js';
import { createRng } from './rng.js';
import { initMove, moveStep } from './movement.js';
import { initCombat, combatStep } from './combat.js';
import { grenadeStep } from './grenades.js';
import { createRules } from './rules.js';
import { spotStep } from './spot.js';
import { statsFor } from './weapons.js';

const NONE = { seq: 0, buttons: 0, yaw: 0, pitch: 0, slot: 0, fireFrac: -1, viewTick: 0 };
const PITCH = 89 * Math.PI / 180, HIST = 20; // ticks of pose history: more than the 200 ms that may be rewound
export const REWIND_MAX = 0.2;
const FALL = { safe: 580, deadly: 1024 }; // landing speed: no harm below, death above
const copy = (o) => JSON.parse(JSON.stringify(o));

export const maxSpeedOf = (sim, p) => {
  const w = p.weapons[p.slot], S = w && !Array.isArray(w) ? statsFor(w.id, sim.profile) : null;
  return S ? (p.scope > 0 && S.scopedSpeed) || S.speed || 250 : 245;
};

const others = [];
/**
 * One player, one command: used by the server and by client prediction.
 * cmd.tick (optional): the tick the command was made for. The step then runs at that time, so a command that reaches the
 * host early or late gives the same result there as in the prediction. Random numbers drawn from sim.rng during the step come from
 * a generator seeded with the command, for the same reason.
 */
export function playerStep(sim, p, cmd, opts) {
  const tick = sim.tick, time = sim.time, rng = sim.rng, n0 = sim.events.length, can = sim.canMove, fire = sim.canFire;
  if (cmd.tick != null) { sim.tick = cmd.tick; sim.time = cmd.tick * TICK; const f = sim.flagsAt(cmd.tick); if (f) { sim.canMove = f[0]; sim.canFire = f[1]; } }
  sim.rng = sim.cmdRng; sim.cmdRng.s = (Math.imul(cmd.seq | 0, 0x9e3779b1) ^ Math.imul(p.id, 0x85ebca6b)) >>> 0;
  try {
    let yaw = Number.isFinite(cmd.yaw) ? cmd.yaw : p.yaw, pitch = Number.isFinite(cmd.pitch) ? Math.max(-PITCH, Math.min(PITCH, cmd.pitch)) : p.pitch;
    if (p.face) { // start of a round: keep the spawn direction until the player's own view has taken it over (commands sent before he knew still carry the old one)
      if (sim.canMove || Math.abs(Math.atan2(Math.sin(yaw - p.face.yaw), Math.cos(yaw - p.face.yaw))) < 0.05 || sim.tick >= p.face.until) p.face = null; else { yaw = p.face.yaw; pitch = 0; }
    }
    p.yaw = yaw; p.pitch = pitch; p.lastCmdSeq = cmd.seq;
    if (!p.alive) { if (p.lastShots >= cmd.seq && cmd.seq > 0) combatStep(sim, p, cmd, opts); return; } // see tailOf
    others.length = 0; for (const q of sim.players.values()) if (q !== p && q.alive && !q.hidden && Math.abs(q.pos[0] - p.pos[0]) < 96 && Math.abs(q.pos[2] - p.pos[2]) < 96) others.push({ x: q.pos[0], y: q.pos[1], z: q.pos[2], h: hullHeight(q), mate: q.team === p.team });
    moveStep(sim.world, p, sim.canMove ? cmd : { ...cmd, buttons: cmd.buttons & BTN.DUCK }, maxSpeedOf(sim, p), TICK, sim.events, others);
    if (!opts || !opts.predict) {
      for (let i = n0; i < sim.events.length; i++) { const e = sim.events[i]; if (e.t === 'land' && e.id === p.id && e.speed > FALL.safe) sim.fallDamage(p, e.speed); }
      if (sim.map.bounds && p.pos[1] < sim.map.bounds.min[1] - 512) sim.kill(p, null, { weapon: 'world' });
    }
    if (p.alive) combatStep(sim, p, cmd, opts);
  } finally {
    for (let i = n0; i < sim.events.length; i++) { const e = sim.events[i]; if (e.id === p.id && e.seq === undefined) e.seq = cmd.seq; } // lets the client recognise what it already predicted
    sim.tick = tick; sim.time = time; sim.rng = rng; if (cmd.tick != null) { sim.canMove = can; sim.canFire = fire; }
  }
}

export const poseOf = (p) => [p.pos[0], p.pos[1], p.pos[2], p.vel[0], p.vel[1], p.vel[2], p.yaw, p.pitch, p.duck, p.onGround ? 1 : 0, p.alive ? 1 : 0];
const turn = (a, b, k) => { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return a + d * k; };
/** Pose between two poses; jumps instead of gliding over a respawn or teleport. */
export function mixPose(a, b, k) {
  if (a[10] !== b[10] || Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > 200) return k < 0.5 && a[10] !== b[10] ? a : b;
  const o = b.slice(); for (let i = 0; i < 9; i++) o[i] = i === 6 ? turn(a[6], b[6], k) : a[i] + (b[i] - a[i]) * k; o[9] = k < 0.5 ? a[9] : b[9]; return o;
}
export function setPose(p, a) { p.pos = [a[0], a[1], a[2]]; p.vel = [a[3], a[4], a[5]]; p.yaw = a[6]; p.pitch = a[7]; p.duck = a[8] > 0.999 ? 1 : a[8]; p.onGround = !!a[9]; }

/** mode: which rules (MODES in rules.js). wait: stay in warm-up until rules.begin(), for a lobby. */
export function createSim({ map, mode = 'duel', profile = 'casual', seed = 1, wait = false }) {
  const sim = {
    tick: 0, time: 0, map, mode, profile, seed, world: createWorld(map), players: new Map(), rng: createRng(seed), cmdRng: createRng(1), events: [], canFire: false, canMove: false, grenades: [], nextId: 1,
    /**
     * Set by the host session: id -> ticks that this player's commands are under way. If he dies, shots he had already fired by then still
     * count for that long, and the rules wait with the end of the round: two players who shoot each other at the same moment both fall,
     * whoever has the better line.
     */
    tailOf: null, holdUntil: 0,
    hist: [], // [{ tick, f: [canMove, canFire], p: { id: pose } }], newest last

    addPlayer({ team, name = 'player', bot = false }) {
      const p = { id: sim.nextId++, team, seat: freeSeat(team), name, bot, pos: [0, 0, 0], vel: [0, 0, 0], yaw: 0, pitch: 0, onGround: true, duck: 0, hp: 100, armor: 0, helmet: false, alive: true, money: 800, weapons: { 1: null, 2: { id: 'usp', mag: 12, reserve: 24 }, 3: { id: 'knife', mag: 0, reserve: 0 }, 4: [] }, slot: 2, lastSlot: 3, punch: [0, 0], scope: 0, lastCmdSeq: 0, stats: { kills: 0, deaths: 0, assists: 0, damage: 0, headshots: 0, mvps: 0 } };
      initMove(p); initCombat(p); sim.players.set(p.id, p); sim.rules.onJoin(p); return p;
    },
    removePlayer(id) { const p = sim.players.get(id); if (!p) return; sim.players.delete(id); if (sim.rules.onLeave) sim.rules.onLeave(p); },
    /** A person takes over a bot's place, or leaves it to a bot: same id, gear, money and score. False if that seat is not there to take. */
    takeSeat(id, { name = 'player' } = {}) { const p = sim.players.get(id); if (!p || !p.bot) return false; p.bot = false; p.name = name; p.lastCmdSeq = 0; p.lastShots = 0; p.face = { yaw: p.yaw, until: sim.tick + 40 }; return true; },
    leaveSeat(id, { name } = {}) { const p = sim.players.get(id); if (!p || p.bot) return false; p.bot = true; if (name) p.name = name; p.face = null; const R = sim.rules.state; R.rematch = R.rematch.filter((x) => x !== id); return true; },
    /** Warm-up and lobby only. A full team gives up a bot in exchange. */
    setTeam(id, team) {
      const p = sim.players.get(id); if (!p || (team !== 0 && team !== 1) || sim.rules.state.phase !== 'warmup') return false; if (p.team === team) return true;
      const there = [...sim.players.values()].filter((q) => q.team === team), out = there.length < sim.rules.config.teamSize ? null : there.find((q) => q.bot && q.seat === p.seat) || there.find((q) => q.bot); if (out === undefined) return false;
      const seat = out ? out.seat : freeSeat(team); if (out) { out.team = p.team; out.seat = p.seat; } p.team = team; p.seat = seat; for (const q of out ? [p, out] : [p]) sim.rules.reseat(q); return true;
    },
    spawn(p) {
      const all = sim.map.spawns[p.team], free = all.filter((s) => { for (const q of sim.players.values()) if (q !== p && q.alive && Math.abs(q.pos[0] - s.pos[0]) < 34 && Math.abs(q.pos[2] - s.pos[2]) < 34 && Math.abs(q.pos[1] - s.pos[1]) < 72) return false; return true; }), list = free.length ? free : all;
      const a = list[Math.floor(sim.rng.next() * list.length)]; p.pos = a.pos.slice(); p.vel = [0, 0, 0]; p.yaw = a.yaw; p.pitch = 0; p.hp = 100; p.alive = true; p.duck = 0; p.onGround = true; p.scope = 0; p.tagMul = 1; p.lastShots = 0;
      p.face = p.bot ? null : { yaw: a.yaw, until: sim.tick + 40 }; initMove(p); initCombat(p); if (!sim.world.fits(p.pos, HULL.half, HULL.stand)) sim.world.unstick(p.pos, HULL.half, HULL.stand);
    },
    kill(v, k, info) {
      if (!v.alive) return; v.alive = false; v.hp = 0; v.stats.deaths++; if (k && k.id !== v.id) { k.stats.kills += k.team === v.team ? -1 : 1; if (info.head && k.team !== v.team) k.stats.headshots++; }
      const tail = sim.rules.state.phase === 'live' && sim.tailOf ? sim.tailOf(v) : 0; if (tail > 0) { v.lastShots = stepTick() + tail; sim.holdUntil = Math.max(sim.holdUntil, v.lastShots); }
      const at = moved.get(v.id); // shot in the past: the body falls where the player really is
      sim.events.push({ t: 'death', id: v.id, by: k ? k.id : 0, weapon: info.weapon, head: !!info.head, wall: !!info.wall, pos: at ? at.slice(0, 3) : v.pos.slice(), dir: info.dir || [0, 0, 0], assist: info.assist || 0 }); sim.rules.onDeath(v, k, info);
    },
    fallDamage(p, speed) {
      const dmg = Math.floor((speed - FALL.safe) * 100 / (FALL.deadly - FALL.safe) * 1.25); if (dmg <= 0 || sim.rules.noDamage) return; p.hp = Math.max(0, p.hp - dmg); const kill = p.hp <= 0;
      sim.events.push({ t: 'hurt', id: p.id, by: 0, weapon: 'fall', dmg, armorDmg: 0, hp: p.hp, group: 'leg', pos: p.pos.slice(), dir: [0, -1, 0], kill, wall: false }); if (kill) sim.kill(p, null, { weapon: 'fall', dir: [0, -1, 0] });
    },

    /**
     * One tick. cmds: Map or object id -> command, or a list of commands for a player whose commands come over the network
     * (none, one, or a few that arrived late; each carries its own `tick`). Those players act first: the host has no delay already.
     */
    step(cmds) {
      sim.events = []; sim.tick++; sim.time = sim.tick * TICK; if (sim.tick > sim.holdUntil) sim.rules.step(); sim.flags = [sim.canMove, sim.canFire];
      const get = (id) => cmds && (cmds.get ? cmds.get(id) : cmds[id]), all = [...sim.players.values()];
      for (const p of all) { const c = get(p.id); if (Array.isArray(c)) for (const x of c) playerStep(sim, p, x); }
      for (const p of all) { const c = get(p.id); if (!Array.isArray(c)) playerStep(sim, p, c || { ...NONE, yaw: p.yaw, pitch: p.pitch, seq: p.lastCmdSeq }); }
      grenadeStep(sim); spotStep(sim); const e = { tick: sim.tick, f: sim.flags, p: {} }; for (const p of sim.players.values()) e.p[p.id] = poseOf(p); sim.hist.push(e); if (sim.hist.length > HIST) sim.hist.shift();
      return sim.events;
    },
    flags: null,
    /** [canMove, canFire] as they were at a recent tick, or null when unknown. */
    flagsAt(tick) { if (tick >= sim.tick) return null; for (let i = sim.hist.length - 1; i >= 0; i--) if (sim.hist[i].tick === tick) return sim.hist[i].f; return null; },
    /** Pose of a player at a (fractional) tick, as far as the history goes; without a pose for that time, the current one. */
    poseAt(id, tick) {
      const p = sim.players.get(id), now = p ? poseOf(p) : null; let b = now, bt = sim.tick;
      for (let i = sim.hist.length - 1; i >= 0; i--) { const h = sim.hist[i], a = h.p[id]; if (h.tick >= bt) { if (h.tick === bt && a) b = a; continue; } if (!a) return b; if (h.tick <= tick) return b ? mixPose(a, b, Math.min(1, Math.max(0, (tick - h.tick) / (bt - h.tick)))) : a; b = a; bt = h.tick; }
      return b;
    },
    /**
     * Lag compensation: runs fn while the other living players stand where they were at viewTick (what the shooter saw),
     * at most 200 ms ago. shooter: player or id. fn may hurt and kill; only the poses are put back.
     */
    rewind(shooter, viewTick, fn) {
      const id = typeof shooter === 'object' ? shooter.id : shooter, now = stepTick(), t = Number.isFinite(viewTick) ? Math.max(now - REWIND_MAX / TICK, Math.min(now, viewTick)) : now; if (t >= now || moved.size) return fn();
      for (const q of sim.players.values()) if (q.id !== id && q.alive) { const a = past(q, t, now); if (a) { moved.set(q.id, poseOf(q)); setPose(q, a); } }
      try { return fn(); } finally { for (const [i, a] of moved) { const q = sim.players.get(i); if (q) setPose(q, a); } moved.clear(); }
    },
    snapshot() { return copy({ tick: sim.tick, time: sim.time, players: [...sim.players.values()], rules: sim.rules.state, rng: sim.rng.s, grenades: sim.grenades, canFire: sim.canFire, canMove: sim.canMove, nextId: sim.nextId, holdUntil: sim.holdUntil, hist: sim.hist }); },
    restore(s) {
      const c = copy(s); Object.assign(sim, { tick: c.tick, time: c.time, grenades: c.grenades || [], canFire: c.canFire, canMove: c.canMove, nextId: c.nextId, hist: c.hist || [], holdUntil: c.holdUntil || 0, events: [] }); sim.rng.s = c.rng >>> 0; const R = sim.rules.state; for (const k in R) if (!(k in c.rules)) delete R[k]; Object.assign(R, c.rules);
      sim.players.clear(); for (const p of c.players) { if (!p.move) initMove(p); if (!p.fire) initCombat(p); sim.players.set(p.id, p); }
    },
  };
  const freeSeat = (team) => { for (let i = 0; ; i++) if (![...sim.players.values()].some((q) => q.team === team && q.seat === i)) return i; };
  const moved = new Map(); // true poses while time is wound back
  const stepTick = () => (sim.hist.length ? sim.hist[sim.hist.length - 1].tick + 1 : sim.tick); // the real tick, also while a late command runs at its own time
  function past(q, t, now) { let b = poseOf(q), bt = now; for (let i = sim.hist.length - 1; i >= 0; i--) { const h = sim.hist[i], a = h.p[q.id]; if (!a) return b; if (h.tick <= t) return mixPose(a, b, (t - h.tick) / (bt - h.tick)); b = a; bt = h.tick; } return b; }
  sim.rules = createRules(sim); sim.rules.state.wait = !!wait;
  return sim;
}
