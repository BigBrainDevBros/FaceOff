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
  function glb(vis, mats, look) {
    var byCar = {};
    vis.forEach(function (v) { if (v.mat && mats[v.mat]) (byCar[v.car] = byCar[v.car] || []).push(v); });
    var chunks = [], off = 0, views = [], acc = [], meshes = [], nodes = [];
    function view(arr, target) {
      var bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
      views.push({ buffer: 0, byteOffset: off, byteLength: bytes.length, target: target });
      chunks.push(bytes); off += bytes.length;
      var pad = (4 - (off % 4)) % 4; if (pad) { chunks.push(new Uint8Array(pad)); off += pad; }
      return views.length - 1;
    }
    Object.keys(byCar).sort().forEach(function (car) {
      var list = byCar[car], n = list.length * 24;
      var P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3), I = new Uint16Array(list.length * 36);
      var mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9], vi = 0, ii = 0;
      list.forEach(function (v) {
        var b = v.b, col = mats[v.mat].map(lin);
        FACES.forEach(function (f) {
          var base = vi;
          f[1].forEach(function (k) {
            for (var a = 0; a < 3; a++) {
              var val = k[a] ? b[a + 3] : b[a];
              P[vi * 3 + a] = val; N[vi * 3 + a] = f[0][a]; C[vi * 3 + a] = col[a];
              if (val < mn[a]) mn[a] = val; if (val > mx[a]) mx[a] = val;
            }
            vi++;
          });
          I[ii++] = base; I[ii++] = base + 1; I[ii++] = base + 2; I[ii++] = base; I[ii++] = base + 2; I[ii++] = base + 3;
        });
      });
      var a0 = acc.length;
      acc.push({ bufferView: view(I, 34963), componentType: 5123, count: I.length, type: "SCALAR" });
      acc.push({ bufferView: view(P, 34962), componentType: 5126, count: n, type: "VEC3", min: mn, max: mx });
      acc.push({ bufferView: view(N, 34962), componentType: 5126, count: n, type: "VEC3" });
      acc.push({ bufferView: view(C, 34962), componentType: 5126, count: n, type: "VEC3" });
      meshes.push({ name: "CAR_" + car, primitives: [{ attributes: { POSITION: a0 + 1, NORMAL: a0 + 2, COLOR_0: a0 + 3 }, indices: a0, mode: 4, material: 0 }] });
      nodes.push({ name: "CAR_" + car, mesh: meshes.length - 1, extras: { noInk: true, car: +car } });
    });
    var json = {
      asset: { version: "2.0", generator: "faceoff trainview" },
      scene: 0, scenes: [{ nodes: nodes.map(function (n, i) { return i; }), extras: { faceoff: { id: "train", look: look } } }],
      nodes: nodes, meshes: meshes, accessors: acc, bufferViews: views, buffers: [{ byteLength: off }],
      materials: [{ name: "M_env", pbrMetallicRoughness: { baseColorFactor: [1, 1, 1, 1], metallicFactor: 0, roughnessFactor: 1 } }]
    };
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

  // put a generated map (map.json + GLB) into the single-file asset memory and the map table (zombie mode only)
  function registerGenerated(ctx, b) {
    var g = ctx.game, id = b.json.id, mem = window.__FO_SINGLE && window.__FO_SINGLE.mem;
    if (!mem) return; // dev build without the asset memory: zombie mode falls back to the range
    if (!mem["assets/maps/" + id + "/map.json"]) {
      mem["assets/maps/" + id + "/map.json"] = new Blob([JSON.stringify(b.json)], { type: "application/json" });
      mem["assets/maps/" + id + "/" + b.json.glb] = new Blob([glb(b.vis, b.mats, b.json.look)], { type: "model/gltf-binary" });
    }
    if (g && g.maps && !g.maps.some(function (m) { return m.id === id; }))
      g.maps.push({ id: id, name: b.json.name, en: b.json.en, desc: b.json.desc, theme: b.json.meta.theme, thumb: null, modes: ["zombie"] });
  }
  Z.mapGen = { glb: glb, register: registerGenerated };
  Z.trainMap.register = async function (ctx) { registerGenerated(ctx, Z.trainMap.build()); };

  // ---- scenery -------------------------------------------------------------------
  var LEN = 240; // scenery loop length (m)
  function build(ctx) {
    var THREE = ctx.THREE, g = new THREE.Group(); g.name = "zombie.trainview";
    var lam = function (c) { return new THREE.MeshLambertMaterial({ color: c }); };
    var ink = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide });
    function inked(geo, mat, s) { var m = new THREE.Mesh(geo, mat); var o = new THREE.Mesh(geo, ink); o.scale.setScalar(s || 1.04); m.add(o); return m; }
    // moving layer: everything that scrolls with the ground
    var mov = new THREE.Group(); g.add(mov); V.mov = mov;
    var rs = { s: 7 }, rnd = function () { return Z.lib.rnd(rs); };
    var ground = new THREE.Mesh(new THREE.PlaneGeometry(LEN * 2, 120), lam(0x2b3a2e)); ground.rotation.x = -Math.PI / 2; ground.position.y = -1.62; g.add(ground);
    var bed = new THREE.Mesh(new THREE.BoxGeometry(LEN * 2, 0.12, 4.2), lam(0x4b4642)); bed.position.y = -1.56; g.add(bed);
    // sleepers and poles, instanced, repeated twice so the loop is seamless
    var slG = new THREE.BoxGeometry(0.25, 0.08, 3.2), nSl = Math.round(LEN / 1.2) * 2;
    var sl = new THREE.InstancedMesh(slG, lam(0x3a2d22), nSl), d = new THREE.Object3D();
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
    var plat = inked(new THREE.BoxGeometry(60, 1.25, 4), lam(0x8d8a83), 1.005); plat.position.set(0, -0.95, -4.05); stn.add(plat);
    var edge = new THREE.Mesh(new THREE.BoxGeometry(60, 0.02, 0.4), lam(0xd9b13b)); edge.position.set(0, -0.31, -2.25); stn.add(edge);
    var kiosk = inked(new THREE.BoxGeometry(3, 2.4, 2), lam(0x8a3b2e)); kiosk.position.set(6, 0.9, -4.6); stn.add(kiosk);
    var sign = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.5, 0.06), new THREE.MeshBasicMaterial({ color: 0xe8d9a8 })); sign.position.set(6, 1.5, -3.57); stn.add(sign);
    var canopy = inked(new THREE.BoxGeometry(40, 0.15, 3.4), lam(0x3c4250), 1.01); canopy.position.set(0, 3.4, -4.4); stn.add(canopy);
    for (i = -3; i <= 3; i++) {
      var post = new THREE.Mesh(new THREE.BoxGeometry(0.15, 3.8, 0.15), lam(0x2a2d33)); post.position.set(i * 6, 1.5, -5.6); stn.add(post);
      var lamp = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.15, 0.3), new THREE.MeshBasicMaterial({ color: 0xffe2a0 })); lamp.position.set(i * 6, 3.3, -4.4); stn.add(lamp);
    }
    stn.visible = false;
    // tunnel: dark tube around the train with scrolling lamps
    var tun = new THREE.Group(); g.add(tun); V.tunnel = tun;
    var tm = new THREE.MeshLambertMaterial({ color: 0x15161b, side: THREE.DoubleSide });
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
    root.traverse(function (o) { var m = /^CAR_(\d)$/.exec(o.name || ""); if (m && o.isMesh) out[+m[1]] = o; });
    // thin ink per car so a dropped car takes its outline with it
    out.forEach(function (o) {
      if (!o || o.userData.zbInk) return;
      var THREE = ctx.THREE, e = new THREE.LineSegments(new THREE.EdgesGeometry(o.geometry, 35), new THREE.LineBasicMaterial({ color: 0x07080c }));
      e.matrixAutoUpdate = false; o.add(e); o.userData.zbInk = e; o.userData.home = o.position.clone();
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
    V.lastCut = 0; V.speed = 0; V.dist = 0; V.active = true;
  }
  function stop() {
    if (!V.g) return;
    V.active = false; V.g.visible = false;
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
