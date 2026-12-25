// The host: runs the match (64 ticks per second), plays in it, and serves the guests: one in a duel, up to three in 2v2, where bots hold the
// places nobody has taken.
//
// A guest's commands carry the tick they were made for and are executed exactly once, in order, never before that tick has come. Sending
// more or faster commands therefore gains nothing. Late ones are caught up (a few per tick) and after LIMIT.late ticks replaced by standing still.
import { BTN, TICK } from '../shared.js';
import { createSim } from '../sim/sim.js';
import { MODES } from '../sim/rules.js';
import { createCrew } from '../bot/crew.js';
import { t } from '../i18n.js';
import { FAST, SURE, newCode } from './transport.js';
import { LIMIT, MS, PKT, buildTag, cleanName, cleanText, readCmds, tidyCmd } from './protocol.js';
import { Reader, Writer, clone, pack, unpack } from './codec.js';
import { askTicket, checkRemote, createEmitter, createEye, createPump, newNonce, seatsOf, setWindow, slotOf, teamOnly } from './base.js';
import { createRtt } from './clock.js';
import { createLocalView } from './interp.js';
import { createFog } from './fog.js';
import { createGuard, createVerdict } from './watch.js';

const MTU = 1050, KEEP = 160; // bytes of events per packet; snapshots remembered as delta bases

