// What stands between this machine and the other one. Without a relay (TURN) a direct line needs both networks to let packets in; when it
// fails, this tells whose network is the likelier cause, so that the right person changes it.

/** Reads ICE candidate lines. kind: 'open' (a direct line can work), 'strict' (every target gets another port: works only with an open partner), 'shut' (no answer over UDP from outside at all). */
export function natOf(lines) {
  const seen = new Map(); let out = 0;
  for (const l of lines) {
    const f = String(l || '').replace(/^a=/, '').split(' '), at = f.indexOf('typ'); if (at < 0 || f[at + 1] !== 'srflx' || String(f[2]).toLowerCase() !== 'udp') continue; out++;
    const raddr = f[f.indexOf('raddr') + 1] || '', rport = f[f.indexOf('rport') + 1] || '', key = `${f[4]}|${raddr}|${rport}`; if (!seen.has(key)) seen.set(key, new Set()); seen.get(key).add(f[5]);
  }
  if (!out) return 'shut'; return [...seen.values()].some((p) => p.size > 1) ? 'strict' : 'open'; // the same socket seen under two ports: symmetric address translation
}
/** Asks the STUN servers how this network looks from outside. Never fails; '' if unknown. */
export async function probe(iceServers, ms = 3000) {
  if (typeof RTCPeerConnection === 'undefined') return ''; let pc = null;
  try {
    pc = new RTCPeerConnection({ iceServers }); const lines = []; pc.createDataChannel('probe');
    const done = new Promise((f) => { pc.onicecandidate = (e) => { if (e.candidate && e.candidate.candidate) lines.push(e.candidate.candidate); else if (!e.candidate) f(); }; setTimeout(f, ms); });
    await pc.setLocalDescription(await pc.createOffer()); await done; return natOf(lines);
  } catch { return ''; } finally { if (pc) pc.close(); }
}
