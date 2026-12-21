/** @module src/zombie/index.js — Index module. */

"use strict";
const path = require("path");
const manifest = require("./manifest.json");
const Z = (globalThis._foZ = globalThis._foZ || {});
Z.cfg = require(path.join(__dirname, manifest.json.cfg));
Z.weaponsJson = require(path.join(__dirname, manifest.json.weaponsJson));
for (const f of manifest.sim) require(path.join(__dirname, f));
Z.mode.register();
module.exports = Z;
