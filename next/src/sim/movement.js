// Player movement: walking, jumping, crouching, stairs, ramps. Deterministic: the same call on the server and in the
// client's prediction gives the same numbers (positions and speeds are rounded to float32, which is also how they travel).
// The constants are public console-variable values; the code is our own.
import { BTN, HULL, eyeHeight, hullHeight } from '../shared.js';

export const MOVE = {
  gravity: 800, friction: 5.2, stopSpeed: 80, accel: 5.5, airAccel: 12, airCap: 30, jump: 301.993377,
  step: 18, floor: 0.7, walk: 0.52, duck: 0.34, // floor: steepest normal that still counts as ground (45.6 degrees)
  duckRate: 6.4, standRate: 7, airLift: (HULL.stand - HULL.duck) / 2, // crouching in the air pulls the feet up
  hop: 1.1, jumpCost: 0.08, landCost: 0.05, staminaMax: 80, staminaBack: 60, // slower after a landing, worse repeated jumps
  part: 160, // units/s at which overlapping players move apart
  mate: 20, matePush: 110, // team mates: only this much of the hull is solid between them, so two pass in a doorway; what overlaps beyond it is pushed apart
  stride: 78, quiet: 136, // units between audible steps; at or below `quiet` units/s nobody hears you
  maxSpeed: 3500,
};
const UP = [0, 1, 0], f32 = Math.fround, H2 = HULL.half;
export function initMove(p) { p.move = { jumpHeld: false, duckHeld: false, tire: 0, stamina: 0, dist: 0, stepOffset: 0 }; }

const R = {}, X = [0, 0, 0], V = [0, 0, 0]; // scratch: last trace, position, velocity
const PL = new Float64Array(24); // planes met in one slide
let world = null, bodies = null, stuck = false;

