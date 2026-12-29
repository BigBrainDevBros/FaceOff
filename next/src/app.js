// Entry point and frame loop: wires the modules together. Owned by the lead.
import { createRenderer } from './render/renderer.js';
import { buildMapView } from './render/mapview.js';
import { createInput } from './client/input.js';
import { isDevAutoActive, stepDevAuto, stepDevAutoLoop } from './client/devauto.js';
import { createTouchControls } from './client/touch.js';
import { createCameraFeel } from './view/camera.js';
import { createViewmodel } from './viewmodel/viewmodel.js';
import { createCharacter } from './viewmodel/character.js';
import { createFx } from './fx/fx.js';
import { createAudio } from './audio/audio.js';
import { createHud } from './hud/hud.js';
import { createMenu } from './menu/menu.js';
import { createBuyMenu } from './menu/buymenu.js';
import { createAccount, createProgress } from './account/account.js';
import { createSettings } from './settings.js';
import { createLocalSession, createHostSession, createGuestSession } from './net/session.js';
import { MAPS, DEFAULT_MAP } from './maps/index.js';
import { BTN, clamp, lerp } from './shared.js';
import { setLang, t } from './i18n.js';

const canvas = document.getElementById('view'), ui = document.getElementById('ui'), Q = new URLSearchParams(location.search);
let store = null; try { store = localStorage; } catch { store = { getItem: () => null, setItem() {} }; }
const settings = createSettings(store); setLang(settings.get('lang'));
const renderer = createRenderer(canvas, settings), input = createInput(canvas, settings), account = createAccount(settings), progress = createProgress(account);
const audio = createAudio(settings);
let warmed = false, game = null, last = performance.now(), fps = 60, paused = false;

// a plain cover while meshes and textures are made; resolves once it is on the screen
const cover = document.createElement('div'); cover.style.cssText = 'position:fixed;inset:0;z-index:99999;display:none;place-items:center;background:#0b0e11;color:#e9e4d8;font:500 18px "Inter","Segoe UI","PingFang SC","Microsoft YaHei",system-ui,sans-serif;letter-spacing:.08em'; ui.appendChild(cover);
function loading(on) { cover.textContent = t('正在载入…', 'Loading…'); cover.style.display = on ? 'grid' : 'none'; return on ? new Promise((ok) => { const id = setTimeout(ok, 120); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(id); ok(); })); }) : null; }
const app = {
  settings, account, progress, audio, t, renderer, input, MAPS,
  get session() { return game && game.session; }, get sim() { return game && game.session.sim; }, get me() { return game && game.session.predicted; },
  async start(opt) {
    app.leave(true); await loading(true);
    try { return await app.open(opt); } finally { loading(false); }
  },
  async open(opt) {
    const map = MAPS[opt.map || DEFAULT_MAP], profile = opt.profile || settings.get('profile'), base = { ...opt, map, profile, name: account.name(), account };
    const session = await (opt.mode === 'host' ? createHostSession(base) : opt.mode === 'join' ? createGuestSession({ ...base, maps: MAPS }) : createLocalSession(base));
    const view = buildMapView(session.sim.map, renderer);
    if (!warmed) { warmed = true; vm.prewarm && vm.prewarm(); }
    game = { session, view, fx: createFx(renderer, session.sim.world), chars: new Map(), cam: createCameraFeel(settings) };
    input.yaw = session.predicted ? session.predicted.yaw : 0; input.pitch = 0; hud.setVisible(true); app.resume(); return session;
  },
  leave(quiet) { if (!game) return; game.session.close(); game.view.dispose(); game.fx.dispose(); for (const c of game.chars.values()) c.dispose(); game = null; hud.setVisible(false); buy.close(); touch.setActive(false); if (!quiet) { input.unlock(); menu.show(); } },
  resume() { paused = false; menu.hide(); audio.unlock(); if (!input.touchMode) input.lock(); }, pause() { if (!game) return; paused = true; touch.setActive(false); menu.pause(); },
  buy(item) { return game ? game.session.buy(item) : { ok: false }; },
};
const vm = createViewmodel(renderer, settings), hud = createHud(ui, settings), menu = createMenu(ui, app), buy = createBuyMenu(ui, app), touch = createTouchControls(ui, input, app);
hud.setVisible(false); menu.show(); app.hud = hud; app.menu = menu; app.buyMenu = buy;
document.addEventListener('pointerlockchange', () => { if (!input.locked && !input.touchMode && game && !buy.open && !paused && !Q.has('auto') && !isDevAutoActive()) app.pause(); });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keydown', (e) => { if (e.code === ((settings.get('binds') || {}).buy || 'KeyB') && game && !paused && !e.repeat && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName || '')) { buy.toggle(); if (buy.open) input.unlock(); else input.lock(); } });

