// What a session needs from the network. Any object with this shape will do: WebRTC through PeerJS (transport.peer.js), two tabs of one
// browser (transport.tabs.js), a simulated bad line for tests (transport.memory.js), or later a relay server (both channels over one WebSocket).
//
// Transport { host(code) -> Promise<Door>, join(code) -> Promise<Link> }     both reject with a NetError; host rejects with code 'taken' if the code is in use
// Door { onlink: (link) => void, close() }                                    the open room; onlink fires for every connection
// Link { send(channel, Uint8Array), onmessage: (channel, Uint8Array) => void, onclose: () => void, close(), congested() -> bool }
//
// FAST may lose, repeat or reorder packets. SURE delivers everything in order. Handlers are assigned by the session right after it gets the link.
export const FAST = 0, SURE = 1;

const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; // no 0 O 1 I L
export function newCode(random = Math.random) { let s = ''; for (let i = 0; i < 5; i++) s += ALPHABET[Math.floor(random() * ALPHABET.length)]; return s; }
/** Cleans up a typed or pasted code (also a whole invite link); '' if it cannot be one. */
export function readCode(text) {
  const s = String(text || ''), m = /[?&#]room=([A-Za-z0-9]+)/.exec(s), c = (m ? m[1] : s).toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 5 && [...c].every((x) => ALPHABET.includes(x)) ? c : '';
}
