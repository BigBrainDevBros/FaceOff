// A simulated line for tests: fixed delay, jitter, loss and duplicates on a clock that the test moves by hand.
import { FAST } from './transport.js';
import { NetError } from './errors.js';

/** delay and jitter are one-way milliseconds; loss and dup are 0..1. Call net.run(now) to deliver what is due. */
export function createMemoryNet({ delay = 0, jitter = 0, loss = 0, dup = 0, random = Math.random } = {}) {
  const rooms = new Map(), queue = []; let order = 0;
  const N = {
    now: 0, delay, jitter, loss, dup, down: false, bytes: [0, 0], packets: [0, 0],
    run(now) { N.now = now; for (;;) { let k = -1; for (let i = 0; i < queue.length; i++) if (queue[i].at <= now && (k < 0 || queue[i].at < queue[k].at || (queue[i].at === queue[k].at && queue[i].n < queue[k].n))) k = i; if (k < 0) return; queue.splice(k, 1)[0].go(); } },
    host(code) { if (rooms.has(code)) return Promise.reject(Object.assign(new Error('taken'), { code: 'taken' })); const D = { onlink: null, close() { rooms.delete(code); } }; rooms.set(code, D); return Promise.resolve(D); },
    join(code) { const D = rooms.get(code); if (!D || N.down) return Promise.reject(new NetError(D ? 'timeout' : 'no-room')); const [a, b] = pair(); D.onlink(a); return Promise.resolve(b); },
    links: [],
  };
  function pair() {
    const mk = (side) => {
      const L = { onmessage: null, onclose: null, open: true, after: 0, congested: () => false, send(ch, b) {
        if (!L.open || (N.down && ch === FAST)) return; const data = b.slice(); N.bytes[side] += data.length; N.packets[side]++;
        let wait = N.delay + random() * N.jitter; if (ch === FAST) { if (random() < N.loss) return; if (random() < N.dup) queue.push({ at: N.now + wait + random() * 20, n: order++, go: () => give(ch, data) }); } else { while (random() < N.loss || (N.down && wait < 500)) wait += 200 + 2 * N.delay; }
        let at = N.now + wait; if (ch !== FAST) at = L.after = Math.max(L.after, at); queue.push({ at, n: order++, go: () => give(ch, data) });
      }, close() { if (!L.open) return; const at = Math.max(L.after, N.now + N.delay); L.open = false; queue.push({ at, n: order++, go: () => L.other.cut() }); }, cut() { if (!L.open) return; L.open = false; if (L.onclose) L.onclose(); } };
      const give = (ch, data) => { const o = L.other; if (o.open && o.onmessage) o.onmessage(ch, data); }; return L;
    };
    const a = mk(0), b = mk(1); a.other = b; b.other = a; N.links.push(a, b); return [a, b];
  }
  return N;
}
