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
  var busy = false, sky = null, scratch = null;

  // Precomputed 256-entry linear->sRGB LUT avoids 3 Math.pow() calls per triangle during map dressing
  var SRGB_LUT = new Float32Array(257);
  for (var li = 0; li <= 256; li++) {
    var lv = li / 256;
    SRGB_LUT[li] = lv <= 0.0031308 ? 12.92 * lv : 1.055 * Math.pow(lv, 1 / 2.4) - 0.055;
  }
  function srgb(v) {
    if (v <= 0) return 0;
    if (v >= 1) return 1;
    return SRGB_LUT[(v * 256 + 0.5) | 0];
  }
  // colour (linear r, g, b) and face normal y -> texture class
  function classify(r, g, b, ny, cont) {
    if (cont) return "paint";                                   // shipping containers
    r = srgb(r); g = srgb(g); b = srgb(b);
    var mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
    var mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
    var l = (mx + mn) * 0.5, sat = mx - mn;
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
    var mw = mesh.matrixWorld, P = g.attributes.position, C = g.attributes.color, n = P.count / 3 | 0;
    var cont = /^VIS_cont/.test(mesh.name), uv = new Float32Array(n * 6), order = {}, i, k;
    if (!scratch) {
      var sa = new THREE.Vector3(), sb = new THREE.Vector3(), sc = new THREE.Vector3();
      scratch = { a: sa, b: sb, c: sc, e1: new THREE.Vector3(), e2: new THREE.Vector3(), fn: new THREE.Vector3(), w: [sa, sb, sc] };
    }
    var a = scratch.a, b = scratch.b, c = scratch.c, e1 = scratch.e1, e2 = scratch.e2, fn = scratch.fn, w = scratch.w;
    for (i = 0; i < n; i++) {
      var i3 = i * 3;
      a.fromBufferAttribute(P, i3).applyMatrix4(mw); b.fromBufferAttribute(P, i3 + 1).applyMatrix4(mw); c.fromBufferAttribute(P, i3 + 2).applyMatrix4(mw);
      fn.crossVectors(e1.subVectors(b, a), e2.subVectors(c, a)); var len = fn.length(); if (len > 1e-9) fn.multiplyScalar(1 / len); else fn.set(0, 1, 0);
      var id = classify((C.getX(i3) + C.getX(i3 + 1) + C.getX(i3 + 2)) / 3, (C.getY(i3) + C.getY(i3 + 1) + C.getY(i3 + 2)) / 3, (C.getZ(i3) + C.getZ(i3 + 1) + C.getZ(i3 + 2)) / 3, fn.y, cont);
      if (!Z.tex.DEF[id]) id = "wall";
      (order[id] = order[id] || []).push(i);
      var t = Z.tex.DEF[id].tile || 2, invT = 1 / t, ax = Math.abs(fn.x), ay = Math.abs(fn.y), az = Math.abs(fn.z);
      var top = ay >= ax && ay >= az, xdom = ax >= az;
      for (k = 0; k < 3; k++) {
        var p = w[k], u, v;
        if (top) { u = p.x; v = p.z; } else if (xdom) { u = p.z; v = -p.y; } else { u = p.x; v = -p.y; }
        if (id === "planks" && !top) { var sw = u; u = v; v = sw; } // boards stand upright on walls
        var uo = (i3 + k) * 2;
        uv[uo] = u * invT; uv[uo + 1] = v * invT;
      }
    }
    // regroup: triangles of one class next to each other, one draw group and material per class
    var ids = Object.keys(order).sort(), out = new THREE.BufferGeometry(), names = ["position", "normal", "color"], arrs = {}, at = 0, mats = [];
    names.forEach(function (nm) { arrs[nm] = new Float32Array(n * 9); });
    var U = new Float32Array(n * 6);
    var pAttr = g.attributes.position, nAttr = g.attributes.normal, cAttr = g.attributes.color;
    var pArr = arrs.position, nArr = arrs.normal, cArr = arrs.color;
    ids.forEach(function (id, gi) {
      var list = order[id];
      for (var q = 0; q < list.length; q++) {
        var s0 = list[q] * 3;
        for (var j = 0; j < 3; j++) {
          var dst3 = (at + j) * 3, srcI = s0 + j;
          pArr[dst3] = pAttr.getX(srcI); pArr[dst3 + 1] = pAttr.getY(srcI); pArr[dst3 + 2] = pAttr.getZ(srcI);
          nArr[dst3] = nAttr.getX(srcI); nArr[dst3 + 1] = nAttr.getY(srcI); nArr[dst3 + 2] = nAttr.getZ(srcI);
          cArr[dst3] = cAttr.getX(srcI); cArr[dst3 + 1] = cAttr.getY(srcI); cArr[dst3 + 2] = cAttr.getZ(srcI);
          U[(at + j) * 2] = uv[srcI * 2]; U[(at + j) * 2 + 1] = uv[srcI * 2 + 1];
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
    mesh.castShadow = true;
    var maxAniso = (ctx.renderer && ctx.renderer.capabilities && typeof ctx.renderer.capabilities.getMaxAnisotropy === "function") ? ctx.renderer.capabilities.getMaxAnisotropy() : 0;
    if (maxAniso > 1) {
      mats.forEach(function (mt) {
        if (!mt) return;
        ["map", "normalMap", "roughnessMap", "bumpMap"].forEach(function (k) {
          if (mt[k] && mt[k].anisotropy !== maxAniso) { mt[k].anisotropy = maxAniso; mt[k].needsUpdate = true; }
        });
      });
    }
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
      if (ctx.renderer && ctx.renderer.shadowMap) ctx.renderer.shadowMap.needsUpdate = true;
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
