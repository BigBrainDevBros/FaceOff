/*
 * src/zombie/course.js - the two tutorials as a course on the training camp.
 *
 * A course is a list of stages. Each stage has a task (walk to the pad, kill the
 * dummies, buy something); when it is done the next stage starts and, where the
 * stage says so, a door opens. Nothing here is a match: no waves, no timer, no
 * score, and the player cannot die. The course runs inside the zombie mode
 * machinery (mode.js hands match() to it when the map layout has `course`),
 * which is why the basic tutorial lives here too.
 *
 *   Z.course.pending = "basic" | "zombie"   chosen before the match starts
 *   sim.state.zm.course = { kind, stage, c, t, done }
 * Stage fields:
 *   t, d      title and text [zh, en]; d may carry touch wording as [zh, en, zhTouch, enTouch]
 *   need      how many counted events finish the stage (default 1)
 *   on        { eventName: fn(e, sim, cs, p) -> count }   sim events
 *   poll      fn(sim, cs, p, dt) -> count                 every tick
 *   info      seconds: the stage is only something to read
 *   enter     fn(sim, cs, p)   when the stage starts
 *   open      gate numbers opened when the stage is done
 *   combat    zombies may hurt the player during this stage
 * Events: course:start {kind, stages}, course:stage {kind, stage, prev}, course:done {kind}.
 */
