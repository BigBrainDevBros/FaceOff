/*
 * src/zombie/client/bot.js - "Solo + AI teammate": the player list for the match
 * (Z.lobby.players, called by the patched startMatch) and the controller that
 * drives the teammate with the shared zombie brain (src/zombie/brain.js).
 * The teammate follows the player, revives them, picks random mods, and its
 * ammo is free (sim rule, coop.js). Skill follows the bot difficulty setting.
 */
(function (Z) {
  "use strict";
  var L = Z.lib.L, T = Z.lib.T;
  var SKILL = { easy: "high", normal: "pro", medium: "pro", hard: "pro", expert: "pro", pro: "pro" };

  function players(opts) {
    var o = opts || {}, me = { name: o.playerName || T(L("你", "You")), team: 0, isBot: false };
    if (!o.zbot) return [me];
    return [me, { name: T(L("队友（人机）", "Teammate (AI)")), team: 0, isBot: true }];
  }

  function controller(sim, opts, diff, seed) {
    var bots = [];
    sim.state.players.forEach(function (p) {
      if (!p.isBot) return;
      var b = Z.brain.makeBot({ id: p.id, seed: (seed | 0) + 17 * p.id, skill: SKILL[diff] || "pro", perkPolicy: "smart", mate: 0 });
      b.id = p.id;
      bots.push(b);
    });
    return {
      bots: bots,
      commands: function (c) { c = c || {}; for (var i = 0; i < bots.length; i++) c[bots[i].id] = bots[i].command(sim); return c; },
      debug: function () { return []; }
    };
  }

  Z.lobby = { players: players };
  Z.bot = { controller: controller };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
