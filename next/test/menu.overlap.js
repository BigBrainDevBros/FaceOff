// Page script for tools/shot.mjs: walks every menu screen and reports text or controls that intersect or spill out.
//   node tools/shot.mjs --name menu --size 1024x576 --wait 1 --q "s=home" --eval test/menu.overlap.js      (or test/ui.preview.html?check=menu)
// s = the screen left up for the picture: home|loadout|profile|guest|signin|about|settings:<page>|load|ask|room|pause|result|buy
// pages are measured at rest, not while they slide in
document.head.appendChild(Object.assign(document.createElement('style'), { textContent: '.fxm *,.fxb *{animation:none!important;transition:none!important}' }));
const { app } = __next, D = app.menu.debug, want = new URLSearchParams(location.search).get('s') || 'home', report = {};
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
  const top = layers.filter((l) => l.classList.contains('fxb') && l.offsetParent);
  for (const layer of top.length ? top : layers) {
    const B = boxes(layer);
    for (let i = 0; i < B.length; i++) {
      const a = B[i];
      for (let j = i + 1; j < B.length; j++) { const b = B[j]; if (!a.el.contains(b.el) && !b.el.contains(a.el) && !floats(a, b) && !floats(b, a) && hit(a.r, b.r)) found.push(`overlap "${a.name}" x "${b.name}"`); }
      const host = a.el.closest('button, .fx-chip');
      if (host && a.text) { const h = host.getBoundingClientRect(); if (a.r.left < h.left - 1 || a.r.right > h.right + 1) found.push(`spill "${a.name}" out of ${host.className.split(' ')[0]}`); }
    }
    // two things to press never share a spot
    const press = [...layer.querySelectorAll('button, input, select')].filter(shown).map((el) => ({ el, r: clipped(el, el.getBoundingClientRect(), true) })).filter((x) => x.r);
    for (let i = 0; i < press.length; i++) for (let j = i + 1; j < press.length; j++) { const a = press[i], b = press[j]; if (!a.el.contains(b.el) && !b.el.contains(a.el) && hit(a.r, b.r)) found.push(`controls overlap ${a.el.className || a.el.type}:${a.el.dataset.act || ''} x ${b.el.className || b.el.type}:${b.el.dataset.act || ''}`); }
    for (const el of layer.querySelectorAll('*')) { const s = getComputedStyle(el); if ((s.overflowX === 'auto' || s.overflowY === 'auto') && el.scrollWidth > el.clientWidth + 1) found.push(`sideways scroll in .${el.className}`); }
    for (const el of layer.querySelectorAll('button, input')) { const r = clipped(el, el.getBoundingClientRect()); if (r && (r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1)) found.push(`off screen ${el.className}`); }
  }
  if (found.length) report[label] = [...new Set(found)].slice(0, 8);
}

