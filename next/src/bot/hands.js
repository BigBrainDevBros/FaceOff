// Small questions about what a bot carries and how to throw it.
import { clamp } from '../shared.js';
import { dist2d } from './nav.js';

export const SNIPER = /^(awp|ssg08|scout|scar20|g3sg1)$/;
export const SHOTGUN = /^nova$/, SHOT_RANGE = 520; // farther away a shotgun only makes noise: get closer first
export const gun = (p, s) => (s === 1 || s === 2 || s === 3 ? p.weapons[s] : null);
export const hasAmmo = (w) => !!w && (w.mag > 0 || w.reserve > 0);
export const nadeList = (p) => (Array.isArray(p.weapons[4]) ? p.weapons[4] : []);
/** Which slot to hold: the main gun, the pistol when the main gun is dry or the enemy is close, else the knife. */
export function preferred(p, lv, fighting, d) {
  const a = p.weapons[1], b = p.weapons[2];
  if (hasAmmo(a)) {
    if (fighting && a.mag === 0 && b && b.mag > 0 && d < 900) return 2;
    if (fighting && lv >= 2 && SNIPER.test(a.id) && d < 220 && b && b.mag > 0) return 2;
    if (fighting && lv >= 1 && SHOTGUN.test(a.id) && d > 800 && b && b.mag > 0) return 2;
    return 1;
  }
  if (hasAmmo(b)) return 2;
  return 3;
}

/** Pitch that throws a grenade from `eye` so that it lands on `target`. */
export function lob(eye, target) {
  const dx = dist2d(eye, target), dy = target[1] - eye[1], v = 680, g = 320;
  const root = v ** 4 - g * (g * dx * dx + 2 * dy * v * v);
  const theta = clamp(root > 0 && dx > 1 ? Math.atan((v * v - Math.sqrt(root)) / (g * dx)) : 0.75, -0.3, 0.8);
  return (theta - 0.175) / 0.89; // the throw itself adds up to ten degrees of lift
}
