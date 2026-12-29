/*
 * src/meta/core.js - shared base of the menu-level extras ("meta"): first-time
 * tutorials, mode blurbs, the feedback panel, daily sign-in, the shell currency
 * and the gun paint wardrobe.
 *
 * These files live in the main pack (small, loaded at startup by
 * src/zombie/entry.js) because they have to work from the main menu. They only
 * read the game through its client context and DOM; nothing here changes the
 * simulation, so 1v1 rules and the regression hashes are unaffected.
 *
 * Everything the player earns is stored in this browser only (localStorage key
 * faceoff.meta.v1): there is no server, so no cross-device sync and no ranking.
 */
(function (root) {
  "use strict";
  var M = (root._foM = root._foM || {});
  var KEY = "faceoff.meta.v1";
  var DEF = { v: 1, shells: 0, earned: 0, sign: { last: "", streak: 0, total: 0 }, paints: ["stock"], equip: {}, tut: {}, seen: {}, touchSens: 1, knives: [], knife: "stock", gfx: "real", ink: "full", career: { matches: 0, wins: 0, losses: 0, draws: 0, kills: 0, deaths: 0, headshots: 0, damage: 0, byMap: {} } };

  M.ctx = null;
  M.lang = function () { try { return M.ctx && M.ctx.settings && M.ctx.settings.get("lang") === "en" ? "en" : "zh"; } catch (e) { return "zh"; } };
  M.T = function (zh, en) { return M.lang() === "en" ? en : zh; };
  M.fmt = function (s, o) { return String(s).replace(/\{(\w+)\}/g, function (_, k) { return o && o[k] != null ? o[k] : ""; }); };
  M.esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };

  // ---- storage ---------------------------------------------------------------
  var UNSAFE_KEYS = { __proto__: 1, constructor: 1, prototype: 1 };
  function load() {
    var d = null;
    try { d = JSON.parse(root.localStorage.getItem(KEY) || "null"); } catch (e) { d = null; }
    var out = JSON.parse(JSON.stringify(DEF)), k;
    if (d && typeof d === "object") {
      for (k in out) if (d[k] != null && typeof d[k] === typeof out[k]) out[k] = d[k];
      for (k in d) {
        if (!Object.prototype.hasOwnProperty.call(d, k) || UNSAFE_KEYS[k] || k in out) continue;
        if (d[k] !== undefined) out[k] = d[k];
      }
    }
    if (!Array.isArray(out.paints) || out.paints.indexOf("stock") < 0) out.paints = ["stock"].concat(Array.isArray(out.paints) ? out.paints : []);
    return out;
  }
  M.isTyping = function () {
    try {
      var ae = typeof document !== "undefined" && document.activeElement;
      if (!ae) return false;
      var tn = String(ae.tagName || "").toUpperCase();
      return tn === "INPUT" || tn === "TEXTAREA" || tn === "SELECT" || !!ae.isContentEditable;
    } catch (e) { return false; }
  };
  M.load = load;
  M.data = load();
  M.save = function () { try { root.localStorage.setItem(KEY, JSON.stringify(M.data)); } catch (e) { /* private mode: keep it in memory */ } };
  M.today = function () { var d = new Date(); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); };

  // ---- polished UI kit & redesigned home screen styles -------------------------
  var CSS = [
    // Redesigned Home Screen (.pg-main on 1920x1080 design canvas)
    ".pg-main .logo{left:96px!important;top:52px!important;transform:scale(.68);transform-origin:0 0}",
    ".pg-main .lg-tag{font-size:22px!important;color:rgba(242,235,220,.82)!important;letter-spacing:.14em!important}",
    ".pg-main nav.mm{top:276px!important;left:96px!important;width:700px!important;gap:10px!important;align-items:stretch!important}",
    ".pg-main nav.mm .fm-sec{display:flex;align-items:center;gap:10px;font:800 13px/1 var(--fd,inherit);letter-spacing:.28em;color:#2FE0CF;opacity:.92;margin:2px 0 2px 2px;text-transform:uppercase}",
    ".pg-main nav.mm .fm-sec.beta{margin-top:10px;color:#FFD166}",
    ".pg-main nav.mm .fm-sec.sys{margin-top:10px;color:rgba(242,235,220,.6)}",
    ".pg-main nav.mm .fm-pill{display:inline-block;padding:3px 8px;background:rgba(255,209,102,.18);border:1px solid rgba(255,209,102,.55);color:#FFD166;font:800 11px/1 var(--fd,inherit);letter-spacing:.22em}",
    ".pg-main nav.mm .nvb{position:relative;width:100%!important;height:auto!important;min-height:68px;background:rgba(11,18,32,.86);border:1px solid rgba(242,235,220,.2);border-left:4px solid rgba(47,224,207,.65);transition:transform .15s ease,border-color .15s ease,background .15s ease;box-sizing:border-box}",
    ".pg-main nav.mm .nvb::before,.pg-main nav.mm .nvb::after{display:none!important}",
    ".pg-main nav.mm .nvb .nb{height:auto!important;padding:12px 20px 6px!important;gap:12px!important;align-items:baseline!important;transform:none!important}",
    ".pg-main nav.mm .nvb b{font-size:26px!important;letter-spacing:.06em!important;color:#F2EBDC}",
    ".pg-main nav.mm .nvb em{font-size:13px!important;letter-spacing:.2em!important;color:rgba(47,224,207,.85)!important;padding-top:0!important}",
    ".pg-main nav.mm .nvb .fm-d{position:static!important;display:block;transform:none!important;padding:0 20px 12px!important;font:500 15px/1.35 inherit!important;letter-spacing:.02em!important;color:rgba(242,235,220,.78)!important;font-style:normal;white-space:normal;pointer-events:none}",
    ".pg-main nav.mm .nvb:hover,.pg-main nav.mm .nvb:focus-visible{transform:translateY(-2px);background:rgba(22,36,60,.95);border-color:#2FE0CF;outline:none}",
    // Primary Ranked CTA
    ".pg-main nav.mm .nvb.pri{min-height:84px;margin-bottom:0!important;background:linear-gradient(135deg,#2FE0CF 0%,#1CB8AA 100%)!important;border:2px solid #7BF5E9!important;box-shadow:0 8px 24px rgba(47,224,207,.22)}",
    ".pg-main nav.mm .nvb.pri .nb{background:none!important;border:none!important;clip-path:none!important;padding:14px 24px 6px!important;color:#07131c!important}",
    ".pg-main nav.mm .nvb.pri .nb::before{right:24px!important}",
    ".pg-main nav.mm .nvb.pri b{font-size:36px!important;color:#07131c!important}",
    ".pg-main nav.mm .nvb.pri em{color:#083d39!important;font-size:15px!important}",
    ".pg-main nav.mm .nvb.pri .fm-d{color:#082b2e!important;font-weight:700!important;font-size:16px!important;padding:0 24px 14px!important}",
    ".pg-main nav.mm .nvb.pri:hover{filter:brightness(1.06);transform:translateY(-2px)}",
    // 3-column Standard Play Modes Grid (Practice, Rooms, Zombie)
    ".pg-main nav.mm .fm-mgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;width:100%}",
    ".pg-main nav.mm .fm-mgrid .nvb{min-height:92px;display:flex;flex-direction:column;justify-content:space-between;border-radius:10px;transition:transform .08s}",
    ".pg-main nav.mm .fm-mgrid .nvb:active{transform:scale(.98)}",
    ".pg-main nav.mm .fm-mgrid .nvb .nb{flex-direction:column;gap:4px!important;padding:12px 14px 4px!important}",
    ".pg-main nav.mm .fm-mgrid .nvb b{font-size:21px!important}",
    ".pg-main nav.mm .fm-mgrid .nvb em{font-size:11px!important}",
    ".pg-main nav.mm .fm-mgrid .nvb .fm-d{padding:0 14px 10px!important;font-size:12.5px!important;line-height:1.3!important}",
    ".pg-main nav.mm .nvb.zb-nvb{border-left-color:#E8553D!important}",
    ".pg-main nav.mm .nvb.zb-nvb em{color:#FF8B73!important}",
    ".pg-main nav.mm .nvb.zb-nvb:hover{border-color:#E8553D!important}",
    // Dedicated 5v5 Beta Section Card
    ".pg-main nav.mm .fm-beta-card{position:relative;display:flex;align-items:center;justify-content:space-between;gap:14px;width:100%;padding:14px 18px;background:linear-gradient(135deg,rgba(24,32,50,.92) 0%,rgba(12,20,34,.92) 100%);border:1px solid rgba(255,209,102,.34);border-left:4px solid #FFD166;box-shadow:0 8px 22px rgba(0,0,0,.32);color:#F2EBDC;cursor:pointer;text-align:left;box-sizing:border-box;transition:transform .15s ease,border-color .15s ease,box-shadow .15s ease}",
    ".pg-main nav.mm .fm-beta-card:hover,.pg-main nav.mm .fm-beta-card:focus-visible{transform:translateY(-1px);border-color:#FFD166;box-shadow:0 10px 26px rgba(255,209,102,.16);outline:2px solid #2FE0CF;outline-offset:2px}",
    ".fm-beta-main{display:flex;flex-direction:column;gap:4px}",
    ".fm-beta-top{display:flex;align-items:center;gap:10px;flex-wrap:wrap}",
    ".fm-beta-top b{font:900 22px/1 var(--fb,inherit);letter-spacing:.06em;color:#F2EBDC}",
    ".fm-beta-top em{font:800 12px/1 var(--fd,inherit);letter-spacing:.18em;color:#FFD166;font-style:normal}",
    ".fm-beta-desc{font:500 13.5px/1.35 inherit;color:rgba(242,235,220,.76)}",
    ".fm-beta-cta{flex:none;padding:9px 14px;background:#FFD166;color:#08121c;font:800 13px/1 inherit;letter-spacing:.12em;white-space:nowrap}",
    // 2-column System Row (Settings, How To Play)
    ".pg-main nav.mm .fm-sysrow{display:grid;grid-template-columns:1fr 1fr;gap:10px;width:100%}",
    ".pg-main nav.mm .fm-sysrow .nvb{min-height:58px;border-left-color:rgba(242,235,220,.35)!important}",
    ".pg-main nav.mm .fm-sysrow .nvb .nb{padding:11px 16px 3px!important}",
    ".pg-main nav.mm .fm-sysrow .nvb b{font-size:22px!important}",
    ".pg-main nav.mm .fm-sysrow .nvb em{font-size:12px!important;color:rgba(242,235,220,.55)!important}",
    ".pg-main nav.mm .fm-sysrow .nvb .fm-d{padding:0 16px 10px!important;font-size:13.5px!important;color:rgba(242,235,220,.65)!important}",
    // Right-side Player Command Hub (.fm-dock)
    ".fm-dock{position:absolute;right:96px;top:64px;width:400px;z-index:30;display:flex;flex-direction:column;gap:10px;pointer-events:auto}",
    ".fm-card{background:rgba(10,17,30,.86);border:1px solid rgba(242,235,220,.18);border-top:3px solid #2FE0CF;padding:16px 18px;box-shadow:0 12px 32px rgba(0,0,0,.4)}",
    ".fm-card.sub{border-top-color:rgba(242,235,220,.26);padding:14px 16px}",
    ".fm-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px}",
    ".fm-head-r{display:flex;align-items:center;gap:8px;flex:none}",
    ".fm-who{display:flex;flex-direction:column;gap:3px;min-width:0}",
    ".fm-who b{font-size:20px;letter-spacing:.04em;color:#F2EBDC;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
    ".fm-who span{font-size:11px;letter-spacing:.16em;color:rgba(242,235,220,.56);text-transform:uppercase}",
    ".fm-bal{display:flex;align-items:baseline;gap:5px;padding:5px 10px;background:rgba(255,209,102,.1);border:1px solid rgba(255,209,102,.32)}",
    ".fm-bal b{font-size:20px;color:#FFD166;font-variant-numeric:tabular-nums}",
    ".fm-bal span{font-size:11px;font-weight:700;letter-spacing:.12em;color:#FFD166}",
    ".fm-acct-btn{padding:6px 10px;background:rgba(18,30,50,.9);border:1px solid rgba(242,235,220,.2);border-radius:4px;color:#F2EBDC;font:700 11px/1 system-ui,sans-serif;letter-spacing:.12em;cursor:pointer;white-space:nowrap;font-variant-numeric:tabular-nums}",
    ".fm-acct-btn:hover,.fm-acct-btn:focus-visible{border-color:#2FE0CF;color:#2FE0CF;outline:2px solid #2FE0CF;outline-offset:2px}",
    ".fm-feel{display:flex;gap:6px;margin-top:8px}.fm-feel .fm-acct-btn{flex:1;text-align:center}",
    ".fm-kpis{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px;padding:8px 0;border-top:1px solid rgba(242,235,220,.12);border-bottom:1px solid rgba(242,235,220,.12)}",
    ".fm-kpi{text-align:center}.fm-kpi b{display:block;font-size:18px;color:#F2EBDC;font-variant-numeric:tabular-nums}.fm-kpi span{font-size:11px;letter-spacing:.14em;color:rgba(242,235,220,.56)}",
    ".fm-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}",
    ".fm-dock .fm-chip{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:4px;min-height:52px;width:100%;margin:0;padding:8px 12px;background:rgba(18,30,50,.86);border:1px solid rgba(242,235,220,.2);border-radius:0;clip-path:none;color:#F2EBDC;letter-spacing:.06em;cursor:pointer;font:700 15px/1.1 inherit;text-transform:none;box-shadow:none;box-sizing:border-box;transition:border-color .15s,background .15s,transform .12s}",
    ".fm-dock .fm-chip.wide{flex-direction:row;align-items:center;justify-content:space-between;min-height:42px;padding:0 14px;font-size:14px}",
    ".fm-dock .fm-chip.done{opacity:.68;border-color:rgba(242,235,220,.12)}",
    ".fm-dock .fm-chip:hover,.fm-dock .fm-chip:focus-visible{border-color:#2FE0CF;background:rgba(28,46,74,.95);color:#2FE0CF;outline:2px solid #2FE0CF;outline-offset:1px;transform:translateY(-1px)}",
    ".fm-chip b{color:#FFD166;font-variant-numeric:tabular-nums;letter-spacing:.04em}",
    ".fm-dock .fm-chip.go{background:#2FE0CF;color:#07131c;border-color:#7BF5E9}.fm-dock .fm-chip.go i{color:#083d39;opacity:.9}.fm-dock .fm-chip.go:hover{filter:brightness(1.08);color:#07131c}",
    ".fm-chip i{font-style:normal;opacity:.7;font-size:12px;letter-spacing:.12em;font-weight:600}",
    ".fm-more{margin-top:10px;border-top:1px solid rgba(242,235,220,.12);padding-top:8px}",
    ".fm-more-sum{display:flex;align-items:center;justify-content:space-between;padding:4px 2px;font:700 12px/1.2 system-ui,sans-serif;letter-spacing:.14em;color:rgba(242,235,220,.68);cursor:pointer;list-style:none}",
    ".fm-more-sum::-webkit-details-marker{display:none}",
    ".fm-more-sum::after{content:'▾';font-size:12px;transition:transform .14s ease}",
    ".fm-more[open] .fm-more-sum::after{transform:rotate(180deg)}",
    ".fm-more-sum:hover,.fm-more-sum:focus-visible{color:#2FE0CF;outline:2px solid #2FE0CF;outline-offset:2px}",
    ".fm-more-grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px}",
    ".fm-more-grid .fm-chip{min-height:40px;flex-direction:row;align-items:center;justify-content:space-between;font-size:13px;padding:0 10px}",
    // Polished Modals & Toasts
    ".fm-veil{position:fixed;inset:0;z-index:9000;background:rgba(4,8,14,.78);backdrop-filter:blur(4px);display:grid;place-items:center;pointer-events:auto;user-select:none}",
    ".fm-box{width:min(740px,92vw);max-height:88vh;overflow:auto;background:#0d1626;border:1px solid rgba(242,235,220,.24);border-top:3px solid #2FE0CF;box-shadow:0 18px 48px rgba(0,0,0,.65);color:#F2EBDC;padding:24px 28px}",
    ".fm-box h2{margin:0 0 6px;font-size:26px;letter-spacing:.06em}.fm-box h2 small{margin-left:10px;font-size:12px;letter-spacing:.28em;color:#2FE0CF}",
    ".fm-box p{margin:10px 0;color:rgba(242,235,220,.84);font-size:15px;line-height:1.65}",
    ".fm-row{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px}",
    ".fm-btn{padding:12px 20px;background:#16233a;border:1px solid rgba(242,235,220,.28);color:#F2EBDC;font:700 15px/1 inherit;letter-spacing:.08em;cursor:pointer;transition:background .15s,border-color .15s}",
    ".fm-btn:hover,.fm-btn:focus-visible{background:#1f3152;border-color:#2FE0CF;outline:none}.fm-btn.pri,.fm-acct-btn.pri{background:#2FE0CF;color:#08121c;border-color:#7BF5E9}.fm-btn.pri:hover{filter:brightness(1.08)}.fm-btn.warn{background:#E8553D;border-color:#ff8a75}.fm-btn[disabled]{opacity:.4;cursor:default}",
    ".fm-box textarea{width:100%;box-sizing:border-box;height:110px;margin-top:8px;background:#070b13;border:1px solid rgba(242,235,220,.3);color:#F2EBDC;font:14px/1.5 inherit;padding:10px;user-select:text;resize:vertical}",
    ".fm-box pre{margin:8px 0 0;padding:10px;background:#070b13;border:1px solid rgba(242,235,220,.16);color:rgba(242,235,220,.75);font:12px/1.5 ui-monospace,Menlo,monospace;white-space:pre-wrap;word-break:break-all;max-height:140px;overflow:auto;user-select:text}",
    ".fm-toast{position:fixed;left:50%;top:86px;transform:translateX(-50%);z-index:9500;padding:10px 20px;background:#0d1626f2;border:1px solid rgba(255,209,102,.55);box-shadow:0 8px 24px rgba(0,0,0,.5);color:#FFD166;font:700 15px/1.2 system-ui,sans-serif;letter-spacing:.08em;pointer-events:none;transition:opacity .4s,transform .4s}",
    ".fm-toast.out{opacity:0;transform:translateX(-50%) translateY(-10px)}"
  ].join("");
  M.css = function (text) { var st = document.createElement("style"); st.textContent = text; document.head.appendChild(st); return st; };
  M.el = function (tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

  // modal panel; returns { box, close }. Releases the pointer so buttons are clickable.
  // locked = no Escape and no click beside the box: only the caller closes it
  M.modal = function (html, onClose, locked) {
    var veil = M.el("div", "fm-veil clickable"), box = M.el("div", "fm-box", html);
    veil.appendChild(box);
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    var closed = false; function close() { if (closed) return; closed = true; veil.remove(); document.removeEventListener("keydown", key, true); if (onClose) onClose(); }
    function key(e) { if (e.code === "Escape") { e.stopPropagation(); e.preventDefault(); if (!locked) close(); } else if (locked && !box.contains(e.target)) e.stopPropagation(); }
    veil.addEventListener("mousedown", function (e) { if (e.target === veil && !locked) close(); });
    ["mousedown", "mouseup", "click", "wheel", "keydown", "keyup"].forEach(function (n) { box.addEventListener(n, function (e) { e.stopPropagation(); }); });
    document.addEventListener("keydown", key, true);
    document.body.appendChild(veil);
    return { box: box, close: close, veil: veil };
  };
  var toasts = 0;
  M.toast = function (text, ms) {
    var t = M.el("div", "fm-toast"); t.textContent = text;
    t.style.top = (86 + Math.min(toasts, 4) * 40) + "px"; toasts++;
    document.body.appendChild(t);
    setTimeout(function () { t.classList.add("out"); }, ms || 2600);
    setTimeout(function () { t.remove(); toasts = Math.max(0, toasts - 1); }, (ms || 2600) + 450);
  };
  M.sfx = function (name) { try { var a = M.ctx && M.ctx.audio; if (a && a.sfx && a.sfx.play) a.sfx.play(name); } catch (e) {} };

  // ---- lifecycle (called from src/zombie/entry.js) ------------------------------
  var mods = [];
  M.register = function (m) { mods.push(m); };
  function each(fn, a, b) { for (var i = 0; i < mods.length; i++) if (mods[i][fn]) { try { mods[i][fn](a, b); } catch (e) { console.error("[meta] " + fn, e); } } }
  M.install = function (ctx) { M.ctx = ctx; M.css(CSS); each("install", ctx); };
  M.onMatchStart = function (ctx) { M.ctx = ctx; each("onMatchStart", ctx); };
  M.onMatchEnd = function (ctx) { each("onMatchEnd", ctx); };
  M.update = function (dt, ctx) { each("update", dt, ctx); };
  M.localId = function () { var c = M.ctx; return c && c.localId >= 0 ? c.localId : 0; };
  M.me = function () { try { return M.ctx.sim.state.players[M.localId()]; } catch (e) { return null; } };
})(typeof globalThis !== "undefined" ? globalThis : window);
