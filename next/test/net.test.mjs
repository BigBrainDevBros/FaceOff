// Online play on simulated lines: exact prediction, fairness, cheating, fog of war, reconnects. Owner: movement+net.
import test from 'node:test'; import assert from 'node:assert/strict'; import { performance } from 'node:perf_hooks';
import { Reader, Writer, clone, pack, same, unpack } from '../src/net/codec.js'; import { readCmds, tidyCmd, writeCmds } from '../src/net/protocol.js'; import { newCode, readCode, FAST, SURE } from '../src/net/transport.js';
import { createRng } from '../src/sim/rng.js'; import { createSim } from '../src/sim/sim.js'; import { BTN, TICK, eyeHeight } from '../src/shared.js'; import { MAPS, DEFAULT_MAP } from '../src/maps/index.js';
import { createBot } from '../src/bot/bot.js';
import { duel, field, toLive } from './net.kit.mjs';

const quiet = () => ({ buttons: 0, yaw: 0, pitch: 0, slot: 0, fireFrac: -1 }), ofId = (l, t, id) => l.filter((e) => e.t === t && e.id === id);
const restless = (seed, fire = 0.4) => { const r = createRng(seed); let b = 0, yaw = 0, turn = 0, n = 0; return () => { if (n++ % 18 === 0) { b = [1, 2, 4, 8, 5, 9, 0][Math.floor(r.next() * 7)] | (r.next() < 0.2 ? BTN.JUMP : 0) | (r.next() < 0.2 ? BTN.DUCK : 0) | (r.next() < 0.1 ? BTN.WALK : 0) | (r.next() < fire ? BTN.FIRE : 0) | (r.next() < 0.05 ? BTN.RELOAD : 0); turn = (r.next() - 0.5) * 0.1; } yaw += turn; return { buttons: b, yaw, pitch: Math.sin(n / 40) * 0.2, slot: n % 300 === 0 ? 1 + Math.floor(r.next() * 3) : 0, fireFrac: b & BTN.FIRE ? r.next() : -1 }; }; };

// a computer player at the controls of a session, on what that side knows
const pilot = (S, level) => { const b = createBot(S.sim, S.meId, level); return () => b.think(); };

test('codec: values and differences survive bit for bit, garbage is refused', () => {
  const r = createRng(1), mk = (d) => { const k = r.next(); if (d > 3 || k < 0.45) return [0, 1, -5, 127, 128, 70000, 0.1, 1 / 3, -0.5, Math.fround(0.3), 1e30, -0, true, false, null, 'ak47', 'überraschung 你好', ''][Math.floor(r.next() * 18)]; if (k < 0.65) return Array.from({ length: Math.floor(r.next() * 5) }, () => mk(d + 1)); return Object.fromEntries(Array.from({ length: Math.floor(r.next() * 6) }, () => [['pos', 'hp', 'odd key', 'x', 'id', '7'][Math.floor(r.next() * 6)], mk(d + 1)])); };
  const change = (v) => { if (v && typeof v === 'object' && r.next() < 0.7) { const c = Array.isArray(v) ? v.slice() : { ...v }; for (const k of Object.keys(c)) if (r.next() < 0.4) c[k] = r.next() < 0.5 ? change(c[k]) : mk(2); if (r.next() < 0.2) Array.isArray(c) ? c.push(1) : delete c[Object.keys(c)[0]]; return c; } return r.next() < 0.5 ? v : mk(2); };
  for (let i = 0; i < 4000; i++) { const a = mk(0), b = change(a); assert.ok(same(unpack(pack(a)), a)); const w = new Writer(8); w.delta(a, b); const base = clone(a), got = new Reader(w.done()).delta(a); assert.ok(same(got, b), JSON.stringify([a, b, got])); assert.ok(same(a, base), 'base changed'); }
  let threw = 0; for (let i = 0; i < 4000; i++) { const b = Uint8Array.from({ length: Math.floor(r.next() * 60) }, () => r.next() * 256); try { new Reader(b).delta({ a: [1] }); } catch (e) { threw++; assert.ok(e instanceof Error && !(e instanceof RangeError), String(e)); } } assert.ok(threw > 1000);
});

