/*
 * src/zombie/trainmap.js - generator of the train map (collision, nav graph,
 * zombie layout, visual box list). Pure data: runs in Node (tests, balance sim)
 * and in the browser (client/trainview.js turns the visual list into a GLB).
 *
 * The train stands still in world space and points along +x; the scenery moves.
 *   x 52..58 cab (one door, last stand)      x 41..51 armory car (shop at the -z door)
 *   x 26..40 passenger car (narrow aisle)    x 13..25 dining car (bar as cover)
 *   x  0..12 cargo car (crate maze, open side door)   x -5..0 rear platform (open air)
 *   1 m vestibules between cars. Floor y = 0, roof top y = 2.7 (walkable, stairs on the
 *   rear platform). Track bed y = -1.4.
 * Cars: 0 cab, 1 armory, 2 passenger, 3 dining, 4 cargo (+ rear platform).
 * Decoupling drops car 4, then 3, then 2 (cut = number of dropped cars).
 */
(function (Z) {
  "use strict";
  var W = 1.7, T = 0.12, H = 2.5, ROOF = 2.7, IN = W - T; // half width, wall thickness, ceiling, roof top, inner half width
  var DOOR = 0.55, DOORH = 2.1;

  var MATS = {
    shell: [0.25, 0.43, 0.45], roof: [0.17, 0.2, 0.25], lining: [0.79, 0.76, 0.68], floor: [0.35, 0.29, 0.24],
    seat: [0.48, 0.23, 0.23], bar: [0.42, 0.29, 0.18], crate: [0.6, 0.48, 0.29], crate2: [0.5, 0.4, 0.25], rack: [0.29, 0.33, 0.38],
    console: [0.18, 0.23, 0.27], deck: [0.29, 0.31, 0.34], rail: [0.78, 0.63, 0.23], glass: [0.62, 0.76, 0.85], hatch: [0.33, 0.38, 0.42],
    gun: [0.12, 0.13, 0.15], counter: [0.55, 0.36, 0.2], under: [0.1, 0.11, 0.13], table: [0.62, 0.55, 0.45],
    // details (visual only): skirting and seams, window frames and racks, cushions, table tops and crate battens, aisle carpet
    trim: [0.17, 0.18, 0.21], frame: [0.58, 0.6, 0.63], cushion: [0.6, 0.3, 0.28], top: [0.34, 0.23, 0.15], carpet: [0.23, 0.2, 0.3]
  };

  function build() {
    var col = [], vis = [];
    // collision box: surface; vis: material (null = invisible)
    function C(x0, x1, y0, y1, z0, z1, surf) { col.push({ b: [x0, y0, z0, x1, y1, z1], s: surf || "metal" }); }
    function V(car, x0, x1, y0, y1, z0, z1, mat) { vis.push({ car: car, mat: mat, b: [x0, y0, z0, x1, y1, z1] }); }
    function S(car, x0, x1, y0, y1, z0, z1, mat, surf) { C(x0, x1, y0, y1, z0, z1, surf); V(car, x0, x1, y0, y1, z0, z1, mat); }

    // side wall with window / door holes in the visual mesh; collision is always solid
    function side(car, x0, x1, zs, holes) {
      var zo = zs > 0 ? W - T : -W, zi = zs > 0 ? W : -W + T; // wall slab z range
      var z0 = Math.min(zo, zi), z1 = Math.max(zo, zi);
      C(x0, x1, 0, H, z0, z1, "metal");
      holes = (holes || []).slice().sort(function (a, b) { return a.x0 - b.x0; });
      var x = x0;
      function slab(a, b, y0, y1) {
        if (b - a < 0.001 || y1 - y0 < 0.001) return;
        V(car, a, b, y0, y1, zs > 0 ? W - 0.05 : -W, zs > 0 ? W : -W + 0.05, "shell");
        V(car, a, b, y0, y1, zs > 0 ? W - T : -W + T - 0.06, zs > 0 ? W - T + 0.06 : -W + T, "lining");
      }
      holes.forEach(function (h) {
        slab(x, h.x0, 0, H);
        slab(h.x0, h.x1, 0, h.y0);
        slab(h.x0, h.x1, h.y1, H);
        if (h.glass) V(car, h.x0, h.x1, h.y0, h.y1, z0 + 0.04, z1 - 0.04, "glass");
        if (h.glass) { // frame on the inside: two posts, a head and a deeper sill
          var fa = zs > 0 ? W - T - 0.03 : -W + T - 0.02, fb = zs > 0 ? W - T + 0.02 : -W + T + 0.03;
          V(car, h.x0 - 0.05, h.x0, h.y0 - 0.05, h.y1 + 0.05, fa, fb, "frame"); V(car, h.x1, h.x1 + 0.05, h.y0 - 0.05, h.y1 + 0.05, fa, fb, "frame");
          V(car, h.x0, h.x1, h.y1, h.y1 + 0.05, fa, fb, "frame");
          V(car, h.x0 - 0.05, h.x1 + 0.05, h.y0 - 0.06, h.y0, zs > 0 ? W - T - 0.09 : -W + T - 0.02, zs > 0 ? W - T + 0.02 : -W + T + 0.09, "frame");
        }
        x = h.x1;
      });
      slab(x, x1, 0, H);
      // skirting, ceiling cove and panel seams on the inside (seams stop below the windows and skip doorways)
      var ia = zs > 0 ? W - T - 0.025 : -W + T, ib = zs > 0 ? W - T : -W + T + 0.025;
      var inDoor = function (px) { return holes.some(function (h) { return h.y0 <= 0.01 && px > h.x0 - 0.05 && px < h.x1 + 0.05; }); };
      var inHole = function (px) { return holes.some(function (h) { return px > h.x0 - 0.08 && px < h.x1 + 0.08; }); };
      var sx = x0;
      holes.filter(function (h) { return h.y0 <= 0.01; }).concat([{ x0: x1, x1: x1 }]).forEach(function (h) {
        if (h.x0 - sx > 0.05) V(car, sx, h.x0, 0, 0.12, ia, ib, "trim");
        sx = h.x1;
      });
      V(car, x0, x1, H - 0.08, H - 0.02, zs > 0 ? W - T - 0.1 : -W + T, zs > 0 ? W - T : -W + T + 0.1, "trim");
      for (var px = Math.ceil(x0 / 2) * 2; px < x1 - 0.2; px += 2) {
        if (px - x0 < 0.2 || inDoor(px)) continue;
        V(car, px - 0.012, px + 0.012, 0.12, inHole(px) ? 0.82 : H - 0.08, zs > 0 ? W - T - 0.012 : -W + T, zs > 0 ? W - T : -W + T + 0.012, "trim");
      }
    }
    // end wall across the car at x with an optional door
    function end(car, x, dir, door) {
      var xa = dir > 0 ? x - T : x, xb = dir > 0 ? x : x + T;
      if (!door) { S(car, xa, xb, 0, H, -W, W, "lining"); return; }
      S(car, xa, xb, 0, H, -W, -DOOR, "lining"); S(car, xa, xb, 0, H, DOOR, W, "lining"); S(car, xa, xb, DOORH, H, -DOOR, DOOR, "lining");
    }
    function body(car, x0, x1, opt) {
      opt = opt || {};
      S(car, x0, x1, -0.3, 0, -W, W, "floor", "wood");
      S(car, x0, x1, H, ROOF, -W, W, "roof");
      V(car, x0, x1, H - 0.02, H, -IN, IN, "lining");
      for (var cs = Math.ceil(x0 / 2) * 2; cs < x1 - 0.2; cs += 2) if (cs - x0 > 0.2) V(car, cs - 0.012, cs + 0.012, H - 0.032, H - 0.02, -IN + 0.1, IN - 0.1, "trim"); // ceiling panel seams
      V(car, x0, x1, -0.9, -0.3, -W + 0.3, W - 0.3, "under");
      side(car, x0, x1, -1, opt.holesN);
      side(car, x0, x1, 1, opt.holesP);
      if (opt.endFront !== undefined) end(car, x1, 1, opt.endFront);
      if (opt.endRear !== undefined) end(car, x0, -1, opt.endRear);
    }
    function windows(x0, x1, n, w) {
      var out = [], step = (x1 - x0) / n;
      for (var i = 0; i < n; i++) { var c = x0 + step * (i + 0.5); out.push({ x0: c - w / 2, x1: c + w / 2, y0: 0.9, y1: 1.75, glass: true }); }
      return out;
    }
    function vest(car, x0, x1) { // closed bellows between two cars
      S(car, x0, x1, -0.3, 0, -W, W, "deck", "metal");
      S(car, x0, x1, H, ROOF, -W, W, "roof");
      S(car, x0, x1, 0, H, -W, -W + T, "under"); S(car, x0, x1, 0, H, W - T, W, "under");
    }

    // ---- cab (car 0) --------------------------------------------------------------
    body(0, 52, 58, { endFront: false, endRear: true, holesN: [{ x0: 53, x1: 55, y0: 1.0, y1: 1.75, glass: true }], holesP: [{ x0: 53, x1: 55, y0: 1.0, y1: 1.75, glass: true }] });
    S(0, 56.2, 57.88, 0, 1.0, -1.3, 1.3, "console", "metal");
    V(0, 57.88, 57.9, 1.1, 2.0, -1.3, 1.3, "glass");
    V(0, 58, 58.9, 0.2, 2.2, -1.4, 1.4, "shell"); // nose
    vest(0, 51, 52);
    // ---- armory (car 1) -----------------------------------------------------------
    body(1, 41, 51, { endFront: true, endRear: true, holesN: [{ x0: 44.5, x1: 47.5, y0: 1.0, y1: 2.1, glass: false }], holesP: windows(41, 51, 3, 1.2) });
    for (var r = 0; r < 4; r++) S(1, 41.6 + r * 2.2, 43.4 + r * 2.2, 0, 2.0, 1.15, IN, "rack", "metal");
    for (r = 0; r < 8; r++) V(1, 41.9 + r * 1.1, 42.0 + r * 1.1, 0.6, 1.6, 1.1, 1.14, "gun");
    for (r = 0; r < 4; r++) [0.5, 1.75].forEach(function (sy) { V(1, 41.6 + r * 2.2, 43.4 + r * 2.2, sy, sy + 0.035, 1.08, 1.15, "frame"); }); // rack rails
    V(1, 44.45, 47.55, 1.0, 1.04, -IN, -1.15, "top"); // counter top
    S(1, 44.5, 47.5, 0, 1.0, -IN, -1.2, "counter", "wood"); // shop counter at the open door
    vest(1, 40, 41);
    // ---- passenger (car 2) --------------------------------------------------------
    body(2, 26, 40, { endFront: true, endRear: true, holesN: windows(26, 40, 5, 1.3), holesP: windows(26, 40, 5, 1.3) });
    for (var k = 0; k < 8; k++) {
      var xr = 26.9 + k * 1.6;
      [[-IN, -0.6], [0.6, IN]].forEach(function (zz) {
        S(2, xr, xr + 0.55, 0, 0.45, zz[0], zz[1], "seat", "cloth");
        S(2, xr + 0.55, xr + 0.68, 0, 1.05, zz[0], zz[1], "seat", "cloth");
        // cushion, back pad, headrest and an armrest on the aisle side
        var az = zz[0] < 0 ? zz[1] : zz[0];
        V(2, xr - 0.03, xr + 0.55, 0.45, 0.54, zz[0] + 0.03, zz[1] - 0.03, "cushion");
        V(2, xr + 0.5, xr + 0.55, 0.54, 0.98, zz[0] + 0.05, zz[1] - 0.05, "cushion");
        V(2, xr + 0.52, xr + 0.71, 1.05, 1.2, zz[0] + 0.12, zz[1] - 0.12, "cushion");
        V(2, xr + 0.02, xr + 0.62, 0.45, 0.7, az - 0.035, az + 0.035, "trim");
      });
    }
    // luggage racks over the windows and a carpet down the aisle
    [-1, 1].forEach(function (sg) {
      var w0 = sg > 0 ? IN - 0.4 : -IN, w1 = sg > 0 ? IN : -IN + 0.4, rz = sg > 0 ? IN - 0.4 : -IN + 0.37;
      V(2, 26.5, 39.5, 1.93, 1.955, w0, w1, "frame");
      V(2, 26.5, 39.5, 1.955, 2.01, rz, rz + 0.03, "frame");
      for (var bx = 27; bx < 39.6; bx += 2.5) V(2, bx - 0.02, bx + 0.02, 1.8, 1.93, w0, w1, "trim");
    });
    V(2, 26.1, 39.9, 0, 0.006, -0.55, 0.55, "carpet");
    vest(2, 25, 26);
    // ---- dining (car 3) -------------------------------------------------------------
    body(3, 13, 25, { endFront: true, endRear: true, holesN: windows(13, 25, 3, 1.5), holesP: windows(13, 25, 3, 1.5) });
    S(3, 15, 22.5, 0, 1.1, 0.55, 1.0, "bar", "wood");
    S(3, 15, 22.5, 0, 1.6, 1.3, IN, "bar", "wood");
    [14.6, 17.8, 21].forEach(function (tx) { S(3, tx, tx + 0.9, 0, 0.75, -IN, -0.75, "table", "wood"); });
    [14.6, 17.8, 21].forEach(function (tx) { V(3, tx - 0.06, tx + 0.96, 0.75, 0.79, -IN, -0.69, "top"); }); // table tops
    V(3, 14.94, 22.56, 1.1, 1.14, 0.49, 1.06, "top"); V(3, 14.94, 22.56, 1.6, 1.64, 1.24, IN, "top"); // bar top and back shelf
    V(3, 15, 22.5, 0.2, 0.24, 0.52, 0.55, "frame"); // foot rail
    V(3, 13.1, 24.9, 0, 0.006, -0.6, 0.4, "carpet");
    vest(3, 12, 13);
    // ---- cargo (car 4) + rear platform ---------------------------------------------
    body(4, 0, 12, { endFront: true, endRear: true, holesN: [], holesP: [{ x0: 5, x1: 7, y0: 0, y1: 2.1, glass: false }] });
    [[1.0, 2.2, -IN, -0.45, 1.2, "crate"], [3.0, 4.2, 0.25, IN, 1.2, "crate2"], [3.0, 3.9, -IN, -0.95, 2.0, "crate"],
     [5.4, 6.6, -1.0, 0.2, 1.2, "crate2"], [8.0, 9.2, 0.45, IN, 1.8, "crate"], [8.0, 9.2, -IN, -0.95, 1.2, "crate2"],
     [10.3, 11.5, -0.35, 0.85, 1.2, "crate"]].forEach(function (c) {
      S(4, c[0], c[1], 0, c[4], c[2], c[3], c[5], "wood");
      // battens along the upright and top edges of every crate
      var e = 0.012, w = 0.07, xs2 = [[c[0] - e, c[0] + w], [c[1] - w, c[1] + e]], zs2 = [[c[2] - e, c[2] + w], [c[3] - w, c[3] + e]];
      xs2.forEach(function (xx) { zs2.forEach(function (zz) { V(4, xx[0], xx[1], 0, c[4] + e, zz[0], zz[1], "top"); }); });
      xs2.forEach(function (xx) { V(4, xx[0], xx[1], c[4] - w, c[4] + e, c[2], c[3], "top"); });
      zs2.forEach(function (zz) { V(4, c[0], c[1], c[4] - w, c[4] + e, zz[0], zz[1], "top"); });
    });
    S(4, -5, 0, -0.3, 0, -W, W, "deck", "metal");
    V(4, -5, 0, -0.9, -0.3, -W + 0.3, W - 0.3, "under");
    // railings are visual only; invisible walls behind them stop players (and keep the nav grid off the thin rail tops)
    V(4, -5, 0, 0, 1.0, -W, -W + 0.08, "rail"); V(4, -5, -0.6, 0, 1.0, W - 0.08, W, "rail");
    V(4, -5.08, -5, 0, 1.0, -W, W, "rail");
    for (var st = 1; st <= 9; st++) S(4, -4.5 + 0.5 * (st - 1), 0, 0, 0.3 * st, 0.5, 1.55, "deck", "metal"); // stairs to the roof
    // invisible walls: roof edges, platform back, cab nose, track bed
    C(-5.3, 59, ROOF, 5, -W - 0.2, -W, "metal"); C(-5.3, 59, ROOF, 5, W, W + 0.2, "metal");
    C(-5.3, -5.08, 0, 5, -W, W, "metal"); C(58, 59, 0, 5, -W, W, "metal");
    C(-5.3, 0, 0, 5, -W - 0.2, -W, "metal"); C(-5.3, -0.6, 0, 5, W, W + 0.2, "metal");
    C(-8, 62, -1.6, -1.4, -8, 8, "dirt");

    // ---- collision mesh -------------------------------------------------------------
    var surfaces = ["metal", "wood", "cloth", "glass", "dirt", "concrete"], verts = [], idx = [], triS = [], triF = [];
    col.forEach(function (c) {
      var b = c.b, base = verts.length / 3, s = Math.max(0, surfaces.indexOf(c.s));
      for (var i = 0; i < 8; i++) verts.push(i & 1 ? b[3] : b[0], i & 2 ? b[4] : b[1], i & 4 ? b[5] : b[2]);
      var q = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
      q.forEach(function (f) {
        idx.push(base + f[0], base + f[1], base + f[2], base + f[0], base + f[2], base + f[3]);
        triS.push(s, s); triF.push(0, 0);
      });
    });
    var r3 = Z.lib.r3;
    verts = verts.map(r3);

    // ---- bot nav graph (1v1 AI teammate) ------------------------------------------------
    var nodes = [], edges = [], prev = null;
    var xs = [-3.5, -1.5, 1.5, 4.5, 7.5, 10.5, 12.5, 14, 17, 20, 23.5, 25.5, 27, 30, 33, 36, 39, 40.5, 42.5, 45, 47.5, 50, 51.5, 53, 55];
    xs.forEach(function (x, i) {
      var z = x > 0 && x < 12 ? ([1.5, 4.5, 7.5, 10.5].indexOf(x) >= 0 ? [0.2, 1.0, -0.4, -0.2][[1.5, 4.5, 7.5, 10.5].indexOf(x)] : 0) : 0;
      var id = "t" + i;
      nodes.push({ id: id, pos: [x, 0, z], tags: x > 41 && x < 51 ? ["cover"] : [] });
      if (prev) edges.push({ a: prev, b: id });
      prev = id;
    });

    var cars = [
      { id: "cab", name: { zh: "车头", en: "Cab" }, x0: 51, x1: 58 },
      { id: "armory", name: { zh: "军械车厢", en: "Armory car" }, x0: 40, x1: 51 },
      { id: "passenger", name: { zh: "客车厢", en: "Passenger car" }, x0: 25, x1: 40 },
      { id: "dining", name: { zh: "餐车", en: "Dining car" }, x0: 12, x1: 25 },
      { id: "cargo", name: { zh: "货车厢", en: "Cargo car" }, x0: -5.3, x1: 12 }
    ];
    var entries = [
      { id: "rear0", pos: [-4.4, 0, -0.9], kind: "rear", stage: 0 }, { id: "rear1", pos: [-4.4, 0, 0], kind: "rear", stage: 0 }, { id: "rear2", pos: [-3.6, 0, -0.5], kind: "rear", stage: 0 },
      { id: "vr3a", pos: [12.4, 0, -0.5], kind: "rear", stage: 1 }, { id: "vr3b", pos: [12.4, 0, 0.5], kind: "rear", stage: 1 },
      { id: "vr2a", pos: [25.4, 0, -0.5], kind: "rear", stage: 2 }, { id: "vr2b", pos: [25.4, 0, 0.5], kind: "rear", stage: 2 },
      { id: "vr1a", pos: [40.4, 0, -0.5], kind: "rear", stage: 3 }, { id: "vr1b", pos: [40.4, 0, 0.5], kind: "rear", stage: 3 },
      { id: "hatch4", pos: [6, 0, -0.6], kind: "roof", car: 4, fromWave: 4, hatch: [6.6, 0] },
      { id: "hatch3", pos: [19, 0, -0.2], kind: "roof", car: 3, fromWave: 4, hatch: [19, 0] },
      { id: "hatch2", pos: [33, 0, 0], kind: "roof", car: 2, fromWave: 4, hatch: [33, 0] },
      { id: "win2a", pos: [28.3, 0, 0.1], kind: "side", car: 2, fromWave: 8, window: [28.6, -1.65] },
      { id: "win2b", pos: [36.7, 0, -0.1], kind: "side", car: 2, fromWave: 8, window: [37.2, 1.65] },
      { id: "win3a", pos: [15, 0, -0.4], kind: "side", car: 3, fromWave: 8, window: [15, -1.65] },
      { id: "win3b", pos: [23, 0, 0.1], kind: "side", car: 3, fromWave: 8, window: [23, 1.65] }
    ];
    entries.forEach(function (e) { e.pos[1] = 0.01; if (e.kind === "roof") e.pos.push(); });
    var layout = {
      train: true,
      entries: entries,
      shop: { min: [43.6, -0.5, -IN], max: [48.4, 2.5, 0.25] },
      shopLabel: { zh: "军械车厢车门", en: "armory car door" },
      cars: cars,
      couplings: [ // decouple #k: drop car (4 - k), wall at x, lever pos
        { drop: 4, wallX: 12, lever: [12.5, 1.0, 1.35] },
        { drop: 3, wallX: 25, lever: [25.5, 1.0, 1.35] },
        { drop: 2, wallX: 40, lever: [40.5, 1.0, 1.35] }
      ],
      spawn: [{ pos: [45.5, 0, -0.5], yaw: Math.PI / 2 }, { pos: [47.5, 0, -0.5], yaw: Math.PI / 2 }]
    };
    var json = {
      format: "duel-map/1", id: "train", name: "列车", en: "TRAIN", desc: "从车头守到车尾", glb: "train.glb",
      bounds: { min: [-8, -1.6, -8], max: [62, 6, 8] },
      collision: { vertices: verts, indices: idx, triSurface: triS, triFlags: triF, surfaces: surfaces },
      spawns: { attack: layout.spawn.map(function (s) { return { pos: s.pos.slice(), yaw: s.yaw }; }), defend: layout.spawn.map(function (s) { return { pos: s.pos.slice(), yaw: s.yaw }; }) },
      buyZones: { attack: { min: layout.shop.min.slice(), max: layout.shop.max.slice() }, defend: { min: layout.shop.min.slice(), max: layout.shop.max.slice() } },
      switches: [], breakables: [], lifts: [],
      areas: cars.map(function (c) { return { id: c.id, label: c.name.zh, level: "street", min: [c.x0, -0.5, -W], max: [c.x1, 3, W] }; })
        .concat([{ id: "roof", label: "车顶", level: "roof", min: [-5.3, 2.6, -W], max: [58, 5, W] }]),
      nav: { nodes: nodes, edges: edges },
      meta: { theme: "train", sun: [0.3, 0.25, 0.92], skyColor: "#14213d", play: [-5.3, 58, -W, W, 5] },
      look: { sunAzimuth: 200, sunElevation: 20, sky: "#7c6f9c", skyBand: "#e59a6e", shade: "#8a7f9e", fog: "#9a7f97", fogDensity: 0.008 },
      zombie: layout
    };
    return { json: json, vis: vis, mats: MATS };
  }

  var cached = null;
  Z.trainMap = Z.trainMap || {};
  Z.trainMap.build = function () { return cached || (cached = build()); };
  Z.trainMap.MATS = MATS;
  Z.trainMap.dims = { W: W, H: H, ROOF: ROOF };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
