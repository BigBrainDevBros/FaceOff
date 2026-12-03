/*
 * src/meta/aimassist.js - Configurable Aim Assistance (target magnetism,
 * quadratic angular/distance falloff, exponential smoothing, ADS boost)
 * and Camera / View Readability controls (FOV, Compact Viewmodel, Exposure).
 * Runs purely client-side for the local human player via ctx.input.setView()
 * and strictly requires sim.canSee() (never tracks through walls or smoke).
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;
  var DEG = Math.PI / 180;

  var CSS = [
    ".fm-av-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:8px 0 10px}",
    ".fm-av-c{background:#122036;border:2px solid #000;padding:8px 10px;font:700 12px/1.25 system-ui,sans-serif}",
    ".fm-av-c label{display:flex;justify-content:space-between;color:#BFD3EA;margin-bottom:4px}",
    ".fm-av-c b{color:#2FE0CF;font-variant-numeric:tabular-nums}",
    ".fm-av-c input[type=range]{width:100%}",
    ".fm-av-tog{display:flex;gap:14px;flex-wrap:wrap;background:#0E1A2E;border:1.5px solid rgba(255,255,255,.15);padding:8px 10px;margin:8px 0;font:700 12px/1.2 system-ui,sans-serif}",
    ".fm-av-tog label{display:flex;align-items:center;gap:6px;cursor:pointer;color:#F2EBDC}"
  ].join("");

  function clamp(v, lo, hi, def) {
    var n = Number(v);
    if (!Number.isFinite(n)) return def;
    return Math.max(lo, Math.min(hi, n));
  }

  function defaults() {
    return {
      enabled: true,
      strength: 0.28,
      fovDeg: 6.5,
      maxRange: 38,
      adsBoost: 1.35,
      smoothing: 0.22,
      fovH: 90,
      vmCompact: false,
      exposure: 1.06
    };
  }

  function sanitize(raw) {
    var d = defaults(), r = raw || {};
    return {
      enabled: r.enabled !== false,
      strength: +clamp(r.strength, 0, 1, d.strength).toFixed(2),
      fovDeg: +clamp(r.fovDeg, 2, 14, d.fovDeg).toFixed(1),
      maxRange: Math.round(clamp(r.maxRange, 15, 60, d.maxRange)),
      adsBoost: +clamp(r.adsBoost, 1, 1.8, d.adsBoost).toFixed(2),
      smoothing: +clamp(r.smoothing, 0.08, 0.5, d.smoothing).toFixed(2),
      fovH: Math.round(clamp(r.fovH, 75, 105, d.fovH)),
      vmCompact: !!r.vmCompact,
      exposure: +clamp(r.exposure, 0.92, 1.2, d.exposure).toFixed(2)
    };
  }

  function ensure() {
    M.data.aimview = sanitize(M.data.aimview);
    return M.data.aimview;
  }

  function wrapAngle(a) {
    a = (a + Math.PI) % (Math.PI * 2);
    if (a < 0) a += Math.PI * 2;
    return a - Math.PI;
  }

  // Compute gentle angular delta (yaw, pitch) toward the best visible enemy in cone.
  // Never locks onto heads (targets upper torso), respects sim.canSee, and applies
  // quadratic angular falloff + smooth range falloff + per-frame max step cap.
  function computeDelta(me, sim, yaw, pitch, dt, cfg, isAds) {
    if (!cfg || !cfg.enabled || cfg.strength <= 0 || !me || !me.alive || !sim || !sim.state) return null;
    var players = sim.state.players || [];
    var eyeH = me.crouched ? 1.17 : 1.62;
    var ex = me.pos[0], ey = me.pos[1] + eyeH, ez = me.pos[2];
    var coneRad = cfg.fovDeg * DEG;
    var best = null, bestAng = coneRad;

    for (var i = 0; i < players.length; i++) {
      var foe = players[i];
      if (!foe || !foe.alive || foe.id === me.id || foe.team === me.team) continue;
      if (sim.canSee && !sim.canSee(me, foe)) continue;
      var tx = foe.pos[0] - ex;
      var ty = (foe.pos[1] + (foe.crouched ? 0.84 : 1.24)) - ey;
      var tz = foe.pos[2] - ez;
      var horiz = Math.hypot(tx, tz);
      var dist = Math.hypot(horiz, ty);
      if (dist < 1.5 || dist > cfg.maxRange) continue;
      var goalYaw = Math.atan2(-tx, -tz);
      var goalPitch = Math.atan2(ty, Math.max(0.001, horiz));
      var dy = wrapAngle(goalYaw - yaw);
      var dp = goalPitch - pitch;
      var ang = Math.hypot(dy, dp);
      if (ang < bestAng) {
        bestAng = ang;
        best = { dy: dy, dp: dp, ang: ang, dist: dist };
      }
    }
    if (!best) return null;

    // Quadratic cone falloff (strongest near center, zero at cone edge)
    var coneFactor = 1 - best.ang / coneRad;
    coneFactor = coneFactor * coneFactor;
    // Distance falloff (ramp in 1.5..4.5m, taper off 75%..100% of maxRange)
    var nearMul = Math.min(1, (best.dist - 1.5) / 3.0);
    var farStart = cfg.maxRange * 0.72;
    var farMul = best.dist <= farStart ? 1 : Math.max(0, 1 - (best.dist - farStart) / Math.max(1, cfg.maxRange - farStart));
    var rate = (3.5 + cfg.strength * 9.5) * (isAds ? cfg.adsBoost : 1) * (1.15 - cfg.smoothing);
    var step = (1 - Math.exp(-rate * Math.min(0.05, Math.max(0.001, dt)))) * coneFactor * nearMul * farMul * cfg.strength;
    var maxStep = 1.4 * DEG * Math.min(2, dt * 60);
    var dYaw = best.dy * step, dPitch = best.dp * step;
    var mag = Math.hypot(dYaw, dPitch);
    if (mag > maxStep) {
      var s = maxStep / mag;
      dYaw *= s; dPitch *= s;
    }
    return { dy: dYaw, dp: dPitch, dist: best.dist, angDeg: best.ang / DEG };
  }

  function applyView(ctx) {
    if (!ctx) return;
    var cfg = ensure();
    // Apply compact viewmodel offset for improved lower-right visibility
    try {
      var vm = ctx.modules && ctx.modules.viewmodel;
      if (vm && vm.root) {
        vm.root.position.set(cfg.vmCompact ? 0.014 : 0, cfg.vmCompact ? -0.024 : 0, cfg.vmCompact ? -0.038 : 0);
      }
    } catch (e) {}
    // Apply exposure/contrast tuning
    try {
      var lk = ctx.modules && ctx.modules.look;
      if (lk && lk.pipe) lk.pipe.exposure = cfg.exposure;
    } catch (e) {}
    // Apply base horizontal FOV -> vertical FOV when not scoped/ADS
    try {
      var cam = ctx.camera, sim = ctx.sim;
      var me = sim && sim.state && sim.state.players[ctx.localId >= 0 ? ctx.localId : 0];
      var zoomed = me && me.fs && (me.fs.zoom > 0 || (me.fs.ads || 0) > 0.05);
      if (cam && cam.isPerspectiveCamera && !zoomed) {
        var aspect = cam.aspect || (16 / 9);
        var targetV = 2 * Math.atan(Math.tan((cfg.fovH * DEG) / 2) / Math.max(0.5, aspect)) / DEG;
        if (Math.abs(cam.fov - targetV) > 0.15) {
          cam.fov = targetV;
          cam.updateProjectionMatrix();
        }
      }
    } catch (e) {}
  }

  function onUpdate(dt, ctx) {
    if (!ctx || !ctx.sim || !ctx.game || !ctx.game.inMatch) return;
    applyView(ctx);
    var cfg = ensure();
    if (!cfg.enabled || cfg.strength <= 0 || ctx.spectate || (ctx.hud && ctx.hud.paused)) return;
    var inp = ctx.input;
    if (!inp || !inp.state || !inp.state.locked || !inp.setView) return;
    if (ctx.sim.state.match && ctx.sim.state.match.phase !== "combat") return;
    var me = ctx.sim.state.players[ctx.localId >= 0 ? ctx.localId : 0];
    if (!me || !me.alive) return;
    // Only assist while player is actively moving, aiming down sights, or firing
    var active = (me.speed || 0) > 0.15 || (inp.actionDown && (inp.actionDown("fire") || inp.actionDown("ads")));
    if (!active) return;
    var isAds = !!(me.fs && (me.fs.zoom > 0 || (me.fs.ads || 0) > 0.25));
    var delta = computeDelta(me, ctx.sim, inp.state.yaw, inp.state.pitch, dt, cfg, isAds);
    if (delta && (Math.abs(delta.dy) > 1e-6 || Math.abs(delta.dp) > 1e-6)) {
      inp.setView(wrapAngle(inp.state.yaw + delta.dy), Math.max(-1.5, Math.min(1.5, inp.state.pitch + delta.dp)));
    }
  }

  function open() {
    var cfg = ensure();
    var dlg = M.modal("");
    function draw() {
      dlg.box.innerHTML =
        "<h2>" + T("辅助瞄准与视角调校", "Aim Assist & View Lab") + "<small>F7</small></h2>" +
        "<p>" + T("温和可调的目标吸附与视角清晰度设置：仅对可见敌人胸部生效，绝不穿墙或自动锁头。", "Tunable target magnetism and view clarity: applies only to visible enemies' upper torso, never through walls or auto-headshot.") + "</p>" +
        "<div class='fm-av-tog'>" +
          "<label><input type='checkbox' data-b='enabled'" + (cfg.enabled ? " checked" : "") + "> " + T("启用辅助瞄准", "Enable Aim Assist") + "</label>" +
          "<label><input type='checkbox' data-b='vmCompact'" + (cfg.vmCompact ? " checked" : "") + "> " + T("紧凑持枪视角（更开阔视野）", "Compact Viewmodel") + "</label>" +
        "</div>" +
        "<div class='fm-av-grid'>" +
          "<div class='fm-av-c'><label><span>" + T("吸附强度", "Assist Strength") + "</span><b>" + Math.round(cfg.strength * 100) + "%</b></label><input type='range' min='0' max='100' data-k='strength' value='" + Math.round(cfg.strength * 100) + "'></div>" +
          "<div class='fm-av-c'><label><span>" + T("生效锥角", "Assist Cone") + "</span><b>" + cfg.fovDeg + "°</b></label><input type='range' min='2' max='14' step='0.5' data-k='fovDeg' value='" + cfg.fovDeg + "'></div>" +
          "<div class='fm-av-c'><label><span>" + T("最大生效距离", "Max Range") + "</span><b>" + cfg.maxRange + "m</b></label><input type='range' min='15' max='60' step='1' data-k='maxRange' value='" + cfg.maxRange + "'></div>" +
          "<div class='fm-av-c'><label><span>" + T("开镜倍率", "ADS Boost") + "</span><b>" + cfg.adsBoost + "x</b></label><input type='range' min='1' max='1.8' step='0.05' data-k='adsBoost' value='" + cfg.adsBoost + "'></div>" +
          "<div class='fm-av-c'><label><span>" + T("水平视野 (FOV)", "Horizontal FOV") + "</span><b>" + cfg.fovH + "°</b></label><input type='range' min='75' max='105' step='1' data-k='fovH' value='" + cfg.fovH + "'></div>" +
          "<div class='fm-av-c'><label><span>" + T("画面对比/曝光", "Exposure / Contrast") + "</span><b>" + cfg.exposure + "</b></label><input type='range' min='0.92' max='1.2' step='0.02' data-k='exposure' value='" + cfg.exposure + "'></div>" +
        "</div>" +
        "<div class='fm-row'><button class='fm-btn' data-a='reset'>" + T("恢复默认", "Reset Defaults") + "</button><button class='fm-btn pri' data-a='close'>" + T("保存并关闭", "Save & Close") + "</button></div>";
    }
    dlg.box.addEventListener("input", function (e) {
      var t = e.target; if (!t || !t.dataset.k) return;
      var k = t.dataset.k;
      cfg[k] = k === "strength" ? (+t.value) / 100 : +t.value;
      cfg = M.data.aimview = sanitize(cfg);
      M.save(); applyView(M.ctx); draw();
    });
    dlg.box.addEventListener("change", function (e) {
      var t = e.target; if (!t || !t.dataset.b) return;
      cfg[t.dataset.b] = !!t.checked;
      cfg = M.data.aimview = sanitize(cfg);
      M.save(); applyView(M.ctx); draw();
    });
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (b.dataset.a === "reset") { cfg = M.data.aimview = defaults(); M.save(); applyView(M.ctx); draw(); }
      else if (b.dataset.a === "close") { M.save(); dlg.close(); }
    });
    draw();
  }

  M.aimassist = {
    ensure: ensure,
    sanitize: sanitize,
    computeDelta: computeDelta,
    applyView: applyView,
    open: open
  };

  M.register({
    install: function () {
      M.css(CSS);
      ensure();
      if (typeof window !== "undefined" && window.addEventListener) {
        window.addEventListener("keydown", function (ev) {
          if (ev && ev.key === "F7" && !ev.repeat && !(M.isTyping && M.isTyping())) {
            ev.preventDefault();
            open();
          }
        });
      }
    },
    onMatchStart: function (ctx) { applyView(ctx); },
    update: onUpdate
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
