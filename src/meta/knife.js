/*
 * src/meta/knife.js - knife grip and knife models.
 *
 * Grip. The base game put the knife into the hand with a pose of its own, and the
 * hand ended up lying flat across the handle. The hand of this rig is one rigid
 * shape made to close around a pistol grip, so the knife now sits exactly where a
 * pistol grip sits: its handle takes the place of the grip and the blade leaves the
 * fist at the top (a hammer grip). The first-person pose (where the fist is and how
 * the blade leans) is recomputed with the same maths the base game uses.
 *
 * Models. Besides the stock knife there are two code-built ones, bought with shells
 * in the wardrobe: a butterfly knife whose blade and second handle really swing and
 * a karambit that spins on its finger ring. They are looks only: damage, range and
 * speed are the sim's and are not touched.
 *
 * Motion. Every knife motion in first person is played here (see "motion" below): the
 * draw, a forehand and a backhand cut that alternate, the stab (a rising hook for the
 * karambit), what the blade does when it meets a body (it stays in for a moment, the
 * camera takes a knock) or a wall (it bounces back), and the F inspect with a trick of
 * its own for each knife. The base game's slash, draw and inspect motion for the knife
 * are switched off. This file also takes the F key itself for every weapon, because the
 * base game's inspect stops working after the first weapon switch (see update).
 *
 * Geometry attributes follow the base game: position / normal / color (linear) /
 * pbr (roughness, metal or 2 = paint area or 3 = fixed colour, 1 = accent strip) / emis.
 * Frame: +z towards the tip, +y the spine, x the thickness; the handle is around
 * the origin like the stock knife.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;

  // ---- mesh builder ----------------------------------------------------------------
  function lin(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); }
  function hex(h) { return [lin(((h >> 16) & 255) / 255), lin(((h >> 8) & 255) / 255), lin((h & 255) / 255)]; }
  function mat(h, rough, metal, strip) { return { c: hex(h), p: [rough, metal, strip || 0] }; }
  function Mesh() { this.P = []; this.N = []; this.C = []; this.B = []; this.E = []; }
  // triangle with a flat normal, flipped if it does not face `want`
  Mesh.prototype.tri = function (a, b, c, m, want) {
    var ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (l < 1e-12) return;
    nx /= l; ny /= l; nz /= l;
    if (want && nx * want[0] + ny * want[1] + nz * want[2] < 0) { var t = b; b = c; c = t; nx = -nx; ny = -ny; nz = -nz; }
    var vs = [a, b, c];
    for (var i = 0; i < 3; i++) {
      this.P.push(vs[i][0], vs[i][1], vs[i][2]); this.N.push(nx, ny, nz);
      this.C.push(m.c[0], m.c[1], m.c[2]); this.B.push(m.p[0], m.p[1], m.p[2]); this.E.push(0, 0, 0);
    }
  };
  Mesh.prototype.quad = function (a, b, c, d, m, want) { this.tri(a, b, c, m, want); this.tri(a, c, d, m, want); };
  // a polygon given as [z, y] points, extruded from x0 to x1 (caps fanned from the centroid)
  Mesh.prototype.prism = function (poly, x0, x1, m, capM) {
    var n = poly.length, cz = 0, cy = 0, i;
    for (i = 0; i < n; i++) { cz += poly[i][0]; cy += poly[i][1]; }
    cz /= n; cy /= n; capM = capM || m;
    for (i = 0; i < n; i++) {
      var a = poly[i], b = poly[(i + 1) % n];
      this.tri([x1, cy, cz], [x1, a[1], a[0]], [x1, b[1], b[0]], capM, [1, 0, 0]);
      this.tri([x0, cy, cz], [x0, a[1], a[0]], [x0, b[1], b[0]], capM, [-1, 0, 0]);
      var mz = (a[0] + b[0]) / 2 - cz, my = (a[1] + b[1]) / 2 - cy;
      this.quad([x0, a[1], a[0]], [x1, a[1], a[0]], [x1, b[1], b[0]], [x0, b[1], b[0]], m, [0, my, mz]);
    }
  };
  // a blade along matching point lists (spine on top, sharp edge below): a flat slab of
  // half thickness t down to the bevel line, then two bevel faces meeting at the edge
  Mesh.prototype.blade = function (spine, edge, bevel, t, flat, steel) {
    var n = spine.length, i, bv = [];
    for (i = 0; i < n; i++) bv.push([edge[i][0] + (spine[i][0] - edge[i][0]) * bevel, edge[i][1] + (spine[i][1] - edge[i][1]) * bevel]);
    function P(x, q) { return [x, q[1], q[0]]; }
    for (i = 0; i + 1 < n; i++) {
      var s0 = spine[i], s1 = spine[i + 1], b0 = bv[i], b1 = bv[i + 1], e0 = edge[i], e1 = edge[i + 1];
      this.quad(P(t, s0), P(t, s1), P(t, b1), P(t, b0), flat, [1, 0, 0]);
      this.quad(P(-t, s0), P(-t, s1), P(-t, b1), P(-t, b0), flat, [-1, 0, 0]);
      this.quad(P(-t, s0), P(t, s0), P(t, s1), P(-t, s1), steel, [0, 1, 0]);
      this.quad(P(t, b0), P(t, b1), P(0, e1), P(0, e0), steel, [1, -0.6, 0]);
      this.quad(P(-t, b0), P(-t, b1), P(0, e1), P(0, e0), steel, [-1, -0.6, 0]);
    }
    // butt end
    this.quad(P(-t, spine[0]), P(t, spine[0]), P(t, bv[0]), P(-t, bv[0]), steel, [0, 0, -1]);
    this.tri(P(-t, bv[0]), P(t, bv[0]), P(0, edge[0]), steel, [0, 0, -1]);
  };
  Mesh.prototype.disc = function (z, y, r, x0, x1, m, seg) {
    var p = []; seg = seg || 8;
    for (var i = 0; i < seg; i++) p.push([z + Math.cos(i / seg * 6.2832) * r, y + Math.sin(i / seg * 6.2832) * r]);
    this.prism(p, x0, x1, m);
  };
  Mesh.prototype.data = function () {
    var n = this.P.length / 3, idx = new Uint32Array(n);
    for (var i = 0; i < n; i++) idx[i] = i;
    return { position: new Float32Array(this.P), normal: new Float32Array(this.N), color: new Float32Array(this.C),
      pbr: new Float32Array(this.B), emis: new Float32Array(this.E), index: idx, tris: n / 3 };
  };
  Mesh.prototype.add = function (o) { for (var k in { P: 1, N: 1, C: 1, B: 1, E: 1 }) Array.prototype.push.apply(this[k], o[k]); return this; };

  // The rig's toon shader draws a gun in two fixed greys and takes the vertex colour only
  // where pbr.y >= 1.5. 2 is the paint area (recoloured by gun paints); 3 is used here for
  // parts that keep their own colour whatever the paint (steel, pins).
  var STEEL = mat(0xcfd3da, 0.4, 3), EDGE = mat(0xf4f6f8, 0.3, 3), DARK = mat(0x23262d, 0.5, 3), PIN = mat(0x9aa0ab, 0.4, 3), GLOW = { c: [0.016, 0.791, 1.0], p: [0.3, 0, 1] };
  function paint(h, rough) { return { c: hex(h), p: [rough == null ? 0.6 : rough, 2, 0] }; }

  // ---- butterfly knife ---------------------------------------------------------------
  // open: blade towards +z, both handles towards -z, one above the other. The two pivots
  // sit on the blade's tang. Parts: h1 (the held handle), blade, h2 (the swinging handle).
  var BF = { p1: [0.046, 0.0075], p2: [0.046, -0.0075], len: 0.118 };
  function bfHandle(m, y0, y1, body, sign) {
    var z1 = BF.p1[0] + 0.012, z0 = z1 - BF.len - 0.012, c = 0.003, w = 0.0062;
    m.prism([[z0 + c, y0], [z1 - c, y0], [z1, y0 + c], [z1, y1 - c], [z1 - c, y1], [z0 + c, y1], [z0, y1 - c], [z0, y0 + c]], -w, w, body, body);
    // channel of the skeleton handle: dark slots along it, a bright liner strip, pins
    for (var i = 0; i < 4; i++) {
      var a = z0 + 0.016 + i * 0.024, ym = (y0 + y1) / 2;
      m.prism([[a, ym - 0.0022], [a + 0.015, ym - 0.0022], [a + 0.017, ym], [a + 0.015, ym + 0.0022], [a, ym + 0.0022], [a - 0.002, ym]], -w - 0.0004, w + 0.0004, DARK);
    }
    m.disc(BF.p1[0], (y0 + y1) / 2, 0.0042, -w - 0.0012, w + 0.0012, PIN, 10);
    m.disc(BF.p1[0], (y0 + y1) / 2, 0.0019, -w - 0.0017, w + 0.0017, GLOW, 8);
    m.disc(z0 + 0.008, (y0 + y1) / 2, 0.0026, -w - 0.001, w + 0.001, PIN, 8);
  }
  function bfBlade(m) {
    var z0 = BF.p1[0] - 0.012, zt = 0.238;
    // spear point with a long swedge; the tang carries both pivots and the two kick pins
    var spine = [[z0, 0.013], [0.075, 0.0125], [0.15, 0.011], [0.205, 0.0075], [zt, -0.001]];
    var edge = [[z0, -0.013], [0.075, -0.0125], [0.15, -0.0115], [0.205, -0.0085], [zt, -0.001]];
    m.blade(spine, edge, 0.34, 0.0017, STEEL, EDGE);
    m.prism([[0.085, 0.0035], [0.165, 0.003], [0.168, 0.0048], [0.085, 0.0058]], -0.0021, 0.0021, DARK); // fuller
    m.disc(z0 + 0.004, 0.0105, 0.0022, -0.0052, 0.0052, PIN, 6); m.disc(z0 + 0.004, -0.0105, 0.0022, -0.0052, 0.0052, PIN, 6);
  }
  function butterfly(body) {
    var h1 = new Mesh(), h2 = new Mesh(), bl = new Mesh();
    bfHandle(h1, 0.0015, 0.0135, body, 1);
    bfHandle(h2, -0.0135, -0.0015, body, -1);
    // latch on the end of the swinging handle
    h2.prism([[BF.p2[0] - BF.len - 0.004, -0.011], [BF.p2[0] - BF.len + 0.004, -0.011], [BF.p2[0] - BF.len + 0.004, -0.004], [BF.p2[0] - BF.len - 0.004, -0.004]], -0.0075, 0.0075, PIN);
    bfBlade(bl);
    return { parts: { h1: h1, blade: bl, h2: h2 }, full: new Mesh().add(h1).add(bl).add(h2), tip: [0, 0, 0.238] };
  }

  // ---- karambit ----------------------------------------------------------------------
  var KR = { ring: [-0.088, -0.004], r: 0.0135 };
  function karambit(body) {
    var m = new Mesh(), i, n = 9, spine = [], edge = [];
    // the claw: an arc curving down and forward, widest at the base
    for (i = 0; i <= n; i++) {
      var u = i / n, a = -0.15 + u * 1.5, R = 0.105, cz = 0.045, cy = -0.1;
      var w = 0.031 * Math.pow(1 - u, 0.75) + 0.0004;
      var z = cz + Math.sin(a) * R, y = cy + Math.cos(a) * R;
      spine.push([z, y]); edge.push([z - Math.sin(a) * w, y - Math.cos(a) * w]);
    }
    m.blade(spine, edge, 0.4, 0.0019, STEEL, EDGE);
    // curved handle in three scale segments, a guard hump and the finger ring
    var hp = [[0.036, 0.012], [0.0, 0.016], [-0.04, 0.012], [-0.072, 0.004], [-0.074, -0.014], [-0.045, -0.016], [-0.02, -0.011], [0.0, -0.013], [0.022, -0.019], [0.04, -0.02]];
    m.prism(hp, -0.0085, 0.0085, body, body);
    [[0.012, 0.001], [-0.02, 0.0015], [-0.05, -0.003]].forEach(function (q) { m.disc(q[0], q[1], 0.0034, -0.0096, 0.0096, PIN, 8); });
    m.prism([[0.026, 0.0115], [0.004, 0.0145], [0.004, 0.0125], [0.026, 0.0095]], -0.0091, 0.0091, GLOW);
    var seg = 14;
    for (i = 0; i < seg; i++) {
      var a0 = i / seg * 6.2832, a1 = (i + 1) / seg * 6.2832, ro = KR.r, ri = KR.r - 0.0042;
      m.prism([[KR.ring[0] + Math.cos(a0) * ri, KR.ring[1] + Math.sin(a0) * ri], [KR.ring[0] + Math.cos(a0) * ro, KR.ring[1] + Math.sin(a0) * ro],
        [KR.ring[0] + Math.cos(a1) * ro, KR.ring[1] + Math.sin(a1) * ro], [KR.ring[0] + Math.cos(a1) * ri, KR.ring[1] + Math.sin(a1) * ri]], -0.004, 0.004, PIN);
    }
    var tip = spine[n];
    return { parts: null, full: m, tip: [0, tip[1], tip[0]] };
  }

  // id, names, price, model builder, grip (how the handle sits in the fist) and view pose
  //   grip: at = point of the handle (z, y) that goes to the middle of the fist,
  //         lean = degrees the blade leans forward from the fist axis, in/up = fine offsets (m)
  //   view: hand = where the fist is in view space, pitch / yaw / roll of the knife (degrees)
  var KNIVES = [
    { id: "stock", zh: "制式刀", en: "Service knife", price: 0, build: null,
      grip: { at: [-0.014, -0.002], lean: 40, up: 0.04, fwd: 0.004, side: -0.012, twist: 35 }, view: { hand: [0.17, -0.13, -0.34], pitch: -40, yaw: 10, roll: 25, converge: 6 } },
    { id: "karambit", zh: "爪子刀", en: "Karambit", price: 600, build: function () { return karambit(paint(0x23262d, 0.75)); },
      grip: { at: [-0.03, -0.002], lean: 40, up: 0.04, fwd: 0.004, side: -0.012, twist: 35 }, view: { hand: [0.17, -0.13, -0.34], pitch: -40, yaw: 10, roll: 25, converge: 6 } },
    { id: "butterfly", zh: "蝴蝶刀", en: "Butterfly knife", price: 900, build: function () { return butterfly(paint(0x2f3a4d, 0.55)); },
      grip: { at: [-0.015, 0.0075], lean: 40, up: 0.04, fwd: 0.004, side: -0.012, twist: 35 }, view: { hand: [0.17, -0.13, -0.34], pitch: -40, yaw: 10, roll: 25, converge: 6 } }
  ];
  var byId = {}; KNIVES.forEach(function (k) { byId[k.id] = k; });

  // ---- installing a knife into the game ----------------------------------------------
  var S = { base: null, cur: null, geo: {}, anim: null, lastKey: null, lastInspect: -1 };
  function assets() { try { return M.ctx.modules.characters.assets.weapons; } catch (e) { return null; } }
  function rig() { try { return M.ctx.modules.viewmodel.rig; } catch (e) { return null; } }
  function geometry(THREE, d) {
    var g = new THREE.BufferGeometry();
    ["position", "normal", "color", "pbr", "emis"].forEach(function (k) { g.setAttribute(k, new THREE.BufferAttribute(d[k], 3)); });
    g.setIndex(new THREE.BufferAttribute(d.index, 1));
    g.computeBoundingBox(); g.computeBoundingSphere();
    g.userData = { tris: d.tris, irons: null, sight: null };
    return g;
  }
  function built(k) {
    if (S.geo[k.id]) return S.geo[k.id];
    var THREE = M.ctx.THREE, b = k.build(), out = { full: geometry(THREE, b.full.data()), parts: null, tip: b.tip };
    if (b.parts) { out.parts = {}; for (var n in b.parts) out.parts[n] = geometry(THREE, b.parts[n].data()); }
    return (S.geo[k.id] = out);
  }
  function current() { var k = byId[M.data.knife]; return k && owned(k.id) ? k : byId.stock; }
  function owned(id) { return id === "stock" || (M.dev && M.dev.on()) || (M.data.knives || []).indexOf(id) >= 0; } // the developer account owns every knife

  // the pistol grip of the USP in its own frame: where the middle of the fist is
  function fistCentre(u) {
    if (S.fist) return S.fist;
    var P = u.geometry.attributes.position, lim = u.bbox.min.y + 0.05, n = 0, s = [0, 0, 0];
    for (var i = 0; i < P.count; i++) if (P.getY(i) < lim) { n++; s[0] += P.getX(i); s[1] += P.getY(i); s[2] += P.getZ(i); }
    return (S.fist = n ? [s[0] / n, s[1] / n, s[2] / n] : [0, -0.098, -0.026]);
  }
  function socketFor(k, u) {
    var T3 = M.ctx.THREE, g = k.grip, f = fistCentre(u);
    var G = new T3.Matrix4().makeTranslation(f[0] + (g.side || 0), f[1] + g.up, f[2] + g.fwd)
      .multiply(new T3.Matrix4().makeRotationX(-(90 - g.lean) * Math.PI / 180))
      .multiply(new T3.Matrix4().makeRotationZ((g.twist || 0) * Math.PI / 180))
      .multiply(new T3.Matrix4().makeTranslation(0, -g.at[1], -g.at[0]));
    return u.socket.clone().multiply(G);
  }
  // same maths as the base game's view pose: the hand goes to `hand`, the item looks at the converge point
  function viewPose(v, socket, tip) {
    var T3 = M.ctx.THREE, D = Math.PI / 180;
    var o = new T3.Vector3().fromArray(v.hand), a = new T3.Vector3(0, 0, -v.converge), up = new T3.Vector3(0, 1, 0);
    var l = new T3.Vector3().setFromMatrixPosition(socket.clone().invert()), c = o.clone(), d = new T3.Matrix4(), r = new T3.Matrix4();
    for (var i = 0; i < 4; i++) {
      d.lookAt(a, c, up);
      d.multiply(r.makeRotationFromEuler(new T3.Euler(v.pitch * D, v.yaw * D, v.roll * D, "YXZ")));
      c.copy(o).sub(l.clone().applyMatrix4(r.extractRotation(d)));
    }
    var p = d.clone().setPosition(c), pos = new T3.Vector3(), quat = new T3.Quaternion(), sc = new T3.Vector3();
    p.decompose(pos, quat, sc);
    return { matrix: p, pos: pos, quat: quat, hand: o, muzzle: new T3.Vector3(tip[0], tip[1], tip[2]).applyMatrix4(p) };
  }

  function apply() {
    var a = assets(), ctx = M.ctx; if (!a || !a.knife || !a.usp || !ctx || !ctx.THREE) return false;
    var e = a.knife, T3 = ctx.THREE;
    if (!S.base || S.base.entry !== e) {
      S.base = { entry: e, geometry: e.geometry, muzzle: e.muzzle.clone(), hand: e.handRef.clone(), left: e.ref.clone().multiply(e.leftInGun) };
      S.fist = null;
    }
    var k = current(), b = k.build ? built(k) : null, g = b ? b.full : S.base.geometry;
    e.geometry = g; e.bbox = g.boundingBox.clone(); e.tris = g.userData.tris || S.base.geometry.userData.tris;
    if (b) e.muzzle = new T3.Vector3(b.tip[0], b.tip[1], b.tip[2]); else e.muzzle = S.base.muzzle.clone();
    var sock = socketFor(k, a.usp);
    e.socket.copy(sock); e.ref.copy(S.base.hand.clone().multiply(sock)); e.leftInGun.copy(e.ref.clone().invert().multiply(S.base.left));
    S.cur = k; S.sock = sock; S.tip = [e.muzzle.x, e.muzzle.y, e.muzzle.z];
    if (M.skins && M.skins.refresh) { try { M.skins.refresh(); } catch (x) {} }
    patchRig(true);
    return true;
  }
  // the first-person rig caches the knife item and its pose: bring both in line
  function patchRig(force) {
    var r = rig(), k = S.cur; if (!r || !k || !S.sock) return;
    var it = r.items && r.items.knife;
    if (it && (force || it._fmKnife !== k.id)) {
      var b = k.build ? built(k) : null;
      it._fmKnife = k.id;
      it.holder.matrix.copy(S.sock);
      (it._fmKids || []).forEach(function (m) { if (m.parent) m.parent.remove(m); });
      it._fmKids = []; it._fmParts = null;
      it.mesh.rotation.set(0, 0, 0); it.mesh.position.set(0, 0, 0);
      if (b && b.parts) { // butterfly: the held handle is the item mesh, blade and second handle hang off it
        var T3 = M.ctx.THREE, bl = new T3.Group(), h2 = new T3.Group();
        var mk = function (g) { var m = new T3.Mesh(g, it.mesh.material); m.frustumCulled = false; m.renderOrder = it.mesh.renderOrder; return m; };
        it.mesh.geometry = b.parts.h1;
        bl.position.set(0, BF.p1[1], BF.p1[0]); var bm = mk(b.parts.blade); bm.position.set(0, -BF.p1[1], -BF.p1[0]); bl.add(bm);
        h2.position.set(0, BF.p2[1] - BF.p1[1], BF.p2[0] - BF.p1[0]); var hm = mk(b.parts.h2); hm.position.set(0, -BF.p2[1], -BF.p2[0]); h2.add(hm);
        bl.add(h2); it.mesh.add(bl);
        it._fmKids = [bl]; it._fmParts = { blade: bl, h2: h2 };
        if (M.skins && M.skins.tint) ["h1", "blade", "h2"].forEach(function (n) { M.skins.tint(b.parts[n], "knife"); });
      } else it.mesh.geometry = b ? b.full : S.base.geometry;
    }
    if (r.bases && r.baseFor) {
      var base = r.bases.knife;
      if (!base) { try { base = r.baseFor("knife", false); } catch (x) { base = null; } }
      if (base && (force || base._fmKnife !== k.id)) {
        var v = viewPose(k.view, S.sock, S.tip);
        base.matrix = v.matrix; base.pos = v.pos; base.quat = v.quat; base.hand = v.hand; base.muzzle = v.muzzle; base._fmKnife = k.id;
      }
    }
  }

  // ---- motion ------------------------------------------------------------------------
  // Everything the knife does in the hand is played here: the draw, the two light
  // slashes (a forehand, then a backhand, alternating while the button is held), the
  // heavy stab, what happens when the blade meets a body or a wall, and the inspect.
  // The sim decides hits the instant the button goes down, so every strike reaches its
  // target within 60 ms: there is no wind-up to wait through, and the blade is where
  // the hit was when the sound and the marker arrive.
  //
  // The base rig calls `rig._foKn(dt)` once a frame (bundle patch P41) and adds the six
  // numbers it returns to its own pose: x, y, z of the fist (m; +x right, +y up, -z
  // forward) and pitch, yaw, roll about the fist (rad; + = tip up, to the left, top to
  // the left). The rig's own slash / draw / inspect motion for the knife is switched off.
  var PI = Math.PI, D2R = PI / 180;
  function clamp01(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }
  function ease(t) { t = clamp01(t); return t * t * (3 - 2 * t); }
  function seg(t, a, b) { return clamp01((t - a) / (b - a)); }
  var EASE = {
    lin: function (t) { return t; },
    io: ease,
    out: function (t) { return 1 - Math.pow(1 - t, 3); },
    "in": function (t) { return t * t; },
    snap: function (t) { return 1 - Math.pow(1 - t, 4); },   // a strike: most of the way in the first third
    back: function (t) { var c = 1.4; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); } // overshoot, then settle
  };
  var Z6 = [0, 0, 0, 0, 0, 0];
  // a move is a list of keys: [time (s), [x, y, z (m), pitch, yaw, roll (deg)], ease into the key]
  function evalKeys(from, keys, t, out) {
    var pt = 0, prev = from, j;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (t < k[0]) { var u = EASE[k[2] || "io"](clamp01((t - pt) / Math.max(1e-4, k[0] - pt))); for (j = 0; j < 6; j++) out[j] = prev[j] + (k[1][j] - prev[j]) * u; return false; }
      pt = k[0]; prev = k[1];
    }
    for (j = 0; j < 6; j++) out[j] = prev[j];
    return true;
  }
  // contact = when the blade is at the target; stop = how long it stays there on a hit (hit-stop)
  var MOVES = {
    // forehand: from the right shoulder across to the left, the blade laying over as it goes
    lightA: { contact: 0.05, stop: 0.05, shake: 0.2, fov: 0.5, keys: [
      [0.022, [0.04, 0.04, 0.02, 6, -28, -18], "out"],
      [0.085, [-0.14, 0.03, -0.09, -11, 50, 42], "lin"],
      [0.17, [-0.17, 0.02, -0.06, -12, 57, 50], "out"],
      [0.33, [-0.16, 0.02, -0.05, -11, 53, 46], "io"],
      [0.56, Z6, "io"]] },
    // backhand: back from the left shoulder down to the right; with the forehand it draws an X
    lightB: { contact: 0.05, stop: 0.045, shake: 0.18, fov: 0.45, keys: [
      [0.028, [-0.18, 0.06, -0.03, -6, 58, 50], "out"],
      [0.09, [0.06, 0.02, -0.08, 0, -30, -22], "lin"],
      [0.17, [0.09, 0.0, -0.05, -2, -40, -32], "out"],
      [0.3, [0.08, 0.0, -0.04, -2, -36, -28], "io"],
      [0.54, Z6, "io"]] },
    // stab: a short pull back, the arm drives the point straight in, holds, turns it and pulls out
    heavy: { contact: 0.06, stop: 0.09, shake: 0.42, fov: 1.1, keys: [
      [0.03, [0.03, 0.03, 0.07, 8, -8, -10], "out"],
      [0.1, [-0.1, 0.05, -0.3, -18, 30, 25], "out"],
      [0.24, [-0.105, 0.052, -0.31, -19, 31, 27], "io"],
      [0.36, [-0.09, 0.05, -0.24, -22, 26, -5], "io"],
      [0.56, [0.03, -0.03, 0.05, -8, -5, 8], "io"],
      [0.86, Z6, "io"]] },
    // karambit heavy: a hook that comes up from below
    hook: { contact: 0.06, stop: 0.09, shake: 0.42, fov: 1.1, keys: [
      [0.03, [0.03, -0.07, 0.03, -22, -6, 12], "out"],
      [0.1, [-0.1, 0.08, -0.18, 18, 30, 18], "lin"],
      [0.22, [-0.12, 0.12, -0.16, 25, 35, 20], "out"],
      [0.34, [-0.115, 0.11, -0.14, 23, 33, 24], "io"],
      [0.56, [0.03, -0.02, 0.04, -6, -4, 6], "io"],
      [0.86, Z6, "io"]] },
    // draw: up from the right hip with a roll, a little past the rest pose and back
    draw: { from: [0.07, -0.2, 0.09, -48, -16, 44], keys: [
      [0.22, [-0.008, 0.012, -0.02, 6, 3, -6], "out"],
      [0.36, Z6, "io"]] },
    // inspect: lift it and show the flat of the blade, stand it up, play with it, put it back
    inspect: { keys: [
      [0.34, [-0.08, 0.06, -0.02, 10, 45, 20], "io"],
      [1.2, [-0.085, 0.065, -0.02, 12, 48, 24], "io"],
      [1.52, [-0.1, 0.02, 0, 40, 10, 0], "io"],
      [2.3, [-0.1, 0.025, 0, 42, 13, -4], "io"],
      [2.56, [-0.06, 0.03, -0.01, 12, 10, 14], "io"],
      [3.1, [-0.055, 0.03, -0.01, 12, 10, 12], "io"],
      [3.5, Z6, "io"]] }
  };
  function moveDur(m) { return m.keys[m.keys.length - 1][0]; }
  var F = { cur: null, pose: [0, 0, 0, 0, 0, 0], out: [0, 0, 0, 0, 0, 0], stop: 0, jolt: [0, 0, 0, 0, 0, 0], lastLight: -9, lastFire: -9, flip: 1, clock: 0,
    part: null, q: { blade: 0, h2: 0, spin: 0, toss: 0, hop: 0 }, settle: null };
  function sfx(name, rate, db, delay) { try { M.ctx.modules.audio.engine.play(name, { rate: rate, db: db, delay: delay || 0 }); } catch (e) {} }
  function camPunch(shake, fov) { try { var c = M.ctx.modules.weaponFx.cam; if (c && c.fire) c.fire(shake, fov, 1); } catch (e) {} }
  function begin(name, move, extra) {
    F.cur = { name: name, from: F.pose.slice(), keys: move.keys, t: 0, move: move, contact: move.contact, fired: false, hit: null, back: false };
    if (extra) for (var k in extra) F.cur[k] = extra[k];
    return F.cur;
  }
  function startDraw() {
    var m = MOVES.draw; for (var j = 0; j < 6; j++) F.pose[j] = m.from[j];
    begin("draw", m); F.stop = 0;
    F.part = { kind: "draw", t: 0, dur: S.cur.id === "butterfly" ? 0.44 : S.cur.id === "karambit" ? 0.4 : 0.3, click: false, rate: 1 };
    F.settle = null;
    sfx("knife_swing", S.cur.id === "stock" ? 1.9 : 1.6, S.cur.id === "stock" ? -20 : -16);
  }
  function startInspect() {
    begin("inspect", MOVES.inspect);
    F.part = { kind: "inspect", t: 0, dur: moveDur(MOVES.inspect), click: 0, rate: 1 };
    F.settle = null;
  }
  // an attack ends whatever the knife was doing: a draw is finished in a hurry, an inspect is dropped
  function cutPart() {
    if (!F.part) return;
    if (F.part.kind === "draw") { F.part.rate = 3; return; }
    F.part = null; F.settle = { t: 0, dur: 0.09, from: { blade: F.q.blade, h2: F.q.h2, spin: F.q.spin, toss: F.q.toss, hop: F.q.hop } };
  }
  function startSwing(e) {
    var tr = e.traces && e.traces[0], hit = tr && tr.hit === "player" ? "player" : tr && tr.hit === "world" ? "world" : null, back = !!(tr && tr.backstab);
    // a predicted swing and the host's word for the same swing: the second one only corrects what was hit
    if (F.cur && F.cur.swing && F.clock - F.lastFire < 0.14) { if (!F.cur.fired) { F.cur.hit = hit; F.cur.back = back; } return; }
    F.lastFire = F.clock;
    cutPart();
    var name;
    if (e.heavy) name = S.cur.id === "karambit" ? "hook" : "heavy";
    else {
      // The backhand is the way back from a forehand: it is played only while the hand is still out
      // to the left. From rest (after a pause, which is also when the sim gives the stronger first
      // hit) the cut is always the forehand.
      name = F.flip < 0 && F.pose[0] < -0.03 && F.clock - F.lastLight < 0.8 ? "lightB" : "lightA";
      F.flip = name === "lightA" ? -1 : 1; F.lastLight = F.clock;
    }
    F.stop = 0;
    begin(name, MOVES[name], { swing: true, hit: hit, back: back, heavy: !!e.heavy });
    // the white arc the base game draws for a cut leans the way this cut goes (it flips the sign itself before drawing)
    if (!e.heavy) { try { M.ctx.modules.weaponFx.slashDir = name === "lightA" ? -1 : 1; } catch (x) {} }
  }
  // the blade is at the target
  function impact(c) {
    var m = c.move, j = F.jolt, r = function (a) { return (Math.random() * 2 - 1) * a; };
    if (c.hit === "player") {
      var k = c.back ? 1.5 : 1;
      F.stop = m.stop * k;
      camPunch(m.shake * k, m.fov * k);
      j[0] += r(0.006); j[1] += r(0.006); j[2] += 0.012 * k; j[3] += r(2) * D2R; j[5] += r(5) * D2R * k;
      if (c.back) sfx("knife_stab", 0.72, -5, 0.02);        // a deeper second thud for a backstab
      try { if (root.navigator && root.navigator.vibrate && "ontouchstart" in root) root.navigator.vibrate(c.heavy ? 28 : 14); } catch (e) {}
    } else if (c.hit === "world") {                          // the blade bounces off: back the way it came, then home
      var wind = m.keys[0][1], p = F.pose, mid = [];
      for (var i = 0; i < 6; i++) mid[i] = p[i] + (wind[i] - p[i]) * 0.55;
      mid[2] += 0.035;
      c.from = p.slice(); c.t = 0; c.contact = null;
      c.keys = [[0.075, mid, "out"], [0.34, Z6, "io"]];
      camPunch(m.shake * 0.5, 0);
      j[0] += r(0.008); j[1] += r(0.008); j[2] += 0.02; j[3] += r(3) * D2R; j[4] += r(3) * D2R; j[5] += r(7) * D2R;
    }
  }
  // called by the rig every frame while it builds its pose (`this` is the rig)
  function offsets(dt) {
    var r = this, o = F.out, p = F.pose, j;
    if (r.itemKey !== "knife" || !S.cur) { F.cur = null; F.stop = 0; for (j = 0; j < 6; j++) p[j] = F.jolt[j] = 0; return null; }
    if (r.inspectT >= 0) { r.inspectT = -1; if (!F.cur) startInspect(); } // the base game's own inspect request
    r.slashT = -1; r.drawUntil = 0;
    dt = Math.max(0, Math.min(0.1, dt || 0));
    F.clock += dt;
    if (S.pose && MOVES[S.pose.kind]) { // a fixed moment of a move, for previews
      var pm = MOVES[S.pose.kind];
      evalKeys(pm.from || Z6, pm.keys, S.pose.u * moveDur(pm), p);
    } else {
      var c = F.cur, step = dt;
      if (c) {
        if (F.stop > 0) { var s = Math.min(F.stop, step); F.stop -= s; step -= s; }
        c.t += step;
        if (c.contact != null && !c.fired && c.t >= c.contact) { c.fired = true; c.t = c.contact; evalKeys(c.from, c.keys, c.t, p); impact(c); }
        if (evalKeys(c.from, c.keys, c.t, p)) F.cur = null;
      } else { var d = Math.exp(-dt * 20); for (j = 0; j < 6; j++) p[j] *= d; }
    }
    var jd = Math.exp(-dt * 26);
    for (j = 0; j < 6; j++) { F.jolt[j] *= jd; o[j] = (j < 3 ? p[j] : p[j] * D2R) + F.jolt[j]; }
    return o;
  }
  function hookRig(r) {
    if (r._foKn === offsets) return;
    r._foKn = offsets;
    var fire = r.onFire, show = r.show;
    r.onFire = function (e, def) {
      var out = fire.apply(this, arguments);
      if (e && e.melee && this.itemKey === "knife" && S.cur) { this.slashT = -1; try { startSwing(e); } catch (x) {} }
      return out;
    };
    r.show = function (key, now, drawTime) {
      var out = show.apply(this, arguments);
      F.cur = null; F.stop = 0; F.part = null; F.settle = null; for (var j = 0; j < 6; j++) F.pose[j] = F.jolt[j] = 0;
      F.q.blade = F.q.h2 = F.q.spin = F.q.toss = F.q.hop = 0;
      if (key === "knife" && S.cur) { this.drawUntil = 0; if (drawTime > 0) { try { startDraw(); } catch (x) {} } }
      return out;
    };
  }

  // The moving parts. q = { blade, h2 } for the butterfly (blade against the held handle and
  // free handle against the blade; PI, PI is shut, 0, 0 is open), spin for the karambit
  // (turns about its finger ring), toss / hop for the service knife.
  function parts(kind, u, q) {
    var id = S.cur.id, w, k;
    q.blade = q.h2 = q.spin = q.toss = q.hop = 0;
    if (kind === "draw") {
      if (id === "butterfly") { // flick open: the free handle swings all the way round, the blade follows and snaps in
        q.h2 = PI * (1 - ease(seg(u, 0.0, 0.5))) - 0.5 * Math.sin(seg(u, 0.5, 1) * PI) * (1 - seg(u, 0.5, 1));
        q.blade = PI * (1 - ease(seg(u, 0.18, 0.72)));
      } else if (id === "karambit") q.spin = -2 * PI * (1 - EASE.out(u));
      else q.toss = -PI * (1 - EASE.out(seg(u, 0, 0.8)));       // half a turn about its length on the way up
    } else if (kind === "inspect") {
      if (id === "butterfly") {
        // shown open; shut and open again with the free handle making a full turn as it is turned over; fanned twice at the end
        w = seg(u, 0.36, 0.5); k = Math.sin(ease(w) * PI);
        q.blade = PI * k; q.h2 = PI * k + 2 * PI * ease(seg(u, 0.37, 0.49));
        if (u > 0.62) { w = seg(u, 0.64, 0.9); var w2 = (w * 2) % 1; k = w >= 1 ? 0 : Math.sin(ease(seg(w2, 0.04, 0.96)) * PI); q.blade = PI * k; q.h2 = PI * k + (w >= 1 ? 0 : 2 * PI * ease(seg(w2, 0.1, 0.9))); }
      } else if (id === "karambit") {
        // one lazy turn on the finger as it is turned over, then three fast ones and a catch
        q.spin = 2 * PI * ease(seg(u, 0.36, 0.5)) + 2 * PI * 3 * EASE.io(seg(u, 0.66, 0.9));
      } else {
        // turned in the fingers as it is turned over, then tossed: one and a half turns, caught by the handle
        w = seg(u, 0.67, 0.89);
        q.toss = 2 * PI * ease(seg(u, 0.38, 0.48)) + 2 * PI * ease(w);
        q.hop = 0.05 * Math.sin(w * PI);
      }
    }
    return q;
  }
  function near0(a) { return a - 2 * PI * Math.round(a / (2 * PI)); }
  function update(dt) {
    var r = rig(); if (!r || !S.cur) return;
    patchRig(false);
    hookRig(r);
    // F inspects. The base game's own check compares a time stamp with 0 and so refuses
    // after the first weapon switch of a match; the request is taken here instead, for
    // every weapon, once the draw is over.
    if (r.itemKey !== S.heldKey) { S.heldKey = r.itemKey; S.heldT = 0; } else S.heldT = (S.heldT || 0) + dt;
    var hud = M.ctx.hud;
    if (S.want > 0 && hud && (hud.buyOpen || hud.paused)) S.want = 0;
    if (S.want > 0) { // the request waits up to a second for the draw to finish
      S.want -= dt;
      if (r.itemKey === "knife") {
        if (F.cur && F.cur.name === "inspect") S.want = 0;
        else if (!F.cur && r.item) { startInspect(); S.want = 0; }
      } else if (r.inspectT >= 0) S.want = 0;
      else if (r.item && S.heldT >= 0.55) { r.inspectT = 0; S.want = 0; }
    }
    var it = r.items && r.items.knife, on = r.itemKey === "knife" && it;
    if (!on) return;
    var q = F.q, P = F.part, kind = "idle", u = 1;
    if (S.pose) { kind = S.pose.kind; u = S.pose.u; parts(kind, u, q); }
    else if (P) {
      var before = P.t / P.dur;
      P.t += dt * P.rate; u = P.t / P.dur; kind = P.kind;
      if (u >= 1) { F.part = null; parts("idle", 1, q); }
      else {
        parts(kind, u, q);
        // the sounds of the moving parts
        if (S.cur.id === "butterfly") {
          if (kind === "draw" && before < 0.7 && u >= 0.7) sfx("knife_swing", 2.3, -13);
          if (kind === "inspect") [0.47, 0.76, 0.89].forEach(function (m) { if (before < m && u >= m) sfx("knife_swing", 2.3, -14); });
        } else if (S.cur.id === "karambit") {
          if (kind === "inspect" && before < 0.68 && u >= 0.68) sfx("knife_swing", 1.5, -15);
        } else if (kind === "inspect" && before < 0.68 && u >= 0.68) sfx("knife_swing", 1.25, -17);
      }
    } else if (F.settle) { // parts go home after an interrupted inspect
      var st = F.settle; st.t += dt; var e = ease(st.t / st.dur);
      for (var n in st.from) q[n] = n === "hop" ? st.from[n] * (1 - e) : near0(st.from[n]) * (1 - e);
      if (st.t >= st.dur) { F.settle = null; parts("idle", 1, q); }
    } else parts("idle", 1, q);
    if (S.cur.id === "butterfly" && it._fmParts) { it._fmParts.blade.rotation.x = -q.blade; it._fmParts.h2.rotation.x = -q.h2; }
    else if (S.cur.id === "karambit") { // about the finger ring
      var cz = KR.ring[0], cy = KR.ring[1], cs = Math.cos(q.spin), sn = Math.sin(q.spin);
      it.mesh.rotation.x = q.spin;
      it.mesh.position.set(0, cy - (cy * cs - cz * sn), cz - (cy * sn + cz * cs));
    } else if (S.cur.id === "stock") {
      it.mesh.rotation.z = q.toss;
      it.mesh.position.set(0, 0, q.hop);
    }
  }
  // ask for an inspect from outside (the touch pad: tapping the slot that is already out)
  function inspect() { S.want = 1; }

  // ---- shop (shown inside the wardrobe) ------------------------------------------------
  // a guest buys at once (true / false). An account's shells are the server's: use purchase().
  function buy(id) {
    var k = byId[id]; if (!k || owned(id)) return false;
    if (!M.wallet.spend(k.price)) { if (!M.wallet.server()) M.toast(M.fmt(T("弹壳不够，还差 {n}", "Not enough shells, {n} short"), { n: k.price - M.data.shells })); return false; }
    M.data.knives = (M.data.knives || []).concat([id]); M.save(); M.sfx("buy_ok");
    return true;
  }
  // resolves to true when the knife is owned afterwards
  function purchase(id) {
    var k = byId[id]; if (!k) return Promise.resolve(false);
    if (owned(id)) return Promise.resolve(true);
    if (!M.wallet.server()) return Promise.resolve(buy(id));
    return M.wallet.buy("knife", id, k.price).then(function (r) {
      if (!r.ok) { M.toast(r.msg); return false; }
      M.sfx("buy_ok");
      return true;
    });
  }
  function equip(id) { if (!owned(id)) return false; M.data.knife = id; M.save(); apply(); return true; }
  function panel() {
    var cur = current().id;
    return "<h2 style='margin-top:22px'>" + T("刀", "Knives") + "<small>KNIVES</small></h2>" +
      "<p>" + T("换一把刀只换外形和动作，伤害、距离、速度都一样。拿着刀按 [F] 可以把玩。", "A different knife changes looks and motion only; damage, reach and speed stay the same. Hold the knife and press [F] to play with it.").replace(/\[F\]/g, "<b style='color:#FFD166'>F</b>") + "</p>" +
      "<div class='fm-row'>" + KNIVES.map(function (k) {
        var have = owned(k.id), on = cur === k.id;
        return "<button class='fm-btn' data-knife='" + k.id + "' style='min-width:150px;text-align:left;" + (on ? "outline:3px solid #2FE0CF;" : "") + "'>" + M.esc(T(k.zh, k.en)) +
          "<br><small style='opacity:.7;font-weight:500;letter-spacing:.04em'>" + (on ? T("使用中", "equipped") : have ? T("已拥有 · 点击使用", "owned · click to use") : k.price + " " + T("弹壳", "shells")) + "</small></button>";
      }).join("") + "</div>";
  }
  function click(id) { if (!byId[id]) return Promise.resolve(false); return purchase(id).then(function (got) { return got ? equip(id) : false; }); }

  M.knife = { KNIVES: KNIVES, apply: apply, inspect: inspect, equip: equip, buy: buy, purchase: purchase, owned: owned, current: current, panel: panel, click: click, state: S, feel: F, MOVES: MOVES, evalKeys: evalKeys, parts: parts,
    models: { butterfly: butterfly, karambit: karambit } };
  // a key event, not a per-frame poll: a quick tap must not be missed on a slow frame
  if (root.document && root.document.addEventListener) root.document.addEventListener("keydown", function (e) {
    if (e.code !== "KeyF" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    var t = e.target; if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
    if (M.ctx && M.ctx.game && M.ctx.game.inMatch) S.want = 1;
  });
  M.register({ install: function () { setTimeout(apply, 0); }, onMatchStart: function () { apply(); F.cur = null; F.part = null; F.settle = null; F.lastLight = -9; }, update: function (dt) { update(dt); } });
})(typeof globalThis !== "undefined" ? globalThis : window);
