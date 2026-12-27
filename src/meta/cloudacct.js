/*
 * src/meta/cloudacct.js - one player, one online account.
 *
 * The base game keeps its own "accounts" in this browser (rank points, placement,
 * history, basic statistics; localStorage faceoff.acct.v1). They had nothing to do
 * with the online account, so the same player had a different rank and name on every
 * computer. Here that save becomes part of the online account:
 *   - every online account has exactly one rank save, with an id made from its user id;
 *     signing in switches the base game to it, and the local account tools (new, switch,
 *     rename, import) are switched off;
 *   - it is sent with the rest of the progress (profiles.data.acct) after every change
 *     and read back on signing in and on every start; two copies that both went on are
 *     joined (cloudsave.js): the one with more matches, plus the matches only the other has;
 *   - the first online account used in a browser takes over the rank that browser had
 *     (once), so nobody loses progress; a second account starts from zero.
 * The public site also asks for an account before anything can be played (the gate). If
 * the account server cannot be reached (some host pages block it) there is a way in for
 * this visit only: nothing is saved and nothing counts for the rank. On localhost the
 * gate is off unless the address has ?gate, so tests can run without a server.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;
  var ADOPTED = "faceoff.acct.adopted", MAX = 28000, store = null;
  try { store = root.localStorage; } catch (e) {}
  var S = { id: "", uid: "", temp: false, gate: null, wrapped: null };
  function acc() { return M.ctx && M.ctx.account; }
  // the user id is not shown to other players: two short hashes of it
  function hash(s, h) { for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return ("0000000" + h.toString(16)).slice(-8); }
  function idFor(uid) { return "l:c" + hash(String(uid), 2166136261) + hash(String(uid) + "~", 40389); }
  function good(s) { return !!(s && typeof s === "object" && s.rank && typeof s.rank.rp === "number" && typeof s.rank.games === "number" && s.stats && Array.isArray(s.history)); }
  function better(a, b) { // the copy to keep
    if (!good(a)) return good(b) ? b : null;
    if (!good(b)) return a;
    var am = (a.stats.matches | 0) + (a.rank.games | 0), bm = (b.stats.matches | 0) + (b.rank.games | 0);
    if (am !== bm) return am > bm ? a : b;
    return (a.updatedAt || 0) >= (b.updatedAt || 0) ? a : b;
  }
  function same(a, b) { var f = function (s) { s = pack(s); delete s.updatedAt; return s; }; return !!(M.cloudsave && M.cloudsave.same(f(a), f(b))); }
  // the copy that is uploaded: without the match in progress, and short enough for the row.
  // rank.rp has to equal rank.base.rp plus all history deltas, so dropped entries go into the base.
  function pack(save) {
    var s = JSON.parse(JSON.stringify(save)); s.pending = null; delete s.chk;
    while (s.history.length && JSON.stringify(s).length > MAX) { var e = s.history.shift(); s.rank.base.rp += e.d || 0; if (s.curve.length > 60) s.curve.splice(0, s.curve.length - 60); }
    return s;
  }
  function snapshot() { var a = acc(); if (!a || !S.id || a.me().id !== S.id) return null; try { return pack(a.save()); } catch (e) { return null; } }

  // switch the base game to the rank save of this online account. `cloud` = the copy from the server;
  // with `joined` it already contains this browser's matches (cloudsave.js) and is taken as it is
  function enter(uid, name, cloud, joined) {
    var a = acc(); if (!a || !a.store || !uid || a.inMatch) return false;
    wrap(a);
    var id = idFor(uid), was = a.me().id, db = a.store, local = null, r;
    S.uid = uid;
    if (was === id) local = a.save();
    else if ((r = db.index()) && r.list.some(function (x) { return x.id === id; })) local = db.load(id).save;
    var best = joined && good(cloud) ? cloud : better(cloud, local), taken = "";
    try { taken = store ? store.getItem(ADOPTED) || "" : ""; } catch (e) {}
    if (!best && !taken && was.indexOf("l:c") !== 0 && was !== "l:signedout" && was.indexOf("l:temp") !== 0) best = a.save(); // what this browser had before accounts went online
    try { if (store && !taken) store.setItem(ADOPTED, id); } catch (e) {}
    var save;
    if (best) { save = JSON.parse(JSON.stringify(best)); if (!save.sk) save.sk = a.save().sk; }
    else save = db.create({ kind: "local", id: id, name: name });
    save.id = id; save.kind = "local"; save.bili = null; save.face = save.face || ""; save.pending = null; if (name) save.name = String(name).slice(0, 24);
    var keep = save.updatedAt; db.write(save, { rotate: false }); if (keep) save.updatedAt = keep;
    if (was === id) { if (best && best !== local && !(joined && local && same(best, local) && (!name || local.name === save.name))) { S.open = true; a.applyCloud(save); S.open = false; } else if (name && a.me().name !== save.name) { S.open = true; a.rename(save.name); S.open = false; } }
    else { S.open = true; a.switchTo(id); S.open = false; }
    S.id = id;
    return a.me().id === id;
  }
  // signed out: back to an empty, unnamed save, so the next player does not see this one's rank
  function leave() {
    var a = acc(); S.id = ""; S.uid = "";
    if (a && a.store && !a.inMatch) { S.open = true; try {
      var none = "l:signedout"; if (a.me().id !== none) { a.store.create({ kind: "local", id: none, name: T("未登录", "Not signed in") }); a.switchTo(none); }
    } catch (e) {} S.open = false; }
    gate();
  }
  // local account tools are off; Bilibili only contributes the picture; every change is uploaded
  function wrap(a) {
    if (S.wrapped === a) return; S.wrapped = a;
    ["createLocal", "switchTo", "rename", "applyImport", "applyBili"].forEach(function (k) {
      var f = a[k]; if (typeof f !== "function") return;
      a[k] = function () { if (S.id && !S.open) return k === "applyImport" ? { ok: false, reason: "cloud" } : false; return f.apply(a, arguments); };
    });
    // replace the save that is in use (a newer copy came from the server): go through another id and back
    a.applyCloud = function (save) { var t = a.store.create({ kind: "local", id: "l:swap", name: "-" }); a.switchTo(t.id); a.store.write(save, { rotate: false }); a.switchTo(save.id); a.store.markMerged(t.id, save.id); };
    var begin = a.beginMatch;
    a.beginMatch = function (o) { if (S.temp && o && !o.unscored) o.unscored = "offline"; return begin.apply(a, arguments); };
    a.on(function (ev) { if (S.id && M.account && M.account.signedIn()) M.account.touch(); });
  }

  // ---- the gate: an account is needed to play ---------------------------------------------
  function wanted() {
    try {
      var l = root.location, q = String(l.search || "");
      if (/[?&]gate\b/.test(q)) return true;
      return !/^(localhost|127\.0\.0\.1|\[::1\]|)$/.test(l.hostname);
    } catch (e) { return false; }
  }
  function gate() {
    if (!root.document || !M.account || S.gate || S.temp || !wanted() || M.account.signedIn()) return;
    S.gate = M.account.open({ gate: true, done: function () { S.gate = null; } });
  }
  function playTemp() {
    S.temp = true; if (acc()) wrap(acc());
    M.save = function () {};                                    // this visit only
    M.toast(T("临时进入：进度不保存，也不计段位分", "Just this visit: nothing is saved or ranked"), 6000);
  }
  M.cloud = { enter: enter, leave: leave, snapshot: snapshot, better: better, pack: pack, idFor: idFor, gate: gate, playTemp: playTemp, temp: function () { return S.temp; }, state: S };
  M.css(".fm-veil.fm-gate{background:rgba(7,10,18,.9)!important}html.fm-cloud .fo-menu [data-ra=new],html.fm-cloud .fo-menu [data-ra-sel=switch],html.fm-cloud .fo-menu [data-ra=rename],html.fm-cloud .fo-menu [data-ra=import]{display:none!important}");
  M.register({ install: function () {
    if (root.document && root.document.documentElement && root.document.documentElement.classList) root.document.documentElement.classList.add("fm-cloud");
    if (acc()) wrap(acc());
    // signed in already: use this account's rank at once; the server's copy follows (account.js)
    var s = M.account && M.account.state.session; if (s) { try { enter(s.uid, s.name, null); } catch (e) {} }
    gate();
  } });
})(typeof globalThis !== "undefined" ? globalThis : window);
