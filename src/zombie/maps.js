/** @module src/zombie/maps.js — Maps module. */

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
    var ent = (map.spawns.defend || []).map(function (s, i) { return { id: "d" + i, pos: s.pos.slice(), kind: "rear", fromWave: 1 }; });
    var bz = map.buyZones && map.buyZones.attack;
    return { entries: ent, shop: bz ? { min: bz.min, max: bz.max } : null };
  }

  Z.maps = { layout: layout, builtin: builtin };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
