// Everything outside the match: home, room, pause, result and the pages opened from them. Owner: menu+rules.
//
// There is one stack of pages and only its top one is on the screen. The HUD shows when the stack is empty, so a page and the HUD are never both up.
// Esc, the arrow on a page and the browser's Back button all go through back(), one step at a time.
//   home > loadout | profile | settings | about     load (starting a match)     lobby > settings     pause > settings | ask     result     ask (one question)
import { setLang, getLang } from '../i18n.js';
import { readCode } from '../net/transport.js';
import { lastRoom } from '../net/room.js';
import { TRIAL } from '../trial/trial.js';
import { createMotion } from './motion.js';
import { injectStyles } from './styles.js';
import { t, tt, esc, ico, paint } from './dom.js';
import { createBackGuard } from './backstack.js';
import { createBackdrop } from './backdrop.js';
import { createSettingsView } from './settingsview.js';
import { homeHtml, loadHtml, aboutHtml, iconBtn, LEVELS, mapsFor, mapOf } from './homeview.js';
import { lobbyHtml, pauseHtml, resultHtml, askHtml, rulesOf } from './matchview.js';
import { arsenalHtml } from './arsenalview.js';
import { accountState, probe, profileHtml, submitAuth } from './accountview.js';

const SUB = { loadout: ['rifle', ['装备库', 'Weapons']], profile: ['user', ['个人资料', 'Profile']], settings: ['sliders', ['设置', 'Settings']], about: ['info', ['关于', 'About']] };
const RULES = ['duel', 'duo'];

