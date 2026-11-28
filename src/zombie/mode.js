/*
 * src/zombie/mode.js - zombie mode registration (groundwork only, no gameplay).
 *
 * Populates globalThis._foHooks, which the patched game.js reads through its
 * tiny dispatcher (_foH / _foModeCfg / _foCall). When _foHooks is absent the
 * bundle behaves exactly as the unpatched 1v1 game.
 *
 * Works as:
 *   - Node CommonJS: require('./mode.js') registers hooks and exports the API.
 *     config.json next to this file is read if present.
 *   - Browser classic script: <script src="src/zombie/mode.js"></script>
 *     registers hooks on window. Config can be supplied beforehand via
 *     globalThis._foZombieConfig (no fetch is done here).
 *
 * Hook object shape (globalThis._foHooks):
 *   modes: { [gameMode]: ModeConfig }   looked up by _foModeCfg(gm) in game.js
 *   step(sim, commands)                  called once per sim tick, only when
 *                                        the active mode has a ModeConfig
 *
 * ModeConfig fields read by game.js (all optional; missing = 1v1 behaviour):
 *   refillAmmoOnRound      false => do not refill mag/reserve on round reset
 *   clearDropsOnRound      false => keep dropped guns across round reset
 *   bulletContinuesAfterHit true => hitscan loop does not stop on a character
 *                          hit (interface for future AWP penetration; NOT
 *                          implemented - see docs/bundle-patches.md caveat)
 * ModeConfig fields not yet read by game.js (declared for round 2):
 *   economyTable, allowedWeapons, minPlayers, maxPlayers
 */
(function (root, factory) {
  var api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  else root._foZombie = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  // Load agent B's config.json if available. Only optional fields are used.
  function loadConfig() {
    if (root._foZombieConfig) return root._foZombieConfig;
    if (typeof require === "function") {
      try {
        return require("./config.json");
      } catch (e) {
        /* config not written yet: fall through to defaults */
      }
    }
    return {};
  }

  var config = loadConfig();

  // Zombie mode declaration. classic/mirror/escalation are intentionally NOT
  // listed: their code paths in game.js stay hard-coded.
  var zombieMode = {
    id: "zombie",
    minPlayers: 1,
    maxPlayers: 4,
    refillAmmoOnRound: false,
    clearDropsOnRound: false,
    bulletContinuesAfterHit: false,
    economyTable: config.economyTable || "zombie",
    allowedWeapons: Array.isArray(config.allowedWeapons)
      ? config.allowedWeapons.slice()
      : [],
    config: config
  };

  // Per-tick hook. No-op this round apart from guaranteeing the enemies list.
  function step(sim /*, commands */) {
    var st = sim && sim.state;
    if (st && !Array.isArray(st.enemies)) st.enemies = [];
  }

  var hooks = root._foHooks || (root._foHooks = {});
  hooks.modes = hooks.modes || {};
  hooks.modes.zombie = zombieMode;
  hooks.step = step;

  // Remove the registration again (restores pure 1v1 behaviour).
  function unregister() {
    if (root._foHooks && root._foHooks.modes) delete root._foHooks.modes.zombie;
    if (root._foHooks && root._foHooks.step === step) delete root._foHooks.step;
  }

  return { mode: zombieMode, config: config, hooks: hooks, unregister: unregister };
});
