/*
 * src/meta/combatux.js - In-match Tactical Kill-Feed (top-right, team-colored
 * with [HS]/[WB]/[NS] badges) and responsive SVG Hitmarker / Kill-Confirm
 * crosshair feedback. Purely read-only sim.events listener.
 */
(function (root) {
  "use strict";
  var M = root._foM;

  var CSS = [
    ".fm-kf{position:fixed;right:16px;top:98px;z-index:8750;pointer-events:none;display:flex;flex-direction:column;align-items:flex-end;gap:5px;max-width:340px}",
    ".fm-kf-row{display:flex;align-items:center;gap:6px;padding:5px 10px;background:rgba(9,16,28,.86);border:1.5px solid #000;border-right:3px solid rgba(255,255,255,.25);color:#F2EBDC;font:700 12px/1.1 system-ui,sans-serif;transition:opacity .25s}",
    ".fm-kf-row.me{border-right-color:#F2BD4B;background:rgba(16,28,46,.94)}",
    ".fm-kf-row.out{opacity:0}",
    ".fm-kf-a{color:#2FE0CF}.fm-kf-e{color:#F26B5B}",
    ".fm-kf-w{font-size:10px;padding:2px 5px;background:#08111E;color:#BFD3EA;letter-spacing:.08em}",
    ".fm-kf-b{font-size:10px;padding:1px 4px;background:#F04747;color:#fff;font-weight:900}",
    ".fm-kf-b.wb{background:#F2BD4B;color:#09101C}",
    ".fm-hm{position:fixed;left:50%;top:50%;width:28px;height:28px;margin:-14px 0 0 -14px;z-index:8860;pointer-events:none;opacity:0;transform:scale(.85);transition:opacity .08s,transform .08s}",
    ".fm-hm.on{opacity:1;transform:scale(1)}.fm-hm.kill{transform:scale(1.22)}"
  ].join("");

  function ensure() {
    if (!M.data.combatux || typeof M.data.combatux !== "object") {
      M.data.combatux = { killFeed: true, hitmarker: true };
    }
    return M.data.combatux;
  }

  var kfRoot = null, hmEl = null, hmTimer = 0, kfTimers = new Set();
  function clearKfTimers() { kfTimers.forEach(function (id) { clearTimeout(id); }); kfTimers.clear(); }

  function clearAll() {
    clearKfTimers();
    if (kfRoot) { kfRoot.remove(); kfRoot = null; }
    if (hmTimer) { clearTimeout(hmTimer); hmTimer = 0; }
    if (hmEl) { hmEl.remove(); hmEl = null; }
  }

  function flashHitmarker(kind) {
    if (!ensure().hitmarker || typeof document === "undefined" || !document.body) return;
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

  function bind(ctx) {
    clearAll();
    if (!ctx || (ctx.params && ctx.params.has("auto"))) return;
    var ev = ctx.sim && ctx.sim.events;
    if (!ev || !ev.on) return;
    ensure();
    var myId = function () { return ctx.localId >= 0 ? ctx.localId : 0; };
    var myTeam = function () {
      var p = ctx.sim && ctx.sim.state && ctx.sim.state.players[myId()];
      return p ? p.team : 0;
    };

    ev.on("round:start", function () {
      clearKfTimers(); if (kfRoot) kfRoot.innerHTML = "";
    });

    ev.on("zombie:hit", function (d) { if (d && d.attacker === myId()) flashHitmarker(d.headshot ? "head" : "hit"); });
    ev.on("zombie:kill", function (d) { if (d && d.attacker === myId()) flashHitmarker("kill"); });
    ev.on("player:damage", function (d) {
      if (!d || d.attacker !== myId() || d.victim === myId()) return;
      flashHitmarker(d.headshot || (d.amount || 0) >= 60 ? "head" : "hit");
    });

    ev.on("player:death", function (d) {
      if (!d) return;
      var players = (ctx.sim && ctx.sim.state && ctx.sim.state.players) || [];
      var killer = d.attacker != null ? players[d.attacker] : null;
      var victim = d.victim != null ? players[d.victim] : null;
      var me = myId();
      if (d.attacker === me && d.victim !== me) flashHitmarker("kill");
      pushKill(
        killer ? killer.name : "WORLD",
        killer ? killer.team : -1,
        victim ? victim.name : ("P" + d.victim),
        victim ? victim.team : -1,
        d.weapon,
        { headshot: !!d.headshot, wallbang: !!(d.penetrated || d.wallbang), noscope: !!d.noscope, area: d.area || null, distance: d.distance || 0 },
        d.attacker === me || d.victim === me,
        myTeam()
      );
    });
  }

  M.combatux = {
    ensure: ensure,
    flashHitmarker: flashHitmarker,
    pushKill: pushKill,
    clearAll: clearAll
  };

  M.register({
    install: function () { M.css(CSS); ensure(); },
    onMatchStart: bind,
    onMatchEnd: clearAll
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
