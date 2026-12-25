/*
 * src/zombie/client/render.js - zombie rendering.
 *
 * Zombies are drawn with a fixed set of InstancedMesh objects (one per body
 * part, plus a black inverted-hull outline per part), so draw calls do not grow
 * with the zombie count. Poses are procedural (Z.models supplies the part
 * geometry and the per-part pose for walk / run / attack / hit / death / crawl-in).
 * Effects (fires, decoys, ammo pickups, entry warning lights) are small pools.
 */
(function (Z) {
  "use strict";
  var R = { ctx: null, group: null, parts: null, cap: 0, prev: new Map(), lastTick: -1, fx: {}, dummy: null, warnUntil: 0 };

  function T3() { return R.ctx.THREE; }

  function makeParts(cap) {
    var THREE = T3(), M = Z.models, defs = M.partDefs(THREE), parts = [];
    defs.forEach(function (d) {
      var mat = new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: false });
      var mesh = new THREE.InstancedMesh(d.geo, mat, cap);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
      mesh.frustumCulled = false; mesh.count = 0; mesh.castShadow = false; mesh.receiveShadow = false;
      var omat = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide });
      var out = new THREE.InstancedMesh(d.outline || d.geo, omat, cap);
      out.frustumCulled = false; out.count = 0;
      R.group.add(mesh); R.group.add(out);
      parts.push({ def: d, mesh: mesh, out: out });
    });
    return parts;
  }

  function ensure(ctx) {
    var THREE = ctx.THREE;
    if (!R.group) {
      R.group = new THREE.Group(); R.group.name = "zombie.render";
      R.dummy = new THREE.Object3D();
      R.m4 = new THREE.Matrix4(); R.m4b = new THREE.Matrix4(); R.col = new THREE.Color();
      R.eu = new THREE.Euler(0, 0, 0, "YXZ"); R.qq = new THREE.Quaternion(); R.v3 = new THREE.Vector3(); R.v3b = new THREE.Vector3();
      R.cap = 256; R.parts = makeParts(R.cap);
      buildFx(THREE);
    }
    if (R.group.parent !== ctx.scene) ctx.scene.add(R.group);
    R.group.visible = true;
  }

  function grow(n) {
    if (n <= R.cap) return;
    var cap = R.cap;
    while (cap < n) cap *= 2;
    R.parts.forEach(function (p) { R.group.remove(p.mesh); R.group.remove(p.out); p.mesh.dispose(); p.out.dispose(); });
    R.cap = cap; R.parts = makeParts(cap);
  }

  // ---- effects -------------------------------------------------------------
  function buildFx(THREE) {
    var fx = R.fx;
    fx.group = new THREE.Group(); R.group.add(fx.group);
    fx.box = new THREE.BoxGeometry(0.34, 0.22, 0.24);
    fx.boxMat = new THREE.MeshLambertMaterial({ color: 0x6fd14a, emissive: 0x1d3d10 });
    fx.pickups = new Map();
    fx.disc = new THREE.CircleGeometry(1, 24); fx.disc.rotateX(-Math.PI / 2);
    fx.fireMat = new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.55, depthWrite: false });
    fx.fireCore = new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: 0.8, depthWrite: false });
    fx.cone = new THREE.ConeGeometry(0.18, 0.7, 5);
    fx.fires = new Map();
    fx.decoyMat = new THREE.MeshBasicMaterial({ color: 0xff2f6d, transparent: true, opacity: 0.5, depthWrite: false });
    fx.ring = new THREE.RingGeometry(0.85, 1, 32); fx.ring.rotateX(-Math.PI / 2);
    fx.decoys = new Map();
    fx.lightGeo = new THREE.SphereGeometry(0.18, 10, 8);
    fx.lightMat = new THREE.MeshBasicMaterial({ color: 0xff2030 });
    fx.lightHalo = new THREE.MeshBasicMaterial({ color: 0xff2030, transparent: true, opacity: 0.25, depthWrite: false });
    fx.lights = [];
    fx.flashes = [];
  }
  function clearFx() {
    var fx = R.fx;
    if (!fx.group) return;
    [fx.pickups, fx.fires, fx.decoys].forEach(function (m) { m.forEach(function (o) { fx.group.remove(o); }); m.clear(); });
    fx.lights.forEach(function (o) { fx.group.remove(o); }); fx.lights = [];
  }
  function addPickup(e) {
    var THREE = T3(), fx = R.fx, m = new THREE.Mesh(fx.box, fx.boxMat);
    m.position.set(e.pos[0], e.pos[1] + 0.2, e.pos[2]);
    fx.group.add(m); fx.pickups.set(e.id, m);
  }
  function removeFrom(map, id) { var o = map.get(id); if (o) { R.fx.group.remove(o); map.delete(id); } }
  function addFire(e) {
    var THREE = T3(), fx = R.fx, g = new THREE.Group();
    var a = new THREE.Mesh(fx.disc, fx.fireMat); a.scale.setScalar(e.radius); a.position.y = 0.05;
    var b = new THREE.Mesh(fx.disc, fx.fireCore); b.scale.setScalar(e.radius * 0.6); b.position.y = 0.07;
    g.add(a); g.add(b);
    // flame tongues (share pooled cone geometry to avoid GPU buffer leaks)
    for (var i = 0; i < 10; i++) {
      var f = new THREE.Mesh(fx.cone, i % 2 ? fx.fireMat : fx.fireCore);
      var ang = i * 2.39, rr = e.radius * (0.2 + 0.7 * ((i * 37) % 10) / 10);
      f.position.set(Math.cos(ang) * rr, 0.35, Math.sin(ang) * rr); f.userData.ph = i;
      g.add(f);
    }
    g.position.set(e.pos[0], e.pos[1], e.pos[2]);
    fx.group.add(g); fx.fires.set(e.id, g);
  }
  function addDecoy(e) {
    var THREE = T3(), fx = R.fx, m = new THREE.Mesh(fx.ring, fx.decoyMat);
    m.position.set(e.pos[0], e.pos[1] + 0.05, e.pos[2]); m.userData.t0 = performance.now();
    fx.group.add(m); fx.decoys.set(e.id, m);
  }
  function warnLights(ids) {
    var THREE = T3(), fx = R.fx, lay = R.ctx.sim._zr.layout;
    fx.lights.forEach(function (o) { fx.group.remove(o); }); fx.lights = [];
    lay.entries.forEach(function (en) {
      if (ids && ids.indexOf(en.id) < 0) return;
      var g = new THREE.Group(), s = new THREE.Mesh(fx.lightGeo, fx.lightMat), h = new THREE.Mesh(fx.lightGeo, fx.lightHalo);
      h.scale.setScalar(4); g.add(s); g.add(h);
      var lp = en.light || [en.pos[0], en.pos[1] + 2.6, en.pos[2]];
      g.position.set(lp[0], lp[1], lp[2]);
      fx.group.add(g); fx.lights.push(g);
    });
    R.warnUntil = performance.now() + 3600;
  }

  function bindEvents(sim) {
    var ev = sim.events;
    ev.on("zombie:pickupSpawn", addPickup);
    ev.on("zombie:pickupRemove", function (e) { removeFrom(R.fx.pickups, e.id); });
    ev.on("zombie:fire", addFire);
    ev.on("zombie:fireEnd", function (e) { removeFrom(R.fx.fires, e.id); });
    ev.on("zombie:decoy", addDecoy);
    ev.on("zombie:decoyEnd", function (e) { removeFrom(R.fx.decoys, e.id); });
    ev.on("zombie:warn", function (e) { warnLights(e.entries); });
    ev.on("zombie:wave", function () { setTimeout(function () { if (performance.now() > R.warnUntil - 100) warnLights([]); }, 400); });
  }

  // ---- per frame -------------------------------------------------------------
  function frame(ctx) {
    var sim = ctx.sim, st = sim.state, en = st.enemies;
    // remember positions of the previous tick for interpolation (reuse pooled Maps to avoid horde GC stutter)
    if (st.tick !== R.lastTick) {
      if (!R.cur) R.cur = new Map();
      if (!R.arrPool) R.arrPool = [];
      var tmp = R.prev; R.prev = R.cur; R.cur = tmp;
      R.cur.forEach(function (v) { R.arrPool.push(v); });
      R.cur.clear();
      for (var i = 0; i < en.length; i++) {
        var z = en[i], slot = R.prev.get(z.id);
        if (!slot) {
          slot = R.arrPool.pop() || [0, 0, 0, 0];
          slot[0] = z.pos[0]; slot[1] = z.pos[1]; slot[2] = z.pos[2]; slot[3] = z.yaw;
          R.prev.set(z.id, slot);
        }
        var curSlot = R.arrPool.pop() || [0, 0, 0, 0];
        curSlot[0] = z.pos[0]; curSlot[1] = z.pos[1]; curSlot[2] = z.pos[2]; curSlot[3] = z.yaw;
        R.cur.set(z.id, curSlot);
      }
      if (R.prev.size > en.length + 64) {
        R.prev.forEach(function (v, id) { if (!R.cur.has(id)) { R.prev.delete(id); R.arrPool.push(v); } });
      }
      R.lastTick = st.tick;
    }
    var a = ctx.net && ctx.net.role === "client" ? 1 : ctx.alpha || 0;
    var corp = Z.fx ? Z.fx.corpses() : [];
    grow(en.length + corp.length);
    var parts = R.parts, n = 0, time = st.time + a * sim.dt, now = performance.now();
    for (var k = 0; k < parts.length; k++) parts[k].n = 0;
    for (i = 0; i < en.length; i++) {
      z = en[i];
      if (z.st === "dead" && Z.fx && Z.fx.skipDead(z)) continue; // Z.fx draws a corpse instead (or the exploder blew up)
      z.fl = Z.fx ? Z.fx.flinchOf(z.id, time) : null;
      var pp = R.prev.get(z.id), cc = R.cur.get(z.id) || pp;
      var x = pp ? pp[0] + (cc[0] - pp[0]) * a : z.pos[0], y = pp ? pp[1] + (cc[1] - pp[1]) * a : z.pos[1], zz = pp ? pp[2] + (cc[2] - pp[2]) * a : z.pos[2];
      var poses = Z.models.pose(z, time, x, y, zz);
      if (!poses) continue;
      for (k = 0; k < parts.length; k++) {
        var P = parts[k], ps = poses[k];
        if (!ps) continue;
        R.dummy.position.set(ps[0], ps[1], ps[2]);
        R.dummy.rotation.set(ps[3], ps[4], ps[5], "YXZ");
        R.dummy.scale.set(ps[6], ps[7], ps[8]);
        R.dummy.updateMatrix();
        P.mesh.setMatrixAt(P.n, R.dummy.matrix);
        R.dummy.scale.set(ps[6] * P.def.ol, ps[7] * P.def.ol, ps[8] * P.def.ol);
        R.dummy.updateMatrix();
        P.out.setMatrixAt(P.n, R.dummy.matrix);
        var c = Z.models.color(z, k, time);
        R.col.setRGB(c[0], c[1], c[2]);
        P.mesh.setColorAt(P.n, R.col);
        P.n++;
      }
      n++;
    }
    // corpses thrown by the killing shot (state lives in Z.fx; parts are posed in the body frame, then moved by the body matrix)
    for (i = 0; i < corp.length; i++) {
      var cb = corp[i], zf = cb.zf, hipY = cb.hip;
      var cs = cb.sink > 0 ? Math.max(0.01, 1 - cb.sink * cb.sink) : 1;
      R.eu.set(cb.pitch, cb.yaw, cb.roll, "YXZ"); R.qq.setFromEuler(R.eu);
      R.m4b.compose(R.v3.set(cb.x, cb.y - (cb.sink > 0 ? cb.sink * 0.35 : 0), cb.z), R.qq, R.v3b.set(cs, cs, cs));
      var cps = Z.models.pose(zf, time, 0, 0, 0);
      for (k = 0; k < parts.length; k++) {
        P = parts[k]; ps = cps[k];
        R.dummy.position.set(ps[0], ps[1] - hipY, ps[2]);
        R.dummy.rotation.set(ps[3], ps[4], ps[5], "YXZ");
        R.dummy.scale.set(ps[6], ps[7], ps[8]);
        R.dummy.updateMatrix();
        R.m4.multiplyMatrices(R.m4b, R.dummy.matrix);
        P.mesh.setMatrixAt(P.n, R.m4);
        var me = R.m4.elements, ol = P.def.ol;
        for (var q = 0; q < 12; q++) if ((q & 3) !== 3) me[q] *= ol;
        P.out.setMatrixAt(P.n, R.m4);
        c = Z.models.color(zf, k, time);
        R.col.setRGB(c[0], c[1], c[2]);
        P.mesh.setColorAt(P.n, R.col);
        P.n++;
      }
    }
    for (k = 0; k < parts.length; k++) {
      P = parts[k];
      P.mesh.count = P.out.count = P.n;
      if (P.n > 0 || P.prevN > 0) {
        P.mesh.instanceMatrix.needsUpdate = true; P.out.instanceMatrix.needsUpdate = true;
        if (P.mesh.instanceColor) P.mesh.instanceColor.needsUpdate = true;
      }
      P.prevN = P.n;
    }
    // effects animation
    var fx = R.fx, rotY = now / 600, bobD = Math.sin(now / 300) * 0.002, fireT = now / 110;
    fx.pickups.forEach(function (m) { m.rotation.y = rotY; m.position.y += bobD; });
    fx.fires.forEach(function (g) { g.children.forEach(function (c, j) { if (j > 1) { c.scale.y = 0.7 + 0.5 * Math.abs(Math.sin(fireT + c.userData.ph)); } }); });
    fx.decoys.forEach(function (m) { var t = ((now - m.userData.t0) / 700) % 1; m.scale.setScalar(1 + t * 6); m.material.opacity = 0.5 * (1 - t); });
    var on = now < R.warnUntil && (now / 220 | 0) % 2 === 0;
    fx.lights.forEach(function (g) { g.visible = on; });
    R.stats = { zombies: n, drawCalls: parts.length * 2 };
  }

  function start(ctx) { R.ctx = ctx; ensure(ctx); clearFx(); R.prev = new Map(); R.cur = null; R.lastTick = -1; bindEvents(ctx.sim); }
  function stop() { if (R.group) { R.group.visible = false; clearFx(); R.parts.forEach(function (p) { p.mesh.count = p.out.count = 0; }); } }

  Z.render = { start: start, stop: stop, frame: frame, state: R };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
