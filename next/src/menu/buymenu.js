// Buy menu (B): one column per category, two number keys buy, R repeats the last loadout. Owner: menu+rules.
import { injectStyles } from './styles.js';
import { t, esc, cls, ico, num, paint } from './dom.js';
import { CATEGORIES, itemsOf, nameOf, weaponIcon, onIcons } from './catalog.js';

const WHY = {
  money: ['金钱不足', 'Not enough money'], owned: ['已经拥有', 'Already owned'], limit: ['已达携带上限', 'Cannot carry more'], side: ['当前阵营不能购买', 'Not available to your side'],
  dead: ['阵亡时不能购买', 'You cannot buy while dead'], time: ['购买时间已结束', 'Buy time is over'], zone: ['回到出生区才能购买', 'Return to your spawn to buy'],
  closed: ['现在不能购买', 'You cannot buy right now'], unknown: ['没有这件物品', 'No such item'], 'not-bought': ['不是这次冻结时间买的，不能退', 'Not bought this freeze time'],
};
const whyText = (w) => t(...(WHY[w] || WHY.closed));

export function createBuyMenu(root, app) {
  injectStyles();
  const el = document.createElement('div'); el.className = 'fxb fx-root'; el.style.display = 'none'; root.appendChild(el);
  let open = false, cat = -1, msg = null, msgUntil = 0, wasOk = false, sim = null, round = -1, current = [], last = null;
  const sound = (n) => { try { app.audio.ui(n); } catch {} };
  const say = (text, bad) => { msg = { text, bad }; msgUntil = performance.now() + 2200; };
  const rules = () => app.sim && app.sim.rules;
  const stored = () => { const v = app.settings.get('rebuy'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 12) : []; };

  const columns = () => CATEGORIES.map((c) => ({ ...c, items: itemsOf(c.id, app.me.team) }));

  function itemHtml(id, key) {
    const me = app.me, R = rules(), q = R.quote(me, id), owned = q.why === 'owned' || (q.why === 'limit' && (me.weapons[4] || []).includes(id));
    const count = (me.weapons[4] || []).filter((g) => g === id).length, sell = R.sellable(me, id) && !(id === 'armor' && me.helmet);
    // next to the refund button there is only room for the count; the green frame already says it is owned
    const state = sell ? (count > 1 ? `×${count}` : '') : owned ? t('已拥有', 'Owned') + (count > 1 ? ` ×${count}` : '') : count ? `×${count}` : '';
    return `<div class="fxb-cell"><button type="button" class="${cls('fx-card fxb-item', owned && 'is-owned', q.why === 'money' && 'is-poor', !q.ok && !owned && 'is-no')}" data-buy="${id}" data-f="buy-${id}" ${q.ok ? '' : 'aria-disabled="true"'} title="${q.ok ? '' : esc(whyText(q.why))}">
        <span><span class="fx-key">${key}</span><span class="fxb-price fx-num">$${num(q.cost)}</span></span>${weaponIcon(id)}<span class="fxb-name">${esc(nameOf(id, me.team))}</span>
        <span class="fx-good-t fx-over">${state ? esc(state) : '&nbsp;'}</span></button>
      ${sell ? `<button type="button" class="fxb-sell" data-sell="${id}" data-f="sell-${id}">${esc(t('退款', 'Refund'))}</button>` : ''}</div>`;
  }

  function html() {
    const me = app.me, R = rules(), status = R.buyStatus(me), phase = R.state.phase;
    const time = phase === 'warmup' ? t('热身中，随时可买', 'Warm-up: buy any time') : status.ok ? t('购买时间 {n} 秒', 'Buy time {n} s', { n: Math.ceil(status.left) }) : whyText(status.why);
    const again = (last || stored()).map((id) => nameOf(id, me.team));
    const note = msg && performance.now() < msgUntil ? msg : null;
    return `<div class="fx-panel is-raised is-flat fxb-box" role="dialog" aria-label="${esc(t('购买菜单', 'Buy menu'))}">
      <div class="fx-panel-head"><div class="fx-row fx-gap4"><span class="fxb-money fx-num">$${num(me.money)}</span><span class="fx-chip ${me.team ? 'is-b' : 'is-a'}">${esc(me.team ? t('乙方', 'Team B') : t('甲方', 'Team A'))}</span></div>
        <div class="fx-row fx-gap4"><span class="fx-num ${status.ok ? 'fx-dim' : 'fx-bad-t'}">${ico('timer')} ${esc(time)}</span><button type="button" class="fx-btn is-sm is-icon is-ghost" data-close data-f="buy-close" aria-label="${esc(t('关闭', 'Close'))}">${ico('close')}</button></div></div>
      <div class="fxb-cols" data-scroll="buy">${columns().map((c, i) => `<div class="${cls('fxb-col', cat === i && 'is-on')}"><div class="fxb-colhead"><span class="fx-key">${i + 1}</span><span>${esc(t(c.zh, c.en))}</span></div>${c.items.map((id, n) => itemHtml(id, cat === i ? n + 1 : `${i + 1}·${n + 1}`)).join('')}</div>`).join('')}</div>
      <div class="fx-panel-foot fxb-foot"><span class="fxb-msg ${note ? (note.bad ? 'fx-bad-t' : 'fx-good-t') : ''}" role="status">${esc(note ? note.text : cat < 0 ? t('按两个数字购买：先类别，再物品 · 右键或 Shift+数字退款', 'Two numbers buy: category, then item. Right-click or Shift+number refunds') : t('再按物品编号，Esc 返回', 'Now the item number, Esc to go back'))}</span>
        <button type="button" class="fx-btn is-sm" data-rebuy data-f="rebuy" ${again.length ? '' : 'disabled'} title="${esc(again.join(' / '))}"><span class="fx-key">R</span>${esc(t('再买上一套', 'Buy last loadout'))}</button></div></div>`;
  }
  const render = () => { if (open && app.me && rules()) paint(el, html()); };

  async function send(item) { let r = app.buy(item); if (r && r.then) r = await r; return r || { ok: true }; }
  async function purchase(id, quiet) {
    const q = rules().quote(app.me, id);
    if (!q.ok) { if (!quiet) { say(`${nameOf(id, app.me.team)}：${whyText(q.why)}`, true); sound('deny'); render(); } return false; }
    const r = await send(id);
    if (r.ok === false) { if (!quiet) { say(whyText(r.why), true); sound('deny'); } render(); return false; }
    if (!quiet) { say(t('已购买 {n}', 'Bought {n}', { n: nameOf(id, app.me.team) })); sound('buy'); }
    render();
    return true;
  }
  async function refund(id) {
    const r = rules().sellable(app.me, id) ? await send(`sell:${id}`) : { ok: false, why: 'not-bought' };
    if (r.ok === false) { say(whyText(r.why), true); sound('deny'); } else { say(t('已退款 {n}', 'Refunded {n}', { n: nameOf(id, app.me.team) })); sound('sell'); }
    render();
  }
  async function rebuy() {
    const list = last || stored();
    if (!list.length) { say(t('还没有上一套装备', 'No previous loadout yet'), true); sound('deny'); render(); return; }
    let bought = 0, missed = 0;
    for (const id of list) { const before = rules().quote(app.me, id); if (before.why === 'owned') continue; if (await purchase(id, true)) bought++; else if (before.why !== 'limit') missed++; }
    say(missed ? t('买到 {a} 件，{b} 件没买成', 'Bought {a}, {b} not bought', { a: bought, b: missed }) : bought ? t('已按上一套购买', 'Last loadout bought') : t('装备都在手上了', 'You already have it all'), missed > 0);
    sound(bought ? 'buy' : missed ? 'deny' : 'click'); render();
  }

  function setOpen(v) {
    if (v && (!app.sim || !app.me || rules().state.phase === 'over')) return;
    if (v === open) return;
    open = v; cat = -1; msg = null;
    el.style.display = v ? '' : 'none';
    if (v) { wasOk = rules().buyStatus(app.me).ok; sound('open'); render(); } else if (el.contains(document.activeElement)) document.activeElement.blur();
  }
  const closeAndPlay = () => { setOpen(false); app.input?.lock(); };

  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (e.detail) b.blur(); // after a mouse click, Space must stay the jump key and not press the button again
    if (b.dataset.buy) purchase(b.dataset.buy); else if (b.dataset.sell) refund(b.dataset.sell); else if ('rebuy' in b.dataset) rebuy(); else if ('close' in b.dataset) closeAndPlay();
  });
  onIcons(() => render());
  el.addEventListener('contextmenu', (e) => { const b = e.target.closest('[data-buy]'); e.preventDefault(); if (b) refund(b.dataset.buy); });
  // capture phase, so that the number keys do not also reach the weapon slots
  addEventListener('keydown', (e) => {
    if (!open || !app.me) return;
    const d = /^(Digit|Numpad)([0-9])$/.exec(e.code), eat = () => { e.preventDefault(); e.stopPropagation(); };
    if (d) {
      eat(); if (e.repeat) return;
      const n = +d[2] - 1, cols = columns();
      if (n < 0) cat = -1;
      else if (cat < 0) { if (cols[n] && cols[n].items.length) { cat = n; sound('click'); } }
      else { const id = cols[cat].items[n]; if (id) { cat = -1; if (e.shiftKey) refund(id); else purchase(id); } }
      render();
    } else if (e.code === 'KeyR') { eat(); if (!e.repeat) rebuy(); }
    else if (e.code === 'Backspace') { eat(); cat = -1; render(); }
    else if (e.code === 'Escape') { eat(); if (cat >= 0) { cat = -1; render(); } else closeAndPlay(); }
    else if (e.code === 'Tab') e.stopPropagation();
  }, true);

  // remembers what was bought in each round, for "buy last loadout"
  function track(ctx) {
    const s = ctx.sim.rules.state;
    if (ctx.sim !== sim) { sim = ctx.sim; round = -1; current = []; }
    if (s.phase === 'warmup') return;
    if (s.round !== round) { if (current.length) { last = current; app.settings.set('rebuy', last); } current = []; round = s.round; }
    const items = (s.bought[ctx.meId] || []).map((r) => r.item);
    if (items.join() !== current.join()) current = items;
  }

  return {
    get open() { return open; },
    toggle() { setOpen(!open); },
    close() { setOpen(false); },
    openNow() { setOpen(true); },
    update(dt, ctx) {
      if (!ctx) return;
      track(ctx);
      if (!open) return;
      const s = rules().buyStatus(app.me);
      // buy time running out closes the menu; opening it later just shows why nothing can be bought
      if (rules().state.phase === 'over' || (wasOk && !s.ok && s.why !== 'zone')) { closeAndPlay(); return; }
      wasOk = s.ok;
      render();
    },
  };
}
