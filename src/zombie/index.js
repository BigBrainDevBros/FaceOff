/*
 * src/zombie/index.js - Node entry: loads the zombie sim runtime in manifest
 * order and registers the mode. Returns the shared namespace.
 *   const Z = require('./src/zombie/index.js');   // registers _foHooks.modes.zombie
 *   Z.mode.unregister();                         // back to pure 1v1
 */
"use strict";
const path = require("path");
const manifest = require("./manifest.json");
const Z = (globalThis._foZ = globalThis._foZ || {});
Z.cfg = require(path.join(__dirname, manifest.json.cfg));
Z.weaponsJson = require(path.join(__dirname, manifest.json.weaponsJson));
for (const f of manifest.sim) require(path.join(__dirname, f));
Z.mode.register();
module.exports = Z;