export function createMenu(root, app) {
  injectStyles();
  const S = app.settings;
  const el = document.createElement('div'); el.className = 'fxm fx-root is-off'; el.style.display = 'none';
  const backdrop = createBackdrop(); el.appendChild(backdrop.el);
  const layer = (c) => { const d = document.createElement('div'); d.className = c; el.appendChild(d); return d; };
  const pageBox = layer('fxm-pages'), noteBox = layer('fxm-notes');
  root.appendChild(el);

  const state = { rules: 'duel', level: 1, map: '', code: '', joinError: '', category: 'rifle', item: '', rejoin: '' };
  const form = { mode: 'in', name: '', pass: '', error: '', busy: false, intent: '', run: null };
  const recall = (k, ok) => { const v = S.get(k); return ok(v) ? v : undefined; };
  state.level = recall('botLevel', (v) => v >= 0 && v < LEVELS.length) ?? 1;
  state.rules = recall('rules', (v) => RULES.includes(v)) ?? 'duel';
  state.map = recall('map', (v) => typeof v === 'string') ?? '';

  let stack = [], load = {}, ask = null, seq = 0, inFlight = null, lastOpt = null, watched = null, lostShown = false, wasLobby = false, openedAt = 0, tick = 0, rematchSent = false, toastText = '', toastTimer = 0;
  const top = () => stack[stack.length - 1] || '';
  const sound = (name) => { try { app.audio.ui(name); } catch {} };
  const settingsView = createSettingsView(app, { rerender: () => render(), toast });
  // pages are drawn for 1440 x 810 and grow with a larger window
  const applyScale = () => document.documentElement.style.setProperty('--fx-ui', ((S.get('uiScale') || 1) * Math.min(1.6, Math.max(1, Math.min(innerWidth / 1440, innerHeight / 810)))).toFixed(3));
  applyScale();
  S.on((k) => { if (k === 'uiScale') applyScale(); if (k === 'lang') setLang(S.get('lang')); });

  // ---- what the match says ----
  const session = () => app.session;
  const rulesState = () => app.sim && app.sim.rules.state;
  const roomCode = () => session()?.code || '';
  // a game opened from a file has no address a friend could open: the code is shared instead
  const roomLink = () => (!/^http/.test(location.protocol) ? '' : session()?.link || (roomCode() ? `${location.origin}${location.pathname}?room=${encodeURIComponent(roomCode())}` : ''));
  const isOnline = () => !!session() && session().kind !== 'local';
  const inLobby = () => { const s = session(), r = rulesState(); return isOnline() && !!r && (!!r.wait || s.status?.state === 'lobby' || (s.kind === 'host' && r.phase === 'warmup')); };
  const reconnecting = () => { const st = session()?.status; return st && st.state === 'reconnecting' ? t('连接断了，正在重连 {n}', 'Reconnecting {n}', { n: st.left }) : ''; };

  // ---- pages ----
  function subpage(id, body) {
    const [i, label] = SUB[id], a = accountState(app), title = id === 'profile' && !a.signedIn ? ['登录', 'Sign in'] : label;
    const tools = id === 'profile' && a.signedIn && !TRIAL ? iconBtn('signout', 'exit', t('退出登录', 'Sign out')) : id === 'settings' ? settingsView.tools() : '';
    return `<div class="fxm-page fxm-sub is-${id}"><header class="fxm-head">${iconBtn('back', 'back', t('返回', 'Back'))}<h2>${ico(i)}${esc(t(...title))}</h2><span class="fx-grow"></span>${tools}</header><main class="fxm-body" data-scroll="${id}">${body}</main></div>`;
  }
  const PAGE = {
    home: () => homeHtml(app, state), load: () => loadHtml(app, state, load), ask: () => askHtml(ask),
    loadout: () => subpage('loadout', arsenalHtml(app, state)), profile: () => subpage('profile', profileHtml(app, form)), settings: () => subpage('settings', settingsView.html()), about: () => subpage('about', aboutHtml()),
    lobby: () => (app.sim ? lobbyHtml(app, { code: roomCode(), link: roomLink(), level: state.level }) : ''),
    pause: () => (app.sim ? pauseHtml(app, { code: roomCode(), reconnecting: reconnecting() }) : ''),
    result: () => (app.sim ? resultHtml(app, { asked: rematchSent || !!rulesState().rematch?.includes(app.me?.id), rounds: app.hud?.rounds?.() || [] }) : ''),
  };
  // the only line that may stand over the HUD: how to get in, or that the connection is being restored
  function noteHtml() {
    const line = (i, text, more = '') => `<div class="fxm-note">${ico(i)}<span>${esc(text)}</span>${more}</div>`;
    if (toastText) return `<div class="fxm-note is-top" role="status">${ico('info')}<span>${esc(toastText)}</span></div>`;
    if (stack.length || !app.sim || app.buyMenu?.open) return '';
    if (reconnecting()) return line('cutoff', reconnecting());
    if (inLobby()) return line('door', roomCode(), '<span class="fx-key">Esc</span>');
    const r = rulesState(), auto = /[?&]auto\b/.test(location.search);
    return !app.input?.locked && !auto && r && r.phase !== 'over' ? line('mouse', t('点一下继续', 'Click to play')) : '';
  }

  // a page that was reloaded in the middle of a match: for the few seconds the place is kept, the big button leads back to it
  let looking = 0;
  function findRoom() { state.rejoin = lastRoom(); clearTimeout(looking); if (state.rejoin) looking = setTimeout(() => { if (top() === 'home') render(); }, 1000); }

  const motion = createMotion(el, pageBox);
  let shown = '';
  function render() {
    const page = top(), note = noteHtml(); if (page === 'home') findRoom();
    if (page || !motion.leaving) {
      const fresh = page !== shown || (page && motion.leaving); shown = page;
      paint(pageBox, page ? PAGE[page]() : '');
      if (fresh) motion.enter(page);
      if (fresh && page && page !== 'home') pageBox.querySelector('[data-auto]:not([disabled])')?.focus({ preventScroll: true });
    }
    paint(noteBox, note);
    el.style.display = page || note || motion.leaving ? '' : 'none';
    el.classList.toggle('is-off', !page); el.dataset.lang = getLang(); if (page) el.dataset.page = page;
    // out of a match the map stands behind the pages; in a match the frozen or dimmed picture of the game does
    const scene = page && (!app.sim || page === 'lobby' || page === 'load' || inLobby());
    if (page || !motion.leaving) el.classList.toggle('is-scene', !!scene);
    if (scene) { const rules = app.sim ? rulesOf(app) : state.rules; backdrop.show((app.sim && app.sim.map) || mapOf(app, state), rules === 'duo' ? 2 : 1); }
    settingsView.draw(el);
    guard.sync(stack.length > 1 || !!app.sim || page === 'load');
  }
  function toast(text) { toastText = text; clearTimeout(toastTimer); toastTimer = setTimeout(() => { toastText = ''; render(); }, 2600); render(); }

  function go(...pages) {
    const was = stack.length; stack = pages; settingsView.cancelListen(); openedAt = performance.now();
    if (!stack.includes('profile')) form.run = null;
    if (was && !stack.length) { motion.leave(render); if (el.contains(document.activeElement)) document.activeElement.blur(); }
    if (app.sim) app.hud?.setVisible(!stack.length);
    render();
  }
  const push = (page) => { if (top() !== page) go(...stack, page); };
  const pop = () => go(...stack.slice(0, -1));
  function question(q, alone) { ask = q; if (alone) go('ask'); else if (top() === 'ask') render(); else push('ask'); }

  const leave = () => { seq++; ask = null; lostShown = false; app.leave(); if (!app.sim) go('home'); };
  const askLeave = () => question(inLobby() && session().kind === 'host' ? { title: ['关掉房间？', 'Close the room?'], ok: ['关掉', 'Close'], danger: true, onOk: leave } : { title: ['离开比赛？', 'Leave the match?'], text: isOnline() ? undefined : ['这局不会保留。', 'It will not be kept.'], ok: ['离开', 'Leave'], danger: true, onOk: leave });
  /** One step back from wherever we are. `out` = the browser's button, which also has to work during play. */
  function back(out) {
    const page = top();
    if (!page) { if (out && app.sim) app.pause(); return; }
    if (page === 'load') { if (!load.cancel) return; seq++; go('home'); return; }
    if (page === 'ask' && (ask.only || stack.length === 1)) { answer(); return; }
    if (page === 'lobby') { askLeave(); return; }
    if (page === 'pause') { if (out) askLeave(); else app.resume(); return; }
    if (page === 'result') { leave(); return; }
    if (stack.length > 1) pop();
  }
  const answer = () => { const f = ask?.onOk; ask = null; if (stack.length > 1) pop(); f?.(); };
  const guard = createBackGuard(window, () => back(true));

  // ---- starting matches ----
  function errorFor(e) {
    if (e && e.msg && e.msg.zh) return tt(e.msg);
    const s = String((e && (e.code || e.message)) || e || '');
    if (/not.?found|no such|unavailable|404/i.test(s)) return t('没有找到这个房间，请检查房间号', 'No room with that code');
    if (/full/i.test(s)) return t('房间已经满了', 'That room is full');
    if (/version/i.test(s)) return t('双方版本不一致，请刷新页面', 'Game versions differ, reload the page');
    if (/time.?out|network|connect/i.test(s)) return t('连接超时，请检查网络后再试', 'Connection timed out, check your network');
    console.warn('start failed', e);
    return t('没能连上，请稍后再试', 'Could not connect, try again');
  }
  async function start(opt) {
    const token = ++seq;
    lastOpt = opt; lostShown = false; rematchSent = false; state.joinError = ''; wasLobby = false;
    load = opt.mode === 'bots' ? {} : { cancel: true, icon: opt.mode === 'host' ? 'door' : 'enter', text: opt.mode === 'host' ? ['正在开房间', 'Opening the room'] : ['正在进房间', 'Joining the room'] };
    go('load');
    // a cancelled attempt that is still connecting has to finish and be thrown away first
    while (inFlight) await inFlight;
    await motion.painted(); // building a map holds the page up: let the loading page show first
    if (token !== seq) return;
    const attempt = app.start(opt), settled = () => { inFlight = null; };
    inFlight = attempt.then(settled, settled);
    try {
      await attempt;
    } catch (e) {
      if (token !== seq) return;
      if (opt.mode === 'join') { state.joinError = errorFor(e); go('home'); }
      else { go('home'); question({ title: [errorFor(e), errorFor(e)], ok: ['好', 'OK'], only: true }); }
      sound('deny');
      return;
    }
    if (token !== seq) { app.leave(); return; } // cancelled while connecting; app.leave() brings the menu back
    if (inLobby()) { wasLobby = true; app.pause(); app.input?.unlock(); }
  }
  async function gate(intent, run) {
    const a = accountState(app);
    if (a.signedIn) return run();
    if (intent === 'bots' && (a.offline || a.unknown)) {
      const token = ++seq;
      load = { cancel: true, icon: 'user', text: ['正在连账号服务器', 'Contacting the account server'] }; go('load');
      const offline = await probe(app);
      if (token !== seq) return;
      go('home');
      if (offline) { question({ title: ['账号服务器连不上', 'Account server unreachable'], text: ['可以照常打，战绩不会保存。', 'You can still play, unsaved.'], ok: ['直接打', 'Play unsaved'], onOk: run }); return; }
    }
    form.intent = intent; form.error = ''; push('profile'); form.run = run;
  }
  const common = () => ({ rules: state.rules, profile: S.get('profile'), map: mapOf(app, state)?.id });
  const bots = () => gate('bots', () => start({ mode: 'bots', level: state.level, ...common() }));
  const host = () => gate('host', () => start({ mode: 'host', level: state.level, ...common() }));
  function join() {
    const code = readCode(state.code); // a code or a whole invite link
    if (!code) { state.joinError = state.code.trim() ? t('房间号是 5 位字母和数字', 'A room code has 5 letters and digits') : ''; sound('deny'); render(); pageBox.querySelector('[data-f="code"]')?.focus(); return; }
    gate('join', () => start({ mode: 'join', code }));
  }
  const copy = (text, done) => { const fail = () => toast(t('没能复制，房间号是 {c}', 'Could not copy. The code is {c}', { c: roomCode() })); if (!navigator.clipboard) return fail(); navigator.clipboard.writeText(text).then(() => toast(done), fail); };

  function lost(e) {
    if (lostShown || !app.session) return;
    lostShown = true; app.buyMenu?.close(); app.input?.unlock();
    const m = e && e.msg;
    question({ title: m ? [m.zh, m.en] : ['连接断开了', 'Connection lost'], ok: ['回首页', 'Home'], only: true, onOk: leave }, true);
  }
  function watch(s) {
    watched = s;
    // closing our own session must not look like a lost connection, so check again after this turn
    s.on?.('lost', (e) => setTimeout(() => { if (app.session === s) lost(e); }, 0));
    s.on?.('peer', (p) => toast(p.state === 'joined' ? t('{n} 进来了', '{n} joined', { n: p.name }) : t('{n} 走了', '{n} left', { n: p.name })));
  }
  function setLevel(n) { state.level = n; S.set('botLevel', n); if (inLobby()) session().setLevel?.(n); }

  // ---- input ----
  const acts = {
    go: (b) => { form.intent = ''; form.error = ''; push(b.dataset.id); }, back: () => back(), ok: () => answer(),
    lang: () => S.set('lang', getLang() === 'zh' ? 'en' : 'zh'),
    rules: () => { state.rules = state.rules === 'duo' ? 'duel' : 'duo'; S.set('rules', state.rules); },
    map: () => { const l = mapsFor(app, state.rules); state.map = l[(l.indexOf(mapOf(app, state)) + 1) % l.length].id; S.set('map', state.map); },
    cat: (b) => { state.category = b.dataset.id; state.item = ''; }, gun: (b) => { state.item = b.dataset.id; },
    bots, host, rejoin: () => { if (state.rejoin) gate('join', () => start({ mode: 'join', code: state.rejoin })); },
    authmode: (b) => { form.mode = b.dataset.id; form.error = ''; },
    signout: async () => { await app.account.signOut?.(); pop(); },
    unsaved: () => { const run = form.run; pop(); run?.(); },
    resume: () => app.resume(), leave: askLeave,
    begin: () => { session()?.begin?.(); }, sit: (b) => { session()?.sit?.(+b.dataset.id); },
    copylink: () => (roomLink() ? copy(roomLink(), t('链接复制好了', 'Link copied')) : acts.copycode()), copycode: () => copy(roomCode(), t('房间号复制好了', 'Code copied')),
    again: () => { if (!isOnline()) { if (lastOpt) start(lastOpt); else leave(); } else { rematchSent = true; app.buy('rematch'); } },
  };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
    sound('click');
    if (settingsView.act(b.dataset.act, b, el)) { render(); return; }
    const f = acts[b.dataset.act]; if (f) { f(b); render(); }
  });
  el.addEventListener('input', (e) => {
    const f = e.target.dataset.field;
    if (f === 'name' || f === 'pass') form[f] = e.target.value;
    else if (f === 'level') { // repainting under the pointer would end the drag
      setLevel(+e.target.value); const name = t(...LEVELS[state.level]), box = e.target.closest('.fxm-level');
      box.querySelectorAll('i').forEach((x, i) => x.classList.toggle('is-on', i <= state.level)); box.querySelector('.fxm-levelname').textContent = name; e.target.setAttribute('aria-valuetext', name);
    } else if (f === 'code') { const v = e.target.value; state.code = /room=/i.test(v) && readCode(v) ? (e.target.value = readCode(v)) : v.toUpperCase(); state.joinError = ''; }
    else settingsView.input(e.target, el, false);
  });
  el.addEventListener('change', (e) => { if (e.target.dataset.field === 'level' || settingsView.input(e.target, el, true)) render(); });
  el.addEventListener('submit', async (e) => {
    e.preventDefault();
    const kind = e.target.dataset.form;
    if (kind === 'join') { sound('click'); join(); return; }
    if (kind !== 'auth' || form.busy) return;
    form.busy = true; form.error = ''; render();
    const ok = await submitAuth(app, form), run = form.run;
    form.busy = false;
    if (!ok) sound('deny');
    else if (run && top() === 'profile') { pop(); run(); return; }
    render();
  });
  el.addEventListener('pointermove', (e) => { if (el.classList.contains('is-scene')) backdrop.lean(e.clientX / innerWidth - 0.5, e.clientY / innerHeight - 0.5); });
  addEventListener('keydown', (e) => {
    // Tab moves focus while a page is up; do not let the scoreboard take it
    if (e.code === 'Tab' && stack.length) e.stopPropagation();
  }, true);
  addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || settingsView.listening || app.buyMenu?.open) return;
    const page = top(), settledIn = performance.now() - openedAt > 300; // the Esc that freed the pointer opened this page
    if (!page) { if (app.sim && !app.input?.locked) app.pause(); }
    else if (page === 'lobby' || page === 'pause') { if (settledIn) app.resume(); }
    else if (page !== 'result' && page !== 'home') back();
  });
  // pointer lock can be refused (for example right after Esc): a click on the game brings it back
  document.getElementById('view')?.addEventListener('click', () => { if (!stack.length && app.sim && !app.input?.locked && !app.buyMenu?.open) app.resume(); });
  addEventListener('resize', () => { applyScale(); render(); });
  app.account.on?.(() => render());
  app.progress?.on?.(() => render());

  const invite = new URLSearchParams(location.search).get('room');
  if (invite) state.code = readCode(invite) || invite.trim().toUpperCase().slice(0, 12);

  return {
    show() { if (lostShown && ask) go('home', 'ask'); else { ask = null; go('home'); } },
    hide() { if (!lostShown) { ask = null; go(); } const s = app.session; if (s && s.kind === 'local') s.paused = false; },
    pause() {
      if (!app.sim || lostShown) return;
      const over = rulesState().phase === 'over', want = over ? 'result' : inLobby() ? 'lobby' : 'pause';
      if (app.session.kind === 'local' && !over) app.session.paused = true; // a bot match waits for you; online ones run on
      if (stack[0] !== want) go(want); else render();
    },
    /** The loading page, for an owner of the app that builds a match outside start(). */
    loading(on) { if (on) { if (top() !== 'load') { load = {}; go('load'); } } else if (top() === 'load') go(); },
    get page() { return top(); },
    update(dt, ctx) {
      if (top() === 'settings') settingsView.tick(dt, el);
      if (!ctx) return;
      const s = ctx.session, r = ctx.sim.rules.state;
      if (s && s !== watched) watch(s);
      if (s && s.kind === 'guest' && s.status?.state === 'ended') lost(s.status);
      if (lostShown) return;
      // a lock requested just before the page came up can arrive late and would hide the pointer
      if (stack.length && app.input?.locked) app.input.unlock();
      const lobby = inLobby();
      if (r.phase === 'over') { if (stack[0] !== 'result') { app.buyMenu?.close(); go('result'); app.input?.unlock(); } }
      else if (stack[0] === 'result') { rematchSent = false; app.resume(); }
      else if (wasLobby && !lobby) { sound('ready'); app.resume(); } // everyone is here
      else if (!wasLobby && lobby) { app.pause(); app.input?.unlock(); } // the last opponent left
      wasLobby = lobby;
      tick += dt;
      if (tick > 0.2 || !stack.length) { tick = 0; if (!settingsView.listening && !['settings', 'load', 'profile'].includes(top())) render(); }
    },
    // for automated checks: open('home'), open('settings', { page: 'video' }), open('settings', { over: 'pause' }), open('ask', question)
    debug: { open(name, opt = {}) { if (opt.page) settingsView.page = opt.page; if (name === 'ask') ask = opt; form.intent = opt.intent || ''; const base = opt.over || (app.sim ? '' : 'home'); go(...(base && base !== name ? [base, name] : [name])); }, toast },
  };
}
