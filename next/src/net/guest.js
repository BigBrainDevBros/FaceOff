// The guest: runs its own player ahead of time with the same code as the host (prediction), corrects itself from every snapshot
// (reconciliation: take the host's state, replay the commands the host has not seen), and shows the others slightly in the past.
import { TICK } from '../shared.js';
import { createSim, playerStep, poseOf, setPose } from '../sim/sim.js';
import { FAST, SURE, readCode } from './transport.js';
import { LIMIT, MS, PKT, buildTag, cleanName, cleanText, tidyCmd, writeCmds } from './protocol.js';
import { Reader, clone, pack, unpack } from './codec.js';
import { askTicket, checkRemote, createEmitter, createEye, createPump, newNonce, setWindow, slotOf } from './base.js';
import { createSnapshotView } from './interp.js';
import { NetError } from './errors.js';

const AHEAD = 1.5; // spare ticks a command should have on arrival
const NEAR = { shot: 3, swing: 3, throw: 3, buy: 200 }; // own events that both sides raise: how many ticks apart they may be and still be the same one
const replace = (o, n) => { for (const k in o) if (!(k in n)) delete o[k]; return Object.assign(o, n); };

export async function createGuestSession(opt) {
  const { maps, account, transport } = opt, code = readCode(opt.code), em = createEmitter(); if (!code) throw new NetError('bad-code');
  let sim = null, meId = 0, link = null, token = null, map = null, closed = false, first = null;
  const status = { state: 'connecting', left: 0 }, ident = { local: null, remote: null }, view = createSnapshotView(), eye = createEye(() => S.predicted), stats = { rtt: 0, margin: 0, fix: 0, fixes: 0, snaps: 0, lost: 0, bytes: 0 };
  // connection state, reset when the line is replaced
  let snaps, latest, applied, cmds, tick, acc, heard, evSeen, evList, hold, rate, buys, buyNo = 0, played, extra = [], hostName = '', nonce = '', lastSend = 0, retry = 0, busy = false, droppedAt = 0;
  const fresh = () => { snaps = new Map(); latest = applied = null; cmds = []; tick = 0; acc = 0; hold = 0; rate = 1; view.reset(); };
  fresh(); evSeen = 0; evList = []; buys = []; played = [];

  const S = {
    kind: 'guest', code, status, ident, alpha: 0, get sim() { return sim; }, get meId() { return meId; }, get predicted() { return sim ? sim.players.get(meId) : null; }, get ping() { return Math.round(stats.rtt); }, get peer() { return { name: hostName, ping: Math.round(stats.rtt) }; },
    get link() { return typeof location === 'undefined' ? '' : `${location.origin}${location.pathname}?room=${code}`; }, get net() { return { ...stats, delay: view.delay * MS, pending: cmds.length }; },
    remotes: () => view.players, eye: () => eye.at(S.alpha), on: em.on, advance: (dt, sample) => pump.advance(dt, sample),
    buy(item) {
      const me = S.predicted; if (!me || !link) return { ok: false, why: 'closed' }; if (item === 'rematch') { sure({ k: 'buy', n: ++buyNo, item }); return { ok: true, why: '' }; }
      const r = tryBuy(me, item, true); if (r.ok) { buys.push({ n: ++buyNo, item }); sure({ k: 'buy', n: buyNo, item }); } return r;
    },
    chat(text) { const s = cleanText(text); if (s && link) sure({ k: 'chat', text: s }); },
    close() { if (closed) return; closed = true; if (link) { sure({ k: 'bye' }); link.onclose = null; link.close(); } link = null; pump.stop(); if (typeof removeEventListener === 'function') removeEventListener('pagehide', S.close); set('ended'); },
  };
  const set = (state, left = 0) => { if (status.state === state && status.left === left) return; const was = status.state; status.state = state; status.left = left; em.emit('status', { ...status }); if (was !== state && was !== 'connecting' && !closed) extra.push({ t: 'net', state: state === 'playing' ? 'resumed' : state, left }); };
  const sure = (o) => { if (link) link.send(SURE, pack(o)); };
  function lost(c) { if (closed) return; const e = new NetError(c); status.code = c; status.msg = e.msg; closed = true; if (link) { link.onclose = null; link.close(); link = null; } pump.stop(); set('ended'); em.emit('lost', e); }

  // ---- connecting ----
  async function connect() {
    const l = await transport.join(code); if (closed) { l.close(); throw new NetError('lost'); }
    await new Promise((ok, no) => {
      let asked = 0; const timer = setTimeout(() => end(new NetError('timeout')), 9000), end = (e) => { clearTimeout(timer); if (e) { l.onclose = l.onmessage = null; l.close(); no(e); } else ok(); }; l.onclose = () => end(new NetError('timeout'));
      l.onmessage = (ch, data) => {
        if (ch === FAST) { if (link === l) receive(ch, data); return; } let m; try { m = unpack(data); } catch { end(new NetError('version')); return; } if (!m) return;
        if (m.k === 'room') { map = maps && maps[m.map]; if (!map) { end(new NetError('map')); return; } const v = buildTag(map); if (v !== m.v) { end(new NetError('version')); return; } nonce = newNonce(); asked = pump.now(); l.send(SURE, pack({ k: 'hello', v, name: cleanName(opt.name), token, ev: evSeen, nonce })); }
        else if (m.k === 'no') end(new NetError(m.code));
        else if (m.k === 'welcome') {
          if (!sim) { sim = createSim({ map, mode: m.mode, profile: m.profile, seed: m.seed }); sim.rewind = seen; } meId = m.id; token = m.token; hostName = cleanName(m.name); fresh(); heard = pump.now(); if (!stats.rtt) stats.rtt = heard - asked; link = l; retry = 0; l.onmessage = receive; l.onclose = () => { if (link === l) { link = null; droppedAt = pump.now(); } };
          first = end; if (!m.again) askTicket(account, String(m.nonce).slice(0, 64)).then((t) => { ident.local = t; sure({ k: 'ticket', ticket: t }); }); // resolved by the first snapshot
        }
      };
    });
  }
  function receive(ch, data) {
    heard = pump.now(); try {
      if (ch === FAST) { onSnapshot(data); return; } const m = unpack(data); if (m.k === 'bye') lost('host-left'); else if (m.k === 'no') lost(m.code);
      else if (m.k === 'ticket') checkRemote(account, ident, m.ticket && typeof m.ticket === 'object' ? { id: String(m.ticket.id).slice(0, 64), nonce } : null, nonce, () => em.emit('ident', ident));
    } catch (e) { stats.bad = (stats.bad || 0) + 1; }
  }

  // ---- snapshots ----
  function onSnapshot(data) {
    const r = new Reader(data), now = pump.now(); if (r.u8() !== PKT.SNAP) return; const T = r.uint(), baseT = r.uint(), echo = r.u32(), held = r.uint(), margin = r.int(), newest = r.uint(), buyDone = r.uint(), ev0 = r.uint(), n = r.uint();
    if (n && ev0 > evSeen + 1) evSeen = ev0 - 1; // the host gave up on very old events; otherwise a packet starts with the first one we have not confirmed
    for (let i = 0; i < n; i++) { const at = r.uint(), e = r.val(); if (ev0 + i > evSeen) { evSeen++; evList.push({ tick: at, e }); } }
    if (snaps.has(T)) return; const base = baseT ? snaps.get(baseT) : null; if (baseT && !base) { stats.lost++; return; } const s = base ? r.delta(base) : r.val();
    snaps.set(T, s); for (const k of snaps.keys()) if (k < T - 192) snaps.delete(k); stats.snaps++; stats.bytes += (data.length - stats.bytes) * 0.05; view.add(T, s.others, now, s.grenades);
    if (!latest || T > latest.tick) latest = { tick: T, s, margin, newest, buyDone }; if (held < 60000) { const rtt = Math.max(0, ((now >>> 0) - echo >>> 0) - held / 4); if (rtt < 5000) stats.rtt = stats.rtt ? stats.rtt + (rtt - stats.rtt) * 0.08 : rtt; }
    if (first) { const f = first; first = null; reconcile(); f(); }
  }
  // the host's word on everything, then our own commands it has not executed yet once more
  function reconcile() {
    const { tick: T, s, buyDone } = latest; applied = T; const old = sim.players.get(meId), was = old && old.alive ? old.pos.slice() : null, me = old || {}; replace(sim.rules.state, clone(s.rules)); replace(me, clone(s.me));
    sim.players.clear(); for (const q of [...s.others.map(clone), me].sort((a, b) => a.id - b.id)) sim.players.set(q.id, q);
    if (!tick) { tick = T + Math.ceil(stats.rtt / MS + AHEAD + 1); sim.tick = tick; sim.time = tick * TICK; cmds = []; hold = 0; }
    buys = buys.filter((b) => b.n > buyDone); for (const b of buys) tryBuy(me, b.item, false);
    cmds = cmds.filter((c) => c.tick > me.lastCmdSeq); let i = 0; for (const c of cmds) { if (++i === cmds.length) eye.mark(); predict(me, c); } sim.events = [];
    if (was && me.alive) { const d = [0, 1, 2].map((k) => was[k] - me.pos[k]), l = Math.hypot(...d); if (l > 0.01 && l < 200) { stats.fixes++; stats.fix = l; } if (l < 64) for (let k = 0; k < 3; k++) eye.err[k] += l > 0.001 ? d[k] : 0; else eye.err.fill(0); if (Math.hypot(...eye.err) > 64) eye.err.fill(0); }
  }
  // the freeze time ends on a known tick, so moving off is predicted too
  function flags(t) { const st = sim.rules.state; if (st.phase === 'freeze' && t * TICK >= st.until) { sim.canMove = sim.canFire = true; } else [sim.canMove, sim.canFire] = latest.s.flags; }
  function predict(me, c) { flags(c.tick); sim.tick = c.tick; sim.time = c.tick * TICK; playerStep(sim, me, c, { predict: true }); }
  // for our own shots the others stand where the picture shows them
  function seen(shooter, viewTick, fn) { const back = []; for (const [id, o] of view.players) { const q = sim.players.get(id); if (q && q.alive) { back.push([q, poseOf(q)]); setPose(q, poseOf(o)); } } try { return fn(); } finally { for (const [q, a] of back) setPose(q, a); } }
  function tryBuy(me, item, show) { const st = sim.rules.state; let r; try { r = sim.rules.buy(me, item); } catch { r = { ok: false, why: 'closed' }; } const q = (st.queue || []).splice(0); if (show && r.ok) for (const e of q) { extra.push(e); played.push({ t: e.t, at: tick, item: e.item, cost: e.cost }); } return r; }

  // ---- events ----
  /** True if we have already shown this event of our own. */
  function known(e) { const lim = NEAR[e.t]; if (!lim || e.id !== meId) return false; const at = e.seq === undefined ? tick : e.seq, i = played.findIndex((p) => p.t === e.t && Math.abs(p.at - at) <= lim && p.item === e.item && p.cost === e.cost); if (i < 0) return false; played.splice(i, 1); return true; }
  function takeEvents() {
    const out = []; if (!latest || !evList.length) return out; const rest = [];
    for (const x of evList) {
      const e = x.e; if (x.tick > latest.tick && x.tick > (applied || 0)) { rest.push(x); continue; } if (known(e)) continue; if (e.t === 'death') view.died(e.id, x.tick);
      // sounds and shots of the others belong to the moment the picture shows; what concerns us directly comes at once
      const mine = e.id === meId || e.by === meId || !(e.id || e.gid) || ['hurt', 'death', 'chat', 'buy'].includes(e.t) || (e.impacts && e.impacts.some((i) => i.player === meId)); if (!mine && view.tick < x.tick - 0.5 && latest.tick - x.tick < 32) rest.push(x); else out.push(e);
    }
    evList = rest; return out;
  }

  // ---- the frame ----
  function run(el, sample, now) {
    if (closed) { const o = extra; extra = []; return o; } if (!sim || !latest) return [];
    const quiet = now - heard; if (!link || quiet > 3000) { line(now, quiet); view.advance(now, el / 1000); const o = extra; extra = []; return o; } if (quiet < 1000) set('playing');
    if (applied !== latest.tick) { steer(); reconcile(); } const out = extra; extra = [];
    for (let k = 0; k < 3; k++) { eye.err[k] *= Math.exp(-el / 70); if (Math.abs(eye.err[k]) < 0.002) eye.err[k] = 0; }
    if (quiet < 1000) { acc += el / 1000 * rate; if (hold > 0) { const h = Math.min(hold, acc); hold -= h; acc -= h; } }
    const n = Math.min(16, Math.floor(acc / TICK + 1e-9)); acc = Math.max(0, acc - n * TICK); let made = 0;
    for (let i = 0; i < n; i++) {
      const me = sim.players.get(meId); setWindow(now - acc * 1000 - (n - 1 - i) * MS, i === n - 1); eye.mark(); const c = sample(view.tick), cmd = tidyCmd({ ...c, slot: slotOf(me, c), viewTick: view.tick }, ++tick);
      sim.events = []; predict(me, cmd); cmds.push(cmd); made++; for (const e of sim.events) { if (NEAR[e.t]) { played.push({ t: e.t, at: tick }); if (played.length > 80) played.shift(); } out.push(e); } if (cmds.length > 160) cmds.shift();
    }
    if (made || now - lastSend > 45) { lastSend = now; link.send(FAST, writeCmds({ snap: latest.tick, ev: evSeen, time: now >>> 0 }, cmds.slice(-Math.min(30, Math.max(LIMIT.resend, made + 6))))); } // a long frame makes many commands at once: all of them must go out
    view.advance(now, el / 1000); sim.grenades = view.grenades; out.push(...takeEvents()); S.alpha = acc / TICK; return out;
  }
  // Keeps our commands arriving a little before the host needs them: runs up to 3 % faster or slower, and jumps only when far off.
  function steer() {
    const { margin, newest } = latest; stats.margin = margin; if (newest < jumped) return; const e = AHEAD - margin; rate = 1 + Math.max(-0.015, Math.min(0.03, e * 0.008));
    if (e > 4) { tick += Math.ceil(e); sim.tick = tick; cmds = []; jumped = tick + 40; } // what is in flight comes too late anyway
    else if (e < -8) { hold = (-e - 1) * TICK; jumped = newest + 40; }
  }
  let jumped = 0;
  // The line is dead: try again and again until the grace time is over.
  function line(now, quiet) {
    if (link && quiet > 3000) { const l = link; link = null; l.onclose = l.onmessage = null; l.close(); droppedAt = now - quiet; } const left = LIMIT.grace + 2000 - (now - Math.max(droppedAt, heard)); if (left <= 0) { lost('lost'); return; } set('reconnecting', Math.ceil(left / 1000));
    if (busy || now < retry) return; busy = true; connect().then(() => { busy = false; jumped = 0; played = []; buys = []; eye.err.fill(0); set('playing'); }, (e) => { busy = false; retry = pump.now() + 1000; if (['kicked', 'version', 'full'].includes(e.code)) lost(e.code === 'full' ? 'lost' : e.code); });
  }

  const pump = createPump(S, run, opt); try { await connect(); } catch (e) { closed = true; pump.stop(); throw e; }
  status.state = 'playing'; if (typeof addEventListener === 'function') addEventListener('pagehide', S.close); return S;
}
