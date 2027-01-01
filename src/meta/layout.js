/*
 * src/meta/layout.js - Unified Responsive Layout, Viewport Scaling & Overlap Prevention.
 * Classifies active viewport geometry (sm/md/lg/ultra/short/portrait), exposes fluid CSS
 * custom properties and explicit z-index tiers, adapts homepage rails and modals cleanly
 * across mobile, laptop, desktop, and ultrawide screens, and prevents HUD collisions on
 * resize, orientation change, and notched/safe-area displays.
 */
(function (root) {
  "use strict";
  var M = root._foM;

  var CSS = [
    // Explicit z-index layering & safe-area defaults
    ":root{--fo-z-qbuy:8600;--fo-z-kf:8720;--fo-z-recap:8780;--fo-z-call:8830;--fo-z-hm:8860;--fo-z-perf:8900;--fo-z-modal:9000;--fo-z-toast:9500;--fo-safe-t:max(12px,env(safe-area-inset-top,0px));--fo-safe-r:max(14px,env(safe-area-inset-right,0px));--fo-safe-b:max(14px,env(safe-area-inset-bottom,0px));--fo-safe-l:max(14px,env(safe-area-inset-left,0px));--fo-rail-x:clamp(24px,4vw,96px)}",

    // Explicit z-index assignments & overlap-free fluid HUD positioning
    ".fm-qbuy{z-index:var(--fo-z-qbuy)!important;bottom:var(--fo-safe-b)!important;max-width:calc(100vw - var(--fo-safe-l) - var(--fo-safe-r));flex-wrap:wrap;justify-content:center;box-sizing:border-box}",
    ".fm-kf{z-index:var(--fo-z-kf)!important;right:var(--fo-safe-r)!important;top:clamp(62px,9vh,98px)!important;max-width:min(340px,44vw)!important}",
    ".fm-kf-row{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    ".fm-recap{z-index:var(--fo-z-recap)!important;bottom:calc(88px + var(--fo-safe-b))!important;max-width:min(540px,calc(100vw - 28px))!important;box-sizing:border-box}",
    ".fm-call{z-index:var(--fo-z-call)!important;top:clamp(88px,14vh,154px)!important;max-width:calc(100vw - 32px);box-sizing:border-box}",
    ".fm-hm{z-index:var(--fo-z-hm)!important}",
    ".fm-perf{z-index:var(--fo-z-perf)!important;left:var(--fo-safe-l)!important;top:var(--fo-safe-t)!important}",
    ".fm-veil{z-index:var(--fo-z-modal)!important;padding:var(--fo-safe-t) var(--fo-safe-r) var(--fo-safe-b) var(--fo-safe-l);box-sizing:border-box}",
    ".fm-box{width:min(740px,calc(100vw - 24px))!important;max-height:min(88dvh,calc(100vh - 28px))!important;box-sizing:border-box}",
    ".fm-toast{z-index:var(--fo-z-toast)!important;max-width:min(520px,calc(100vw - 32px));text-align:center;box-sizing:border-box}",

    // the online counter sits under the player card's column otherwise: bottom right, above the footer
    ".pg-main .onl{top:auto!important;bottom:calc(92px + var(--fo-safe-b))!important;right:auto!important;left:96px!important;height:34px!important;padding:0 14px!important;font-size:13px!important}.pg-main .onl b{font-size:19px!important}",

    // the "play modes" heading was drawn on top of the logo's tag line: drop it, start the list below the tag line
    ".pg-main nav.mm .fm-sec.play{display:none!important}.pg-main nav.mm{top:304px!important}",

    // Ultrawide displays (>= 2200px or aspect >= 2.15): expand safe frame cleanly
    "html.fo-vp-ultra .pg-main .logo,html.fo-vp-ultra .pg-main nav.mm{left:max(72px,calc((100vw - 2040px) / 2))!important}",
    "html.fo-vp-ultra .pg-main .fm-dock{right:max(72px,calc((100vw - 2040px) / 2))!important}",
    "html.fo-vp-ultra .fm-box{width:min(860px,calc(100vw - 28px))!important}",
    // Desktop (lg: 1440px..2199px): fluid rails eliminating excess center void
    "html.fo-vp-lg .pg-main .logo{left:clamp(28px,3.6vw,72px)!important}",
    "html.fo-vp-lg .pg-main nav.mm{left:clamp(28px,3.6vw,72px)!important;top:clamp(210px,26vh,286px)!important;width:min(620px,47vw)!important}",
    "html.fo-vp-lg .pg-main .fm-dock{right:clamp(28px,3.6vw,72px)!important;width:min(440px,34vw)!important}",

    // Medium laptops & tablets (900px..1439px): fluid column widths with guaranteed center gap
    "html.fo-vp-md .pg-main .logo{left:clamp(24px,3.2vw,56px)!important;top:24px!important;transform:scale(.56)!important}",
    "html.fo-vp-md .pg-main nav.mm{left:clamp(24px,3.2vw,56px)!important;top:226px!important;width:min(540px,50vw)!important;gap:8px!important}",
    "html.fo-vp-md .pg-main .fm-dock{right:clamp(24px,3.2vw,56px)!important;top:28px!important;width:min(380px,36vw)!important}",
    "html.fo-vp-md .pg-main nav.mm .nvb.pri b{font-size:28px!important}",
    "html.fo-vp-md .pg-main nav.mm .fm-mgrid .nvb b{font-size:20px!important}",
    "html.fo-vp-md .pg-main nav.mm .fm-beta-top b{font-size:22px!important}",

    // Compact / Short-height viewports (height < 640px, e.g. landscape phones & split-screen)
    "html.fo-vp-short .fm-kf-row:nth-child(n+4){display:none}",
    "html.fo-vp-short .fm-recap{bottom:calc(64px + var(--fo-safe-b))!important;padding:7px 12px!important;font-size:12px!important}",
    "html.fo-vp-short .fm-call{top:68px!important;padding:5px 14px!important}",
    "html.fo-vp-short .fm-call b{font-size:15px!important}",
    "html.fo-vp-short .fm-qbuy{padding:4px 7px!important;gap:4px!important}",
    "html.fo-vp-short .fm-qbuy button{padding:4px 7px!important;font-size:10px!important}",
    "html.fo-vp-short .fm-perf{font-size:10px!important;padding:4px 7px!important;min-width:132px!important}",
    "html.fo-vp-short .fm-box{padding:14px 16px!important}",

    // Small & Portrait viewports (< 900px or portrait orientation): clean vertical scrollable homepage stack, zero overlaps
    "html.fo-vp-sm .pg-main,html.fo-vp-portrait .pg-main{display:flex!important;flex-direction:column!important;align-items:stretch!important;gap:14px!important;overflow-y:auto!important;overflow-x:hidden!important;padding:calc(16px + var(--fo-safe-t)) var(--fo-safe-r) calc(24px + var(--fo-safe-b)) var(--fo-safe-l)!important;box-sizing:border-box!important;pointer-events:auto!important}",
    "html.fo-vp-sm .pg-main .logo,html.fo-vp-portrait .pg-main .logo{position:static!important;transform:none!important;margin:0 0 4px!important}",
    "html.fo-vp-sm .pg-main nav.mm,html.fo-vp-portrait .pg-main nav.mm{position:static!important;width:100%!important;max-width:680px!important;margin:0 auto!important;gap:8px!important}",
    "html.fo-vp-sm .pg-main .fm-dock,html.fo-vp-portrait .pg-main .fm-dock{position:static!important;width:100%!important;max-width:680px!important;margin:0 auto!important}",
    "html.fo-vp-sm .pg-main nav.mm .fm-mgrid,html.fo-vp-portrait .pg-main nav.mm .fm-mgrid{grid-template-columns:1fr!important}",
    "html.fo-vp-sm .pg-main nav.mm .fm-sysrow,html.fo-vp-portrait .pg-main nav.mm .fm-sysrow{grid-template-columns:1fr!important}",
    "html.fo-vp-sm .pg-main nav.mm .fm-beta-card,html.fo-vp-portrait .pg-main nav.mm .fm-beta-card{flex-direction:column!important;align-items:flex-start!important;gap:10px!important;padding:14px 16px!important}",
    "html.fo-vp-sm .pg-main nav.mm .nvb.pri b,html.fo-vp-portrait .pg-main nav.mm .nvb.pri b{font-size:26px!important}",
    "html.fo-vp-sm .fm-box{padding:16px!important}",
    "html.fo-vp-sm .fm-box h2{font-size:20px!important}",
    "html.fo-vp-sm .fm-ld-grid,html.fo-vp-sm .fm-xh-grid,html.fo-vp-sm .fm-av-grid{grid-template-columns:1fr!important}",
    "html.fo-vp-sm .fm-cgrid{grid-template-columns:repeat(2,1fr)!important}",
    "html.fo-vp-sm .fm-kf-row:nth-child(n+4){display:none}",
    "@media (pointer:coarse){.fm-btn,.nvb,.fm-box button{touch-action:manipulation;min-height:44px}.fm-box input,.fm-box select,.fm-box textarea{font-size:max(16px,1em)}.fm-box{overscroll-behavior:contain;-webkit-overflow-scrolling:touch}}"
  ].join("");

  var VP_CLASSES = ["fo-vp-sm", "fo-vp-md", "fo-vp-lg", "fo-vp-ultra", "fo-vp-short", "fo-vp-portrait"];
  var state = { width: 1280, height: 720, aspect: 1.78, tier: "md", short: false, portrait: false, hudScale: 1 };
  var rafId = 0;

  function classify(w, h) {
    var width = Math.max(240, Math.round(Number(w) || 1280));
    var height = Math.max(240, Math.round(Number(h) || 720));
    var aspect = +(width / height).toFixed(3);
    var tier = width < 900 ? "sm" : width < 1440 ? "md" : (width >= 2200 || aspect >= 2.15) ? "ultra" : "lg";
    var isShort = height < 640;
    var isPortrait = height > width;
    var hudScale = +Math.max(0.78, Math.min(1.12, Math.min(width / 1280, height / 720))).toFixed(3);
    return { width: width, height: height, aspect: aspect, tier: tier, short: isShort, portrait: isPortrait, hudScale: hudScale };
  }

  function apply(w, h) {
    var vw = w != null ? w : (root.visualViewport ? root.visualViewport.width : (root.innerWidth || 1280));
    var vh = h != null ? h : (root.visualViewport ? root.visualViewport.height : (root.innerHeight || 720));
    state = classify(vw, vh);
    try {
      var el = typeof document !== "undefined" && document.documentElement;
      if (el) {
        if (el.classList) {
          for (var i = 0; i < VP_CLASSES.length; i++) el.classList.remove(VP_CLASSES[i]);
          el.classList.add("fo-vp-" + state.tier);
          if (state.short) el.classList.add("fo-vp-short");
          if (state.portrait) el.classList.add("fo-vp-portrait");
        }
        if (el.style && el.style.setProperty) {
          el.style.setProperty("--fo-vw", state.width + "px");
          el.style.setProperty("--fo-vh", state.height + "px");
          el.style.setProperty("--fo-aspect", String(state.aspect));
          el.style.setProperty("--fo-hud-scale", String(state.hudScale));
        }
      }
    } catch (e) {}
    return state;
  }

  function scheduleApply() {
    if (rafId) return;
    var raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : function (fn) { return setTimeout(fn, 16); };
    rafId = raf(function () {
      rafId = 0;
      apply();
    });
  }

  M.layout = {
    classify: classify,
    apply: apply,
    state: function () { return state; }
  };

  M.register({
    install: function () {
      M.css(CSS);
      M.css([
        ".pg-main .nvb .nb b,.pg-main .nvb .nb em,.fm-chip span,.fm-chip i,.fm-acct-btn,.fm-beta-cta,.fm-kpi span,.fo-mode-cat button,.fo-mode-cat span,.tabs button{white-space:nowrap;word-break:keep-all}",
        ".pg-main .nvb,.fm-chip,.fm-card,.fm-beta-main,.fm-who{min-width:0}",
        ".pg-main .nvb .fm-d,.fm-beta-desc{word-break:keep-all;overflow-wrap:break-word}",
        ".fo-mode-cat{display:flex;align-items:center;gap:6px;width:100%}",
        ".fo-mode-cat .btn{min-height:36px;border-radius:8px;font-weight:700;letter-spacing:.03em;transition:background .15s,border-color .15s,color .15s}",
        ".pg-set .set{max-width:1180px;margin:0 auto}",
        ".pg-set .tabs{gap:6px}",
        ".pg-set .tabs button{border-radius:8px;min-height:42px;text-align:left;padding:0 14px}",
        "@media (max-width:900px){.pg-set .set{flex-direction:column;left:16px;right:16px;top:96px;bottom:16px;gap:12px}.pg-set .tabs{width:100%;flex-direction:row;overflow-x:auto;padding-bottom:4px}.pg-set .tabs button{flex:none;text-align:center}.fo-mode-cat .btn{min-height:44px}}",
        "@media (pointer:coarse){.fm-acct-btn,.fm-chip,.fo-mode-cat .btn{min-height:44px}}"
      ].join(""));
      apply();
      if (typeof root.addEventListener === "function") {
        root.addEventListener("resize", scheduleApply);
        root.addEventListener("orientationchange", scheduleApply);
      }
      if (root.visualViewport && typeof root.visualViewport.addEventListener === "function") {
        root.visualViewport.addEventListener("resize", scheduleApply);
      }
    },
    onMatchStart: function () { apply(); }
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
