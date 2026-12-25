// A simulated line for tests on a clock that the test moves by hand: delay, jitter, loss (scattered or in bursts), duplicates, packets that
// overtake each other, a narrow line that fills up, and lines that go dead for one player or for all.
import { FAST } from './transport.js';
import { NetError } from './errors.js';

/**
 * delay and jitter are one-way milliseconds; loss, dup and reorder are 0..1 (reorder: share of packets that take 30..110 ms longer).
 * burst: average length of a gap in packets (loss then comes in runs of that length). rate: bytes per second in each direction, 0 = no limit.
 * net.down cuts everything, link.down one player's line (either end of it). Call net.run(now) to deliver what is due.
 */
export function createMemoryNet({ delay = 0, jitter = 0, loss = 0, dup = 0, reorder = 0, burst = 0, rate = 0, random = Math.random } = {}) {
  const rooms = new Map(), queue = []; let order = 0;
  const N = {
    now: 0, delay, jitter, loss, dup, reorder, burst, rate, down: false, refuse: '', bytes: [0, 0], packets: [0, 0],
    run(now) { N.now = now; for (;;) { let k = -1; for (let i = 0; i < queue.length; i++) if (queue[i].at <= now && (k < 0 || queue[i].at < queue[k].at || (queue[i].at === queue[k].at && queue[i].n < queue[k].n))) k = i; if (k < 0) return; queue.splice(k, 1)[0].go(); } },
    host(code) { if (rooms.has(code)) return Promise.reject(Object.assign(new Error('taken'), { code: 'taken' })); const D = { onlink: null, close() { rooms.delete(code); } }; rooms.set(code, D); return Promise.resolve(D); },
    join(code) { const D = rooms.get(code); if (!D || N.down || N.refuse) return Promise.reject(new NetError(N.refuse || (D ? 'timeout' : 'no-room'))); const [a, b] = pair(); D.onlink(a); return Promise.resolve(b); },
    links: [],
  };
  function pair() {
    const own = { down: false }; // shared by both ends
    const mk = (side) => {
      let gap = false; const lost = () => { if (!N.burst) return random() < N.loss; if (gap) gap = random() >= 1 / N.burst; else gap = random() < N.loss / (N.burst * (1 - N.loss)); return gap; };
      const L = { onmessage: null, onclose: null, open: true, after: 0, busy: 0, line: own, congested: () => N.rate > 0 && (L.busy - N.now) * N.rate / 1000 > 48000, get dead() { return N.down || own.down; }, send(ch, b) {
        if (!L.open || (L.dead && ch === FAST)) return; const data = b.slice(); N.bytes[side] += data.length; N.packets[side]++;
        let wait = N.delay + random() * N.jitter; if (N.rate) { L.busy = Math.max(N.now, L.busy) + (data.length + 60) * 1000 / N.rate; wait += L.busy - N.now; }
        if (ch === FAST) { if (lost()) return; if (random() < N.reorder) wait += 30 + random() * 80; if (random() < N.dup) queue.push({ at: N.now + wait + random() * 20, n: order++, go: () => give(ch, data) }); } else { while (random() < N.loss || (L.dead && wait < 500)) wait += 200 + 2 * N.delay; }
        let at = N.now + wait; if (ch !== FAST) at = L.after = Math.max(L.after, at); queue.push({ at, n: order++, go: () => give(ch, data) });
      }, close() { if (!L.open) return; const at = Math.max(L.after, N.now + N.delay); L.open = false; queue.push({ at, n: order++, go: () => L.other.cut() }); }, cut() { if (!L.open) return; L.open = false; if (L.onclose) L.onclose(); } };
      const give = (ch, data) => { const o = L.other; if (o.open && !(L.dead && ch !== FAST) && o.onmessage) o.onmessage(ch, data); }; return L;
    };
    const a = mk(0), b = mk(1); a.other = b; b.other = a; N.links.push(a, b); return [a, b];
  }
  return N;
}
