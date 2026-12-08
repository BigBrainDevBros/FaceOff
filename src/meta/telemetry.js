/*
 * src/meta/telemetry.js - Live tactical callouts (First Blood, Multi-Kills,
 * Wallbang, No-Scope, Longshot, Clutch), real-time match telemetry (ADR, HS%,
 * KAST%, Accuracy%, per-weapon breakdown, round timeline), Performance Grade
 * (S+ to D), and persistent 12-match Scorecard history (F6).
 * Purely client-side event listener; never modifies simulation state.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;

  var CSS = [
    ".fm-call{position:fixed;left:50%;top:154px;transform:translateX(-50%) scale(.94);z-index:8850;pointer-events:none;background:rgba(9,16,28,.92);border:2px solid #000;border-bottom:3px solid #F2BD4B;padding:8px 20px;color:#F2EBDC;text-align:center;box-shadow:5px 5px 0 rgba(0,0,0,.45);opacity:0;transition:opacity .18s,transform .18s}",
    ".fm-call.on{opacity:1;transform:translateX(-50%) scale(1)}",
    ".fm-call b{display:block;font:900 18px/1.1 system-ui,sans-serif;letter-spacing:.14em;color:#F2BD4B}",
    ".fm-call span{display:block;margin-top:3px;font:700 11px/1 system-ui,sans-serif;letter-spacing:.12em;color:#BFD3EA}",
    ".fm-tel-head{display:flex;align-items:center;justify-content:space-between;gap:12px;background:#122036;border:2px solid #000;padding:12px 14px;margin:10px 0}",
    ".fm-grade{width:56px;height:56px;display:flex;align-items:center;justify-content:center;font:900 28px/1 system-ui,sans-serif;border:2px solid #000;background:#2FE0CF;color:#08121E;flex:none}",
    ".fm-grade.gS{background:#F2BD4B;color:#09101C}.fm-grade.gA{background:#2FE0CF;color:#08121E}.fm-grade.gB{background:#3B9EFF;color:#08121E}.fm-grade.gC{background:#7E91AD;color:#08121E}.fm-grade.gD{background:#E8553D;color:#fff}",
    ".fm-tl{display:flex;flex-wrap:wrap;gap:5px;margin:8px 0 12px}",
    ".fm-tl i{font-style:normal;min-width:28px;padding:4px 6px;text-align:center;border:1.5px solid #000;font:800 11px/1 system-ui,sans-serif;font-variant-numeric:tabular-nums}",
    ".fm-tl i.w{background:#183C3A;color:#2FE0CF;border-color:#2FE0CF}.fm-tl i.l{background:#3A1B1D;color:#F28B82;border-color:#E8553D}",
    ".fm-hist{display:flex;flex-wrap:wrap;gap:6px;margin:6px 0 10px}",
    ".fm-hbtn{padding:5px 9px;border:2px solid #000;background:#122036;color:#BFD3EA;font:700 11px/1 system-ui,sans-serif;cursor:pointer}",
    ".fm-hbtn.on{background:#2FE0CF;color:#08121E}"
  ].join("");

  function ensureStore() {
    if (!M.data.telemetry || typeof M.data.telemetry !== "object") {
      M.data.telemetry = { history: [] };
    }
    if (!Array.isArray(M.data.telemetry.history)) M.data.telemetry.history = [];
    return M.data.telemetry;
  }

  function computeGrade(m) {
    var rds = Math.max(1, m.rounds || 1);
    var kpr = (m.kills || 0) / rds;
    var adr = (m.damage || 0) / rds;
    var kast = (m.kastRounds || 0) / rds;
    var surv = (m.survivedRounds || 0) / rds;
    var rating = +(0.52 * kpr + 0.0085 * adr + 0.24 * kast + 0.22 * surv + (m.clutches || 0) * 0.08).toFixed(2);
    var grade = rating >= 1.55 ? "S+" : rating >= 1.3 ? "S" : rating >= 1.05 ? "A" : rating >= 0.82 ? "B" : rating >= 0.6 ? "C" : "D";
    return { rating: rating, grade: grade, adr: Math.round(adr), kastPct: Math.round(kast * 100) };
  }

  var callEl = null, callTimer = 0;
  function clearCallout() {
    if (callTimer) { clearTimeout(callTimer); callTimer = 0; }
    if (callEl) { callEl.remove(); callEl = null; }
  }

  function showCallout(title, sub) {
    if (typeof document === "undefined" || !document.body) return;
    clearCallout();
    callEl = M.el("div", "fm-call", "<b>" + M.esc(title) + "</b>" + (sub ? "<span>" + M.esc(sub) + "</span>" : ""));
    document.body.appendChild(callEl);
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(function () { if (callEl) callEl.classList.add("on"); });
    } else {
      callEl.classList.add("on");
    }
    callTimer = setTimeout(function () {
      if (callEl) callEl.classList.remove("on");
      callTimer = setTimeout(clearCallout, 220);
    }, 2200);
  }

  var liveSession = null;

  function finalizeSession(winnerTeam) {
    if (!liveSession || liveSession.saved) return null;
    liveSession.saved = true;
    var s = liveSession;
    var g = computeGrade(s);
    var rec = {
      at: new Date().toISOString().slice(0, 16).replace("T", " "),
      map: s.map,
      mode: s.mode,
      result: winnerTeam === s.myTeam ? "W" : winnerTeam == null ? "D" : "L",
      score: s.scoreMe + "-" + s.scoreFoe,
      rounds: Math.max(1, s.rounds),
      kills: s.kills,
      deaths: s.deaths,
      headshots: s.headshots,
      damage: Math.round(s.damage),
      shots: s.shots,
      hits: s.hits,
      firstKills: s.firstKills,
      wallbangs: s.wallbangs,
      clutches: s.clutches,
      bestMulti: s.bestMulti,
      kastRounds: s.kastRounds,
      survivedRounds: s.survivedRounds,
      rating: g.rating,
      grade: g.grade,
      adr: g.adr,
      kastPct: g.kastPct,
      weapons: s.weapons,
      timeline: s.timeline
    };
    var st = ensureStore();
    st.history.unshift(rec);
    if (st.history.length > 12) st.history.length = 12;
    M.save();
    return rec;
  }

  function bind(ctx) {
    clearCallout();
    liveSession = null;
    if (!ctx || ctx.spectate || (ctx.params && ctx.params.has("auto"))) return;
    var ev = ctx.sim && ctx.sim.events;
    if (!ev || !ev.on) return;
    var myId = function () { return ctx.localId >= 0 ? ctx.localId : 0; };
    var meObj = function () { return ctx.sim && ctx.sim.state && ctx.sim.state.players[myId()]; };
    var p0 = meObj();
    var sess = liveSession = {
      map: ctx.mapId || "range",
      mode: ctx.gameMode || "classic",
      myTeam: p0 ? p0.team : 0,
      rounds: 0, scoreMe: 0, scoreFoe: 0,
      kills: 0, deaths: 0, headshots: 0, damage: 0, shots: 0, hits: 0,
      firstKills: 0, wallbangs: 0, clutches: 0, bestMulti: 0,
      kastRounds: 0, survivedRounds: 0,
      weapons: {},
      timeline: [],
      saved: false,
      rd: { kills: 0, dmg: 0, died: false, firstKillDone: false, clutchAt: 0 }
    };

    function wStat(wid) {
      var k = wid || "other";
      if (!sess.weapons[k]) sess.weapons[k] = { k: 0, hs: 0, dmg: 0, sh: 0, ht: 0 };
      return sess.weapons[k];
    }

    ev.on("round:start", function () {
      sess.rd = { kills: 0, dmg: 0, died: false, firstKillDone: false, clutchAt: 0 };
    });

    ev.on("weapon:fire", function (d) {
      if (!d || d.playerId !== myId() || d.melee) return;
      sess.shots++;
      wStat(d.weapon).sh++;
    });

    ev.on("player:damage", function (d) {
      if (!d || d.attacker !== myId() || d.victim === myId()) return;
      var amt = Math.max(0, d.amount || 0);
      sess.damage += amt;
      sess.rd.dmg += amt;
      sess.hits++;
      var ws = wStat(d.weapon);
      ws.dmg += Math.round(amt);
      ws.ht++;
    });

    ev.on("zombie:kill", function (d) {
      if (!d || d.attacker !== myId()) return;
      sess.kills++; sess.rd.kills++;
      if (d.headshot) sess.headshots++;
      var ws = wStat(d.weapon); ws.k++; if (d.headshot) ws.hs++;
    });
    ev.on("player:death", function (d) {
      if (!d) return;
      var me = myId(), players = ctx.sim && ctx.sim.state && ctx.sim.state.players || [];
      if (d.victim === me) {
        sess.deaths++;
        sess.rd.died = true;
      }
      if (d.attacker === me && d.victim !== me) {
        sess.kills++;
        sess.rd.kills++;
        if (sess.rd.kills > sess.bestMulti) sess.bestMulti = sess.rd.kills;
        if (d.headshot) sess.headshots++;
        if (d.penetrated || d.wallbang) sess.wallbangs++;
        var ws = wStat(d.weapon);
        ws.k++;
        if (d.headshot) ws.hs++;

        var banner = null, sub = (d.weapon ? String(d.weapon).toUpperCase() : "") + (d.distance ? " · " + d.distance + "m" : "");
        if (!sess.rd.firstKillDone) {
          sess.firstKills++;
          banner = T("首杀", "FIRST BLOOD");
        }
        if (sess.rd.kills === 2) banner = T("双杀", "DOUBLE KILL");
        else if (sess.rd.kills === 3) banner = T("三杀", "TRIPLE KILL");
        else if (sess.rd.kills === 4) banner = T("四杀", "QUAD KILL");
        else if (sess.rd.kills >= 5) banner = T("五杀清场", "ACE");
        else if (d.noscope) banner = T("盲狙击杀", "NO-SCOPE");
        else if (d.penetrated || d.wallbang) banner = T("穿墙击杀", "WALLBANG");
        else if (d.headshot && (d.distance || 0) >= 22) banner = T("超远爆头", "LONGSHOT HS");
        if (banner) showCallout(banner, sub);
      }
      sess.rd.firstKillDone = true;

      // Detect 1vN clutch situation when player is last alive on their team against >= 2 enemies
      if (!sess.rd.died && players.length > 2) {
        var alliesAlive = 0, foesAlive = 0;
        for (var i = 0; i < players.length; i++) {
          if (!players[i].alive) continue;
          if (players[i].team === sess.myTeam) alliesAlive++;
          else foesAlive++;
        }
        if (alliesAlive === 1 && foesAlive >= 2 && foesAlive > sess.rd.clutchAt) {
          sess.rd.clutchAt = foesAlive;
        }
      }
    });

    ev.on("round:end", function (d) {
      sess.rounds++;
      var won = d && d.winner === sess.myTeam;
      if (won) sess.scoreMe++; else sess.scoreFoe++;
      if (!sess.rd.died) sess.survivedRounds++;
      if (!sess.rd.died || sess.rd.kills > 0) sess.kastRounds++;
      if (won && !sess.rd.died && sess.rd.clutchAt >= 2) {
        sess.clutches++;
        showCallout(M.fmt(T("1v{n} 残局翻盘", "1v{n} CLUTCH"), { n: sess.rd.clutchAt }), T("回合胜利", "ROUND SECURED"));
      }
      sess.timeline.push({ w: !!won, k: sess.rd.kills, d: Math.round(sess.rd.dmg) });
    });

    ev.on("match:end", function (d) {
      var rec = finalizeSession(d ? d.winner : null);
      if (rec) {
        M.toast(M.fmt(T("对局评级 {g} ({r}) · ADR {a} · 按 F6 查看战报", "Match Grade {g} ({r}) · ADR {a} · Press F6 for Scorecard"), {
          g: rec.grade, r: rec.rating.toFixed(2), a: rec.adr
        }), 4200);
      }
    });
  }

  function summary() {
    var h = ensureStore().history;
    if (!h.length) return { count: 0, lastGrade: "—", avgAdr: 0 };
    var sumAdr = 0;
    for (var i = 0; i < h.length; i++) sumAdr += h[i].adr || 0;
    return { count: h.length, lastGrade: h[0].grade, avgAdr: Math.round(sumAdr / h.length) };
  }

  function open(idx) {
    var st = ensureStore(), hist = st.history;
    var cur = Math.max(0, Math.min(hist.length - 1, idx | 0));
    var dlg = M.modal("");
    function draw() {
      if (!hist.length) {
        dlg.box.innerHTML =
          "<h2>" + T("战术战报与遥测", "Match Telemetry") + "<small>TELEMETRY</small></h2>" +
          "<p>" + T("完成一场对战后，这里将记录你的每回合 ADR、KAST%、命中率、残局与武器拆解。", "Complete a match to inspect your per-round ADR, KAST%, accuracy, clutches, and weapon breakdown.") + "</p>" +
          "<div class='fm-row'><button class='fm-btn' data-a='close'>" + T("关闭", "Close") + "</button></div>";
        return;
      }
      var rec = hist[cur];
      var hsPct = rec.kills ? Math.round((rec.headshots / rec.kills) * 100) + "%" : "0%";
      var accPct = rec.shots ? Math.round((rec.hits / rec.shots) * 100) + "%" : "0%";
      var gCls = "fm-grade g" + rec.grade.charAt(0);
      var histBtns = hist.map(function (h, i) {
        return "<button class='fm-hbtn" + (i === cur ? " on" : "") + "' data-idx='" + i + "'>" +
          M.esc(h.result + " " + h.score + " · " + h.map.toUpperCase() + " (" + h.grade + ")") + "</button>";
      }).join("");
      var wKeys = Object.keys(rec.weapons || {}).sort(function (a, b) {
        return (rec.weapons[b].dmg || 0) - (rec.weapons[a].dmg || 0);
      });
      var wRows = wKeys.map(function (k) {
        var w = rec.weapons[k];
        var whs = w.k ? Math.round((w.hs / w.k) * 100) + "%" : "0%";
        var wacc = w.sh ? Math.round((w.ht / w.sh) * 100) + "%" : "0%";
        return "<tr><td>" + M.esc(k.toUpperCase()) + "</td><td>" + w.k + "</td><td>" + whs + "</td><td>" + w.dmg + "</td><td>" + wacc + "</td></tr>";
      }).join("") || "<tr><td colspan='5'>" + T("无武器数据", "No weapon shots recorded") + "</td></tr>";
      var tl = (rec.timeline || []).map(function (r, i) {
        return "<i class='" + (r.w ? "w" : "l") + "' title='R" + (i + 1) + " · " + r.k + "K / " + r.d + " DMG'>R" + (i + 1) + " " + (r.k ? r.k + "K" : r.w ? "W" : "L") + "</i>";
      }).join("");

      dlg.box.innerHTML =
        "<h2>" + T("战术战报与遥测", "Match Telemetry") + "<small>SCORECARD</small></h2>" +
        "<div class='fm-hist'>" + histBtns + "</div>" +
        "<div class='fm-tel-head'>" +
          "<div class='" + gCls + "'>" + M.esc(rec.grade) + "</div>" +
          "<div style='flex:1'><b>" + M.esc(rec.map.toUpperCase() + " · " + rec.mode.toUpperCase() + " · " + rec.score) + "</b>" +
          "<div style='font-size:12px;color:#BFD3EA;margin-top:3px'>" + M.esc(rec.at) + " · Rating " + rec.rating.toFixed(2) +
          " · " + T("首杀", "FK") + " " + rec.firstKills + " · " + T("残局", "Clutch") + " " + rec.clutches + " · " + T("穿杀", "WB") + " " + rec.wallbangs + "</div></div>" +
        "</div>" +
        "<div class='fm-cgrid'>" +
          "<div class='fm-cstat'><b>" + rec.adr + "</b><em>ADR</em></div>" +
          "<div class='fm-cstat'><b>" + rec.kastPct + "%</b><em>KAST</em></div>" +
          "<div class='fm-cstat'><b>" + hsPct + "</b><em>HS%</em></div>" +
          "<div class='fm-cstat'><b>" + accPct + "</b><em>" + T("命中率", "ACC%") + "</em></div>" +
        "</div>" +
        "<div style='font:800 11px/1 system-ui,sans-serif;letter-spacing:.16em;color:#2FE0CF;margin-top:6px'>" + T("回合时间线", "ROUND TIMELINE") + "</div>" +
        "<div class='fm-tl'>" + tl + "</div>" +
        "<table class='fm-ctbl'><thead><tr><th>" + T("武器", "WEAPON") + "</th><th>" + T("击杀", "KILLS") + "</th><th>HS%</th><th>DMG</th><th>" + T("命中", "ACC") + "</th></tr></thead><tbody>" + wRows + "</tbody></table>" +
        "<div class='fm-row' style='margin-top:12px'>" +
          "<button class='fm-btn pri' data-a='copycard'>" + T("复制战报卡片", "Copy Match Card") + "</button>" +
          "<button class='fm-btn' data-a='close'>" + T("关闭", "Close") + "</button>" +
        "</div>";
    }
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (b.dataset.idx != null) { cur = +b.dataset.idx; draw(); }
      else if (b.dataset.a === "copycard" && hist[cur]) {
        var text = formatMatchCard(hist[cur]);
        if (typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () {
            M.toast(T("战报卡片已复制", "Match Card copied"));
          }).catch(function () {
            M.toast(T("复制失败", "Copy failed"));
          });
        } else {
          M.toast(text, 3200);
        }
      }
      else if (b.dataset.a === "close") dlg.close();
    });
    draw();
  }

  function formatMatchCard(rec) {
    if (!rec) return "";
    var hsPct = rec.kills ? Math.round((rec.headshots / rec.kills) * 100) : 0;
    return [
      "FACEOFF",
      String(rec.map || "range").toUpperCase() + " (" + String(rec.mode || "classic").toUpperCase() + ")",
      (rec.result || "D") + " " + (rec.score || "0-0"),
      "GRADE " + (rec.grade || "C") + " (" + Number(rec.rating || 0).toFixed(2) + ")",
      "ADR " + (rec.adr | 0),
      "KAST " + (rec.kastPct | 0) + "%",
      "HS " + hsPct + "%",
      "K/D " + (rec.kills | 0) + "/" + (rec.deaths | 0)
    ].join(" | ");
  }

  M.telemetry = {
    open: open,
    summary: summary,
    computeGrade: computeGrade,
    formatMatchCard: formatMatchCard,
    history: function () { return ensureStore().history; },
    finalizeSession: finalizeSession
  };

  M.register({
    install: function () {
      M.css(CSS);
      ensureStore();
      if (typeof window !== "undefined" && window.addEventListener) {
        window.addEventListener("keydown", function (ev) {
          if (ev && ev.key === "F6" && !ev.repeat && !(M.isTyping && M.isTyping())) {
            ev.preventDefault();
            open(0);
          }
        });
      }
    },
    onMatchStart: bind,
    onMatchEnd: clearCallout
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
