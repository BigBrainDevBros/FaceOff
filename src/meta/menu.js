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
    ranked: ["1v1 排位对战 · 先赢 9 回合 · 段位计分", "Competitive 1v1 · First to 9 rounds · Ranked"],
    lobby: ["人机练习 · 1v1 / 3v3 · 四档战术 AI", "Solo vs Tactical AI · 1v1 or 3v3 · 4 tiers"],
    net: ["联机房间 · 房间码约朋友 · 1v1 / 3v3", "Online Rooms · Invite friends · 1v1 or 3v3"],
    zombie: ["僵尸列车生存 · 15 波 + 无尽 · 单人或双人", "Zombie Train Survival · 15 waves · Solo or Duo"],
    settings: ["灵敏度 · 画质 · 音频 · 语言", "Controls · Video · Audio · Language"],
    help: ["键位与模式规则", "Keys & Mode Rules"]
  };
  var asked = false;

  function blurbs(nav) {
    // 1. Add or update clear section heading for Play Modes (supports live EN/ZH toggle)
    var playTxt = T("对战模式 · PLAY MODES", "PLAY MODES"), playEl = nav.querySelector(".fm-sec.play");
    if (!playEl) nav.insertBefore(M.el("div", "fm-sec play", M.esc(playTxt)), nav.firstChild);
    else if (playEl.textContent !== playTxt) playEl.textContent = playTxt;
    // 2. Inject crisp two-line descriptions onto every mode card (including Ranked pri)
    Array.prototype.forEach.call(nav.querySelectorAll(".nvb"), function (b) {
      var key = b.classList.contains("zb-nvb") ? "zombie" : b.dataset.act, t = BLURB[key], nb = b.querySelector(".nb");
      if (!t || !nb) return;
      var txt = M.esc(T(t[0], t[1])), el = b.querySelector(".fm-d");
      if (!el) b.appendChild(M.el("i", "fm-d", txt));
      else if (el.innerHTML !== txt) el.innerHTML = txt;
    });
    // 3. Group Settings & How To Play into a neat 2-column System row below Play Modes
    var setBtn = nav.querySelector(".nvb[data-act='settings']"), helpBtn = nav.querySelector(".nvb[data-act='help']");
    var sysTxt = T("系统与帮助 · SYSTEM", "SYSTEM & GUIDE"), sysHead = nav.querySelector(".fm-sec.sys");
    if (sysHead && sysHead.textContent !== sysTxt) sysHead.textContent = sysTxt;
    if (setBtn && helpBtn && !nav.querySelector(".fm-sysrow")) {
      sysHead = M.el("div", "fm-sec sys", M.esc(sysTxt));
      var row = M.el("div", "fm-sysrow");
      nav.appendChild(sysHead);
      nav.appendChild(row);
      row.appendChild(setBtn);
      row.appendChild(helpBtn);
    }
  }
  function dock(nav) {
    var host = nav.parentNode, d = host.querySelector(".fm-dock");
    if (!d) { d = M.el("div", "fm-dock clickable"); host.appendChild(d); d.addEventListener("click", click, true); }
    var can = M.wallet.canSign(), r = M.wallet.nextReward(), tb = M.data.tut.basic === "done";
    var acct = M.account && M.account.signedIn() ? M.esc(M.account.name()) : T("游客账号", "GUEST PLAYER");
    var c = M.data.career || {}, matches = c.matches | 0, wins = c.wins | 0, kills = c.kills | 0, hs = c.headshots | 0;
    var winPct = matches ? Math.round((wins / matches) * 100) + "%" : "—";
    var hsPct = kills ? Math.round((hs / kills) * 100) + "%" : "—";
    var html =
      "<div class='fm-card'>" +
        "<div class='fm-head'>" +
          "<div class='fm-who'><b>" + acct + "</b><span>" + T("玩家档案", "PLAYER PROFILE") + "</span></div>" +
          "<div class='fm-bal'><b>" + M.data.shells + "</b><span>" + T("弹壳", "SHELLS") + "</span></div>" +
        "</div>" +
        "<div class='fm-kpis'>" +
          "<div class='fm-kpi'><b>" + matches + "</b><span>" + T("场次", "MATCHES") + "</span></div>" +
          "<div class='fm-kpi'><b>" + winPct + "</b><span>" + T("胜率", "WIN RATE") + "</span></div>" +
          "<div class='fm-kpi'><b>" + hsPct + "</b><span>" + T("爆头", "HS RATE") + "</span></div>" +
        "</div>" +
        "<button class='fm-chip wide" + (can ? " go" : "") + "' data-a='sign'>" +
          "<span>" + (can ? M.fmt(T("每日签到 +{n} 弹壳", "DAILY CHECK-IN +{n}"), { n: r.amount }) : M.fmt(T("今日已签到 · 连续 {n} 天", "CHECKED IN · DAY {n}"), { n: M.data.sign.streak })) + "</span>" +
          "<i>" + (can ? T("领取", "CLAIM") : T("已完成", "DONE")) + "</i>" +
        "</button>" +
      "</div>" +
      "<div class='fm-card sub'>" +
        "<div class='fm-grid'>" +
          "<button class='fm-chip' data-a='wardrobe'><span>" + T("武器衣柜", "WARDROBE") + "</span><i>" + T("涂装与刀具", "PAINTS & KNIVES") + "</i></button>" +
          (M.career ? "<button class='fm-chip' data-a='career'><span>" + T("生涯战绩", "CAREER") + "</span><i>" + T("地图与统计", "STATS & MAPS") + "</i></button>" : "") +
          "<button class='fm-chip" + (tb ? "" : " go") + "' data-a='tutorial'><span>" + T("训练营", "TRAINING") + "</span><i>" + (tb ? T("重温教程", "REPLAY") : T("新手推荐", "START HERE")) + "</i></button>" +
          "<button class='fm-chip' data-a='gfx'><span>" + T("画面风格", "GRAPHICS") + "</span><i>" + (M.data.gfx === "toon" ? T("卡通色块", "FLAT") : T("写实贴图", "PHOTO")) + "</i></button>" +
        "</div>" +
      "</div>" +
      "<div class='fm-util'>" +
        "<button class='fm-chip' data-a='account'><span>" + T("账号与存档", "ACCOUNT") + "</span><i>" + (M.account && M.account.signedIn() ? T("在线", "SYNC") : T("登录", "SIGN IN")) + "</i></button>" +
        "<button class='fm-chip' data-a='feedback'><span>" + T("反馈", "FEEDBACK") + "</span><i>F9</i></button>" +
      "</div>";
    if (d._html !== html) { d.innerHTML = html; d._html = html; }
  }
  function click(e) {
    var b = e.target.closest("button"); if (!b) return;
    e.stopPropagation(); e.preventDefault();
    var a = b.dataset.a;
    if (a === "sign") { M.wallet.signIn(); refresh(); }
    if (a === "wardrobe") M.skins.open();
    if (a === "career" && M.career) M.career.open();
    if (a === "feedback") M.feedback.open();
    if (a === "gfx" && M.gfx) M.gfx.open();
    if (a === "account" && M.account) M.account.open();
    if (a === "tutorial") offer(true);
  }
  // the tutorial chooser; `manual` = opened from the dock (otherwise the first-visit offer)
  function offer(manual) {
    var dlg = M.modal(
      "<h2>" + (manual ? T("新手教程", "Tutorials") : T("第一次来？", "First time here?")) + "<small>TUTORIAL</small></h2>" +
      "<p>" + T("基础教程在一个专门的训练营里：一间一间往前走，学移动、跳和蹲、站稳开枪、压枪、购买，最后打一个移动靶。不是对局，没有对手，不会死。大约 3 分钟，完成有 150 弹壳。", "The basic tutorial takes place in a training camp of its own: room after room you learn moving, jumping and crouching, stop-and-shoot, spray control and buying, and finish on a moving target. It is not a match: no opponent, and you cannot die. About 3 minutes, 150 shells for finishing.") + "</p>" +
      "<p>" + T("僵尸模式有单独的训练课，第一次点进僵尸模式时会问你要不要上。", "Zombie mode has its own course; you are asked about it the first time you open zombie mode.") + "</p>" +
      "<div class='fm-row'><button class='fm-btn pri' data-a='basic'>" + T("开始基础教程", "Start the basic tutorial") + "</button>" +
      (manual ? "<button class='fm-btn' data-a='zombie'>" + T("僵尸模式训练课", "Zombie training course") + "</button>" : "") +
      "<button class='fm-btn' data-a='no'>" + (manual ? T("关闭", "Close") : T("我会玩，跳过", "I know how to play")) + "</button></div>");
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      var a = b.dataset.a; dlg.close();
      if (a === "basic") M.tutor.startBasic();
      if (a === "zombie") M.tutor.startCourse("zombie");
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
