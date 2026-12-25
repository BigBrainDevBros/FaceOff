// The room this tab is in, so that a page that was reloaded in the middle of a match finds its place again. Kept by the tab only (sessionStorage).
const KEY = 'fonext-room', FRESH = 15000; // ms: a little more than the host keeps the place (LIMIT.away)
const box = () => { try { return globalThis.sessionStorage || null; } catch { return null; } };
const read = () => { try { const r = JSON.parse(box().getItem(KEY)); return r && Date.now() - r.at < FRESH ? r : null; } catch { return null; } };
export function remember(code, token) { try { box().setItem(KEY, JSON.stringify({ code, token, at: Date.now() })); } catch { /* private window */ } }
export function forget() { try { box().removeItem(KEY); } catch { /* the same */ } }
/** The proof that a place in this room is ours, or null. */
export const recall = (code) => { const r = read(); return r && r.code === code ? r.token : null; };
/** Code of the room this tab has just fallen out of, or ''. For a "back to the match" on the start page. */
export const lastRoom = () => { const r = read(); return r ? r.code : ''; };
