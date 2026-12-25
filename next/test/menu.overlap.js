// Page script for tools/shot.mjs: walks every menu screen and reports text or controls that intersect or spill out.
//   node tools/shot.mjs --name menu --size 1024x576 --wait 1 --q "s=play" --eval test/menu.overlap.js
// s = the screen left up for the picture: play|join|loadout|profile|guest|settings:<page>|auth|pause|psettings|room|post|buy
const { app } = __next, D = app.menu.debug, want = new URLSearchParams(location.search).get('s') || 'play', report = {};
const ui = document.getElementById('ui');

// the visible part of r; `self` also applies the element's own clipping (ellipsis on a text element)
const clipped = (el, r, self) => {
  let { left, top, right, bottom } = r;
  for (let p = self ? el : el.parentElement; p && p !== ui; p = p.parentElement) {
    const s = getComputedStyle(p); if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
    const c = p.getBoundingClientRect(); left = Math.max(left, c.left); top = Math.max(top, c.top); right = Math.min(right, c.right); bottom = Math.min(bottom, c.bottom);
  }
  return right - left > 1 && bottom - top > 1 ? { left, top, right, bottom } : null;
};
const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3;
const shown = (el) => { for (let p = el; p && p !== ui; p = p.parentElement) { const s = getComputedStyle(p); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false; } return true; };

function boxes(layer) {
  const out = [], walk = document.createTreeWalker(layer, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const el = n.parentElement; if (!n.textContent.trim() || el.closest('svg, option') || !shown(el)) continue;
    const range = document.createRange(); range.selectNodeContents(n);
    for (const r of range.getClientRects()) { const c = clipped(el, r, true); if (c) out.push({ el, name: n.textContent.trim().slice(0, 18), r: c, text: true }); }
  }
  for (const el of layer.querySelectorAll('input, select, canvas')) { if (!shown(el)) continue; const c = clipped(el, el.getBoundingClientRect()); if (c) out.push({ el, name: el.tagName + ':' + (el.dataset.set || el.dataset.field || el.dataset.preview || ''), r: c }); }
  return out;
}
// intended overlaps: settings rows scroll under the pinned crosshair preview; a refund button may sit on its own card's empty corner, not on its text
const floats = (a, b) => !!a.el.closest('.fxm-preview') && !!b.el.closest('.fxm-rows') && !b.el.closest('.fxm-preview');
function check(label) {
  const found = [], layers = [...ui.querySelectorAll('.fxm > div, .fxb')].filter((l) => getComputedStyle(l).display !== 'none');
  const top = layers.filter((l) => l.querySelector('.fx-modal')).concat(layers.filter((l) => l.classList.contains('fxb') && l.offsetParent));
  for (const layer of top.length ? top : layers) {
    const B = boxes(layer);
    for (let i = 0; i < B.length; i++) {
      const a = B[i];
      for (let j = i + 1; j < B.length; j++) { const b = B[j]; if (!a.el.contains(b.el) && !b.el.contains(a.el) && !floats(a, b) && !floats(b, a) && hit(a.r, b.r)) found.push(`overlap "${a.name}" x "${b.name}"`); }
      const host = a.el.closest('button, .fx-chip, .fx-panel, .fx-modal-box');
      if (host && a.text) { const h = host.getBoundingClientRect(); if (a.r.left < h.left - 1 || a.r.right > h.right + 1) found.push(`spill "${a.name}" out of ${host.className.split(' ')[0]}`); }
    }
    for (const el of layer.querySelectorAll('*')) { const s = getComputedStyle(el); if ((s.overflowX === 'auto' || s.overflowY === 'auto') && el.scrollWidth > el.clientWidth + 1) found.push(`sideways scroll in .${el.className}`); }
    for (const el of layer.querySelectorAll('button, input, .fx-panel, .fx-modal-box')) { const r = clipped(el, el.getBoundingClientRect()); if (r && (r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1)) found.push(`off screen ${el.className}`); }
  }
  if (found.length) report[label] = [...new Set(found)].slice(0, 8);
}

