/*
 * src/meta/touch.js - phone and tablet controls.
 *
 * The base game reads the keyboard, the mouse and pointer lock. Phones have none
 * of those, so on a touch device this module draws an on-screen pad and feeds the
 * game's own input object (ctx.input): the key set, the look angles and the
 * select / buy queues. The simulation sees exactly the commands a keyboard would
 * produce, so nothing about the rules or the netcode changes.
 *
 *   left side        floating stick: push a little to walk quietly, fully to run
 *   right side       drag to look; FIRE can be dragged too, so you can track while shooting
 *   buttons          fire, sights (toggle), jump, crouch (toggle), reload, use (hold),
 *                    weapon slots 1-4, shop, pause
 *
 * It turns on by itself for coarse-pointer touch screens, or with ?touch=1 for
 * testing on a desktop. Portrait shows a "rotate your phone" notice.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;
  var K = { on: false, ctx: null, el: null, u: 4, vis: false, touches: {}, stick: null, held: {}, tog: { crouch: false, ads: false }, hint: null, lastPhase: "" };
  var LOOK = 0.0052; // radians per CSS pixel at sensitivity 1

  function detect() {
    var q = null; try { q = new URLSearchParams(location.search); } catch (e) {}
    if (q && q.get("touch") === "0") return false;
    if (q && q.has("touch")) return true;
    if (root.BB && root.BB.env && typeof root.BB.env.isTouch === "function") return root.BB.env.isTouch();
    var coarse = false; try { coarse = root.matchMedia("(pointer: coarse)").matches && !root.matchMedia("(any-pointer: fine)").matches; } catch (e) {}
    return coarse && (navigator.maxTouchPoints || 0) > 0;
  }
  var CSS = [
    "html.fm-touch,html.fm-touch body{touch-action:none;-webkit-touch-callout:none;-webkit-user-select:none;user-select:none;overscroll-behavior:none}",
    // small landscape screens: shrink the logo so all menu rows clear the footer, enlarge the dock
    "@media (max-height:560px){html.fm-touch .fo-menu .pg-main .logo{zoom:.62}html.fm-touch .fo-menu .pg-main nav.mm{transform:translateY(-64px)}html.fm-touch .fm-dock{zoom:.95;right:calc(48px + env(safe-area-inset-right,0px));top:calc(56px + env(safe-area-inset-top,0px));width:390px}html.fm-touch .fm-box{padding:14px 16px;max-height:94dvh}html.fm-touch .fm-box h2{font-size:18px}html.fm-touch .fm-box p{font-size:12px;margin:5px 0}html.fm-touch .fm-btn{padding:9px 12px;font-size:12px}}",
    "#fm-pad{position:fixed;inset:0;z-index:55;display:none;pointer-events:auto;touch-action:none;font:800 12px/1 system-ui,sans-serif;color:#F2EBDC}",
    "#fm-pad .b{position:absolute;display:grid;place-items:center;border-radius:50%;background:rgba(11,14,17,.52);border:1.5px solid rgba(242,235,220,.42);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);letter-spacing:.06em;text-align:center;transition:transform .08s}",
    "#fm-pad .b:active{transform:scale(.95)}",
    "#fm-pad .b.on{background:rgba(47,224,207,.5);border-color:#2FE0CF}#fm-pad .b.fire{background:rgba(232,85,61,.46);border-color:rgba(255,190,170,.75)}#fm-pad .b.fire.on{background:rgba(232,85,61,.85)}",
    "#fm-pad .b.sq{border-radius:8px}#fm-pad .b.cur{border-color:#FFD166;color:#FFD166}",
    "#fm-pad .fm-slots{display:none}#fm-pad .fm-slots.open{display:block}",
    "#fm-pad .tip.gone{opacity:0;transition:opacity .3s}",
    "#fm-pad .b[data-k=devauto].on{background:rgba(47,224,207,.65);border-color:#2FE0CF;color:#081216}",
    "#fm-pad .stick{position:absolute;border-radius:50%;border:2px solid rgba(242,235,220,.4);background:rgba(8,13,22,.25);display:none;pointer-events:none}",
    "#fm-pad .stick i{position:absolute;left:50%;top:50%;border-radius:50%;background:rgba(242,235,220,.6);transform:translate(-50%,-50%)}",
    "#fm-pad .tip{position:absolute;left:calc(4% + env(safe-area-inset-left,0px));bottom:calc(16% + env(safe-area-inset-bottom,0px));width:30%;text-align:center;opacity:.5;pointer-events:none;letter-spacing:.1em}",
    "#fm-rot{position:fixed;inset:0;z-index:9800;display:none;place-items:center;background:#080D16;color:#F2EBDC;font:700 18px/1.6 system-ui,sans-serif;text-align:center;padding:max(24px,env(safe-area-inset-top,0px)) max(24px,env(safe-area-inset-right,0px)) max(24px,env(safe-area-inset-bottom,0px)) max(24px,env(safe-area-inset-left,0px))}",
    "@media (orientation:portrait){html.fm-touch.fm-inmatch #fm-rot{display:grid}}",
    // tutorial box: under the scoreboard, compact, tappable; the radar is shrunk so both fit a phone
    "html.fm-touch .fm-tut{left:50%;top:auto;bottom:2vh;transform:translateX(-50%);width:min(360px,35vw);padding:6px 10px 5px;font-size:12px;pointer-events:auto;background:rgba(8,13,22,.8);z-index:70}html.fm-touch .fm-tut .hd b{font-size:13px}html.fm-touch .fm-tut p{margin:3px 0 5px;line-height:1.4}",
    "html.fm-touch .fm-tut.side{left:4px;top:24vh;bottom:auto;transform:none;width:19vw;font-size:11px;z-index:9100}html.fm-touch .fm-tut.side .ft{display:none}html.fm-touch .fm-tut.side .hd{flex-direction:column;gap:2px}",
    "@media (max-height:560px){html.fm-touch .h-inv{display:none}html.fm-touch .fo-rad{zoom:.6}html.fm-touch .zb-panel{zoom:.62;max-height:150vh}html.fm-touch .zb-panel.zb-shop{zoom:.58;max-height:160vh}}",
    "html.fm-touch .fm-tut .ft button{margin-right:8px;padding:4px 10px;background:#16233a;border:1px solid rgba(242,235,220,.5);color:#F2EBDC;font:700 11px/1 inherit}"
  ].join("");

  function binds() { try { return K.ctx.input.bindings(); } catch (e) { return {}; } }
  // events this pad makes itself: the anti-cheat drops every other scripted key event
  var OWN = M.ownEvents = M.ownEvents || new WeakSet();
  function key(code, down) { if (!code) return; var e = new KeyboardEvent(down ? "keydown" : "keyup", { code: code, key: "", bubbles: true, cancelable: true }); OWN.add(e); document.dispatchEvent(e); }
  function hold(name, down) { // a bound action held / released
    var c = binds()[name], inp = K.ctx.input; if (!c) return;
    if (/^Mouse/.test(c)) {
      if (down) { inp.keys.add(c); if (name === "fire") { inp.state.firePress = Math.min(2, (inp.state.firePress || 0) + 1); inp.state.lastFireDownAt = performance.now(); } }
      else inp.keys.delete(c);
    } else key(c, down);
    K.held[name] = down;
  }
  function tapKey(name) { var c = binds()[name]; if (!c) return; key(c, true); setTimeout(function () { key(c, false); }, 70); }

  // ---- layout ---------------------------------------------------------------------
  var BTN = [ // id, label zh/en, size, right, bottom (in units of 1% of the short side), kind
    ["fire", "开火", "FIRE", 21, 11, 22, "fire"], ["ads", "瞄准", "AIM", 13, 35, 14, ""], ["jump", "跳", "JUMP", 13, 4, 46, ""],
    ["crouch", "蹲", "DUCK", 12, 20, 47, ""], ["reload", "换弹", "RLD", 12, 36, 31, ""], ["use", "拾取", "USE", 11, 50, 12, ""]
  ];
  function build() {
    var p = M.el("div"); p.id = "fm-pad";
    var h = "<div class='stick'><i></i></div><div class='tip'>" + T("左边拖动移动 · 右边拖动转视角", "drag left to move · drag right to look") + "</div>";
    BTN.forEach(function (b) { h += "<div class='b " + b[6] + "' data-k='" + b[0] + "'>" + T(b[1], b[2]) + "</div>"; });
    h += "<div class='b sq' data-k='wep'>1</div><div class='fm-slots'>";
    for (var i = 1; i <= 4; i++) h += "<div class='b sq' data-k='slot" + i + "'>" + i + "</div>";
    h += "</div><div class='b sq' data-k='buy'>" + T("商店", "SHOP") + "</div><div class='b sq' data-k='devauto' style='display:none'>AUTO</div><div class='b sq' data-k='pause'>II</div>";
    p.innerHTML = h;
    document.body.appendChild(p);
    var r = M.el("div"); r.id = "fm-rot"; r.innerHTML = T("请把手机横过来玩<br><small style='opacity:.6'>对枪需要横屏</small>", "Rotate your phone to landscape");
    document.body.appendChild(r);
    K.el = p; layout();
    ["touchstart", "touchmove", "touchend", "touchcancel"].forEach(function (n) { p.addEventListener(n, onTouch, { passive: false }); });
    root.addEventListener("resize", layout);
    root.addEventListener("orientationchange", function () { setTimeout(layout, 250); });
  }
  function layout() {
    var w = root.innerWidth, hgt = root.innerHeight, u = Math.min(Math.min(w, hgt), 640) / 100; K.u = u;
    BTN.forEach(function (b) {
      var e = K.el.querySelector("[data-k=" + b[0] + "]"), sz = Math.max(44, b[3] * u);
      e.style.cssText = "width:" + sz + "px;height:" + sz + "px;right:calc(" + b[4] * u + "px + env(safe-area-inset-right,0px));bottom:calc(" + b[5] * u + "px + env(safe-area-inset-bottom,0px));font-size:" + Math.max(9, 3.1 * u) + "px";
    });
    var wb = K.el.querySelector("[data-k=wep]");
    if (wb) wb.style.cssText = "width:" + Math.max(44, 11 * u) + "px;height:" + Math.max(44, 9 * u) + "px;right:calc(" + 2 * u + "px + env(safe-area-inset-right,0px));top:calc(" + 21 * u + "px + env(safe-area-inset-top,0px));font-size:" + 3.6 * u + "px";
    for (var i = 1; i <= 4; i++) K.el.querySelector("[data-k=slot" + i + "]").style.cssText = "width:" + Math.max(44, 10 * u) + "px;height:" + Math.max(44, 9 * u) + "px;right:calc(" + (14 + (4 - i) * 11) * u + "px + env(safe-area-inset-right,0px));top:calc(" + 21 * u + "px + env(safe-area-inset-top,0px));font-size:" + 3.6 * u + "px";
    K.el.querySelector("[data-k=buy]").style.cssText = "width:" + Math.max(44, 17 * u) + "px;height:" + Math.max(44, 9 * u) + "px;right:calc(" + 2 * u + "px + env(safe-area-inset-right,0px));top:calc(" + 32 * u + "px + env(safe-area-inset-top,0px));font-size:" + 3.2 * u + "px";
    K.el.querySelector("[data-k=pause]").style.cssText = "width:" + Math.max(44, 10 * u) + "px;height:" + Math.max(44, 9 * u) + "px;right:calc(" + 2 * u + "px + env(safe-area-inset-right,0px));top:calc(" + 2 * u + "px + env(safe-area-inset-top,0px));font-size:" + 3.6 * u + "px";
    var ab = K.el.querySelector("[data-k=devauto]");
    if (ab) ab.style.cssText = "width:" + Math.max(52, 13 * u) + "px;height:" + Math.max(44, 9 * u) + "px;right:calc(" + 14 * u + "px + env(safe-area-inset-right,0px));top:calc(" + 2 * u + "px + env(safe-area-inset-top,0px));font-size:" + Math.max(10, 3 * u) + "px;display:" + (ab.dataset.vis === "1" ? "grid" : "none");
    var st = K.el.querySelector(".stick"); st.style.width = st.style.height = 30 * u + "px";
    var kn = st.firstChild; kn.style.width = kn.style.height = 12 * u + "px";
  }

  // ---- touches -----------------------------------------------------------------------
  function press(k, el, down) {
    var tip = K.el && K.el.querySelector(".tip"); if (tip) tip.classList.add("gone");
    var inp = K.ctx.input;
    if (k === "fire") { hold("fire", down); el.classList.toggle("on", down); return; }
    if (k === "use") { hold("use", down); el.classList.toggle("on", down); return; }
    if (!down) return;
    if (k === "wep") {
      var cur = el.textContent === "1" ? "2" : "1";
      var slotName = cur === "1" ? "primary" : "secondary";
      inp.queueSelect(slotName);
      el.textContent = cur;
      return;
    }
    if (k === "jump") tapKey("jump");
    else if (k === "reload") tapKey("reload");
    else if (k === "crouch") { K.tog.crouch = !K.tog.crouch; hold("crouch", K.tog.crouch); el.classList.toggle("on", K.tog.crouch); }
    else if (k === "ads") { K.tog.ads = !K.tog.ads; hold("alt", K.tog.ads); el.classList.toggle("on", K.tog.ads); }
    else if (/^slot/.test(k)) {
      var want = ["primary", "secondary", "knife", "utility"][+k.slice(4) - 1], me = null;
      try { me = K.ctx.sim.state.players.filter(function (p) { return p.id === K.ctx.localId; })[0]; } catch (e) {}
      if (me && me.slot === want && M.knife) M.knife.inspect(); // tapping the weapon that is already out inspects it
      else inp.queueSelect(want);
      var wb2 = K.el.querySelector("[data-k=wep]"); if (wb2) wb2.textContent = k.slice(4);
      var dr2 = K.el.querySelector(".fm-slots"); if (dr2) dr2.classList.remove("open");
    }
    else if (k === "buy") tapKey("buy");
    else if (k === "devauto") { if (root.FODevAuto) { var on = root.FODevAuto.toggle(); el.classList.toggle("on", on); } }
    else if (k === "pause") { releaseAll(); try { K.ctx.modules.menu.showPause(true); } catch (e) {} }
  }
  function stickSet(t, x, y) {
    var s = K.stick, u = K.u, dx = x - s.x, dy = y - s.y, r = 12 * u, l = Math.hypot(dx, dy), m = Math.min(1, l / r);
    var kn = K.el.querySelector(".stick i"); kn.style.transform = "translate(calc(-50% + " + (l ? dx / l * m * r : 0) + "px),calc(-50% + " + (l ? dy / l * m * r : 0) + "px))";
    var want = { forward: false, back: false, left: false, right: false, walk: false };
    if (m > 0.22) {
      var a = Math.atan2(-dy, dx), oct = Math.round(a / (Math.PI / 4)); // 0 = right, 2 = forward
      oct = ((oct % 8) + 8) % 8;
      want.right = oct === 0 || oct === 1 || oct === 7; want.left = oct === 3 || oct === 4 || oct === 5;
      want.forward = oct === 1 || oct === 2 || oct === 3; want.back = oct === 5 || oct === 6 || oct === 7;
      want.walk = m < 0.6;
    }
    for (var k in want) if (!!K.held[k] !== want[k]) hold(k, want[k]);
  }
  function onTouch(e) {
    if (!K.vis) return;
    e.preventDefault();
    var inp = K.ctx.input, st = inp.state, i, t, rec;
    for (i = 0; i < e.changedTouches.length; i++) {
      t = e.changedTouches[i];
      if (e.type === "touchstart") {
        var b = t.target.closest ? t.target.closest("[data-k]") : null, k = b && b.dataset.k;
        rec = { x: t.clientX, y: t.clientY, role: "look", el: b, k: k };
        if (k) { rec.role = k === "fire" ? "fire" : "btn"; press(k, b, true); }
        else if (t.clientX < root.innerWidth * 0.42 && !K.stick) {
          rec.role = "stick"; K.stick = { x: t.clientX, y: t.clientY, id: t.identifier };
          var s = K.el.querySelector(".stick"); s.style.display = "block"; s.style.left = t.clientX - 15 * K.u + "px"; s.style.top = t.clientY - 15 * K.u + "px";
          var tip = K.el.querySelector(".tip"); if (tip) tip.remove();
        }
        K.touches[t.identifier] = rec;
      } else if (e.type === "touchmove") {
        rec = K.touches[t.identifier]; if (!rec) continue;
        if (rec.role === "stick") stickSet(t, t.clientX, t.clientY);
        else if (rec.role === "look" || rec.role === "fire") {
          var f = LOOK * (M.data.touchSens || 1) * (st.scopeFactor && st.scopeFactor < 1 ? st.scopeFactor : 1);
          st.yaw -= (t.clientX - rec.x) * f; st.pitch -= (t.clientY - rec.y) * f;
          if (st.pitch > 1.55) st.pitch = 1.55; else if (st.pitch < -1.55) st.pitch = -1.55;
        }
        rec.x = t.clientX; rec.y = t.clientY;
      } else {
        rec = K.touches[t.identifier]; if (!rec) continue;
        delete K.touches[t.identifier];
        if (rec.role === "stick") { K.stick = null; K.el.querySelector(".stick").style.display = "none"; ["forward", "back", "left", "right", "walk"].forEach(function (n) { if (K.held[n]) hold(n, false); }); }
        else if (rec.k) press(rec.k, rec.el, false);
      }
    }
  }
  function releaseAll() {
    if (!K.ctx) return;
    for (var n in K.held) if (K.held[n]) hold(n, false);
    K.tog.crouch = K.tog.ads = false; K.touches = {}; K.stick = null;
    if (K.el) { Array.prototype.forEach.call(K.el.querySelectorAll(".b.on"), function (b) { b.classList.remove("on"); }); K.el.querySelector(".stick").style.display = "none"; }
  }

  // ---- per frame: show the pad only while actually playing -------------------------------
  function playing(ctx) {
    if (!ctx.game || !ctx.game.inMatch || ctx.spectate || ctx.hud.paused || ctx.hud.buyOpen) return false;
    if (document.querySelector(".fm-veil") || document.querySelector(".zb-shop") || document.querySelector(".zb-panel")) return false;
    var m = ctx.modules.menu; if (m && m.visible && m.visible()) return false;
    try { if (ctx.sim.state.match.phase === "matchEnd") return false; } catch (e) {}
    return true;
  }
  function update(dt, ctx) {
    if (!K.on) return;
    K.ctx = ctx;
    document.documentElement.classList.toggle("fm-inmatch", !!(ctx.game && ctx.game.inMatch));
    var v = playing(ctx);
    if (v !== K.vis) { K.vis = v; K.el.style.display = v ? "block" : "none"; if (!v) releaseAll(); }
    if (!v) return;
    var ab = K.el.querySelector("[data-k=devauto]");
    if (ab) {
      var allowAuto = !!(root.FODevAuto && root.FODevAuto.isEnabled() && !(ctx.net && ctx.net.online));
      var autoOn = allowAuto && root.FODevAuto.isActive();
      ab.dataset.vis = allowAuto ? "1" : "0";
      ab.style.display = allowAuto ? "grid" : "none";
      ab.classList.toggle("on", autoOn);
    }
    ctx.input.state.locked = true; // there is no pointer lock on a phone; this only hides the "click to continue" hint
    var me = M.me(), slot = me && me.slot, order = ["primary", "secondary", "knife", "utility"];
    if (slot !== K.lastSlot) { K.lastSlot = slot; for (var i = 1; i <= 4; i++) K.el.querySelector("[data-k=slot" + i + "]").classList.toggle("cur", order[i - 1] === slot); }
    var canBuy = false; try { canBuy = ctx.sim.canShop ? !!ctx.sim.canShop(me) : ctx.sim.state.match.phase === "buy"; } catch (e) {}
    if (canBuy !== K.canBuy) { K.canBuy = canBuy; K.el.querySelector("[data-k=buy]").style.visibility = canBuy ? "visible" : "hidden"; }
  }
  function enableTouch(ctx) {
    if (K.wired) return;
    K.wired = true;
    document.documentElement.classList.add("fm-touch");
    if (!K.cssAdded) { K.cssAdded = true; M.css(CSS); }
    if (!K.el) build();
    if (!M.data.seen.touchQuality) { M.data.seen.touchQuality = 1; M.save(); try { if (ctx.settings.get("quality") !== "low") ctx.settings.set("quality", "low"); } catch (e) {} }
    document.addEventListener("touchend", function once() {
      document.removeEventListener("touchend", once, true);
      try { var d = document.documentElement, f = d.requestFullscreen || d.webkitRequestFullscreen; if (f && !document.fullscreenElement) { var r = f.call(d); if (r && r.catch) r.catch(function () {}); } } catch (e) {}
      try { if (screen.orientation && screen.orientation.lock) screen.orientation.lock("landscape").catch(function () {}); } catch (e) {}
    }, true);
    document.addEventListener("gesturestart", function (e) { e.preventDefault(); });
  }
  function syncMode(on) {
    K.on = !!on;
    document.documentElement.classList.toggle("fm-touch", K.on);
    if (K.on) enableTouch(K.ctx);
    else if (K.vis) { K.vis = false; if (K.el) K.el.style.display = "none"; releaseAll(); }
  }
  function install(ctx) {
    K.ctx = ctx;
    // Inherit BBArcade language preference when player has no local FaceOff setting yet
    try {
      var savedSet = JSON.parse(localStorage.getItem("faceoff.settings.v1") || "{}");
      if ((!savedSet || !savedSet.lang) && root.BB && root.BB.prefs && typeof root.BB.prefs.get === "function") {
        var prefLang = root.BB.prefs.get("lang");
        if (prefLang === "en" || prefLang === "zh") {
          if (ctx.settings && typeof ctx.settings.set === "function") ctx.settings.set("lang", prefLang);
        }
      }
    } catch (e) {}
    syncMode(detect());
    if (root.BB && root.BB.env && typeof root.BB.env.onChange === "function") {
      root.BB.env.onChange(function () { syncMode(detect()); });
    }
  }
  M.touch = { state: K, active: function () { return K.on; }, releaseAll: releaseAll };
  M.register({ install: install, update: update, onMatchEnd: releaseAll });
})(typeof globalThis !== "undefined" ? globalThis : window);
