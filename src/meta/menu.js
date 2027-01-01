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
    ranked: ["1v1 · 先赢 9 回合", "1v1 · First to 9"],
    lobby: ["人机 · 1v1 / 3v3", "Solo vs AI · 1v1 / 3v3"],
    net: ["联机房间 · 邀请好友", "Rooms · Invite Friends"],
    zombie: ["僵尸列车 · 15 波", "Zombie · 15 Waves"],
    settings: ["灵敏度 · 画质 · 语言", "Controls · Video · Lang"],
    help: ["键位与规则", "Keys & Rules"]
  };
  var asked = false, dockMore = false;

  function open5v5() {
    var diff = (M.ctx && M.ctx.settings && M.ctx.settings.get("difficulty")) || "hard";
    var opts = [
      ["easy", T("简单", "Easy"), "10P"],
      ["normal", T("普通", "Normal"), "10P"],
      ["hard", T("困难", "Hard"), "10P"],
      ["pro", T("职业", "Pro"), "10P"]
    ];
    var dlg = M.modal("");
    function draw() {
      dlg.box.innerHTML =
        "<h2>" + T("5v5 团队对战", "5v5 Tactical Arena") + "<small>BETA · AIRFIELD</small></h2>" +
        "<div class='fm-kpis' style='margin:10px 0 12px'>" +
          "<div class='fm-kpi'><b>5v5</b><span>" + T("队伍人数", "FORMAT") + "</span></div>" +
          "<div class='fm-kpi'><b>" + T("停机坪", "Airfield") + "</b><span>" + T("专属地图", "MAP") + "</span></div>" +
          "<div class='fm-kpi'><b>" + T("经济", "BUY") + "</b><span>" + T("标准规则", "RULES") + "</span></div>" +
        "</div>" +
        "<p style='margin:0 0 12px;opacity:.82'>" + T("宽阔跑道、西侧机库、东侧货场与中央控制岛，专为 10 人战术团战打造。", "Wide central runway, West Hangar, East Cargo yard, and Control Island built for 10-player tactical combat.") + "</p>" +
        "<p style='margin:0 0 8px'><b>" + T("AI 难度", "AI Difficulty") + "</b></p>" +
        "<div class='fm-row'>" + opts.map(function (o) {
          var sel = diff === o[0];
          return "<button class='fm-btn" + (sel ? " pri" : "") + "' data-d='" + o[0] + "'>" + o[1] + "</button>";
        }).join("") + "</div>" +
        "<div class='fm-row' style='margin-top:20px'><button class='fm-btn pri' data-go='1'>" + T("开始 5v5 对战（停机坪）", "Launch 5v5 on Airfield") + "</button><button class='fm-btn' data-close='1'>" + T("取消", "Cancel") + "</button></div>";
    }
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      if (b.dataset.close) return dlg.close();
      if (b.dataset.d) { diff = b.dataset.d; draw(); return; }
      if (b.dataset.go) {
        dlg.close();
        try {
          if (M.ctx && M.ctx.modules && M.ctx.modules.menu && M.ctx.modules.menu.start) {
            M.ctx.modules.menu.start({ mapId: "airfield", gameMode: "5v5", difficulty: diff, ranked: false });
          } else if (M.ctx && M.ctx.game && M.ctx.game.startMatch) {
            M.ctx.game.startMatch({ mapId: "airfield", gameMode: "5v5", difficulty: diff, ranked: false });
          }
        } catch (err) { console.error("[meta] 5v5 start failed", err); }
      }
    });
    draw();
  }

  function blurbs(nav) {
    // 1. Play Modes section header (supports live EN/ZH toggle)
    var playTxt = T("对战模式 · PLAY MODES", "PLAY MODES"), playEl = nav.querySelector(".fm-sec.play");
    if (!playEl) nav.insertBefore(M.el("div", "fm-sec play", M.esc(playTxt)), nav.firstChild);
    else if (playEl.textContent !== playTxt) playEl.textContent = playTxt;

    // 2. Inject crisp descriptions onto every mode/system card (with live active mode on Practice)
    var curGm = (M.ctx && M.ctx.settings && typeof M.ctx.settings.get === "function" && M.ctx.settings.get("gameMode")) || "classic";
    var gmLabel = curGm === "3v3_escalation" ? T("3v3 · 武器升级", "3v3 · Weapon Upgrade")
      : curGm === "escalation" ? T("1v1 · 武器升级", "1v1 · Weapon Upgrade")
      : curGm === "3v3" ? T("3v3 · 标准", "3v3 · Normal")
      : curGm === "mirror" ? T("1v1 · 镜像", "1v1 · Mirror")
      : T("1v1 · 标准", "1v1 · Normal");
    Array.prototype.forEach.call(nav.querySelectorAll(".nvb"), function (b) {
      var key = b.classList.contains("zb-nvb") ? "zombie" : b.dataset.act, t = BLURB[key], nb = b.querySelector(".nb");
      if (!t || !nb) return;
      var txt = key === "lobby" ? M.esc(T("当前：", "Active: ") + gmLabel) : M.esc(T(t[0], t[1])), el = b.querySelector(".fm-d");
      if (!el) b.appendChild(M.el("i", "fm-d", txt));
      else if (el.innerHTML !== txt) el.innerHTML = txt;
    });

    // 3. Group Practice, Rooms, and Zombie into a clean 3-column grid below Ranked
    var mgrid = nav.querySelector(".fm-mgrid");
    var lobBtn = nav.querySelector(".nvb[data-act='lobby']"), netBtn = nav.querySelector(".nvb[data-act='net']"), zbBtn = nav.querySelector(".nvb.zb-nvb");
    if (lobBtn && netBtn && !mgrid) {
      mgrid = M.el("div", "fm-mgrid");
      var priBtn = nav.querySelector(".nvb.pri");
      if (priBtn && priBtn.nextSibling) nav.insertBefore(mgrid, priBtn.nextSibling);
      else nav.appendChild(mgrid);
      mgrid.appendChild(lobBtn);
      mgrid.appendChild(netBtn);
    }
    if (mgrid && zbBtn && zbBtn.parentNode !== mgrid) mgrid.appendChild(zbBtn);

    // 4. Unified 5v5 Tactical card inside .fm-mgrid (2x2 grid alongside Practice, Rooms, Zombie)
    var betaCard = nav.querySelector(".fm-beta-card");
    var betaHtml =
      "<span class='nb'><b>" + T("5v5 团队对战", "5v5 TACTICAL") + "</b></span>" +
      "<i class='fm-d'>" + T("停机坪 · 10 人对战", "Airfield · 10P") + "</i>";
    if (!betaCard) {
      betaCard = M.el("button", "nvb fm-beta-card clickable", betaHtml);
      betaCard.dataset.act = "beta5v5";
      betaCard.addEventListener("click", function (e) { e.stopPropagation(); e.preventDefault(); open5v5(); });
    } else if (betaCard._html !== betaHtml) { betaCard.innerHTML = betaHtml; betaCard._html = betaHtml; }
    if (mgrid && betaCard.parentNode !== mgrid) mgrid.appendChild(betaCard);

    // 5. Group Settings & How To Play into a neat 2-column System row at the bottom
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
    var gift = M.wallet.gift ? M.wallet.gift() : null;
    var acct = M.account && M.account.signedIn() ? M.esc(M.account.name()) : T("未登录", "NOT SIGNED IN");
    var c = M.data.career || {}, matches = c.matches | 0, wins = c.wins | 0, kills = c.kills | 0, hs = c.headshots | 0;
    var winPct = matches ? Math.round((wins / matches) * 100) + "%" : "—";
    var hsPct = kills ? Math.round((hs / kills) * 100) + "%" : "—";
    var html =
      "<div class='fm-card'>" +
        "<div class='fm-head'>" +
          "<div class='fm-who'><b>" + acct + "</b><span>" + T("玩家档案", "PLAYER PROFILE") + "</span></div>" +
          "<div class='fm-head-r'>" +
            "<div class='fm-bal'><b>" + M.data.shells + "</b><span>" + T("弹壳", "SHELLS") + "</span></div>" +
            ((root.BB && root.BB.dev && typeof root.BB.dev.isAutoEnabled === "function" && root.BB.dev.isAutoEnabled("faceoff")) ? "<button class='fm-acct-btn" + (root.BB.dev.isAutoActive("faceoff") ? " pri" : "") + "' data-a='devauto' aria-pressed='" + (root.BB.dev.isAutoActive("faceoff") ? "true" : "false") + "'>AUTO</button>" : "") +
            "<button class='fm-acct-btn' data-a='account'>" + (M.account && M.account.signedIn() ? T("账号", "ACCOUNT") : T("登录", "SIGN IN")) + "</button>" +
          "</div>" +
        "</div>" +
        "<div class='fm-kpis'>" +
          "<div class='fm-kpi'><b>" + matches + "</b><span>" + T("场次", "MATCHES") + "</span></div>" +
          "<div class='fm-kpi'><b>" + winPct + "</b><span>" + T("胜率", "WIN RATE") + "</span></div>" +
          "<div class='fm-kpi'><b>" + hsPct + "</b><span>" + T("爆头", "HS RATE") + "</span></div>" +
        "</div>" +
        (gift ? "<button class='fm-chip wide go fm-gift' data-a='gift' data-gift='" + M.esc(gift.id) + "'>" +
          "<span>" + M.esc(gift.title) + " +" + gift.amount + " " + T("弹壳", "SHELLS") + " · " + M.fmt(T("还剩 {n} 天", "{n}D LEFT"), { n: gift.days }) + "</span>" +
          "<i>" + (gift.state === "claim" ? T("领取", "CLAIM") : T("登录老账号领取", "SIGN IN")) + "</i>" +
        "</button>" : "") +
        "<button class='fm-chip wide" + (can ? " go" : " done") + "' data-a='sign'>" +
          "<span>" + (can ? M.fmt(T("每日签到 +{n} 弹壳", "DAILY CHECK-IN +{n}"), { n: r.amount }) : M.fmt(T("今日已签到 · 连续 {n} 天", "CHECKED IN · DAY {n}"), { n: M.data.sign.streak })) + "</span>" +
          "<i>" + (can ? T("领取", "CLAIM") : T("已完成", "DONE")) + "</i>" +
        "</button>" +
        "<div class='fm-feel' role='group' aria-label='" + T("手感", "Duel feel") + "'>" +
          "<button class='fm-acct-btn" + (getDuelFeel() === "casual" ? " pri" : "") + "' data-a='feel' data-feel='casual'>" + T("休闲手感", "CASUAL") + "</button>" +
          "<button class='fm-acct-btn" + (getDuelFeel() === "competitive" ? " pri" : "") + "' data-a='feel' data-feel='competitive'>" + T("竞技手感", "COMPETITIVE") + "</button>" +
        "</div>" +
      "</div>" +
      "<div class='fm-card sub'>" +
        "<div class='fm-grid'>" +
          "<button class='fm-chip' data-a='wardrobe'><span>" + T("武器衣柜", "WARDROBE") + "</span><i>" + T("涂装与刀具", "PAINTS & KNIVES") + "</i></button>" +
          (M.contracts ? (function(){ var cs = M.contracts.summary(); return "<button class='fm-chip" + (cs.claimable > 0 ? " go" : "") + "' data-a='contracts'><span>" + T("战术契约", "CONTRACTS") + "</span><i>" + (cs.claimable > 0 ? M.fmt(T("{n} 项待领", "{n} READY"), { n: cs.claimable }) : cs.done + "/" + cs.total + " " + T("已完成", "DONE")) + "</i></button>"; })() : "") +
          (M.career ? "<button class='fm-chip' data-a='career'><span>" + T("生涯战绩", "CAREER") + "</span><i>" + T("地图与统计", "STATS & MAPS") + "</i></button>" : "") +
          "<button class='fm-chip" + (tb ? "" : " go") + "' data-a='tutorial'><span>" + T("训练营", "TRAINING") + "</span><i>" + (tb ? T("重温教程", "REPLAY") : T("新手推荐", "START HERE")) + "</i></button>" +
        "</div>" +
        "<details class='fm-more'" + (dockMore ? " open" : "") + ">" +
          "<summary class='fm-more-sum' data-dockmore='1'>" + T("更多工坊与工具", "MORE TOOLS & LABS") + "</summary>" +
          "<div class='fm-more-grid'>" +
            (M.loadouts ? "<button class='fm-chip' data-a='loadouts'><span>" + T("战术配装", "LOADOUTS") + "</span><i>F1-F4</i></button>" : "") +
            (M.telemetry ? (function(){ var ts = M.telemetry.summary(); return "<button class='fm-chip' data-a='telemetry'><span>" + T("战报遥测", "TELEMETRY") + "</span><i>" + (ts.count > 0 ? ts.lastGrade + " · F6" : "F6") + "</i></button>"; })() : "") +
            (M.profiles ? "<button class='fm-chip' data-a='profiles'><span>" + T("准星工坊", "CROSSHAIR") + "</span><i>" + T("分享码", "CODES") + "</i></button>" : "") +
            (M.aimassist ? "<button class='fm-chip' data-a='aimassist'><span>" + T("辅助与视角", "AIM & VIEW") + "</span><i>F7</i></button>" : "") +
            (M.perf ? "<button class='fm-chip' data-a='perf'><span>" + T("性能监控", "PERF") + "</span><i>F8</i></button>" : "") +
            (M.anticheat ? "<button class='fm-chip' data-a='anticheat'><span>" + T("反作弊", "ANTI-CHEAT") + "</span><i>" + T("状态", "STATUS") + "</i></button>" : "") +
            "<button class='fm-chip' data-a='gfx'><span>" + T("画面风格", "GRAPHICS") + "</span><i>" + (M.data.gfx === "toon" ? T("卡通", "FLAT") : T("写实", "PHOTO")) + "</i></button>" +
            (M.palette ? "<button class='fm-chip' data-a='palette'><span>" + T("命令面板", "COMMANDS") + "</span><i>Ctrl+K · F10</i></button>" : "") +
            "<button class='fm-chip' data-a='feedback'><span>" + T("反馈", "FEEDBACK") + "</span><i>F9</i></button>" +
            ((root.BB && root.BB.shell && typeof root.BB.shell.isOnArcade === "function" && root.BB.shell.isOnArcade()) ? "<button class='fm-chip' data-a='arcade'><span>" + T("返回大厅", "ARCADE") + "</span><i>←</i></button>" : "") +
          "</div>" +
        "</details>" +
      "</div>";
    if (d._html !== html) { d.innerHTML = html; d._html = html; }
  }
  function getDuelFeel() {
    return M.data.duelFeel === "competitive" ? "competitive" : "casual";
  }
  function setDuelFeel(mode) {
    var m = mode === "competitive" ? "competitive" : "casual";
    M.data.duelFeel = m;
    M.save();
    var s = M.ctx && M.ctx.settings;
    if (s && s.set) {
      s.set("crosshairStyle", m === "competitive" ? "classic" : "dynamic");
      try { s.set("aimAssist", m === "casual"); } catch (err) {}
    }
    refresh();
  }
  function click(e) {
    var sum = e.target.closest("summary[data-dockmore]");
    if (sum) { e.stopPropagation(); e.preventDefault(); dockMore = !dockMore; refresh(); return; }
    var b = e.target.closest("button"); if (!b) return;
    e.stopPropagation(); e.preventDefault();
    var a = b.dataset.a;
    if (a === "feel") { setDuelFeel(b.dataset.feel); return; }
    if (a === "sign") { M.wallet.signIn(); refresh(); }
    if (a === "gift") { M.wallet.claimGift(b.dataset.gift).then(refresh); return; }
    if (a === "wardrobe") M.skins.open();
    if (a === "career" && M.career) M.career.open();
    else if (a === "contracts" && M.contracts) M.contracts.open();
    else if (a === "telemetry" && M.telemetry) M.telemetry.open(0);
    else if (a === "loadouts" && M.loadouts) M.loadouts.open();
    else if (a === "profiles" && M.profiles) M.profiles.open();
    else if (a === "aimassist" && M.aimassist) M.aimassist.open();
    else if (a === "perf" && M.perf) M.perf.open();
    else if (a === "palette" && M.palette) M.palette.open();
    else if (a === "anticheat" && M.anticheat) M.anticheat.open();
    if (a === "feedback") M.feedback.open();
    if (a === "arcade" && root.BB && root.BB.shell && typeof root.BB.shell.returnToArcade === "function") root.BB.shell.returnToArcade();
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
  M.menu = { refresh: refresh, offer: offer, open5v5: open5v5, BLURB: BLURB };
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
    var _seqN = 0, _seqT = 0;
    function _seqOk() {
      if (ctx.game && ctx.game.inMatch) return false;
      var mm = ctx.modules && ctx.modules.menu;
      if (mm && mm.visible && !mm.visible()) return false;
      if (document.querySelector(".fm-veil, .fm-modal, .fm-pop, .fm-sheet")) return false;
      var ae = document.activeElement;
      if (ae) {
        var tn = (ae.tagName || "").toUpperCase();
        if (tn === "INPUT" || tn === "TEXTAREA" || tn === "SELECT" || ae.isContentEditable) return false;
      }
      return true;
    }
    if (typeof window !== "undefined" && window.addEventListener) {
      window.addEventListener("keydown", function (ev) {
        if (!ev || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
        if (!_seqOk()) { _seqN = 0; return; }
        var k = ev.key || "", c = ev.code || "";
        if (k === "Shift" || k === "CapsLock") return;
        if (c === "KeyA" || k.toLowerCase() === "a") {
          var now = (typeof performance !== "undefined" && performance.now) ? performance.now() : Date.now();
          if (_seqN > 0 && now - _seqT > 2500) _seqN = 0;
          _seqT = now;
          if (++_seqN >= 10) {
            _seqN = 0;
            try {
              if (ctx.modules && ctx.modules.menu && ctx.modules.menu.start) {
                ctx.modules.menu.start({ mapId: "airfield", gameMode: "100v100", difficulty: "normal", ranked: false });
              } else if (ctx.game && ctx.game.startMatch) {
                ctx.game.startMatch({ mapId: "airfield", gameMode: "100v100", difficulty: "normal", ranked: false });
              }
            } catch (err) { console.error("[meta] launch error", err); }
          }
        } else {
          _seqN = 0;
        }
      });
    }
    new MutationObserver(schedule).observe(ctx.ui, { childList: true, subtree: true });
    refresh();
  } });
})(typeof globalThis !== "undefined" ? globalThis : window);
