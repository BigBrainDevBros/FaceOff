/*
 * src/zombie/client/net.js - online duo co-op support with Train/Lift map
 * registration and wave-start state-hash desync detection.
 */
(function (Z) {
  "use strict";
  var L = Z.lib.L, T = Z.lib.T;
  var N = { ctx: null, obs: null, hashes: {}, peerHashes: {}, desynced: false };

  function injectRoom() {
    var c = N.ctx, root = c && c.ui;
    if (!root) return;
    var box = root.querySelector(".pg-nroom [data-k=modes]");
    if (box && !box.querySelector('[data-nmode="zombie"]')) {
      var b = document.createElement("button");
      b.className = "btn"; b.setAttribute("data-nmode", "zombie"); b.setAttribute("data-sfx", "select");
      b.innerHTML = T(L("僵尸合作", "Zombie co-op")) + " <small>ZOMBIES</small>";
      box.appendChild(b);
    }
    var mbox = root.querySelector(".pg-nroom [data-k=maps]");
    if (mbox) {
      [["train", L("列车", "Train")], ["lift", L("货运电梯", "Freight lift")]].forEach(function (pair) {
        if (mbox.querySelector('[data-nmap="' + pair[0] + '"]')) return;
        var mb = document.createElement("button");
        mb.className = "btn"; mb.setAttribute("data-nmap", pair[0]); mb.setAttribute("data-sfx", "select");
        mb.textContent = T(pair[1]);
        mbox.appendChild(mb);
      });
    }
  }

  function strHash(s) {
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) >>> 0;
    return h >>> 0;
  }

  // The hash is compared at wave start, when both peers should hold the same state.
  // Positions are rounded to 1 m so a one-frame snapshot delay cannot raise a false
  // desync; inventory, ammo and armor are integer fields and are hashed exactly.
  function stateHash(sim) {
    var st = sim && sim.state, zm = st && st.zm;
    if (!zm) return 0;
    var h = Z.lib.hash32(zm.wave | 0, (zm.kills | 0) ^ ((zm.alive | 0) << 12));
    for (var i = 0; i < st.players.length; i++) {
      var p = st.players[i];
      h = Z.lib.hash32(h, ((p.money | 0) * 31) ^ (Math.round(p.hp || 0) << 16));
      var pos = p.pos || [0, 0, 0];
      h = Z.lib.hash32(h, (Math.round(pos[0]) | 0) ^ (Math.round(pos[2]) << 16));
      h = Z.lib.hash32(h, (Math.round(pos[1]) | 0) ^ ((Math.round(p.armor || 0) | 0) << 16));
      var wp = String((p.inv && p.inv.primary) || "");
      var ws = String((p.inv && p.inv.secondary) || "");
      var am = (p.ammo && p.ammo[wp]) || {};
      var as = (p.ammo && p.ammo[ws]) || {};
      h = Z.lib.hash32(h, (strHash(wp) ^ ((am.mag | 0) << 16)) >>> 0);
      h = Z.lib.hash32(h, ((am.reserve | 0) * 31) ^ ((p.armorType ? 1 : 0) << 16));
      h = Z.lib.hash32(h, (strHash(ws) ^ ((as.mag | 0) << 16)) >>> 0);
      h = Z.lib.hash32(h, ((as.reserve | 0) * 31));
    }
    return h >>> 0;
  }

  function checkDesync(wave) {
    if (N.hashes[wave] != null && N.peerHashes[wave] != null && N.hashes[wave] !== N.peerHashes[wave]) {
      N.desynced = true;
      var h = N.ctx && N.ctx.modules && N.ctx.modules.hud;
      if (h && h.toast) h.toast(T(L("联机状态不同步（第 {w} 波），建议重连", "Co-op state desync detected (Wave {w})"), { w: wave }), "bad");
    }
  }

  function onMatchStart(ctx) {
    N.hashes = {}; N.peerHashes = {}; N.desynced = false;
    if (!ctx || !ctx.sim || !ctx.net || ctx.gameMode !== "zombie") return;
    var sim = ctx.sim;
    var report = function (wave) {
      var hash = stateHash(sim);
      N.hashes[wave] = hash;
      try { if (ctx.net.send) ctx.net.send({ type: "zhash", wave: wave, hash: hash }); } catch (e) {}
      checkDesync(wave);
    };
    sim.events.on("zombie:wave", function (e) { report(e.wave | 0); });
    sim.events.on("zombie:clear", function (e) { report((e.wave | 0) + 1000); });
    if (ctx.net.on && !ctx.net._zhashBound) {
      ctx.net._zhashBound = true;
      ctx.net.on("zhash", function (msg) {
        if (!msg || msg.wave == null) return;
        N.peerHashes[msg.wave | 0] = msg.hash >>> 0;
        checkDesync(msg.wave | 0);
      });
    }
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
    if (Z.trainMap && Z.trainMap.register) { try { Z.trainMap.register(c); } catch (e) {} }
    if (Z.liftMap && Z.liftMap.register) { try { Z.liftMap.register(c); } catch (e) {} }
    var p = U.panel("zb-netinfo");
    p.innerHTML = "<h2>" + T(L("双人联机合作", "Online Duo Co-op")) + "<small>ZOMBIES</small></h2>" +
      "<ol class='zb-steps'>" +
      "<li>" + T(L("两位玩家先打开僵尸大厅并选择「双人联机」，自动预载列车与货运电梯地图。", "Both players open the zombie lobby and pick Online duo to preload Train and Freight Lift.")) + "</li>" +
      "<li>" + T(L("房主创建房间，在模式中选择「僵尸合作」，并选择任意地图（含列车 / 货运电梯）。", "The host creates a room, picks Zombie co-op, and selects any map (including Train or Freight Lift).")) + "</li>" +
      "<li>" + T(L("队友通过房间码加入，每波开始会自动进行状态哈希同步校验。", "The partner joins with the room code; each wave automatically runs a state-hash sync check.")) + "</li></ol>" +
      "<div class='zb-row'><button class='zb-btn zb-go'>" + T(L("去联机房间", "Go to online rooms")) + "</button><button class='zb-btn zb-back'>" + T(L("返回", "Back")) + "</button></div>";
    p.querySelector(".zb-go").onclick = function () {
      U.closePanel();
      var m = c.modules && c.modules.menu;
      if (m && m.show) { try { m.stack = ["main"]; } catch (e) { /* read-only */ } m.show("net"); }
    };
    p.querySelector(".zb-back").onclick = function () { U.openLobby(); };
  }

  Z.net = { install: install, openLobby: openLobby, injectRoom: injectRoom, onMatchStart: onMatchStart, stateHash: stateHash, active: function () { return !!(N.ctx && N.ctx.net && N.ctx.net.role); } };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
