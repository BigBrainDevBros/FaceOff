// Entry point: builds the modules, starts and ends matches, and decides which layer has the keyboard and mouse. Owner: lead.
// What happens inside a running match is in match/match.js.
import { createRenderer } from './render/renderer.js';
import { buildMapView } from './render/mapview.js';
import { createInput } from './client/input.js';
import { mountDevAutoButton, stepDevAuto } from './client/devauto.js';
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
import { createMatch } from './match/match.js';
import { MAPS, DEFAULT_MAP } from './maps/index.js';
import { clamp, lerp } from './shared.js';
import { setLang, t } from './i18n.js';

const canvas = document.getElementById('view'), root = document.getElementById('ui'), query = new URLSearchParams(location.search);
const auto = query.has('auto'); // ?auto=<level>[&rules=duo][&map=<id>]: a bot match without a mouse, for tests and screenshots
const OPEN = { bots: createLocalSession, host: createHostSession, join: createGuestSession };

function storage() { try { return localStorage; } catch { return { getItem: () => null, setItem() {} }; } }
const settings = createSettings(storage()); setLang(settings.get('lang'));
const renderer = createRenderer(canvas, settings), input = createInput(canvas, settings), audio = createAudio(settings);
const account = createAccount(settings), progress = createProgress(account);
let match = null, paused = false, warmed = false;

const app = {
  settings, account, progress, audio, t, renderer, input, MAPS,
  get session() { return match && match.session; }, get sim() { return match && match.session.sim; }, get me() { return match && match.session.predicted; },
  /** Which layer is in front. Exactly one of them gets the input. */
  get layer() { return !match ? 'home' : paused ? 'pause' : buyMenu.open ? 'buy' : 'play'; },

  /** opt: { mode: 'bots'|'host'|'join', rules: 'duel'|'duo', level, code, team, profile, map }. Resolves with the session. */
  async start(opt) {
    app.leave(true); menu.loading(true); // the menu has it up already when the match was started there
    return open(opt);
  },
  leave(quiet) {
    if (!match) return;
    const old = match; match = null; paused = false; old.close(); hud.setVisible(false); buyMenu.close();
    if (!quiet) { input.unlock(); menu.show(); }
  },
  pause() { if (!match) return; paused = true; buyMenu.close(); input.unlock(); menu.pause(); },
  resume() { paused = false; buyMenu.close(); menu.hide(); audio.unlock(); input.lock(); },
  buy(item) { return match ? match.session.buy(item) : { ok: false }; },
};
const viewmodel = createViewmodel(renderer, settings), hud = createHud(root, settings), menu = createMenu(root, app), buyMenu = createBuyMenu(root, app), touch = createTouchControls(root, input, app);
Object.assign(app, { hud, menu, buyMenu });
hud.setVisible(false); menu.show(); mountDevAutoButton();

async function open(opt) {
  const map = MAPS[opt.map] || MAPS[DEFAULT_MAP];
  const session = await OPEN[opt.mode || 'bots']({ ...opt, rules: opt.rules || 'duel', map, maps: MAPS, profile: opt.profile || settings.get('profile'), name: account.name(), account });
  try {
    const { sim, predicted } = session;
    const own = { view: buildMapView(sim.map, renderer), fx: createFx(renderer, sim.world), camera: createCameraFeel(settings), character: (team) => createCharacter(renderer, team) }; // a guest gets the host's map
    if (!warmed) { warmed = true; viewmodel.prewarm(); }
    match = createMatch(session, { renderer, input, settings, viewmodel, hud, audio, buyMenu, menu, progress, ...own });
    input.yaw = predicted ? predicted.yaw : 0; input.pitch = 0;
  } catch (e) { session.close(); throw e; } // nobody would be left to close the room
  hud.setVisible(true); app.resume();
  return session;
}

// ---- keyboard and mouse ----
const typing = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '');
input.on('lock', (locked) => { if (!locked && app.layer === 'play' && !auto) app.pause(); }); // Esc, or the window lost the mouse
input.on('mark', () => { if (match) match.mark(); });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keydown', (e) => {
  if (e.repeat || typing(e) || !match || paused || input.actionOf(e.code) !== 'buy') return;
  buyMenu.toggle(); if (buyMenu.open) input.unlock(); else input.lock();
});

// ---- frames ----
let last = performance.now(), fps = 60;
function step(dt, now) {
  const playing = app.layer === 'play'; input.enabled = playing && (input.locked || input.touchMode || auto); touch.setActive(playing);
  if (playing && match.session.kind === 'local') stepDevAuto(input, match.session.predicted, match.session.remotes().values(), dt);
  if (match) match.frame(dt, now, fps); else menu.update(dt); // the pages out of a match cover the whole window: nothing to draw behind them
}
function frame(now) {
  requestAnimationFrame(frame);
  const cap = +settings.get('fpsCap') || 0; if (cap && now - last < 1000 / cap - 1.5) return;
  const dt = clamp((now - last) / 1000, 0, 0.1); last = now; if (dt > 0) fps = lerp(fps, 1 / dt, 0.05);
  step(dt, now);
}

// test hook: only on a local address
if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) globalThis.__next = { app, renderer, input, hud, vm: viewmodel, get game() { return match; }, step };
if (auto) app.start({ mode: 'bots', rules: query.get('rules') || 'duel', map: query.get('map') || undefined, level: +query.get('auto') || 1 }).catch((e) => { console.error(e); menu.show(); });
requestAnimationFrame(frame);
document.documentElement.dataset.ready = '1';
