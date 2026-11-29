/*
 * src/zombie/client/tex.js - photo textures for the generated maps ("realistic" look).
 *
 * The baked textures in src/zombie/tex/ (tools/textures.py, sources in docs/textures.md)
 * travel in the lazy zombie pack. Two users:
 *   - Z.mapGen.glb (client/trainview.js) embeds them into the generated map GLB: every
 *     visual box gets world-scaled UVs and the material of its texture class;
 *   - scenery built at run time (platform, track bed) asks Z.tex.material().
 * A "tint" texture is grey detail with a known mean, so the vertex or material colour
 * still decides the hue, exactly as in the flat look.
 *
 * The look is a player setting (_foM.data.gfx: "real" or "toon"); it is read when a
 * map is generated, so a change applies after reloading the page.
 */
(function (Z) {
  "use strict";
  var IDS = ["metal", "plate", "planks", "fabric", "concrete", "road", "plaster", "roof"];
  // tile = metres per repeat; metal / rough = material factors (rough multiplies the map)
  var DEF = {
    metal: { tile: 2.0, metal: 0.55, rough: 0.9 }, plate: { tile: 1.0, metal: 0.6, rough: 0.9 }, planks: { tile: 1.6, metal: 0, rough: 1 },
    fabric: { tile: 0.5, metal: 0, rough: 1 }, concrete: { tile: 2.5, metal: 0, rough: 1 }, road: { tile: 3.0, metal: 0, rough: 1 },
    plaster: { tile: 2.4, metal: 0, rough: 1, gain: 1.5 }, roof: { tile: 2.0, metal: 0.1, rough: 1 },
    // classes that reuse the files of another one with different factors
    paint: { src: "metal", tile: 3.2, metal: 0, rough: 0.7 },    // painted wall panels
    glass: { plain: true, alpha: 0.28, metal: 0, rough: 0.06 }  // no texture, see-through
  };
  function src(id) { return (DEF[id] && DEF[id].src) || id; }
  var S = { bytes: null, loading: null, index: null, tex: {}, env: null };

  function enabled() {
    var M = globalThis._foM, c = Z.ctx, p = c && c.params;
    if (p && p.get("gfx")) return p.get("gfx") !== "toon";
    return !(M && M.data && M.data.gfx === "toon");
  }
  async function bin(path) { var r = await fetch(path); if (!r.ok) throw new Error(path + " " + r.status); return new Uint8Array(await r.arrayBuffer()); }
  // all texture files as bytes (for the GLB writer); resolves to null when they are missing
  function load() {
    if (S.loading) return S.loading;
    S.loading = (async function () {
      var out = {}, idx = JSON.parse(new TextDecoder().decode(await bin("assets/zombie/tex/index.json")));
      await Promise.all(IDS.map(async function (id) {
        var f = await Promise.all(["c", "n", "r"].map(function (k) { return bin("assets/zombie/tex/" + id + "_" + k + ".jpg"); }));
        out[id] = { c: f[0], n: f[1], r: f[2] };
      }));
      S.bytes = out; S.index = idx;
      return out;
    })().catch(function (e) { console.warn("[zombie] textures not available, using the flat look", e); S.bytes = null; return null; });
    return S.loading;
  }
  function gain(id) { var m = S.index && S.index.materials[src(id)]; return m && m.tint ? 1 / S.index.mean : (DEF[id] && DEF[id].gain) || 1; }

  function texture(ctx, id, kind) {
    id = src(id);
    var key = id + "_" + kind, THREE = ctx.THREE;
    if (S.tex[key]) return S.tex[key];
    var img = new Image(), t = new THREE.Texture(img);
    img.onload = function () { t.needsUpdate = true; };
    img.src = URL.createObjectURL(new Blob([S.bytes[id][kind]], { type: "image/jpeg" }));
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.flipY = false;
    if (kind === "c" && "colorSpace" in t && THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    try { t.anisotropy = Math.min(4, ctx.renderer.capabilities.getMaxAnisotropy()); } catch (e) {}
    return (S.tex[key] = t);
  }
  // a small environment for reflections: sky above, warm band at the horizon, dark ground
  function env(ctx) {
    if (S.env || !ctx.THREE.PMREMGenerator) return S.env;
    try {
      var THREE = ctx.THREE, sc = new THREE.Scene(), look = (ctx.mapJson && ctx.mapJson.look) || {};
      var top = new THREE.Color(look.sky || "#7c8fb0"), band = new THREE.Color(look.skyBand || "#d8c8b0"), gnd = new THREE.Color("#2a2b2e");
      var g = new THREE.SphereGeometry(10, 24, 12), P = g.attributes.position, C = new Float32Array(P.count * 3), c = new THREE.Color();
      for (var i = 0; i < P.count; i++) {
        var y = P.getY(i) / 10;
        if (y > 0) c.copy(band).lerp(top, Math.min(1, y * 2.2)); else c.copy(band).lerp(gnd, Math.min(1, -y * 5));
        C[i * 3] = c.r; C[i * 3 + 1] = c.g; C[i * 3 + 2] = c.b;
      }
      g.setAttribute("color", new THREE.BufferAttribute(C, 3));
      sc.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
      var pm = new THREE.PMREMGenerator(ctx.renderer);
      S.env = pm.fromScene(sc, 0.04).texture; pm.dispose(); g.dispose();
    } catch (e) { console.warn("[zombie] no environment map", e); S.env = null; }
    return S.env;
  }
  // The game lights its flat materials with a stepped ramp that never goes fully dark. A
  // physically lit surface in the shade of a roof would be nearly black, so textured
  // materials get a constant fill of their own colour (the lamps of a car, in effect).
  var FILL = [0.2, 0.19, 0.18];
  function fill(m) {
    if (m.userData._zbFill) return;
    m.userData._zbFill = true;
    m.onBeforeCompile = function (sh) {
      sh.fragmentShader = sh.fragmentShader.replace("#include <lights_fragment_end>",
        // replaces the scene's ambient term (its dusk tint turns pale paint purple), keeps sun, lamps and reflections
        "#include <lights_fragment_end>\n\treflectedLight.indirectDiffuse = diffuseColor.rgb * vec3(" + FILL.join(", ") + ");");
    };
    m.customProgramCacheKey = function () { return "zbfill"; };
  }
  // material for run-time scenery; `size` = [u metres, v metres] of the mesh face for the repeat
  function material(ctx, id, color, size) {
    var THREE = ctx.THREE, d = DEF[id];
    if (!enabled() || !S.bytes || !d || !THREE.MeshStandardMaterial) return new THREE.MeshLambertMaterial({ color: color });
    var m = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(gain(id)), metalness: d.metal, roughness: d.rough });
    ["c", "n", "r"].forEach(function (k) {
      var t = texture(ctx, id, k).clone(); t.needsUpdate = true;
      t.repeat.set((size ? size[0] : d.tile) / d.tile, (size ? size[1] : d.tile) / d.tile);
      if (k === "c") m.map = t; else if (k === "n") m.normalMap = t; else { m.roughnessMap = t; m.metalnessMap = t; m.aoMap = null; }
    });
    m.envMap = env(ctx); m.envMapIntensity = 0.9; fill(m);
    return m;
  }
  // after a textured map was loaded: shadows, reflections and sharper sampling on its materials
  function finish(ctx, root) {
    if (!root) return 0;
    var e = env(ctx), n = 0, aniso = 1;
    try { aniso = Math.min(4, ctx.renderer.capabilities.getMaxAnisotropy()); } catch (x) {}
    root.traverse(function (o) {
      if (!o.isMesh || !o.userData.keepMaterial || !o.material || !o.material.isMeshStandardMaterial) return;
      o.receiveShadow = true; n++;
      var m = o.material;
      if (m.userData._zbTex) return;
      m.userData._zbTex = true; m.envMap = e; m.envMapIntensity = 0.9;
      fill(m);
      [m.map, m.normalMap, m.roughnessMap].forEach(function (t) { if (t) { t.anisotropy = aniso; t.needsUpdate = true; } });
      m.needsUpdate = true;
    });
    return n;
  }
  Z.tex = { IDS: IDS, DEF: DEF, src: src, enabled: enabled, load: load, bytes: function () { return S.bytes; }, gain: gain, material: material, finish: finish, env: env, state: S };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
