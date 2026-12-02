/*
 * src/zombie/client/ui.js - zombie-mode screens: lobby (with saved-run resume),
 * daily challenge page, in-game HUD (wave, zombies left, timers, warnings,
 * revive, quick-switch pill), shop with mod picker, armory stash drawer, and
 * end screen. All text is bilingual (Z.lib.T + Z.lang).
 * Uses its own DOM root above the game HUD; the 1v1 HUD parts that do not
 * apply (score bar, round banners, quick-buy bar) are hidden by a body class.
 */
(function (Z) {
  "use strict";
  var L = Z.lib.L, T = Z.lib.T;
  var U = { ctx: null, root: null, el: {}, shopOpen: false, stashOpen: false, lobbyOpen: false, msgs: [], lastHud: "", lastQsw: "", lastBoss: "", lastMate: "", lastZone: "", lastMods: "", lastThreats: "", end: null, confirmId: null, confirmUntil: 0, lastBuyAt: 0, lastBuyId: "" };

  var CSS = [
    "#zb-root{position:fixed;inset:0;pointer-events:none;z-index:60;font-family:'fo-bc','fo-sc',system-ui,sans-serif;color:#e8f1ff}",
    "#zb-root .zp{pointer-events:auto}",
    ".zb-backdrop{position:fixed;inset:0;background:rgba(4,9,18,.52);pointer-events:auto;z-index:0}",
    ".zb-on .fo-hud .h-top,.zb-on .fo-hud .h-pips,.zb-on .fo-hud .h-round,.zb-on .fo-hud .h-intro,.zb-on .fl-qb,.zb-on .fl-sum,.zb-on .fo-hud .h-exp,.zb-on .fo-hud .h-note,.zb-on .fo-buy{display:none!important}",
    ".zb-hud{position:absolute;left:50%;top:14px;transform:translateX(-50%);display:flex;gap:10px;align-items:stretch}",
    ".zb-box{background:#0b1424d9;border:2px solid #000;box-shadow:3px 3px 0 #000;padding:6px 14px;text-align:center;min-width:88px}",
    ".zb-box b{display:block;font-size:26px;line-height:1.05;font-weight:800;color:#fff}",
    ".zb-box em{display:block;font-style:normal;font-size:11px;letter-spacing:.14em;color:#8fb3d9}",
    ".zb-box.wave b{color:#9be26a}.zb-box.danger b{color:#ff3b2f}",
    ".zb-hint{position:absolute;left:50%;top:92px;transform:translateX(-50%);font-size:15px;color:#cfe3ff;text-shadow:0 2px 0 #000;white-space:nowrap}",
    ".zb-hint .k{display:inline-block;border:2px solid #000;background:#e8f1ff;color:#0b1424;padding:0 6px;margin:0 3px;font-weight:800}",
    ".zb-qsw{position:absolute;left:18px;bottom:86px;background:#0b1424d9;border:2px solid #000;box-shadow:3px 3px 0 #000;padding:5px 10px;font-size:12px;color:#cfe3ff;display:none;align-items:center;gap:8px;white-space:nowrap}",
    ".zb-qsw.on{display:flex}",
    ".zb-qsw .k{display:inline-block;border:1px solid #29405f;background:#16243a;color:#9be26a;padding:0 5px;font-weight:800;margin-right:3px}",
    ".zb-qsw b{color:#fff}",
    ".zb-zone{position:absolute;left:18px;bottom:120px;background:#0e261ad9;border:2px solid #9be26a;box-shadow:2px 2px 0 #000;padding:3px 9px;font-size:11px;font-weight:800;letter-spacing:.08em;color:#9be26a;display:none;white-space:nowrap}",
    ".zb-zone.on{display:block}",
    ".zb-mate{position:absolute;left:18px;bottom:152px;background:#0b1424d9;border:2px solid #000;box-shadow:3px 3px 0 #000;padding:5px 10px;font-size:12px;color:#cfe3ff;display:none;align-items:center;gap:8px;white-space:nowrap}",
    ".zb-mate.on{display:flex}.zb-mate.down{border-color:#ff3b2f;background:#2b0d12e6}",
    ".zb-mate b{color:#fff}.zb-mate .hp{color:#9be26a;font-weight:800}.zb-mate.down .hp{color:#ff5a5a}",
    ".zb-mate .ord{display:inline-block;padding:1px 6px;background:#16243a;border:1px solid #29405f;color:#ffd166;font-size:10px;font-weight:800;letter-spacing:.06em}",
    ".zb-mate .k{display:inline-block;border:1px solid #29405f;background:#16243a;color:#8fb3d9;padding:0 4px;font-weight:800;font-size:10px}",
    ".zb-boss{position:absolute;left:50%;top:82px;transform:translateX(-50%);width:min(420px,78vw);background:#0b1424e6;border:2px solid #000;box-shadow:3px 3px 0 #000;padding:6px 10px;display:none}",
    ".zb-boss.on{display:block}.zb-boss.charging{border-color:#ff3b2f;box-shadow:0 0 12px #ff3b2faa,3px 3px 0 #000}",
    ".zb-boss-head{display:flex;justify-content:space-between;align-items:center;font-size:12px;font-weight:800;letter-spacing:.08em;margin-bottom:4px}",
    ".zb-boss-head b{color:#ff5a5a}.zb-boss-head .chg{font-style:normal;background:#ff3b2f;color:#fff;padding:1px 6px;font-size:10px;letter-spacing:.1em;animation:zbchg .35s infinite alternate}",
    "@keyframes zbchg{from{opacity:.65}to{opacity:1}}",
    ".zb-boss-bar{height:8px;background:#1b0c10;border:1px solid #000;overflow:hidden}",
    ".zb-boss-bar i{display:block;height:100%;background:linear-gradient(90deg,#d92b2b,#ff6b3d);transition:width .12s}",
    ".zb-it-acts{display:flex;gap:5px;margin-top:6px}",
    ".zb-mini{pointer-events:auto;cursor:pointer;border:1px solid #000;background:#1d2d45;color:#cfe3ff;font:inherit;font-size:10px;font-weight:800;padding:2px 6px}",
    ".zb-mini:hover{background:#2d4568}.zb-mini.sell{background:#1b3b24;color:#9be26a}.zb-mini.sell:hover{background:#265332}",
    ".zb-mini.drop{background:#3a1d1d;color:#ffb4a8}.zb-mini.drop:hover{background:#522727}",
    ".zb-runs{margin:8px 0 2px;background:#08101c;border:2px solid #1d2d45;padding:6px 10px}",
    ".zb-runs summary{cursor:pointer;font-size:12px;font-weight:800;letter-spacing:.1em;color:#8fb3d9;user-select:none}",
    ".zb-ann{position:absolute;left:50%;top:28%;transform:translate(-50%,-50%);text-align:center;opacity:0;transition:opacity .25s}",
    ".zb-ann.on{opacity:1}.zb-ann b{display:block;font-size:56px;font-weight:900;color:#fff;-webkit-text-stroke:2px #000;text-shadow:5px 5px 0 #000;letter-spacing:.04em}",
    ".zb-ann em{display:block;font-style:normal;font-size:18px;color:#9be26a;text-shadow:0 2px 0 #000;margin-top:6px}",
    ".zb-ann.red b{color:#ff3b2f}",
    ".zb-money{position:absolute;right:28px;bottom:150px;display:flex;flex-direction:column-reverse;align-items:flex-end;gap:2px}",
    ".zb-money i{font-style:normal;font-weight:800;font-size:16px;color:#9be26a;text-shadow:0 2px 0 #000;animation:zbup 1.4s forwards}",
    "@keyframes zbup{0%{opacity:0;transform:translateY(8px)}15%{opacity:1;transform:none}80%{opacity:1}100%{opacity:0;transform:translateY(-10px)}}",
    ".zb-hm{position:absolute;left:50%;top:50%;width:26px;height:26px;margin:-13px 0 0 -13px;opacity:0}",
    ".zb-hm i{position:absolute;left:50%;top:50%;width:9px;height:2px;background:#fff;box-shadow:0 0 0 1px #000}",
    ".zb-hm i:nth-child(1){transform:translate(-14px,-8px) rotate(45deg)}.zb-hm i:nth-child(2){transform:translate(5px,-8px) rotate(-45deg)}.zb-hm i:nth-child(3){transform:translate(-14px,6px) rotate(-45deg)}.zb-hm i:nth-child(4){transform:translate(5px,6px) rotate(45deg)}",
    ".zb-hm.hs i{background:#ff3b2f}.zb-hm.kill i{width:12px;background:#ffd166}",
    ".zb-hm.hskill{width:40px;height:40px;margin:-20px 0 0 -20px}.zb-hm.hskill i{width:17px;height:4px;background:#ff3b2f;box-shadow:0 0 0 2px #000,0 0 8px #ffd166}",
    ".zb-hm.hskill i:nth-child(1){transform:translate(-22px,-12px) rotate(45deg)}.zb-hm.hskill i:nth-child(2){transform:translate(6px,-12px) rotate(-45deg)}.zb-hm.hskill i:nth-child(3){transform:translate(-22px,10px) rotate(-45deg)}.zb-hm.hskill i:nth-child(4){transform:translate(6px,10px) rotate(45deg)}",
    ".zb-hm.hskill:after{content:'';position:absolute;inset:2px;border:3px solid #ffd166;border-radius:50%;box-shadow:0 0 0 2px #000}",
    ".zb-streak{position:absolute;left:50%;top:60%;transform:translateX(-50%);text-align:center;opacity:0;pointer-events:none}",
    ".zb-streak b{display:block;font-size:44px;font-weight:900;color:#ffd166;-webkit-text-stroke:2px #000;text-shadow:4px 4px 0 #000;line-height:1;transform-origin:50% 60%}",
    ".zb-streak em{display:block;font-style:normal;font-size:12px;letter-spacing:.2em;color:#fff;text-shadow:0 2px 0 #000;margin-top:2px}",
    ".zb-streak i{display:block;height:5px;width:90px;margin:5px auto 0;background:#000;border:2px solid #000;box-sizing:content-box}.zb-streak i u{display:block;height:100%;background:#ffd166;width:100%}",
    ".zb-call{position:absolute;left:50%;top:38%;transform:translate(-50%,-50%);text-align:center;opacity:0;pointer-events:none;white-space:nowrap}",
    ".zb-call b{display:block;font-size:52px;font-weight:900;color:#ff9f1c;-webkit-text-stroke:2px #000;text-shadow:5px 5px 0 #000;letter-spacing:.05em}",
    ".zb-call em{display:block;font-style:normal;font-size:16px;color:#fff;text-shadow:0 2px 0 #000;margin-top:4px}",
    ".zb-call.blast b{color:#ff5a36}",
    ".zb-call.on{animation:zbcall 1.7s forwards}",
    "@keyframes zbcall{0%{opacity:0;transform:translate(-50%,-50%) scale(1.9)}9%{opacity:1;transform:translate(-50%,-50%) scale(.94)}16%{transform:translate(-50%,-50%) scale(1.05)}24%{transform:translate(-50%,-50%) scale(1)}80%{opacity:1}100%{opacity:0;transform:translate(-50%,-60%) scale(1)}}",
    ".zb-down{position:absolute;inset:0;background:radial-gradient(circle,#0000 40%,#7a0000aa 100%);display:none;align-items:center;justify-content:center;flex-direction:column}",
    ".zb-down.on{display:flex}.zb-down b{font-size:44px;font-weight:900;color:#ff3b2f;-webkit-text-stroke:2px #000;text-shadow:4px 4px 0 #000}",
    ".zb-down em{font-style:normal;font-size:17px;margin-top:8px;text-shadow:0 2px 0 #000}",
    ".zb-bar{width:260px;height:10px;border:2px solid #000;background:#0b1424;margin-top:10px}.zb-bar i{display:block;height:100%;background:#9be26a;width:0}",
    ".zb-rev{position:absolute;left:50%;top:62%;transform:translateX(-50%);text-align:center;display:none;text-shadow:0 2px 0 #000}.zb-rev.on{display:block}",
    ".zb-panel{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#0c1728f2;border:3px solid #000;box-shadow:8px 8px 0 #000;padding:22px 26px;min-width:560px;max-width:92vw;max-height:88vh;overflow:auto;z-index:1}",
    ".zb-panel h2{margin:0 0 2px;font-size:34px;font-weight:900;color:#9be26a!important;-webkit-text-fill-color:#9be26a!important;background:none!important;-webkit-text-stroke:0!important;paint-order:normal!important;text-shadow:3px 3px 0 #000;display:flex;align-items:baseline;justify-content:space-between;gap:12px}",
    ".zb-panel h2 small{font-size:16px;color:#8fb3d9;-webkit-text-fill-color:#8fb3d9!important;letter-spacing:.12em;margin-left:10px;-webkit-text-stroke:0;text-shadow:none}",
    ".zb-panel h2 .zb-tm{font-size:15px;color:#cfe3ff;-webkit-text-fill-color:#cfe3ff!important;background:#16243a;border:2px solid #000;padding:2px 9px;letter-spacing:.08em}",
    ".zb-panel h2 .zb-tm.low{color:#ff5a5a!important;-webkit-text-fill-color:#ff5a5a!important;border-color:#ff5a5a}",
    ".zb-panel h3{margin:14px 0 7px;font-size:13px;letter-spacing:.14em;color:#8fb3d9;font-weight:700}",
    ".zb-panel p{margin:4px 0;color:#bcd3ec;font-size:14px;line-height:1.5}",
    ".zb-row{display:flex;gap:10px;flex-wrap:wrap}",
    ".zb-btn{pointer-events:auto;flex:0 0 auto;height:auto;width:auto;min-height:0;cursor:pointer;border:2px solid #000;background:#1d2d45;color:#e8f1ff;font:inherit;font-size:16px;font-weight:700;padding:9px 16px;box-shadow:3px 3px 0 #000;text-align:left}",
    ".zb-btn:hover{background:#29405f}.zb-btn.sel{background:#9be26a;color:#0b1424}.zb-btn.zb-go{background:#9be26a;color:#0b1424;font-size:20px;padding:12px 24px}",
    ".zb-btn.zb-go:hover{filter:brightness(1.1)}.zb-btn[disabled]{opacity:.45;cursor:default}",
    ".zb-btn.zb-warn{background:#3a221d;color:#ffd2c7}.zb-btn.zb-warn:hover{background:#522e26}",
    ".zb-btn small{display:block;font-size:11px;font-weight:600;opacity:.75;letter-spacing:.06em}",
    ".zb-savecard{margin:10px 0 6px;padding:10px 14px;background:#102238;border:2px solid #9be26a;box-shadow:3px 3px 0 #000}",
    ".zb-savecard b{color:#9be26a;font-size:15px}",
    ".zb-shop{min-width:min(840px,92vw);pointer-events:auto}.zb-shop .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(156px,1fr));gap:8px}",
    ".zb-loadout{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0 4px;padding:7px 10px;background:#08101c;border:2px solid #1d2d45;font-size:12px;color:#cfe3ff}",
    ".zb-loadout span{padding:2px 7px;background:#132033;border:1px solid #243956;border-radius:3px;white-space:nowrap}",
    ".zb-loadout span b{color:#9be26a;margin-left:4px}",
    ".zb-it{pointer-events:auto;cursor:pointer;border:2px solid #000;background:#16243a;padding:8px 10px;box-shadow:2px 2px 0 #000;position:relative;user-select:none;transition:background .1s,outline-color .1s}",
    ".zb-it:hover{background:#223654}.zb-it b{display:block;font-size:15px;padding-right:18px}.zb-it span{font-size:13px;color:#9be26a;font-weight:800}",
    ".zb-it .k{position:absolute;right:6px;top:5px;font-size:11px;color:#8fb3d9;background:#0b1424;padding:0 4px;border:1px solid #29405f}.zb-it.no{opacity:.48;cursor:not-allowed}.zb-it.no:hover{background:#16243a}.zb-it.own{outline:2px solid #9be26a}",
    ".zb-it.confirm{outline:2px solid #ffd166;background:#2f2916}.zb-it.confirm:hover{background:#3d351b}",
    ".zb-it .tag{display:inline-block;margin-left:6px;font-size:10px;padding:1px 5px;border-radius:3px;background:#0b1424;color:#ff9b8a;font-weight:700;letter-spacing:.04em}",
    ".zb-it.confirm .tag{background:#ffd166;color:#0b1424}",
    ".zb-it small{display:block;font-size:11px;color:#8fb3d9;margin-top:2px}",
    ".zb-perks{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}",
    ".zb-mods{position:absolute;right:24px;bottom:112px;display:none;gap:5px;flex-wrap:wrap;justify-content:flex-end;max-width:340px}",
    ".zb-mods.on{display:flex}",
    ".zb-mods span{background:#231b38e0;border:1px solid #ffd166;color:#ffd166;padding:2px 7px;font-size:11px;font-weight:800;letter-spacing:.05em;box-shadow:2px 2px 0 #000}",
    ".zb-dmgdir{position:absolute;left:50%;top:50%;width:136px;height:136px;margin:-68px 0 0 -68px;border-radius:50%;border:6px solid transparent;border-top-color:#ff3b2f;opacity:0;pointer-events:none;transition:opacity .45s ease-out}",
    ".zb-threats{position:absolute;left:50%;top:132px;transform:translateX(-50%);display:none;gap:8px;align-items:center;pointer-events:none}",
    ".zb-threats.on{display:flex}",
    ".zb-threats span{background:#2c0c10e6;border:2px solid #ff3b2f;color:#ffd2c7;padding:2px 8px;font-size:11px;font-weight:900;letter-spacing:.08em;box-shadow:2px 2px 0 #000;white-space:nowrap}",
    ".zb-threats span.ally{background:#12253de6;border-color:#ffd166;color:#ffd166}",
    ".zb-reroll{float:right;cursor:pointer;pointer-events:auto;border:1px solid #000;background:#2b2144;color:#ffd166;font:inherit;font-size:11px;font-weight:800;padding:2px 8px;letter-spacing:.06em}",
    ".zb-reroll:hover{background:#3e2f61}.zb-reroll[disabled]{opacity:.45;cursor:default}",
    ".zb-perk{pointer-events:auto;cursor:pointer;border:2px solid #000;background:#2a2140;padding:12px;box-shadow:3px 3px 0 #000;position:relative;user-select:none}",
    ".zb-perk:hover{background:#3a2d5a}.zb-perk b{display:block;font-size:18px;color:#ffd166}.zb-perk p{font-size:13px}.zb-perk.sel{background:#ffd166;color:#0b1424}.zb-perk.sel b,.zb-perk.sel p{color:#0b1424}",
    ".zb-perk .pk{position:absolute;right:8px;top:6px;font-size:11px;color:#c9b8f0;background:#181228;padding:1px 5px;border:1px solid #4d3c74}.zb-perk.sel .pk{background:#0b1424;color:#ffd166}",
    ".zb-stats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:10px 0}",
    ".zb-stats div{background:#16243a;border:2px solid #000;padding:8px;text-align:center}.zb-stats b{display:block;font-size:24px}.zb-stats em{font-style:normal;font-size:11px;color:#8fb3d9}",
    ".zb-copy{width:100%;min-height:96px;background:#08101c;color:#cfe3ff;border:2px solid #000;font:13px/1.5 ui-monospace,monospace;padding:8px;box-sizing:border-box}",
    ".zb-tbl{width:100%;border-collapse:collapse;font-size:13px}.zb-tbl td,.zb-tbl th{border-bottom:1px solid #223654;padding:4px 6px;text-align:left}",
    ".zb-loadbar{position:absolute;left:0;bottom:0;height:3px;background:#9be26a}"
  ].join("\n");

  function h(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function install(ctx) {
    U.ctx = ctx;
    if (U.root) return;
    var st = h("style"); st.textContent = CSS; document.head.appendChild(st);
    U.root = h("div"); U.root.id = "zb-root"; document.body.appendChild(U.root);
    U.el.hud = h("div", "zb-hud"); U.root.appendChild(U.el.hud);
    U.el.boss = h("div", "zb-boss"); U.root.appendChild(U.el.boss);
    U.el.hint = h("div", "zb-hint"); U.root.appendChild(U.el.hint);
    U.el.qsw = h("div", "zb-qsw"); U.root.appendChild(U.el.qsw);
    U.el.zone = h("div", "zb-zone"); U.root.appendChild(U.el.zone);
    U.el.mate = h("div", "zb-mate"); U.root.appendChild(U.el.mate);
    U.el.mods = h("div", "zb-mods"); U.root.appendChild(U.el.mods);
    U.el.dmgdir = h("div", "zb-dmgdir"); U.root.appendChild(U.el.dmgdir);
    U.el.threats = h("div", "zb-threats"); U.root.appendChild(U.el.threats);
    U.el.ann = h("div", "zb-ann", "<b></b><em></em>"); U.root.appendChild(U.el.ann);
    U.el.money = h("div", "zb-money"); U.root.appendChild(U.el.money);
    U.el.streak = h("div", "zb-streak", "<b></b><em></em><i><u></u></i>"); U.root.appendChild(U.el.streak);
    U.el.call = h("div", "zb-call", "<b></b><em></em>"); U.root.appendChild(U.el.call);
    U.el.hm = h("div", "zb-hm", "<i></i><i></i><i></i><i></i>"); U.root.appendChild(U.el.hm);
    U.el.down = h("div", "zb-down", "<b></b><em></em><div class='zb-bar'><i></i></div>"); U.root.appendChild(U.el.down);
    U.el.rev = h("div", "zb-rev", "<em></em><div class='zb-bar'><i></i></div>"); U.root.appendChild(U.el.rev);
    U.el.panel = null;
    setHudVisible(false);
    window.addEventListener("keydown", onKey, true);
  }

  function setHudVisible(on) {
    ["hud", "boss", "hint", "qsw", "zone", "mate", "mods", "dmgdir", "threats", "ann", "money", "hm", "down", "rev", "streak", "call"].forEach(function (k) { if (U.el[k]) U.el[k].style.display = on ? "" : "none"; });
    document.body.classList.toggle("zb-on", !!on);
  }

  // ---- panels ----------------------------------------------------------------
  function stopLeak(e) { e.stopPropagation(); }
  function isTyping() {
    var a = document.activeElement;
    if (!a) return false;
    var t = a.tagName;
    return t === "INPUT" || t === "TEXTAREA" || t === "SELECT" || !!a.isContentEditable;
  }
  function clearHeldInputs() {
    var c = U.ctx;
    if (!c || !c.input || !c.input.state) return;
    if (typeof c.input.state.buttons === "number") c.input.state.buttons = 0;
    if (c.input.state.keys && typeof c.input.state.keys.clear === "function") c.input.state.keys.clear();
  }
  function closePanel() {
    if (U.el.backdrop) { U.el.backdrop.remove(); U.el.backdrop = null; }
    if (U.el.panel) { U.el.panel.remove(); U.el.panel = null; }
    // hud.buyOpen tells the base menu not to show the pause page when the pointer lock is released
    if ((U.shopOpen || U.stashOpen) && U.ctx && U.ctx.hud) { U.ctx.hud.buyOpen = false; U.ctx.input.state.blockGameKeys = false; }
    U.shopOpen = false; U.stashOpen = false; U.lobbyOpen = false; U.confirmId = null; U.confirmUntil = 0;
  }
  function panel(cls, opts) {
    closePanel();
    if (opts && opts.backdrop) {
      var bd = h("div", "zb-backdrop zp");
      ["mousedown", "mouseup", "contextmenu"].forEach(function (ev) { bd.addEventListener(ev, stopLeak); });
      if (opts.onBackdrop) bd.addEventListener("click", function (e) { e.stopPropagation(); opts.onBackdrop(); });
      U.root.appendChild(bd); U.el.backdrop = bd;
    }
    var p = h("div", "zb-panel zp " + (cls || ""));
    ["mousedown", "mouseup", "click", "contextmenu"].forEach(function (ev) { p.addEventListener(ev, stopLeak); });
    U.root.appendChild(p); U.el.panel = p;
    return p;
  }
  function relock() {
    var c = U.ctx;
    if (!c || !c.game || !c.game.inMatch) return;
    c.hud.paused = false; c.input.state.enabled = true;
    clearHeldInputs();
    try { c.input.requestLock(); } catch (e) { /* needs a user gesture */ }
  }
  function unlock() { clearHeldInputs(); try { U.ctx.input.exitLock(); } catch (e) { /* ignore */ } }

  // ---- lobby -------------------------------------------------------------------
  var lobbySel = { mode: "solo", map: "train", diff: "standard" };
  function openLobby() {
    var p = panel("zb-lobby");
    U.lobbyOpen = true;
    var best = Z.client.records();
    var maps = Z.client.maps();
    var saved = Z.client.loadSave ? Z.client.loadSave() : null;
    if (!maps.some(function (m) { return m.id === lobbySel.map; })) lobbySel.map = maps[0].id;
    var saveHtml = "";
    if (saved) {
      var sp0 = saved.players[0] || {};
      var sw = saved.zm.phase === "intermission" ? saved.zm.wave + 1 : Math.max(1, saved.zm.wave);
      var stCount = sp0.zmPl && sp0.zmPl.stash && sp0.zmPl.stash.weapons ? sp0.zmPl.stash.weapons.length : 0;
      var mName = Z.client.mapLabel ? Z.client.mapLabel(saved.mapId) : saved.mapId;
      saveHtml = "<div class='zb-savecard'><b>" + T(L("发现未完成的存档", "SAVED RUN AVAILABLE")) + "</b>" +
        "<p>" + esc(mName) + " · " + T(L("第 {w} 波", "Wave {w}"), { w: sw }) + " · " +
        (saved.bot ? T(L("单人 + 职业 AI 队友", "Solo + Pro AI teammate")) : T(L("单人", "Solo"))) +
        " · $" + (sp0.money | 0) + (stCount ? " · " + T(L("军火库 {n} 把", "Stash {n}"), { n: stCount }) : "") + "</p>" +
        "<div class='zb-row' style='margin-top:8px'><button class='zb-btn zb-go zb-resume'>" + T(L("继续存档", "Resume saved run")) + "</button>" +
        "<button class='zb-btn zb-warn zb-discard'>" + T(L("删除存档", "Discard save")) + "</button></div></div>";
    }
    var runsHtml = "";
    if (best && Array.isArray(best.runs) && best.runs.length) {
      var rowsR = best.runs.slice(0, 8).map(function (r) {
        var res = r.win ? T(L("通关", "Win")) : T(L("第 {w} 波", "W{w}"), { w: r.wave || 0 });
        return "<tr><td>" + esc(r.map || "?") + "</td><td>" + esc(res) + "</td><td>" + (r.kills | 0) + "</td><td>" + esc(r.date || "") + "</td></tr>";
      }).join("");
      runsHtml = "<details class='zb-runs'><summary>" + T(L("最近战绩（{n} 场）", "RECENT RUNS ({n})"), { n: Math.min(8, best.runs.length) }) + "</summary>" +
        "<table class='zb-tbl' style='margin-top:6px'><thead><tr><th>" + T(L("地图", "Map")) + "</th><th>" + T(L("结果", "Result")) + "</th><th>" + T(L("击杀", "Kills")) + "</th><th>" + T(L("日期", "Date")) + "</th></tr></thead><tbody>" + rowsR + "</tbody></table></details>";
    }
    p.innerHTML = "<h2>" + T(L("僵尸模式", "ZOMBIES")) + "<small>ZOMBIES</small></h2>" +
      "<p>" + T(L("守住 15 波尸潮。按 B 开商店，按 I 管理军火库，按 Q 快速切枪，按 H 补充备弹；X/V/C 指挥 AI 队友；存活退出或大站休整自动存档。", "Hold out for 15 waves. Press B for shop, I for stash, Q to quick-switch, H to refill ammo; X/V/C for AI teammate orders; auto-saves at station breaks & on leave.")) + "</p>" +
      saveHtml +
      "<h3>" + T(L("模式", "MODE")) + "</h3><div class='zb-row zb-modes'></div>" +
      "<h3>" + T(L("难度", "DIFFICULTY")) + "</h3><div class='zb-row zb-diffs'></div>" +
      "<h3>" + T(L("地图", "MAP")) + "</h3><div class='zb-row zb-maps'></div>" +
      "<h3>" + T(L("最高纪录", "BEST")) + "</h3><p class='zb-best'></p>" + runsHtml +
      "<div class='zb-row' style='margin-top:18px'><button class='zb-btn zb-go zb-start'>" + T(L("开始", "Start")) + "</button>" + (Z.daily ? "<button class='zb-btn zb-dailyb'>" + T(L("每日挑战", "Daily challenge")) + "<small>" + T(L("全员同一张图同一个种子", "same seed for everyone today")) + "</small></button>" : "") + "<button class='zb-btn zb-back'>" + T(L("返回", "Back")) + "</button></div>";
    var modes = [
      { id: "solo", n: L("单人", "Solo"), d: L("可以买自救针", "self-revive available") },
      { id: "bot", n: L("单人 + 职业 AI 队友", "Solo + Pro AI teammate"), d: L("队友弹药免费 · 战术配合", "free ammo · tactical support") },
      { id: "duo", n: L("双人联机（实验性）", "Online duo (experimental)"), d: L("需要房间联机", "needs a room link") }
    ];
    var mw = p.querySelector(".zb-modes");
    modes.forEach(function (m) {
      var b = h("button", "zb-btn" + (lobbySel.mode === m.id ? " sel" : ""), esc(T(m.n)) + "<small>" + esc(T(m.d)) + "</small>");
      if (m.id === "duo" && !Z.net) b.disabled = true;
      b.onclick = function () { lobbySel.mode = m.id; openLobby(); };
      mw.appendChild(b);
    });
    var diffs = [
      { id: "casual", n: L("休闲", "Casual"), d: L("僵尸更脆 · 0.75× 弹壳", "softer horde · 0.75x shells") },
      { id: "standard", n: L("标准", "Standard"), d: L("原版平衡 · 1.0× 弹壳", "default balance · 1.0x shells") },
      { id: "nightmare", n: L("噩梦", "Nightmare"), d: L("更快更肉更痛 · 1.5× 弹壳", "tougher & faster · 1.5x shells") }
    ];
    var dw = p.querySelector(".zb-diffs");
    diffs.forEach(function (df) {
      var b = h("button", "zb-btn" + (lobbySel.diff === df.id ? " sel" : ""), esc(T(df.n)) + "<small>" + esc(T(df.d)) + "</small>");
      b.onclick = function () { lobbySel.diff = df.id; openLobby(); };
      dw.appendChild(b);
    });
    var mp = p.querySelector(".zb-maps");
    maps.forEach(function (m) {
      var b = h("button", "zb-btn" + (lobbySel.map === m.id ? " sel" : ""), esc(T(m.name)) + "<small>" + esc(T(m.desc)) + "</small>");
      b.onclick = function () { lobbySel.map = m.id; openLobby(); };
      mp.appendChild(b);
    });
    p.querySelector(".zb-best").textContent = best.best ? T(L("第 {w} 波（{m}）", "Wave {w} ({m})"), { w: best.best.wave, m: best.best.map }) : T(L("还没有记录", "No record yet"));
    if (p.querySelector(".zb-resume")) p.querySelector(".zb-resume").onclick = function () { closePanel(); Z.client.resumeSaved(); };
    if (p.querySelector(".zb-discard")) p.querySelector(".zb-discard").onclick = function () { Z.client.clearSave(); openLobby(); };
    p.querySelector(".zb-start").onclick = function () {
      if (lobbySel.mode === "duo") { closePanel(); Z.net.openLobby(lobbySel.map); return; }
      closePanel(); Z.client.start({ mapId: lobbySel.map, bot: lobbySel.mode === "bot", difficulty: lobbySel.diff });
    };
    p.querySelector(".zb-back").onclick = function () { closePanel(); };
    if (p.querySelector(".zb-dailyb")) p.querySelector(".zb-dailyb").onclick = function () { closePanel(); Z.daily.openPage(); };
  }

  // ---- shop ----------------------------------------------------------------------
  var REASON = {
    money: L("钱不够", "Not enough money"), phase: L("只能在休息时间购买", "Only between waves"), zone: L("回到商店区域才能买", "Go back to the shop"),
    noGun: L("先买这把枪", "Buy that gun first"), full: L("备弹已满", "Reserve full"), utilDup: L("这种道具带满了", "Carrying the max of that"),
    utilCap: L("道具总数带满了", "Utility slots full"), solo: L("只有单人模式能买", "Solo only"), owned: L("已经有了", "Already owned"),
    groundCap: L("地上的枪太多了（上限 50 把）", "Too many guns on the ground (cap 50)"), dead: L("倒地时不能买", "Can't buy while down"), unknown: L("买不了", "Can't buy"),
    lowerTier: L("不能买比身上更低级的护甲", "Lower tier than the one you wear"), armorFull: L("护甲是满的", "Armour is already full")
  };
  var SHORT_REASON = {
    money: L("钱不够", "LOW $"), full: L("已满", "FULL"), utilDup: L("已满", "MAX"), utilCap: L("槽位满", "SLOTS FULL"),
    owned: L("已满", "MAX"), armorFull: L("满甲", "FULL"), lowerTier: L("低于现甲", "LOWER"), groundCap: L("地上已满", "CAP 50"),
    zone: L("需进店", "ZONE"), phase: L("休整可买", "LOCKED"), dead: L("倒地", "DOWN")
  };
  function shopRows(sim, me) {
    var items = sim.data.economy.items, rows = { gun: [], ammo: [], utility: [], gear: [] };
    items.forEach(function (it) {
      if (it.soloOnly && sim.state.players.length > 1) return;
      var g = it.group === "pistol" ? "gun" : it.group;
      if (g === "ammo" && !(me.inv.primary === it.weapon || me.inv.secondary === it.weapon)) return;
      rows[g] && rows[g].push(it);
    });
    if (Z.train && Z.train.shopRows) Z.train.shopRows(sim, me, rows);
    return rows;
  }
  function itemLabel(it) {
    var N = Z.data.ITEM_NAMES;
    if (it.kind === "ammo") return T(L("{w} 弹药 ×{n}", "{w} ammo x{n}"), { w: T(N[it.weapon]), n: it.rounds });
    return T(N[it.id] || L(it.id, it.id));
  }
  function findShopItem(sim, id) {
    var items = sim.data.economy.items;
    for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i];
    return null;
  }
  function openShop() {
    var c = U.ctx, sim = c && c.sim, me = c && c.local();
    if (!sim || !me || !c.game || !c.game.inMatch || c.hud.paused) return;
    var st = sim.state, ps = st.zm && st.zm.pl[me.id];
    if (st.match.phase === "matchEnd" || st.match.phase === "victory" || !me.alive || (ps && ps.down)) return;
    if (st.match.phase !== "intermission") {
      var hudMod = c.modules && c.modules.hud;
      if (hudMod && hudMod.toast) hudMod.toast(T(REASON.phase), "bad");
      return;
    }
    if (Z.shop.inArmory && !Z.shop.inArmory(sim, me)) {
      var hudMod2 = c.modules && c.modules.hud;
      if (hudMod2 && hudMod2.toast) hudMod2.toast(T(REASON.zone) + (Z.client.shopLabel() ? " · " + Z.client.shopLabel() : ""), "bad");
      return;
    }
    var p = panel("zb-shop", { backdrop: true, onBackdrop: closeShop });
    U.shopOpen = true;
    U.confirmId = null; U.confirmUntil = 0;
    c.hud.buyOpen = true; c.input.state.blockGameKeys = true;
    unlock();
    renderShop(p);
  }
  function loadoutBar(st, me) {
    var N = Z.data.ITEM_NAMES, zm = st.zm, ps = zm.pl[me.id];
    var wStr = function (wid) {
      if (!wid) return T(L("无", "None"));
      var am = me.ammo && me.ammo[wid];
      return esc(T(N[wid] || L(wid, wid))) + (am ? " <b>" + am.mag + "/" + am.reserve + "</b>" : "");
    };
    var tier = Z.coop && Z.coop.armorTier ? Z.coop.armorTier(st, me) : 0;
    var armStr = tier ? esc(T(N["armor" + tier] || L("护甲", "Armour"))) + " <b>" + Math.round(me.armor || 0) + "</b>" : T(L("无", "None"));
    var uCap = Z.cfg.utility.maxTotal + (ps && ps.perks.indexOf("pouch") >= 0 ? 1 : 0);
    var stN = ps && ps.stash && ps.stash.weapons ? ps.stash.weapons.length : 0;
    return "<div class='zb-loadout'>" +
      "<span>" + T(L("主武器", "Primary")) + ": " + wStr(me.inv.primary) + "</span>" +
      "<span>" + T(L("手枪", "Pistol")) + ": " + wStr(me.inv.secondary) + "</span>" +
      "<span>" + T(L("护甲", "Armour")) + ": " + armStr + "</span>" +
      "<span>" + T(L("道具", "Utility")) + ": <b>" + me.inv.utility.length + "/" + uCap + "</b></span>" +
      "<span>" + T(L("军火库", "Stash")) + ": <b>" + stN + "/" + (Z.shop.STASH_MAX_WEAPONS || 12) + "</b></span>" +
      "</div>";
  }
  function renderShop(p) {
    var c = U.ctx, sim = c.sim, me = c.local(), st = sim.state, zm = st.zm;
    if (!me) return;
    var prevScroll = p.scrollTop || 0;
    var now = Date.now();
    if (U.confirmId && now > U.confirmUntil) { U.confirmId = null; U.confirmUntil = 0; }
    var can = sim.canShop(me);
    var ps = zm.pl[me.id];
    var stCount = ps && ps.stash && ps.stash.weapons ? ps.stash.weapons.length : 0;
    var tmHtml = st.match.phase === "intermission" ? "<span class='zb-tm" + (st.match.timeLeft <= 5 ? " low" : "") + "'>" + fmtT(st.match.timeLeft) + "</span>" : "";
    var html = "<h2><span>" + T(L("商店", "SHOP")) + "<small>$" + me.money + "</small></span>" + tmHtml + "</h2>";
    html += loadoutBar(st, me);
    if (!can) html += "<p style='color:#ff8a7a'>" + T(st.match.phase !== "intermission" ? REASON.phase : REASON.zone) + (Z.client.shopLabel() ? " · " + esc(Z.client.shopLabel()) : "") + "</p>";
    // mods
    var s = zm.station;
    if (s && st.match.phase === "intermission") {
      var mine = s.picks[me.id];
      var rrPrice = (Z.perks && Z.perks.REROLL_PRICE) || 400;
      var rrBtn = (!s.rerolled && mine == null) ? "<button class='zb-reroll' data-reroll='1'" + (me.money < rrPrice ? " disabled" : "") + ">" + T(L("重随改装 (${p})", "Reroll Mods (${p})"), { p: rrPrice }) + "</button>" : "";
      html += "<h3>" + T(L("大站改装 · 三选一（整局有效）", "STATION MOD · PICK ONE (whole run)")) + rrBtn + "</h3><div class='zb-perks'>";
      s.options.forEach(function (id, i) {
        var P = Z.perks.BY[id];
        html += "<div class='zb-perk" + (mine === id ? " sel" : "") + "' data-perk='" + i + "'><span class='pk'>F" + (5 + i) + "</span><b>" + esc(T(P.name)) + "</b><p>" + esc(T(P.desc)) + "</p></div>";
      });
      html += "</div>";
    }
    var rows = shopRows(sim, me), titles = { gun: L("枪械（不含弹药）", "GUNS (no ammo)"), ammo: L("弹药", "AMMO"), utility: L("道具", "UTILITY"), gear: L("装备", "GEAR") };
    var key = 0;
    U.shopKeys = [];
    ["gun", "ammo", "utility", "gear"].forEach(function (g) {
      if (!rows[g].length) return;
      html += "<h3>" + T(titles[g]) + "</h3><div class='grid'>";
      rows[g].forEach(function (it) {
        var chk = Z.shop.check(sim, me, it.id);
        var slotFull = (it.kind === "primary" || it.kind === "secondary") && !!me.inv[it.kind];
        var own = (it.kind === "primary" || it.kind === "secondary") && me.inv[it.kind] === it.id;
        var isConfirm = U.confirmId === it.id && chk.ok;
        key++;
        U.shopKeys.push(it.id);
        var sub = "";
        if (it.kind === "ammo") { var am = me.ammo[it.weapon]; sub = T(L("备弹 {r}/{m}", "reserve {r}/{m}"), { r: am ? am.reserve : 0, m: Z.cfg.weapons[it.weapon].reserveMax }); }
        else if (isConfirm) sub = T(L("再次点击确认：新枪将放在脚下", "Click again to confirm: drops at feet"));
        else if (own) sub = T(L("已持有 · 再买会放在地上", "owned · extra goes to the ground"));
        else if (slotFull) sub = T(L("槽位已占 · 新枪会放在地上", "slot occupied · drops at feet"));
        else if (it.kind === "utility") sub = T(L("持有 {n}", "have {n}"), { n: me.inv.utility.filter(function (u) { return u === it.id; }).length });
        else if (it.kind === "revive") sub = T(L("剩余 {n} 支", "{n} charges"), { n: ps.charges });
        var price = chk && chk.price != null ? chk.price : it.price;
        if (it.kind === "armor") {
          var worn = Z.coop && Z.coop.armorTier ? Z.coop.armorTier(st, me) : 0, tc = Z.cfg.armor && Z.cfg.armor.tiers[it.tier];
          own = worn === it.tier;
          if (own) sub = T(L("穿着 · 耐久 {h}/100 · 再买是修理", "worn · {h}/100 · buy again to repair"), { h: Math.round(me.armor || 0) });
          else if (tc) sub = T(L("伤害 -{r}% · 被打时枪口上跳 {p}°", "damage -{r}% · {p}° muzzle climb when hit"), { r: Math.round(tc.reduce * 100), p: tc.punch });
        }
        var tag = isConfirm ? "<span class='tag'>" + T(L("确认放在地上", "CONFIRM DROP")) + "</span>" :
          (!chk.ok && SHORT_REASON[chk.reason] ? "<span class='tag'>" + esc(T(SHORT_REASON[chk.reason])) + "</span>" : "");
        html += "<div class='zb-it" + (chk.ok ? "" : " no") + (own ? " own" : "") + (isConfirm ? " confirm" : "") + "' data-buy='" + esc(it.id) + "'>" + (key <= 9 ? "<span class='k'>" + key + "</span>" : "") +
          "<b>" + esc(itemLabel(it)) + "</b><span>$" + price + "</span>" + tag + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</div>";
      });
      html += "</div>";
    });
    var inArmShop = !Z.shop.inArmory || Z.shop.inArmory(sim, me);
    html += "<div class='zb-row' style='margin-top:14px'>";
    var rf = Z.shop.refundable ? Z.shop.refundable(sim, me) : null, N = Z.data.ITEM_NAMES;
    if (rf && rf.ok) html += "<button class='zb-btn zb-refund' title='" + esc(T(L("退回这次休息里最后买的枪：全价退款，没打过的弹匣一起退", "Undo the last gun bought this break: full price, unfired magazines too"))) + "'>" + T(L("退枪：{w} +${p}", "Refund {w} +${p}"), { w: esc(T(N[rf.entry.weapon] || L(rf.entry.weapon, rf.entry.weapon))), p: rf.amount }) + "</button>";
    if (st.match.phase === "intermission") html += "<button class='zb-btn zb-ready'>" + T(L("准备好了 · 提前发车", "Ready · start early")) + "</button>";
    html += "<button class='zb-btn zb-openstash'" + (inArmShop ? "" : " disabled") + ">" + T(L("军火库 ({n}) [I]", "Armory Stash ({n}) [I]"), { n: stCount }) + "</button>";
    if (Z.client.canSave && Z.client.canSave()) html += "<button class='zb-btn zb-warn zb-saveexit'>" + T(L("保存并退出", "Save & Exit")) + "</button>";
    html += "<button class='zb-btn zb-close'>" + T(L("关闭（B / Esc）", "Close (B / Esc)")) + "</button></div>";
    p.innerHTML = html;
    p.scrollTop = prevScroll;
    p.querySelectorAll("[data-buy]").forEach(function (e) { e.onclick = function () { safeBuy(e.getAttribute("data-buy")); }; });
    p.querySelectorAll("[data-perk]").forEach(function (e) { e.onclick = function () { buy("!perk" + e.getAttribute("data-perk")); }; });
    var rr = p.querySelector("[data-reroll]"); if (rr) rr.onclick = function () { buy("!perk_reroll"); };
    var r = p.querySelector(".zb-ready"); if (r) r.onclick = function () { buy("!ready"); closeShop(); };
    var rb = p.querySelector(".zb-refund"); if (rb) rb.onclick = function () { buy("!refund"); };
    var os = p.querySelector(".zb-openstash"); if (os) os.onclick = function () { openStash(); };
    var se = p.querySelector(".zb-saveexit"); if (se) se.onclick = function () { closePanel(); Z.client.saveAndQuit(); };
    p.querySelector(".zb-close").onclick = closeShop;
    U.shopSig = shopSig();
  }
  function shopSig() {
    var c = U.ctx, me = c.local(), st = c.sim.state, ps = st.zm.pl[me.id];
    var tier = Z.coop && Z.coop.armorTier ? Z.coop.armorTier(st, me) : 0;
    return [me.money, me.inv.primary, me.inv.secondary, me.inv.utility.join(), JSON.stringify(me.ammo), Math.round(me.armor || 0), tier, st.drops.length, st.match.phase, st.zm.station ? JSON.stringify(st.zm.station.options) + JSON.stringify(st.zm.station.picks) + st.zm.station.rerolled : "", c.sim.canShop(me), ps.charges, ps.stash ? ps.stash.weapons.length : 0, U.confirmId || "", Z.lang, (ps.refunds || []).length + "/" + (ps.refundsAt | 0)].join("|");
  }
  function buy(id) { U.ctx.input.queueBuy(id); }
  function safeBuy(id) {
    var c = U.ctx, sim = c && c.sim, me = c && c.local();
    if (!sim || !me) return;
    if (id.charAt(0) === "!") return buy(id);
    var now = Date.now();
    if (now - U.lastBuyAt < 180 && U.lastBuyId === id) return;
    var chk = Z.shop.check(sim, me, id);
    if (!chk.ok) {
      U.confirmId = null; U.confirmUntil = 0;
      var h = c.modules && c.modules.hud;
      if (h && h.toast) h.toast(T(REASON[chk.reason] || REASON.unknown), "bad");
      return;
    }
    var it = chk.item || findShopItem(sim, id);
    var willDrop = it && (it.kind === "primary" || it.kind === "secondary") && !!me.inv[it.kind];
    if (willDrop) {
      if (U.confirmId !== id || now > U.confirmUntil) {
        U.confirmId = id; U.confirmUntil = now + 3500;
        U.lastBuyAt = now; U.lastBuyId = id;
        if (U.el.panel) renderShop(U.el.panel);
        return;
      }
      U.confirmId = null; U.confirmUntil = 0;
    } else if (U.confirmId) {
      U.confirmId = null; U.confirmUntil = 0;
    }
    U.lastBuyAt = now; U.lastBuyId = id;
    buy(id);
  }
  function closeShop() { closePanel(); relock(); }

  // ---- armory stash drawer -------------------------------------------------------
  function openStash() {
    var c = U.ctx, sim = c && c.sim, me = c && c.local();
    if (!sim || !me || !c.game || !c.game.inMatch || c.hud.paused) return;
    var st = sim.state, ps = st.zm && st.zm.pl[me.id];
    if (st.match.phase === "matchEnd" || st.match.phase === "victory" || !me.alive || (ps && ps.down)) return;
    if (Z.shop.inArmory && !Z.shop.inArmory(sim, me)) {
      var h = c.modules && c.modules.hud;
      if (h && h.toast) h.toast(T(L("仅限军械车厢内使用军火库", "Armory Stash is only available inside the Armory car")), "bad");
      return;
    }
    var p = panel("zb-shop zb-stash", { backdrop: true, onBackdrop: closeShop });
    U.stashOpen = true;
    c.hud.buyOpen = true; c.input.state.blockGameKeys = true;
    unlock();
    renderStash(p);
  }
  function stashSig() {
    var c = U.ctx, me = c.local(), st = c.sim.state;
    var stash = Z.shop.ensureStash(st, me);
    return [me.money, me.inv.primary, me.inv.secondary, JSON.stringify(me.ammo), JSON.stringify(stash), st.drops.length, st.match.phase, c.sim.canShop(me), Z.lang].join("|");
  }
  function renderStash(p) {
    var c = U.ctx, sim = c.sim, me = c.local(), st = sim.state, stash = Z.shop.ensureStash(st, me);
    if (!me || !stash) return;
    var prevScroll = p.scrollTop || 0;
    var canShop = sim.canShop(me), N = Z.data.ITEM_NAMES;
    var tmHtml = st.match.phase === "intermission" ? "<span class='zb-tm" + (st.match.timeLeft <= 5 ? " low" : "") + "'>" + fmtT(st.match.timeLeft) + "</span>" : "";
    var html = "<h2><span>" + T(L("军火库", "ARMORY STASH")) + "<small>$" + me.money + "</small></span>" + tmHtml + "</h2>";
    html += loadoutBar(st, me);
    html += "<p>" + T(L("战斗中按 Q 快速轮换军火库武器，按 H 直接补充当前武器备弹。", "Press Q in combat to quick-switch stashed weapons, H to refill current weapon from banked ammo.")) + "</p>";

    // Quick store / sweep / ammo top-up bar
    var needsAmmo = [me.inv.primary, me.inv.secondary].some(function (wid) {
      var wc = wid && Z.cfg.weapons[wid], am = wid && me.ammo && me.ammo[wid];
      return !!(wc && am && am.reserve < wc.reserveMax);
    });
    html += "<div class='zb-row' style='margin:8px 0'>";
    if (me.inv.primary) html += "<button class='zb-btn' data-sact='!stash_put_primary'>" + T(L("存入主武器（{w}）", "Store Primary ({w})"), { w: esc(T(N[me.inv.primary] || L(me.inv.primary, me.inv.primary))) }) + "</button>";
    if (me.inv.secondary) html += "<button class='zb-btn' data-sact='!stash_put_secondary'>" + T(L("存入手枪（{w}）", "Store Pistol ({w})"), { w: esc(T(N[me.inv.secondary] || L(me.inv.secondary, me.inv.secondary))) }) + "</button>";
    if (canShop && needsAmmo) html += "<button class='zb-btn zb-go' style='font-size:15px;padding:9px 14px' data-sact='!stash_ammo_topup'>" + T(L("一键补满随身备弹", "Top Up All Carried Ammo")) + "</button>";
    if (canShop && st.drops.length > 0) html += "<button class='zb-btn' data-sact='!stash_sweep'>" + T(L("一键收纳地面枪械", "Sweep Ground Guns")) + "</button>";
    html += "</div>";

    // Stored weapons (sorted: primary first, then weapon name, then total ammo desc)
    html += "<h3>" + T(L("已存放武器（{n}/{m} · 点击装备/互换）", "STORED WEAPONS ({n}/{m} · click to equip/swap)"), { n: stash.weapons.length, m: Z.shop.STASH_MAX_WEAPONS || 12 }) + "</h3>";
    if (!stash.weapons.length) {
      html += "<p style='opacity:.75'>" + T(L("军火库暂无武器。可存入当前武器，或在休整期直接购买存入。", "No weapons stored yet. Store an equipped gun or buy directly into stash during breaks.")) + "</p>";
    } else {
      var sorted = stash.weapons.slice().sort(function (a, b) {
        if (a.slot !== b.slot) return a.slot === "primary" ? -1 : 1;
        if (a.weapon !== b.weapon) return a.weapon < b.weapon ? -1 : 1;
        return (b.mag + b.reserve) - (a.mag + a.reserve);
      });
      html += "<div class='grid'>";
      sorted.forEach(function (sw) {
        var slotLbl = sw.slot === "primary" ? T(L("主武器", "Primary")) : T(L("手枪", "Pistol"));
        var wcS = Z.cfg.weapons[sw.weapon], refund = wcS && wcS.price ? Math.round(wcS.price * 0.5) : 0;
        var acts = "<div class='zb-it-acts'>" +
          (canShop && refund > 0 ? "<button class='zb-mini sell' data-sact='!stash_sell_" + sw.id + "'>" + T(L("出售 +${p}", "Sell +${p}"), { p: refund }) + "</button>" : "") +
          "<button class='zb-mini drop' data-sact='!stash_drop_" + sw.id + "'>" + T(L("丢弃", "Discard")) + "</button></div>";
        html += "<div class='zb-it' data-sact='!stash_equip_" + sw.id + "'><b>" + esc(T(N[sw.weapon] || L(sw.weapon, sw.weapon))) + "</b><span>" + sw.mag + "/" + sw.reserve + "</span><small>" + esc(slotLbl) + " · " + T(L("点击装备", "Click to equip")) + "</small>" + acts + "</div>";
      });
      html += "</div>";
    }

    // Buy directly to stash (intermission in shop)
    if (canShop) {
      html += "<h3>" + T(L("休整期直购入库（不占地面）", "BUY DIRECTLY TO STASH (no floor clutter)")) + "</h3><div class='grid'>";
      ["elite", "nova", "p90", "ak47", "negev", "awp"].forEach(function (wid) {
        var wc = Z.cfg.weapons[wid], ok = me.money >= wc.price && stash.weapons.length < (Z.shop.STASH_MAX_WEAPONS || 12);
        html += "<div class='zb-it" + (ok ? "" : " no") + "' data-sact='!stash_buy_" + wid + "'><b>" + esc(T(N[wid])) + "</b><span>$" + wc.price + "</span><small>" + T(L("直接存入军火库", "Add straight to stash")) + "</small></div>";
      });
      html += "</div>";
    }

    // Banked ammo reserves
    html += "<h3>" + T(L("弹药储备库（最高 3 倍备弹上限）", "BANKED AMMO RESERVES (up to 3x reserve cap)")) + "</h3><div class='grid'>";
    ["usp", "elite", "nova", "p90", "ak47", "negev", "awp"].forEach(function (wid) {
      var wc = Z.cfg.weapons[wid], banked = stash.ammo[wid] | 0, cap = Z.shop.stashAmmoCap(wid);
      var carried = (me.inv.primary === wid || me.inv.secondary === wid);
      var canTake = carried && banked > 0 && me.ammo[wid] && me.ammo[wid].reserve < wc.reserveMax;
      var canBuy = canShop && banked < cap && me.money >= wc.magazinePrice;
      var act = canTake ? "!stash_ammo_take_" + wid : (canBuy ? "!stash_ammo_buy_" + wid : "");
      var sub = canTake ? T(L("点击提取补充备弹", "Click to withdraw ammo")) :
        (canShop ? T(L("点击 +1 弹匣（${p}）", "Click +1 mag (${p})"), { p: wc.magazinePrice }) : T(L("休整期可囤积弹药", "Buy during break")));
      html += "<div class='zb-it" + (act ? "" : " no") + (banked > 0 ? " own" : "") + "'" + (act ? " data-sact='" + act + "'" : "") + "><b>" + esc(T(N[wid])) + "</b><span>" + banked + "/" + cap + "</span><small>" + esc(sub) + "</small></div>";
    });
    html += "</div>";

    html += "<div class='zb-row' style='margin-top:14px'>";
    if (st.match.phase === "intermission") html += "<button class='zb-btn zb-backshop'>" + T(L("返回商店 [B]", "Back to Shop [B]")) + "</button>";
    if (Z.client.canSave && Z.client.canSave()) html += "<button class='zb-btn zb-warn zb-saveexit'>" + T(L("保存并退出", "Save & Exit")) + "</button>";
    html += "<button class='zb-btn zb-close'>" + T(L("关闭（I / Esc）", "Close (I / Esc)")) + "</button></div>";

    p.innerHTML = html;
    p.scrollTop = prevScroll;
    p.querySelectorAll("[data-sact]").forEach(function (e) { e.onclick = function (ev) { ev.stopPropagation(); buy(e.getAttribute("data-sact")); }; });
    var bs = p.querySelector(".zb-backshop"); if (bs) bs.onclick = function () { openShop(); };
    var se = p.querySelector(".zb-saveexit"); if (se) se.onclick = function () { closePanel(); Z.client.saveAndQuit(); };
    p.querySelector(".zb-close").onclick = closeShop;
    U.stashSig = stashSig();
  }

  function onKey(e) {
    var c = U.ctx;
    if (!c || !Z.client.active() || isTyping()) return;
    var b = c.input.bindings ? c.input.bindings() : {};
    if (U.el.panel && U.el.panel.classList.contains("zb-end")) return;
    if (e.code === (b.buy || "KeyB")) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat) return;
      if (U.shopOpen) closeShop(); else if (!c.hud.paused && (!U.el.panel || U.stashOpen)) openShop();
      return;
    }
    if (e.code === "KeyI") {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat) return;
      if (U.stashOpen) closeShop(); else if (!c.hud.paused && (!U.el.panel || U.shopOpen)) openStash();
      return;
    }
    if (U.stashOpen) {
      if (e.code === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) closeShop(); return; }
      return;
    }
    if (U.shopOpen) {
      if (e.code === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) closeShop(); return; }
      if (e.repeat) { e.preventDefault(); e.stopImmediatePropagation(); return; }
      var m = /^Digit([1-9])$/.exec(e.code);
      if (m && U.shopKeys && U.shopKeys[+m[1] - 1]) { e.preventDefault(); e.stopImmediatePropagation(); safeBuy(U.shopKeys[+m[1] - 1]); return; }
      if (/^F([5-7])$/.test(e.code)) { e.preventDefault(); e.stopImmediatePropagation(); buy("!perk" + (+e.code.slice(1) - 5)); return; }
      return;
    }
    // Active gameplay quick-switch & quick-ammo hotkeys (restricted to Armory car, no panel open)
    if (!U.el.panel && !c.hud.paused && !e.repeat) {
      var meQ = c.local && c.local(), simQ = c.sim;
      var inArmQ = !!(simQ && meQ && (!Z.shop.inArmory || Z.shop.inArmory(simQ, meQ)));
      var hudQ = c.modules && c.modules.hud;
      if (e.code === "KeyQ") {
        e.preventDefault(); e.stopImmediatePropagation();
        if (!inArmQ) {
          if (hudQ && hudQ.toast) hudQ.toast(T(L("仅限军械车厢内使用军火库切枪", "Armory Stash switching is only available inside the Armory car")), "bad");
          return;
        }
        buy("!stash_cycle");
        return;
      }
      if (e.code === "KeyH") {
        var activeW = meQ && (meQ.slot === "primary" ? meQ.inv.primary : meQ.slot === "secondary" ? meQ.inv.secondary : (meQ.inv.primary || meQ.inv.secondary));
        if (activeW) {
          e.preventDefault(); e.stopImmediatePropagation();
          if (!inArmQ) {
            if (hudQ && hudQ.toast) hudQ.toast(T(L("仅限军械车厢内快捷补充/购买弹药", "Quick ammo is only available inside the Armory car")), "bad");
            return;
          }
          var stH = Z.shop.ensureStash(simQ.state, meQ);
          var bankedH = stH && stH.ammo ? (stH.ammo[activeW] | 0) : 0;
          if (bankedH > 0) buy("!stash_ammo_take_" + activeW);
          else if (simQ.state.match.phase === "intermission") buy("am_" + activeW);
          else if (hudQ && hudQ.toast) hudQ.toast(T(L("军火库暂无该武器备弹", "No banked ammo for this weapon in stash")), "bad");
        }
        return;
      }
      if (simQ && simQ.state.players.length > 1) {
        if (e.code === "KeyX") { e.preventDefault(); e.stopImmediatePropagation(); buy("!order_follow"); return; }
        if (e.code === "KeyV") { e.preventDefault(); e.stopImmediatePropagation(); buy("!order_hold"); return; }
        if (e.code === "KeyC") { e.preventDefault(); e.stopImmediatePropagation(); buy("!order_clear"); return; }
      }
    }
  }

  // ---- HUD -----------------------------------------------------------------------
  function announce(title, sub, red, ms) {
    var a = U.el.ann;
    a.querySelector("b").textContent = title; a.querySelector("em").textContent = sub || "";
    a.classList.toggle("red", !!red); a.classList.add("on");
    clearTimeout(U.annT); U.annT = setTimeout(function () { a.classList.remove("on"); }, ms || 2200);
  }
  function moneyPop(txt) {
    var i = h("i", null); i.textContent = txt; U.el.money.appendChild(i);
    setTimeout(function () { i.remove(); }, 1500);
    while (U.el.money.children.length > 6) U.el.money.firstChild.remove();
  }
  function hitDir(fromPos) {
    var el = U.el.dmgdir, c = U.ctx, me = c && c.local && c.local();
    if (!el || !me || !fromPos) return;
    var dx = fromPos[0] - me.pos[0], dz = fromPos[2] - me.pos[2];
    if (dx * dx + dz * dz < 1e-4) return;
    var atkYaw = Math.atan2(-dx, -dz);
    var rel = Z.lib.wrapAngle(atkYaw - (me.yaw || 0));
    var deg = -rel * 180 / Math.PI;
    el.style.transition = "none";
    el.style.transform = "rotate(" + deg.toFixed(1) + "deg)";
    el.style.opacity = "0.92";
    void el.offsetWidth;
    el.style.transition = "opacity .55s ease-out";
    el.style.opacity = "0";
  }
  function hitmarker(kind) {
    var m = U.el.hm;
    m.className = "zb-hm " + (kind || "");
    var big = kind === "hskill" ? 1.7 : kind === "kill" ? 1.4 : 1;
    m.style.transition = "none"; m.style.opacity = "1"; m.style.transform = big > 1 ? "scale(" + big + ")" : "";
    void m.offsetWidth;
    m.style.transition = "opacity " + (kind === "hskill" ? ".5s" : kind === "kill" ? ".38s" : ".25s") + ",transform .12s"; m.style.opacity = "0"; m.style.transform = "scale(1)";
  }
  // kill streak counter: grows and pulses with every kill; frac (0..1) is the time left before the streak ends
  function streak(n, frac) {
    var s = U.el.streak; if (!s) return;
    if (!n) { s.style.opacity = "0"; return; }
    var b = s.querySelector("b");
    if (b.textContent !== "x" + n) {
      b.textContent = "x" + n;
      s.querySelector("em").textContent = T(L("连杀", "STREAK"));
      b.style.transition = "none"; b.style.transform = "scale(1.7)"; void b.offsetWidth;
      b.style.transition = "transform .18s cubic-bezier(.2,1.6,.4,1)"; b.style.transform = "scale(" + (1 + Math.min(n, 12) * 0.045) + ")";
    }
    s.style.opacity = n >= 2 ? "1" : "0";
    s.querySelector("u").style.width = Math.max(0, Math.min(1, frac)) * 100 + "%";
  }
  // multi-kill callout ("一枪三杀 TRIPLE")
  function callout(title, sub, blast) {
    var c = U.el.call; if (!c) return;
    c.querySelector("b").textContent = title; c.querySelector("em").textContent = sub || "";
    c.classList.toggle("blast", !!blast);
    c.classList.remove("on"); void c.offsetWidth; c.classList.add("on");
  }
  function fmtT(s) { s = Math.max(0, Math.ceil(s)); return (s / 60 | 0) + ":" + ("0" + (s % 60)).slice(-2); }
  function dirArrow(me, pos) {
    var dx = pos[0] - me.pos[0], dz = pos[2] - me.pos[2];
    var rel = Z.lib.wrapAngle(Math.atan2(-dx, -dz) - (me.yaw || 0));
    if (Math.abs(rel) < 0.62) return null;
    if (Math.abs(rel) > 2.35) return "▼";
    return rel > 0 ? "◀" : "▶";
  }

  function hud() {
    var c = U.ctx, sim = c.sim, st = sim.state, zm = st.zm, me = c.local() || st.players[0], ph = st.match.phase;
    var ps = zm.pl[me.id], dn = ps && ps.down;
    // Auto-close shop when intermission ends or player is downed so combat input is never blocked
    var inArmNow = !Z.shop.inArmory || Z.shop.inArmory(sim, me);
    var hudMod = c.modules && c.modules.hud;
    if (U.shopOpen && (ph !== "intermission" || !me.alive || dn || !inArmNow)) {
      closeShop();
      if (hudMod && hudMod.toast) {
        if (!inArmNow) hudMod.toast(T(L("离开军械车厢，商店已自动关闭", "Left Armory car — shop closed")), "");
        else if (ph === "combat") hudMod.toast(T(L("波次开始，商店已自动关闭", "Wave started — shop closed")), "");
      }
    }
    if (U.stashOpen && (!me.alive || dn || ph === "matchEnd" || ph === "victory" || !inArmNow)) {
      closeShop();
      if (!inArmNow && hudMod && hudMod.toast) hudMod.toast(T(L("离开军械车厢，军火库已自动关闭", "Left Armory car — stash closed")), "");
    }

    var total = Z.cfg.waves.totalWaves, wave = ph === "intermission" ? zm.wave + 1 : zm.wave;
    var left = zm.queue.length + zm.alive;
    var parts = [];
    parts.push("<div class='zb-box wave'><b>" + wave + (zm.endless ? "" : "<small style='font-size:14px;color:#8fb3d9'>/" + total + "</small>") + "</b><em>" + T(L("波次", "WAVE")) + "</em></div>");
    if (ph === "combat") parts.push("<div class='zb-box" + (left > 30 ? " danger" : "") + "'><b>" + left + "</b><em>" + T(L("剩余僵尸", "ZOMBIES LEFT")) + "</em></div>");
    if (ph === "intermission") parts.push("<div class='zb-box'><b>" + fmtT(st.match.timeLeft) + "</b><em>" + T(L(zm.station ? "大站停车" : "进站休息", zm.station ? "BIG STATION" : "STATION BREAK")) + "</em></div>");
    else if (ph === "combat") parts.push("<div class='zb-box'><b>" + fmtT(st.match.timeLeft) + "</b><em>" + T(L("本波用时", "WAVE TIME")) + "</em></div>");
    parts.push("<div class='zb-box'><b>" + (ps ? ps.kills : 0) + "</b><em>" + T(L("击杀", "KILLS")) + "</em></div>");
    var html = parts.join("");
    if (html !== U.lastHud) { U.el.hud.innerHTML = html; U.lastHud = html; }

    // Single-pass enemy scan for Boss HP bar + Off-screen threat chevrons
    var boss = null, expWarn = false, bossWarn = false, thBits = [];
    var checkThreats = ph === "combat" && me.alive && !dn;
    if (ph === "combat" && st.enemies) {
      for (var ei = 0; ei < st.enemies.length; ei++) {
        var ez = st.enemies[ei];
        if (!ez || ez.st === "dead") continue;
        if (!boss && ez.type === "boss" && ez.hp > 0) boss = ez;
        if (checkThreats) {
          if (!expWarn && ez.type === "exploder" && ez.st === "fuse") {
            var ea = dirArrow(me, ez.pos);
            if (ea) { thBits.push("<span>" + ea + " " + T(L("自爆预警", "EXPLODER")) + "</span>"); expWarn = true; }
          } else if (!bossWarn && ez.type === "boss" && (ez.st === "wind" || ez.st === "charge")) {
            var ba = dirArrow(me, ez.pos);
            if (ba) { thBits.push("<span>" + ba + " " + T(L("Boss 冲锋", "BOSS CHARGE")) + "</span>"); bossWarn = true; }
          }
        }
      }
    }
    if (U.el.boss) {
      var bossHtml = "", charging = false;
      if (boss) {
        var bpct = Math.max(0, Math.min(100, Math.round(boss.hp / Math.max(1, boss.max) * 100)));
        charging = boss.st === "wind" || boss.st === "charge" || boss.st === "lunge" || (boss.ch > 0);
        bossHtml = "<div class='zb-boss-head'><b>" + T(L("巨型 Boss", "BOSS")) + "</b><span>" + Math.ceil(boss.hp) + " / " + boss.max + "</span>" +
          (charging ? "<em class='chg'>" + T(L("冲锋预警！", "CHARGING!")) + "</em>" : "") +
          "</div><div class='zb-boss-bar'><i style='width:" + bpct + "%'></i></div>";
      }
      if (bossHtml !== U.lastBoss) {
        U.el.boss.innerHTML = bossHtml;
        U.el.boss.classList.toggle("on", !!bossHtml);
        U.el.boss.classList.toggle("charging", charging);
        U.lastBoss = bossHtml;
      }
    }

    // Throttle secondary HUD badges (15 Hz) to minimize per-frame string churn during hordes
    if (st.tick % 4 === 0 || !U.lastMate) {
      if (U.el.qsw) {
        var stash = Z.shop && Z.shop.ensureStash ? Z.shop.ensureStash(st, me) : null;
        var activeSlot = (me.slot === "primary" || me.slot === "secondary") ? me.slot : (me.inv.primary ? "primary" : "secondary");
        var activeW = me.inv[activeSlot];
        var nextSw = stash && stash.weapons.length ? (stash.weapons.find(function (x) { return x.slot === activeSlot; }) || stash.weapons[0]) : null;
        var bankedAct = stash && activeW ? (stash.ammo[activeW] | 0) : 0;
        var qswHtml = "";
        if (inArmNow && me.alive && !dn && ph !== "matchEnd" && ph !== "victory" && (nextSw || bankedAct > 0)) {
          var N = Z.data.ITEM_NAMES, bits = [];
          if (nextSw) {
            bits.push("<span class='k'>Q</span><b>" + esc(T(N[nextSw.weapon] || L(nextSw.weapon, nextSw.weapon))) + "</b> " + nextSw.mag + "/" + nextSw.reserve + (stash.weapons.length > 1 ? " (+" + (stash.weapons.length - 1) + ")" : ""));
          }
          if (bankedAct > 0) bits.push("<span class='k'>H</span>+" + bankedAct);
          bits.push("<span class='k'>I</span>" + T(L("军火库", "Stash")));
          qswHtml = bits.join(" · ");
        }
        if (qswHtml !== U.lastQsw) {
          U.el.qsw.innerHTML = qswHtml;
          U.el.qsw.classList.toggle("on", !!qswHtml);
          U.lastQsw = qswHtml;
        }
      }

      if (U.el.zone) {
        var zoneHtml = (inArmNow && me.alive && !dn && ph !== "matchEnd" && ph !== "victory") ?
          T(sim._zr && sim._zr.train ? L("军械车厢 · 商店/军火库可用", "ARMORY CAR · SHOP & STASH") : L("军械区 · 商店/军火库可用", "ARMORY ZONE · SHOP & STASH")) : "";
        if (zoneHtml !== U.lastZone) {
          U.el.zone.textContent = zoneHtml;
          U.el.zone.classList.toggle("on", !!zoneHtml);
          U.lastZone = zoneHtml;
        }
      }

      if (U.el.mate) {
        var mate = null;
        for (var mi = 0; mi < st.players.length; mi++) if (st.players[mi].id !== me.id) { mate = st.players[mi]; break; }
        var mateHtml = "", mateDown = false;
        if (mate && ph !== "matchEnd" && ph !== "victory") {
          var mps = zm.pl[mate.id];
          mateDown = !!(mps && mps.down);
          var mw = mate.inv.primary || mate.inv.secondary || "knife";
          var mName = Z.data.ITEM_NAMES[mw] ? T(Z.data.ITEM_NAMES[mw]) : mw;
          var ord = zm.order && zm.order.type ? (zm.order.type === "hold" ? T(L("驻守", "HOLD")) : T(L("跟随", "FOLLOW"))) : T(L("自主", "AUTO"));
          mateHtml = "<b>" + T(L("队友", "ALLY")) + "</b> <span class='hp'>" + (mateDown ? T(L("倒地！", "DOWN!")) : (Math.ceil(mate.hp) + " HP")) + "</span>" +
            (mate.armor > 0 && !mateDown ? " · " + Math.round(mate.armor) + "A" : "") +
            " · " + esc(mName) + " <span class='ord'>" + esc(ord) + "</span>" +
            " <span class='k'>X</span><span class='k'>V</span>";
        }
        if (mateHtml !== U.lastMate) {
          U.el.mate.innerHTML = mateHtml;
          U.el.mate.classList.toggle("on", !!mateHtml);
          U.el.mate.classList.toggle("down", mateDown);
          U.lastMate = mateHtml;
        }
      }

      if (U.el.mods) {
        var modsHtml = "";
        if (ps && ps.perks && ps.perks.length && ph !== "matchEnd" && ph !== "victory") {
          modsHtml = ps.perks.map(function (pid) {
            var P = Z.perks && Z.perks.BY[pid];
            return "<span>" + esc(P ? T(P.name) : pid) + "</span>";
          }).join("");
        }
        if (modsHtml !== U.lastMods) {
          U.el.mods.innerHTML = modsHtml;
          U.el.mods.classList.toggle("on", !!modsHtml);
          U.lastMods = modsHtml;
        }
      }
    }

    if (U.el.threats) {
      if (checkThreats) {
        for (var pi2 = 0; pi2 < st.players.length; pi2++) {
          var pl2 = st.players[pi2];
          if (pl2.id !== me.id && zm.pl[pl2.id] && zm.pl[pl2.id].down) {
            var aa = dirArrow(me, pl2.pos) || "!";
            thBits.push("<span class='ally'>" + aa + " " + T(L("队友倒地", "ALLY DOWN")) + "</span>");
          }
        }
      }
      var thHtml = thBits.join("");
      if (thHtml !== U.lastThreats) {
        U.el.threats.innerHTML = thHtml;
        U.el.threats.classList.toggle("on", !!thHtml);
        U.lastThreats = thHtml;
      }
    }
    // hint line
    var hint = "";
    var b = c.input.bindings ? c.input.bindings() : {}, kb = c.input.codeLabel ? c.input.codeLabel(b.buy || "KeyB") : "B";
    if (!U.shopOpen && !U.stashOpen && !U.el.panel && !c.hud.paused && c.game && c.game.inMatch && ph !== "matchEnd" && ph !== "victory" && typeof document !== "undefined" && document.pointerLockElement == null && !document.documentElement.classList.contains("fm-touch")) {
      hint = "<b style='color:#ffd166'>" + T(L("点击画面恢复鼠标锁定", "Click screen to resume aim")) + "</b>";
    } else if (ph === "intermission") {
      hint = sim.canShop(me) ? T(L("按 {k} 打开商店 · 按 {i} 管理军火库", "Press {k} for shop · {i} for stash"), { k: "<span class='k'>" + kb + "</span>", i: "<span class='k'>I</span>" }) :
        T(L("商店在：{w}", "Shop: {w}"), { w: esc(Z.client.shopLabel() || "?") });
      if (zm.station && zm.station.picks[me.id] == null) hint += " · <b style='color:#ffd166'>" + T(L("大站：在商店里选一个改装", "Big station: pick a mod in the shop")) + "</b>";
      if (Z.train) hint += Z.train.hint ? Z.train.hint(c) : "";
    } else if (ph === "victory") hint = "";
    if (hint !== U.lastHint) { U.el.hint.innerHTML = hint; U.lastHint = hint; }
    // downed / revive
    U.el.down.classList.toggle("on", !!dn && ph !== "matchEnd");
    if (dn) {
      U.el.down.querySelector("b").textContent = T(L("倒地！", "DOWN!"));
      var msg = ps.charges > 0 ? T(L("自救针即将生效…", "Self-revive kicking in…")) : st.players.length > 1 ? T(L("等待队友靠近按 E 拉起", "Wait for your teammate (hold E)")) : "";
      U.el.down.querySelector("em").textContent = msg;
      U.el.down.querySelector(".zb-bar i").style.width = Math.min(100, dn.prog / Z.cfg.revive.time * 100) + "%";
    }
    // reviving someone
    var rv = null;
    for (var k in zm.pl) { var q = zm.pl[k]; if (q.down && q.down.by === me.id && q.down.prog > 0) rv = q.down; }
    U.el.rev.classList.toggle("on", !!rv);
    if (rv) { U.el.rev.querySelector("em").textContent = T(L("正在拉起队友…", "Reviving…")); U.el.rev.querySelector(".zb-bar i").style.width = Math.min(100, rv.prog / Z.cfg.revive.time * 100) + "%"; }
    // live shop / stash refresh & countdown update
    if (U.shopOpen && U.el.panel) {
      if (U.confirmId && Date.now() > U.confirmUntil) { U.confirmId = null; U.confirmUntil = 0; }
      if (shopSig() !== U.shopSig) renderShop(U.el.panel);
      else {
        var tm = U.el.panel.querySelector(".zb-tm");
        if (tm && ph === "intermission") {
          var tTxt = fmtT(st.match.timeLeft);
          if (tm.textContent !== tTxt) tm.textContent = tTxt;
          tm.classList.toggle("low", st.match.timeLeft <= 5);
        }
      }
    } else if (U.stashOpen && U.el.panel) {
      if (stashSig() !== U.stashSig) renderStash(U.el.panel);
      else {
        var tm2 = U.el.panel.querySelector(".zb-tm");
        if (tm2 && ph === "intermission") {
          var tTxt2 = fmtT(st.match.timeLeft);
          if (tm2.textContent !== tTxt2) tm2.textContent = tTxt2;
          tm2.classList.toggle("low", st.match.timeLeft <= 5);
        }
      }
    }
  }

  // ---- end screen --------------------------------------------------------------------
  function openEnd(info) {
    var c = U.ctx, st = c.sim.state, zm = st.zm, me = c.local() || st.players[0], ps = zm.pl[me.id];
    unlock();
    var p = panel("zb-end");
    var victory = st.match.phase === "victory";
    var title = victory ? L("通关！", "YOU MADE IT!") : zm.result === "win" ? L("通关！", "YOU MADE IT!") : L("全军覆没", "OVERRUN");
    var secs = (st.tick - 0) * c.sim.dt;
    var acc = me.stats && me.stats.shots ? Math.round(me.stats.hits / me.stats.shots * 100) : 0;
    var diffLbl = zm.difficulty === "casual" ? T(L("休闲", "Casual")) : zm.difficulty === "nightmare" ? T(L("噩梦", "Nightmare")) : T(L("标准", "Standard"));
    var html = "<h2>" + T(title) + "<small>" + T(L("第 {w} 波", "WAVE {w}"), { w: zm.wave }) + " · " + esc(diffLbl) + "</small></h2>";
    if (info && info.record) html += "<p style='color:#ffd166'>" + T(L("新纪录！", "New record!")) + "</p>";
    html += "<div class='zb-stats'><div><b>" + zm.wave + "</b><em>" + T(L("波数", "WAVES")) + "</em></div><div><b>" + ps.kills + "</b><em>" + T(L("击杀", "KILLS")) + "</em></div><div><b>" +
      (ps.kills ? Math.round(ps.hs / ps.kills * 100) : 0) + "%</b><em>" + T(L("爆头率", "HEADSHOTS")) + "</em></div><div><b>" + fmtT(secs) + "</b><em>" + T(L("用时", "TIME")) + "</em></div>" +
      "<div><b>" + acc + "%</b><em>" + T(L("命中率", "ACCURACY")) + "</em></div><div><b>" + (ps.dmg | 0) + "</b><em>" + T(L("总伤害", "DAMAGE")) + "</em></div>" +
      "<div><b>" + (ps.revives | 0) + "</b><em>" + T(L("救援", "REVIVES")) + "</em></div><div><b>" + (ps.downs | 0) + "</b><em>" + T(L("倒地", "DOWNS")) + "</em></div></div>";
    if (ps.perks.length) html += "<p>" + T(L("改装：", "Mods: ")) + ps.perks.map(function (id) { return esc(T(Z.perks.BY[id].name)); }).join("、") + "</p>";
    if (info && info.share) html += "<h3>" + T(L("成绩（可复制发给朋友）", "RESULT (copy and share)")) + "</h3><textarea class='zb-copy' readonly></textarea>";
    html += "<div class='zb-row' style='margin-top:16px'>";
    if (victory) html += "<button class='zb-btn zb-go zb-endless'>" + T(L("进入无尽模式", "Go endless")) + "</button><button class='zb-btn zb-finish'>" + T(L("结束并结算", "Finish")) + "</button>";
    else html += "<button class='zb-btn zb-go zb-again'>" + T(L("再来一局", "Play again")) + "</button><button class='zb-btn zb-menu'>" + T(L("返回主菜单", "Main menu")) + "</button>";
    html += "</div>";
    p.innerHTML = html;
    var ta = p.querySelector(".zb-copy");
    if (ta) { ta.value = info.share; ta.onclick = function () { ta.select(); try { navigator.clipboard.writeText(ta.value); } catch (e) { /* ignore */ } }; }
    var q = function (s) { return p.querySelector(s); };
    if (q(".zb-endless")) q(".zb-endless").onclick = function () { buy("!endless"); closePanel(); relock(); };
    if (q(".zb-finish")) q(".zb-finish").onclick = function () { buy("!finish"); closePanel(); };
    if (q(".zb-again")) q(".zb-again").onclick = function () { closePanel(); Z.client.restart(); };
    if (q(".zb-menu")) q(".zb-menu").onclick = function () { closePanel(); Z.client.quit(); };
  }

  Z.ui = { install: install, setHudVisible: setHudVisible, openLobby: openLobby, openShop: openShop, openStash: openStash, closeShop: closeShop, closePanel: closePanel, panel: panel,
    hud: hud, announce: announce, moneyPop: moneyPop, hitmarker: hitmarker, hitDir: hitDir, streak: streak, callout: callout, openEnd: openEnd, relock: relock, unlock: unlock, esc: esc, state: U, h: h, fmtT: fmtT };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
