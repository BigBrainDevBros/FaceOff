/*
 * src/zombie/client/guns.js - view models of the two zombie-only guns.
 * The base game builds one geometry per weapon id when it loads (characters.assets
 * .weapons); the Negev and the P90 do not exist then. We add low-poly versions made
 * from the closest base gun plus a few boxes: the Negev gets a box magazine, a heavy
 * barrel shroud, a carry handle and a folded bipod on the AK body; the P90 gets the
 * bullpup shell and the clear top magazine on the MAC-10 body. Nothing is downloaded.
 */
(function (Z) {
  "use strict";
  var added = [];
  function lin(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function hex(h) { return [lin(((h >> 16) & 255) / 255), lin(((h >> 8) & 255) / 255), lin((h & 255) / 255)]; }

  // boxes: [x0, x1, y0, y1, z0, z1, colour]
  var NEGEV = [
    [-0.05, 0.05, -0.25, -0.03, 0.02, 0.17, 0x3d4232],   // box magazine
    [-0.052, 0.052, -0.2, -0.17, 0.018, 0.172, 0x2a2e24], // magazine rib
    [-0.026, 0.026, -0.03, 0.035, 0.3, 0.6, 0x1c1e22],   // barrel shroud
    [-0.012, 0.012, 0.06, 0.1, 0.16, 0.34, 0x24272c],    // carry handle bar
    [-0.008, 0.008, 0.03, 0.06, 0.17, 0.19, 0x24272c], [-0.008, 0.008, 0.03, 0.06, 0.31, 0.33, 0x24272c],
    [-0.022, -0.01, -0.06, -0.035, 0.4, 0.62, 0x1a1b1f], [0.01, 0.022, -0.06, -0.035, 0.4, 0.62, 0x1a1b1f] // folded bipod
  ];
  var P90 = [
    [-0.026, 0.026, -0.055, 0.022, -0.17, 0.17, 0x2b2d30],  // bullpup shell
    [-0.02, 0.02, 0.022, 0.042, -0.11, 0.14, 0xb08a4a],     // clear top magazine (amber)
    [-0.022, 0.022, -0.14, -0.055, 0.08, 0.105, 0x2b2d30],  // front of the thumbhole grip
    [-0.018, 0.018, -0.045, -0.005, 0.17, 0.22, 0x1e2023],  // muzzle shroud
    [-0.024, 0.024, -0.095, -0.055, -0.17, -0.1, 0x2b2d30]  // butt
  ];
  var FACES = [
    [[1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]], [[-1, 0, 0], [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]]],
    [[0, 1, 0], [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]]], [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
    [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]], [[0, 0, -1], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]]
  ];

  function extend(THREE, base, boxes) {
    var A = base.attributes, n0 = A.position.count, add = boxes.length * 24, n = n0 + add;
    var names = Object.keys(A), out = {};
    names.forEach(function (k) { var a = new Float32Array(n * A[k].itemSize); a.set(A[k].array); out[k] = a; });
    var pbr0 = A.pbr ? Array.from(A.pbr.array.slice(0, 3)) : null;
    var idx0 = base.index ? Array.from(base.index.array) : Array.from({ length: n0 }, function (_, i) { return i; });
    var vi = n0;
    boxes.forEach(function (b) {
      var col = hex(b[6]);
      FACES.forEach(function (f) {
        var s = vi;
        f[1].forEach(function (k) {
          out.position[vi * 3] = k[0] ? b[1] : b[0]; out.position[vi * 3 + 1] = k[1] ? b[3] : b[2]; out.position[vi * 3 + 2] = k[2] ? b[5] : b[4];
          for (var a = 0; a < 3; a++) {
            if (out.normal) out.normal[vi * 3 + a] = f[0][a];
            if (out.color) out.color[vi * 3 + a] = col[a];
            if (out.pbr) out.pbr[vi * 3 + a] = pbr0[a];
          }
          vi++;
        });
        idx0.push(s, s + 1, s + 2, s, s + 2, s + 3);
      });
    });
    var g = new THREE.BufferGeometry();
    names.forEach(function (k) { g.setAttribute(k, new THREE.BufferAttribute(out[k], A[k].itemSize)); });
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx0), 1));
    g.userData = Object.assign({}, base.userData);
    g.computeBoundingBox(); g.computeBoundingSphere();
    g.userData.tris = idx0.length / 3;
    return g;
  }

  function install(ctx) {
    var ch = ctx.modules && ctx.modules.characters, a = ch && ch.assets;
    if (!a || !a.weapons || !ctx.THREE) return;
    [["negev", "ak47", NEGEV], ["p90", "mac10", P90]].forEach(function (d) {
      if (a.weapons[d[0]] || !a.weapons[d[1]]) return;
      var src = a.weapons[d[1]], g = extend(ctx.THREE, src.geometry, d[2]);
      a.weapons[d[0]] = Object.assign({}, src, { id: d[0], geometry: g, bbox: g.boundingBox.clone(), tris: g.userData.tris });
      added.push(d[0]);
    });
  }
  function uninstall(ctx) {
    var a = ctx.modules && ctx.modules.characters && ctx.modules.characters.assets;
    if (a && a.weapons) added.forEach(function (id) { delete a.weapons[id]; });
    added = [];
  }
  Z.guns = { install: install, uninstall: uninstall, NEGEV: NEGEV, P90: P90 };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