const reach = (b) => (b.mate ? MOVE.mate : 2 * H2); // how close two middles may come
function trace(x, y, z, dx, dy, dz, H) {
  world.sweep(R, x, y, z, dx, dy, dz, H2, H); if (R.solid) stuck = true; const G = world.GAP;
  if (bodies) for (const b of bodies) { // other players: upright boxes; one that already overlaps is ignored
    const wide = reach(b); let enter = -1, leave = 1, ax = -1, inside = true;
    for (let k = 0; k < 3; k++) {
      const c = k === 0 ? x - b.x : k === 1 ? y - b.y : z - b.z, d = k === 0 ? dx : k === 1 ? dy : dz, lo = k === 1 ? -H : -wide, hi = k === 1 ? b.h : wide, a = d > 0 ? lo - c : c - hi, s = d > 0 ? d : -d; // a: gap to the near face
      if (c > lo && c < hi) { if (s > 0) leave = Math.min(leave, (d > 0 ? hi - c : c - lo) / s); continue; } inside = false;
      if (a < 0 || s < 1e-9 || a - s >= G) { leave = -1; break; } const t = a > G ? (a - G) / s : 0; if (t > enter) { enter = t; ax = k; }
      leave = Math.min(leave, (a + hi - lo) / s);
    }
    if (inside || enter < 0 || enter >= leave || enter >= R.frac) continue; R.frac = enter; R.nx = R.ny = R.nz = 0; const n = (ax === 0 ? dx : ax === 1 ? dy : dz) > 0 ? -1 : 1; if (ax === 0) R.nx = n; else if (ax === 1) R.ny = n; else R.nz = n; R.brush = -1;
  }
  return R.frac;
}
const along = (i) => V[0] * PL[i] + V[1] * PL[i + 1] + V[2] * PL[i + 2];
// Moves X along V for dt and slides on what it meets. On the ground steep faces act like upright walls. True if it touched walkable ground.
function slide(dt, H, ground) {
  let left = dt, n = 0, floor = false, ox = V[0], oy = V[1], oz = V[2]; const wx = ox, wy = oy, wz = oz;
  for (let it = 0; it < 6; it++) {
    const dx = V[0] * left, dy = V[1] * left, dz = V[2] * left; if (dx * dx + dy * dy + dz * dz < 1e-12) break;
    const f = trace(X[0], X[1], X[2], dx, dy, dz, H); if (f > 0) { X[0] += dx * f; X[1] += dy * f; X[2] += dz * f; if (f >= 1) break; n = 0; ox = V[0]; oy = V[1]; oz = V[2]; }
    left *= 1 - f; let nx = R.nx, ny = R.ny, nz = R.nz;
    if (ny >= MOVE.floor) floor = true; else if (ground) { const l = Math.sqrt(nx * nx + nz * nz); if (l < 1e-6) { V[0] = V[1] = V[2] = 0; break; } nx /= l; ny = 0; nz /= l; }
    if (n >= 5) { V[0] = V[1] = V[2] = 0; break; } PL[n * 3] = nx; PL[n * 3 + 1] = ny; PL[n * 3 + 2] = nz; n++;
    if (!turn(n, ox, oy, oz) || (n > 1 && V[0] * wx + V[1] * wy + V[2] * wz <= 0)) { V[0] = V[1] = V[2] = 0; break; }
  }
  return floor;
}
// Is another player's body in the way of a hull of height H here? One that already overlaps the hull of height `now` does not count.
function crowded(H, now) { if (bodies) for (const b of bodies) if (Math.abs(X[0] - b.x) < reach(b) && Math.abs(X[2] - b.z) < reach(b) && X[1] < b.y + b.h && X[1] + H > b.y && !(X[1] < b.y + b.h && X[1] + now > b.y)) return true; return false; }
// Two players in the same place (respawn, a late packet) slide apart along the shorter way, never into a wall.
function part(dt, H, yaw) {
  for (const b of bodies) {
    const dx = X[0] - b.x, dz = X[2] - b.z, px = 2 * H2 - Math.abs(dx), pz = 2 * H2 - Math.abs(dz); if (px <= 0 || pz <= 0 || X[1] >= b.y + b.h || X[1] + H <= b.y) continue;
    if (b.mate) { pass(dt, H, yaw, dx, dz, Math.min(px, pz)); continue; }
    const same = dx === 0 && dz === 0, sx = same ? Math.cos(yaw) || 1 : dx, sz = same ? Math.sin(yaw) : dz; let x = 0, z = 0; if (same ? Math.abs(sx) >= Math.abs(sz) : px <= pz) x = sx > 0 ? 1 : -1; else z = sz > 0 ? 1 : -1;
    const x2 = z ? (sx > 0 ? 1 : -1) : 0, z2 = x ? (sz > 0 ? 1 : -1) : 0, all = bodies; // a wall behind: the other way; people there too: through them, they make room in turn
    for (let k = 0; k < 4; k++) { const a = k & 1 ? x2 : x, c = k & 1 ? z2 : z, s = Math.min(MOVE.part * dt, (a ? px : pz) + world.GAP); if (k > 1) bodies = null; const f = trace(X[0], X[1], X[2], a * s, 0, c * s, H); bodies = all; if (f > 0.01) { X[0] += a * s * f; X[2] += c * s * f; break; } }
  }
}
// Team mates give way: away from each other and a little to the side. Both turn the same way round, so they pass instead of pushing head on.
function pass(dt, H, yaw, dx, dz, deep) {
  if (dx * dx + dz * dz < 1e-6) { dx = Math.cos(yaw); dz = -Math.sin(yaw); } const x = dx - 0.7 * dz, z = dz + 0.7 * dx, l = Math.sqrt(x * x + z * z), s = Math.min(MOVE.matePush * dt, deep + world.GAP) / l;
  for (let k = 0; k < 2; k++) { const a = k ? 0 : x * s, c = k ? z * s : 0, f = trace(X[0], X[1], X[2], a, 0, c, H); X[0] += a * f; X[2] += c * f; }
}
// the part of (ox, oy, oz) that respects all planes met: along one face, else along the edge between two
function turn(n, ox, oy, oz) {
  const free = (a, b) => { for (let j = 0; j < n; j++) if (j !== a && j !== b && along(j * 3) < -1e-6) return false; return true; };
  for (let i = 0; i < n; i++) { const k = i * 3, d = ox * PL[k] + oy * PL[k + 1] + oz * PL[k + 2]; V[0] = ox - d * PL[k]; V[1] = oy - d * PL[k + 1]; V[2] = oz - d * PL[k + 2]; if (free(i, -1)) return true; }
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const a = i * 3, b = j * 3; let x = PL[a + 1] * PL[b + 2] - PL[a + 2] * PL[b + 1], y = PL[a + 2] * PL[b] - PL[a] * PL[b + 2], z = PL[a] * PL[b + 1] - PL[a + 1] * PL[b]; const l = Math.sqrt(x * x + y * y + z * z); if (l < 1e-6) continue;
    x /= l; y /= l; z /= l; const d = ox * x + oy * y + oz * z; V[0] = x * d; V[1] = y * d; V[2] = z * d; if (free(i, j)) return true;
  }
  return false;
}
// Ground under X within `reach`: moves X down onto it. Steep faces next to a floor must not hide the floor, so quarters of the hull are tried too.
function settle(reach, H) {
  const f = trace(X[0], X[1], X[2], 0, -reach, 0, H); if (f >= 1) return null; const drop = reach * f, m = { nx: R.nx, ny: R.ny, nz: R.nz, mat: world.matOf(R.brush) };
  if (R.ny >= MOVE.floor) { X[1] -= drop; return m; }
  for (let q = 0; q < 4; q++) { world.sweep(R, X[0] + (q & 1 ? 8 : -8), X[1] - drop, X[2] + (q & 2 ? 8 : -8), 0, -2, 0, H2 / 2 - 0.01, H); if (R.frac < 1 && R.ny >= MOVE.floor) { X[1] -= drop; return { nx: 0, ny: 1, nz: 0, mat: world.matOf(R.brush) }; } }
  return null;
}
// One tick on foot: straight on, or whichever gets further of sliding and stepping over an edge of up to 18 units.
function walk(dt, H) {
  const x = X[0], y = X[1], z = X[2], vx = V[0], vz = V[2];
  if (trace(x, y, z, vx * dt, 0, vz * dt, H) >= 1) { X[0] += vx * dt; X[2] += vz * dt; return; }
  slide(dt, H, true); const ax = X[0], ay = X[1], az = X[2], avx = V[0], avz = V[2], ad = (ax - x) ** 2 + (az - z) ** 2;
  X[0] = x; X[1] = y; X[2] = z; V[0] = vx; V[1] = 0; V[2] = vz;
  const up = MOVE.step * trace(x, y, z, 0, MOVE.step, 0, H); X[1] = y + up; slide(dt, H, true);
  const bx = X[0], bz = X[2], bd = (bx - x) ** 2 + (bz - z) ** 2; let ok = false;
  if (bd > ad + 1e-6) { const f = trace(bx, X[1], bz, 0, -(X[1] - y), 0, H); X[1] -= (X[1] - y) * f; ok = f >= 1 || R.ny >= MOVE.floor; }
  if (!ok) { X[0] = ax; X[1] = ay; X[2] = az; V[0] = avx; V[2] = avz; } V[1] = 0;
}
function stand(p, m, dt) { // leave the crouch if there is room
  if (p.duck >= 1) {
    if (p.onGround) { if (!world.fits(X, H2, HULL.stand) || crowded(HULL.stand, HULL.duck)) return; }
    else { const f = trace(X[0], X[1], X[2], 0, -MOVE.airLift, 0, HULL.duck), y = X[1]; X[1] -= MOVE.airLift * f; if (!world.fits(X, H2, HULL.stand) || crowded(HULL.stand, HULL.duck)) { X[1] = y; return; } m.stepOffset += y - X[1]; }
  }
  p.duck = Math.max(0, p.duck - MOVE.standRate * (1 - m.tire) * dt);
}

