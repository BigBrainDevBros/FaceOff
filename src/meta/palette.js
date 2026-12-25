/*
 * src/meta/palette.js - Unified Tactical Command Palette (Ctrl+K / Cmd+K / F9).
 * Provides instant fuzzy bilingual (EN / ZH) search and keyboard-driven execution
 * across all FaceOff meta panels and quick toggles, with live status badges.
 * Purely client-side UI; never modifies simulation state.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;

  var CSS = [
    ".fm-pal-in{width:100%;box-sizing:border-box;padding:10px 12px;background:#08111E;color:#F2EBDC;border:2px solid #2FE0CF;font:700 14px/1.2 system-ui,sans-serif;outline:none;margin:8px 0}",
    ".fm-pal-list{display:flex;flex-direction:column;gap:5px;max-height:320px;overflow-y:auto;margin-top:4px}",
    ".fm-pal-row{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;padding:9px 12px;border:1.5px solid #000;background:#122036;color:#F2EBDC;text-align:left;cursor:pointer;font:700 13px/1.2 system-ui,sans-serif}",
    ".fm-pal-row.on,.fm-pal-row:hover{background:#1D3557;border-color:#2FE0CF}",
    ".fm-pal-row small{display:block;font:500 11px/1.3 system-ui,sans-serif;color:rgba(242,235,220,.68);margin-top:2px}",
    ".fm-pal-tag{display:flex;align-items:center;gap:6px;flex:none}",
    ".fm-pal-tag b{font:800 10px/1 system-ui,sans-serif;padding:3px 6px;background:#08111E;color:#2FE0CF;letter-spacing:.08em}",
    ".fm-pal-tag em{font-style:normal;font:800 10px/1 system-ui,sans-serif;padding:3px 6px;background:rgba(242,189,75,.18);color:#F2BD4B}",
    ".fm-pal-empty{padding:18px;text-align:center;color:rgba(242,235,220,.6);font:600 13px/1.3 system-ui,sans-serif}"
  ].join("");

  function buildActions() {
    var list = [];
    function add(id, zh, en, dzh, den, key, badge, run) {
      if (!run) return;
      list.push({ id: id, zh: zh, en: en, dzh: dzh, den: den, key: key || "", badge: badge || "", run: run });
    }
    if (M.contracts) {
      var cs = M.contracts.summary();
      var tr = M.contracts.dailyTrial && M.contracts.dailyTrial();
      add("contracts", "战术契约", "Tactical Contracts", "查看每日与每周目标并领取弹壳", "View Daily & Weekly objectives and claim Shells", "", cs.claimable > 0 ? cs.claimable + " READY" : cs.done + "/" + cs.total, function () { M.contracts.open(); });
      if (tr) {
        add("daily_trial", "每日种子试炼", "Daily Seeded Trial", "查看今日固定种子地图与武器挑战", "View today's shared-seed map and weapon trial", "", "SEED #" + tr.seed, function () { M.contracts.open(); });
      }
      if (cs.claimable > 0) {
        add("claim_all", "一键领取所有契约奖励", "Claim All Contract Rewards", "立即领取全部已完成契约的弹壳", "Immediately claim all completed contract Shells", "", "+" + cs.claimable, function () {
          var r = M.contracts.claimAll();
          if (r.count > 0) M.toast(M.fmt(T("已领取 {c} 项契约 · +{n} 弹壳", "Claimed {c} contracts · +{n} Shells"), { c: r.count, n: r.total }));
        });
      }
    }
    if (M.telemetry) {
      var ts = M.telemetry.summary();
      add("telemetry", "战术战报与遥测", "Match Telemetry & Scorecard", "查看 ADR、KAST%、命中率与武器拆解", "Inspect ADR, KAST%, accuracy, and weapon stats", "F6", ts.count > 0 ? "GRADE " + ts.lastGrade : "", function () { M.telemetry.open(0); });
    }
    if (M.loadouts) {
      add("loadouts", "战术配装与自动购买", "Tactical Loadouts & Auto-Buy", "编辑 F1–F3 预设、F4 重购与经济回退", "Configure F1–F3 presets, F4 rebuy, and eco fallback", "F1-F4", "", function () { M.loadouts.open(); });
    }
    if (M.profiles) {
      add("profiles", "准星与操控工坊", "Crosshair & Profile Lab", "实时预览准星并导出/导入 FOXH 分享码", "Live SVG crosshair preview and FOXH: share codes", "", "", function () { M.profiles.open(); });
    }
    if (M.aimassist) {
      var av = M.aimassist.ensure();
      add("aimassist", "辅助瞄准与视角调校", "Aim Assist & View Lab", "调整目标吸附、视野 FOV 与紧凑持枪", "Tune target magnetism, FOV, and compact viewmodel", "F7", av.fovH + "°", function () { M.aimassist.open(); });
      add("toggle_aim", "切换辅助瞄准开关", "Toggle Aim Assist", "快速开启或关闭温和目标吸附", "Quickly toggle gentle target magnetism on or off", "", av.enabled ? "ON" : "OFF", function () {
        var c = M.aimassist.ensure();
        c.enabled = !c.enabled;
        M.save();
        M.toast(c.enabled ? T("辅助瞄准：已开启", "Aim Assist: Enabled") : T("辅助瞄准：已关闭", "Aim Assist: Disabled"));
      });
    }
    if (M.perf) {
      var pf = M.perf.ensure();
      add("perf", "性能监控与自适应画质", "Performance & Auto-Quality", "查看 FPS/P95 统计并配置动态画质", "Inspect FPS/P95 stats and adaptive quality scaling", "F8", pf.autoQuality ? "AUTO" : "MANUAL", function () { M.perf.open(); });
      add("toggle_perf", "切换性能悬浮窗", "Toggle Performance Overlay", "显示或隐藏左上角 FPS 与渲染负载", "Show or hide top-left FPS and render telemetry", "F8", pf.overlay ? "ON" : "OFF", function () { M.perf.toggleOverlay(); });
    }
    if (M.combatux) {
      var cx = M.combatux.ensure();
      add("toggle_round_recap", "切换回合战术简报", "Toggle Post-Round Tactical Recap", "回合结束时显示伤害、爆头与暴露决胜简报", "Show damage, headshots, and Expose-Flip banner at round end", "", cx.roundRecap ? "ON" : "OFF", function () {
        var c = M.combatux.ensure();
        c.roundRecap = !c.roundRecap;
        M.save();
        M.toast(c.roundRecap ? T("回合战术简报：已开启", "Round Recap: Enabled") : T("回合战术简报：已关闭", "Round Recap: Disabled"));
      });
      add("toggle_audio_cues", "切换命中与暴露音效", "Toggle Tactical Audio Cues", "切换爆头、击杀与 20 秒位置暴露提示音", "Toggle procedural headshot, kill, and Expose audio cues", "", cx.audioCues ? "ON" : "OFF", function () {
        var c = M.combatux.ensure();
        c.audioCues = !c.audioCues;
        M.save();
        M.toast(c.audioCues ? T("战术提示音：已开启", "Tactical Audio Cues: Enabled") : T("战术提示音：已关闭", "Tactical Audio Cues: Disabled"));
      });
    }
    if (M.skins) {
      add("wardrobe", "武器衣柜（涂装与刀具）", "Wardrobe (Paints & Knives)", "解锁与装备枪械涂装和刀具", "Unlock and equip gun paints and knives", "", (M.data.shells | 0) + " SH", function () { M.skins.open(); });
    }
    if (M.career) {
      add("career", "生涯战绩与地图胜率", "Career Stats & Map Win Rates", "查看历史总场次、胜率与爆头率", "View lifetime matches, win rates, and headshot rate", "", "", function () { M.career.open(); });
    }
    if (M.wallet && M.wallet.openSync) {
      add("sync", "档案存档码备份 / 恢复", "Profile Save Code (FO2)", "导出或导入完整跨设备存档码", "Export or restore full cross-device FO2 save code", "", "FO2", function () { M.wallet.openSync(); });
    }
    if (M.gfx && M.gfx.open) {
      add("gfx", "画面风格与描边设置", "Picture & Outline Settings", "切换写实纹理/平涂与描边粗细", "Switch photo textures, flat shading, and outlines", "", "", function () { M.gfx.open(); });
    }
    if (M.account && M.account.open) {
      add("account", "在线账号管理", "Online Account", "登录、注册或同步云端进度", "Sign in, register, or sync cloud progress", "", M.account.signedIn && M.account.signedIn() ? "SIGNED" : "", function () { M.account.open(); });
    }
    if (M.feedback && M.feedback.open) {
      add("feedback", "问题反馈与建议", "Send Feedback", "提交漏洞报告或功能建议", "Submit a bug report or feature suggestion", "", "", function () { M.feedback.open(); });
    }
    return list;
  }

  function matchActions(actions, query) {
    var q = String(query || "").trim().toLowerCase();
    if (!q) return actions;
    var terms = q.split(/\s+/);
    return actions.filter(function (a) {
      var hay = (a.id + " " + a.zh + " " + a.en + " " + a.dzh + " " + a.den + " " + a.key).toLowerCase();
      for (var i = 0; i < terms.length; i++) if (hay.indexOf(terms[i]) < 0) return false;
      return true;
    });
  }

  var activeDlg = null;
  function open() {
    if (activeDlg) { activeDlg.close(); return; }
    var all = buildActions(), filtered = all, sel = 0;
    var dlg = activeDlg = M.modal(
      "<h2>" + T("快捷命令面板", "Tactical Command Palette") + "<small>CTRL+K · F10</small></h2>" +
      "<input class='fm-pal-in' type='text' placeholder='" + M.esc(T("搜索功能、快捷键或设置…", "Search tools, hotkeys, or actions...")) + "'>" +
      "<div class='fm-pal-list'></div>",
      function () { activeDlg = null; }
    );
    var inp = dlg.box.querySelector(".fm-pal-in");
    var listEl = dlg.box.querySelector(".fm-pal-list");

    function render() {
      if (sel >= filtered.length) sel = Math.max(0, filtered.length - 1);
      if (!filtered.length) {
        listEl.innerHTML = "<div class='fm-pal-empty'>" + T("未找到匹配的命令", "No matching commands") + "</div>";
        return;
      }
      listEl.innerHTML = filtered.map(function (a, i) {
        return "<button type='button' class='fm-pal-row" + (i === sel ? " on" : "") + "' data-i='" + i + "'>" +
          "<div><span>" + M.esc(T(a.zh, a.en)) + "</span><small>" + M.esc(T(a.dzh, a.den)) + "</small></div>" +
          "<div class='fm-pal-tag'>" +
            (a.badge ? "<em>" + M.esc(a.badge) + "</em>" : "") +
            (a.key ? "<b>" + M.esc(a.key) + "</b>" : "") +
          "</div></button>";
      }).join("");
    }

    function runAt(idx) {
      var item = filtered[idx];
      if (!item) return;
      dlg.close();
      try { item.run(); } catch (e) { console.error("[palette]", e); }
    }

    inp.addEventListener("input", function () {
      filtered = matchActions(all, inp.value);
      sel = 0;
      render();
    });
    inp.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown") { e.preventDefault(); sel = (sel + 1) % Math.max(1, filtered.length); render(); }
      else if (e.key === "ArrowUp") { e.preventDefault(); sel = (sel - 1 + Math.max(1, filtered.length)) % Math.max(1, filtered.length); render(); }
      else if (e.key === "Enter") { e.preventDefault(); runAt(sel); }
    });
    listEl.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (b && b.dataset.i != null) runAt(+b.dataset.i);
    });
    render();
    try { inp.focus(); } catch (e) {}
  }

  M.palette = { open: open, buildActions: buildActions, matchActions: matchActions };

  M.register({
    install: function () {
      M.css(CSS);
      if (typeof window !== "undefined" && window.addEventListener) {
        window.addEventListener("keydown", function (ev) {
          if (!ev || ev.repeat) return;
          var isF10 = ev.key === "F10";
          var isCmdK = (ev.ctrlKey || ev.metaKey) && !ev.altKey && String(ev.key || "").toLowerCase() === "k";
          if (!isF10 && !isCmdK) return;
          if (!isCmdK && M.isTyping && M.isTyping()) return;
          ev.preventDefault();
          open();
        });
      }
    }
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
