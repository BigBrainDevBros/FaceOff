// The WebRTC transport against a made-up PeerJS: how often the broker is asked, what is reused, what the player is told when no direct line comes up. No real network. Owner: movement+net.
import test from 'node:test'; import assert from 'node:assert/strict'; import { registerHooks } from 'node:module'; import { EventEmitter } from 'node:events';
import { FAST, SURE } from '../src/net/transport.js';

registerHooks({ resolve: (s, c, next) => (s === 'peerjs' ? { url: 'fake:peerjs', shortCircuit: true } : next(s, c)), load: (u, c, next) => (u === 'fake:peerjs' ? { format: 'module', source: 'export const Peer = globalThis.FakePeer;', shortCircuit: true } : next(u, c)) });
const net = { peers: new Map(), made: 0, broker: true, direct: true, stun: true }, soon = (f) => setTimeout(f, 1), hush = (e) => { e.on('error', () => {}); return e; };
class Channel { constructor() { this.readyState = 'connecting'; this.bufferedAmount = 0; } send(b) { const o = this.other; soon(() => o.onmessage && o.onmessage({ data: b.buffer.slice(b.byteOffset, b.byteOffset + b.length) })); } }
class Conn extends EventEmitter {
  constructor(peer) { super(); this.owner = peer; this.open = false; this.peerConnection = { createDataChannel: () => (this.fast = new Channel()) }; }
  send(b) { const o = this.other; soon(() => o.emit('data', b.buffer.slice(b.byteOffset, b.byteOffset + b.length))); }
  close() { for (const c of [this, this.other]) if (c && c.open) { c.open = false; c.fast.readyState = 'closed'; soon(() => { c.emit('close'); if (c.fast.onclose) c.fast.onclose(); }); } }
}
globalThis.FakePeer = class extends EventEmitter {
  constructor(id) { super(); net.made++; this.id = typeof id === 'string' ? id : 'anon' + net.made; soon(() => { if (!net.broker) this.emit('error', { type: 'network' }); else if (net.peers.has(this.id)) this.emit('error', { type: 'unavailable-id' }); else { net.peers.set(this.id, this); this.emit('open'); } }); }
  connect(id) { const a = hush(new Conn(this)); soon(() => { const p = net.peers.get(id); if (!p) { this.emit('error', { type: 'peer-unavailable' }); return; } a.emit('iceStateChanged', 'checking'); if (!net.direct) { soon(() => a.emit('iceStateChanged', 'failed')); return; } const b = hush(new Conn(p)); a.other = b; b.other = a; p.emit('connection', b); a.fast.other = b.fast; b.fast.other = a.fast; soon(() => { for (const c of [a, b]) { c.open = true; c.emit('open'); c.fast.readyState = 'open'; c.fast.onopen(); } }); }); return a; }
  destroy() { this.destroyed = true; if (net.peers.get(this.id) === this) net.peers.delete(this.id); }
};
globalThis.RTCPeerConnection = class { createDataChannel() {} async createOffer() { return {}; } async setLocalDescription() { soon(() => { if (net.stun) this.onicecandidate({ candidate: { candidate: 'candidate:1 1 udp 1 203.0.113.5 61000 typ srflx raddr 10.0.0.2 rport 5000' } }); this.onicecandidate({ candidate: null }); }); } close() {} };
const { createPeerTransport } = await import('../src/net/transport.peer.js'), code = async (p) => { try { await p; return 'joined'; } catch (e) { return e.code; } }, rest = (ms) => new Promise((f) => setTimeout(f, ms));

test('a second line uses the same introduction, both channels work, everything is let go at the end', async () => {
  const H = createPeerTransport(), G = createPeerTransport(), door = await H.host('AAAAA'), links = []; door.onlink = (l) => links.push(l); const one = await G.join('AAAAA'), n = net.made, got = []; links[0].onmessage = (ch, d) => got.push([ch, ...d]); one.send(FAST, Uint8Array.of(1)); one.send(SURE, Uint8Array.of(2)); await rest(10); assert.deepEqual(got.sort(), [[FAST, 1], [SURE, 2]]);
  const two = await G.join('AAAAA'); assert.equal(net.made, n, 'no new introduction'); assert.equal(links.length, 2); let shut = 0; links[0].onclose = () => shut++; one.close(); await rest(200); assert.equal(shut, 1); two.send(SURE, Uint8Array.of(3)); links[1].onmessage = (ch, d) => got.push([ch, ...d]); await rest(10); assert.deepEqual(got.at(-1), [SURE, 3], 'closing the old line leaves the new one alone');
  assert.equal(await code(H.host('AAAAA')), 'taken'); G.close(); door.close(); assert.equal(net.peers.size, 0);
});

test('what the player is told', async () => {
  const H = createPeerTransport(), G = createPeerTransport(), door = await H.host('BBBBB'); assert.equal(await code(G.join('ZZZZZ')), 'no-room'); const n = net.made; assert.equal(await code(G.join('ZZZZZ')), 'no-room'); assert.equal(net.made, n); net.direct = false; assert.equal(await code(G.join('BBBBB')), 'blocked'); net.stun = false; assert.equal(await code(G.join('BBBBB')), 'blocked-here'); net.direct = net.stun = true; assert.equal(await code(G.join('BBBBB')), 'joined', 'a failure does not spoil the next try');
  net.broker = false; assert.equal(await code(createPeerTransport().join('BBBBB')), 'broker'); net.broker = true; door.close(); G.close();
});
