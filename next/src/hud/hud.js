// The picture over the match: crosshair, radar, score, vitals, weapons and what just happened. Owner: ui.
//
// Rules of this file: pictures before words; nothing that the player cannot act on now; no two boxes on the same spot (overlap.check.js);
// the DOM is written only when a value changes, per-frame work is limited to transforms and opacity. Menus hide the HUD with setVisible,
// which forgets nothing: a new session does (update and onEvent notice it), so the result page can still show the rounds.
import { injectTheme } from '../ui/theme.css.js';
import { icon } from '../ui/icons.js';
import { HUD_CSS } from './hud.css.js';
import { drawCrosshair } from './crosshair.js';
import { weaponIcon, weaponName, kindOfWeapon, onIcons, isNade } from './weaponicon.js';
import { fmtTime, initials, hudScale, spreadPx, pxPerTan, hitAngle, flashAlpha, createLedger, REASON, calloutAt, roundsFor } from './model.js';
import { createRadar, RADAR } from './radar.js';
import { createMarkers, zoneIcon, MARK_LIFE } from './markers.js';
import { boardHtml, ico, side } from './board.js';
import * as combat from '../sim/combat.js';
import * as grenades from '../sim/grenades.js';
import * as weaponTable from '../sim/weapons.js';
import { t, tt, setLang } from '../i18n.js';
import { clamp, eyeHeight } from '../shared.js';
export { drawCrosshair } from './crosshair.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const gun = (id) => `<span class="h-gun">${weaponIcon(id)}</span>`, key = (label) => `<span class="h-key">${esc(label)}</span>`;
const pick = (m, k) => m[k], spreadInfo = pick(combat, 'crosshairOf'), statsFor = weaponTable.statsFor, smokeDensity = pick(grenades, 'smokeDensity');
const known = (id) => !!(statsFor(id, 'casual') || isNade(id));
const keyLabel = (code) => ({ Space: t('空格', 'Space'), Mouse0: t('左键', 'LMB'), Mouse2: t('右键', 'RMB') })[code] || String(code || '').replace(/^Key|^Digit/, '') || '-';
const FEED_TIME = 6, CHAT_TIME = 9, SLOTS = [['primary', 1], ['secondary', 2], ['knife', 3]];

