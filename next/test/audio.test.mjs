import test from 'node:test'; import assert from 'node:assert/strict';
import { SR, SOUNDS, GUNS, variants, render, gunSpec, gunshot, gunTail, fireLoop, loudness, peak } from '../src/audio/synth.js';
import { stepGain, shotGain, passBy, createAudio, reloadSounds } from '../src/audio/audio.js'; import { kindOfWeapon } from '../src/hud/weaponicon.js'; import { WEAPONS } from '../src/sim/weapons.js';
const energy = (o, f0, f1) => { let e = 0; for (let f = f0; f < f1; f *= 1.06) { let a = 0, b = 0; for (let i = 0; i < Math.min(o.length, 8192); i++) { const w = 2 * Math.PI * f * i / SR; a += o[i] * Math.cos(w); b += o[i] * Math.sin(w); } e += (a * a + b * b) * f; } return e; };
const clean = (o, n) => { for (const v of o) if (!Number.isFinite(v)) assert.fail('not finite: ' + n); assert.ok(peak(o) <= 0.96, 'clips: ' + n); assert.ok(Math.abs(o[o.length - 1]) < 1e-3, 'ends with a click: ' + n); };

test('every effect is clean, on its loudness target and reproducible; variants differ', () => {
  for (const n in SOUNDS) { const a = render(n, 0); clean(a, n); assert.ok(Math.abs(loudness(a) - SOUNDS[n][1]) < 0.8, `${n} ${loudness(a)}`); assert.deepEqual(a, render(n, 0)); if (variants(n) > 1) assert.notDeepEqual(a, render(n, 1)); }
});
test('guns: clean, start at once, loudness ordered by class', () => {
  for (const id in GUNS) { const p = gunSpec(id), c = gunshot(p, 1), t = gunTail(p, 1, c); clean(c, id); clean(t, id + ' tail'); assert.ok(peak(c.subarray(0, SR * 0.004)) > 0.3 * peak(c), 'soft start: ' + id); assert.ok(loudness(t) < loudness(c) - 5, id); }
  const L = (id) => loudness(gunshot(gunSpec(id), 1)); assert.ok(L('awp') > L('ak47') && L('ak47') > L('mp9') && L('mp9') > L('m4a1s') && L('m4a1s') > L('usp'));
});
test('AK is darker than the M4; the helmet dink is bright, a body hit is not', () => {
  const tilt = (o) => energy(o, 1000, 9000) / energy(o, 60, 900), g = (id) => (tilt(gunshot(gunSpec(id), 1)) + tilt(gunshot(gunSpec(id), 2)) + tilt(gunshot(gunSpec(id), 3))) / 3;
  assert.ok(g('ak47') < g('m4a4')); const hi = (n) => energy(render(n), 2000, 9000) / energy(render(n), 60, 2000), d = hi('dink'), f = hi('flesh'); assert.ok(d > 1 && d > 8 * f, `${d} ${f}`);
});
test('footstep surfaces are equally loud (fair)', () => { const L = Object.keys(SOUNDS).filter((n) => n.startsWith('step-')).map((n) => loudness(render(n, 2))); assert.ok(L.length >= 5 && Math.max(...L) - Math.min(...L) < 1); });
test('fire loop has no seam', () => { const o = fireLoop(); let m = 0; for (let i = 1; i < o.length; i++) m = Math.max(m, Math.abs(o[i] - o[i - 1])); assert.ok(Math.abs(o[0] - o[o.length - 1]) < Math.max(0.05, m)); });
test('distance and near misses', () => {
  assert.equal(stepGain(1400), 0); let p = 2; for (let d = 0; d < 1300; d += 100) { assert.ok(stepGain(d) < p); p = stepGain(d); } assert.ok(shotGain(4000) > 0.1); assert.equal(shotGain(2300, true), 0);
  const m = passBy([0, 0, 0], [0, 0, -100], [10, 0, -50]); assert.ok(Math.abs(m.d - 10) < 1e-9 && Math.abs(m.k - 0.5) < 1e-9); assert.ok(passBy([0, 0, 0], [0, 0, -100], [0, 0, 50]).k < 0);
});
test('reload sounds: every gun has its own, in order, inside the reload; only an empty gun is cocked, bolt guns always', () => {
  for (const id in WEAPONS) { const S = WEAPONS[id]; if (S.slot > 2) continue; assert.ok(GUNS[id], id); const k = kindOfWeapon(id); for (const empty of [false, true]) { const L = reloadSounds(id, k, empty, S.reload); assert.ok(L.length > 0, id); for (const [n, t] of L) { assert.ok(SOUNDS[n], n); assert.ok(t >= 0 && t < S.reload, `${id} ${n} ${t}`); } if (k !== 'shotgun' && k !== 'sniper') assert.equal(L.some(([n]) => /^(bolt|boltfwd|slide)$/.test(n)), empty, id); } }
});
test('without a browser every call is harmless', () => { const a = createAudio({ get: () => 0.5, on() {} }); a.onEvent({ t: 'jump', id: 1 }, {}); a.update(0.016, {}); a.music('off'); assert.equal(a.stats().state, 'none'); });
