// Keyboard and mouse -> commands. Mouse movement is raw where the browser allows it, clicks keep their exact time inside the tick, and no key
// can get stuck when the window loses focus. Keys come from settings.get('binds') as { action: code } (KeyboardEvent.code, Mouse0..4, WheelUp, WheelDown).
import { BTN, clamp } from '../shared.js';
import { tickWindow } from '../net/clock.js';

const DEFAULTS = { forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', jump: 'Space', duck: 'ControlLeft', walk: 'ShiftLeft', fire: 'Mouse0', alt: 'Mouse2', reload: 'KeyR', inspect: 'KeyF', use: 'KeyE', primary: 'Digit1', secondary: 'Digit2', knife: 'Digit3', grenade: 'Digit4', last: 'KeyQ', buy: 'KeyB', scoreboard: 'Tab', chat: 'Enter' };
// used as long as nothing else is bound there. C: in most browsers Ctrl + W closes the tab, so there must be a crouch key without Ctrl.
const SPARE = { duck: 'KeyC', next: 'WheelDown', prev: 'WheelUp', drop: 'KeyG' };
const BITS = { forward: BTN.FWD, back: BTN.BACK, left: BTN.LEFT, right: BTN.RIGHT, jump: BTN.JUMP, duck: BTN.DUCK, walk: BTN.WALK, fire: BTN.FIRE, alt: BTN.ALT, reload: BTN.RELOAD, inspect: BTN.INSPECT, use: BTN.USE };
const SLOTS = { primary: 1, secondary: 2, knife: 3, grenade: 4 }, MAX_PITCH = 89 * Math.PI / 180, COUNT = 0.022 * Math.PI / 180;
const typing = (e) => { const t = e.target; return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || '')); };

/**
 * Drops the bogus jumps that some browsers report under pointer lock (a single huge step, usually when the hidden cursor is put back to the
 * middle). A jump is only believed when the next event goes the same way; then nothing of it is lost. Returns [dx, dy] to apply.
 */
export function createSpikeFilter() {
  let usual = 0, lastAt = -1e9, held = null;
  return {
    reset(now) { usual = 0; held = null; lastAt = now; },
    push(dx, dy, now) {
      const m = Math.hypot(dx, dy), idle = now - lastAt; lastAt = now; if (idle > 200) usual = 0;
      if (held) { const h = held, along = h.dx * dx + h.dy * dy, real = along > 0 && m > Math.hypot(h.dx, h.dy) * 0.12; held = null; if (real) { usual = Math.max(m, Math.hypot(h.dx, h.dy)); return [dx + h.dx, dy + h.dy]; } }
      else if (m > 160 && m > 10 * (usual + 6)) { held = { dx, dy }; return [0, 0]; }
      usual = Math.max(m, usual * 0.8); return [dx, dy];
    },
  };
}

