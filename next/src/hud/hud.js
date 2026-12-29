// In-game HUD. Everything is written only when its value changes; per-frame work is limited to transforms and opacity. Owner: ui+audio.
import { injectTheme } from '../ui/theme.css.js';
import { icon } from '../ui/icons.js';
import { HUD_CSS } from './hud.css.js';
import { drawCrosshair } from './crosshair.js';
import { weaponIcon, weaponName, kindOfWeapon, onIcons, isNade } from './weaponicon.js';
import { fmtTime, initials, hudScale, spreadPx, pxPerTan, hitAngle, flashAlpha, createLedger, REASON, calloutAt, hsPct } from './model.js';
import { createRadar, RADAR } from './radar.js';
import * as combat from '../sim/combat.js';
import * as grenades from '../sim/grenades.js';
import * as weaponTable from '../sim/weapons.js';
import { t, tt, setLang } from '../i18n.js';
import { clamp, eyeHeight } from '../shared.js';
import { isDevAutoEnabled, isDevAutoActive, toggleDevAuto } from '../client/devauto.js';
export { drawCrosshair } from './crosshair.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const ico = (n) => `<span class="h-ico">${icon(n)}</span>`, gun = (id) => `<span class="h-gun">${weaponIcon(id)}</span>`;
const pick = (m, k) => m[k], spreadInfo = pick(combat, 'crosshairOf'), statsFor = weaponTable.statsFor, smokeDensity = pick(grenades, 'smokeDensity');
const known = (id) => !!(statsFor(id, 'casual') || isNade(id));
const keyLabel = (code) => ({ Space: t('空格', 'Space'), Mouse0: t('左键', 'LMB'), Mouse2: t('右键', 'RMB') })[code] || String(code || '').replace(/^Key|^Digit/, '') || '-';
const FEED_TIME = 6, CHAT_TIME = 9;

