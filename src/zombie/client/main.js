/*
 * src/zombie/client/main.js - client glue: starts runs, forwards the client
 * module callbacks to render / ui / audio, keeps local records.
 */
(function (Z) {
  "use strict";
  var L = Z.lib.L, T = Z.lib.T;
  var C = { ctx: null, active: false, run: null, offs: [], added: [] };
  var REC_KEY = "fo.zombie.records.v1";

  function lang() { try { return C.ctx.settings.get("lang") === "en" ? "en" : "zh"; } catch (e) { return "zh"; } }

  function install(ctx) {
    C.ctx = ctx; Z.ctx = ctx; Z.lang = lang();
    Z.ui.install(ctx);
    if (Z.audio) Z.audio.install(ctx);
    if (Z.net) Z.net.install(ctx);
  }

  function maps() {
    var out = [];
    if (Z.trainMap) out.push({ id: "train", name: L("列车", "Train"), desc: L("从车头守到车尾 · 主地图", "Hold the train · main map") });
    if (Z.liftMap) out.push({ id: "lift", name: L("货运电梯", "Freight lift"), desc: L("竖井里的升降平台", "A platform rising up a shaft") });
    out.push({ id: "range", name: L("靶场（灰盒）", "Range (greybox)"), desc: L("1v1 地图上的原型", "prototype on the 1v1 map") });
    return out;
  }
  function mapLabel(id) { var m = maps().filter(function (x) { return x.id === id; })[0]; return m ? T(m.name) : id; }
  function shopLabel() {
    var lay = C.ctx && C.ctx.sim && C.ctx.sim._zr && C.ctx.sim._zr.layout;
    return lay && lay.shopLabel ? T(lay.shopLabel) : "";
  }

  function open(what) {
    Z.lang = lang();
    if (what === "daily" && Z.daily) return Z.daily.openPage();
    Z.ui.openLobby();
  }

  // register generated maps (train / lift) in the game's map table and asset memory
  async function ensureMap(id) {
    var g = C.ctx.game;
    if (id === "train" && Z.trainMap) await Z.trainMap.register(C.ctx);
    if (id === "lift" && Z.liftMap) await Z.liftMap.register(C.ctx);
    return g.maps.some(function (m) { return m.id === id; }) || id === "range";
  }

  async function start(opts) {
    var c = C.ctx;
    opts = Object.assign({ mapId: "train", bot: false }, opts || {});
    if (opts.seed == null || isNaN(opts.seed)) opts.seed = (Math.random() * 1e9) | 0;
    if (!(await ensureMap(opts.mapId))) opts.mapId = "range";
    C.run = opts;
    Z.ui.closePanel();
    try {
      await c.game.startMatch({ gameMode: "zombie", mapId: opts.mapId, seed: opts.seed, zbot: opts.bot, zdaily: opts.daily || null, difficulty: opts.difficulty });
      if (c.modules.menu && c.modules.menu.hide) c.modules.menu.hide();
      c.hud.paused = false; c.input.state.enabled = true;
      try { c.input.requestLock(); } catch (e) { /* needs a click */ }
    } catch (e) {
      console.error("[zombie] start failed", e);
      if (c.modules.hud && c.modules.hud.toast) c.modules.hud.toast(T(L("开局失败：", "Start failed: ")) + e.message, "bad");
    }
  }
  function restart() { var r = Object.assign({}, C.run || {}); if (!r.daily) r.seed = (Math.random() * 1e9) | 0; start(r); }
  function quit() { var c = C.ctx; c.game.quitMatch(); }

  function addWeaponsToTable() {
    // HUD / viewmodel code reads ctx.DATA (the global table): show negev / p90 while a zombie run is active
    var W = C.ctx.DATA.weapons, simW = C.ctx.sim.data.weapons;
    C.added = [];
    ["negev", "p90"].forEach(function (id) { if (!W[id] && simW[id]) { W[id] = simW[id]; C.added.push(id); } });
    if (Z.guns) Z.guns.install(C.ctx);
    // buy toasts look names up in DATA.economy.items: add the zombie shop ids for this run
    var eco = C.ctx.DATA.economy, N = Z.data.ITEM_NAMES;
    C.ecoAdded = [];
    if (eco && Array.isArray(eco.items)) {
      var have = {}; eco.items.forEach(function (it) { have[it.id] = true; });
      var add = function (id, name) { if (have[id]) return; var it = { id: id, kind: "zombie", name: name, price: 0 }; eco.items.push(it); C.ecoAdded.push(it); };
      Object.keys(N).forEach(function (id) { add(id, T(N[id])); });
      add("!car", T(L("加挂车厢", "Add a car")));
      ["usp", "deagle", "p90", "ak47", "negev", "awp"].forEach(function (id) { add("am_" + id, T(L("弹药：", "Ammo: ")) + T(N[id])); });
    }
  }
  function removeWeaponsFromTable() {
    var W = C.ctx.DATA.weapons;
    C.added.forEach(function (id) { delete W[id]; });
    if (Z.guns) Z.guns.uninstall(C.ctx);
    var eco = C.ctx.DATA.economy;
    if (eco && Array.isArray(eco.items) && C.ecoAdded) C.ecoAdded.forEach(function (it) { var i = eco.items.indexOf(it); if (i >= 0) eco.items.splice(i, 1); });
    C.ecoAdded = [];
    C.added = [];
  }

  function onMatchStart(ctx) {
    C.ctx = ctx;
    if (ctx.gameMode !== "zombie" || !ctx.sim || !ctx.sim.state.zm) { C.active = false; return; }
    C.active = true; Z.lang = lang();
    addWeaponsToTable();
    Z.render.start(ctx);
    if (Z.fx) Z.fx.start(ctx);
    Z.ui.setHudVisible(true);
    if (Z.audio) Z.audio.start(ctx);
    if (Z.look) Z.look.start(ctx);
    if (Z.trainView) Z.trainView.start(ctx);
    if (Z.liftView) Z.liftView.start(ctx);
    bind(ctx.sim);
    if (Z.daily) Z.daily.onMatchStart(ctx, C.run);
    // first zombie run: the zombie tutorial (engine in src/meta/tutorial.js)
    if (Z.tutorial && !(ctx.net && ctx.net.role === "client")) Z.tutorial.maybeStart(C.run);
  }

  function bind(sim) {
    var ev = sim.events, me = function () { return C.ctx.localId >= 0 ? C.ctx.localId : 0; };
    ev.on("zombie:wave", function (e) {
      Z.ui.announce(T(L("第 {w} 波", "WAVE {w}"), { w: e.wave }), e.boss ? T(L("Boss 出现！", "BOSS INCOMING!")) : e.horde ? T(L("大尸潮来袭", "THE HORDE IS HERE")) : T(L("{n} 只僵尸", "{n} zombies"), { n: e.count }), e.boss || e.horde, 2600);
    });
    ev.on("zombie:clear", function (e) { Z.ui.announce(T(L("清场！", "WAVE CLEARED")), T(L("清场奖金 +${b}", "Clear bonus +${b}"), { b: e.bonus }), false, 2400); });
    ev.on("zombie:break", function (e) { if (e.station) setTimeout(function () { Z.ui.announce(T(L("大站停车", "BIG STATION")), T(L("按 B 在商店里选一个改装", "Press B: pick a mod in the shop")), false, 3000); }, 2600); });
    ev.on("zombie:warn", function () { Z.ui.announce(T(L("尸潮逼近", "THEY'RE COMING")), T(L("3 秒后发车", "3 seconds")), true, 2000); });
    ev.on("eco:reward", function (e) { if (e.playerId === me() && e.reason === "zkill" && !(Z.fx && Z.fx.reward(e))) Z.ui.moneyPop("+$" + e.amount + (e.weapon === "knife" ? " ×2" : "")); });
    ev.on("zombie:damage", function (e) { if (e.by === me() && e.weapon !== "molotov") Z.ui.hitmarker(e.headshot ? "hs" : ""); });
    // kill hit marker, streak, corpses, shards, hit/kill sounds, multikill: Z.fx binds its own listeners
    ev.on("zombie:pickup", function (e) { if (e.playerId === me()) Z.ui.moneyPop(T(L("+{n} 发 {w}", "+{n} {w} rounds"), { n: e.rounds, w: e.weapon })); });
    ev.on("zombie:perk", function (e) { if (e.playerId === me()) Z.ui.announce(T(Z.perks.BY[e.perk].name), T(Z.perks.BY[e.perk].desc), false, 2400); });
    ev.on("eco:buyFailed", function (e) {
      if (e.playerId !== me()) return;
      var R = { money: L("钱不够", "Not enough money"), zone: L("回到商店区域才能买", "Go back to the shop"), phase: L("只能在休息时间购买", "Only between waves"), full: L("备弹已满", "Reserve full"), noGun: L("先买这把枪", "Buy that gun first"), groundCap: L("地上的枪太多了", "Too many ground guns"), lowerTier: L("不能买比身上更低级的护甲", "Lower tier than the one you wear"), armorFull: L("护甲是满的", "Armour is already full") };
      var h = C.ctx.modules.hud; if (h && h.toast) h.toast(T(R[e.reason] || L("买不了", "Can't buy")), "bad");
    });
    ev.on("zombie:armor", function (e) {
      if (e.playerId !== me()) return;
      var h = C.ctx.modules.hud, N = Z.data.ITEM_NAMES;
      if (!h || !h.toast) return;
      if (e.change === "break") h.toast(T(L("护甲碎了！被打时枪口会跳得更高", "Armour broken! Hits will throw your aim higher")), "bad");
      else if (e.change === "buy") h.toast(T(L("穿上{a}", "{a} equipped"), { a: T(N["armor" + e.tier] || L("护甲", "armour")) }), "");
      else if (e.change === "repair") h.toast(T(L("护甲已修好", "Armour repaired")), "");
    });
    ev.on("eco:buy", function (e) {
      if (e.playerId !== me() || e.where !== "ground") return;
      var h = C.ctx.modules.hud; if (h && h.toast) h.toast(T(L("身上已有同类枪，新枪放在脚下", "Slot full: the new gun is at your feet")), "");
    });
    ev.on("zombie:victory", function () { setTimeout(function () { Z.ui.openEnd({}); }, 1500); });
    ev.on("zombie:end", function (e) {
      var info = saveRecord(e);
      if (Z.daily) info = Z.daily.onEnd(C.ctx, e, info) || info;
      setTimeout(function () { Z.ui.openEnd(info); }, 1800);
    });
  }

  function records() { try { return JSON.parse(localStorage.getItem(REC_KEY) || "{}"); } catch (e) { return {}; } }
  function saveRecord(e) {
    var r = records(), st = C.ctx.sim.state, info = { record: false };
    if (C.run && C.run.daily) return info;
    r.runs = r.runs || [];
    r.runs.unshift({ wave: e.wave, kills: e.kills, map: C.ctx.mapId, date: new Date().toISOString().slice(0, 10), result: e.result, mode: st.players.length > 1 ? "duo" : "solo" });
    r.runs = r.runs.slice(0, 50);
    if (!r.best || e.wave > r.best.wave) { r.best = { wave: e.wave, map: mapLabel(C.ctx.mapId) }; info.record = true; }
    try { localStorage.setItem(REC_KEY, JSON.stringify(r)); } catch (x) { /* private mode */ }
    return info;
  }

  function update(dt, ctx) {
    if (!C.active || !ctx.sim || !ctx.sim.state.zm) return;
    if (Z.fx) Z.fx.update(dt, ctx);
    Z.render.frame(ctx);
    Z.ui.hud();
    if (Z.audio) Z.audio.update(dt, ctx);
    if (Z.look) Z.look.update(dt, ctx);
    if (Z.trainView) Z.trainView.update(dt, ctx);
    if (Z.liftView) Z.liftView.update(dt, ctx);
    if (Z.bench) Z.bench.update(dt, ctx);
  }
  function onMatchEnd(ctx) {
    if (!C.active) return;
    C.active = false;
    if (Z.fx) Z.fx.stop();
    Z.render.stop(); Z.ui.setHudVisible(false); Z.ui.closePanel();
    if (Z.audio) Z.audio.stop(ctx);
    if (Z.look) Z.look.stop(ctx);
    if (Z.trainView) Z.trainView.stop(ctx);
    if (Z.liftView) Z.liftView.stop(ctx);
    removeWeaponsFromTable();
  }
  function onMapChange(ctx) { if (Z.look && Z.look.onMapChange) return Z.look.onMapChange(ctx); }

  async function fromParams(p) {
    if (p.has("zbench")) return Z.bench ? Z.bench.start(+p.get("zbench") || 100, p) : null;
    if (p.has("zdaily") && Z.daily) return Z.daily.startToday();
    return start({ mapId: p.get("zmap") || p.get("map") || "train", bot: p.has("zbot"), seed: p.has("seed") ? +p.get("seed") : undefined });
  }

  Z.client = { install: install, open: open, start: start, restart: restart, quit: quit, maps: maps, shopLabel: shopLabel, records: records,
    onMatchStart: onMatchStart, onMatchEnd: onMatchEnd, update: update, onMapChange: onMapChange, fromParams: fromParams,
    active: function () { return C.active; }, state: C };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
