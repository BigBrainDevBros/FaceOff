// Main menu, pause menu, post-match screen and dialogs. Owner: menu+rules.
import { setLang, getLang } from '../i18n.js';
import { injectStyles } from './styles.js';
import { t, tt, esc, ico, cls, num, paint } from './dom.js';
import { createSettingsView } from './settingsview.js';
import { readCode } from '../net/transport.js';
import { playHtml, LEVELS } from './playview.js';
import { arsenalHtml } from './arsenalview.js';
import { accountState, probe, progressData, shellText, xpBar, profileHtml, signInForm, submitAuth } from './accountview.js';
import { isDevAutoEnabled, isDevAutoActive, toggleDevAuto } from '../client/devauto.js';

const TABS = [['play', ['开始游戏', 'Play']], ['loadout', ['装备库', 'Loadout']], ['profile', ['个人资料', 'Profile']], ['settings', ['设置', 'Settings']]];
const DISCLAIMER = ['玩法灵感来自 CS2，非官方作品，与 Valve 无关；未使用其素材或代码，也未进行逆向，数值参考公开资料。',
  'Gameplay inspired by CS2. Unofficial and not affiliated with Valve; none of its assets or code are used, nothing was reverse engineered, and numbers come from public references.'];
const NEWS = [
  [['重做版上线', 'Rebuilt from scratch'], ['画面、枪械、地图和界面全部重新制作。', 'New visuals, weapons, map and interface.']],
  [['两种手感', 'Two ways to shoot'], ['休闲模式更好上手，竞技模式接近公开数值。', 'Casual is easy to pick up; competitive stays close to public numbers.']],
  [['决斗规则', 'Duel rules'], ['先到 9 分，8 回合后换边，经济系统决定你买什么。', 'First to 9, sides swap after 8, and money decides what you buy.']],
];

