/*
 * src/zombie/client/daily.js - daily challenge page, start, local results and the
 * share text. The rules of the day come from src/zombie/daily.js (same for everyone).
 */
(function (Z) {
  "use strict";
  var L = Z.lib.L, T = Z.lib.T, KEY = "fo.zombie.daily.v1";

  function load() { try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) { return {}; } }
  function save(r) { try { localStorage.setItem(KEY, JSON.stringify(r)); } catch (e) { /* private mode */ } }

  function openPage() {
    var U = Z.ui, d = Z.daily.today(), m = Z.daily.mod(d.mod), rec = load(), mine = rec[d.date];
    var p = U.panel("zb-daily");
    var past = Object.keys(rec).sort().reverse().slice(0, 7);
    p.innerHTML = "<h2>" + T(L("每日挑战", "DAILY CHALLENGE")) + "<small>" + d.date + " " + T(L("北京时间", "Beijing time")) + "</small></h2>" +
      "<p>" + T(L("今天所有人打同一局：同一张图、同一个种子、同一套改装选项。", "Everybody plays the same run today: same map, same seed, same mod offers.")) + "</p>" +
      "<h3>" + T(L("今日规则", "TODAY")) + "</h3><p><b style='color:#ffd166'>" + U.esc(T(m.name)) + "</b> · " + U.esc(T(m.desc)) + " · " + T(L("列车", "Train")) + "</p>" +
      "<h3>" + T(L("今日最好成绩", "YOUR BEST TODAY")) + "</h3><p>" + (mine ? T(L("第 {w} 波 · {k} 杀 · 尝试 {n} 次", "Wave {w} · {k} kills · {n} tries"), { w: mine.wave, k: mine.kills, n: mine.tries }) : T(L("还没打过", "Not played yet"))) + "</p>" +
      (past.length ? "<h3>" + T(L("最近 7 天", "LAST 7 DAYS")) + "</h3><table class='zb-tbl'>" + past.map(function (k) { return "<tr><td>" + k + "</td><td>" + U.esc(T(Z.daily.mod(rec[k].mod).name)) + "</td><td>" + T(L("第 {w} 波", "wave {w}"), { w: rec[k].wave }) + "</td><td>" + rec[k].kills + "</td></tr>"; }).join("") + "</table>" : "") +
      "<div class='zb-row' style='margin-top:16px'><button class='zb-btn zb-go'>" + T(L("开始今日挑战", "Play today's run")) + "</button><button class='zb-btn zb-back'>" + T(L("返回", "Back")) + "</button></div>";
    p.querySelector(".zb-go").onclick = function () { U.closePanel(); startToday(); };
    p.querySelector(".zb-back").onclick = function () { U.openLobby(); };
  }

  function startToday() {
    var d = Z.daily.today();
    return Z.client.start({ mapId: d.map, seed: d.seed, daily: d, bot: false });
  }

  function onMatchStart(ctx, run) {
    if (!run || !run.daily || !ctx.sim || !ctx.sim.state.zm) return;
    Z.daily.apply(ctx.sim, run.daily);
    var m = Z.daily.mod(run.daily.mod);
    setTimeout(function () { Z.ui.announce(T(L("每日挑战", "DAILY CHALLENGE")), T(m.name) + " · " + T(m.desc), false, 3200); }, 400);
  }

  function onEnd(ctx, e, info) {
    var zm = ctx.sim.state.zm;
    if (!zm.daily) return info;
    var rec = load(), k = zm.daily.date, me = ctx.local ? ctx.local() : ctx.sim.state.players[0], ps = zm.pl[me ? me.id : 0];
    var cur = rec[k] || { tries: 0, wave: 0, kills: 0, mod: zm.daily.mod };
    cur.tries++;
    var better = e.wave > cur.wave || (e.wave === cur.wave && ps.kills > cur.kills);
    if (better) { cur.wave = e.wave; cur.kills = ps.kills; }
    rec[k] = cur;
    // keep 60 days
    Object.keys(rec).sort().slice(0, -60).forEach(function (x) { delete rec[x]; });
    save(rec);
    var m = Z.daily.mod(zm.daily.mod);
    info = info || {};
    info.record = better;
    info.share = T(L("FaceOff 僵尸模式 每日挑战 {d}（{m}）：第 {w} 波，{k} 杀，爆头率 {h}%", "FaceOff Zombies daily {d} ({m}): wave {w}, {k} kills, {h}% headshots"),
      { d: k, m: T(m.name), w: e.wave, k: ps.kills, h: ps.kills ? Math.round(ps.hs / ps.kills * 100) : 0 });
    return info;
  }

  Object.assign(Z.daily, { openPage: openPage, startToday: startToday, onMatchStart: onMatchStart, onEnd: onEnd });
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