const fakeSignIn = () => {
  app.account.signedIn = () => true; app.account.name = () => '长名字玩家一二三四五六七';
  app.progress.get = () => ({ games: 128, wins: 77, kills: 1532, deaths: 1207, hs: 611, dmg: 168400, winRate: 0.6, kd: 1.27, hsRate: 0.4, rating: { r: 1342 }, provisional: false, history: [1, 0, 1, 1, 0, 1].map((w, i) => ({ w, s: [9, 3 + i], k: 12, d: 7, bot: i % 2, dr: 14 })) });
  app.progress.wallet = () => ({ shells: 12480 });
};
const game = async () => { if (!app.sim) await app.start({ mode: 'bots', level: 1 }); app.pause(); };
const pages = ['game', 'mouse', 'keys', 'crosshair', 'video', 'audio', 'interface'];
const screens = {
  guest: () => D.open('main', { tab: 'profile' }),
  auth: () => D.open('auth'),
  confirm: () => D.open('modal', { type: 'confirm', title: ['账号服务器连不上', 'Account server unreachable'], text: ['本局可以照常打，但战绩和贝壳不会保存。', 'You can still play, but nothing will be saved.'], ok: ['开始（不保存）', 'Play unsaved'] }),
  signedin: () => fakeSignIn(),
  play: () => D.open('main', { tab: 'play' }),
  loadout: () => D.open('main', { tab: 'loadout' }),
  profile: () => D.open('main', { tab: 'profile' }),
  ...Object.fromEntries(pages.map((p) => [`settings:${p}`, () => D.open('main', { tab: 'settings', page: p })])),
  pause: async () => { await game(); D.open('pause'); },
  psettings: async () => { await game(); D.open('pause', { sub: 'settings', page: 'crosshair' }); },
  room: async () => { await game(); app.session.kind = 'host'; app.session.paused = false; app.session.code = 'K7Q2MX'; app.sim.rules.state.phase = 'warmup'; D.open('pause'); },
  post: async () => {
    await game(); app.session.kind = 'local'; const r = app.sim.rules.state; Object.assign(r, { phase: 'over', winner: app.me.team, score: app.me.team ? [6, 9] : [9, 6], mvp: app.me.id });
    Object.assign(app.me.stats, { kills: 14, deaths: 9, damage: 1688, headshots: 7, mvps: 6 }); D.open('post');
  },
  buy: async () => {
    app.leave(); await app.start({ mode: 'bots', level: 1 }); app.me.money = 16000; app.input.unlock(); app.buyMenu.close(); app.buyMenu.openNow();
    const click = (id) => document.querySelector(`[data-buy="${id}"]`)?.click(); click('helmet'); click('he'); click('flash'); click('flash'); dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit2' }));
  },
};
const guestOnly = ['guest', 'auth', 'confirm'];
for (const lang of ['zh', 'en']) {
  app.settings.set('lang', lang); app.settings.set('uiScale', 1);
  for (const [name, open] of Object.entries(screens)) {
    if (lang === 'en' && guestOnly.includes(name) && name !== 'auth') continue;
    await open(); if (name === 'signedin') continue; check(`${lang} ${name}`);
    if (name === 'buy') app.buyMenu.close();
  }
  app.leave();
}
// the checker must catch a planted collision, or an empty report means nothing
{ D.open('main', { tab: 'play' }); const bad = document.createElement('div'); const at = ui.querySelector('.fxm-brand').getBoundingClientRect(); bad.style.cssText = `position:absolute;left:${at.left}px;top:${at.top}px`; bad.textContent = 'PLANTED'; ui.querySelector('.fxm > div').appendChild(bad);
  const keep = { ...report }; check('selftest'); const caught = !!report.selftest?.some((x) => x.includes('PLANTED')); delete report.selftest; bad.remove(); Object.assign(report, keep); if (!caught) report.selftest = ['planted overlap was not detected']; }
app.settings.set('uiScale', 1.25);
for (const name of ['play', 'settings:crosshair', 'pause', 'post', 'buy']) { await screens[name](); check(`x1.25 ${name}`); if (name === 'buy') app.buyMenu.close(); }
app.leave(); app.settings.set('uiScale', 1); app.settings.set('lang', new URLSearchParams(location.search).get('lang') || 'zh');
if (want === 'guest' || want === 'auth') { app.account.signedIn = () => false; app.progress.get = () => ({}); app.progress.wallet = () => ({ shells: null }); }
await screens[want]();
await new Promise((r) => setTimeout(r, 400));
return { size: `${innerWidth}x${innerHeight}`, problems: report };
