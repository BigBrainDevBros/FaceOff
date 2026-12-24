// The host: runs the match (64 ticks per second), plays in it, and serves one guest.
//
// The guest's commands carry the tick they were made for and are executed exactly once, in order, never before that tick has come. Sending
// more or faster commands therefore gains nothing. Late ones are caught up (a few per tick) and after LIMIT.late ticks replaced by standing still.
import { BTN, TICK } from '../shared.js';
import { createSim } from '../sim/sim.js';
import { FAST, SURE, newCode } from './transport.js';
import { LIMIT, MS, PKT, buildTag, cleanName, cleanText, readCmds, tidyCmd } from './protocol.js';
import { Reader, Writer, clone, pack, unpack } from './codec.js';
import { askTicket, checkRemote, createEmitter, createEye, createPump, newNonce, setWindow, slotOf } from './base.js';
import { createLocalView } from './interp.js';
import { createFog } from './fog.js';

const MTU = 1050, KEEP = 96; // bytes of events per packet; snapshots remembered as delta bases

export async function createHostSession(opt) {
  const { map, profile, mode, name, account, transport } = opt, em = createEmitter(); let door = null, code = '';
  for (let i = 0; !door; i++) { code = opt.code || newCode(); try { door = await transport.host(code); } catch (e) { if (e.code !== 'taken' || i >= 4 || opt.code) throw e; } }
  const sim = createSim({ map, mode, profile, seed: opt.seed || 1 + Math.floor(Math.random() * 1e9) }), me = sim.addPlayer({ team: 0, name: cleanName(name) }), tag = buildTag(map), view = createLocalView(sim, me.id), eye = createEye(() => sim.players.get(me.id));
  // host advantage limiter: what the guest fired before the host's deadly shot counts, although it arrives later (at most 125 ms)
  sim.tailOf = (v) => (G && v.id === G.id ? Math.max(0, Math.min(LIMIT.tail, Math.round(G.rtt / 2 / MS + Math.max(0, G.margin)))) : 0);
  let G = null, acc = 0, extra = [], closed = false; const status = { state: 'waiting', left: 0 }, pendingLinks = new Set();

  const S = {
    kind: 'host', sim, meId: me.id, code, alpha: 0, ident: { local: null, remote: null }, status,
    get link() { return typeof location === 'undefined' ? '' : `${location.origin}${location.pathname}?room=${code}`; },
    get ping() { return G ? Math.round(G.rtt) : 0; }, get peer() { return G ? { id: G.id, name: G.name, ping: Math.round(G.rtt) } : null; },
    get predicted() { return sim.players.get(me.id); }, remotes: () => view(S.alpha), eye: () => eye.at(S.alpha),
    get net() { return G ? { rtt: G.rtt, margin: G.margin, late: G.late, missed: G.missed, refused: G.refused, snapBytes: G.bytes, bad: G.bad } : {}; },
    advance: (dt, sample) => pump.advance(dt, sample),
    buy: (item) => sim.rules.buy(sim.players.get(me.id), item),
    chat(text) { say(me.id, text); }, on: em.on,
    close() { if (closed) return; closed = true; if (G && G.link) { sure({ k: 'bye' }); G.link.close(); } for (const l of pendingLinks) l.close(); setTimeout(() => door.close(), 200); pump.stop(); if (typeof removeEventListener === 'function') removeEventListener('pagehide', S.close); set('ended'); },
  };
  const set = (state, left = 0) => { if (status.state === state && status.left === left) return; const change = status.state !== state; status.state = state; status.left = left; em.emit('status', { ...status }); if (change && !closed) extra.push({ t: 'net', state, left }); };
  const push = (e) => { if (!G) return; const f = G.fog.event(e); if (f) { G.events.push({ i: ++G.eventNo, tick: sim.tick, e: f }); if (G.events.length > 400) G.events.shift(); } };
  function say(id, text) { const s = cleanText(text); if (!s) return; const e = { t: 'chat', id, text: s }; extra.push(e); push(e); }
  const sure = (o) => { if (G && G.link) G.link.send(SURE, pack(o)); };

  // ---- joining ----
  door.onlink = (link) => {
    if (closed || pendingLinks.size > 4) { link.close(); return; } pendingLinks.add(link); const done = () => { clearTimeout(timer); pendingLinks.delete(link); }, timer = setTimeout(() => { done(); link.close(); }, 6000), refuse = (c) => { done(); link.send(SURE, pack({ k: 'no', code: c })); link.close(); };
    link.onclose = done; link.onmessage = (ch, data) => {
      if (ch !== SURE) return; let m; try { if (data.length > 4000) throw 0; m = unpack(data); } catch { refuse('version'); return; } if (!m || m.k !== 'hello') return;
      if (m.v !== tag) { refuse('version'); return; } const back = G && m.token && m.token === G.token; if (G && !back) { refuse('full'); return; }
      done(); if (back) resume(link, m); else join(link, m);
    };
    link.send(SURE, pack({ k: 'room', map: map.id, v: tag })); // so the guest can load the right map before it says hello
  };
  function join(link, m) {
    const p = sim.addPlayer({ team: 1 - sim.players.get(me.id).team, name: cleanName(m.name) }); G = { id: p.id, name: p.name, token: newNonce(), fog: createFog(sim, p.id), eventNo: 0, events: [], rtt: 80, bad: 0, late: 0, missed: 0, refused: 0, buyNo: 0, bytes: 0, chat: [], sureN: 0, sureAt: 0 }; attach(link, m, false); em.emit('peer', { state: 'joined', name: p.name }); set('playing');
  }
  function resume(link, m) { const old = G.link; if (old) { old.onclose = old.onmessage = null; old.close(); } G.events = G.events.filter((e) => e.i > (m.ev | 0)); attach(link, m, true); set('playing'); extra.push({ t: 'net', state: 'resumed', left: 0 }); }
  function attach(link, m, again) {
    Object.assign(G, { link, queue: new Map(), run: sim.tick, newest: sim.tick, oldest: 0, last: null, view: -1, ack: 0, seen: sim.tick, sent: new Map(), heard: pump.now(), echo: null, margins: [], margin: 0, count: 0, countAt: 0 });
    link.onclose = () => { if (G && G.link === link) G.link = null; }; link.onmessage = (ch, data) => { if (!G || G.link !== link) return; try { if (ch === FAST) onFast(data); else onSure(unpack(data)); } catch (e) { if (++G.bad > 60) { sure({ k: 'no', code: 'kicked' }); drop('kicked'); } } };
    const nonce = newNonce(); sure({ k: 'welcome', id: G.id, token: G.token, mode: sim.mode, profile: sim.profile, seed: sim.seed, name: sim.players.get(me.id).name, tick: sim.tick, nonce, again });
    if (!again) { G.nonce = nonce; if (m.nonce) askTicket(account, String(m.nonce).slice(0, 64)).then((t) => { S.ident.local = t; if (G) sure({ k: 'ticket', ticket: t }); }); }
  }
  function drop(why) { if (!G) return; const g = G; G = null; if (g.link) { g.link.onclose = g.link.onmessage = null; g.link.close(); } sim.removePlayer(g.id); S.ident.remote = null; em.emit('peer', { state: 'left', name: g.name, why }); set('waiting'); }

  // ---- guest input ----
  function onSure(m) {
    const now = pump.now(); if (now - G.sureAt > 1000) { G.sureAt = now; G.sureN = 0; } if (++G.sureN > 40 || !m) return; G.heard = now;
    if (m.k === 'buy' && Number.isInteger(m.n) && m.n > G.buyNo && typeof m.item === 'string' && m.item.length < 40) { G.buyNo = m.n; sim.rules.buy(sim.players.get(G.id), m.item); }
    else if (m.k === 'chat') { G.chat = G.chat.filter((t) => now - t < 5000); if (G.chat.length < 5) { G.chat.push(now); say(G.id, m.text); } }
    else if (m.k === 'ticket') { const t = m.ticket && typeof m.ticket === 'object' ? { id: String(m.ticket.id).slice(0, 64), nonce: G.nonce } : null; checkRemote(account, S.ident, t, G.nonce, () => em.emit('ident', S.ident)); }
    else if (m.k === 'bye') drop('left');
  }
  function onFast(data) {
    const now = pump.now(); if (now - G.countAt > 1000) { G.countAt = now; G.count = 0; } if (++G.count > 260 || data.length > 1500) { G.refused++; return; }
    const r = new Reader(data); if (r.u8() !== PKT.CMD) throw new Error('bad packet'); const { head, cmds } = readCmds(r); G.heard = now;
    if (head.snap > G.ack && G.sent.has(head.snap)) { G.rtt += (Math.max(0, now - G.sent.get(head.snap).at) - G.rtt) * 0.1; G.ack = G.seen = head.snap; for (const k of G.sent.keys()) if (k < G.ack) G.sent.delete(k); }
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
  function due() {
    const T = sim.tick + 1, list = []; G.margins.push(G.newest - T); if (G.margins.length > 32) G.margins.shift(); G.margin = Math.min(...G.margins);
    while (list.length < LIMIT.perTick && G.run < T) {
      const n = G.run + 1; let c = G.queue.get(n);
      if (c) { G.queue.delete(n); if (T - n > 4) G.late++; } else if (T - n >= LIMIT.late || n < G.oldest) { const p = sim.players.get(G.id); c = tidyCmd({ buttons: G.last ? G.last.buttons & (T - n >= LIMIT.late ? BTN.DUCK : ~(BTN.FIRE | BTN.ALT | BTN.JUMP) & 0xffff) : 0, yaw: p.yaw, pitch: p.pitch, viewTick: n }, n); G.missed++; } else break; // may still arrive: wait
      if (c.viewTick < G.view && G.view - c.viewTick < 10) c.viewTick = G.view; G.view = c.viewTick; G.last = c; G.run = n; list.push(c);
    }
    return list;
  }

  // ---- snapshots ----
  function sendSnapshot(now) {
    if (!G.link || (G.link.congested() && sim.tick % 4)) return; const p = sim.players.get(G.id); if (!p) return;
    const snap = { me: clone(p), others: [], rules: G.fog.rules(sim.rules.state), flags: [sim.canMove, sim.canFire], grenades: clone(sim.grenades) }; for (const q of sim.players.values()) if (q.id !== G.id) snap.others.push(G.fog.player(q));
    const w = new Writer(1024), base = G.ack && G.sent.get(G.ack); w.u8(PKT.SNAP); w.uint(sim.tick); w.uint(base ? G.ack : 0); w.u32(G.echo ? G.echo.time : 0); w.uint(G.echo ? Math.min(60000, Math.round((now - G.echo.at) * 4)) : 60000); w.int(G.margin); w.uint(G.newest); w.uint(G.buyNo);
    // events travel in every packet until the guest confirms them: a lost packet costs one tick, not a retransmission timeout
    let n = 0; const ev = new Writer(512); for (const e of G.events) { if (n && ev.n > MTU) break; ev.uint(e.tick); ev.val(e.e); n++; } w.uint(n ? G.events[0].i : 0); w.uint(n); w.raw(ev.done());
    if (base) w.delta(base.snap, snap); else w.val(snap); G.sent.set(sim.tick, { snap, at: now }); if (G.sent.size > KEEP) G.sent.delete(G.sent.keys().next().value); if (G.ack && !G.sent.has(G.ack)) G.ack = 0;
    G.bytes += (w.n - G.bytes) * 0.05; G.link.send(FAST, w.done());
  }

  function run(el, sample, now) {
    if (closed) return []; let paused = false;
    if (G) { const quiet = now - G.heard; if (quiet > LIMIT.silent + LIMIT.grace) drop('lost'); else if (!G.link || quiet > LIMIT.silent) { paused = true; set('reconnecting', Math.max(0, Math.ceil((LIMIT.silent + LIMIT.grace - quiet) / 1000))); if (G.link && Math.floor(now / 250) !== G.poke) { G.poke = Math.floor(now / 250); sendSnapshot(now); } } else set('playing'); }
    const out = extra; extra = []; if (paused) { acc = 0; return out; }
    const seen = sim.tick - 1 + S.alpha; acc += el / 1000; const n = Math.floor(acc / TICK + 1e-9); acc = Math.max(0, acc - n * TICK);
    for (let i = 0; i < n; i++) {
      const T = sim.tick + 1, p = sim.players.get(me.id); setWindow(now - acc * 1000 - (n - 1 - i) * TICK * 1000, i === n - 1); eye.mark(); const c = sample(seen), cmds = { [me.id]: { ...tidyCmd({ ...c, slot: slotOf(p, c), viewTick: seen }, T), tick: undefined } }; if (G) cmds[G.id] = due();
      const ev = sim.step(cmds); if (G) { G.fog.look(); for (const e of ev) push(e); } out.push(...ev);
    }
    S.alpha = acc / TICK; if (n && G) sendSnapshot(now); return out;
  }
  const pump = createPump(S, run, opt); if (typeof addEventListener === 'function') addEventListener('pagehide', S.close);
  return S;
}
