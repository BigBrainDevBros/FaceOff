// WebRTC data channels, introduced to each other by a PeerJS broker. The broker only sees the room code; the game data goes directly
// between the two browsers.
import { FAST, SURE } from './transport.js';
import { NetError } from './errors.js';
import { probe } from './nat.js';

const PREFIX = 'fonext1-'; // the older version of the game uses "faceoff-": codes of the two can never meet
const STUN = ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478', 'stun:stun.miwifi.com:3478', 'stun:stun.chat.bilibili.com:3478'];
const BROKER = { host: '0.peerjs.com', port: 443, path: '/', secure: true, key: 'peerjs' };
const REASON = { 'unavailable-id': 'taken', 'peer-unavailable': 'no-room', 'browser-incompatible': 'unsupported', network: 'broker', 'server-error': 'broker', 'socket-error': 'broker', 'socket-closed': 'broker', 'ssl-unavailable': 'broker' };
const fail = (code) => (code === 'taken' ? Object.assign(new Error('taken'), { code }) : new NetError(code));

/** opt.broker: PeerJS server options; opt.ice: additional RTCIceServer entries (for example a TURN server). */
export function createPeerTransport(opt = {}) {
  const iceServers = [{ urls: STUN }, ...(opt.ice || [])], options = { ...BROKER, ...opt.broker, debug: 0, config: { iceServers } }; let mine = null; // our own introduction to the broker, kept for the next line

  async function open(id) {
    if (typeof RTCPeerConnection === 'undefined') throw fail('unsupported'); const { Peer } = await import('peerjs'), peer = id ? new Peer(id, options) : new Peer(options);
    await new Promise((ok, no) => {
      const timer = setTimeout(() => end(no, fail('broker')), 12000), end = (f, x) => { clearTimeout(timer); peer.off('open', opened); peer.off('error', bad); if (f === no) peer.destroy(); f(x); };
      const opened = () => end(ok), bad = (e) => end(no, fail(REASON[e.type] || 'broker')); peer.on('open', opened); peer.on('error', bad);
    });
    return peer;
  }
  // PeerJS can only make channels that repeat lost data for ever, so the fast one is added to its connection by hand
  function linkOf(conn, done) {
    const fast = conn.peerConnection.createDataChannel('fast', { negotiated: true, id: 64, ordered: false, maxRetransmits: 0 }); fast.binaryType = 'arraybuffer'; let sure = false, closed = false, up = false;
    const L = {
      onmessage: null, onclose: null, congested: () => fast.bufferedAmount > 48000,
      send(ch, b) { try { if (ch === FAST) { if (fast.readyState === 'open') fast.send(b); } else if (conn.open) conn.send(b); } catch { /* closing */ } },
      close() { if (closed) return; closed = true; setTimeout(() => { try { conn.close(); } catch { /* already gone */ } }, 150); }, // lets a last message out
    };
    const ready = () => { if (!up && sure && fast.readyState === 'open') { up = true; done(L); } }, gone = () => { if (!closed) { closed = true; if (L.onclose) L.onclose(); } };
    fast.onopen = ready; fast.onclose = gone; fast.onmessage = (e) => { if (L.onmessage) L.onmessage(FAST, new Uint8Array(e.data)); };
    conn.on('open', () => { sure = true; ready(); }); conn.on('data', (d) => { if (L.onmessage) L.onmessage(SURE, new Uint8Array(d)); }); conn.on('close', gone); conn.on('error', () => {}); return L;
  }

  return {
    async host(code) {
      const peer = await open(PREFIX + code), D = { onlink: null, close() { done = true; clearTimeout(timer); peer.destroy(); } }; let done = false, timer = 0, wait = 1000;
      peer.on('connection', (conn) => linkOf(conn, (l) => { if (D.onlink) D.onlink(l); })); peer.on('error', () => {});
      peer.on('open', () => { wait = 1000; }); peer.on('disconnected', () => { if (done) return; clearTimeout(timer); timer = setTimeout(() => { if (!done && !peer.destroyed) try { peer.reconnect(); } catch { /* next time */ } }, wait); wait = Math.min(15000, wait * 2); }); // stay reachable for a reconnect
      return D;
    },
    async join(code) {
      // The broker connection is kept: a second line after a break then needs no new introduction and is up about a second sooner.
      const kept = mine && !mine.destroyed && !mine.disconnected, peer = kept ? mine : (mine = await open(null)); let found = false, conn = null;
      try {
        return await new Promise((ok, no) => {
          const timer = setTimeout(() => bad(found ? 'blocked' : 'timeout'), 15000), end = () => { clearTimeout(timer); peer.off('error', onError); }, bad = (c) => { end(); if (conn) try { conn.close(); } catch { /* never opened */ } no(fail(c)); };
          const onError = (e) => bad(e.type === 'webrtc' ? 'blocked' : REASON[e.type] || 'timeout'); peer.on('error', onError);
          conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'raw', label: 'sure' }); if (!conn) { bad('broker'); return; }
          conn.on('iceStateChanged', (s) => { if (s === 'checking') found = true; if (s === 'failed') bad('blocked'); });
          linkOf(conn, (l) => { end(); peer.on('error', () => {}); ok(l); });
        });
      } catch (e) {
        if (e.code !== 'no-room') { peer.destroy(); if (mine === peer) mine = null; } if (e.code === 'blocked' && (await probe(iceServers)) === 'shut') throw fail('blocked-here'); throw e;
      }
    },
    /** The guest is done with this room. */
    close() { if (mine) mine.destroy(); mine = null; },
  };
}
