// Compact binary form of plain JSON data, and differences between two versions of it.
// Numbers keep every bit (float32 when that is exact, else float64), so prediction and server state can be compared exactly.

// Common keys and strings travel as a number. Both sides run the same build (checked when joining), so the order only has to be stable.
const DICT = ('id team name bot pos vel yaw pitch onGround duck hp armor helmet alive money weapons slot lastSlot punch stats scope lastCmdSeq move fire kills deaths assists damage headshots mvps '
  + 'mag reserve jumpHeld duckHeld tire stamina dist stepOffset cur wait held alt queue reload reloadDur filled want idx since tgt heat shots scopeT rescope air eye pin pinT after dmgBy tagMul blind face until hidden '
  + 'phase round score lossStreak winner reason liveAt played swapped mvp started bought base respawn stash rematch t weapon from dir shotIndex seq impacts n mat exit player end silenced spread predicted dur level heavy hit back '
  + 'by dmg armorDmg group kill wall head assist loud speed kind gid amount item cost sold text players rules grenades me flags tick state rest strength holes pts time r '
  + 'shot dryfire draw swing hurt death step jump land throw bounce detonate expire phase roundend matchend buy chat reloadcancel sideswap '
  + 'warmup freeze live over elim ak47 m4a4 m4a1s awp usp glock deagle mp9 knife he flash smoke concrete plaster brick tile wood metal grate dirt sand glass flesh chest stomach arm leg none world '
  + 'seat zone zoneBag marked open openAt owner contested set taken lost spot mark to net duel duo hold ping bot').split(' ').filter((k, i, a) => a.indexOf(k) === i);
const INDEX = new Map(DICT.map((k, i) => [k, i]));
export const dictionary = DICT.join(' ');

const T = { NULL: 0, FALSE: 1, TRUE: 2, F32: 3, F64: 4, STR: 5, WORD: 6, ARR: 7, OBJ: 8, POS: 9, NEG: 10, DOBJ: 20, DARR: 21 }; // 128..255: the numbers 0..127
const enc = new TextEncoder(), dec = new TextDecoder(), has = Object.prototype.hasOwnProperty;

