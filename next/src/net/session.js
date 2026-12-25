// The three ways to play. Every session has the same shape:
//   kind 'local'|'host'|'guest', sim, meId, predicted (local Player), remotes() -> Map id -> smoothly moving Player ({ hidden: true } = whereabouts unknown), alpha
//   advance(dt, sample) -> events of this frame; sample(tick) returns the input's command and is called once per tick
//   eye() -> [x, y, z] of the local eye for drawing: smooth between ticks, on stairs and after network corrections
//   buy(item) -> { ok, why }, chat(text), ping, net (statistics), code, link (invite), peer { name, ping }, ident { local, remote }
//   status { state: 'waiting'|'lobby'|'playing'|'reconnecting'|'ended', left: seconds }, on(name, fn) -> off; close()
//   on('status', status), on('peer', { state: 'joined'|'left', name, id }), on('lost', NetError), on('ident', ident), on('fair', fair)
// Up to four people ('duo', bots hold the empty places):
//   rules 'duel'|'duo', seats() -> [{ id, name, team, seat, bot, me, host, state: 'ok'|'lost', ping }], always full teams, id 0 = empty
//   lobby: sit(team) changes sides, begin() starts (host only, false for others), setLevel(n) of the bots (host only); mark(pos) shows a place to the own team
//   idents Map player id -> identity; net.quality 0 fine, 1 uneven, 2 bad (guest); fair { level: 0|1|2, notes: [{ id, what, n, hard }] }, level 2 = the match should not count
// Online sessions also raise { t: 'net', state: 'reconnecting'|'resumed'|'waiting'|'playing', left } and { t: 'seat', id, name, state: 'joined'|'lost'|'back'|'left', why }.
// lastRoom() -> the code of a match this tab was thrown out of (page loaded again) while it can still be joined, or ''. Joining it gives the old place back.
import { createHostSession as host } from './host.js';
import { createGuestSession as guest } from './guest.js';
import { createPeerTransport } from './transport.peer.js';
import { createTabTransport } from './transport.tabs.js';
export { createLocalSession } from './local.js';
export { NetError } from './errors.js';
export { readCode } from './transport.js';
export { lastRoom } from './room.js';

function pickTransport(opt) {
  if (opt.transport) return opt.transport; const L = globalThis.location, q = new URLSearchParams(L ? L.search : '');
  if (q.get('net') === 'bc' && /^(localhost|127\.0\.0\.1)$/.test(L.hostname)) return createTabTransport({ lag: +q.get('lag') || 0, loss: +q.get('loss') || 0 });
  return createPeerTransport({ broker: opt.broker, ice: opt.ice });
}
/** Opens a room and resolves as soon as the code works; the host can warm up while waiting. Rejects with a NetError { code, msg: { zh, en }, message }. */
export const createHostSession = (opt) => host({ ...opt, code: '', transport: pickTransport(opt) });
/** Joins the room opt.code; opt.maps: all known maps by id. Resolves when the first state of the match is here. */
export const createGuestSession = (opt) => guest({ ...opt, transport: pickTransport(opt) });
