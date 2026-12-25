/*
 * src/zombie/bench.js - benchmark scene (sim side, shared by ?zbench=N in the
 * browser and tools/zombie-bench.js). Puts the run into a wave on the train with
 * exactly N zombies spread over the cars and the roof, stops further spawning and
 * keeps the players alive, so the cost of N zombies can be measured for a while.
 */
(function (Z) {
  "use strict";
  function setup(sim, n) {
    var st = sim.state, zm = st.zm, lib = Z.lib;
    // jump into wave 6 (all normal types except the boss)
    zm.wave = 5;
    for (var i = 0; i < 30 && st.match.phase !== "combat"; i++) { if (st.match.phase === "intermission") st.match.timeLeft = 0; sim.step({}); }
    zm.queue.length = 0;
    for (i = 0; i < st.enemies.length; i++) if (st.enemies[i].st !== "dead") { st.enemies[i].st = "dead"; zm.alive--; }
    st.enemies.length = 0;
    var types = ["normal", "normal", "normal", "runner", "armored", "exploder"], rs = { s: 99 };
    var g = sim._zr.g, lay = sim._zr.layout, x0 = -4, x1 = lay.train ? 39 : 10;
    for (i = 0; i < n; i++) {
      var x = x0 + lib.rnd(rs) * (x1 - x0), roof = lib.rnd(rs) < 0.2, z = (lib.rnd(rs) - 0.5) * 2.4;
      var nd = Z.nav.nearestWalkable(g, x, roof ? 2.7 : 0, z, 3);
      var pos = nd >= 0 ? Z.nav.nodePos(g, nd).slice() : [x, 0, 0];
      var t = types[i % types.length], zz = Z.zombies.spawn(sim, t === "exploder" ? "normal" : t, { pos: pos, yaw: 0, kind: "rear" });
      zz.pos = pos; zz.st = "walk"; zz.t = st.time - 2;
    }
    zm.bench = { n: n };
  }
  // keep the scene alive: players do not die, zombies that die are replaced
  function hold(sim) {
    var st = sim.state, zm = st.zm;
    for (var i = 0; i < st.players.length; i++) if (st.players[i].alive) st.players[i].hp = 100;
    if (zm.bench && zm.alive < zm.bench.n) {
      var g = sim._zr.g, nd = Z.nav.nearestWalkable(g, 2, 0, 0, 3), pos = nd >= 0 ? Z.nav.nodePos(g, nd).slice() : [2, 0, 0];
      var zz = Z.zombies.spawn(sim, "normal", { pos: pos, yaw: 0, kind: "rear" }); zz.st = "walk";
    }
  }
  Z.benchScene = { setup: setup, hold: hold };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
