// HUD logic without DOM: unit-tested in test/hud.test.mjs. Owner: ui+audio.
import { clamp } from '../shared.js';

export function fmtTime(s) { const n = Math.max(0, Math.ceil(s - 1e-6)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; }

// one Chinese character, or up to two letters
export function initials(name) {
  const s = String(name || '?').trim(), first = [...s][0] || '?';
  if (/[^\x00-\u02ff]/.test(first)) return first;
  const w = s.split(/[\s_\-.]+/).filter(Boolean);
  return ((w[0] || '?')[0] + (w[1] ? w[1][0] : (w[0] || '')[1] || '')).toUpperCase();
}

// HUD scale: 1 at 1280x720, grows a little slower than the window so 1080p gets more room, never tiny.
// The last term keeps at least 1180x660 layout units, the smallest area in which nothing touches.
export const hudScale = (w, h, user = 1) => Math.min(clamp(Math.pow(Math.min(w / 1280, h / 720), 0.75), 0.8, 3) * clamp(user || 1, 0.7, 1.4), Math.max(0.6, Math.min(w / 1180, h / 660)));

export const CROSSHAIR = { style: 'static', size: 3, gap: 0, thick: 1, dot: false, color: '#4dff7c', alpha: 1, outline: true, outlineThick: 1, t: false, follow: true };

// Rectangles [x, y, w, h] in device pixels around (0, 0); `h` = drawing height in device pixels.
// Lengths use the customary unit of 1/480 of the screen height, the gap one of 1/1080 with 4 as the zero point.
export function crosshairRects(cfg, h, extraGap = 0) {
  const c = { ...CROSSHAIR, ...cfg }, k = h / 480, len = Math.max(0, Math.round(c.size * k)), th = Math.max(1, Math.round(c.thick * k * 0.9));
  let gap = Math.max(0, Math.round((c.gap + 4) * h / 1080));
  if (c.style === 'dynamic') gap = Math.max(gap, Math.round(extraGap));
  if (c.style === 'cross') gap = 0;
  const o = -Math.floor(th / 2), out = [];
  if (c.style !== 'dot' && len > 0) {
    out.push([o - gap - len, o, len, th], [o + th + gap, o, len, th], [o, o + th + gap, th, len]);
    if (!(c.t || c.style === 't' || c.style === 'T')) out.push([o, o - gap - len, th, len]);
  }
  if (c.dot || c.style === 'dot' || c.style === 'cross') out.push([o, o, th, th]);
  return out;
}

// degrees off the view axis -> pixels on a screen h pixels tall; fov = horizontal 4:3 field of view in degrees
export const pxPerTan = (h, fov) => h / 2 / (Math.tan(fov * Math.PI / 360) * 0.75);
export const spreadPx = (deg, h, fov) => Math.tan(Math.min(deg, 40) * Math.PI / 180) * pxPerTan(h, fov);

// screen angle (radians, 0 = in front/up, clockwise) of a hit whose bullet flew along `dir`
export function hitAngle(dir, yaw) {
  const x = -dir[0], z = -dir[2], fwd = -Math.sin(yaw) * x - Math.cos(yaw) * z, right = Math.cos(yaw) * x - Math.sin(yaw) * z;
  return Math.atan2(right, fwd);
}

// white-out over time: full for the first part, then a soft fade. e = seconds since the flash
export function flashAlpha(e, dur, amount = 1) {
  if (e < 0 || e >= dur || dur <= 0) return 0;
  const hold = 0.42 * clamp(amount, 0, 1), k = e / dur, a = Math.min(1, 0.35 + 0.75 * amount);
  return k <= hold ? a : a * Math.pow(1 - (k - hold) / (1 - hold), 1.7);
}

// damage given and taken this round, limited to the health that was really left
export function createLedger() {
  let hp = new Map(), rows = new Map();
  const row = (id) => { let r = rows.get(id); if (!r) rows.set(id, r = { given: 0, givenHits: 0, taken: 0, takenHits: 0 }); return r; };
  return {
    reset() { hp = new Map(); rows = new Map(); },
    hurt(e, meId) {
      const before = hp.has(e.id) ? hp.get(e.id) : 100, d = Math.max(0, Math.min(e.dmg, before)); hp.set(e.id, Math.max(0, e.hp));
      if (e.by === meId && e.id !== meId) { const r = row(e.id); r.given += d; r.givenHits++; }
      if (e.id === meId && e.by !== meId) { const r = row(e.by); r.taken += d; r.takenHits++; }
      return d;
    },
    heal(id, v) { hp.set(id, v); }, rows: () => rows,
    total() { const s = { given: 0, givenHits: 0, taken: 0, takenHits: 0 }; for (const r of rows.values()) for (const k in s) s[k] += r[k]; return s; },
  };
}

export const REASON = {
  elim: ['对手被击倒', 'Opponent eliminated', 'elim'], time: ['时间到，剩余血量更多的一方获胜', 'Time ran out, more health left wins', 'time'],
  bomb: ['目标已摧毁', 'Target destroyed', 'elim'], defuse: ['目标已保住', 'Target secured', 'check'],
};

export function calloutAt(map, pos) {
  let best = null, size = Infinity;
  for (const c of map.callouts || []) {
    if (pos[0] < c.min[0] || pos[0] > c.max[0] || pos[2] < c.min[2] || pos[2] > c.max[2] || pos[1] < c.min[1] - 8 || pos[1] > c.max[1] + 8) continue;
    const s = (c.max[0] - c.min[0]) * (c.max[2] - c.min[2]); if (s < size) { size = s; best = c; } // the smallest region wins
  }
  return best;
}
export const hsPct = (s) => (s.kills ? Math.round(100 * s.headshots / s.kills) : 0);
