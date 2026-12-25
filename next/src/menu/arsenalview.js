// The weapons page: everything that can be bought, with the numbers of the selected gunplay profile.
import { WEAPONS, GRENADES } from '../sim/weapons.js';
import { priceOf, killReward, sideOf } from '../sim/economy.js';
import { t, esc, ico, cls } from './dom.js';
import { CATEGORIES, itemsOf, nameOf, weaponIcon, sideChip, statBars, aboutItem } from './catalog.js';

const bare = { team: 0, armor: 0, helmet: false };

export function arsenalHtml(app, state) {
  const cat = CATEGORIES.some((c) => c.id === state.category) ? state.category : CATEGORIES[0].id, items = itemsOf(cat);
  const sel = items.includes(state.item) ? state.item : items[0];
  const price = (id) => (id === 'helmet' ? 1000 : priceOf({ ...bare, team: id === 'fire' ? sideOf(GRENADES?.fire) ?? 1 : 0 }, id));
  const nav = CATEGORIES.map((c) => `<button type="button" class="${cls('fxm-navbtn', c.id === cat && 'is-on')}" data-act="cat" data-id="${c.id}" data-f="cat-${c.id}" title="${esc(t(c.zh, c.en))}" aria-label="${esc(t(c.zh, c.en))}" aria-pressed="${c.id === cat}">${ico(c.icon)}</button>`).join('');
  const cards = items.map((id) => `<button type="button" class="${cls('fxm-card', id === sel && 'is-on')}" data-act="gun" data-id="${id}" data-f="gun-${id}" aria-pressed="${id === sel}">${weaponIcon(id)}<span class="fxm-pair"><span>${esc(nameOf(id))}</span><b class="fx-num fxm-gold">$${price(id)}</b></span></button>`).join('');
  const about = aboutItem(sel);
  return `<div class="fxm-arsenal"><nav class="fxm-nav">${nav}</nav>
    <section class="fxm-show">${weaponIcon(sel, true)}<div class="fxm-pair"><h3 class="fxm-big">${esc(nameOf(sel))}</h3>${sideChip(sel)}<b class="fx-num fxm-gold">$${price(sel)}</b></div>
      ${about ? `<p class="fx-dim">${esc(about)}</p>` : ''}<div class="fxm-bars">${statBars(sel, app.settings.get('profile'))}</div>
      ${WEAPONS[sel] ? `<span class="fxm-wait" title="${esc(t('每次击倒的奖励', 'Reward per kill'))}">${ico('skull')}<b class="fx-num">+$${killReward(sel)}</b></span>` : ''}</section>
    <div class="fxm-cards">${cards}</div></div>`;
}