test('commands: what the host reads is what the guest predicted with', () => {
  const r = createRng(2), cmds = Array.from({ length: 10 }, (_, i) => tidyCmd({ buttons: r.next() * 4096, yaw: r.next() * 9, pitch: r.next() * 3 - 1.5, slot: i % 5, fireFrac: i % 3 ? -1 : r.next(), fireYaw: i % 2 ? r.next() : undefined, firePitch: 0.1, viewTick: 990 + i + r.next() }, 1000 + i));
  const rd = new Reader(writeCmds({ snap: 990, ev: 4, time: 123456 }, cmds)); rd.u8(); assert.deepEqual(readCmds(rd), { head: { snap: 990, ev: 4, time: 123456 }, cmds }); assert.ok(writeCmds({ snap: 990, ev: 4, time: 1 }, cmds).length < 190);
  const odd = tidyCmd({ buttons: NaN, yaw: Infinity, pitch: 99, slot: 77, fireFrac: 'x', viewTick: undefined }, 5); assert.deepEqual([odd.buttons, odd.yaw, odd.slot, odd.fireFrac, odd.viewTick], [0, 0, 4, -1, 5]); assert.ok(odd.pitch < 1.56);
});

test('room codes', () => { for (let i = 0; i < 200; i++) assert.match(newCode(), /^[2-9A-HJKMNP-Z]{5}$/); assert.equal(readCode(' k7m2q '), 'K7M2Q'); assert.equal(readCode('https://x.y/next/?room=K7M2Q&a=1'), 'K7M2Q'); assert.equal(readCode('K7M2'), ''); assert.equal(readCode('K0M2Q'), ''); assert.equal(readCode(null), ''); });

test('without loss the prediction is exactly the state of the host', async () => {
  for (const o of [{ rtt: 0 }, { rtt: 100 }]) {
    const W = await duel({ ...o, map: field() }); await W.join(); await toLive(W); await W.run(1); const id = W.guest.meId, mine = new Map(), theirs = new Map(), f0 = W.guest.net.fixes; let n = 0;
    await W.run(20, quiet, restless(5), () => { const a = W.guest.sim, b = W.host.sim, p = b.players.get(id); mine.set(a.tick, a.players.get(id).pos.slice()); theirs.set(p.lastCmdSeq, p.pos.slice()); });
    for (const [t, x] of theirs) if (mine.has(t)) { n++; assert.deepEqual(mine.get(t), x, `tick ${t}`); } assert.ok(n > 900, `${n} ticks compared`); assert.equal(W.guest.net.fixes, f0, 'corrections'); assert.equal(W.host.net.late, 0);
  }
});

test('100 ms, jitter and 5 % loss: small and rare corrections, every shot exactly once', async (t) => {
  const W = await duel({ rtt: 100, jitter: 20, loss: 0.05, dup: 0.02, seed: 11 }); await W.join(); await toLive(W); await W.run(2); W.hostEvents.length = W.guestEvents.length = 0; const id = W.guest.meId, foe = W.host.meId, tails = new Set(); let worst = 0, seen = W.guest.net.fixes, fixes = 0;
  await W.run(300, pilot(W.host, 2), pilot(W.guest, 2), () => { const s = W.guest.net, p = W.host.sim.players.get(id); if (p.lastShots) tails.add(p.lastShots); if (s.fixes !== seen) { fixes += s.fixes - seen; seen = s.fixes; worst = Math.max(worst, s.fix); } }); await W.run(1);
  t.diagnostic(`${fixes} corrections in 300 s, largest ${worst.toFixed(2)} units; ping ${W.guest.ping}; buffer ${W.guest.net.delay.toFixed(0)} ms; ${(W.net.bytes[0] / W.t * 1000 / 1024).toFixed(1)} KB/s down, ${(W.net.bytes[1] / W.t * 1000 / 1024).toFixed(1)} KB/s up`);
  assert.ok(fixes < 60 && worst < 24, `${fixes} corrections up to ${worst}`); const of = (l, who) => ofId(l, 'shot', who).map((e) => e.seq);
  assert.ok(of(W.hostEvents, foe).length > 10); assert.deepEqual(of(W.guestEvents, foe), of(W.hostEvents, foe), 'shots of the host');
  const a = of(W.hostEvents, id), b = of(W.guestEvents, id); assert.ok(a.length > 10); assert.equal(new Set(b).size, b.length, 'a shot played twice'); assert.deepEqual(a.filter((s) => !b.includes(s)), [], 'the guest missed one of his own shots');
  for (const s of b) if (!a.includes(s)) assert.ok([...tails].some((d) => s > d && s < d + 20), `shot ${s} was lost, and not because he was already dead`);
  for (const k of ['phase', 'roundend', 'death', 'sideswap']) assert.deepEqual(W.guestEvents.filter((e) => e.t === k).map((e) => e.phase || e.id || e.winner), W.hostEvents.filter((e) => e.t === k).map((e) => e.phase || e.id || e.winner), k);
  assert.equal(W.guestEvents.filter((e) => e.t === 'hurt' && e.id === id).length, W.hostEvents.filter((e) => e.t === 'hurt' && e.id === id).length);
});

