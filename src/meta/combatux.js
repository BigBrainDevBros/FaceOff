/*
 * src/meta/combatux.js - In-match Tactical Kill-Feed (top-right, team-colored
 * with [HS]/[WB]/[NS]/[NEMESIS]/[REVENGE] badges), responsive SVG Hitmarker /
 * Kill-Confirm crosshair feedback, Post-Round Tactical Recap with Expose-Flip
 * and Hot-Streak momentum indicators, and optional procedural Web Audio cues.
 * Purely read-only sim.events listener.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;

  var CSS = [
    ".fm-kf{position:fixed;right:16px;top:98px;z-index:8750;pointer-events:none;display:flex;flex-direction:column;align-items:flex-end;gap:5px;max-width:340px}",
    ".fm-kf-row{display:flex;align-items:center;gap:6px;padding:5px 10px;background:rgba(11,14,17,.82);border:1px solid rgba(255,255,255,.1);border-right:3px solid rgba(255,255,255,.25);border-radius:4px;color:#F2EBDC;font:700 12px/1.1 system-ui,sans-serif;font-variant-numeric:tabular-nums;transition:opacity .25s}",
    ".fm-kf-row.me{border-right-color:#F2BD4B;background:rgba(16,28,46,.92)}",
    ".fm-kf-row.out{opacity:0}",
    ".fm-kf-a{color:#2FE0CF}.fm-kf-e{color:#F26B5B}",
    ".fm-kf-w{font-size:10px;padding:2px 5px;background:#08111E;color:#BFD3EA;letter-spacing:.08em;border-radius:3px}",
    ".fm-kf-b{font-size:10px;padding:1px 4px;background:#F04747;color:#fff;font-weight:900;border-radius:3px}",
    ".fm-kf-b.wb{background:#F2BD4B;color:#09101C}",
    ".fm-kf-b.nem{background:#8E44AD;color:#fff}",
    ".fm-kf-b.rev{background:#F2BD4B;color:#09101C}",
    ".fm-hm{position:fixed;left:50%;top:50%;width:28px;height:28px;margin:-14px 0 0 -14px;z-index:8860;pointer-events:none;opacity:0;transform:scale(.85);transition:opacity .08s,transform .08s}",
    ".fm-hm.on{opacity:1;transform:scale(1)}.fm-hm.kill{transform:scale(1.22)}",
    ".fm-rrecap{position:fixed;left:50%;bottom:84px;transform:translateX(-50%);z-index:8780;pointer-events:none;display:flex;align-items:center;gap:12px;padding:8px 14px;background:rgba(11,14,17,.88);border:1px solid rgba(255,255,255,.12);border-bottom:3px solid #2FE0CF;border-radius:6px;color:#F2EBDC;font:700 12px/1.2 system-ui,sans-serif;font-variant-numeric:tabular-nums;box-shadow:0 8px 24px rgba(0,0,0,.45);backdrop-filter:blur(10px)}",
    ".fm-rrecap.loss{border-bottom-color:#F26B5B}",
    ".fm-rrecap-res{font-weight:900;letter-spacing:.08em;color:#2FE0CF}.fm-rrecap.loss .fm-rrecap-res{color:#F26B5B}",
    ".fm-rrecap-stat{color:#BFD3EA;font-weight:600}.fm-rrecap-stat b{color:#F2EBDC;font-weight:800}",
    ".fm-rrecap-exp{font-size:10px;padding:2px 6px;background:rgba(242,189,75,.2);border:1px solid #F2BD4B;color:#F2BD4B;font-weight:900;letter-spacing:.08em;border-radius:3px}"
  ].join("");

  function ensure() {
    if (!M.data.combatux || typeof M.data.combatux !== "object") {
      M.data.combatux = { killFeed: true, hitmarker: true, roundRecap: true, audioCues: true };
    }
    if (typeof M.data.combatux.killFeed !== "boolean") M.data.combatux.killFeed = true;
    if (typeof M.data.combatux.hitmarker !== "boolean") M.data.combatux.hitmarker = true;
    if (typeof M.data.combatux.roundRecap !== "boolean") M.data.combatux.roundRecap = true;
    if (typeof M.data.combatux.audioCues !== "boolean") M.data.combatux.audioCues = true;
    return M.data.combatux;
  }

  var kfRoot = null, hmEl = null, hmTimer = 0, kfTimers = new Set();
  var recapEl = null, recapTimer = 0, lastRecap = null, audioCtx = null, activeToken = null;
  var rivalState = { deathsBy: Object.create(null), nemesisId: null, revenges: 0, winStreak: 0 };
  function clearKfTimers() { kfTimers.forEach(function (id) { clearTimeout(id); }); kfTimers.clear(); }

  function clearRecap() {
    if (recapTimer) { clearTimeout(recapTimer); recapTimer = 0; }
    if (recapEl) { recapEl.remove(); recapEl = null; }
  }

  function clearAll() {
    clearKfTimers();
    clearRecap();
    if (kfRoot) { kfRoot.remove(); kfRoot = null; }
    if (hmTimer) { clearTimeout(hmTimer); hmTimer = 0; }
    if (hmEl) { hmEl.remove(); hmEl = null; }
  }

  function playCue(kind) {
    if (!ensure().audioCues) return;
    var AC = (typeof window !== "undefined") && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return;
    try {
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === "suspended" && audioCtx.resume) audioCtx.resume();
      var now = audioCtx.currentTime;
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      if (kind === "head") {
        osc.type = "triangle";
        osc.frequency.setValueAtTime(1180, now);
        osc.frequency.exponentialRampToValueAtTime(1640, now + 0.055);
        gain.gain.setValueAtTime(0.06, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
        osc.start(now); osc.stop(now + 0.07);
      } else if (kind === "kill") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(660, now);
        osc.frequency.setValueAtTime(880, now + 0.045);
        gain.gain.setValueAtTime(0.07, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
        osc.start(now); osc.stop(now + 0.12);
      } else if (kind === "expose") {
        osc.type = "sine";
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(330, now + 0.14);
        gain.gain.setValueAtTime(0.05, now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
        osc.start(now); osc.stop(now + 0.17);
      }
    } catch (e) {}
  }

  function flashHitmarker(kind) {
    if (!ensure().hitmarker || typeof document === "undefined" || !document.body) return;
    if (kind === "head" || kind === "kill") playCue(kind);
    var color = kind === "kill" ? "#FF4757" : kind === "head" ? "#F2BD4B" : "#FFFFFF";
    var svg = "<svg viewBox='0 0 28 28' width='28' height='28'>" +
      "<g stroke='" + color + "' stroke-width='2.2' stroke-linecap='round'>" +
      "<line x1='4' y1='4' x2='10' y2='10'/><line x1='24' y1='4' x2='18' y2='10'/>" +
      "<line x1='4' y1='24' x2='10' y2='18'/><line x1='24' y1='24' x2='18' y2='18'/>" +
      "</g></svg>";
    if (!hmEl) {
      hmEl = M.el("div", "fm-hm", svg);
      document.body.appendChild(hmEl);
    } else {
      hmEl.innerHTML = svg;
    }
    hmEl.className = "fm-hm on" + (kind === "kill" ? " kill" : "");
    if (hmTimer) clearTimeout(hmTimer);
    hmTimer = setTimeout(function () {
      if (hmEl) hmEl.className = "fm-hm";
      hmTimer = 0;
    }, kind === "kill" ? 210 : 120);
  }

  function pushKill(killerName, kTeam, victimName, vTeam, weapon, flags, involvesMe, myTeam) {
    if (!ensure().killFeed || typeof document === "undefined" || !document.body) return;
    if (!kfRoot) {
      kfRoot = M.el("div", "fm-kf");
      document.body.appendChild(kfRoot);
    }
    var badges = "";
    if (flags.headshot) badges += "<span class='fm-kf-b'>HS</span>";
    if (flags.wallbang) badges += "<span class='fm-kf-b wb'>WB</span>";
    if (flags.noscope) badges += "<span class='fm-kf-b wb'>NS</span>";
    if (flags.nemesis) badges += "<span class='fm-kf-b nem'>" + M.esc(T("宿敌", "NEMESIS")) + "</span>";
    if (flags.revenge) badges += "<span class='fm-kf-b rev'>" + M.esc(T("复仇 +15", "REVENGE +15")) + "</span>";
    if (flags.area || flags.distance) badges += "<span class='fm-kf-w'>" + M.esc((flags.area ? String(flags.area) : "") + (flags.area && flags.distance ? " · " : "") + (flags.distance ? Math.round(flags.distance) + "m" : "")) + "</span>";
    var kCls = kTeam === myTeam ? "fm-kf-a" : "fm-kf-e";
    var vCls = vTeam === myTeam ? "fm-kf-a" : "fm-kf-e";
    var row = M.el("div", "fm-kf-row" + (involvesMe ? " me" : ""),
      "<span class='" + kCls + "'>" + M.esc(killerName) + "</span>" +
      "<span class='fm-kf-w'>" + M.esc(String(weapon || "GUN").toUpperCase()) + "</span>" +
      badges +
      "<span class='" + vCls + "'>" + M.esc(victimName) + "</span>"
    );
    kfRoot.appendChild(row);
    while (kfRoot.children.length > 5) kfRoot.firstChild.remove();
    var t1 = setTimeout(function () {
      kfTimers.delete(t1);
      row.classList.add("out");
      var t2 = setTimeout(function () { kfTimers.delete(t2); if (row.parentNode) row.remove(); }, 280);
      kfTimers.add(t2);
    }, 4800);
    kfTimers.add(t1);
  }

  function showRoundRecap(summary) {
    lastRecap = summary;
    if (!ensure().roundRecap || typeof document === "undefined" || !document.body) return;
    clearRecap();
    var resTxt = summary.won ? T("回合胜利", "ROUND WON") : T("回合失利", "ROUND LOST");
    var expBadge = summary.exposeFlip
      ? "<span class='fm-rrecap-exp'>" + M.esc(T("暴露决胜", "EXPOSE FLIP")) + "</span>"
      : (summary.exposed ? "<span class='fm-rrecap-exp'>" + M.esc(T("位置暴露", "EXPOSED")) + "</span>" : "");
    var streakBadge = summary.winStreak >= 3
      ? "<span class='fm-rrecap-exp'>" + M.esc(T("连胜 ×" + summary.winStreak, "HOT STREAK ×" + summary.winStreak)) + "</span>"
      : "";
    recapEl = M.el("div", "fm-rrecap" + (summary.won ? "" : " loss"),
      "<span class='fm-rrecap-res'>" + M.esc(resTxt) + "</span>" +
      "<span class='fm-rrecap-stat'>" + M.esc(T("伤害", "DMG")) + " <b>" + Math.round(summary.dealt) + "</b></span>" +
      "<span class='fm-rrecap-stat'>" + M.esc(T("承伤", "TAKEN")) + " <b>" + Math.round(summary.taken) + "</b></span>" +
      "<span class='fm-rrecap-stat'>" + M.esc(T("爆头", "HS")) + " <b>" + summary.headshots + "</b></span>" +
      expBadge + streakBadge
    );
    document.body.appendChild(recapEl);
    recapTimer = setTimeout(clearRecap, 4200);
  }

  function bind(ctx) {
    clearAll();
    var token = (activeToken = {});
    if (!ctx || (ctx.params && ctx.params.has("auto"))) return;
    var ev = ctx.sim && ctx.sim.events;
    if (!ev || !ev.on) return;
    ensure();
    var myId = function () { return ctx.localId >= 0 ? ctx.localId : 0; };
    var myTeam = function () {
      var p = ctx.sim && ctx.sim.state && ctx.sim.state.players[myId()];
      return p ? p.team : 0;
    };
    var rDealt = 0, rTaken = 0, rHs = 0, rExposed = false, rExposeKill = false;
    rivalState = { deathsBy: Object.create(null), nemesisId: null, revenges: 0, winStreak: 0 };
    function resetRound() { rDealt = 0; rTaken = 0; rHs = 0; rExposed = false; rExposeKill = false; }

    ev.on("round:start", function () {
      if (activeToken !== token) return;
      clearKfTimers();
      clearRecap();
      resetRound();
      if (kfRoot) kfRoot.innerHTML = "";
    });

    ev.on("round:expose", function () {
      if (activeToken !== token) return;
      rExposed = true;
      playCue("expose");
    });

    ev.on("zombie:hit", function (d) { if (activeToken === token && d && d.attacker === myId()) flashHitmarker(d.headshot ? "head" : "hit"); });
    ev.on("zombie:kill", function (d) { if (activeToken === token && d && d.attacker === myId()) flashHitmarker("kill"); });
    ev.on("player:damage", function (d) {
      if (activeToken !== token || !d) return;
      var me = myId();
      var amt = Number(d.amount || 0);
      if (d.attacker === me && d.victim !== me) {
        rDealt += amt;
        if (d.headshot || d.part === "head") rHs += 1;
        flashHitmarker(d.headshot || d.part === "head" || amt >= 60 ? "head" : "hit");
      } else if (d.victim === me && d.attacker !== me) {
        rTaken += amt;
      }
    });

    ev.on("player:death", function (d) {
      if (activeToken !== token || !d) return;
      var players = (ctx.sim && ctx.sim.state && ctx.sim.state.players) || [];
      var killer = d.attacker != null ? players[d.attacker] : null;
      var victim = d.victim != null ? players[d.victim] : null;
      var me = myId();
      if (ctx.sim && ctx.sim.state && ctx.sim.state.phase === "expose") rExposed = true;
      if (rExposed && (d.attacker === me || d.victim === me)) rExposeKill = true;

      var isNemesis = false, isRevenge = false;
      if (d.victim === me && d.attacker != null && d.attacker !== me) {
        var cnt = (rivalState.deathsBy[d.attacker] || 0) + 1;
        rivalState.deathsBy[d.attacker] = cnt;
        if (cnt >= 3) {
          rivalState.nemesisId = d.attacker;
          isNemesis = true;
        }
      } else if (d.attacker === me && d.victim != null && d.victim !== me) {
        flashHitmarker("kill");
        if (rivalState.nemesisId === d.victim) {
          isRevenge = true;
          rivalState.nemesisId = null;
          rivalState.deathsBy[d.victim] = 0;
          rivalState.revenges += 1;
          if (M.wallet && M.wallet.add) M.wallet.add(15, "rivalry:revenge");
          if (M.career && M.career.ensure) {
            var car = M.career.ensure();
            car.revenges = (car.revenges | 0) + 1;
            M.save();
          }
        } else {
          rivalState.deathsBy[d.victim] = 0;
        }
      }

      pushKill(
        killer ? killer.name : "WORLD",
        killer ? killer.team : -1,
        victim ? victim.name : ("P" + d.victim),
        victim ? victim.team : -1,
        d.weapon,
        { headshot: !!d.headshot, wallbang: !!(d.penetrated || d.wallbang), noscope: !!d.noscope, nemesis: isNemesis, revenge: isRevenge, area: d.area || null, distance: d.distance || 0 },
        d.attacker === me || d.victim === me,
        myTeam()
      );
    });

    ev.on("round:end", function (d) {
      if (activeToken !== token || ctx.gameMode === "zombie") return;
      var winTeam = d && (d.winnerTeam != null ? d.winnerTeam : d.winner);
      var won = winTeam != null ? winTeam === myTeam() : rDealt >= rTaken;
      rivalState.winStreak = won ? (rivalState.winStreak + 1) : 0;
      if (won && M.career && M.career.ensure) {
        var car = M.career.ensure();
        if (rivalState.winStreak > (car.bestStreak | 0)) {
          car.bestStreak = rivalState.winStreak;
          M.save();
        }
      }
      showRoundRecap({
        won: won,
        dealt: rDealt,
        taken: rTaken,
        headshots: rHs,
        exposed: rExposed,
        exposeFlip: rExposed && rExposeKill,
        winStreak: rivalState.winStreak
      });
    });
  }

  M.combatux = {
    ensure: ensure,
    flashHitmarker: flashHitmarker,
    pushKill: pushKill,
    showRoundRecap: showRoundRecap,
    lastRoundRecap: function () { return lastRecap; },
    rivalryState: function () { return rivalState; },
    playCue: playCue,
    clearAll: clearAll
  };

  M.register({
    install: function () { M.css(CSS); ensure(); },
    onMatchStart: bind,
    onMatchEnd: clearAll
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
