/*
 * src/zombie/client/guns.js - installs the zombie-only models into the game.
 * The base game builds one geometry per weapon / utility id when it loads
 * (characters.assets.weapons, .utility); the Negev, the P90, the decoy and the
 * molotov do not exist then. Their meshes come from client/modelkit.js (built in
 * code, nothing downloaded). Hand poses, sockets and sight lines are taken from
 * the closest base item (Negev: AK-47, P90: MAC-10, Dual Berettas: USP with the
 * left hand moved onto the second pistol, utilities: HE grenade), and
 * the models are laid out so that grips and sights sit where those poses expect.
 */
(function (Z) {
  "use strict";
  var added = { weapons: [], utility: [] };

  function geometry(THREE, d) {
    var g = new THREE.BufferGeometry();
    ["position", "normal", "color", "pbr", "emis"].forEach(function (k) { g.setAttribute(k, new THREE.BufferAttribute(d[k], 3)); });
    g.setIndex(new THREE.BufferAttribute(d.index, 1));
    g.computeBoundingBox(); g.computeBoundingSphere();
    g.userData = { tris: d.tris };
    return g;
  }

  function install(ctx) {
    var ch = ctx.modules && ctx.modules.characters, a = ch && ch.assets, THREE = ctx.THREE, kit = Z.modelkit;
    if (!a || !THREE || !kit) return;
    if (a.weapons) ["negev", "p90", "nova", "elite"].forEach(function (id) {
      var m = kit.build(id), src = m && a.weapons[m.base];
      if (!m || !src || added.weapons.indexOf(id) >= 0) return;
      var g = geometry(THREE, m.main);
      g.userData.irons = m.irons ? geometry(THREE, m.irons) : null;
      g.userData.sight = src.geometry && src.geometry.userData ? src.geometry.userData.sight : null;
      a.weapons[id] = Object.assign({}, src, { id: id, geometry: g, bbox: g.boundingBox.clone(), tris: g.userData.tris,
        muzzle: new THREE.Vector3(m.muzzle[0], m.muzzle[1], m.muzzle[2]) });
      // two-gun models: the left hand leaves the support grip and holds the second gun
      // (leftInGun is the left hand's pose in the gun's frame; it moves with that gun)
      if (m.left && src.leftInGun) {
        var e = a.weapons[id];
        e.leftInGun = new THREE.Matrix4().makeTranslation(m.left[0], m.left[1], m.left[2]).multiply(src.leftInGun);
        e.ref = src.ref.clone(); e.socket = src.socket.clone(); e.handRef = src.handRef ? src.handRef.clone() : src.handRef;
      }
      added.weapons.push(id);
    });
    if (a.utility) ["decoy", "molotov"].forEach(function (id) {
      var m = kit.build(id), src = m && a.utility[m.base];
      if (!m || !src || added.utility.indexOf(id) >= 0) return;
      var g = geometry(THREE, m.main);
      a.utility[id] = Object.assign({}, src, { id: id, geometry: g, bbox: g.boundingBox.clone(), tris: g.userData.tris });
      added.utility.push(id);
    });
    projectiles(ctx);
    // gun paints (src/meta/skins.js) also cover the two guns installed above
    var M = globalThis._foM;
    if (M && M.skins) { try { M.skins.refresh(); } catch (e) {} }
  }

  // Thrown-grenade templates: the utility effects module clones one Group per kind
  // (y-up, one toon-shaded mesh per colour). Build the same for the decoy and the molotov.
  function projectiles(ctx) {
    var u = ctx.modules && ctx.modules.utilityFx, THREE = ctx.THREE, kit = Z.modelkit;
    if (!u || !u.models || !u.models.he || !kit) return;
    var srcMat = null;
    u.models.he.traverse(function (o) { if (!srcMat && o.isMesh) srcMat = o.material; });
    if (!srcMat) return;
    ["decoy", "molotov"].forEach(function (id) {
      if (u.models[id]) return;
      var m = kit.build(id), d = m && m.main;
      if (!d) return;
      var parts = {}, n = d.position.length / 3, i, k;
      for (i = 0; i < n; i++) {
        var key = [d.color[i * 3], d.color[i * 3 + 1], d.color[i * 3 + 2], d.emis[i * 3], d.emis[i * 3 + 1], d.emis[i * 3 + 2]].join(",");
        var part = parts[key] || (parts[key] = { P: [], N: [], c: [d.color[i * 3], d.color[i * 3 + 1], d.color[i * 3 + 2]], e: [d.emis[i * 3], d.emis[i * 3 + 1], d.emis[i * 3 + 2]] });
        // model frame (long axis z) -> template frame (long axis y)
        part.P.push(d.position[i * 3], d.position[i * 3 + 2], -d.position[i * 3 + 1]);
        part.N.push(d.normal[i * 3], d.normal[i * 3 + 2], -d.normal[i * 3 + 1]);
      }
      var grp = new THREE.Group(), idx = 0;
      grp.name = "UTIL_" + id;
      for (k in parts) {
        var g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(parts[k].P), 3));
        g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(parts[k].N), 3));
        var mat = srcMat.clone();
        mat.onBeforeCompile = srcMat.onBeforeCompile;
        if (srcMat.customProgramCacheKey) mat.customProgramCacheKey = srcMat.customProgramCacheKey;
        mat.color.setRGB(parts[k].c[0], parts[k].c[1], parts[k].c[2]);
        if (mat.emissive) mat.emissive.setRGB(parts[k].e[0], parts[k].e[1], parts[k].e[2]);
        var mesh = new THREE.Mesh(g, mat);
        mesh.name = "UTIL_" + id + "_" + (++idx);
        grp.add(mesh);
      }
      u.models[id] = grp;
    });
  }

  // inventory-strip silhouettes and held-item names for the zombie-only items (bundle patch P24 asks this hook)
  var hooks = globalThis._foHooks || (globalThis._foHooks = {});
  hooks.icon = function (id) {
    var ic = Z.modelkit ? Z.modelkit.icon(id) : null;
    if (ic && Z.data && Z.data.ITEM_NAMES && Z.data.ITEM_NAMES[id] && Z.lib) ic.name = Z.lib.T(Z.data.ITEM_NAMES[id]);
    return ic;
  };
  function uninstall(ctx) {
    var a = ctx.modules && ctx.modules.characters && ctx.modules.characters.assets;
    if (a) ["weapons", "utility"].forEach(function (k) {
      added[k].forEach(function (id) {
        var e = a[k] && a[k][id];
        if (e && e.geometry) { if (e.geometry.userData && e.geometry.userData.irons) e.geometry.userData.irons.dispose(); e.geometry.dispose(); }
        if (a[k]) delete a[k][id];
      });
    });
    // thrown-grenade templates stay registered: the base pool keeps clones that share their
    // geometry and materials, and no 1v1 projectile ever has these kinds.
    added = { weapons: [], utility: [] };
  }
  Z.guns = { install: install, uninstall: uninstall };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