const signedIn = app.account.signedIn, sign = (on) => { app.account.signedIn = () => on; app.account.name = () => (on ? '长名字玩家一二三四五六七' : ''); };
const stats = { games: 128, wins: 77, kills: 1532, deaths: 1207, hs: 611, dmg: 168400, winRate: 0.6, kd: 1.27, hsRate: 0.4, rating: { r: 1342 }, provisional: false, history: [1, 0, 1, 1, 0, 1].map((w, i) => ({ w, s: [9, 3 + i], k: 12, d: 7, bot: i % 2, dr: 14 })) }, real = { get: app.progress.get, wallet: app.progress.wallet };
app.progress.get = () => (app.account.signedIn() ? stats : {}); app.progress.wallet = () => ({ shells: app.account.signedIn() ? 12480 : null });
const game = async (rules) => { app.leave(true); await app.start({ mode: 'bots', rules, level: 1 }); };
const pages = ['aim', 'keys', 'crosshair', 'video', 'audio', 'interface'];
async function result(rules) {
  await game(rules); const r = app.sim.rules.state, me = app.me; Object.assign(r, { phase: 'over', winner: me.team, score: me.team ? [6, 9] : [9, 6], mvp: me.id });
  for (const p of app.sim.players.values()) Object.assign(p.stats, { kills: 24, deaths: 19, damage: 11688, headshots: 7, mvps: 6 }); if (rules === 'duo' && app.hud) app.hud.rounds = () => Array.from({ length: 16 }, (_, i) => ({ won: i % 3 ? 1 : -1, icon: 'elim' })); D.open('result');
}
const screens = {
  home: () => { app.leave(); D.open('home'); }, loadout: () => D.open('loadout'), profile: () => D.open('profile'), about: () => D.open('about'),
  rejoin: () => { sessionStorage.setItem('fonext-room', JSON.stringify({ code: 'K7Q2M', token: 'x', at: Date.now() })); D.open('home'); sessionStorage.removeItem('fonext-room'); },
  guest: () => { sign(false); D.open('home'); }, signin: () => { sign(false); D.open('profile'); },
  ...Object.fromEntries(pages.map((p) => [`settings:${p}`, () => D.open('settings', { page: p })])),
  load: () => D.open('load'),
  ask: () => D.open('ask', { title: ['账号服务器连不上', 'Account server unreachable'], text: ['可以照常打，但战绩和贝壳不会保存。', 'You can still play, but nothing will be saved.'], ok: ['不保存，直接打', 'Play unsaved'] }),
  pause: async () => { await game('duel'); app.pause(); }, psettings: async () => { await game('duel'); app.pause(); D.open('settings', { page: 'crosshair', over: 'pause' }); },
  // a real room needs a network; the preview page has a made-up one
  room: async () => { if (document.getElementById('report')) { app.leave(true); await app.start({ mode: 'host', rules: 'duo', level: 1 }); app.pause(); } else { await game('duel'); app.session.kind = 'host'; app.session.code = 'K7Q2MX'; app.sim.rules.state.phase = 'warmup'; D.open('lobby'); } },
  result: () => result('duel'), result4: () => result('duo'),
  buy: async () => {
    await game('duo'); app.me.money = 16000; app.sim.rules.state.phase = 'freeze'; app.sim.rules.state.until = app.sim.time + 9; app.input.unlock(); app.buyMenu.close(); app.buyMenu.openNow();
    const click = (id) => document.querySelector(`[data-buy="${id}"]`)?.click(); click('helmet'); click('he'); click('flash'); click('flash'); dispatchEvent(new KeyboardEvent('keydown', { code: 'Digit2' }));
  },
};
const settle = () => new Promise((r) => setTimeout(r, 30));
for (const scale of [1, 1.25]) for (const lang of ['zh', 'en']) {
  app.settings.set('uiScale', scale); app.settings.set('lang', lang);
  for (const [name, open] of Object.entries(screens)) { sign(true); await open(); await settle(); check(`${lang}${scale > 1 ? ' x1.25' : ''} ${name}`); if (name === 'buy') app.buyMenu.close(); }
  app.leave();
}
// the checker must catch a planted collision, or an empty report means nothing
{ app.settings.set('uiScale', 1); sign(true); screens.home(); await settle(); const b = [...ui.querySelectorAll('.fxm button')].find(shown), at = b.getBoundingClientRect(), bad = document.createElement('button'); bad.style.cssText = `position:absolute;left:${at.left}px;top:${at.top}px`; bad.textContent = 'PLANTED'; b.closest('.fxm > div').appendChild(bad);
  const keep = { ...report }; check('selftest'); const caught = !!report.selftest?.some((x) => /PLANTED|controls overlap/.test(x)); delete report.selftest; bad.remove(); Object.assign(report, keep); if (!caught) report.selftest = ['planted overlap was not detected']; }
app.leave(); app.settings.set('lang', new URLSearchParams(location.search).get('lang') || 'zh'); sign(true); await (screens[want] || screens.home)();
await new Promise((r) => setTimeout(r, 400)); app.account.signedIn = signedIn; Object.assign(app.progress, real);
return { size: `${innerWidth}x${innerHeight}`, screens: Object.keys(screens).length * 4, problems: report };
