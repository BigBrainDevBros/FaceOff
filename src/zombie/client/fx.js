/*
 * src/zombie/client/fx.js - kill / hit feedback for zombie mode (presentation only).
 *
 * Reads the sim events (zombie:damage / zombie:death / zombie:explode / zombie:multikill /
 * eco:reward / weapon:fire) and turns them into
 *   - flat-coloured shard bursts (blood, head chunks, armour sparks), one InstancedMesh
 *     (+ one black outline InstancedMesh) with a hard cap, plus floor splats (one InstancedMesh)
 *   - directional hit flinch (Z.models.pose reads z.fl, set by Z.render from flinchOf())
 *   - physical corpses (thrown along the bullet, tumbling, landing on the zombie's floor height,
 *     lying ~6 s, sinking). They are drawn by Z.render with the zombie part meshes, so draw calls
 *     do not grow with the number of corpses
 *   - head pops, exploder explosions (flash / rings / shards) with the base game's camera shake
 *   - floating money text, kill streak, multi-kill callouts, crosshair kill variants
 *   - a pooled warm point light for sustained fire
 * Every pool has a hard cap; the caps are halved when the average frame time is above ~28 ms.
 * Event fields that the sim may not emit yet (dir, hitPos, force, killed ...) have fallbacks.
 * stop() removes everything (meshes, light, DOM); nothing here runs outside a zombie run.
 */
