// Rooms for up to four, coming back into a running match, and the end of a match that cannot go on. Owner: movement+net.
import test from 'node:test'; import assert from 'node:assert/strict';
import { duel, field, room, toLive } from './net.kit.mjs'; import { createBot } from '../src/bot/bot.js'; import { createSim } from '../src/sim/sim.js'; import { createFog } from '../src/net/fog.js'; import { createLocalSession } from '../src/net/local.js'; import { ZONED } from './zone.kit.mjs'; import { TICK } from '../src/shared.js';

const pilot = (S, level = 2) => { const b = createBot(S.sim, S.meId, level); return () => b.think(); }, seat = (S, id) => S.seats().find((s) => s.id === id), code = async (p) => { try { await p; return 'joined'; } catch (e) { return e.code; } };
const start = async (W, n = 3) => { for (let i = 0; i < n; i++) await W.join('ABC'[i]); assert.ok(W.host.begin()); W.hostInput = pilot(W.host); for (const g of W.guests) g.input = pilot(g.S); };
const live = async (W) => { for (let i = 0; i < 80 && W.host.sim.rules.state.phase !== 'live'; i++) await W.run(0.5); assert.equal(W.host.sim.rules.state.phase, 'live'); };

test('a lobby for four: bots hold the empty places, people take them, change sides, the host starts', async () => {
  const W = await room({ rtt: 60, jitter: 5 }); assert.equal(W.host.status.state, 'lobby'); assert.equal(W.host.rules, 'duo'); assert.deepEqual(W.host.seats().map((s) => [s.team, s.seat, s.bot]), [[0, 0, false], [0, 1, true], [1, 0, true], [1, 1, true]]);
  const A = await W.join('A'), B = await W.join('B'); await W.run(1.2); assert.equal(A.S.status.state, 'lobby'); assert.equal(A.S.rules, 'duo'); assert.equal(A.S.begin(), false, 'only the host starts'); assert.deepEqual(A.S.seats().filter((s) => !s.bot).map((s) => s.name).sort(), ['A', 'B', 'Host']);
  assert.ok(seat(A.S, A.S.meId).me && seat(A.S, W.host.meId).host); assert.ok(seat(A.S, B.S.meId).ping > 40, 'everybody sees the ping of the others');
  A.S.sit(0); await W.run(0.5); assert.equal(seat(W.host, A.S.meId).team, 1, 'that side has two people already'); B.S.sit(1); await W.run(0.5); assert.equal(seat(W.host, B.S.meId).team, 1); assert.equal(seat(B.S, B.S.meId).team, 1); assert.equal(W.host.sim.players.size, 4);
  await W.join('C'); assert.equal(await code(W.join('D')), 'full'); assert.ok(W.host.begin()); await W.run(0.5); assert.equal(W.host.status.state, 'playing'); for (const g of W.guests) assert.equal(g.S.status.state, 'playing');
});

test('2v2 over ordinary lines: all four see the same match, nobody is told the plans of the other side, nobody is accused', async (t) => {
  const W = await room({ rtt: 70, jitter: 12, loss: 0.02, seed: 3 }); await start(W); let fixes = 0; await W.run(100, () => { for (const g of W.guests) { const q = g.S.sim.players, st = g.S.sim.rules.state, me = g.S.predicted; assert.deepEqual(st.zoneBag, []); for (const p of q.values()) if (p.team !== me.team) assert.equal(p.money, 0); } });
  const st = W.host.sim.rules.state; assert.ok(st.round >= 2); await W.run(0.3); for (const g of W.guests) { fixes += g.S.net.fixes; assert.deepEqual(g.S.sim.rules.state.score, W.host.sim.rules.state.score); assert.ok(g.events.filter((e) => e.t === 'spot').length > 3); for (const e of g.events) if (e.t === 'spot') assert.equal(e.team, g.S.predicted.team); assert.deepEqual(g.S.fair, { level: 0, notes: [] }); }
  assert.deepEqual(W.host.fair, { level: 0, notes: [] }); for (const e of W.hostEvents) if (e.t === 'spot') assert.equal(e.team, W.host.predicted.team); const kinds = (l) => l.filter((e) => ['death', 'roundend'].includes(e.t)).map((e) => e.t + (e.id || e.winner)); assert.deepEqual(kinds(W.guests[1].events), kinds(W.hostEvents));
  t.diagnostic(`${st.round} rounds, ${fixes} corrections for three guests, ${(W.net.bytes[0] / W.t / 3).toFixed(1)} KB/s down each, ${(W.net.bytes[1] / W.t / 3).toFixed(1)} up`); assert.ok(W.net.bytes[0] / W.t / 3 < 16);
});

