/*
 * src/zombie/maps.js - zombie layout of maps that do not carry a `zombie`
 * section in map.json (the 1v1 maps). The train map (M6) ships its own section.
 *
 * Layout fields:
 *   entries   [{id, pos:[x,y,z], kind, fromWave}]  zombie spawn points
 *   shop      {min:[x,y,z], max:[x,y,z]}           where buying works between waves
 *   spawn     [{pos, yaw}]                         player start points
 */
(function (Z) {
  "use strict";
  var builtin = {
    range: {
      entries: [
        { id: "n1", pos: [-2.8, 0, -11.2], kind: "rear", fromWave: 1 },
        { id: "n2", pos: [3.4, 0, -11.2], kind: "rear", fromWave: 1 },
        { id: "n3", pos: [0.4, 0, -11.6], kind: "rear", fromWave: 1 },
        { id: "w1", pos: [-10.5, 0, -2], kind: "side", fromWave: 3 },
        { id: "e1", pos: [10.5, 0, -3], kind: "side", fromWave: 4 }
      ],
      shop: { min: [-4.9, -0.5, 8.4], max: [6.9, 3, 12.8] },
      shopLabel: { zh: "南出生院", en: "south yard" }
    }
  };

  function layout(map) {
    var j = map.json || {};
    if (j.zombie && j.zombie.entries) return j.zombie;
    if (builtin[map.id]) return builtin[map.id];
    // generic fallback: defend spawns are entries, attack buy zone is the shop
    var ent = (map.spawns.defend || []).map(function (s, i) { return { id: "d" + i, pos: s.pos.slice(), kind: "rear", fromWave: 1 }; });
    var bz = map.buyZones && map.buyZones.attack;
    return { entries: ent, shop: bz ? { min: bz.min, max: bz.max } : null };
  }

  Z.maps = { layout: layout, builtin: builtin };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
