/*
 * src/meta/stairs.js - feet stay on top of drawn steps.
 *
 * The 1v1 maps walk stairs on a smooth collision ramp (the sim), while the model draws
 * real steps. Between two step edges the drawn step is up to ~0.18 m above the ramp, so
 * a player standing there sank into the step: legs gone below the knee, the held gun
 * dipping into the stone. This module lifts the drawn body (only the picture) to the top
 * of the step under its feet:
 *   - each frame, before the character models are posed, every alive player's render
 *     position is checked; only where the collision ground under the feet slopes
 *     (a ramp) is the drawn map asked how high it really is;
 *   - the answer is cached per 10 cm cell, so a stair costs a few hundred raycasts once;
 *   - the lift is the highest of five foot points (centre and +-15 cm) and is eased in
 *     and out so walking up does not jitter.
 * The sim, hitboxes, bots and network are untouched; renderPos is rebuilt from the sim
 * every frame, so nothing accumulates.
 */
(function (root) {
  "use strict";
  var M = root._foM;
  var CELL = 0.1, FOOT = 0.15, MAXLIFT = 0.3, ONGROUND = 0.08;
  var memo = null, mapKey = null, vis = null, lifts = [], rc = null, v0 = null, v1 = null;
  var OFF = [[0, 0], [FOOT, 0], [-FOOT, 0], [0, FOOT], [0, -FOOT]];

  function world(ctx) { return ctx && ctx.sim && ctx.sim.world; }

  // collision ground height under (x, z), searching down from y + 0.6; null if none near
  function ground(w, x, y, z) {
    var h = w.raycast([x, y + 0.6, z], [0, -1, 0], 1.6);
    if (!h) return null;
    return h.point ? h.point[1] : y + 0.6 - h.t;
  }

  function meshes(ctx) {
    if (vis) return vis;
    vis = [];
    var map = ctx.scene && ctx.scene.getObjectByName("map");
    if (map) map.traverse(function (m) { if (m.isMesh && /^VIS_/.test(m.name)) vis.push(m); }); // the drawn map, not its ink outlines
    return vis;
  }

  // how far the drawn surface is above the collision ground at cell (i, k); cached
  function cellLift(ctx, w, i, k, y) {
    var key = i + "," + k, got = memo.get(key);
    if (got !== undefined) return got;
    var x = (i + 0.5) * CELL, z = (k + 0.5) * CELL, lift = 0;
    var c = ground(w, x, y, z);
    if (c != null) {
      // only ramps can hide steps: flat ground (same height a cell away both ways) is skipped
      var ax = ground(w, x + CELL, c, z), bx = ground(w, x - CELL, c, z), az = ground(w, x, c, z + CELL), bz = ground(w, x, c, z - CELL);
      var slope = [ax, bx, az, bz].some(function (g) { return g != null && Math.abs(g - c) > 0.005 && Math.abs(g - c) < 0.2; });
      if (slope) {
        var T = ctx.THREE;
        if (!rc) { rc = new T.Raycaster(); v0 = new T.Vector3(); v1 = new T.Vector3(0, -1, 0); }
        v0.set(x, c + 0.45, z); rc.set(v0, v1); rc.far = 0.7;
        var hit = rc.intersectObjects(meshes(ctx), true)[0];
        if (hit) lift = Math.max(0, Math.min(MAXLIFT, hit.point.y - c));
      }
    }
    memo.set(key, lift);
    return lift;
  }

  function adjust(dt, ctx) {
    var sim = ctx && ctx.sim, w = world(ctx), rp = ctx && ctx.renderPos;
    if (M.stairs.off) return; // debug switch: compare with and without
    if (!sim || !w || !w.raycast || !rp || !ctx.scene || !ctx.THREE) return;
    var key = (sim.map && sim.map.id) || "?";
    if (key !== mapKey) { mapKey = key; memo = new Map(); vis = null; lifts = []; }
    var ps = sim.state.players, ease = Math.min(1, (dt || 0.016) * 18);
    for (var n = 0; n < ps.length; n++) {
      var p = ps[n], r = rp[p.id], want = 0;
      if (p.alive && r) {
        var g = ground(w, r.x, r.y, r.z);
        if (g != null && r.y - g < ONGROUND) {
          for (var o = 0; o < OFF.length; o++) {
            var l = cellLift(ctx, w, Math.floor((r.x + OFF[o][0]) / CELL), Math.floor((r.z + OFF[o][1]) / CELL), r.y);
            if (l > want) want = l;
          }
        }
      }
      var cur = lifts[p.id] || 0;
      cur += (want - cur) * ease;
      if (cur < 0.002) cur = 0;
      lifts[p.id] = cur;
      if (r && cur) r.y += cur;
    }
  }

  function wrap(ctx) {
    var ch = ctx && ctx.modules && ctx.modules.characters;
    if (!ch || ch._foStairs || typeof ch.update !== "function") return;
    var orig = ch.update;
    ch.update = function (dt, c) {
      try { adjust(dt, c || ctx); } catch (e) { if (!ch._foStairsErr) { ch._foStairsErr = 1; console.warn("[stairs]", e); } }
      return orig.apply(this, arguments);
    };
    ch._foStairs = 1;
  }

  M.stairs = { lift: function (id) { return lifts[id] || 0; } };
  M.register({
    install: wrap,
    onMatchStart: function (ctx) { wrap(ctx || M.ctx); mapKey = null; },
    onMatchEnd: function () { mapKey = null; memo = null; vis = null; lifts = []; }
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
