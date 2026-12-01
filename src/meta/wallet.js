/*
 * src/meta/wallet.js - shells (弹壳): a cosmetic-only currency.
 * Earned by the daily sign-in, by finishing matches and by finishing the
 * tutorials; spent on gun paints (skins.js). It never buys anything that changes
 * how a gun shoots. Stored in this browser only.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;
  var SIGN = { base: 50, step: 10, max: 120 };          // day 1 = 50, +10 per consecutive day, capped
  var MATCH = { win: 40, loss: 15, draw: 25, zombieWave: 12, zombieKills: 4, cap: 400, tutorial: 150 };

  function add(n, why) {
    n = Math.max(0, Math.round(n)); if (!n) return 0;
    M.data.shells += n; M.data.earned += n; M.save();
    M.toast("+" + n + " " + T("弹壳", "shells") + (why ? " · " + why : ""));
    if (M.menu && M.menu.refresh) M.menu.refresh();
    return n;
  }
  function spend(n) { if (M.data.shells < n) return false; M.data.shells -= n; M.save(); if (M.menu && M.menu.refresh) M.menu.refresh(); return true; }

  // ---- daily sign-in ---------------------------------------------------------
  function yesterday() { var d = new Date(Date.now() - 864e5); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function canSign() { return M.data.sign.last !== M.today(); }
  function nextReward() {
    var s = M.data.sign, streak = s.last === yesterday() ? s.streak + 1 : 1;
    return { streak: streak, amount: Math.min(SIGN.max, SIGN.base + SIGN.step * (streak - 1)) };
  }
  function signIn() {
    if (!canSign()) { M.toast(T("今天已经签到过了，明天再来", "Already signed in today")); return false; }
    var r = nextReward(), s = M.data.sign;
    s.streak = r.streak; s.last = M.today(); s.total = (s.total || 0) + 1; M.save();
    M.sfx("buy_ok");
    add(r.amount, M.fmt(T("连续签到第 {n} 天", "day {n} streak"), { n: r.streak }));
    return true;
  }

  // ---- match rewards ----------------------------------------------------------
  var paid = null; // one payout per match
  function bind(ctx) {
    var ev = ctx.sim && ctx.sim.events; if (!ev || !ev.on) return;
    var token = (paid = {});
    function once(fn) { return function (e) { if (paid !== token || token.done) return; if (ctx.spectate || ctx.params.has("auto")) return; token.done = true; fn(e || {}); }; }
    ev.on("match:end", once(function (e) {
      if (ctx.gameMode === "zombie") return; // zombie runs pay on zombie:end
      var me = M.me(), team = me ? me.team : 0;
      var won = e.winnerTeam === team, draw = e.winnerTeam === null || e.winnerTeam === undefined;
      add(draw ? MATCH.draw : won ? MATCH.win : MATCH.loss, draw ? T("平局", "draw") : won ? T("对局胜利", "match won") : T("打完一局", "match played"));
    }));
    ev.on("zombie:end", once(function (e) {
      var base = (e.wave || 0) * MATCH.zombieWave + Math.floor((e.kills || 0) / MATCH.zombieKills);
      var n = Math.min(MATCH.cap, Math.round(base * (e.shellMul || 1)));
      add(n, M.fmt(T("撑到第 {w} 波", "reached wave {w}"), { w: e.wave || 0 }));
    }));
  }

  // ---- unified profile save code (export / import) ---------------------------
  var REC_Z_KEY = "fo.zombie.records.v1";
  function fnv(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(16).padStart(8, "0");
  }
  function b64enc(s) {
    if (typeof btoa === "function") return btoa(unescape(encodeURIComponent(s)));
    return Buffer.from(s, "utf8").toString("base64");
  }
  function b64dec(s) {
    if (typeof atob === "function") return decodeURIComponent(escape(atob(s)));
    return Buffer.from(s, "base64").toString("utf8");
  }
  function exportCode() {
    var zRec = {};
    try { zRec = JSON.parse(root.localStorage.getItem(REC_Z_KEY) || "{}"); } catch (e) { zRec = {}; }
    var raw = JSON.stringify({ v: 2, meta: M.data, zombie: zRec });
    return "FO2:" + fnv(raw) + ":" + b64enc(raw);
  }
  function importCode(code) {
    try {
      var s = String(code || "").trim();
      var parts = s.split(":");
      if (parts.length !== 3 || parts[0] !== "FO2") return { ok: false, reason: "format" };
      var raw = b64dec(parts[2]);
      if (fnv(raw) !== parts[1]) return { ok: false, reason: "checksum" };
      var parsed = JSON.parse(raw);
      if (!parsed || parsed.v !== 2 || !parsed.meta || typeof parsed.meta !== "object") return { ok: false, reason: "schema" };
      var m = parsed.meta;
      if (typeof m.shells === "number") M.data.shells = Math.max(0, Math.round(m.shells));
      if (typeof m.earned === "number") M.data.earned = Math.max(0, Math.round(m.earned));
      if (m.sign && typeof m.sign === "object") M.data.sign = m.sign;
      if (Array.isArray(m.paints)) M.data.paints = m.paints.indexOf("stock") >= 0 ? m.paints : ["stock"].concat(m.paints);
      if (m.equip && typeof m.equip === "object") M.data.equip = m.equip;
      if (m.tut && typeof m.tut === "object") M.data.tut = m.tut;
      if (m.career && typeof m.career === "object") M.data.career = m.career;
      if (m.contracts && typeof m.contracts === "object") M.data.contracts = m.contracts;
      if (m.telemetry && typeof m.telemetry === "object") M.data.telemetry = m.telemetry;
      if (m.loadouts && typeof m.loadouts === "object") M.data.loadouts = m.loadouts;
      if (m.profiles && typeof m.profiles === "object") M.data.profiles = m.profiles;
      if (m.aimview && typeof m.aimview === "object") M.data.aimview = m.aimview;
      if (m.perf && typeof m.perf === "object") M.data.perf = m.perf;
      if (m.combatux && typeof m.combatux === "object") M.data.combatux = m.combatux;
      if (typeof m.touchSens === "number") M.data.touchSens = m.touchSens;
      if (Array.isArray(m.knives)) M.data.knives = m.knives;
      if (typeof m.knife === "string") M.data.knife = m.knife;
      if (m.gfx === "real" || m.gfx === "toon") M.data.gfx = m.gfx;
      if (m.ink === "full" || m.ink === "thin" || m.ink === "off") M.data.ink = m.ink;
      M.save();
      if (parsed.zombie && typeof parsed.zombie === "object") {
        try { root.localStorage.setItem(REC_Z_KEY, JSON.stringify(parsed.zombie)); } catch (e2) {}
      }
      if (M.gfx && M.gfx.apply) { try { M.gfx.apply(); } catch (e4) {} }
      if (M.skins && M.skins.refresh) { try { M.skins.refresh(); } catch (e3) {} }
      if (M.menu && M.menu.refresh) M.menu.refresh();
      return { ok: true };
    } catch (e) { return { ok: false, reason: "parse" }; }
  }
  function openSync() {
    var code = exportCode();
    var dlg = M.modal(
      "<h2>" + T("档案备份 / 恢复", "Profile Save Code") + "<small>SYNC</small></h2>" +
      "<p>" + T("复制下方存档码可备份弹壳、涂装、生涯战绩与僵尸纪录；在另一台设备粘贴即可恢复。", "Copy this code to back up your shells, gun paints, career stats, and Zombie records; paste it on another browser to restore.") + "</p>" +
      "<textarea class='fm-sync-out' readonly></textarea>" +
      "<div class='fm-row' style='margin-top:8px'><button class='fm-btn pri' data-a='copy'>" + T("复制存档码", "Copy Save Code") + "</button></div>" +
      "<p style='margin-top:14px'>" + T("粘贴存档码以恢复：", "Paste a Save Code to restore:") + "</p>" +
      "<textarea class='fm-sync-in' placeholder='FO2:...'></textarea>" +
      "<div class='fm-row'><button class='fm-btn pri' data-a='load'>" + T("恢复档案", "Restore Profile") + "</button><button class='fm-btn' data-a='close'>" + T("关闭", "Close") + "</button></div>"
    );
    var taOut = dlg.box.querySelector(".fm-sync-out"), taIn = dlg.box.querySelector(".fm-sync-in");
    taOut.value = code;
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      var a = b.dataset.a;
      if (a === "copy") {
        taOut.select();
        try { navigator.clipboard.writeText(taOut.value); } catch (err) {}
        M.toast(T("存档码已复制", "Save code copied"));
      } else if (a === "load") {
        var res = importCode(taIn.value);
        if (res.ok) { M.toast(T("档案已恢复！", "Profile restored!")); dlg.close(); }
        else M.toast(T("存档码无效或已损坏", "Invalid or corrupted save code"));
      } else if (a === "close") dlg.close();
    });
  }

  M.wallet = { add: add, spend: spend, canSign: canSign, nextReward: nextReward, signIn: signIn, exportCode: exportCode, importCode: importCode, openSync: openSync, SIGN: SIGN, MATCH: MATCH };
  M.register({ onMatchStart: bind });
})(typeof globalThis !== "undefined" ? globalThis : window);
