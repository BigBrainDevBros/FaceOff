import test from 'node:test'; import assert from 'node:assert/strict';
import { createSettings, SCHEMA, ACTIONS, encodeCrosshair, decodeCrosshair, keyName } from '../src/settings.js';
import { CATEGORIES, itemsOf, categoryOf } from '../src/menu/catalog.js';
import { WEAPONS } from '../src/sim/weapons.js';

const store = (init) => { const m = new Map(init === undefined ? [] : [['faceoff.next.settings', init]]); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m }; };

test('every setting has a default and both languages', () => {
  const walk = (f, k) => {
    if (f.type === 'group') return Object.entries(f.fields).forEach(([n, g]) => walk(g, `${k}.${n}`));
    if (f.type === 'binds') return;
    assert.ok(f.label.zh && f.label.en, k); assert.notEqual(f.def, undefined, k);
    for (const o of f.options || []) { assert.ok(o.label.zh && o.label.en, k); if (o.hint) assert.ok(o.hint.zh && o.hint.en); }
  };
  Object.entries(SCHEMA).forEach(([k, f]) => walk(f, k));
  for (const a of ACTIONS) assert.ok(a.label.zh && a.label.en, a.id);
  assert.equal(new Set(ACTIONS.map((a) => a.def)).size, ACTIONS.length, 'default keys do not clash');
});

test('broken or old stored data becomes valid settings', () => {
  for (const bad of ['nonsense', '[1,2]', 'null', '"x"', '{"crosshair":7,"binds":"no","sensitivity":"fast","quality":"ultra"}']) {
    const s = createSettings(store(bad));
    assert.equal(s.get('sensitivity'), 1.6, bad); assert.equal(s.get('quality'), 'auto'); assert.equal(s.get('binds').forward, 'KeyW'); assert.equal(s.get('crosshair').size, 3); assert.equal(s.get('profile'), 'casual');
  }
  const s = createSettings(store(JSON.stringify({ sensitivity: 99, crosshair: { size: 5 }, binds: { jump: 'WheelDown', walk: 'KeyB' }, mine: { a: 1 } })));
  assert.equal(s.get('sensitivity'), 10); assert.equal(s.get('crosshair').size, 5); assert.equal(s.get('crosshair').color, '#4dff7c', 'nested defaults are merged');
  assert.equal(s.get('binds').jump, 'WheelDown'); assert.equal(s.get('binds').buy, '', 'a default is not forced onto a key already in use'); assert.equal(s.get('binds').fire, 'Mouse0');
  assert.deepEqual(s.get('mine'), { a: 1 }, 'keys of other modules survive');
});

test('set validates, notifies, saves and accepts dotted keys', () => {
  const st = store(), s = createSettings(st), seen = []; s.on((k, v) => seen.push([k, v]));
  s.set('crosshair.size', 40); assert.equal(s.get('crosshair.size'), 12); assert.equal(s.get('crosshair').gap, 0); assert.equal(seen.at(-1)[0], 'crosshair');
  s.set('vmFov', 10); assert.equal(s.get('vmFov'), 54); s.set('lang', 'xx'); assert.equal(s.get('lang'), 'zh');
  assert.equal(createSettings(st).get('crosshair').size, 12);
  s.reset('crosshair'); assert.equal(s.get('crosshair').size, 3); assert.equal(s.get('vmFov'), 54);
});

test('rebinding moves a key and reports what lost it', () => {
  const s = createSettings(store());
  assert.deepEqual(s.bind('jump', 'KeyW'), ['forward']); assert.equal(s.get('binds').forward, ''); assert.equal(s.actionFor('KeyW'), 'jump'); assert.deepEqual(s.conflicts(), []);
  s.set('binds', { ...s.get('binds'), use: 'KeyW' }); assert.deepEqual(s.conflicts(), [['KeyW', ['jump', 'use']]]);
  s.reset('keys'); assert.equal(s.get('binds').forward, 'KeyW'); assert.equal(keyName('Mouse0').zh, '鼠标左键'); assert.equal(keyName('KeyG').en, 'G'); assert.equal(keyName('').en, 'Unbound');
});

test('crosshair codes go round trip and reject rubbish', () => {
  const c = { style: 'dynamic', size: 4.5, gap: -2, thick: 1.5, outline: false, outlineThick: 2, t: true, dot: true, color: '#ff5cf0', alpha: 0.75, follow: false };
  assert.deepEqual(decodeCrosshair(encodeCrosshair(c)), c);
  assert.deepEqual(decodeCrosshair(` ${encodeCrosshair(c).toLowerCase()} `), c);
  for (const bad of ['', 'FO1-zz', 'hello', null]) assert.equal(decodeCrosshair(bad), null);
});

test('every gun appears in exactly one buy column', () => {
  const guns = Object.values(WEAPONS).filter((w) => w.slot === 1 || w.slot === 2).map((w) => w.id);
  const listed = CATEGORIES.flatMap((c) => itemsOf(c.id));
  for (const id of guns) { assert.ok(categoryOf(id), id); assert.equal(listed.filter((x) => x === id).length, 1, id); }
  assert.ok(!listed.includes('knife'));
  assert.ok(itemsOf('rifle', 1).includes('ak47') && !itemsOf('rifle', 0).includes('ak47'));
});
