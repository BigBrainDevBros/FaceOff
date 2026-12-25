/*
 * src/zombie/daily.js - daily challenge, sim side (pure, runs in Node too).
 * Everybody gets the same run on the same Beijing-time day (UTC+8, the day flips at
 * 00:00 Beijing time): train map, a seed from the date
 * and one modifier of the day. Mod offers at the big stations depend only on the
 * seed (perks.js), so they are the same for everybody as well.
 *   Z.daily.forDate("2026-11-28") -> { date, seed, map, mod }
 *   Z.daily.apply(sim, d)          -> sets the run multipliers in sim.state.zm
 */
(function (Z) {
  "use strict";
  var L = Z.lib.L;
  var MODS = [
    { id: "plain", name: L("平常日", "Plain day"), desc: L("没有额外规则", "No extra rules") },
    { id: "armor", name: L("铁皮日", "Tin day"), desc: L("僵尸血量 +25%，击杀奖励 +20%", "Zombie HP +25%, kill rewards +20%"), hpMul: 1.25, rewardMul: 1.2 },
    { id: "sprint", name: L("疾跑日", "Sprint day"), desc: L("僵尸速度 +12%", "Zombies 12% faster"), speedMul: 1.12 },
    { id: "lean", name: L("拮据日", "Lean day"), desc: L("击杀奖励 -20%，弹药掉落翻倍", "Kill rewards -20%, twice the ammo drops"), rewardMul: 0.8, dropMul: 2 },
    { id: "bloodmoon", name: L("血月", "Blood moon"), desc: L("僵尸更快但更脆：速度 +8%，血量 -15%", "Faster but frailer: speed +8%, HP -15%"), speedMul: 1.08, hpMul: 0.85 }
  ];

  var OFFSET = 8 * 3600 * 1000; // Beijing time, UTC+8, no daylight saving
  function beijingDate(t) { var d = new Date((t == null ? Date.now() : t) + OFFSET); return d.toISOString().slice(0, 10); }
  function forDate(date) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < date.length; i++) { h ^= date.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    var seed = Z.lib.hash32(h, 0xda11) % 1000000000;
    return { date: date, seed: seed, map: "train", mod: MODS[Z.lib.hash32(h, 0x30d) % MODS.length].id };
  }
  function mod(id) { for (var i = 0; i < MODS.length; i++) if (MODS[i].id === id) return MODS[i]; return MODS[0]; }
  function apply(sim, d) {
    var zm = sim.state.zm, m = mod(d.mod);
    zm.daily = { date: d.date, mod: m.id };
    zm.hpMul = m.hpMul || 1; zm.speedMul = m.speedMul || 1; zm.rewardMul = m.rewardMul || 1; zm.dropMul = m.dropMul || 1;
  }

  Z.daily = Object.assign(Z.daily || {}, { MODS: MODS, forDate: forDate, today: function (t) { return forDate(beijingDate(t)); }, beijingDate: beijingDate, mod: mod, apply: apply,
    onInit: function () { /* applied by the client at match start (Z.daily.apply) */ } });
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
