// The interface on its own: menu, buy menu and HUD over a drawn still, without WebGL, packages or a build.
//   serve the repository and open next/test/ui.preview.html?s=home&lang=zh
// s = a scene below. Options: lang=zh|en, scale=1.25, guest=1 (signed out), size=1280x720 (box inside the window), count=1 (what is on the screen),
// check=menu|hud (run the overlap checks and print the report). The match behind it is a real local session, so every button works.
import { createHud } from '../src/hud/hud.js';
import { createMenu } from '../src/menu/menu.js';
import { createBuyMenu } from '../src/menu/buymenu.js';
import { createSettings } from '../src/settings.js';
import { setLang, t } from '../src/i18n.js';
import { MAPS, DEFAULT_MAP } from '../src/maps/index.js';
import { createLocalSession } from '../src/net/local.js';
import { eyeHeight } from '../src/shared.js';
import { mapScene, LOOK } from '../src/ui/diorama.js';
import { camera, render, rgb } from '../src/ui/raster.js';
import { createSim } from '../src/sim/sim.js';
import { ZONED } from './zone.kit.mjs';

const Q = new URLSearchParams(location.search), view = document.getElementById('view'), ui = document.getElementById('ui');
if (Q.get('size')) { const [w, h] = Q.get('size').split('x').map(Number); for (const e of [view, ui]) { e.style.width = `${w}px`; e.style.height = `${h}px`; } }
const mem = new Map(), settings = createSettings({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) });
settings.set('lang', Q.get('lang') || 'zh'); setLang(settings.get('lang')); if (Q.get('scale')) settings.set('uiScale', +Q.get('scale'));
let signed = !Q.get('guest');
const listeners = [], history = [1, 1, -1, 1, 1, -1, 1, 0].map((w, i) => ({ w, s: w > 0 ? [9, 3 + (i % 5)] : [4 + (i % 4), 9], k: 8 + i, d: 5 + (i % 4), bot: i % 3 === 0, dr: w * 14 }));
const account = {
  state: {}, reachable: true, signedIn: () => signed, name: () => (signed ? 'aF1sh' : ''), on: (f) => { listeners.push(f); }, rpc: async () => ({}),
  signIn: async () => { signed = true; for (const f of listeners) f(); return { ok: true }; }, register: async () => account.signIn(), signOut: async () => { signed = false; for (const f of listeners) f(); },
};
const progress = { get: () => (signed ? { games: 128, wins: 77, kills: 1532, deaths: 1207, hs: 611, dmg: 168400, winRate: 0.6, kd: 1.27, hsRate: 0.4, rating: { r: 1342 }, provisional: false, history } : {}), wallet: () => ({ shells: signed ? 12480 : null }), on() {} };
const input = { locked: false, enabled: false, yaw: 0, pitch: 0, on() {}, lock() { input.locked = true; }, unlock() { input.locked = false; } };

let game = null, paused = false;
const app = {
  settings, account, progress, audio: { ui() {}, unlock() {} }, t, input, MAPS, renderer: {},
  get session() { return game && game.session; }, get sim() { return game && game.session.sim; }, get me() { return game && game.session.predicted; },
  async start(opt) { app.leave(true); return app.open(opt); },
  async open(opt) {
    const map = MAPS[opt.map || DEFAULT_MAP], o = { ...opt, mode: opt.rules || 'duel', map, profile: 'casual', level: opt.level ?? 1, name: account.name() || 'Luffy', seed: 7 };
    const session = opt.rules === 'duo' || opt.mode === 'host' ? squad(o, opt.mode === 'host' ? 'host' : 'local') : createLocalSession(o);
    game = { session }; hud.setVisible(true); app.resume(); return session;
  },
  leave(quiet) { if (!game) return; game.session.close(); game = null; hud.setVisible(false); buy.close(); if (!quiet) { input.unlock(); menu.show(); } },
  resume() { paused = false; menu.hide(); input.lock(); }, pause() { if (game) { paused = true; menu.pause(); } },
  buy: (item) => (game ? game.session.buy(item) : { ok: false }),
};
// a made-up session with the calls of INTERFACES.md: a room or a two-a-side match without a network
function squad({ mode, map, name }, kind) {
  const duo = mode === 'duo', sim = createSim({ map: duo && !map.zones ? ZONED : map, mode, profile: 'casual', seed: 7, wait: kind === 'host' }), me = sim.addPlayer({ team: 0, name }), names = [['Junjun', 0], ['小灰', 1], ['电脑 2', 1]];
  for (const [n, team] of duo ? names : []) sim.addPlayer({ team, name: n, bot: n.startsWith('电脑') });
  const S = {
    kind, sim, meId: me.id, ping: 24, alpha: 0, paused: false, rules: mode, status: { state: kind === 'host' ? 'lobby' : 'playing', left: 0 }, idents: new Map(), on: () => () => {}, code: kind === 'host' ? 'K7Q2M' : '', link: 'https://bbarcade.fun/faceoff/?room=K7Q2M',
    get predicted() { return sim.players.get(me.id); }, remotes: () => new Map([...sim.players].filter(([id]) => id !== me.id)), eye: () => [me.pos[0], me.pos[1] + 64, me.pos[2]], buy: (item) => sim.rules.buy(me, item), chat() {}, close() {}, advance: () => [], mark() {},
    seats() { const out = [], n = duo ? 2 : 1; for (const team of [0, 1]) for (let seat = 0; seat < n; seat++) { const p = [...sim.players.values()].find((q) => q.team === team && q.seat === seat); out.push(p ? { team, seat, id: p.id, name: p.name, bot: p.bot, me: p.id === me.id, host: p.id === me.id, ping: 24, state: 'ok' } : { team, seat, id: 0, name: '', bot: false, me: false, host: false, ping: 0, state: 'ok' }); } return out; },
    sit(team) { sim.setTeam(me.id, team); }, begin() { sim.rules.begin?.(); S.status.state = 'playing'; }, setLevel() {},
  };
  return S;
}
const hud = createHud(ui, settings), menu = createMenu(ui, app), buy = createBuyMenu(ui, app);
hud.setVisible(false); menu.show(); Object.assign(app, { hud, menu, buyMenu: buy });
globalThis.__next = { app, renderer: {}, input, hud, get game() { return game; } };

