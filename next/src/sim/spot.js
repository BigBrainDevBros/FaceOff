// What a team knows because one of its players sees it. Four times a second every living player reports the enemies in his field of view that
// no wall or smoke hides: { t: 'spot', id: enemy, by, team, pos }. Radar, team mates' bots and the fog of a guest all use this one answer.
import { clamp, dirFrom, eyeHeight } from '../shared.js';
import { smokeBlocks } from './grenades.js';

const EVERY = 16, FOV = Math.cos(0.92), NEAR = 90; // ticks; half of a 106 degree picture; units at which nobody can be overlooked
const look = [0, 0, 0];

/** Can `p` see `q` right now? Field of view, walls and smoke; being flashed counts as seeing nothing. */
export function sees(sim, p, q) {
  if (p.blind > 0.45) return false;
  const eye = [p.pos[0], p.pos[1] + eyeHeight(p), p.pos[2]], h = 64 - 18 * clamp(q.duck || 0, 0, 1), dx = q.pos[0] - eye[0], dy = q.pos[1] + h * 0.75 - eye[1], dz = q.pos[2] - eye[2], d = Math.hypot(dx, dy, dz) || 1;
  if (d > NEAR) { dirFrom(p.yaw, p.pitch, look); if ((dx * look[0] + dy * look[1] + dz * look[2]) / d < FOV) return false; }
  for (const y of [h, h * 0.6, 12]) { const at = [q.pos[0], q.pos[1] + y, q.pos[2]]; if (sim.world.visible(eye, at) && !smokeBlocks(sim, eye, at)) return true; }
  return false;
}

/** Called by sim.step once per tick. Players take turns, so the cost is spread out. */
export function spotStep(sim) {
  const phase = sim.rules.state.phase; if (phase !== 'live') return;
  for (const p of sim.players.values()) {
    if (!p.alive || (sim.tick + p.id * 5) % EVERY) continue;
    for (const q of sim.players.values()) if (q.alive && q.team !== p.team && sees(sim, p, q)) sim.events.push({ t: 'spot', id: q.id, by: p.id, team: p.team, pos: q.pos.map((x) => Math.round(x)) });
  }
}
