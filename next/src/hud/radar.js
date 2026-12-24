// Radar: the map from above, the player, his own grenades and what he knows about the enemy. Owner: ui+audio.
//
// The picture is computed once from map.brushes. An enemy is drawn only from positions confirmed by a sight test (on screen, no wall,
// no smoke, not blinded); between two tests the dot glides to the last confirmed place and never uses a newer, unconfirmed one.
import { clamp, eyeHeight } from '../shared.js';
import { smokeBlocks } from '../sim/grenades.js';

export const RADAR = { size: 156, range: 950, cell: 6, testEvery: 1 / 8, seenFade: 4, heardFade: 3, hear: 3000 };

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
    if (v !== v) { if (!n.some((q) => q === q)) continue; r = 214; a = 235; } // wall next to open ground: light outline
    else { r = clamp(88 + v * 0.62, 66, 190); a = 215; if (n.some((q) => q < v - 20)) r += 34; else if (n.some((q) => q > v + 20)) r *= 0.62; } // edges of crates and platforms
    D[o] = r; D[o + 1] = r * 1.01; D[o + 2] = r * 1.03; D[o + 3] = a;
  }
  g.putImageData(I, 0, 0); return c;
}

// Is any part of `foe` on the player's screen right now? view = { pos, yaw, pitch, fov (horizontal 4:3) }
export function seesNow(sim, me, view, foe, aspect = 16 / 9) {
  if (!me.alive || (me.blind || 0) > 0.35 || !foe || !foe.alive || foe.hidden) return false;
  const tv = Math.tan(view.fov * Math.PI / 360) * 0.75, th = tv * aspect, sy = Math.sin(view.yaw), cy = Math.cos(view.yaw), sp = Math.sin(view.pitch), cp = Math.cos(view.pitch), e = view.pos, eh = eyeHeight(foe);
  for (const up of [eh, eh * 0.65, 12]) {
    const p = [foe.pos[0], foe.pos[1] + up, foe.pos[2]], dx = p[0] - e[0], dy = p[1] - e[1], dz = p[2] - e[2], flat = -sy * dx - cy * dz, fwd = flat * cp + dy * sp;
    if (fwd <= 1 || Math.abs(cy * dx - sy * dz) > fwd * th || Math.abs(dy * cp - flat * sp) > fwd * tv) continue;
    if (sim.world.visible(e, p) && !smokeBlocks(sim, e, p)) return true;
  }
  return false;
}

// What the player knows: tracked enemies and fading marks. No DOM, tested on its own.
export function createIntel() {
  let tracks = new Map(), marks = new Map(), next = 0;
  return {
    tracks: () => tracks, marks: () => marks, reset() { tracks.clear(); marks.clear(); },
    onEvent(e, ctx) {
      if (e.t === 'phase' && e.phase === 'freeze') { tracks.clear(); marks.clear(); }
      else if (e.t === 'death') { tracks.delete(e.id); marks.delete(e.id); if (e.id === ctx.meId) tracks.clear(); }
      else if (e.t === 'shot' && !e.silenced && e.id !== ctx.meId && ctx.me.alive && !tracks.has(e.id)) {
        const q = ctx.sim.players.get(e.id), p = ctx.me.pos; if (q && q.team === ctx.me.team) return;
        if (Math.hypot(e.from[0] - p[0], e.from[1] - p[1], e.from[2] - p[2]) < RADAR.hear) marks.set(e.id, { x: e.from[0], z: e.from[2], from: ctx.now, life: RADAR.heardFade });
      }
    },
    update(dt, ctx, aspect) {
      if (ctx.now >= next || next - ctx.now > 1) {
        next = ctx.now + RADAR.testEvery;
        for (const [id, r] of ctx.remotes || []) {
          if (r.team === ctx.me.team) continue; const t = tracks.get(id);
          if (seesNow(ctx.sim, ctx.me, ctx.view, r, aspect)) { if (t) { t.tx = r.pos[0]; t.tz = r.pos[2]; } else tracks.set(id, { x: r.pos[0], z: r.pos[2], tx: r.pos[0], tz: r.pos[2] }); marks.delete(id); }
          else if (t) { tracks.delete(id); if (r.alive) marks.set(id, { x: t.tx, z: t.tz, from: ctx.now, life: RADAR.seenFade }); }
        }
        for (const id of tracks.keys()) if (!ctx.remotes || !ctx.remotes.has(id)) tracks.delete(id);
      }
      const k = 1 - Math.exp(-dt * 16); for (const t of tracks.values()) { t.x += (t.tx - t.x) * k; t.z += (t.tz - t.z) * k; }
      for (const [id, m] of marks) if (ctx.now - m.from >= m.life) marks.delete(id);
    },
  };
}

