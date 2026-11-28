/*
 * src/zombie/client/bench.js - ?zbench=N : N zombies on the train, the player looks
 * down the aisle, frame times are recorded for 10 s (after a 2 s warm-up) and shown
 * in a box; the numbers are also in window.__zbench for scripts.
 *   index.html?zbench=150           (&secs=20 for a longer run)
 */
(function (Z) {
  "use strict";
  var B = { on: false, n: 0, t: 0, warm: 2, secs: 10, frames: [], sim: [], box: null, done: false };

  function start(n, params) {
    B.n = Math.max(1, Math.min(400, n | 0)); B.secs = +(params && params.get && params.get("secs")) || 10;
    B.on = true; B.done = false; B.t = 0; B.frames = []; B.sim = [];
    return Z.client.start({ mapId: "train", seed: 7, bench: true }).then(function () {
      var c = Z.client.state.ctx, sim = c.sim;
      Z.benchScene.setup(sim, B.n);
      var p = sim.state.players[0];
      p.pos = [44, 0.02, 0]; p.vel = [0, 0, 0];
      // time the sim step
      var step = sim.step.bind(sim);
      sim.step = function (cmds) { var a = performance.now(); var r = step(cmds); B.sim.push(performance.now() - a); return r; };
      box(); show(B.n + " zombies · " + (B.secs | 0) + " s …");
    });
  }
  function box() {
    if (B.box) return;
    B.box = document.createElement("div");
    B.box.style.cssText = "position:fixed;left:16px;top:16px;z-index:9999;padding:10px 14px;background:#0d1626ee;color:#cfe8ff;font:600 13px/1.5 ui-monospace,monospace;border:2px solid #000;box-shadow:3px 3px 0 #000;white-space:pre";
    document.body.appendChild(B.box);
  }
  function show(s) { if (B.box) B.box.textContent = "ZBENCH  " + s; }
  function stats(a) {
    var s = a.slice().sort(function (x, y) { return x - y; }), sum = 0;
    for (var i = 0; i < s.length; i++) sum += s[i];
    return { avg: s.length ? sum / s.length : 0, p95: s.length ? s[Math.floor(s.length * 0.95)] : 0, n: s.length };
  }
  function update(dt, ctx) {
    if (!B.on || B.done || !ctx.sim || !ctx.sim.state.zm || !ctx.sim.state.zm.bench) return;
    Z.benchScene.hold(ctx.sim);
    ctx.input.state.yaw = Math.PI / 2; ctx.input.state.pitch = -0.05;
    B.t += dt;
    if (B.t < B.warm) { B.sim.length = 0; return; }
    B.frames.push(dt * 1000);
    if (B.t >= B.warm + B.secs) {
      B.done = true;
      var f = stats(B.frames), s = stats(B.sim), r = ctx.renderer && ctx.renderer.info ? ctx.renderer.info.render : {};
      var res = { zombies: ctx.sim.state.zm.alive, frames: f.n, fps: +(1000 / f.avg).toFixed(1), frameMs: +f.avg.toFixed(2), frameP95: +f.p95.toFixed(2), simMs: +s.avg.toFixed(3), simP95: +s.p95.toFixed(3), calls: r.calls, tris: r.triangles, ua: navigator.userAgent };
      window.__zbench = res;
      show(res.zombies + " zombies\nfps " + res.fps + "  (frame " + res.frameMs + " ms, p95 " + res.frameP95 + ")\nsim " + res.simMs + " ms/tick (p95 " + res.simP95 + ")\ndraw calls " + res.calls + "  triangles " + res.tris);
    } else if ((B.frames.length % 30) === 0) show(B.n + " zombies · " + Math.ceil(B.warm + B.secs - B.t) + " s …");
  }
  Z.bench = { start: start, update: update, state: B };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
