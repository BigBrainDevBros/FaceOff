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
 * Hand. The first-person arms have no finger bones and their right hand is a half-open
 * glove, so while a knife is out this file closes it into a fist round the handle (see
 * "the hand" below) and holds the knife the way a person does: hammer grip, wrist nearly
 * straight, blade up and leaning forward.
 *
 * Motion. Every knife motion in first person is played here (see "motion" below) on a
 * smooth curve through a few key poses: the draw, a forehand and a backhand cut that
 * alternate, the stab (a rising hook for the karambit), what the blade does when it meets
 * a body (it stays in for a moment, the camera takes a knock) or a wall (it bounces
 * back), and the F inspect: both flats of the blade, then the fingers settle their grip
 * (service knife), the knife swings round the index finger by its ring (karambit) or the
 * free handle fans (butterfly). The base game's slash, draw and inspect motion for the
 * knife are switched off. This file also takes the F key itself for every weapon, because
 * the base game's inspect stops working after the first weapon switch (see update).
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

  // id, names, price, model builder, hold (how the handle sits in the fist) and view pose
  //   hold: guard = z of the model where the handle ends and the index finger stops,
  //         lean = degrees the blade leans forward from square to the forearm,
  //         twist = degrees the knife is turned about its own length, dy / dn = fine offsets (m)
  //   view: hand = where the wrist is in view space, pitch / yaw / roll of the knife (degrees)
  var KNIVES = [
    { id: "stock", zh: "制式刀", en: "Service knife", price: 0, build: null,
      hold: { guard: 0.047, lean: 30, twist: 0, dy: 0, dn: 0 }, view: { hand: [0.23, -0.22, -0.5], pitch: -80.3, yaw: 85.4, roll: -69.6, converge: 6 } },
    { id: "karambit", zh: "爪子刀", en: "Karambit", price: 600, build: function () { return karambit(paint(0x23262d, 0.75)); },
      hold: { guard: 0.045, lean: 30, twist: 0, dy: 0, dn: 0 }, view: { hand: [0.23, -0.22, -0.5], pitch: -80.3, yaw: 85.4, roll: -69.6, converge: 6 } },
    { id: "butterfly", zh: "蝴蝶刀", en: "Butterfly knife", price: 900, build: function () { return butterfly(paint(0x2f3a4d, 0.55)); },
      hold: { guard: 0.055, lean: 30, twist: 0, dy: 0, dn: 0 }, view: { hand: [0.23, -0.22, -0.5], pitch: -80.3, yaw: 85.4, roll: -69.6, converge: 6 } }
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

  // ---- the hand ---------------------------------------------------------------------
  // The first-person arms are one skinned model with no finger bones: its right hand is a
  // half-open glove made to sit behind a pistol. Around a knife that is not a hand holding
  // anything, so while the knife is out the glove is closed into a fist: every finger
  // vertex is moved from the finger's own centre line onto a new one that bends at the
  // knuckle and wraps round the handle, the thumb is turned in against the fist, and the
  // knife is put where the fingers close (hammer grip: handle across the palm, blade out
  // past the index finger, edge forward). The original vertices come back with any other
  // weapon. All numbers are in the hand bone's own frame: y runs from the wrist to the
  // knuckles; A runs across the knuckles (index towards little finger), N out of the palm.
  var HAND = { A: [0.638, 0, 0.770], N: [0.770, 0, -0.638], y0: 0.098, n0: -0.004, bend: 60 * Math.PI / 180, l1: 0.014, ls: 0.004, rho: 0.024,
    fingers: [[-0.058, -0.024], [-0.024, 0.001], [0.001, 0.027], [0.027, 0.06]], index: -0.06,
    thumb: { base: [-0.05, 0.045, 0.02], from: [0, 0.37, 0.93], to: [0.70, 0.50, 0.51] } };
  function smooth(e0, e1, x) { var t = (x - e0) / (e1 - e0); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }
  // the new centre line of a finger: where it is (y, n) and which way it points, s metres from the
  // knuckle. c is how far the finger is closed: 1 = round the handle, 0 = straight out.
  function fingerPath(s, n0, out, c) {
    var H = HAND, b = H.bend * (c == null ? 1 : c), k3 = (c == null ? 1 : c) / H.rho, y, n, ph;
    var s1 = Math.min(Math.max(s, 0), H.l1), s2 = Math.min(Math.max(s - H.l1, 0), H.ls), s3 = Math.max(s - H.l1 - H.ls, 0);
    if (b < 1e-4) { y = s1; n = 0; ph = 0; } else { var k1 = b / H.l1; ph = k1 * s1; y = Math.sin(ph) / k1; n = (1 - Math.cos(ph)) / k1; }
    y += s2 * Math.cos(b); n += s2 * Math.sin(b);
    if (k3 < 1e-3) { y += s3 * Math.cos(b); n += s3 * Math.sin(b); }
    else { var p3 = s3 * k3; y += (Math.sin(b + p3) - Math.sin(b)) / k3; n += (Math.cos(b) - Math.cos(b + p3)) / k3; if (s > H.l1 + H.ls) ph = b + p3; }
    if (s > H.l1 && s <= H.l1 + H.ls) ph = b;
    out[0] = H.y0 + y; out[1] = n0 + n; out[2] = ph;
    return out;
  }
  // the line the closed fingers go round: (y, n) of its middle
  function wrapCentre() { var o = fingerPath(HAND.l1 + HAND.ls, HAND.n0, []); return [o[0] - HAND.rho * Math.sin(HAND.bend), o[1] + HAND.rho * Math.cos(HAND.bend)]; }
  function fit2(xs, ys) { // least squares y = c0 + c1 x + c2 x^2
    var n = xs.length, s = [0, 0, 0, 0, 0], t = [0, 0, 0], i, x, x0 = xs[0];
    for (i = 0; i < n; i++) { x = xs[i] - x0; s[0] += 1; s[1] += x; s[2] += x * x; s[3] += x * x * x; s[4] += x * x * x * x; t[0] += ys[i]; t[1] += ys[i] * x; t[2] += ys[i] * x * x; }
    var a = s[0], b = s[1], c = s[2], d = s[2], e = s[3], f = s[4], det = a * (d * f - e * e) - b * (b * f - e * c) + c * (b * e - d * c);
    if (Math.abs(det) < 1e-18) return null;
    var c0 = (t[0] * (d * f - e * e) - b * (t[1] * f - e * t[2]) + c * (t[1] * e - d * t[2])) / det;
    var c1 = (a * (t[1] * f - t[2] * e) - t[0] * (b * f - e * c) + c * (b * t[2] - t[1] * c)) / det;
    var c2 = (a * (d * t[2] - e * t[1]) - b * (b * t[2] - t[1] * c) + t[0] * (b * e - d * c)) / det;
    return { x0: x0, c: [c0, c1, c2] };
  }
  // read the hand once for this model: which vertices are fingers and thumb, and where each one sits
  // on its finger (how far along, how far off the centre line)
  function fistFor(r) {
    if (r._fmFist !== undefined) return r._fmFist;
    r._fmFist = null;
    try {
      var T3 = M.ctx.THREE, mesh = r.mesh, sk = mesh && mesh.skeleton, bi = -1, i, j, k;
      if (!sk) return null;
      for (i = 0; i < sk.bones.length; i++) if (sk.bones[i].name === "RightHand") bi = i;
      if (bi < 0) return null;
      mesh.geometry = mesh.geometry.clone();                   // the edit stays with the first-person arms
      var g = mesh.geometry, P = g.attributes.position, Nn = g.attributes.normal, SI = g.attributes.skinIndex, SW = g.attributes.skinWeight;
      var toL = sk.boneInverses[bi].clone().multiply(mesh.bindMatrix), toB = toL.clone().invert(), v = new T3.Vector3(), H = HAND, A = H.A, N = H.N;
      var ids = [], loc = [];
      for (i = 0; i < P.count; i++) {
        var w = 0; for (k = 0; k < 4; k++) if (SI.getComponent(i, k) === bi) w += SW.getComponent(i, k);
        if (w < 0.9) continue;
        v.fromBufferAttribute(P, i).applyMatrix4(toL);
        ids.push(i); loc.push([v.x * A[0] + v.z * A[2], v.y, v.x * N[0] + v.z * N[2]]);
      }
      if (ids.length < 500) return null;
      var n = ids.length, kind = new Int8Array(n), par = new Float32Array(n * 5), nrm = new Float32Array(n * 3), keep = [], rotL = new T3.Matrix3().setFromMatrix4(toL), nl = new T3.Vector3();
      for (i = 0; i < n; i++) kind[i] = -1;
      H.fingers.forEach(function (fr, fi) {
        var mine = [], ymax = 0;
        for (i = 0; i < n; i++) if (loc[i][0] >= fr[0] && loc[i][0] < fr[1] && loc[i][1] > H.y0) { mine.push(i); if (loc[i][1] > ymax) ymax = loc[i][1]; }
        if (mine.length < 10) return;
        var B = 8, lo = [], hi = [], cy = [], cnt = [];
        for (k = 0; k < B; k++) { lo.push(9); hi.push(-9); cy.push(0); cnt.push(0); }
        mine.forEach(function (q) { var b = Math.min(B - 1, Math.floor((loc[q][1] - H.y0) / (ymax - H.y0 + 1e-9) * B)); cnt[b]++; cy[b] += loc[q][1]; if (loc[q][2] < lo[b]) lo[b] = loc[q][2]; if (loc[q][2] > hi[b]) hi[b] = loc[q][2]; });
        var xs = [], ys = [];
        for (k = 0; k < B; k++) if (cnt[k] >= 4) { xs.push(cy[k] / cnt[k]); ys.push((lo[k] + hi[k]) / 2); }
        var f = xs.length >= 3 ? fit2(xs, ys) : null; if (!f) return;
        var pc = function (y) { var x = y - f.x0; return f.c[0] + f.c[1] * x + f.c[2] * x * x; }, dp = function (y) { return f.c[1] + 2 * f.c[2] * (y - f.x0); };
        var TB = 48, ty = [], ts = [0];                         // arc length along the old centre line
        for (k = 0; k <= TB; k++) { ty.push(H.y0 + (ymax + 0.002 - H.y0) * k / TB); if (k) ts.push(ts[k - 1] + Math.sqrt(1 + Math.pow(dp((ty[k] + ty[k - 1]) / 2), 2)) * (ty[k] - ty[k - 1])); }
        var n0 = pc(H.y0);
        mine.forEach(function (q) {
          var y = loc[q][1], u = (y - H.y0) / (ymax + 0.002 - H.y0) * TB, ui = Math.min(TB - 1, Math.floor(u));
          var s0 = ts[ui] + (ts[ui + 1] - ts[ui]) * (u - ui), phOld = Math.atan(dp(y)), off = loc[q][2] - pc(y);
          kind[q] = fi; par[q * 5] = s0 + off * Math.sin(phOld); par[q * 5 + 1] = off * Math.cos(phOld); par[q * 5 + 2] = phOld; par[q * 5 + 3] = n0; par[q * 5 + 4] = smooth(0, 0.006, y - H.y0);
        });
      });
      var moved = 0;
      for (i = 0; i < n; i++) {
        var L = loc[i];
        if (kind[i] < 0 && L[2] > 0.016 && L[1] < 0.092 && L[1] > 0.01 && L[0] < -0.025) { kind[i] = 4; par[i * 5] = smooth(0.016, 0.034, L[2]); }
        if (kind[i] < 0) continue;
        j = ids[i]; moved++;
        nl.set(Nn.getX(j), Nn.getY(j), Nn.getZ(j)).applyMatrix3(rotL).normalize();
        nrm[i * 3] = nl.x * A[0] + nl.z * A[2]; nrm[i * 3 + 1] = nl.y; nrm[i * 3 + 2] = nl.x * N[0] + nl.z * N[2];
        keep.push(i);
      }
      if (moved < 200) return null;
      var open = new Float32Array(keep.length * 6);
      keep.forEach(function (q, m) { j = ids[q]; open[m * 6] = P.getX(j); open[m * 6 + 1] = P.getY(j); open[m * 6 + 2] = P.getZ(j); open[m * 6 + 3] = Nn.getX(j); open[m * 6 + 4] = Nn.getY(j); open[m * 6 + 5] = Nn.getZ(j); });
      r._fmFist = { ids: ids, keep: keep, loc: loc, kind: kind, par: par, nrm: nrm, open: open, toB: toB, rotB: new T3.Matrix3().setFromMatrix4(toB), state: "open", moved: moved };
    } catch (e) { r._fmFist = null; }
    return r._fmFist;
  }
  // Shape the glove. curl = null: the model as it came (any other weapon). Otherwise how far each
  // of the four fingers (index first) and the thumb are closed, 0..1.
  function fist(r, curl) {
    var f = fistFor(r); if (!f) return;
    var key = curl ? curl.map(function (c) { return Math.round(c * 50); }).join(",") : "open";
    if (f.state === key) return;
    f.state = key;
    var T3 = M.ctx.THREE, g = r.mesh.geometry, P = g.attributes.position, Nn = g.attributes.normal, ids = f.ids, keep = f.keep, m, q, j;
    if (!curl) {
      for (m = 0; m < keep.length; m++) { j = ids[keep[m]]; P.setXYZ(j, f.open[m * 6], f.open[m * 6 + 1], f.open[m * 6 + 2]); Nn.setXYZ(j, f.open[m * 6 + 3], f.open[m * 6 + 4], f.open[m * 6 + 5]); }
    } else {
      var H = HAND, A = H.A, N = H.N, v = f._v || (f._v = new T3.Vector3()), o3 = [], tb = H.thumb, par = f.par, nrm = f.nrm;
      var d0 = new T3.Vector3().fromArray(tb.from).normalize(), d1 = new T3.Vector3().fromArray(tb.to).normalize(), ax = new T3.Vector3().crossVectors(d0, d1), ang = Math.atan2(ax.length(), d0.dot(d1)) * curl[4], qt = new T3.Quaternion();
      ax.normalize();
      for (m = 0; m < keep.length; m++) {
        q = keep[m]; j = ids[q];
        var L = f.loc[q], la, ly, ln, na = nrm[q * 3], ny = nrm[q * 3 + 1], nq = nrm[q * 3 + 2];
        if (f.kind[q] < 4) {
          var o = fingerPath(par[q * 5], par[q * 5 + 3], o3, curl[f.kind[q]]), h = par[q * 5 + 1], wq = par[q * 5 + 4], turn = (o[2] - par[q * 5 + 2]) * wq;
          la = L[0]; ly = L[1] + (o[0] - h * Math.sin(o[2]) - L[1]) * wq; ln = L[2] + (o[1] + h * Math.cos(o[2]) - L[2]) * wq;
          var c = Math.cos(turn), sn = Math.sin(turn), y2 = ny * c - nq * sn; nq = ny * sn + nq * c; ny = y2;
        } else {
          qt.setFromAxisAngle(ax, ang * par[q * 5]);
          v.set(L[0] - tb.base[0], L[1] - tb.base[1], L[2] - tb.base[2]).applyQuaternion(qt); la = v.x + tb.base[0]; ly = v.y + tb.base[1]; ln = v.z + tb.base[2];
          v.set(na, ny, nq).applyQuaternion(qt); na = v.x; ny = v.y; nq = v.z;
        }
        v.set(la * A[0] + ln * N[0], ly, la * A[2] + ln * N[2]).applyMatrix4(f.toB); P.setXYZ(j, v.x, v.y, v.z);
        v.set(na * A[0] + nq * N[0], ny, na * A[2] + nq * N[2]).applyMatrix3(f.rotB).normalize(); Nn.setXYZ(j, v.x, v.y, v.z);
      }
    }
    P.needsUpdate = true; Nn.needsUpdate = true;
  }
  // where the knife sits in the hand bone's frame: its handle on the line the fingers close around
  function socketFor(k) {
    var T3 = M.ctx.THREE, H = HAND, h = k.hold, L = h.lean * Math.PI / 180, c = wrapCentre();
    var A = new T3.Vector3().fromArray(H.A), N = new T3.Vector3().fromArray(H.N), Y = new T3.Vector3(0, 1, 0);
    var t = A.clone().multiplyScalar(-Math.cos(L)).addScaledVector(Y, Math.sin(L));          // towards the tip
    var e = Y.clone().multiplyScalar(Math.cos(L)).addScaledVector(A, Math.sin(L));           // the way the edge faces: with the knuckles
    var yAx = e.clone().negate(), xAx = new T3.Vector3().crossVectors(yAx, t);
    if (h.twist) { var q = new T3.Quaternion().setFromAxisAngle(t, h.twist * Math.PI / 180); yAx.applyQuaternion(q); xAx.applyQuaternion(q); }
    var mid = Y.clone().multiplyScalar(c[0] + (h.dy || 0)).addScaledVector(N, c[1] + (h.dn || 0));
    var zMid = h.guard + H.index / Math.cos(L);                                              // the model's z at the middle of the fist
    var o = mid.addScaledVector(t, -zMid);
    return new T3.Matrix4().makeBasis(xAx, yAx, t).setPosition(o);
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
    }
    var k = current(), b = k.build ? built(k) : null, g = b ? b.full : S.base.geometry;
    e.geometry = g; e.bbox = g.boundingBox.clone(); e.tris = g.userData.tris || S.base.geometry.userData.tris;
    if (b) e.muzzle = new T3.Vector3(b.tip[0], b.tip[1], b.tip[2]); else e.muzzle = S.base.muzzle.clone();
    var sock = socketFor(k);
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
  // Everything the knife does in the hand is played here: the draw, the two light cuts (a
  // forehand, then a backhand, alternating while the button is held), the heavy stab, what
  // happens when the blade meets a body or a wall, and the inspect.
  //
  // The sim decides a hit the instant the button goes down. The arm still needs a moment
  // to get there: a short cock back (about 45 ms), then the blade is on the target at
  // `contact` (about 0.1 s after the click), which is also when the hit reaction plays.
  //
  // The base rig calls `rig._foKn(dt)` once a frame (bundle patch P41) and adds the six
  // numbers it returns to its own pose: x, y, z of the fist (m; +x right, +y up, -z
  // forward) and pitch, yaw, roll about the fist (rad, about the view's own axes: + = tip
  // up, to the left, top to the left). The rig's own slash / draw / inspect motion for the
  // knife is switched off.
  var PI = Math.PI, D2R = PI / 180;
  function clamp01(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }
  function ease(t) { t = clamp01(t); return t * t * (3 - 2 * t); }
  function seg(t, a, b) { return clamp01((t - a) / (b - a)); }
  var Z6 = [0, 0, 0, 0, 0, 0];
  // A move is a list of keys: [time (s), [x, y, z (m), pitch, yaw, roll (deg)], tangent scale (optional)].
  // The hand goes through the keys on one smooth curve (a Hermite spline with Catmull-Rom tangents), the way
  // an arm moves: it does not stop at a key unless the key says so (scale 0), it rounds a change of
  // direction instead of reversing on the spot, and its path between keys is an arc, not a straight line.
  // j0..j1 = which of the six numbers to work out (the wrist is evaluated a little later than the hand).
  function evalKeys(from, keys, t, out, j0, j1) {
    var n = keys.length, j, i = 0;
    if (j0 == null) { j0 = 0; j1 = 6; }
    if (t >= keys[n - 1][0]) { for (j = j0; j < j1; j++) out[j] = keys[n - 1][1][j]; return true; }
    if (t <= 0) { for (j = j0; j < j1; j++) out[j] = from[j]; return false; }
    while (t >= keys[i][0]) i++;
    var P0 = i ? keys[i - 1][1] : from, T0 = i ? keys[i - 1][0] : 0, P1 = keys[i][1], T1 = keys[i][0];
    var Pm = i > 1 ? keys[i - 2][1] : i === 1 ? from : null, Tm = i > 1 ? keys[i - 2][0] : 0;
    var Pn = i < n - 1 ? keys[i + 1][1] : null, Tn = Pn ? keys[i + 1][0] : 0;
    var s0 = Pm ? (keys[i - 1][2] == null ? 1 : keys[i - 1][2]) : 0, s1 = Pn ? (keys[i][2] == null ? 1 : keys[i][2]) : 0;
    var dt = T1 - T0, u = (t - T0) / dt, u2 = u * u, u3 = u2 * u;
    var h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
    for (j = j0; j < j1; j++) {
      var m0 = s0 ? s0 * (P1[j] - Pm[j]) / (T1 - Tm) : 0, m1 = s1 ? s1 * (Pn[j] - P0[j]) / (Tn - T0) : 0;
      out[j] = h00 * P0[j] + h10 * dt * m0 + h01 * P1[j] + h11 * dt * m1;
    }
    return false;
  }
  // contact = when the blade is at the target (there is a key at that moment); stop = how long it stays
  // there on a hit; lag = how far the turn of the wrist trails the travel of the hand, which is what makes
  // the blade whip through instead of moving as one stiff piece; sway = which way the body leans into it.
  var MOVES = {
    // The hand is turned by the forearm, as a real one is: the blade is laid over by rolling the wrist
    // (pronation) and tipped forward, hardly ever by swinging the fist sideways, so the back of the hand
    // stays towards the eye through a cut and the inside of the fingers is never shown.
    //
    // forehand: a short cock to the right, across to the left as the forearm rolls the blade flat, a
    // moment out on the left, and home in a low loop
    lightA: { contact: 0.095, stop: 0.04, shake: 0.2, fov: 0.5, lag: 0.016, sway: 1, keys: [
      [0.042, [0.04, 0.05, 0.03, 12, -10, -15]],
      [0.095, [-0.09, 0.085, -0.1, -10, 0, 40]],
      [0.15, [-0.2, 0.07, -0.09, -18, 6, 72]],
      [0.25, [-0.27, 0.06, -0.04, -12, 10, 92]],
      [0.38, [-0.26, 0.04, -0.02, -10, 9, 86]],
      [0.52, [-0.11, -0.02, 0.01, -6, 4, 36]],
      [0.66, Z6]] },
    // backhand: from out on the left the knuckles lead back across, the blade coming up as the forearm
    // rolls back; with the forehand it draws an X
    lightB: { contact: 0.095, stop: 0.04, shake: 0.18, fov: 0.45, lag: 0.016, sway: -1, keys: [
      [0.045, [-0.27, 0.08, -0.03, -10, 10, 95]],
      [0.095, [-0.1, 0.085, -0.11, -30, 0, 50]],
      [0.15, [0.03, 0.06, -0.09, -22, -14, 5]],
      [0.25, [0.09, 0.03, -0.04, -4, -36, -28]],
      [0.38, [0.08, 0.01, -0.02, -2, -30, -24]],
      [0.52, [0.03, -0.02, 0.012, -3, -12, -8]],
      [0.64, Z6]] },
    // stab: the elbow comes back, the arm drives the point in at the crosshair and stays on it, turns
    // it, draws it out past the rest pose and settles
    heavy: { contact: 0.11, stop: 0.08, shake: 0.42, fov: 1.1, lag: 0.012, sway: 0, keys: [
      [0.055, [0.03, 0.03, 0.085, 10, -8, -10]],
      [0.11, [-0.1, 0.08, -0.2, -22, 22, 16]],
      [0.16, [-0.15, 0.1, -0.27, -30, 28, 22], 0.5],
      [0.32, [-0.15, 0.095, -0.255, -30, 28, 30]],
      [0.5, [-0.04, 0.02, -0.08, -12, 12, 14]],
      [0.68, [0.025, -0.03, 0.035, -5, -4, 3]],
      [0.92, Z6]] },
    // karambit heavy: a hook that drops, then rips upwards
    hook: { contact: 0.11, stop: 0.08, shake: 0.42, fov: 1.1, lag: 0.016, sway: 1, keys: [
      [0.055, [0.035, -0.06, 0.035, -22, -8, 12]],
      [0.11, [-0.1, 0.06, -0.17, 4, 20, 16]],
      [0.17, [-0.16, 0.16, -0.19, 24, 34, 20], 0.5],
      [0.32, [-0.165, 0.17, -0.16, 26, 36, 26]],
      [0.5, [-0.06, 0.06, -0.03, 10, 14, 10]],
      [0.68, [0.02, -0.03, 0.03, -5, -3, 3]],
      [0.92, Z6]] },
    // draw: up from the right hip with a roll, a little past the rest pose and back
    draw: { lag: 0.02, from: [0.07, -0.2, 0.09, -48, -16, 44], keys: [
      [0.2, [-0.008, 0.014, -0.02, 7, 3, -7]],
      [0.37, Z6]] },
    // inspect: lay it across and look down at one flat of the blade, roll the wrist to see the other,
    // stand it up (where each knife does its own thing, see parts), put it back. The
    // hand never quite holds still (see the drift in offsets).
    inspect: { lag: 0.05, keys: [
      [0.42, [-0.13, 0.11, 0.06, -30, 12, 62], 0.4],
      [1.25, [-0.135, 0.116, 0.06, -27, 15, 66], 0.5],
      [1.65, [-0.12, 0.1, 0.07, -20, 5, -50], 0.4],
      [2.35, [-0.12, 0.106, 0.07, -17, 8, -55], 0.5],
      [2.7, [-0.1, 0.08, 0.05, 20, 10, 0], 0.5],
      [3.25, [-0.095, 0.084, 0.05, 22, 12, -3]],
      [3.7, Z6]] }
  };
  function moveDur(m) { return m.keys[m.keys.length - 1][0]; }
  var F = { cur: null, pose: [0, 0, 0, 0, 0, 0], out: [0, 0, 0, 0, 0, 0], stop: 0, jolt: [0, 0, 0, 0, 0, 0], lastLight: -9, lastFire: -9, flip: 1, clock: 0,
    part: null, q: { blade: 0, h2: 0, spin: 0, ring: 0, curl: [1, 1, 1, 1, 1] }, settle: null };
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
    F.part = null; F.settle = { t: 0, dur: 0.09, from: { blade: F.q.blade, h2: F.q.h2, spin: F.q.spin, ring: F.q.ring }, curl: F.q.curl.slice() };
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
    // the body leans into the cut: a small roll and side step of the camera, the way the cut goes
    try { var cam = M.ctx.modules.weaponFx.cam, sw = MOVES[name].sway; if (sw && cam && cam.hit) cam.hit(e.heavy ? 9 : 6, false, sw); } catch (x) {}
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
      c.keys = [[0.085, mid], [0.36, Z6]];
      camPunch(m.shake * 0.5, 0);
      j[0] += r(0.008); j[1] += r(0.008); j[2] += 0.02; j[3] += r(3) * D2R; j[4] += r(3) * D2R; j[5] += r(7) * D2R;
    }
  }
  // where the move has the hand at its time, and the wrist a moment behind; true when it is over
  function pose(c, p) {
    var lag = c.move && c.keys === c.move.keys ? c.move.lag || 0 : 0;
    var a = evalKeys(c.from, c.keys, c.t, p, 0, 3), b = evalKeys(c.from, c.keys, c.t - lag, p, 3, 6);
    return a && b;
  }
  // called by the rig every frame while it builds its pose (`this` is the rig)
  function offsets(dt) {
    var r = this, o = F.out, p = F.pose, j;
    if (r.itemKey !== "knife" || !S.cur) { F.cur = null; F.stop = 0; for (j = 0; j < 6; j++) p[j] = F.jolt[j] = 0; return null; }
    if (r.inspectT >= 0) { r.inspectT = -1; if (!F.cur) startInspect(); } // the base game's own inspect request
    r.slashT = -1; r.drawUntil = 0;
    dt = Math.max(0, Math.min(0.1, dt || 0));
    F.clock += dt;
    if (S.pose && MOVES[S.pose.kind]) { // a fixed moment of a move, for previews: { kind, u } or { kind, t }
      var pm = MOVES[S.pose.kind], pt = S.pose.t != null ? S.pose.t : S.pose.u * moveDur(pm);
      evalKeys(pm.from || Z6, pm.keys, pt, p, 0, 3); evalKeys(pm.from || Z6, pm.keys, pt - (pm.lag || 0), p, 3, 6);
      F.wob = S.pose.kind === "inspect" ? pt : -1;
    } else {
      var c = F.cur, step = dt;
      F.wob = -1;
      if (c) {
        if (F.stop > 0) { var s = Math.min(F.stop, step); F.stop -= s; step -= s; }
        c.t += step;
        if (c.contact != null && !c.fired && c.t >= c.contact) { c.fired = true; c.t = c.contact; pose(c, p); impact(c); }
        if (pose(c, p)) F.cur = null; else if (c.name === "inspect") F.wob = c.t;
      } else { var d = Math.exp(-dt * 20); for (j = 0; j < 6; j++) p[j] *= d; }
    }
    var jd = Math.exp(-dt * 26);
    for (j = 0; j < 6; j++) { F.jolt[j] *= jd; o[j] = (j < 3 ? p[j] : p[j] * D2R) + F.jolt[j]; }
    if (F.wob >= 0) { // a hand holding something up to look at is never still: a slow, small drift
      var wt = F.wob, wd = moveDur(MOVES.inspect), we = ease(seg(wt, 0.2, 0.8)) * (1 - ease(seg(wt, wd - 0.6, wd - 0.1)));
      o[0] += we * 0.0016 * Math.sin(wt * 1.9); o[1] += we * 0.0014 * Math.sin(wt * 2.6 + 1);
      o[3] += we * 0.011 * Math.sin(wt * 1.5 + 0.5); o[4] += we * 0.012 * Math.sin(wt * 1.1 + 2); o[5] += we * 0.016 * Math.sin(wt * 0.8 + 4);
    }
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
      F.q.blade = F.q.h2 = F.q.spin = F.q.ring = 0; F.q.curl = [1, 1, 1, 1, 1];
      if (key === "knife" && S.cur) { this.drawUntil = 0; if (drawTime > 0) { try { startDraw(); } catch (x) {} } }
      return out;
    };
  }

  // What moves in the hand. q = { blade, h2 } for the butterfly (blade against the held handle and
  // free handle against the blade; PI, PI is shut, 0, 0 is open); spin and ring for the karambit
  // (ring: how far the knife has slid from the grip to hanging on the index finger by its ring,
  // spin: turns about that finger); curl: how far the four fingers and the thumb are closed.
  function parts(kind, u, q) {
    var id = S.cur.id, w, k, c = q.curl;
    q.blade = q.h2 = q.spin = q.ring = 0; c[0] = c[1] = c[2] = c[3] = c[4] = 1;
    if (kind === "draw") {
      if (id === "butterfly") { // flick open: the free handle swings all the way round, the blade follows and snaps in
        q.h2 = PI * (1 - ease(seg(u, 0.0, 0.5))) - 0.5 * Math.sin(seg(u, 0.5, 1) * PI) * (1 - seg(u, 0.5, 1));
        q.blade = PI * (1 - ease(seg(u, 0.18, 0.72)));
      }
      // the other two simply come up in the fist
    } else if (kind === "inspect") {
      if (id === "butterfly") {
        // shut and open again, the free handle making a full turn, as the wrist rolls it over; fanned twice at the end
        w = seg(u, 0.33, 0.46); k = Math.sin(ease(w) * PI);
        q.blade = PI * k; q.h2 = PI * k + 2 * PI * ease(seg(u, 0.34, 0.45));
        if (u > 0.7) { w = seg(u, 0.73, 0.9); var w2 = (w * 2) % 1; k = w >= 1 ? 0 : Math.sin(ease(seg(w2, 0.04, 0.96)) * PI); q.blade = PI * k; q.h2 = PI * k + (w >= 1 ? 0 : 2 * PI * ease(seg(w2, 0.1, 0.9))); }
      } else if (id === "karambit") {
        // the fingers let go, the knife swings out on the index finger by its ring, goes round three
        // times and is caught again
        q.ring = ease(seg(u, 0.72, 0.765)) * (1 - ease(seg(u, 0.885, 0.93)));
        q.spin = 2 * PI * 3 * ease(seg(u, 0.75, 0.9));
        k = q.ring; c[0] = 1 - 0.62 * k; c[1] = c[2] = c[3] = 1 - 0.5 * k; c[4] = 1 - 0.7 * k;
      } else {
        // the fingers shift on the handle one after the other, the way a hand settles its grip
        for (k = 0; k < 4; k++) { w = seg(u, 0.75 + k * 0.022, 0.83 + k * 0.022); c[k] = 1 - 0.3 * Math.sin(w * PI); }
        c[4] = 1 - 0.35 * Math.sin(seg(u, 0.74, 0.84) * PI);
      }
    }
    return q;
  }
  function near0(a) { return a - 2 * PI * Math.round(a / (2 * PI)); }
  // the karambit hanging on the index finger: where its mesh goes, in the knife's own frame
  function ringPose(it, q) {
    var T3 = M.ctx.THREE, H = HAND, W = S.ringW || (S.ringW = { o: [], u: new T3.Vector3(), w0: new T3.Vector3(), w: new T3.Vector3(), y: new T3.Vector3(), p: new T3.Vector3(), m: new T3.Matrix4(), inv: new T3.Matrix4(), q: new T3.Quaternion(), s: new T3.Vector3(), q0: new T3.Quaternion() });
    var fa = (H.fingers[0][0] + H.fingers[0][1]) / 2, o = fingerPath(0.034, H.n0, W.o, q.curl[0]), A = H.A, N = H.N;
    // the finger there: a point just inside it and the way it points, in the hand's frame
    var py = o[0] - 0.004 * Math.sin(o[2]), pn = o[1] + 0.004 * Math.cos(o[2]);
    W.p.set(fa * A[0] + pn * N[0], py, fa * A[2] + pn * N[2]);
    W.u.set(Math.sin(o[2]) * N[0], Math.cos(o[2]), Math.sin(o[2]) * N[2]).normalize();
    // the blade starts out the way it pointed in the grip (as near as the finger allows) and goes round from there
    W.w0.setFromMatrixColumn(S.sock, 2); W.w0.addScaledVector(W.u, -W.w0.dot(W.u)).normalize();
    W.w.copy(W.w0).applyAxisAngle(W.u, q.spin);
    W.y.crossVectors(W.w, W.u);
    W.m.makeBasis(W.u, W.y, W.w);
    W.s.set(0, KR.ring[1], KR.ring[0]).applyMatrix4(W.m);                // the ring's centre, turned
    W.m.setPosition(W.p.x - W.s.x, W.p.y - W.s.y, W.p.z - W.s.z);
    W.inv.copy(S.sock).invert().multiply(W.m);
    W.inv.decompose(W.p, W.q, W.s);
    it.mesh.quaternion.copy(W.q0.identity()).slerp(W.q, q.ring);
    it.mesh.position.copy(W.p).multiplyScalar(q.ring);
  }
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
    if (!on) { fist(r, null); return; }
    var q = F.q, P = F.part, kind = "idle", u = 1, n;
    if (S.pose) { kind = S.pose.kind; u = S.pose.t != null && MOVES[kind] ? S.pose.t / moveDur(MOVES[kind]) : S.pose.u; parts(kind, u, q); }
    else if (P) {
      var before = P.t / P.dur;
      P.t += dt * P.rate; u = P.t / P.dur; kind = P.kind;
      if (u >= 1) { F.part = null; parts("idle", 1, q); }
      else {
        parts(kind, u, q);
        // the sounds of the moving parts
        if (S.cur.id === "butterfly") {
          if (kind === "draw" && before < 0.7 && u >= 0.7) sfx("knife_swing", 2.3, -13);
          if (kind === "inspect") [0.44, 0.81, 0.89].forEach(function (m) { if (before < m && u >= m) sfx("knife_swing", 2.3, -14); });
        } else if (S.cur.id === "karambit") {
          if (kind === "inspect" && before < 0.76 && u >= 0.76) sfx("knife_swing", 1.5, -15);
        }
      }
    } else if (F.settle) { // everything goes home after an interrupted inspect
      var st = F.settle; st.t += dt; var e = ease(st.t / st.dur);
      for (n in st.from) q[n] = n === "ring" ? st.from[n] * (1 - e) : near0(st.from[n]) * (1 - e);
      for (n = 0; n < 5; n++) q.curl[n] = st.curl[n] + (1 - st.curl[n]) * e;
      if (st.t >= st.dur) { F.settle = null; parts("idle", 1, q); }
    } else parts("idle", 1, q);
    fist(r, q.curl);
    if (S.cur.id === "butterfly" && it._fmParts) { it._fmParts.blade.rotation.x = -q.blade; it._fmParts.h2.rotation.x = -q.h2; }
    else if (S.cur.id === "karambit") {
      if (q.ring > 0.001) { try { ringPose(it, q); } catch (x) { it.mesh.rotation.set(0, 0, 0); it.mesh.position.set(0, 0, 0); } }
      else if (it.mesh.position.x || it.mesh.position.y || it.mesh.position.z || it.mesh.rotation.x) { it.mesh.rotation.set(0, 0, 0); it.mesh.position.set(0, 0, 0); }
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

  M.knife = { KNIVES: KNIVES, apply: apply, inspect: inspect, equip: equip, buy: buy, purchase: purchase, owned: owned, current: current, panel: panel, click: click, state: S, feel: F, MOVES: MOVES, evalKeys: evalKeys, parts: parts, HAND: HAND, fingerPath: fingerPath, wrapCentre: wrapCentre,
    models: { butterfly: butterfly, karambit: karambit } };
  // a key event, not a per-frame poll: a quick tap must not be missed on a slow frame
  if (root.document && root.document.addEventListener) root.document.addEventListener("keydown", function (e) {
    if (e.code !== "KeyF" || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    var t = e.target; if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
    if (M.ctx && M.ctx.game && M.ctx.game.inMatch) S.want = 1;
  });
  M.register({ install: function () { setTimeout(apply, 0); }, onMatchStart: function () { apply(); F.cur = null; F.part = null; F.settle = null; F.lastLight = -9; }, update: function (dt) { update(dt); } });
})(typeof globalThis !== "undefined" ? globalThis : window);