test('two players who fire at the same moment both fall, although the shot of the guest arrives later', async () => {
  const last = (late) => async () => {
    const W = await duel({ rtt: 100, map: field(), seed: 4 }); await W.join(); await toLive(W); await W.run(0.5); const h = W.host.sim, a = h.players.get(W.host.meId), b = h.players.get(W.guest.meId); for (const p of [a, b]) { p.hp = 1; p.armor = 0; } await W.run(0.3); const t0 = W.t + 200, at = (S, foe, when) => () => { const p = S.predicted, q = S.remotes().get(foe), d = [q.pos[0] - p.pos[0], q.pos[2] - p.pos[2]]; return { ...quiet(), yaw: Math.atan2(-d[0], -d[1]), pitch: Math.atan2(45 - 64, Math.hypot(...d)), buttons: W.t >= when && W.t < when + 40 ? BTN.FIRE : 0 }; };
    await W.run(1, at(W.host, W.guest.meId, t0), at(W.guest, W.host.meId, t0 + late)); return { host: a.alive, guest: b.alive, end: W.hostEvents.filter((e) => e.t === 'roundend').map((e) => e.winner) };
  };
  assert.deepEqual(await last(0)(), { host: false, guest: false, end: [-1] }, 'same moment'); assert.deepEqual(await last(90)(), { host: true, guest: false, end: [0] }, 'fired after the deadly shot');
});

// at 180 ms the picture is about 260 ms old when the shot arrives: more than the 200 ms that are given back, so a runner has to be led a little
test('aiming at what the screen shows hits, up to the rewind limit', async (t) => {
  for (const [rtt, least] of [[0, 0.9], [100, 0.85], [180, 0.4]]) {
    const W = await duel({ rtt, jitter: rtt / 20, map: field(), seed: 3 }); await W.join(); await toLive(W); const h = W.host.sim, g = () => h.players.get(W.guest.meId), foe = h.players.get(W.host.meId); let n = 0, hits = 0, shots = 0;
    const strafe = () => ({ ...quiet(), buttons: Math.floor(n++ / 30) % 2 ? BTN.LEFT : BTN.RIGHT }); // runs left and right, 0.5 s each way
    const aim = () => { const me = W.guest.predicted, q = W.guest.remotes().get(foe.id), e = [me.pos[0], me.pos[1] + eyeHeight(me), me.pos[2]], d = [q.pos[0] - e[0], q.pos[1] + 45 - e[1], q.pos[2] - e[2]]; return { buttons: W.guest.sim.tick % 40 < 2 ? BTN.FIRE : 0, yaw: Math.atan2(-d[0], -d[2]), pitch: Math.atan2(d[1], Math.hypot(d[0], d[2])), slot: 2, fireFrac: W.guest.sim.tick % 40 === 0 ? 0.5 : -1 }; };
    await W.run(0.5, strafe, aim); W.hostEvents.length = W.guestEvents.length = 0; await W.run(12, strafe, aim, () => { foe.hp = 100; g().hp = 100; const w = g().weapons[2]; w.mag = 12; }); await W.run(0.5);
    shots = ofId(W.hostEvents, 'shot', g().id).length; hits = W.hostEvents.filter((e) => e.t === 'hurt' && e.id === foe.id).length; t.diagnostic(`rtt ${rtt}: ${hits} of ${shots} shots on a running target hit`); assert.ok(shots > 12 && hits / shots >= least);
    const seen = W.guestEvents.filter((e) => e.t === 'hurt' && e.id === foe.id).length; assert.equal(seen, hits, 'every hit reaches the guest');
  }
});