(function (Z) {
  "use strict";
  var L = Z.lib.L, T = Z.lib.T;
  var MAXP = 640, MAXSPLAT = 96, MAXCORPSE = 60, MAXFLOAT = 12, MERGE_OVER = 6, STREAK_MS = 3000, SLOTS = 4;
  var F = {
    ctx: null, THREE: null, active: false, gen: 0, q: 1, forceQ: null, avg: 0.016, t: 0,
    group: null, np: 0, ns: 0, splatHead: 0, corpses: [], seen: null, flinch: new Map(), floats: [], merged: null,
    streak: { n: 0, last: 0 }, heat: 0, pulse: 0, light: null, slots: [], dom: null, style: null, stats: {}
  };
  // stride-24 particle store: pos3 vel3 rot3 spin3 scale3 life max rgb floor grav drag mode
  var S = 24, P = new Float32Array(MAXP * S);
  var SPL = { x: new Float32Array(MAXSPLAT), y: new Float32Array(MAXSPLAT), z: new Float32Array(MAXSPLAT), r: new Float32Array(MAXSPLAT), a: new Float32Array(MAXSPLAT),
    life: new Float32Array(MAXSPLAT), max: new Float32Array(MAXSPLAT), c: new Float32Array(MAXSPLAT * 3) };

  var BLOOD = [0.3, 0.012, 0.03], BLOOD2 = [0.5, 0.02, 0.04], HEADC = [0.78, 0.03, 0.05], BONE = [0.8, 0.72, 0.5], GUNK = [0.3, 0.5, 0.08], DARKG = [0.1, 0.2, 0.04];
  var SPARK = [1, 0.8, 0.2], CHIP = [0.4, 0.43, 0.5], FIRE1 = [1, 0.4, 0.04], FIRE2 = [1, 0.8, 0.15], SMOKE = [0.04, 0.04, 0.045], SCORCH = [0.02, 0.015, 0.015];
  // fallback knockback (metres) when the sim does not send `force`
  var FORCE = { usp: 1.4, deagle: 3.2, elite: 1.6, p90: 1.0, ak47: 2.4, negev: 1.5, awp: 8, knife: 0.4, he: 6, molotov: 0, exploder: 5 };

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function localId() { var c = F.ctx; return c && c.localId >= 0 ? c.localId : 0; }
  function sim() { return F.ctx && F.ctx.sim; }
  function enemyById(id) {
    var en = sim() && sim().state.enemies, i;
    if (en) for (i = 0; i < en.length; i++) if (en[i].id === id) return en[i];
    return null;
  }
  function localPos() {
    var c = F.ctx, p = c && c.sim && c.sim.state.players[localId()];
    return p && p.pos ? p.pos : null;
  }
  function Q() { return F.forceQ != null ? F.forceQ : F.q; }
  function cnt(n) { return Math.max(1, Math.round(n * Q())); }
  function camDist(x, y, z) {
    var c = F.ctx && F.ctx.camera; if (!c) return 0;
    var p = c.position; return Math.sqrt((p.x - x) * (p.x - x) + (p.y - y) * (p.y - y) + (p.z - z) * (p.z - z));
  }

  // ---------------------------------------------------------------- setup
  var CSS = [
    ".zb-fxl{position:absolute;inset:0;overflow:hidden;pointer-events:none}",
    ".zb-fl{position:absolute;left:0;top:0;white-space:nowrap;font-weight:900;font-size:19px;color:#b8f27c;-webkit-text-stroke:3px #000;paint-order:stroke fill;text-shadow:2px 3px 0 #000;will-change:transform,opacity;display:none}",
    ".zb-fl.hs{font-size:30px;color:#ffd166}.zb-fl.big{font-size:34px;color:#ff9f1c}.zb-fl.mg{font-size:34px;color:#e9ff9a}"
  ].join("\n");

  function build(THREE) {
    F.group = new THREE.Group(); F.group.name = "zombie.fx";
    // shards
    var tg = new THREE.TetrahedronGeometry(1, 0);
    F.shard = new THREE.InstancedMesh(tg, new THREE.MeshBasicMaterial({ color: 0xffffff }), MAXP);
    F.shard.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAXP * 3), 3);
    F.shardOut = new THREE.InstancedMesh(tg, new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide }), MAXP);
    [F.shard, F.shardOut].forEach(function (m) { m.frustumCulled = false; m.count = 0; m.renderOrder = 5; F.group.add(m); });
    // floor splats
    var cg = new THREE.CircleGeometry(1, 7); cg.rotateX(-Math.PI / 2);
    var sm = new THREE.MeshBasicMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    F.splat = new THREE.InstancedMesh(cg, sm, MAXSPLAT);
    F.splat.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAXSPLAT * 3), 3);
    F.splat.frustumCulled = false; F.splat.count = MAXSPLAT; F.splat.renderOrder = 2; F.group.add(F.splat);
    // explosion slots
    var ig = new THREE.IcosahedronGeometry(1, 1), rg = new THREE.RingGeometry(0.78, 1, 28), rgo = new THREE.RingGeometry(0.7, 1.09, 28);
    F.slots = [];
    for (var i = 0; i < SLOTS; i++) {
      var s = { on: false, t0: 0, dur: 1, x: 0, y: 0, z: 0, rad: 3, style: 0 };
      function bm(c, side) { return new THREE.MeshBasicMaterial({ color: c, transparent: true, depthWrite: false, side: side || THREE.FrontSide }); }
      s.flash = new THREE.Mesh(ig, bm(0xfff2b0)); s.flashO = new THREE.Mesh(ig, bm(0x000000, THREE.BackSide));
      s.ring = new THREE.Mesh(rg, bm(0xff8a1f)); s.ringO = new THREE.Mesh(rgo, bm(0x000000));
      [s.flashO, s.flash, s.ringO, s.ring].forEach(function (m) { m.visible = false; m.frustumCulled = false; m.renderOrder = 6; F.group.add(m); });
      F.slots.push(s);
    }
    F.dummy = new THREE.Object3D(); F.dummy.rotation.order = "YXZ";
    F.m4 = new THREE.Matrix4(); F.m4b = new THREE.Matrix4(); F.qq = new THREE.Quaternion(); F.eu = new THREE.Euler(0, 0, 0, "YXZ"); F.v3 = new THREE.Vector3(); F.v3b = new THREE.Vector3();
    F.col = new THREE.Color();
    F.light = new THREE.PointLight(0xffb45e, 0, 11, 2);
    F.group.add(F.light);
  }

  function dom() {
    if (F.dom) return;
    var root = Z.ui && Z.ui.state && Z.ui.state.root; if (!root) return;
    F.style = document.createElement("style"); F.style.textContent = CSS; document.head.appendChild(F.style);
    F.dom = document.createElement("div"); F.dom.className = "zb-fxl"; root.insertBefore(F.dom, root.firstChild);
    for (var i = 0; i <= MAXFLOAT; i++) {
      var e = document.createElement("i"); e.className = "zb-fl"; e.style.fontStyle = "normal"; F.dom.appendChild(e);
      F.floats.push({ el: e, on: false, x: 0, y: 0, z: 0, t0: 0, life: 1, off: 0, merged: false });
    }
  }

  // ---------------------------------------------------------------- particles
  function shard(px, py, pz, vx, vy, vz, size, col, life, mode, floor, grav) {
    var i;
    if (F.np >= MAXP) i = (Math.random() * F.np) | 0; else i = F.np++;
    var o = i * S, st = mode === 1 ? 0.045 : 1;
    P[o] = px; P[o + 1] = py; P[o + 2] = pz; P[o + 3] = vx; P[o + 4] = vy; P[o + 5] = vz;
    P[o + 6] = rnd(0, 6.28); P[o + 7] = rnd(0, 6.28); P[o + 8] = rnd(0, 6.28);
    P[o + 9] = rnd(-14, 14); P[o + 10] = rnd(-14, 14); P[o + 11] = rnd(-14, 14);
    if (mode === 1) { P[o + 12] = size * 0.12; P[o + 13] = size * 0.12; P[o + 14] = size * 1.7; P[o + 9] = P[o + 10] = P[o + 11] = 0; }
    else { P[o + 12] = size * rnd(0.7, 1.3); P[o + 13] = size * rnd(0.5, 1.1); P[o + 14] = size * rnd(0.7, 1.3); }
    void st;
    P[o + 15] = life; P[o + 16] = life; P[o + 17] = col[0]; P[o + 18] = col[1]; P[o + 19] = col[2];
    P[o + 20] = floor; P[o + 21] = grav == null ? 16 : grav; P[o + 22] = mode === 1 ? 1.5 : 0.35; P[o + 23] = mode;
  }
  function addSplat(x, y, z, r, col, life) {
    var i = F.splatHead; F.splatHead = (i + 1) % MAXSPLAT;
    SPL.x[i] = x; SPL.y[i] = y + 0.012 + (i % 7) * 0.0012; SPL.z[i] = z; SPL.r[i] = r; SPL.a[i] = rnd(0, 6.28);
    SPL.life[i] = SPL.max[i] = life; SPL.c[i * 3] = col[0]; SPL.c[i * 3 + 1] = col[1]; SPL.c[i * 3 + 2] = col[2];
    F.splatDirty = true;
  }
  function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

  function updateParticles(dt) {
    var THREE = F.THREE, d = F.dummy, i, o, k, last, sm = F.shard.instanceMatrix.array, om = F.shardOut.instanceMatrix.array;
    var ca = F.shard.instanceColor.array;
    for (i = F.np - 1; i >= 0; i--) {
      o = i * S;
      P[o + 15] -= dt;
      if (P[o + 15] <= 0) { last = (--F.np) * S; if (last !== o) for (k = 0; k < S; k++) P[o + k] = P[last + k]; continue; }
      var mode = P[o + 23], vy = P[o + 4] - P[o + 21] * dt, dr = Math.max(0, 1 - P[o + 22] * dt);
      P[o + 3] *= dr; P[o + 5] *= dr; P[o + 4] = vy;
      P[o] += P[o + 3] * dt; P[o + 1] += vy * dt; P[o + 2] += P[o + 5] * dt;
      var half = Math.max(P[o + 12], P[o + 13]) * 0.45;
      if (P[o + 1] < P[o + 20] + half) {
        if (mode === 1) { P[o + 15] = 0; continue; }
        P[o + 1] = P[o + 20] + half;
        if (mode === 2 && P[o + 4] < -2.5 && P[o + 12] > 0.05) { addSplat(P[o], P[o + 20], P[o + 2], P[o + 12] * rnd(1.4, 2.6), [P[o + 17] * 0.8, P[o + 18] * 0.8, P[o + 19] * 0.8], rnd(6, 10)); P[o + 23] = 0; }
        if (P[o + 4] < -1.6) { P[o + 4] = -P[o + 4] * 0.28; P[o + 3] *= 0.55; P[o + 5] *= 0.55; P[o + 9] *= 0.5; P[o + 10] *= 0.5; P[o + 11] *= 0.5; }
        else { P[o + 4] = 0; P[o + 3] *= 0.8; P[o + 5] *= 0.8; P[o + 9] *= 0.6; P[o + 10] *= 0.6; P[o + 11] *= 0.6; P[o + 21] = 0; }
      }
      P[o + 6] += P[o + 9] * dt; P[o + 7] += P[o + 10] * dt; P[o + 8] += P[o + 11] * dt;
      var sc = clamp(P[o + 15] / (mode === 1 ? P[o + 16] * 0.5 : 0.45), 0, 1);
      d.position.set(P[o], P[o + 1], P[o + 2]);
      if (mode === 1) { // sparks point along their velocity
        var sp = Math.sqrt(P[o + 3] * P[o + 3] + vy * vy + P[o + 5] * P[o + 5]) || 1;
        d.rotation.set(-Math.asin(clamp(vy / sp, -1, 1)), Math.atan2(P[o + 3], P[o + 5]), 0);
      } else d.rotation.set(P[o + 6], P[o + 7], P[o + 8]);
      d.scale.set(P[o + 12] * sc, P[o + 13] * sc, P[o + 14] * sc);
      d.updateMatrix(); var e = d.matrix.elements, b = i * 16;
      for (k = 0; k < 16; k++) { sm[b + k] = e[k]; om[b + k] = e[k]; }
      if (mode === 1) { om[b] = om[b + 1] = om[b + 2] = om[b + 4] = om[b + 5] = om[b + 6] = om[b + 8] = om[b + 9] = om[b + 10] = 0; }
      else { for (k = 0; k < 3; k++) { om[b + k] *= 1.32; om[b + 4 + k] *= 1.32; om[b + 8 + k] *= 1.32; } }
      ca[i * 3] = P[o + 17]; ca[i * 3 + 1] = P[o + 18]; ca[i * 3 + 2] = P[o + 19];
    }
    F.shard.count = F.shardOut.count = F.np;
    if (F.np > 0 || F.prevNp > 0) {
      F.shard.instanceMatrix.needsUpdate = F.shardOut.instanceMatrix.needsUpdate = true;
      F.shard.instanceColor.needsUpdate = true;
    }
    F.prevNp = F.np;
    void THREE;
  }
  function updateSplats(dt) {
    if (!F.splatDirty) return;
    var d = F.dummy, i, m = F.splat.instanceMatrix.array, ca = F.splat.instanceColor.array, k, alive = 0;
    d.rotation.set(0, 0, 0);
    for (i = 0; i < MAXSPLAT; i++) {
      var s = 0;
      if (SPL.life[i] > 0) {
        SPL.life[i] -= dt;
        if (SPL.life[i] > 0) {
          alive++;
          s = SPL.r[i] * Math.min(1, (SPL.max[i] - SPL.life[i]) / 0.12 + 0.2) * clamp(SPL.life[i] / 1.5, 0, 1);
        }
      }
      d.position.set(SPL.x[i], SPL.y[i], SPL.z[i]); d.rotation.y = SPL.a[i]; d.scale.set(s + 1e-5, 1, s * 0.8 + 1e-5); d.updateMatrix();
      var e = d.matrix.elements; for (k = 0; k < 16; k++) m[i * 16 + k] = e[k];
      ca[i * 3] = SPL.c[i * 3]; ca[i * 3 + 1] = SPL.c[i * 3 + 1]; ca[i * 3 + 2] = SPL.c[i * 3 + 2];
    }
    F.splat.instanceMatrix.needsUpdate = true; F.splat.instanceColor.needsUpdate = true;
    if (alive === 0) F.splatDirty = false;
  }

  // ---------------------------------------------------------------- bursts
  // spray of shards at `p` along unit `dir`
  function bloodBurst(p, dir, o) {
    var head = o.head, force = o.force || 0, ds = o.ds || 1, floor = o.floor, n, i;
    n = cnt(head ? 13 + force : 8 + force * 0.9); n = Math.min(n, head ? 26 : 16);
    for (i = 0; i < n; i++) {
      var sp = rnd(2.5, 6.5) + force * 0.35, w = 2.4;
      var col = head ? (i % 5 === 0 ? BONE : i % 3 === 0 ? BLOOD2 : HEADC) : (i % 6 === 0 ? GUNK : i % 2 ? BLOOD : BLOOD2);
      shard(p[0], p[1], p[2], dir[0] * sp + rnd(-w, w), dir[1] * sp + rnd(0.5, 3.2), dir[2] * sp + rnd(-w, w),
        (head ? rnd(0.11, 0.22) : rnd(0.08, 0.15)) * ds, col, rnd(1.4, 2.6), 2, floor, 15);
    }
  }
  function sparkBurst(p, dir, o) {
    var ds = o.ds || 1, n = cnt(9), i;
    for (i = 0; i < n; i++) {
      var sp = rnd(3, 8);
      shard(p[0], p[1], p[2], -dir[0] * sp * 0.6 + rnd(-4, 4), rnd(0.5, 4.5), -dir[2] * sp * 0.6 + rnd(-4, 4), 0.1 * ds, i % 3 ? SPARK : [1, 1, 0.85], rnd(0.22, 0.45), 1, o.floor, 14);
    }
    for (i = 0; i < cnt(3); i++) shard(p[0], p[1], p[2], rnd(-2.5, 2.5), rnd(1, 4), rnd(-2.5, 2.5), rnd(0.05, 0.08) * ds, CHIP, rnd(0.8, 1.5), 0, o.floor, 15);
  }

  // flat explosion: flash blob + ground ring (style 0) or camera-facing pop ring (style 1)
  function boom(x, y, z, rad, style, floor) {
    var s = null, i;
    for (i = 0; i < SLOTS; i++) if (!F.slots[i].on) { s = F.slots[i]; break; }
    if (!s) s = F.slots[0];
    s.on = true; s.t0 = F.t; s.dur = style ? 0.26 : 0.62; s.x = x; s.y = y; s.z = z; s.rad = rad; s.style = style; s.floor = floor;
    var cam = F.ctx.camera;
    [s.flash, s.flashO, s.ring, s.ringO].forEach(function (m) { m.visible = true; });
    s.flash.material.color.setHex(style ? 0xffe9a0 : 0xfff2b0); s.ring.material.color.setHex(style ? 0xff3b2f : 0xff8a1f);
    if (style) { s.ring.quaternion.copy(cam.quaternion); s.ringO.quaternion.copy(cam.quaternion); }
    else { s.ring.rotation.set(-Math.PI / 2, 0, 0); s.ringO.rotation.set(-Math.PI / 2, 0, 0); }
  }
  function updateBooms() {
    for (var i = 0; i < SLOTS; i++) {
      var s = F.slots[i]; if (!s.on) continue;
      var u = (F.t - s.t0) / s.dur;
      if (u >= 1) { s.on = false; s.flash.visible = s.flashO.visible = s.ring.visible = s.ringO.visible = false; continue; }
      var e = 1 - (1 - u) * (1 - u), fu = Math.min(1, u / 0.45), fr = s.rad * (0.35 + 0.65 * (1 - (1 - fu) * (1 - fu)));
      var fl = u < 0.5 ? 1 - u / 0.5 : 0;
      s.flash.position.set(s.x, s.y, s.z); s.flashO.position.copy(s.flash.position);
      s.flash.scale.setScalar(Math.max(0.001, fr * 0.55 * (s.style ? 0.5 : 1) * (fl > 0 ? 1 : 0.001))); s.flashO.scale.setScalar(s.flash.scale.x * 1.14);
      s.flash.material.opacity = s.flashO.material.opacity = fl;
      var rr = s.rad * (0.25 + 0.75 * e) * (s.style ? 0.5 : 1);
      var ry = s.style ? s.y : s.floor + 0.07;
      s.ring.position.set(s.x, ry, s.z); s.ringO.position.set(s.x, ry - (s.style ? 0 : 0.01), s.z);
      s.ring.scale.setScalar(Math.max(0.001, rr)); s.ringO.scale.setScalar(Math.max(0.001, rr));
      s.ring.material.opacity = s.ringO.material.opacity = Math.pow(1 - u, 1.2);
    }
  }

  // ---------------------------------------------------------------- flinch
  // Z.render calls this each frame per zombie; returns the shared record Z.models.pose reads (z.fl) or null
  function flinchOf(id, time) {
    var r = F.flinch.get(id); if (!r) return null;
    var age = F.freezeAge != null ? F.freezeAge : time - r.t0; // freezeAge: debug knob for screenshots
    if (age > 0.36) { F.flinch.delete(id); return null; }
    var x = Math.max(0, age) / 0.34;
    r.k = x < 0.14 ? x / 0.14 : Math.pow(1 - (x - 0.14) / 0.86, 2);
    r.flash = age < 0.07;
    return r;
  }
  function setFlinch(e, dir, force, time) {
    var amp = clamp((0.34 + force * 0.12) * (e.headshot ? 1.35 : 1) * (e.type === "boss" ? 0.45 : e.type === "armored" ? 0.8 : 1), 0.3, 1.5);
    var old = F.flinch.get(e.id), r = old || {};
    if (old && old.k > 0.2) amp = Math.max(amp * 0.9, old.amp * old.k * 0.9);
    r.t0 = time; r.dx = dir[0]; r.dz = dir[2]; r.amp = amp; r.hs = !!e.headshot; r.k = 0; r.flash = true;
    var h = Math.hypot(r.dx, r.dz); if (h > 1e-3) { r.dx /= h; r.dz /= h; }
    F.flinch.set(e.id, r);
  }

  // ---------------------------------------------------------------- event data with fallbacks
  function fallbackDir(e, z) {
    var lp = localPos(), p = (z && z.pos) || e.pos, dx = 0, dz = -1;
    if (lp && p) { dx = p[0] - lp[0]; dz = p[2] - lp[2]; }
    var h = Math.hypot(dx, dz) || 1;
    return [dx / h, 0.08, dz / h];
  }
  function unit(a) { var l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
  function evDir(e, z) { return e.dir && e.dir.length === 3 && (e.dir[0] || e.dir[2]) ? unit(e.dir) : fallbackDir(e, z); }
  function evForce(e) {
    if (typeof e.force === "number") return e.force;
    var f = FORCE[e.weapon]; if (f == null) f = 1.5;
    if (e.blast) f = Math.max(f, 5);
    return f;
  }
  function evHit(e, z, dir) {
    if (e.hitPos && e.hitPos.length === 3) return e.hitPos;
    var c = Z.zombies.tcfg(e.type || (z && z.type) || "normal"), p = e.pos || (z && z.pos) || [0, 0, 0];
    var hy = e.part === "head" || e.headshot ? c.height - c.headR : e.part === "legs" ? c.height * 0.25 : c.height * 0.62;
    return [p[0] - dir[0] * c.radius * 0.6, p[1] + hy, p[2] - dir[2] * c.radius * 0.6];
  }
  function floorOf(e, z) { return z ? z.pos[1] : (e.pos ? e.pos[1] : 0); }

  // ---------------------------------------------------------------- events
  function onDamage(e) {
    var z = enemyById(e.id), me = e.by === localId(), dir = evDir(e, z), force = evForce(e), hp = evHit(e, z, dir);
    var killed = e.killed != null ? !!e.killed : (e.hp != null && e.hp <= 0);
    if (e.weapon === "molotov") return;
    var armor = e.type === "armored" && e.part !== "head", head = !!e.headshot, fl = floorOf(e, z);
    var d = camDist(hp[0], hp[1], hp[2]), ds = 1 + Math.min(d, 40) * 0.03;
    if (!killed) setFlinch(e, dir, force, sim().state.time);
    if (armor) sparkBurst(hp, dir, { ds: ds, floor: fl });
    else bloodBurst(hp, dir, { head: head, force: force, ds: ds, floor: fl });
    if (head && !killed) boom(hp[0], hp[1], hp[2], 0.55 * ds, 1, fl);
    if (Z.audio && !(killed && head)) Z.audio.hit(armor ? "armor" : head ? "head" : "body", e.pos || hp, me ? 1 : 0.5, force);
    F.stats.hits = (F.stats.hits | 0) + 1;
  }

  var CN = ["", "", "双", "三", "四", "五", "六", "七", "八", "九"];
  function onMultikill(e) {
    if (e.by !== localId()) return;
    var n = e.count | 0, title, sub;
    if (e.kind === "blast") { title = "x" + n; sub = T(L("爆炸连杀", "BLAST KILL")); }
    else {
      var nm = ["", "", "DOUBLE", "TRIPLE", "QUAD", "PENTA"][n] || "RAMPAGE";
      title = T(L("一枪" + (CN[n] || n) + "杀", nm + " KILL")); sub = T(L("穿透 x" + n + " · " + nm, "PIERCING x" + n));
    }
    if (Z.ui) Z.ui.callout(title, sub, e.kind === "blast");
    if (Z.audio) Z.audio.multikill(n, e.kind === "blast");
  }

  function onDeath(e) {
    var z = enemyById(e.id), me = e.by === localId(), dir = evDir(e, z), force = evForce(e), hp = evHit(e, z, dir);
    var fl = floorOf(e, z), head = !!e.headshot, p = e.pos || (z && z.pos) || [0, 0, 0];
    var c = Z.zombies.tcfg(e.type), d = camDist(p[0], p[1] + 1, p[2]), ds = 1 + Math.min(d, 40) * 0.03;
    var ex = e.type === "exploder";
    if (F.seen) F.seen[e.id] = true;
    // head position at the moment of death
    var hx = hp[0], hy = hp[1], hz = hp[2];
    if (head && z) { var v = Z.zombies.volumes(z); hx = v.hx; hy = v.hy; hz = v.hz; }
    if (e.weapon !== "molotov") {
      bloodBurst([p[0], p[1] + c.height * 0.55, p[2]], dir, { head: false, force: force + 2, ds: ds, floor: fl });
      if (head) {
        var n = cnt(16), i;
        for (i = 0; i < n; i++) shard(hx, hy, hz, dir[0] * rnd(2, 8) + rnd(-3.5, 3.5), rnd(1.5, 7), dir[2] * rnd(2, 8) + rnd(-3.5, 3.5), rnd(0.12, 0.26) * ds, i % 4 === 0 ? BONE : i % 3 === 0 ? GUNK : i % 2 ? HEADC : BLOOD2, rnd(1.6, 3), 2, fl, 14);
        boom(hx, hy, hz, 0.9 * ds, 1, fl);
        if (Z.audio) Z.audio.headPop([hx, hy, hz], me ? 1 : 0.7);
      }
    }
    if (ex) {
      var m = cnt(18), k;
      for (k = 0; k < m; k++) shard(p[0], p[1] + 0.9, p[2], rnd(-5, 5), rnd(2, 8), rnd(-5, 5), rnd(0.08, 0.2), k % 3 === 0 ? FIRE2 : k % 2 ? GUNK : DARKG, rnd(1.2, 2.4), 2, fl, 15);
    } else if (z || e.pos) spawnCorpse(e, z, dir, force, head, fl, p);
    if (me) {
      var s = F.streak, now = performance.now();
      s.n = now - s.last < STREAK_MS && s.n > 0 ? s.n + 1 : 1; s.last = now;
      if (Z.audio) Z.audio.kill(s.n - 1, head, force);
      if (Z.ui && e.weapon !== "molotov") Z.ui.hitmarker(head ? "hskill" : "kill");
      if (Z.ui) Z.ui.streak(s.n, 1);
    }
  }

  function onExplode(e) {
    var p = e.pos, rad = e.radius || 4, z = enemyById(e.id), fl = z ? z.pos[1] : p[1], k, n = cnt(26);
    var cy = p[1] + 0.9;
    boom(p[0], cy, p[2], rad * 0.9, 0, fl);
    for (k = 0; k < n; k++) {
      var a = rnd(0, 6.28), sp = rnd(3, 11);
      shard(p[0], cy, p[2], Math.cos(a) * sp, rnd(2, 10), Math.sin(a) * sp, rnd(0.1, 0.26), k % 4 === 0 ? FIRE2 : k % 3 === 0 ? SMOKE : k % 2 ? FIRE1 : GUNK, rnd(0.8, 1.8), 0, fl, 14);
    }
    addSplat(p[0], fl, p[2], rad * 0.55, SCORCH, 12);
    // camera shake: the base game's own shake rig (utilityFx), falls off with distance
    try {
      var u = F.ctx.modules.utilityFx, c = F.ctx.camera;
      if (u && u.shake && u.shake.add && c) {
        var dist = Math.hypot(c.position.x - p[0], c.position.y - p[1], c.position.z - p[2]);
        u.shake.add({ range: 17, roll: 2.1, pos: 0.035, time: 0.55, freq: 21 }, dist, u.now || 0, (e.id || 0) % 7);
      }
    } catch (err) { /* no shake rig */ }
  }

  // ---------------------------------------------------------------- corpses
  var G = 14;
  function spawnCorpse(e, z, dir, force, head, floor, p) {
    var type = e.type, Mo = Z.models, hip = Mo.hipOf(type), thick = Mo.halfThick(type), h = Z.zombies.tcfg(type).height;
    var D = clamp(force, 0, 12), knife = e.weapon === "knife", mode = knife ? 2 : D < 2.6 ? 0 : 1;
    var yaw0 = z ? z.yaw : (e.yaw || 0), dh = Math.hypot(dir[0], dir[2]) || 1, dx = dir[0] / dh, dz = dir[2] / dh;
    var yb = Math.atan2(dx, dz), yf = Math.atan2(-dx, -dz);
    function ad(a, b) { var d = Math.abs(((a - b + Math.PI * 3) % (Math.PI * 2)) - Math.PI); return d; }
    var back = ad(yb, yaw0) <= ad(yf, yaw0), yawT = back ? yb : yf, lie = back ? Math.PI / 2 : -Math.PI / 2;
    var vy0 = mode === 1 ? clamp(0.8 + D * 0.4, 0, 5) : mode === 0 ? 0.6 + D * 0.3 : 0.3;
    var hipH = hip + (z ? 0 : 0), Dh = hipH - thick;
    var T = Math.max(mode === 0 ? 0.62 : mode === 2 ? 0.6 : 0.4, (vy0 + Math.sqrt(vy0 * vy0 + 2 * G * Dh)) / G);
    var hs = D / (T + (mode === 1 ? 0.12 : 0.1));
    var c = {
      id: e.id, x: p[0], y: floor + hipH, z: p[2], yb: floor + hipH, vy: vy0, vx: dx * hs, vz: dz * hs, floor: floor,
      hip: hip, thick: thick, h: h, t: 0, T: T, yaw0: yaw0, yawD: shortest(yawT - yaw0), twist: mode === 1 ? rnd(-1.2, 1.2) * Math.min(1, D / 6) : 0,
      pitchT: mode === 2 ? rnd(-0.35, 0.1) : lie + (mode === 1 && D >= 7 ? (lie > 0 ? 1 : -1) * Math.PI * 2 : 0),
      rollT: mode === 2 ? (Math.random() < 0.5 ? 1 : -1) * Math.PI / 2 : 0, w: mode === 0 ? 0.65 : mode === 2 ? 0.45 : 0.2,
      landed: false, lt: 0, hop: false, sc: 1, sink: 0,
      zf: { id: e.id, type: type, st: "corpse", yaw: 0, pos: [0, 0, 0], ph: 0, t: 0, ent: "", hl: head, fl: null,
        cp: { a0: 0, a1: 0, lg: 0, ls: 0, curl: 0, sc: 1 } },
      r: { a0: rnd(-1.4, 0.6), a1: rnd(-1.4, 0.6), lg: rnd(0.05, 0.3), ls: rnd(0.1, 0.34), fl: Math.random() * 6.28 },
      pitch: 0, roll: 0, yaw: yaw0
    };
    if (F.corpses.length >= MAXCORPSE) F.corpses.shift();
    F.corpses.push(c);
    addSplat(p[0], floor, p[2], 0.45 * (type === "boss" ? 1.8 : 1) + (head ? 0.15 : 0), BLOOD, 9);
    if (D > 2) addSplat(p[0] + dx * D * 0.5, floor, p[2] + dz * D * 0.5, 0.3, BLOOD, 8);
  }
  function shortest(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
  function clearance(pitch, roll, c) {
    var ay = Math.cos(pitch) * Math.cos(roll), hd = c.h - c.hip;
    return Math.min(-c.hip * ay, hd * ay) - c.thick * Math.sqrt(Math.max(0, 1 - ay * ay));
  }

  function updateCorpses(dt) {
    var i, w = sim() && sim().world;
    for (i = F.corpses.length - 1; i >= 0; i--) {
      var c = F.corpses[i];
      c.t += dt;
      var s = Math.min(1, c.t / c.T), p = (1 - c.w) * s + c.w * s * s;
      c.pitch = c.pitchT * p; c.roll = c.rollT * p; c.yaw = c.yaw0 + c.yawD * (s * s * (3 - 2 * s)) + c.twist * s;
      // horizontal motion with a wall check
      var sp = Math.hypot(c.vx, c.vz);
      if (sp > 0.05) {
        var nx = c.vx * dt, nz = c.vz * dt;
        if (w && w.raycast) {
          var ln = Math.hypot(nx, nz) + 0.32, hit = null;
          try { hit = w.raycast([c.x, c.floor + 0.7, c.z], [c.vx / sp, 0, c.vz / sp], ln, { solidOnly: true }); } catch (err) { hit = null; }
          if (hit) { c.vx *= -0.15; c.vz *= -0.15; nx = nz = 0; }
        }
        c.x += nx; c.z += nz;
        if (c.landed || c.t > c.T * 0.8) { var fr = Math.exp(-5.5 * dt); c.vx *= fr; c.vz *= fr; }
      }
      // vertical: ballistic hip height, never below the floor clearance of the current orientation
      c.vy -= G * dt; c.yb += c.vy * dt;
      var cons = c.floor - clearance(c.pitch, c.roll, c);
      if (c.yb <= cons) {
        if (c.vy < -3.2 && !c.hop) { c.hop = true; c.vy = -c.vy * 0.22; c.vx *= 0.6; c.vz *= 0.6; } else c.vy = 0;
        c.yb = cons;
        if (!c.landed && c.t >= c.T * 0.85) { c.landed = true; landBurst(c); }
      }
      c.y = c.yb;
      if (c.landed) {
        c.lt += dt;
        if (c.lt > 6) { c.sink = (c.lt - 6) / 1.4; if (c.sink >= 1) { F.corpses.splice(i, 1); continue; } }
      }
      // limbs
      var cp = c.zf.cp, ia = 1 - s, fl = c.r.fl, tt = c.t;
      cp.a0 = c.r.a0 + ia * (-2.0 + 0.7 * Math.sin(tt * 15 + fl)); cp.a1 = c.r.a1 + ia * (-2.2 + 0.7 * Math.sin(tt * 13 + fl + 1.7));
      cp.lg = c.r.lg + 0.4 * ia * Math.sin(tt * 11 + fl); cp.ls = c.r.ls * s; cp.curl = 0.1 * ia; cp.sc = 1;
    }
  }
  function landBurst(c) {
    var sp = Math.hypot(c.vx, c.vz);
    if (sp > 1.5 || c.t > 0) addSplat(c.x, c.floor, c.z, 0.32, BLOOD, 8);
    if (sp > 3) for (var i = 0; i < cnt(4); i++) shard(c.x, c.floor + 0.1, c.z, rnd(-2, 2) + c.vx * 0.2, rnd(1, 3), rnd(-2, 2) + c.vz * 0.2, rnd(0.04, 0.08), BLOOD, rnd(0.8, 1.4), 2, c.floor, 15);
  }

  // ---------------------------------------------------------------- floating money
  var KILL_H = { normal: 1.2, runner: 1.2, armored: 1.4, exploder: 1.2, boss: 2.2 };
  function reward(e) {
    if (!F.active || !F.dom) return false;
    if (e.playerId !== localId() || e.reason !== "zkill") return false;
    var z = e.zombie != null ? enemyById(e.zombie) : null, p = e.pos || (z && z.pos);
    var amt = e.amount | 0, now = F.t;
    var act = 0, i; for (i = 0; i < F.floats.length; i++) if (F.floats[i].on && !F.floats[i].merged) act++;
    var m = F.merged;
    if (!p || act >= MERGE_OVER || (m && m.on && now - m.t0 < m.life - 0.2)) {
      var f = F.floats[MAXFLOAT]; // the dedicated merged slot
      if (!f.on || !f.merged) { f.on = true; f.merged = true; f.sum = 0; f.n = 0; f.hs = false; f.el.className = "zb-fl mg"; F.merged = f; }
      f.sum += amt; f.n++; f.t0 = now; f.life = 1.4; f.pop = 1; f.hs = f.hs || !!e.headshot;
      f.el.textContent = "+$" + f.sum + (f.n > 1 ? "  x" + f.n : ""); f.el.style.display = "block";
      return true;
    }
    for (i = 0; i < MAXFLOAT; i++) if (!F.floats[i].on) break;
    if (i >= MAXFLOAT) i = 0;
    var g = F.floats[i], boss = e.type === "boss", hs = !!e.headshot;
    g.on = true; g.merged = false; g.x = p[0] + rnd(-0.15, 0.15); g.y = p[1] + (hs ? Z.zombies.tcfg(e.type || "normal").height + 0.05 : (KILL_H[e.type] || 1.2)); g.z = p[2] + rnd(-0.15, 0.15);
    g.t0 = now; g.life = 1.15; g.off = rnd(-14, 14); g.pop = 1; g.stack = act * 16;
    g.el.className = "zb-fl" + (boss ? " big" : hs ? " hs" : "");
    g.el.textContent = "+$" + amt + (e.weapon === "knife" ? " x2" : ""); g.el.style.display = "block";
    return true;
  }
  function updateFloats(dt) {
    var c = F.ctx.camera, W = window.innerWidth, H = window.innerHeight, i, v = F.v3;
    for (i = 0; i < F.floats.length; i++) {
      var f = F.floats[i]; if (!f.on) continue;
      var age = F.t - f.t0;
      if (age >= f.life) { f.on = false; f.el.style.display = "none"; if (f.merged) F.merged = null; continue; }
      var u = age / f.life, sx, sy, scale;
      f.pop = Math.max(0, f.pop - dt * 6);
      scale = 1 + f.pop * 0.5;
      if (f.merged) { sx = W * 0.5 + 90; sy = H * 0.5 - 40 - u * 12; }
      else {
        v.set(f.x, f.y, f.z).project(c);
        if (v.z > 1) { f.el.style.display = "none"; continue; }
        sx = (v.x * 0.5 + 0.5) * W + f.off; sy = (-v.y * 0.5 + 0.5) * H - u * 70 - (f.stack || 0) * (1 - u);
        f.el.style.display = "block";
      }
      f.el.style.opacity = u > 0.65 ? String(1 - (u - 0.65) / 0.35) : "1";
      f.el.style.transform = "translate(" + sx.toFixed(0) + "px," + sy.toFixed(0) + "px) translate(-50%,-50%) scale(" + scale.toFixed(2) + ")";
    }
  }

  // ---------------------------------------------------------------- muzzle light
  function onFire(e) {
    if (e.playerId !== localId() || e.melee) return;
    var heavy = e.weapon === "negev", mid = e.weapon === "ak47" || e.weapon === "p90";
    F.pulse = 1; F.heat = Math.min(1.6, F.heat + (heavy ? 0.22 : mid ? 0.1 : 0.05));
    F.pw = e.weapon;
  }
  function updateLight(dt) {
    var l = F.light, c = F.ctx.camera;
    F.pulse = Math.max(0, F.pulse - dt * 22); F.heat *= Math.exp(-2.6 * dt);
    var inten = F.pulse * 1.6 + F.heat * 2.2;
    l.intensity = F.ctx.view && F.ctx.view.scoped ? 0 : inten;
    if (inten > 0.01) {
      var fw = F.v3b.set(0, -0.08, -1.3).applyQuaternion(c.quaternion);
      l.position.copy(c.position).add(fw);
    }
  }

  // ---------------------------------------------------------------- per frame
  function update(dt, ctx) {
    if (!F.active) return;
    F.ctx = ctx; dt = clamp(dt || 0.016, 0.001, 0.1) * (F.scale == null ? 1 : F.scale); // F.scale: debug time scale for slow-mo screenshots
    F.t += dt;
    // quality guard: halve particle counts while the frame time is bad
    F.avg += (Math.min(dt, 0.25) - F.avg) * Math.min(1, dt * 1.5);
    if (F.avg > 0.028) F.q = 0.5; else if (F.avg < 0.022) F.q = 1;
    updateParticles(dt); updateSplats(dt); updateBooms(); updateCorpses(dt); updateFloats(dt); updateLight(dt);
    var s = F.streak;
    if (s.n > 0) {
      var fr = 1 - (performance.now() - s.last) / STREAK_MS;
      if (fr <= 0) { s.n = 0; if (Z.ui) Z.ui.streak(0, 0); } else if (Z.ui) Z.ui.streak(s.n, fr);
    }
    F.stats = { particles: F.np, corpses: F.corpses.length, q: Q(), avgMs: Math.round(F.avg * 1000) };
  }

  // ---------------------------------------------------------------- lifecycle
  function bind(ctx) {
    var ev = ctx.sim && ctx.sim.events; if (!ev || !ev.on) return;
    var gen = F.gen;
    function on(name, fn) { ev.on(name, function (e) { if (gen !== F.gen || !F.active) return; try { fn(e || {}); } catch (err) { if (typeof console !== "undefined") console.warn("[zombie fx]", name, err); } }); }
    on("zombie:damage", onDamage); on("zombie:death", onDeath); on("zombie:explode", onExplode);
    on("zombie:multikill", onMultikill); on("weapon:fire", onFire);
  }
  function start(ctx) {
    stop();
    F.ctx = ctx; F.THREE = ctx.THREE; F.gen++; F.t = 0; F.q = 1; F.avg = 0.016; F.np = 0; F.splatHead = 0;
    F.corpses = []; F.seen = {}; F.flinch = new Map(); F.heat = F.pulse = 0; F.merged = null; F.streak = { n: 0, last: 0 };
    SPL.life.fill(0);
    if (!F.group) build(ctx.THREE);
    ctx.scene.add(F.group); F.group.visible = true; F.light.intensity = 0;
    F.shard.count = F.shardOut.count = 0;
    dom();
    if (F.dom) F.dom.style.display = "";
    F.floats.forEach(function (f) { f.on = false; f.el.style.display = "none"; });
    F.active = true;
    bind(ctx);
  }
  function stop() {
    var was = F.active;
    F.active = false; F.gen++;
    F.corpses = []; F.seen = null; F.flinch = new Map(); F.np = 0; F.merged = null; F.streak = { n: 0, last: 0 };
    if (F.group) {
      if (F.group.parent) F.group.parent.remove(F.group);
      F.light.intensity = 0; F.shard.count = F.shardOut.count = 0;
      F.slots.forEach(function (s) { s.on = false; s.flash.visible = s.flashO.visible = s.ring.visible = s.ringO.visible = false; });
    }
    if (F.dom) { F.floats.forEach(function (f) { f.on = false; f.el.style.display = "none"; }); F.dom.style.display = "none"; }
    if (was && Z.ui) { try { Z.ui.streak(0, 0); } catch (e) { /* ui gone */ } }
  }

  Z.fx = {
    start: start, stop: stop, update: update, reward: reward, flinchOf: flinchOf, state: F,
    corpses: function () { return F.corpses; },
    // dead sim zombies that have a corpse (or blew up) are not drawn in their canned fall
    skipDead: function (z) { return !!(F.active && (z.type === "exploder" || (F.seen && F.seen[z.id]))); },
    setQuality: function (q) { F.forceQ = q; }
  };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
