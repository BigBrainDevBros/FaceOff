/*
 * src/meta/cloudsave.js - one save on several devices: how two copies become one.
 *
 * An account's progress lives in two places: in this browser (so the game plays on
 * without a connection) and in the account (profiles.data). account.js moves it; this
 * file decides what the result is when both sides changed. It keeps a third copy, the
 * BASE: what the two sides last agreed on. With it, "ten more kills here" and "three
 * more kills there" add up instead of one replacing the other:
 *   - counters (career, statistics, tries): both gains are added to the base;
 *   - lists (match history, zombie runs): joined, newest first, no entry twice;
 *   - settings (loadouts, equipped paint, crosshair): the side that changed one wins,
 *     and the side in front of the player if both did;
 *   - rank: the copy with more matches, plus the matches only the other copy has.
 * Without a base (the first time after this was introduced) nothing is added up:
 * the larger number and the account's settings are taken.
 *
 * Zombie mode keeps its records, its daily results and the run in progress in its own
 * localStorage keys. They are read and written here (profiles.data.zm), so the zombie
 * code does not have to know about accounts.
 *
 * Everything except the storage helpers at the end is pure and runs in Node
 * (tools/cloudsave-test.js).
 */
(function (root) {
  "use strict";
  var M = (root._foM = root._foM || {});
  var ZKEYS = { rec: "fo.zombie.records.v1", day: "fo.zombie.daily.v1", run: "fo.zombie.save.v1" };
  var BASE = "faceoff.sync.base.v1", LEFT = "faceoff.sync.left.v1", ZOWNER = "faceoff.sync.zombie.v1";
  var MAX_BYTES = 58000, MAX_RUN = 20000, HISTORY = 50; // the row may hold 64 KB (profiles_data_size)

  function plain(o) { return !!o && typeof o === "object" && !Array.isArray(o); }
  function copy(o) { return o === undefined ? undefined : JSON.parse(JSON.stringify(o)); }
  function num(v) { return typeof v === "number" && isFinite(v) ? v : 0; }
  // the database does not keep the order of keys
  function canon(o) { if (Array.isArray(o)) return o.map(canon); if (!plain(o)) return o; var r = {}; Object.keys(o).sort().forEach(function (k) { if (o[k] !== undefined) r[k] = canon(o[k]); }); return r; }
  function text(o) { return o === undefined ? "" : JSON.stringify(canon(o)); }
  function same(a, b) { return text(a) === text(b); }
  function bytes(o) { var s = JSON.stringify(o) || "", n = 0; for (var i = 0; i < s.length; i++) { var c = s.charCodeAt(i); n += c < 128 ? 1 : c < 2048 ? 2 : 3; } return n; }
  function keys(a, b) { var s = {}; [a, b].forEach(function (o) { if (plain(o)) Object.keys(o).forEach(function (k) { if (k !== "__proto__") s[k] = 1; }); }); return Object.keys(s); }

  // ---- rules ------------------------------------------------------------------------
  // b = base (undefined: unknown), m = this device, t = the account
  function count(b, m, t) { m = num(m); t = num(t); return b === undefined ? Math.max(m, t) : Math.max(m, t, m + t - num(b)); }
  function counts(b, m, t) { // a tree of counters
    if (!plain(m)) return copy(t !== undefined ? t : m); if (!plain(t)) return copy(m);
    var o = {}; keys(m, t).forEach(function (k) {
      var x = m[k], y = t[k], z = plain(b) ? (b[k] === undefined ? (plain(x) || plain(y) ? {} : 0) : b[k]) : undefined;
      if (plain(x) || plain(y)) o[k] = counts(z, plain(x) ? x : {}, plain(y) ? y : {});
      else if (typeof x === "number" || typeof y === "number") o[k] = count(z, x, y);
      else o[k] = pick(z, x, y);
    });
    return o;
  }
  function pick(b, m, t, known) { // one setting
    if (known === undefined) known = b !== undefined;
    if (!known) return copy(t !== undefined ? t : m);
    return copy(same(m, b) ? t : m);
  }
  function fields(b, m, t, known) { // an object of settings, field by field
    if (!plain(m) || !plain(t)) return pick(b, m, t, known);
    var o = {}; keys(m, t).forEach(function (k) { var v = known ? pick(plain(b) ? b[k] : undefined, m[k], t[k], true) : copy(t[k] !== undefined ? t[k] : m[k]); if (v !== undefined) o[k] = v; });
    return o;
  }
  function join(m, t, id) { // both lists, nothing twice; the same entry may stand several times in one list
    var out = copy(Array.isArray(m) ? m : []), have = {};
    out.forEach(function (x) { var k = id(x); have[k] = (have[k] || 0) + 1; });
    (Array.isArray(t) ? t : []).forEach(function (x) { var k = id(x); if (have[k]) have[k]--; else out.push(copy(x)); });
    return out;
  }
  function byDesc(list, f) { return list.map(function (x, i) { return [f(x), i, x]; }).sort(function (a, b) { return a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : a[1] - b[1]; }).map(function (x) { return x[2]; }); }

  function contracts(b, m, t, known) {
    if (!plain(m)) return copy(t !== undefined ? t : m); if (!plain(t)) return copy(m);
    var o = copy(m);
    function items(bl, ml, tl) {
      if (!Array.isArray(ml)) return copy(tl); if (!Array.isArray(tl)) return copy(ml);
      return ml.map(function (x, i) {
        var y = tl.filter(function (q) { return q && x && q.id === x.id; })[0], z = (Array.isArray(bl) ? bl : []).filter(function (q) { return q && x && q.id === x.id; })[0];
        if (!y) return copy(known && Array.isArray(bl) && same(x, bl[i]) && tl[i] ? tl[i] : x); // swapped for another contract on one side
        var r = copy(x); r.claimed = !!(x.claimed || y.claimed); r.prog = Math.min(num(x.target), count(known ? (z ? z.prog : 0) : undefined, x.prog, y.prog));
        return r;
      });
    }
    var md = String(m.day || ""), td = String(t.day || ""), mw = String(m.week || ""), tw = String(t.week || "");
    if (md < td) { o.day = t.day; o.rerollsLeft = t.rerollsLeft; o.daily = copy(t.daily); o.trial = copy(t.trial); }
    else if (md === td) {
      var bb = plain(b) && b.day === m.day ? b : {};
      o.daily = items(bb.daily, m.daily, t.daily); o.rerollsLeft = Math.min(num(m.rerollsLeft), num(t.rerollsLeft));
      if (m.trial && t.trial) o.trial = items(bb.trial ? [bb.trial] : [], [m.trial], [t.trial])[0]; else if (t.trial) o.trial = copy(t.trial);
    }
    if (mw < tw) { o.week = t.week; o.weekly = copy(t.weekly); }
    else if (mw === tw) o.weekly = items(plain(b) && b.week === m.week ? b.weekly : [], m.weekly, t.weekly);
    return o;
  }

  // ---- rank ---------------------------------------------------------------------------
  // The rank save of the base game. rank.rp has to equal rank.base.rp plus all `d` of the history, and `seq`
  // has to grow from entry to entry, or the game calls the save damaged.
  function goodRank(s) { return !!(plain(s) && plain(s.rank) && typeof s.rank.rp === "number" && typeof s.rank.games === "number" && plain(s.rank.base) && plain(s.stats) && Array.isArray(s.history)); }
  function played(s) { return (s.stats.matches | 0) + (s.rank.games | 0); }
  function matchId(e) { return [e.t, e.mode, e.d, e.res, e.map].join("|"); }
  function counted(e) { return e.tag !== "none" && e.tag !== "friendly" && (e.mode === "net" || !!e.d); }
  function rank(b, m, t) {
    if (!goodRank(m)) return goodRank(t) ? copy(t) : copy(m); if (!goodRank(t)) return copy(m);
    var pm = played(m), pt = played(t), mineFirst = pm !== pt ? pm > pt : (m.updatedAt || 0) >= (t.updatedAt || 0);
    var a = mineFirst ? m : t, o = mineFirst ? t : m, out = copy(a), have = {};
    // matches only the other copy has. Entries older than our oldest one were dropped here, not missing.
    a.history.forEach(function (e) { have[matchId(e)] = 1; });
    var from = a.history.length ? a.history[0].t : 0;
    // what the other copy gained since the base, also from matches that have already dropped out of its list
    var gain = goodRank(b) ? { rp: num(o.rank.rp) - num(b.rank.rp), games: num(o.rank.games) - num(b.rank.games) } : null, inBase = {};
    if (gain) {
      b.history.forEach(function (e) { inBase[matchId(e)] = 1; });
      o.history.forEach(function (e) { var k = matchId(e); if (have[k] && !inBase[k]) { gain.rp -= e.d || 0; if (counted(e)) gain.games--; } });
      for (var k in inBase) have[k] = 1;
    }
    var extra = o.history.filter(function (e) { return plain(e) && !have[matchId(e)] && (e.t || 0) >= from; });
    if (!extra.length && !(gain && (gain.rp || gain.games > 0))) { if (goodRank(b) && !same(o.stats, b.stats)) out.stats = stats(b.stats, a.stats, o.stats); return out; }
    var r = out.rank;
    out.history = byDesc(out.history.concat(copy(extra)), function (e) { return -(e.t || 0); });
    var seq = r.base.seq | 0; out.history.forEach(function (e) { e.seq = ++seq; });
    extra.forEach(function (e) {
      if (!gain) r.rp += e.d || 0; r.mmr = Math.min(3000, Math.max(400, Math.round((r.mmr + (e.dm || 0)) * 10) / 10));
      if (counted(e)) { if (!gain) r.games++; if (e.mode === "net" && r.placed < 5) r.placed++; }
    });
    if (gain) { r.rp += gain.rp; r.games += Math.max(0, gain.games); r.base.rp = r.rp - out.history.reduce(function (x, e) { return x + (e.d || 0); }, 0); }
    if (r.rp < 0) { r.base.rp -= r.rp; r.rp = 0; }
    r.peak = Math.max(r.peak || 0, (o.rank.peak || 0), r.rp);
    while (out.history.length > HISTORY) { var e0 = out.history.shift(); r.base = { rp: r.base.rp + (e0.d || 0), seq: e0.seq }; }
    if (goodRank(b)) out.stats = stats(b.stats, a.stats, o.stats);
    else extra.forEach(function (e) { // no base: at least the results
      var w = e.res === "win" ? "wins" : e.res === "loss" ? "losses" : "draws", n = out.stats[e.mode === "net" ? "net" : "bot"];
      out.stats.matches++; out.stats[w] = (out.stats[w] || 0) + 1; if (n) { n.matches++; n[w] = (n[w] || 0) + 1; }
    });
    if (Array.isArray(out.curve) && extra.length) out.curve.push([extra.reduce(function (x, e) { return Math.max(x, e.t || 0); }, 0), r.rp]);
    if (Array.isArray(out.curve) && out.curve.length > 200) out.curve.shift();
    out.updatedAt = Math.max(m.updatedAt || 0, t.updatedAt || 0) + 1;
    return out;
  }
  function stats(b, a, o) { var s = counts(b, a, o); s.streak = a.streak | 0; s.bestStreak = Math.max(a.bestStreak | 0, o.bestStreak | 0); return s; }

  // ---- zombie mode ----------------------------------------------------------------------
  function zombie(b, m, t, known) {
    if (!plain(t)) return copy(m); if (!plain(m)) m = {};
    b = plain(b) ? b : {}; var o = {}, rm = plain(m.rec) ? m.rec : {}, rt = plain(t.rec) ? t.rec : {};
    var runs = byDesc(join(rm.runs, rt.runs, text), function (x) { return String(x && x.date || ""); }).slice(0, 50);
    var best = [rm.best, rt.best].filter(plain).sort(function (x, y) { return num(y.wave) - num(x.wave); })[0];
    if (runs.length || best) { o.rec = { runs: runs }; if (best) o.rec.best = copy(best); }
    var dm = plain(m.day) ? m.day : {}, dt = plain(t.day) ? t.day : {}, day = {};
    keys(dm, dt).sort().slice(-60).forEach(function (k) {
      var x = dm[k], y = dt[k]; if (!plain(x) || !plain(y)) { day[k] = copy(plain(x) ? x : y); return; }
      var top = num(x.wave) !== num(y.wave) ? (num(x.wave) > num(y.wave) ? x : y) : num(x.kills) >= num(y.kills) ? x : y, z = plain(b.day) && b.day[k];
      day[k] = copy(top); day[k].tries = count(known ? (z ? z.tries : 0) : undefined, x.tries, y.tries);
    });
    if (Object.keys(day).length) o.day = day;
    // the run in progress: finished on one side and untouched on the other = finished
    var run;
    if (known && same(m.run, b.run)) run = t.run; else if (known && same(t.run, b.run)) run = m.run;
    else if (!plain(m.run) || !plain(t.run)) run = plain(m.run) ? m.run : t.run;
    else run = m.run.seed === t.run.seed && m.run.zm && t.run.zm && num(m.run.zm.wave) !== num(t.run.zm.wave) ? (num(m.run.zm.wave) > num(t.run.zm.wave) ? m.run : t.run) : num(m.run.savedAt) >= num(t.run.savedAt) ? m.run : t.run;
    if (plain(run)) o.run = copy(run);
    return o;
  }

  // ---- the whole save ---------------------------------------------------------------------
  var WALLET = { shells: 1, earned: 1, sign: 1, paints: 1, knives: 1 };
  // opt.wallet: the server keeps shells and items (wallet.js); what this device has is the server's answer already
  function merge(base, mine, theirs, opt) {
    var known = plain(base), b = known ? base : {}, out = {}; mine = plain(mine) ? mine : {}; theirs = plain(theirs) ? theirs : {};
    // two accounts were joined and split again (bb_merge_back): the server's copy is the restored one, adding this device's to it would bring the joined progress back
    if (theirs.undo && theirs.undo !== b.undo && theirs.undo !== mine.undo) return copy(theirs);
    keys(mine, theirs).forEach(function (k) {
      var x = mine[k], y = theirs[k], z = b[k], v;
      if (k === "next") v = copy(y !== undefined ? y : x);                       // the new version writes that itself
      else if (WALLET[k] && opt && opt.wallet) v = copy(x !== undefined ? x : y);
      else if (k === "zm") v = zombie(z, x, y, known);
      else if (y === undefined) v = copy(x);
      else if (x === undefined) v = copy(y);                                     // written by a newer version of the game
      else if (k === "career") v = counts(known ? z || {} : undefined, x, y);
      else if (k === "earned") v = count(known ? num(z) : undefined, x, y);
      else if (k === "shells") v = known ? Math.max(0, num(x) + num(y) - num(z)) : num(y);
      else if (k === "sign") v = copy(String(x && x.last || "") > String(y && y.last || "") ? x : y);
      else if (k === "paints" || k === "knives") v = join(x, y, String).filter(function (i, n, l) { return l.indexOf(i) === n; });
      else if (k === "tut" || k === "equip" || k === "loadouts" || k === "profiles" || k === "aimview" || k === "perf" || k === "combatux") v = fields(z, x, y, known);
      else if (k === "telemetry") v = { history: byDesc(join(x.history, y.history, function (e) { return [e.at, e.map, e.score, e.kills, e.damage].join("|"); }), function (e) { return String(e.at || ""); }).slice(0, 12) };
      else if (k === "contracts") v = contracts(z, x, y, known);
      else if (k === "acct") v = rank(z, x, y);
      else v = pick(z, x, y, known);
      if (v !== undefined) out[k] = v;
    });
    return out;
  }
  // what is sent has to fit the row: the least important things go first, from the copy that is sent only
  function fit(d) {
    var o = copy(d), h = o.telemetry && Array.isArray(o.telemetry.history) ? o.telemetry.history : null;
    if (o.zm && o.zm.run && bytes(o.zm.run) > MAX_RUN) delete o.zm.run;
    if (bytes(o) > MAX_BYTES && h) h.forEach(function (e, i) { if (i > 2) delete e.timeline; });
    if (bytes(o) > MAX_BYTES && h) h.length = Math.min(h.length, 3);
    if (bytes(o) > MAX_BYTES && o.zm) delete o.zm.run;
    if (bytes(o) > MAX_BYTES) delete o.telemetry;
    return o;
  }
  function without(o, k) { var c = {}; for (var i in (o || {})) if (i !== k) c[i] = o[i]; return c; }

  // ---- this browser -------------------------------------------------------------------------
  function store() { try { return root.localStorage; } catch (e) { return null; } }
  function read(k) { try { var v = JSON.parse(store().getItem(k) || "null"); return plain(v) ? v : null; } catch (e) { return null; } }
  function write(k, v) { try { if (v == null) store().removeItem(k); else store().setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function readZombie() { var o = {}, n = 0; for (var k in ZKEYS) { var v = read(ZKEYS[k]); if (v && Object.keys(v).length) { o[k] = v; n++; } } return n ? o : undefined; }
  function writeZombie(z) { for (var k in ZKEYS) write(ZKEYS[k], z && z[k] || null); }
  function rawZombie() { var s = ""; try { for (var k in ZKEYS) s += "|" + (store().getItem(ZKEYS[k]) || ""); } catch (e) {} return s; }

  M.cloudsave = {
    merge: merge, fit: fit, same: same, bytes: bytes, without: without, copy: copy, rank: rank,
    zombie: { read: readZombie, write: writeZombie, raw: rawZombie, merge: zombie,
      // whose records this browser holds: "" = nobody's yet (they were made before accounts kept them)
      owner: function () { try { return store().getItem(ZOWNER) || ""; } catch (e) { return ""; } }, own: function (uid) { try { store().setItem(ZOWNER, uid); } catch (e) {} } },
    // { uid, stamp, data, sent: { at, mark, data } }: `sent` is written down before a request goes out, because the answer may never come
    base: function (uid) { var b = read(BASE); return b && b.uid === uid && typeof b.stamp === "string" && plain(b.data) ? b : null; },
    setBase: function (b) { if (!write(BASE, b)) { if (b && b.sent) { delete b.sent; if (write(BASE, b)) return; } write(BASE, null); } },
    // progress that could not be sent before this player was signed out here
    left: function (uid) { var l = read(LEFT); return l && l.uid === uid && plain(l.mine) ? l : null; }, setLeft: function (l) { return write(LEFT, l); }
  };
})(typeof globalThis !== "undefined" ? globalThis : window);
