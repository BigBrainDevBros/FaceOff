/*
 * src/meta/rank.js - the rank is kept by the server.
 *
 * The base game works out rank points in the browser, and cloudacct.js uploads the result
 * with the rest of the save. A player could write any rank into that save. With
 * tools/rank.sql in the database the rank of a signed-in account lives in a table no
 * browser can write, and this file is the game's side of it:
 *   - when a ranked match starts, the server is told (fo_rank_begin); when it ends, the
 *     server is told how (fo_rank_finish) and works out the points with the same rules;
 *   - the server's rank is then copied over the one in the save, after every answer and
 *     every time the save comes back from another device. The copy in the save is only
 *     what the menus show (and what an older version of the page reads): editing it
 *     changes nothing, the next answer overwrites it;
 *   - online, a match counts only when both players are signed in and both told the
 *     server; a win is paid when the other side confirms it, or says nothing for six hours.
 * Never told to the server, so never ranked: practice, rooms, the developer auto mode,
 * a visit without an account, a match against the same account, zombie mode.
 * If the database does not have those functions yet (or they were taken out again),
 * everything works the old way: the answer says so and this file does nothing.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;
  var FLAG = "faceoff.rank.on";                          // uid whose rank is known to be on the server
  var OPEN = "faceoff.rank.open";                        // the ranked match in progress (survives a reload)
  var QUEUE = "faceoff.rank.queue";                      // results the server has not confirmed yet
  var FIELDS = ["rp", "mmr", "peak", "placed", "shield", "floorLosses", "games"];
  var POLLS = [3000, 10000, 30000, 90000, 200000];       // after a win that waits for the other side
  var R = { on: false, uid: "", rank: null, cur: null, queue: [], busy: false, syncing: null, last: 0, wrapped: null, later: false, polls: [], fixes: [], told: {}, retry: null, asked: 0, got: 0, firsts: 0, misses: 0, resync: null };

  function store() { try { return root.localStorage; } catch (e) { return null; } }
  function get(k) { try { return JSON.parse(store().getItem(k) || "null"); } catch (e) { return null; } }
  function put(k, v) { try { if (v == null) store().removeItem(k); else store().setItem(k, JSON.stringify(v)); } catch (e) {} }
  function acc() { return M.ctx && M.ctx.account; }
  function uid() { return M.account && M.account.signedIn() ? M.account.uid() : ""; }
  function temp() { return !!(M.cloud && M.cloud.temp && M.cloud.temp()); }
  function active() { return R.on && !!R.uid && uid() === R.uid && !temp(); }
  function later(f, ms) { return root.setTimeout ? root.setTimeout(f, ms) : 0; }
  function rpc(fn, args) { return M.account.rpc(fn, args).then(function (r) { return r || { ok: false }; }, function () { return { ok: false, net: true }; }); }
  // the developer auto mode plays by itself: nothing it does may reach the rank
  function auto() {
    try { if (root.BB && root.BB.dev && typeof root.BB.dev.isAutoActive === "function" && root.BB.dev.isAutoActive("faceoff")) return true; } catch (e) {}
    try { return /[?&]auto\b/.test(String(root.location.search || "")); } catch (e) { return false; }
  }
  function note(text, ms) { try { M.toast(text, ms || 6000); } catch (e) {} }

  // ---- the server's rank over the one in the save ----------------------------------------------
  function clean(r) {
    if (!r || typeof r !== "object") return null;
    var o = {}, ok = true;
    FIELDS.forEach(function (k) { var v = +r[k]; if (!isFinite(v)) ok = false; o[k] = k === "mmr" ? Math.round(v * 10) / 10 : Math.round(v); });
    if (!ok || o.rp < 0 || o.mmr < 400 || o.mmr > 3000 || o.placed < 0 || o.placed > 5) return null;
    o.waiting = r.waiting | 0; o.last = Array.isArray(r.last) ? r.last : [];
    return o;
  }
  // history lines of matches the server has settled show the server's points
  function fix(save) {
    var done = {}, changed = false;
    (R.rank.last || []).forEach(function (m) { if (m && m.key && (m.state === "done" || m.state === "void" || m.state === "wait")) done[m.key] = m; });
    save.history.forEach(function (e) {
      var m = e && e.mode === "net" && e.key ? done[e.key] : null, f = null, i;
      for (i = 0; !m && i < R.fixes.length; i++) if (R.fixes[i].t === e.t && R.fixes[i].mode === e.mode) f = R.fixes[i];
      m = m || f; if (!m) return;
      var d = m.state === "done" ? m.d | 0 : 0;
      if (e.d !== d) { if (m.state !== "done") e.rp = Math.max(0, (e.rp | 0) - (e.d | 0)); e.d = d; changed = true; }
      if (m.state === "done" && typeof m.rp === "number" && e.rp !== m.rp) { e.rp = m.rp; changed = true; }
      if (m.state === "void" && e.tag !== "none") { e.tag = "none"; changed = true; }
      if (m.state === "wait" && e.tag) { e.tag = ""; changed = true; }
    });
    return changed;
  }
  function overlay() {
    var a = acc(), c = M.cloud && M.cloud.state;
    if (!active() || !R.rank || !a || !a.store || !c || !c.id) return false;
    if (a.inMatch) { R.later = true; return false; }
    if (a.me().id !== c.id) return false;
    R.later = false;
    var save = JSON.parse(JSON.stringify(a.save())), r = save.rank, differs = false;
    if (save.pending) return false;
    FIELDS.forEach(function (k) { if (r[k] !== R.rank[k]) { r[k] = R.rank[k]; differs = true; } });
    if (fix(save)) differs = true;
    // the save has to add up: rank.rp = rank.base.rp + every history line
    var sum = save.history.reduce(function (n, e) { return n + (e.d || 0); }, 0);
    if (!r.base || typeof r.base !== "object") r.base = { rp: 0, seq: 0 };
    if (r.base.rp !== r.rp - sum) { r.base.rp = r.rp - sum; differs = true; }
    if (!differs) return true;
    if (save.curve && save.curve.length && save.curve[save.curve.length - 1][1] !== r.rp) save.curve[save.curve.length - 1][1] = r.rp;
    c.open = true;
    try {
      if (typeof a.applyCloud === "function") a.applyCloud(save);
      else { var live = a.save(); live.rank = save.rank; live.history = save.history; live.curve = save.curve; a.store.write(live, { rotate: false }); }
    } catch (e) { if (root.console) root.console.warn("[rank] overlay", e); }
    c.open = false;
    try { if (M.menu && M.menu.refresh) M.menu.refresh(); } catch (e) {}
    return true;
  }
  // asked: the number of the request this answer belongs to. An answer to an older request than the
  // one already shown is out of date (two requests can cross) and is dropped.
  function take(rank, asked) {
    rank = clean(rank); if (!rank) return false;
    if (asked && asked < R.got) return false;
    if (asked) R.got = asked;
    var was = R.rank; R.rank = rank;
    settled(was);
    overlay();
    if (!rank.waiting) stopPolls();
    return true;
  }
  // a win that was waiting has been decided: say so once
  function settled(was) {
    if (!was) return;
    var waiting = {}; (was.last || []).forEach(function (m) { if (m && m.state === "wait") waiting[m.match] = 1; });
    (R.rank.last || []).forEach(function (m) { if (m && waiting[m.match] && m.state !== "wait") outcome(m, true); });
  }
  function outcome(m, late) {
    if (!m || !m.match || R.told[m.match]) return;
    if (m.state === "wait") return;
    R.told[m.match] = 1;
    var d = m.d | 0;
    if (m.state === "done") { if (late) note(M.fmt(T("上一局已确认：段位分 {d}", "Last match confirmed: {d} rank points"), { d: (d > 0 ? "+" : "") + d })); return; }
    var why = { fast: T("这局结束得太快，服务器没有计分", "That match ended too quickly: the server did not count it"),
      dispute: T("双方上报的结果对不上，这局不计段位分", "The two sides reported different results: no rank points"),
      unpaired: T("对方没有在服务器登记这局（可能是旧版本或没登录），段位不变", "The other player did not register this match (old version or not signed in): rank unchanged"),
      unconfirmed: T("对方一直没有确认，这局不计段位分", "The other player never confirmed: no rank points"),
      "other-void": T("对方那边的这局被作废了，段位不变", "The match was thrown out on the other side: rank unchanged"),
      expired: T("这局上报得太晚，服务器没有计分", "That match was reported too late: the server did not count it") }[m.note];
    if (why) note(why, 7000);
  }

  // ---- asking the server ----------------------------------------------------------------------------
  // the rank of this account. The first time for an account in this browser the save is sent first,
  // because the server starts from the rank it finds in the uploaded save.
  function sync(force) {
    var id = uid();
    if (!id || temp() || !M.account.rpc) return Promise.resolve(false);
    if (R.syncing) return R.syncing;
    if (!force && R.on && Date.now() - R.last < 5000) { overlay(); return Promise.resolve(true); }
    var first = get(FLAG) !== id, asked = 0;
    var go = first && M.account.push ? Promise.resolve().then(function () { return M.account.push(); }).then(null, function () { return false; }) : Promise.resolve(true);
    R.syncing = go.then(function (sent) {
      // the very first time the server takes the rank from the uploaded save, so the save has to be there
      if (first && sent !== true && R.firsts < 3) { R.firsts++; return { ok: false, wait: 20000 }; }
      asked = ++R.asked;
      return rpc("fo_rank", {});
    }).then(function (r) {
      R.syncing = null;
      if (uid() !== id) return false;
      if (r.missing) { off(); return false; }
      var b = r.body;
      if (!r.ok || !b || !b.ok) {                           // not reached: ask again in a while, a few times
        if (r.wait) resync(r.wait);
        else if (R.misses < 5) resync([15000, 60000, 120000, 240000, 480000][R.misses++]);
        return false;
      }
      R.on = true; R.uid = id; R.last = Date.now(); R.firsts = 0; R.misses = 0; put(FLAG, id);
      take(b.rank, asked);
      flush();
      return true;
    }, function () { R.syncing = null; return false; });
    return R.syncing;
  }
  function resync(ms) { if (R.resync) return; R.resync = later(function () { R.resync = null; if (uid()) sync(true); }, ms); }
  // the database has no rank functions (any more): the old way
  function off() { R.on = false; R.rank = null; R.queue = []; put(FLAG, null); put(QUEUE, null); put(OPEN, null); stopPolls(); }
  function stopPolls() { R.polls.forEach(function (t) { try { root.clearTimeout(t); } catch (e) {} }); R.polls = []; }
  function poll() { stopPolls(); POLLS.forEach(function (ms) { R.polls.push(later(function () { if (active() && R.rank && R.rank.waiting) sync(true); }, ms)); }); }

  // ---- a match starts --------------------------------------------------------------------------------
  function key(k) { return String(k || "").replace(/[^A-Za-z0-9:_.-]/g, "_").slice(0, 80); }
  function ticket() { try { var p = M.anticheat && M.anticheat.peer && M.anticheat.peer(); return (p && p.peerTicket) || ""; } catch (e) { return ""; } }
  // the other player's ticket arrives a moment after the link (anticheat.js)
  function waitTicket(cur) {
    return new Promise(function (done) {
      var n = 0;
      (function look() { var t = ticket(); if (t || ++n > 32 || R.cur !== cur) return done(t); later(look, 250); })();
    });
  }
  function begin(cur, again) {
    var args = cur.mode === "net" ? { p_mode: "net", p_ticket: cur.ticket, p_key: cur.key } : { p_mode: "bot", p_difficulty: cur.difficulty };
    return rpc("fo_rank_begin", args).then(function (r) {
      var b = r.body;
      if (r.missing) { off(); cur.none = "off"; return ""; }
      if (r.ok && b && b.ok && b.match) { cur.id = String(b.match); if (R.cur === cur) put(OPEN, { uid: R.uid, match: cur.id, mode: cur.mode, key: cur.key }); return cur.id; }
      if (!again && r.ok && b && b.error === "sync") return sync(true).then(function () { return begin(cur, true); });
      if (!again && !r.ok) return new Promise(function (done) { later(function () { done(begin(cur, true)); }, 1500); });
      cur.none = (b && b.error) || "net";
      return "";
    });
  }
  function started(o) {
    R.cur = null; put(OPEN, null);
    var a = acc(), p = a && a.save().pending;
    if (!p) return;
    if (!active() || p.unscored || (p.mode !== "net" && p.mode !== "bot")) return;
    var cur = R.cur = { mode: p.mode, key: key(p.key), difficulty: p.difficulty || "", id: "", none: "", ticket: "" };
    if (cur.mode === "net") cur.p = waitTicket(cur).then(function (t) { if (!t) { cur.none = "ticket"; return ""; } cur.ticket = t; return begin(cur); });
    else cur.p = begin(cur);
  }

  // ---- a match ends ----------------------------------------------------------------------------------
  function ended(cur, res) {
    R.cur = null; put(OPEN, null);
    var e = res && res.entry, claim;
    if (!cur) {                                          // not registered: whatever the browser worked out does not stand
      if (!active() || !res) return;
      if (e && res.scored) { R.fixes.push({ t: e.t || 0, mode: e.mode, state: "void" }); if (e.d) note(T("这局没能在服务器登记，不计段位分", "This match could not be registered with the server: no rank points"), 7000); }
      later(function () { overlay(); }, 0);
      return;
    }
    if (!res) return;
    if (res.voided || !e) claim = { res: "void", mine: 0, theirs: 0, why: "end", t: 0 };
    else {
      var thrown = !res.scored && (res.reason === "cheat" || res.reason === "peercheat");
      var sc = e.score || [0, 0], why = res.why === "forfeit" || res.why === "drop" || res.why === "peer-left" ? res.why : e.why === "end" ? "end" : "forfeit";
      claim = { res: thrown ? "void" : e.res, mine: sc[0] | 0, theirs: sc[1] | 0, why: why, t: e.t || 0 };
    }
    claim.mode = cur.mode; claim.key = cur.key; claim.uid = R.uid; claim.local = e && res.scored ? e.d | 0 : 0; claim.tries = 0; claim.at = Date.now();
    Promise.resolve(cur.p).then(function (id) {
      if (!id) {                                         // the server never heard of this match: it does not count
        if (cur.none !== "off" && e && res.scored) note(cur.none === "ticket" ? T("对方没有登录或没通过验证，这局不计段位分", "The other player is not signed in or not verified: no rank points")
          : cur.none === "rate" ? T("排位打得太频繁了，这局不计段位分，过一会儿再来", "Too many ranked matches in an hour: this one does not count")
          : cur.none === "banned" ? T("这个账号不能打排位", "This account cannot play ranked")
          : T("这局没能在服务器登记，不计段位分", "This match could not be registered with the server: no rank points"), 7000);
        if (active()) { R.fixes.push({ t: claim.t, mode: claim.mode, state: "void" }); overlay(); }
        return;
      }
      claim.match = id; R.queue.push(claim); put(QUEUE, R.queue);
      flush();
    });
  }
  // send what is waiting, one at a time; what cannot be sent now is kept for later
  function flush() {
    if (R.busy || !R.queue.length || !active()) return;
    var c = R.queue[0];
    if (c.uid !== R.uid) { R.queue.shift(); put(QUEUE, R.queue.length ? R.queue : null); return flush(); }
    R.busy = true;
    var asked = ++R.asked;
    rpc("fo_rank_finish", { p_match: c.match, p_res: c.res, p_mine: c.mine, p_theirs: c.theirs, p_why: c.why }).then(function (r) {
      R.busy = false;
      var b = r.body;
      if (r.missing) { off(); return; }
      if (R.queue[0] !== c || R.uid !== c.uid) { flush(); return; }      // the account changed while the answer was on its way
      if (!r.ok || !b || b.error === "auth") {
        c.tries = (c.tries | 0) + 1;
        // no line or no session: keep it (the server gives a match six hours). An answer that is an
        // error is not going to get better: a few tries, then let it go
        var keep = r.net || r.auth || (b && b.error === "auth") ? Date.now() - (c.at || 0) < 6 * 3600000 : c.tries < 5;
        if (keep) { put(QUEUE, R.queue); again(Math.min(60000, 4000 * c.tries)); return; }
        // given up: the server will not count it, so the line the browser wrote does not stand
        if (c.t) { R.fixes.push({ t: c.t, mode: c.mode, state: "void" }); if (c.local) note(T("这局没能报到服务器，不计段位分", "This match could not be reported to the server: no rank points"), 7000); later(function () { overlay(); }, 0); }
      }
      R.queue.shift(); put(QUEUE, R.queue.length ? R.queue : null);
      if (r.ok && b && b.state) {
        var m = { match: c.match, key: c.mode === "net" ? c.key : "", state: b.state, d: b.d | 0, note: b.note || "", rp: b.rank && b.state === "done" ? b.rank.rp : undefined };
        if (c.t && (b.state === "done" || b.state === "void")) { R.fixes.push({ t: c.t, mode: c.mode, state: b.state, d: m.d, rp: m.rp }); if (R.fixes.length > 20) R.fixes.shift(); }
        if (b.state === "wait") { note(T("这局的段位分要等对方那边确认，确认后自动到账", "The rank points of this match wait for the other side to confirm"), 6000); poll(); }
        else outcome(m, false);
        if (b.state === "done" && !b.again && m.d !== (c.local | 0)) note(M.fmt(T("服务器结算的段位分：{d}", "Rank points as the server counted them: {d}"), { d: (m.d > 0 ? "+" : "") + m.d }), 6000);
      }
      if (r.ok && b && b.rank) { R.last = Date.now(); take(b.rank, asked); }
      flush();
    });
  }
  function again(ms) { if (R.retry) return; R.retry = later(function () { R.retry = null; flush(); }, ms); }

  // ---- wiring ----------------------------------------------------------------------------------------
  function wrap(a) {
    if (!a || R.wrapped === a || typeof a.beginMatch !== "function") return;
    R.wrapped = a;
    var b = a.beginMatch, f = a.finishMatch, ab = a.abandon;
    a.beginMatch = function (o) { try { if (o && !o.unscored && auto()) o.unscored = "auto"; } catch (e) {} var r = b.apply(a, arguments); try { started(o); } catch (e) { if (root.console) root.console.warn("[rank] begin", e); } return r; };
    a.finishMatch = function () { var cur = R.cur, had = !!a.save().pending, r = f.apply(a, arguments); try { if (had) ended(cur, r); } catch (e) { if (root.console) root.console.warn("[rank] finish", e); } return r; };
    if (typeof ab === "function") a.abandon = function () { var cur = R.cur, had = !!a.save().pending, r = ab.apply(a, arguments); try { if (had) ended(cur, r); } catch (e) { if (root.console) root.console.warn("[rank] abandon", e); } return r; };
  }
  // the page was closed in the middle of a ranked match: the base game enters it as a forfeit on
  // the next start (or throws it out when it was too short). Tell the server the same.
  function resume(id) {
    var o = get(OPEN), q = get(QUEUE), a = acc();
    put(OPEN, null);
    if (Array.isArray(q)) R.queue = q.filter(function (c) { return c && c.uid === id && c.match; });
    var s = a && a.startupResult, e = s && s.entry, sc = (e && e.score) || [0, 0];
    if (!o || o.uid !== id || !o.match) { if (e && s.scored) R.fixes.push({ t: e.t || 0, mode: e.mode, state: "void" }); return; }   // a forfeit of a match the server never had
    var mine = e && e.mode === o.mode && (o.mode !== "net" || key(e.key) === o.key);
    R.queue.push(mine ? { uid: id, match: o.match, mode: o.mode, key: o.key, res: e.res, mine: sc[0] | 0, theirs: sc[1] | 0, why: "forfeit", t: e.t || 0, local: s.scored ? e.d | 0 : 0, tries: 0, at: Date.now() }
      : { uid: id, match: o.match, mode: o.mode, key: o.key, res: "void", mine: 0, theirs: 0, why: "end", t: 0, local: 0, tries: 0, at: Date.now() });
    put(QUEUE, R.queue);
  }
  function entered(id) {
    if (!id) return;
    wrap(acc());
    if (R.uid !== id) { R.uid = id; R.rank = null; R.on = get(FLAG) === id; R.last = 0; R.queue = []; R.fixes = []; R.told = {}; R.got = R.asked; R.firsts = 0; R.misses = 0; resume(id); }
    else if (R.rank) overlay();                          // the save came back from the server or another device
    later(function () { sync(); }, 0);
  }
  function left() { R.uid = ""; R.rank = null; R.on = false; R.cur = null; R.queue = []; R.got = R.asked; stopPolls(); }

  M.rank = { sync: sync, server: function () { return active(); }, state: R };
  M.register({
    install: function () {
      if (!M.account || !M.cloud) return;
      var enter = M.cloud.enter, leave = M.cloud.leave;
      M.cloud.enter = function (id) { var r = enter.apply(M.cloud, arguments); try { entered(id); } catch (e) { if (root.console) root.console.warn("[rank] enter", e); } return r; };
      M.cloud.leave = function () { try { left(); } catch (e) {} return leave.apply(M.cloud, arguments); };
      wrap(acc());
      if (uid()) entered(uid());
      if (root.document && root.document.addEventListener) root.document.addEventListener("visibilitychange", function () {
        if (root.document.visibilityState !== "hidden" && uid() && Date.now() - R.last > 60000 && !(acc() && acc().inMatch)) sync();
      });
    },
    onMatchStart: function (ctx) { wrap(ctx && ctx.account); },
    onMatchEnd: function () { if (R.later) later(function () { overlay(); }, 0); }
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
