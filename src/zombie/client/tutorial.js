/*
 * src/zombie/client/tutorial.js - the zombie-mode tutorial.
 * It runs on the engine in src/meta/tutorial.js and starts by itself the first
 * time a player begins a zombie run (never in the benchmark, the daily challenge
 * or for a guest in an online game). It can be replayed from the main-menu
 * tutorial chooser.
 */
(function (Z) {
  "use strict";
  var L = Z.lib.L;
  function M() { return globalThis._foM; }
  function mine(e) { var m = M(); return e.playerId === m.localId() || e.by === m.localId(); }
  function item(e) {
    try {
      var its = Z.ctx.sim.data.economy.items, i;
      if (!Array.isArray(its)) return its[e.item] || {};
      for (i = 0; i < its.length; i++) if (its[i].id === e.item) return its[i];
    } catch (x) {}
    return {};
  }
  var DEF = {
    id: "zombie", reward: 150,
    mode: function (ctx) { return ctx.gameMode === "zombie"; },
    steps: [
      { t: ["子弹要花钱", "Ammo costs money"], d: ["这里的枪不送子弹。列车停在站台时（屏幕上有购买时间倒计时）按 [B] 打开商店，买一个弹匣。起手手枪每波会免费送一个。", "Guns come without ammo here. While the train is at a station (the buy timer is showing) press [B] and buy a magazine. Your starting pistol gets one free magazine per wave.", "这里的枪不送子弹。列车停在站台时屏幕上方会出现「商店」按钮，点开买一个弹匣。起手手枪每波会免费送一个。", "Guns come without ammo here. While the train is at a station a SHOP button appears at the top: open it and buy a magazine. Your starting pistol gets one free magazine per wave."],
        on: { "eco:buy": function (e) { return mine(e) && item(e).kind === "ammo"; } } },
      { t: ["守住车厢", "Hold the car"], d: ["发车后僵尸从车尾上来，入口会亮红灯预警。打死 3 只。每只都给钱。", "After departure zombies climb in from the rear; entrances flash red first. Kill 3. Every kill pays."], need: 3,
        on: { "zombie:death": mine } },
      { t: ["瞄头省子弹", "Headshots save ammo"], d: ["爆头伤害高，奖励也更多。子弹是你自己买的，打得准就是省钱。爆头击杀 1 只。", "Headshots hit harder and pay more. You paid for those bullets, so accuracy is money. Get 1 headshot kill."],
        on: { "zombie:death": function (e) { return mine(e) && e.headshot; } } },
      { t: ["退着打与爆头刀杀", "Back up & knife headshots"], d: ["被贴脸就往后退，停一下再开枪。所有枪械均可穿透多名僵尸（内格夫和 AWP 穿透最强）；小刀劈中头部可直接秒杀任意僵尸，刀杀奖励翻倍。", "If they get close, back up, stop, then fire. All firearms pierce multiple zombies (Negev and AWP pierce deepest); a knife strike to the head instantly kills any zombie and pays double."], info: 9 },
      { t: ["清场进站", "Clear the wave"], d: ["把这一波清完，列车就会进站，商店重新开门，并自动保存进站存档。", "Clear this wave and the train pulls into a station, reopening the shop and auto-saving your checkpoint."],
        on: { "zombie:clear": function () { return true; } } },
      { t: ["军械车厢与军火库", "Armory car & stash"], d: ["在军械车厢内可按 [I] 打开军火库囤放多把武器和备弹，按 [Q] 快速轮换武器，按 [H] 快捷补充或购买弹药。买一把主武器试试。", "Inside the Armory car, press [I] to manage your Armory Stash, [Q] to quick-switch stored guns, and [H] to refill or quick-buy ammo. Buy a primary weapon."],
        on: { "eco:buy": function (e) { return mine(e) && item(e).kind === "primary"; } } },
      { t: ["护甲", "Armour"], d: ["商店的装备栏里有三级护甲：减伤，而且被打时枪口不会跳那么高。没护甲挨一下，准星会被打飞。", "The gear row sells three armour tiers: less damage, and hits kick your aim far less. Without armour one hit throws your crosshair off."], info: 9 },
      { t: ["守不住就脱钩", "Decouple when overrun"], d: ["走到车厢连接处按住 [E] 拉杆 3 秒，甩掉最后一节车厢和上面的僵尸。全程只有 3 次，那节车厢里囤的枪也会一起丢。", "At a coupling hold [E] for 3 seconds to drop the last car and every zombie on it. Three uses per run, and guns stored in that car are lost.", "走到车厢连接处按住「拾取」3 秒拉杆，甩掉最后一节车厢和上面的僵尸。全程只有 3 次，那节车厢里囤的枪也会一起丢。", "At a coupling hold USE for 3 seconds to drop the last car and every zombie on it. Three uses per run, and guns stored in that car are lost."], info: 10 },
      { t: ["大站和 Boss", "Big stations and bosses"], d: ["第 5、10、15 波前是大站，可以三选一拿一个改装。这几波有 Boss：AWP 对它和重甲是数倍伤害。打完 15 波通关。", "Before waves 5, 10 and 15 you pick one of three mods. Those waves have a boss: the AWP does several times its damage to bosses and armoured zombies. Clear wave 15 to win."], info: 10 }
    ]
  };
  function maybeStart(run) {
    var m = M(); if (!m || !m.tutor || !m.data) return;
    if (m.data.tut.zombie === "done" || m.data.tut.zombie === "skipped") return;
    if (run && (run.daily || run.bench)) return;
    var c = Z.ctx; if (c && c.params && (c.params.has("zbench") || c.params.has("zbot"))) return;
    if (m.tutor.active() === "zombie") return;
    m.tutor.start(DEF);
  }
  Z.tutorial = { DEF: DEF, maybeStart: maybeStart };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
