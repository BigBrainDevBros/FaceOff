/*
 * src/zombie/nav.js - layered walk grid and shared flow fields.
 *
 * The grid is sampled from the map collision (downward raycasts per cell
 * column, several floors per column), or taken from map.json `zombie.nav`
 * when a map ships one. All zombies share one flow field towards the living
 * players (multi-source Dijkstra); decoys get their own small fields.
 * Grids are cached per map id outside the sim state (they are derived data).
 */
(function (Z) {
  "use strict";
  var CELL = 0.5, ML = 3, STEP = 0.55, HEAD = 1.5;
  var cache = Object.create(null);
  var DOWN = [0, -1, 0], UP = [0, 1, 0];
  var NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];

  function build(map) {
    var id = map.id || "?";
    if (cache[id]) return cache[id];
    var j = map.json || {}, zc = j.zombie || {};
    var play = zc.play || (j.meta && j.meta.play) || null;
    var b = map.bounds;
    var x0 = play ? play[0] : b.min[0], x1 = play ? play[1] : b.max[0];
    var z0 = play ? play[2] : b.min[2], z1 = play ? play[3] : b.max[2];
    var top = (zc.navTop != null ? zc.navTop : b.max[1]) + 0.5;
    var nx = Math.ceil((x1 - x0) / CELL), nz = Math.ceil((z1 - z0) / CELL);
    var N = nx * nz * ML;
    var hy = new Float32Array(N).fill(NaN), nb = new Int32Array(N * 8).fill(-1);
    var w = map.collision;
    for (var iz = 0; iz < nz; iz++) for (var ix = 0; ix < nx; ix++) {
      var cx = x0 + (ix + 0.5) * CELL, cz = z0 + (iz + 0.5) * CELL, y = top, L = 0, guard = 0;
      while (L < ML && guard++ < 12) {
        var h = w.raycast([cx, y, cz], DOWN, y - b.min[1] + 1, { solidOnly: true });
        if (!h) break;
        var fy = h.point[1];
        if (h.normal[1] > 0.7) {
          var up = w.raycast([cx, fy + 0.05, cz], UP, HEAD, { solidOnly: true });
          if (!up) { hy[(iz * nx + ix) * ML + L] = fy; L++; }
        }
        y = fy - 0.25;
      }
    }
    // connectivity
    var a = [0, 0, 0], c = [0, 0, 0];
    for (iz = 0; iz < nz; iz++) for (ix = 0; ix < nx; ix++) for (var l = 0; l < ML; l++) {
      var n0 = (iz * nx + ix) * ML + l;
      if (isNaN(hy[n0])) continue;
      for (var k = 0; k < 8; k++) {
        var jx = ix + NB[k][0], jz = iz + NB[k][1];
        if (jx < 0 || jz < 0 || jx >= nx || jz >= nz) continue;
        var best = -1, bd = 9;
        for (var m = 0; m < ML; m++) {
          var n1 = (jz * nx + jx) * ML + m, yy = hy[n1];
          if (isNaN(yy)) continue;
          var d = Math.abs(yy - hy[n0]);
          if (d <= STEP && d < bd) { bd = d; best = n1; }
        }
        if (best < 0) continue;
        a[0] = x0 + (ix + 0.5) * CELL; a[2] = z0 + (iz + 0.5) * CELL;
        c[0] = x0 + (jx + 0.5) * CELL; c[2] = z0 + (jz + 0.5) * CELL;
        var ok = true;
        for (var hgt = 0.45; hgt < 1.3 && ok; hgt += 0.8) {
          a[1] = hy[n0] + hgt; c[1] = hy[best] + hgt;
          if (!w.lineClear(a, c, { solidOnly: true })) ok = false;
        }
        if (ok) nb[n0 * 8 + k] = best;
      }
    }
    // diagonal moves need both orthogonal neighbours (no corner cutting)
    for (var n = 0; n < N; n++) {
      if (isNaN(hy[n])) continue;
      if (nb[n * 8 + 4] >= 0 && (nb[n * 8 + 0] < 0 || nb[n * 8 + 2] < 0)) nb[n * 8 + 4] = -1;
      if (nb[n * 8 + 5] >= 0 && (nb[n * 8 + 0] < 0 || nb[n * 8 + 3] < 0)) nb[n * 8 + 5] = -1;
      if (nb[n * 8 + 6] >= 0 && (nb[n * 8 + 1] < 0 || nb[n * 8 + 2] < 0)) nb[n * 8 + 6] = -1;
      if (nb[n * 8 + 7] >= 0 && (nb[n * 8 + 1] < 0 || nb[n * 8 + 3] < 0)) nb[n * 8 + 7] = -1;
    }
    var g = { id: id, x0: x0, z0: z0, nx: nx, nz: nz, N: N, hy: hy, nb: nb, cell: CELL,
      // wall distance (in cells) for keeping zombies off walls
      edge: new Uint8Array(N) };
    for (n = 0; n < N; n++) {
      if (isNaN(hy[n])) continue;
      var e = 0;
      for (k = 0; k < 4; k++) if (nb[n * 8 + k] < 0) e++;
      g.edge[n] = e;
    }
    cache[id] = g;
    return g;
  }

  // node at a world position (nearest floor at/below y+0.8), or -1
  function nodeAt(g, x, y, z) {
    var ix = Math.floor((x - g.x0) / g.cell), iz = Math.floor((z - g.z0) / g.cell);
    if (ix < 0 || iz < 0 || ix >= g.nx || iz >= g.nz) return -1;
    var base = (iz * g.nx + ix) * ML, best = -1, bd = 1e9;
    for (var l = 0; l < ML; l++) {
      var hy = g.hy[base + l];
      if (isNaN(hy) || hy > y + 0.8) continue;
      var d = Math.abs(y - hy);
      if (d < bd) { bd = d; best = base + l; }
    }
    if (best < 0) for (l = 0; l < ML; l++) { hy = g.hy[base + l]; if (!isNaN(hy) && Math.abs(y - hy) < bd) { bd = Math.abs(y - hy); best = base + l; } }
    return best;
  }
  // nearest walkable node within r cells (for positions inside walls)
  function nearestNode(g, x, y, z, r) {
    var n = nodeAt(g, x, y, z);
    if (n >= 0) return n;
    r = r || 3;
    for (var d = 1; d <= r; d++) for (var dz = -d; dz <= d; dz++) for (var dx = -d; dx <= d; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== d) continue;
      n = nodeAt(g, x + dx * g.cell, y, z + dz * g.cell);
      if (n >= 0) return n;
    }
    return -1;
  }
  // like nearestNode, but only nodes within 0.6 m of height y (the layer the walker is standing on)
  function nearestWalkable(g, x, y, z, r) {
    r = r || 3;
    for (var d = 0; d <= r; d++) for (var dz = -d; dz <= d; dz++) for (var dx = -d; dx <= d; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== d) continue;
      var n = nodeAt(g, x + dx * g.cell, y + 0.3, z + dz * g.cell);
      if (n >= 0 && Math.abs(g.hy[n] - y) < 0.6) return n;
    }
    return -1;
  }
  function walkable(g, x, y, z) { var n = nodeAt(g, x, y + 0.3, z); return n >= 0 && Math.abs(g.hy[n] - y) < 0.6 ? n : -1; }
  function nodePos(g, n, out) {
    var col = (n / ML) | 0, ix = col % g.nx, iz = (col / g.nx) | 0;
    out = out || [0, 0, 0];
    out[0] = g.x0 + (ix + 0.5) * g.cell; out[1] = g.hy[n]; out[2] = g.z0 + (iz + 0.5) * g.cell;
    return out;
  }

  // Reusable binary-heap scratch buffers (avoids per-rebuild GC churn in Wave 10+ kiting)
  var _heapCap = 4096, _heapN = new Int32Array(_heapCap), _heapD = new Float64Array(_heapCap);
  function _growHeap(need) {
    while (_heapCap < need) _heapCap *= 2;
    var nn = new Int32Array(_heapCap), nd = new Float64Array(_heapCap);
    nn.set(_heapN); nd.set(_heapD);
    _heapN = nn; _heapD = nd;
  }

  // binary heap Dijkstra; sources: array of node ids. Returns Float64Array distances (Infinity = unreachable)
  // minX: nodes west of this x are cut off (train cars that were decoupled)
  function field(g, sources, maxDist, minX, outDist) {
    var dist = (outDist && outDist.length === g.N) ? outDist : new Float64Array(g.N);
    dist.fill(Infinity); // float64: float32 rounding made duplicates re-expand exponentially
    var hLen = 0;
    function push(n, d) {
      if (hLen >= _heapCap) _growHeap(hLen + 1);
      var i = hLen++;
      while (i > 0) { var p = (i - 1) >> 1; if (_heapD[p] <= d) break; _heapN[i] = _heapN[p]; _heapD[i] = _heapD[p]; i = p; }
      _heapN[i] = n; _heapD[i] = d;
    }
    function pop() {
      var top = _heapN[0];
      hLen--;
      if (hLen > 0) {
        var last = _heapN[hLen], ld = _heapD[hLen], i = 0;
        for (;;) {
          var l = 2 * i + 1, r = l + 1, m = i, md = ld;
          if (l < hLen && _heapD[l] < md) { m = l; md = _heapD[l]; }
          if (r < hLen && _heapD[r] < md) { m = r; md = _heapD[r]; }
          if (m === i) break;
          _heapN[i] = _heapN[m]; _heapD[i] = _heapD[m]; i = m;
        }
        _heapN[i] = last; _heapD[i] = ld;
      }
      return top;
    }
    for (var s = 0; s < sources.length; s++) if (sources[s] >= 0 && dist[sources[s]] > 0) { dist[sources[s]] = 0; push(sources[s], 0); }
    maxDist = maxDist || Infinity;
    while (hLen > 0) {
      var d0 = _heapD[0], n0 = pop();
      if (d0 > dist[n0]) continue;
      if (d0 > maxDist) break;
      for (var k = 0; k < 8; k++) {
        var n1 = g.nb[n0 * 8 + k];
        if (n1 < 0) continue;
        if (minX != null && g.x0 + (((((n1 / ML) | 0) % g.nx)) + 0.5) * g.cell < minX) continue;
        var d1 = d0 + NB[k][2] + (g.edge[n1] ? 0.35 : 0);
        if (d1 < dist[n1]) { dist[n1] = d1; push(n1, d1); }
      }
    }
    return dist;
  }

  // direction (unit xz) to follow from node n in field f; returns null when at goal / unreachable
  function downhill(g, f, n, out) {
    var best = -1, bd = f[n];
    for (var k = 0; k < 8; k++) {
      var m = g.nb[n * 8 + k];
      if (m >= 0 && f[m] < bd) { bd = f[m]; best = k; }
    }
    if (best < 0) return null;
    out = out || [0, 0];
    var s = NB[best][2];
    out[0] = NB[best][0] / s; out[1] = NB[best][1] / s;
    return out;
  }

  Z.nav = { build: build, nodeAt: nodeAt, nearestNode: nearestNode, nearestWalkable: nearestWalkable, walkable: walkable, nodePos: nodePos, field: field, downhill: downhill,
    CELL: CELL, ML: ML, clearCache: function (id) { if (id) delete cache[id]; else cache = Object.create(null); } };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
