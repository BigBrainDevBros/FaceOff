/*
 * src/zombie/entry.js - the only zombie file in the main pack.
 * It also starts the menu-level extras in src/meta (see loadMeta below).
 *
 * Loaded by the game's client loader module (patch P19). It adds the menu
 * entries (僵尸模式 / 每日挑战) and, on first use, loads the separate zombie pack
 * (assets/zombie-pack.js: runtime code + resources), evaluates the runtime in
 * manifest order and hands over to Z.client. Until then nothing zombie-related
 * runs, and 1v1 play is untouched.
 */
(function () {
  "use strict";
  var win = globalThis;
  // The game's own objects (_foM, _foZ, _foHooks) are not put on the global object of the public
  // site: they hold the whole client context, and one line in the console was enough to change a
  // weapon or a position. Every script of the game is evaluated as a function that receives a
  // private stand-in for globalThis: names starting with "_fo" live in `priv`, everything else is
  // the real window. On localhost (without ?seal) `priv` is the window, for tests and debugging.
  var dev = typeof location === "undefined" || (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) && !/[?&]seal\b/.test(location.search));
  var priv = dev ? win : Object.create(null), bound = new Map();
  function isPriv(k) { return typeof k === "string" && k.slice(0, 3) === "_fo"; }
  var root = dev ? win : new Proxy(Object.create(null), {
    get: function (t, k) {
      if (isPriv(k)) return priv[k];
      var v = win[k];
      // browser functions such as setTimeout insist on the real window as `this`; constructors do not
      if (typeof v !== "function" || Object.prototype.hasOwnProperty.call(v, "prototype")) return v;
      var b = bound.get(v); if (!b) bound.set(v, b = v.bind(win));
      return b;
    },
    set: function (t, k, v) { if (isPriv(k)) priv[k] = v; else win[k] = v; return true; },
    has: function (t, k) { return isPriv(k) ? k in priv : k in win; },
    deleteProperty: function (t, k) { return isPriv(k) ? delete priv[k] : delete win[k]; }
  });
  // a user script that set traps for these names before the game loaded (reported by src/meta/anticheat.js)
  if (!dev) priv._foTampered = ["__game", "__net", "__account", "__ranked", "_foM", "_foZ", "_foHooks"].some(function (k) { var d = Object.getOwnPropertyDescriptor(win, k); return !!(d && (d.get || d.set)); });
  var Z = (priv._foZ = (dev && priv._foZ) || {});
  var hooks = (priv._foHooks = (dev && priv._foHooks) || {});
  // handed to game.js, which takes it off the window again at once (patch P43)
  if (!dev) Object.defineProperty(win, "_foHooks", { value: hooks, configurable: true, writable: true, enumerable: false });
  var ctx = null, loading = null;

  function lang() { try { return ctx && ctx.settings && ctx.settings.get("lang") === "en" ? "en" : "zh"; } catch (e) { return "zh"; } }
  function T(zh, en) { return lang() === "en" ? en : zh; }

  function mem() { return root.__FO_SINGLE && root.__FO_SINGLE.mem; }

  function b64bytes(s) {
    if (typeof Uint8Array.fromBase64 === "function") return Uint8Array.fromBase64(s);
    var bin = atob(s), n = bin.length, out = new Uint8Array(n);
    for (var i = 0; i < n; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function inflate(bytes) { return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer(); }

  function loadPackScript() {
    return new Promise(function (res, rej) {
      if (root.__FO_ZB) return res();
      var s = document.createElement("script");
      s.src = "assets/zombie-pack.js";
      s.onload = function () { res(); };
      s.onerror = function () { rej(new Error("assets/zombie-pack.js")); };
      document.head.appendChild(s);
    });
  }

  async function unpackPack() {
    var M = mem();
    if (!M) throw new Error("no asset table");
    if (M["assets/zombie/manifest.json"]) return; // single-file build: already inline
    await loadPackScript();
    var list = root.__FO_ZB || [];
    root.__FO_ZB = null;
    await Promise.all(list.map(async function (a) {
      var bytes = b64bytes(a[4]);
      var data = a[2] === 1 ? await inflate(bytes) : bytes;
      M[a[0]] = new Blob([data], { type: a[1] });
    }));
  }

  async function text(path) {
    var r = await fetch(path);
    if (!r.ok) throw new Error(path + " " + r.status);
    return r.text();
  }
  async function runScript(path) {
    var code = await text(path), run = null;
    var u = URL.createObjectURL(new Blob(["export default function (globalThis, window) {\n" + code + "\n}\n//# sourceURL=" + path], { type: "text/javascript" }));
    try { run = (await import(u)).default; }
    catch (e) {
      if (e instanceof SyntaxError) throw e;
      // no module import here (a strict host page): an inline script that hands the function over and leaves nothing behind
      var key = "f" + Math.random().toString(36).slice(2), s = document.createElement("script");
      win[key] = function (f) { run = f; };
      s.textContent = key + "(function (globalThis, window) {\n" + code + "\n});";
      document.head.appendChild(s); s.remove(); delete win[key];
    }
    finally { URL.revokeObjectURL(u); }
    if (!run) throw new Error("could not run " + path);
    run(root, root);
  }

  // load the zombie runtime (idempotent)
  function load(onProgress) {
    if (loading) return loading;
    loading = (async function () {
      onProgress && onProgress(0.1);
      await unpackPack();
      onProgress && onProgress(0.5);
      var man = JSON.parse(await text("assets/zombie/manifest.json"));
      Z.cfg = JSON.parse(await text("assets/zombie/" + man.json.cfg));
      Z.weaponsJson = JSON.parse(await text("assets/zombie/" + man.json.weaponsJson));
      var files = man.sim.concat(man.client || []);
      for (var i = 0; i < files.length; i++) {
        await runScript("assets/zombie/" + files[i]);
        onProgress && onProgress(0.5 + 0.5 * (i + 1) / files.length);
      }
      Z.mode.register();
      if (Z.client && Z.client.install) await Z.client.install(ctx);
      return Z;
    })();
    loading.catch(function (e) { console.error("[zombie] load failed", e); loading = null; });
    return loading;
  }

  // only the texture module of the pack (src/meta/maptex.js textures the 1v1 maps with it):
  // the pack is unpacked, one script runs, the zombie runtime itself is not started
  var texReady = null;
  function loadTex() {
    if (texReady) return texReady;
    texReady = (async function () {
      await unpackPack();
      if (!Z.tex) await runScript("assets/zombie/client/tex.js");
      return Z.tex;
    })();
    texReady.catch(function (e) { console.error("[zombie] texture module failed", e); texReady = null; });
    return texReady;
  }

  // ---- menu entries -------------------------------------------------------
  var STYLE = ".zb-nvb .nb b{color:#9be26a}.zb-nvb.zb-daily .nb b{color:#ffd166}.zb-nvb:hover .nb b{filter:brightness(1.2)}";
  function injectMenu() {
    var nav = document.querySelector(".fo-menu nav.mm");
    if (!nav || nav.querySelector(".zb-nvb")) return;
    var help = nav.querySelector('[data-act="settings"]');
    function btn(cls, zh, en, fn) {
      var b = document.createElement("button");
      b.className = "nvb zb-nvb " + cls;
      b.innerHTML = '<span class="nb"><b>' + T(zh, en) + "</b><em>" + "ZOMBIES" + "</em></span>";
      b.addEventListener("click", function (e) { e.stopPropagation(); e.preventDefault(); fn(); }, true);
      nav.insertBefore(b, help || null);
    }
    btn("zb-play", "僵尸模式", "Zombies", function () { open("lobby"); });
    // one entry only: a 7th menu row would push "How to play" under the footer at 720p.
    // The daily challenge is reached from the zombie lobby.
  }
  function open(what) {
    var note = document.createElement("div");
    note.className = "zb-loading";
    note.style.cssText = "position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9999;padding:18px 28px;background:#0d1626ee;color:#cfe8ff;font:600 16px/1.4 system-ui,sans-serif;border:2px solid #000;box-shadow:4px 4px 0 #000";
    note.textContent = T("正在载入僵尸模式…", "Loading zombie mode…");
    document.body.appendChild(note);
    load(function (f) { note.textContent = T("正在载入僵尸模式… ", "Loading zombie mode… ") + Math.round(f * 100) + "%"; }).then(function () {
      note.remove();
      Z.client.open(what);
    }, function (e) {
      note.textContent = T("僵尸模式载入失败：", "Zombie mode failed to load: ") + (e && e.message || e);
      setTimeout(function () { note.remove(); }, 4000);
    });
  }

  // ---- menu-level extras (src/meta): tutorials, mode blurbs, feedback, shells and paints ----
  // Small files in the main pack, evaluated at startup in manifest order. A failure here
  // must never keep the game from starting, so it is logged and ignored.
  var metaReady = null;
  function loadMeta(c) {
    if (metaReady) return metaReady;
    metaReady = (async function () {
      var man = JSON.parse(await text("assets/meta/manifest.json"));
      for (var i = 0; i < man.files.length; i++) await runScript("assets/meta/" + man.files[i]);
      if (root._foM && root._foM.install) root._foM.install(c);
      return root._foM;
    })().catch(function (e) { console.error("[meta] load failed", e); return null; });
    return metaReady;
  }
  function meta(fn, a, b) { var M = root._foM; if (M && M.ctx && M[fn]) { try { M[fn](a, b); } catch (e) { console.error("[meta] " + fn, e); } } }

  // forwarded client-module callbacks (see P19); inactive until the runtime is loaded
  hooks.client = {
    init: function (c) {
      ctx = c;
      loadMeta(c);
      var st = document.createElement("style");
      st.textContent = STYLE;
      document.head.appendChild(st);
      new MutationObserver(injectMenu).observe(c.ui, { childList: true, subtree: true });
      injectMenu();
      // ?zombie / ?zbench=N / ?daily start directly (dev and benchmark helpers)
      var p = c.params;
      if (p && (p.has("zombie") || p.has("zbench") || p.has("zdaily"))) load().then(function () { Z.client.fromParams(p); });
    },
    onMapChange: function (c) { return Z.client && Z.client.onMapChange ? Z.client.onMapChange(c) : undefined; },
    onMatchStart: function (c) { if (Z.client && Z.client.onMatchStart) Z.client.onMatchStart(c); meta("onMatchStart", c); },
    onMatchEnd: function (c) { if (Z.client && Z.client.onMatchEnd) Z.client.onMatchEnd(c); meta("onMatchEnd", c); },
    update: function (dt, c) { if (Z.client && Z.client.update) Z.client.update(dt, c); meta("update", dt, c); }
  };
  Z.entry = { load: load, loadTex: loadTex, open: open, lang: lang };
})();
