/*
 * src/meta/career.js - PvP/3v3 post-death damage recap card and unified
 * Career Stats modal (1v1, 3v3, per-map win rates, and Zombie mode summary).
 * Purely client-side event listener; never modifies simulation state.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;
  var REC_Z_KEY = "fo.zombie.records.v1";

  var CSS = [
    ".fm-recap{position:fixed;left:50%;bottom:118px;transform:translateX(-50%);z-index:8800;background:rgba(10,17,30,.92);border:2px solid #000;border-left:4px solid #F04747;box-shadow:5px 5px 0 rgba(0,0,0,.5);padding:10px 16px;color:#F2EBDC;font:600 13px/1.45 system-ui,sans-serif;pointer-events:none;min-width:300px;max-width:90vw;transition:opacity .35s}",
    ".fm-recap.out{opacity:0}",
    ".fm-recap b{color:#fff;font-weight:800}.fm-recap .hs{display:inline-block;margin-left:6px;padding:0 5px;background:#F04747;color:#fff;font-size:11px;font-weight:800}",
    ".fm-recap .sub{margin-top:4px;font-size:12px;color:#b6cde8}",
    ".fm-recap .dmg-out{color:#3B9EFF;font-weight:800}.fm-recap .dmg-in{color:#F04747;font-weight:800}",
    ".fm-cgrid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:10px 0 14px}",
    ".fm-cstat{background:#122036;border:2px solid #000;padding:10px 8px;text-align:center}",
    ".fm-cstat b{display:block;font-size:22px;color:#2FE0CF;font-variant-numeric:tabular-nums}",
    ".fm-cstat em{font-style:normal;font-size:11px;letter-spacing:.1em;color:rgba(242,235,220,.65)}",
    ".fm-ctbl{width:100%;border-collapse:collapse;font-size:13px;margin-top:6px}",
    ".fm-ctbl th,.fm-ctbl td{border-bottom:1px solid rgba(242,235,220,.14);padding:5px 8px;text-align:left}",
    ".fm-ctbl th{color:#2FE0CF;font-size:11px;letter-spacing:.12em}"
  ].join("");

  function ensureCareer() {
    if (!M.data.career || typeof M.data.career !== "object") {
      M.data.career = { matches: 0, wins: 0, losses: 0, draws: 0, kills: 0, deaths: 0, headshots: 0, damage: 0, byMap: {} };
    }
    if (!M.data.career.byMap || typeof M.data.career.byMap !== "object") M.data.career.byMap = {};
    return M.data.career;
  }

  var recapEl = null, recapTimer = 0;
  function clearRecap() {
    if (recapTimer) { clearTimeout(recapTimer); recapTimer = 0; }
    if (recapEl) { recapEl.remove(); recapEl = null; }
  }
  function showRecap(killerName, weapon, hs, dealtObj, takenObj) {
    clearRecap();
    var dLine = dealtObj && dealtObj.dmg > 0
      ? M.fmt(T("对其造成 <span class='dmg-out'>{d}</span> 伤害（{h} 枪）", "Dealt <span class='dmg-out'>{d}</span> dmg in {h} hit(s)"), { d: Math.round(dealtObj.dmg), h: dealtObj.hits })
      : T("未命中对手", "No damage dealt back");
    var tLine = takenObj && takenObj.dmg > 0
      ? M.fmt(T("承受 <span class='dmg-in'>{d}</span> 伤害（{h} 枪）", "Took <span class='dmg-in'>{d}</span> dmg in {h} hit(s)"), { d: Math.round(takenObj.dmg), h: takenObj.hits })
      : "";
    var html = "<div>" + T("阵亡回放", "ELIMINATED BY") + " <b>" + M.esc(killerName) + "</b>" +
      (weapon ? " · " + M.esc(String(weapon).toUpperCase()) : "") +
      (hs ? "<span class='hs'>" + T("爆头", "HS") + "</span>" : "") +
      "</div><div class='sub'>" + dLine + (tLine ? " · " + tLine : "") + "</div>";
    recapEl = M.el("div", "fm-recap", html);
    document.body.appendChild(recapEl);
    recapTimer = setTimeout(function () {
      if (recapEl) recapEl.classList.add("out");
      recapTimer = setTimeout(clearRecap, 380);
    }, 3600);
  }

  var activeToken = null;
  function bind(ctx) {
    clearRecap();
    if (!ctx || ctx.gameMode === "zombie" || ctx.spectate || (ctx.params && ctx.params.has("auto"))) return;
    var ev = ctx.sim && ctx.sim.events;
    if (!ev || !ev.on) return;
    var token = (activeToken = { done: false });
    var dealt = {}, taken = {}, matchDeaths = 0;

    function resetRound() { dealt = {}; taken = {}; clearRecap(); }
    function meId() { return M.localId(); }

    ev.on("round:phase", function (e) {
      if (activeToken !== token) return;
      if (e && (e.phase === "buy" || e.phase === "freeze" || e.phase === "live")) resetRound();
    });
    ev.on("player:damage", function (e) {
      if (activeToken !== token || !e) return;
      var id = meId(), dmg = e.damage || e.amount || 0;
      if (dmg <= 0) return;
      var atk = e.attacker != null ? e.attacker : e.attackerId != null ? e.attackerId : e.by;
      var vic = e.victim != null ? e.victim : e.victimId != null ? e.victimId : e.targetId != null ? e.targetId : e.playerId;
      if (atk === id && vic != null && vic !== id) {
        var d = dealt[vic] || (dealt[vic] = { dmg: 0, hits: 0 });
        d.dmg += dmg; d.hits++;
      } else if (vic === id && atk != null && atk !== id) {
        var t = taken[atk] || (taken[atk] = { dmg: 0, hits: 0 });
        t.dmg += dmg; t.hits++;
      }
    });
    function onDeath(e) {
      if (activeToken !== token || !e) return;
      var id = meId();
      var vic = e.victim != null ? e.victim : e.victimId != null ? e.victimId : e.targetId;
      var atk = e.attacker != null ? e.attacker : e.attackerId != null ? e.attackerId : e.killerId;
      if (vic === id) {
        matchDeaths++;
        var st = ctx.sim && ctx.sim.state;
        var kPl = st && st.players && atk != null ? st.players[atk] : null;
        var kName = (kPl && kPl.name) || (atk != null ? ("Player " + atk) : T("未知", "Unknown"));
        showRecap(kName, e.weapon || "", !!e.headshot, dealt[atk], taken[atk]);
      }
    }
    ev.on("player:death", onDeath);
    ev.on("player:kill", onDeath);
    ev.on("match:end", function (e) {
      if (activeToken !== token || token.done) return;
      token.done = true;
      var me = M.me();
      if (!me) return;
      var c = ensureCareer();
      var win = e && e.winnerTeam === me.team;
      var draw = !e || e.winnerTeam == null;
      c.matches++;
      if (draw) c.draws++; else if (win) c.wins++; else c.losses++;
      var st = me.stats || {};
      c.kills += st.kills | 0;
      c.deaths += Math.max(matchDeaths, st.deaths | 0);
      c.headshots += st.headshots | 0;
      c.damage += Math.round(st.damage || 0);
      var mid = ctx.mapId || "unknown";
      var bm = c.byMap[mid] || (c.byMap[mid] = { w: 0, l: 0, d: 0 });
      if (draw) bm.d++; else if (win) bm.w++; else bm.l++;
      M.save();
      if (M.menu && M.menu.refresh) M.menu.refresh();
    });
  }

  function zombieSummary() {
    var r = {};
    try { r = JSON.parse(root.localStorage.getItem(REC_Z_KEY) || "{}"); } catch (e) { r = {}; }
    var runs = Array.isArray(r.runs) ? r.runs : [];
    var kills = runs.reduce(function (s, x) { return s + (x.kills | 0); }, 0);
    return { best: r.best || null, count: runs.length, kills: kills };
  }

  function open() {
    var c = ensureCareer();
    var wr = c.matches ? Math.round(c.wins / c.matches * 100) : 0;
    var kd = c.deaths ? (c.kills / c.deaths).toFixed(2) : String(c.kills);
    var hs = c.kills ? Math.round(c.headshots / c.kills * 100) : 0;
    var maps = Object.keys(c.byMap);
    var mapRows = maps.length ? maps.map(function (id) {
      var m = c.byMap[id], tot = (m.w | 0) + (m.l | 0) + (m.d | 0), r = tot ? Math.round((m.w | 0) / tot * 100) : 0;
      return "<tr><td>" + M.esc(id) + "</td><td>" + (m.w | 0) + "-" + (m.l | 0) + (m.d ? "-" + m.d : "") + "</td><td>" + r + "%</td></tr>";
    }).join("") : "<tr><td colspan='3' style='opacity:.6'>" + T("暂无对战记录", "No PvP matches recorded yet") + "</td></tr>";
    var zs = zombieSummary();
    var zBest = zs.best ? M.fmt(T("第 {w} 波（{m}）", "Wave {w} ({m})"), { w: zs.best.wave, m: zs.best.map }) : T("暂无", "None");

    var html = "<h2>" + T("生涯战绩", "Career Stats") + "<small>CAREER</small></h2>" +
      "<p>" + T("本地记录 1v1 / 3v3 对战统计与僵尸模式生涯数据。", "Local statistics across 1v1 / 3v3 matches and Zombie mode runs.") + "</p>" +
      "<div class='fm-cgrid'>" +
      "<div class='fm-cstat'><b>" + c.matches + "</b><em>" + T("总场次", "MATCHES") + "</em></div>" +
      "<div class='fm-cstat'><b>" + wr + "%</b><em>" + T("胜率", "WIN RATE") + "</em></div>" +
      "<div class='fm-cstat'><b>" + kd + "</b><em>K / D</em></div>" +
      "<div class='fm-cstat'><b>" + hs + "%</b><em>" + T("爆头率", "HS %") + "</em></div>" +
      "</div>" +
      "<table class='fm-ctbl'><thead><tr><th>" + T("地图", "MAP") + "</th><th>" + T("胜-负", "W-L") + "</th><th>" + T("胜率", "WIN %") + "</th></tr></thead><tbody>" + mapRows + "</tbody></table>" +
      "<p style='margin-top:14px'><b>" + T("僵尸模式：", "Zombies: ") + "</b>" + M.esc(zBest) + " · " +
      M.fmt(T("累计 {n} 场 · {k} 击杀", "{n} runs · {k} kills"), { n: zs.count, k: zs.kills }) + "</p>" +
      "<div class='fm-row'>" +
      (M.wallet && M.wallet.openSync ? "<button class='fm-btn pri' data-a='sync'>" + T("档案备份 / 恢复", "Profile Save Code") + "</button>" : "") +
      "<button class='fm-btn' data-a='close'>" + T("关闭", "Close") + "</button></div>";

    var dlg = M.modal(html);
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      dlg.close();
      if (b.dataset.a === "sync" && M.wallet && M.wallet.openSync) M.wallet.openSync();
    });
  }

  // ---- solo practice drill overlay (F5 cycles drills in solo practice) -------
  var DRILLS = [
    { id: "off", zh: "关闭", en: "Off" },
    { id: "hs", zh: "爆头专训（目标 HS ≥ 60%）", en: "Headshot Drill (target HS >= 60%)" },
    { id: "burst", zh: "短点射控枪（3-5 发连射）", en: "Burst Control (3-5 rd bursts)" }
  ];
  var drillIdx = 0, drillEl = null, drillStats = { hits: 0, hs: 0, streak: 0, bursts: 0, goodBursts: 0, curBurst: 0, lastShot: 0 };
  function clearDrill() { if (drillEl) { drillEl.remove(); drillEl = null; } }
  function renderDrill() {
    if (drillIdx === 0 || !M.ctx || !M.ctx.game || !M.ctx.game.inMatch || M.ctx.gameMode === "zombie") { clearDrill(); return; }
    if (!drillEl) {
      drillEl = M.el("div", "fm-recap");
      drillEl.style.bottom = "auto"; drillEl.style.top = "64px"; drillEl.style.borderLeftColor = "#2FE0CF";
      document.body.appendChild(drillEl);
    }
    var d = DRILLS[drillIdx], s = drillStats;
    var metric = d.id === "hs"
      ? M.fmt(T("命中 {h} · 爆头 {hs} ({p}%) · 连爆 {st}", "Hits {h} · HS {hs} ({p}%) · Streak {st}"), { h: s.hits, hs: s.hs, p: s.hits ? Math.round(s.hs / s.hits * 100) : 0, st: s.streak })
      : M.fmt(T("点射 {b} 次 · 达标 {g} ({p}%)", "Bursts {b} · Controlled {g} ({p}%)"), { b: s.bursts, g: s.goodBursts, p: s.bursts ? Math.round(s.goodBursts / s.bursts * 100) : 0 });
    drillEl.innerHTML = "<div><b>" + T(d.zh, d.en) + "</b> <span style='opacity:.65;font-size:11px'>[F5]</span></div><div class='sub'>" + metric + "</div>";
  }
  function onDrillKey(e) {
    if (e.code !== "F5" || e.repeat) return;
    var c = M.ctx;
    if (!c || !c.game || !c.game.inMatch || c.gameMode === "zombie" || (c.net && c.net.role)) return;
    var a = document.activeElement;
    if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable)) return;
    e.preventDefault();
    drillIdx = (drillIdx + 1) % DRILLS.length;
    drillStats = { hits: 0, hs: 0, streak: 0, bursts: 0, goodBursts: 0, curBurst: 0, lastShot: 0 };
    renderDrill();
  }
  function bindDrill(ctx) {
    drillIdx = 0; clearDrill();
    if (!ctx || ctx.gameMode === "zombie" || (ctx.net && ctx.net.role)) return;
    var ev = ctx.sim && ctx.sim.events;
    if (!ev || !ev.on) return;
    ev.on("player:damage", function (e) {
      var atk = e ? (e.attacker != null ? e.attacker : e.attackerId != null ? e.attackerId : e.by) : null;
      if (drillIdx !== 1 || !e || atk !== M.localId()) return;
      drillStats.hits++;
      if (e.headshot || e.part === "head") { drillStats.hs++; drillStats.streak++; } else drillStats.streak = 0;
      renderDrill();
    });
    ev.on("weapon:fire", function (e) {
      if (drillIdx !== 2 || !e || e.playerId !== M.localId() || e.melee) return;
      var now = Date.now();
      if (now - drillStats.lastShot > 380) {
        if (drillStats.curBurst > 0) {
          drillStats.bursts++;
          if (drillStats.curBurst >= 2 && drillStats.curBurst <= 5) drillStats.goodBursts++;
        }
        drillStats.curBurst = 1;
      } else drillStats.curBurst++;
      drillStats.lastShot = now;
      renderDrill();
    });
  }

  M.career = { open: open, ensure: ensureCareer, showRecap: showRecap, DRILLS: DRILLS };
  M.register({
    install: function () { M.css(CSS); ensureCareer(); if (typeof window !== "undefined") window.addEventListener("keydown", onDrillKey, true); },
    onMatchStart: function (ctx) { bind(ctx); bindDrill(ctx); },
    onMatchEnd: function () { clearRecap(); clearDrill(); }
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
