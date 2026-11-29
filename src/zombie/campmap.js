/*
 * src/zombie/campmap.js - generator of the training camp (map id "camp").
 * A straight course of five rooms running towards -z, used only by the two
 * tutorials (src/zombie/course.js). Pure data like liftmap.js: collision, layout
 * and a visual box list; client/campview.js makes the GLB and draws the doors.
 *
 *   A  walk        z   0 .. -12   start, a marked pad at the far end
 *   B  obstacles   z -12 .. -26   a low wall to jump, a beam to crouch under
 *   C  range       z -26 .. -44   dummies at the far wall
 *   D  shop        z -44 .. -54   the whole room is the buy zone
 *   E  arena       z -54 .. -76   crates, dummies, the last fight
 * Between two rooms stands a wall with a doorway; the door is a dynamic box
 * (ids "zc_g0" .. "zc_g3") that the course opens.
 */
(function (Z) {
  "use strict";
  var W = 4, H = 4, T = 0.2; // half width, wall height, half wall thickness
  var DOOR = 1.3, DOORH = 2.6; // doorway half width and height
  var ROOMS = [
    { id: "walk", z0: 0, z1: -12, name: { zh: "移动", en: "Movement" }, floor: "fa" },
    { id: "jump", z0: -12, z1: -26, name: { zh: "障碍", en: "Obstacles" }, floor: "fb" },
    { id: "range", z0: -26, z1: -44, name: { zh: "靶场", en: "Range" }, floor: "fa" },
    { id: "shop", z0: -44, z1: -54, name: { zh: "商店", en: "Shop" }, floor: "fs" },
    { id: "arena", z0: -54, z1: -76, name: { zh: "实战", en: "Arena" }, floor: "fb" }
  ];
  var GATES = [-12, -26, -44, -54];
  var END = -76;
  var MATS = {
    fa: [0.42, 0.44, 0.47], fb: [0.37, 0.39, 0.43], fs: [0.3, 0.4, 0.36], line: [0.95, 0.78, 0.25], pad: [0.18, 0.78, 0.72],
    wall: [0.62, 0.6, 0.55], wall2: [0.5, 0.49, 0.47], trim: [0.16, 0.2, 0.28], frame: [0.95, 0.62, 0.2], block: [0.78, 0.4, 0.22],
    beam: [0.25, 0.45, 0.75], crate: [0.6, 0.48, 0.29], crate2: [0.5, 0.4, 0.25], counter: [0.5, 0.33, 0.2], cage: [0.24, 0.42, 0.3],
    target: [0.86, 0.86, 0.82], red: [0.8, 0.2, 0.18], lamp: [1.0, 0.9, 0.6]
  };
  var LOW = { z: -16, h: 0.85 }, BEAM = { z: -21, y: 1.45 };

  function build() {
    var col = [], vis = [];
    function C(x0, x1, y0, y1, z0, z1, s) { col.push({ b: [x0, y0, Math.min(z0, z1), x1, y1, Math.max(z0, z1)], s: s || "concrete" }); }
    function V(x0, x1, y0, y1, z0, z1, m) { vis.push({ car: 0, mat: m, b: [x0, y0, Math.min(z0, z1), x1, y1, Math.max(z0, z1)] }); }
    function B(x0, x1, y0, y1, z0, z1, m, s) { C(x0, x1, y0, y1, z0, z1, s); V(x0, x1, y0, y1, z0, z1, m); }

    // floor per room, with a seam line at every 4 m
    C(-W - 1, W + 1, -0.4, 0, 1, END - 1, "concrete");
    ROOMS.forEach(function (r) {
      V(-W, W, -0.4, 0, r.z0, r.z1, r.floor);
      for (var z = r.z0 - 4; z > r.z1 + 0.5; z -= 4) V(-W, W, 0, 0.004, z - 0.02, z + 0.02, "trim");
    });
    // outer walls: lower band darker, a trim strip on top
    [[-W - 2 * T, -W], [W, W + 2 * T]].forEach(function (x) {
      C(x[0], x[1], 0, H + 3, 0.4, END - 0.4, "concrete");
      V(x[0], x[1], 0, 1.1, 0.4, END - 0.4, "wall2"); V(x[0], x[1], 1.1, H, 0.4, END - 0.4, "wall"); V(x[0] - 0.03, x[1] + 0.03, H, H + 0.15, 0.4, END - 0.4, "trim");
    });
    // end walls (the invisible part above keeps grenades and jumps inside)
    [[0.4, 0], [END, END - 0.4]].forEach(function (z) {
      C(-W, W, 0, H + 3, z[0], z[1], "concrete");
      V(-W, W, 0, 1.1, z[0], z[1], "wall2"); V(-W, W, 1.1, H, z[0], z[1], "wall"); V(-W, W, H, H + 0.15, z[0], z[1], "trim");
    });
    // gate walls with a doorway; the door itself is dynamic (course.js)
    GATES.forEach(function (z) {
      B(-W, -DOOR, 0, H, z + T, z - T, "wall", "concrete"); B(DOOR, W, 0, H, z + T, z - T, "wall", "concrete");
      B(-DOOR, DOOR, DOORH, H, z + T, z - T, "wall", "concrete");
      C(-W, W, H, H + 3, z + T, z - T, "concrete");
      V(-DOOR - 0.12, -DOOR, 0, DOORH + 0.12, z + T + 0.03, z - T - 0.03, "frame"); V(DOOR, DOOR + 0.12, 0, DOORH + 0.12, z + T + 0.03, z - T - 0.03, "frame");
      V(-DOOR - 0.12, DOOR + 0.12, DOORH, DOORH + 0.12, z + T + 0.03, z - T - 0.03, "frame");
      V(-W, W, H, H + 0.15, z + T, z - T, "trim");
    });

    // A: the pad to walk to, arrows on the floor
    V(-1.4, 1.4, 0, 0.01, -8.6, -10.6, "pad");
    for (var a = -3; a > -8; a -= 1.6) V(-0.25, 0.25, 0, 0.006, a, a - 0.8, "line");
    // B: low wall (jump) and beam (crouch), hazard lines in front of each
    B(-W, W, 0, LOW.h, LOW.z + 0.2, LOW.z - 0.2, "block", "concrete");
    V(-W, W, 0, 0.006, LOW.z + 1.3, LOW.z + 1.1, "line");
    B(-W, W, BEAM.y, H, BEAM.z + 0.35, BEAM.z - 0.35, "beam", "metal");
    V(-W, W, 0, 0.006, BEAM.z + 1.4, BEAM.z + 1.2, "line");
    // C: firing line, lane dividers on the floor, a backstop with target rings
    V(-W, W, 0, 0.006, -31.9, -32.1, "line");
    [-1.4, 1.4].forEach(function (x) { V(x - 0.03, x + 0.03, 0, 0.005, -32.2, -43.6, "trim"); });
    V(-W + 0.01, W - 0.01, 0, H - 0.4, -43.75, -43.8, "wall2");
    [-2.7, 0, 2.7].forEach(function (x) { V(x - 0.7, x + 0.7, 1.5, 2.9, -43.72, -43.76, "target"); V(x - 0.25, x + 0.25, 1.95, 2.45, -43.69, -43.73, "red"); });
    // D: counter and shelves along the left wall, a cage on the right, floor frame
    B(-W, -W + 1.0, 0, 1.0, -46, -52, "counter", "wood");
    V(-W, -W + 0.3, 1.4, 1.5, -46, -52, "counter"); V(-W, -W + 0.3, 2.0, 2.1, -46, -52, "counter");
    [-46.6, -48.2, -49.8, -51.4].forEach(function (z, i) { V(-W + 0.05, -W + 0.28, 1.5, 1.5 + 0.22 + 0.06 * (i % 2), z, z - 0.7, i % 2 ? "crate" : "trim"); });
    B(W - 1.1, W, 0, 1.2, -47, -48.6, "crate", "wood"); B(W - 1.0, W, 0, 0.8, -49.2, -50.6, "crate2", "wood");
    V(-W, W, 0, 0.006, -44.3, -44.5, "pad"); V(-W, W, 0, 0.006, -53.5, -53.7, "pad");
    // E: cover and a red line where the dummies stand
    [[-3.0, -1.8, -59, -60.2, 1.1, "crate"], [1.6, 3.0, -61.5, -62.7, 1.2, "crate2"], [-2.6, -1.4, -69, -70.2, 1.0, "crate2"], [2.0, 3.2, -70.5, -71.7, 1.3, "crate"]]
      .forEach(function (c) { B(c[0], c[1], 0, c[4], c[2], c[3], c[5], "wood"); });
    V(-W, W, 0, 0.006, -63.9, -64.1, "red");
    V(-1.2, 1.2, 0, 2.8, END + 0.02, END + 0.06, "trim"); V(-1.0, 1.0, 0, 2.6, END + 0.06, END + 0.09, "wall2"); // the shutter zombies come through

    var surfaces = ["metal", "wood", "cloth", "glass", "dirt", "concrete"], verts = [], idx = [], triS = [], triF = [];
    col.forEach(function (c) {
      var b = c.b, base = verts.length / 3, s = Math.max(0, surfaces.indexOf(c.s));
      for (var i = 0; i < 8; i++) verts.push(i & 1 ? b[3] : b[0], i & 2 ? b[4] : b[1], i & 4 ? b[5] : b[2]);
      [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]].forEach(function (f) {
        idx.push(base + f[0], base + f[1], base + f[2], base + f[0], base + f[2], base + f[3]); triS.push(s, s); triF.push(0, 0);
      });
    });
    verts = verts.map(Z.lib.r3);
    var nodes = ROOMS.map(function (r, i) { return { id: "c" + i, pos: [0, 0, (r.z0 + r.z1) / 2], tags: [] }; }), edges = [];
    for (var i = 0; i + 1 < nodes.length; i++) edges.push({ a: nodes[i].id, b: nodes[i + 1].id });
    var layout = {
      course: true,
      rooms: ROOMS, gates: GATES.map(function (z, k) { return { id: "zc_g" + k, z: z, min: [-DOOR, 0, z - T * 0.6], max: [DOOR, DOORH, z + T * 0.6] }; }),
      entries: [{ id: "e1", pos: [-0.6, 0.01, -74.6], kind: "rear", fromWave: 1, yaw: Math.PI }, { id: "e2", pos: [0.6, 0.01, -74.6], kind: "rear", fromWave: 1, yaw: Math.PI }],
      shop: { min: [-W, -0.5, -54 + T], max: [W, 3, -44 - T] },
      shopLabel: { zh: "商店间", en: "shop room" },
      spawn: [{ pos: [0, 0, -2], yaw: 0 }, { pos: [1, 0, -2], yaw: 0 }],
      pad: [0, -9.6], low: LOW, beam: BEAM,
      rangeDummies: [[-2.7, -42.6], [0, -42.6], [2.7, -42.6]],
      arenaDummies: [[-2.4, -64], [0, -64], [2.4, -64]],
      shopStart: [0, 0, -46.2], arenaLine: -64
    };
    var json = {
      format: "duel-map/1", id: "camp", name: "训练营", en: "TRAINING CAMP", desc: "新手教程专用的闯关通道", glb: "camp.glb",
      bounds: { min: [-W - 1, -0.4, END - 1], max: [W + 1, H + 3, 1] },
      collision: { vertices: verts, indices: idx, triSurface: triS, triFlags: triF, surfaces: surfaces },
      spawns: { attack: layout.spawn.map(function (s) { return { pos: s.pos.slice(), yaw: s.yaw }; }), defend: layout.spawn.map(function (s) { return { pos: s.pos.slice(), yaw: s.yaw }; }) },
      buyZones: { attack: { min: layout.shop.min.slice(), max: layout.shop.max.slice() }, defend: { min: layout.shop.min.slice(), max: layout.shop.max.slice() } },
      switches: [], breakables: [], lifts: [],
      areas: ROOMS.map(function (r) { return { id: r.id, label: r.name.zh, level: "street", min: [-W, -0.5, r.z1], max: [W, 3, r.z0] }; }),
      nav: { nodes: nodes, edges: edges },
      meta: { theme: "camp", sun: [0.35, 0.8, 0.45], skyColor: "#8fb4d9", play: [-W, W, END, 0, H] },
      look: { sunAzimuth: 140, sunElevation: 52, sky: "#7fa9d6", skyBand: "#d8e3ea", shade: "#8f97a8", fog: "#b9c6d2", fogDensity: 0.004 },
      zombie: layout
    };
    return { json: json, vis: vis, mats: MATS };
  }
  var cached = null;
  Z.campMap = Z.campMap || {};
  Z.campMap.build = function () { return cached || (cached = build()); };
  Z.campMap.MATS = MATS;
  Z.campMap.dims = { W: W, H: H, DOOR: DOOR, DOORH: DOORH, T: T };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
