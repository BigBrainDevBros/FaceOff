// Is any weapon simply the best? Thousands of simulated duels (duel.kit.mjs) at every distance, with and without armour. Owner: gunplay.
import test from 'node:test'; import assert from 'node:assert/strict'; import { WEAPONS } from '../src/sim/weapons.js'; import { best, samples, wins, median, HAND } from './duel.kit.mjs';
const IDS = Object.keys(WEAPONS).filter((k) => WEAPONS[k].slot < 3).sort((a, b) => WEAPONS[a].price - WEAPONS[b].price), NEAR = 120, D = [NEAR, 250, 500, 900, 1500, 2200], N = 60, RIFLES = ['ak47', 'm4a4', 'm4a1s', 'galil', 'famas'], SMGS = ['mp9', 'mac10', 'ump45', 'p90'];
const T = {}; for (const armor of [100, 0]) for (const id of IDS) for (const dist of D) T[[id, dist, armor]] = best(id, { dist, armor, helmet: armor > 0 }, N);
const beats = (a, b, dist, armor) => wins(T[[a, dist, armor]].L, T[[b, dist, armor]].L), price = (id) => WEAPONS[id].price;

test('no weapon is the best everywhere: each one loses somewhere to a gun that costs no more', (t) => {
  for (const id of IDS) { let low = null; for (const q of IDS) if (q !== id && price(q) <= Math.max(price(id), 300)) for (const d of D) for (const ar of [100, 0]) { const w = beats(id, q, d, ar); if (!low || w < low.w) low = { w, q, d, ar }; }
    t.diagnostic(`${id.padEnd(6)} $${String(price(id)).padEnd(5)} worst ${Math.round(low.w * 100)} % against ${low.q} at ${low.d}${low.ar ? '' : ' without armour'}`); assert.ok(low.w < 0.48, `${id} never loses: ${JSON.stringify(low)}`); }
});
test('every weapon has a place: somewhere it at least holds its own against everything at its price or below', (t) => {
  for (const id of IDS) { let top = null; for (const d of D) for (const ar of [100, 0]) { const w = Math.min(...IDS.filter((q) => q !== id && price(q) <= price(id) + 100 && (price(id) > 300 || price(q) <= 300)).map((q) => beats(id, q, d, ar))); if (!top || w > top.w) top = { w, d, ar }; }
    t.diagnostic(`${id.padEnd(6)} best place ${top.d}${top.ar ? '' : ' without armour'}: at least ${Math.round(top.w * 100)} %`); assert.ok(top.w > 0.4, `${id} has no place: ${JSON.stringify(top)}`); }
});
test('money helps but does not decide: a pistol or SMG still takes duels from a rifle', (t) => {
  for (const q of ['ak47', 'm4a4', 'm4a1s']) for (const id of ['deagle', 'mac10', 'mp9']) { const w = Math.max(...D.map((d) => beats(id, q, d, 100))); t.diagnostic(`${id} against ${q}: up to ${Math.round(w * 100)} %`); assert.ok(w > 0.3); }
  const far = RIFLES.map((id) => beats(id, 'mp9', 1500, 100)); assert.ok(Math.min(...far) > 0.6, 'rifles own the long lanes'); const mid = ['usp', 'glock'].map((id) => beats('m4a4', id, 500, 100)); assert.ok(Math.min(...mid) > 0.6 && Math.max(...mid) < 0.98);
});
test('the best way to shoot changes with the distance, and holding the trigger is only right up close', (t) => {
  for (const id of RIFLES) { const m = (style, dist) => median(samples(id, { dist, style }, N)), row = ['tap', 'burst', 'spray', 'run'].map((s) => `${s} ${[250, 900, 1500, 2200].map((d) => m(s, d).toFixed(2)).join(' ')}`); t.diagnostic(`${id.padEnd(6)} ${row.join(' | ')}`);
    const mean = (style, dist) => samples(id, { dist, style }, N).reduce((a, v) => a + Math.min(v, 6), 0) / N, low = (d) => Math.min(mean('tap', d), mean('burst', d));
    assert.ok(low(1500) < mean('spray', 1500) - 0.4, `${id} long spray`); assert.ok(low(2200) < mean('spray', 2200) - 1, `${id} very long spray`); assert.ok(m('spray', 250) < m('burst', 250), `${id} close burst`); }
});
test('stopping beats running with a rifle, an SMG may move', (t) => {
  for (const id of RIFLES) { const w = wins(samples(id, { dist: 700, style: 'spray' }, N), samples(id, { dist: 700, style: 'run' }, N)), far = wins(samples(id, { dist: 1200, style: 'burst' }, N), samples(id, { dist: 1200, style: 'run' }, N)); t.diagnostic(`${id.padEnd(6)} standing wins ${Math.round(w * 100)} % at 700, ${Math.round(far * 100)} % at 1200`); assert.ok(w > 0.62 && far > 0.75, id); }
  for (const id of SMGS) { const w = wins(samples(id, { dist: 300, style: 'run' }, N), samples(id, { dist: 300, style: 'spray' }, N)); t.diagnostic(`${id.padEnd(6)} running wins ${Math.round(w * 100)} % at 300`); assert.ok(w > 0.36, id); }
  const dodge = { ...HAND, dodge: 11 }, rush = (id) => wins(samples(id, { dist: 200, armor: 0, helmet: false, style: 'run' }, N), best('awp', { dist: 200, armor: 0, helmet: false, hand: dodge }, N).L); for (const id of ['mac10', 'nova']) assert.ok(rush(id) > 0.42, `${id} rushing a sniper ${rush(id)}`);
});
test('competitive keeps the same order', () => { const o = { dist: 1200, profile: 'competitive' }, r = best('ak47', o, 40).L; for (const id of ['mp9', 'usp', 'deagle']) assert.ok(wins(r, best(id, o, 40).L) > 0.55, id); assert.ok(wins(samples('m4a4', { ...o, style: 'burst' }, 40), samples('m4a4', { ...o, style: 'spray' }, 40)) > 0.6); });
