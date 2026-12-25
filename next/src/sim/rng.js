// small seeded generator (mulberry32); state is a number so it can go into a snapshot
export function createRng(seed = 1) { const r = { s: seed >>> 0, next() { r.s = (r.s + 0x6d2b79f5) >>> 0; let z = r.s; z = Math.imul(z ^ (z >>> 15), z | 1); z ^= z + Math.imul(z ^ (z >>> 7), z | 61); return ((z ^ (z >>> 14)) >>> 0) / 4294967296; } }; return r; }