(function (Z) {
  "use strict";
  var lib = Z.lib;

  function lay(sim) { var l = sim._zr && sim._zr.layout; return l && l.course ? l : null; }
  function me(e, p) { return e.playerId === p.id || e.by === p.id; }
  function item(sim, id) { var its = sim.data.economy.items; for (var i = 0; i < its.length; i++) if (its[i].id === id) return its[i]; return {}; }
  function held(p) { return p.slot === "primary" ? p.inv.primary : p.slot === "secondary" ? p.inv.secondary : null; }
  function alive(sim) { var n = 0, en = sim.state.enemies; for (var i = 0; i < en.length; i++) if (en[i].st !== "dead") n++; return n; }

  // a dummy is a zombie that never walks or attacks; hold 2 = it paces left and right
  function dummy(sim, x, z, o) {
    o = o || {};
    var d = Z.zombies.spawn(sim, "normal", { id: "dummy", pos: [x, 0.01, z], yaw: Math.PI, kind: "rear" });
    d.pos[0] = x; d.pos[2] = z; d.yaw = Math.PI; d.hold = o.move ? 2 : 1; d.bx = x; d.t0 = sim.state.time;
    d.st = "walk"; d.t = sim.state.time;
    if (o.hp) { d.hp = o.hp; d.max = o.hp; }
    return d;
  }
  function dummies(sim, list, o) { list.forEach(function (q) { dummy(sim, q[0], q[1], o); }); }
  function clearEnemies(sim) { sim.state.enemies.length = 0; sim.state.zm.alive = 0; sim.state.zm.queue.length = 0; }
  function ammo(sim, p, wid, mag, reserve) {
    var a = p.ammo[wid]; if (!a) return;
    if (mag != null) a.mag = mag;
    if (reserve != null) a.reserve = reserve;
  }
  function fillAll(sim, p) {
    ["primary", "secondary"].forEach(function (s) {
      var w = p.inv[s]; if (!w || !p.ammo[w]) return;
      var c = Z.cfg.weapons[w], m = sim.data.weapons[w].mag;
      p.ammo[w].mag = m; p.ammo[w].reserve = Math.max(p.ammo[w].reserve, c ? c.magazineRounds * 2 : m * 2);
    });
  }
  // the basic course is about handling, not about counting bullets: never leave the player dry
  function keepAmmo(sim, p) {
    var w = held(p), a = w && p.ammo[w];
    if (a && a.mag + a.reserve <= 0) a.reserve = (Z.cfg.weapons[w] ? Z.cfg.weapons[w].magazineRounds : sim.data.weapons[w].mag) * 2;
  }

  // ---- basic course ----------------------------------------------------------------
  var BASIC = [
    { id: "move", t: ["移动", "Move"], open: [0],
      d: ["[W][A][S][D] 走动，鼠标转视角。走到前面发光的地板上。", "[W][A][S][D] to move, mouse to look. Walk onto the glowing pad ahead.",
        "左手在屏幕左半边按住拖动来移动：轻推是静步，推到底是跑。右手拖动右半边转视角。走到前面发光的地板上。", "Drag on the left half to move: a light push walks quietly, a full push runs. Drag the right half to look. Walk onto the glowing pad ahead."],
      prog: function (sim, cs, p) { var L = lay(sim); return 1 - Math.min(1, Math.max(0, (p.pos[2] - L.pad[1]) / 7.6)); },
      poll: function (sim, cs, p) { var L = lay(sim); return Math.abs(p.pos[0] - L.pad[0]) < 1.5 && Math.abs(p.pos[2] - L.pad[1]) < 1.1; } },
    { id: "jump", t: ["跳", "Jump"],
      d: ["进门，前面有一道矮墙。跑过去按 [空格] 跳过它。", "Go through the door. Run at the low wall and press [Space] to jump over it.",
        "进门，前面有一道矮墙。跑过去点「跳」跳过它。", "Go through the door. Run at the low wall and tap JUMP to get over it."],
      poll: function (sim, cs, p) { return p.pos[2] < lay(sim).low.z - 0.7; } },
    { id: "crouch", t: ["下蹲", "Crouch"], open: [1],
      d: ["横梁太低，站着过不去。按住下蹲键（默认 [左Ctrl]）钻过去。蹲着打枪更准，头也更难被打中。", "The beam is too low to walk under. Hold crouch ([Left Ctrl] by default) and go under. Crouching also steadies your aim and makes your head harder to hit.",
        "横梁太低，站着过不去。点「蹲」蹲下钻过去，过去后再点一次站起来。蹲着打枪更准，头也更难被打中。", "The beam is too low to walk under. Tap DUCK to crouch and go under, then tap it again to stand. Crouching also steadies your aim and makes your head harder to hit."],
      poll: function (sim, cs, p) { return p.pos[2] < lay(sim).beam.z - 0.9; } },
    { id: "shoot", t: ["站稳再开枪", "Stop, then shoot"], need: 3,
      d: ["靶场尽头站着 3 个假人。这个游戏和 CS 一样：跑着打不准。松开方向键站稳，用 [鼠标左键] 把它们打倒。打头伤害高得多。", "Three dummies stand at the end of the range. Like CS, you cannot hit while running: let go of the movement keys, then shoot them down with [LMB]. Headshots do far more damage.",
        "靶场尽头站着 3 个假人。这个游戏和 CS 一样：跑着打不准。左手松开摇杆站稳，按住右下角的「开火」把它们打倒，按住时还能拖动它来跟枪。打头伤害高得多。", "Three dummies stand at the end of the range. Like CS, you cannot hit while running: let go of the stick, then hold FIRE to shoot them down. You can drag FIRE while holding it to keep aiming. Headshots do far more damage."],
      enter: function (sim, cs, p) { dummies(sim, lay(sim).rangeDummies); ammo(sim, p, "usp", sim.data.weapons.usp.mag, 60); },
      on: { "zombie:death": function (e, sim, cs, p) { return me(e, p); } },
      poll: function (sim, cs, p) { keepAmmo(sim, p); return 0; } },
    { id: "reload", t: ["换弹", "Reload"],
      d: ["按 [R] 换弹。换弹时不能开枪，实战里要先找掩体再换。", "Press [R] to reload. You cannot shoot while reloading, so in a real fight get behind cover first.",
        "点「换弹」。换弹时不能开枪，实战里要先找掩体再换。", "Tap RLD. You cannot shoot while reloading, so in a real fight get behind cover first."],
      enter: function (sim, cs, p) { var w = held(p) || "usp", a = p.ammo[w]; if (a) { a.mag = Math.min(a.mag, 4); a.reserve = Math.max(a.reserve, 36); } },
      on: { "weapon:reloadStart": function (e, sim, cs, p) { return me(e, p); } } },
    { id: "spray", t: ["压枪", "Control the spray"], need: 8,
      d: ["给你一把 AK-47。连射时枪口会往上跳：对着远处的墙按住 [鼠标左键] 连打 8 发，同时把鼠标慢慢往下拉，看弹孔能不能聚在一起。", "Here is an AK-47. The muzzle climbs during a spray: aim at the far wall, hold [LMB] for 8 shots and pull the mouse down slowly. Try to keep the bullet holes together.",
        "给你一把 AK-47。连射时枪口会往上跳：对着远处的墙按住「开火」连打 8 发，同时把手指慢慢往下拖，看弹孔能不能聚在一起。", "Here is an AK-47. The muzzle climbs during a spray: aim at the far wall, hold FIRE for 8 shots and drag your finger down slowly. Try to keep the bullet holes together."],
      enter: function (sim, cs, p) {
        if (p.inv.primary !== "ak47") { if (p.inv.primary) sim._fo.take(p, "primary"); sim._fo.give(p, "ak47", { mag: sim.data.weapons.ak47.mag, reserve: 90 }); }
        p.slot = "primary";
      },
      on: { "weapon:fire": function (e, sim, cs, p) { return me(e, p) && e.weapon !== "knife" && (e.shotIndex || 0) >= 1; } },
      poll: function (sim, cs, p) { keepAmmo(sim, p); return 0; } },
    { id: "ads", t: ["开镜", "Aim down sights"],
      d: ["按 [鼠标右键] 开镜或机瞄，远距离更准。", "Press [RMB] to aim down sights. It is steadier at long range.",
        "点「瞄准」开镜或机瞄，再点一次收回。远距离更准。", "Tap AIM to look down the sights, tap again to stop. It is steadier at long range."],
      on: { "weapon:ads": function (e, sim, cs, p) { return me(e, p) && e.on && !e.auto; } } },
    { id: "switch", t: ["切换武器", "Switch weapons"], need: 2, open: [2],
      d: ["[1] 主武器，[2] 手枪，[3] 刀，[4] 道具。拿刀跑得最快。切换 2 次。", "[1] primary, [2] pistol, [3] knife, [4] utility. You run fastest with the knife out. Switch twice.",
        "右上角的 1 2 3 4：主武器、手枪、刀、道具。拿刀跑得最快。切换 2 次。", "The 1 2 3 4 buttons at the top right: primary, pistol, knife, utility. You run fastest with the knife out. Switch twice."],
      on: { "weapon:switch": function (e, sim, cs, p) { return me(e, p); } } },
    { id: "buy", t: ["购买", "Buy"], open: [3],
      d: ["进商店间。对局里每回合开头有一小段购买时间，按 [B] 打开商店。给了你一些钱，买任意一样东西。钱靠击杀和回合结算来。", "Enter the shop room. In a match every round starts with a short buy time; press [B] to open the shop. You have some money: buy anything. Money comes from kills and round results.",
        "进商店间。对局里每回合开头有一小段购买时间，这时右上角会出现「商店」按钮。给了你一些钱，点开买任意一样东西。钱靠击杀和回合结算来。", "Enter the shop room. In a match every round starts with a short buy time, and a SHOP button appears at the top right. You have some money: open it and buy anything. Money comes from kills and round results."],
      enter: function (sim, cs, p) { p.money = Math.max(p.money, 2000); },
      on: { "eco:buy": function (e, sim, cs, p) { return me(e, p) && String(e.item).charAt(0) !== "!"; } },
      leave: function (sim, cs, p) { fillAll(sim, p); } },
    { id: "exam", t: ["毕业考：移动靶", "Final: a moving target"],
      d: ["进最后一间。真人不会站着让你打：把那个来回走的假人打倒。等它走到头转身的那一下最好打。", "Enter the last room. Real players do not stand still: take down the dummy that paces left and right. It is easiest to hit when it turns around.",
        "进最后一间。真人不会站着让你打：把那个来回走的假人打倒。等它走到头转身的那一下最好打。", "Enter the last room. Real players do not stand still: take down the dummy that paces left and right. It is easiest to hit when it turns around."],
      enter: function (sim, cs, p) { dummy(sim, 0, lay(sim).arenaLine, { move: true, hp: 160 }); fillAll(sim, p); },
      on: { "zombie:death": function (e, sim, cs, p) { return me(e, p); } },
      poll: function (sim, cs, p) { keepAmmo(sim, p); return 0; } },
    { id: "done", t: ["教学完成", "Tutorial complete"], info: 7,
      d: ["就这些。1v1 里先赢 9 回合的人获胜。马上回到主菜单：去打一局人机试试，僵尸模式有它自己的训练课。", "That is all. In 1v1 the first to 9 rounds wins. Back to the menu in a moment: try a bot match next. Zombie mode has its own training course."] }
  ];

  // ---- zombie course ---------------------------------------------------------------
  var FINAL = 5;
  var ZOMBIE = [
    { id: "ammo", t: ["子弹要花钱", "Ammo costs money"], open: [3],
      d: ["僵尸模式的枪不送子弹，你的手枪只剩一个弹匣。这里是商店：按 [B] 打开，买一个手枪弹匣。正式开打后，商店只在每波之间的休息时间开门。", "Guns come without ammo in zombie mode and your pistol has one magazine left. This is the shop: press [B] and buy a pistol magazine. In a real run the shop is open only in the break between waves.",
        "僵尸模式的枪不送子弹，你的手枪只剩一个弹匣。这里是商店：点右上角的「商店」，买一个手枪弹匣。正式开打后，商店只在每波之间的休息时间开门。", "Guns come without ammo in zombie mode and your pistol has one magazine left. This is the shop: tap SHOP at the top right and buy a pistol magazine. In a real run the shop is open only in the break between waves."],
      enter: function (sim, cs, p) { p.money = Math.max(p.money, 300); },
      on: { "eco:buy": function (e, sim, cs, p) { return me(e, p) && item(sim, e.item).kind === "ammo"; } } },
    { id: "kill", t: ["每只都给钱", "Every kill pays"], need: 3,
      d: ["门开了。隔壁站着 3 个不会动的僵尸假人，打倒它们。每打倒一只都给钱，钱就是你的子弹。", "The door is open. Three zombie dummies stand next door; they do not move. Shoot them down. Every kill pays, and money is your ammo.",
        "门开了。隔壁站着 3 个不会动的僵尸假人，打倒它们。每打倒一只都给钱，钱就是你的子弹。", "The door is open. Three zombie dummies stand next door; they do not move. Shoot them down. Every kill pays, and money is your ammo."],
      enter: function (sim, cs, p) { dummies(sim, lay(sim).arenaDummies); },
      on: { "zombie:death": function (e, sim, cs, p) { return me(e, p); } },
      poll: broke },
    { id: "head", t: ["瞄头省子弹", "Headshots save ammo"],
      d: ["又来了几个。爆头伤害高，奖励也更多：子弹是你自己买的，打得准就是省钱。爆头打倒 1 只。", "Here are a few more. Headshots hit harder and pay more: you paid for those bullets, so accuracy is money. Get 1 headshot kill."],
      enter: function (sim, cs, p) { dummies(sim, lay(sim).arenaDummies); },
      on: { "zombie:death": function (e, sim, cs, p) { return me(e, p) && e.headshot; } },
      poll: function (sim, cs, p) { broke(sim, cs, p); if (!alive(sim)) dummies(sim, lay(sim).arenaDummies); return 0; } },
    { id: "knife", t: ["刀砍头秒杀", "Knife headshots kill"],
      d: ["没子弹也不是死路。按 [3] 拿刀，走到假人面前对着头砍：刀砍中头直接秒杀任何僵尸，刀杀的奖励还翻倍。用刀打倒 1 只。", "Out of ammo is not the end. Press [3] for the knife, walk up to a dummy and strike its head: a knife hit to the head kills any zombie outright, and knife kills pay double. Get 1 knife kill.",
        "没子弹也不是死路。点右上角的「3」拿刀，走到假人面前对着头砍：刀砍中头直接秒杀任何僵尸，刀杀的奖励还翻倍。用刀打倒 1 只。", "Out of ammo is not the end. Tap 3 at the top right for the knife, walk up to a dummy and strike its head: a knife hit to the head kills any zombie outright, and knife kills pay double. Get 1 knife kill."],
      enter: function (sim, cs, p) { clearEnemies(sim); dummies(sim, lay(sim).arenaDummies); },
      on: { "zombie:death": function (e, sim, cs, p) { return me(e, p) && e.weapon === "knife"; } },
      poll: function (sim, cs, p) { if (!alive(sim)) dummies(sim, lay(sim).arenaDummies); return 0; } },
    { id: "gun", t: ["买一把主武器", "Buy a primary weapon"],
      d: ["回商店间，买一把主武器。P90 便宜、弹匣大；AK-47 伤害高；内格夫一个弹匣 300 发，最适合扫一群。", "Go back to the shop room and buy a primary weapon. The P90 is cheap with a big magazine, the AK-47 hits hard, and the Negev holds 300 rounds, the best for mowing down a crowd."],
      enter: function (sim, cs, p) { clearEnemies(sim); p.money = Math.max(p.money, 1500); },
      on: { "eco:buy": function (e, sim, cs, p) { return me(e, p) && item(sim, e.item).kind === "primary"; } } },
    { id: "mag", t: ["新枪是空的", "New guns are empty"],
      d: ["新买的枪里没有子弹。在商店里给它买一个弹匣。之后子弹不够时，按 [H] 可以直接给手上的枪补弹；按 [I] 打开军火库，可以多存几把枪轮着用。", "A new gun comes empty. Buy a magazine for it in the shop. Later, [H] tops up the gun in your hands, and [I] opens the stash, where you can keep several guns and swap between them.",
        "新买的枪里没有子弹。在商店里给它买一个弹匣。商店里还有「军火库」，可以多存几把枪轮着用。", "A new gun comes empty. Buy a magazine for it in the shop. The shop also has a stash, where you can keep several guns and swap between them."],
      enter: function (sim, cs, p) { p.money = Math.max(p.money, 600); },
      on: { "eco:buy": function (e, sim, cs, p) { var it = item(sim, e.item); return me(e, p) && it.kind === "ammo" && it.weapon === p.inv.primary; } } },
    { id: "fight", t: ["毕业考：守住", "Final: hold them off"], need: FINAL, combat: true,
      d: ["回到实战间。这次是 " + FINAL + " 只真的僵尸，从尽头的卷帘门出来，会走过来打你。被贴脸就往后退，停一下再开枪。全部打倒。", "Go back to the arena. This time " + FINAL + " real zombies come out of the shutter at the far end and walk at you. If they get close, back up, stop, then fire. Kill them all."],
      enter: function (sim, cs, p) {
        var zm = sim.state.zm; clearEnemies(sim);
        zm.speedMul = 0.6; cs.left = FINAL; cs.next = sim.state.time + 2.5; p.hp = 100;
      },
      on: { "zombie:death": function (e, sim, cs, p) { return me(e, p); } },
      poll: function (sim, cs, p) {
        var st = sim.state, L = lay(sim);
        if (cs.left > 0 && st.time >= cs.next && alive(sim) < 3) {
          var z = Z.zombies.spawn(sim, "normal", L.entries[cs.left % L.entries.length]);
          z.hp = z.max = 60; cs.left--; cs.next = st.time + 2.2;
        }
        broke(sim, cs, p);
        return 0;
      },
      leave: function (sim) { sim.state.zm.speedMul = 1; } },
    { id: "done", t: ["可以上车了", "Ready for the train"], info: 12,
      d: ["正式开打是在一列火车上：僵尸从车尾上来，一共 15 波。守不住时走到车厢连接处按住 [E] 拉杆，可以甩掉最后一节车厢（全程 3 次）。第 5、10、15 波前是大站，能三选一拿一个改装，这几波有 Boss。商店里还卖护甲。",
        "The real thing is on a train: zombies climb in from the rear, 15 waves in all. When overrun, hold [E] at a coupling to drop the last car (3 times per run). Before waves 5, 10 and 15 you pick one of three mods, and those waves have a boss. The shop sells armour too.",
        "正式开打是在一列火车上：僵尸从车尾上来，一共 15 波。守不住时走到车厢连接处按住「拾取」拉杆，可以甩掉最后一节车厢（全程 3 次）。第 5、10、15 波前是大站，能三选一拿一个改装，这几波有 Boss。商店里还卖护甲。",
        "The real thing is on a train: zombies climb in from the rear, 15 waves in all. When overrun, hold USE at a coupling to drop the last car (3 times per run). Before waves 5, 10 and 15 you pick one of three mods, and those waves have a boss. The shop sells armour too."] }
  ];
  // in the zombie course ammo is bought, but a player with no bullets and no money must not be stuck
  function broke(sim, cs, p) {
    var n = 0;
    ["primary", "secondary"].forEach(function (s) { var w = p.inv[s], a = w && p.ammo[w]; if (a) n += a.mag + a.reserve; });
    if (n <= 0 && p.money < 60) p.money = 60;
    return 0;
  }
  var KINDS = { basic: BASIC, zombie: ZOMBIE };

  // ---- machine ---------------------------------------------------------------------
  function stages(sim) { var cs = sim.state.zm.course; return KINDS[cs.kind]; }
  function player(sim) { return sim.state.players[0]; }
  function setGate(sim, k, open) {
    var L = lay(sim), g = L.gates[k], cs = sim.state.zm.course; if (!g) return;
    sim.world.setDynamicEnabled(g.id, !open);
    cs.gates[k] = open ? 1 : 0;
  }
  function init(sim) {
    var L = lay(sim); if (!L) return false;
    var st = sim.state, w = sim.world, kind = KINDS[Z.course.pending] ? Z.course.pending : "basic";
    st.zm.course = { kind: kind, stage: -1, c: 0, t: 0, done: false, gates: [0, 0, 0, 0] };
    if (!w._zcGates) w._zcGates = {};
    L.gates.forEach(function (g) {
      if (!w._zcGates[g.id]) { w.addDynamicBox(g.id, g.min, g.max, "metal"); w._zcGates[g.id] = true; }
      w.setDynamicEnabled(g.id, true);
    });
    // one listener per event name used by any stage
    var names = {};
    KINDS[kind].forEach(function (s) { for (var k in (s.on || {})) names[k] = 1; });
    Object.keys(names).forEach(function (name) {
      sim.events.on(name, function (e) {
        var cs = st.zm.course; if (!cs || cs.done || cs.stage < 0) return;
        var s = KINDS[cs.kind][cs.stage], fn = s && s.on && s.on[name]; if (!fn) return;
        var n = fn(e || {}, sim, cs, player(sim));
        if (n) cs.c += n === true ? 1 : n;
      });
    });
    return true;
  }
  function begin(sim) { // first tick: kit and start position
    var st = sim.state, cs = st.zm.course, p = player(sim), L = lay(sim);
    if (!p.inv.secondary) sim._fo.give(p, "usp", { mag: sim.data.weapons.usp.mag, reserve: 0 });
    p.slot = "secondary";
    if (cs.kind === "zombie") {
      p.pos[0] = L.shopStart[0]; p.pos[1] = L.shopStart[1]; p.pos[2] = L.shopStart[2]; p.vel[0] = p.vel[1] = p.vel[2] = 0;
      p.money = 300;
    } else {
      ammo(sim, p, "usp", null, 60); p.money = 0;
    }
    st.match.phase = "intermission"; st.match.timeLeft = 0; st.match.round = 0;
    sim._fo.emit("round:phase", { phase: "intermission", round: 0, duration: 0 });
    sim._fo.emit("course:start", { kind: cs.kind, stages: KINDS[cs.kind].length });
    go(sim, 0);
  }
  function go(sim, n) {
    var st = sim.state, cs = st.zm.course, list = stages(sim), p = player(sim), prev = cs.stage, old = list[prev];
    if (old) {
      (old.open || []).forEach(function (k) { setGate(sim, k, true); });
      if (old.leave) old.leave(sim, cs, p);
    }
    if (n >= list.length) {
      cs.stage = list.length; cs.done = true; st.match.phase = "intermission";
      sim._fo.emit("course:done", { kind: cs.kind });
      return;
    }
    cs.stage = n; cs.c = 0; cs.t = 0;
    var s = list[n];
    st.match.phase = s.combat ? "combat" : "intermission";
    if (s.enter) s.enter(sim, cs, p);
    sim._fo.emit("course:stage", { kind: cs.kind, stage: n, prev: prev, id: s.id });
  }
  // replaces Z.waves.match on the camp
  function match(sim) {
    var st = sim.state, cs = st.zm.course, ev = [];
    if (!cs || cs.done) return ev;
    if (cs.stage < 0) { begin(sim); return ev; }
    var s = stages(sim)[cs.stage], p = player(sim), dt = sim.dt;
    cs.t += dt; st.match.timeLeft = 0;
    // nobody fails a lesson
    if (p.alive && p.hp < 35) p.hp = 35;
    if (s.poll) { var n = s.poll(sim, cs, p, dt); if (n) cs.c += n === true ? 1 : n; }
    if (s.info ? cs.t >= s.info : cs.c >= (s.need || 1)) go(sim, cs.stage + 1);
    return ev;
  }
  // skip the current stage (F10 / the Skip button); solo only, so the client may call it directly
  function skip(sim) {
    var cs = sim.state.zm && sim.state.zm.course; if (!cs || cs.done || cs.stage < 0) return;
    go(sim, cs.stage + 1);
  }
  function progress(sim) {
    var cs = sim.state.zm && sim.state.zm.course; if (!cs) return 0;
    if (cs.done) return 1;
    var s = stages(sim)[cs.stage]; if (!s) return 0;
    if (s.info) return Math.min(1, cs.t / s.info);
    if (s.prog) return s.prog(sim, cs, player(sim));
    return Math.min(1, cs.c / (s.need || 1));
  }

  Z.course = { KINDS: KINDS, pending: null, init: init, match: match, skip: skip, progress: progress, active: function (sim) { return !!(sim && sim.state.zm && sim.state.zm.course); }, dummy: dummy };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