export function createInput(canvas, settings) {
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || ''), listeners = new Map(), emit = (n, x) => { for (const f of listeners.get(n) || []) f(x); };
  const held = new Map(), taps = new Set(), gaps = new Set(); // held: code -> action; taps: pressed since the last tick; gaps: let go and pressed again since then
  let codes = new Map(), clicks = [], slot = 0, last = false, cycle = 0, want = false, plain = false, retry = 0, wheel = 0, wheelAt = 0; const filter = createSpikeFilter(), mouseCode = [];

  function readBinds() {
    const b = { ...DEFAULTS, ...(settings.get('binds') || {}) }; codes = new Map(); for (const [a, v] of Object.entries(b)) for (const c of Array.isArray(v) ? v : [v]) if (c) codes.set(c, a);
    for (const [a, c] of Object.entries(SPARE)) if (!codes.has(c)) codes.set(c, a);
  }
  readBinds(); if (settings.on) settings.on((k) => { if (k === 'binds') { readBinds(); clear(); } });
  const isDown = (action) => { for (const a of held.values()) if (a === action) return true; return false; };
  function clear() { for (const a of new Set(held.values())) emit('action', { id: a, down: false }); held.clear(); taps.clear(); gaps.clear(); clicks = []; slot = 0; last = false; cycle = 0; mouseCode.length = 0; }

  function press(code, at, repeat) {
    const a = codes.get(code); if (!a || held.has(code)) return a; const was = isDown(a); held.set(code, a); if (was || repeat) return a; // key repeat only restores a key that was held through a menu
    if (BITS[a]) { if (taps.has(a) || gaps.has('up:' + a)) gaps.add(a); taps.add(a); if (a === 'fire') { clicks.push({ at, yaw: I.yaw, pitch: I.pitch }); if (clicks.length > 2) clicks.shift(); } }
    else if (SLOTS[a]) { slot = SLOTS[a]; last = false; cycle = 0; } else if (a === 'last') { last = true; slot = 0; cycle = 0; } else if (a === 'next' || a === 'prev') { cycle = a === 'next' ? 1 : -1; slot = 0; last = false; }
    emit('action', { id: a, down: true }); return a;
  }
  function release(code) { const a = held.get(code); if (!a) return; held.delete(code); if (isDown(a)) return; if (BITS[a] && !taps.has(a)) gaps.add('up:' + a); emit('action', { id: a, down: false }); }

  const I = {
    yaw: 0, pitch: 0, scale: 1, enabled: false, raw: false, touchMode: false, get locked() { return document.pointerLockElement === canvas; }, get wantsLock() { return want; }, binds: () => Object.fromEntries([...codes].map(([c, a]) => [a, c])), actionOf: (code) => codes.get(code) || null, held: isDown, clear,
    setAction(action, down) {
      if (!BITS[action]) return;
      const key = 'V:' + action;
      if (down) {
        if (held.has(key)) return;
        const was = isDown(action); held.set(key, action); if (was) return;
        if (taps.has(action) || gaps.has('up:' + action)) gaps.add(action);
        taps.add(action);
        if (action === 'fire') { clicks.push({ at: performance.now(), yaw: I.yaw, pitch: I.pitch }); if (clicks.length > 2) clicks.shift(); }
        emit('action', { id: action, down: true });
      } else {
        if (!held.has(key)) return;
        held.delete(key); if (isDown(action)) return;
        if (!taps.has(action)) gaps.add('up:' + action);
        emit('action', { id: action, down: false });
      }
    },
    addLook(dx, dy) {
      const k = (settings.get('sensitivity') || 1) * 0.0052 * I.scale;
      I.yaw -= dx * k; I.pitch = clamp(I.pitch - dy * k * (settings.get('invertY') ? -1 : 1), -MAX_PITCH, MAX_PITCH);
    },
    selectSlot(n) { slot = n; last = false; cycle = 0; },
    on(name, fn) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(fn); return () => listeners.get(name).delete(fn); }, // 'action' { id, down }, 'lock' bool
    /** Captures the mouse; needs a click or key press shortly before. If the browser refuses (it does for a second after Esc), the next click on the picture tries again. */
    async lock() {
      want = true; clearTimeout(retry); if (I.locked) return true; const raw = !plain && settings.get('rawInput') !== false;
      try { const r = raw ? canvas.requestPointerLock({ unadjustedMovement: true }) : canvas.requestPointerLock(); if (r && r.then) await r; I.raw = raw && !!(r && r.then); return true; } catch (e) {
        if (raw && e && e.name === 'NotSupportedError') { plain = true; return I.lock(); } if (want) retry = setTimeout(() => { if (want && !I.locked && document.hasFocus()) I.lock(); }, 1300); return false;
      }
    },
    unlock() { want = false; clearTimeout(retry); if (I.locked) document.exitPointerLock(); },
    /** Full screen; there Chrome and Edge also hand over Ctrl + W and friends. */
    async fullscreen(on = !document.fullscreenElement) { try { if (!on) { await document.exitFullscreen(); return false; } await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); if (navigator.keyboard && navigator.keyboard.lock) await navigator.keyboard.lock(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyT', 'KeyN', 'KeyQ', 'KeyE', 'KeyF', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Tab']); return true; } catch { return false; } },
    /** One command. fireFrac: when inside the tick the trigger went down; fireYaw/firePitch: where the player aimed at that moment. last, cycle: for the session (slotOf). */
    sample(tick) {
      const c = { seq: 0, buttons: 0, yaw: I.yaw, pitch: I.pitch, slot: 0, fireFrac: -1, viewTick: tick }; if (!I.enabled) { taps.clear(); gaps.clear(); clicks = []; slot = 0; last = false; cycle = 0; return c; }
      const again = []; for (const a in BITS) { if (a === 'fire') continue; const gap = gaps.has(a); if (gap) { again.push(a); continue; } if (taps.has(a) || isDown(a)) c.buttons |= BITS[a]; } // pressed twice within a tick: one tick without, then again
      const w = tickWindow, k = clicks[0]; if (k && (k.at < w.end || w.last)) { clicks.shift(); c.buttons |= BTN.FIRE; c.fireFrac = clamp((k.at - w.start) / (w.end - w.start || 1), 0, 1); c.fireYaw = k.yaw; c.firePitch = k.pitch; } else if (!k && isDown('fire')) c.buttons |= BTN.FIRE;
      taps.clear(); gaps.clear(); for (const a of again) taps.add(a); c.slot = slot; c.last = last; c.cycle = cycle; slot = 0; last = false; cycle = 0; return c;
    },
  };

  const when = (e) => { const n = performance.now(); return e.timeStamp > 0 && e.timeStamp <= n + 1 && n - e.timeStamp < 500 ? e.timeStamp : n; }, playing = () => I.locked && I.enabled;
  const listen = (t, n, f, o) => { t.addEventListener(n, f, o); offs.push(() => t.removeEventListener(n, f, o)); }, offs = [];
  listen(window, 'keydown', (e) => {
    if (typing(e)) return; if (e.metaKey && !/^Meta/.test(e.code)) return; // Cmd + key belongs to the browser
    press(e.code, when(e), e.repeat); if (I.locked && !/^F\d+$/.test(e.code)) e.preventDefault();
  });
  listen(window, 'keyup', (e) => { release(e.code); if (/^Meta/.test(e.code)) { for (const c of [...held.keys()]) if (!/^Mouse/.test(c)) release(c); } }); // macOS does not report keys let go while Cmd is down
  listen(document, 'mousedown', (e) => {
    if (!I.locked) { if (want && e.target === canvas) I.lock(); return; }
    const button = mac && e.ctrlKey && e.button === 2 && e.buttons === 1 ? 0 : e.button; // Ctrl + click is a right click to macOS, but Ctrl is the crouch key
    mouseCode[e.button] = 'Mouse' + button; press('Mouse' + button, when(e)); e.preventDefault();
  });
  listen(document, 'mouseup', (e) => { release(mouseCode[e.button] || 'Mouse' + e.button); if (I.locked) e.preventDefault(); });
  listen(document, 'wheel', (e) => {
    if (!I.locked) return; e.preventDefault(); const t = performance.now(); if (t - wheelAt > 150 || Math.sign(e.deltaY) !== Math.sign(wheel)) wheel = 0; wheel += e.deltaY * (e.deltaMode === 1 ? 33 : 1); if (Math.abs(wheel) < 30 && t - wheelAt < 150) { wheelAt = t; return; } wheelAt = t; // trackpads send crumbs
    if (!wheel) return; const code = wheel < 0 ? 'WheelUp' : 'WheelDown'; wheel = 0; held.delete(code); press(code, when(e)); release(code);
  }, { passive: false });
  listen(document, 'mousemove', (e) => {
    if (!I.locked) return; const [dx, dy] = filter.push(e.movementX || 0, e.movementY || 0, performance.now()); if (!dx && !dy) return;
    const k = (settings.get('sensitivity') || 1) * COUNT * I.scale; I.yaw -= dx * k; I.pitch = clamp(I.pitch - dy * k * (settings.get('invertY') ? -1 : 1), -MAX_PITCH, MAX_PITCH);
  });
  listen(document, 'pointerlockchange', () => { clear(); filter.reset(performance.now()); if (I.locked) want = true; emit('lock', I.locked); });
  listen(window, 'blur', clear); listen(document, 'visibilitychange', () => { if (document.hidden) clear(); }); listen(document, 'contextmenu', (e) => { if (I.locked || e.target === canvas) e.preventDefault(); });
  listen(window, 'beforeunload', (e) => { if (playing()) { e.preventDefault(); e.returnValue = ''; } }); // Ctrl + W while crouching forward: ask first
  I.dispose = () => { for (const f of offs) f(); };
  return I;
}
