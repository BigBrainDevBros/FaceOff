#!/usr/bin/env node
/*
 * src/zombie/dry-run.js - headless smoke test for the zombie hook groundwork.
 *
 * Usage: node src/zombie/dry-run.js [game.js] [assetsDir] [ticks]
 *   game.js   default build/unpacked/assets/game.js
 *   assetsDir default dirname(game.js) (needs maps/<id>/map.json)
 *   ticks     default 600
 *
 * Builds the sim module the same way build/base/mk.js does (slice from
 * "var Nr={" to "var av={"), registers src/zombie/mode.js, starts gameMode
 * "zombie" with one player and steps the given number of ticks.
 * Exits 0 on success, 1 on any error.
 */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");

const repo = path.resolve(__dirname, "..", "..");
const gamePath = path.resolve(process.argv[2] || path.join(repo, "build/unpacked/assets/game.js"));
const assets = path.resolve(process.argv[3] || path.dirname(gamePath));
const ticks = +(process.argv[4] || 600);

function fail(msg) {
  console.error("dry-run FAILED: " + msg);
  process.exit(1);
}

try {
  // 1. Slice the simulation part of the bundle into a temporary module.
  const src = fs.readFileSync(gamePath, "utf8");
  const a = src.indexOf("var Nr={"), b = src.indexOf("var av={");
  if (a < 0 || b < 0 || b <= a) fail("slice anchors not found in " + gamePath);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "fo-dry-"));
  const modPath = path.join(tmp, "simmod.js");
  fs.writeFileSync(modPath, src.slice(a, b) + "\nmodule.exports={Bi,vT,IT,Td,sv};\n");

  // 2. Register zombie hooks, then load the sim.
  const zombie = require("./mode.js");
  const { Bi, vT, Td, sv } = require(modPath);

  // 3. Pick a map and start a one-player zombie sim.
  const maps = fs.readdirSync(path.join(assets, "maps")).filter(m =>
    fs.existsSync(path.join(assets, "maps", m, "map.json")));
  if (!maps.length) fail("no maps under " + assets);
  const mapId = maps.includes("range") ? "range" : maps[0];
  const map = Td(JSON.parse(fs.readFileSync(path.join(assets, "maps", mapId, "map.json"), "utf8")));
  const players = [sv(Bi, { spectate: true, botName: "B" })[0]];
  const sim = vT({ data: Bi, map, seed: 1, players, options: { gameMode: "zombie" } });

  if (sim.state.match.gameMode !== undefined && sim.state.match.gameMode !== "zombie")
    fail("match.gameMode is " + sim.state.match.gameMode + ", expected zombie");
  if (!Array.isArray(sim.state.enemies)) fail("state.enemies missing");

  // 4. Step with empty commands.
  for (let i = 0; i < ticks; i++) sim.step({});

  const st = sim.state;
  console.log(JSON.stringify({
    ok: true,
    gameJs: path.relative(repo, gamePath),
    map: mapId,
    gameMode: st.match.gameMode,
    players: st.players.length,
    ticks: st.tick,
    time: +st.time.toFixed(2),
    phase: st.match.phase,
    round: st.match.round,
    enemies: st.enemies.length,
    economyTable: zombie.mode.economyTable,
    allowedWeapons: zombie.mode.allowedWeapons
  }));
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
} catch (e) {
  fail(e && e.stack || String(e));
}