export class Writer {
  constructor(size = 512) { this.b = new Uint8Array(size); this.v = new DataView(this.b.buffer); this.n = 0; }
  room(k) { if (this.n + k <= this.b.length) return; const b = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); b.set(this.b); this.b = b; this.v = new DataView(b.buffer); }
  u8(x) { this.room(1); this.b[this.n++] = x; }
  u32(x) { this.room(4); this.v.setUint32(this.n, x >>> 0); this.n += 4; }
  f32(x) { this.room(4); this.v.setFloat32(this.n, x); this.n += 4; }
  f64(x) { this.room(8); this.v.setFloat64(this.n, x); this.n += 8; }
  uint(x) { this.room(8); while (x > 127) { this.b[this.n++] = (x % 128) | 128; x = Math.floor(x / 128); } this.b[this.n++] = x; }
  int(x) { this.uint(x < 0 ? -x * 2 - 1 : x * 2); }
  text(s) { const a = enc.encode(s); this.uint(a.length); this.room(a.length); this.b.set(a, this.n); this.n += a.length; }
  raw(a) { this.room(a.length); this.b.set(a, this.n); this.n += a.length; }
  key(k) { const i = INDEX.get(k); if (i === undefined) { this.u8(0); this.text(k); } else this.uint(i + 1); }
  val(x) {
    if (x === null || x === undefined) this.u8(T.NULL); else if (x === true) this.u8(T.TRUE); else if (x === false) this.u8(T.FALSE);
    else if (typeof x === 'number') {
      if (Number.isInteger(x) && Math.abs(x) < 2 ** 40 && !Object.is(x, -0)) { if (x >= 0 && x < 128) this.u8(128 | x); else { this.u8(x < 0 ? T.NEG : T.POS); this.uint(Math.abs(x)); } }
      else if (Math.fround(x) === x || !Number.isFinite(x)) { this.u8(T.F32); this.f32(x); } else { this.u8(T.F64); this.f64(x); }
    } else if (typeof x === 'string') { const i = INDEX.get(x); if (i === undefined) { this.u8(T.STR); this.text(x); } else { this.u8(T.WORD); this.uint(i); } }
    else if (Array.isArray(x)) { this.u8(T.ARR); this.uint(x.length); for (const y of x) this.val(y); }
    else { const k = Object.keys(x).filter((q) => x[q] !== undefined); this.u8(T.OBJ); this.uint(k.length); for (const q of k) { this.key(q); this.val(x[q]); } }
  }
  /** What has to change to turn a into b. */
  delta(a, b) {
    if (isObj(a) && isObj(b)) {
      const set = Object.keys(b).filter((k) => b[k] !== undefined && !(has.call(a, k) && same(a[k], b[k]))), del = Object.keys(a).filter((k) => a[k] !== undefined && b[k] === undefined);
      this.u8(T.DOBJ); this.uint(set.length); for (const k of set) { this.key(k); this.delta(a[k], b[k]); } this.uint(del.length); for (const k of del) this.key(k);
    } else if (Array.isArray(a) && Array.isArray(b) && a.length === b.length && b.length) {
      const set = []; for (let i = 0; i < b.length; i++) if (!same(a[i], b[i])) set.push(i); if (set.length === b.length && typeof b[0] !== 'object') { this.val(b); return; } this.u8(T.DARR); this.uint(set.length); for (const i of set) { this.uint(i); this.delta(a[i], b[i]); }
    } else this.val(b);
  }
  done() { return this.b.slice(0, this.n); }
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export function same(a, b) {
  if (a === b) return a !== 0 || Object.is(a, b); if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return a !== a && b !== b;
  if (Array.isArray(a)) { if (!Array.isArray(b) || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (!same(a[i], b[i])) return false; return true; }
  if (Array.isArray(b)) return false; let n = 0; for (const k in a) if (a[k] !== undefined) { n++; if (!same(a[k], b[k])) return false; } for (const k in b) if (b[k] !== undefined) n--; return n === 0;
}

/** Reads untrusted bytes: throws on anything malformed, too deep or longer than the packet. */
export class Reader {
  constructor(b) { this.b = b instanceof Uint8Array ? b : new Uint8Array(b); this.v = new DataView(this.b.buffer, this.b.byteOffset, this.b.byteLength); this.n = 0; this.depth = 0; }
  need(k) { if (this.n + k > this.b.length) throw new Error('short packet'); }
  get left() { return this.b.length - this.n; }
  u8() { this.need(1); return this.b[this.n++]; }
  u32() { this.need(4); const x = this.v.getUint32(this.n); this.n += 4; return x; }
  f32() { this.need(4); const x = this.v.getFloat32(this.n); this.n += 4; return x; }
  f64() { this.need(8); const x = this.v.getFloat64(this.n); this.n += 8; return x; }
  uint() { let x = 0, m = 1; for (let i = 0; i < 8; i++) { const c = this.u8(); x += (c & 127) * m; if (c < 128) return x; m *= 128; } throw new Error('bad number'); }
  int() { const x = this.uint(); return x % 2 ? -(x + 1) / 2 : x / 2; }
  text() { const k = this.uint(); this.need(k); const s = dec.decode(this.b.subarray(this.n, this.n + k)); this.n += k; return s; }
  key() { const i = this.uint(), k = i ? DICT[i - 1] : this.text(); if (k === undefined || k === '__proto__') throw new Error('bad key'); return k; }
  count() { const k = this.uint(); if (k > this.left) throw new Error('bad length'); return k; } // every element takes a byte at least
  val(tag = this.u8()) {
    if (tag > 127) return tag - 128; if (this.depth > 24) throw new Error('too deep');
    switch (tag) {
      case T.NULL: return null; case T.TRUE: return true; case T.FALSE: return false; case T.F32: return this.f32(); case T.F64: return this.f64(); case T.POS: return this.uint(); case T.NEG: return -this.uint(); case T.STR: return this.text();
      case T.WORD: { const s = DICT[this.uint()]; if (s === undefined) throw new Error('bad word'); return s; }
      case T.ARR: { const k = this.count(), a = []; this.depth++; for (let i = 0; i < k; i++) a.push(this.val()); this.depth--; return a; }
      case T.OBJ: { const k = this.count(), o = {}; this.depth++; for (let i = 0; i < k; i++) { const q = this.key(); o[q] = this.val(); } this.depth--; return o; }
      default: throw new Error('bad tag');
    }
  }
  /** Counterpart of Writer.delta; `a` is left untouched. Unchanged parts are shared, so treat the result as read-only or copy it. */
  delta(a) {
    const tag = this.u8(); if (this.depth > 24) throw new Error('too deep');
    if (tag === T.DOBJ) { const o = { ...a }; this.depth++; for (let i = this.count(); i > 0; i--) { const k = this.key(); o[k] = this.delta(has.call(o, k) ? o[k] : undefined); } this.depth--; for (let i = this.count(); i > 0; i--) delete o[this.key()]; return o; }
    if (tag === T.DARR) { if (!Array.isArray(a)) throw new Error('bad base'); const o = a.slice(); this.depth++; for (let i = this.count(); i > 0; i--) { const k = this.uint(); if (k >= o.length) throw new Error('bad index'); o[k] = this.delta(o[k]); } this.depth--; return o; }
    return this.val(tag);
  }
}
export const pack = (x) => { const w = new Writer(); w.val(x); return w.done(); };
export const unpack = (b) => new Reader(b).val();
/** Independent copy of plain data (undefined fields are dropped, like JSON does). */
export function clone(v) { if (v === null || typeof v !== 'object') return v; if (Array.isArray(v)) return v.map(clone); const o = {}; for (const k in v) if (v[k] !== undefined) o[k] = clone(v[k]); return o; }
export function hash(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(36); }