export function createRadar(canvas) {
  const g = canvas.getContext('2d'), intel = createIntel(), css = getComputedStyle(document.documentElement), col = (n, d) => css.getPropertyValue(n).trim() || d, A = col('--fx-a', '#7fa8d6'), B = col('--fx-b', '#d9a441');
  let map = null, pic = null, R = null, px = 0, key = '', cone = null;
  return {
    onEvent: intel.onEvent, reset() { intel.reset(); key = ''; },
    resize(n) { if (n === px) return; px = n; canvas.width = canvas.height = n; key = ''; const s = n / RADAR.size; cone = g.createRadialGradient(0, 0, 0, 0, 0, 58 * s); cone.addColorStop(0, 'rgba(255,255,255,.34)'); cone.addColorStop(1, 'rgba(255,255,255,0)'); },
    update(dt, ctx, aspect, rotate) {
      if (ctx.sim.map !== map) { map = ctx.sim.map; R = map.bounds && map.brushes ? rasterMap(map) : null; pic = R && paintMap(R); key = ''; intel.reset(); }
      intel.update(dt, ctx, aspect); if (!px) return;
      const me = ctx.me, yaw = ctx.view.yaw, ox = me.alive ? ctx.view.pos[0] : me.pos[0], oz = me.alive ? ctx.view.pos[2] : me.pos[2], s = px / RADAR.size, k = px / 2 / RADAR.range, turn = rotate ? yaw : 0, c = Math.cos(turn), n = Math.sin(turn), half = px / 2, rim = half - 7 * s;
      const own = (ctx.sim.grenades || []).filter((q) => q.by === ctx.meId && q.pos);
      let id = `${Math.round(ox * k * 4)},${Math.round(oz * k * 4)},${Math.round(yaw * 300)},${turn ? 1 : 0},${me.team},${me.alive}`;
      for (const t of intel.tracks().values()) id += `|${Math.round(t.x * k * 4)},${Math.round(t.z * k * 4)}`; for (const m of intel.marks().values()) id += `?${m.from},${Math.round((ctx.now - m.from) * 15)}`; for (const q of own) id += `g${q.state}${Math.round(q.pos[0] * k * 2)},${Math.round(q.pos[2] * k * 2)}`;
      if (id === key) return; key = id;
      const put = (x, z) => { const dx = (x - ox) * k, dz = (z - oz) * k; let X = dx * c - dz * n, Y = dx * n + dz * c; const l = Math.hypot(X, Y); if (l > rim) { X *= rim / l; Y *= rim / l; } return [half + X, half + Y]; };
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.clearRect(0, 0, px, px); g.save(); g.beginPath(); g.arc(half, half, half - s, 0, 7); g.clip(); g.fillStyle = 'rgba(12,15,18,.74)'; g.fillRect(0, 0, px, px);
      if (pic) { g.translate(half, half); g.rotate(turn); g.scale(k * R.cell, k * R.cell); g.drawImage(pic, (R.x0 - ox) / R.cell, (R.z0 - oz) / R.cell); g.setTransform(1, 0, 0, 1, 0, 0); }
      for (const q of own) { const [x, y] = put(q.pos[0], q.pos[2]), area = q.state === 'smoke' ? 144 : q.state === 'fire' ? 110 : 0; g.fillStyle = q.state === 'fire' ? 'rgba(236,120,46,.6)' : area ? 'rgba(222,227,231,.62)' : '#fff'; g.beginPath(); g.arc(x, y, area ? area * k : 2.4 * s, 0, 7); g.fill(); }
      // the player: arrow with the horizontal field of view
      const a = rotate ? 0 : -yaw, wide = Math.atan(Math.tan(ctx.view.fov * Math.PI / 360) * 0.75 * aspect); g.translate(half, half); g.rotate(a);
      if (me.alive) { g.fillStyle = cone; g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 58 * s, -Math.PI / 2 - wide, -Math.PI / 2 + wide); g.fill(); }
      g.globalAlpha = me.alive ? 1 : 0.5; g.fillStyle = me.team === 1 ? B : A; g.strokeStyle = '#fff'; g.lineWidth = 1.1 * s; g.lineJoin = 'round'; g.beginPath(); g.moveTo(0, -6.2 * s); g.lineTo(4.6 * s, 4.6 * s); g.lineTo(0, 2.4 * s); g.lineTo(-4.6 * s, 4.6 * s); g.closePath(); g.fill(); g.stroke(); g.setTransform(1, 0, 0, 1, 0, 0);
      g.font = `700 ${Math.round(13 * s)}px Inter,"Segoe UI",system-ui,sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 2.6 * s;
      for (const m of intel.marks().values()) { const [x, y] = put(m.x, m.z); g.globalAlpha = clamp(1.4 * (1 - (ctx.now - m.from) / m.life), 0, 1); g.strokeStyle = 'rgba(20,8,6,.85)'; g.strokeText('?', x, y); g.fillStyle = '#ff8371'; g.fillText('?', x, y); }
      g.globalAlpha = 1; for (const t of intel.tracks().values()) { const [x, y] = put(t.x, t.z); g.beginPath(); g.arc(x, y, 4 * s, 0, 7); g.fillStyle = '#ee4b38'; g.fill(); g.strokeStyle = 'rgba(20,8,6,.8)'; g.lineWidth = 1.2 * s; g.stroke(); }
      g.restore(); g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = s; g.beginPath(); g.arc(half, half, half - s, 0, 7); g.stroke();
    },
  };
}
