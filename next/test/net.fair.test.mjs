// Fair play: what the host corrects, what either side notices, and that honest play on bad lines is never noticed. Also the small parts underneath.
import test from 'node:test'; import assert from 'node:assert/strict';
import { duel, field, toLive } from './net.kit.mjs'; import { createBot } from '../src/bot/bot.js'; import { createSim } from '../src/sim/sim.js'; import { createGuard, createHostWatch, createVerdict } from '../src/net/watch.js'; import { createRtt } from '../src/net/clock.js'; import { natOf } from '../src/net/nat.js'; import { BTN, dirFrom, eyeHeight } from '../src/shared.js';

const quiet = () => ({ buttons: 0, yaw: 0, pitch: 0, slot: 0, fireFrac: -1 }), pilot = (S, level = 2) => { const b = createBot(S.sim, S.meId, level); return () => b.think(); }, WALL = { type: 'box', min: [-200, 0, -10], max: [200, 160, 10], mat: 'concrete' };

for (const [name, o] of Object.entries({ usual: { rtt: 100, jitter: 20, loss: 0.02 }, bad: { rtt: 220, jitter: 60, loss: 0.08, burst: 6, reorder: 0.05 }, stuck: { rtt: 70, jitter: 10, nap: (t) => t % 4000 < 500 }, blinking: { rtt: 60, each: (W, t) => { W.net.down = t % 9000 < 1000; } } })) test(`honest play is never noticed: ${name} line`, async () => {
  const W = await duel({ ...o, seed: 21 }); await W.join(); for (let i = 0; i < 80 && W.host.sim.rules.state.phase !== 'live'; i++) await W.run(0.25); if (o.nap) { const g = W.guest.advance; W.guest.advance = (d, s) => (o.nap(W.t) ? [] : g(d, s)); }
  await W.run(150, pilot(W.host, 3), pilot(W.guest, 3), (t) => { if (o.each) o.each(W, t); }); assert.ok(W.hostEvents.filter((e) => e.t === 'hurt').length > 5); assert.deepEqual(W.host.fair, { level: 0, notes: [] }); assert.deepEqual(W.guest.fair, { level: 0, notes: [] });
});

test('a guest who picks the moment his bullets look back to, or fires where he does not look, is put right', () => {
  const sim = createSim({ map: field(), seed: 1 }), p = sim.addPlayer({ team: 0 }), G = createGuard(sim, p.id, createVerdict()); let c; for (let t = 100; t < 160; t++) { c = { tick: t, viewTick: t - 9 + (t % 3) }; G.view(c); assert.equal(c.viewTick, t - 9 + (t % 3), 'honest: untouched'); }
  c = { tick: 160, viewTick: 140 }; G.view(c); assert.ok(c.viewTick >= 160 - 13, `${c.viewTick}`); c = { tick: 161, viewTick: 163 }; G.view(c); assert.ok(c.viewTick <= 161 - 3);
  const last = { yaw: 3.1, pitch: 0 }, shot = (x) => { const k = { yaw: -3.1, pitch: 0.1, fireYaw: x, firePitch: 0.05 }; G.fire(k, last); return k.fireYaw; }; assert.ok(Math.abs(shot(3.14) - 3.14) < 1e-6, 'inside the turn, over the seam'); assert.ok(Math.abs(shot(3.1 + 1) - 3.1) < 0.25, 'far outside it');
});

test('aim that no hand can produce leaves a note, good human-like aim does not', async () => {
  const play = async (cheat) => {
    const W = await duel({ rtt: 40, map: field(), seed: 3 }); await W.join(); await toLive(W); const foe = W.host.meId; let n = 0, k = 0, yaw = 0; const strafe = () => ({ ...quiet(), buttons: Math.floor(n++ / 40) % 2 ? BTN.LEFT : BTN.RIGHT });
    const aim = () => { const me = W.guest.predicted, q = W.guest.remotes().get(foe), e = [me.pos[0], me.pos[1] + eyeHeight(me), me.pos[2]], d = [q.pos[0] - e[0], q.pos[1] + (64 - 18 * q.duck) - e[1], q.pos[2] - e[2]], want = Math.atan2(-d[0], -d[2]), pitch = Math.atan2(d[1], Math.hypot(d[0], d[2])); k++; if (cheat === 'lock') yaw = want; else if (cheat === 'snap') yaw = k % 40 === 20 ? want : want + 1; else yaw += (want - yaw) * 0.2 + Math.sin(k / 7) * 0.004; return { ...quiet(), yaw, pitch, buttons: k % 40 === 20 ? BTN.FIRE : 0, fireFrac: k % 40 === 20 ? 0.5 : -1, slot: 2 }; };
    await W.run(20, strafe, aim, () => { for (const p of W.host.sim.players.values()) { p.hp = 100; if (p.weapons[2]) p.weapons[2].mag = 12; } }); return W.host.fair.notes.map((x) => x.what);
  };
  assert.deepEqual(await play('lock'), ['lock']); assert.deepEqual(await play('snap'), ['snap']); assert.deepEqual(await play(''), []);
});