export function createHud(root, settings) {
  injectTheme();
  if (!document.getElementById('hud-css')) { const s = document.createElement('style'); s.id = 'hud-css'; s.textContent = HUD_CSS; document.head.appendChild(s); }
  const el = document.createElement('div'); el.className = 'hud'; el.lang = 'zh';
  el.innerHTML = `
<div class="h-full h-tint" data-r="tint"></div><div class="h-full h-low" data-r="low"></div><div class="h-full h-vig" data-r="vig"></div>
<div class="h-scope" data-r="scope"><div class="s-mask"></div><div class="s-soft" data-r="scopeSoft"></div>
<svg viewBox="-500 -500 1000 1000"><g data-r="scopeLines" stroke="#050607" fill="none"><path stroke-width="1.6" d="M-500 0H-14M14 0H500M0-500V-14M0 14V500"/><path stroke-width="7" d="M-500 0H-230M230 0H500M0 500V230"/><path stroke-width="1.6" d="M-60-9V9M-110-9V9M-160-9V9M60-9V9M110-9V9M160-9V9M-9 60H9M-9 110H9M-9 160H9"/></g><circle r="2.6" fill="#d4412f"/><g class="s-blur" data-r="scopeBlur" stroke="#050607" opacity=".5"><path stroke-width="9" d="M-500 0H500M0-500V500"/><path stroke-width="4" d="M-500 0H500M0-500V500"/></g></svg></div>
<div class="h-full h-white" data-r="white"></div><canvas class="h-full h-after" data-r="after" width="320" height="180"></canvas>
<canvas class="h-cross" data-r="cross"></canvas><div class="h-arcs" data-r="arcs"></div><div class="h-hit" data-r="hit"><b></b><b></b><b></b><b></b></div>
<div class="h-z" data-r="z">
 <div class="h-top" data-r="top" data-box="top"><div class="t-faces is-l" data-r="faceL"></div><div class="t-score" data-r="scoreL"></div><div class="t-clock" data-r="clock"></div><div class="t-score" data-r="scoreR"></div><div class="t-faces" data-r="faceR"></div>
  <div class="t-pips is-l" data-r="pipsL"></div><div class="t-phase" data-r="phase"></div><div class="t-pips is-r" data-r="pipsR"></div></div>
 <div class="h-tl" data-r="tl"><canvas class="h-radar" data-r="radar" data-box="radar"></canvas><div class="p-info" data-box="top-left"><div class="p-place" data-r="place"></div><div class="p-money" data-r="money"></div><div class="p-buy" data-r="buy"></div><div class="p-net" data-r="net"></div></div></div>
 <div class="h-feed" data-r="feed" data-box="feed"></div>
 <div class="h-chatbox" data-box="chat"><div class="h-chat" data-r="chat"></div><input class="fx-input h-say h-off" data-r="say" maxlength="120"></div>
 <div class="h-bl" data-r="bl" data-box="vitals"><div class="v-box" data-r="hpBox">${ico('health')}<div class="v-num" data-r="hp"></div><div class="v-bar"><i data-r="hpBar"></i></div></div>
  <div class="v-box is-ar" data-r="arBox"><span data-r="arIco">${ico('armor')}</span><div class="v-num" data-r="ar"></div><div class="v-bar"><i data-r="arBar"></i></div></div></div>
 <div class="h-br" data-r="br" data-box="weapons"><div class="w-list" data-r="list"></div>
  <div class="a-box" data-r="ammo"><div class="a-name" data-r="wName"></div><div class="a-line"><span class="a-mag" data-r="mag"></span><span class="a-res" data-r="res"></span></div><div class="a-bar"><i data-r="magBar"></i></div></div></div>
 <div class="h-hint" data-r="hint" data-box="hint"></div>
 <div class="h-banner" data-r="banner" data-box="banner"></div>
 <div class="h-death" data-r="death" data-box="death"></div>
 <div class="h-spec" data-r="spec" data-box="spectate"></div>
 <div class="h-board" data-r="board" data-box="board"></div>
 <button type="button" class="fx-btn is-sm is-ghost h-auto" data-r="devAuto" aria-label="AUTO" aria-pressed="false" hidden>AUTO</button>
</div>`;
  root.appendChild(el);
  const $ = {}; for (const n of el.querySelectorAll('[data-r]')) $[n.dataset.r] = n;
  const syncAuto = () => {
    const b = $.devAuto; if (!b) return;
    const allowed = isDevAutoEnabled(), on = allowed && isDevAutoActive();
    b.hidden = !allowed; b.classList.toggle('is-primary', on); b.classList.toggle('is-ghost', !on); b.setAttribute('aria-pressed', on ? 'true' : 'false');
  };
  if ($.devAuto) $.devAuto.addEventListener('click', (e) => { e.stopPropagation(); toggleDevAuto(); syncAuto(); });
  syncAuto();
  if (typeof addEventListener === 'function') addEventListener('bb:dev-ready', () => {
    syncAuto();
    if (globalThis.BB && globalThis.BB.dev && typeof globalThis.BB.dev.onChange === 'function') globalThis.BB.dev.onChange(syncAuto);
  });
  const radar = createRadar($.radar);
  // cached writers: nothing touches the DOM unless the value is new
  const V = new Map(); let W = 0, H = 0, dpr = 1, scale = 1, visible = true, dirty = true;
  const put = (k, prop, v, f) => { const id = k + prop; if (V.get(id) === v) return false; V.set(id, v); f($[k], v); return true; };
  const text = (k, v) => put(k, 't', v, (n) => { n.textContent = v; });
  const html = (k, key, make) => put(k, 'h', key, (n) => { n.innerHTML = make(); });
  const show = (k, on) => put(k, 's', !!on, (n) => n.classList.toggle('h-off', !on));
  const cls = (k, c, on) => put(k, 'c' + c, !!on, (n) => n.classList.toggle(c, !!on));
  const tf = (k, v) => put(k, 'x', v, (n) => { n.style.transform = v; });
  const alpha = (k, a) => put(k, 'o', a < 0.004 ? 0 : Math.round(a * 250) / 250, (n, v) => { n.style.opacity = v; n.style.visibility = v ? 'visible' : 'hidden'; });

  function layout() {
    W = el.clientWidth || innerWidth; H = el.clientHeight || innerHeight; dpr = devicePixelRatio || 1; scale = hudScale(W, H, settings.get('uiScale'));
    const wide = Math.min(W, H * 21 / 9); // keep the corners in sight on very wide screens
    $.z.style.zoom = scale; $.z.style.width = wide / scale + 'px'; radar.resize(Math.round(RADAR.size * scale * dpr)); $.arcs.style.transform = $.hit.style.transform = `scale(${scale})`; xKey = '';
  }
  const invalidate = () => { V.clear(); xKey = ''; dirty = true; for (const k of ['tint', 'low', 'vig', 'white', 'after']) { $[k].style.opacity = 0; $[k].style.visibility = 'hidden'; } feedNodes(); };
  addEventListener('resize', () => { dirty = true; });
  if (settings.on) settings.on((k) => { if (k === 'lang') { setLang(settings.get('lang')); invalidate(); } dirty = true; });
  onIcons(() => { V.delete('listh'); feedNodes(); });

  // scoreboard key
  let board = false; const bind = (a, d) => ((settings.get('binds') || {})[a] ?? d);
  const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target && e.target.tagName);
  addEventListener('keydown', (e) => { if (visible && e.code === bind('scoreboard', 'Tab') && !typing(e)) { board = true; e.preventDefault(); } });
  addEventListener('keyup', (e) => { if (e.code === bind('scoreboard', 'Tab')) board = false; }); addEventListener('blur', () => { board = false; });

  // chat entry (online matches): the key opens a line, Enter sends it, Escape closes it. Key presses stay inside the field.
  let session = null; const say = $.say, sayOpen = (on) => { say.classList.toggle('h-off', !on); if (on) { say.value = ''; say.placeholder = t('输入消息，回车发送', 'Message, Enter to send'); say.focus(); } else say.blur(); };
  addEventListener('keydown', (e) => { if (visible && !e.repeat && e.code === bind('chat', 'Enter') && !typing(e) && session && session.chat && document.pointerLockElement) { e.preventDefault(); sayOpen(true); } });
  say.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.isComposing) return; if (e.key === 'Enter') { const s = say.value.trim(); if (s && session && session.chat) session.chat(s); } if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); sayOpen(false); } });
  say.addEventListener('blur', () => say.classList.add('h-off'));

  // ---- state fed by events ----
  const ledger = createLedger(); let feed = [], chat = [], history = [], banner = null, death = null, over = null, now = 0, flash = null, low = 0, vig = 0, lastSlot = -1, lastWeapon = '', slotAt = -9, reload = null, moneyShown = null, moneyMsg = null, notice = null, meTeam = -1, target = 0;
  const reset = () => { radar.reset(); ledger.reset(); feed = []; chat = []; history = []; banner = death = over = flash = reload = moneyMsg = notice = null; vig = 0; moneyShown = null; meTeam = -1; feedNodes(); chatNodes(); };
  const nameOf = (ctx, id) => { const p = ctx.sim.players.get(id); return p ? p.name : '?'; };
  const side = (team) => (team === 1 ? 'is-b' : 'is-a');

  const arcs = [0, 1, 2, 3].map(() => { const i = document.createElement('i'); i.innerHTML = '<svg viewBox="-100 -100 200 200"><path d="M-30-80A86 86 0 0 1 30-80Q0-85-30-80Z" fill="#e2432e" stroke="#e2432e" stroke-width="1.6" stroke-linejoin="round"/></svg>'; $.arcs.appendChild(i); return { n: i, until: 0, dir: null, dmg: 0 }; });
  function addArc(e) { const a = arcs.reduce((m, x) => (x.until < m.until ? x : m)); a.until = now + 1.1; a.dir = e.dir; a.dmg = e.dmg; }
  let hitAnim = null;
  function hitMark(kind) {
    if (settings.get('hitMarker') === false || !$.hit.animate) return;
    $.hit.className = 'h-hit' + (kind ? ' is-' + kind : ''); if (hitAnim) hitAnim.cancel();
    const s = scale, big = kind === 'kill' ? 1.35 : kind === 'head' ? 1.2 : 1.08;
    hitAnim = $.hit.animate([{ opacity: 0.95, transform: `scale(${s * big})` }, { opacity: 0.9, transform: `scale(${s})`, offset: 0.35 }, { opacity: 0, transform: `scale(${s})` }], { duration: kind === 'kill' ? 420 : kind === 'head' ? 300 : 190, easing: 'ease-out' });
  }
  function grabAfterImage() { // runs right after this frame was drawn, while the picture is still in the canvas
    const src = document.getElementById('view'); if (!src) return;
    queueMicrotask(() => { try { $.after.getContext('2d').drawImage(src, 0, 0, 320, 180); } catch {} });
  }

  function feedNodes() {
    const f = $.feed; f.textContent = '';
    for (const e of feed) { const d = document.createElement('div'); d.className = 'f-row' + (e.mine ? ' is-mine' : e.dead ? ' is-dead' : ''); d.innerHTML = (e.by ? `<span class="n ${e.byC}">${esc(e.by)}</span>` : '') + (e.assist ? `<span class="h-dim">+</span><span class="n ${e.byC}">${esc(e.assist)}</span>` : '') + (e.flash ? ico('blindkill') : '') + (e.weapon ? gun(e.weapon) : ico('skull')) + (e.noscope ? ico('noscope') : '') + (e.smoke ? ico('smokekill') : '') + (e.wall ? ico('wallbang') : '') + (e.head ? ico('headshot') : '') + `<span class="n ${e.idC}">${esc(e.id)}</span>`; f.appendChild(d); e.n = d; }
  }
  function chatNodes() { $.chat.textContent = ''; for (const c of chat) { const d = document.createElement('div'); d.innerHTML = `<b class="${c.c}">${esc(c.name)}</b>${t('：', ': ')}`; d.append(c.text); $.chat.appendChild(d); c.n = d; } }

  function onEvent(e, ctx) {
    now = ctx.now; const me = ctx.meId, P = ctx.sim.players; radar.onEvent(e, ctx);
    if (e.t === 'hurt') {
      ledger.hurt(e, me);
      if (e.by === me && e.id !== me) hitMark(e.kill ? 'kill' : e.group === 'head' ? 'head' : '');
      if (e.id === me) { vig = Math.min(1, vig + 0.25 + e.dmg / 90); if (e.dir && e.by && e.by !== me && e.weapon !== 'fire') addArc(e); }
    } else if (e.t === 'death') {
      const v = P.get(e.id), k = P.get(e.by), a = P.get(e.assist), suicide = !k || e.by === e.id;
      feed.push({ by: suicide ? '' : k.name, byC: k && side(k.team), id: v ? v.name : '?', idC: v && side(v.team), assist: a && a.name, weapon: known(e.weapon) ? e.weapon : '', head: e.head, wall: e.wall, smoke: e.smoke, noscope: e.noscope, flash: e.blind || e.flash, mine: e.by === me && !suicide, dead: e.id === me, until: now + FEED_TIME + (e.by === me || e.id === me ? 3 : 0) });
      if (feed.length > 5) feed.shift(); feedNodes();
      if (e.id === me) { const r = ledger.rows().get(e.by) || { given: 0, givenHits: 0, taken: 0, takenHits: 0 }; death = { by: suicide ? null : k.name, team: k && k.team, weapon: e.weapon, head: e.head, hp: k && Math.max(0, k.hp), ...r, at: now }; }
    } else if (e.t === 'reload' && e.id === me) reload = { from: now, dur: e.dur, weapon: e.weapon };
    else if ((e.t === 'draw' || e.t === 'reloadcancel') && e.id === me) reload = null;
    else if (e.t === 'blind' && e.id === me) { flash = { from: now, dur: e.dur, amount: e.amount ?? 1 }; if (settings.get('darkFlash') !== true) grabAfterImage(); }
    else if (e.t === 'roundend') {
      const mine = P.get(me), win = mine && e.winner === mine.team, mvp = P.get(e.mvp || ctx.sim.rules.state.mvp);
      history.push({ team: e.winner, reason: e.reason });
      banner = { win, draw: e.winner < 0, reason: e.reason, mvp: mvp && mvp.name, sum: ledger.total(), until: now + 6 }; notice = null;
    } else if (e.t === 'sideswap') { for (const h of history) if (h.team >= 0) h.team = 1 - h.team; notice = { zh: '半场结束，双方换边', en: 'Half time, switching sides', until: now + 6 }; }
    else if (e.t === 'phase') {
      if (e.phase === 'freeze') { ledger.reset(); banner = death = over = flash = reload = null; vig = 0; for (const a of arcs) a.until = 0; feed = feed.filter((x) => x.until > now + 3); feedNodes(); if (e.round <= 1) history = []; }
      if (e.phase === 'live') notice = { zh: '回合开始', en: 'Round start', until: now + 1.6 };
      if (e.phase === 'warmup') { banner = death = over = null; history = []; }
    } else if (e.t === 'matchend') { over = { winner: e.winner, mvp: P.get(e.mvp || ctx.sim.rules.state.mvp) }; banner = death = notice = null; for (const a of arcs) a.until = 0; }
    else if (e.t === 'chat') { const p = P.get(e.id); chat.push({ name: p ? p.name : t('系统', 'System'), c: p ? (p.team ? 'fx-chip-b' : '') : '', text: String(e.text).slice(0, 160), until: now + CHAT_TIME }); if (chat.length > 5) chat.shift(); chatNodes(); }
  }

  // ---- crosshair ----
  let xKey = '', gapNow = 0, xSize = 0;
  function crosshair(dt, ctx, me, S, kind) {
    const cfg = settings.get('crosshair') || {}, fov = ctx.view.fov, Hd = H * dpr; let info = null;
    if (spreadInfo) try { info = spreadInfo(me, ctx.sim); } catch {}
    const deg = info ? info.spreadDeg || 0 : 0, sniper = kind === 'sniper', scoped = me.scope > 0 && (sniper || (S && S.scopeOverlay)), on = me.alive && !sniper && !scoped && !over;
    show('cross', on); scope(dt, ctx, me, scoped, deg, Hd);
    if (!on) return;
    let gap = 0;
    if (cfg.style === 'dynamic') { const want = spreadPx(deg, Hd, fov); gapNow += (want - gapNow) * (1 - Math.exp(-dt * (want > gapNow ? 45 : 18))); gap = Math.round(gapNow); }
    const key = [cfg.style, cfg.size, cfg.gap, cfg.thick, cfg.outline, cfg.outlineThick, cfg.dot, cfg.t, cfg.color, cfg.alpha, Hd, dpr, gap].join();
    if (key !== xKey) {
      xKey = key; const need = Math.ceil((((cfg.size ?? 3) + (cfg.thick ?? 1) + 2) * Hd / 480 + Math.max(0, (cfg.gap ?? 0) + 4) * Hd / 1080 + gap + 6) * 2 / 32) * 32;
      if (need !== xSize) { xSize = need; $.cross.width = $.cross.height = need; $.cross.style.width = $.cross.style.height = need / dpr + 'px'; }
      drawCrosshair($.cross, cfg, { height: Hd, gap });
    }
    // competitive: the camera shows part of the recoil, the crosshair moves by the rest
    let ox = 0, oy = 0;
    if (cfg.follow !== false && info && info.punch) {
      const k = pxPerTan(Hd, fov); // crosshairOf measures from the centre of the screen
      ox = -Math.tan(clamp(info.punch[1] || 0, -0.6, 0.6)) * k; oy = -Math.tan(clamp(info.punch[0] || 0, -0.6, 0.6)) * k;
    }
    const px = (Math.round(W * dpr / 2) + Math.round(ox) - xSize / 2) / dpr, py = (Math.round(Hd / 2) + Math.round(oy) - xSize / 2) / dpr;
    tf('cross', `translate(${px}px,${py}px)`);
  }
  let blurNow = 0;
  function scope(dt, ctx, me, on, deg, Hd) {
    put('scope', 'v', on, (n) => { n.style.visibility = on ? 'visible' : 'hidden'; });
    if (!on) { blurNow = 0.9; return; }
    const sp = Math.hypot(me.vel[0], me.vel[2]), want = clamp(Math.max(sp / 120, me.onGround ? 0 : 1, (deg - 0.6) / 4), 0, 1);
    blurNow += (want - blurNow) * (1 - Math.exp(-dt * 11));
    const b = Math.round(blurNow * 40) / 40; put('scopeSoft', 'o', b, (n) => { n.style.opacity = b; }); put('scopeBlur', 'o', b, (n) => { n.style.opacity = b; }); put('scopeLines', 'o', b, (n) => { n.style.opacity = 1 - 0.55 * b; });
  }

  // ---- pieces ----
  const faces = (k, list, myTeam) => html(k, list.map((p) => `${p.id}${p.name}${p.alive}`).join('|') + myTeam, () => list.slice(0, 5).map((p) => `<div class="t-face ${side(p.team)}${p.alive ? '' : ' is-dead'}"><span>${esc(initials(p.name))}</span>${ico('skull')}</div>`).join(''));
  const pips = (k, n, team, left) => html(k, `${n}/${target}/${team}`, () => { let h = ''; for (let i = 0; i < target; i++) h += `<i class="${side(team)}${(left ? target - 1 - i : i) < n ? ' is-on' : ''}"></i>`; return h; });

  function table(ctx, me, end) {
    const S = ctx.sim, st = S.rules.state, ps = [...S.players.values()], mine = me.team;
    const rowOf = (p) => { const own = p.team === mine, s = p.stats, ping = p.id === me.id ? Math.round(ctx.ping || 0) : p.bot ? 'BOT' : p.ping != null ? Math.round(p.ping) : S.players.size === 2 && ctx.ping ? Math.round(ctx.ping) : '-'; return `<div class="o-row${p.id === me.id ? ' is-me' : ''}${p.alive || end ? '' : ' is-dead'}"><span>${esc(p.name)}</span><span class="m">${own && !end ? '$' + p.money : ''}</span><span>${s.kills}</span><span>${s.deaths}</span><span>${s.assists}</span><span>${Math.round(s.damage)}</span><span>${hsPct(s)}%</span><span>${end ? s.mvps : ping}</span></div>`; };
    const team = (i) => `<div class="o-team ${side(i)}"><div class="o-num">${st.score[i]}</div><div>${ps.filter((p) => p.team === i).sort((a, b) => b.stats.kills - a.stats.kills).map(rowOf).join('') || `<div class="o-row"><span class="h-dim">${t('等待玩家', 'Waiting for a player')}</span></div>`}</div></div>`;
    const win = end && end.winner === mine, map = S.map;
    return `<div class="o-head"><b>${esc(tt(map.name))}</b><span>${t('第 {n} 回合，先赢 {w} 回合获胜', 'Round {n}, first to {w} wins', { n: st.round, w: target || '?' })}</span><span>${S.profile === 'competitive' ? t('竞技手感', 'Competitive gunplay') : t('休闲手感', 'Casual gunplay')}</span></div>`
      + (end ? `<div class="o-res"><div><div class="r-t">${win ? t('胜利', 'Victory') : t('失败', 'Defeat')}</div><div class="h-dim">${esc(tt(map.name))}${end.mvp ? t('，最有价值：', ', MVP: ') + esc(end.mvp.name) : ''}</div></div><div class="r-s">${st.score[mine]} : ${st.score[1 - mine]}</div></div>` : '')
      + `<div class="o-cols"><div class="o-row is-h"><span>${t('玩家', 'Player')}</span><span>${end ? '' : t('金钱', 'Money')}</span><span>${t('击杀', 'Kills')}</span><span>${t('死亡', 'Deaths')}</span><span>${t('助攻', 'Assists')}</span><span>${t('伤害', 'Damage')}</span><span>${t('爆头', 'HS')}</span><span>${end ? 'MVP' : t('延迟', 'Ping')}</span></div></div>${team(mine)}${team(1 - mine)}`
      + `<div class="o-rounds"><span>${t('回合', 'Rounds')}</span>${history.slice(-20).map((h) => `<i class="${h.team < 0 ? '' : side(h.team)}">${ico((REASON[h.reason] || REASON.elim)[2])}</i>`).join('')}</div>`
      + (end ? `<div class="o-foot">${t('按 Esc 打开菜单，可以再来一局或离开', 'Press Esc for the menu: rematch or leave')}</div>` : '');
  }

  function update(dt, ctx) {
    if (!visible) return;
    now = ctx.now; session = ctx.session; const me = ctx.me, sim = ctx.sim, R = sim.rules, st = R.state, w = me.weapons[me.slot];
    if (dirty) { dirty = false; layout(); }
    if (meTeam !== me.team) meTeam = me.team;
    target = (R.config && R.config.winAt) || st.winAt || Math.max(9, ...st.score);
    // the slot 4 list holds plain ids
    const nade = me.slot === 4, held = nade ? (w && w[0]) || '' : w ? w.id : '', kind = held && !nade ? kindOfWeapon(held) : '', S = held && !nade ? statsFor(held, sim.profile) : null;

    // top bar
    const left = st.until - sim.time, big = left > 1e6 || st.phase === 'over' || (st.phase === 'warmup' && left <= 0), ps = [...sim.players.values()], foes = ps.filter((p) => p.team !== me.team), end = !!over || st.phase === 'over', boardOn = board || end;
    text('clock', big ? '--' : fmtTime(left)); cls('clock', 'is-hot', st.phase === 'live' && left <= 10);
    text('scoreL', st.score[me.team]); text('scoreR', st.score[1 - me.team]); for (const [k, tm] of [['scoreL', me.team], ['scoreR', 1 - me.team]]) { cls(k, 'is-a', tm === 0); cls(k, 'is-b', tm === 1); }
    faces('faceL', ps.filter((p) => p.team === me.team).map((p) => (p.id === me.id ? me : p)), me.team); faces('faceR', foes.length ? foes : [{ id: 0, name: '?', team: 1 - me.team, alive: true }], me.team);
    pips('pipsL', st.score[me.team], me.team, true); pips('pipsR', st.score[1 - me.team], 1 - me.team, false);
    if (notice && now > notice.until) notice = null;
    text('phase', notice ? tt(notice) : st.phase === 'warmup' ? (foes.length ? t('热身', 'Warm-up') : t('热身，等待对手', 'Warm-up, waiting for an opponent')) : st.phase === 'freeze' ? t('准备时间', 'Freeze time') : st.phase === 'over' ? t('比赛结束', 'Match over') : t('第 {n} 回合', 'Round {n}', { n: st.round }));

    // top left
    const radarOn = settings.get('showRadar') !== false && !end; show('radar', radarOn); if (radarOn) radar.update(dt, ctx, W / H, settings.get('radarRotate') !== false);
    show('net', settings.get('showFps') || (settings.get('showPing') && ctx.ping > 0)); text('net', [settings.get('showFps') ? `${Math.round(ctx.fps / 2) * 2} fps` : '', settings.get('showPing') && ctx.ping > 0 ? `${Math.round(ctx.ping / 2) * 2} ms` : ''].filter(Boolean).join('   '));
    const place = calloutAt(sim.map, me.pos); show('place', !!place); if (place) text('place', tt(place.name));
    const bs = R.buyStatus ? R.buyStatus(me) : { ok: R.canBuy && R.canBuy(me), left: 0 };
    if (moneyShown == null) moneyShown = me.money;
    if (me.money !== moneyShown) { moneyMsg = { d: me.money - moneyShown, until: now + 2.5 }; moneyShown = me.money; }
    if (moneyMsg && now > moneyMsg.until) moneyMsg = null;
    show('money', (bs.ok || moneyMsg || board) && !end); html('money', `${me.money}${moneyMsg ? moneyMsg.d : ''}`, () => `<span>$${me.money}</span>${moneyMsg ? `<span style="font-size:14px;color:${moneyMsg.d > 0 ? '#b9d99a' : '#e39a8e'}">${moneyMsg.d > 0 ? '+' : ''}${moneyMsg.d}</span>` : ''}`);
    show('buy', bs.ok); if (bs.ok) html('buy', `${bind('buy', 'KeyB')}${isFinite(bs.left) ? Math.ceil(bs.left) : ''}`, () => `<span class="h-key">${esc(keyLabel(bind('buy', 'KeyB')))}</span>${t('购买装备', 'Buy equipment')}${isFinite(bs.left) ? `<span class="h-dim">${Math.ceil(bs.left)} ${t('秒', 's')}</span>` : ''}`);

    // vitals
    show('bl', me.alive); show('br', me.alive);
    if (me.alive) {
      const hp = Math.max(0, Math.ceil(me.hp)), ar = Math.round(me.armor);
      text('hp', hp); tf('hpBar', `scaleX(${hp / 100})`); cls('hpBox', 'is-low', hp <= 25);
      text('ar', ar); tf('arBar', `scaleX(${ar / 100})`); show('arBox', ar > 0); html('arIco', !!me.helmet, () => ico(me.helmet ? 'helmet' : 'armor'));
      low += ((hp <= 25 ? 0.75 : 0) - low) * Math.min(1, dt * 4); weaponsAndAmmo(me, S, held, nade);
    } else low = 0;
    alpha('low', low); vig = Math.max(0, vig - dt * (0.4 + vig)); alpha('vig', Math.min(1, vig));

    // overlays
    crosshair(dt, ctx, me, S, kind);
    let fa = 0; if (flash) { fa = flashAlpha(now - flash.from, flash.dur, flash.amount); if (now - flash.from > flash.dur) flash = null; }
    const dark = settings.get('darkFlash') === true; cls('white', 'is-dark', dark); alpha('white', me.alive ? fa : 0); alpha('after', me.alive && !dark ? Math.min(0.5, fa * 0.55) : 0);
    alpha('tint', smokeCover(sim, me));
    for (const a of arcs) { const k = a.until - now; if (k > 0 && a.dir) { a.n.style.transform = `rotate(${hitAngle(a.dir, ctx.view.yaw).toFixed(3)}rad)`; a.n.style.opacity = Math.min(1, k * 1.6) * clamp(0.5 + a.dmg / 70, 0.5, 1); a.on = true; } else if (a.on) { a.on = false; a.n.style.opacity = 0; } }

    // lists
    while (feed.length && feed[0].until < now) feed.shift().n.remove(); for (const f of feed) { const o = Math.min(1, (f.until - now) * 2).toFixed(2); if (f.o !== o) { f.o = o; f.n.style.opacity = o; } }
    while (chat.length && chat[0].until < now) chat.shift().n.remove();
    show('feed', feed.length && !end); show('chat', chat.length > 0); show('tl', !end);

    // centre
    const waiting = reload && now - reload.from < reload.dur, empty = S && S.mag && w && !w.mag, lowMag = S && S.mag && w && w.mag <= Math.max(1, Math.floor(S.mag * 0.2));
    const hint = !me.alive || boardOn || waiting || !lowMag ? '' : empty && !w.reserve ? t('没有弹药了', 'Out of ammo') : w.reserve ? `${keyLabel(bind('reload', 'KeyR'))}  ${t('换弹', 'Reload')}` : '';
    show('hint', !!hint); text('hint', hint);
    if (banner && now > banner.until) banner = null;
    show('banner', banner && !boardOn); if (banner) html('banner', banner, () => bannerHtml(banner)); cls('banner', 'is-win', banner && banner.win); cls('banner', 'is-lose', banner && !banner.win && !banner.draw);
    show('death', death && !me.alive && !boardOn); if (death) html('death', death, () => deathHtml(death));
    const sp = ctx.spectating && sim.players.get(ctx.spectating); show('spec', sp && !boardOn); if (sp) text('spec', t('正在观看 ', 'Watching ') + sp.name);
    show('board', boardOn);
    if (boardOn) { const e = over || (end ? { winner: st.winner, mvp: sim.players.get(st.mvp) } : null); if (e || V.get('boardAt') !== Math.floor(now * 4)) { V.set('boardAt', Math.floor(now * 4)); const h = table(ctx, me, e); html('board', h, () => h); } cls('board', 'is-end', !!e); cls('board', 'is-win', e && e.winner === me.team); cls('board', 'is-lose', e && e.winner !== me.team); }
  }

  function weaponsAndAmmo(me, S, held, nade) {
    if (me.slot !== lastSlot || held !== lastWeapon) { lastSlot = me.slot; lastWeapon = held; slotAt = now; }
    const g = me.weapons[4] || [], ids = [1, 2, 3].map((s) => (me.weapons[s] ? me.weapons[s].id : '')), key = ids.join() + '|' + g.map((x) => x).join() + '|' + me.slot + held;
    html('list', key, () => [1, 2, 3].map((s, i) => (ids[i] ? `<div class="w-row${me.slot === s ? ' is-on' : ''}">${gun(ids[i])}<span class="k">${keyLabel(bind(['primary', 'secondary', 'knife'][i], 'Digit' + s))}</span></div>` : '')).join('')
      + (g.length ? `<div class="w-row${nade ? ' is-on' : ''}"><span class="g">${g.map((x, i) => { const id = x, on = nade && held === id && g.findIndex((y) => y === held) === i; return `<span class="h-ico${on ? ' is-on' : ''}">${icon(id)}</span>`; }).join('')}</span><span class="k">${keyLabel(bind('grenade', 'Digit4'))}</span></div>` : ''));
    cls('list', 'is-idle', now - slotAt > 2.5);
    const w = me.weapons[me.slot], gunUp = S && S.mag > 0 && w && !nade; text('wName', weaponName(held));
    text('mag', gunUp ? w.mag : ''); text('res', gunUp ? '/ ' + w.reserve : ''); put('magBar', 'v', !!gunUp, (n) => { n.parentNode.style.visibility = gunUp ? '' : 'hidden'; }); show('mag', gunUp);
    if (reload && (now - reload.from >= reload.dur || held !== reload.weapon || (now - reload.from > 0.3 && me.fire && me.fire.reload === 0))) reload = null;
    const k = reload ? (now - reload.from) / reload.dur : gunUp ? Math.min(1, w.mag / S.mag) : 0;
    cls('ammo', 'is-reload', !!reload); cls('ammo', 'is-low', gunUp && w.mag <= Math.max(1, Math.floor(S.mag * 0.2))); tf('magBar', `scaleX(${k.toFixed(reload ? 2 : 3)})`);
  }

  const dealt = (r) => `<span>${t('造成伤害', 'Dealt')} <b>${Math.round(r.given)}</b> ${t('（{n} 次命中）', '(hits: {n})', { n: r.givenHits })}</span><span>${t('承受伤害', 'Taken')} <b>${Math.round(r.taken)}</b> ${t('（{n} 次命中）', '(hits: {n})', { n: r.takenHits })}</span>`;
  function bannerHtml(b) { const r = REASON[b.reason] || REASON.elim; return `<div class="b-title">${b.draw ? t('回合平局', 'Round drawn') : b.win ? t('回合胜利', 'Round won') : t('回合失败', 'Round lost')}</div><div class="b-why">${ico(r[2])}<span>${b.draw ? t('双方打平', 'Nobody had the advantage') : b.reason === 'elim' && !b.win ? t('你被击倒了', 'You were eliminated') : t(r[0], r[1])}${b.mvp ? t('　最有价值：', '. MVP: ') + esc(b.mvp) : ''}</span></div><div class="b-row">${dealt(b.sum)}</div>`; }
  function deathHtml(d) { if (!d.by) return `<div class="t-face is-b">${esc('!')}</div><div class="d-name">${t('你倒下了', 'You died')}</div>`; return `<div class="t-face ${side(d.team)}"><span>${esc(initials(d.by))}</span></div><div class="d-name"><span>${esc(d.by)}</span>${gun(d.weapon)}${d.head ? ico('headshot') : ''}</div><div class="d-sub">${t('你造成 {a}（{b} 次），承受 {c}（{d} 次）', 'You dealt {a} in {b}, took {c} in {d}', { a: Math.round(d.given), b: d.givenHits, c: Math.round(d.taken), d: d.takenHits })}</div><div class="d-hp">${t('对手剩余', 'Health left')}<b>${Math.ceil(d.hp)}</b></div>`; }
  // how thick the smoke is around the eye, 0..1
  function smokeCover(sim, me) { return me.alive && smokeDensity && sim.grenades && sim.grenades.length ? 0.22 * clamp(smokeDensity(sim, [me.pos[0], me.pos[1] + eyeHeight(me), me.pos[2]]), 0, 1) : 0; }

  return { el, onEvent, update, reset, setVisible(v) { visible = v; el.style.display = v ? '' : 'none'; if (!v) { board = false; session = null; sayOpen(false); reset(); } else dirty = true; }, invalidate };
}
