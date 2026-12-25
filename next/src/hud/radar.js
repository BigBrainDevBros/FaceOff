// Radar: the map from above, the player, his team, the zone and what the team knows about the enemy. Owner: ui.
//
// The picture is computed once from map.brushes. An enemy is drawn only where a 'spot' event of the match put him (src/sim/spot.js: somebody
// of the team sees him); between two events the dot glides to the last reported place and never uses a newer, unreported one.
import { clamp } from '../shared.js';

export const RADAR = { size: 156, range: 950, cell: 6, seen: 1.5, heardFade: 3, hear: 3000 };

// Solid span [low, high] of a brush above the point (x, z), or null
export function spanAt(b, x, z) {
  if (x < b.min[0] || x > b.max[0] || z < b.min[2] || z > b.max[2]) return null;
  if (b.type === 'ramp') { const a = b.dir[1] === 'x' ? 0 : 2, v = a ? z : x, k = (v - b.min[a]) / (b.max[a] - b.min[a]); return [b.min[1], b.min[1] + (b.max[1] - b.min[1]) * (b.dir[0] === '+' ? k : 1 - k)]; }
  if (b.type !== 'convex' || !b.planes) return [b.min[1], b.max[1]];
  let lo = -1e9, hi = 1e9;
  for (const [nx, ny, nz, d] of b.planes) { const r = d - nx * x - nz * z; if (Math.abs(ny) < 1e-6) { if (r < 0) return null; } else if (ny > 0) hi = Math.min(hi, r / ny); else lo = Math.max(lo, r / ny); }
  return hi > lo ? [lo, hi] : null;
}
// Height of the ground a player can stand on for every cell (NaN = wall, building or unreachable): { w, h, x0, z0, cell, y }
export function rasterMap(map, cell = RADAR.cell) {
  const { min, max } = map.bounds, w = Math.ceil((max[0] - min[0]) / cell), h = Math.ceil((max[2] - min[2]) / cell), y = new Float32Array(w * h).fill(NaN), spans = new Array(w * h);
  const nodes = (map.nav && map.nav.nodes) || [], starts = nodes.concat((map.spawns || []).flat().map((s) => s.pos)), top = Math.max(0, ...starts.map((n) => n[1])) + 72; // what a jump can still reach
  for (const src of map.brushes) {
    if (src.clip || src.nohull) continue; let b = src;
    if (!b.min && b.verts) b = { ...b, min: [0, 1, 2].map((k) => Math.min(...b.verts.map((v) => v[k]))), max: [0, 1, 2].map((k) => Math.max(...b.verts.map((v) => v[k]))) };
    const i1 = Math.min(w - 1, Math.floor((b.max[0] - min[0]) / cell)), j1 = Math.min(h - 1, Math.floor((b.max[2] - min[2]) / cell));
    for (let j = Math.max(0, Math.floor((b.min[2] - min[2]) / cell)); j <= j1; j++) for (let i = Math.max(0, Math.floor((b.min[0] - min[0]) / cell)); i <= i1; i++) {
      const s = spanAt(b, min[0] + (i + 0.5) * cell, min[2] + (j + 0.5) * cell); if (s) (spans[j * w + i] ||= []).push(s);
    }
  }
  for (let c = 0; c < spans.length; c++) { // highest surface within reach that has room for a crouched player above it: ignores roofs
    const S = spans[c]; if (!S) continue;
    for (const [, t] of S) if (t <= top && !(t <= y[c]) && !S.some(([lo, hi]) => hi > t + 0.5 && lo < t + 54)) y[c] = t;
  }
  const seen = new Uint8Array(w * h), stack = [];
  for (const n of starts) { const i = Math.floor((n[0] - min[0]) / cell), j = Math.floor((n[2] - min[2]) / cell), c = j * w + i; if (i >= 0 && j >= 0 && i < w && j < h && y[c] === y[c] && !seen[c]) { seen[c] = 1; stack.push(c); } }
  while (stack.length) { const c = stack.pop(), i = c % w; for (const n of [i ? c - 1 : -1, i < w - 1 ? c + 1 : -1, c - w, c + w]) if (n >= 0 && n < y.length && !seen[n] && y[n] === y[n]) { seen[n] = 1; stack.push(n); } }
  for (let c = 0; c < y.length; c++) if (!seen[c]) y[c] = NaN;
  return { w, h, x0: min[0], z0: min[2], cell, y };
}
function paintMap(R) {
  const { w, h, y } = R, c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'), I = g.createImageData(w, h), D = I.data;
  const at = (i, j) => (i < 0 || j < 0 || i >= w || j >= h ? NaN : y[j * w + i]);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const v = at(i, j), o = (j * w + i) * 4, n = [at(i - 1, j), at(i + 1, j), at(i, j - 1), at(i, j + 1)]; let r, a;
    if (v !== v) { if (!n.some((q) => q === q)) continue; r = 196; a = 200; } // wall next to open ground: light outline
    else { r = clamp(88 + v * 0.62, 66, 190); a = 215; if (n.some((q) => q < v - 20)) r += 34; else if (n.some((q) => q > v + 20)) r *= 0.62; } // edges of crates and platforms
    D[o] = r * 0.9; D[o + 1] = r * 0.96; D[o + 2] = Math.min(255, r * 1.12); D[o + 3] = a;
  }
  g.putImageData(I, 0, 0); return c;
}