export async function createHostSession(opt) {
  const { map, profile, name, account, transport } = opt, rules = MODES[opt.rules] ? opt.rules : 'duel', em = createEmitter(); let door = null, code = '';
  for (let i = 0; !door; i++) { code = opt.code || newCode(); try { door = await transport.host(code); } catch (e) { if (e.code !== 'taken' || i >= 4 || opt.code) throw e; } }
  const sim = createSim({ map, mode: rules, profile, seed: opt.seed || 1 + Math.floor(Math.random() * 1e9), wait: opt.wait ?? rules !== 'duel' }), size = sim.rules.config.teamSize, me = sim.addPlayer({ team: opt.team === 1 ? 1 : 0, name: cleanName(name) });
  const crew = size > 1 ? createCrew(sim, { level: opt.level ?? 1 }) : null, tag = buildTag(map), view = createLocalView(sim, me.id), eye = createEye(() => sim.players.get(me.id)), guests = new Map(), pendingLinks = new Set(); if (crew) crew.fill();
  // host advantage limiter: what a guest fired before the deadly shot counts, although it arrives later (at most 125 ms)
  sim.tailOf = (v) => { const G = guests.get(v.id); return G && !G.gone ? Math.max(0, Math.min(LIMIT.tail, Math.ceil(G.rtt.value / 2 / MS) + Math.max(0, G.margin) + 1)) : 0; };
  let acc = 0, extra = [], closed = false, roster = {}, rosterAt = -99; const status = { state: 'waiting', left: 0 }, verdict = createVerdict((f) => em.emit('fair', f)), first = () => guests.values().next().value || null;

  const S = {
    kind: 'host', rules, sim, meId: me.id, code, alpha: 0, ident: { local: null, remote: null }, idents: new Map(), status, get fair() { return verdict.value; },
    get link() { return typeof location === 'undefined' ? '' : `${location.origin}${location.pathname}?room=${code}`; },
    get ping() { const G = first(); return G && size === 1 ? Math.round(G.rtt.value) : 0; }, get peer() { const G = first(); return G ? { id: G.id, name: G.name, ping: Math.round(G.rtt.value) } : null; },
    get predicted() { return sim.players.get(me.id); }, remotes: () => view(S.alpha), eye: () => eye.at(S.alpha), seats: () => seatsOf(sim, me.id, me.id, lines()),
    get net() { const G = first(); return G ? { rtt: G.rtt.value, margin: G.margin, late: G.late, missed: G.missed, refused: G.refused, snapBytes: G.bytes, bad: G.bad, quality: G.gone ? 2 : 0 } : { quality: 0 }; },
    advance: (dt, sample) => pump.advance(dt, sample),
    buy: (item) => sim.rules.buy(sim.players.get(me.id), item), mark: (pos) => sim.rules.mark(sim.players.get(me.id), pos),
    sit: (team) => sim.setTeam(me.id, team), begin() { if (crew) crew.fill(); return sim.rules.begin(); }, setLevel(n) { if (crew) crew.setLevel(n); },
    chat(text) { say(me.id, text); }, on: em.on,
    close() { if (closed) return; closed = true; for (const G of guests.values()) if (G.link) { sure(G, { k: 'bye' }); G.link.close(); } for (const l of pendingLinks) l.close(); setTimeout(() => door.close(), 200); pump.stop(); if (typeof removeEventListener === 'function') removeEventListener('pagehide', S.close); set('ended'); },
  };
  const set = (state, left = 0) => { if (status.state === state && status.left === left) return; const change = status.state !== state; status.state = state; status.left = left; em.emit('status', { ...status }); if (change && !closed) extra.push({ t: 'net', state, left }); };
  const push = (e) => { for (const G of guests.values()) { const f = G.fog.event(e); if (f) { G.events.push({ i: ++G.eventNo, tick: sim.tick, e: f }); if (G.events.length > 400) G.events.shift(); } } };
  const tell = (e) => { extra.push(e); push(e); }, seat = (G, state) => tell({ t: 'seat', id: G.id, state, name: G.name });
  function say(id, text) { const s = cleanText(text); if (s) tell({ t: 'chat', id, text: s }); }
  const sure = (G, o) => { if (G.link) G.link.send(SURE, pack(o)); };
  const lines = () => Object.fromEntries([...guests.values()].map((G) => [G.id, [Math.round(G.rtt.value), G.gone ? 1 : 0]]));

  // ---- joining ----
  door.onlink = (link) => {
    if (closed || pendingLinks.size > 6) { link.close(); return; } pendingLinks.add(link); const done = () => { clearTimeout(timer); pendingLinks.delete(link); }, timer = setTimeout(() => { done(); link.close(); }, 6000), refuse = (c) => { done(); link.send(SURE, pack({ k: 'no', code: c })); link.close(); };
    link.onclose = done; link.onmessage = (ch, data) => {
      if (ch !== SURE) return; let m; try { if (data.length > 4000) throw 0; m = unpack(data); } catch { refuse('version'); return; } if (!m || m.k !== 'hello') return;
      if (m.v !== tag) { refuse('version'); return; } const back = typeof m.token === 'string' && [...guests.values()].find((G) => G.token === m.token); if (back) { done(); resume(back, link, m); return; }
      const id = guests.size < 2 * size - 1 ? (crew ? crew.seatFor() : -1) : 0; if (!id) { refuse('full'); return; } done(); join(link, m, id);
    };
    link.send(SURE, pack({ k: 'room', map: map.id, v: tag, rules })); // so the guest can load the right map before it says hello
  };
  function join(link, m, id) {
    let p; if (id > 0) { sim.takeSeat(id, { name: cleanName(m.name) }); p = sim.players.get(id); } else p = sim.addPlayer({ team: 1 - sim.players.get(me.id).team, name: cleanName(m.name) });
    const G = { id: p.id, name: p.name, token: newNonce(), fog: createFog(sim, p.id), guard: createGuard(sim, p.id, verdict), eventNo: 0, events: [], rtt: createRtt(80), bad: 0, late: 0, missed: 0, refused: 0, buyNo: 0, bytes: 0, chat: [], sureN: 0, sureAt: 0, gone: false, away: 0, pauses: 0, paused: 0, ident: { local: null, remote: null } };
    guests.set(G.id, G); attach(G, link, m, false); em.emit('peer', { state: 'joined', name: p.name, id: p.id }); seat(G, 'joined');
  }
  /** The same guest on a new line, or after a reload of his page (m.fresh: he remembers nothing but his token). */
  function resume(G, link, m) {
    const old = G.link; if (old) { old.onclose = old.onmessage = null; old.close(); } if (m.fresh) { G.events = []; G.buyNo = 0; } else G.events = G.events.filter((e) => e.i > (m.ev | 0));
    attach(G, link, m, !m.fresh); extra.push({ t: 'net', state: 'resumed', left: 0 });
  }
  function attach(G, link, m, again) {
    Object.assign(G, { link, queue: new Map(), run: sim.tick, newest: sim.tick, oldest: 0, last: null, view: -1, ack: 0, seen: sim.tick, sent: new Map(), sentAt: -99, heard: pump.now(), away: 0, echo: null, margins: [], margin: 0, count: 0, countAt: 0 }); G.guard.reset();
    link.onclose = () => { if (G.link === link) G.link = null; }; link.onmessage = (ch, data) => { if (guests.get(G.id) !== G || G.link !== link) return; try { if (ch === FAST) onFast(G, data); else onSure(G, unpack(data)); } catch (e) { if (++G.bad > 60) { sure(G, { k: 'no', code: 'kicked' }); drop(G, 'kicked'); } } };
    const nonce = newNonce(); sure(G, { k: 'welcome', id: G.id, token: G.token, mode: sim.mode, profile: sim.profile, seed: sim.seed, name: sim.players.get(me.id).name, host: me.id, tick: sim.tick, nonce, again });
    if (!again) { G.nonce = nonce; if (m.nonce) askTicket(account, String(m.nonce).slice(0, 64)).then((x) => { S.ident.local = x; sure(G, { k: 'ticket', ticket: x }); }); }
  }
  function drop(G, why) {
    if (!guests.delete(G.id)) return; if (G.link) { G.link.onclose = G.link.onmessage = null; G.link.close(); } G.link = null; S.idents.delete(G.id); if (size === 1) S.ident.remote = null;
    if (crew) { crew.release(G.id); sim.leaveSeat(G.id, { name: t('电脑', 'BOT') }); crew.fill(); } else sim.removePlayer(G.id);
    em.emit('peer', { state: 'left', name: G.name, id: G.id, why }); tell({ t: 'seat', id: G.id, state: 'left', name: G.name, why });
  }

  // ---- guest input ----
  function onSure(G, m) {
    const now = pump.now(), p = sim.players.get(G.id); if (now - G.sureAt > 1000) { G.sureAt = now; G.sureN = 0; } if (++G.sureN > 40 || !m || !p) return; G.heard = now;
    if (m.k === 'buy' && Number.isInteger(m.n) && m.n > G.buyNo && typeof m.item === 'string' && m.item.length < 40) { G.buyNo = m.n; sim.rules.buy(p, m.item); }
    else if (m.k === 'mark') sim.rules.mark(p, m.pos); else if (m.k === 'sit') sim.setTeam(G.id, m.team);
    else if (m.k === 'chat') { G.chat = G.chat.filter((x) => now - x < 5000); if (G.chat.length < 5) { G.chat.push(now); say(G.id, m.text); } }
    else if (m.k === 'ticket') { const x = m.ticket && typeof m.ticket === 'object' ? { id: String(m.ticket.id).slice(0, 64), nonce: G.nonce } : null, show = () => { if (guests.get(G.id) !== G) return; S.idents.set(G.id, G.ident.remote); if (size === 1) S.ident.remote = G.ident.remote; }; checkRemote(account, G.ident, x, G.nonce, () => { show(); em.emit('ident', S.ident); }); show(); }
    else if (m.k === 'bye') drop(G, 'left'); else if (m.k === 'away') G.away = now; // his page is closing or reloading: he has a few seconds to come back
  }
  function onFast(G, data) {
    const now = pump.now(); if (now - G.countAt > 1000) { G.countAt = now; G.count = 0; } if (++G.count > 260 || data.length > 1500) { G.refused++; return; }
    const r = new Reader(data); if (r.u8() !== PKT.CMD) throw new Error('bad packet'); const { head, cmds } = readCmds(r); G.heard = now;
    if (head.snap > G.ack && G.sent.has(head.snap)) { if (!hung(now)) G.rtt.add(now - G.sent.get(head.snap).at, now); G.ack = G.seen = head.snap; for (const k of G.sent.keys()) if (k < G.ack) G.sent.delete(k); }
    if (head.ev && G.events.length && head.ev >= G.events[0].i) G.events = G.events.filter((e) => e.i > head.ev);
    if (!G.echo || ((head.time - G.echo.time) >>> 0) < 2 ** 31) G.echo = { time: head.time, at: now };
    if (!cmds.length) return; const end = cmds[cmds.length - 1].tick; if (end > G.newest) { G.newest = end; G.oldest = cmds[0].tick; }
    for (const c of cmds) {
      if (c.tick <= G.run || G.queue.has(c.tick)) continue; if (c.tick > sim.tick + LIMIT.ahead) { G.refused++; continue; }
      c.viewTick = Math.max(G.seen - 14, Math.min(G.seen + 1.5, c.viewTick)); // only a time near what the guest has really been sent; the 200 ms cap comes on top (sim.rewind)
      G.queue.set(c.tick, c);
    }
  }
  /** Commands of the guest for the tick that is about to run. */
  function due(G) {
    const T = sim.tick + 1, list = []; G.margins.push(G.newest - T); if (G.margins.length > 32) G.margins.shift(); G.margin = Math.min(...G.margins);
    while (list.length < LIMIT.perTick && G.run < T) {
      const n = G.run + 1; let c = G.queue.get(n);
      if (c) { G.queue.delete(n); if (T - n > 4) G.late++; G.guard.view(c); G.guard.fire(c, G.last); } else if (T - n >= LIMIT.late || n < G.oldest) { const p = sim.players.get(G.id); c = tidyCmd({ buttons: G.last ? G.last.buttons & (T - n >= LIMIT.late ? BTN.DUCK : ~(BTN.FIRE | BTN.ALT | BTN.JUMP) & 0xffff) : 0, yaw: p.yaw, pitch: p.pitch, viewTick: n }, n); c.void = true; G.missed++; } else break; // may still arrive: wait
      if (c.viewTick < G.view && G.view - c.viewTick < 10) c.viewTick = G.view; G.view = c.viewTick; if (!c.void || !G.last) G.last = c; else G.last = { ...G.last, buttons: c.buttons }; G.run = n; if (!c.void) G.guard.look(c); list.push(c);
    }
    return list;
  }

  // ---- snapshots ----
  function sendSnapshot(G, now) {
    if (!G.link || (G.link.congested() && sim.tick % 4)) return; const p = sim.players.get(G.id); if (!p) return;
    const base = G.ack && G.sent.get(G.ack), wait = G.rtt.value - G.rtt.floor, every = !base && G.ack ? 8 : wait > 150 ? 4 : wait > 80 ? 2 : 1; if (sim.tick - G.sentAt < every && sim.tick > G.sentAt) return; G.sentAt = sim.tick; // packets are queueing up somewhere on a narrow line: send fewer, or every one of them arrives too late
    const snap = { me: clone(p), others: [], rules: G.fog.rules(sim.rules.state), flags: [sim.canMove, sim.canFire], grenades: clone(sim.grenades), net: roster }; for (const q of sim.players.values()) if (q.id !== G.id) snap.others.push(G.fog.player(q));
    const w = new Writer(1024); w.u8(PKT.SNAP); w.uint(sim.tick); w.uint(base ? G.ack : 0); w.u32(G.echo ? G.echo.time : 0); w.uint(G.echo ? Math.min(60000, Math.round((now - G.echo.at) * 4)) : 60000); w.int(G.margin); w.uint(G.newest); w.uint(G.buyNo);
    // events travel in every packet until the guest confirms them: a lost packet costs one tick, not a retransmission timeout
    let n = 0; const ev = new Writer(512); for (const e of G.events) { if (n && ev.n > MTU) break; ev.uint(e.tick); ev.val(e.e); n++; } w.uint(n ? G.events[0].i : 0); w.uint(n); w.raw(ev.done());
    if (base) w.delta(base.snap, snap); else w.val(snap); G.sent.set(sim.tick, { snap, at: now }); if (G.sent.size > KEEP) G.sent.delete(G.sent.keys().next().value); if (G.ack && !G.sent.has(G.ack)) G.ack = 0;
    G.bytes += (w.n - G.bytes) * 0.05; G.link.send(FAST, w.done());
  }

  // ---- who is still there ----
  /** Looks after silent guests; true while a duel has to wait for one. In 2v2 the match goes on and a bot plays for him. */
  function attend(now) {
    let wait = false; const st = sim.rules.state;
    for (const G of [...guests.values()]) {
      const quiet = now - G.heard, out = G.away ? LIMIT.away - (now - G.away) : LIMIT.silent + LIMIT.grace - quiet; if (out <= 0) { drop(G, G.away ? 'left' : 'lost'); continue; }
      const gone = !G.link || !!G.away || quiet > (crew ? LIMIT.drive : LIMIT.silent);
      if (gone !== G.gone) { G.gone = gone; rosterAt = -99; seat(G, gone ? 'lost' : 'back'); if (gone) G.pauses++; if (crew) { if (gone) crew.drive(G.id); else { crew.release(G.id); if (G.run < sim.tick) { G.run = sim.tick; G.queue.clear(); G.guard.reset(); } } } }
      if (gone && !crew && G.pauses <= LIMIT.pauses && G.paused < LIMIT.pauseTime) { wait = true; G.paused += Math.min(250, Math.max(0, now - (G.waitAt || now))); G.waitAt = now; set('reconnecting', Math.max(0, Math.ceil(out / 1000))); if (G.link && Math.floor(now / 250) !== G.poke) { G.poke = Math.floor(now / 250); G.sentAt = -99; sendSnapshot(G, now); } } else G.waitAt = 0;
    }
    if (!wait) set(st.wait ? 'lobby' : crew || guests.size ? 'playing' : 'waiting'); return wait;
  }
  let frameAt = -1; const hung = (now) => frameAt >= 0 && now - frameAt > 200; // messages that waited while this page was stuck say nothing about the line

  function run(el, sample, now) {
    if (closed) return []; const wait = attend(now), out = extra; extra = []; frameAt = now; if (wait) { acc = 0; return out; }
    const seen = sim.tick - 1 + S.alpha; acc += el / 1000; const n = Math.floor(acc / TICK + 1e-9); acc = Math.max(0, acc - n * TICK);
    for (let i = 0; i < n; i++) {
      const T = sim.tick + 1, p = sim.players.get(me.id), cmds = crew ? crew.cmds({}) : {}; setWindow(now - acc * 1000 - (n - 1 - i) * TICK * 1000, i === n - 1); eye.mark(); const c = sample(seen);
      for (const G of guests.values()) { if (!crew || !G.gone) cmds[G.id] = due(G); else { if (cmds[G.id]) cmds[G.id] = { ...cmds[G.id], seq: T }; G.run = T; } } // a bot in a guest's place uses his command numbers, so that he can go on from there
      cmds[me.id] = { ...tidyCmd({ ...c, slot: slotOf(p, c), viewTick: seen }, T), tick: undefined }; const ev = sim.step(cmds); for (const G of guests.values()) G.fog.look(); for (const e of ev) push(e); for (const e of ev) if (teamOnly(e, p.team)) out.push(e);
    }
    if (sim.tick - rosterAt >= 64) { rosterAt = sim.tick; roster = lines(); } S.alpha = acc / TICK; if (n) for (const G of guests.values()) sendSnapshot(G, now); return out;
  }
  const pump = createPump(S, run, opt); if (typeof addEventListener === 'function') addEventListener('pagehide', S.close); if (sim.rules.state.wait) status.state = 'lobby';
  return S;
}
