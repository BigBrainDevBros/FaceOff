/*
 * src/zombie/client/look.js - zombie mode palette: dusk at wave 1, night by wave 15.
 * Uses the base look module's "power" blend (day preset <-> night preset), which
 * moves sun, ambient, sky, band and fog together. Tunnels on the train dim it further.
 * Everything is restored when the run ends, so the 1v1 look never changes.
 */
(function (Z) {
  "use strict";
  var K = { ctx: null, on: false, cur: 1 };

  function look(ctx) { return ctx && ctx.modules && ctx.modules.look; }
  function target(ctx) {
    var zm = ctx.sim.state.zm, w = Math.max(1, zm.wave || 1);
    var p = 1 - 0.62 * Math.min(1, (w - 1) / 14); // wave 1: 1.0 (dusk preset), wave 15: 0.38 (night)
    if (zm.endless) p = 0.34;
    if (zm.train && zm.train.tunnel) p = Math.min(p, 0.2);
    return p;
  }
  function set(ctx, p) {
    var lk = look(ctx);
    if (!lk || !lk.applyPower) return;
    lk.power = p; lk.powerTo = p; lk.applyPower();
  }
  function start(ctx) {
    K.ctx = ctx; K.on = !!look(ctx); K.cur = target(ctx);
    if (K.on) set(ctx, K.cur);
  }
  function update(dt, ctx) {
    if (!K.on) return;
    var t = target(ctx), k = Math.min(1, dt * 1.5);
    K.cur += (t - K.cur) * k;
    if (Math.abs(t - K.cur) < 0.002) K.cur = t;
    set(ctx, Math.round(K.cur * 200) / 200);
  }
  function stop(ctx) {
    if (!K.on) return;
    K.on = false; set(ctx || K.ctx, 1);
  }
  Z.look = { start: start, update: update, stop: stop };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