function frame(now) {
  requestAnimationFrame(frame);
  const cap = +settings.get('fpsCap') || 0; if (cap && now - last < 1000 / cap - 1.5) return;
  const dt = clamp((now - last) / 1000, 0, 0.1); last = now; if (dt > 0) fps = lerp(fps, 1 / dt, 0.05);
  stepDevAutoLoop(app, now);
  if (!game) { touch.setActive(false); menu.update(dt); renderer.render(dt, null, false); return; }
  step(dt, now);
}
let inspectHeld = 0;
function step(dt, now) {
  const S = game.session; const online = !!(S.remote || S.isOnline);
  input.enabled = !paused && !buy.open && (input.locked || input.touchMode || Q.has('auto') || (isDevAutoActive() && !online));
  touch.setActive(!!game && !paused && !buy.open);
  if (S.predicted) stepDevAuto(input, S.predicted, S.sim && S.sim.players, dt, online);
  const events = S.advance(dt, (tick) => { const c = input.sample(tick), down = c.buttons & BTN.INSPECT; if (down && !inspectHeld) vm.inspect && vm.inspect(); inspectHeld = down; return c; });
  const me = S.predicted; if (!me) { renderer.render(dt, null, false); return; }
  const eye = S.eye(); // smoothed between ticks, over stairs and after corrections
  const remotes = S.remotes(), ctx = { sim: S.sim, session: S, me, meId: S.meId, remotes, alpha: S.alpha, now: now / 1000, settings, ping: S.ping, fps, profile: S.sim.profile, spectating: 0, view: { pos: eye.slice(), yaw: input.yaw, pitch: input.pitch, fov: 90, thirdPerson: false } };
  game.ctx = ctx;
  for (const e of events) { // respawn: take the spawn direction
    if (e.t === 'phase' && e.phase === 'freeze') { input.yaw = me.yaw; input.pitch = 0; ctx.view.yaw = me.yaw; ctx.view.pitch = 0; }
    for (const m of [game.cam, vm, game.fx, audio, hud, game.view]) m.onEvent && m.onEvent(e, ctx);
    progress.onEvent && progress.onEvent(e, ctx);
    if (e.t === 'matchend') progress.onMatchEnd(ctx, e);
  }
  const c = game.cam.update(dt, ctx); input.scale = c.sensScale || 1;
  ctx.view.fov = c.fov; ctx.view.pos[1] += c.dy || 0; ctx.view.yaw += c.yaw; ctx.view.pitch += c.pitch; ctx.view.roll = c.roll || 0; ctx.cam = c;
  if (!me.alive) { ctx.view.pos[1] = me.pos[1] + 20; ctx.view.thirdPerson = true; }
  renderer.camera.position.set(...ctx.view.pos); renderer.camera.rotation.set(ctx.view.pitch, ctx.view.yaw, ctx.view.roll); renderer.setFov(ctx.view.fov); renderer.camera.updateMatrixWorld();
  for (const [id, p] of remotes) { let ch = game.chars.get(id); if (ch && ch.team !== p.team) { ch.dispose(); ch = null; } // sides swap at half time
    if (!ch) { ch = createCharacter(renderer, p.team); ch.team = p.team; game.chars.set(id, ch); } for (const e of events) ch.onEvent(e, ctx, id); ch.update(dt, p, ctx); if (p.hidden) ch.group.visible = false; }
  for (const [id, ch] of game.chars) if (!remotes.has(id)) { ch.dispose(); game.chars.delete(id); }
  vm.update(dt, ctx); ctx.muzzle = vm.muzzleWorld ? vm.muzzleWorld(renderer.camera) : null;
  game.fx.update(dt, ctx); game.view.update(dt, ctx); audio.update(dt, ctx); hud.update(dt, ctx); buy.update(dt, ctx); menu.update(dt, ctx);
  renderer.render(dt, ctx, me.alive && !(me.scope > 0));
}
// test hook: only on a local address
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) globalThis.__next = { app, renderer, input, hud, vm, get game() { return game; }, step };
if (Q.has('auto')) app.start({ mode: 'bots', level: +Q.get('auto') || 1 });
requestAnimationFrame(frame);
document.documentElement.dataset.ready = '1';