/**
 * One player, one command, one tick. Changes p.pos, p.vel, p.duck, p.onGround, p.move and pushes jump, land and step events.
 * maxSpeed: units/s of the held weapon. p.tagMul (0..1, optional) slows a player who was hit.
 * others: [{ x, y, z, h, mate }] boxes of players in the way (optional). Enemies are solid; team mates (mate: true) push each other aside.
 * p.move.stepOffset: add it to the eye height when drawing; it hides the jolt of stairs and fades within a few ticks.
 */
export function moveStep(w, p, cmd, maxSpeed, dt, events, others) {
  const m = p.move, b = cmd.buttons; world = w; bodies = others && others.length ? others : null; stuck = false;
  for (let i = 0; i < 3; i++) { X[i] = Number.isFinite(p.pos[i]) ? p.pos[i] : 0; V[i] = Number.isFinite(p.vel[i]) ? p.vel[i] : 0; }
  m.stamina = Math.max(0, m.stamina - MOVE.staminaBack * dt); m.tire = Math.max(0, m.tire - 0.35 * dt); m.stepOffset *= Math.max(0, 1 - 14 * dt); if (Math.abs(m.stepOffset) < 0.05) m.stepOffset = 0;

  // crouch: repeated tapping gets slower
  const duck = !!(b & BTN.DUCK); if (duck && !m.duckHeld) m.tire = Math.min(0.75, m.tire + 0.16); m.duckHeld = duck;
  if (duck) { if (p.duck < 1) { p.duck = Math.min(1, p.duck + MOVE.duckRate * (1 - m.tire) * dt); if (p.duck >= 1 && !p.onGround) { X[1] += MOVE.airLift; m.stepOffset -= MOVE.airLift; } } } else if (p.duck > 0) stand(p, m, dt);
  const H = hullHeight(p);

  if (bodies) part(dt, H, p.yaw);

  // wish direction and speed
  const s = Math.sin(p.yaw), c = Math.cos(p.yaw), fw = (b & BTN.FWD ? 1 : 0) - (b & BTN.BACK ? 1 : 0), rt = (b & BTN.RIGHT ? 1 : 0) - (b & BTN.LEFT ? 1 : 0), l = fw && rt ? Math.SQRT1_2 : 1;
  const wx = (-s * fw + c * rt) * l, wz = (-c * fw - s * rt) * l, tired = 1 - m.stamina / 100, top = maxSpeed * (p.tagMul == null ? 1 : Math.min(1, Math.max(0, p.tagMul))) * tired * tired;
  const wish = fw || rt ? top * (p.duck > 0 ? 1 + (MOVE.duck - 1) * p.duck : b & BTN.WALK ? MOVE.walk : 1) : 0;

  const jump = !!(b & BTN.JUMP);
  if (jump && !m.jumpHeld && p.onGround) {
    p.onGround = false; V[1] = MOVE.jump * tired; m.stamina = Math.min(MOVE.staminaMax, m.stamina + MOVE.jumpCost * MOVE.jump);
    const v = Math.sqrt(V[0] * V[0] + V[2] * V[2]), cap = maxSpeed * MOVE.hop; if (v > cap) { V[0] *= cap / v; V[2] *= cap / v; }
    if (events) events.push({ t: 'jump', id: p.id });
  }
  m.jumpHeld = jump;

  const grounded = p.onGround, y0 = X[1], x0 = X[0], z0 = X[2]; let floor = null, fall = 0;
  if (grounded) {
    const v = Math.sqrt(V[0] * V[0] + V[2] * V[2]); if (v > 0) { const k = v < 0.1 ? 0 : Math.max(0, v - Math.max(v, MOVE.stopSpeed) * MOVE.friction * dt) / v; V[0] *= k; V[2] *= k; } V[1] = 0;
    const add = wish - (V[0] * wx + V[2] * wz); if (wish > 0 && add > 0) { const a = Math.min(add, MOVE.accel * top * dt); V[0] += a * wx; V[2] += a * wz; }
    if (V[0] || V[2]) walk(dt, H);
    floor = settle(MOVE.step + 2 * w.GAP, H);
  } else {
    const add = Math.min(MOVE.airCap, wish) - (V[0] * wx + V[2] * wz); if (wish > 0 && add > 0) { const a = Math.min(add, MOVE.airAccel * wish * dt); V[0] += a * wx; V[2] += a * wz; }
    V[1] -= MOVE.gravity * dt / 2; fall = -V[1]; const touched = slide(dt, H, false), vx = V[0], vz = V[2];
    if (touched || V[1] <= 0) { floor = settle(2, H); V[0] = vx; V[2] = vz; }
    if (!floor) V[1] -= MOVE.gravity * dt / 2;
  }
  if (stuck && !w.fits(X, H2, H)) { w.unstick(X, H2, H); }
  p.onGround = !!floor;
  if (floor) {
    V[1] = 0; const dx = X[0] - x0, dz = X[2] - z0;
    if (grounded) { const jolt = X[1] - y0 + (floor.nx * dx + floor.nz * dz) / floor.ny; if (Math.abs(jolt) > 0.5) m.stepOffset = Math.max(-27, Math.min(27, m.stepOffset - jolt)); } // height change that the slope does not explain
    else { m.stamina = Math.min(MOVE.staminaMax, m.stamina + MOVE.landCost * Math.max(0, fall)); m.dist = MOVE.stride / 2; if (events && fall > 90) events.push({ t: 'land', id: p.id, speed: Math.round(fall) }); }
    // footsteps
    const v = Math.sqrt(V[0] * V[0] + V[2] * V[2]);
    if (v > MOVE.quiet && p.duck < 0.5) { m.dist += Math.sqrt(dx * dx + dz * dz); if (m.dist >= MOVE.stride) { m.dist -= MOVE.stride; if (events) events.push({ t: 'step', id: p.id, pos: [f32(X[0]), f32(X[1]), f32(X[2])], mat: floor.mat, loud: true }); } } else m.dist = Math.min(m.dist, MOVE.stride / 2);
  }
  for (let i = 0; i < 3; i++) { p.pos[i] = f32(X[i]); p.vel[i] = f32(Math.max(-MOVE.maxSpeed, Math.min(MOVE.maxSpeed, V[i]))); }
  if (m.stepOffset > 0) { // coming down stairs the smoothed eye hangs above the head: never let it rise into a ceiling or lintel
    const up = w.ray([p.pos[0], p.pos[1] + eyeHeight(p), p.pos[2]], UP, m.stepOffset + 3); if (up) m.stepOffset = Math.max(0, Math.min(m.stepOffset, up.dist - 3));
  }
  m.stamina = f32(m.stamina); m.tire = f32(m.tire); m.dist = f32(m.dist); m.stepOffset = f32(m.stepOffset); p.duck = f32(p.duck);
  return p;
}