const BODY = `
<div class="h-full h-tint" data-r="tint"></div><div class="h-full h-low" data-r="low"></div><div class="h-full h-vig" data-r="vig"></div>
<div class="h-scope" data-r="scope"><div class="s-mask"></div><div class="s-soft" data-r="scopeSoft"></div>
<svg viewBox="-500 -500 1000 1000"><g data-r="scopeLines" stroke="#050607" fill="none"><path stroke-width="1.6" d="M-500 0H-14M14 0H500M0-500V-14M0 14V500"/><path stroke-width="7" d="M-500 0H-230M230 0H500M0 500V230"/><path stroke-width="1.6" d="M-60-9V9M-110-9V9M-160-9V9M60-9V9M110-9V9M160-9V9M-9 60H9M-9 110H9M-9 160H9"/></g><circle r="2.6" fill="#d4412f"/><g class="s-blur" data-r="scopeBlur" stroke="#050607" opacity=".5"><path stroke-width="9" d="M-500 0H500M0-500V500"/><path stroke-width="4" d="M-500 0H500M0-500V500"/></g></svg></div>
<div class="h-full h-white" data-r="white"></div><canvas class="h-full h-after" data-r="after" width="320" height="180"></canvas>
<div class="h-signs" data-r="signs"></div><canvas class="h-cross" data-r="cross"></canvas><div class="h-arcs" data-r="arcs"></div><div class="h-hit" data-r="hit"><b></b><b></b><b></b><b></b></div>
<div class="h-z" data-r="z">
 <div class="h-top" data-r="top" data-box="top"><div class="t-side" data-r="faceL"></div><div class="t-main"><span class="t-score" data-r="scoreL"></span><span class="t-clock" data-r="clock"></span><span class="t-score" data-r="scoreR"></span></div><div class="t-side is-r" data-r="faceR"></div>
  <div class="t-pips" data-r="pips"></div>
  <div class="t-zone" data-r="zone"><span class="z-bar is-l" data-r="zoneBarL"><i data-r="zoneL"></i></span><span data-r="zoneIco"></span><span class="z-bar is-r" data-r="zoneBarR"><i data-r="zoneR"></i></span><span class="z-wait" data-r="zoneWait"></span></div>
  <div class="t-note" data-r="note"></div></div>
 <div class="h-tl" data-r="tl"><canvas class="h-radar" data-r="radar" data-box="radar"></canvas><div class="p-info" data-box="top-left"><div class="p-place" data-r="place"></div><div class="p-cash" data-r="money"></div><div class="p-buy" data-r="buy"></div><div class="p-net" data-r="net"></div></div></div>
 <div class="h-feed" data-r="feed" data-box="feed"></div>
 <div class="h-chatbox" data-box="chat"><div class="h-chat" data-r="chat"></div><input class="fx-input h-say h-off" data-r="say" maxlength="120"></div>
 <div class="h-bl" data-r="bl" data-box="vitals"><div class="v-line">${ico('health')}<span class="v-num" data-r="hp"></span><span class="v-ar" data-r="arBox"><span data-r="arIco"></span><span data-r="ar"></span></span></div><div class="v-bar"><i data-r="hpBar"></i></div></div>
 <div class="h-br" data-r="br" data-box="weapons"><div class="w-list" data-r="list"></div><div class="a-line"><span class="a-name" data-r="wName"></span><span class="a-mag" data-r="mag"></span><span class="a-res" data-r="res"></span></div><div class="a-bar" data-r="magBox"><i data-r="magBar"></i></div></div>
 <div class="h-hint" data-r="hint" data-box="hint"></div>
 <div class="h-banner" data-r="banner" data-box="banner"></div>
 <div class="h-death" data-r="death" data-box="death"></div>
 <div class="h-spec" data-r="spec" data-box="spectate"></div>
 <div class="h-board" data-r="board" data-box="board"></div>
</div>`;

