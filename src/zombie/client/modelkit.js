/*
 * src/zombie/client/modelkit.js - hand-built low-poly models for the zombie-only
 * guns (Negev, P90, Nova, Dual Berettas) and utilities (decoy, molotov).
 *
 * The base game ships one merged geometry per weapon with the vertex attributes
 * position / normal / color (linear) / pbr / emis. Nothing here is downloaded:
 * every model is described below as extruded side profiles, chamfered slabs,
 * cylinders and boxes, in the same frame as the base guns:
 *   +z = muzzle direction, +y = up, +x = the shooter's left, metres,
 *   origin near the pistol grip, bore axis close to y = 0.012.
 * Hand poses are reused from the closest base gun (Negev: AK-47, P90: MAC-10),
 * so grips and fore-ends sit where those hands already are.
 *
 * Pure data + maths (no THREE, no DOM): runs in the browser and in Node, where
 * tools/zombie-models.js uses it for previews and triangle counts.
 */
(function (Z) {
  "use strict";

  function lin(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function hex(h) { return [lin(((h >> 16) & 255) / 255), lin(((h >> 8) & 255) / 255), lin((h & 255) / 255)]; }

  // materials: c = linear colour, p = the base game's pbr triple, e = emissive
  // (p[1] = 2 marks the gun's signature paint, p[2] = 1 the cyan accent strip)
  var MAT = {
    steel: { c: [0.010, 0.010, 0.016], p: [0.60, 0.20, 0] },
    plate: { c: [0.027, 0.027, 0.042], p: [0.45, 0.50, 0] },
    dark: { c: [0.014, 0.014, 0.023], p: [0.55, 0.30, 0] },
    black: { c: [0.002, 0.002, 0.004], p: [0.95, 0, 0] },
    rubber: { c: [0.013, 0.013, 0.021], p: [0.80, 0, 0] },
    glass: { c: [0.005, 0.014, 0.023], p: [0.10, 0, 0] },
    glow: { c: [0.016, 0.791, 1.0], p: [0.30, 0, 1] }
  };
  function paint(h, rough) { return { c: hex(h), p: [rough == null ? 0.55 : rough, 2, 0] }; }
  function flat(h, rough, metal) { return { c: hex(h), p: [rough == null ? 0.7 : rough, metal || 0, 0] }; }
  function lit(h, e) { return { c: hex(h), p: [0.5, 0, 0], e: e }; }

  // ---------------------------------------------------------------- mesh
  function Mesh() { this.P = []; this.N = []; this.C = []; this.B = []; this.E = []; }
  Mesh.prototype.tri = function (a, b, c, m, want) {
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (l < 1e-12) return;
    nx /= l; ny /= l; nz /= l;
    if (want && nx * want[0] + ny * want[1] + nz * want[2] < 0) { var t = b; b = c; c = t; nx = -nx; ny = -ny; nz = -nz; }
    var e = m.e || [0, 0, 0], vs = [a, b, c];
    for (var i = 0; i < 3; i++) {
      this.P.push(vs[i][0], vs[i][1], vs[i][2]); this.N.push(nx, ny, nz);
      this.C.push(m.c[0], m.c[1], m.c[2]); this.B.push(m.p[0], m.p[1], m.p[2]); this.E.push(e[0], e[1], e[2]);
    }
  };
  Mesh.prototype.tris = function () { return this.P.length / 9; };
  Mesh.prototype.data = function () {
    var n = this.P.length / 3, idx = new Uint32Array(n);
    for (var i = 0; i < n; i++) idx[i] = i;
    return { position: new Float32Array(this.P), normal: new Float32Array(this.N), color: new Float32Array(this.C),
      pbr: new Float32Array(this.B), emis: new Float32Array(this.E), index: idx, tris: n / 3 };
  };

  // ---------------------------------------------------------------- 2D helpers
  function area(p) { var s = 0; for (var i = 0, n = p.length; i < n; i++) { var a = p[i], b = p[(i + 1) % n]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; }
  function ccw(p) { return area(p) < 0 ? p.slice().reverse() : p.slice(); }
  // ear clipping of a simple counter-clockwise polygon -> index triples
  function triangulate(p) {
    var n = p.length, idx = [], out = [], i, guard = 0;
    for (i = 0; i < n; i++) idx.push(i);
    function cross(a, b, c) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }
    function inside(a, b, c, q) { return cross(a, b, q) >= -1e-12 && cross(b, c, q) >= -1e-12 && cross(c, a, q) >= -1e-12; }
    while (idx.length > 3 && guard++ < 10000) {
      var cut = false;
      for (i = 0; i < idx.length; i++) {
        var i0 = idx[(i + idx.length - 1) % idx.length], i1 = idx[i], i2 = idx[(i + 1) % idx.length];
        var a = p[i0], b = p[i1], c = p[i2];
        if (cross(a, b, c) <= 1e-14) continue;
        var ok = true;
        for (var k = 0; k < idx.length; k++) {
          var j = idx[k];
          if (j === i0 || j === i1 || j === i2) continue;
          if (inside(a, b, c, p[j])) { ok = false; break; }
        }
        if (!ok) continue;
        out.push([i0, i1, i2]); idx.splice(i, 1); cut = true; break;
      }
      if (!cut) idx.splice(0, 1); // degenerate corner: drop it
    }
    if (idx.length === 3) out.push([idx[0], idx[1], idx[2]]);
    return out;
  }
  // inward offset of a simple ccw polygon by d (mitre joins; meant for small d)
  function inset(p, d) {
    var n = p.length, out = [];
    for (var i = 0; i < n; i++) {
      var a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n];
      var e1x = b[0] - a[0], e1y = b[1] - a[1], e2x = c[0] - b[0], e2y = c[1] - b[1];
      var l1 = Math.hypot(e1x, e1y) || 1, l2 = Math.hypot(e2x, e2y) || 1;
      var n1x = -e1y / l1, n1y = e1x / l1, n2x = -e2y / l2, n2y = e2x / l2; // left normals = inward for ccw
      var mx = n1x + n2x, my = n1y + n2y, ml = mx * mx + my * my;
      if (ml < 1e-9) { out.push([b[0] + n1x * d, b[1] + n1y * d]); continue; }
      var k = Math.min(3, 2 / ml);
      out.push([b[0] + mx * d * k, b[1] + my * d * k]);
    }
    return out;
  }
  // chamfered rectangle in a (u, v) plane
  function rect(u0, u1, v0, v1, c) {
    c = c || 0;
    if (c <= 0) return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    return [[u0 + c, v0], [u1 - c, v0], [u1, v0 + c], [u1, v1 - c], [u1 - c, v1], [u0 + c, v1], [u0, v1 - c], [u0, v0 + c]];
  }
  function ngon(cu, cv, r, seg, rot) {
    var out = [];
    for (var i = 0; i < seg; i++) { var a = (rot || 0) + i / seg * Math.PI * 2; out.push([cu + Math.cos(a) * r, cv + Math.sin(a) * r]); }
    return out;
  }
  // thick open polyline (a bent strap) as one polygon
  function strap(pts, th) {
    var L = [], R = [], n = pts.length;
    for (var i = 0; i < n; i++) {
      var a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      var dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      L.push([pts[i][0] - dy / l * th / 2, pts[i][1] + dx / l * th / 2]);
      R.push([pts[i][0] + dy / l * th / 2, pts[i][1] - dx / l * th / 2]);
    }
    return L.concat(R.reverse());
  }

  // ---------------------------------------------------------------- solids
  // axis "x": polygon points are (z, y); "z": (x, y); "y": (x, z)
  function map3(axis, a, u, v) { return axis === "x" ? [a, v, u] : axis === "z" ? [u, v, a] : [u, a, v]; }
  /*
   * Extrude polygon p0 (at a0) to p1 (at a1, default p0) along an axis.
   * o.cap0 / o.cap1 = false leaves an end open; o.dx/dy/dz shift the result.
   */
  function extrude(M, axis, p0, a0, a1, m, p1, o) {
    o = o || {};
    if (area(p0) < 0) { p0 = p0.slice().reverse(); if (p1) p1 = p1.slice().reverse(); }
    p1 = p1 || p0;
    var n = p0.length, i, sh = [o.dx || 0, o.dy || 0, o.dz || 0];
    function P(pt, a) { var q = map3(axis, a, pt[0], pt[1]); return [q[0] + sh[0], q[1] + sh[1], q[2] + sh[2]]; }
    var ax = axis === "x" ? [1, 0, 0] : axis === "z" ? [0, 0, 1] : [0, 1, 0];
    var dir = a1 >= a0 ? 1 : -1;
    for (i = 0; i < n; i++) {
      var j = (i + 1) % n, eu = p0[j][0] - p0[i][0], ev = p0[j][1] - p0[i][1];
      if (Math.abs(eu) + Math.abs(ev) < 1e-9) { eu = p1[j][0] - p1[i][0]; ev = p1[j][1] - p1[i][1]; }
      var w = map3(axis, 0, ev, -eu); // outward for a ccw polygon
      var A = P(p0[i], a0), B = P(p0[j], a0), C = P(p1[j], a1), D = P(p1[i], a1);
      M.tri(A, B, C, m, w); M.tri(A, C, D, m, w);
    }
    var t0 = o.cap0 === false ? null : triangulate(p0), t1 = o.cap1 === false ? null : triangulate(p1);
    if (t0) t0.forEach(function (t) { M.tri(P(p0[t[0]], a0), P(p0[t[1]], a0), P(p0[t[2]], a0), m, [-ax[0] * dir, -ax[1] * dir, -ax[2] * dir]); });
    if (t1) t1.forEach(function (t) { M.tri(P(p1[t[0]], a1), P(p1[t[1]], a1), P(p1[t[2]], a1), m, [ax[0] * dir, ax[1] * dir, ax[2] * dir]); });
  }
  function box(M, x0, x1, y0, y1, z0, z1, m) { extrude(M, "x", rect(z0, z1, y0, y1), x0, x1, m); }
  // side-profile slab centred on x = cx, half width w, edges bevelled by b
  function slab(M, prof, w, m, b, cx) {
    prof = ccw(prof); cx = cx || 0; b = b || 0;
    if (b <= 0 || b >= w) { extrude(M, "x", prof, cx - w, cx + w, m); return; }
    var inn = inset(prof, b);
    extrude(M, "x", prof, cx - (w - b), cx + (w - b), m, null, { cap0: false, cap1: false });
    extrude(M, "x", prof, cx + (w - b), cx + w, m, inn, { cap0: false });
    extrude(M, "x", prof, cx - (w - b), cx - w, m, inn, { cap0: false });
  }
  // cylinder / cone along an axis; (cu, cv) = centre in the cross-section plane
  function cyl(M, axis, cu, cv, a0, a1, r0, r1, seg, m, o) {
    var rot = (o && o.rot) || 0;
    extrude(M, axis, ngon(cu, cv, r0, seg, rot), a0, a1, m, ngon(cu, cv, r1 == null ? r0 : r1, seg, rot), o);
  }
  // row of equal boxes along z (rail teeth, cooling fins, vents)
  function teeth(M, x0, x1, y0, y1, z0, z1, n, duty, m) {
    var step = (z1 - z0) / n;
    for (var i = 0; i < n; i++) box(M, x0, x1, y0, y1, z0 + step * i, z0 + step * (i + duty), m);
  }

  // ================================================================ NEGEV
  // AK-47 hand frame: right hand on the grip at z -0.10..-0.04, left hand under
  // the fore-end at z 0.20, y -0.05. Sight line y = 0.085 (rear z 0.005, front z 0.42).
  function negev() {
    var M = new Mesh(), I = new Mesh();
    var sand = paint(0xc79a3a, 0.6), sandD = paint(0xa87a28, 0.6), olive = paint(0x7a6a2e, 0.9), brass = flat(0xd9a441, 0.35, 0.8);
    var BY = 0.012; // bore axis

    // receiver: long pressed-steel box, stepped lower housing
    slab(M, rect(-0.135, 0.165, -0.032, 0.040, 0.007), 0.0245, MAT.plate, 0.004);
    slab(M, [[-0.120, -0.032], [0.030, -0.032], [0.022, -0.052], [-0.112, -0.052]], 0.019, MAT.dark, 0.003);
    box(M, -0.0255, 0.0255, -0.006, -0.001, -0.125, 0.155, MAT.steel);              // receiver seam rib
    // ejection port and charging handle on the right (-x)
    box(M, -0.0252, -0.0238, 0.004, 0.026, -0.020, 0.052, MAT.black);
    box(M, -0.038, -0.0240, 0.014, 0.026, 0.074, 0.092, MAT.steel);
    cyl(M, "x", 0.083, 0.020, -0.050, -0.036, 0.0085, 0.0085, 8, MAT.rubber);
    // pins
    [[-0.095, -0.012], [-0.020, -0.020], [0.110, -0.016], [0.140, 0.024]].forEach(function (p) {
      cyl(M, "x", p[0], p[1], -0.0256, 0.0256, 0.0042, 0.0042, 6, MAT.black);
    });

    // feed cover with a full-length rail
    slab(M, [[-0.118, 0.040], [0.150, 0.040], [0.142, 0.053], [-0.108, 0.053]], 0.0225, MAT.steel, 0.003);
    box(M, -0.011, 0.011, 0.053, 0.058, -0.104, 0.138, MAT.dark);
    teeth(M, -0.0125, 0.0125, 0.058, 0.064, -0.102, 0.138, 16, 0.55, MAT.black);
    box(M, -0.024, 0.024, 0.040, 0.046, 0.150, 0.166, MAT.dark);                     // cover hinge
    cyl(M, "x", 0.158, 0.046, -0.026, 0.026, 0.0048, 0.0048, 6, MAT.black);

    // belt entering the feed tray on the left (+x)
    box(M, 0.0240, 0.0330, 0.020, 0.040, 0.030, 0.100, MAT.dark);                    // feed tray lip
    for (var b = 0; b < 5; b++) {
      var by = 0.030 - b * 0.0135, bx = 0.031 + b * 0.0030;
      cyl(M, "z", bx, by, 0.036, 0.078, 0.0048, 0.0048, 6, brass);
      cyl(M, "z", bx, by, 0.078, 0.094, 0.0048, 0.0022, 6, flat(0xb5622c, 0.4, 0.8)); // bullet
      box(M, bx - 0.0058, bx + 0.0058, by - 0.0058, by + 0.0058, 0.050, 0.060, MAT.steel); // link
    }

    // ammunition drum pouch under the receiver
    slab(M, rect(0.028, 0.158, -0.205, -0.050, 0.022), 0.041, olive, 0.008);
    slab(M, rect(0.034, 0.152, -0.066, -0.034, 0.006), 0.036, MAT.dark, 0.003);       // pouch throat
    box(M, -0.0425, 0.0425, -0.140, -0.128, 0.040, 0.146, sandD);                     // strap
    box(M, -0.0435, 0.0435, -0.142, -0.126, 0.086, 0.100, MAT.steel);                 // buckle
    box(M, -0.016, 0.016, -0.212, -0.203, 0.060, 0.126, MAT.dark);                    // base plate

    // pistol grip, trigger guard, trigger
    slab(M, [[-0.098, -0.050], [-0.040, -0.050], [-0.062, -0.150], [-0.126, -0.146], [-0.118, -0.100]], 0.0155, MAT.rubber, 0.005);
    teeth(M, -0.0165, 0.0165, -0.132, -0.074, -0.110, -0.062, 4, 0.5, MAT.black);
    slab(M, strap([[-0.040, -0.058], [-0.026, -0.094], [0.010, -0.096], [0.024, -0.054]], 0.0055), 0.006, MAT.steel);
    slab(M, [[-0.012, -0.052], [-0.004, -0.052], [-0.010, -0.082], [-0.016, -0.080]], 0.004, MAT.black);

    // skeleton stock with a cheek pad
    slab(M, [[-0.135, 0.030], [-0.135, 0.008], [-0.330, 0.004], [-0.330, 0.030]], 0.0085, MAT.dark, 0.003);
    slab(M, [[-0.135, -0.018], [-0.135, -0.034], [-0.330, -0.088], [-0.330, -0.066]], 0.0075, MAT.dark, 0.003);
    slab(M, rect(-0.300, -0.170, 0.026, 0.047, 0.006), 0.0145, sand, 0.004);          // cheek pad
    slab(M, [[-0.330, 0.050], [-0.330, -0.100], [-0.362, -0.106], [-0.362, 0.044]], 0.017, MAT.rubber, 0.005);
    teeth(M, -0.0175, 0.0175, -0.086, 0.036, -0.3635, -0.3600, 1, 1, MAT.black);
    cyl(M, "x", -0.142, 0.000, -0.027, 0.027, 0.011, 0.011, 8, MAT.steel);           // folding hinge

    // heat shield / fore-end (left hand), vents, accent strip
    extrude(M, "z", rect(-0.027, 0.027, -0.034, 0.046, 0.010), 0.165, 0.415, sand);
    extrude(M, "z", rect(-0.0235, 0.0235, -0.030, 0.042, 0.009), 0.415, 0.428, MAT.dark);
    [-1, 1].forEach(function (s) {
      for (var v = 0; v < 5; v++) box(M, s * 0.0268, s * 0.0276, -0.004, 0.012, 0.190 + v * 0.044, 0.220 + v * 0.044, MAT.black);
      box(M, s * 0.0268, s * 0.0277, 0.027, 0.0325, 0.200, 0.380, MAT.glow);
      box(M, s * 0.0268, s * 0.0276, -0.026, -0.021, 0.185, 0.395, sandD);
    });
    teeth(M, -0.010, 0.010, 0.046, 0.051, 0.180, 0.400, 9, 0.5, MAT.black);            // top vent row

    // barrel, gas system, flash hider
    cyl(M, "z", 0, BY, 0.415, 0.668, 0.0105, 0.0098, 10, MAT.steel);
    for (var f = 0; f < 6; f++) cyl(M, "z", 0, BY, 0.440 + f * 0.016, 0.447 + f * 0.016, 0.0135, 0.0135, 10, MAT.dark); // cooling rings
    cyl(M, "z", 0, -0.014, 0.428, 0.560, 0.0068, 0.0068, 8, MAT.dark);                // gas tube
    slab(M, rect(0.548, 0.580, -0.026, 0.030, 0.005), 0.0135, MAT.plate, 0.003);      // gas block / front sight base
    cyl(M, "z", 0, BY, 0.668, 0.706, 0.0150, 0.0150, 8, MAT.black);                   // flash hider
    teeth(M, -0.0158, 0.0158, BY - 0.003, BY + 0.003, 0.676, 0.700, 3, 0.5, MAT.plate);
    cyl(M, "z", 0, BY, 0.706, 0.7065, 0.0075, 0.0075, 8, MAT.black);

    // folded bipod under the barrel
    cyl(M, "x", 0.566, -0.030, -0.020, 0.020, 0.0065, 0.0065, 6, MAT.steel);
    [-1, 1].forEach(function (s) {
      slab(M, [[0.560, -0.036], [0.560, -0.026], [0.330, -0.040], [0.330, -0.050]], 0.0038, MAT.dark, 0, s * 0.016);
      box(M, s * 0.016 - 0.006, s * 0.016 + 0.006, -0.054, -0.040, 0.318, 0.336, MAT.rubber); // feet
    });

    // side-folded carry handle on the right
    box(M, -0.047, -0.039, 0.030, 0.040, 0.205, 0.335, MAT.rubber);
    box(M, -0.041, -0.026, 0.031, 0.039, 0.212, 0.224, MAT.steel);
    box(M, -0.041, -0.026, 0.031, 0.039, 0.316, 0.328, MAT.steel);

    // iron sights (separate geometry: hidden when an optic is mounted)
    slab(I, [[-0.006, 0.064], [0.018, 0.064], [0.014, 0.078], [-0.002, 0.078]], 0.011, MAT.dark);
    box(I, -0.011, -0.004, 0.078, 0.093, 0.000, 0.012, MAT.black);
    box(I, 0.004, 0.011, 0.078, 0.093, 0.000, 0.012, MAT.black);
    slab(I, [[0.404, 0.030], [0.436, 0.030], [0.430, 0.070], [0.410, 0.070]], 0.004, MAT.dark);
    box(I, -0.0016, 0.0016, 0.070, 0.089, 0.416, 0.424, MAT.black);
    box(I, -0.012, -0.008, 0.066, 0.092, 0.412, 0.428, MAT.dark);
    box(I, 0.008, 0.012, 0.066, 0.092, 0.412, 0.428, MAT.dark);

    // HUD silhouette (side profile, z/y in metres; mapped to the 96 x 32 icon box by icon())
    var icon = { scale: 84, ox: 3, oz: -0.362, oy: 13, y0: 0.012,
      polys: [rect(-0.135, 0.165, -0.032, 0.053), rect(-0.104, 0.138, 0.053, 0.064), rect(0.165, 0.428, -0.034, 0.046),
        rect(0.428, 0.668, 0.004, 0.022), rect(0.668, 0.706, -0.003, 0.027), rect(0.548, 0.580, -0.026, 0.030),
        [[0.560, -0.036], [0.560, -0.026], [0.330, -0.040], [0.330, -0.052]], rect(0.028, 0.158, -0.205, -0.034, 0.02),
        [[-0.098, -0.050], [-0.040, -0.050], [-0.062, -0.150], [-0.126, -0.146]], [[-0.135, 0.030], [-0.135, 0.008], [-0.330, 0.004], [-0.330, 0.030]],
        [[-0.135, -0.018], [-0.135, -0.034], [-0.330, -0.088], [-0.330, -0.066]], rect(-0.362, -0.330, -0.104, 0.048),
        rect(-0.300, -0.170, 0.030, 0.047), rect(0.410, 0.430, 0.046, 0.090), rect(-0.002, 0.014, 0.064, 0.092)],
      cuts: [[0.190, 0.004, 0.400, 0.004], [-0.125, -0.004, 0.155, -0.004], [0.040, -0.134, 0.146, -0.134]] };
    return { id: "negev", base: "ak47", main: M.data(), irons: I.data(), muzzle: [0, BY, 0.706], icon: icon };
  }

  // ================================================================ P90
  // MAC-10 hand frame: right hand on a near-vertical grip at z -0.05..0.01,
  // left hand at z 0.07, y -0.065. Sight line y = 0.0755 (rear z -0.115, front z 0.125).
  function p90() {
    var M = new Mesh(), I = new Mesh();
    var body = paint(0x6f63c8, 0.6), bodyD = paint(0x574cab, 0.6), smoke = flat(0x5b4a34, 0.25, 0.1), brass = flat(0xd9a441, 0.35, 0.8);
    var BY = 0.022;

    // one-piece bullpup shell: upper body, butt, thumbhole grip, fore grip
    slab(M, [[-0.272, 0.028], [-0.272, -0.030], [0.150, -0.030], [0.176, -0.012], [0.176, 0.016], [0.150, 0.030], [-0.262, 0.030]], 0.0275, body, 0.007);
    slab(M, [[-0.272, -0.026], [-0.272, -0.092], [-0.244, -0.128], [-0.150, -0.128], [-0.118, -0.100], [-0.090, -0.026]], 0.0255, body, 0.007);
    slab(M, [[-0.054, -0.026], [-0.002, -0.026], [-0.026, -0.128], [-0.082, -0.134]], 0.0170, bodyD, 0.006);   // main grip
    slab(M, [[0.040, -0.026], [0.094, -0.026], [0.078, -0.112], [0.030, -0.118]], 0.0170, bodyD, 0.006);     // fore grip
    slab(M, strap([[-0.150, -0.122], [-0.110, -0.140], [-0.060, -0.140]], 0.016), 0.0150, body, 0.004);        // thumbhole bridge
    slab(M, strap([[-0.050, -0.134], [-0.005, -0.142], [0.040, -0.134], [0.060, -0.114]], 0.012), 0.0130, body, 0.004); // guard bridge
    slab(M, [[0.094, -0.026], [0.128, -0.026], [0.122, -0.056], [0.100, -0.060]], 0.0190, bodyD, 0.005);     // hand stop
    slab(M, [[-0.012, -0.034], [-0.004, -0.034], [-0.008, -0.062], [-0.016, -0.058]], 0.004, MAT.black);     // trigger
    teeth(M, -0.0180, 0.0180, -0.112, -0.050, -0.060, -0.020, 4, 0.45, MAT.black);                            // grip ribs
    teeth(M, -0.0180, 0.0180, -0.100, -0.046, 0.044, 0.084, 4, 0.45, MAT.black);

    // butt plate and its ribs
    slab(M, [[-0.272, 0.026], [-0.272, -0.094], [-0.284, -0.086], [-0.284, 0.020]], 0.0235, MAT.rubber, 0.006);
    teeth(M, -0.0245, 0.0245, -0.074, 0.012, -0.2852, -0.2820, 1, 1, MAT.black);
    // shell details: ejection chute below, cocking handles, seam, accent
    box(M, -0.014, 0.014, -0.0315, -0.0290, -0.200, -0.120, MAT.black);
    [-1, 1].forEach(function (s) {
      box(M, s * 0.0272, s * 0.0345, 0.004, 0.016, 0.070, 0.094, MAT.steel);                                   // cocking handle
      box(M, s * 0.0274, s * 0.0282, -0.004, 0.000, -0.250, 0.140, MAT.black);                                 // seam
      box(M, s * 0.0274, s * 0.0283, 0.008, 0.013, -0.215, -0.085, MAT.glow);
      for (var v = 0; v < 3; v++) box(M, s * 0.0254, s * 0.0262, -0.092 + v * 0.018, -0.082 + v * 0.018, -0.226 + v * 0.012, -0.160, MAT.black); // butt slots
      cyl(M, "x", -0.105, -0.012, s * 0.0270, s * 0.0296, 0.0075, 0.0075, 8, MAT.steel);                       // selector / takedown
    });

    // translucent 50-round magazine lying on top, with the round stack showing
    slab(M, rect(-0.236, 0.036, 0.030, 0.052, 0.006), 0.0200, smoke, 0.003);
    box(M, -0.0206, 0.0206, 0.034, 0.047, -0.214, 0.012, brass);
    teeth(M, -0.0210, 0.0210, 0.033, 0.048, -0.214, 0.014, 13, 0.18, smoke);                                   // round dividers
    slab(M, rect(-0.250, -0.228, 0.028, 0.055, 0.004), 0.0215, MAT.dark, 0.003);                               // magazine catch end
    cyl(M, "y", 0, 0.018, 0.030, 0.056, 0.0195, 0.0195, 10, smoke);                                            // feed turret
    cyl(M, "y", 0, 0.018, 0.056, 0.058, 0.0120, 0.0120, 10, MAT.dark);

    // sight bridge over the magazine with a rail
    slab(M, [[0.034, 0.030], [0.140, 0.030], [0.132, 0.056], [0.046, 0.056]], 0.0180, MAT.plate, 0.004);
    [-1, 1].forEach(function (s) { box(M, s * 0.0235 - 0.0025, s * 0.0235 + 0.0025, 0.030, 0.060, -0.205, -0.190, MAT.dark); });
    box(M, -0.026, 0.026, 0.057, 0.062, -0.208, -0.187, MAT.dark);
    box(M, -0.009, 0.009, 0.056, 0.0605, -0.200, 0.130, MAT.dark);
    teeth(M, -0.0105, 0.0105, 0.0605, 0.0655, -0.196, 0.130, 20, 0.55, MAT.black);

    // barrel shroud and flash hider
    cyl(M, "z", 0, BY - 0.022, 0.176, 0.196, 0.0200, 0.0170, 8, MAT.dark);
    cyl(M, "z", 0, BY, 0.150, 0.200, 0.0105, 0.0105, 8, MAT.steel);
    cyl(M, "z", 0, BY, 0.196, 0.214, 0.0140, 0.0140, 8, MAT.black);
    teeth(M, -0.0148, 0.0148, BY - 0.003, BY + 0.003, 0.199, 0.212, 2, 0.5, MAT.plate);
    box(M, -0.016, 0.016, -0.036, -0.030, 0.100, 0.170, MAT.dark);                                             // under rail
    teeth(M, -0.017, 0.017, -0.040, -0.036, 0.104, 0.168, 5, 0.5, MAT.black);

    // iron sights on the rail
    slab(I, [[-0.126, 0.0655], [-0.104, 0.0655], [-0.108, 0.072], [-0.122, 0.072]], 0.010, MAT.dark);
    box(I, -0.010, -0.0035, 0.072, 0.083, -0.120, -0.110, MAT.black);
    box(I, 0.0035, 0.010, 0.072, 0.083, -0.120, -0.110, MAT.black);
    slab(I, [[0.112, 0.0655], [0.136, 0.0655], [0.130, 0.072], [0.118, 0.072]], 0.008, MAT.dark);
    box(I, -0.0015, 0.0015, 0.072, 0.0795, 0.121, 0.129, MAT.black);
    box(I, -0.010, -0.007, 0.070, 0.082, 0.118, 0.132, MAT.dark);
    box(I, 0.007, 0.010, 0.070, 0.082, 0.118, 0.132, MAT.dark);

    var icon = { scale: 130, ox: 48, oz: -0.035, oy: 16, y0: -0.035,
      polys: [[[-0.284, 0.028], [-0.284, -0.090], [-0.244, -0.128], [-0.150, -0.128], [-0.118, -0.100], [-0.090, -0.030], [0.150, -0.030], [0.176, -0.012], [0.176, 0.016], [0.150, 0.030], [-0.262, 0.030]],
        [[-0.054, -0.026], [-0.002, -0.026], [-0.026, -0.128], [-0.082, -0.134]], [[0.040, -0.026], [0.094, -0.026], [0.078, -0.112], [0.030, -0.118]],
        strap([[-0.150, -0.122], [-0.110, -0.140], [-0.060, -0.140]], 0.016), strap([[-0.050, -0.134], [-0.005, -0.142], [0.040, -0.134], [0.060, -0.114]], 0.012),
        rect(-0.250, 0.036, 0.030, 0.054), [[0.034, 0.030], [0.140, 0.030], [0.132, 0.056], [0.046, 0.056]], rect(-0.196, 0.130, 0.056, 0.0655),
        rect(0.176, 0.214, 0.008, 0.036), rect(-0.120, -0.110, 0.0655, 0.083), rect(0.121, 0.129, 0.0655, 0.082)],
      cuts: [[-0.250, -0.002, 0.140, -0.002], [-0.214, 0.041, 0.012, 0.041]] };
    return { id: "p90", base: "mac10", main: M.data(), irons: I.data(), muzzle: [0, BY, 0.214], icon: icon };
  }

  // ================================================================ utilities
  // Base grenades are about 0.12 m long along z (fuse end at +z), radius 0.03.
  function decoy() {
    var M = new Mesh();
    var shell = flat(0x2a2d3a, 0.55, 0.3), pink = lit(0xff2f6d, [1.5, 0.12, 0.42]), cream = flat(0xe8dcc0, 0.7, 0);
    cyl(M, "z", 0, 0, -0.050, -0.044, 0.022, 0.029, 10, MAT.dark);                    // base cap
    cyl(M, "z", 0, 0, -0.044, 0.040, 0.029, 0.029, 10, shell);                        // body
    cyl(M, "z", 0, 0, 0.040, 0.048, 0.029, 0.022, 10, MAT.dark);                      // shoulder
    cyl(M, "z", 0, 0, -0.012, -0.004, 0.0305, 0.0305, 10, pink);                      // glowing band
    cyl(M, "z", 0, 0, -0.036, -0.030, 0.0300, 0.0300, 10, cream);                     // label band
    // speaker grille: slots around the upper body
    for (var i = 0; i < 10; i++) {
      var a = i / 10 * Math.PI * 2, cx = Math.cos(a) * 0.0296, cy = Math.sin(a) * 0.0296, tx = -Math.sin(a) * 0.0032, ty = Math.cos(a) * 0.0032;
      extrude(M, "z", [[cx - tx, cy - ty], [cx + tx, cy + ty], [cx * 1.03 + tx, cy * 1.03 + ty], [cx * 1.03 - tx, cy * 1.03 - ty]], 0.006, 0.034, MAT.black);
    }
    cyl(M, "z", 0, 0, 0.048, 0.064, 0.0120, 0.0120, 8, MAT.steel);                    // fuse body
    box(M, 0.008, 0.034, -0.004, 0.004, 0.030, 0.060, MAT.plate);                     // safety lever
    box(M, 0.030, 0.034, -0.004, 0.004, -0.020, 0.034, MAT.plate);
    cyl(M, "x", 0.058, 0, -0.030, -0.012, 0.0085, 0.0085, 8, pink);                   // pull ring (as a puck)
    cyl(M, "z", -0.010, 0.006, 0.064, 0.088, 0.0020, 0.0014, 5, MAT.black);           // stub antenna
    cyl(M, "z", -0.010, 0.006, 0.088, 0.092, 0.0034, 0.0034, 5, pink);
    // grenade icons use the base 37 x 32 box (x 31..68)
    var nade = '<path fill="currentColor" d="M41 11 h16 l2 2 v15 l-2 2 h-16 l-2 -2 v-15 Z M44 6 h10 v5 h-10 Z M54 4 h8 v3 h-8 Z M62 4 l4 7 h-3 l-3 -5 Z M46 1 h2 v5 h-2 Z"/>' +
      '<path fill="none" stroke="var(--cut,rgba(20,22,28,.55))" stroke-width="1.6" d="M44 15 v6 M48 15 v6 M52 15 v6 M39 25 h20"/>';
    return { id: "decoy", base: "he", main: M.data(), nade: nade };
  }

  function molotov() {
    var M = new Mesh();
    var glassG = flat(0x2f6b4a, 0.15, 0.1), fuel = flat(0xd98a1f, 0.3, 0), label = flat(0xe8dcc0, 0.8, 0), rag = flat(0xd9d2c0, 0.95, 0);
    var flameA = lit(0xff7a1a, [2.4, 0.8, 0.08]), flameB = lit(0xffd24a, [2.6, 1.9, 0.4]);
    cyl(M, "z", 0, 0, -0.050, -0.046, 0.024, 0.0285, 10, glassG);                     // base
    cyl(M, "z", 0, 0, -0.046, 0.004, 0.0285, 0.0285, 10, fuel);                       // fuel showing through
    cyl(M, "z", 0, 0, 0.004, 0.022, 0.0285, 0.0285, 10, glassG);                      // empty glass above the fuel
    cyl(M, "z", 0, 0, 0.022, 0.044, 0.0285, 0.0125, 10, glassG);                      // shoulder
    cyl(M, "z", 0, 0, 0.044, 0.070, 0.0125, 0.0115, 8, glassG);                       // neck
    cyl(M, "z", 0, 0, 0.066, 0.072, 0.0140, 0.0140, 8, glassG);                       // lip
    cyl(M, "z", 0, 0, -0.034, -0.008, 0.0292, 0.0292, 10, label);                     // label
    box(M, -0.006, 0.006, 0.0288, 0.0298, -0.028, -0.014, MAT.black);                 // label mark
    // rag stuffed in the neck, hanging to one side, burning at the tip
    cyl(M, "z", 0, 0, 0.070, 0.086, 0.0100, 0.0125, 6, rag);
    extrude(M, "x", strap([[0.084, 0.000], [0.094, 0.010], [0.090, 0.028], [0.078, 0.040]], 0.011), -0.008, 0.008, rag);
    extrude(M, "x", [[0.070, 0.036], [0.088, 0.044], [0.092, 0.060], [0.080, 0.078], [0.070, 0.058]], -0.006, 0.006, flameA);
    extrude(M, "x", [[0.075, 0.042], [0.085, 0.048], [0.081, 0.064]], -0.0075, 0.0075, flameB);
    var nade = '<path fill="currentColor" d="M46 9 h6 v5 l5 6 v9 l-2 2 h-12 l-2 -2 v-9 l5 -6 Z M47 6 h4 v3 h-4 Z M49 0 l4 4 l-1.5 3 h-4 l-1.5 -2 Z"/>' +
      '<path fill="none" stroke="var(--cut,rgba(20,22,28,.55))" stroke-width="1.6" d="M41 22 h16 M41 27 h16"/>';
    return { id: "molotov", base: "he", main: M.data(), nade: nade };
  }

  function nova() {
    var M = new Mesh(), I = new Mesh();
    var wood = flat(0x7c4a26, 0.72, 0.05), pump = flat(0x5b351b, 0.78, 0.05);
    // stock & grip
    box(M, -0.018, 0.018, -0.058, 0.032, -0.34, -0.10, wood);
    box(M, -0.015, 0.015, -0.075, -0.010, -0.11, -0.03, wood);
    box(M, -0.020, 0.020, -0.062, 0.034, -0.355, -0.34, MAT.black);
    // receiver
    box(M, -0.021, 0.021, -0.022, 0.052, -0.04, 0.17, MAT.dark);
    box(M, 0.019, 0.023, 0.008, 0.034, 0.02, 0.11, MAT.black); // ejection port
    // barrel & under-barrel magazine tube
    cyl(M, "z", 0, 0.034, 0.17, 0.62, 0.013, 0.012, 10, MAT.steel);
    cyl(M, "z", 0, 0.004, 0.17, 0.54, 0.013, 0.013, 10, MAT.dark);
    box(M, -0.014, 0.014, -0.012, 0.046, 0.50, 0.525, MAT.black); // barrel clamp
    // ribbed pump forend
    cyl(M, "z", 0, 0.004, 0.23, 0.43, 0.024, 0.023, 10, pump);
    for (var rz = 0.25; rz <= 0.41; rz += 0.032) cyl(M, "z", 0, 0.004, rz, rz + 0.010, 0.0255, 0.0255, 10, MAT.black);
    // ghost-ring iron sights
    box(I, -0.008, 0.008, 0.052, 0.070, 0.01, 0.03, MAT.black);
    box(I, -0.003, 0.003, 0.046, 0.068, 0.59, 0.61, MAT.plate);
    var icon = {
      ox: 14, oy: 19, oz: -0.35, y0: 0, scale: 72,
      polys: [
        [[-0.35, -0.06], [-0.10, -0.05], [-0.04, -0.02], [0.17, -0.02], [0.17, 0.05], [-0.04, 0.05], [-0.12, 0.03], [-0.35, 0.03]],
        [[0.17, 0.02], [0.62, 0.02], [0.62, 0.045], [0.17, 0.045]],
        [[0.17, -0.01], [0.54, -0.01], [0.54, 0.018], [0.17, 0.018]],
        [[0.23, -0.022], [0.43, -0.022], [0.43, 0.024], [0.23, 0.024]]
      ],
      cuts: [[0.02, 0.015, 0.11, 0.015], [0.26, -0.015, 0.26, 0.018], [0.33, -0.015, 0.33, 0.018], [0.40, -0.015, 0.40, 0.018]]
    };
    return { id: "nova", base: "ak47", main: M.data(), irons: I.data(), muzzle: [0, 0.034, 0.63], icon: icon };
  }

  // Dual Berettas: two 92-pattern pistols in one mesh. The right one sits where the USP sits
  // (same grip, same bore height); the left one is the same pistol moved by ELITE_LEFT, and
  // client/guns.js moves the left hand by the same amount, so it holds that one.
  var ELITE_LEFT = [0.135, -0.012, -0.022];
  function beretta(M, I, d, withSights) {
    var dx = d[0], dy = d[1], dz = d[2];
    function P(poly) { return poly.map(function (q) { return [q[0] + dz, q[1] + dy]; }); }
    function B(x0, x1, y0, y1, z0, z1, m) { box(M, x0 + dx, x1 + dx, y0 + dy, y1 + dy, z0 + dz, z1 + dz, m); }
    // pbr.y = 3: keeps its own colour in the toon shader and under gun paints (see src/meta/knife.js)
    var silver = { c: hex(0xb9bec6), p: [0.32, 3, 0] }, frame = paint(0x2b2e35, 0.55), grip = { c: hex(0x4a3324), p: [0.8, 3, 0] };
    // open-top slide: rear block, two side rails over the barrel, front ring
    slab(M, P([[-0.046, 0.022], [-0.046, 0.050], [-0.036, 0.057], [0.020, 0.057], [0.026, 0.050], [0.026, 0.022]]), 0.0140, silver, 0.003, dx);
    [-1, 1].forEach(function (s) { box(M, dx + s * 0.0140 - 0.0035, dx + s * 0.0140 + 0.0035, 0.022 + dy, 0.050 + dy, 0.020 + dz, 0.150 + dz, silver); });
    slab(M, P([[0.150, 0.022], [0.150, 0.050], [0.170, 0.050], [0.170, 0.022]]), 0.0140, silver, 0.003, dx);
    cyl(M, "z", dx, 0.040 + dy, 0.018 + dz, 0.172 + dz, 0.0072, 0.0072, 10, MAT.steel);   // barrel, seen through the cut-out
    for (var g = 0; g < 6; g++) B(-0.0146, 0.0146, 0.026, 0.052, -0.040 + g * 0.005, -0.038 + g * 0.005, MAT.dark); // slide serrations
    B(0.0100, 0.0146, 0.034, 0.040, -0.034, -0.016, MAT.black);                            // safety lever
    // frame: dust cover, trigger guard, trigger, angled grip with wood panels, magazine base
    slab(M, P([[-0.040, 0.000], [-0.040, 0.022], [0.148, 0.022], [0.148, 0.008], [0.060, 0.000]]), 0.0130, frame, 0.003, dx);
    slab(M, P(strap([[0.004, -0.002], [0.010, -0.030], [0.050, -0.034], [0.062, -0.004]], 0.006)), 0.0060, frame, 0.002, dx);
    slab(M, P([[0.016, -0.004], [0.024, -0.004], [0.022, -0.024], [0.015, -0.020]]), 0.0030, MAT.black, 0, dx);
    slab(M, P([[-0.046, 0.002], [0.004, 0.002], [-0.012, -0.106], [-0.060, -0.104], [-0.058, -0.060]]), 0.0145, frame, 0.004, dx);
    [-1, 1].forEach(function (s) {
      slab(M, P([[-0.040, -0.008], [-0.004, -0.008], [-0.016, -0.092], [-0.052, -0.090]]), 0.0012, grip, 0, dx + s * 0.0152);
    });
    slab(M, P([[-0.064, -0.104], [-0.010, -0.106], [-0.010, -0.116], [-0.064, -0.114]]), 0.0135, MAT.black, 0.002, dx); // magazine base
    cyl(M, "x", -0.030 + dz, -0.010 + dy, dx - 0.0156, dx + 0.0156, 0.0032, 0.0032, 6, MAT.steel); // grip screw
    // sights: low three-dot set on the slide
    if (withSights) {
      box(I, dx - 0.0080, dx - 0.0025, 0.057 + dy, 0.066 + dy, -0.044 + dz, -0.034 + dz, MAT.black);
      box(I, dx + 0.0025, dx + 0.0080, 0.057 + dy, 0.066 + dy, -0.044 + dz, -0.034 + dz, MAT.black);
      box(I, dx - 0.0020, dx + 0.0020, 0.050 + dy, 0.061 + dy, 0.156 + dz, 0.166 + dz, MAT.black);
    } else {
      B(-0.0080, 0.0080, 0.057, 0.063, -0.044, -0.034, MAT.black);
      B(-0.0020, 0.0020, 0.050, 0.059, 0.156, 0.166, MAT.black);
    }
  }
  function elite() {
    var M = new Mesh(), I = new Mesh();
    beretta(M, I, [0, 0, 0], true);
    beretta(M, I, ELITE_LEFT, false);
    var icon = {
      ox: 10, oy: 13, oz: -0.07, y0: 0, scale: 120,
      polys: [
        [[-0.046, 0.057], [0.170, 0.057], [0.170, 0.022], [0.060, 0.000], [0.004, 0.002], [-0.012, -0.106], [-0.060, -0.104], [-0.046, 0.022]],
        [[0.030, 0.090], [0.246, 0.090], [0.246, 0.055], [0.136, 0.033], [0.080, 0.035], [0.064, 0.003], [0.030, 0.006]]
      ],
      cuts: [[0.004, -0.002, 0.062, -0.004], [-0.046, 0.022, 0.150, 0.022]]
    };
    return { id: "elite", base: "usp", main: M.data(), irons: I.data(), muzzle: [0, 0.040, 0.172], left: ELITE_LEFT, icon: icon };
  }

  var BUILD = { negev: negev, p90: p90, nova: nova, elite: elite, decoy: decoy, molotov: molotov }, cache = {};
  function build(id) { if (!cache[id] && BUILD[id]) cache[id] = BUILD[id](); return cache[id] || null; }
  // HUD icon in the shape the base inventory strip expects (see bundle patch P24)
  function icon(id) {
    var m = build(id);
    if (!m) return null;
    if (m.nade) return { nade: m.nade };
    var k = m.icon;
    if (!k) return null;
    function X(z) { return +(k.ox + (z - k.oz) * k.scale).toFixed(1); }
    function Y(y) { return +(k.oy - (y - k.y0) * k.scale).toFixed(1); }
    return { body: k.polys.map(function (p) { return p.map(function (q) { return X(q[0]) + "," + Y(q[1]); }).join(" "); }),
      cut: k.cuts.map(function (c) { return "M" + X(c[0]) + " " + Y(c[1]) + " L" + X(c[2]) + " " + Y(c[3]); }).join(" ") };
  }

  Z.modelkit = { build: build, icon: icon, ids: Object.keys(BUILD), MAT: MAT, Mesh: Mesh, extrude: extrude, slab: slab, cyl: cyl, box: box, rect: rect, strap: strap, inset: inset, triangulate: triangulate };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
