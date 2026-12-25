// Runs a host and a guest in one process on a simulated line and a hand-moved clock. Owner: movement+net.
import { createHostSession } from '../src/net/host.js'; import { createGuestSession } from '../src/net/guest.js'; import { createMemoryNet } from '../src/net/transport.memory.js';
import { createRng } from '../src/sim/rng.js'; import { MAPS, DEFAULT_MAP } from '../src/maps/index.js';
export const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
/** o: { rtt, jitter, loss, dup, reorder, burst, rate (see transport.memory.js), seed, hostFps, guestFps, skew: guest clock speed, profile }. World.run(seconds, hostInput, guestInput, each) */
export async function duel(o = {}) {
  const rng = createRng(o.seed || 1), net = createMemoryNet({ delay: (o.rtt || 0) / 2, jitter: o.jitter || 0, loss: o.loss || 0, dup: o.dup || 0, reorder: o.reorder || 0, burst: o.burst || 0, rate: o.rate || 0, random: () => rng.next() }); let t = 0;
  const map = o.map || MAPS[DEFAULT_MAP], base = { map, maps: { [map.id]: map }, transport: net, ticker: null, profile: o.profile || 'casual', seed: 7 }, skew = o.skew || 1;
  const host = await createHostSession({ ...base, name: 'Host', now: () => t, ...o.host }), W = { o, host, guest: null, net, get t() { return t; }, hostEvents: [], guestEvents: [], log: null };
  const idle = () => ({ buttons: 0, yaw: 0, pitch: 0, slot: 0, fireFrac: -1 }); let ha = 0, ga = 0;
  const frame = async (hi, gi) => { t += 1; net.run(t); if (t - ha >= 1000 / (o.hostFps || 60)) { ha = t; W.hostEvents.push(...host.advance(0, hi || idle)); } if (W.guest && t - ga >= 1000 / (o.guestFps || 60)) { ga = t; W.guestEvents.push(...W.guest.advance(0, gi || idle)); } };
  W.run = async (s, hi, gi, each) => { for (let i = 0; i < s * 1000; i++) { await frame(hi, gi); if (each) each(t); if (t % 16 === 0) await settle(); } };
  W.join = async (x = {}) => { let g = null, err = null; const p = createGuestSession({ ...base, name: 'Guest', code: host.code, now: () => t * skew, ...o.guest, ...x }).then((s) => { g = s; }, (e) => { err = e; }); for (let i = 0; i < 6000 && !g && !err; i++) { await settle(); await frame(); } await p; if (err) throw err; if (!x.keep) W.guest = g; return g; };
  return W;
}
/** Open flat ground with one wall; both teams spawn in sight of each other. */
export const field = (extra = []) => ({ id: 'field', name: { zh: '空地', en: 'Field' }, brushes: [{ type: 'box', min: [-3000, -32, -3000], max: [3000, 0, 3000], mat: 'concrete' }, ...extra], props: [], spawns: [[{ pos: [0, 0, 400], yaw: 0 }], [{ pos: [0, 0, -400], yaw: Math.PI }]], bounds: { min: [-3000, -32, -3000], max: [3000, 500, 3000] }, nav: { nodes: [[0, 0, 0]], links: [] }, callouts: [], cover: [], lights: [], sun: { dir: [0, 1, 0] }, sky: 'day' });
/** Skips the warmup and freeze time. */
export async function toLive(W) { for (let i = 0; i < 200 && W.host.sim.rules.state.phase !== 'live'; i++) { if (W.host.sim.rules.state.phase === 'freeze') W.host.sim.rules.state.until = Math.min(W.host.sim.rules.state.until, W.host.sim.time + 0.5); await W.run(0.1); } }
