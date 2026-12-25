// Weapon and grenade pictures for the HUD: renderIcon(id) of the models module when it exists, own silhouettes until then.
import { icon, hasIcon } from '../ui/icons.js';
import { WEAPONS, GRENADES } from '../sim/weapons.js';
import { tt } from '../i18n.js';
let renderIcon = null; const cache = new Map(), waiting = new Set();
export const onIcons = (f) => waiting.add(f);
const changed = () => waiting.forEach((f) => f());
import('../viewmodel/icons.js').then((m) => { if (m && m.renderIcon) { renderIcon = m.renderIcon; cache.clear(); changed(); } }).catch(() => {});
const NADES = ['he', 'flash', 'smoke', 'fire'];
export const isNade = (id) => NADES.includes(id) || !!(GRENADES && GRENADES[id]);
export function kindOfWeapon(id) {
  const w = WEAPONS[id] || {}, k = String(w.type || w.kind || w.class || w.cat || '').toLowerCase();
  if (id === 'knife' || w.slot === 3) return 'knife';
  if (/snip/.test(k) || /awp|ssg|scout/.test(id)) return 'sniper';
  if (/shot/.test(k) || /nova|xm|mag7/.test(id)) return 'shotgun';
  if (/smg/.test(k) || /mp\d|mac|ump|p90/.test(id)) return 'smg';
  return w.slot === 2 || /pistol/.test(k) ? 'pistol' : 'rifle';
}
const fallback = (id) => (isNade(id) && hasIcon(id) ? icon(id) : icon(kindOfWeapon(id)).replace('0 0 24 24', '0 6 24 12.5'));
const toHtml = (r) => {
  if (!r) return '';
  if (typeof r === 'string') return r.trim().startsWith('<') ? r : `<img alt="" src="${r}">`;
  if (r.toDataURL) return `<img alt="" src="${r.toDataURL()}">`;
  return toHtml(r.svg || r.url || r.src || r.canvas);
};
/** big = for a picture several hundred pixels wide */
export function weaponIcon(id, big = false) {
  const key = big ? `${id}+` : id; if (cache.has(key)) return cache.get(key);
  let h = '';
  if (renderIcon && !isNade(id)) try {
    const r = renderIcon(id, big ? { w: 768, h: 288 } : undefined);
    if (r && r.then) r.then((x) => { const v = toHtml(x); if (v) { cache.set(key, v); changed(); } }).catch(() => {}); else h = toHtml(r);
  } catch (e) { console.warn('weapon icon', id, e); }
  h = h || fallback(id); cache.set(key, h); return h;
}
export function weaponName(id) { const w = WEAPONS[id] || (GRENADES && GRENADES[id]); return w && w.name ? tt(w.name) : id || ''; }
