// Two tabs (or frames) of the same browser, through a BroadcastChannel. For development: ?net=bc on a local address, optionally &lag=100&loss=5.
import { FAST, SURE } from './transport.js';
import { NetError } from './errors.js';
const uid = () => Math.random().toString(36).slice(2, 10);

export function createTabTransport({ lag = 0, loss = 0 } = {}) {
  const line = (bus, me, to) => {
    let closed = false; const L = { onmessage: null, onclose: null, congested: () => false, send(ch, b) { if (closed || (ch === FAST && Math.random() * 100 < loss)) return; const go = () => { try { bus.postMessage({ to, from: me, ch, b: b.slice() }); } catch { /* channel closed */ } }; if (lag) setTimeout(go, lag / 2); else go(); }, close() { if (closed) return; setTimeout(() => { closed = true; try { bus.postMessage({ to, from: me, end: true }); } catch { /* gone */ } }, lag / 2 + 20); }, gone() { if (!closed) { closed = true; if (L.onclose) L.onclose(); } } }; return L;
  };
  return {
    async host(code) {
      const bus = new BroadcastChannel('fonext-' + code), links = new Map(), D = { onlink: null, close() { setTimeout(() => bus.close(), 100); } };
      bus.onmessage = ({ data: m }) => { if (m.to !== 'host') return; let l = links.get(m.from); if (m.open) { bus.postMessage({ to: m.from, open: true }); if (!l) { l = line(bus, 'host', m.from); links.set(m.from, l); if (D.onlink) D.onlink(l); } } else if (l) { if (m.end) { links.delete(m.from); l.gone(); } else if (l.onmessage) l.onmessage(m.ch === FAST ? FAST : SURE, m.b); } };
      return D;
    },
    join(code) {
      const bus = new BroadcastChannel('fonext-' + code), me = uid(), l = line(bus, me, 'host');
      return new Promise((ok, no) => {
        let up = false; const knock = () => bus.postMessage({ to: 'host', from: me, open: true }), t = setInterval(knock, 200), late = setTimeout(() => { clearInterval(t); bus.close(); no(new NetError('no-room')); }, 3000);
        bus.onmessage = ({ data: m }) => { if (m.to !== me) return; if (m.open) { if (!up) { up = true; clearInterval(t); clearTimeout(late); ok(l); } } else if (m.end) l.gone(); else if (l.onmessage) l.onmessage(m.ch, m.b); }; knock();
      });
    },
  };
}
