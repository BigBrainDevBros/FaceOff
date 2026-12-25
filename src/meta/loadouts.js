/*
 * src/meta/loadouts.js - Smart Tactical Loadout Presets (F1-F3), One-Key Rebuy (F4),
 * Eco-Aware Auto-Buy, and Live Buy-Phase Quick Bar + Economy Advisor.
 * Uses ctx.input.queueBuy() and ctx.sim.canShop()/canBuy() so all purchases pass
 * through the authoritative simulation pipeline (100% deterministic & net-safe).
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;

  var CSS = [
    ".fm-qbuy{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:8700;display:flex;align-items:center;gap:6px;background:rgba(9,16,28,.9);border:2px solid #000;border-top:2px solid #2FE0CF;padding:6px 10px;color:#F2EBDC;font:700 12px/1 system-ui,sans-serif;box-shadow:4px 4px 0 rgba(0,0,0,.45)}",
    ".fm-qbuy-eco{padding:4px 8px;border:1.5px solid #000;font:900 11px/1 system-ui,sans-serif;letter-spacing:.1em;margin-right:4px}",
    ".fm-qbuy-eco.full{background:#183C3A;color:#2FE0CF}.fm-qbuy-eco.force{background:#3E2F14;color:#F2BD4B}.fm-qbuy-eco.eco{background:#3A1B1D;color:#F28B82}",
    ".fm-qbuy button{padding:5px 9px;border:1.5px solid #000;background:#14243D;color:#F2EBDC;font:800 11px/1 system-ui,sans-serif;cursor:pointer;display:flex;align-items:center;gap:5px}",
    ".fm-qbuy button:hover{background:#1E3659;border-color:#2FE0CF}",
    ".fm-qbuy button b{color:#2FE0CF;font-size:10px;padding:1px 4px;background:#08111E}",
    ".fm-qbuy button em{font-style:normal;color:#F2BD4B;font-variant-numeric:tabular-nums}",
    ".fm-qbuy button.short{opacity:.6}",
    ".fm-ld-tabs{display:flex;gap:6px;margin:8px 0 12px}",
    ".fm-ld-tab{flex:1;padding:7px 8px;border:2px solid #000;background:#122036;color:#BFD3EA;font:800 12px/1 system-ui,sans-serif;cursor:pointer;text-align:center}",
    ".fm-ld-tab.on{background:#2FE0CF;color:#08121E}",
    ".fm-ld-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:8px 0 12px}",
    ".fm-ld-f{background:#122036;border:2px solid #000;padding:8px 10px}",
    ".fm-ld-f label{display:block;font:800 10px/1 system-ui,sans-serif;letter-spacing:.14em;color:#2FE0CF;margin-bottom:5px;text-transform:uppercase}",
    ".fm-ld-f select{width:100%;padding:6px 8px;background:#091322;color:#F2EBDC;border:1.5px solid rgba(255,255,255,.2);font:700 13px/1.2 system-ui,sans-serif}",
    ".fm-ld-utils{display:flex;gap:8px;flex-wrap:wrap;margin-top:4px}",
    ".fm-ld-chk{display:flex;align-items:center;gap:5px;font:700 12px/1 system-ui,sans-serif;color:#F2EBDC;cursor:pointer}",
    ".fm-ld-opt{display:flex;justify-content:space-between;align-items:center;gap:10px;background:#0E1A2E;border:1.5px solid rgba(255,255,255,.14);padding:8px 10px;margin-top:8px;font:700 12px/1.3 system-ui,sans-serif}"
  ].join("");

  var PRICES = {
    ak47: 2700, m4a4: 3100, awp: 4750, mac10: 1050,
    usp: 200, tec9: 500, deagle: 700,
    armor_light: 650, armor_heavy: 1000,
    sight: 200, x2: 500,
    he: 300, flash: 200, smoke: 300
  };

  var FALLBACK_CHAIN = ["ak47", "mac10", "deagle", "tec9"];

  function defaults() {
    return {
      autoBuy: 0, // 0=off, 1..3=preset, 4=rebuy
      ecoFallback: true,
      lastRound: null,
      presets: [
        { name: "Full Rifle", primary: "ak47", secondary: "", armor: "armor_heavy", attach: "sight", util: ["flash", "he", "smoke"] },
        { name: "AWP Sniper", primary: "awp", secondary: "deagle", armor: "armor_heavy", attach: "", util: ["flash", "smoke"] },
        { name: "Force Eco", primary: "mac10", secondary: "", armor: "armor_light", attach: "", util: ["flash"] }
      ]
    };
  }

  function ensure() {
    var d = M.data.loadouts;
    if (!d || typeof d !== "object" || !Array.isArray(d.presets) || d.presets.length !== 3) {
      d = M.data.loadouts = defaults();
      M.save();
    }
    if (typeof d.ecoFallback !== "boolean") d.ecoFallback = true;
    return d;
  }

  function itemPrice(id, sim) {
    if (!id) return 0;
    try {
      var items = sim && sim.data && sim.data.economy && sim.data.economy.items;
      if (items) {
        for (var i = 0; i < items.length; i++) if (items[i].id === id) return items[i].price | 0;
      }
    } catch (e) {}
    return PRICES[id] | 0;
  }

  function presetCost(p, sim) {
    if (!p) return 0;
    var sum = itemPrice(p.primary, sim) + itemPrice(p.secondary, sim) + itemPrice(p.armor, sim) + itemPrice(p.attach, sim);
    var u = Array.isArray(p.util) ? p.util : [];
    for (var i = 0; i < u.length; i++) sum += itemPrice(u[i], sim);
    return sum;
  }

  function adviseEconomy(ctx) {
    try {
      var sim = ctx && ctx.sim;
      if (!sim || !sim.state) return null;
      var me = sim.state.players[ctx.localId >= 0 ? ctx.localId : 0];
      if (!me) return null;
      var money = me.money | 0;
      var teamSum = 0, teamN = 0;
      for (var i = 0; i < sim.state.players.length; i++) {
        var pl = sim.state.players[i];
        if (pl && pl.team === me.team) { teamSum += pl.money | 0; teamN++; }
      }
      var avg = teamN ? Math.round(teamSum / teamN) : money;
      if (money >= 3700) return { tier: "full", zh: "全起回合", en: "FULL BUY", money: money, avg: avg };
      if (money >= 2000) return { tier: "force", zh: "强起 / 半起", en: "FORCE BUY", money: money, avg: avg };
      return { tier: "eco", zh: "经济存钱", en: "SAVE / ECO", money: money, avg: avg };
    } catch (e) {
      return null;
    }
  }

  function planBuy(preset, me, sim, allowFallback) {
    if (!preset || !me || !sim) return [];
    var budget = me.money | 0;
    var plan = [];
    var ownedPrimary = me.inv && me.inv.primary;
    var ownedSecondary = me.inv && me.inv.secondary;
    var ownedUtil = (me.inv && me.inv.utility) ? me.inv.utility.slice() : [];

    function tryAdd(id, costOverride) {
      if (!id) return false;
      var c = costOverride != null ? costOverride : itemPrice(id, sim);
      if (c > budget) return false;
      if (sim.canBuy) {
        var check = sim.canBuy(me, id);
        if (check && check.ok === false && check.reason !== "noWeapon") return false;
      }
      plan.push(id);
      budget -= c;
      return true;
    }

    // 1. Primary (with optional smart eco fallback if unaffordable)
    var boughtPrim = false;
    if (preset.primary && ownedPrimary !== preset.primary) {
      boughtPrim = tryAdd(preset.primary);
      if (!boughtPrim && allowFallback && !ownedPrimary) {
        for (var f = 0; f < FALLBACK_CHAIN.length; f++) {
          var fb = FALLBACK_CHAIN[f];
          if (fb === preset.primary) continue;
          if ((fb === "deagle" || fb === "tec9") && ownedSecondary === fb) continue;
          if (tryAdd(fb)) { boughtPrim = true; break; }
        }
      }
    }

    // 2. Armor (smart helmet-only upgrade when player already has full light armor)
    if (preset.armor) {
      var hasHeavy = me.armorType === "heavy" && (me.armor | 0) >= 100;
      var hasLight = me.armorType === "light" && (me.armor | 0) >= 100;
      if (preset.armor === "armor_heavy" && !hasHeavy) {
        var costA = hasLight ? 350 : itemPrice("armor_heavy", sim);
        if (!tryAdd("armor_heavy", costA) && allowFallback && !hasLight) {
          tryAdd("armor_light");
        }
      } else if (preset.armor === "armor_light" && !hasHeavy && !hasLight) {
        tryAdd("armor_light");
      }
    }

    // 3. Secondary
    if (preset.secondary && ownedSecondary !== preset.secondary) {
      tryAdd(preset.secondary);
    }

    // 4. Attachment (only if player owns or just queued a primary/secondary)
    if (preset.attach && (ownedPrimary || boughtPrim || ownedSecondary)) {
      var curAtt = me.attach && (me.attach.primary || me.attach.secondary);
      if (curAtt !== preset.attach) tryAdd(preset.attach);
    }

    // 5. Utility (up to max 3 total, 1 per kind)
    var utils = Array.isArray(preset.util) ? preset.util : [];
    for (var u = 0; u < utils.length; u++) {
      var uk = utils[u];
      if (!uk || ownedUtil.length >= 3 || ownedUtil.indexOf(uk) >= 0) continue;
      if (tryAdd(uk)) ownedUtil.push(uk);
    }

    return plan;
  }

  function executePreset(slotIdx, ctx) {
    ctx = ctx || M.ctx;
    if (!ctx || !ctx.sim || !ctx.input || !ctx.input.queueBuy) return { ok: false, reason: "noctx", bought: [] };
    if (ctx.gameMode === "zombie" || ctx.spectate) return { ok: false, reason: "mode", bought: [] };
    var me = ctx.sim.state && ctx.sim.state.players[ctx.localId >= 0 ? ctx.localId : 0];
    if (!me || (ctx.sim.canShop && !ctx.sim.canShop(me))) return { ok: false, reason: "closed", bought: [] };
    var st = ensure();
    var preset = slotIdx === 3 ? st.lastRound : st.presets[slotIdx];
    if (!preset) return { ok: false, reason: "empty", bought: [] };
    var items = planBuy(preset, me, ctx.sim, !!st.ecoFallback);
    for (var i = 0; i < items.length; i++) ctx.input.queueBuy(items[i]);
    if (items.length > 0) {
      M.sfx("select");
      M.toast(M.fmt(T("快捷购买：{name}（{n} 件）", "Quick Buy: {name} ({n} items)"), {
        name: slotIdx === 3 ? T("上回合配置", "Last Round") : preset.name,
        n: items.length
      }), 1800);
    } else {
      M.toast(T("无可购项或资金不足", "Nothing to buy or insufficient funds"), 1600);
    }
    return { ok: items.length > 0, bought: items };
  }

  var qbarEl = null, autoTimer = 0;
  function clearAuto() { if (autoTimer) { clearTimeout(autoTimer); autoTimer = 0; } }
  function clearBar() {
    clearAuto();
    if (qbarEl) { qbarEl.remove(); qbarEl = null; }
  }

  function renderBar(ctx) {
    if (typeof document === "undefined" || !document.body) return;
    if (!ctx || !ctx.sim || ctx.gameMode === "zombie" || ctx.spectate || (ctx.hud && ctx.hud.paused)) {
      clearBar();
      return;
    }
    var me = ctx.sim.state && ctx.sim.state.players[ctx.localId >= 0 ? ctx.localId : 0];
    if (!me || !ctx.sim.canShop || !ctx.sim.canShop(me)) {
      clearBar();
      return;
    }
    var st = ensure(), eco = adviseEconomy(ctx);
    var html = eco ? "<span class='fm-qbuy-eco " + eco.tier + "'>" + M.esc(T(eco.zh, eco.en)) + " · $" + eco.money + "</span>" : "";
    for (var i = 0; i < 3; i++) {
      var p = st.presets[i], cost = presetCost(p, ctx.sim);
      html += "<button data-slot='" + i + "'" + (me.money < cost ? " class='short'" : "") + "><b>F" + (i + 1) + "</b>" + M.esc(p.name) + " <em>$" + cost + "</em></button>";
    }
    if (st.lastRound) {
      var rc = presetCost(st.lastRound, ctx.sim);
      html += "<button data-slot='3'" + (me.money < rc ? " class='short'" : "") + "><b>F4</b>" + T("重购", "Rebuy") + " <em>$" + rc + "</em></button>";
    }
    var refOffer = null;
    try { refOffer = typeof ctx.sim.refundable === "function" ? ctx.sim.refundable(me) : null; } catch (e) { refOffer = null; }
    if (refOffer && refOffer.ok) {
      html += "<button data-refund='1' style='border-color:#F2BD4B'><b>R</b>" + T("退枪", "Refund") + " <em>+$" + refOffer.refund + "</em></button>";
    }
    if (!qbarEl) {
      qbarEl = M.el("div", "fm-qbuy clickable", html);
      qbarEl.addEventListener("click", function (ev) {
        var b = ev.target.closest("button");
        if (!b) return;
        if (b.dataset.refund === "1" && M.ctx && M.ctx.input && M.ctx.input.queueBuy) {
          M.ctx.input.queueBuy("!refund");
          M.sfx("select");
        } else if (b.dataset.slot != null) executePreset(+b.dataset.slot, M.ctx);
      });
      document.body.appendChild(qbarEl);
    } else if (qbarEl._sig !== html) {
      qbarEl.innerHTML = html;
    }
    qbarEl._sig = html;
  }

  function open() {
    var st = ensure(), cur = 0;
    var dlg = M.modal("");
    function optHtml(list, val) {
      return list.map(function (x) {
        return "<option value='" + x[0] + "'" + (x[0] === val ? " selected" : "") + ">" + M.esc(x[1]) + "</option>";
      }).join("");
    }
    function draw() {
      var p = st.presets[cur], cost = presetCost(p, M.ctx && M.ctx.sim);
      var tabs = st.presets.map(function (pr, i) {
        return "<button class='fm-ld-tab" + (i === cur ? " on" : "") + "' data-tab='" + i + "'>F" + (i + 1) + " · " + M.esc(pr.name) + "</button>";
      }).join("");
      var prims = [["", T("无主武器", "None")], ["ak47", "AK-47 ($2700)"], ["m4a4", "M4A4 ($3100)"], ["awp", "AWP ($4750)"], ["mac10", "MAC-10 ($1050)"]];
      var secs = [["", T("默认手枪", "Default")], ["deagle", "Deagle ($700)"], ["tec9", "Tec-9 ($500)"], ["usp", "USP-S ($200)"]];
      var arms = [["", T("无护甲", "None")], ["armor_light", T("防弹衣 ($650)", "Light Armor ($650)")], ["armor_heavy", T("甲+头盔 ($1000)", "Armor + Helmet ($1000)")]];
      var atts = [["", T("无配件", "None")], ["sight", T("全息/红点 ($200)", "Holo / Red Dot ($200)")], ["x2", T("2倍镜 ($500)", "2x Scope ($500)")]];
      var uSet = p.util || [];
      var uHtml = [["flash", T("闪光弹 $200", "Flash $200")], ["he", T("高爆雷 $300", "HE $300")], ["smoke", T("烟雾弹 $300", "Smoke $300")]].map(function (u) {
        return "<label class='fm-ld-chk'><input type='checkbox' data-u='" + u[0] + "'" + (uSet.indexOf(u[0]) >= 0 ? " checked" : "") + "> " + u[1] + "</label>";
      }).join("");

      dlg.box.innerHTML =
        "<h2>" + T("战术配装与一键购买", "Tactical Loadouts") + "<small>F1–F4</small></h2>" +
        "<p>" + T("自定义 3 套配装预设：对局购买阶段按 F1/F2/F3 一键购买，F4 重购上回合装备。", "Configure 3 loadout presets: press F1/F2/F3 during buy phase for instant purchase, or F4 to rebuy last round.") + "</p>" +
        "<div class='fm-ld-tabs'>" + tabs + "</div>" +
        "<div class='fm-ld-grid'>" +
          "<div class='fm-ld-f'><label>" + T("主武器", "PRIMARY") + "</label><select data-f='primary'>" + optHtml(prims, p.primary) + "</select></div>" +
          "<div class='fm-ld-f'><label>" + T("副武器", "SECONDARY") + "</label><select data-f='secondary'>" + optHtml(secs, p.secondary) + "</select></div>" +
          "<div class='fm-ld-f'><label>" + T("护甲", "ARMOR") + "</label><select data-f='armor'>" + optHtml(arms, p.armor) + "</select></div>" +
          "<div class='fm-ld-f'><label>" + T("瞄准镜配件", "ATTACHMENT") + "</label><select data-f='attach'>" + optHtml(atts, p.attach) + "</select></div>" +
        "</div>" +
        "<div class='fm-ld-f'><label>" + T("投掷物", "UTILITY") + " · " + T("预计总价", "EST. COST") + ": $" + cost + "</label><div class='fm-ld-utils'>" + uHtml + "</div></div>" +
        "<div class='fm-ld-opt'><span>" + T("回合开始自动购买", "Auto-Buy on Round Start") + "</span>" +
          "<select data-g='autoBuy' style='background:#091322;color:#F2EBDC;border:1.5px solid rgba(255,255,255,.2);padding:4px 8px;font:700 12px/1 system-ui'>" +
            "<option value='0'" + (st.autoBuy === 0 ? " selected" : "") + ">" + T("关闭", "Off") + "</option>" +
            "<option value='1'" + (st.autoBuy === 1 ? " selected" : "") + ">F1 · " + M.esc(st.presets[0].name) + "</option>" +
            "<option value='2'" + (st.autoBuy === 2 ? " selected" : "") + ">F2 · " + M.esc(st.presets[1].name) + "</option>" +
            "<option value='3'" + (st.autoBuy === 3 ? " selected" : "") + ">F3 · " + M.esc(st.presets[2].name) + "</option>" +
            "<option value='4'" + (st.autoBuy === 4 ? " selected" : "") + ">F4 · " + T("重购上回合", "Rebuy Last") + "</option>" +
          "</select></div>" +
        "<div class='fm-ld-opt'><label class='fm-ld-chk'><input type='checkbox' data-g='ecoFallback'" + (st.ecoFallback ? " checked" : "") + "> " +
          T("资金不足时自动降级为可负担武器（智能经济回退）", "Smart Eco Fallback when short on cash") + "</label></div>" +
        "<div class='fm-row' style='margin-top:12px'><button class='fm-btn pri' data-a='close'>" + T("保存并关闭", "Save & Close") + "</button></div>";
    }
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (b.dataset.tab != null) { cur = +b.dataset.tab; draw(); }
      else if (b.dataset.a === "close") { M.save(); dlg.close(); }
    });
    dlg.box.addEventListener("change", function (e) {
      var t = e.target; if (!t) return;
      var p = st.presets[cur];
      if (t.dataset.f) { p[t.dataset.f] = t.value; M.save(); draw(); }
      else if (t.dataset.u) {
        var u = p.util || (p.util = []), idx = u.indexOf(t.dataset.u);
        if (t.checked && idx < 0) u.push(t.dataset.u);
        else if (!t.checked && idx >= 0) u.splice(idx, 1);
        M.save(); draw();
      } else if (t.dataset.g === "autoBuy") { st.autoBuy = +t.value; M.save(); }
      else if (t.dataset.g === "ecoFallback") { st.ecoFallback = !!t.checked; M.save(); }
    });
    draw();
  }

  function bind(ctx) {
    clearBar();
    if (!ctx || ctx.gameMode === "zombie" || ctx.spectate || (ctx.params && ctx.params.has("auto"))) return;
    var ev = ctx.sim && ctx.sim.events;
    if (!ev || !ev.on) return;
    ensure();
    var roundBuys = { primary: "", secondary: "", armor: "", attach: "", util: [] };

    ev.on("eco:buy", function (d) {
      var myId = ctx.localId >= 0 ? ctx.localId : 0;
      if (!d || d.playerId !== myId) return;
      var id = d.item;
      if (id === "ak47" || id === "m4a4" || id === "awp" || id === "mac10") roundBuys.primary = id;
      else if (id === "usp" || id === "tec9" || id === "deagle") roundBuys.secondary = id;
      else if (id === "armor_light" || id === "armor_heavy") roundBuys.armor = id;
      else if (id === "sight" || id === "x2") roundBuys.attach = id;
      else if ((id === "flash" || id === "he" || id === "smoke") && roundBuys.util.indexOf(id) < 0) roundBuys.util.push(id);
      var st = ensure();
      st.lastRound = { name: "Last Round", primary: roundBuys.primary, secondary: roundBuys.secondary, armor: roundBuys.armor, attach: roundBuys.attach, util: roundBuys.util.slice() };
      M.save();
    });

    ev.on("round:start", function () {
      roundBuys = { primary: "", secondary: "", armor: "", attach: "", util: [] };
      var st = ensure();
      clearAuto();
      if (st.autoBuy >= 1 && st.autoBuy <= 4) {
        autoTimer = setTimeout(function () { autoTimer = 0; executePreset(st.autoBuy - 1, ctx); }, 250);
      }
    });
  }

  M.loadouts = {
    ensure: ensure,
    open: open,
    planBuy: planBuy,
    executePreset: executePreset,
    presetCost: presetCost,
    adviseEconomy: adviseEconomy
  };

  M.register({
    install: function () {
      M.css(CSS);
      ensure();
      if (typeof window !== "undefined" && window.addEventListener) {
        window.addEventListener("keydown", function (ev) {
          if (!ev || ev.repeat || (M.isTyping && M.isTyping())) return;
          var idx = ev.key === "F1" ? 0 : ev.key === "F2" ? 1 : ev.key === "F3" ? 2 : ev.key === "F4" ? 3 : -1;
          if (idx >= 0 && M.ctx && M.ctx.game && M.ctx.game.inMatch) {
            ev.preventDefault();
            executePreset(idx, M.ctx);
          }
        });
      }
    },
    onMatchStart: bind,
    onMatchEnd: clearBar,
    update: function (_dt, ctx) { renderBar(ctx); }
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
