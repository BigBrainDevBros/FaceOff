// Buy menu (B): one column per category, two number keys buy, R repeats the last loadout, G buys for a teammate. Owner: menu+rules.
import { injectStyles } from './styles.js';
import { t, esc, cls, ico, num, paint } from './dom.js';
import { CATEGORIES, itemsOf, nameOf, weaponIcon, onIcons, statBars, aboutItem } from './catalog.js';

const WHY = {
  money: ['金钱不足', 'Not enough money'], owned: ['已经拥有', 'Already owned'], limit: ['已达携带上限', 'Cannot carry more'], side: ['当前阵营不能购买', 'Not available to your side'],
  dead: ['阵亡时不能购买', 'You cannot buy while dead'], time: ['购买时间已结束', 'Buy time is over'], zone: ['回到出生区才能购买', 'Return to your spawn to buy'],
  nobody: ['队友已经有主武器了', 'Your teammate has a gun already'], closed: ['现在不能购买', 'You cannot buy right now'], unknown: ['没有这件物品', 'No such item'], 'not-bought': ['不是这次冻结时间买的，不能退', 'Not bought this freeze time'],
};
const whyText = (w) => t(...(WHY[w] || WHY.closed));

export function createBuyMenu(root, app) {
  injectStyles();
  const el = document.createElement('div'); el.className = 'fxb fx-root'; el.style.display = 'none'; root.appendChild(el);
  // painted apart: the clock ticks every second, and a repaint between press and release would swallow the click on an item
  el.innerHTML = '<div class="fxb-box" role="dialog"><header class="fxb-top"></header><div class="fxb-cols" data-scroll="buy"></div><footer class="fxb-foot"></footer></div>';
  const box = el.firstChild, [headBox, colBox, footBox] = box.children;
  let gift = false, look = '', most = 1;
  let open = false, cat = -1, msg = null, msgUntil = 0, wasOk = false, sim = null, round = -1, current = [], last = null;
  const sound = (n) => { try { app.audio.ui(n); } catch {} };
  const say = (text, bad) => { msg = { text, bad }; msgUntil = performance.now() + 2200; };
  const rules = () => app.sim && app.sim.rules;
  const stored = () => { const v = app.settings.get('rebuy'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, 12) : []; };

  const columns = () => CATEGORIES.filter((c) => !gift || !['pistol', 'grenade', 'gear'].includes(c.id)).map((c) => ({ ...c, items: itemsOf(c.id, app.me.team) })).filter((c) => c.items.length);

  const mates = () => [...app.sim.players.values()].filter((p) => p.team === app.me.team && p.id !== app.me.id);
  const quote = (id) => (gift ? rules().giftQuote(app.me, id) : rules().quote(app.me, id));
  const canGift = () => typeof rules()?.giftQuote === 'function' && mates().length > 0;

  function itemHtml(id, key) {
    const me = app.me, R = rules(), q = quote(id), owned = !gift && (q.why === 'owned' || (q.why === 'limit' && (me.weapons[4] || []).includes(id)));
    const count = gift ? 0 : (me.weapons[4] || []).filter((g) => g === id).length, sell = !gift && R.sellable(me, id) && !(id === 'armor' && me.helmet), name = nameOf(id, me.team);
    const mark = count > 1 ? `×${count}` : owned || count ? ico('check') : '';
    return `<div class="fxb-cell"><button type="button" class="${cls('fxb-item', (owned || count > 0) && 'is-owned', q.why === 'money' && 'is-poor', !q.ok && !owned && 'is-no')}" data-buy="${id}" data-f="buy-${id}" ${q.ok ? '' : 'aria-disabled="true"'} title="${esc([name, q.ok ? aboutItem(id) : whyText(q.why)].filter(Boolean).join(t('：', ': ')))}">
        ${weaponIcon(id)}<span class="fxb-line">${key ? `<span class="fx-key">${key}</span>` : ''}<span class="fxb-name">${esc(name)}</span><b class="fxb-price fx-num">${num(q.cost)}</b></span>${mark ? `<span class="fxb-mark">${mark}</span>` : ''}</button>
      ${sell ? `<button type="button" class="fxb-sell" data-sell="${id}" data-f="sell-${id}" title="${esc(t('退掉', 'Refund'))}" aria-label="${esc(t('退掉 {n}', 'Refund {n}', { n: name }))}">${ico('undo')}</button>` : ''}</div>`;
  }

  function headHtml() {
    const me = app.me, R = rules(), status = R.buyStatus(me), warm = R.state.phase === 'warmup'; most = Math.max(most, status.left || 0);
    return `<b class="fxb-money fx-num">$${num(me.money)}</b>${status.ok && !warm ? `<span class="fxb-clock fx-num" title="${esc(t('购买时间', 'Buy time'))}">${ico('timer')}${Math.ceil(status.left)}<span class="fx-bar"><i style="--v:${(Math.ceil(status.left) / Math.ceil(most)).toFixed(3)}"></i></span></span>` : status.ok ? '' : `<span class="fx-bad-t">${esc(whyText(status.why))}</span>`}
      <span class="fx-grow"></span><button type="button" class="fxm-ib" data-close data-f="buy-close" title="Esc" aria-label="${esc(t('关闭', 'Close'))}">${ico('close')}</button>`;
  }
  const colsHtml = () => columns().map((c, i) => `<section class="${cls('fxb-col', cat === i && 'is-on')}"><h3 title="${esc(t(c.zh, c.en))}"><span class="fx-key">${i + 1}</span>${ico(c.icon)}<span>${esc(t(c.zh, c.en))}</span></h3>${c.items.map((id, n) => itemHtml(id, cat === i ? n + 1 : '')).join('')}</section>`).join('');
  function footHtml() {
    const me = app.me, note = msg && performance.now() < msgUntil ? msg : null, again = (last || stored()).map((id) => nameOf(id, me.team));
    const friends = canGift() ? mates().map((p) => { const free = !p.weapons[1]; return `<button type="button" class="${cls('fxb-mate', gift && free && 'is-on')}" data-gift data-f="gift" ${free ? '' : 'disabled'} title="${esc(free ? t('给 {n} 买枪（G）', 'Buy a gun for {n} (G)', { n: p.name }) : p.name)}">${ico(p.bot ? 'bot' : 'user')}<b>${esc(p.name)}</b><span class="fxm-gold fx-num">$${num(p.money || 0)}</span>${free ? ico('gift') : weaponIcon(p.weapons[1].id)}</button>`; }).join('') : '';
    const info = note ? `<span class="fxb-msg ${note.bad ? 'fx-bad-t' : 'fx-good-t'}" role="status">${esc(note.text)}</span>` : look ? `<span class="fxb-msg fxm-bars">${statBars(look, app.sim.profile || app.settings.get('profile')) || esc(aboutItem(look))}</span>` : '<span class="fxb-msg"></span>';
    return `${friends}${info}<button type="button" class="fx-btn" data-rebuy data-f="rebuy" ${again.length ? '' : 'disabled'} title="${esc(again.join(' / '))}"><span class="fx-key">R</span>${ico('refresh')}${esc(t('上一套', 'Last set'))}</button>`;
  }
  const render = () => { if (!open || !app.me || !rules()) return; box.setAttribute('aria-label', t('购买', 'Buy')); box.classList.toggle('is-gift', gift); paint(headBox, headHtml()); paint(colBox, colsHtml()); paint(footBox, footHtml()); };

  async function send(item) { let r = app.buy(item); if (r && r.then) r = await r; return r || { ok: true }; }
  async function purchase(id, quiet) {
    const toMate = gift && !quiet, q = toMate ? quote(id) : rules().quote(app.me, id);
    if (!q.ok) { if (!quiet) { say(`${nameOf(id, app.me.team)}：${whyText(q.why)}`, true); sound('deny'); render(); } return false; }
    const r = await send(toMate ? `gift:${id}` : id);
    if (r.ok === false) { if (!quiet) { say(whyText(r.why), true); sound('deny'); } render(); return false; }
    if (toMate) { const p = app.sim.players.get(q.to); gift = false; say(t('{n} 送给了 {p}', '{n} for {p}', { n: nameOf(id, app.me.team), p: p ? p.name : '' })); }
    if (!quiet) sound('buy');
    render();
    return true;
  }
  async function refund(id) {
    const r = rules().sellable(app.me, id) ? await send(`sell:${id}`) : { ok: false, why: 'not-bought' };
    if (r.ok === false) { say(whyText(r.why), true); sound('deny'); } else { msg = null; sound('sell'); }
    render();
  }
  async function rebuy() {
    const list = last || stored();
    if (!list.length) { say(t('还没有上一套装备', 'No previous loadout yet'), true); sound('deny'); render(); return; }
    let bought = 0, missed = 0;
    for (const id of list) { const before = rules().quote(app.me, id); if (before.why === 'owned') continue; if (await purchase(id, true)) bought++; else if (before.why !== 'limit') missed++; }
    if (missed) say(t('{b} 件没买成', '{b} not bought', { b: missed }), true); else if (!bought) say(t('都在手上了', 'You already have it all'));
    sound(bought ? 'buy' : missed ? 'deny' : 'click'); render();
  }

  function setOpen(v) {
    if (v && (!app.sim || !app.me || rules().state.phase === 'over')) return;
    if (v === open) return;
    open = v; cat = -1; msg = null; gift = false; look = ''; most = 1; app.hud?.el?.classList.toggle('is-buying', v); // the menu has the money and the clock itself
    el.style.display = v ? '' : 'none';
    if (v) { wasOk = rules().buyStatus(app.me).ok; sound('open'); render(); } else if (el.contains(document.activeElement)) document.activeElement.blur();
  }
  const closeAndPlay = () => { setOpen(false); app.input?.lock(); };

  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    if (e.detail) b.blur(); // after a mouse click, Space must stay the jump key and not press the button again
    if (b.dataset.buy) purchase(b.dataset.buy); else if (b.dataset.sell) refund(b.dataset.sell); else if ('rebuy' in b.dataset) rebuy(); else if ('gift' in b.dataset) setGift(!gift); else if ('close' in b.dataset) closeAndPlay();
  });
  function setGift(v) { gift = v && canGift() && mates().some((p) => !p.weapons[1]); cat = -1; look = ''; sound('click'); render(); }
  el.addEventListener('pointerover', (e) => { const id = e.target.closest?.('[data-buy]')?.dataset.buy || ''; if (id && id !== look) { look = id; render(); } });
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
    else if (e.code === 'KeyG' && canGift()) { eat(); if (!e.repeat) setGift(!gift); }
    else if (e.code === 'Backspace') { eat(); cat = -1; render(); }
    else if (e.code === 'Escape') { eat(); if (cat >= 0) { cat = -1; render(); } else if (gift) setGift(false); else closeAndPlay(); }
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
