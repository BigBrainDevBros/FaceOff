/*
 * src/meta/feedback.js - "report a problem" panel (menu button, or F9 any time).
 *
 * There is no server, so nothing is sent anywhere by the game. The panel collects
 * what a bug report needs (what the player wrote, mode, map, wave, frame time,
 * browser, the last script errors) and a screenshot of the current frame, and
 * lets the player copy the text, save the picture, or open a pre-filled GitHub
 * issue. On the Bilibili build it points at the comment section instead.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;
  var ISSUES = "https://github.com/BigBrainDevBros/FaceOff/issues/new";
  var errors = [], frame = { ms: 16.7 }, version = "";

  root.addEventListener("error", function (e) { push((e.message || "error") + " @ " + String(e.filename || "").split("/").pop() + ":" + (e.lineno || 0)); });
  root.addEventListener("unhandledrejection", function (e) { push("promise: " + String(e.reason && (e.reason.message || e.reason)).slice(0, 200)); });
  function push(s) { errors.push(new Date().toISOString().slice(11, 19) + " " + s); if (errors.length > 8) errors.shift(); }

  function shot() { // the WebGL buffer is only readable right after a render
    try {
      var c = M.ctx, g = root.__game;
      if (g && g.renderOnce) g.renderOnce(); else if (c && c.renderer && c.scene && c.camera) c.renderer.render(c.scene, c.camera);
      var cv = (c && c.renderer && c.renderer.domElement) || document.getElementById("game");
      var url = cv.toDataURL("image/jpeg", 0.82);
      return url && url.length > 2000 ? url : null;
    } catch (e) { return null; }
  }
  function info() {
    var c = M.ctx || {}, st = null, lines = [];
    try { st = c.sim && c.sim.state; } catch (e) {}
    if (!version) { var ft = document.querySelector(".mn-ft"), m = ft && ft.textContent.match(/V\d+(\.\d+)+/); if (m) version = m[0]; }
    lines.push("version: " + (version || "?") + " · " + location.hostname);
    lines.push("mode: " + (c.game && c.game.inMatch ? (c.gameMode || "?") + " / " + (c.mapId || "?") : "menu"));
    if (st && st.match) lines.push("round: " + st.match.round + " " + st.match.phase + " · score " + (st.match.score || []).join(":"));
    if (st && st.zm) lines.push("zombie: wave " + st.zm.wave + " · kills " + st.zm.kills + " · alive " + st.zm.alive + " · seed " + st.zm.seed);
    lines.push("frame: " + frame.ms.toFixed(1) + " ms · " + root.innerWidth + "x" + root.innerHeight + " @" + (root.devicePixelRatio || 1));
    lines.push("lang: " + M.lang() + " · " + navigator.userAgent);
    if (errors.length) lines.push("errors:\n  " + errors.join("\n  "));
    return lines.join("\n");
  }
  function isBili() { return /bilibili/i.test(location.hostname); }

  function open() {
    var img = shot(), data = info();
    var dlg = M.modal(
      "<h2>" + T("反馈问题", "Report a problem") + "<small>FEEDBACK</small></h2>" +
      "<p>" + T("写下发生了什么、你当时在做什么。下面的信息和当前画面会一起附上。游戏不会自动上传任何东西，由你决定发到哪里。", "Describe what happened and what you were doing. The details below and the current frame are attached. Nothing is uploaded by the game; you choose where to send it.") + "</p>" +
      "<textarea placeholder='" + T("例如：第 6 波僵尸卡在餐车的吧台后面不动了", "e.g. on wave 6 the zombies got stuck behind the bar in the dining car") + "'></textarea>" +
      "<pre>" + M.esc(data) + "</pre>" +
      (img ? "<img src='" + img + "' style='display:block;width:240px;margin-top:10px;border:2px solid #000' alt=''>" : "<p>" + T("（这次没能截到画面）", "(no screenshot this time)") + "</p>") +
      "<div class='fm-row'>" +
      "<button class='fm-btn pri' data-a='copy'>" + T("复制反馈内容", "Copy the report") + "</button>" +
      (img ? "<button class='fm-btn' data-a='save'>" + T("保存截图", "Save the screenshot") + "</button>" : "") +
      "<button class='fm-btn' data-a='gh'>" + T("去 GitHub 提交", "Open a GitHub issue") + "</button>" +
      "<button class='fm-btn' data-a='close'>" + T("关闭", "Close") + "</button></div>" +
      "<p style='font-size:12px'>" + (isBili() ? T("在 B站：复制后粘贴到这个 Toy 的评论区就行。", "On Bilibili: copy it and paste it into this toy's comments.") : T("没有 GitHub 账号？复制后发给作者，或者贴到 B站 Toy 的评论区。", "No GitHub account? Copy it and send it to the author.")) + "</p>");
    var ta = dlg.box.querySelector("textarea");
    function text() { return (ta.value.trim() || T("（没有填写描述）", "(no description)")) + "\n\n---\n" + data; }
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      var a = b.dataset.a;
      if (a === "close") return dlg.close();
      if (a === "copy") {
        var t = text(), ok = function () { M.toast(T("已复制，去粘贴吧", "Copied")); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, function () { fallbackCopy(t, ok); }); else fallbackCopy(t, ok);
      }
      if (a === "save" && img) { var l = document.createElement("a"); l.href = img; l.download = "faceoff-feedback-" + Date.now() + ".jpg"; document.body.appendChild(l); l.click(); l.remove(); }
      if (a === "gh") {
        var title = (ta.value.trim().split("\n")[0] || "Feedback").slice(0, 80);
        root.open(ISSUES + "?title=" + encodeURIComponent(title) + "&body=" + encodeURIComponent(text().slice(0, 3000)), "_blank", "noopener");
      }
    });
    setTimeout(function () { try { ta.focus(); } catch (e) {} }, 30);
  }
  function fallbackCopy(t, ok) {
    var x = document.createElement("textarea"); x.value = t; x.style.cssText = "position:fixed;left:-999px;top:0";
    document.body.appendChild(x); x.select();
    try { document.execCommand("copy"); ok(); } catch (e) { M.toast(T("复制失败，请手动选中文字复制", "Copy failed; select the text manually")); }
    x.remove();
  }
  document.addEventListener("keydown", function (e) {
    if (e.code !== "F9" || e.repeat) return;
    var t = e.target; if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
    e.preventDefault(); e.stopPropagation();
    if (!document.querySelector(".fm-veil")) open();
  }, true);

  M.feedback = { open: open, info: info, errors: errors };
  M.register({ update: function (dt) { if (dt > 0 && dt < 1) frame.ms += (dt * 1000 - frame.ms) * 0.05; } });
})(typeof globalThis !== "undefined" ? globalThis : window);
