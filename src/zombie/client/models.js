/*
 * src/zombie/client/models.js - procedural zombie bodies.
 *
 * Every zombie is 8 instanced parts (flat-shaded boxes / low spheres, single
 * material, < 200 triangles in total, far under the 2000-face budget):
 *   0 torso  1 head  2 arm L  3 arm R  4 leg L  5 leg R  6 plate (armoured chest / boss shoulders)  7 belly (exploder)
 * The five types differ in silhouette: normal (hunched), runner (thin, leaning,
 * arms back), armoured (wide + chest plate + helmet), exploder (huge glowing
 * belly), boss (1.6x, massive shoulders). Animations are procedural: walk, run,
 * attack, hit flinch, death, crawl-in (rear/roof/side), stun, fuse, charge.
 * The head position equals the sim hit sphere (Z.zombies.volumes), including the sway.
 */
(function (Z) {
  "use strict";
  var OL = 1.08;
  function partDefs(THREE) {
    function box(w, h, d, py) { var g = new THREE.BoxGeometry(w, h, d); g.translate(0, py, 0); return g; }
    var head = new THREE.IcosahedronGeometry(1, 0); // unit, scaled to head radius
    var belly = new THREE.IcosahedronGeometry(1, 1);
    return [
      { name: "torso", geo: box(1, 1, 1, 0.5), ol: OL },
      { name: "head", geo: head, ol: 1.12 },
      { name: "armL", geo: box(1, 1, 1, -0.5), ol: 1.12 },
      { name: "armR", geo: box(1, 1, 1, -0.5), ol: 1.12 },
      { name: "legL", geo: box(1, 1, 1, -0.5), ol: 1.1 },
      { name: "legR", geo: box(1, 1, 1, -0.5), ol: 1.1 },
      { name: "plate", geo: box(1, 1, 1, 0.5), ol: 1.08 },
      { name: "belly", geo: belly, ol: 1.06 }
    ];
  }

  // per-type proportions
  var BODY = {
    normal:   { s: 1,    w: 0.46, d: 0.26, lean: 0.32, arm: 0.11, legW: 0.15, armFwd: 1.35 },
    runner:   { s: 0.95, w: 0.38, d: 0.22, lean: 0.62, arm: 0.09, legW: 0.13, armFwd: -0.5 },
    armored:  { s: 1.07, w: 0.62, d: 0.34, lean: 0.18, arm: 0.14, legW: 0.19, armFwd: 1.0 },
    exploder: { s: 1,    w: 0.5,  d: 0.3,  lean: 0.1,  arm: 0.1,  legW: 0.16, armFwd: 0.4 },
    boss:     { s: 1.55, w: 0.7,  d: 0.4,  lean: 0.28, arm: 0.2,  legW: 0.24, armFwd: 0.9 }
  };
  var SKIN = { normal: [0.48, 0.66, 0.34], runner: [0.62, 0.72, 0.36], armored: [0.42, 0.58, 0.32], exploder: [0.62, 0.74, 0.22], boss: [0.32, 0.47, 0.24] };
  var SHIRT = [[0.24, 0.29, 0.38], [0.38, 0.3, 0.24], [0.3, 0.36, 0.3], [0.42, 0.4, 0.44]];
  var SHIRT_ARMORED = [0.3, 0.33, 0.38], SHIRT_BOSS = [0.22, 0.2, 0.2];
  var PLATE_ARMORED = [0.45, 0.52, 0.6], PLATE_BOSS = [0.3, 0.27, 0.25], BELLY_COL = [0.8, 0.9, 0.3];
  var PANTS = [0.16, 0.18, 0.24];
  var DANGER = [1, 0.23, 0.18];

  var OUT = [];
  for (var i = 0; i < 8; i++) OUT.push([0, 0, 0, 0, 0, 0, 0, 0, 0]);
  var HO = [0, 0, 0];

  function set(o, x, y, z, rx, ry, rz, sx, sy, sz) { o[0] = x; o[1] = y; o[2] = z; o[3] = rx; o[4] = ry; o[5] = rz; o[6] = sx; o[7] = sy; o[8] = sz; return o; }

  // local (right, up, forward) offset -> world, using precomputed sin(yaw), cos(yaw)
  function W(o, bx, by, bz, sy, cy0, lx, ly, lf) {
    o[0] = bx + cy0 * lx - sy * lf; o[1] = by + ly; o[2] = bz - sy * lx - cy0 * lf;
  }

  function pose(z, time, x, y, zz) {
    var c = Z.zombies.tcfg(z.type), B = BODY[z.type] || BODY.normal, s = B.s;
    var age = time - z.t, h = c.height, yaw = z.yaw;
    var sy = Math.sin(yaw), cy0 = Math.cos(yaw);
    var ph = z.ph || 0, run = z.type === "runner" || z.st === "charge";
    var moving = z.st === "walk" || z.st === "charge";
    var sinPh = moving ? Math.sin(ph) : 0;
    var swing = moving ? sinPh * (run ? 0.85 : 0.5) : 0;
    var strideBob = moving ? Math.abs(sinPh) * (run ? 0.055 : 0.032) * s : (z.st !== "dead" && z.st !== "corpse" ? 0.012 * Math.sin(time * 2.4 + z.id) * s : 0);
    var yawTwist = moving ? sinPh * (run ? 0.13 : 0.08) : 0;
    var strideRoll = moving ? sinPh * (run ? 0.06 : 0.035) : 0;
    var lean = B.lean, armP = -B.armFwd, armSw = swing * 0.38, dy = strideBob, fall = 0, sc = 1, legSpread = 0;
    if (z.st === "atk") {
      var k = Math.min(1, age / 0.45);
      // two-stage clawing lunge: wind-up raise then crisp downward slash
      var wind = k < 0.32 ? k / 0.32 : 1 - (k - 0.32) / 0.68;
      armP = -2.45 + 2.1 * k * k;
      armSw = 0.28 * Math.sin(k * Math.PI);
      lean += 0.28 * Math.sin(k * Math.PI) - 0.08 * wind;
      yawTwist += 0.16 * Math.sin(k * Math.PI) * ((z.id & 1) ? 1 : -1);
    }
    if (z.st === "stun") { armP = -0.2; lean = 0.05 + 0.1 * Math.sin(time * 9 + z.id); swing = 0; }
    if (z.st === "wind") { lean = 0.75; armP = 0.4; dy = -0.18 * s; }
    if (z.st === "charge") { lean = 0.85; armP = 0.9; }
    if (z.st === "fuse") { armP = -0.3; lean = -0.1 + 0.08 * Math.sin(time * 40); }
    if (z.ht && time - z.ht < 0.16) lean -= 0.35 * (1 - (time - z.ht) / 0.16);
    // directional hit flinch (z.fl is set by the renderer from Z.fx): the upper body snaps along the bullet direction
    var fl = z.fl, dl = 0, flRoll = 0, flF = 0, flR = 0;
    if (fl && fl.k > 0 && z.st !== "dead" && z.st !== "corpse") {
      flF = fl.dx * -sy + fl.dz * -cy0; flR = fl.dx * cy0 + fl.dz * -sy; // bullet direction in the zombie's (forward, right) frame
      dl = fl.amp * flF * fl.k; lean += dl; flRoll = -fl.amp * 0.55 * flR * fl.k;
      x += fl.dx * 0.22 * fl.amp * fl.k; zz += fl.dz * 0.22 * fl.amp * fl.k; // whole body is shoved
    }
    if (z.st === "corpse") { var cp = z.cp; armP = (cp.a0 + cp.a1) / 2; armSw = (cp.a0 - cp.a1) / 2; swing = cp.lg; legSpread = cp.ls; lean = cp.curl; sc = cp.sc; dy = 0; yawTwist = 0; strideRoll = 0; }
    if (z.st === "in") {
      var t = Math.min(1, age / (z.ent === "roof" ? 0.9 : 0.8));
      if (z.ent === "roof") dy = (1 - t) * (1 - t) * 2.6;        // drops through the hatch
      else if (z.ent === "side") { lean = 1.2 * (1 - t); armP = -2.2 * (1 - t) - B.armFwd * t; } // dives in through the window
      else { dy = -(1 - t) * 1.1 * h; lean = 0.9 * (1 - t) + lean * t; armP = -2.8 * (1 - t) - B.armFwd * t; } // climbs up
    }
    if (z.st === "dead") {
      fall = Math.min(1, age / 0.55); dy = 0; yawTwist = 0; strideRoll = 0;
      if (age > 1.6) { sc = Math.max(0.01, 1 - (age - 1.6) / 0.9); dy = -(age - 1.6) * 0.5; }
    }
    // torso pivot at hips
    var hip = h * 0.44, torsoH = h * 0.36;
    var pitch = lean + fall * -1.45, roll = fall * 0.2 * ((z.id & 1) ? 1 : -1) + flRoll + strideRoll;
    var cy = y + dy + (fall ? -fall * hip * 0.75 : 0);
    var o = OUT, torsoYaw = yaw + yawTwist;
    set(o[0], x, cy + hip, zz, -pitch, torsoYaw, roll, B.w * s * sc, torsoH * sc, B.d * s * sc);
    // shoulders: top of torso, rotated by pitch
    var cosP = Math.cos(pitch), sinP = Math.sin(pitch);
    var shY = cy + hip + cosP * torsoH * sc, shF = sinP * torsoH * sc;
    // head: from the sim's hit volume (keeps sway in sync with hit detection), shifted by interpolation
    var v = Z.zombies.volumes(z);
    var hx = v.hx + (x - z.pos[0]), hy = v.hy + (y - z.pos[1]) + (z.st === "in" ? dy : 0), hz = v.hz + (zz - z.pos[2]);
    if (fall || z.st === "in" || z.st === "corpse") { W(HO, x, shY + c.headR * 0.9, zz, sy, cy0, 0, 0, shF + 0.05); hx = HO[0]; hy = HO[1]; hz = HO[2]; }
    if (dl || flRoll) { // the head rides on the leaning upper body
      var hl = hy - (cy + hip), sdl = Math.sin(dl), sr = Math.sin(flRoll);
      hx += -sy * sdl * hl + cy0 * -sr * hl; hz += -cy0 * sdl * hl + -sy * -sr * hl;
      hy -= (2 - Math.cos(dl) - Math.cos(flRoll)) * hl;
    }
    var hr = c.headR * sc * (z.hl ? 0.0001 : 1);
    set(o[1], hx, hy, hz, 0.3 * Math.sin(time * 1.7 + z.id) - (fl && fl.k > 0 ? fl.k * fl.amp * (fl.hs ? 1.0 : 0.5) * (flF >= 0 ? 1 : -1) * 0.8 : 0), yaw + 0.25 * Math.sin(time * 1.1 + z.id), 0.25 * Math.sin(ph * 0.5), hr * 0.95, hr * (z.type === "armored" ? 0.9 : 1.08), hr);
    // arms
    var aw = B.arm * s * sc, al = h * 0.4 * sc, armOff = B.w * s * 0.5 + aw * 0.5;
    W(HO, x, shY, zz, sy, cy0, -armOff, 0, shF); set(o[2], HO[0], HO[1], HO[2], armP + armSw - pitch * 0.3, torsoYaw, -0.08 + strideRoll * 0.5, aw, al, aw);
    W(HO, x, shY, zz, sy, cy0, armOff, 0, shF); set(o[3], HO[0], HO[1], HO[2], armP - armSw - pitch * 0.3 + (z.type === "normal" && (z.id % 3 === 0) ? 0.6 : 0), torsoYaw, 0.08 + strideRoll * 0.5, aw, al, aw);
    // legs from the hip
    var lw = B.legW * s * sc, ll = hip * sc, legOff = B.w * s * 0.25;
    W(HO, x, cy + hip, zz, sy, cy0, -legOff, 0, 0); set(o[4], HO[0], HO[1], HO[2], swing - fall * 1.2, yaw, legSpread, lw, ll, lw);
    W(HO, x, cy + hip, zz, sy, cy0, legOff, 0, 0); set(o[5], HO[0], HO[1], HO[2], -swing - fall * 1.3, yaw, -legSpread, lw, ll, lw);
    // plate / shoulders
    if (z.type === "armored") { W(HO, x, cy + hip + torsoH * 0.25 * sc, zz, sy, cy0, 0, 0, B.d * s * 0.45 + shF * 0.3); set(o[6], HO[0], HO[1], HO[2], -pitch, torsoYaw, roll, B.w * s * 1.12 * sc, torsoH * 0.72 * sc, 0.1 * sc); }
    else if (z.type === "boss") { W(HO, x, shY - 0.12 * s, zz, sy, cy0, 0, 0, shF); set(o[6], HO[0], HO[1], HO[2], -pitch, torsoYaw, roll, B.w * s * 1.75 * sc, 0.32 * s * sc, B.d * s * 1.25 * sc); }
    else set(o[6], x, y, zz, 0, 0, 0, 0.0001, 0.0001, 0.0001);
    // belly
    if (z.type === "exploder") {
      var pulse = z.st === "fuse" ? 1 + 0.18 * Math.abs(Math.sin(time * 25)) : 1 + 0.05 * Math.sin(time * 4 + z.id);
      W(HO, x, cy + hip + torsoH * 0.35 * sc, zz, sy, cy0, 0, 0, B.d * s * 0.55);
      set(o[7], HO[0], HO[1], HO[2], 0, torsoYaw, 0, 0.42 * pulse * sc, 0.38 * pulse * sc, 0.4 * pulse * sc);
    } else set(o[7], x, y, zz, 0, 0, 0, 0.0001, 0.0001, 0.0001);
    return o;
  }

  var CO = [0, 0, 0];
  function color(z, part, time) {
    var skin = SKIN[z.type] || SKIN.normal, c;
    if (part === 0) c = z.type === "armored" ? SHIRT_ARMORED : z.type === "boss" ? SHIRT_BOSS : SHIRT[z.id % SHIRT.length];
    else if (part === 4 || part === 5) c = PANTS;
    else if (part === 6) c = z.type === "armored" ? PLATE_ARMORED : PLATE_BOSS;
    else if (part === 7) c = BELLY_COL;
    else c = skin;
    CO[0] = c[0]; CO[1] = c[1]; CO[2] = c[2];
    if (z.type === "exploder" && (part === 7 || part === 1) && (z.st === "fuse" ? (time * 12 | 0) % 2 === 0 : (time * 2 | 0) % 2 === 0 && part === 7)) { CO[0] = DANGER[0]; CO[1] = DANGER[1]; CO[2] = DANGER[2]; }
    if (z.st === "wind" && (time * 10 | 0) % 2 === 0) { CO[0] = Math.min(1, CO[0] + 0.5); CO[1] *= 0.6; CO[2] *= 0.6; }
    if ((z.ht && time - z.ht < 0.08) || (z.fl && z.fl.flash)) { CO[0] = 1; CO[1] = 1; CO[2] = 1; }
    if (z.st === "dead" || z.st === "corpse") { CO[0] *= 0.7; CO[1] *= 0.7; CO[2] *= 0.7; }
    return CO;
  }

  function hipOf(type) { return Z.zombies.tcfg(type).height * 0.44; }
  function halfThick(type) { var B = BODY[type] || BODY.normal; return B.d * B.s * 0.5 + 0.03; }

  Z.models = { partDefs: partDefs, pose: pose, color: color, BODY: BODY, hipOf: hipOf, halfThick: halfThick };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