export function createHud(root, settings) {
  injectTheme();
  if (!document.getElementById('hud-css')) { const s = document.createElement('style'); s.id = 'hud-css'; s.textContent = HUD_CSS; document.head.appendChild(s); }
  const el = document.createElement('div'); el.className = 'hud'; el.lang = 'zh'; el.innerHTML = BODY; root.appendChild(el);
  const $ = {}; for (const n of el.querySelectorAll('[data-r]')) $[n.dataset.r] = n;
  const radar = createRadar($.radar), signs = createMarkers($.signs);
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
  onIcons(() => { for (const k of ['list', 'death', 'spec']) V.delete(k + 'h'); feedNodes(); });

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
  const ledger = createLedger(); let feed = [], chat = [], history = [], marks = [], banner = null, death = null, now = 0, flash = null, low = 0, vig = 0, lastWeapon = '', slotAt = -9, reload = null, moneyShown = null, moneyMsg = null, notice = null, target = 0, played = null, lost = new Set(), lostAt = 0, myTeam = 0;
  const clearRound = () => { banner = death = flash = reload = null; vig = 0; marks = []; for (const a of arcs) a.until = 0; };
  const reset = () => { radar.reset(); ledger.reset(); signs.clear(); feed = []; chat = []; history = []; moneyMsg = notice = moneyShown = null; clearRound(); feedNodes(); chatNodes(); };
  const follow = (ctx) => { const s = ctx.session || ctx.sim; if (s !== played) { played = s; reset(); } if (ctx.me) myTeam = ctx.me.team; }; // another match: forget the last one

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
    $.feed.textContent = '';
    for (const e of feed) {
      const d = document.createElement('div'); d.className = 'f-row' + (e.mine ? ' is-mine' : e.dead ? ' is-dead' : '');
      d.innerHTML = (e.by ? `<span class="n ${e.byC}">${esc(e.by)}</span>` : '') + (e.assist ? `<span class="h-dim">+</span><span class="n ${e.byC}">${esc(e.assist)}</span>` : '') + (e.flash ? ico('blindkill') : '') + (e.weapon ? gun(e.weapon) : ico('skull'))
        + ['noscope', 'smokekill', 'wallbang', 'headshot'].filter((k) => e[k]).map(ico).join('') + `<span class="n ${e.idC}">${esc(e.id)}</span>`;
      $.feed.appendChild(d); e.n = d;
    }
  }
  function chatNodes() { $.chat.textContent = ''; for (const c of chat) { const d = document.createElement('div'); d.innerHTML = `<b class="${c.c}">${esc(c.name)}</b>`; d.append(c.text); $.chat.appendChild(d); c.n = d; } }

  function onEvent(e, ctx) {
    follow(ctx); now = ctx.now; const me = ctx.meId, P = ctx.sim.players, team = (ctx.me || P.get(me) || {}).team; radar.onEvent(e, ctx);
    switch (e.t) {
      case 'hurt':
        ledger.hurt(e, me);
        if (e.by === me && e.id !== me) hitMark(e.kill ? 'kill' : e.group === 'head' ? 'head' : '');
        if (e.id === me) { vig = Math.min(1, vig + 0.25 + e.dmg / 90); if (e.dir && e.by && e.by !== me && e.weapon !== 'fire') addArc(e); } break;
      case 'death': {
        const v = P.get(e.id), k = P.get(e.by), a = P.get(e.assist), suicide = !k || e.by === e.id;
        feed.push({ by: suicide ? '' : k.name, byC: k && side(k.team), id: v ? v.name : '?', idC: v && side(v.team), assist: a && a.name, weapon: known(e.weapon) ? e.weapon : '', headshot: e.head, wallbang: e.wall, smokekill: e.smoke, noscope: e.noscope, flash: e.blind || e.flash, mine: e.by === me && !suicide, dead: e.id === me, until: now + FEED_TIME + (e.by === me || e.id === me ? 3 : 0) });
        if (feed.length > 5) feed.shift(); feedNodes();
        if (e.id === me) { const r = ledger.rows().get(e.by) || { given: 0, taken: 0 }; death = { by: suicide ? null : k.name, team: k && k.team, weapon: known(e.weapon) ? e.weapon : '', head: e.head, hp: k ? Math.max(0, k.hp) : 0, given: r.given, taken: r.taken }; } break;
      }
      case 'reload': if (e.id === me) reload = { from: now, dur: e.dur, weapon: e.weapon }; break;
      case 'draw': case 'reloadcancel': if (e.id === me) reload = null; break;
      case 'blind': if (e.id === me) { flash = { from: now, dur: e.dur, amount: e.amount ?? 1 }; if (settings.get('darkFlash') !== true) grabAfterImage(); } break;
      case 'mark': if (e.team === team) { marks = marks.filter((m) => m.id !== e.id); marks.push({ id: e.id, pos: e.pos.slice(), at: now }); } break;
      case 'roundend': { const mvp = P.get(e.mvp || ctx.sim.rules.state.mvp); history.push({ team: e.winner, reason: e.reason }); banner = { won: e.winner < 0 ? 0 : e.winner === team ? 1 : -1, reason: e.reason, mvp: P.size > 2 && mvp && mvp.name, sum: ledger.total(), until: now + 6 }; notice = null; marks = []; break; }
      case 'sideswap': for (const h of history) if (h.team >= 0) h.team = 1 - h.team; notice = { zh: '换边', en: 'Switching sides', until: now + 6 }; break;
      case 'phase':
        if (e.phase === 'freeze') { ledger.reset(); clearRound(); feed = feed.filter((x) => x.until > now + 3); feedNodes(); if (e.round <= 1) history = []; }
        if (e.phase === 'warmup') { clearRound(); history = []; } break;
      case 'chat': { const p = P.get(e.id); chat.push({ name: p ? p.name : t('系统', 'System'), c: p ? side(p.team) : '', text: String(e.text).slice(0, 160), until: now + CHAT_TIME }); if (chat.length > 5) chat.shift(); chatNodes(); break; }
    }
  }

  // ---- crosshair ----
  let xKey = '', gapNow = 0, xSize = 0;
  function crosshair(dt, ctx, me, S, kind) {
    const cfg = settings.get('crosshair') || {}, fov = ctx.view.fov, Hd = H * dpr; let info = null;
    if (spreadInfo) try { info = spreadInfo(me, ctx.sim); } catch {}
    const deg = info ? info.spreadDeg || 0 : 0, sniper = kind === 'sniper', scoped = me.scope > 0 && (sniper || (S && S.scopeOverlay)), on = me.alive && !sniper && !scoped;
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
  // team mates' cards show their health, the others only who is still up
  const faces = (k, list, own) => html(k, list.map((p) => `${p.id}${p.name}${p.alive}${own ? Math.ceil(p.hp) : ''}${lost.has(p.id)}`).join('|') + side(list[0] ? list[0].team : 0), () => list.map((p) => { const hp = own ? clamp(p.hp / 100, 0, 1) : 1; return `<div class="t-face ${side(p.team)}${p.alive ? '' : ' is-dead'}${lost.has(p.id) ? ' is-lost' : ''}${hp <= 0.25 ? ' is-low' : ''}"><span>${esc(initials(p.name))}</span><span class="h-ico is-skull">${icon('skull')}</span><span class="h-ico is-cut">${icon('cutoff')}</span><i style="transform:scaleX(${hp})"></i></div>`; }).join(''));
  const pips = (a, b, team) => html('pips', `${a}/${b}/${target}/${team}`, () => { const row = (n, k, left) => `<span>${Array.from({ length: target }, (_, i) => `<i class="${side(k)}${(left ? target - 1 - i : i) < n ? ' is-on' : ''}"></i>`).join('')}</span>`; return row(a, team, true) + row(b, 1 - team, false); });

  function topBar(ctx, me, sim, st) {
    const left = st.until - sim.time, open = left > 1e6 || (st.phase === 'warmup' && left <= 0), ps = [...sim.players.values()], live = (p) => (p.id === me.id ? me : (ctx.remotes && ctx.remotes.get(p.id)) || p);
    text('clock', open ? '' : fmtTime(left)); cls('clock', 'is-hot', st.phase === 'live' && left <= 10); cls('clock', 'is-wait', st.phase === 'freeze');
    text('scoreL', st.score[me.team]); text('scoreR', st.score[1 - me.team]); for (const [k, tm] of [['scoreL', me.team], ['scoreR', 1 - me.team]]) { cls(k, 'is-a', tm === 0); cls(k, 'is-b', tm === 1); }
    const crowd = ps.length > 2; show('faceL', crowd); show('faceR', crowd); // one against one: the score says it all
    if (crowd) { const mine = ps.filter((p) => p.team === me.team).sort((a, b) => (b.id === me.id) - (a.id === me.id)).slice(0, 5), foes = ps.filter((p) => p.team !== me.team).slice(0, 5); faces('faceL', mine.reverse().map((p) => ({ id: p.id, name: p.name, team: p.team, alive: p.alive, hp: live(p).hp ?? p.hp })), true); faces('faceR', foes.reverse(), false); }
    pips(st.score[me.team], st.score[1 - me.team], me.team);
    const z = st.zone, on = !!z && (st.phase === 'live' || st.phase === 'freeze'), hold = (sim.rules.config && sim.rules.config.zoneHold) || 10; show('zone', on);
    if (on) {
      const wait = z.openAt - sim.time; html('zoneIco', zoneIcon(z), () => ico(zoneIcon(z))); cls('zone', 'is-shut', !z.open); cls('zone', 'is-fight', z.contested); cls('zone', 'is-a', z.owner === 0); cls('zone', 'is-b', z.owner === 1);
      for (const [k, tm] of [['L', me.team], ['R', 1 - me.team]]) { tf('zone' + k, `scaleX(${clamp(z.hold[tm] / hold, 0, 1).toFixed(3)})`); cls('zoneBar' + k, 'is-a', tm === 0); cls('zoneBar' + k, 'is-b', tm === 1); }
      text('zoneWait', !z.open && st.phase === 'live' && wait > 0 ? Math.ceil(wait) : tt((sim.map.zones[z.i] || {}).name || { zh: '', en: '' }));
    }
    if (notice && now > notice.until) notice = null;
    const word = notice ? tt(notice) : st.phase === 'warmup' ? t('热身', 'Warm-up') : ''; show('note', !!word); text('note', word);
  }

  function corner(dt, ctx, me, sim, R) {
    const radarOn = settings.get('showRadar') !== false; show('radar', radarOn); if (radarOn) radar.update(dt, ctx, W / H, settings.get('radarRotate') !== false, marks);
    const net = [settings.get('showFps') ? `${Math.round(ctx.fps / 2) * 2} fps` : '', settings.get('showPing') && ctx.ping > 0 ? `${Math.round(ctx.ping / 2) * 2} ms` : ''].filter(Boolean).join('   '); const bad = session && session.net && session.net.quality || 0; // 1 uneven, 2 bad: the sign shows even when the numbers are off
    show('net', !!net || bad > 0); html('net', `${bad}|${net}`, () => `${bad ? ico('cutoff') : ''}${net}`); cls('net', 'is-uneven', bad === 1); cls('net', 'is-bad', bad === 2);
    const place = me.alive && calloutAt(sim.map, me.pos); show('place', !!place); if (place) text('place', tt(place.name));
    const bs = R.buyStatus ? R.buyStatus(me) : { ok: R.canBuy && R.canBuy(me), left: 0 };
    if (moneyShown == null) moneyShown = me.money;
    if (me.money !== moneyShown) { moneyMsg = { d: me.money - moneyShown, until: now + 2.5 }; moneyShown = me.money; }
    if (moneyMsg && now > moneyMsg.until) moneyMsg = null;
    show('money', bs.ok || moneyMsg || board); html('money', `${me.money}${moneyMsg ? moneyMsg.d : ''}`, () => `<span>$${me.money.toLocaleString('en-US')}</span>${moneyMsg ? `<small class="${moneyMsg.d > 0 ? 'is-plus' : 'is-minus'}">${moneyMsg.d > 0 ? '+' : ''}${moneyMsg.d}</small>` : ''}`);
    show('buy', bs.ok); if (bs.ok) { const s = isFinite(bs.left) ? Math.ceil(bs.left) : '', k = bind('buy', 'KeyB'); html('buy', k + s, () => `${key(keyLabel(k))}${ico('cart')}<span>${s}</span>`); }
  }

  function weapons(me, S, held, nade) {
    const id = me.slot + held; if (id !== lastWeapon) { lastWeapon = id; slotAt = now; }
    const g = me.weapons[4] || [], ids = SLOTS.map(([, s]) => (me.weapons[s] ? me.weapons[s].id : ''));
    html('list', ids.join() + '|' + g.join() + '|' + id, () => SLOTS.map(([a, s], i) => (ids[i] ? `<div class="w-row${me.slot === s ? ' is-on' : ''}">${gun(ids[i])}<span class="k">${esc(keyLabel(bind(a, 'Digit' + s)))}</span></div>` : '')).join('')
      + (g.length ? `<div class="w-row${nade ? ' is-on' : ''}"><span class="g">${g.map((x, i) => `<span class="h-ico${nade && held === x && g.indexOf(held) === i ? ' is-on' : ''}">${icon(x)}</span>`).join('')}</span><span class="k">${esc(keyLabel(bind('grenade', 'Digit4')))}</span></div>` : ''));
    const w = me.weapons[me.slot], up = !!(S && S.mag > 0 && w && !nade); text('wName', weaponName(held)); cls('wName', 'is-idle', now - slotAt > 2);
    text('mag', up ? w.mag : ''); text('res', up ? w.reserve : ''); show('magBox', up);
    if (reload && (now - reload.from >= reload.dur || held !== reload.weapon || (now - reload.from > 0.3 && me.fire && me.fire.reload === 0))) reload = null;
    const k = reload ? (now - reload.from) / reload.dur : up ? Math.min(1, w.mag / S.mag) : 0;
    cls('br', 'is-reload', !!reload); cls('br', 'is-low', up && w.mag <= Math.max(1, Math.floor(S.mag * 0.2))); tf('magBar', `scaleX(${k.toFixed(reload ? 2 : 3)})`);
  }

  const dealt = (r) => `<span>${ico('crosshair')}<b>${Math.round(r.given)}</b></span><span>${ico('health')}<b>-${Math.round(r.taken)}</b></span>`;
  const bannerHtml = (b) => { const r = REASON[b.reason] || REASON.elim; return `<div class="b-title">${ico(r[2])}<span>${b.won ? t(...r[b.won > 0 ? 0 : 1]) : t('平局', 'Drawn')}</span></div><div class="b-row">${dealt(b.sum)}${b.mvp ? `<span class="is-star">${ico('star')}<b>${esc(b.mvp)}</b></span>` : ''}</div>`; };
  const deathHtml = (d) => (d.by ? `<span class="d-name ${side(d.team)}"><b>${esc(d.by)}</b>${d.weapon ? gun(d.weapon) : ico('skull')}${d.head ? ico('headshot') : ''}</span><span class="d-num">${ico('health')}${Math.ceil(d.hp)}</span><span class="d-num">${ico('crosshair')}${Math.round(d.given)}</span>` : `<span class="d-name">${ico('skull')}${esc(t('自己倒下了', 'Your own doing'))}</span>`);

  function centre(me, S, w, sim, ctx, show2) {
    const waiting = reload && now - reload.from < reload.dur, few = me.alive && S && S.mag && w && w.mag <= Math.max(1, Math.floor(S.mag * 0.2)), hint = !show2 || waiting || !few ? '' : w.reserve ? 'load' : w.mag ? '' : 'out';
    show('hint', !!hint); if (hint) html('hint', hint + bind('reload', 'KeyR'), () => (hint === 'load' ? key(keyLabel(bind('reload', 'KeyR'))) + ico('refresh') : esc(t('没有子弹了', 'Out of ammo'))));
    if (banner && now > banner.until) banner = null;
    show('banner', banner && show2); if (banner) html('banner', banner, () => bannerHtml(banner)); cls('banner', 'is-win', banner && banner.won > 0); cls('banner', 'is-lose', banner && banner.won < 0);
    show('death', death && !me.alive && show2); if (death) html('death', death, () => deathHtml(death));
    const id = ctx.spectating, sp = id && ((ctx.remotes && ctx.remotes.get(id)) || sim.players.get(id)), name = sp && (sim.players.get(id) || sp).name; show('spec', sp && show2);
    if (sp) { const hp = Math.max(0, Math.ceil(sp.hp ?? 0)), arm = sp.slot === 4 ? '' : (sp.weapons && sp.weapons[sp.slot] && sp.weapons[sp.slot].id) || sp.weapon || ''; html('spec', `${id}${name}${hp}${arm}`, () => `${ico('eye')}<b class="${side(sp.team)}">${esc(name)}</b>${hp ? `<span class="d-num">${ico('health')}${hp}</span>` : ''}${known(arm) ? gun(arm) : ''}`); }
  }

  function update(dt, ctx) {
    follow(ctx); now = ctx.now; if (!visible) return;
    session = ctx.session; if (dirty) { dirty = false; layout(); }
    const me = ctx.me, sim = ctx.sim, R = sim.rules, st = R.state, w = me.weapons[me.slot];
    target = (R.config && R.config.winAt) || Math.max(9, ...st.score);
    if (now >= lostAt || lostAt - now > 1) { lostAt = now + 0.5; lost = new Set((session && session.seats ? session.seats() : []).filter((s) => s.id && s.state === 'lost').map((s) => s.id)); }
    const nade = me.slot === 4, held = nade ? (w && w[0]) || '' : w ? w.id : '', kind = held && !nade ? kindOfWeapon(held) : '', S = held && !nade ? statsFor(held, sim.profile) : null; // slot 4 holds plain ids
    marks = marks.filter((m) => now - m.at < MARK_LIFE);

    topBar(ctx, me, sim, st); corner(dt, ctx, me, sim, R); signs.update(ctx, W, H, scale, marks);
    show('bl', me.alive); show('br', me.alive);
    if (me.alive) {
      const hp = Math.max(0, Math.ceil(me.hp)), ar = Math.round(me.armor);
      text('hp', hp); tf('hpBar', `scaleX(${hp / 100})`); cls('bl', 'is-low', hp <= 25); text('ar', ar); show('arBox', ar > 0); html('arIco', !!me.helmet, () => ico(me.helmet ? 'helmet' : 'armor'));
      low += ((hp <= 25 ? 0.75 : 0) - low) * Math.min(1, dt * 4); weapons(me, S, held, nade);
    } else low = 0;
    alpha('low', low); vig = Math.max(0, vig - dt * (0.4 + vig)); alpha('vig', Math.min(1, vig));

    // over the whole picture
    crosshair(dt, ctx, me, S, kind);
    let fa = 0; if (flash) { fa = flashAlpha(now - flash.from, flash.dur, flash.amount); if (now - flash.from > flash.dur) flash = null; }
    const dark = settings.get('darkFlash') === true; cls('white', 'is-dark', dark); alpha('white', me.alive ? fa : 0); alpha('after', me.alive && !dark ? Math.min(0.5, fa * 0.55) : 0);
    alpha('tint', smokeCover(sim, me));
    for (const a of arcs) { const k = a.until - now; if (k > 0 && a.dir) { a.n.style.transform = `rotate(${hitAngle(a.dir, ctx.view.yaw).toFixed(3)}rad)`; a.n.style.opacity = Math.min(1, k * 1.6) * clamp(0.5 + a.dmg / 70, 0.5, 1); a.on = true; } else if (a.on) { a.on = false; a.n.style.opacity = 0; } }

    while (feed.length && feed[0].until < now) feed.shift().n.remove(); for (const f of feed) { const o = Math.min(1, (f.until - now) * 2).toFixed(2); if (f.o !== o) { f.o = o; f.n.style.opacity = o; } }
    while (chat.length && chat[0].until < now) chat.shift().n.remove();
    show('feed', feed.length); show('chat', chat.length > 0);

    centre(me, S, w, sim, ctx, !board); show('board', board);
    if (board && V.get('boardAt') !== Math.floor(now * 4)) { V.set('boardAt', Math.floor(now * 4)); const h = boardHtml(ctx, { target, history, lost }); html('board', h, () => h); }
  }

  // how thick the smoke is around the eye, 0..1
  function smokeCover(sim, me) { return me.alive && smokeDensity && sim.grenades && sim.grenades.length ? 0.22 * clamp(smokeDensity(sim, [me.pos[0], me.pos[1] + eyeHeight(me), me.pos[2]]), 0, 1) : 0; }


  function setVisible(v) {
    if (v === visible) return; visible = v; el.style.display = v ? '' : 'none';
    if (v) { dirty = true; if (el.animate) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'ease-out' }); } else { board = false; sayOpen(false); }
  }
  /** Finished rounds as my team sees them: [{ won: 1 | 0 | -1, icon }] */
  const rounds = () => roundsFor(history, myTeam);
  return { el, onEvent, update, reset, setVisible, invalidate, rounds };
}
