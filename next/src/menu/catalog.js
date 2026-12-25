// What can be bought, how it is grouped and drawn. Used by the buy menu and the arsenal tab.
import { WEAPONS, GRENADES, statsFor } from '../sim/weapons.js';
import { allowedFor, sideOf, GRENADE_IDS } from '../sim/economy.js';
import { t, tt, icon, ico, esc, num } from './dom.js';
import { weaponIcon as gunPicture, onIcons } from '../hud/weaponicon.js';

const GROUPS = [
  { id: 'pistol', icon: 'pistol', zh: '手枪', en: 'Pistols' }, { id: 'smg', icon: 'smg', zh: '冲锋枪', en: 'SMGs' }, { id: 'shotgun', icon: 'shotgun', zh: '霰弹枪', en: 'Shotguns' }, { id: 'rifle', icon: 'rifle', zh: '步枪', en: 'Rifles' },
  { id: 'heavy', icon: 'rifle', zh: '机枪', en: 'Machine guns' }, { id: 'sniper', icon: 'sniper', zh: '狙击枪', en: 'Snipers' }, { id: 'grenade', icon: 'he', zh: '投掷物', en: 'Grenades' }, { id: 'gear', icon: 'armor', zh: '护甲', en: 'Armor' },
];
const KNOWN = { deagle: 'pistol', glock: 'pistol', usp: 'pistol', p250: 'pistol', ak47: 'rifle', m4a4: 'rifle', m4a1s: 'rifle', awp: 'sniper', ssg08: 'sniper', mp9: 'smg', mac10: 'smg' };
const ALIAS = { pistols: 'pistol', rifles: 'rifle', snipers: 'sniper', smgs: 'smg', shotguns: 'shotgun', lmg: 'heavy', machinegun: 'heavy' };
const NADE_NAME = { he: ['高爆手雷', 'HE grenade'], flash: ['闪光弹', 'Flashbang'], smoke: ['烟雾弹', 'Smoke grenade'], fire: ['燃烧瓶', 'Molotov'] };

export function categoryOf(id) {
  if (GRENADE_IDS.includes(id)) return 'grenade';
  if (id === 'armor' || id === 'helmet') return 'gear';
  const d = WEAPONS[id]; if (!d) return null;
  const c = String(d.cat || d.category || d.class || d.type || '').toLowerCase(), k = ALIAS[c] || c;
  if (GROUPS.some((x) => x.id === k)) return k;
  return KNOWN[id] || (d.slot === 2 ? 'pistol' : d.slot === 1 ? 'rifle' : null);
}
export function nameOf(id, team) {
  if (id === 'armor') return t('防弹衣', 'Vest');
  if (id === 'helmet') return t('防弹衣 + 头盔', 'Vest + helmet');
  if (NADE_NAME[id]) {
    if (id === 'fire' && team === 0) return t('燃烧弹', 'Incendiary');
    const g = GRENADES && GRENADES[id];
    return g && g.name ? tt(g.name) : t(...NADE_NAME[id]);
  }
  const d = WEAPONS[id]; return d && d.name ? tt(d.name) : id;
}
// Item ids by category, restricted to one side when a team is given.
export function itemsOf(category, team) {
  if (category === 'gear') return ['armor', 'helmet'];
  if (category === 'grenade') return GRENADE_IDS.filter((id) => team == null || allowedFor((GRENADES && GRENADES[id]) || {}, team));
  return Object.keys(WEAPONS).filter((id) => { const d = WEAPONS[id]; return (d.slot === 1 || d.slot === 2) && categoryOf(id) === category && (team == null || allowedFor(d, team)); })
    .sort((a, b) => (WEAPONS[a].price || 0) - (WEAPONS[b].price || 0));
}
export const sideChip = (id) => {
  const s = sideOf(WEAPONS[id]);
  return s === null ? '' : `<span class="fx-chip ${s ? 'is-b' : 'is-a'}">${esc(s ? t('乙方', 'Team B') : t('甲方', 'Team A'))}</span>`;
};

// The HUD's helper draws the model icon when there is one and a line silhouette until then.
export const weaponIcon = (id, big) => `<span class="fxm-gun">${id === 'armor' || id === 'helmet' ? icon(id) : gunPicture(id, big)}</span>`;
export { onIcons };

/** The groups that have something in them. */
export const CATEGORIES = GROUPS.filter((c) => itemsOf(c.id).length);

// what sets a weapon apart, as bars: name, icon, value that fills the bar
const BARS = [['damage', 'headshot', ['伤害', 'Damage'], 120], ['rpm', 'signal', ['射速', 'Fire rate'], 900], ['mag', 'plus', ['弹匣', 'Magazine'], 40], ['speed', 'play', ['移动', 'Movement'], 260]];
export function statBars(id, profile) {
  let s = null; try { s = WEAPONS[id] ? statsFor(id, profile) : null; } catch {}
  return s ? BARS.filter(([k]) => s[k] > 0).map(([k, i, l, max]) => `<div class="fxm-bar" title="${esc(t(...l))}">${ico(i)}<span class="fx-over">${esc(t(...l))}</span><div class="fx-bar"><i style="--v:${Math.min(1, s[k] / max).toFixed(3)}"></i></div><b class="fx-num">${num(s[k])}</b></div>`).join('') : '';
}
export const aboutItem = (id) => ({ armor: t('减少身体受到的伤害', 'Less damage to the body'), helmet: t('连头一起保护', 'Protects the head as well'), he: t('爆炸伤人', 'Explodes'), flash: t('照到眼睛就看不见', 'Blinds whoever looks at it'), smoke: t('挡住视线', 'Blocks sight'), fire: t('封住一块地', 'Burns an area') }[id] || '');