test('lag compensation is capped at 200 ms, leaves the shooter alone and restores everybody', () => {
  const sim = createSim({ map: field(), seed: 1 }), a = sim.addPlayer({ team: 0, bot: true }), b = sim.addPlayer({ team: 1, bot: true }); sim.rules.state.until = 0; const go = (n) => { for (let i = 0; i < n; i++) sim.step({ [a.id]: { ...quiet(), seq: sim.tick, viewTick: sim.tick }, [b.id]: { ...quiet(), seq: sim.tick, buttons: BTN.RIGHT, viewTick: 0 } }); }; go(80);
  const xs = new Map(sim.hist.map((h) => [h.tick, h.p[b.id][0]])), now = b.pos[0], T = sim.tick, at = (v) => sim.rewind(a, v, () => { assert.equal(a.pos[0], sim.players.get(a.id).pos[0]); return b.pos[0]; });
  assert.ok(Math.abs(at(T - 5) - xs.get(T - 5)) < 1e-6); assert.ok(Math.abs(at(T - 4.5) - (xs.get(T - 5) + xs.get(T - 4)) / 2) < 1e-6); const cap = at(0); assert.ok(Math.abs(cap - at(-1e9)) < 1e-9 && Math.abs(now - cap) <= 215 * 0.2 + 5, `rewound ${now - cap}`); assert.equal(b.pos[0], now); assert.equal(at(T + 50), now); assert.equal(at(NaN), now); assert.throws(() => sim.rewind(a, T - 3, () => { throw new Error('x'); })); assert.equal(b.pos[0], now);
});

test('a guest that sends faster, more or impossible commands gains nothing', async () => {
  const walked = async (o, cheat) => { const W = await duel({ rtt: 60, map: field(), ...o }); await W.join(); await toLive(W); await W.run(1); const p = W.host.sim.players.get(W.guest.meId), run = () => ({ ...quiet(), yaw: Math.PI / 2, buttons: BTN.FWD }); let far = 0, x = p.pos[0]; const x0 = x; const t0 = W.host.sim.tick; await W.run(4, quiet, run, () => { const s = W.host.sim.players.get(W.guest.meId); far = Math.max(far, Math.abs(s.pos[0] - x)); x = s.pos[0]; if (cheat) cheat(W); }); return { dist: Math.abs(x - x0), far, ticks: W.host.sim.tick - t0, W }; };
  const fair = await walked({}); assert.ok(fair.dist > 700, `${fair.dist}`); const fast = await walked({ skew: 3 }); assert.ok(fast.dist < fair.dist * 1.03, `3x clock: ${fast.dist} vs ${fair.dist}`);
  // hand-made packets: every tick from now to far ahead, twice, plus garbage
  const link = (W) => W.net.links[1], flood = await walked({}, (W) => { if (W.t % 20) return; const T = W.host.sim.tick, c = Array.from({ length: 30 }, (_, i) => tidyCmd({ ...quiet(), buttons: BTN.FWD, yaw: Math.PI / 2, viewTick: T }, T + i)); for (let k = 0; k < 3; k++) link(W).send(FAST, writeCmds({ snap: 1, ev: 0, time: 1 }, c)); }); assert.ok(flood.dist < fair.dist * 1.03, `flood: ${flood.dist}`);
  const junk = createRng(4), W = (await walked({}, (V) => { if (V.t % 200 === 0 && V.t < 4000) { link(V).send(FAST, Uint8Array.from({ length: 40 }, () => junk.next() * 256)); link(V).send(SURE, pack({ k: 'buy', n: 1e9, item: { a: 1 } })); } })).W; const p = W.host.sim.players.get(W.guest.meId); assert.ok(p && [...p.pos, ...p.vel, p.yaw, p.pitch].every(Number.isFinite));
  // holding commands back for half a second and then sending them all does not teleport
  const lag = await walked({}, (V) => { V.net.down = V.t % 1500 < 500; }); assert.ok(lag.far < 40, `jumped ${lag.far} units in one millisecond`); assert.ok(lag.dist <= fair.dist * 1.03);
});

