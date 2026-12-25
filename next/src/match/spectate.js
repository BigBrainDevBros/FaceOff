// Who a dead player watches, and from where. Pure: no DOM, no three. Owner: lead.
import { dirFrom, eyeHeight } from '../shared.js';

const LINGER = 1.6; // seconds on your own body before the view moves on: long enough to see what happened

/** Living mates in seat order. `players` is an iterable of player-like objects. */
export const matesOf = (me, players) => [...players].filter((p) => p.id !== me.id && p.team === me.team && p.alive && !p.hidden).sort((a, b) => a.seat - b.seat);

export function createSpectate() {
  let dead = 0, watched = 0;
  return {
    /** Next living mate, for a click while dead. */
    next(me, players) { const list = matesOf(me, players); if (!list.length || dead < LINGER) return; watched = list[(list.findIndex((p) => p.id === watched) + 1) % list.length].id; },
    /** The mate to watch, or null: then the camera stays at the body. */
    update(dt, me, players) {
      if (me.alive) { dead = 0; watched = 0; return null; }
      dead += dt; if (dead < LINGER) return null;
      const list = matesOf(me, players), now = list.find((p) => p.id === watched) || list[0] || null; watched = now ? now.id : 0; return now;
    },
  };
}

/** Eye of another player as drawn: feet plus an eye height that follows the crouch. */
export const eyeOf = (p) => [p.pos[0], p.pos[1] + eyeHeight(p), p.pos[2]];

/** Where the crosshair points, for a mark: the surface it meets, a little in front of it. Null when it meets nothing. */
export function aimPoint(world, eye, yaw, pitch, reach = 4000) {
  const hit = world.ray(eye, dirFrom(yaw, pitch), reach);
  return hit ? [0, 1, 2].map((i) => hit.pos[i] + hit.n[i] * 2) : null;
}