test('a host who breaks the rules is noticed: each lie by its own check', () => {
  const tell = (what, brushes = []) => {
    const sim = createSim({ map: field(brushes), seed: 1 }), me = sim.addPlayer({ team: 0 }), host = sim.addPlayer({ team: 1 }); me.pos = [0, 0, 400]; host.pos = [0, 0, -400]; const V = createVerdict(), H = createHostWatch(sim, me.id, host.id, V), at = (p, x) => ({ ...p, pos: x || p.pos.slice(), vel: [0, 0, 0] }), dir = dirFrom(Math.PI, 0), from = [0, 50, -400], shot = (seq) => ({ t: 'shot', id: host.id, weapon: 'ak47', from, dir, seq, impacts: [] }), hurt = (dmg, hp) => ({ t: 'hurt', id: me.id, by: host.id, weapon: 'ak47', dmg, hp });
    for (let t = 1; t < 400; t++) { const say = (e) => H.feed(t, 'e', e); what({ t, say, shot, hurt, me, host }); H.feed(t, 's', { me: at(me), others: [at(host)] }); H.step(); } return [...new Set(V.value.notes.map((n) => n.what))];
  };
  assert.deepEqual(tell(({ t, say, shot, hurt, me }) => { if (t === 100) { say(shot(t)); say(hurt(36, me.hp = 64)); } }), [], 'an honest hit'); assert.deepEqual(tell(({ t, host }) => { if (t > 100) host.pos[0] += 9; }), ['speed']); assert.deepEqual(tell(({ t, host }) => { if (t > 100) host.pos[0] += 3.9; }), [], '250 units per second');
  assert.deepEqual(tell(({ t, say, shot, hurt, me }) => { if (t === 100) { say(shot(t)); say(hurt(36, me.hp = 64)); } }, [{ ...WALL, min: [-200, 0, -200], max: [200, 160, 200] }]), ['wall']); assert.deepEqual(tell(({ t, say, hurt, me }) => { if (t === 100) say(hurt(36, me.hp = 64)); }), ['damage']); assert.deepEqual(tell(({ t, say, shot, hurt, me }) => { if (t === 100) { say(shot(t)); say(hurt(900, me.hp = 1)); } }), ['damage']);
  assert.deepEqual(tell(({ t, me }) => { if (t === 100) me.hp = 40; }), ['health']); assert.deepEqual(tell(({ t, say }) => { if (t === 100) say({ t: 'roundend', reason: 'elim', winner: 1 }); }), ['score']); assert.deepEqual(tell(({ t, say, shot }) => { if (t > 100 && t < 130 && t % 2) say(shot(t)); }), ['rate']); assert.deepEqual(tell(({ t, say }) => { if (t === 100) say({ t: 'phase', phase: 'freeze', dur: 5 }); if (t === 200) say({ t: 'phase', phase: 'live', dur: 90 }); }), ['clock']);
});

test('one broken rule is a note, three make the match unfair', () => { const seen = [], V = createVerdict((v) => seen.push(v.level)); V.add(1, 'snap'); V.add(1, 'snap'); V.add(1, 'wall', true); assert.equal(V.value.level, 1); V.add(1, 'wall', true); V.add(2, 'speed', true); assert.equal(V.value.level, 2); assert.deepEqual(seen, [1, 1, 2]); });

test('ping: a page that hung does not change it, a real change does', () => { const r = createRtt(); let t = 0; const feed = (n, f) => { for (let i = 0; i < n; i++) r.add(f(i), t += 16); }; feed(200, (i) => 60 + (i * 7) % 20); assert.ok(Math.abs(r.value - 61) < 4, `${r.value}`); feed(20, () => 600); assert.ok(r.value < 70); feed(200, () => 150); assert.ok(r.value === 150); assert.ok(r.floor < 100); });

test('whose network stands in the way', () => {
  const c = (ip, port, rport, proto = 'udp') => `candidate:1 1 ${proto} 1677729535 ${ip} ${port} typ srflx raddr 192.168.1.2 rport ${rport} generation 0`, host = 'candidate:1 1 udp 2122260223 192.168.1.2 5000 typ host';
  assert.equal(natOf([host, c('203.0.113.5', 61000, 5000), c('203.0.113.5', 61000, 5000)]), 'open'); assert.equal(natOf([host, c('203.0.113.5', 61000, 5000), c('203.0.113.5', 61044, 5000)]), 'strict'); assert.equal(natOf([host, c('203.0.113.5', 61000, 5000), c('203.0.113.5', 61044, 5001)]), 'open'); assert.equal(natOf([host]), 'shut'); assert.equal(natOf([null, 'junk typ']), 'shut');
});
