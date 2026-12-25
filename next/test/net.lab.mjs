// Bad networks and slow machines, measured: node test/net.lab.mjs [name ...]. Prints one line per case; nothing is asserted here (net.test.mjs does that).
import { fork } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { duel } from './net.kit.mjs'; import { createBot } from '../src/bot/bot.js'; import { BTN } from '../src/shared.js';

const pilot = (S, level) => { const b = createBot(S.sim, S.meId, level); return () => b.think(); };
/** sleep(t): a frame of the slow side is skipped while it returns true. */
const CASES = {
  lan: { rtt: 10 }, good: { rtt: 60, jitter: 5, loss: 0.005 }, usual: { rtt: 100, jitter: 20, loss: 0.02 }, far: { rtt: 180, jitter: 15, loss: 0.02 }, veryfar: { rtt: 280, jitter: 25, loss: 0.02 },
  jitter: { rtt: 80, jitter: 70, loss: 0.01 }, loss10: { rtt: 80, jitter: 10, loss: 0.1 }, bursts: { rtt: 80, jitter: 10, loss: 0.08, burst: 12 }, reorder: { rtt: 80, jitter: 5, loss: 0.01, reorder: 0.2 },
  narrow: { rtt: 60, jitter: 5, rate: 20000 }, slowhost: { rtt: 60, jitter: 5, hostFps: 20 }, slowguest: { rtt: 60, jitter: 5, guestFps: 20 },
  hosthitch: { rtt: 60, jitter: 5, hostNap: (t) => t % 5000 < 600 }, guesthitch: { rtt: 60, jitter: 5, guestNap: (t) => t % 5000 < 600 }, hostsleep: { rtt: 60, jitter: 5, hostNap: (t) => t % 1000 > 20 }, guestsleep: { rtt: 60, jitter: 5, guestNap: (t) => t > 20000 && t < 30000 && t % 1000 > 20 },
  blink: { rtt: 60, jitter: 5, each: (W, t) => { W.net.down = t % 10000 < 800; } }, drop: { rtt: 60, jitter: 5, each: (W, t) => { if (t % 20000 === 0) W.net.links.forEach((l) => l.cut()); } }, drift: { rtt: 60, jitter: 5, skew: 1.002 },
};

export async function measure(name, seconds = 120) {
  const c = CASES[name], W = await duel({ ...c, seed: +process.env.SEED || 11 }); await W.join(); for (let i = 0; i < 120 && W.host.sim.rules.state.phase !== 'live'; i++) await W.run(0.25); // the real freeze time: a host that shortens it is what the guest watches for
  await W.run(2); W.hostEvents.length = W.guestEvents.length = 0;
  const id = W.guest.meId, foe = W.host.meId, mine = new Map(), r = { off: [], fixes: 0, worst: 0, still: 0, picture: [], jump: 0 }; let fixN = W.guest.net.fixes, tick = W.host.sim.tick, at = W.t, last = null; const track = [];
  const h = W.host.advance, g = W.guest.advance; if (c.hostNap) W.host.advance = (d, s) => (c.hostNap(W.t) ? [] : h(d, s)); if (c.guestNap) W.guest.advance = (d, s) => (c.guestNap(W.t) ? [] : g(d, s));
  await W.run(seconds, pilot(W.host, 2), pilot(W.guest, 2), (t) => {
    if (c.each) c.each(W, t); const a = W.guest.sim, b = W.host.sim, me = b.players.get(id); if (!me) return;
    if (b.tick !== tick) { r.still = Math.max(r.still, t - at); tick = b.tick; at = t; if (me.alive) { const x = mine.get(me.lastCmdSeq); if (x) r.off.push(Math.hypot(...x.map((v, i) => v - me.pos[i]))); } }
    const p = a.players.get(id); if (p && p.alive) mine.set(a.tick, p.pos.slice()); if (mine.size > 400) mine.delete(mine.keys().next().value);
    const s = W.guest.net; if (s.fixes !== fixN) { r.fixes += s.fixes - fixN; fixN = s.fixes; r.worst = Math.max(r.worst, s.fix); }
    const q = W.guest.remotes().get(foe), real = b.players.get(foe); track.push(real.pos.slice()); if (q && !q.hidden && q.alive && real.alive && t % 16 === 0) { r.picture.push(Math.hypot(...q.pos.map((v, i) => v - real.pos[i]))); if (last && last.id === q.id) r.jump = Math.max(r.jump, Math.hypot(...q.pos.map((v, i) => v - last.pos[i]))); last = { id: q.id, pos: q.pos.slice() }; } else last = null;
  });
  W.net.down = false; W.host.advance = h; W.guest.advance = g; await W.run(3);
  const shots = (l) => new Map(l.filter((e) => e.t === 'shot' && e.id === id && e.seq).map((e) => [e.seq, e])), A = shots(W.hostEvents), B = shots(W.guestEvents), hit = (e) => e.impacts.some((i) => i.player === foe); let both = 0, ghost = 0, gift = 0, seen = 0, unheard = 0;
  for (const [s, e] of B) { if (hit(e)) { seen++; if (!A.has(s)) unheard++; else if (hit(A.get(s))) both++; else ghost++; } else if (A.has(s) && hit(A.get(s))) gift++; }
  const pct = (l, p) => { l.sort((a, b) => a - b); return l.length ? l[Math.min(l.length - 1, Math.floor(l.length * p))] : 0; };
  const st = (S) => { const x = S.sim.rules.state; return `${x.phase}/${x.round}/${x.score}`; };
  return { name, ping: W.guest.ping, buffer: Math.round(W.guest.net.delay), fixes: r.fixes, worst: +r.worst.toFixed(1), off99: +pct(r.off, 0.99).toFixed(1), hostStop: Math.round(r.still), seenHits: seen, counted: both, ghost, unheard, gift, late: W.host.net.late, missed: W.host.net.missed, KBdown: +(W.net.bytes[0] / W.t).toFixed(1), KBup: +(W.net.bytes[1] / W.t).toFixed(1), end: `${W.host.status.state}|${W.guest.status.state}`, same: st(W.host) === st(W.guest), blame: [...W.host.fair.notes.map((n) => `h:${n.what}${n.n}`), ...W.guest.fair.notes.map((n) => `g:${n.what}${n.n}`)].join(' ') };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.send) { process.on('message', async (n) => { let r; try { r = await measure(n); } catch (e) { r = { name: n, error: e.stack.split('\n').slice(0, 3).join(' ') }; } process.send(r); }); } else {
    const todo = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(CASES), out = [], n = Math.min(4, todo.length); let left = todo.length;
    for (let i = 0; i < n; i++) { const p = fork(fileURLToPath(import.meta.url)), next = () => { const x = todo.shift(); if (x) p.send(x); else p.kill(); }; p.on('message', (r) => { out.push(r); if (r.error) console.log(r.name, r.error); if (!--left) console.table(Object.fromEntries(out.map(({ name, ...x }) => [name, x]))); next(); }); next(); }
  }
}