// What the player knows: enemies somebody sees (seen) and places where shots were heard (heard). No DOM, tested on its own.
export function createIntel() {
  const seen = new Map(), heard = new Map(), clear = () => { seen.clear(); heard.clear(); };
  return {
    seen, heard, reset: clear,
    onEvent(e, ctx) {
      if (e.t === 'phase' && e.phase === 'freeze') clear();
      else if (e.t === 'death') { seen.delete(e.id); heard.delete(e.id); }
      else if (e.t === 'spot') {
        if (e.team !== ctx.me.team) return; const s = seen.get(e.id); heard.delete(e.id);
        if (s) { s.tx = e.pos[0]; s.tz = e.pos[2]; s.at = ctx.now; } else seen.set(e.id, { x: e.pos[0], z: e.pos[2], tx: e.pos[0], tz: e.pos[2], at: ctx.now });
      } else if (e.t === 'shot' && !e.silenced && e.id !== ctx.meId && ctx.me.alive && !seen.has(e.id)) {
        const q = ctx.sim.players.get(e.id), p = ctx.me.pos; if (q && q.team === ctx.me.team) return;
        if (Math.hypot(e.from[0] - p[0], e.from[1] - p[1], e.from[2] - p[2]) < RADAR.hear) heard.set(e.id, { x: e.from[0], z: e.from[2], at: ctx.now });
      }
    },
    update(dt, now) {
      const k = 1 - Math.exp(-dt * 10);
      for (const [id, s] of seen) if (now - s.at >= RADAR.seen) seen.delete(id); else { s.x += (s.tx - s.x) * k; s.z += (s.tz - s.z) * k; }
      for (const [id, m] of heard) if (now - m.at >= RADAR.heardFade) heard.delete(id);
    },
  };
}
const left = (at, now, life) => clamp(1.6 * (1 - (now - at) / life), 0, 1); // full at first, then a fade

