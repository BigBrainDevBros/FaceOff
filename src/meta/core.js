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
  var DEF = { v: 1, shells: 0, earned: 0, sign: { last: "", streak: 0, total: 0 }, paints: ["stock"], equip: {}, tut: {}, seen: {}, touchSens: 1, knives: [], knife: "stock", gfx: "real", ink: "full", dev: "", career: { matches: 0, wins: 0, losses: 0, draws: 0, kills: 0, deaths: 0, headshots: 0, damage: 0, byMap: {} } };

  M.ctx = null;
  M.lang = function () { try { return M.ctx && M.ctx.settings && M.ctx.settings.get("lang") === "en" ? "en" : "zh"; } catch (e) { return "zh"; } };
  M.T = function (zh, en) { return M.lang() === "en" ? en : zh; };
  M.fmt = function (s, o) { return String(s).replace(/\{(\w+)\}/g, function (_, k) { return o && o[k] != null ? o[k] : ""; }); };
  M.esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };

  // ---- storage ---------------------------------------------------------------
  function load() {
    var d = null;
    try { d = JSON.parse(root.localStorage.getItem(KEY) || "null"); } catch (e) { d = null; }
    var out = JSON.parse(JSON.stringify(DEF)), k;
    if (d && typeof d === "object") for (k in out) if (d[k] != null && typeof d[k] === typeof out[k]) out[k] = d[k];
    if (!Array.isArray(out.paints) || out.paints.indexOf("stock") < 0) out.paints = ["stock"].concat(Array.isArray(out.paints) ? out.paints : []);
    return out;
  }
  M.data = load();
  M.save = function () { try { root.localStorage.setItem(KEY, JSON.stringify(M.data)); } catch (e) { /* private mode: keep it in memory */ } };
  M.today = function () { var d = new Date(); return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); };

  // ---- small UI kit ------------------------------------------------------------
  var CSS = [
    // the menu page is authored on a 1920 x 1080 canvas and scaled to the window, so these are design pixels
    ".fm-dock{position:absolute;right:112px;top:118px;z-index:30;display:flex;flex-direction:column;align-items:flex-end;gap:10px;pointer-events:auto}",
    ".fm-dock .fm-chip{display:flex;align-items:center;gap:10px;height:42px;min-width:0;margin:0;padding:0 16px;background:rgba(8,13,22,.78);border:1px solid rgba(242,235,220,.28);border-radius:0;clip-path:none;color:#F2EBDC;letter-spacing:.12em;cursor:pointer;font:700 18px/1 inherit;text-transform:none;box-shadow:none}",
    ".fm-chip:hover{border-color:#2FE0CF;color:#2FE0CF}.fm-chip b{color:#FFD166;font-variant-numeric:tabular-nums;letter-spacing:.04em}",
    ".fm-dock .fm-chip.go{background:#2FE0CF;color:#08121c;border-color:#2FE0CF}.fm-dock .fm-chip.go:hover{filter:brightness(1.1);color:#08121c}",
    ".fm-chip i{font-style:normal;opacity:.55;font-size:13px;letter-spacing:.2em}",
    ".fo-menu nav.mm .nvb{position:relative}",
    ".fo-menu nav.mm .nvb .fm-d{position:absolute;left:430px;top:50%;transform:translateY(-30%);font:500 16px/1 inherit;letter-spacing:.06em;color:rgba(242,235,220,.5);font-style:normal;white-space:nowrap;pointer-events:none}",
    ".fm-veil{position:fixed;inset:0;z-index:9000;background:rgba(4,8,14,.72);display:grid;place-items:center;pointer-events:auto;user-select:none}",
    ".fm-box{width:min(720px,92vw);max-height:88vh;overflow:auto;background:#0d1626;border:2px solid #000;box-shadow:8px 8px 0 rgba(0,0,0,.5);color:#F2EBDC;padding:22px 26px}",
    ".fm-box h2{margin:0 0 4px;font-size:24px;letter-spacing:.08em}.fm-box h2 small{margin-left:10px;font-size:11px;letter-spacing:.3em;color:#2FE0CF}",
    ".fm-box p{margin:8px 0;color:rgba(242,235,220,.78);font-size:14px;line-height:1.6}",
    ".fm-row{display:flex;flex-wrap:wrap;gap:10px;margin-top:16px}",
    ".fm-btn{padding:10px 18px;background:#16233a;border:2px solid #000;color:#F2EBDC;font:700 14px/1 inherit;letter-spacing:.1em;cursor:pointer}",
    ".fm-btn:hover{background:#1f3152}.fm-btn.pri{background:#2FE0CF;color:#08121c}.fm-btn.pri:hover{filter:brightness(1.08)}.fm-btn.warn{background:#E8553D}.fm-btn[disabled]{opacity:.4;cursor:default}",
    ".fm-box textarea{width:100%;box-sizing:border-box;height:110px;margin-top:8px;background:#070b13;border:1px solid rgba(242,235,220,.3);color:#F2EBDC;font:14px/1.5 inherit;padding:8px;user-select:text;resize:vertical}",
    ".fm-box pre{margin:8px 0 0;padding:8px;background:#070b13;border:1px solid rgba(242,235,220,.16);color:rgba(242,235,220,.7);font:11px/1.5 ui-monospace,Menlo,monospace;white-space:pre-wrap;word-break:break-all;max-height:120px;overflow:auto;user-select:text}",
    ".fm-toast{position:fixed;left:50%;top:86px;transform:translateX(-50%);z-index:9500;padding:9px 18px;background:#0d1626ee;border:2px solid #000;color:#FFD166;font:700 14px/1.2 system-ui,sans-serif;letter-spacing:.08em;pointer-events:none;transition:opacity .4s,transform .4s}",
    ".fm-toast.out{opacity:0;transform:translateX(-50%) translateY(-10px)}"
  ].join("");
  M.css = function (text) { var st = document.createElement("style"); st.textContent = text; document.head.appendChild(st); return st; };
  M.el = function (tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

  // modal panel; returns { box, close }. Releases the pointer so buttons are clickable.
  M.modal = function (html, onClose) {
    var veil = M.el("div", "fm-veil clickable"), box = M.el("div", "fm-box", html);
    veil.appendChild(box);
    try { if (document.pointerLockElement) document.exitPointerLock(); } catch (e) {}
    function close() { veil.remove(); document.removeEventListener("keydown", key, true); if (onClose) onClose(); }
    function key(e) { if (e.code === "Escape") { e.stopPropagation(); e.preventDefault(); close(); } }
    veil.addEventListener("mousedown", function (e) { if (e.target === veil) close(); });
    ["mousedown", "mouseup", "click", "wheel", "keydown", "keyup"].forEach(function (n) { box.addEventListener(n, function (e) { e.stopPropagation(); }); });
    document.addEventListener("keydown", key, true);
    document.body.appendChild(veil);
    return { box: box, close: close, veil: veil };
  };
  var toasts = 0;
  M.toast = function (text, ms) {
    var t = M.el("div", "fm-toast"); t.textContent = text;
    t.style.top = (86 + toasts * 40) + "px"; toasts++;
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