test('2v2: a guest whose line breaks is played by a bot, comes back to the same seat, and is replaced when he does not', async () => {
  const W = await room({ rtt: 60 }); await start(W); await live(W); const G = W.guests[0], id = G.S.meId, line = G.link; line.line.down = true; W.net.refuse = 'timeout'; const t0 = W.host.sim.tick; await W.run(4); assert.equal(W.host.status.state, 'playing', 'nobody else has to wait'); assert.ok(W.host.sim.tick - t0 > 240); assert.equal(seat(W.host, id).state, 'lost'); assert.equal(seat(W.guests[1].S, id).state, 'lost'); W.net.refuse = '';
  for (let i = 0; i < 20 && G.S.status.state !== 'playing'; i++) await W.run(0.5); assert.equal(G.S.status.state, 'playing'); assert.equal(G.S.meId, id); await W.run(1.5); assert.equal(seat(W.host, id).state, 'ok'); assert.equal(seat(W.host, id).bot, false); const p = W.host.sim.players.get(id); if (p.alive) assert.ok(Math.hypot(...p.pos.map((v, i) => v - G.S.predicted.pos[i])) < 60); assert.ok(W.guests[1].events.some((e) => e.t === 'seat' && e.state === 'back'));
  G.stuck = true; W.net.links.at(-1).cut(); await W.run(19); const s = seat(W.host, id); assert.equal(s.bot, true, 'a bot plays on'); assert.notEqual(s.name, 'A'); assert.equal(W.host.sim.players.size, 4); assert.ok(W.guests[1].events.some((e) => e.t === 'seat' && e.state === 'left' && e.why === 'lost')); assert.equal(W.host.status.state, 'playing');
  const N = await W.join('New'); assert.equal(N.S.meId, id, 'the free seat can be taken in the middle of the match'); assert.equal(seat(W.host, id).name, 'New'); await W.run(1); assert.equal(N.S.sim.players.size, 4);
});

test('a page that is loaded again finds its place, also when the old line was never closed', async () => {
  const box = new Map(), had = Object.getOwnPropertyDescriptor(globalThis, 'sessionStorage'), hide = []; Object.defineProperty(globalThis, 'sessionStorage', { configurable: true, value: { getItem: (k) => box.get(k) ?? null, setItem: (k, v) => box.set(k, v), removeItem: (k) => box.delete(k) } });
  globalThis.addEventListener = (n, f) => hide.push([n, f]); globalThis.removeEventListener = () => {}; const { lastRoom } = await import('../src/net/room.js');
  try {
    const W = await duel({ rtt: 60, seed: 9 }); await W.join(); await toLive(W); const id = W.guest.meId, me = W.host.sim.players.get(id); me.money = 4321; assert.equal(lastRoom(), W.host.code); await W.run(1);
    hide.filter(([n]) => n === 'pagehide').at(-1)[1](); W.guest = null; await W.run(1); assert.equal(W.host.status.state, 'reconnecting'); assert.equal(W.host.sim.players.size, 2, 'the place stays free for him'); await W.join(); await W.run(1); assert.equal(W.guest.meId, id); assert.equal(W.guest.predicted.money, 4321); assert.equal(W.host.status.state, 'playing');
    const n = W.guestEvents.length; W.host.chat('hi'); await W.run(0.5); assert.equal(W.guestEvents.slice(n).filter((e) => e.t === 'chat').length, 1); const r = W.guest.buy('armor'); await W.run(0.5); if (r.ok) assert.equal(W.host.sim.players.get(id).armor, 100);
    W.guest = null; await W.join(); assert.equal(W.guest.meId, id, 'a crashed page, old line still open'); W.guest.close(); assert.equal(lastRoom(), '', 'who leaves on purpose is not called back'); await W.run(1); assert.equal(W.host.status.state, 'waiting');
  } finally { if (had) Object.defineProperty(globalThis, 'sessionStorage', had); else delete globalThis.sessionStorage; delete globalThis.addEventListener; delete globalThis.removeEventListener; }
});

