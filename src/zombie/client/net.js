/*
 * src/zombie/client/net.js - experimental online duo.
 *
 * The base game already has online rooms (host + guest, both run the same
 * deterministic sim from the same seed and exchange commands). Zombie mode is a
 * normal game mode for that code once it is registered, so the duo only needs:
 *   - a "僵尸合作（实验）" button in the room's mode list (added here, only after the
 *     zombie runtime is loaded, so the 1v1 room is unchanged for everybody else);
 *   - both players to load the zombie runtime first (zombie lobby -> Online duo).
 * Limits: the room offers the 1v1 maps only (zombie entries from the map's defend
 * spawns, the range has its own layout); the train map is single-player for now.
 * Untested over a real connection (未实测): the test box cannot reach the relay.
 */
(function (Z) {
  "use strict";
  var L = Z.lib.L, T = Z.lib.T;
  var N = { ctx: null, obs: null };

  function injectRoom() {
    var c = N.ctx, root = c && c.ui;
    if (!root) return;
    var box = root.querySelector(".pg-nroom [data-k=modes]");
    if (!box || box.querySelector('[data-nmode="zombie"]')) return;
    var b = document.createElement("button");
    b.className = "btn"; b.setAttribute("data-nmode", "zombie"); b.setAttribute("data-sfx", "select");
    b.innerHTML = T(L("僵尸合作（实验）", "Zombie co-op (beta)")) + " <small>ZOMBIES</small>";
    box.appendChild(b);
  }

  function install(ctx) {
    N.ctx = ctx;
    if (N.obs || !ctx.ui || typeof MutationObserver === "undefined") return;
    var pending = false;
    N.obs = new MutationObserver(function () {
      var c = N.ctx;
      if (c && c.game && c.game.inMatch && !(c.hud && c.hud.paused)) return;
      if (pending) return;
      pending = true;
      var run = function () { pending = false; injectRoom(); };
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
      else setTimeout(run, 16);
    });
    N.obs.observe(ctx.ui, { childList: true, subtree: true });
    injectRoom();
  }

  function openLobby() {
    var c = N.ctx, U = Z.ui;
    var p = U.panel("zb-netinfo");
    p.innerHTML = "<h2>" + T(L("双人联机（实验性）", "Online duo (experimental)")) + "<small>ZOMBIES</small></h2>" +
      "<ol class='zb-steps'>" +
      "<li>" + T(L("两个人都先打开僵尸模式大厅，选「双人联机（实验性）」，点「开始」（这一步会载入僵尸模式）。", "Both players open the zombie lobby, pick Online duo and press Start (this loads zombie mode).")) + "</li>" +
      "<li>" + T(L("房主建房间，在「模式」里选「僵尸合作（实验）」，再选一张地图。", "The host creates a room, picks Zombie co-op (beta) as the mode and a map.")) + "</li>" +
      "<li>" + T(L("队友用房间链接加入，两边都准备后开局。", "The partner joins with the room link; start when both are ready.")) + "</li></ol>" +
      "<p>" + T(L("实验功能：只能用对战地图（列车地图暂时只支持单人和人机队友）；网络不稳时可能不同步。", "Beta: 1v1 maps only (the train is solo / AI teammate for now); a bad connection can desync.")) + "</p>" +
      "<div class='zb-row'><button class='zb-btn zb-go'>" + T(L("去联机房间", "Go to online rooms")) + "</button><button class='zb-btn zb-back'>" + T(L("返回", "Back")) + "</button></div>";
    p.querySelector(".zb-go").onclick = function () {
      U.closePanel();
      var m = c.modules && c.modules.menu;
      if (m && m.show) { try { m.stack = ["main"]; } catch (e) { /* read-only */ } m.show("net"); }
    };
    p.querySelector(".zb-back").onclick = function () { U.openLobby(); };
  }

  Z.net = { install: install, openLobby: openLobby, injectRoom: injectRoom };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
