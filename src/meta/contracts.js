/*
 * src/meta/contracts.js - Daily & Weekly Tactical Contracts system.
 * Tracks live combat progress via sim.events, persists state in M.data.contracts,
 * awards Shells through M.wallet.add, and supports one free Daily Reroll per day.
 * Purely client-side event listener; never modifies simulation state.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;

  var CSS = [
    ".fm-ct-sec{margin:12px 0 6px;font:800 11px/1 system-ui,sans-serif;letter-spacing:.18em;color:#2FE0CF;text-transform:uppercase;display:flex;justify-content:space-between;align-items:center}",
    ".fm-ct-list{display:flex;flex-direction:column;gap:8px;margin-bottom:10px}",
    ".fm-ct-item{background:#122036;border:2px solid #000;padding:10px 12px;display:grid;grid-template-columns:1fr auto;gap:8px 12px;align-items:center}",
    ".fm-ct-item.done{border-color:#2FE0CF;background:#132B3A}",
    ".fm-ct-item.claimed{opacity:.62}",
    ".fm-ct-title{font:800 14px/1.25 system-ui,sans-serif;color:#F2EBDC}",
    ".fm-ct-desc{font:500 12px/1.35 system-ui,sans-serif;color:rgba(242,235,220,.72);margin-top:2px}",
    ".fm-ct-bar{grid-column:1 / -1;height:7px;background:#08111E;border:1px solid rgba(255,255,255,.14);overflow:hidden;position:relative}",
    ".fm-ct-bar>i{display:block;height:100%;background:linear-gradient(90deg,#2FE0CF,#3B9EFF);transition:width .25s}",
    ".fm-ct-item.done .fm-ct-bar>i{background:linear-gradient(90deg,#F2BD4B,#2FE0CF)}",
    ".fm-ct-meta{display:flex;gap:8px;align-items:center;font:700 12px/1 system-ui,sans-serif;color:#F2BD4B;font-variant-numeric:tabular-nums}",
    ".fm-ct-acts{display:flex;gap:6px;align-items:center}",
    ".fm-ct-btn{padding:6px 11px;border:2px solid #000;background:#1D3252;color:#F2EBDC;font:800 12px/1 system-ui,sans-serif;cursor:pointer}",
    ".fm-ct-btn.claim{background:#2FE0CF;color:#08121E}",
    ".fm-ct-btn.reroll{background:#23334E;color:#BFD3EA;font-size:11px;padding:5px 8px}",
    ".fm-ct-btn:disabled{opacity:.45;cursor:default}",
    ".fm-ct-trial{background:linear-gradient(135deg,#162844,#102136);border:2px solid #F2BD4B;padding:11px 13px;margin-bottom:10px;display:grid;grid-template-columns:1fr auto;gap:8px 12px;align-items:center}",
    ".fm-ct-seed{font:800 10px/1 system-ui,sans-serif;padding:3px 6px;background:rgba(242,189,75,.18);color:#F2BD4B;letter-spacing:.1em;margin-left:6px}"
  ].join("");

  var DAILY_POOL = [
    { id: "d_kills",   stat: "kills",     target: 10,   reward: 45,  zh: "前线清剿", en: "Frontline Sweep",   dzh: "累计淘汰 {n} 名对手",             den: "Eliminate {n} opponents" },
    { id: "d_hs",      stat: "headshots", target: 4,    reward: 55,  zh: "精准爆头", en: "Precision Marksman", dzh: "完成 {n} 次爆头淘汰",             den: "Score {n} headshot eliminations" },
    { id: "d_dmg",     stat: "damage",    target: 1200, reward: 50,  zh: "火力压制", en: "Heavy Firepower",    dzh: "累计造成 {n} 点战斗伤害",         den: "Deal {n} total combat damage" },
    { id: "d_rifle",   stat: "rifle",     target: 6,    reward: 50,  zh: "步枪专精", en: "Rifle Mastery",      dzh: "使用 AK-47 或 M4A4 淘汰 {n} 人",  den: "Get {n} kills with AK-47 or M4A4" },
    { id: "d_pistol",  stat: "pistol",    target: 4,    reward: 55,  zh: "副武器专家", en: "Sidearm Specialist", dzh: "使用手枪淘汰 {n} 名对手",         den: "Get {n} pistol eliminations" },
    { id: "d_rounds",  stat: "roundsWon", target: 5,    reward: 45,  zh: "回合制胜", en: "Round Closer",       dzh: "赢得 {n} 个对战回合",             den: "Win {n} combat rounds" },
    { id: "d_wall",    stat: "wallbang",  target: 2,    reward: 65,  zh: "穿点大师", en: "Wallbang Tactician", dzh: "完成 {n} 次穿透命中或穿杀",       den: "Land {n} penetrated hits or kills" },
    { id: "d_util",    stat: "utility",   target: 2,    reward: 50,  zh: "战术投掷", en: "Utility Expert",     dzh: "用高爆雷或闪光弹影响 {n} 次对手", den: "Hit or flash opponents {n} times with utility" }
  ];

  var WEEKLY_POOL = [
    { id: "w_kills",   stat: "kills",     target: 50,   reward: 180, zh: "周度清场行动", en: "Weekly Elimination Op", dzh: "本周累计淘汰 {n} 名对手",     den: "Eliminate {n} opponents this week" },
    { id: "w_hs",      stat: "headshots", target: 20,   reward: 210, zh: "神枪手徽章",   en: "Sharpshooter Emblem",   dzh: "本周完成 {n} 次爆头淘汰",     den: "Score {n} headshots this week" },
    { id: "w_wins",    stat: "matchesWon",target: 4,    reward: 220, zh: "连胜指令",     en: "Victory Directive",     dzh: "本周赢得 {n} 场完整对局",     den: "Win {n} complete matches this week" },
    { id: "w_dmg",     stat: "damage",    target: 6500, reward: 190, zh: "重装输出",     en: "Heavy Ordnance",        dzh: "本周累计造成 {n} 点战斗伤害", den: "Deal {n} total damage this week" },
    { id: "w_awp",     stat: "sniper",    target: 12,   reward: 230, zh: "远程威慑",     en: "Sniper Discipline",     dzh: "本周使用 AWP 淘汰 {n} 名对手",den: "Score {n} AWP eliminations this week" }
  ];

  var TRIAL_MAPS = ["range", "depot", "skyline", "patio"];
  var TRIAL_WEAPONS = [
    { id: "ak47",   zh: "AK-47",  en: "AK-47",  target: 5 },
    { id: "m4a4",   zh: "M4A4",   en: "M4A4",   target: 5 },
    { id: "awp",    zh: "AWP",    en: "AWP",    target: 3 },
    { id: "deagle", zh: "沙鹰",   en: "Deagle", target: 4 },
    { id: "mac10",  zh: "MAC-10", en: "MAC-10", target: 5 }
  ];

  function buildDailyTrial(day) {
    var h = hashStr("fo-trial-" + day);
    var map = TRIAL_MAPS[h % TRIAL_MAPS.length];
    var wep = TRIAL_WEAPONS[(h >>> 4) % TRIAL_WEAPONS.length];
    var seed = (h & 0xFFFF).toString(16).toUpperCase().padStart(4, "0");
    return {
      id: "trial_" + day,
      seed: seed,
      map: map,
      weapon: wep.id,
      wepZh: wep.zh,
      wepEn: wep.en,
      stat: "trial",
      target: wep.target,
      reward: 90,
      prog: 0,
      claimed: false
    };
  }

  function hashStr(s) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
  }

  function isoWeekKey() {
    var d = new Date();
    var utc = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
    var day = utc.getUTCDay() || 7;
    utc.setUTCDate(utc.getUTCDate() + 4 - day);
    var yearStart = new Date(Date.UTC(utc.getUTCFullYear(), 0, 1));
    var weekNo = Math.ceil((((utc - yearStart) / 86400000) + 1) / 7);
    return utc.getUTCFullYear() + "-W" + ("0" + weekNo).slice(-2);
  }

  function pickUnique(pool, count, seedKey) {
    var idx = pool.map(function (_, i) { return i; });
    var h = hashStr(seedKey);
    var out = [];
    for (var k = 0; k < count && idx.length; k++) {
      h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
      var pick = h % idx.length;
      var tpl = pool[idx.splice(pick, 1)[0]];
      out.push({ id: tpl.id, stat: tpl.stat, target: tpl.target, reward: tpl.reward, prog: 0, claimed: false });
    }
    return out;
  }

  function findTpl(id) {
    for (var i = 0; i < DAILY_POOL.length; i++) if (DAILY_POOL[i].id === id) return DAILY_POOL[i];
    for (var j = 0; j < WEEKLY_POOL.length; j++) if (WEEKLY_POOL[j].id === id) return WEEKLY_POOL[j];
    return null;
  }

  function ensure() {
    var day = M.today(), week = isoWeekKey();
    var c = M.data.contracts;
    if (!c || typeof c !== "object") {
      c = M.data.contracts = { day: "", week: "", rerollsLeft: 1, daily: [], weekly: [] };
    }
    var changed = false;
    if (c.day !== day || !Array.isArray(c.daily) || c.daily.length !== 3) {
      c.day = day;
      c.rerollsLeft = 1;
      c.daily = pickUnique(DAILY_POOL, 3, "fo-d-" + day);
      c.trial = buildDailyTrial(day);
      changed = true;
    }
    if (!c.trial || c.trial.id !== "trial_" + day) {
      c.trial = buildDailyTrial(day);
      changed = true;
    }
    if (c.week !== week || !Array.isArray(c.weekly) || c.weekly.length !== 2) {
      c.week = week;
      c.weekly = pickUnique(WEEKLY_POOL, 2, "fo-w-" + week);
      changed = true;
    }
    if (changed) M.save();
    return c;
  }

  function allActive() {
    var c = ensure();
    return (c.trial ? [c.trial] : []).concat(c.daily, c.weekly);
  }

  function summary() {
    var list = allActive(), done = 0, claimable = 0;
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (it.prog >= it.target) {
        done++;
        if (!it.claimed) claimable++;
      }
    }
    return { total: list.length, done: done, claimable: claimable };
  }

  function addProgress(stat, amount) {
    if (!amount || amount <= 0) return;
    var list = allActive(), dirty = false, newlyDone = [];
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (it.stat !== stat || it.claimed || it.prog >= it.target) continue;
      var before = it.prog;
      it.prog = Math.min(it.target, it.prog + amount);
      if (it.prog !== before) dirty = true;
      if (before < it.target && it.prog >= it.target) newlyDone.push(it);
    }
    if (dirty) M.save();
    for (var j = 0; j < newlyDone.length; j++) {
      var item = newlyDone[j];
      var tpl = findTpl(item.id);
      var label = tpl ? T(tpl.zh, tpl.en) : (item.stat === "trial" ? T("每日种子试炼", "Daily Seeded Trial") : item.id);
      M.toast(M.fmt(T("契约完成：{name}（+{r} 弹壳待领）", "Contract Complete: {name} (+{r} Shells ready)"), {
        name: label,
        r: item.reward
      }));
      M.sfx("select");
    }
  }

  function claim(id) {
    var list = allActive();
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (it.id === id && !it.claimed && it.prog >= it.target) {
        it.claimed = true;
        M.save();
        if (M.wallet && M.wallet.add) M.wallet.add(it.reward, "contract:" + id);
        if (M.menu && M.menu.refresh) M.menu.refresh();
        return { ok: true, reward: it.reward };
      }
    }
    return { ok: false };
  }

  function claimAll() {
    var list = allActive(), total = 0, count = 0;
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (!it.claimed && it.prog >= it.target) {
        it.claimed = true;
        total += it.reward;
        count++;
      }
    }
    if (count > 0) {
      M.save();
      if (M.wallet && M.wallet.add) M.wallet.add(total, "contracts:batch");
      if (M.menu && M.menu.refresh) M.menu.refresh();
    }
    return { count: count, total: total };
  }

  function reroll(id) {
    var c = ensure();
    if ((c.rerollsLeft | 0) <= 0) return { ok: false, reason: "none" };
    var idx = -1;
    for (var i = 0; i < c.daily.length; i++) {
      if (c.daily[i].id === id && !c.daily[i].claimed && c.daily[i].prog < c.daily[i].target) {
        idx = i;
        break;
      }
    }
    if (idx < 0) return { ok: false, reason: "invalid" };
    var used = {};
    for (var k = 0; k < c.daily.length; k++) used[c.daily[k].id] = true;
    var avail = DAILY_POOL.filter(function (p) { return !used[p.id]; });
    if (!avail.length) return { ok: false, reason: "empty" };
    var pick = avail[hashStr(c.day + ":" + id + ":" + Date.now()) % avail.length];
    c.daily[idx] = { id: pick.id, stat: pick.stat, target: pick.target, reward: pick.reward, prog: 0, claimed: false };
    c.rerollsLeft = Math.max(0, (c.rerollsLeft | 0) - 1);
    M.save();
    if (M.menu && M.menu.refresh) M.menu.refresh();
    return { ok: true, item: c.daily[idx] };
  }

  function renderItem(it, allowReroll, rerollsLeft) {
    var tpl = findTpl(it.id) || { zh: it.id, en: it.id, dzh: "{n}", den: "{n}" };
    var pct = Math.min(100, Math.round((it.prog / Math.max(1, it.target)) * 100));
    var ready = it.prog >= it.target && !it.claimed;
    var cls = "fm-ct-item" + (ready ? " done" : it.claimed ? " claimed" : "");
    var btn = ready
      ? "<button class='fm-ct-btn claim' data-claim='" + M.esc(it.id) + "'>" + T("领取", "CLAIM") + " +" + it.reward + "</button>"
      : it.claimed
        ? "<button class='fm-ct-btn' disabled>" + T("已领取", "CLAIMED") + "</button>"
        : (allowReroll && rerollsLeft > 0 ? "<button class='fm-ct-btn reroll' data-reroll='" + M.esc(it.id) + "'>" + T("刷新", "REROLL") + "</button>" : "");
    return "<div class='" + cls + "'>" +
      "<div><div class='fm-ct-title'>" + M.esc(T(tpl.zh, tpl.en)) + "</div>" +
      "<div class='fm-ct-desc'>" + M.esc(M.fmt(T(tpl.dzh, tpl.den), { n: it.target })) + "</div></div>" +
      "<div class='fm-ct-acts'><div class='fm-ct-meta'>" + Math.floor(it.prog) + "/" + it.target + " · +" + it.reward + "</div>" + btn + "</div>" +
      "<div class='fm-ct-bar'><i style='width:" + pct + "%'></i></div>" +
    "</div>";
  }

  function open() {
    var dlg = M.modal("");
    function renderTrial(tr) {
      if (!tr) return "";
      var pct = Math.min(100, Math.round((tr.prog / Math.max(1, tr.target)) * 100));
      var ready = tr.prog >= tr.target && !tr.claimed;
      var btn = ready
        ? "<button class='fm-ct-btn claim' data-claim='" + M.esc(tr.id) + "'>" + T("领取", "CLAIM") + " +" + tr.reward + "</button>"
        : tr.claimed
          ? "<button class='fm-ct-btn' disabled>" + T("已领取", "CLAIMED") + "</button>"
          : "";
      return "<div class='fm-ct-trial" + (ready ? " done" : tr.claimed ? " claimed" : "") + "'>" +
        "<div><div class='fm-ct-title'>" + T("每日种子试炼", "Daily Seeded Trial") + "<span class='fm-ct-seed'>SEED #" + M.esc(tr.seed) + "</span></div>" +
        "<div class='fm-ct-desc'>" + M.esc(M.fmt(T("在 {m} 地图或使用 {w} 完成 {n} 次淘汰", "Score {n} eliminations on {m} or with {w}"), { m: tr.map.toUpperCase(), w: T(tr.wepZh, tr.wepEn), n: tr.target })) + "</div></div>" +
        "<div class='fm-ct-acts'><div class='fm-ct-meta'>" + Math.floor(tr.prog) + "/" + tr.target + " · +" + tr.reward + "</div>" + btn + "</div>" +
        "<div class='fm-ct-bar'><i style='width:" + pct + "%'></i></div></div>";
    }
    function draw() {
      var c = ensure(), sum = summary();
      var html =
        "<h2>" + T("战术契约", "Tactical Contracts") + "<small>CONTRACTS</small></h2>" +
        "<p>" + T("完成每日与每周战术目标即可领取弹壳奖励，每日可免费刷新 1 次未完成契约。", "Complete Daily and Weekly tactical objectives to earn Shells. You get 1 free Daily reroll per day.") + "</p>" +
        renderTrial(c.trial) +
        "<div class='fm-ct-sec'><span>" + T("每日契约", "DAILY CONTRACTS") + " · " + M.esc(c.day) + "</span>" +
        "<span>" + M.fmt(T("免费刷新：{n}", "FREE REROLL: {n}"), { n: c.rerollsLeft | 0 }) + "</span></div>" +
        "<div class='fm-ct-list'>" + c.daily.map(function (it) { return renderItem(it, true, c.rerollsLeft | 0); }).join("") + "</div>" +
        "<div class='fm-ct-sec'><span>" + T("每周行动", "WEEKLY OPERATIONS") + " · " + M.esc(c.week) + "</span><span></span></div>" +
        "<div class='fm-ct-list'>" + c.weekly.map(function (it) { return renderItem(it, false, 0); }).join("") + "</div>" +
        "<div class='fm-row'>" +
          (sum.claimable > 0 ? "<button class='fm-btn pri' data-a='claimall'>" + M.fmt(T("一键领取全部 ({n})", "Claim All ({n})"), { n: sum.claimable }) + "</button>" : "") +
          "<button class='fm-btn' data-a='close'>" + T("关闭", "Close") + "</button>" +
        "</div>";
      dlg.box.innerHTML = html;
    }
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (b.dataset.claim) {
        var r = claim(b.dataset.claim);
        if (r.ok) { M.sfx("select"); M.toast(M.fmt(T("已领取 +{n} 弹壳", "Claimed +{n} Shells"), { n: r.reward })); draw(); }
      } else if (b.dataset.reroll) {
        var rr = reroll(b.dataset.reroll);
        if (rr.ok) { M.sfx("select"); M.toast(T("契约已刷新", "Contract rerolled")); draw(); }
      } else if (b.dataset.a === "claimall") {
        var ca = claimAll();
        if (ca.count > 0) { M.sfx("select"); M.toast(M.fmt(T("已领取 {c} 项契约 · +{n} 弹壳", "Claimed {c} contracts · +{n} Shells"), { c: ca.count, n: ca.total })); draw(); }
      } else if (b.dataset.a === "close") {
        dlg.close();
      }
    });
    draw();
  }

  function bind(ctx) {
    if (!ctx || ctx.spectate || (ctx.params && ctx.params.has("auto"))) return;
    var ev = ctx.sim && ctx.sim.events;
    if (!ev || !ev.on) return;
    ensure();
    var myId = function () { return ctx.localId >= 0 ? ctx.localId : 0; };
    var myTeam = function () {
      var p = ctx.sim && ctx.sim.state && ctx.sim.state.players[myId()];
      return p ? p.team : 0;
    };

    ev.on("player:damage", function (d) {
      if (!d || d.attacker !== myId() || d.victim === myId()) return;
      if (d.amount > 0) addProgress("damage", Math.round(d.amount));
      if (d.penetrated || d.wallbang) addProgress("wallbang", 1);
      if (d.weapon === "he" && d.amount > 0) addProgress("utility", 1);
    });

    ev.on("player:flashed", function (d) {
      if (!d || d.by !== myId() || d.playerId === myId()) return;
      if (d.duration >= 0.4) addProgress("utility", 1);
    });

    function checkTrialKill(weapon) {
      var tr = ensure().trial;
      if (!tr || tr.claimed || tr.prog >= tr.target) return;
      if (weapon === tr.weapon || (ctx.mapId && String(ctx.mapId).toLowerCase() === tr.map)) {
        addProgress("trial", 1);
      }
    }
    ev.on("zombie:kill", function (d) {
      if (!d || d.attacker !== myId()) return;
      addProgress("kills", 1);
      if (d.headshot) addProgress("headshots", 1);
      var w = d.weapon || "";
      if (w === "ak47" || w === "m4a4") addProgress("rifle", 1);
      else if (w === "usp" || w === "tec9" || w === "deagle") addProgress("pistol", 1);
      else if (w === "awp") addProgress("sniper", 1);
      checkTrialKill(w);
    });
    ev.on("player:death", function (d) {
      if (!d || d.attacker !== myId() || d.victim === myId()) return;
      addProgress("kills", 1);
      if (d.headshot) addProgress("headshots", 1);
      if (d.penetrated || d.wallbang) addProgress("wallbang", 1);
      var w = d.weapon || "";
      if (w === "ak47" || w === "m4a4") addProgress("rifle", 1);
      else if (w === "usp" || w === "tec9" || w === "deagle") addProgress("pistol", 1);
      else if (w === "awp") addProgress("sniper", 1);
      checkTrialKill(w);
    });

    ev.on("round:end", function (d) {
      if (d && d.winner === myTeam()) addProgress("roundsWon", 1);
    });

    ev.on("match:end", function (d) {
      if (d && d.winner === myTeam()) addProgress("matchesWon", 1);
    });
  }

  M.contracts = {
    ensure: ensure,
    open: open,
    claim: claim,
    claimAll: claimAll,
    reroll: reroll,
    summary: summary,
    addProgress: addProgress,
    dailyTrial: function () { return ensure().trial; },
    DAILY_POOL: DAILY_POOL,
    WEEKLY_POOL: WEEKLY_POOL
  };

  M.register({
    install: function () { M.css(CSS); ensure(); },
    onMatchStart: bind
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