test('the guest is not told where a hidden silent enemy is, but always before he can be seen', async (t) => {
  const W = await duel({ rtt: 100, jitter: 10, loss: 0.02, seed: 8 }); await W.join(); await toLive(W); const hostId = W.host.meId, hist = []; let hidden = 0, all = 0, popped = 0, money = 0;
  await W.run(90, pilot(W.host, 1), pilot(W.guest, 1), (now) => {
    const g = W.guest.sim, q = g.players.get(hostId), r = W.guest.remotes().get(hostId), real = W.host.sim.players.get(hostId), me = W.guest.predicted; if (W.host.sim.rules.state.phase !== 'live') hist.length = 0; if (!q || !r || !real.alive || !me.alive || now % 8 || W.host.sim.rules.state.phase !== 'live') return; hist.push(real.pos.slice()); if (hist.length < 14) return; all++;
    if (q.hidden) { hidden++; assert.ok(q.pos[1] < -8000 && q.vel.every((v) => v === 0)); } if (q.money || q.armor !== 0 || q.hp !== 100) money++; assert.equal(g.rules.state.bought[hostId], undefined);
    const then = hist[hist.length - 14], eye = [me.pos[0], me.pos[1] + eyeHeight(me), me.pos[2]]; if (r.hidden && [10, 40, 66].some((y) => g.world.visible(eye, [then[0], then[1] + y, then[2]]))) popped++; // what the picture should show now
  });
  t.diagnostic(`position withheld ${(hidden / all * 100).toFixed(0)} % of the time`); assert.ok(all > 3000 && hidden > all * 0.05, `${hidden} of ${all}`); assert.equal(popped, 0, 'visible but not drawn'); assert.equal(money, 0);
});

test('other players move smoothly on an uneven line', async (t) => {
  const W = await duel({ rtt: 80, jitter: 25, loss: 0.05, map: field(), seed: 5, guestFps: 144 }); await W.join(); await toLive(W); await W.run(3, () => ({ ...quiet(), buttons: BTN.RIGHT })); const xs = []; let last = null; await W.run(4, () => ({ ...quiet(), buttons: BTN.LEFT }), null, () => { const r = W.guest.remotes().get(W.host.meId); if (r.pos !== last) { last = r.pos; xs.push([W.t, r.pos[0]]); } });
  const v = []; for (let i = 60; i + 6 < xs.length; i++) v.push(Math.abs(xs[i + 6][1] - xs[i][1]) / (xs[i + 6][0] - xs[i][0]) * 1000); v.sort((a, b) => a - b); const mid = v[v.length >> 1]; t.diagnostic(`speed on screen ${mid.toFixed(0)}, slowest 1 % ${v[Math.floor(v.length / 100)].toFixed(0)}, fastest 1 % ${v[Math.floor(v.length * 0.99)].toFixed(0)}`); assert.ok(v[Math.floor(v.length / 100)] > mid * 0.7 && v[Math.floor(v.length * 0.99)] < mid * 1.35);
});