// ---- a still of the match: the same drawing code as the menu picture, from the eye of the player ----
const LOOKAT = { pos: [-170, 0, 560], yaw: -0.42, pitch: -0.02 };
function still() {
  const S = mapScene(MAPS[DEFAULT_MAP], { open: false }), w = Math.min(1280, ui.clientWidth), h = Math.round(w * ui.clientHeight / ui.clientWidth), e = LOOKAT.pos, d = [-Math.sin(LOOKAT.yaw), 0, -Math.cos(LOOKAT.yaw)];
  const px = render(S, camera({ eye: [e[0], e[1] + 64, e[2]], target: [e[0] + d[0], e[1] + 64 + Math.tan(LOOKAT.pitch), e[2] + d[2]], fov: 73.7, near: 6 }), w, h, { ...LOOK, ambient: [0.5, 0.55, 0.68], light: [0.62, 0.55, 0.44], ink: 0.35, fog: { color: rgb('#c9d3da'), from: 900, to: 5200 } });
  view.width = w; view.height = h; const g = view.getContext('2d'), sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, '#86a9c9'); sky.addColorStop(0.55, '#d6dde0'); g.fillStyle = sky; g.fillRect(0, 0, w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').putImageData(new ImageData(px, w, h), 0, 0); g.drawImage(c, 0, 0);
}
function step(dt, live) {
  if (!game) { menu.update(dt); return; }
  const S = game.session, events = live ? S.advance(dt, () => ({ buttons: 0, yaw: LOOKAT.yaw, pitch: 0, slot: 0, fireFrac: -1 })) : [], me = S.predicted;
  const ctx = { sim: S.sim, session: S, me, meId: S.meId, remotes: S.remotes(), alpha: 0, now: performance.now() / 1000, settings, ping: S.ping || 24, fps: 144, profile: 'casual', spectating: 0, view: { pos: [me.pos[0], me.pos[1] + eyeHeight(me), me.pos[2]], yaw: LOOKAT.yaw, pitch: LOOKAT.pitch, fov: 90 } };
  for (const e of events) hud.onEvent(e, ctx);
  if (game.edit) game.edit(ctx);
  hud.update(dt, ctx); buy.update(dt, ctx); menu.update(dt, ctx); game.ctx = ctx;
}
const D = menu.debug, start = async (o) => { await app.start({ mode: 'bots', level: 1, ...o }); step(0.02, true); };
const place = (p, pos, more) => Object.assign(p, { pos: pos.slice(), ...more });
async function match(rules) { // round 8, everybody armed, one kill in the feed
  await start({ rules }); const S = app.sim, me = app.me, all = [...S.players.values()], foes = all.filter((p) => p.team !== me.team), mate = all.find((p) => p.team === me.team && p !== me), st = S.rules.state;
  Object.assign(st, { phase: 'live', round: 8, score: [5, 2], until: S.time + 71 });
  place(me, LOOKAT.pos, { hp: 74, armor: 88, helmet: true, slot: 1 }); me.weapons[1] = { id: 'm4a4', mag: 23, reserve: 90 }; me.weapons[4] = ['flash', 'smoke'];
  foes.forEach((p, i) => place(p, [140 - 300 * i, 0, 120 - 90 * i])); if (mate) { place(mate, [40, 0, 420], { hp: 41, armor: 60 }); mate.weapons[1] = { id: 'ak47', mag: 30, reserve: 90 }; }
  step(0.02); const ev = (e) => hud.onEvent(e, game.ctx);
  for (let i = 0; i < 7; i++) ev({ t: 'roundend', winner: i % 3 === 1 ? 1 : 0, reason: ['elim', 'zone', 'time'][i % 3], score: [0, 0], mvp: me.id });
  ev({ t: 'phase', phase: 'freeze', round: 8 }); foes[0].alive = false; ev({ t: 'death', id: foes[0].id, by: me.id, weapon: 'm4a4', head: true, wall: false, assist: 0 });
  if (S.map.zones) { const z = S.map.zones[0]; st.zone = { id: z.id, i: 0, openAt: 0, open: true, hold: [6.2, 0], owner: 0, contested: false }; }
  if (mate) ev({ t: 'mark', id: mate.id, team: me.team, pos: [250, 40, -60] }); if (foes[1]) ev({ t: 'spot', id: foes[1].id, by: mate?.id, team: me.team, pos: foes[1].pos.slice() });
}
const scenes = {
  home: () => D.open('home'), rejoin: () => { sessionStorage.setItem('fonext-room', JSON.stringify({ code: 'K7Q2M', token: 'x', at: Date.now() })); D.open('home'); }, loadout: () => D.open('loadout'), profile: () => D.open('profile'), about: () => D.open('about'), settings: () => D.open('settings', { page: Q.get('page') || 'aim' }), load: () => D.open('load'),
  ask: () => D.open('ask', { title: ['离开比赛？', 'Leave the match?'], text: ['这局不会保留。', 'It will not be kept.'], ok: ['离开', 'Leave'], danger: true }),
  hud: () => match('duel'), duo: () => match('duo'),
  async spectate() { await match('duo'); const me = app.me, mate = [...app.sim.players.values()].find((p) => p.team === me.team && p !== me); me.alive = false; me.hp = 0; game.edit = (ctx) => { ctx.spectating = mate.id; }; },
  async buy() { await start({ rules: Q.get('rules') || 'duo' }); app.me.money = 4100; app.sim.rules.state.phase = 'freeze'; app.sim.rules.state.until = app.sim.time + 9; buy.openNow(); },
  async pause() { await match(Q.get('rules') || 'duel'); app.pause(); }, async board() { await match(Q.get('rules') || 'duo'); dispatchEvent(new KeyboardEvent('keydown', { code: 'Tab' })); },
  async room() { await start({ mode: 'host', rules: Q.get('rules') || 'duo' }); app.pause(); },
  async result() {
    await match(Q.get('rules') || 'duel'); const r = app.sim.rules.state, me = app.me, list = [[14, 6, 1688, 7], [9, 8, 1210, 3], [6, 14, 902, 1], [8, 9, 1021, 4]], ps = [me, ...[...app.sim.players.values()].filter((p) => p !== me)];
    Object.assign(r, { phase: 'over', winner: Q.get('lost') ? 1 : me.team, score: Q.get('lost') ? [4, 9] : [9, 4], mvp: me.id }); ps.forEach((p, i) => Object.assign(p.stats, { kills: list[i][0], deaths: list[i][1], damage: list[i][2], headshots: list[i][3], mvps: i ? 1 : 6 }));
    input.unlock(); step(0.02);
  },
};
// what a player sees at once: buttons and fields that can be pressed, and characters to read
function count() {
  const seen = (n) => { const r = n.getBoundingClientRect(); if (r.width < 2 || r.height < 2 || r.right < 0 || r.bottom < 0 || r.left > ui.clientWidth || r.top > ui.clientHeight) return false; for (let p = n; p && p !== ui; p = p.parentElement) { const s = getComputedStyle(p); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false; } return true; };
  let chars = 0; const walk = document.createTreeWalker(ui, NodeFilter.SHOW_TEXT); for (let n = walk.nextNode(); n; n = walk.nextNode()) if (n.parentElement && seen(n.parentElement)) chars += [...n.textContent.replace(/\s/g, '')].length;
  return { controls: [...ui.querySelectorAll('button, input, select, a[href]')].filter(seen).length, characters: chars };
}
const say = (x) => { if (Q.get('count')) document.title = JSON.stringify(x);  document.getElementById('report').textContent = typeof x === 'string' ? x : JSON.stringify(x, null, 1); };
async function runCheck(file) { // the checks are written for tools/shot.mjs, which runs them as the body of an async function
  const code = await (await fetch(file)).text(); return new (Object.getPrototypeOf(async () => {}).constructor)(code)();
}

const scene = Q.get('s') || 'home', inGame = ['hud', 'duo', 'spectate', 'board', 'buy', 'pause', 'result'].includes(scene);
if (inGame) still();
await (scenes[scene] || scenes.home)();
let last = performance.now(); const live = Q.get('live');
if (Q.get('check')) {
  try { const r = await runCheck(Q.get('check') === 'hud' ? '../src/hud/overlap.check.js' : 'menu.overlap.js'); say({ size: `${innerWidth}x${innerHeight}`, ...r }); } catch (e) { say(`failed: ${e.stack}`); }
} else requestAnimationFrame(function frame(now) { requestAnimationFrame(frame); const dt = Math.min(0.1, (now - last) / 1000); last = now; step(dt, live && !paused && !buy.open); });
if (Q.get('count')) setTimeout(() => say({ scene, ...count() }), 600);
document.documentElement.dataset.ready = '1';
