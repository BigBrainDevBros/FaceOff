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
  if (Z.tex) return; // already there (entry.loadTex ran before the full runtime)
  var IDS = ["metal", "plate", "planks", "fabric", "concrete", "road", "plaster", "roof", "wall"];
  // tile = metres per repeat; metal / rough = material factors (rough multiplies the map)
  var DEF = {
    metal: { tile: 2.0, metal: 0.55, rough: 0.86, ns: 0.85 }, plate: { tile: 1.0, metal: 0.62, rough: 0.85, ns: 0.9 }, planks: { tile: 1.6, metal: 0, rough: 0.96, ns: 0.95 },
    fabric: { tile: 0.5, metal: 0, rough: 1, ns: 0.8 }, concrete: { tile: 2.5, metal: 0, rough: 0.96, ns: 0.85 }, road: { tile: 3.0, metal: 0, rough: 0.94, ns: 0.8 },
    plaster: { tile: 2.4, metal: 0, rough: 0.96, gain: 1.5, ns: 0.7 }, wall: { tile: 2.4, metal: 0, rough: 0.95, ns: 0.75 }, roof: { tile: 2.0, metal: 0.12, rough: 0.92, ns: 0.9 },
    // classes that reuse the files of another one with different factors
    paint: { src: "metal", tile: 3.2, metal: 0.08, rough: 0.68, ns: 0.65 },    // painted wall panels
    glass: { plain: true, alpha: 0.28, metal: 0, rough: 0.06, ns: 0.5 }  // no texture, see-through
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
      if (idx.sky) { try { await loadSky(idx.sky); } catch (e) { console.warn("[zombie] sky image not available", e); S.sky = null; } }
      return out;
    })().catch(function (e) { console.warn("[zombie] textures not available, using the flat look", e); S.bytes = null; return null; });
    return S.loading;
  }
  // sky photo (sky_c.jpg) and its light (sky_e.png: top half colour / M with gamma 2, bottom half M; see tools/textures.py)
  async function loadSky(info) {
    var c = await bin("assets/zombie/tex/sky_c.jpg"), e = await bin("assets/zombie/tex/sky_e.png");
    var bmp = await createImageBitmap(new Blob([e], { type: "image/png" }), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
    var w = bmp.width, h = bmp.height / 2, cv = document.createElement("canvas"); cv.width = w; cv.height = h * 2;
    var x = cv.getContext("2d", { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
    var px = x.getImageData(0, 0, w, h * 2).data, out = new Float32Array(w * h * 4), R = info.range || 24;
    for (var i = 0; i < w * h; i++) {
      var m = px[(i + w * h) * 4] / 255; m = m * m * R;
      for (var k = 0; k < 3; k++) { var v = px[i * 4 + k] / 255; out[i * 4 + k] = v * v * m; }
      out[i * 4 + 3] = 1;
    }
    S.sky = { jpg: c, hdr: out, w: w, h: h };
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
    try { t.anisotropy = Math.min(8, ctx.renderer.capabilities.getMaxAnisotropy()); } catch (e) {}
    return (S.tex[key] = t);
  }
  // environment for reflections: the sky photo's light when there is one, else a plain
  // gradient (sky above, warm band at the horizon, dark ground)
  function env(ctx) {
    if (S.env || !ctx.THREE.PMREMGenerator) return S.env;
    try {
      var THREE = ctx.THREE, pm = new THREE.PMREMGenerator(ctx.renderer);
      if (S.sky) {
        var half = THREE.DataUtils && THREE.DataUtils.toHalfFloat, src = S.sky.hdr, data = src;
        if (half) { data = new Uint16Array(src.length); for (var q = 0; q < src.length; q++) data[q] = THREE.DataUtils.toHalfFloat(Math.min(src[q], 60000)); }
        var t = new THREE.DataTexture(data, S.sky.w, S.sky.h, THREE.RGBAFormat, half ? THREE.HalfFloatType : THREE.FloatType);
        t.mapping = THREE.EquirectangularReflectionMapping; t.flipY = true;
        t.magFilter = t.minFilter = half ? THREE.LinearFilter : THREE.NearestFilter; t.needsUpdate = true;
        if ("colorSpace" in t && THREE.LinearSRGBColorSpace) t.colorSpace = THREE.LinearSRGBColorSpace;
        S.env = pm.fromEquirectangular(t).texture; S.envFromSky = true; t.dispose(); pm.dispose();
        return S.env;
      }
      var sc = new THREE.Scene(), look = (ctx.mapJson && ctx.mapJson.look) || {};
      var top = new THREE.Color(look.sky || "#7c8fb0"), band = new THREE.Color(look.skyBand || "#d8c8b0"), gnd = new THREE.Color("#2a2b2e");
      var g = new THREE.SphereGeometry(10, 24, 12), P = g.attributes.position, C = new Float32Array(P.count * 3), c = new THREE.Color();
      for (var i = 0; i < P.count; i++) {
        var y = P.getY(i) / 10;
        if (y > 0) c.copy(band).lerp(top, Math.min(1, y * 2.2)); else c.copy(band).lerp(gnd, Math.min(1, -y * 5));
        C[i * 3] = c.r; C[i * 3 + 1] = c.g; C[i * 3 + 2] = c.b;
      }
      g.setAttribute("color", new THREE.BufferAttribute(C, 3));
      sc.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
      S.env = pm.fromScene(sc, 0.04).texture; pm.dispose(); g.dispose();
    } catch (e) { console.warn("[zombie] no environment map", e); S.env = null; }
    return S.env;
  }
  // The sky photo as a dome round the map. The picture's sun is in the middle of the image;
  // the dome is turned so that it stands where the game's sun light comes from.
  function skyDome(ctx) {
    if (!S.sky || !enabled()) return null;
    var THREE = ctx.THREE, img = new Image(), t = new THREE.Texture(img);
    img.onload = function () { t.needsUpdate = true; };
    img.src = URL.createObjectURL(new Blob([S.sky.jpg], { type: "image/jpeg" }));
    if ("colorSpace" in t && THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    var m = new THREE.Mesh(new THREE.SphereGeometry(320, 32, 16), new THREE.MeshBasicMaterial({ map: t, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }));
    m.scale.x = -1; m.name = "zombie.sky"; m.renderOrder = -10; m.frustumCulled = false;
    m.userData.noInk = true; m.userData.noShadow = true; m.userData.keepMaterial = true;
    return m;
  }
  function sunYaw(ctx) { // rotation about y that puts the image centre (-x on the mirrored dome) on the sun
    var d = null;
    ctx.scene.traverse(function (o) { if (!d && o.isDirectionalLight && o.visible) d = o.position.clone().sub(o.target.position); });
    if (!d) return 0;
    return Math.atan2(d.z, -d.x);
  }
  // The game lights its flat materials with a stepped ramp that never goes fully dark. A
  // physically lit surface in the shade of a roof would be nearly black, so textured
  // materials get a constant fill of their own colour (the lamps of a car, in effect).
  var FILL = [0.22, 0.215, 0.21];
  function fill(m) {
    if (m.userData._zbFill) return;
    m.userData._zbFill = true;
    m.onBeforeCompile = function (sh) {
      sh.fragmentShader = sh.fragmentShader.replace("#include <lights_fragment_end>",
        // blends a soft neutral bounce fill with subtle scene ambient so shaded geometry keeps depth without purple cast
        "#include <lights_fragment_end>\n\treflectedLight.indirectDiffuse = diffuseColor.rgb * vec3(" + FILL.join(", ") + ") + reflectedLight.indirectDiffuse * 0.22;");
    };
    m.customProgramCacheKey = function () { return "zbfill2"; };
  }
  // material for run-time scenery; `size` = [u metres, v metres] of the mesh face for the repeat
  function material(ctx, id, color, size) {
    var THREE = ctx.THREE, d = DEF[id];
    if (!enabled() || !S.bytes || !d || !THREE.MeshStandardMaterial) return new THREE.MeshLambertMaterial({ color: color });
    var m = new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(gain(id)), metalness: d.metal, roughness: d.rough });
    if (d.ns != null && THREE.Vector2) m.normalScale = new THREE.Vector2(d.ns, d.ns);
    ["c", "n", "r"].forEach(function (k) {
      var t = texture(ctx, id, k).clone(); t.needsUpdate = true;
      t.repeat.set((size ? size[0] : d.tile) / d.tile, (size ? size[1] : d.tile) / d.tile);
      if (k === "c") m.map = t; else if (k === "n") m.normalMap = t; else { m.roughnessMap = t; m.metalnessMap = t; m.aoMap = null; }
    });
    m.envMap = env(ctx); m.envMapIntensity = S.envFromSky ? 1.6 : 0.9; fill(m);
    return m;
  }
  // Shared material for geometry that carries its own world-scaled UVs and vertex colours
  // (the shipped 1v1 maps, textured at run time by src/meta/maptex.js).
  function surface(ctx, id) {
    var THREE = ctx.THREE, d = DEF[id], key = "surf_" + id;
    if (S.tex[key]) return S.tex[key];
    var k = gain(id), m = new THREE.MeshStandardMaterial({ vertexColors: true, color: new THREE.Color(k, k, k), metalness: d.metal, roughness: d.rough });
    if (d.ns != null && THREE.Vector2) m.normalScale = new THREE.Vector2(d.ns, d.ns);
    if (!d.plain) { m.map = texture(ctx, id, "c"); m.normalMap = texture(ctx, id, "n"); m.roughnessMap = m.metalnessMap = texture(ctx, id, "r"); }
    m.envMap = env(ctx); m.envMapIntensity = S.envFromSky ? 1.35 : 0.95; m.name = "T_" + id; fill(m);
    return (S.tex[key] = m);
  }
  // after a textured map was loaded: shadows, reflections and sharper sampling on its materials
  function finish(ctx, root) {
    if (!root) return 0;
    var e = env(ctx), n = 0, aniso = 1;
    try { aniso = Math.min(8, ctx.renderer.capabilities.getMaxAnisotropy()); } catch (x) {}
    root.traverse(function (o) {
      if (!o.isMesh || !o.userData.keepMaterial || !o.material || !o.material.isMeshStandardMaterial) return;
      o.receiveShadow = true; n++;
      var m = o.material;
      if (m.userData._zbTex) return;
      m.userData._zbTex = true; m.envMap = e; m.envMapIntensity = S.envFromSky ? 1.6 : 0.9;
      fill(m);
      [m.map, m.normalMap, m.roughnessMap].forEach(function (t) { if (t) { t.anisotropy = aniso; t.needsUpdate = true; } });
      m.needsUpdate = true;
    });
    return n;
  }
  Z.tex = { IDS: IDS, DEF: DEF, src: src, enabled: enabled, load: load, bytes: function () { return S.bytes; }, gain: gain, material: material, surface: surface, finish: finish, env: env, skyDome: skyDome, sunYaw: sunYaw, state: S };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