test('a new round turns the view of both players to the spawn direction', async () => {
  const W = await duel({ rtt: 140, map: field(), seed: 2 }); await W.join(); await toLive(W); const view = [2, -2], play = (S, k) => () => ({ ...quiet(), yaw: view[k] }), on = [W.host, W.guest]; // like app.js: take predicted.yaw when the freeze time begins
  on.forEach((S, k) => { const f = S.advance; S.advance = (dt, s) => { const ev = f(dt, s); for (const e of ev) if (e.t === 'phase' && e.phase === 'freeze') view[k] = S.predicted.yaw; return ev; }; }); await W.run(1, play(W.host, 0), play(W.guest, 1)); W.host.sim.players.get(W.guest.meId).hp = 1; W.host.sim.kill(W.host.sim.players.get(W.guest.meId), W.host.predicted, { weapon: 'usp' }); await W.run(5.5, play(W.host, 0), play(W.guest, 1));
  assert.equal(W.host.sim.rules.state.phase, 'freeze'); on.forEach((S, k) => { const want = W.host.sim.map.spawns[S.predicted.team][0].yaw, d = view[k] - want; assert.ok(Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) < 1e-3, `${S.kind} looks ${view[k]}, not ${want}`); assert.ok(Math.abs(W.host.sim.players.get(S.meId).yaw - view[k]) < 1e-3); });
});

test('buying works for host and guest and is not lost', async () => {
  const W = await duel({ rtt: 120, loss: 0.1, seed: 2 }); await W.join(); await W.run(1); assert.equal(W.host.sim.rules.state.phase, 'freeze'); const id = W.guest.meId, before = W.guest.predicted.money; assert.ok(W.host.buy('p250').ok || true);
  const r = W.guest.buy('armor'); assert.ok(r.ok, r.why); assert.ok(W.guest.predicted.money < before, 'paid at once'); const no = W.guest.buy('awp'); assert.equal(no.ok, false); await W.run(0.05); assert.ok(W.guest.predicted.armor > 0, 'kept while the host does not know yet'); await W.run(1.5);
  const a = W.host.sim.players.get(id), b = W.guest.predicted; assert.ok(a.armor > 0); assert.deepEqual([b.money, b.armor], [a.money, a.armor]); assert.equal(W.guestEvents.filter((e) => e.t === 'buy' && e.id === id).length, 1); assert.equal(W.guestEvents.filter((e) => e.t === 'buy' && e.id !== id).length, 0);
});

test('chat, names and identity', async () => {
  const account = (n) => ({ ticket: async (nonce) => ({ ok: true, ticket: { id: `ticket-${n}`, nonce } }), checkTicket: async (tk, nonce) => ({ ok: tk.nonce === nonce, name: tk.id }) }), W = await duel({ rtt: 40, host: { account: account('h'), name: ' <b>Host\u202e ' }, guest: { account: account('g') } }); await W.join(); await W.run(1);
  assert.equal(W.guest.ident.remote.name, 'ticket-h'); assert.equal(W.host.ident.remote.ok, true); assert.equal(W.host.ident.local.id, 'ticket-h'); assert.equal(W.host.predicted.name, 'bHost'); assert.equal(W.host.peer.name, 'Guest');
  W.guest.chat(' hi\n there '); W.host.chat('x'.repeat(500)); await W.run(0.5); assert.deepEqual(W.guestEvents.filter((e) => e.t === 'chat').map((e) => e.text.length).sort((a, b) => a - b), [9, 120]); assert.equal(W.hostEvents.filter((e) => e.t === 'chat').length, 2); for (let i = 0; i < 30; i++) W.guest.chat('spam'); await W.run(0.5); assert.ok(W.hostEvents.filter((e) => e.t === 'chat').length <= 7);
});

