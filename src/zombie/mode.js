/*
 * src/zombie/mode.js - registers zombie mode on globalThis._foHooks.
 *
 * The patched game.js looks up `_foHooks.modes.zombie` (ModeConfig) when a
 * match is started with gameMode "zombie"; when the registration is absent the
 * bundle behaves exactly like the 1v1 game. See docs/bundle-patches.md.
 *
 * ModeConfig fields used by game.js:
 *   refillAmmoOnRound / clearDropsOnRound   (round 1, P5/P6)
 *   data(baseData, options)   -> sim data table (P12)
 *   init(sim)                 once, before the first event (P18)
 *   match(sim, D)             replaces the 1v1 round machine (P14)
 *   trace(...) / melee(...)   hit detection hooks (P15/P16)
 *   buy(sim, player, id)      zombie shop (P17)
 *   players(opts, Bi)         client: player list (P21)
 *   bots(sim, opts, diff, seed) client: AI teammate controller (P22)
 * _foHooks.step(sim, commands) runs every tick after the players moved (P9).
 */
(function (Z) {
  "use strict";
  var root = typeof globalThis !== "undefined" ? globalThis : this;

  function initSim(sim) {
    var map = sim.map;
    sim._zr = { g: Z.nav.build(map), layout: Z.maps.layout(map), field: null, fieldKey: "", fieldTick: -999, lureFields: {} };
    Z.waves.init(sim);
    Z.perks.bind(sim);
    sim.events.on("util:detonate", function (e) { Z.items.onDetonate(sim, e); });
    // zombie-aware shop queries for the client
    sim.canShop = function (p) { return !!p && p.alive && sim.state.match.phase === "intermission" && Z.shop.inShop(sim, p); };
    sim.zombie = Z;
    if (Z.train) Z.train.init(sim);
    if (Z.daily) Z.daily.onInit(sim);
    if (Z.course) Z.course.init(sim); // training camp only (layout.course)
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
