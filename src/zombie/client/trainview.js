/*
 * src/zombie/client/trainview.js - browser side of the train map.
 *
 *  - Z.trainMap.register(ctx): turns the visual box list of trainmap.js into a GLB
 *    (one node CAR_<n> per car, flat vertex colours, no textures) and puts it with the
 *    map.json into the asset memory of the single-file build, then adds the map to
 *    the game's map table (zombie mode only; the 1v1 map list is not touched).
 *  - Z.trainView: scrolling scenery (ground, poles, trees, hills), the station platform
 *    with its kiosk sliding in when the train brakes, tunnels, the decoupling lever,
 *    coupling walls and dropped cars falling behind, roof hatch / window warnings.
 * Nothing here is downloaded: all geometry is generated.
 */
(function (Z) {
  "use strict";
  var L = Z.lib.L;
  var V = { ctx: null, g: null, cars: [], lastCut: 0, speed: 0, dist: 0, fall: [], t: 0, built: false };

  // ---- GLB writer ----------------------------------------------------------------
  function lin(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  var FACES = [ // normal, 4 corners as (x,y,z) picks of min(0)/max(1)
    [[1, 0, 0], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]], [[-1, 0, 0], [[0, 0, 1], [0, 1, 1], [0, 1, 0], [0, 0, 0]]],
    [[0, 1, 0], [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]]], [[0, -1, 0], [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]]],
    [[0, 0, 1], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]]], [[0, 0, -1], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]]
  ];
  // tex (optional): { classOf: { matName: textureId }, bytes: { id: { c, n, r } }, def: { id: { tile, metal, rough } }, gain(id) }
  // With it every box whose material has a texture class gets world-scaled UVs and a textured
  // PBR material (the vertex colour stays as the tint); the meshes are marked keepMaterial so
  // the game does not turn them into its flat toon material.
  function glb(vis, mats, look, tex) {
    var byCar = {};
    vis.forEach(function (v) {
      if (!v.mat || !mats[v.mat]) return;
      var t = tex && tex.classOf[v.mat] || "";
      if (t && !(tex.def[t] && (tex.def[t].plain || tex.bytes[tex.def[t].src || t]))) t = "";
      var c = (byCar[v.car] = byCar[v.car] || {}); (c[t] = c[t] || []).push(v);
    });
    var chunks = [], off = 0, views = [], acc = [], meshes = [], nodes = [], materials = [], images = [], textures = [], matOf = {};
    function view(arr, target, noPad) {
      var bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
      var v = { buffer: 0, byteOffset: off, byteLength: bytes.length }; if (target) v.target = target;
      views.push(v); chunks.push(bytes); off += bytes.length;
      var pad = (4 - (off % 4)) % 4; if (pad) { chunks.push(new Uint8Array(pad)); off += pad; }
      return views.length - 1;
    }
    function material(t) {
      if (matOf[t] != null) return matOf[t];
      if (!t) { materials.push({ name: tex ? "M_plain" : "M_env", pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: tex ? 0.6 : 1 } }); return (matOf[t] = materials.length - 1); }
      var d = tex.def[t];
      if (d.plain) { // untextured class, e.g. glass
        materials.push({ name: "T_" + t, alphaMode: d.alpha < 1 ? "BLEND" : "OPAQUE", pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, d.alpha == null ? 1 : d.alpha], metallicFactor: d.metal, roughnessFactor: d.rough } });
        return (matOf[t] = materials.length - 1);
      }
      var k = tex.gain(t), b = tex.bytes[d.src || t], ti = textures.length;
      ["c", "n", "r"].forEach(function (key) { images.push({ bufferView: view(b[key]), mimeType: "image/jpeg" }); textures.push({ sampler: 0, source: images.length - 1 }); });
      materials.push({ name: "T_" + t, pbrMetallicRoughness: { baseColorFactor: [k, k, k, 1], baseColorTexture: { index: ti }, metallicRoughnessTexture: { index: ti + 2 }, metallicFactor: d.metal, roughnessFactor: d.rough },
        normalTexture: { index: ti + 1 } });
      return (matOf[t] = materials.length - 1);
    }
    Object.keys(byCar).sort().forEach(function (car) {
      var prims = [];
      Object.keys(byCar[car]).sort().forEach(function (t) {
        var list = byCar[car][t], n = list.length * 24, tile = t && !tex.def[t].plain ? tex.def[t].tile : 0;
        var P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3), U = tile ? new Float32Array(n * 2) : null, I = new Uint16Array(list.length * 36);
        var mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9], vi = 0, ii = 0;
        list.forEach(function (v) {
          var b = v.b, col = mats[v.mat].map(lin);
          FACES.forEach(function (f) {
            var base = vi, ax = f[0][0] ? 0 : f[0][1] ? 1 : 2; // face axis
            f[1].forEach(function (k) {
              var p = [0, 0, 0];
              for (var a = 0; a < 3; a++) {
                var val = k[a] ? b[a + 3] : b[a]; p[a] = val;
                P[vi * 3 + a] = val; N[vi * 3 + a] = f[0][a]; C[vi * 3 + a] = col[a];
                if (val < mn[a]) mn[a] = val; if (val > mx[a]) mx[a] = val;
              }
              if (U) { // walls: (along, up); floors and ceilings: (x, z)
                U[vi * 2] = (ax === 0 ? p[2] : p[0]) / tile; U[vi * 2 + 1] = (ax === 1 ? p[2] : -p[1]) / tile;
              }
              vi++;
            });
            I[ii++] = base; I[ii++] = base + 1; I[ii++] = base + 2; I[ii++] = base; I[ii++] = base + 2; I[ii++] = base + 3;
          });
        });
        var a0 = acc.length, attr = { POSITION: a0 + 1, NORMAL: a0 + 2, COLOR_0: a0 + 3 };
        acc.push({ bufferView: view(I, 34963), componentType: 5123, count: I.length, type: "SCALAR" });
        acc.push({ bufferView: view(P, 34962), componentType: 5126, count: n, type: "VEC3", min: mn, max: mx });
        acc.push({ bufferView: view(N, 34962), componentType: 5126, count: n, type: "VEC3" });
        acc.push({ bufferView: view(C, 34962), componentType: 5126, count: n, type: "VEC3" });
        if (U) { acc.push({ bufferView: view(U, 34962), componentType: 5126, count: n, type: "VEC2" }); attr.TEXCOORD_0 = a0 + 4; }
        prims.push({ attributes: attr, indices: a0, mode: 4, material: material(t) });
      });
      var mesh = { name: "CAR_" + car, primitives: prims };
      if (tex) mesh.extras = { keepMaterial: true, noInk: true };
      meshes.push(mesh);
      nodes.push({ name: "CAR_" + car, mesh: meshes.length - 1, extras: { noInk: true, car: +car } });
    });
    var json = {
      asset: { version: "2.0", generator: "faceoff trainview" },
      scene: 0, scenes: [{ nodes: nodes.map(function (n, i) { return i; }), extras: { faceoff: { id: "train", look: look } } }],
      nodes: nodes, meshes: meshes, accessors: acc, bufferViews: views, buffers: [{ byteLength: off }],
      materials: materials
    };
    if (textures.length) { json.images = images; json.textures = textures; json.samplers = [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }]; }
    var js = new TextEncoder().encode(JSON.stringify(json)), jl = Math.ceil(js.length / 4) * 4, total = 12 + 8 + jl + 8 + off;
    var out = new Uint8Array(total), dv = new DataView(out.buffer);
    dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, total, true);
    dv.setUint32(12, jl, true); dv.setUint32(16, 0x4e4f534a, true);
    out.set(js, 20); for (var s = 20 + js.length; s < 20 + jl; s++) out[s] = 0x20;
    var p = 20 + jl; dv.setUint32(p, off, true); dv.setUint32(p + 4, 0x004e4942, true); p += 8;
    chunks.forEach(function (c) { out.set(c, p); p += c.length; });
    return out;
  }

  Z.trainMap.glb = function () { var b = Z.trainMap.build(); return glb(b.vis, b.mats, b.json.look); };

  // put a generated map (map.json + GLB) into the single-file asset memory and the map table (zombie mode only).
  // b.tex = { matName: textureId } turns on the textured look for that map (client/tex.js).
  async function registerGenerated(ctx, b) {
    var g = ctx.game, id = b.json.id, mem = window.__FO_SINGLE && window.__FO_SINGLE.mem;
    if (!mem) return; // dev build without the asset memory: zombie mode falls back to the range
    if (!mem["assets/maps/" + id + "/map.json"]) {
      var tex = null;
      if (b.tex && Z.tex && Z.tex.enabled()) { var bytes = await Z.tex.load(); if (bytes) tex = { classOf: b.tex, bytes: bytes, def: Z.tex.DEF, gain: Z.tex.gain }; }
      mem["assets/maps/" + id + "/map.json"] = new Blob([JSON.stringify(b.json)], { type: "application/json" });
      mem["assets/maps/" + id + "/" + b.json.glb] = new Blob([glb(b.vis, b.mats, b.json.look, tex)], { type: "model/gltf-binary" });
      b.textured = !!tex;
    }
    if (g && g.maps && !g.maps.some(function (m) { return m.id === id; }))
      g.maps.push({ id: id, name: b.json.name, en: b.json.en, desc: b.json.desc, theme: b.json.meta.theme, thumb: null, modes: ["zombie"] });
  }
  Z.mapGen = { glb: glb, register: registerGenerated };
  // texture class of every train material (glass, rails and lamps stay plain)
  var TRAIN_TEX = { shell: "metal", roof: "metal", lining: "paint", glass: "glass", rack: "metal", console: "metal", hatch: "metal", under: "metal", gun: "metal",
    floor: "plate", deck: "plate", seat: "fabric", trim: "metal", frame: "metal", cushion: "fabric", top: "planks", carpet: "fabric", bar: "planks", crate: "planks", crate2: "planks", counter: "planks", table: "planks" };
  Z.trainMap.register = async function (ctx) { var b = Z.trainMap.build(); b.tex = TRAIN_TEX; await registerGenerated(ctx, b); };

  // ---- scenery -------------------------------------------------------------------
  var LEN = 240; // scenery loop length (m)
  var H_IN = 2.5; // ceiling height inside a car (trainmap.js H)
  function build(ctx) {
    var THREE = ctx.THREE, g = new THREE.Group(); g.name = "zombie.trainview";
    var lam = function (c) { return new THREE.MeshLambertMaterial({ color: c }); };
    var ink = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide });
    // textured look (client/tex.js): photo materials instead of flat colours, and no black hulls
    var real = !!(Z.tex && Z.trainMap.build().textured);
    var tx = function (id, c, size) { return real ? Z.tex.material(ctx, id, c, size) : lam(c); };
    function inked(geo, mat, s) { var m = new THREE.Mesh(geo, mat); if (real) { m.receiveShadow = true; return m; } var o = new THREE.Mesh(geo, ink); o.scale.setScalar(s || 1.04); m.add(o); return m; }
    // moving layer: everything that scrolls with the ground
    var mov = new THREE.Group(); g.add(mov); V.mov = mov;
    var rs = { s: 7 }, rnd = function () { return Z.lib.rnd(rs); };
    var ground = new THREE.Mesh(new THREE.PlaneGeometry(LEN * 2, 120), tx("road", 0x3a4a38, [LEN * 2, 120])); ground.rotation.x = -Math.PI / 2; ground.position.y = -1.62; g.add(ground);
    var bed = new THREE.Mesh(new THREE.BoxGeometry(LEN * 2, 0.12, 4.2), tx("concrete", 0x6a645d, [LEN * 2, 4.2])); bed.position.y = -1.56; g.add(bed);
    // sleepers and poles, instanced, repeated twice so the loop is seamless
    var slG = new THREE.BoxGeometry(0.25, 0.08, 3.2), nSl = Math.round(LEN / 1.2) * 2;
    var sl = new THREE.InstancedMesh(slG, tx("planks", 0x5a4634, [0.6, 3.2]), nSl), d = new THREE.Object3D();
    for (var i = 0; i < nSl; i++) { d.position.set(-LEN + i * 1.2, -1.47, 0); d.updateMatrix(); sl.setMatrixAt(i, d.matrix); }
    mov.add(sl);
    var rail = new THREE.Mesh(new THREE.BoxGeometry(LEN * 2, 0.1, 0.08), lam(0x6d7075));
    [-0.72, 0.72].forEach(function (z) { var r = rail.clone(); r.position.set(0, -1.38, z); g.add(r); });
    var poleG = new THREE.BoxGeometry(0.18, 6.5, 0.18), nP = Math.round(LEN / 30) * 2, poles = new THREE.InstancedMesh(poleG, lam(0x2a2d33), nP);
    for (i = 0; i < nP; i++) { d.position.set(-LEN + i * 30, 1.6, -3.4); d.updateMatrix(); poles.setMatrixAt(i, d.matrix); }
    mov.add(poles);
    var treeG = new THREE.ConeGeometry(1.4, 4.5, 5), trunkG = new THREE.BoxGeometry(0.35, 1.4, 0.35), nT = 70;
    var trees = new THREE.InstancedMesh(treeG, lam(0x1f3b2c), nT * 2), trunks = new THREE.InstancedMesh(trunkG, lam(0x3b2a1e), nT * 2);
    for (i = 0; i < nT; i++) {
      var x = rnd() * LEN, z = (rnd() < 0.5 ? -1 : 1) * (7 + rnd() * 30), s = 0.7 + rnd() * 0.9;
      for (var k = 0; k < 2; k++) {
        d.position.set(x - LEN + k * LEN, -1.6 + 0.7 * s + 2.2 * s, z); d.scale.setScalar(s); d.updateMatrix(); trees.setMatrixAt(i * 2 + k, d.matrix);
        d.position.y = -1.6 + 0.7 * s; d.updateMatrix(); trunks.setMatrixAt(i * 2 + k, d.matrix);
      }
    }
    d.scale.setScalar(1);
    mov.add(trees); mov.add(trunks);
    // far hills scroll slower (own group)
    var far = new THREE.Group(); g.add(far); V.far = far;
    var hillG = new THREE.ConeGeometry(1, 1, 6);
    for (i = 0; i < 26; i++) {
      var h = new THREE.Mesh(hillG, lam(i % 2 ? 0x2a2f4d : 0x252a45)), hx = -LEN + i * (LEN * 2 / 26);
      h.scale.set(18 + rnd() * 20, 8 + rnd() * 14, 12); h.position.set(hx, -1.6 + h.scale.y / 2, (i % 2 ? -1 : 1) * (70 + rnd() * 25)); far.add(h);
    }
    // station: platform, kiosk, roof, lamp posts (on the shop side, -z)
    var stn = new THREE.Group(); g.add(stn); V.station = stn;
    var plat = inked(new THREE.BoxGeometry(60, 1.25, 4), tx("concrete", 0xa9a59c, [60, 4]), 1.005); plat.position.set(0, -0.95, -4.05); stn.add(plat);
    var edge = new THREE.Mesh(new THREE.BoxGeometry(60, 0.02, 0.4), lam(0xd9b13b)); edge.position.set(0, -0.31, -2.25); stn.add(edge);
    var kiosk = inked(new THREE.BoxGeometry(3, 2.4, 2), real ? tx("plaster", 0xffffff, [3, 2.4]) : lam(0x8a3b2e)); kiosk.position.set(6, 0.9, -4.6); stn.add(kiosk);
    var sign = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.5, 0.06), new THREE.MeshBasicMaterial({ color: 0xe8d9a8 })); sign.position.set(6, 1.5, -3.57); stn.add(sign);
    var canopy = inked(new THREE.BoxGeometry(40, 0.15, 3.4), tx("roof", 0x6b7180, [40, 3.4]), 1.01); canopy.position.set(0, 3.4, -4.4); stn.add(canopy);
    for (i = -3; i <= 3; i++) {
      var post = new THREE.Mesh(new THREE.BoxGeometry(0.15, 3.8, 0.15), lam(0x2a2d33)); post.position.set(i * 6, 1.5, -5.6); stn.add(post);
      var lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.15, 0.3), new THREE.MeshBasicMaterial({ color: 0xffe2a0 })); lamp.position.set(i * 6, 3.3, -4.4); stn.add(lamp);
    }
    stn.visible = false;
    // tunnel: dark tube around the train with scrolling lamps
    var tun = new THREE.Group(); g.add(tun); V.tunnel = tun;
    var tm = real ? tx("concrete", 0x3a3b40, [160, 8]) : new THREE.MeshLambertMaterial({ color: 0x15161b, side: THREE.DoubleSide });
    tm.side = THREE.DoubleSide;
    [[0, 4.3, -3.2, 0.1], [0, 4.3, 3.2, 0.1]].forEach(function (w) { var m = new THREE.Mesh(new THREE.BoxGeometry(160, 8, 0.3), tm); m.position.set(28, 1.6, w[2]); tun.add(m); });
    var top = new THREE.Mesh(new THREE.BoxGeometry(160, 0.3, 6.7), tm); top.position.set(28, 5.6, 0); tun.add(top);
    var tl = new THREE.InstancedMesh(new THREE.BoxGeometry(0.6, 0.12, 0.12), new THREE.MeshBasicMaterial({ color: 0xffb25a }), 40);
    for (i = 0; i < 40; i++) { d.position.set(-52 + i * 8, 3.6, -3.0); d.updateMatrix(); tl.setMatrixAt(i, d.matrix); }
    tun.add(tl); V.tunLamps = tl; tun.visible = false;
    // decoupling lever and coupling walls (static, in train space)
    var trainG = new THREE.Group(); g.add(trainG); V.trainG = trainG;
    var lay = Z.trainMap.build().json.zombie;
    V.levers = lay.couplings.map(function (c) {
      var grp = new THREE.Group();
      var base = inked(new THREE.BoxGeometry(0.2, 0.5, 0.12), lam(0x30343a)); base.position.y = -0.25; grp.add(base);
      var handle = inked(new THREE.BoxGeometry(0.08, 0.55, 0.08), lam(0xc23b2b)); handle.position.y = 0.2; grp.add(handle);
      grp.position.set(c.lever[0], c.lever[1], c.lever[2] - 0.1); grp.userData.handle = handle;
      trainG.add(grp); return grp;
    });
    // textured look: ceiling lamps with real (shadowless) lights, two per car; they go with their car
    V.lamps = [];
    if (Z.tex && Z.trainMap.build().textured) {
      var lampMat = new THREE.MeshBasicMaterial({ color: 0xfff0cf }), few = ctx.settings && ctx.settings.get && ctx.settings.get("quality") === "low";
      lay.cars.forEach(function (c, ci) {
        var n = few ? 1 : Math.max(1, Math.round((c.x1 - c.x0) / 7));
        for (var q = 0; q < n; q++) {
          var x = c.x0 + (c.x1 - c.x0) * (q + 0.5) / n, grp = new THREE.Group();
          var box = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.05, 0.28), lampMat); box.position.set(x, H_IN - 0.03, 0); grp.add(box);
          var pl = new THREE.PointLight(0xffdcae, 3.2, 8, 2); // modest: the toon-shaded gun and hands react to it too pl.position.set(x, H_IN - 0.35, 0); pl.castShadow = false; grp.add(pl);
          grp.userData.car = ci; trainG.add(grp); V.lamps.push(grp);
        }
      });
    }
    V.walls = lay.couplings.map(function (c) {
      var w = inked(new THREE.BoxGeometry(0.12, 2.5, 3.4), lam(0x5a6066), 1.01); w.position.set(c.wallX - 0.06, 1.25, 0); w.visible = false; trainG.add(w); return w;
    });
    // entry warnings: dust under active roof hatches, red frame on open windows
    var dustMat = new THREE.MeshBasicMaterial({ color: 0xc9a46a, transparent: true, opacity: 0.0, depthWrite: false });
    V.hatches = lay.entries.filter(function (e) { return e.kind === "roof"; }).map(function (e) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.9), lam(0x40474f)); m.position.set(e.hatch[0], 2.72, e.hatch[1]);
      var dust = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.6, 6, 1, true), dustMat.clone()); dust.position.set(e.hatch[0], 1.6, e.hatch[1]); dust.rotation.x = Math.PI;
      trainG.add(m); trainG.add(dust); return { e: e, lid: m, dust: dust };
    });
    V.windows = lay.entries.filter(function (e) { return e.kind === "side"; }).map(function (e) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.95, 0.04), new THREE.MeshBasicMaterial({ color: 0xff3020, transparent: true, opacity: 0.0, depthWrite: false }));
      m.position.set(e.window[0], 1.33, e.window[1] * 0.99); trainG.add(m); return { e: e, m: m };
    });
    return g;
  }

  function carNodes(ctx) {
    var root = ctx.scene && ctx.scene.getObjectByName("map:train"), out = [];
    if (!root) return out;
    // a car is one mesh in the flat look and a group of meshes (one per texture) in the textured look
    root.traverse(function (o) { var m = /^CAR_(\d)$/.exec(o.name || ""); if (m && (o.isMesh || o.isGroup)) out[+m[1]] = o; });
    if (Z.tex && Z.trainMap.build().textured) Z.tex.finish(ctx, root);
    // flat look: thin ink per car so a dropped car takes its outline with it
    out.forEach(function (o) {
      if (!o || o.userData.zbInk) return;
      o.userData.zbInk = true; o.userData.home = o.position.clone();
      if (!o.isMesh || Z.trainMap.build().textured) return;
      var THREE = ctx.THREE, e = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 35), new THREE.LineBasicMaterial({ color: 0x07080c }));
      e.matrixAutoUpdate = false; o.add(e); o.userData.zbInk = e;
    });
    return out;
  }

  function resetCars() {
    V.cars.forEach(function (o) { if (!o) return; o.visible = true; o.position.copy(o.userData.home); o.updateMatrix(); });
    V.fall = [];
  }

  function start(ctx) {
    V.ctx = ctx;
    if (!Z.train || !Z.train.isTrain(ctx.sim)) return;
    if (!V.g) V.g = build(ctx);
    if (V.g.parent !== ctx.scene) ctx.scene.add(V.g);
    V.g.visible = true; V.cars = carNodes(ctx); resetCars();
    // textured look: the sky photo replaces the game's gradient sky while this map is shown
    if (Z.tex && Z.trainMap.build().textured && Z.tex.state.sky) {
      if (!V.sky) { V.sky = Z.tex.skyDome(ctx); if (V.sky) V.g.add(V.sky); }
      if (V.sky) { V.sky.rotation.y = Z.tex.sunYaw(ctx); V.gameSky = ctx.scene.getObjectByName("look.sky"); if (V.gameSky) V.gameSky.visible = false; }
    }
    V.lastCut = 0; V.speed = 0; V.dist = 0; V.active = true;
  }
  function stop() {
    if (!V.g) return;
    V.active = false; V.g.visible = false;
    if (V.gameSky) { V.gameSky.visible = true; V.gameSky = null; }
    resetCars();
  }

  var MAXV = 16;
  function update(dt, ctx) {
    if (!V.active) return;
    if (!V.cars.length || !V.cars[1] || !V.cars[1].parent) { V.cars = carNodes(ctx); if (V.cars.length) resetCars(); }
    var zm = ctx.sim.state.zm, t = zm && zm.train;
    if (!t) return;
    V.t += dt;
    // speed: accelerate in waves, brake to a stop at stations (platform arrives with the braking curve)
    var target = t.moving ? MAXV : 0, acc = t.moving ? 3 : 5;
    var was = V.speed;
    V.speed = target > V.speed ? Math.min(target, V.speed + acc * dt) : Math.max(target, V.speed - acc * dt);
    V.dist += V.speed * dt;
    V.mov.position.x = -(V.dist % LEN);
    V.far.position.x = -((V.dist * 0.08) % (LEN / 13));
    var stn = V.station;
    if (!t.moving) {
      if (!stn.visible || was > 0) { stn.visible = true; stn.position.x = 46 + V.speed * V.speed / (2 * acc); }
      stn.position.x = 46 + V.speed * V.speed / (2 * acc);
    } else if (stn.visible) {
      stn.position.x -= V.speed * dt;
      if (stn.position.x < -60) stn.visible = false;
    }
    // tunnel: walls stay, lamps scroll
    V.tunnel.visible = !!t.tunnel;
    if (t.tunnel) V.tunLamps.position.x = -(V.dist % 8);
    // decouple / re-attach
    if (t.cut !== V.lastCut) {
      if (t.cut > V.lastCut) {
        var cp = Z.trainMap.build().json.zombie.couplings[V.lastCut], car = V.cars[cp.drop];
        if (car) V.fall.push({ o: car, v: 0 });
      } else if (t.cut < V.lastCut) {
        var cp2 = Z.trainMap.build().json.zombie.couplings[t.cut], c2 = V.cars[cp2.drop];
        V.fall = V.fall.filter(function (f) { return f.o !== c2; });
        if (c2) { c2.visible = true; c2.position.copy(c2.userData.home); c2.updateMatrix(); }
      }
      V.lastCut = t.cut;
    }
    V.fall.forEach(function (f) {
      f.v += 2.5 * dt; f.o.position.x -= f.v * dt + (V.speed * 0.15) * dt; f.o.updateMatrix();
      if (f.o.position.x - f.o.userData.home.x < -90) f.o.visible = false;
    });
    V.walls.forEach(function (w, k) { w.visible = k === t.cut - 1; });
    (V.lamps || []).forEach(function (g) { g.visible = g.userData.car <= 4 - t.cut; });
    V.levers.forEach(function (lv, k) {
      lv.visible = k === t.cut && t.cut < Z.cfg.train.maxDecouples;
      var p = t.lever && k === t.cut ? t.lever.prog / Z.cfg.train.leverSeconds : 0;
      lv.userData.handle.rotation.z = -p * 1.2;
    });
    // entry warnings
    var active = function (e) { return ctx.sim.state.match.phase === "combat" && Z.train.entryActive(ctx.sim, e) && zm.wave >= (e.fromWave || 1); };
    V.hatches.forEach(function (h) {
      var on = active(h.e);
      h.lid.visible = h.e.car <= 4 - t.cut;
      h.lid.position.y = on ? 2.72 + 0.05 * Math.abs(Math.sin(V.t * 9)) : 2.72;
      h.dust.material.opacity = on ? 0.18 + 0.1 * Math.sin(V.t * 6) : 0;
      h.dust.visible = on;
    });
    V.windows.forEach(function (w) { var on = active(w.e); w.m.visible = on; w.m.material.opacity = on ? 0.25 + 0.2 * Math.abs(Math.sin(V.t * 5)) : 0; });
  }

  Z.trainView = { start: start, stop: stop, update: update, glbBytes: function () { return Z.trainMap.glb(); }, state: V };
  Z.trainView.label = L("列车", "Train");
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