test('a line that dies silently is replaced by a second one before anybody has to wait', async () => {
  const W = await duel({ rtt: 60 }); await W.join(); await toLive(W); await W.run(1); const states = []; W.host.on('status', (s) => states.push(s.state)); W.net.links.at(-1).line.down = true; const t = W.host.sim.tick; await W.run(3); assert.ok(W.host.sim.tick - t > 180); assert.deepEqual(states, []); assert.equal(W.guest.status.state, 'playing'); assert.equal(W.guest.net.quality, 0);
});

test('a duel does not wait for ever: pulling the plug again and again stops working', async () => {
  const W = await duel({ rtt: 40, map: field() }); await W.join(); await toLive(W); const waits = []; for (let k = 0; k < 5; k++) { const t = W.host.sim.tick; W.net.down = true; await W.run(4); waits.push(W.host.sim.tick - t); W.net.down = false; await W.run(2.5); assert.equal(W.guest.status.state, 'playing', `break ${k}`); }
  assert.ok(waits.slice(0, 3).every((n) => n < 170), `${waits}`); assert.ok(waits.slice(3).every((n) => n > 240), `the match went on: ${waits}`);
});

test('the host is gone for good: the guest is told so, in time and with a reason', async () => {
  const W = await duel({ rtt: 40 }); await W.join(); await toLive(W); let lost = null; W.guest.on('lost', (e) => { lost = [e.code, W.t]; }); const t = W.t, run = W.host.advance; W.host.advance = () => []; W.host.close = () => {}; W.net.host = null; W.net.refuse = 'no-room'; for (const l of W.net.links) l.cut(); await W.run(12); assert.equal(lost && lost[0], 'host-gone'); assert.ok(lost[1] - t < 9000); assert.equal(W.guest.status.state, 'ended'); assert.equal(typeof run, 'function');
});

test('fog in 2v2: a dead guest sees with the eyes of his mate, not everything', () => {
  const sim = createSim({ map: ZONED, mode: 'duo', seed: 2 }), P = [0, 1, 0, 1].map((team, i) => sim.addPlayer({ team, name: 'p' + i, bot: true })), F = createFog(sim, P[0].id), go = (n) => { for (let i = 0; i < n; i++) { sim.step({}); F.look(); } }; while (sim.rules.state.phase !== 'live') go(1); go(80);
  const [me, , mate, far] = P; far.money = 1234; assert.equal(F.player(far).money, 0); assert.equal(F.player(mate).money, mate.money); sim.kill(me, null, {}); go(64); for (const q of [P[1], far]) assert.equal(F.player(q).hidden, true, 'the enemies stay hidden while the mate still fights'); assert.ok(!F.player(mate).hidden);
  assert.equal(F.event({ t: 'spot', id: me.id, by: far.id, team: 1, pos: [0, 0, 0] }), null); assert.equal(F.event({ t: 'mark', id: far.id, team: 1, pos: [0, 0, 0] }), null); assert.ok(F.event({ t: 'mark', id: mate.id, team: 0, pos: [0, 0, 0] })); assert.equal(F.event({ t: 'buy', id: far.id, item: 'ak47' }), null); assert.deepEqual(F.rules(sim.rules.state).zoneBag, []);
  sim.kill(mate, null, {}); go(8); assert.ok(!F.player(far).hidden, 'nothing left to hide');
});

test('a local match has the same shape, with bots on every other place', () => {
  const S = createLocalSession({ map: ZONED, rules: 'duo', level: 1, name: 'me', seed: 4 }), quiet = () => ({ buttons: 0, yaw: 0, pitch: 0, slot: 0, fireFrac: -1 }); assert.equal(S.rules, 'duo'); assert.equal(S.seats().filter((s) => s.bot).length, 3); let n = 0; for (let i = 0; i < 64 * 20; i++) for (const e of S.advance(TICK, quiet)) if (e.t === 'phase' && e.phase === 'live') n++; assert.equal(n, 1); assert.equal(createLocalSession({ map: ZONED, mode: 'bots', seed: 1 }).seats().length, 2);
});
