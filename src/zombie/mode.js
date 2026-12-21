/** @module src/zombie/mode.js — Mode module. */

(function (Z) {
  "use strict";
  var root = typeof globalThis !== "undefined" ? globalThis : this;

  function initSim(sim) {
    var map = sim.map;
    sim._zr = { g: Z.nav.build(map), layout: Z.maps.layout(map), field: null, fieldKey: "", fieldTick: -999, lureFields: {} };
    Z.waves.init(sim);
    Z.perks.bind(sim);
    sim.events.on("util:detonate", function (e) { Z.items.onDetonate(sim, e); });
    sim.canShop = function (p) { return !!p && p.alive && sim.state.match.phase === "intermission" && Z.shop.inShop(sim, p); };
    sim.zombie = Z;
    if (Z.train) Z.train.init(sim);
    if (Z.daily) Z.daily.onInit(sim);
    if (Z.course) Z.course.init(sim);
  }

  var zombieMode = {
    id: "zombie",
    minPlayers: 1,
    maxPlayers: 2,
    refillAmmoOnRound: false,
    clearDropsOnRound: false,
    bulletContinuesAfterHit: false,
    economyTable: "zombie",
    allowedWeapons: [],
    data: function (base) { return Z.data.buildData(base); },
    init: initSim,
    match: function (sim, D) { return sim.state.zm && sim.state.zm.course ? Z.course.match(sim, D) : Z.waves.match(sim, D); },
    trace: function (sim, p, def, wid, o, d, segLen, travelled, wallMul, traces, rs, sight, ads) {
      return Z.combat.trace(sim, p, def, wid, o, d, segLen, travelled, wallMul, traces, rs, sight, ads);
    },
    melee: function (sim, p, def, wid, V, mc, o, d) { return Z.combat.melee(sim, p, def, wid, V, mc, o, d); },
    buy: function (sim, p, id) { Z.shop.buy(sim, p, id); },
    players: function (opts) {
      var o = opts || {}, n = Z.lobby ? Z.lobby.players(o) : [{ name: o.playerName || "你", team: 0, isBot: false }];
      return n;
    },
    bots: function (sim, opts, diff, seed) { return (Z.bot && Z.bot.controller(sim, opts, diff, seed)) || { bots: [], commands: function (c) { return c; }, debug: function () { return []; } }; }
  };

  function register() {
    zombieMode.allowedWeapons = (Z.cfg.allowedWeapons || []).slice();
    var hooks = root._foHooks || (root._foHooks = {});
    hooks.modes = hooks.modes || {};
    hooks.modes.zombie = zombieMode;
    hooks.step = function (sim, cmds) { if (sim.state.zm) Z.waves.step(sim, cmds); };
    return hooks;
  }
  function unregister() {
    var h = root._foHooks;
    if (h && h.modes) delete h.modes.zombie;
    if (h) delete h.step;
  }

  Z.mode = { config: zombieMode, register: register, unregister: unregister, initSim: initSim };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
