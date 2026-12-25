/*
 * src/meta/refund.js - "refund" in the 1v1 buy menu.
 *
 * The sim keeps a per-round list of the guns a player bought (bundle patch P29). While
 * the buy menu is open this module asks the sim (sim.state._foRf, patch P29) whether the
 * newest of them can still be refunded: buy time, inside the buy zone, still in its slot
 * and never fired. If so, a button appears in the menu footer; it, the R key, or a right
 * click on that gun's cell sends the buy id "!refund". The full price comes back and a
 * gun the purchase had pushed onto the ground returns to the hand.
 * Zombie mode has its own refund button in its shop (src/zombie/client/ui.js).
 */
(function (root) {
  "use strict";
  var M = root._foM;
  var btn = null, offer = null, sig = "", bound = null;

  function live(ctx) {
    return !!(ctx && ctx.hud && ctx.hud.buyOpen && ctx.sim && ctx.gameMode !== "zombie" && typeof ctx.sim.state._foRf === "function");
  }
  function gunName(ctx, id) {
    var d = ctx.DATA && ctx.DATA.weapons && ctx.DATA.weapons[id];
    return (d && d.name) || String(id).toUpperCase();
  }
  function send(ctx) {
    if (!offer || !ctx.input || !ctx.input.queueBuy) return;
    ctx.input.queueBuy("!refund");
    M.sfx && M.sfx("ui_click");
  }

  function ensure(ctx) {
    var ft = document.querySelector(".fo-buy .ft");
    if (!ft) return null;
    if (btn && btn.parentNode === ft) return btn;
    btn = M.el("button", "fm-refund");
    btn.type = "button";
    btn.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); send(M.ctx || ctx); });
    var tip = ft.querySelector(".tip");
    ft.insertBefore(btn, tip || null);
    // right click on the gun's own cell refunds it too
    var panel = document.querySelector(".fo-buy");
    if (panel && !panel._fmRefund) {
      panel._fmRefund = 1;
      panel.addEventListener("contextmenu", function (e) {
        var cell = e.target && e.target.closest && e.target.closest(".it[data-item]");
        if (!cell) return;
        e.preventDefault();
        if (offer && cell.dataset.item === offer.item) send(M.ctx || ctx);
      });
    }
    return btn;
  }

  function update(dt, ctx) {
    ctx = ctx || M.ctx;
    if (!live(ctx)) { offer = null; if (btn) btn.style.display = "none"; return; }
    var me = ctx.local && ctx.local();
    var r = null;
    try { r = me ? ctx.sim.state._foRf(me) : null; } catch (e) { r = null; }
    offer = r && r.ok ? r : null;
    var b = ensure(ctx);
    if (!b) return;
    var s = offer ? offer.item + "|" + offer.refund + "|" + M.lang() : "";
    if (s === sig && b.style.display !== "none" === !!offer) return;
    sig = s;
    if (!offer) { b.style.display = "none"; return; }
    b.style.display = "";
    b.innerHTML = "<span class='key'>R</span>" + M.T("退枪", "Refund") + " " + gunName(ctx, offer.item) + " <b>+$" + offer.refund + "</b>";
    b.title = M.T("买错了？买枪时间内、没开过枪就能全价退回（也可以右键这把枪的格子）", "Bought the wrong one? Full price back during buy time if it was never fired (or right-click its cell)");
  }

  function key(e) {
    if (e.code !== "KeyR" || e.repeat || !offer) return;
    var ctx = M.ctx;
    if (!live(ctx)) return;
    e.preventDefault();
    send(ctx);
  }

  function bind(ctx) {
    var ev = ctx && ctx.sim && ctx.sim.events;
    if (!ev || !ev.on || bound === ev || ctx.gameMode === "zombie") return;
    bound = ev;
    ev.on("eco:refund", function (e) {
      if (bound !== ev || e.playerId !== M.localId()) return;
      M.toast(M.T("已退回 ", "Refunded ") + gunName(ctx, e.item) + " +$" + e.refund + (e.restored ? M.T(" · 原来的枪回到手上", " · your old gun is back") : ""));
    });
  }

  M.css(".fo-buy .ft .fm-refund{margin-right:10px;padding:6px 12px;background:#1d2a3fd9;border:1px solid rgba(255,209,102,.6);color:#FFD166;font:700 13px/1.2 system-ui,sans-serif;letter-spacing:.04em;cursor:pointer;white-space:nowrap}" +
    ".fo-buy .ft .fm-refund:hover{background:#2a3b57}.fo-buy .ft .fm-refund .key{margin-right:6px}.fo-buy .ft .fm-refund b{color:#9be37a;margin-left:4px}");
  document.addEventListener("keydown", key, true);
  M.refund = { offer: function () { return offer; } };
  M.register({ update: update, onMatchStart: function (ctx) { bind(ctx || M.ctx); }, onMatchEnd: function () { offer = null; bound = null; } });
})(typeof globalThis !== "undefined" ? globalThis : window);
