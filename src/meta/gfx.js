/*
 * src/meta/gfx.js - two picture settings, reached from the menu dock.
 *
 *  - Look ("gfx"): "real" uses photo textures and lamps on the maps that have them
 *    (src/zombie/client/tex.js; so far the train and the training camp), "toon" keeps
 *    the flat colours everywhere. Read when a map is generated: applies after a reload.
 *  - Outlines ("ink"): the black lines the game draws round map geometry (objects named
 *    "ink") and the black hull round characters (materials with a uWidth uniform).
 *    "full" leaves them, "thin" halves their width, "off" hides them. Applies at once.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;
  var SCALE = { full: 1, thin: 0.45, off: 0 };
  var last = 0;

  function eachInk(fn) {
    var c = M.ctx, roots = [];
    if (c && c.scene) roots.push(c.scene);
    try { var vr = c.modules.viewmodel.root; if (vr) roots.push(vr); } catch (e) {}
    roots.forEach(function (r) {
      r.traverse(function (o) {
        var m = o.material;
        if (o.name === "ink" && m) fn(o, m, "line");
        else if (o.isMesh && m && m.uniforms && m.uniforms.uWidth) fn(o, m, "hull");
      });
    });
  }
  function apply() {
    var defInk = M.data.gfx === "toon" ? 1 : 0;
    var k = M.data.ink ? (SCALE[M.data.ink] == null ? defInk : SCALE[M.data.ink]) : defInk;
    eachInk(function (o, m, kind) {
      if (o.userData._fmVis == null) o.userData._fmVis = o.visible;
      if (kind === "line") {
        if (m.userData._fmW == null) m.userData._fmW = m.linewidth;
        m.linewidth = m.userData._fmW * (k || 1);
        if (k === 0) o.visible = false; else if (o.userData._fmOff) o.visible = true;
        o.userData._fmOff = k === 0;
      } else {
        // the game rewrites uWidth from userData.outlinePx when the window is resized
        if (m.userData._fmPx == null) m.userData._fmPx = m.userData.outlinePx || m.uniforms.uWidth.value;
        var base = m.userData._fmPx, cur = m.userData.outlinePx || base, ratio = base ? m.uniforms.uWidth.value / cur : 1;
        m.userData.outlinePx = base * k; m.uniforms.uWidth.value = base * k * (isFinite(ratio) && ratio > 0 ? ratio : 1);
        o.userData._fmHull = true;
      }
    });
  }
  function open() {
    var dlg = M.modal("");
    function row(key, opts) {
      return "<div class='fm-row'>" + opts.map(function (o) {
        var on = (M.data[key] || opts[0][0]) === o[0];
        return "<button class='fm-btn' data-k='" + key + "' data-v='" + o[0] + "' style='min-width:150px;text-align:left;" + (on ? "outline:3px solid #2FE0CF;" : "") + "'>" + o[1] + "<br><small style='opacity:.7;font-weight:500;letter-spacing:.04em'>" + o[2] + "</small></button>";
      }).join("") + "</div>";
    }
    function draw() {
      dlg.box.innerHTML = "<h2>" + T("画面", "Picture") + "<small>GRAPHICS</small></h2>" +
        "<p><b>" + T("画风", "Look") + "</b> · " + T("写实贴图适用于全部对战地图与僵尸地图；切换后刷新页面生效。", "Photo textures apply across all duel and zombie maps; reload the page after changing this.") + "</p>" +
        row("gfx", [["real", T("写实贴图", "Photo textures"), T("照片材质 · 动态光影", "photo materials · lighting")], ["toon", T("卡通色块", "Flat colours"), T("原始风格 · 最省性能", "the original look · fastest")]]) +
        "<p style='margin-top:18px'><b>" + T("黑色描边", "Black outlines") + "</b> · " + T("地图和人物轮廓上的黑线，立刻生效。", "The black lines round the map and the characters; applies at once.") + "</p>" +
        row("ink", [["full", T("原样", "Full"), T("默认", "default")], ["thin", T("细", "Thin"), T("线宽减半", "half width")], ["off", T("关", "Off"), T("没有描边", "no outlines")]]) +
        "<div class='fm-row' style='margin-top:18px'><button class='fm-btn' data-close='1'>" + T("关闭", "Close") + "</button></div>";
    }
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (b.dataset.close) return dlg.close();
      var was = M.data[b.dataset.k]; M.data[b.dataset.k] = b.dataset.v; M.save();
      if (b.dataset.k === "ink") apply();
      else if (was !== b.dataset.v) M.toast(T("刷新页面后生效", "Applies after a reload"));
      draw();
    });
    draw();
  }
  var contextLost = false;
  var contextWired = false;
  function wireWebGLRecovery(ctx) {
    if (contextWired || typeof document === "undefined") return;
    var renderer = ctx && ctx.renderer;
    var canvas = (renderer && renderer.domElement) || document.querySelector("canvas");
    if (!canvas || typeof canvas.addEventListener !== "function") return;
    contextWired = true;
    canvas.addEventListener("webglcontextlost", function (e) {
      if (e && typeof e.preventDefault === "function") e.preventDefault();
      contextLost = true;
      try { M.toast(T("画面上下文中断，正在恢复…", "Graphics context lost, restoring..."), 3200); } catch (err) {}
    }, false);
    canvas.addEventListener("webglcontextrestored", function () {
      contextLost = false;
      try {
        if (renderer && typeof renderer.setSize === "function") {
          var w = Math.max(1, root.innerWidth || canvas.clientWidth || 1);
          var h = Math.max(1, root.innerHeight || canvas.clientHeight || 1);
          renderer.setSize(w, h, false);
        }
      } catch (err) {}
      try { apply(); } catch (err) {}
      try { M.toast(T("画面已恢复", "Graphics restored"), 2000); } catch (err) {}
    }, false);
    if (renderer && typeof renderer.setSize === "function" && !renderer._foSafeSize) {
      var origSetSize = renderer.setSize.bind(renderer);
      renderer.setSize = function (w, h, updateStyle) {
        if (contextLost) return;
        var sw = Number.isFinite(w) && w > 0 ? w : 1;
        var sh = Number.isFinite(h) && h > 0 ? h : 1;
        return origSetSize(sw, sh, updateStyle);
      };
      renderer._foSafeSize = true;
    }
  }
  M.gfx = { open: open, apply: apply, isContextLost: function () { return contextLost; } };
  M.register({
    install: function (ctx) { wireWebGLRecovery(ctx); setTimeout(apply, 0); },
    onMatchStart: function (ctx) { wireWebGLRecovery(ctx); last = 0; apply(); },
    // new characters, drops and map pieces appear during a match: look again now and then
    update: function (dt) { if (contextLost || !M.data.ink || M.data.ink === "full") return; last += dt; if (last > 2.5) { last = 0; apply(); } }
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
