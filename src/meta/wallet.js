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

  M.wallet = { add: add, spend: spend, canSign: canSign, nextReward: nextReward, signIn: signIn, SIGN: SIGN, MATCH: MATCH };
  M.register({ onMatchStart: bind });
})(typeof globalThis !== "undefined" ? globalThis : window);