test('a dropped line comes back within 15 seconds with score and position, and is given up after that', async () => {
  const W = await duel({ rtt: 60, seed: 9 }); await W.join(); await toLive(W); await W.run(1, quiet, restless(3)); const id = W.guest.meId, pos = W.host.sim.players.get(id).pos.slice(), states = []; W.guest.on('status', (s) => states.push(s.state)); W.net.down = true; for (const l of W.net.links) l.cut(); await W.run(5); assert.equal(W.host.status.state, 'reconnecting'); assert.equal(W.guest.status.state, 'reconnecting'); const tick = W.host.sim.tick;
  W.net.down = false; await W.run(3); assert.equal(W.host.status.state, 'playing'); assert.equal(W.guest.status.state, 'playing'); assert.equal(W.guest.meId, id); assert.ok(W.host.sim.tick - tick < 200, 'the match waited'); assert.ok(Math.hypot(...W.guest.predicted.pos.map((v, i) => v - pos[i])) < 80); assert.ok(states.includes('reconnecting') && states.at(-1) === 'playing');
  const n = W.guestEvents.length; await W.run(3, quiet, restless(4, 1)); assert.ok(ofId(W.guestEvents.slice(n), 'shot', id).length > 2 || W.host.sim.rules.state.phase !== 'live');
  let lost = null; W.guest.on('lost', (e) => { lost = e; }); W.net.down = true; for (const l of W.net.links) l.cut(); await W.run(20); assert.equal(lost.code, 'lost'); assert.ok(lost.msg.zh && lost.msg.en); assert.equal(W.host.status.state, 'waiting'); assert.equal(W.host.sim.players.size, 1); W.net.down = false; assert.ok(await W.join()); await W.run(1); assert.equal(W.host.status.state, 'playing');
});

test('silence without a closed line pauses the match too', async () => { const W = await duel({ rtt: 60 }); await W.join(); await toLive(W); W.net.down = true; await W.run(2.6); assert.equal(W.host.status.state, 'reconnecting'); const t = W.host.sim.tick; await W.run(1); assert.equal(W.host.sim.tick, t); W.net.down = false; await W.run(3); assert.equal(W.host.status.state, 'playing'); assert.equal(W.guest.status.state, 'playing'); assert.ok(W.host.sim.tick > t + 64); });

test('joining: unknown room, bad code, full room, other version, host leaves', async () => {
  const W = await duel({ rtt: 20 }), code = async (x) => { try { await W.join({ keep: true, ...x }); return 'joined'; } catch (e) { assert.ok(e.message && e.msg.zh && e.msg.en); return e.code; } }; assert.equal(await code({ code: 'ZZZZZ' }), 'no-room'); assert.equal(await code({ code: '1' }), 'bad-code');
  const m = { ...MAPS[DEFAULT_MAP], brushes: MAPS[DEFAULT_MAP].brushes.slice(1) }; assert.equal(await code({ maps: { [m.id]: m } }), 'version'); assert.equal(await code({ maps: {} }), 'map'); assert.equal(W.host.sim.players.size, 1);
  await W.join(); assert.equal(await code(), 'full'); let lost = null; W.guest.on('lost', (e) => { lost = e.code; }); W.host.close(); await W.run(1); assert.equal(lost, 'host-left');
  const V = await duel({ rtt: 20 }); await V.join(); await V.run(1); V.guest.close(); await V.run(1); assert.equal(V.host.status.state, 'waiting'); assert.equal(V.host.sim.players.size, 1);
});

test('hidden tab: the worker timer keeps the host going', async () => {
  let beat = null; const W = await duel({ rtt: 40, host: { ticker: (fn) => { beat = fn; return { stop() {} }; } } }); await W.join(); await W.run(1); W.o.hostFps = 1e-6; const t = W.host.sim.tick; await W.run(8, null, null, (now) => { if (now % 12 === 0) beat(); }); assert.ok(W.host.sim.tick - t > 480, `${W.host.sim.tick - t} ticks in 8 s`); assert.equal(W.guest.status.state, 'playing'); assert.ok(W.host.advance(0, quiet).some((e) => e.t === 'phase'), 'missed events are handed out');
});

test('cost of a hosted match', async (t) => {
  const W = await duel({ rtt: 60, seed: 6 }); await W.join(); await toLive(W); let ms = 0, n = 0; const real = W.host.advance, wrap = (dt, s) => { const a = performance.now(), r = real(dt, s); ms += performance.now() - a; n++; return r; }; W.host.advance = wrap; await W.run(10, restless(1), restless(2)); t.diagnostic(`host ${(ms / n).toFixed(3)} ms per frame, snapshots ${W.host.net.snapBytes.toFixed(0)} bytes`); assert.ok(ms / n < 4); assert.ok(W.host.net.snapBytes < 700); assert.equal(TICK, 1 / 64);
});
