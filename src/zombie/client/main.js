/*
 * src/zombie/client/main.js - client glue: starts runs, forwards the client
 * module callbacks to render / ui / audio, keeps local records and mid-run
 * voluntary-leave save/resume snapshots.
 */
(function (Z) {
  "use strict";
  var L = Z.lib.L, T = Z.lib.T;
  var C = { ctx: null, active: false, run: null, offs: [], added: [], _justSaved: false };
  var REC_KEY = "fo.zombie.records.v1";
  var SAVE_KEY = "fo.zombie.save.v1";

  function lang() { try { return C.ctx.settings.get("lang") === "en" ? "en" : "zh"; } catch (e) { return "zh"; } }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }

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
    // first visit: the training course is offered before the lobby (client/campview.js)
    if (Z.courseView) return Z.courseView.offer(function () { Z.ui.openLobby(); });
    Z.ui.openLobby();
  }

  // ---- voluntary-leave save / resume -----------------------------------------
  function canSave(ctx) {
    ctx = ctx || C.ctx;
    if (!C.active || !ctx || !ctx.sim || !ctx.sim.state || !ctx.sim.state.zm) return false;
    if (C.run && C.run.daily) return false;
    if (ctx.sim.state.zm.course) return false; // a training course is not a run
    if (Z.net && Z.net.active && Z.net.active()) return false;
    var st = ctx.sim.state, me = (ctx.local && ctx.local()) || st.players[0];
    if (!me || !me.alive || st.match.phase === "matchEnd") return false;
    var ps = st.zm.pl[me.id];
    if (ps && ps.down) return false;
    return true;
  }

  function buildSnapshot(ctx) {
    var sim = ctx.sim, st = sim.state, zm = st.zm;
    var players = st.players.map(function (p) {
      var ps = zm.pl[p.id] || {};
      var stash = Z.shop && Z.shop.ensureStash ? Z.shop.ensureStash(st, p) : { weapons: [], ammo: {}, nextId: 1 };
      return {
        id: p.id, isBot: !!p.isBot, hp: Math.max(1, Math.round(p.hp || 100)), money: p.money | 0,
        armor: Math.round(p.armor || 0), armorTier: Z.coop ? Z.coop.armorTier(st, p) : (ps.armorTier || 0),
        slot: p.slot || "secondary",
        inv: { primary: p.inv.primary || null, secondary: p.inv.secondary || null, utility: (p.inv.utility || []).slice() },
        ammo: clone(p.ammo || {}),
        stats: { kills: p.stats.kills | 0, headshots: p.stats.headshots | 0, damage: p.stats.damage | 0, shots: p.stats.shots | 0, hits: p.stats.hits | 0 },
        zmPl: {
          kills: ps.kills | 0, hs: ps.hs | 0, knife: ps.knife | 0, dmg: ps.dmg | 0, taken: ps.taken | 0,
          earned: ps.earned | 0, spent: ps.spent | 0, downs: ps.downs | 0, revives: ps.revives | 0,
          perks: (ps.perks || []).slice(), charges: ps.charges | 0,
          byType: clone(ps.byType || {}), byWeapon: clone(ps.byWeapon || {}), money: (ps.money || []).slice(),
          stash: clone(stash)
        }
      };
    });
    var drops = (st.drops || []).map(function (d) {
      return { weapon: d.weapon, slot: d.slot, mag: d.mag | 0, reserve: d.reserve | 0, pos: d.pos.slice(), zo: d.zo != null ? d.zo : -1 };
    });
    return {
      v: 1,
      savedAt: Date.now(),
      mapId: ctx.mapId || (C.run && C.run.mapId) || "train",
      seed: st.seed | 0,
      bot: st.players.length > 1 && !!st.players[1].isBot,
      difficulty: (C.run && C.run.difficulty) || undefined,
      zm: {
        wave: zm.wave | 0, endless: !!zm.endless, kills: zm.kills | 0, nextId: zm.nextId || 1,
        rngS: zm.rng ? zm.rng.s >>> 0 : 1, difficulty: zm.difficulty || "standard", hpMul: zm.hpMul || 1, speedMul: zm.speedMul || 1, dmgMul: zm.dmgMul || 1, shellMul: zm.shellMul || 1,
        phase: st.match.phase, timeLeft: st.match.timeLeft || 0,
        station: zm.station ? clone(zm.station) : null,
        trainCut: zm.train ? zm.train.cut | 0 : 0,
        log: clone(zm.log || [])
      },
      players: players,
      drops: drops
    };
  }

  function saveProgress(ctx) {
    ctx = ctx || C.ctx;
    if (!canSave(ctx)) return null;
    var snap = buildSnapshot(ctx);
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(snap)); } catch (e) { return null; }
    return snap;
  }

  function loadSave() {
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return null;
      var s = JSON.parse(raw);
      if (!s || s.v !== 1 || !s.zm || !Array.isArray(s.players) || !s.players.length) return null;
      return s;
    } catch (e) { return null; }
  }

  function clearSave() {
    try { localStorage.removeItem(SAVE_KEY); } catch (e) { /* ignore */ }
  }

  function applySave(sim, snap) {
    if (!sim || !sim.state || !sim.state.zm || !snap || !snap.zm) return false;
    var st = sim.state, zm = st.zm, sz = snap.zm;
    st.enemies.length = 0;
    zm.queue.length = 0;
    zm.alive = 0;
    zm.endless = !!sz.endless;
    zm.kills = sz.kills | 0;
    zm.nextId = Math.max(1, sz.nextId | 0);
    if (zm.rng) zm.rng.s = sz.rngS >>> 0;
    zm.difficulty = sz.difficulty || "standard";
    zm.hpMul = sz.hpMul || 1;
    zm.speedMul = sz.speedMul || 1;
    zm.dmgMul = sz.dmgMul || 1;
    zm.shellMul = sz.shellMul || 1;
    zm.log = clone(sz.log || []);
    zm.warned = false;

    if (sz.phase === "victory") {
      zm.wave = sz.wave | 0;
      st.match.round = zm.wave;
      st.match.phase = "victory";
      st.match.timeLeft = 0;
      zm.result = "win";
      zm.station = null;
    } else if (sz.phase === "combat") {
      // Resume cleanly in a 10s prep intermission right before the wave that was in progress
      zm.wave = Math.max(0, (sz.wave | 0) - 1);
      st.match.round = zm.wave;
      st.match.phase = "intermission";
      st.match.timeLeft = 10;
      zm.station = null;
    } else {
      zm.wave = sz.wave | 0;
      st.match.round = zm.wave;
      st.match.phase = "intermission";
      st.match.timeLeft = Math.max(8, sz.timeLeft || 15);
      zm.station = sz.station ? clone(sz.station) : null;
    }

    // Restore decoupled train cars if any
    if (Z.train && zm.train && sz.trainCut > 0 && sim._zr && sim._zr.layout && sim._zr.layout.couplings) {
      var L0 = sim._zr.layout;
      var cut = Math.min(sz.trainCut | 0, L0.couplings.length);
      for (var cIdx = 0; cIdx < cut; cIdx++) {
        sim.world.setDynamicEnabled("zt_cut" + cIdx, true);
      }
      zm.train.cut = cut;
      sim._zr.cutX = cut > 0 ? L0.couplings[cut - 1].wallX : null;
      sim._zr.fieldKey = "";
    }

    // Restore players (inventory, ammo, money, HP, armor, perks, stash, stats)
    for (var i = 0; i < st.players.length && i < snap.players.length; i++) {
      var p = st.players[i], sp = snap.players[i], ps = zm.pl[p.id];
      p.alive = true;
      p.hp = Math.max(1, Math.min(100, sp.hp || 100));
      p.money = Math.max(0, sp.money | 0);
      if (p.inv.primary) sim._fo.take(p, "primary");
      if (p.inv.secondary) sim._fo.take(p, "secondary");
      p.inv.utility = (sp.inv && Array.isArray(sp.inv.utility)) ? sp.inv.utility.slice() : [];
      if (sp.inv && sp.inv.secondary) {
        var sam = sp.ammo && sp.ammo[sp.inv.secondary];
        sim._fo.give(p, sp.inv.secondary, sam ? { mag: sam.mag | 0, reserve: sam.reserve | 0 } : { mag: 0, reserve: 0 });
      }
      if (sp.inv && sp.inv.primary) {
        var pam = sp.ammo && sp.ammo[sp.inv.primary];
        sim._fo.give(p, sp.inv.primary, pam ? { mag: pam.mag | 0, reserve: pam.reserve | 0 } : { mag: 0, reserve: 0 });
      }
      if (sp.ammo) {
        for (var wid in sp.ammo) {
          if (p.ammo[wid]) { p.ammo[wid].mag = sp.ammo[wid].mag | 0; p.ammo[wid].reserve = sp.ammo[wid].reserve | 0; }
        }
      }
      var wantSlot = sp.slot && (sp.slot === "knife" || p.inv[sp.slot]) ? sp.slot : (p.inv.primary ? "primary" : p.inv.secondary ? "secondary" : "knife");
      sim._fo.sw(p, wantSlot, true);
      if (Z.coop && sp.armorTier > 0 && sp.armor > 0) Z.coop.setArmor(sim, p, sp.armorTier, sp.armor, "restore");
      else if (Z.coop) Z.coop.setArmor(sim, p, 0, 0, "restore");
      if (sp.stats) {
        p.stats.kills = sp.stats.kills | 0; p.stats.headshots = sp.stats.headshots | 0;
        p.stats.damage = sp.stats.damage | 0; p.stats.shots = sp.stats.shots | 0; p.stats.hits = sp.stats.hits | 0;
      }
      if (ps && sp.zmPl) {
        var zp = sp.zmPl;
        ps.kills = zp.kills | 0; ps.hs = zp.hs | 0; ps.knife = zp.knife | 0;
        ps.dmg = zp.dmg | 0; ps.taken = zp.taken | 0; ps.earned = zp.earned | 0; ps.spent = zp.spent | 0;
        ps.downs = zp.downs | 0; ps.revives = zp.revives | 0;
        ps.perks = Array.isArray(zp.perks) ? zp.perks.slice() : [];
        ps.charges = zp.charges | 0; ps.down = null; ps.ready = false;
        ps.byType = clone(zp.byType || {}); ps.byWeapon = clone(zp.byWeapon || {}); ps.money = (zp.money || []).slice();
        ps.stash = zp.stash ? clone(zp.stash) : { weapons: [], ammo: {}, nextId: 1 };
      }
    }

    // Restore ground guns
    st.drops.length = 0;
    if (Array.isArray(snap.drops)) {
      for (var d = 0; d < snap.drops.length; d++) {
        var dr = snap.drops[d];
        var nd = sim._fo.drop({ weapon: dr.weapon, slot: dr.slot, mag: dr.mag | 0, reserve: dr.reserve | 0, attach: null }, dr.pos.slice(), false);
        nd.zo = dr.zo != null ? dr.zo : -1;
      }
    }
    return true;
  }

  async function resumeSaved() {
    var snap = loadSave();
    if (!snap) return false;
    await start({ mapId: snap.mapId, bot: !!snap.bot, seed: snap.seed, difficulty: snap.difficulty, _resume: snap });
    return true;
  }

  function saveAndQuit() {
    var snap = saveProgress(C.ctx);
    C._justSaved = !!snap;
    var h = C.ctx && C.ctx.modules && C.ctx.modules.hud;
    if (snap && h && h.toast) h.toast(T(L("进度已保存（第 {w} 波）", "Progress saved (Wave {w})"), { w: Math.max(1, snap.zm.phase === "intermission" ? snap.zm.wave + 1 : snap.zm.wave) }), "");
    quit();
  }

  // register generated maps (train / lift) in the game's map table and asset memory
  async function ensureMap(id) {
    var g = C.ctx.game;
    if (id === "train" && Z.trainMap) await Z.trainMap.register(C.ctx);
    if (id === "lift" && Z.liftMap) await Z.liftMap.register(C.ctx);
    if (id === "camp" && Z.campMap) await Z.campMap.register(C.ctx);
    return g.maps.some(function (m) { return m.id === id; }) || id === "range";
  }

  async function start(opts) {
    var c = C.ctx;
    opts = Object.assign({ mapId: "train", bot: false }, opts || {});
    if (opts.seed == null || isNaN(opts.seed)) opts.seed = (Math.random() * 1e9) | 0;
    if (!(await ensureMap(opts.mapId))) opts.mapId = "range";
    C.run = opts;
    if (Z.course) Z.course.pending = opts.course || null;
    C._justSaved = false;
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
  function restart() { var r = Object.assign({}, C.run || {}); delete r._resume; if (!r.daily) r.seed = (Math.random() * 1e9) | 0; start(r); }
  function quit() { var c = C.ctx; c.game.quitMatch(); }

  function addWeaponsToTable() {
    // HUD / viewmodel code reads ctx.DATA (the global table): show negev / p90 while a zombie run is active
    var W = C.ctx.DATA.weapons, simW = C.ctx.sim.data.weapons;
    C.added = [];
    ["negev", "p90", "nova", "elite"].forEach(function (id) { if (!W[id] && simW[id]) { W[id] = simW[id]; C.added.push(id); } });
    if (Z.guns) Z.guns.install(C.ctx);
    // buy toasts look names up in DATA.economy.items: add the zombie shop ids for this run
    var eco = C.ctx.DATA.economy, N = Z.data.ITEM_NAMES;
    C.ecoAdded = [];
    if (eco && Array.isArray(eco.items)) {
      var have = {}; eco.items.forEach(function (it) { have[it.id] = true; });
      var add = function (id, name) { if (have[id]) return; var it = { id: id, kind: "zombie", name: name, price: 0 }; eco.items.push(it); C.ecoAdded.push(it); };
      Object.keys(N).forEach(function (id) { add(id, T(N[id])); });
      add("!car", T(L("加挂车厢", "Add a car")));
      ["usp", "elite", "nova", "p90", "ak47", "negev", "awp"].forEach(function (id) { add("am_" + id, T(L("弹药：", "Ammo: ")) + T(N[id])); });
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
    C.active = true; Z.lang = lang(); C._justSaved = false;
    addWeaponsToTable();
    if (C.run && C.run.difficulty && Z.waves && Z.waves.setDifficulty) Z.waves.setDifficulty(ctx.sim, C.run.difficulty);
    if (C.run && C.run._resume) {
      var snap = C.run._resume;
      delete C.run._resume;
      if (applySave(ctx.sim, snap)) {
        var M0 = globalThis._foM;
        if (M0 && M0.skins) { try { M0.skins.refresh(); } catch (e) {} }
        var h = ctx.modules && ctx.modules.hud;
        if (h && h.toast) h.toast(T(L("已恢复存档 · 准备迎接第 {w} 波", "Save restored · ready for Wave {w}"), { w: ctx.sim.state.zm.wave + 1 }), "");
      }
    }
    Z.render.start(ctx);
    if (Z.fx) Z.fx.start(ctx);
    Z.ui.setHudVisible(true);
    if (Z.audio) Z.audio.start(ctx);
    if (Z.look) Z.look.start(ctx);
    if (Z.trainView) Z.trainView.start(ctx);
    if (Z.liftView) Z.liftView.start(ctx);
    if (Z.campView) Z.campView.start(ctx);
    bind(ctx.sim);
    if (Z.daily) Z.daily.onMatchStart(ctx, C.run);
    if (Z.net && Z.net.onMatchStart) Z.net.onMatchStart(ctx);
    // on the training camp the course shows its stages in the tutorial box (engine in src/meta/tutorial.js)
    if (Z.courseView) Z.courseView.onMatchStart(ctx);
  }

  function bind(sim) {
    var ev = sim.events, me = function () { return C.ctx.localId >= 0 ? C.ctx.localId : 0; };
    ev.on("zombie:wave", function (e) {
      Z.ui.announce(T(L("第 {w} 波", "WAVE {w}"), { w: e.wave }), e.boss ? T(L("Boss 出现！", "BOSS INCOMING!")) : e.horde ? T(L("大尸潮来袭", "THE HORDE IS HERE")) : T(L("{n} 只僵尸", "{n} zombies"), { n: e.count }), e.boss || e.horde, 2600);
    });
    ev.on("zombie:clear", function (e) { Z.ui.announce(T(L("清场！", "WAVE CLEARED")), T(L("清场奖金 +${b}", "Clear bonus +${b}"), { b: e.bonus }), false, 2400); });
    ev.on("zombie:break", function (e) {
      if (e.wave > 1 && canSave(C.ctx)) saveProgress(C.ctx);
      if (e.station) setTimeout(function () { Z.ui.announce(T(L("大站停车", "BIG STATION")), T(L("按 B 在商店里选一个改装", "Press B: pick a mod in the shop")), false, 3000); }, 2600);
    });
    ev.on("zombie:warn", function () { Z.ui.announce(T(L("尸潮逼近", "THEY'RE COMING")), T(L("3 秒后发车", "3 seconds")), true, 2000); });
    ev.on("eco:reward", function (e) { if (e.playerId === me() && e.reason === "zkill" && !(Z.fx && Z.fx.reward(e))) Z.ui.moneyPop("+$" + e.amount + (e.weapon === "knife" ? " ×2" : "")); });
    ev.on("zombie:damage", function (e) { if (e.by === me() && e.weapon !== "molotov") Z.ui.hitmarker(e.headshot ? "hs" : ""); });
    // kill hit marker, streak, corpses, shards, hit/kill sounds, multikill: Z.fx binds its own listeners
    ev.on("zombie:pickup", function (e) { if (e.playerId === me()) Z.ui.moneyPop(T(L("+{n} 发 {w}", "+{n} {w} rounds"), { n: e.rounds, w: e.weapon })); });
    ev.on("zombie:perk", function (e) { if (e.playerId === me()) Z.ui.announce(T(Z.perks.BY[e.perk].name), T(Z.perks.BY[e.perk].desc), false, 2400); });
    ev.on("zombie:order", function (e) {
      if (e.playerId !== me()) return;
      var h = C.ctx.modules && C.ctx.modules.hud;
      if (!h || !h.toast) return;
      if (e.order === "follow") h.toast(T(L("战术指令：队友跟随", "Order: Teammate Follow Me")), "");
      else if (e.order === "hold") h.toast(T(L("战术指令：队友坚守此地", "Order: Teammate Hold Position")), "");
      else h.toast(T(L("已取消战术指令", "Tactical order cleared")), "");
    });
    ev.on("zombie:stash", function (e) {
      if (e.playerId !== me()) return;
      if (e.action === "cycle" || e.action === "equip") {
        var M1 = globalThis._foM;
        if (M1 && M1.skins) { try { M1.skins.refresh(); } catch (err) {} }
      }
      var h = C.ctx.modules && C.ctx.modules.hud, N = Z.data.ITEM_NAMES;
      if (!h || !h.toast) return;
      var wn = e.weapon ? T(N[e.weapon] || L(e.weapon, e.weapon)) : "";
      if (e.action === "cycle" || e.action === "equip") h.toast(T(L("已切换：{w}（{m}/{r}）", "Equipped: {w} ({m}/{r})"), { w: wn, m: e.mag, r: e.reserve }), "");
      else if (e.action === "put") h.toast(T(L("已存入军火库：{w}", "Stored in stash: {w}"), { w: wn }), "");
      else if (e.action === "ammoTake") h.toast(T(L("从军火库补充 +{n} 发 {w}", "Withdrew +{n} {w} rounds from stash"), { n: e.rounds, w: wn }), "");
      else if (e.action === "sweep") h.toast(T(L("已收纳 {n} 把地面武器到军火库", "Swept {n} ground weapon(s) into stash"), { n: e.count }), "");
      else if (e.action === "sell") h.toast(T(L("出售 {w} +${r}", "Sold {w} +${r}"), { w: wn, r: e.refund }), "");
      else if (e.action === "discard") h.toast(T(L("已丢弃 {w}", "Discarded {w}"), { w: wn }), "");
      else if (e.action === "topup") h.toast(T(L("已补满备弹（{n} 弹匣 -${c}）", "Topped up ammo ({n} mags -${c})"), { n: e.mags, c: e.cost }), "");
    });
    ev.on("eco:buyFailed", function (e) {
      if (e.playerId !== me()) return;
      var R = { money: L("钱不够", "Not enough money"), zone: L("回到商店区域才能买", "Go back to the shop"), phase: L("只能在休息时间购买", "Only between waves"), full: L("备弹已满", "Reserve full"), noGun: L("先买这把枪", "Buy that gun first"), groundCap: L("地上的枪太多了", "Too many ground guns"), lowerTier: L("不能买比身上更低级的护甲", "Lower tier than the one you wear"), armorFull: L("护甲是满的", "Armour is already full"), stashFull: L("军火库武器已满（上限 12 把）", "Stash is full (max 12 weapons)"), stashEmpty: L("军火库里没有可切换的武器", "No weapons in stash to switch"), armoryOnly: L("仅限军械车厢内使用军火库与快捷弹药", "Only available inside the Armory car"), nothing: L("这次休息没有可以退的枪", "No gun to refund this break") };
      var h = C.ctx.modules.hud; if (h && h.toast) h.toast(T(R[e.reason] || L("买不了", "Can't buy")), "bad");
    });
    ev.on("zombie:playerHit", function (e) {
      if (e.playerId === me() && e.from && Z.ui.hitDir) Z.ui.hitDir(e.from);
    });
    ev.on("zombie:station", function (e) {
      if (e.reroll && e.by === me()) {
        var h = C.ctx.modules && C.ctx.modules.hud;
        if (h && h.toast) h.toast(T(L("已重随大站改装（-${c}）", "Station mods rerolled (-${c})"), { c: e.cost || 400 }), "");
      }
    });
    ev.on("zombie:armor", function (e) {
      if (e.playerId !== me()) return;
      var h = C.ctx.modules.hud, N = Z.data.ITEM_NAMES;
      if (e.change === "break" && Z.audio && Z.audio.hit) {
        var meP = C.ctx.local && C.ctx.local();
        if (meP) Z.audio.hit("armor", meP.pos, 1, 4);
      }
      if (!h || !h.toast) return;
      if (e.change === "break") h.toast(T(L("护甲碎了！被打时枪口会跳得更高", "Armour broken! Hits will throw your aim higher")), "bad");
      else if (e.change === "buy") h.toast(T(L("穿上{a}", "{a} equipped"), { a: T(N["armor" + e.tier] || L("护甲", "armour")) }), "");
      else if (e.change === "repair") h.toast(T(L("护甲已修好", "Armour repaired")), "");
    });
    ev.on("eco:buy", function (e) {
      if (e.playerId !== me()) return;
      var h = C.ctx.modules.hud; if (!h || !h.toast) return;
      if (e.where === "ground") h.toast(T(L("身上已有同类枪，新枪放在脚下", "Slot full: the new gun is at your feet")), "");
      else if (e.where === "stash") h.toast(T(L("已存入军火库", "Added to stash")), "");
    });
    ev.on("eco:refund", function (e) {
      if (e.playerId !== me()) return;
      var h = C.ctx.modules.hud, N = Z.data.ITEM_NAMES; if (!h || !h.toast) return;
      h.toast(T(L("已退掉 {w} +${r}", "Refunded {w} +${r}"), { w: T(N[e.item] || L(e.item, e.item)), r: e.refund }), "");
    });
    ev.on("zombie:victory", function () { setTimeout(function () { Z.ui.openEnd({}); }, 1500); });
    ev.on("zombie:end", function (e) {
      clearSave();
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
    if (Z.campView) Z.campView.update(dt, ctx);
    if (Z.bench) Z.bench.update(dt, ctx);
  }
  function onMatchEnd(ctx) {
    if (!C.active) return;
    if (!C._justSaved && canSave(ctx)) {
      var snap = saveProgress(ctx);
      var h = ctx && ctx.modules && ctx.modules.hud;
      if (snap && h && h.toast) h.toast(T(L("已自动保存当前进度", "Run progress saved")), "");
    }
    C._justSaved = false;
    C.active = false;
    if (Z.fx) Z.fx.stop();
    Z.render.stop(); Z.ui.setHudVisible(false); Z.ui.closePanel();
    if (Z.audio) Z.audio.stop(ctx);
    if (Z.look) Z.look.stop(ctx);
    if (Z.trainView) Z.trainView.stop(ctx);
    if (Z.liftView) Z.liftView.stop(ctx);
    if (Z.campView) Z.campView.stop(ctx);
    if (Z.courseView) Z.courseView.onMatchEnd(ctx);
    removeWeaponsFromTable();
  }
  function onMapChange(ctx) { if (Z.look && Z.look.onMapChange) return Z.look.onMapChange(ctx); }

  async function fromParams(p) {
    if (p.has("zbench")) return Z.bench ? Z.bench.start(+p.get("zbench") || 100, p) : null;
    if (p.has("zdaily") && Z.daily) return Z.daily.startToday();
    return start({ mapId: p.get("zmap") || p.get("map") || "train", bot: p.has("zbot"), seed: p.has("seed") ? +p.get("seed") : undefined });
  }

  Z.client = { install: install, open: open, start: start, restart: restart, quit: quit, maps: maps, mapLabel: mapLabel, shopLabel: shopLabel, records: records,
    canSave: canSave, saveProgress: saveProgress, loadSave: loadSave, clearSave: clearSave, applySave: applySave, resumeSaved: resumeSaved, saveAndQuit: saveAndQuit,
    onMatchStart: onMatchStart, onMatchEnd: onMatchEnd, update: update, onMapChange: onMapChange, fromParams: fromParams,
    active: function () { return C.active; }, state: C };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
