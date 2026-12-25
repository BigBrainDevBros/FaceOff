// Simulated duels with the real weapon code: how long does an average player need for a kill? Owner: gunplay.
//
// The shooter is a rough model of a person, not a perfect bot: a flick that lands a few degrees off and settles, a hand that
// never quite holds still, an enemy who sidesteps, and recoil that is only partly pulled back, a moment late. Everything else (spread, recoil, damage,
// armour, falloff, body shape, reloading) is the game's own code.
import { createWorld } from '../src/sim/world.js'; import { combatStep, initCombat } from '../src/sim/combat.js'; import { statsFor } from '../src/sim/weapons.js'; import { headPos } from '../src/sim/hitboxes.js'; import { createRng } from '../src/sim/rng.js'; import { BTN, TICK } from '../src/shared.js';

const FLOOR = { type: 'box', min: [-9000, -32, -9000], max: [9000, 0, 9000], mat: 'concrete' }, MAP = { id: 'range', brushes: [FLOOR], props: [], spawns: [[], []], bounds: { min: [-9000, -32, -9000], max: [9000, 900, 9000] } }, WORLD = createWorld(MAP), DEG = Math.PI / 180;
export const HAND = { flick: 5, settle: 0.13, shake: 0.36, tau: 0.16, react: 0.2, pull: 0.62, late: 5, dodge: 8, click: 5 }; // degrees, seconds, units by which the enemy sidesteps the crosshair, share of the recoil pulled back, ticks of delay, ticks between seeing and clicking
export const STYLES = ['tap', 'burst', 'spray', 'run']; const LIMIT = 6;

/** Seconds from the first sight of the enemy to the kill, or Infinity after six seconds. style: tap (head, one at a time), burst (threes), spray (hold), run (hold while running). */
export function timeToKill(id, { dist = 500, style = 'spray', armor = 100, helmet = true, profile = 'casual', seed = 1, hand = HAND, duck = 0 } = {}) {
  const S = statsFor(id, profile), r = createRng(seed * 7919 + 13), gauss = () => Math.sqrt(-2 * Math.log(1 - r.next())) * Math.cos(2 * Math.PI * r.next());
  const mk = (pid, team, pos, yaw) => { const p = { id: pid, team, pos, vel: [0, 0, 0], yaw, pitch: 0, onGround: true, duck: 0, hp: 100, armor, helmet, alive: true, weapons: { 1: null, 2: null, 3: { id: 'knife', mag: 0, reserve: 0 }, 4: [] }, slot: 3, lastSlot: 3, scope: 0, lastCmdSeq: 0, move: {}, stats: { damage: 0 } }; initCombat(p); return p; };
  const a = mk(1 + (seed % 50), 0, [0, 0, 0], 0), b = mk(99, 1, [0, 0, -dist], Math.PI), sim = { tick: 0, time: 0, profile, map: MAP, world: WORLD, players: new Map([[a.id, a], [b.id, b]]), events: [], grenades: [], nextId: 10, canFire: true, canMove: true, rules: { state: { phase: 'live' } }, kill(v) { v.alive = false; } };
  a.weapons[S.slot] = { id, mag: S.mag, reserve: S.reserve }; a.slot = S.slot; a.duck = duck; let seq = seed * 1000; const punch = [];
  const step = (buttons, yaw, pitch) => { sim.tick++; sim.time += TICK; sim.events.length = 0; a.yaw = yaw; a.pitch = pitch; a.lastCmdSeq = ++seq; combatStep(sim, a, { seq, buttons, yaw, pitch, slot: 0, fireFrac: -1, viewTick: sim.tick }); };
  for (let i = 0; i < 110; i++) step(0, 0, 0);
  if (style === 'run') a.vel = [S.speed, 0, 0]; // runs across, the model keeps the aim
  const head = headPos(b), at = style === 'tap' && S.headMul > 2 && !(S.scope && S.damage > 100) ? head : style === 'spray' || style === 'run' || style === 'burst' ? [0, S.pellets ? 47 : 55, -dist] : [0, 48, -dist], eye = [0, 64 - 18 * duck, 0], d = at.map((v, i) => v - eye[i]), yaw = Math.atan2(-d[0], -d[2]), pitch = Math.atan2(d[1], Math.hypot(d[0], d[2]));
  const size = (style === 'tap' && at === head ? 4.5 : 8) / Math.hypot(...d), turn = r.next() * 2 * Math.PI, off = hand.flick * DEG * (0.6 + 0.8 * r.next()), shake = [0, 0], dodge = hand.dodge / Math.hypot(...d) / (hand.shake * DEG), keep = Math.exp(-TICK / hand.tau), kick = hand.shake * DEG * Math.sqrt(1 - keep * keep), react = hand.react + 0.05 * Math.abs(gauss()); let last = -9, burst = 0, seen = [], shots = a.fire.shots, down = false;
  for (let t = 0; t < LIMIT; t += TICK) {
    for (const i of [0, 1]) shake[i] = shake[i] * keep + gauss() * kick * Math.hypot(1, i ? 0.2 * dodge : dodge); const f = t < react ? 1 : Math.exp(-(t - react) / hand.settle), old = punch.length >= hand.late ? punch[punch.length - hand.late] : [0, 0], ex = Math.cos(turn) * off * f + shake[0], ey = Math.sin(turn) * off * f + shake[1];
    seen.push(Math.hypot(ex + a.punch[1] - hand.pull * old[1], ey + a.punch[0] - hand.pull * old[0]) < size * 1.1); const on = !!seen[seen.length - 1 - hand.click], ready = a.fire.wait <= TICK; let press = false, alt = false;
    if (S.scope && t > (hand.held ? 0 : react) && !a.scope && !a.fire.rescope && a.fire.wait <= 0 && !a.fire.alt) alt = true;
    if (t >= react && (!S.scope || (a.scope && a.fire.scopeT > S.scope.time * 0.9))) {
      if (style === 'tap') press = on && ready && t - last > (S.auto ? 0.27 : S.cycle < 0.3 ? 0.2 : 0);
      else if (style === 'burst') { if (burst >= 3) { if (t - last > 0.3) burst = 0; } press = burst < 3 && (burst > 0 || on); }
      else press = down || on || t - last < 0.6;
      if (!S.auto && down) press = false; // a new click each time
    }
    step((press ? BTN.FIRE : 0) | (alt ? BTN.ALT : 0), yaw + ex - hand.pull * old[1], pitch + ey - hand.pull * old[0]); down = press; punch.push([a.punch[0], a.punch[1]]);
    if (a.fire.shots > shots) { shots = a.fire.shots; last = t; burst++; } if (!b.alive) return t;
  }
  return Infinity;
}
/** Sorted times of many duels. */
export function samples(id, o = {}, n = 60) { const out = []; for (let i = 0; i < n; i++) out.push(timeToKill(id, { ...o, seed: i + 1 })); return out.sort((x, y) => x - y); }
export const median = (L) => L[L.length >> 1];
/** The style that kills fastest at this distance: { style, L }. */
export function best(id, o = {}, n = 60, styles = STYLES) { let out = null; for (const style of styles) { const L = samples(id, { ...o, style }, n), m = L.reduce((s, v) => s + Math.min(v, LIMIT), 0); if (!out || m < out.m) out = { style, L, m }; } return out; }
/** Chance that the first list of times beats the second one; equal times count half. */
export function wins(A, B) { let w = 0; for (const x of A) for (const y of B) w += x < y ? 1 : x === y ? 0.5 : 0; return w / (A.length * B.length); }
