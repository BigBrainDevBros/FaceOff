// The Loadout tab: everything that can be bought, with the numbers of the selected gunplay profile.
import { WEAPONS, GRENADES, statsFor } from '../sim/weapons.js';
import { priceOf, killReward, sideOf } from '../sim/economy.js';
import { t, esc, cls, num } from './dom.js';
import { CATEGORIES, itemsOf, nameOf, weaponIcon, sideChip } from './catalog.js';

const bare = { team: 0, armor: 0, helmet: false };
const BARS = [['damage', ['伤害', 'Damage'], 120], ['rpm', ['射速（发/分）', 'Fire rate'], 900], ['mag', ['弹匣', 'Magazine'], 30], ['speed', ['持械移速', 'Move speed'], 260]];

export function arsenalHtml(app, state) {
  const cat = state.category, items = itemsOf(cat);
  const sel = items.includes(state.item) ? state.item : items[0];
  const price = (id) => (id === 'helmet' ? 1000 : priceOf({ ...bare, team: id === 'fire' ? sideOf(GRENADES?.fire) ?? 1 : 0 }, id));
  const cards = items.map((id) => `<button type="button" class="${cls('fx-card', id === sel && 'is-on')}" data-act="gun" data-id="${id}" data-f="gun-${id}" aria-pressed="${id === sel}">${weaponIcon(id)}<div class="fx-row fx-between"><span>${esc(nameOf(id))}</span><span class="fx-num fx-accent-t">$${price(id)}</span></div>${sideChip(id)}</button>`).join('');
  let detail = '';
  if (sel) {
    let s = null; try { s = WEAPONS[sel] ? statsFor(sel, app.settings.get('profile')) : null; } catch {}
    const bars = s ? BARS.filter(([k]) => s[k] > 0).map(([k, l, max]) => `<div class="fxm-statline"><span class="fx-over">${esc(t(...l))}</span><div class="fx-bar"><i style="--v:${Math.min(1, s[k] / max).toFixed(3)}"></i></div><span class="fxm-val fx-num">${num(s[k])}</span></div>`).join('') : '';
    const about = { armor: t('减少身体受到的伤害', 'Reduces damage to the body'), helmet: t('同时保护头部；已有满额防弹衣时补头盔只要 $350', 'Also protects the head; $350 if you already have a full vest'),
      he: t('爆炸伤害。最多带 1 颗', 'Explosive damage. Carry 1'), flash: t('致盲看向它的人。最多带 2 颗', 'Blinds whoever looks at it. Carry 2'), smoke: t('遮挡视线一段时间。最多带 1 颗', 'Blocks sight for a while. Carry 1'), fire: t('封住一块区域。最多带 1 颗', 'Denies an area. Carry 1') }[sel];
    detail = `<div class="fx-panel fx-col">${weaponIcon(sel)}<div class="fx-row fx-between"><h3 class="fx-h3">${esc(nameOf(sel))}</h3><span class="fx-num fx-accent-t">$${price(sel)}</span></div>
      ${about ? `<span class="fx-dim">${esc(about)}</span>` : ''}${bars}
      ${WEAPONS[sel] ? `<div class="fx-row fx-between"><span class="fx-over">${esc(t('击倒奖励', 'Kill reward'))}</span><span class="fx-num">$${killReward(sel)}</span></div>` : ''}</div>`;
  }
  return `<div class="fx-seg" style="flex-wrap:wrap;align-self:flex-start">${CATEGORIES.map((c) => `<button type="button" data-act="cat" data-id="${c.id}" data-f="cat-${c.id}" class="${cls(c.id === cat && 'is-on')}">${esc(t(c.zh, c.en))}</button>`).join('')}</div>
    <div class="fxm-arsenal"><div class="fxm-guns">${cards}</div>${detail}</div>
    <span class="fx-hint">${esc(t('对局中按 B 打开购买菜单。数值随“休闲 / 竞技”手感模式变化。', 'Press B in a match to buy. Numbers follow the casual / competitive profile.'))}</span>`;
}