const ARROW = [[0, -6.2], [4.6, 4.6], [0, 2.4], [-4.6, 4.6]];
export function createRadar(canvas) {
  const g = canvas.getContext('2d'), intel = createIntel(), css = getComputedStyle(document.documentElement), col = (n, d) => css.getPropertyValue(n).trim() || d, TEAM = [col('--fx-a', '#5aaaff'), col('--fx-b', '#ffb03a')], INK = '#070a12', CREAM = '#f2ebdc';
  let map = null, pic = null, R = null, px = 0, key = '', cone = null;
  return {
    onEvent: intel.onEvent, reset() { intel.reset(); key = ''; },
    resize(n) { if (n === px) return; px = n; canvas.width = canvas.height = n; key = ''; const s = n / RADAR.size; cone = g.createRadialGradient(0, 0, 0, 0, 0, 58 * s); cone.addColorStop(0, 'rgba(242,235,220,.36)'); cone.addColorStop(1, 'rgba(242,235,220,0)'); },
    /** marks = [{ id, pos, at, life }] set by the team; zone = state.zone */
    update(dt, ctx, aspect, rotate, marks = []) {
      if (ctx.sim.map !== map) { map = ctx.sim.map; R = map.bounds && map.brushes ? rasterMap(map) : null; pic = R && paintMap(R); key = ''; intel.reset(); }
      intel.update(dt, ctx.now); if (!px) return;
      const me = ctx.me, now = ctx.now, eye = me.alive || ctx.spectating, yaw = ctx.view.yaw, ox = eye ? ctx.view.pos[0] : me.pos[0], oz = eye ? ctx.view.pos[2] : me.pos[2], s = px / RADAR.size, k = px / 2 / RADAR.range, turn = rotate ? yaw : 0, c = Math.cos(turn), n = Math.sin(turn), half = px / 2;
      const own = (ctx.sim.grenades || []).filter((q) => q.by === ctx.meId && q.pos), mates = []; for (const r of ctx.remotes ? ctx.remotes.values() : []) if (r.team === me.team && r.alive && !r.hidden && r.id !== ctx.spectating) mates.push(r);
      const zone = ctx.sim.rules && ctx.sim.rules.state.zone, zd = zone && (map.zones || [])[zone.i];
      // drawn only when something moved by a quarter of a pixel
      const q4 = (v) => Math.round(v * k * 4); let id = `${q4(ox)},${q4(oz)},${Math.round(yaw * 300)},${turn ? 1 : 0},${me.team},${me.alive},${ctx.spectating || 0}`;
      for (const r of mates) id += `m${q4(r.pos[0])},${q4(r.pos[2])},${Math.round((r.yaw || 0) * 30)}`; for (const t of intel.seen.values()) id += `|${q4(t.x)},${q4(t.z)},${Math.round((now - t.at) * 10)}`; for (const m of intel.heard.values()) id += `?${m.at},${Math.round((now - m.at) * 15)}`;
      for (const m of marks) id += `!${m.id},${m.at}`; for (const q of own) id += `g${q.state}${q4(q.pos[0])},${q4(q.pos[2])}`; if (zone) id += `z${zone.i},${zone.open},${zone.owner},${zone.contested}`;
      if (id === key) return; key = id;
      const put = (x, z, rim = half - 7 * s) => { const dx = (x - ox) * k, dz = (z - oz) * k; let X = dx * c - dz * n, Y = dx * n + dz * c; const l = Math.hypot(X, Y); if (l > rim) { X *= rim / l; Y *= rim / l; } return [half + X, half + Y, l > rim]; };
      const arrow = (x, y, a, size, color) => { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); ARROW.forEach(([u, v], i) => (i ? g.lineTo(u * size * s, v * size * s) : g.moveTo(u * size * s, v * size * s))); g.closePath(); g.fillStyle = color; g.strokeStyle = INK; g.lineWidth = 2.2 * s; g.lineJoin = 'round'; g.stroke(); g.fill(); g.restore(); };
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, px, px); g.save(); g.beginPath(); g.arc(half, half, half - s, 0, 7); g.clip(); g.fillStyle = 'rgba(7,10,18,.72)'; g.fillRect(0, 0, px, px);
      const world = () => { g.translate(half, half); g.rotate(turn); g.scale(k, k); g.translate(-ox, -oz); }; // canvas x, y = world x, z
      if (pic) { g.save(); world(); g.translate(R.x0, R.z0); g.scale(R.cell, R.cell); g.drawImage(pic, 0, 0); g.restore(); }
      const zc = zone && (zone.contested ? '#fff' : zone.owner >= 0 ? TEAM[zone.owner] : CREAM);
      if (zd) { g.save(); world(); g.beginPath(); g.rect(zd.min[0], zd.min[2], zd.max[0] - zd.min[0], zd.max[2] - zd.min[2]); g.restore(); g.globalAlpha = zone.open ? 0.3 : 0.12; g.fillStyle = zc; g.fill(); g.globalAlpha = 0.95; g.strokeStyle = zc; g.lineWidth = 1.6 * s; if (!zone.open) g.setLineDash([3 * s, 3 * s]); g.stroke(); g.setLineDash([]); g.globalAlpha = 1; }
      for (const q of own) { const [x, y] = put(q.pos[0], q.pos[2]), area = q.state === 'smoke' ? 144 : q.state === 'fire' ? 110 : 0; g.fillStyle = q.state === 'fire' ? 'rgba(236,120,46,.6)' : area ? 'rgba(222,227,231,.62)' : '#fff'; g.beginPath(); g.arc(x, y, area ? area * k : 2.4 * s, 0, 7); g.fill(); }
      if (zd) { const [x, y, off] = put((zd.min[0] + zd.max[0]) / 2, (zd.min[2] + zd.max[2]) / 2); if (off) { g.strokeStyle = INK; g.lineWidth = 4 * s; g.beginPath(); g.arc(x, y, 4 * s, 0, 7); g.stroke(); g.strokeStyle = zc; g.lineWidth = 2 * s; g.stroke(); } }
      // the player: arrow with the horizontal field of view
      const wide = Math.atan(Math.tan(ctx.view.fov * Math.PI / 360) * 0.75 * aspect), a = rotate ? 0 : -yaw;
      if (eye) { g.save(); g.translate(half, half); g.rotate(a); g.fillStyle = cone; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 58 * s, -Math.PI / 2 - wide, -Math.PI / 2 + wide); g.fill(); g.restore(); }
      for (const r of mates) { const [x, y] = put(r.pos[0], r.pos[2]); arrow(x, y, turn - (r.yaw || 0), 0.9, TEAM[me.team === 1 ? 1 : 0]); }
      arrow(half, half, a, 1.05, me.alive ? '#fff' : 'rgba(255,255,255,.55)');
      for (const m of marks) { const [x, y] = put(m.pos[0], m.pos[2]); g.beginPath(); for (const [u, v] of [[0, -5], [5, 0], [0, 5], [-5, 0]]) g.lineTo(x + u * s, y + v * s); g.closePath(); g.fillStyle = '#ffd166'; g.strokeStyle = INK; g.lineWidth = 2 * s; g.stroke(); g.fill(); }
      g.font = `800 ${Math.round(14 * s)}px Inter,"Segoe UI",system-ui,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 3 * s;
      for (const m of intel.heard.values()) { const [x, y] = put(m.x, m.z); g.globalAlpha = left(m.at, now, RADAR.heardFade); g.strokeStyle = INK; g.strokeText('?', x, y); g.fillStyle = '#ff6450'; g.fillText('?', x, y); }
      for (const t of intel.seen.values()) { const [x, y] = put(t.x, t.z); g.globalAlpha = left(t.at, now, RADAR.seen); g.beginPath(); g.arc(x, y, 4.2 * s, 0, 7); g.strokeStyle = INK; g.lineWidth = 2.4 * s; g.stroke(); g.fillStyle = '#ff6450'; g.fill(); }
      g.globalAlpha = 1; g.restore(); g.strokeStyle = 'rgba(242,235,220,.3)'; g.lineWidth = 1.2 * s; g.beginPath(); g.arc(half, half, half - s, 0, 7); g.stroke();
    },
  };
}
