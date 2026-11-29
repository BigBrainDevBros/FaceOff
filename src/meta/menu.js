/*
 * src/meta/menu.js - main-menu additions: a one-line blurb beside every menu
 * entry, a small dock (shells and sign-in, wardrobe, tutorials, feedback) and the
 * first-visit offer to play the tutorial. The base menu is rebuilt by the game
 * whenever its page changes, so everything is (re)injected from a
 * MutationObserver and lives inside the main-menu view.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;
  var BLURB = {
    ranked: ["1v1 排位 · 先赢 9 回合 · 输赢算分", "Ranked 1v1 · first to 9 rounds"],
    lobby: ["打人机 · 1v1 或 3v3 · 四档难度 · 不计分", "Versus bots · 1v1 or 3v3 · four difficulties"],
    net: ["房间码约朋友 · 1v1 或 3v3", "Invite a friend with a room code"],
    zombie: ["守列车打僵尸 · 15 波 · 子弹要花钱 · 单人或带队友", "Hold the train · 15 waves · ammo costs money"],
    settings: ["灵敏度 · 画质 · 声音 · 语言", "Sensitivity · video · sound · language"],
    help: ["按键和规则一览", "Controls and rules"]
  };
  var asked = false;

  function blurbs(nav) {
    Array.prototype.forEach.call(nav.querySelectorAll(".nvb"), function (b) {
      var key = b.classList.contains("zb-nvb") ? "zombie" : b.dataset.act, t = BLURB[key], nb = b.querySelector(".nb");
      if (!t || !nb || b.classList.contains("pri") || b.querySelector(".fm-d")) return; // the big primary row has its line under the logo
      b.appendChild(M.el("i", "fm-d", M.esc(T(t[0], t[1]))));
    });
  }
  function dock(nav) {
    var host = nav.parentNode, d = host.querySelector(".fm-dock");
    if (!d) { d = M.el("div", "fm-dock clickable"); host.appendChild(d); d.addEventListener("click", click, true); }
    var can = M.wallet.canSign(), r = M.wallet.nextReward(), tb = M.data.tut.basic === "done";
    var html = "<button class='fm-chip' data-a='wardrobe'><b>" + M.data.shells + "</b> " + T("弹壳", "SHELLS") + "<i>" + T("衣柜", "WARDROBE") + "</i></button>" +
      "<button class='fm-chip" + (can ? " go" : "") + "' data-a='sign'>" + (can ? M.fmt(T("签到 +{n}", "SIGN IN +{n}"), { n: r.amount }) : M.fmt(T("已签到 · 连续 {n} 天", "SIGNED · DAY {n}"), { n: M.data.sign.streak })) + "</button>" +
      "<button class='fm-chip" + (tb ? "" : " go") + "' data-a='tutorial'>" + T("新手教程", "TUTORIAL") + (tb ? "<i>" + T("已完成", "DONE") + "</i>" : "") + "</button>" +
      "<button class='fm-chip' data-a='feedback'>" + T("反馈问题", "FEEDBACK") + "<i>F9</i></button>";
    if (d._html !== html) { d.innerHTML = html; d._html = html; }
  }
  function click(e) {
    var b = e.target.closest("button"); if (!b) return;
    e.stopPropagation(); e.preventDefault();
    var a = b.dataset.a;
    if (a === "sign") { M.wallet.signIn(); refresh(); }
    if (a === "wardrobe") M.skins.open();
    if (a === "feedback") M.feedback.open();
    if (a === "tutorial") offer(true);
  }
  // the tutorial chooser; `manual` = opened from the dock (otherwise the first-visit offer)
  function offer(manual) {
    var dlg = M.modal(
      "<h2>" + (manual ? T("新手教程", "Tutorials") : T("第一次来？", "First time here?")) + "<small>TUTORIAL</small></h2>" +
      "<p>" + T("基础教程会带你打一局简单的人机，边玩边教：移动、急停开枪、压枪、购买。大约 3 分钟，完成有 150 弹壳。", "The basic tutorial walks you through an easy bot match: movement, stop-and-shoot, spray control, buying. About 3 minutes, 150 shells on completion.") + "</p>" +
      "<p>" + T("僵尸模式有单独的教程，第一次进僵尸模式时会自动出现。", "Zombie mode has its own tutorial; it appears the first time you enter zombie mode.") + "</p>" +
      "<div class='fm-row'><button class='fm-btn pri' data-a='basic'>" + T("开始基础教程", "Start the basic tutorial") + "</button>" +
      (manual ? "<button class='fm-btn' data-a='zombie'>" + T("重看僵尸模式教程", "Replay the zombie tutorial") + "</button>" : "") +
      "<button class='fm-btn' data-a='no'>" + (manual ? T("关闭", "Close") : T("我会玩，跳过", "I know how to play")) + "</button></div>");
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      var a = b.dataset.a; dlg.close();
      if (a === "basic") M.tutor.startBasic();
      if (a === "zombie") { delete M.data.tut.zombie; M.save(); M.toast(T("好了，进僵尸模式就会重新出现", "Done: it will show again in zombie mode")); }
      if (a === "no" && !manual) { M.data.seen.offer = 1; M.save(); }
    });
  }
  function refresh() {
    var nav = document.querySelector(".fo-menu nav.mm");
    if (!nav) return;
    blurbs(nav); dock(nav);
    if (!asked && !M.data.tut.basic && !M.data.seen.offer && !(M.ctx && M.ctx.params && (M.ctx.params.has("auto") || M.ctx.params.has("zombie") || M.ctx.params.has("zbench") || M.ctx.params.has("zdaily") || M.ctx.params.has("manual")))) {
      asked = true; setTimeout(function () { if (document.querySelector(".fo-menu nav.mm") && !document.querySelector(".fm-veil")) offer(false); }, 600);
    }
  }
  M.menu = { refresh: refresh, offer: offer, BLURB: BLURB };
  M.register({ install: function (ctx) {
    var busy = false, raf = 0;
    function schedule() {
      if (busy || raf) return;
      if (ctx.game && ctx.game.inMatch && !(ctx.hud && ctx.hud.paused)) return;
      raf = requestAnimationFrame(function () {
        raf = 0; busy = true;
        try { refresh(); } finally { busy = false; }
      });
    }
    new MutationObserver(schedule).observe(ctx.ui, { childList: true, subtree: true });
    refresh();
  } });
})(typeof globalThis !== "undefined" ? globalThis : window);
