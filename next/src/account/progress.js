// Rank, statistics and tutorial marks of this game: one key, profiles.data.next, next to (never instead of) what the
// first game keeps there. The row is read right before every write, only `next` is changed, and the write is refused by
// the database if the row changed in between. A copy stays in this browser for offline play.
// The client writes these numbers itself, so they are fine for looks but cannot be trusted for a public ladder.

export const PLACEMENT = 5;
const MAX_BYTES = 7600, HISTORY = 20, MIRROR = 'faceoff.next.progress.';
const PAY = { win: 40, draw: 25, loss: 15 }; // shells per finished match, as the first game pays (fo_earn 'match')
const EARN_AGE = 15 * 60000;

export const blank = () => ({ v: 1, rating: { r: 1000, rd: 350, n: 0 }, games: 0, wins: 0, kills: 0, deaths: 0, hs: 0, dmg: 0, byWeapon: {}, history: [], tut: {}, at: 0 });

const plain = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const num = (v, lo = 0, hi = 1e9) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : lo);
const bytes = (o) => new TextEncoder().encode(JSON.stringify(o)).length;
const copy = (o) => JSON.parse(JSON.stringify(o));

// whatever was stored, a well-formed document comes out (or null when there is nothing)
export function sanitize(x) {
  if (!plain(x)) return null;
  const d = blank(), r = plain(x.rating) ? x.rating : {};
  d.rating = { r: typeof r.r === 'number' ? num(r.r, 100, 4000) : 1000, rd: typeof r.rd === 'number' ? num(r.rd, 40, 350) : 350, n: num(r.n) };
  for (const k of ['games', 'wins', 'kills', 'deaths', 'hs', 'dmg', 'at']) d[k] = num(x[k], 0, k === 'at' ? 1e11 : 1e9);
  if (plain(x.byWeapon)) for (const [id, w] of Object.entries(x.byWeapon).slice(0, 40)) if (/^[a-z0-9_]{1,16}$/.test(id) && plain(w)) d.byWeapon[id] = { k: num(w.k), hs: num(w.hs), d: num(w.d) };
  if (Array.isArray(x.history)) d.history = x.history.filter((h) => plain(h) && bytes(h) < 300).slice(-HISTORY);
  if (plain(x.tut)) for (const [k, v] of Object.entries(x.tut).slice(0, 24)) if (k.length <= 24 && (typeof v === 'number' || typeof v === 'boolean')) d.tut[k] = v;
  if (plain(x.settings) && bytes(x.settings) <= 3000) d.settings = copy(x.settings);
  return d;
}

// Two copies of one player: the one with more games wins (then the newer one). Finished tutorials are kept from both.
export function merge(a, b) {
  if (!a) return b; if (!b) return a;
  const first = a.games !== b.games ? (a.games > b.games ? a : b) : a.at >= b.at ? a : b, other = first === a ? b : a;
  const out = copy(first);
  out.tut = { ...other.tut, ...first.tut };
  if (!out.settings && other.settings) out.settings = copy(other.settings);
  return out;
}

function fit(d) {
  if (bytes(d) > MAX_BYTES) delete d.settings;
  while (bytes(d) > MAX_BYTES && d.history.length) d.history.shift();
  return d;
}

// Glicko-1, one game at a time. score: 1 won, 0.5 drawn, 0 lost.
export function rate(me, opp, score) {
  const q = Math.LN10 / 400, g = 1 / Math.sqrt(1 + (3 * q * q * opp.rd * opp.rd) / (Math.PI * Math.PI));
  const E = 1 / (1 + 10 ** ((-g * (me.r - opp.r)) / 400)), d2 = 1 / (q * q * g * g * E * (1 - E));
  const v = 1 / (1 / (me.rd * me.rd) + 1 / d2);
  return { r: Math.round(Math.min(4000, Math.max(100, me.r + q * v * g * (score - E)))), rd: Math.round(Math.max(60, Math.sqrt(v))), n: me.n + 1 };
}

// equal regardless of key order (the database does not keep it)
const canon = (o) => (Array.isArray(o) ? o.map(canon) : plain(o) ? Object.fromEntries(Object.keys(o).sort().map((k) => [k, canon(o[k])])) : o);
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));

