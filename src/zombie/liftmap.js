/*
 * src/zombie/liftmap.js - generator of the freight lift map (optional map, M11).
 * A 12 x 12 m open platform rising up a shaft. Pure data like trainmap.js: collision,
 * zombie layout and a visual box list (client/liftview.js makes the GLB and moves the
 * shaft walls). Zombies climb over the edge at the hazard-striped gates; the four
 * sides open one after another (north and south from wave 1, east 3, west 5).
 * The supply cage in the south-east corner is the shop.
 */
(function (Z) {
  "use strict";
  var S = 6, T = 0.12; // half size, wall thickness
  var MATS = {
    deck: [0.33, 0.34, 0.36], plate: [0.42, 0.43, 0.45], rail: [0.85, 0.66, 0.16], hazard: [0.12, 0.12, 0.13], machine: [0.29, 0.33, 0.4],
    crate: [0.6, 0.48, 0.29], crate2: [0.5, 0.4, 0.25], cage: [0.24, 0.42, 0.3], counter: [0.55, 0.36, 0.2], frame: [0.2, 0.22, 0.25], lamp: [1.0, 0.85, 0.5]
  };
  function build() {
    var col = [], vis = [];
    function C(x0, x1, y0, y1, z0, z1, s) { col.push({ b: [x0, y0, z0, x1, y1, z1], s: s || "metal" }); }
    function V(x0, x1, y0, y1, z0, z1, m) { vis.push({ car: 0, mat: m, b: [x0, y0, z0, x1, y1, z1] }); }
    function B(x0, x1, y0, y1, z0, z1, m, s) { C(x0, x1, y0, y1, z0, z1, s); V(x0, x1, y0, y1, z0, z1, m); }
    // deck with plate seams
    B(-S, S, -0.3, 0, -S, S, "deck", "metal");
    for (var k = -S + 2; k < S; k += 2) { V(k - 0.03, k + 0.03, 0, 0.005, -S, S, "plate"); V(-S, S, 0, 0.005, k - 0.03, k + 0.03, "plate"); }
    V(-S - 0.3, S + 0.3, -1.2, -0.3, -S - 0.3, S + 0.3, "frame");
    // railing: yellow bars with gaps at the gates; invisible walls all round keep players on the deck
    var gates = { n: [-3, 3], s: [-3], e: [-3], w: [0, -3] };
    function rail(side) {
      var g = gates[side].slice().sort(function (a, b) { return a - b; }), a = -S;
      g.forEach(function (c) { seg(side, a, c - 0.8); hazard(side, c); a = c + 0.8; });
      seg(side, a, S);
    }
    function seg(side, a, b) {
      if (b - a < 0.05) return;
      if (side === "n") V(a, b, 0.95, 1.05, -S, -S + 0.08, "rail"), V(a, b, 0.45, 0.52, -S, -S + 0.06, "rail");
      if (side === "s") V(a, b, 0.95, 1.05, S - 0.08, S, "rail"), V(a, b, 0.45, 0.52, S - 0.06, S, "rail");
      if (side === "e") V(S - 0.08, S, 0.95, 1.05, a, b, "rail"), V(S - 0.06, S, 0.45, 0.52, a, b, "rail");
      if (side === "w") V(-S, -S + 0.08, 0.95, 1.05, a, b, "rail"), V(-S, -S + 0.06, 0.45, 0.52, a, b, "rail");
      for (var p = a; p <= b + 0.01; p += 2) {
        var q = Math.min(p, b - 0.06);
        if (side === "n") V(q, q + 0.06, 0, 1.05, -S, -S + 0.06, "rail");
        if (side === "s") V(q, q + 0.06, 0, 1.05, S - 0.06, S, "rail");
        if (side === "e") V(S - 0.06, S, 0, 1.05, q, q + 0.06, "rail");
        if (side === "w") V(-S, -S + 0.06, 0, 1.05, q, q + 0.06, "rail");
      }
    }
    function hazard(side, c) { // striped edge plate at a gate
      for (var i = 0; i < 4; i++) {
        var a = c - 0.8 + i * 0.4, b = a + 0.2;
        if (side === "n") V(a, b, 0, 0.02, -S, -S + 0.3, "hazard");
        if (side === "s") V(a, b, 0, 0.02, S - 0.3, S, "hazard");
        if (side === "e") V(S - 0.3, S, 0, 0.02, a, b, "hazard");
        if (side === "w") V(-S, -S + 0.3, 0, 0.02, a, b, "hazard");
      }
    }
    ["n", "s", "e", "w"].forEach(rail);
    C(-S - 0.3, S + 0.3, 0, 4, -S - 0.3, -S, "metal"); C(-S - 0.3, S + 0.3, 0, 4, S, S + 0.3, "metal");
    C(-S - 0.3, -S, 0, 4, -S, S, "metal"); C(S, S + 0.3, 0, 4, -S, S, "metal");
    // centre: winch housing (cover), cable posts, overhead frame
    B(-1.1, 1.1, 0, 1.4, -1.1, 1.1, "machine", "metal");
    V(-0.5, 0.5, 1.4, 1.7, -0.5, 0.5, "frame");
    [[-S, -S], [S - 0.25, -S], [-S, S - 0.25], [S - 0.25, S - 0.25]].forEach(function (c) { V(c[0], c[0] + 0.25, 0, 7, c[1], c[1] + 0.25, "frame"); });
    V(-S, S, 6.8, 7.1, -0.15, 0.15, "frame"); V(-0.15, 0.15, 6.8, 7.1, -S, S, "frame");
    V(-0.6, 0.6, 6.6, 6.8, -0.6, 0.6, "lamp");
    // crates
    [[-4.2, -3.0, -1.2, 0.0, 1.1, "crate"], [2.2, 3.4, -4.4, -3.2, 1.2, "crate2"], [-4.6, -3.4, 2.4, 3.6, 1.0, "crate2"], [3.0, 4.0, -0.6, 0.6, 1.6, "crate"]]
      .forEach(function (c) { B(c[0], c[1], 0, c[4], c[2], c[3], c[5], "wood"); });
    // supply cage (shop) in the south-east corner
    V(3.2, S, 0, 2.4, 3.2, 3.26, "cage"); V(3.2, 3.26, 0, 2.4, 3.2, S, "cage"); V(3.2, S, 2.35, 2.45, 3.2, S, "cage");
    B(4.2, 5.6, 0, 1.0, 4.9, S - 0.1, "counter", "wood");
    // track bed far below so nothing falls forever
    C(-30, 30, -40.2, -40, -30, 30, "concrete");

    var surfaces = ["metal", "wood", "cloth", "glass", "dirt", "concrete"], verts = [], idx = [], triS = [], triF = [];
    col.forEach(function (c) {
      var b = c.b, base = verts.length / 3, s = Math.max(0, surfaces.indexOf(c.s));
      for (var i = 0; i < 8; i++) verts.push(i & 1 ? b[3] : b[0], i & 2 ? b[4] : b[1], i & 4 ? b[5] : b[2]);
      [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]].forEach(function (f) {
        idx.push(base + f[0], base + f[1], base + f[2], base + f[0], base + f[2], base + f[3]); triS.push(s, s); triF.push(0, 0);
      });
    });
    verts = verts.map(Z.lib.r3);
    var nodes = [], edges = [];
    for (var gx = -4; gx <= 4; gx += 4) for (var gz = -4; gz <= 4; gz += 4) { if (gx === 0 && gz === 0) continue; nodes.push({ id: "l" + nodes.length, pos: [gx, 0, gz], tags: [] }); }
    for (var i = 0; i < nodes.length; i++) edges.push({ a: nodes[i].id, b: nodes[(i + 1) % nodes.length].id });
    var e = function (id, x, z, fromWave) { return { id: id, pos: [x, 0.01, z], kind: "rear", fromWave: fromWave }; };
    var layout = {
      entries: [e("n1", -3, -5.4, 1), e("n2", 3, -5.4, 1), e("s1", -3, 5.4, 1), e("e1", 5.4, -3, 3), e("w1", -5.4, 0, 5), e("w2", -5.4, -3, 5)],
      shop: { min: [3.3, -0.5, 3.3], max: [S, 2.4, S] },
      shopLabel: { zh: "补给笼", en: "supply cage" },
      spawn: [{ pos: [-1, 0, 4], yaw: 0 }, { pos: [1, 0, 4], yaw: 0 }]
    };
    var json = {
      format: "duel-map/1", id: "lift", name: "货运电梯", en: "FREIGHT LIFT", desc: "竖井里不断上升的平台", glb: "lift.glb",
      bounds: { min: [-30, -40.2, -30], max: [30, 8, 30] },
      collision: { vertices: verts, indices: idx, triSurface: triS, triFlags: triF, surfaces: surfaces },
      spawns: { attack: layout.spawn.map(function (s) { return { pos: s.pos.slice(), yaw: s.yaw }; }), defend: layout.spawn.map(function (s) { return { pos: s.pos.slice(), yaw: s.yaw }; }) },
      buyZones: { attack: { min: layout.shop.min.slice(), max: layout.shop.max.slice() }, defend: { min: layout.shop.min.slice(), max: layout.shop.max.slice() } },
      switches: [], breakables: [], lifts: [],
      areas: [{ id: "deck", label: "平台", level: "street", min: [-S, -0.5, -S], max: [S, 3, S] }],
      nav: { nodes: nodes, edges: edges },
      meta: { theme: "lift", sun: [0.2, 0.9, 0.3], skyColor: "#10131c", play: [-S, S, -S, S, 4] },
      look: { sunAzimuth: 60, sunElevation: 70, sky: "#3b3f52", skyBand: "#5a5040", shade: "#7d7f92", fog: "#2c2f3c", fogDensity: 0.02 },
      zombie: layout
    };
    return { json: json, vis: vis, mats: MATS };
  }
  var cached = null;
  Z.liftMap = Z.liftMap || {};
  Z.liftMap.build = function () { return cached || (cached = build()); };
  Z.liftMap.MATS = MATS;
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
