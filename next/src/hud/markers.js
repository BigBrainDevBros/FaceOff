// Signs that stand in the world but are drawn as DOM: the zone, places a mate marked, the mates themselves. Owner: ui.
//
// One small node per sign, moved by a transform. The zone stays on the edge of the picture when it is out of sight; the others are only
// drawn where they are. Nothing here says more than the player may know: mates are the only people with a sign.
import { icon } from '../ui/icons.js';
import { eyeHeight } from '../shared.js';
import { project, keepIn } from './model.js';

export const MARK_LIFE = 6; // seconds a mark stays
const NAME_NEAR = 0.16; // share of the picture height around the crosshair in which a mate shows his name

export const zoneIcon = (z) => (!z.open ? 'zoneclosed' : z.contested ? 'zonefight' : z.owner >= 0 ? 'zoneheld' : 'zone');

export function createMarkers(el) {
  const pool = new Map(); let turn = 0;
  function sign(id, kind, look, html) {
    let s = pool.get(id); if (!s) { const n = document.createElement('div'); el.appendChild(n); pool.set(id, s = { n, look: '', x: '', o: '' }); }
    if (s.look !== look) { s.look = look; s.n.className = `m-sign m-${kind} ${look.split('|')[0]}`; s.n.innerHTML = html(); }
    s.turn = turn; return s;
  }
  function place(s, x, y, scale, alpha) {
    const tr = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${scale.toFixed(3)})`, o = alpha.toFixed(2);
    if (s.x !== tr) { s.x = tr; s.n.style.transform = tr; } if (s.o !== o) { s.o = o; s.n.style.opacity = o; }
  }
  return {
    clear() { for (const s of pool.values()) s.n.remove(); pool.clear(); },
    update(ctx, W, H, scale, marks) {
      turn++; const { view, me, sim, now } = ctx, st = sim.rules.state, z = st.zone, zd = z && (sim.map.zones || [])[z.i], esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
      const show = st.phase === 'freeze' || st.phase === 'live', zoomed = me.alive && me.scope > 0;
      if (zd && show) {
        const at = [(zd.min[0] + zd.max[0]) / 2, zd.min[1] + 88, (zd.min[2] + zd.max[2]) / 2], q = project(view, W, H, at), k = keepIn(q, W * 0.4, H * 0.34), look = z.contested ? 'is-fight' : z.owner < 0 ? 'is-free' : z.owner ? 'is-b' : 'is-a';
        const inside = me.alive && me.pos[0] > zd.min[0] && me.pos[0] < zd.max[0] && me.pos[2] > zd.min[2] && me.pos[2] < zd.max[2], close = Math.hypot(k.x, k.y) < H * 0.09; // never on top of what is being aimed at
        const s = sign('zone', 'zone', `${look}${z.open ? '' : ' is-shut'}|${zoneIcon(z)}`, () => icon(zoneIcon(z))); place(s, W / 2 + k.x, H / 2 + k.y, scale, inside || zoomed ? 0 : close ? 0.25 : k.out ? 0.7 : 0.9);
      }
      if (st.phase !== 'end') for (const m of marks) {
        const q = project(view, W, H, m.pos); if (!q.front) continue; const k = keepIn(q, W * 0.44, H * 0.4), s = sign('mark' + m.id, 'mark', `|${m.at}`, () => icon('mark'));
        place(s, W / 2 + k.x, H / 2 + k.y, scale, Math.min(1, (MARK_LIFE - (now - m.at)) * 1.5) * (zoomed ? 0.5 : 1));
      }
      for (const r of ctx.remotes ? ctx.remotes.values() : []) {
        if (r.team !== me.team || !r.alive || r.hidden || r.id === ctx.spectating) continue;
        const q = project(view, W, H, [r.pos[0], r.pos[1] + eyeHeight(r) + 20, r.pos[2]]); if (!q.front || Math.abs(q.x) > W / 2 || Math.abs(q.y) > H / 2) continue;
        const named = Math.hypot(q.x, q.y) < H * NAME_NEAR, s = sign('mate' + r.id, 'mate', `${r.team ? 'is-b' : 'is-a'}${named ? ' is-named' : ''}|${r.name}`, () => `<b>${esc(r.name)}</b><i></i>`);
        place(s, W / 2 + q.x, H / 2 + q.y, scale * Math.max(0.7, Math.min(1, 700 / q.dist)), zoomed ? 0.4 : 0.95);
      }
      for (const [id, s] of pool) if (s.turn !== turn) { s.n.remove(); pool.delete(id); }
    },
  };
}
