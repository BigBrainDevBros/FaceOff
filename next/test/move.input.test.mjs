// Input: clicks shorter than a tick, sub-tick time, rebinding, stuck keys, bogus mouse jumps. Owner: movement+net.
import test from 'node:test'; import assert from 'node:assert/strict'; import { BTN } from '../src/shared.js'; import { tickWindow } from '../src/net/clock.js'; import { createSettings } from '../src/settings.js'; import { slotOf } from '../src/net/base.js';

function page(platform = 'Win32') {
  const mk = () => { const L = {}; return { L, addEventListener(n, f) { (L[n] ||= []).push(f); }, removeEventListener() {}, fire(n, e = {}) { const x = { target: null, preventDefault() { x.stopped = true; }, timeStamp: performance.now(), ...e }; for (const f of L[n] || []) f(x); return x; } }; }, win = mk(), doc = Object.assign(mk(), { pointerLockElement: null, hidden: false, hasFocus: () => true, exitPointerLock() { doc.pointerLockElement = null; doc.fire('pointerlockchange'); } }), canvas = { requestPointerLock(o) { canvas.asked.push(o); if (o && canvas.old) return Promise.reject(Object.assign(new Error(), { name: 'NotSupportedError' })); doc.pointerLockElement = canvas; doc.fire('pointerlockchange'); return Promise.resolve(); }, asked: [] };
  Object.assign(globalThis, { window: win, document: doc }); Object.defineProperty(globalThis, 'navigator', { value: { platform }, configurable: true }); return { win, doc, canvas };
}
const { createInput, createSpikeFilter } = await import('../src/client/input.js');
const store = () => { const m = {}; return { getItem: (k) => m[k] ?? null, setItem: (k, v) => { m[k] = v; } }; };
async function make(platform) { const P = page(platform), settings = createSettings(store()), I = createInput(P.canvas, settings); await I.lock(); I.enabled = true; const tick = (start = performance.now() - 16, last = true) => { tickWindow.start = start; tickWindow.end = start + 15.625; tickWindow.last = last; return I.sample(1); }; return { ...P, settings, I, tick }; }

test('keys, taps shorter than a tick, and slots', async () => {
  const { win, I, tick, settings } = await make(); win.fire('keydown', { code: 'KeyW' }); win.fire('keydown', { code: 'Space' }); win.fire('keyup', { code: 'Space' }); assert.equal(tick().buttons, BTN.FWD | BTN.JUMP); assert.equal(tick().buttons, BTN.FWD);
  win.fire('keydown', { code: 'Space' }); tick(); win.fire('keyup', { code: 'Space' }); win.fire('keydown', { code: 'Space' }); assert.equal(tick().buttons, BTN.FWD, 'let go and pressed again: one tick without'); assert.equal(tick().buttons, BTN.FWD | BTN.JUMP);
  win.fire('keydown', { code: 'Digit3' }); assert.equal(tick().slot, 3); assert.equal(tick().slot, 0); win.fire('keydown', { code: 'KeyQ' }); assert.equal(tick().last, true); win.fire('keydown', { code: 'KeyC' }); assert.ok(tick().buttons & BTN.DUCK, 'crouch without Ctrl');
  settings.bind('duck', 'KeyV'); settings.bind('jump', 'KeyC'); win.fire('keydown', { code: 'KeyC' }); assert.equal(tick().buttons, BTN.JUMP); win.fire('keydown', { code: 'KeyV' }); assert.ok(tick().buttons & BTN.DUCK); I.enabled = false; assert.equal(tick().buttons, 0);
});
test('clicks: every one counts, with its time and aim', async () => {
  const { doc, I, tick } = await make(), t = performance.now(); I.yaw = 1; doc.fire('mousedown', { button: 0, timeStamp: t }); doc.fire('mouseup', { button: 0 }); I.yaw = 2;
  let c = tick(t - 10); assert.ok(c.buttons & BTN.FIRE); assert.ok(Math.abs(c.fireFrac - 0.64) < 0.01); assert.equal(c.fireYaw, 1); assert.equal(c.yaw, 2); c = tick(); assert.equal(c.buttons, 0); assert.equal(c.fireFrac, -1);
  doc.fire('mousedown', { button: 0, timeStamp: t }); c = tick(t - 40, false); assert.equal(c.buttons, 0, 'belongs to the next tick of this frame'); c = tick(t - 24); assert.ok(c.buttons & BTN.FIRE && c.fireFrac === 1); c = tick(); assert.ok(c.buttons & BTN.FIRE && c.fireFrac === -1, 'held'); doc.fire('mouseup', { button: 0 }); doc.fire('mousedown', { button: 0 }); assert.ok(tick().fireFrac >= 0, 'released and pressed between two ticks');
});
test('nothing stays pressed after losing focus, the lock or a Cmd shortcut', async () => {
  const { win, doc, I, tick } = await make('MacIntel'); for (const lose of [() => win.fire('blur'), () => { doc.exitPointerLock(); doc.pointerLockElement = null; }, () => { win.fire('keydown', { code: 'MetaLeft', metaKey: true }); win.fire('keyup', { code: 'MetaLeft' }); }]) { win.fire('keydown', { code: 'KeyW' }); assert.ok(tick().buttons & BTN.FWD); lose(); assert.equal(tick().buttons, 0); await I.lock(); }
  win.fire('keydown', { code: 'KeyW', metaKey: true }); assert.equal(tick().buttons, 0); win.fire('keydown', { code: 'KeyW', repeat: true }); assert.equal(tick().buttons, BTN.FWD, 'held through a menu'); win.fire('keydown', { code: 'ControlLeft' }); doc.fire('mousedown', { button: 0, ctrlKey: true, buttons: 1 }); assert.equal(tick().buttons, BTN.FWD | BTN.DUCK | BTN.FIRE); win.fire('keydown', { code: 'KeyA', target: { tagName: 'INPUT' } }); assert.equal(tick().buttons & BTN.LEFT, 0);
});
test('mouse: scale, pitch limit, raw input with fallback, wheel', async () => {
  const { doc, I, canvas, tick, settings } = await make(); assert.deepEqual(canvas.asked, [{ unadjustedMovement: true }]); assert.equal(I.raw, true); settings.set('sensitivity', 2); I.scale = 0.5; for (let i = 0; i < 10; i++) doc.fire('mousemove', { movementX: 100, movementY: 0 }); assert.ok(Math.abs(I.yaw + 22 * Math.PI / 180) < 1e-9); for (let i = 0; i < 200; i++) doc.fire('mousemove', { movementX: 0, movementY: -120 }); assert.ok(I.pitch < 1.554 && I.pitch > 1.55);
  doc.fire('wheel', { deltaY: 100, deltaMode: 0 }); const c = tick(); assert.equal(c.cycle, 1); const p = { slot: 1, lastSlot: 3, weapons: { 1: {}, 2: null, 3: {}, 4: [] } }; assert.equal(slotOf(p, c), 3); assert.equal(slotOf(p, { last: true }), 3); assert.equal(slotOf(p, { slot: 2 }), 2); assert.equal(slotOf({ ...p, slot: 3 }, c), 1);
  const P = page(); P.canvas.old = true; const J = createInput(P.canvas, createSettings(store())); assert.equal(await J.lock(), true); assert.equal(P.canvas.asked.length, 2); assert.equal(J.raw, false);
});
test('bogus mouse jumps are dropped, real flicks are kept whole', () => {
  const f = createSpikeFilter(), sum = (l) => l.reduce((s, [x, y], i) => { const r = f.push(x, y, 1000 + i * 8); return [s[0] + r[0], s[1] + r[1]]; }, [0, 0]); f.reset(1000);
  assert.deepEqual(sum([[3, 0], [4, 1], [-640, 12], [4, 0], [5, 0]]), [16, 1]); f.reset(1000); const flick = [[2, 0], [9, 0], [60, 0], [420, 6], [900, 10], [700, 4], [120, 0], [8, 0]]; assert.deepEqual(sum(flick), flick.reduce((s, q) => [s[0] + q[0], s[1] + q[1]], [0, 0])); f.reset(1000); assert.deepEqual(sum([[0, 1], [500, 0], [800, 0], [300, 0]]), [1600, 1]);
});

