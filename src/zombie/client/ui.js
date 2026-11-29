/*
 * src/zombie/client/ui.js - zombie-mode screens: lobby, daily challenge page,
 * in-game HUD (wave, zombies left, timers, warnings, revive), shop with the
 * mod picker, end screen. All text is bilingual (Z.lib.T + Z.lang).
 * Uses its own DOM root above the game HUD; the 1v1 HUD parts that do not
 * apply (score bar, round banners, quick-buy bar) are hidden by a body class.
 */
(function (Z) {
  "use strict";
  var L = Z.lib.L, T = Z.lib.T;
  var U = { ctx: null, root: null, el: {}, shopOpen: false, lobbyOpen: false, msgs: [], lastHud: "", end: null };

  var CSS = [
    "#zb-root{position:fixed;inset:0;pointer-events:none;z-index:60;font-family:'fo-bc','fo-sc',system-ui,sans-serif;color:#e8f1ff}",
    "#zb-root .zp{pointer-events:auto}",
    ".zb-on .fo-hud .h-top,.zb-on .fo-hud .h-pips,.zb-on .fo-hud .h-round,.zb-on .fo-hud .h-intro,.zb-on .fl-qb,.zb-on .fl-sum,.zb-on .fo-hud .h-exp,.zb-on .fo-hud .h-note,.zb-on .fo-buy{display:none!important}",
    ".zb-hud{position:absolute;left:50%;top:14px;transform:translateX(-50%);display:flex;gap:10px;align-items:stretch}",
    ".zb-box{background:#0b1424d9;border:2px solid #000;box-shadow:3px 3px 0 #000;padding:6px 14px;text-align:center;min-width:88px}",
    ".zb-box b{display:block;font-size:26px;line-height:1.05;font-weight:800;color:#fff}",
    ".zb-box em{display:block;font-style:normal;font-size:11px;letter-spacing:.14em;color:#8fb3d9}",
    ".zb-box.wave b{color:#9be26a}.zb-box.danger b{color:#ff3b2f}",
    ".zb-hint{position:absolute;left:50%;top:92px;transform:translateX(-50%);font-size:15px;color:#cfe3ff;text-shadow:0 2px 0 #000;white-space:nowrap}",
    ".zb-hint .k{display:inline-block;border:2px solid #000;background:#e8f1ff;color:#0b1424;padding:0 6px;margin:0 3px;font-weight:800}",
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
    ".zb-panel{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#0c1728f2;border:3px solid #000;box-shadow:8px 8px 0 #000;padding:22px 26px;min-width:560px;max-width:92vw;max-height:88vh;overflow:auto}",
    ".zb-panel h2{margin:0 0 2px;font-size:34px;font-weight:900;color:#9be26a!important;-webkit-text-fill-color:#9be26a!important;background:none!important;-webkit-text-stroke:0!important;paint-order:normal!important;text-shadow:3px 3px 0 #000}",
    ".zb-panel h2 small{font-size:14px;color:#8fb3d9;-webkit-text-fill-color:#8fb3d9!important;letter-spacing:.2em;margin-left:10px;-webkit-text-stroke:0;text-shadow:none}",
    ".zb-panel h3{margin:16px 0 8px;font-size:14px;letter-spacing:.14em;color:#8fb3d9;font-weight:700}",
    ".zb-panel p{margin:4px 0;color:#bcd3ec;font-size:14px;line-height:1.5}",
    ".zb-row{display:flex;gap:10px;flex-wrap:wrap}",
    ".zb-btn{pointer-events:auto;flex:0 0 auto;height:auto;width:auto;min-height:0;cursor:pointer;border:2px solid #000;background:#1d2d45;color:#e8f1ff;font:inherit;font-size:16px;font-weight:700;padding:9px 16px;box-shadow:3px 3px 0 #000;text-align:left}",
    ".zb-btn:hover{background:#29405f}.zb-btn.sel{background:#9be26a;color:#0b1424}.zb-btn.zb-go{background:#9be26a;color:#0b1424;font-size:20px;padding:12px 24px}",
    ".zb-btn.zb-go:hover{filter:brightness(1.1)}.zb-btn[disabled]{opacity:.45;cursor:default}",
    ".zb-btn small{display:block;font-size:11px;font-weight:600;opacity:.75;letter-spacing:.06em}",
    ".zb-shop{min-width:min(820px,92vw);pointer-events:auto}.zb-shop .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}",
    ".zb-it{pointer-events:auto;cursor:pointer;border:2px solid #000;background:#16243a;padding:8px 10px;box-shadow:2px 2px 0 #000;position:relative}",
    ".zb-it:hover{background:#223654}.zb-it b{display:block;font-size:15px}.zb-it span{font-size:13px;color:#9be26a;font-weight:800}",
    ".zb-it .k{position:absolute;right:6px;top:5px;font-size:11px;color:#8fb3d9}.zb-it.no{opacity:.45}.zb-it.own{outline:2px solid #9be26a}",
    ".zb-it small{display:block;font-size:11px;color:#8fb3d9;margin-top:2px}",
    ".zb-perks{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}",
    ".zb-perk{pointer-events:auto;cursor:pointer;border:2px solid #000;background:#2a2140;padding:12px;box-shadow:3px 3px 0 #000}",
    ".zb-perk:hover{background:#3a2d5a}.zb-perk b{display:block;font-size:18px;color:#ffd166}.zb-perk p{font-size:13px}.zb-perk.sel{background:#ffd166;color:#0b1424}.zb-perk.sel b,.zb-perk.sel p{color:#0b1424}",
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
    U.el.hint = h("div", "zb-hint"); U.root.appendChild(U.el.hint);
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
    ["hud", "hint", "ann", "money", "hm", "down", "rev", "streak", "call"].forEach(function (k) { U.el[k].style.display = on ? "" : "none"; });
    document.body.classList.toggle("zb-on", !!on);
  }

  // ---- panels ----------------------------------------------------------------
  function closePanel() {
    if (U.el.panel) { U.el.panel.remove(); U.el.panel = null; }
    // hud.buyOpen tells the base menu not to show the pause page when the pointer lock is released
    if (U.shopOpen && U.ctx && U.ctx.hud) { U.ctx.hud.buyOpen = false; U.ctx.input.state.blockGameKeys = false; }
    U.shopOpen = false; U.lobbyOpen = false;
  }
  function panel(cls) {
    closePanel();
    var p = h("div", "zb-panel zp " + (cls || ""));
    U.root.appendChild(p); U.el.panel = p;
    return p;
  }
  function relock() {
    var c = U.ctx;
    if (!c.game.inMatch) return;
    c.hud.paused = false; c.input.state.enabled = true;
    try { c.input.requestLock(); } catch (e) { /* needs a user gesture */ }
  }
  function unlock() { try { U.ctx.input.exitLock(); } catch (e) { /* ignore */ } }

  // ---- lobby -------------------------------------------------------------------
  var lobbySel = { mode: "solo", map: "train" };
  function openLobby() {
    var c = U.ctx;
    var p = panel("zb-lobby");
    U.lobbyOpen = true;
    var best = Z.client.records();
    var maps = Z.client.maps();
    if (!maps.some(function (m) { return m.id === lobbySel.map; })) lobbySel.map = maps[0].id;
    p.innerHTML = "<h2>" + T(L("僵尸模式", "ZOMBIES")) + "<small>ZOMBIES</small></h2>" +
      "<p>" + T(L("守住 15 波尸潮。商店只在休息时开门，子弹要花钱买；大站可以选改装。", "Hold out for 15 waves. The shop opens between waves, ammo costs money, big stations offer mods.")) + "</p>" +
      "<h3>" + T(L("模式", "MODE")) + "</h3><div class='zb-row zb-modes'></div>" +
      "<h3>" + T(L("地图", "MAP")) + "</h3><div class='zb-row zb-maps'></div>" +
      "<h3>" + T(L("最高纪录", "BEST")) + "</h3><p class='zb-best'></p>" +
      "<div class='zb-row' style='margin-top:18px'><button class='zb-btn zb-go'>" + T(L("开始", "Start")) + "</button>" + (Z.daily ? "<button class='zb-btn zb-dailyb'>" + T(L("每日挑战", "Daily challenge")) + "<small>" + T(L("全员同一张图同一个种子", "same seed for everyone today")) + "</small></button>" : "") + "<button class='zb-btn zb-back'>" + T(L("返回", "Back")) + "</button></div>";
    var modes = [
      { id: "solo", n: L("单人", "Solo"), d: L("可以买自救针", "self-revive available") },
      { id: "bot", n: L("单人 + 人机队友", "Solo + AI teammate"), d: L("队友弹药免费", "teammate has free ammo") },
      { id: "duo", n: L("双人联机（实验性）", "Online duo (experimental)"), d: L("需要房间联机", "needs a room link") }
    ];
    var mw = p.querySelector(".zb-modes");
    modes.forEach(function (m) {
      var b = h("button", "zb-btn" + (lobbySel.mode === m.id ? " sel" : ""), esc(T(m.n)) + "<small>" + esc(T(m.d)) + "</small>");
      if (m.id === "duo" && !Z.net) b.disabled = true;
      b.onclick = function () { lobbySel.mode = m.id; openLobby(); };
      mw.appendChild(b);
    });
    var mp = p.querySelector(".zb-maps");
    maps.forEach(function (m) {
      var b = h("button", "zb-btn" + (lobbySel.map === m.id ? " sel" : ""), esc(T(m.name)) + "<small>" + esc(T(m.desc)) + "</small>");
      b.onclick = function () { lobbySel.map = m.id; openLobby(); };
      mp.appendChild(b);
    });
    p.querySelector(".zb-best").textContent = best.best ? T(L("第 {w} 波（{m}）", "Wave {w} ({m})"), { w: best.best.wave, m: best.best.map }) : T(L("还没有记录", "No record yet"));
    p.querySelector(".zb-go").onclick = function () {
      if (lobbySel.mode === "duo") { closePanel(); Z.net.openLobby(lobbySel.map); return; }
      closePanel(); Z.client.start({ mapId: lobbySel.map, bot: lobbySel.mode === "bot" });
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
  function shopRows(sim, me) {
    var items = sim.data.economy.items, c = Z.cfg, rows = { gun: [], ammo: [], utility: [], gear: [] };
    var k = 0;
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
  function openShop() {
    var c = U.ctx, sim = c.sim, me = c.local();
    if (!sim || !me) return;
    var p = panel("zb-shop"); // panel() closes any previous panel first
    U.shopOpen = true;
    c.hud.buyOpen = true; c.input.state.blockGameKeys = true;
    unlock();
    renderShop(p);
  }
  function renderShop(p) {
    var c = U.ctx, sim = c.sim, me = c.local(), st = sim.state, zm = st.zm;
    if (!me) return;
    var can = sim.canShop(me);
    var html = "<h2>" + T(L("商店", "SHOP")) + "<small>$" + me.money + "</small></h2>";
    if (!can) html += "<p style='color:#ff8a7a'>" + T(st.match.phase !== "intermission" ? REASON.phase : REASON.zone) + (Z.client.shopLabel() ? " · " + esc(Z.client.shopLabel()) : "") + "</p>";
    // mods
    var s = zm.station;
    if (s && st.match.phase === "intermission") {
      var mine = s.picks[me.id];
      html += "<h3>" + T(L("大站改装 · 三选一（整局有效）", "STATION MOD · PICK ONE (whole run)")) + "</h3><div class='zb-perks'>";
      s.options.forEach(function (id, i) {
        var P = Z.perks.BY[id];
        html += "<div class='zb-perk" + (mine === id ? " sel" : "") + "' data-perk='" + i + "'><b>" + esc(T(P.name)) + "</b><p>" + esc(T(P.desc)) + "</p></div>";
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
        var chk = Z.shop.check(sim, me, it.id), own = (it.kind === "primary" || it.kind === "secondary") && me.inv[it.kind] === it.id;
        key++;
        U.shopKeys.push(it.id);
        var sub = "";
        if (it.kind === "ammo") { var am = me.ammo[it.weapon]; sub = T(L("备弹 {r}/{m}", "reserve {r}/{m}"), { r: am ? am.reserve : 0, m: Z.cfg.weapons[it.weapon].reserveMax }); }
        else if (own) sub = T(L("已持有 · 再买会放在地上", "owned · extra goes to the ground"));
        else if (it.kind === "utility") sub = T(L("持有 {n}", "have {n}"), { n: me.inv.utility.filter(function (u) { return u === it.id; }).length });
        else if (it.kind === "revive") sub = T(L("剩余 {n} 支", "{n} charges"), { n: zm.pl[me.id].charges });
        var price = chk && chk.price != null ? chk.price : it.price;
        if (it.kind === "armor") {
          // tiered body armour: less damage from zombies and less muzzle climb when hit
          var worn = Z.coop && Z.coop.armorTier ? Z.coop.armorTier(st, me) : 0, tc = Z.cfg.armor && Z.cfg.armor.tiers[it.tier];
          own = worn === it.tier;
          if (own) sub = T(L("穿着 · 耐久 {h}/100 · 再买是修理", "worn · {h}/100 · buy again to repair"), { h: Math.round(me.armor || 0) });
          else if (tc) sub = T(L("伤害 -{r}% · 被打时枪口上跳 {p}°", "damage -{r}% · {p}° muzzle climb when hit"), { r: Math.round(tc.reduce * 100), p: tc.punch });
        }
        html += "<div class='zb-it" + (chk.ok ? "" : " no") + (own ? " own" : "") + "' data-buy='" + esc(it.id) + "'>" + (key <= 9 ? "<span class='k'>" + key + "</span>" : "") +
          "<b>" + esc(itemLabel(it)) + "</b><span>$" + price + "</span>" + (sub ? "<small>" + esc(sub) + "</small>" : "") + "</div>";
      });
      html += "</div>";
    });
    html += "<div class='zb-row' style='margin-top:14px'>";
    if (st.match.phase === "intermission") html += "<button class='zb-btn zb-ready'>" + T(L("准备好了 · 提前发车", "Ready · start early")) + "</button>";
    html += "<button class='zb-btn zb-close'>" + T(L("关闭（B / Esc）", "Close (B / Esc)")) + "</button></div>";
    p.innerHTML = html;
    p.querySelectorAll("[data-buy]").forEach(function (e) { e.onclick = function () { buy(e.getAttribute("data-buy")); }; });
    p.querySelectorAll("[data-perk]").forEach(function (e) { e.onclick = function () { buy("!perk" + e.getAttribute("data-perk")); }; });
    var r = p.querySelector(".zb-ready"); if (r) r.onclick = function () { buy("!ready"); closeShop(); };
    p.querySelector(".zb-close").onclick = closeShop;
    U.shopSig = shopSig();
  }
  function shopSig() {
    var c = U.ctx, me = c.local(), st = c.sim.state;
    return [me.money, me.inv.primary, me.inv.secondary, me.inv.utility.join(), JSON.stringify(me.ammo), st.match.phase, st.zm.station ? JSON.stringify(st.zm.station.picks) : "", c.sim.canShop(me), st.zm.pl[me.id].charges].join("|");
  }
  function buy(id) { U.ctx.input.queueBuy(id); }
  function closeShop() { closePanel(); relock(); }

  function onKey(e) {
    var c = U.ctx;
    if (!c || !Z.client.active()) return;
    var b = c.input.bindings ? c.input.bindings() : {};
    if (U.el.panel && U.el.panel.classList.contains("zb-end")) return;
    if (e.code === (b.buy || "KeyB")) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat) return;
      if (U.shopOpen) closeShop(); else if (!U.el.panel) openShop();
      return;
    }
    if (U.shopOpen) {
      if (e.code === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); closeShop(); return; }
      var m = /^Digit([1-9])$/.exec(e.code);
      if (m && U.shopKeys && U.shopKeys[+m[1] - 1]) { e.preventDefault(); e.stopImmediatePropagation(); buy(U.shopKeys[+m[1] - 1]); }
      if (/^F([5-7])$/.test(e.code)) { e.preventDefault(); e.stopImmediatePropagation(); buy("!perk" + (+e.code.slice(1) - 5)); }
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

  function hud() {
    var c = U.ctx, sim = c.sim, st = sim.state, zm = st.zm, me = c.local() || st.players[0], ph = st.match.phase;
    var total = Z.cfg.waves.totalWaves, wave = ph === "intermission" ? zm.wave + 1 : zm.wave;
    var left = zm.queue.length + zm.alive;
    var parts = [];
    parts.push("<div class='zb-box wave'><b>" + wave + (zm.endless ? "" : "<small style='font-size:14px;color:#8fb3d9'>/" + total + "</small>") + "</b><em>" + T(L("波次", "WAVE")) + "</em></div>");
    if (ph === "combat") parts.push("<div class='zb-box" + (left > 30 ? " danger" : "") + "'><b>" + left + "</b><em>" + T(L("剩余僵尸", "ZOMBIES LEFT")) + "</em></div>");
    if (ph === "intermission") parts.push("<div class='zb-box'><b>" + fmtT(st.match.timeLeft) + "</b><em>" + T(L(zm.station ? "大站停车" : "进站休息", zm.station ? "BIG STATION" : "STATION BREAK")) + "</em></div>");
    else if (ph === "combat") parts.push("<div class='zb-box'><b>" + fmtT(st.match.timeLeft) + "</b><em>" + T(L("本波用时", "WAVE TIME")) + "</em></div>");
    parts.push("<div class='zb-box'><b>" + (zm.pl[me.id] ? zm.pl[me.id].kills : 0) + "</b><em>" + T(L("击杀", "KILLS")) + "</em></div>");
    var html = parts.join("");
    if (html !== U.lastHud) { U.el.hud.innerHTML = html; U.lastHud = html; }
    // hint line
    var hint = "";
    var b = c.input.bindings ? c.input.bindings() : {}, kb = c.input.codeLabel ? c.input.codeLabel(b.buy || "KeyB") : "B";
    if (ph === "intermission") {
      hint = sim.canShop(me) ? T(L("按 {k} 打开商店", "Press {k} for the shop"), { k: "<span class='k'>" + kb + "</span>" }) :
        T(L("商店在：{w}", "Shop: {w}"), { w: esc(Z.client.shopLabel() || "?") });
      if (zm.station && zm.station.picks[me.id] == null) hint += " · <b style='color:#ffd166'>" + T(L("大站：在商店里选一个改装", "Big station: pick a mod in the shop")) + "</b>";
      if (Z.train) hint += Z.train.hint ? Z.train.hint(c) : "";
    } else if (ph === "victory") hint = "";
    if (hint !== U.lastHint) { U.el.hint.innerHTML = hint; U.lastHint = hint; }
    // downed / revive
    var ps = zm.pl[me.id], dn = ps && ps.down;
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
    // live shop refresh
    if (U.shopOpen && U.el.panel && shopSig() !== U.shopSig) renderShop(U.el.panel);
  }

  // ---- end screen --------------------------------------------------------------------
  function openEnd(info) {
    var c = U.ctx, st = c.sim.state, zm = st.zm, me = c.local() || st.players[0], ps = zm.pl[me.id];
    unlock();
    var p = panel("zb-end");
    var victory = st.match.phase === "victory";
    var title = victory ? L("通关！", "YOU MADE IT!") : zm.result === "win" ? L("通关！", "YOU MADE IT!") : L("全军覆没", "OVERRUN");
    var secs = (st.tick - 0) * c.sim.dt;
    var html = "<h2>" + T(title) + "<small>" + T(L("第 {w} 波", "WAVE {w}"), { w: zm.wave }) + "</small></h2>";
    if (info && info.record) html += "<p style='color:#ffd166'>" + T(L("新纪录！", "New record!")) + "</p>";
    html += "<div class='zb-stats'><div><b>" + zm.wave + "</b><em>" + T(L("波数", "WAVES")) + "</em></div><div><b>" + ps.kills + "</b><em>" + T(L("击杀", "KILLS")) + "</em></div><div><b>" +
      (ps.kills ? Math.round(ps.hs / ps.kills * 100) : 0) + "%</b><em>" + T(L("爆头率", "HEADSHOTS")) + "</em></div><div><b>" + fmtT(secs) + "</b><em>" + T(L("用时", "TIME")) + "</em></div></div>";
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

  Z.ui = { install: install, setHudVisible: setHudVisible, openLobby: openLobby, openShop: openShop, closeShop: closeShop, closePanel: closePanel, panel: panel,
    hud: hud, announce: announce, moneyPop: moneyPop, hitmarker: hitmarker, streak: streak, callout: callout, openEnd: openEnd, relock: relock, unlock: unlock, esc: esc, state: U, h: h, fmtT: fmtT };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
