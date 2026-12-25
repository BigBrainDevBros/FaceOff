/*
 * src/meta/perf.js - Live Performance Monitor (F8) & Adaptive Auto-Quality Scaler.
 * Tracks rolling 90-frame FPS, mean/P95 frame time, and WebGL render stats at 4Hz
 * with zero per-frame allocations, and dynamically steps quality down/up with
 * hysteresis when frame rate dips below 42 FPS during active combat.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;
  var TIERS = ["low", "medium", "high"];

  var CSS = [
    ".fm-perf{position:fixed;left:14px;top:14px;z-index:8900;pointer-events:none;background:rgba(8,14,24,.84);border:1.5px solid rgba(47,224,207,.45);padding:6px 10px;color:#E6EEF8;font:700 11px/1.35 ui-monospace,SFMono-Regular,monospace;font-variant-numeric:tabular-nums;min-width:158px}",
    ".fm-perf b{color:#2FE0CF}.fm-perf .warn{color:#F2BD4B}.fm-perf .bad{color:#F04747}",
    ".fm-perf-row{display:flex;justify-content:space-between;gap:10px}"
  ].join("");

  function ensure() {
    if (!M.data.perf || typeof M.data.perf !== "object") {
      M.data.perf = { overlay: false, autoQuality: true };
    }
    if (typeof M.data.perf.overlay !== "boolean") M.data.perf.overlay = false;
    if (typeof M.data.perf.autoQuality !== "boolean") M.data.perf.autoQuality = true;
    return M.data.perf;
  }

  var ring = new Float32Array(90);
  var scratch = new Float32Array(90);
  var rIdx = 0, rCount = 0;
  var hudEl = null, uiAccum = 0;
  var lowTimer = 0, highTimer = 0, baseTier = null;
  var lastStats = { fps: 60, ms: 16.6, p95: 16.6, calls: 0, tris: 0, geoms: 0, tex: 0, heapMB: 0, tier: "medium" };

  function computeStats(ctx) {
    if (!rCount) return lastStats;
    var sum = 0;
    for (var i = 0; i < rCount; i++) {
      var v = ring[i];
      sum += v;
      scratch[i] = v;
    }
    // Simple insertion sort on small 90-element scratch buffer (zero GC)
    for (var a = 1; a < rCount; a++) {
      var key = scratch[a], b = a - 1;
      while (b >= 0 && scratch[b] > key) { scratch[b + 1] = scratch[b]; b--; }
      scratch[b + 1] = key;
    }
    var mean = sum / rCount;
    var p95 = scratch[Math.min(rCount - 1, Math.floor(rCount * 0.95))];
    var fps = mean > 0.1 ? Math.min(240, 1000 / mean) : 60;
    var rInfo = ctx && ctx.renderer && ctx.renderer.info && ctx.renderer.info.render;
    var mInfo = ctx && ctx.renderer && ctx.renderer.info && ctx.renderer.info.memory;
    var pMem = typeof performance !== "undefined" && performance && performance.memory;
    var q = (ctx && ctx.settings && ctx.settings.get && ctx.settings.get("quality")) || "medium";
    lastStats.fps = Math.round(fps);
    lastStats.ms = +mean.toFixed(1);
    lastStats.p95 = +p95.toFixed(1);
    lastStats.calls = rInfo ? (rInfo.calls | 0) : 0;
    lastStats.tris = rInfo ? (rInfo.triangles | 0) : 0;
    lastStats.geoms = mInfo ? (mInfo.geometries | 0) : 0;
    lastStats.tex = mInfo ? (mInfo.textures | 0) : 0;
    lastStats.heapMB = pMem && pMem.usedJSHeapSize ? Math.round(pMem.usedJSHeapSize / 1048576) : 0;
    lastStats.tier = q;
    return lastStats;
  }

  function stepAutoQuality(dt, ctx, fps) {
    var cfg = ensure();
    if (!cfg.autoQuality || !ctx || !ctx.settings || !ctx.settings.get || !ctx.settings.set) return null;
    var cur = ctx.settings.get("quality") || "medium";
    if (!baseTier) baseTier = cur;
    var curIdx = TIERS.indexOf(cur);
    var baseIdx = TIERS.indexOf(baseTier);
    if (curIdx < 0) curIdx = 1;
    if (baseIdx < 0) baseIdx = curIdx;

    if (fps < 42 && curIdx > 0) {
      lowTimer += dt;
      highTimer = 0;
      if (lowTimer >= 3.0) {
        lowTimer = 0;
        var nextDown = TIERS[curIdx - 1];
        ctx.settings.set("quality", nextDown);
        M.toast(M.fmt(T("性能自适应：画质已降至 {q}", "Auto-Quality: stepped down to {q}"), { q: nextDown.toUpperCase() }), 2400);
        return nextDown;
      }
    } else if (fps >= 58 && curIdx < baseIdx) {
      highTimer += dt;
      lowTimer = 0;
      if (highTimer >= 12.0) {
        highTimer = 0;
        var nextUp = TIERS[curIdx + 1];
        ctx.settings.set("quality", nextUp);
        M.toast(M.fmt(T("性能恢复：画质已提升至 {q}", "Auto-Quality: restored to {q}"), { q: nextUp.toUpperCase() }), 2200);
        return nextUp;
      }
    } else {
      lowTimer = Math.max(0, lowTimer - dt * 0.5);
      highTimer = Math.max(0, highTimer - dt * 0.5);
    }
    return null;
  }

  function hideOverlay() {
    if (hudEl) { hudEl.remove(); hudEl = null; }
  }

  function renderOverlay(st) {
    if (typeof document === "undefined" || !document.body) return;
    if (!ensure().overlay) { hideOverlay(); return; }
    var cls = st.fps < 40 ? "bad" : st.fps < 55 ? "warn" : "";
    var memLine = (st.heapMB ? st.heapMB + "MB · " : "") + st.geoms + "G/" + st.tex + "T";
    var html =
      "<div class='fm-perf-row'><span>FPS</span><b class='" + cls + "'>" + st.fps + "</b></div>" +
      "<div class='fm-perf-row'><span>FRAME / P95</span><b>" + st.ms + " / " + st.p95 + " ms</b></div>" +
      "<div class='fm-perf-row'><span>DRAW / TRIS</span><b>" + st.calls + " / " + st.tris + "</b></div>" +
      "<div class='fm-perf-row'><span>MEM / GPU</span><b>" + memLine + "</b></div>" +
      "<div class='fm-perf-row'><span>QUALITY</span><b>" + M.esc(String(st.tier).toUpperCase()) + (ensure().autoQuality ? " · AUTO" : "") + "</b></div>";
    if (!hudEl) {
      hudEl = M.el("div", "fm-perf", html);
      document.body.appendChild(hudEl);
    } else {
      hudEl.innerHTML = html;
    }
  }

  function toggleOverlay() {
    var c = ensure();
    c.overlay = !c.overlay;
    M.save();
    if (!c.overlay) hideOverlay();
    else renderOverlay(lastStats);
    return c.overlay;
  }

  function open() {
    var c = ensure();
    var dlg = M.modal("");
    function draw() {
      var st = lastStats;
      dlg.box.innerHTML =
        "<h2>" + T("性能监控与自适应画质", "Performance & Auto-Quality") + "<small>F8</small></h2>" +
        "<p>" + T("实时监测帧率、P95 帧时与 WebGL 渲染负载；启用自适应画质后，团战掉帧时会自动平滑降档并在流畅后恢复。", "Monitor live FPS, P95 frame time, and WebGL draw calls. Auto-Quality steps down smoothly during FPS dips and restores with hysteresis.") + "</p>" +
        "<div class='fm-cgrid'>" +
          "<div class='fm-cstat'><b>" + st.fps + "</b><em>FPS</em></div>" +
          "<div class='fm-cstat'><b>" + st.p95 + "ms</b><em>P95</em></div>" +
          "<div class='fm-cstat'><b>" + st.calls + "</b><em>DRAW CALLS</em></div>" +
          "<div class='fm-cstat'><b>" + M.esc(String(st.tier).toUpperCase()) + "</b><em>QUALITY</em></div>" +
        "</div>" +
        "<div class='fm-av-tog'>" +
          "<label><input type='checkbox' data-b='overlay'" + (c.overlay ? " checked" : "") + "> " + T("显示性能悬浮窗 (F8)", "Show Performance Overlay (F8)") + "</label>" +
          "<label><input type='checkbox' data-b='autoQuality'" + (c.autoQuality ? " checked" : "") + "> " + T("启用动态自适应画质", "Enable Adaptive Auto-Quality") + "</label>" +
        "</div>" +
        "<div class='fm-row' style='margin-top:10px'><button class='fm-btn pri' data-a='close'>" + T("保存并关闭", "Save & Close") + "</button></div>";
    }
    dlg.box.addEventListener("change", function (e) {
      var t = e.target; if (!t || !t.dataset.b) return;
      c[t.dataset.b] = !!t.checked;
      M.save();
      if (!c.overlay) hideOverlay(); else renderOverlay(lastStats);
      draw();
    });
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (b && b.dataset.a === "close") { M.save(); dlg.close(); }
    });
    draw();
  }

  function onUpdate(dt, ctx) {
    if (!Number.isFinite(dt) || dt <= 0 || dt > 0.5) return;
    ring[rIdx] = dt * 1000;
    rIdx = (rIdx + 1) % ring.length;
    if (rCount < ring.length) rCount++;
    uiAccum += dt;
    if (uiAccum >= 0.25) {
      var stepDt = uiAccum;
      uiAccum = 0;
      var st = computeStats(ctx);
      if (ensure().overlay) renderOverlay(st);
      if (ctx && ctx.game && ctx.game.inMatch && !(ctx.hud && ctx.hud.paused) && rCount >= 30) {
        stepAutoQuality(stepDt, ctx, st.fps);
      }
    }
  }

  M.perf = {
    ensure: ensure,
    stats: function () { return lastStats; },
    computeStats: computeStats,
    stepAutoQuality: stepAutoQuality,
    toggleOverlay: toggleOverlay,
    open: open,
    _resetAuto: function (ceiling) { baseTier = ceiling || null; lowTimer = 0; highTimer = 0; }
  };

  M.register({
    install: function () {
      M.css(CSS);
      ensure();
      if (typeof window !== "undefined" && window.addEventListener) {
        window.addEventListener("keydown", function (ev) {
          if (ev && ev.key === "F8" && !ev.repeat && !(M.isTyping && M.isTyping())) {
            ev.preventDefault();
            toggleOverlay();
          }
        });
      }
    },
    onMatchStart: function (ctx) {
      lowTimer = 0; highTimer = 0;
      baseTier = (ctx && ctx.settings && ctx.settings.get && ctx.settings.get("quality")) || "medium";
    },
    update: onUpdate
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
