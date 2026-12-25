// How the first-person view moves: recoil, landing, steps, hits, explosions, zoom. Owner: gunplay.
//
// The view is steady while walking and strafing, as the genre demands. In casual the camera shows the whole recoil, so the
// screen centre is where the next bullet goes; nothing here moves the centre of the screen without the bullet, except the
// short shake of a nearby explosion. Everything else is roll (the centre stays put) or a small vertical offset of the eye.
import { clamp, lerp } from '../shared.js';
import { PROFILES, statsFor } from '../sim/weapons.js';

const DEG = Math.PI / 180, BASE_FOV = 90;
const spring = (s, k, c, dt) => { for (let left = dt; left > 0; left -= 0.008) { const h = Math.min(left, 0.008); s.v += (-k * s.x - c * s.v) * h; s.x += s.v * h; } };

export function createCameraFeel(settings) {
  const out = { pitch: 0, yaw: 0, roll: 0, dy: 0, fov: BASE_FOV, sensScale: 1, shake: 0 };
  let was = [0, 0], cur = [0, 0], seq = -1, step0 = 0, step1 = 0, fov = BASE_FOV, trauma = 0, time = 0, side = 1;
  const land = { x: 0, v: 0 }, roll = { x: 0, v: 0 }, pulse = { x: 0, v: 0 };
  const opt = (k, d) => { const v = settings && settings.get ? settings.get(k) : undefined; return typeof v === 'number' && Number.isFinite(v) ? v : d; };
  function reset() { was = [0, 0]; cur = [0, 0]; step0 = step1 = trauma = 0; land.x = land.v = roll.x = roll.v = pulse.x = pulse.v = 0; }

  return {
    get fov() { return out.fov; }, get sensScale() { return out.sensScale; }, reset,
    onEvent(e, ctx) {
      const mine = e.id === ctx.meId;
      if (e.t === 'shot' && mine) { const S = statsFor(e.weapon, ctx.profile); side = (e.seq * 2654435761 >>> 0) & 1 ? 1 : -1; const k = clamp((S ? S.damage : 30) / 36, 0.6, 2.6) * (e.silenced ? 0.6 : 1); roll.v += side * k * 9 * DEG; pulse.v -= k * 16; }
      else if (e.t === 'land' && mine) land.v -= clamp((e.speed || 220) * 0.3, 20, 190);
      else if (e.t === 'hurt' && mine && e.by !== e.id) { const d = e.dir || [0, 0, 0], y = ctx.view.yaw, r = d[0] * Math.cos(y) - d[2] * Math.sin(y); roll.v += clamp(r || side * 0.4, -1, 1) * clamp(e.dmg / 40, 0.35, 1.6) * 26 * DEG; }
      else if (e.t === 'detonate' && e.kind === 'he') { const v = ctx.view.pos, d = Math.hypot(e.pos[0] - v[0], e.pos[1] - v[1], e.pos[2] - v[2]); trauma = Math.max(trauma, Math.pow(clamp(1 - d / 950, 0, 1), 1.4)); }
      else if (e.t === 'phase' && e.phase === 'freeze') reset();
    },
    update(dt, ctx) {
      const me = ctx.me, P = PROFILES[ctx.profile] || PROFILES.casual, k = clamp(ctx.alpha ?? 1, 0, 1); time += dt;
      if (me.lastCmdSeq !== seq) { // a new tick: remember the step before it, so the recoil moves smoothly between ticks
        seq = me.lastCmdSeq; was = cur; cur = [me.punch[0], me.punch[1]];
        step0 = step1; step1 = (me.move && me.move.stepOffset) || 0; // movement.js hides the jolt of stairs in here
      }
      spring(land, 210, 25, dt); spring(roll, 320, 24, dt); spring(pulse, 900, 48, dt); trauma = Math.max(0, trauma - dt * 1.9);
      const amount = opt('shake', 1), t2 = trauma * trauma * amount, n = (f, p) => Math.sin(time * f + p) * 0.6 + Math.sin(time * f * 1.73 + p * 2.1) * 0.4;
      out.pitch = lerp(was[0], cur[0], k) * P.view + t2 * n(41, 1) * 1.1 * DEG; out.yaw = lerp(was[1], cur[1], k) * P.view + t2 * n(37, 4) * 1.1 * DEG;
      out.roll = roll.x * amount + t2 * n(33, 7) * 1.6 * DEG; out.dy = clamp(land.x, -7, 3) + lerp(step0, step1, k) + t2 * n(29, 9) * 1.4; out.shake = t2;
      const w = me.alive && me.scope > 0 ? me.weapons[me.slot] : null, S = w && !Array.isArray(w) ? statsFor(w.id, ctx.profile) : null, goal = S && S.scope ? S.scope.fov[me.scope - 1] || BASE_FOV : BASE_FOV;
      fov += (goal - fov) * (1 - Math.exp(-dt / 0.03)); if (Math.abs(fov - goal) < 0.05) fov = goal;
      out.fov = fov + pulse.x * (goal / BASE_FOV) * amount; out.sensScale = goal === BASE_FOV ? 1 : goal / BASE_FOV * opt('zoomSens', 1);
      return out;
    },
  };
}