export function createMenu(root, app) {
  injectStyles();
  const S = app.settings;
  const el = document.createElement('div'); el.className = 'fxm fx-root is-off'; el.style.display = 'none';
  const layer = () => { const d = document.createElement('div'); el.appendChild(d); return d; };
  const screenBox = layer(), modalBox = layer(), bannerBox = layer(), toastBox = layer();
  root.appendChild(el);

  const state = { category: 'rifle', item: '', level: 1, code: '', joinError: '', map: '' };
  const form = { mode: 'in', name: '', pass: '', error: '', busy: false, intent: '' };
  let screen = 'hidden', tab = 'play', sub = '', modal = null, toastTimer = 0, seq = 0, lastOpt = null, watched = null, lostShown = false, pausedAt = 0, tick = 0, rematchSent = false, inFlight = null;
  const saved = S.get('botLevel'); if (saved >= 0 && saved < LEVELS.length) state.level = saved;

  const sound = (name) => { try { app.audio.ui(name); } catch {} };
  const settingsView = createSettingsView(app, { rerender: () => render(), toast });
  const applyScale = () => document.documentElement.style.setProperty('--fx-ui', String(S.get('uiScale') || 1));
  applyScale();
  S.on((k) => { if (k === 'uiScale') applyScale(); if (k === 'lang') setLang(S.get('lang')); });

  // ---- html ----
  const btn = (act, label, extra = '', kind = '') => `<button type="button" class="${cls('fx-btn', kind)}" data-act="${act}" data-f="${act}" ${extra}>${label}</button>`;

  function sideHtml() {
    const a = accountState(app), p = progressData(app);
    const card = a.signedIn
      ? `<div class="fx-row fx-gap4"><span class="fxm-avatar">${esc([...a.name][0] || '?')}</span><div class="fx-col fx-grow"><span class="fxm-name">${esc(a.name)}</span><span class="fx-over fx-num">${esc(t('等级 {n}', 'Level {n}', { n: p.level }))} · ${esc(t('贝壳 {n}', '{n} shells', { n: shellText(p) }))}</span></div></div><div style="margin-top:var(--fx-s3)">${xpBar(p)}</div>`
      : `<div class="fx-row fx-gap4"><span class="fxm-avatar">${ico('user')}</span><div class="fx-col fx-grow"><span class="fxm-name">${esc(t('未登录', 'Not signed in'))}</span><span class="fx-over">${esc(a.offline ? t('账号服务器连不上', 'Account server unreachable') : t('登录后保存进度', 'Sign in to save progress'))}</span></div></div><div style="margin-top:var(--fx-s3)">${btn('signin', esc(t('登录 / 注册', 'Sign in / register')), '', 'is-sm is-block')}</div>`;
    return `<div class="fx-panel">${card}</div><div class="fx-panel"><h3 class="fx-h3">${esc(t('更新内容', "What's new"))}</h3><ul class="fxm-news" style="margin-top:var(--fx-s3)">${NEWS.map(([h, b]) => `<li><span>${esc(t(...h))}</span><span class="fx-over">${esc(t(...b))}</span></li>`).join('')}</ul></div>`;
  }

  function mainHtml() {
    const a = accountState(app), p = progressData(app);
    const hideSide = tab === 'play' || tab === 'settings';
    const content = tab === 'play' ? playHtml(app, state, NEWS) : tab === 'loadout' ? arsenalHtml(app, state) : tab === 'profile' ? profileHtml(app, form) : settingsView.html();
    return `<div class="fxm-main"><header class="fxm-top"><div class="fxm-wrap"><span class="fxm-brand">${esc(t('对枪', 'FaceOff'))} <b>Next</b></span>
      <nav class="fx-tabs">${TABS.map(([id, l]) => `<button type="button" class="${cls('fx-tab', tab === id && 'is-on')}" data-act="tab" data-id="${id}" data-f="tab-${id}" aria-current="${tab === id}">${esc(t(...l))}</button>`).join('')}</nav>
      <button type="button" class="fx-btn is-ghost is-sm fxm-chipbtn" data-act="tab" data-id="profile" data-f="chip">${ico('user')}<span class="fxm-who">${esc(a.signedIn ? a.name : t('未登录', 'Guest'))}</span>${a.signedIn ? `<span class="fx-chip is-accent">Lv ${p.level}</span>` : ''}</button>
      ${isDevAutoEnabled() ? btn('devauto', 'AUTO', `aria-pressed="${isDevAutoActive()}"`, cls('is-sm fxm-auto-btn', isDevAutoActive() ? 'is-primary' : 'is-ghost')) : ''}
      ${btn('lang', getLang() === 'zh' ? 'EN' : '中文', `aria-label="${esc(t('切换语言', 'Switch language'))}"`, 'is-ghost is-sm')}</div></header>
      <div class="fxm-wrap fxm-body" ${hideSide ? 'style="grid-template-columns:minmax(0,1fr)"' : ''}>${hideSide ? '' : `<aside class="fxm-side" data-scroll="side">${sideHtml()}</aside>`}
      <main class="fxm-content" data-scroll="content-${tab}">${content}</main></div>
      <footer class="fxm-foot"><div class="fxm-wrap"><span>${esc(t(...DISCLAIMER))}</span><a href="../" data-f="classic">${esc(t('旧版 / 僵尸模式', 'Classic version / zombies'))}</a></div></footer></div>`;
  }

  const session = () => app.session;
  const rulesState = () => app.sim && app.sim.rules.state;
  const roomCode = () => { const s = session(); return (s && (s.code || s.room || s.roomCode)) || ''; };
  const roomLink = () => { const s = session(); return (s && (s.link || s.url)) || (roomCode() ? `${location.origin}${location.pathname}?room=${encodeURIComponent(roomCode())}` : ''); };
  const isOnline = () => { const s = session(); return !!s && s.kind !== 'local'; };
  const waitingRoom = () => { const s = session(), r = rulesState(); return !!s && s.kind === 'host' && !!r && r.phase === 'warmup'; };
  const teamScore = () => { const r = rulesState(), me = app.me; if (!r || !me) return ''; return `<div class="fxm-score fx-num"><span style="color:var(--fx-${me.team ? 'b' : 'a'})">${r.score[me.team]}</span><span class="fx-dim">:</span><span style="color:var(--fx-${me.team ? 'a' : 'b'})">${r.score[1 - me.team]}</span></div>`; };

  function pauseHtml() {
    if (sub === 'settings') return `<div class="fxm-shade"><div class="fx-panel is-raised fxm-big"><div class="fxm-head"><h2 class="fx-h2">${esc(t('设置', 'Settings'))}</h2>${btn('pback', `${ico('left')}${esc(t('返回', 'Back'))}`, '', 'is-sm')}</div>${settingsView.html()}</div></div>`;
    const r = rulesState();
    if (waitingRoom()) return `<div class="fxm-shade"><div class="fx-panel is-raised fxm-pause"><h2 class="fx-h2 fxm-center">${esc(r.reason === 'abandoned' ? t('对手离开了', 'Your opponent left') : t('房间已创建', 'Room created'))}</h2>
      <span class="fx-over fxm-center">${esc(t('把房间号或链接发给朋友', 'Send the code or the link to your friend'))}</span><div class="fxm-roomcode">${esc(roomCode() || '……')}</div><div class="fxm-link">${esc(roomLink())}</div>
      <div class="fx-row fx-center">${btn('copylink', `${ico('link')}${esc(t('复制链接', 'Copy link'))}`)}${btn('copycode', `${ico('copy')}${esc(t('复制房间号', 'Copy code'))}`)}</div>
      <div class="fx-row fx-center"><span class="fx-spin"></span><span class="fx-dim">${esc(t('等待对手加入…', 'Waiting for an opponent…'))}</span></div>
      ${btn('resume', esc(t('进场热身', 'Warm up while waiting')), '', 'is-primary is-lg is-block')}${btn('psettings', esc(t('设置', 'Settings')), '', 'is-block')}${btn('quit', esc(t('解散房间', 'Close the room')), '', 'is-danger is-block')}</div></div>`;
    return `<div class="fxm-shade"><div class="fx-panel is-raised fxm-pause"><h2 class="fx-h2 fxm-center">${esc(t('游戏菜单', 'Game menu'))}</h2>${r && r.phase !== 'warmup' ? `${teamScore()}<span class="fx-over fxm-center fx-num">${esc(t('第 {n} 回合 · 先到 {w} 分', 'Round {n} · first to {w}', { n: r.round, w: app.sim.rules.config?.winAt ?? 9 }))}</span>` : ''}
      ${reconnecting() ? `<span class="fxm-err fxm-center">${esc(reconnecting())}</span>` : ''}
      ${isOnline() ? `<span class="fx-hint fxm-center">${esc(t('联机对局不会暂停', 'An online match does not pause'))}${roomCode() ? ` · ${esc(t('房间号', 'Room'))} ${esc(roomCode())}` : ''}</span>` : ''}
      ${isDevAutoEnabled() && !isOnline() ? btn('devauto', 'AUTO', `aria-pressed="${isDevAutoActive()}"`, cls('is-block', isDevAutoActive() ? 'is-primary' : '')) : ''}
      ${btn('resume', `${ico('play')}${esc(t('继续游戏', 'Resume'))}`, '', 'is-primary is-lg is-block')}${btn('psettings', `${ico('settings')}${esc(t('设置', 'Settings'))}`, '', 'is-block')}
      ${btn('leave', `${ico('exit')}${esc(t('离开比赛', 'Leave match'))}`, '', 'is-danger is-block')}</div></div>`;
  }

  function postHtml() {
    const r = rulesState(), me = app.me; if (!r || !me) return '';
    const won = r.winner === me.team, list = [...app.sim.players.values()].sort((a, b) => (b.id === me.id) - (a.id === me.id));
    const mvp = app.sim.players.get(r.mvp), a = accountState(app), p = progressData(app), last = a.signedIn && p.history?.[p.history.length - 1];
    const rows = list.map((q) => `<tr class="${q.id === me.id ? 'is-me' : ''}"><td><span class="fx-chip ${q.team ? 'is-b' : 'is-a'}">${esc(q.name)}</span></td><td class="fx-num">${q.stats.kills}</td><td class="fx-num">${q.stats.deaths}</td><td class="fx-num">${num(q.stats.damage)}</td><td class="fx-num">${q.stats.kills ? Math.round((q.stats.headshots / q.stats.kills) * 100) : 0}%</td><td class="fx-num">${q.stats.mvps}</td></tr>`).join('');
    const asked = rematchSent || r.rematch.includes(me.id), local = !isOnline(), gone = list.length < 2;
    return `<div class="fxm-shade"><div class="fx-panel is-raised fxm-post" data-scroll="post"><h2 class="fx-title fxm-center ${won ? 'fx-accent-t' : ''}">${esc(won ? t('胜利', 'Victory') : t('失败', 'Defeat'))}</h2>${teamScore()}
      ${mvp ? `<span class="fx-dim fxm-center">${ico('star')} ${esc(t('本场 MVP：{n}', 'Match MVP: {n}', { n: mvp.name }))}</span>` : ''}
      <table class="fx-table"><tr><th>${esc(t('玩家', 'Player'))}</th><th class="fx-num">${esc(t('击倒', 'Kills'))}</th><th class="fx-num">${esc(t('阵亡', 'Deaths'))}</th><th class="fx-num">${esc(t('伤害', 'Damage'))}</th><th class="fx-num">${esc(t('爆头率', 'HS %'))}</th><th class="fx-num">MVP</th></tr>${rows}</table>
      ${a.signedIn ? `<div class="fx-panel fx-col"><div class="fx-row fx-between"><span>${esc(t('等级 {n}', 'Level {n}', { n: p.level }))}</span><span class="fx-num">${last && last.dr ? `<span class="${last.dr > 0 ? 'fx-good-t' : 'fx-bad-t'}">${esc(t('段位分', 'Rating'))} ${last.dr > 0 ? '+' : ''}${last.dr}</span> · ` : ''}${esc(t('贝壳 {n}', '{n} shells', { n: shellText(p) }))}</span></div>${xpBar(p)}</div>`
    : `<span class="fx-hint fxm-center">${esc(t('未登录，本场不保存到账号', 'Not signed in: this match is not saved to an account'))}</span>`}
      <div class="fxm-btns">${btn('home', `${ico('home')}${esc(t('返回主菜单', 'Main menu'))}`)}${btn('again', `${ico('refresh')}${esc(asked && !local ? t('等待对手同意…', 'Waiting for your opponent…') : t('再来一局', 'Play again'))}`, gone && !local ? 'disabled' : '', 'is-primary')}</div></div></div>`;
  }

  function modalHtml() {
    const m = modal; if (!m) return '';
    const box = (body) => `<div class="fx-modal" role="dialog" aria-modal="true"><div class="fx-modal-box fx-col fx-gap4">${body}</div></div>`;
    if (m.type === 'auth') return box(signInForm(app, form, true));
    if (m.type === 'busy') return box(`<div class="fx-row fx-center"><span class="fx-spin"></span><span>${esc(t(...m.text))}</span></div><div class="fxm-btns">${btn('cancel', esc(t('取消', 'Cancel')))}</div>`);
    return box(`<h2 class="fx-h2">${esc(t(...m.title))}</h2><span class="fx-dim">${esc(t(...m.text))}</span><div class="fxm-btns">${m.type === 'confirm' ? btn('close', esc(t('取消', 'Cancel')), 'data-auto="1"') : ''}${btn('ok', esc(t(...m.ok)), m.type === 'info' ? 'data-auto="1"' : '', m.danger ? 'is-danger' : 'is-primary')}</div>`);
  }

  const reconnecting = () => { const st = session()?.status; return st && st.state === 'reconnecting' ? t('连接中断，正在重连…（{n} 秒）', 'Connection dropped, reconnecting… ({n} s)', { n: st.left }) : ''; };
  function bannerHtml() {
    if (screen !== 'hidden' || !app.sim || app.buyMenu?.open) return '';
    if (reconnecting()) return `<div class="fxm-banner">${esc(reconnecting())}</div>`;
    const r = rulesState(), locked = app.input?.locked, auto = /[?&]auto\b/.test(location.search);
    if (waitingRoom()) return `<div class="fxm-banner">${esc(r.reason === 'abandoned' ? t('对手离开了', 'Your opponent left') : t('等待对手加入', 'Waiting for an opponent'))} · ${esc(t('房间号', 'Room'))} <b class="fx-accent-t">${esc(roomCode())}</b><div class="fx-over">${esc(locked ? t('按 Esc 复制邀请链接', 'Press Esc to copy the invite link') : t('点击画面开始热身', 'Click to warm up'))}</div></div>`;
    return !locked && !auto && r && r.phase !== 'over' ? `<div class="fxm-banner">${esc(t('点击画面进入游戏（Esc 打开菜单）', 'Click to play (Esc for the menu)'))}</div>` : '';
  }

  // ---- render ----
  let shownModal = null;
  function render() {
    const banner = bannerHtml();
    el.style.display = screen === 'hidden' && !modal && !banner && !toastBox.firstChild ? 'none' : '';
    el.classList.toggle('is-off', screen === 'hidden' && !modal);
    paint(screenBox, screen === 'main' ? mainHtml() : screen === 'pause' ? pauseHtml() : screen === 'post' ? postHtml() : '');
    const painted = paint(modalBox, modalHtml());
    paint(bannerBox, banner);
    if (painted && modal && shownModal !== modal) modalBox.querySelector('[data-auto], input, button')?.focus();
    shownModal = modal;
    settingsView.draw(el);
  }
  function toast(text) {
    toastBox.innerHTML = `<div class="fx-toast fx-in" role="status">${esc(text)}</div>`; clearTimeout(toastTimer);
    el.style.display = '';
    toastTimer = setTimeout(() => { toastBox.innerHTML = ''; render(); }, 2600);
  }
  // the HUD has its own end-of-match board; the two must not be on top of each other
  let hudHidden = false;
  const hideHud = (v) => { if (v === hudHidden) return; hudHidden = v; if (v || app.sim) app.hud?.setVisible(!v); };
  function setScreen(s) {
    screen = s; sub = ''; settingsView.cancelListen(); hideHud(s === 'post');
    if (s === 'hidden' && document.activeElement && el.contains(document.activeElement)) document.activeElement.blur();
    render();
  }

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
    lastOpt = opt; lostShown = false; rematchSent = false; state.joinError = '';
    if (opt.mode !== 'bots') { modal = { type: 'busy', text: opt.mode === 'host' ? ['正在创建房间…', 'Creating the room…'] : ['正在加入房间…', 'Joining the room…'] }; render(); }
    // a cancelled attempt that is still connecting has to finish and be thrown away first
    while (inFlight) await inFlight;
    if (token !== seq) return;
    const attempt = app.start(opt), settled = () => { inFlight = null; };
    inFlight = attempt.then(settled, settled);
    try {
      await attempt;
    } catch (e) {
      if (token !== seq) return;
      modal = null; screen = 'main';
      if (opt.mode === 'join') { state.joinError = errorFor(e); render(); }
      else { modal = { type: 'info', title: ['没能开始', 'Could not start'], text: [errorFor(e), errorFor(e)], ok: ['知道了', 'OK'] }; render(); }
      sound('deny');
      return;
    }
    if (token !== seq) { app.leave(); return; } // cancelled while connecting; app.leave() brings the menu back
    if (waitingRoom()) { app.pause(); app.input?.unlock(); }
  }
  async function gate(intent, run) {
    const a = accountState(app);
    if (a.signedIn) return run();
    if (intent === 'bots' && (a.offline || a.unknown)) {
      const token = ++seq;
      modal = { type: 'busy', text: ['正在连接账号服务器…', 'Contacting the account server…'] }; render();
      const offline = await probe(app);
      if (token !== seq) return;
      if (offline) { modal = { type: 'confirm', title: ['账号服务器连不上', 'Account server unreachable'], text: ['本局可以照常打，但战绩和贝壳不会保存。', 'You can still play, but nothing will be saved.'], ok: ['开始（不保存）', 'Play unsaved'], onOk: run }; render(); return; }
    }
    openAuth(intent, run);
  }
  function openAuth(intent, run) { form.intent = intent; form.error = ''; modal = { type: 'auth', run }; render(); }

  const bots = () => gate('bots', () => start({ mode: 'bots', level: state.level, profile: S.get('profile'), map: state.map || undefined }));
  const host = () => gate('host', () => start({ mode: 'host', profile: S.get('profile'), map: state.map || undefined }));
  function join() {
    const code = readCode(state.code); // a code or a whole invite link
    if (!code) { state.joinError = state.code.trim() ? t('房间号是 5 位字母和数字', 'A room code has 5 letters and digits') : t('请先输入房间号', 'Enter a room code first'); sound('deny'); render(); return; }
    gate('join', () => start({ mode: 'join', code, map: state.map || undefined }));
  }
  const leave = () => { seq++; modal = null; lostShown = false; app.leave(); };
  const copy = (text, done) => { const fail = () => toast(t('复制失败，请手动选中复制', 'Copy failed, select the text instead')); if (!navigator.clipboard) return fail(); navigator.clipboard.writeText(text).then(() => toast(done), fail); };

  function lost(e) {
    if (lostShown || !app.session) return;
    lostShown = true; app.buyMenu?.close(); app.input?.unlock();
    const m = e && e.msg;
    modal = { type: 'info', title: ['连接已断开', 'Connection lost'], text: m ? [m.zh, m.en] : ['和对手的连接中断了。', 'The connection to your opponent dropped.'], ok: ['返回主菜单', 'Main menu'], onOk: leave };
    render();
  }
  function watch(s) {
    watched = s;
    // closing our own session must not look like a lost connection, so check again after this turn
    s.on?.('lost', (e) => setTimeout(() => { if (app.session === s) lost(e); }, 0));
    s.on?.('peer', (p) => toast(p.state === 'joined' ? t('{n} 加入了房间', '{n} joined the room', { n: p.name }) : t('{n} 离开了房间', '{n} left the room', { n: p.name })));
  }

  // ---- input ----
  const acts = {
    tab: (b) => { tab = b.dataset.id; settingsView.cancelListen(); },
    lang: () => S.set('lang', getLang() === 'zh' ? 'en' : 'zh'),
    profile: (b) => S.set('profile', b.dataset.id),
    level: (b) => { state.level = +b.dataset.id; S.set('botLevel', state.level); },
    map: (b) => { state.map = b.dataset.id; },
    cat: (b) => { state.category = b.dataset.id; state.item = ''; },
    gun: (b) => { state.item = b.dataset.id; },
    bots, host,
    signin: () => openAuth('', null),
    authmode: (b) => { form.mode = b.dataset.id; form.error = ''; },
    signout: async () => { await app.account.signOut?.(); },
    unsaved: () => { const run = modal?.run; modal = null; run?.(); },
    close: () => { modal = null; },
    cancel: () => { seq++; modal = null; },
    ok: () => { const f = modal?.onOk; modal = null; f?.(); },
    resume: () => app.resume(),
    psettings: () => { sub = 'settings'; },
    pback: () => { sub = ''; settingsView.cancelListen(); },
    leave: () => { modal = { type: 'confirm', title: ['离开比赛？', 'Leave the match?'], text: isOnline() ? ['对手会看到你离开。', 'Your opponent will see you leave.'] : ['本局进度不会保留。', 'This match will not be kept.'], ok: ['离开', 'Leave'], danger: true, onOk: leave }; },
    quit: () => { modal = { type: 'confirm', title: ['解散房间？', 'Close the room?'], text: ['房间号会失效。', 'The room code will stop working.'], ok: ['解散', 'Close'], danger: true, onOk: leave }; },
    copylink: () => copy(roomLink(), t('邀请链接已复制', 'Invite link copied')),
    copycode: () => copy(roomCode(), t('房间号已复制', 'Room code copied')),
    home: leave,
    devauto: () => { toggleDevAuto(); },
    again: () => { if (!isOnline()) { if (lastOpt) start(lastOpt); else leave(); } else { rematchSent = true; app.buy('rematch'); } },
  };
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
    const name = b.dataset.act;
    sound('click');
    if (settingsView.act(name, b, el)) { render(); return; }
    const f = acts[name]; if (f) { f(b); render(); }
  });
  el.addEventListener('input', (e) => {
    const f = e.target.dataset.field;
    if (f === 'name' || f === 'pass') form[f] = e.target.value;
    else if (f === 'code') { const v = e.target.value; state.code = /room=/i.test(v) && readCode(v) ? (e.target.value = readCode(v)) : v.toUpperCase(); state.joinError = ''; }
    else settingsView.input(e.target, el, false);
  });
  el.addEventListener('change', (e) => { if (settingsView.input(e.target, el, true)) render(); });
  el.addEventListener('submit', async (e) => {
    e.preventDefault();
    const kind = e.target.dataset.form;
    if (kind === 'join') { sound('click'); join(); return; }
    if (kind !== 'auth' || form.busy) return;
    const m = modal;
    form.busy = true; form.error = ''; render();
    const ok = await submitAuth(app, form);
    form.busy = false;
    if (!ok) sound('deny');
    else if (m && modal === m) { modal = null; render(); m.run?.(); return; }
    render();
  });
  addEventListener('keydown', (e) => {
    // Tab moves focus while a menu is open; do not let the scoreboard take it
    if (e.code === 'Tab' && (screen !== 'hidden' || modal)) e.stopPropagation();
  }, true);
  addEventListener('keydown', (e) => {
    if (e.code !== 'Escape' || settingsView.listening || app.buyMenu?.open) return;
    if (modal) { if (modal.type === 'busy') seq++; if (modal.type !== 'info') { modal = null; render(); } }
    else if (screen === 'pause') { if (sub) { sub = ''; render(); } else if (performance.now() - pausedAt > 300) app.resume(); }
    else if (screen === 'hidden' && app.sim && !app.input?.locked) app.pause();
  });
  // pointer lock can be refused (for example right after Esc): a click on the game brings it back
  document.getElementById('view')?.addEventListener('click', () => { if (screen === 'hidden' && !modal && app.sim && !app.input?.locked && !app.buyMenu?.open) app.resume(); });
  app.account.on?.(() => render());
  app.progress?.on?.(() => render());

  const invite = new URLSearchParams(location.search).get('room');
  if (invite) state.code = readCode(invite) || invite.trim().toUpperCase().slice(0, 12);

  return {
    show() { if (!lostShown) modal = null; hudHidden = false; screen = 'main'; sub = ''; settingsView.cancelListen(); render(); },
    hide() { modal = lostShown ? modal : null; setScreen('hidden'); const s = app.session; if (s && s.kind === 'local') s.paused = false; },
    pause() {
      if (!app.sim) return;
      pausedAt = performance.now();
      const over = rulesState().phase === 'over';
      if (app.session.kind === 'local' && !over) app.session.paused = true; // a bot match waits for you; online ones run on
      if (screen !== (over ? 'post' : 'pause')) setScreen(over ? 'post' : 'pause'); else render();
      screenBox.querySelector('[data-f="resume"]')?.focus();
    },
    update(dt, ctx) {
      if (screen === 'main' || sub === 'settings') settingsView.tick(dt, el);
      if (!ctx) return;
      const s = ctx.session, r = ctx.sim.rules.state;
      if (s && s !== watched) watch(s);
      if (s && s.kind === 'guest' && s.status?.state === 'ended') lost(s.status);
      // a lock requested just before the menu came up can arrive late and would hide the pointer
      if ((screen === 'pause' || screen === 'post') && app.input?.locked) app.input.unlock();
      if (r.phase === 'over' && screen !== 'post' && !lostShown) { app.buyMenu?.close(); modal = null; setScreen('post'); app.input?.unlock(); screenBox.querySelector('[data-f="again"]')?.focus(); }
      else if (r.phase !== 'over' && screen === 'post') { rematchSent = false; app.resume(); }
      // the opponent arrived while the room screen was up
      else if (screen === 'pause' && !sub && s.kind === 'host' && r.phase === 'freeze' && screenBox.querySelector('.fxm-roomcode')) { toast(t('对手已加入', 'Your opponent joined')); sound('ready'); app.resume(); }
      tick += dt;
      if (tick > 0.2 || screen === 'hidden') { tick = 0; if (!settingsView.listening && sub !== 'settings') render(); }
    },
    // for automated checks
    debug: {
      open(name, opt) { if (name === 'main') { screen = 'main'; tab = opt?.tab || 'play'; modal = null; if (opt?.page) settingsView.page = opt.page; } else if (name === 'modal') modal = opt; else if (name === 'auth') { modal = null; openAuth(opt?.intent || 'host', null); } else { screen = name; hideHud(name === 'post'); sub = opt?.sub || ''; if (opt?.page) settingsView.page = opt.page; } render(); },
      toast,
    },
  };
}
