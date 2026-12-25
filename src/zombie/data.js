/*
 * src/zombie/data.js - zombie-mode data table.
 *
 * buildData(base) returns a shallow clone of the game's data table `Bi` with
 * zombie weapons (negev, p90), zombie head multipliers, the zombie economy and
 * the two zombie-only utilities (decoy, molotov). The global table is never
 * mutated; the clone is handed to the sim through ModeConfig.data (patch P12).
 * Recoil patterns of the existing guns are kept exactly as they are.
 */
(function (Z) {
  "use strict";
  var L = Z.lib.L;

  function cfg() { return Z.cfg; }

  function cloneWeapon(w) { return JSON.parse(JSON.stringify(w)); }

  var ITEM_NAMES = {
    usp: L("USP-S", "USP-S"), deagle: L("沙漠之鹰", "Desert Eagle"), elite: L("双枪", "Dual Berettas"), nova: L("泵动霰弹枪", "Pump Shotgun"), p90: L("P90", "P90"), ak47: L("AK-47", "AK-47"),
    negev: L("内格夫", "Negev"), awp: L("AWP", "AWP"), he: L("高爆手雷", "HE grenade"), flash: L("闪光弹", "Flashbang"),
    smoke: L("烟雾弹", "Smoke"), decoy: L("诱饵弹", "Decoy"), molotov: L("燃烧瓶", "Molotov"),
    revive: L("自救针", "Self-revive"), car: L("加挂车厢", "Extra carriage"),
    armor1: L("轻型护甲", "Light armour"), armor2: L("中型护甲", "Medium armour"), armor3: L("重型护甲", "Heavy armour")
  };

  function buildData(base) {
    var c = cfg(), wj = Z.weaponsJson || { weapons: {} };
    var weapons = {};
    for (var k in base.weapons) weapons[k] = base.weapons[k];
    // zombie-only guns
    for (var id in wj.weapons) {
      var w = cloneWeapon(wj.weapons[id]);
      delete w._notes;
      weapons[id] = w;
    }
    // head multipliers and per-mode tweaks: clone only the touched entries
    var hs = c.headshotMultipliers || {};
    for (var wid in hs) {
      if (!weapons[wid]) continue;
      if (weapons[wid].headMul === hs[wid]) continue;
      weapons[wid] = Object.assign({}, weapons[wid], { headMul: hs[wid] });
    }
    // per-gun zombie damage multiplier (negev 0.75; usp / ak47 make up for the lower head multiplier)
    for (var dw in c.weapons) {
      var dm = c.weapons[dw].damageMultiplier;
      if (!weapons[dw] || !dm || dm === 1) continue;
      weapons[dw] = Object.assign({}, weapons[dw], { zDamageMul: dm });
    }

    var utility = Object.assign({}, base.utility);
    var cu = c.utility;
    utility.decoy = { id: "decoy", name: "诱饵弹", fuse: cu.decoy.fuse };
    utility.molotov = { id: "molotov", name: "燃烧瓶", fuse: cu.molotov.fuse };

    var economy = Object.assign({}, base.economy, {
      startMoney: c.players.startMoney,
      maxMoney: c.players.maxMoney,
      utilityMaxTotal: cu.maxTotal,
      utilityMaxPerKind: 2,
      deathLoses: [],
      items: shopItems(base)
    });
    // aim punch from zombie hits is applied by Z.coop (armour tiers); the base damage path keeps
    // decaying it but adds nothing itself (perDamage 0) and must not clamp it below the zombie cap
    var match = base.match, mv = match && match.movement;
    if (mv && mv.aimPunch) {
      match = Object.assign({}, match, { movement: Object.assign({}, mv, { aimPunch: Object.assign({}, mv.aimPunch, { perDamage: 0, max: c.armor.punch.cap }) }) });
    }
    return Object.assign({}, base, { match: match, weapons: weapons, utility: utility, economy: economy, zombie: true });
  }

  // Shop catalogue (ids are also the buy-command strings).
  function shopItems() {
    var c = cfg(), out = [];
    var order = ["usp", "elite", "nova", "p90", "ak47", "negev", "awp"];
    order.forEach(function (id) {
      var w = c.weapons[id];
      var pistol = id === "elite" || id === "deagle";
      if (id !== "usp") out.push({ id: id, kind: pistol ? "secondary" : "primary", group: pistol ? "pistol" : "gun", price: w.price, weapon: id });
      out.push({ id: "am_" + id, kind: "ammo", group: "ammo", price: w.magazinePrice, weapon: id, rounds: w.magazineRounds });
    });
    ["he", "flash", "smoke", "decoy", "molotov"].forEach(function (id) {
      out.push({ id: id, kind: "utility", group: "utility", price: c.utility[id].price });
    });
    for (var t = 1; t < c.armor.tiers.length; t++) {
      var at = c.armor.tiers[t];
      out.push({ id: at.id, kind: "armor", group: "gear", price: at.price, tier: t });
    }
    out.push({ id: "revive", kind: "revive", group: "gear", price: c.selfRevive.price, soloOnly: true });
    return out;
  }

  Z.data = { buildData: buildData, shopItems: shopItems, ITEM_NAMES: ITEM_NAMES };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
