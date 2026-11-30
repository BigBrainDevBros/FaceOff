/*
 * src/meta/maptex.js - photo textures on the shipped 1v1 maps.
 *
 * Those maps are finished models: meshes named VIS_env_* / VIS_cont_* with positions,
 * normals and vertex colours, no UVs, drawn with one flat toon material. When the look
 * is "Photo textures" (src/meta/gfx.js) this module re-dresses them after a match has
 * loaded, without touching the map files:
 *   - every triangle gets a texture class from its colour and facing (classify);
 *   - UVs are made by box projection in world space (the dominant axis of the face),
 *     scaled so one repeat is the texture's real size;
 *   - the mesh is regrouped by class and drawn with the shared PBR materials of
 *     src/zombie/client/tex.js; the vertex colour stays as the tint, so every map
 *     keeps its palette.
 * The map's black ink lines are hidden in this look. The textures live in the lazy
 * zombie pack, so it is fetched on the first textured 1v1 match (only the texture module
 * of it is run, not the zombie runtime); until it arrives the
 * map shows flat, then switches. Collision, navigation and rules are not involved.
 */
(function (root) {
  "use strict";
  var M = root._foM;
  var busy = false, sky = null;

  function srgb(v) { return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055; }
  // colour (linear r, g, b) and face normal y -> texture class
  function classify(r, g, b, ny, cont) {
    r = srgb(r); g = srgb(g); b = srgb(b);
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, sat = mx - mn;
    if (cont) return "paint";                                   // shipping containers
    if (ny > 0.7) return l < 0.3 ? "road" : sat > 0.35 ? "wall" : "concrete"; // ground and tops
    if (l < 0.22) return "metal";                               // dark navy trim, rails, frames
    if (sat > 0.3 && r > g && g >= b) return "planks";          // reds, oranges, yellows: boards, crates, barn walls
    if (sat > 0.25 && b > r) return "paint";                    // blue and teal panels: painted metal
    return "wall";                                              // everything else: plaster walls
  }

  function dress(ctx, Z, mesh) {
    var THREE = ctx.THREE, src = mesh.geometry;
    if (!src.attributes.color || !src.attributes.normal) return false;
    var g = src.index ? src.toNonIndexed() : src.clone();
    mesh.updateWorldMatrix(true, false);
    var mw = mesh.matrixWorld, P = g.attributes.position, C = g.attributes.color, N = g.attributes.normal, n = P.count / 3 | 0;
    var cont = /^VIS_cont/.test(mesh.name), cls = new Array(n), uv = new Float32Array(n * 6), order = {}, i, k;
    var a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3(), w = [a, b, c];
    for (i = 0; i < n; i++) {
      a.fromBufferAttribute(P, i * 3).applyMatrix4(mw); b.fromBufferAttribute(P, i * 3 + 1).applyMatrix4(mw); c.fromBufferAttribute(P, i * 3 + 2).applyMatrix4(mw);
      fn.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)); var len = fn.length(); if (len > 1e-9) fn.multiplyScalar(1 / len); else fn.set(0, 1, 0);
      var id = classify((C.getX(i * 3) + C.getX(i * 3 + 1) + C.getX(i * 3 + 2)) / 3, (C.getY(i * 3) + C.getY(i * 3 + 1) + C.getY(i * 3 + 2)) / 3, (C.getZ(i * 3) + C.getZ(i * 3 + 1) + C.getZ(i * 3 + 2)) / 3, fn.y, cont);
      if (!Z.tex.DEF[id]) id = "wall";
      cls[i] = id; (order[id] = order[id] || []).push(i);
      var t = Z.tex.DEF[id].tile || 2, ax = Math.abs(fn.x), ay = Math.abs(fn.y), az = Math.abs(fn.z);
      for (k = 0; k < 3; k++) {
        var p = w[k], u, v;
        if (ay >= ax && ay >= az) { u = p.x; v = p.z; } else if (ax >= az) { u = p.z; v = -p.y; } else { u = p.x; v = -p.y; }
        if (id === "planks" && !(ay >= ax && ay >= az)) { var sw = u; u = v; v = sw; } // boards stand upright on walls
        uv[(i * 3 + k) * 2] = u / t; uv[(i * 3 + k) * 2 + 1] = v / t;
      }
    }
    // regroup: triangles of one class next to each other, one draw group and material per class
    var ids = Object.keys(order).sort(), out = new THREE.BufferGeometry(), names = ["position", "normal", "color"], arrs = {}, at = 0, mats = [];
    names.forEach(function (nm) { arrs[nm] = new Float32Array(n * 9); });
    var U = new Float32Array(n * 6);
    ids.forEach(function (id, gi) {
      var list = order[id];
      for (var q = 0; q < list.length; q++) {
        var s0 = list[q] * 3;
        for (var j = 0; j < 3; j++) {
          names.forEach(function (nm) { var A = g.attributes[nm]; arrs[nm][(at + j) * 3] = A.getX(s0 + j); arrs[nm][(at + j) * 3 + 1] = A.getY(s0 + j); arrs[nm][(at + j) * 3 + 2] = A.getZ(s0 + j); });
          U[(at + j) * 2] = uv[(s0 + j) * 2]; U[(at + j) * 2 + 1] = uv[(s0 + j) * 2 + 1];
        }
        at += 3;
      }
      out.addGroup(at - list.length * 3, list.length * 3, gi);
      mats.push(Z.tex.surface(ctx, id));
    });
    names.forEach(function (nm) { out.setAttribute(nm, new THREE.BufferAttribute(arrs[nm], 3)); });
    out.setAttribute("uv", new THREE.BufferAttribute(U, 2));
    out.boundingBox = src.boundingBox ? src.boundingBox.clone() : null; out.boundingSphere = src.boundingSphere ? src.boundingSphere.clone() : null;
    if (!out.boundingSphere) out.computeBoundingSphere();
    mesh.userData.fmFlat = { geometry: src, material: mesh.material };
    mesh.geometry = out; mesh.material = mats; mesh.receiveShadow = true;
    g.dispose();
    return true;
  }

  function apply(ctx, Z) {
    var mapRoot = ctx.scene.getObjectByName("map"); if (!mapRoot) return 0;
    var todo = [], inks = [];
    mapRoot.traverse(function (o) {
      if (!o.isMesh) return;
      if (/^INK_/.test(o.name)) inks.push(o);
      else if (/^VIS_(env|cont)/.test(o.name) && !o.userData.fmFlat && !o.userData.keepMaterial) todo.push(o);
    });
    var n = 0;
    todo.forEach(function (o) { try { if (dress(ctx, Z, o)) n++; } catch (e) { console.warn("[meta] map texture failed on", o.name, e); } });
    if (n) {
      inks.forEach(function (o) { o.userData.fmInkHidden = true; o.visible = false; });
      var line = ctx.scene.getObjectByName("ink"); if (line) { line.userData.fmInkHidden = true; line.visible = false; } // the map's outline pass
      // the sky photo instead of the flat sky colour
      if (Z.tex.state.sky && Z.tex.skyDome) {
        if (!sky) { sky = Z.tex.skyDome(ctx); }
        if (sky) {
          if (sky.parent !== ctx.scene) ctx.scene.add(sky);
          sky.visible = true; sky.rotation.y = Z.tex.sunYaw(ctx);
          var gs = ctx.scene.getObjectByName("look.sky"); if (gs) { gs.userData.fmHidden = true; gs.visible = false; }
        }
      }
    }
    return n;
  }
  function wanted(ctx) {
    var p = ctx.params;
    if (p && p.get && p.get("gfx")) return p.get("gfx") !== "toon";
    return M.data.gfx !== "toon";
  }
  function onMatchStart(ctx) {
    if (!wanted(ctx) || busy || ctx.gameMode === "zombie") return; // zombie maps are textured by their generator
    var Z = root._foZ; if (!Z || !Z.entry || !Z.entry.loadTex) return;
    busy = true;
    Promise.resolve().then(function () { return Z.entry.loadTex(); }).then(function (tex) { return tex && tex.load(); }).then(function (bytes) {
      busy = false;
      var now = M.ctx || ctx; // whatever match is on when the textures have arrived
      if (!bytes || !now.game.inMatch || now.gameMode === "zombie") return;
      ctx = now;
      var n = apply(ctx, Z);
      if (M.gfx && M.gfx.apply) M.gfx.apply();
      M.maptex.last = { map: ctx.mapId, meshes: n };
    }).catch(function (e) { busy = false; console.warn("[meta] map textures not available", e); });
  }
  M.maptex = { classify: classify, apply: apply, last: null };
  function onMatchEnd(ctx) { // the sky dome is ours: take it away with the match (zombie maps bring their own)
    if (sky) sky.visible = false;
    var c = ctx || M.ctx, gs = c && c.scene && c.scene.getObjectByName("look.sky");
    if (gs && gs.userData.fmHidden) { gs.userData.fmHidden = false; gs.visible = true; }
  }
  M.register({ onMatchStart: function (ctx) { onMatchEnd(ctx || M.ctx); onMatchStart(ctx || M.ctx); }, onMatchEnd: function (ctx) { onMatchEnd(ctx || M.ctx); } });
})(typeof globalThis !== "undefined" ? globalThis : window);
