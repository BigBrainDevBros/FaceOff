// The whole game, bundled, on a page without a browser (page.kit.mjs): every page of the menu, a bot match to its end, on every map, with mouse and with touch.
import test from 'node:test'; import assert from 'node:assert/strict'; import { openPage } from './page.kit.mjs'; import { bundle } from '../tools/bundle.mjs'; import { trialHtml } from '../tools/trial.mjs'; import { MAPS } from '../src/maps/index.js';

const clean = (p, where) => { assert.deepEqual(p.errors.map((e) => e.slice(0, 600)), [], where); };
const box = (p) => p.document.querySelector('.fxm'), pageOf = (p) => (box(p).classList.contains('is-off') ? '' : box(p).dataset.page);
async function until(p, ok, limit, dt = 1 / 30) { for (let t = 0; t < limit; t += 2) { if (ok()) return true; await p.step(2, dt); } return ok(); }

test('trial: menu, buying, shooting, pause, result and another match, without a single request', async () => {
  const p = await openPage(await trialHtml('page')), $ = (s) => p.document.querySelector(s); clean(p, 'loading'); assert.equal(pageOf(p), 'home');
  assert.ok(!$('[data-act="host"]') && !$('[data-form="join"]') && !$('[data-f="classic"]'), 'nothing that cannot work there');
  for (const f of ['go:loadout', 'go:settings', 'profile', 'go:about']) { await p.click(`[data-f="${f}"]`); await p.step(0.3); assert.equal(pageOf(p), f.replace('go:', '')); clean(p, f); await p.click('[data-f="back"]'); assert.equal(pageOf(p), 'home'); }
  await p.click('[data-f="lang"]'); assert.match(box(p).textContent, /Play/); await p.click('[data-f="lang"]');
  await p.click('[data-f="bots"]'); assert.ok(await until(p, () => pageOf(p) === '', 10)); clean(p, 'start'); assert.ok(p.document.pointerLockElement, 'the mouse is captured');
  await p.key('KeyB'); assert.ok($('.fxb-item'), 'the shop opens'); await p.click('[data-buy="armor"]'); await p.key('KeyB'); clean(p, 'buying');
  p.send('keydown', { code: 'KeyW' }); for (let i = 0; i < 30; i++) { p.send('mousemove', { movementX: 30, movementY: 0 }); p.send('mousedown', { button: 0 }); await p.step(0.3); p.send('mouseup', { button: 0 }); await p.step(0.2); } p.send('keyup', { code: 'KeyW' }); clean(p, 'playing');
  assert.ok(p.log.draws > 1000); p.document.exitPointerLock(); await p.step(0.6); assert.equal(pageOf(p), 'pause'); await p.click('[data-f="resume"]'); await p.step(0.5); assert.equal(pageOf(p), '');
  assert.ok(await until(p, () => pageOf(p) === 'result', 1500), 'the match ends'); clean(p, 'match'); await p.click('[data-f="again"]'); await p.step(1); assert.equal(pageOf(p), ''); clean(p, 'again');
  assert.deepEqual(p.requests, []); assert.ok([...p.win.localStorage.m.keys()].every((k) => k !== 'faceoff.auth.v1' && !k.startsWith('faceoff.next.progress'))); p.close();
});

test('opened from a file: rooms are there, and a browser without peer connections says so', async () => {
  const p = await openPage(await trialHtml('file'), { url: 'file:///Users/x/faceoff-trial.html' }), $ = (s) => p.document.querySelector(s); assert.ok($('[data-act="host"]'));
  await p.click('[data-act="host"]'); await p.step(2); assert.equal(pageOf(p), 'ask'); await p.click('[data-f="ok"]'); assert.equal(pageOf(p), 'home'); assert.deepEqual(p.errors.filter((e) => !e.startsWith('warn: start failed')), []); p.close();
});

test('real build: every map with both rules, watched for a while', async () => {
  const { js, html } = await bundle(), whole = html.replace(/<script src="app\.js[^"]*"><\/script>/, () => `<script>${js}</script>`);
  for (const id of Object.keys(MAPS)) for (const rules of MAPS[id].modes || ['duel', 'duo']) {
    const p = await openPage(whole, { url: `https://example.test/?auto=2&map=${id}&rules=${rules}` }); await p.step(1); clean(p, `${id} ${rules}`); await p.step(40, 1 / 30); clean(p, `${id} ${rules}`); assert.ok(p.log.draws > 1000, id); p.close();
  }
});

test('touch screen: the same match without a mouse', async () => {
  const p = await openPage(await trialHtml('page'), { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) Safari/604.1', platform: 'iPhone', touch: true });
  await p.click('[data-f="bots"]'); await p.step(12); clean(p, 'touch'); assert.equal(pageOf(p), ''); p.close();
});