test('the middle button marks a place, once per press, until it is given to something else', async () => {
  const { doc, I, settings } = await make(); let marks = 0; I.on('mark', () => marks++); for (let i = 0; i < 2; i++) { doc.fire('mousedown', { button: 1 }); doc.fire('mouseup', { button: 1 }); } assert.equal(marks, 2); settings.bind('last', 'Mouse1'); doc.fire('mousedown', { button: 1 }); assert.equal(marks, 2);
});

test('buttons on a touch screen act like keys and never ask for the mouse', async () => {
  const { win, I, canvas, tick } = await make(); I.setAction('forward', true); I.setAction('jump', true); I.setAction('jump', false); assert.equal(tick().buttons, BTN.FWD | BTN.JUMP); assert.equal(tick().buttons, BTN.FWD);
  win.fire('keydown', { code: 'KeyW' }); I.setAction('forward', false); assert.equal(tick().buttons, BTN.FWD, 'the key is still down'); win.fire('keyup', { code: 'KeyW' }); assert.equal(tick().buttons, 0);
  I.setAction('fire', true); I.setAction('fire', false); const c = tick(); assert.ok(c.buttons & BTN.FIRE && c.fireFrac >= 0, 'a short press still fires'); I.selectSlot(3); assert.equal(tick().slot, 3);
  const yaw = I.yaw; I.addLook(100, 0); assert.ok(I.yaw < yaw); const asked = canvas.asked.length; I.touchMode = true; assert.equal(await I.lock(), true); assert.equal(canvas.asked.length, asked);
});

test('the developer auto mode turns to an enemy it knows of, fires and reloads', async () => {
  const { stepDevAuto } = await import('../src/client/devauto.js'), { I } = await make(), me = { id: 1, team: 0, alive: true, pos: [0, 0, 0], slot: 1, weapons: { 1: { mag: 0 } } }, foe = { id: 2, team: 1, alive: true, pos: [100, 0, 0] };
  const run = (list) => { let shots = 0; for (let i = 0; i < 90; i++) { stepDevAuto(I, me, list, 1 / 60); if (I.held('fire')) shots++; } return shots; };
  I.yaw = 0; assert.equal(run([foe]), 0); assert.equal(I.yaw, 0, 'off unless the site switched it on');
  globalThis.BB = { dev: { isAutoActive: () => true } };
  try { assert.equal(run([{ ...foe, hidden: true }]), 0); assert.ok(run([foe]) > 0); assert.ok(Math.abs(I.yaw + Math.PI / 2) < 0.01, 'looks along +x'); assert.ok(I.held('reload')); } finally { delete globalThis.BB; }
});
