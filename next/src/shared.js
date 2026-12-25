// Constants used by the simulation and the client. Owned by the lead.
export const TICK = 1 / 64;
export const U = 0.0254; // metres per unit
export const BTN = { FWD: 1, BACK: 2, LEFT: 4, RIGHT: 8, JUMP: 16, DUCK: 32, WALK: 64, FIRE: 128, ALT: 256, RELOAD: 512, USE: 1024, INSPECT: 2048 };
export const HULL = { half: 16, stand: 72, duck: 54, eyeStand: 64, eyeDuck: 46 };
// pen = how easily bullets pass (1 = like thin wood, 0 = never); step = footstep set; decal = impact look
export const MATERIALS = {
  concrete: { pen: 0.5, step: 'concrete', decal: 'stone' }, plaster: { pen: 0.6, step: 'concrete', decal: 'stone' },
  brick: { pen: 0.45, step: 'concrete', decal: 'stone' }, tile: { pen: 0.55, step: 'tile', decal: 'stone' },
  wood: { pen: 1, step: 'wood', decal: 'wood' }, metal: { pen: 0.35, step: 'metal', decal: 'metal' },
  grate: { pen: 2, step: 'metal', decal: 'metal' }, dirt: { pen: 0.3, step: 'dirt', decal: 'dirt' },
  sand: { pen: 0.25, step: 'sand', decal: 'dirt' }, glass: { pen: 3, step: 'tile', decal: 'glass' },
};
export const eyeHeight = (p) => HULL.eyeStand + (HULL.eyeDuck - HULL.eyeStand) * (p.duck || 0);
export const hullHeight = (p) => HULL.stand + (HULL.duck - HULL.stand) * (p.duck >= 1 ? 1 : 0);
export function dirFrom(yaw, pitch, out = [0, 0, 0]) { const c = Math.cos(pitch); out[0] = -Math.sin(yaw) * c; out[1] = Math.sin(pitch); out[2] = -Math.cos(yaw) * c; return out; }
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, k) => a + (b - a) * k;
export const lerpAngle = (a, b, k) => { let d = (b - a) % (2 * Math.PI); if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return a + d * k; };
