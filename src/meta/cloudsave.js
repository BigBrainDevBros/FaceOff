/*
 * src/meta/cloudsave.js - keeps the rank account and the zombie records with the
 * online account (src/meta/account.js), so that they survive a new browser, a new
 * device and a new site address.
 *
 * What is kept, and where:
 *   - The rank account of the base game (rank, rating, match counters, the last 20
 *     matches, the rank curve). The base game keeps it in this browser only
 *     (faceoff.acct.v1...). Its own save code (FO1-..., the one the rank page can
 *     export) is stored as profiles.data.core = { v, code, rev, at, name, line, prev }.
 *     Reading it back goes through the base game's own import, with its checks.
 *   - The zombie records (fo.zombie.records.v1) as profiles.data.zrec.
 *   No table or column is added: both travel inside the data column that account.js
 *   already writes. Device settings and a zombie run in progress stay local.
 *
 * Which copy wins. Nothing is overwritten unless nothing can be lost by it:
 *   - the account has no rank yet            -> this browser's rank is uploaded
 *   - both are the same                      -> linked, nothing to do
 *   - this browser has no matches            -> the account's rank is loaded
 *   - one side only went on from the other   -> the newer one is taken. Every copy
 *     carries a mark (rev) and the marks of the copies it grew out of (line), so
 *     "went on from" is known, not guessed from the numbers.
 *   - anything else (two different ranks, both sides played since the last sync, a
 *     copy somebody picked or imported on another device) -> the player is asked.
 *     The copy that is not chosen is kept: a local one stays in the rank page's
 *     account list, the account's old one stays in data.core.prev.
 * Guests are not touched at all, and nothing here runs during a match.
 *
 * This browser remembers which local rank account belongs to which online account in
 * faceoff.cloud.v1. A local rank account belongs to one online account at most: a
 * second online account on the same browser gets a local account of its own. Signing
 * out goes back to the local account that was in use before signing in.
 *
 * Writes: account.js replaces the whole data column. So that a page that was left
 * open cannot put an old copy back, the write names the marks this page last saw
 * (pack() returns that condition) and changes nothing when another device has moved
 * on; this page then reads again and decides again.
 *
 * The rank is still worked out by the client, as before: this file moves it, it does
 * not make it trustworthy. That needs match results on the server (a later step).
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;
  var LINKS = "faceoff.cloud.v1", ZREC = "fo.zombie.records.v1", ZGUEST = "fo.zombie.records.guest", ZUSER = "fo.zombie.records.u.";
  var MAXCODE = 20000, MAXZ = 16000, MAXLINE = 120;
  var UNSAFE = { __proto__: 1, constructor: 1, prototype: 1 }, MARK = /^[A-Za-z0-9._-]{1,40}$/;
  var store = root.localStorage;
  // state: off (signed out) | wait | ok | choose (the player has to pick) | other (another local account is in use)
  //        | tab (another tab moved on) | none (cannot be synced) | newer (written by a newer client)
  var S = { uid: "", seen: false, raw: null, out: null, up: null, note: "", state: "off", why: "", pending: null, again: false, busy: false, check: 0, wantAsk: false, ask: null, asking: "", back: "", hooked: null, dlg: null, over: "", lk: null, plain: false, miss: 0, reminded: false, zseen: false, zraw: null, zrev: null, zsig: null, timer: null };

  function isObj(o) { return !!o && typeof o === "object" && !Array.isArray(o); }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function str(x) { return typeof x === "string" ? x.slice(0, 40) : ""; }
  function num(x) { return typeof x === "number" && isFinite(x) ? x : 0; }
  function get(k) { try { return store.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { if (v == null) store.removeItem(k); else store.setItem(k, v); } catch (e) {} }
  function rev() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }
  function touch() { if (M.account && M.account.touch) M.account.touch(); }
  function toast(t) { try { M.toast(t, 4200); } catch (e) {} }
  function oops(e) { try { console.error("[cloudsave]", e); } catch (x) {} }
  // a list of copy marks, oldest first, each once, the newest MAXLINE of them
  function line() {
    var out = [], i, j, l, x, at;
    for (i = 0; i < arguments.length; i++) {
      l = Array.isArray(arguments[i]) ? arguments[i] : [arguments[i]];
      for (j = 0; j < l.length; j++) { x = l[j]; if (typeof x === "string" && MARK.test(x)) { at = out.indexOf(x); if (at >= 0) out.splice(at, 1); out.push(x); } }
    }
    return out.slice(-MAXLINE);
  }

  // ---- this browser's notes: which local rank account belongs to which online account ----
  // links[uid] = { id: the local account, rev: mark of the account copy it was last level with, fp: what the local
  //   account looked like then, imp: its import counter then, prev: the local account to go back to on signing out,
  //   seen: marks of the copies this local rank grew out of, and of the ones this browser sent and got no answer for,
  //   sent: { rev, fp } of the last copy sent with no answer seen yet }
  // held[local account] = the online account it was ever linked to: it never becomes another account's rank.
  // zowner = the online account whose zombie records are in the game's own key now ("" = a guest's).
  // zfrom = the online account whose records stayed in that key when it signed out (no guest's were set aside).
  function links() {
    var d = null; try { d = JSON.parse(get(LINKS) || "null"); } catch (e) { d = null; }
    if (!isObj(d) || d.v !== 1 || !isObj(d.links)) d = { v: 1, links: {}, held: {}, asked: {}, zowner: "", zfrom: "", signing: null };
    if (!isObj(d.asked)) d.asked = {};
    if (typeof d.zowner !== "string") d.zowner = "";
    if (typeof d.zfrom !== "string") d.zfrom = "";
    if (!isObj(d.held)) d.held = {};
    return d;
  }
  function linkOf(d, uid) { var l = uid && own(d.links, uid) ? d.links[uid] : null; return isObj(l) && typeof l.id === "string" ? l : null; }
  function saveLinks(d) { put(LINKS, JSON.stringify(d)); }
  // changes whenever this browser (any tab of it) moves the rank on or sends a copy
  function snap(l) { if (!l) return ""; var sn = Array.isArray(l.seen) ? l.seen : []; return l.id + "|" + str(l.rev) + "|" + String(l.fp) + "|" + str(sn[sn.length - 1]); }
  function putLink(l) {
    var d = links(), k;
    if (l) {
      d.links[S.uid] = l;
      if (!UNSAFE[l.id] && d.held[l.id] !== S.uid) { d.held[l.id] = S.uid; k = Object.keys(d.held); while (k.length > 60) delete d.held[k.shift()]; }
    } else delete d.links[S.uid];
    saveLinks(d); S.lk = snap(l);
  }
  function setLink(id, r, fp, imp, prev, seen) { putLink({ id: id, rev: r, fp: fp, imp: imp, prev: prev || null, seen: line(seen).filter(function (x) { return x !== r; }) }); }
  function past(id) { var l = linkOf(links(), S.uid); return l && l.id === id ? line(l.seen, l.rev) : []; }
  // is that local account the rank of another online account that was used on this browser?
  function foreign(d, id) {
    var k;
    if (!UNSAFE[id] && own(d.held, id) && typeof d.held[id] === "string" && d.held[id] !== S.uid) return true;
    for (k in d.links) if (own(d.links, k) && !UNSAFE[k] && k !== S.uid && isObj(d.links[k]) && d.links[k].id === id) return true;
    return false;
  }

  // ---- the base game's rank account -----------------------------------------------------
  function acc() { var a = null; try { a = (M.ctx && M.ctx.account) || root.__account || null; } catch (e) { a = null; } return a && a.ready && typeof a.exportCode === "function" ? a : null; }
  function unusable(a) {
    var s = a.save && a.save();
    if (!s || a.temp) return "temp";
    if (a.store && a.store.memoryOnly) return "memory";
    if (s.kind !== "local") return "bili";
    try { if (M.ctx && M.ctx.params && M.ctx.params.get("acct")) return "forced"; } catch (e) {}
    return "";
  }
  // a scored match, or any other match of the base game, is running: nothing is moved meanwhile
  function playing(a) { try { return !!((a && a.inMatch) || (M.ctx && M.ctx.game && M.ctx.game.inMatch)); } catch (e) { return !!(a && a.inMatch); } }
  function hasLocal(a, id) { try { return a.accounts().some(function (x) { return x.id === id; }); } catch (e) { return false; } }
  function lastSeq(s) { var h = s.history || []; return h.length ? h[h.length - 1].seq : (s.rank.base && s.rank.base.seq) || 0; }
  // changes exactly when a match is scored, a save code is imported or the name is changed
  function fpOf(s) { return [s.rank.games, s.stats.matches, s.rank.rp, s.rank.peak, lastSeq(s), s.imports || 0, s.name].join(":"); }
  // the same on two devices that hold the same rank
  function sigOf(rank, stats) { return [rank.games, stats.matches, rank.rp, rank.peak, Math.round(rank.mmr * 10), stats.wins, stats.kills, stats.deaths].join(":"); }
  function empty(s) { return !(s.rank.games > 0 || s.stats.matches > 0); }
  function okPrev(p) { return isObj(p) && typeof p.code === "string" && p.code.length <= MAXCODE ? { code: p.code, rev: str(p.rev), at: num(p.at) } : null; }
  // the account's copy, checked by the base game's own reader. null = nothing usable there.
  function readCloud(a, raw) {
    if (!isObj(raw) || typeof raw.code !== "string" || raw.code.length > MAXCODE) return null;
    if (typeof raw.v === "number" && raw.v > 1) return { newer: true };
    var p = a.previewImport(raw.code);
    if (!p || !p.ok) return p && p.reason === "version" ? { newer: true } : null;
    return { code: raw.code, rev: str(raw.rev), at: num(raw.at), name: typeof p.data.name === "string" ? p.data.name : "", rank: p.data.rank, stats: p.data.stats, sig: sigOf(p.data.rank, p.data.stats), line: line(raw.line) };
  }
  function hook(a) {
    if (S.hooked === a || !a.on) return;
    S.hooked = a;
    a.on(function (ev) { if (!S.busy && (ev === "change" || ev === "result")) S.check = Date.now() + 1200; });
  }

  // ---- taking one copy or the other --------------------------------------------------------
  // This browser's rank goes to the account (account.js sends it with its next write).
  // over  = the account copy that a deliberate act replaces (a pick, an imported save code): kept once as prev.
  //         The new copy does not claim to have grown out of it, so devices that hold it are asked, not overwritten.
  // fresh = the rank no longer grows out of what this device had before (an imported code): no claim about the past.
  function up(a, over, note, fresh) {
    var me = a.save(), link = linkOf(links(), S.uid), mine = !!link && link.id === me.id, fp = fpOf(me);
    if (mine && (me.imports || 0) !== (link.imp || 0)) fresh = true; // a save code was imported since the last sync
    var ln = fresh ? [] : past(me.id);
    var o = { v: 1, code: a.exportCode(), rev: rev(), at: Date.now(), name: me.name, line: ln }, prev = okPrev(over) || okPrev(S.raw && S.raw.prev);
    if (prev) o.prev = prev;
    if (note) S.note = note;
    S.out = o;
    S.up = { rev: o.rev, id: me.id, fp: fp, imp: me.imports || 0, prev: mine ? link.prev : null, seen: ln };
    // noted before the write: if its answer never arrives, this browser still knows that copy as its own
    putLink({ id: me.id, rev: mine ? str(link.rev) : "", fp: mine ? link.fp : "", imp: mine ? link.imp || 0 : me.imports || 0, prev: mine ? link.prev : null, seen: line(mine ? link.seen : [], o.rev), sent: { rev: o.rev, fp: fp } });
    S.state = "ok"; S.ask = null;
    touch();
  }
  function settle() { S.out = S.raw; S.up = null; S.note = ""; S.state = "ok"; S.ask = null; }
  // both sides hold the same rank
  function level(a, cloud, prev) { var me = a.save(); setLink(me.id, cloud.rev, fpOf(me), me.imports || 0, prev, line(past(me.id), cloud.line)); settle(); }
  // the account's rank comes into the local account that is in use
  function down(a, cloud, prev, takeName) {
    var r = null;
    S.busy = true;
    try { r = a.applyImport(cloud.code, { force: true }); if (r && r.ok && takeName && cloud.name) a.rename(cloud.name); } catch (e) { r = null; }
    S.busy = false;
    if (!r || !r.ok) { S.state = "wait"; S.again = true; return false; }
    level(a, cloud, prev);
    return true;
  }
  // The account's rank (or an empty one) goes into a new local account. The one that was in use is not changed and
  // stays in the rank page's list.
  function slot(a, cloud, prev, name) {
    var was = a.save().id, ok = false, r;
    S.busy = true;
    try {
      if (a.createLocal(name || "")) { ok = true; if (cloud) { r = a.applyImport(cloud.code, { force: true }); ok = !!(r && r.ok); if (!ok) a.switchTo(was); } }
    } catch (e) { ok = false; }
    S.busy = false;
    if (!ok) return false;
    var now = a.save();
    setLink(now.id, cloud ? cloud.rev : "", fpOf(now), now.imports || 0, prev, cloud ? cloud.line : []);
    settle();
    return true;
  }
  function ask(a, cloud, signIn) {
    S.state = "choose"; S.ask = cloud; S.out = S.raw; S.up = null; S.note = "";
    var d = links(), key = S.uid + "|" + a.save().id + "|" + cloud.rev;
    if (S.asking === key) return; // already put in this visit
    S.asking = key;
    if (d.asked[key] && !signIn) { // asked on an earlier visit: the account panel keeps the question open
      if (!S.reminded) { S.reminded = true; toast(T("段位还没有同步：在主菜单的“账号与存档”里选一份", "Your rank is not synced yet: pick one under ACCOUNT in the main menu")); }
      return;
    }
    if (Object.keys(d.asked).length > 20) d.asked = {};
    d.asked[key] = 1; saveLinks(d);
    S.wantAsk = true; // tick() opens the dialog once no other dialog is up and no match is running
  }

  function decide(a, p) {
    var d = links(), link = linkOf(d, S.uid), me = a.save();
    var cloud = readCloud(a, S.raw);
    if (cloud && cloud.newer) { S.state = "newer"; S.out = S.raw; S.up = null; return; }
    // another tab of this browser moved the rank on: this page's copy of the local account is the old one
    if (S.lk != null && S.lk !== snap(link)) { S.state = "tab"; S.out = S.raw; S.up = null; return; }
    if (link && link.id !== me.id) {
      if (!hasLocal(a, link.id)) { putLink(null); link = null; } // that local account is gone
      else if (p.signIn) { // back in an account this browser already holds: its local copy is taken out again
        var was = me.id, ok = false;
        S.busy = true; try { ok = a.switchTo(link.id); } catch (e) { ok = false; } S.busy = false;
        if (!ok) { S.state = "other"; S.out = S.raw; S.up = null; return; }
        link.prev = was; putLink(link); me = a.save();
      } else { S.state = "other"; S.out = S.raw; S.up = null; return; } // the player picked another local account on the rank page
    }
    var fp = fpOf(me), mine = sigOf(me.rank, me.stats), none = empty(me);
    if (S.up && S.out && S.out.rev === S.up.rev && S.up.id === me.id && S.up.fp === fp) { S.state = "ok"; return; } // that upload is on its way already
    if (S.over) { // the player picked this device's rank, and that write has not arrived yet
      if (cloud && cloud.rev === S.over) return up(a, S.raw, "", false);
      S.over = ""; // the account changed again since: the pick was about another copy
      if (cloud && cloud.sig !== mine) return ask(a, cloud, p.signIn);
    }
    if (link) {
      if (!cloud) { if (!none) return up(a, null); settle(); return; } // e.g. an old client dropped it
      if (cloud.sig === mine) return level(a, cloud, link.prev);
      if (none) { if (down(a, cloud, link.prev, false)) toast(M.fmt(T("已载入账号的段位：{t}", "Loaded your account's rank: {t}"), { t: tier(cloud.rank) })); return; }
      if (line(link.seen).indexOf(cloud.rev) >= 0) return up(a, null); // an old state of this very rank is there again: put the current one back
      var at = str(link.rev), afp = link.fp, sent = isObj(link.sent) ? link.sent : null;
      // the last copy this browser sent did arrive (the page was closed before the answer), and the rank here has not
      // changed since: that copy is what this device is level with
      if (sent && sent.fp === fp && typeof sent.rev === "string" && MARK.test(sent.rev) && cloud.line.indexOf(sent.rev) >= 0) { at = sent.rev; afp = fp; }
      var lc = fp !== afp, cc = cloud.rev !== at;
      // the account's copy grew out of the one this device has, and counts nothing less
      var ahead = !!at && cloud.line.indexOf(at) >= 0 && cloud.stats.matches >= me.stats.matches && cloud.rank.games >= me.rank.games;
      if (!lc && cc && ahead) { if (down(a, cloud, link.prev, false)) toast(M.fmt(T("已载入账号里更新的段位：{t}", "Loaded the newer rank from your account: {t}"), { t: tier(cloud.rank) })); return; }
      if (lc && !cc) return (me.imports || 0) !== (link.imp || 0) ? up(a, S.raw, "", true) : up(a, null); // a save code was imported here: the other devices are asked
      if (!lc && !cc) { settle(); return; }
      return ask(a, cloud, p.signIn);
    }
    // this online account has no local rank on this browser yet
    if (foreign(d, me.id)) { // the rank in use belongs to another online account: this one gets a local account of its own
      if (!slot(a, cloud, me.id, (cloud && cloud.name) || M.account.name())) { S.state = "wait"; S.again = true; return; }
      if (cloud) toast(M.fmt(T("已载入账号的段位：{t}", "Loaded your account's rank: {t}"), { t: tier(cloud.rank) }));
      return;
    }
    if (!cloud) { // the account has no rank yet: it starts with this browser's
      if (!none) return up(a, null, T("段位和战绩已存进账号", "Your rank and stats are now saved to your account"));
      setLink(me.id, "", fp, me.imports || 0, null, []); settle(); return;
    }
    if (none) { if (down(a, cloud, null, true)) toast(M.fmt(T("已载入账号的段位：{t}", "Loaded your account's rank: {t}"), { t: tier(cloud.rank) })); return; }
    if (cloud.sig === mine) return level(a, cloud, null);
    return ask(a, cloud, p.signIn);
  }
  function run() {
    if (!S.seen || !S.uid || S.busy) return;
    var a = acc();
    if (!a) { S.state = "wait"; return; }
    hook(a);
    if (playing(a)) { if (S.state === "off") S.state = "wait"; S.again = true; return; }
    var why = unusable(a);
    S.again = false;
    if (why) { S.state = "none"; S.why = why; S.pending = null; S.out = S.raw; S.up = null; return; }
    var p = S.pending || { signIn: false }; S.pending = null;
    try { decide(a, p); if (S.state !== "tab") S.lk = snap(linkOf(links(), S.uid)); } catch (e) { S.state = "wait"; S.out = S.raw; S.up = null; oops(e); }
    if (S.dlg) { // the dialog is open: it must not go on showing numbers that are no longer the ones to choose between
      var key = "";
      try { key = S.state === "choose" && S.ask ? S.ask.rev + "|" + fpOf(a.save()) : ""; } catch (e) { key = ""; }
      if (key !== S.dlgKey) {
        try { S.dlg.close(); } catch (e) {}
        S.dlg = null;
        if (key) { S.wantAsk = false; openChoose(); }
      }
    }
  }
  // decide now, with what this page knows
  function now() { if (!S.seen) return; try { zwatch(); } catch (e) {} if (!S.pending) S.pending = { signIn: false }; run(); }

  // ---- called by account.js ----------------------------------------------------------------
  function reset(uid) {
    S.uid = uid || ""; S.seen = false; S.raw = null; S.out = null; S.up = null; S.note = ""; S.state = uid ? "wait" : "off"; S.why = ""; S.pending = null; S.again = false; S.check = 0; S.wantAsk = false; S.ask = null; S.asking = "";
    S.over = ""; S.lk = null; S.plain = false; S.miss = 0; S.reminded = false; S.zseen = false; S.zraw = null; S.zrev = null;
    if (S.dlg) { try { S.dlg.close(); } catch (e) {} S.dlg = null; }
  }
  // The player signed in or registered just now (account.js says so before it reads the row). Kept in storage: if
  // that read fails, the next one, even after a reload, still knows that this browser held a guest's things.
  function signing(isNew) { var uid = M.account.uid(); if (!uid) return; var d = links(); d.signing = { uid: uid, isNew: !!isNew }; saveLinks(d); }
  // the profile row was read: data = its data column
  function enter(data) {
    var uid = M.account.uid(); if (!uid) return;
    if (S.uid !== uid) reset(uid);
    var d = links(), sg = isObj(d.signing) && d.signing.uid === uid ? d.signing : null;
    if (d.signing) { d.signing = null; saveLinks(d); }
    S.seen = true; S.back = "";
    S.raw = isObj(data) && isObj(data.core) ? data.core : null;
    S.out = S.raw; S.up = null;
    try { zenter(isObj(data) ? data.zrec : null, !!(sg && sg.isNew), !!sg); } catch (e) { oops(e); }
    S.pending = { signIn: !!sg };
    run();
  }
  function cond(name, raw) {
    if (!isObj(raw) || raw.rev == null) return "&data->" + name + "->>rev=is.null";
    return typeof raw.rev === "string" && MARK.test(raw.rev) ? "&data->" + name + "->>rev=eq." + raw.rev : "";
  }
  // Adds the rank and the zombie records to what account.js is about to write. Returns false when the row was not
  // read yet (nothing may be written), else the condition for the write: only if the account still holds the copies
  // this page knows. "" = no condition.
  function pack(o) {
    if (!S.seen) return false;
    if (S.out) o.core = S.out;
    var z = zout(); if (z) o.zrec = z;
    if (S.plain) return "";
    return cond("core", S.raw) + cond("zrec", S.zrev == null ? null : { rev: S.zrev });
  }
  // that write arrived
  function pushed(o) {
    if (!S.uid || !isObj(o)) return;
    S.miss = 0;
    S.raw = isObj(o.core) ? o.core : null;
    if (S.up && S.raw && S.raw.rev === S.up.rev) { var u = S.up, note = S.note; S.up = null; S.note = ""; S.over = ""; setLink(u.id, u.rev, u.fp, u.imp, u.prev, u.seen); if (note) toast(note); }
    S.zrev = zrevOf(o.zrec); S.zraw = zclean(o.zrec);
  }
  function marks() { return (S.raw ? (typeof S.raw.rev === "string" ? S.raw.rev : "?") : "-") + "/" + (S.zrev == null ? "-" : S.zrev); }
  // The conditional write changed nothing: another device has moved on. Read again and decide again.
  function missed() {
    var before = marks();
    return refresh().then(function (ok) {
      // the row holds exactly the marks the write named, and still nothing matched: conditions do not work on this server
      if (ok && marks() === before) { if (++S.miss >= 2) S.plain = true; } else if (ok) S.miss = 0;
      return ok;
    });
  }
  // signed out (or the session ran out): back to the local account that was in use before
  function goBack() {
    var a = acc(); if (!a || !S.back) return;
    if (playing(a)) return; // tick() tries again after the match
    if (!unusable(a) && hasLocal(a, S.back) && a.save().id !== S.back) { S.busy = true; try { a.switchTo(S.back); } catch (e) {} S.busy = false; }
    S.back = "";
  }
  // uid = the account that was signed in (account.js knows it even when the row was never read)
  function left(uid) {
    uid = uid || S.uid;
    var a = acc(), back = "";
    if (uid) {
      var d = links(), link = linkOf(d, uid), me = a && a.save && a.save();
      if (link && link.prev && me && me.id === link.id) { back = link.prev; link.prev = null; d.links[uid] = link; }
      try { zleft(d, uid); } catch (e) { oops(e); }
      if (isObj(d.signing) && d.signing.uid === uid) d.signing = null;
      saveLinks(d);
    }
    reset("");
    S.back = back; goBack();
  }

  // read the row again and decide again
  function refresh() {
    if (!M.account || !M.account.signedIn() || !M.account.read) return Promise.resolve(false);
    var uid = S.uid;
    return M.account.read("data").then(function (row) {
      if (!row || S.uid !== uid || !M.account.signedIn()) { if (S.uid === uid) S.check = Date.now() + 15000; return false; } // no answer: later
      var data = isObj(row.data) ? row.data : {};
      S.raw = isObj(data.core) ? data.core : null;
      S.out = S.raw; S.up = null; // an upload that was waiting is made again below, if it is still the right thing
      try { S.zrev = zrevOf(data.zrec); zmergeIn(data.zrec); } catch (e) { oops(e); }
      S.pending = { signIn: false }; run();
      return true;
    }, function () { return false; });
  }
  // before a write: decide with what this page knows. The condition on the write catches what it does not know;
  // where conditions do not work, the row is read first instead.
  function sync() {
    if (!S.seen) return Promise.resolve(false);
    if (S.plain) return refresh();
    now();
    return Promise.resolve(true);
  }
  function canAsk() {
    if (typeof document === "undefined" || !document.querySelector) return false;
    try { if (document.querySelector(".fm-veil")) return false; if (playing(acc())) return false; } catch (e) { return false; }
    return true;
  }
  function tick() {
    if (S.back) goBack();
    if (!M.account || !M.account.signedIn() || !S.seen) return;
    if (S.check && Date.now() >= S.check) { S.check = 0; S.again = true; } // a match ended, a code was imported, the name or the local account changed
    if (S.pending || S.again) now();
    if (S.wantAsk && S.state === "choose" && canAsk()) { S.wantAsk = false; openChoose(); }
    try { zwatch(); } catch (e) {}
  }

  // ---- zombie records -----------------------------------------------------------------------
  // { runs: [ { wave, kills, map, date, result, mode } x 50 ], best: { wave, map } }, written by src/zombie/client/main.js
  function zrun(x) { // one run or the best wave, cleaned, keys in a fixed order (the database reorders them)
    if (!isObj(x)) return null;
    var e = {}, keys = [], k, v, i;
    for (k in x) if (own(x, k) && !UNSAFE[k] && k.length <= 16) keys.push(k);
    keys.sort();
    for (i = 0; i < keys.length && i < 12; i++) {
      v = x[keys[i]];
      if (typeof v === "number" && isFinite(v)) e[keys[i]] = v; else if (typeof v === "string") e[keys[i]] = v.slice(0, 40); else if (typeof v === "boolean") e[keys[i]] = v;
    }
    return typeof e.wave === "number" ? e : null;
  }
  function zclean(r) {
    if (!isObj(r)) return null;
    var out = {}, runs = (Array.isArray(r.runs) ? r.runs : []).slice(0, 100).map(zrun).filter(Boolean).slice(0, 50), b = zrun(r.best);
    if (b) out.best = b;
    if (runs.length) out.runs = runs;
    return out.runs || out.best ? out : null;
  }
  function zrevOf(z) { return isObj(z) && typeof z.rev === "string" ? z.rev.slice(0, 40) : null; }
  function zhash(s) { var h = 5381, i; for (i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36) + "." + s.length.toString(36); }
  function zparse(raw) { var o = null; try { o = raw ? JSON.parse(raw) : null; } catch (e) { o = null; } return isObj(o) ? o : {}; }
  function zkey(e) { var c = zrun(e); return c ? JSON.stringify(c) : ""; }
  // the same text for the same records, whatever order the runs of one day are in
  function zcanon(z) { z = zclean(z); return z ? JSON.stringify([z.best || null, (z.runs || []).map(function (e) { return JSON.stringify(e); }).sort()]) : ""; }
  function zsame(x, y) { return zcanon(x) === zcanon(y); }
  function zmine() { return !!S.uid && links().zowner === S.uid; } // another tab may have signed out or changed the account
  // Every run of both lists, newest first, 50 at most; the higher best wave. A run that is in both lists is one run:
  // the game stores no time of day, so two runs with the same day, map, mode, wave and kills cannot be told apart.
  function zmerge(a, b) {
    var out = {}, k, runs = (Array.isArray(a.runs) ? a.runs : []).filter(function (e) { return !!zkey(e); }), have = {}, got = {}, best = zrun(a.best);
    for (k in a) if (own(a, k) && !UNSAFE[k]) out[k] = a[k];
    b = zclean(b);
    runs.forEach(function (e) { var q = zkey(e); have[q] = (have[q] || 0) + 1; });
    (b && b.runs || []).forEach(function (e) { var q = zkey(e); got[q] = (got[q] || 0) + 1; if (got[q] > (have[q] || 0)) runs.push(e); });
    var all = runs.map(function (e, i) { return { e: e, i: i, d: typeof e.date === "string" ? e.date : "", k: zkey(e) }; });
    // which 50 stay is the same on every device (newest days first, then by content); the order shown is this device's
    if (all.length > 50) all = all.sort(function (x, y) { return x.d !== y.d ? (x.d < y.d ? 1 : -1) : x.k !== y.k ? (x.k < y.k ? -1 : 1) : x.i - y.i; }).slice(0, 50);
    runs = all.sort(function (x, y) { return x.d === y.d ? x.i - y.i : x.d < y.d ? 1 : -1; }).map(function (x) { return x.e; });
    if (runs.length) out.runs = runs; else delete out.runs;
    if (b && b.best && !(best && best.wave >= b.best.wave)) out.best = b.best;
    return out;
  }
  function zwrite(o) { put(ZREC, zclean(o) ? JSON.stringify(o) : null); S.zsig = get(ZREC); }
  function zenter(zraw, isNew, signIn) {
    var d = links(), cloud = zclean(zraw), raw = get(ZREC), local = zparse(raw);
    S.zraw = cloud; S.zrev = zrevOf(zraw);
    // a browser that was signed in before this file existed holds the player's own records
    var mine = d.zowner === S.uid || (!signIn && !d.zowner);
    var kept = get(ZUSER + S.uid), mineKept = kept ? zparse(kept) : null; // this account's records, kept here while it was signed out
    if (!mine) { // a guest's records: put aside, they come back on signing out, like the guest's other progress
      if (get(ZGUEST) == null) put(ZGUEST, raw == null ? "" : raw);
      // an account that has no records anywhere starts with the guest's, unless those were left by another account
      if (mineKept || (cloud && !isNew) || (d.zfrom && d.zfrom !== S.uid)) local = {};
    }
    var merged = zmerge(zmerge(local, mineKept), cloud);
    if (!mine || !zsame(merged, local)) zwrite(merged);
    d = links(); d.zowner = S.uid; saveLinks(d);
    if (kept != null) put(ZUSER + S.uid, null);
    S.zseen = true; S.zsig = get(ZREC);
    if (!zsame(merged, cloud)) touch();
  }
  function zmergeIn(zraw) { // another device may have added runs since
    if (!S.zseen) return;
    var cloud = zclean(zraw);
    S.zraw = cloud;
    if (!zmine()) return;
    var local = zparse(get(ZREC)), merged = zmerge(local, cloud);
    if (!zsame(merged, local)) zwrite(merged);
    if (!zsame(merged, cloud)) touch();
  }
  function zout() {
    if (!S.zseen) return null;
    // Runs are only ever added: what the account is known to hold stays in, also when the local list was replaced
    // (a whole-profile save code) or is gone. The records of another account or of a guest (another tab signed out)
    // are not sent at all.
    var z = zmine() ? zclean(zmerge(zparse(get(ZREC)), S.zraw)) : S.zraw;
    while (z && z.runs && z.runs.length > 5 && JSON.stringify(z).length > MAXZ) z.runs = z.runs.slice(0, z.runs.length - 5);
    if (!z) return null;
    var out = {}; if (z.best) out.best = z.best; if (z.runs) out.runs = z.runs;
    out.rev = zhash(zcanon(out)); // the same records give the same mark, on every device
    return out;
  }
  function zwatch() {
    if (!S.zseen) return;
    var raw = get(ZREC); if (raw === S.zsig) return;
    S.zsig = raw;
    if (!zmine()) return;
    var local = zparse(raw), merged = zmerge(local, S.zraw);
    if (!zsame(merged, local)) zwrite(merged);
    touch();
  }
  // The session ends. The account's records stay on this browser under the account's own key, so that a run that was
  // not uploaded yet is not lost: they are merged in again at its next sign-in. The guest's records come back.
  function zleft(d, uid) {
    if (d.zowner !== uid) return; // the records here were never taken for this account
    var raw = get(ZREC), g = get(ZGUEST);
    if (raw != null && zclean(zparse(raw))) put(ZUSER + uid, raw);
    if (g != null) { put(ZREC, g === "" ? null : g); put(ZGUEST, null); }
    else d.zfrom = uid; // the records were here before the account was: they stay, but start no other account
    d.zowner = "";
  }

  // ---- UI ---------------------------------------------------------------------------------------
  var TIERS = [["新手", "ROOKIE"], ["枪手", "GUNNER"], ["射手", "MARKSMAN"], ["精锐", "ELITE"], ["王牌", "ACE"], ["宗师", "MASTER"], ["枪神", "LEGEND"]], ROMAN = ["III", "II", "I"];
  // the rank's name, as the rank page words it (tools/cloudsave-test.js compares it with the base game's)
  function tierName(rp, en) {
    rp = Math.max(0, Math.floor(+rp || 0));
    var t = Math.max(0, Math.min(6, Math.floor(rp / 300))), name = TIERS[t][en ? 1 : 0];
    return t === 6 ? name : name + " " + ROMAN[Math.min(2, Math.floor((rp - t * 300) / 100))];
  }
  function tier(rank) { return rank.games > 0 ? tierName(rank.rp, M.lang && M.lang() === "en") : T("还没打过计分赛", "Unranked"); }
  function when(ms) { if (!ms) return ""; var d = new Date(ms), z = function (n) { return ("0" + n).slice(-2); }; return z(d.getMonth() + 1) + "-" + z(d.getDate()) + " " + z(d.getHours()) + ":" + z(d.getMinutes()); }
  var CSS = [
    ".fm-cs{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin-top:18px}",
    ".fm-cs-card{position:relative;display:flex;flex-direction:column;gap:6px;padding:18px 18px 16px;background:#101a2a;border:1px solid rgba(242,235,220,.2);border-top:3px solid #2FE0CF}",
    ".fm-cs-card.dev{border-top-color:#FFD166}",
    ".fm-cs-k{font:800 12px/1 inherit;letter-spacing:.24em;color:rgba(242,235,220,.6);text-transform:uppercase}",
    ".fm-cs-who{font:600 14px/1.3 inherit;color:rgba(242,235,220,.78);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    ".fm-cs-t{margin-top:8px;font:900 30px/1.1 inherit;letter-spacing:.04em;color:#F2EBDC}",
    ".fm-cs-rp{font:700 15px/1.3 inherit;color:#2FE0CF;font-variant-numeric:tabular-nums}.fm-cs-card.dev .fm-cs-rp{color:#FFD166}",
    ".fm-cs-m{font-size:13.5px;line-height:1.5;color:rgba(242,235,220,.72);font-variant-numeric:tabular-nums}",
    ".fm-cs-more{position:absolute;right:12px;top:12px;padding:3px 8px;border:1px solid rgba(242,235,220,.4);color:rgba(242,235,220,.86);font:800 11px/1 inherit;letter-spacing:.16em}",
    ".fm-cs-card .fm-btn{margin-top:12px;width:100%}",
    ".fm-cs-f{margin-top:6px;font-size:12.5px;line-height:1.5;color:rgba(242,235,220,.55)}",
    "@media(max-width:640px){.fm-cs{grid-template-columns:1fr}}"
  ].join("");
  var cssDone = false;
  function card(cls, kicker, who, rank, stats, more, note, btn, act, foot) {
    return "<div class='fm-cs-card " + cls + "'>" + (more ? "<span class='fm-cs-more'>" + T("场次更多", "MORE MATCHES") + "</span>" : "") +
      "<span class='fm-cs-k'>" + kicker + "</span><span class='fm-cs-who'>" + M.esc(who) + "</span>" +
      "<span class='fm-cs-t'>" + M.esc(tier(rank)) + "</span>" +
      "<span class='fm-cs-rp'>" + M.fmt(T("段位分 {n}", "{n} RP"), { n: num(rank.rp) }) + "</span>" +
      "<span class='fm-cs-m'>" + M.fmt(T("计分 {a} 场 · 总场次 {b}", "{a} ranked · {b} matches"), { a: num(rank.games), b: num(stats.matches) }) + (note ? "<br>" + M.esc(note) : "") + "</span>" +
      "<button class='fm-btn' data-a='" + act + "'>" + btn + "</button><span class='fm-cs-f'>" + foot + "</span></div>";
  }
  function openChoose() {
    var a = acc(), cloud = S.ask;
    if (!a || !cloud || S.state !== "choose" || typeof document === "undefined") return;
    if (S.dlg) return;
    if (!cssDone) { M.css(CSS); cssDone = true; }
    var me = a.save(), name = M.account.name(), shown = cloud.rev + "|" + fpOf(me);
    var moreC = cloud.stats.matches > me.stats.matches, moreL = me.stats.matches > cloud.stats.matches;
    var html = "<h2>" + T("选一份段位", "Choose a Rank") + "<small>RANK SAVE</small></h2>" +
      "<p>" + M.fmt(T("账号「{n}」里已经有一份段位和战绩，这台设备上也有一份，两份不一样。选一份留在账号里，另一份不会被删掉。", "The account \"{n}\" already holds a rank and stats, and so does this device, and they differ. Pick the one the account keeps. The other one is not deleted."), { n: M.esc(name) }) + "</p>" +
      "<div class='fm-cs'>" +
      card("acc", T("账号里的", "On the account"), cloud.name || name, cloud.rank, cloud.stats, moreC, cloud.at ? M.fmt(T("保存于 {t}", "Saved {t}"), { t: when(cloud.at) }) : "", T("用账号里的", "Use the Account's"), "cloud",
        M.fmt(T("这台设备的那份留在本地账号「{n}」里，排位页可以切回去。", "This device's copy stays in the local account \"{n}\"; you can switch back on the rank page."), { n: M.esc(me.name) })) +
      card("dev", T("这台设备的", "On this device"), me.name, me.rank, me.stats, moreL, "", T("用这台设备的", "Use This Device's"), "local",
        T("账号里原来那份会留一份备份。你的其他设备下次打开游戏时也会问一次。", "The account's old copy is kept once as a backup. Your other devices will ask once too when they open the game.")) +
      "</div><div class='fm-row'><button class='fm-btn' data-a='later'>" + T("以后再说", "Decide Later") + "</button></div>";
    var dlg = S.dlg = M.modal(html, function () { if (S.dlg === dlg) S.dlg = null; });
    S.dlgKey = shown;
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("button"); if (!b) return;
      var act = b.dataset.a;
      if (act === "later") return dlg.close();
      if (act !== "cloud" && act !== "local") return;
      var r = choose(act, shown);
      dlg.close();
      if (r === "changed") { toast(T("两份存档刚刚有变化，请再看一眼", "The two saves changed just now. Take another look.")); if (S.state === "choose") openChoose(); return; }
      if (!r) return toast(T("现在换不了，回到主菜单后再试", "That cannot be done right now. Try again from the main menu."));
      M.sfx("buy_ok");
      if (act === "cloud") toast(T("已换成账号里的段位", "Now using the account's rank"));
    });
  }
  // The player's pick. shown = what the dialog showed when it was drawn: if either side changed since, nothing is done.
  // "cloud": the account's rank goes into a new local account, the device's own stays in the list.
  function choose(which, shown) {
    var a = acc(), cloud = S.ask;
    if (!a || !cloud || S.state !== "choose" || playing(a) || unusable(a)) return false;
    var me = a.save();
    if (shown != null && shown !== cloud.rev + "|" + fpOf(me)) return "changed";
    if (which === "local") { S.over = cloud.rev; up(a, S.raw, T("这台设备的段位已存进账号", "This device's rank is now saved to the account"), false); return true; }
    if (which !== "cloud") return false;
    var link = linkOf(links(), S.uid);
    return slot(a, cloud, link && link.id === me.id ? link.prev || me.id : me.id, cloud.name || me.name);
  }
  // one line for the account panel: { level: ok | ask | info, text, action, label }
  function status() {
    if (!M.account || !M.account.signedIn()) return null;
    if (S.state === "ok") return { level: "ok", text: T("段位、战绩、对局记录和僵尸纪录也存在这个账号里，换设备或换网址登录就能接着用。", "Your rank, stats, match history and zombie records are kept with this account too and follow you to other devices and addresses.") };
    if (S.state === "choose") return { level: "ask", text: T("段位还没有同步：账号里和这台设备上各有一份，需要你选一份。", "Your rank is not synced yet: the account and this device each hold one, and you need to pick."), action: "choose", label: T("选择段位", "Choose a Rank") };
    if (S.state === "other") return { level: "ask", text: T("现在用的是另一个本地账号，它的段位不会同步。", "Another local account is in use; its rank is not synced."), action: "back", label: T("切回账号的段位", "Back to the Account's Rank") };
    if (S.state === "tab") return { level: "info", text: T("游戏在另一个标签页里也开着，段位以那边为准。请刷新这个页面再继续。", "The game is open in another tab as well, and the rank follows that one. Reload this page to go on.") };
    if (S.state === "newer") return { level: "info", text: T("账号里的段位来自更新的游戏版本，请刷新页面。", "The account's rank comes from a newer version of the game. Reload the page.") };
    if (S.state === "none") return { level: "info", text: S.why === "bili" ? T("B 站身份的段位暂时不同步。", "The rank of a Bilibili identity is not synced yet.") : T("这个浏览器存不了段位，所以没有同步。", "This browser cannot store the rank, so it is not synced.") };
    return { level: "info", text: T("正在核对段位…", "Checking your rank…") };
  }
  function act(name) {
    if (name === "choose") { openChoose(); return true; }
    if (name === "back") {
      var a = acc(), link = linkOf(links(), S.uid); if (!a || !link || playing(a)) return false;
      var ok = false; S.busy = true; try { ok = a.switchTo(link.id); } catch (e) { ok = false; } S.busy = false;
      if (ok) now();
      return ok;
    }
    return false;
  }

  M.cloudsave = { signing: signing, enter: enter, pack: pack, pushed: pushed, missed: missed, plain: function () { S.plain = true; }, left: left, seen: function () { return S.seen; }, now: now, sync: sync, refresh: refresh, status: status, act: act, choose: choose, tick: tick, tierName: tierName, state: S };
  M.register({
    install: function () { if (!S.timer && root.setInterval) S.timer = root.setInterval(tick, 1500); },
    onMatchEnd: function () { if (S.seen) S.check = Date.now() + 1500; }
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
