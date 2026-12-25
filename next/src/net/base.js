// What all three kinds of session share: listeners, wall clock, eye position between ticks, work while the tab is in the background.
import { TICK, eyeHeight } from '../shared.js';
import { createTicker, tickWindow } from './clock.js';

export const GAP = 250; // ms: a frame that took longer is a hang
const IDLE = { buttons: 0, slot: 0, fireFrac: -1 }, KEEP = new Set(['phase', 'roundend', 'matchend', 'sideswap', 'chat', 'net', 'death', 'seat', 'zone']);
export function createEmitter() {
  const L = new Map();
  return { on(name, fn) { if (!L.has(name)) L.set(name, new Set()); L.get(name).add(fn); return () => L.get(name).delete(fn); }, emit(name, x) { for (const f of [...(L.get(name) || [])]) { try { f(x); } catch (e) { console.error(e); } } } };
}
/** Which weapon slot the command asks for. The input knows keys, not weapons: `last` = previous weapon, `cycle` = next or previous one. */
export function slotOf(p, c) {
  if (c.last) return p.lastSlot || 0; if (!c.cycle) return c.slot || 0; const has = (s) => (Array.isArray(p.weapons[s]) ? p.weapons[s].length > 0 : !!p.weapons[s]); let s = p.slot;
  for (let i = 0; i < 4; i++) { s = ((s - 1 + (c.cycle > 0 ? 1 : 3)) % 4) + 1; if (has(s)) return s; } return 0;
}
/** Eye of the local player, smooth between ticks, over stairs (move.stepOffset) and after corrections (err). */
export function createEye(get) {
  let prev = null; const E = {
    err: [0, 0, 0], raw() { const p = get(); return p ? [p.pos[0], p.pos[1] + eyeHeight(p) + ((p.move && p.move.stepOffset) || 0), p.pos[2]] : [0, 0, 0]; },
    mark() { prev = E.raw(); }, // call right before a tick
    at(alpha) { const b = E.raw(), a = prev && Math.abs(prev[0] - b[0]) + Math.abs(prev[1] - b[1]) + Math.abs(prev[2] - b[2]) < 64 ? prev : b; return [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * alpha + E.err[i]); },
  };
  return E;
}
export function setWindow(end, last) { tickWindow.end = end; tickWindow.start = end - TICK * 1000; tickWindow.last = last; }

/**
 * Drives an online session. `run(elapsed ms, sample, now, lost ms)` does the work and returns events; `lost` is the part of a long hang that is not made up for. The app calls advance() every frame; when frames stop
 * (hidden tab) a worker timer takes over with an idle player, and the important events of that time are handed out with the next frame.
 */
export function createPump(S, run, env) {
  const now = env.now || (() => performance.now()); let last = now(), called = last, back = []; const idle = () => { const p = S.predicted; return { ...IDLE, yaw: p ? p.yaw : 0, pitch: p ? p.pitch : 0 }; };
  const pass = (sample) => { const t = now(), el = Math.max(0, t - last); last = t; return run(Math.min(el, GAP), sample, t, el - Math.min(el, GAP)); };
  const ticker = env.ticker === null ? null : (env.ticker || createTicker)(() => { if (now() - called > 250) { for (const e of pass(idle)) if (KEEP.has(e.t)) back.push(e); if (back.length > 40) back = back.slice(-40); } }, 12);
  return { now, advance(dt, sample) { called = now(); const out = back.length ? back.concat(pass(sample || idle)) : pass(sample || idle); back = []; return out; }, stop() { if (ticker) ticker.stop(); } };
}
/** Asks the account module for a proof of identity; never fails, never waits long. */
export async function askTicket(account, nonce) { try { if (!account || !account.ticket) return null; const r = await Promise.race([account.ticket(nonce || undefined), new Promise((f) => setTimeout(f, 6000, null))]); return (r && r.ok && r.ticket) || null; } catch { return null; } }
export function newNonce() { const b = new Uint8Array(18); globalThis.crypto.getRandomValues(b); return Array.from(b, (x) => 'abcdefghijklmnopqrstuvwxyz0123456789'[x % 36]).join(''); }
/** The other side's proof, checked with the account server if there is one. ident = { local, remote: { ticket, nonce, ok, name, msg } }. */
export async function checkRemote(account, ident, ticket, nonce, done) {
  ident.remote = { ticket, nonce, ok: null, name: '' }; try { if (ticket && account && account.checkTicket) { const r = await account.checkTicket(ticket, nonce); Object.assign(ident.remote, { ok: !!r.ok, name: r.name || '', dev: !!r.dev, msg: r.msg }); } else ident.remote.ok = false; } catch { ident.remote.ok = false; } done();
}

/** Everybody's place, for lobby, scoreboard and radar: always two full teams, an empty seat has id 0. net: id -> [ping, 1 = line lost]. */
export function seatsOf(sim, meId, hostId, net) {
  const out = []; if (!sim) return out; const all = [...sim.players.values()];
  for (const team of [0, 1]) for (let seat = 0; seat < sim.rules.config.teamSize; seat++) {
    const p = all.find((q) => q.team === team && q.seat === seat), n = (p && net[p.id]) || [0, 0];
    out.push(p ? { team, seat, id: p.id, name: p.name, bot: !!p.bot, me: p.id === meId, host: p.id === hostId, ping: n[0], state: n[1] ? 'lost' : 'ok' } : { team, seat, id: 0, name: '', bot: false, me: false, host: false, ping: 0, state: 'ok' });
  }
  return out;
}
/** Marks and sightings are for the own team only. */
export const teamOnly = (e, team) => (e.t !== 'spot' && e.t !== 'mark') || e.team === team;