export function createProgress(account, env = {}) {
  const store = env.storage || account.storage, now = env.now || (() => Date.now());
  const win = env.window !== undefined ? env.window : globalThis.window;
  const signed = () => !!(account.signedIn && account.signedIn());
  const listeners = [];
  let owner = '', doc = blank(), dirty = false, earns = [], rev = 0;
  let cache = null, readOnly = false, chain = Promise.resolve(), timer = null, backoff = 5000;
  let wallet = { available: true, shells: null, earned: null, dayLeft: null, at: 0 }, walletBusy = null, earning = null;
  let match = null;

  const emit = (e) => { for (const f of listeners.slice()) { try { f(e); } catch (err) { console.warn('[progress]', err); } } };

  // ---- this browser's copy, one per account (and one for guests) ----
  function load(uid) {
    let m = null; try { m = JSON.parse(store.getItem(MIRROR + (uid || 'guest')) || 'null'); } catch { m = null; }
    owner = uid; doc = (m && sanitize(m.doc)) || blank(); dirty = !!(m && m.dirty);
    earns = m && Array.isArray(m.earns) ? m.earns.filter((j) => j && typeof j.n === 'number' && typeof j.at === 'number').slice(-12) : [];
    cache = null; readOnly = false; rev++;
    wallet = { available: true, shells: null, earned: null, dayLeft: null, at: 0 };
  }
  function save() { try { store.setItem(MIRROR + (owner || 'guest'), JSON.stringify({ doc, dirty, earns })); } catch { /* storage full */ } }
  function follow() { // the signed-in account may have changed
    const uid = signed() ? account.uid() : '';
    if (uid !== owner) load(uid);
  }
  function changed() { doc.at = Math.floor(now() / 1000); fit(doc); dirty = true; rev++; save(); emit({ type: 'change' }); }

  // ---- the account's copy ----
  function schedule(ms) {
    if (timer || !signed()) return;
    timer = setTimeout(() => { timer = null; sync(); }, ms);
    if (timer && timer.unref) timer.unref();
  }
  async function syncOnce() {
    follow();
    const uid = owner; if (!uid) return false;
    for (let attempt = 0; attempt < 3; attempt++) {
      const got = await account.readRow();
      if (owner !== uid || !signed() || account.uid() !== uid) return false;
      if (!got.ok) return false;
      const row = got.row, data = row.data == null ? {} : row.data;
      if (!plain(data)) { readOnly = true; return false; } // something unexpected is stored there: leave it alone
      const newer = plain(data.next) && typeof data.next.v === 'number' && data.next.v > 1;
      const server = sanitize(data.next);
      if (newer) { readOnly = true; doc = server; dirty = false; save(); emit({ type: 'change' }); return true; } // written by a newer version
      readOnly = false;
      const merged = merge(doc, server);
      if (!same(merged, doc)) { doc = merged; rev++; emit({ type: 'change' }); }
      if (server && same(server, doc) || !server && same(doc, blank())) { cache = { uid, data, stamp: row.updated_at }; dirty = false; save(); return true; }
      const at = rev, next = copy(doc), out = { ...data, next };
      const w = await account.writeData(uid, out, row.updated_at);
      if (owner !== uid) return false;
      if (w.ok) { cache = { uid, data: out, stamp: w.updated_at }; dirty = rev !== at; save(); if (dirty) continue; return true; }
      if (!w.conflict) return false;
    }
    return false;
  }
  function sync() {
    chain = chain.then(syncOnce).then((ok) => {
      if (ok) backoff = 5000;
      else if (dirty && !readOnly) { schedule(backoff); backoff = Math.min(backoff * 2, 300000); }
      emit({ type: 'sync', ok });
      return ok;
    }, (e) => { console.warn('[progress]', e); return false; });
    return chain;
  }

  // ---- shells ----
  function takeWallet(w) {
    if (plain(w)) wallet = { available: true, shells: num(w.shells), earned: num(w.earned), dayLeft: typeof w.day_left === 'number' ? w.day_left : null, at: now() };
    emit({ type: 'wallet', wallet: { ...wallet } });
  }
  function refreshWallet() {
    follow();
    if (!signed()) return Promise.resolve(null);
    if (walletBusy) return walletBusy;
    const uid = owner;
    walletBusy = account.rpc('fo_wallet', { p_carry: null }).then((r) => {
      if (owner !== uid) return null;
      if (r.missing) wallet.available = false; else if (r.ok && r.body && r.body.ok) takeWallet(r.body.wallet);
      wallet.at = now();
      return wallet.shells == null ? null : { ...wallet };
    }).finally(() => { walletBusy = null; });
    return walletBusy;
  }
  function flushEarns() {
    if (earning) return earning;
    earning = (async () => {
      follow();
      while (owner && earns.length) {
        const uid = owner, job = earns[0];
        if (now() - job.at > EARN_AGE) { earns.shift(); save(); continue; }
        if (wallet.shells == null) { await refreshWallet(); if (owner !== uid || !wallet.available || wallet.shells == null) break; } // makes the wallet if the account has none
        const r = await account.rpc('fo_earn', { p_kind: 'match', p_amount: job.n, p_ref: null });
        if (owner !== uid) break;
        if (r.net || r.auth || !r.ok || !r.body) { if (r.missing) { wallet.available = false; earns = []; save(); } break; } // stays queued
        earns.shift(); save();
        if (r.body.wallet) takeWallet(r.body.wallet);
        if (r.body.ok) emit({ type: 'earn', awarded: r.body.awarded | 0 }); else emit({ type: 'earn', awarded: 0, error: r.body.error });
      }
      if (owner && earns.length) schedule(backoff);
    })().finally(() => { earning = null; });
    return earning;
  }

  // ---- matches ----
  const freshMatch = (sim) => ({ sim, done: false, kills: 0, deaths: 0, hs: 0, dmg: 0, byWeapon: {} });
  function tally(ctx) { if (!match || (ctx && ctx.sim && match.sim !== ctx.sim)) match = freshMatch(ctx && ctx.sim); return match; }
  const weaponRow = (m, id) => (m.byWeapon[id] ||= { k: 0, hs: 0, d: 0 });
  // call with every sim event; only needed for the per-weapon numbers
  function onEvent(ev, ctx) {
    if (!ev || !ctx) return;
    if (ev.t === 'phase' && ev.phase === 'freeze' && ev.round === 1) { match = freshMatch(ctx.sim); return; }
    const meId = ctx.meId ?? (ctx.me && ctx.me.id);
    if (ev.t === 'hurt' && ev.by === meId && ev.id !== meId) { const m = tally(ctx); weaponRow(m, ev.weapon).d += ev.dmg || 0; m.dmg += ev.dmg || 0; }
    else if (ev.t === 'death') {
      if (ev.id === meId) tally(ctx).deaths++;
      else if (ev.by === meId) { const m = tally(ctx), w = weaponRow(m, ev.weapon); m.kills++; w.k++; if (ev.head) { m.hs++; w.hs++; } }
    }
  }
  function onMatchEnd(ctx, ev) {
    follow();
    const me = ctx && ctx.me; if (!me || !ev) return null;
    const m = tally(ctx), s = ctx.session || {};
    if (m.done) return null;
    m.done = true;
    const invalid = !!(ev.invalid || ctx.invalid || s.invalid || s.tainted || (ctx.sim && ctx.sim.invalid));
    const query = (globalThis.location && globalThis.location.search) || '';
    if (invalid || ctx.spectating || /[?&]auto\b/.test(query)) return { counted: false };
    const draw = ev.winner == null || ev.winner < 0, won = !draw && ev.winner === me.team;
    const others = ctx.sim ? [...ctx.sim.players.values()].filter((p) => p.team !== me.team) : [];
    const bot = s.mode === 'bots' || (others.length > 0 && others.every((p) => p.bot));
    const st = me.stats || {}, k = Math.max(num(st.kills), m.kills), d = Math.max(num(st.deaths), m.deaths), hs = Math.max(num(st.headshots), m.hs), dmg = Math.max(num(st.damage), num(m.dmg));
    doc.games++; if (won) doc.wins++;
    doc.kills += k; doc.deaths += d; doc.hs += hs; doc.dmg += dmg;
    for (const [id, w] of Object.entries(m.byWeapon)) {
      if (!/^[a-z0-9_]{1,16}$/.test(id)) continue;
      const to = (doc.byWeapon[id] ||= { k: 0, hs: 0, d: 0 }); to.k += w.k; to.hs += w.hs; to.d += Math.round(w.d);
    }
    let dr = 0;
    if (!bot) {
      const o = ctx.opponent || s.opponent || {}, opp = { r: typeof o.r === 'number' ? num(o.r, 100, 4000) : 1000, rd: typeof o.rd === 'number' ? num(o.rd, 40, 350) : 200 };
      const before = doc.rating.r; doc.rating = rate(doc.rating, opp, draw ? 0.5 : won ? 1 : 0); dr = doc.rating.r - before;
    }
    const score = ev.score || [0, 0];
    doc.history.push({ t: Math.floor(now() / 1000), w: draw ? -1 : won ? 1 : 0, s: [num(score[me.team]), num(score[1 - me.team])], k, d, hs, dmg, bot: bot ? 1 : 0, dr, map: String((ctx.sim && ctx.sim.map && ctx.sim.map.id) || '').slice(0, 16) });
    doc.history = doc.history.slice(-HISTORY);
    changed();
    if (signed()) {
      earns.push({ n: draw ? PAY.draw : won ? PAY.win : PAY.loss, at: now() }); if (earns.length > 12) earns.shift(); save();
      sync(); flushEarns();
    }
    return { counted: true, won, draw, bot, ratingDelta: dr, placementLeft: Math.max(0, PLACEMENT - doc.rating.n) };
  }

  // ---- page hide: one request, built from what was last read, refused by the database if the row moved on ----
  function hide() {
    save();
    if (!dirty || readOnly || !cache || cache.uid !== owner || !signed()) return Promise.resolve(false);
    const at = rev, out = { ...cache.data, next: copy(doc) };
    if (bytes(out) > 60000) return Promise.resolve(false); // too large for a request that outlives the page
    const uid = owner;
    return account.writeData(uid, out, cache.stamp, true).then((w) => {
      if (w.ok && owner === uid) { cache = { uid, data: out, stamp: w.updated_at }; if (rev === at) { dirty = false; save(); } }
      return !!w.ok;
    });
  }

  if (account.on) account.on((st, e) => {
    if (e.type === 'signin') {
      const guest = e.isNew ? (() => { load(''); return copy(doc); })() : null;
      follow();
      if (guest && (guest.games || Object.keys(guest.tut).length) && !doc.games) { // a new account starts with what was played here
        doc = guest; changed();
        try { store.removeItem(MIRROR + 'guest'); } catch { /* ignore */ }
      }
      sync().then(() => { refreshWallet(); flushEarns(); });
    } else if (e.type === 'signout') { follow(); emit({ type: 'change' }); }
  });
  if (account.beforeSignOut) account.beforeSignOut(async () => { if (dirty) await sync(); });
  if (win && win.addEventListener) {
    win.addEventListener('pagehide', () => { hide(); });
    win.addEventListener('online', () => { backoff = 5000; sync(); flushEarns(); });
    const doc_ = env.document !== undefined ? env.document : globalThis.document;
    if (doc_ && doc_.addEventListener) doc_.addEventListener('visibilitychange', () => { if (doc_.visibilityState === 'hidden') hide(); });
  }

  load(signed() ? account.uid() : '');
  const ready = signed() && env.autoload !== false ? Promise.resolve().then(sync).then(() => { flushEarns(); }) : Promise.resolve();

  return {
    ready,
    get() {
      follow();
      const d = copy(doc);
      d.provisional = d.rating.n < PLACEMENT; d.placementLeft = Math.max(0, PLACEMENT - d.rating.n);
      d.winRate = d.games ? d.wins / d.games : 0; d.kd = d.deaths ? d.kills / d.deaths : d.kills; d.hsRate = d.kills ? d.hs / d.kills : 0;
      d.synced = signed() && !dirty;
      return d;
    },
    onEvent, onMatchEnd,
    // shells: read only here; the server changes them. null fields = not known yet
    wallet() { follow(); if (signed() && !walletBusy && now() - wallet.at > 30000) refreshWallet(); return { ...wallet }; },
    refreshWallet,
    setTut(key, value = 1) { follow(); if (doc.tut[key] === value) return; doc.tut[String(key).slice(0, 24)] = value; changed(); if (signed()) schedule(1000); },
    saveSettings(obj) { follow(); if (!plain(obj) || bytes(obj) > 3000 || same(doc.settings, obj)) return false; doc.settings = copy(obj); changed(); if (signed()) schedule(3000); return true; },
    // what to tell the other side of an online match, for its rating maths
    publicProfile() { follow(); return { r: doc.rating.r, rd: doc.rating.rd, games: doc.games }; },
    sync, flush: () => Promise.all([sync(), flushEarns()]), hide,
    on(fn) { listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; },
  };
}
