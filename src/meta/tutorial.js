/*
 * src/meta/tutorial.js - step-by-step tutorials shown while playing.
 *
 * The engine (M.tutor) shows one task at a time in a small box, watches the
 * game's own events and player state to see when the task is done, and moves on.
 * Two tutorials use it:
 *   - "basic": the general one, offered on the first visit and from the menu;
 *     it runs inside an ordinary practice match against the easy bot.
 *   - "zombie": defined in src/zombie/client/tutorial.js and started only the
 *     first time the player enters zombie mode.
 * F10 skips the current step, Shift+F10 closes the tutorial.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;
  var CSS = [
    ".fm-tut{position:fixed;left:18px;top:182px;z-index:60;width:372px;background:rgba(8,13,22,.9);border:2px solid #000;box-shadow:5px 5px 0 rgba(0,0,0,.45);color:#F2EBDC;padding:12px 14px 10px;pointer-events:none;font:14px/1.5 inherit}",
    ".fm-tut .hd{display:flex;align-items:baseline;gap:10px;font-weight:800;letter-spacing:.08em}.fm-tut .hd i{font-style:normal;color:#2FE0CF;font-size:12px;letter-spacing:.2em}",
    ".fm-tut .hd b{font-size:17px}.fm-tut p{margin:6px 0 8px;color:rgba(242,235,220,.86)}",
    ".fm-tut kbd{display:inline-block;min-width:18px;padding:0 6px;margin:0 2px;border:1px solid rgba(242,235,220,.6);border-bottom-width:2px;border-radius:3px;font:700 12px/18px ui-monospace,Menlo,monospace;text-align:center;color:#FFD166}",
    ".fm-tut .bar{height:4px;background:rgba(242,235,220,.16)}.fm-tut .bar i{display:block;height:100%;width:0;background:#2FE0CF;transition:width .15s linear}",
    ".fm-tut .ft{margin-top:7px;font-size:11px;letter-spacing:.08em;color:rgba(242,235,220,.45)}",
    ".fm-tut.ok{border-color:#2FE0CF}.fm-tut.ok .hd b{color:#2FE0CF}"
  ].join("");
  var S = null; // the running tutorial

  function keys(s) { return String(s).replace(/\[([^\]]+)\]/g, "<kbd>$1</kbd>"); }
  function draw() {
    if (!S) return;
    var st = S.def.steps[S.i], n = S.def.steps.length;
    S.box.className = "fm-tut" + (S.flash ? " ok" : "") + (S.box.classList.contains("side") ? " side" : "");
    // on a touch screen a step may carry its own wording (d[2] / d[3]) and the footer becomes two buttons
    var touch = M.touch && M.touch.active(), d = touch && st.d[2] ? T(st.d[2], st.d[3] || st.d[2]) : T(st.d[0], st.d[1]);
    S.box.innerHTML = "<div class='hd'><i>" + T("教学", "TUTORIAL") + " " + (S.i + 1) + "/" + n + "</i><b>" + M.esc(T(st.t[0], st.t[1])) + "</b></div>" +
      "<p>" + keys(M.esc(d)) + "</p><div class='bar'><i style='width:" + Math.round(Math.min(1, S.p) * 100) + "%'></i></div>" +
      "<div class='ft'>" + (touch ? "<button data-t='skip'>" + T("跳过这一步", "Skip step") + "</button><button data-t='close'>" + T("关闭教学", "Close") + "</button>"
        : keys(T("[F10] 跳过这一步 · [Shift]+[F10] 关闭教学", "[F10] skip this step · [Shift]+[F10] close the tutorial"))) + "</div>";
  }
  function bind() {
    if (!S) return;
    var ctx = M.ctx, ev = ctx && ctx.sim && ctx.sim.events; if (!ev || !ev.on || S.bound === ctx.sim) return;
    S.bound = ctx.sim;
    var names = {}, run = S;
    S.def.steps.forEach(function (st) { for (var k in (st.on || {})) names[k] = 1; });
    Object.keys(names).forEach(function (name) {
      ev.on(name, function (e) {
        if (S !== run || run.bound !== ctx.sim || run.wait > 0) return;
        var st = run.def.steps[run.i], fn = st.on && st.on[name]; if (!fn) return;
        var inc = 0; try { inc = fn(e || {}, run.mem, ctx) || 0; } catch (err) { inc = 0; }
        if (inc) { run.c += inc === true ? 1 : inc; run.p = run.c / (st.need || 1); if (run.p >= 1) done(); else draw(); }
      });
    });
  }
  function enter() {
    S.c = 0; S.p = 0; S.t = 0; S.flash = false; S.mem = {};
    var st = S.def.steps[S.i];
    if (st.enter) { try { st.enter(S.mem, M.ctx); } catch (e) {} }
    draw();
  }
  function done() {
    if (!S || S.wait > 0) return;
    S.p = 1; S.flash = true; S.wait = 0.9; M.sfx("buy_ok"); draw();
  }
  function next() {
    S.wait = 0; S.i++;
    if (S.i >= S.def.steps.length) return finish(true);
    enter();
  }
  function finish(completed) {
    var def = S.def;
    S.box.remove(); S = null;
    if (!completed) { if (!M.data.tut[def.id]) { M.data.tut[def.id] = "skipped"; M.save(); } return; }
    var first = M.data.tut[def.id] !== "done";
    M.data.tut[def.id] = "done"; M.save();
    M.toast(T("教学完成！", "Tutorial complete!"), 3200);
    if (first && def.reward && M.wallet) M.wallet.add(def.reward, T("完成教学", "tutorial finished"));
    if (def.onDone) { try { def.onDone(); } catch (e) {} }
  }
  function start(def) {
    if (S) finish(false);
    S = { def: def, i: 0, c: 0, p: 0, t: 0, wait: 0, flash: false, mem: {}, bound: null, box: M.el("div", "fm-tut") };
    document.body.appendChild(S.box);
    bind(); enter();
  }
  function update(dt, ctx) {
    if (!S) return;
    if (!ctx.game || !ctx.game.inMatch) { S.box.style.display = "none"; return; }
    S.box.style.display = "";
    if (S.def.mode && !S.def.mode(ctx)) { finish(false); return; } // left for another mode
    // touch screens are small: while a shop or panel is open the box moves out of its way
    if (M.touch && M.touch.active()) S.box.classList.toggle("side", !!(ctx.hud.buyOpen || document.querySelector(".zb-panel") || document.querySelector(".fm-veil")));
    bind();
    if (S.wait > 0) { S.wait -= dt; if (S.wait <= 0) next(); return; }
    var st = S.def.steps[S.i];
    S.t += dt;
    if (st.info) { S.p = S.t / st.info; if (S.p >= 1) return done(); draw(); return; }
    if (st.poll) {
      var v = 0; try { v = st.poll(ctx, S.mem, dt) || 0; } catch (e) { v = 0; }
      if (v) { S.c += v === true ? 1 : v; var p = S.c / (st.need || 1); if (Math.abs(p - S.p) > 0.02 || p >= 1) { S.p = p; if (p >= 1) return done(); draw(); } }
    }
  }
  function skip(close) {
    if (!S) return;
    if (close) { M.toast(T("教学已关闭，可以从主菜单重新开始", "Tutorial closed; restart it from the main menu")); finish(false); }
    else if (S.wait <= 0) { S.flash = false; next(); }
  }
  document.addEventListener("keydown", function (e) {
    if (e.code !== "F10" || !S) return;
    e.preventDefault(); e.stopPropagation();
    skip(e.shiftKey);
  }, true);
  function tapFooter(e) { // touch screens: the two footer buttons
    var b = e.target.closest ? e.target.closest("button[data-t]") : null; if (!b || !S || !S.box.contains(b)) return;
    e.preventDefault(); e.stopPropagation();
    skip(b.dataset.t === "close");
  }
  document.addEventListener("touchend", tapFooter, true);
  document.addEventListener("click", tapFooter, true);

  // ---- the basic tutorial --------------------------------------------------------
  function mine(e) { return e.playerId === M.localId(); }
  function speed() { var p = M.me(); return p && p.vel ? Math.hypot(p.vel[0], p.vel[2]) : 0; }
  var BASIC = {
    id: "basic", reward: 150,
    mode: function (ctx) { return ctx.gameMode !== "zombie"; },
    steps: [
      { t: ["移动", "Move"], d: ["[W][A][S][D] 走动，[空格] 跳。在场地里走一小圈。", "[W][A][S][D] to move, [Space] to jump. Walk around a little.", "左手在屏幕左半边按住拖动来移动：轻推是静步，推到底是跑。右手拖动右半边转视角。走一小圈。", "Drag on the left half to move: a light push walks quietly, a full push runs. Drag the right half to look. Walk around a little."], need: 8,
        poll: function (c, m) { var p = M.me(); if (!p) return 0; var d = m.x == null ? 0 : Math.hypot(p.pos[0] - m.x, p.pos[2] - m.z); m.x = p.pos[0]; m.z = p.pos[2]; return d < 2 ? d : 0; } },
      { t: ["开火", "Shoot"], d: ["移动鼠标瞄准，按住 [鼠标左键] 开火。打 3 发。", "Aim with the mouse, hold [LMB] to fire. Fire 3 shots.", "按住右下角的「开火」。按住的同时还能拖动它来跟枪。打 3 发。", "Hold FIRE at the bottom right. You can drag it while holding to keep tracking. Fire 3 shots."], need: 3,
        on: { "weapon:fire": function (e) { return mine(e) && !e.melee; } } },
      { t: ["急停再开枪", "Stop, then shoot"], d: ["这个游戏和 CS 一样：跑着打不准。松开方向键站稳，再开 3 枪。", "Like CS, you cannot hit while running. Let go of the movement keys, then fire 3 shots.", "这个游戏和 CS 一样：跑着打不准。左手松开摇杆站稳，再开 3 枪。", "Like CS, you cannot hit while running. Let go of the stick, then fire 3 shots."], need: 3,
        on: { "weapon:fire": function (e) { return mine(e) && !e.melee && speed() < 0.8; } } },
      { t: ["换弹", "Reload"], d: ["按 [R] 换弹。换弹时不能开枪，找掩体再换。", "Press [R] to reload. You cannot shoot while reloading, so do it behind cover.", "点「换弹」。换弹时不能开枪，找掩体再换。", "Tap RLD. You cannot shoot while reloading, so do it behind cover."],
        on: { "weapon:reloadStart": mine } },
      { t: ["压枪", "Control the spray"], d: ["连射时枪口会往上跳。按住 [鼠标左键] 连打 8 发，同时把鼠标慢慢往下拉。", "The muzzle climbs during a spray. Hold [LMB] for 8 shots while pulling the mouse down.", "连射时枪口会往上跳。按住「开火」连打 8 发，同时把手指慢慢往下拖。", "The muzzle climbs during a spray. Hold FIRE for 8 shots while dragging your finger down."], need: 8,
        on: { "weapon:fire": function (e) { return mine(e) && !e.melee && (e.shotIndex || 0) >= 1 ? 1 : 0; } } },
      { t: ["下蹲", "Crouch"], d: ["按住下蹲键（默认 [左Ctrl]）：更准，也更难被打中头。蹲 1 秒。", "Hold the crouch key ([Left Ctrl] by default): steadier aim and a smaller target. Crouch for 1 second.", "点「蹲」切换下蹲：更准，也更难被打中头。蹲 1 秒。", "Tap DUCK to toggle crouching: steadier aim and a smaller target. Crouch for 1 second."], need: 1,
        poll: function (c, m, dt) { var p = M.me(); return p && p.crouch ? dt : 0; } },
      { t: ["开镜", "Aim down sights"], d: ["按 [鼠标右键] 开镜或机瞄，远距离更准。", "Press [RMB] to aim down sights for long range.", "点「瞄准」开镜或机瞄，再点一次收回。远距离更准。", "Tap AIM to look down the sights, tap again to stop. Better at long range."],
        on: { "weapon:ads": function (e) { return mine(e) && e.on && !e.auto; } } },
      { t: ["切换武器", "Switch weapons"], d: ["[1] 主武器，[2] 手枪，[3] 刀，[4] 道具。切换 2 次。", "[1] primary, [2] pistol, [3] knife, [4] utility. Switch twice.", "右上角的 1 2 3 4：主武器、手枪、刀、道具。切换 2 次。", "The 1 2 3 4 buttons at the top right: primary, pistol, knife, utility. Switch twice."], need: 2,
        on: { "weapon:switch": mine } },
      { t: ["购买", "Buy"], d: ["每回合开始有购买时间。按 [B] 打开商店，买任意一样东西。钱靠击杀和回合结算来。", "Each round starts with buy time. Press [B] and buy anything. Money comes from kills and round results.", "每回合开始有购买时间，这时屏幕上方会出现「商店」按钮。点开买任意一样东西。钱靠击杀和回合结算来。", "Each round starts with buy time, when a SHOP button appears at the top. Open it and buy anything. Money comes from kills and round results."],
        on: { "eco:buy": mine } },
      { t: ["打中对手", "Hit the opponent"], d: ["找到对面的人机，打中他一次。爆头伤害高得多。", "Find the bot and hit it once. Headshots do far more damage."],
        on: { "player:damage": function (e) { return e.attacker === M.localId() && e.victim !== M.localId(); } } },
      { t: ["完成", "Done"], d: ["先赢 9 回合的人获胜。打完这局，或者按 [Esc] 回主菜单。僵尸模式有它自己的教学。", "First to 9 rounds wins. Finish this match or press [Esc] for the menu. Zombie mode has its own tutorial.", "先赢 9 回合的人获胜。打完这局，或者点上方的暂停键回主菜单。僵尸模式有它自己的教学。", "First to 9 rounds wins. Finish this match or tap the pause button for the menu. Zombie mode has its own tutorial."], info: 7 }
    ]
  };
  var pendingBasic = false;
  async function startBasic() {
    var c = M.ctx; if (!c || !c.game || !c.game.startMatch) return;
    pendingBasic = true;
    try {
      await c.game.startMatch({ mode: "1v1", gameMode: "classic", mapId: "range", difficulty: "easy" });
      if (c.modules.menu && c.modules.menu.hide) c.modules.menu.hide();
      c.hud.paused = false; c.input.state.enabled = true;
      try { c.input.requestLock(); } catch (e) { /* needs a click */ }
    } catch (e) { pendingBasic = false; console.error("[meta] tutorial start failed", e); M.toast(T("教学开局失败：", "Tutorial failed to start: ") + (e && e.message || e)); }
  }

  M.tutor = { start: start, stop: function () { if (S) finish(false); }, active: function () { return S ? S.def.id : null; }, startBasic: startBasic, BASIC: BASIC, state: function () { return S; } };
  M.register({
    install: function () { M.css(CSS); },
    onMatchStart: function (ctx) {
      if (pendingBasic && ctx.gameMode !== "zombie") { pendingBasic = false; start(BASIC); }
      else if (S) bind();
    },
    onMatchEnd: function () { if (S && S.def.id === "basic" && S.i >= S.def.steps.length - 1) finish(true); },
    update: update
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
