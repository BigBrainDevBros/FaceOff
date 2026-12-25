/*
 * src/zombie/lib.js - shared namespace and small deterministic helpers.
 *
 * Every zombie runtime file is an IIFE that adds itself to the shared namespace
 * `globalThis._foZ` (the browser loads them in manifest order, Node requires
 * src/zombie/index.js). Nothing here may use Math.random or Date.now: the
 * simulation must be reproducible from (seed, commands).
 */
(function (Z) {
  "use strict";

  // mulberry32 on a state object {s: uint32} so the state lives in sim.state (snapshots, net).
  function rnd(st) {
    var t = (st.s = (st.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function rndInt(st, n) { return Math.floor(rnd(st) * n) % n; }
  function hash32(a, b) {
    var h = (a | 0) ^ Math.imul(b | 0, 0x9e3779b1);
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function wrapAngle(a) { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; }
  function r3(v) { return Math.round(v * 1000) / 1000; }

  // Ray (origin o, unit dir d) vs sphere; returns t >= 0 or -1.
  function raySphere(o, d, cx, cy, cz, r) {
    var ox = o[0] - cx, oy = o[1] - cy, oz = o[2] - cz;
    var b = ox * d[0] + oy * d[1] + oz * d[2];
    var c = ox * ox + oy * oy + oz * oz - r * r;
    var disc = b * b - c;
    if (disc < 0) return -1;
    var s = Math.sqrt(disc), t = -b - s;
    if (t < 0) t = -b + s;
    return t >= 0 ? t : -1;
  }
  // Ray vs vertical cylinder (axis x=cx,z=cz, y in [y0,y1], radius r); returns t or -1.
  function rayCyl(o, d, cx, cz, y0, y1, r) {
    var ox = o[0] - cx, oz = o[2] - cz;
    var a = d[0] * d[0] + d[2] * d[2], best = -1;
    if (a > 1e-9) {
      var b = ox * d[0] + oz * d[2], c = ox * ox + oz * oz - r * r, disc = b * b - a * c;
      if (disc >= 0) {
        var s = Math.sqrt(disc), t = (-b - s) / a;
        if (t < 0) t = (-b + s) / a;
        if (t >= 0) { var y = o[1] + d[1] * t; if (y >= y0 && y <= y1) best = t; }
      }
    }
    // caps
    if (Math.abs(d[1]) > 1e-9) {
      for (var k = 0; k < 2; k++) {
        var yy = k ? y1 : y0, tc = (yy - o[1]) / d[1];
        if (tc >= 0 && (best < 0 || tc < best)) {
          var px = o[0] + d[0] * tc - cx, pz = o[2] + d[2] * tc - cz;
          if (px * px + pz * pz <= r * r) best = tc;
        }
      }
    }
    return best;
  }

  // Bilingual text: L("中文", "English") -> object; T(obj) picks by Z.lang.
  function L(zh, en) { return { zh: zh, en: en }; }
  function T(x, vars) {
    var s = x && typeof x === "object" ? (Z.lang === "en" ? x.en : x.zh) : String(x == null ? "" : x);
    if (vars) for (var k in vars) s = s.split("{" + k + "}").join(String(vars[k]));
    return s;
  }

  Z.lang = Z.lang || "zh";
  Z.lib = { rnd: rnd, rndInt: rndInt, hash32: hash32, clamp: clamp, lerp: lerp, wrapAngle: wrapAngle, r3: r3,
    raySphere: raySphere, rayCyl: rayCyl, L: L, T: T };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
