/*
 * src/meta/tutorial.js - step-by-step tutorials shown while playing.
 *
 * The engine (M.tutor) shows one task at a time in a small box, watches the
 * game's own events and player state to see when the task is done, and moves on.
 * Both tutorials are courses on the training camp (map "camp"), a row of rooms
 * with one task each, not a real match:
 *   - "basic": offered on the first visit and from the menu.
 *   - "zombie": offered the first time the player opens zombie mode.
 * The stages and their rules are in src/zombie/course.js; the sim decides when a
 * stage is done and this box only shows it (def.sync).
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
    ".fm-tut.ok{border-color:#2FE0CF}.fm-tut.ok .hd b{color:#2FE0CF}",
    ".fm-tut.slim{padding:8px 9px;font-size:12px;z-index:9100}.fm-tut.slim .hd{flex-direction:column;gap:2px}.fm-tut.slim .hd b{font-size:14px}.fm-tut.slim .ft{display:none}"
  ].join("");
  var S = null; // the running tutorial

  function keys(s) { return String(s).replace(/\[([^\]]+)\]/g, "<kbd>$1</kbd>"); }
  function draw() {
    if (!S) return;
    var st = S.def.steps[S.i], n = S.def.steps.length;
    S.box.className = "fm-tut" + (S.flash ? " ok" : "") + (S.box.classList.contains("side") ? " side" : "") + (S.box.classList.contains("slim") ? " slim" : "");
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
    if (first && def.reward && M.wallet) M.wallet.add(def.reward, T("完成教学", "tutorial finished"), "tutorial", def.id);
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
    else { // with a mouse: squeeze into the free strip left of an open shop panel
      var pn = document.querySelector(".zb-panel"), free = pn ? Math.floor(pn.getBoundingClientRect().left) - 24 : 9999;
      var narrow = free < 372;
      if (S.narrow !== (narrow ? free : 0)) { S.narrow = narrow ? free : 0; S.box.classList.toggle("slim", narrow); S.box.style.width = narrow ? Math.max(150, free) + "px" : ""; S.box.style.left = narrow ? "6px" : ""; }
    }
    bind();
    if (S.wait > 0) { S.wait -= dt; if (S.wait <= 0) next(); return; }
    var st = S.def.steps[S.i];
    S.t += dt;
    if (S.def.sync) { // a course: the sim decides when a step is done, the box only shows it
      var sv = 0; try { sv = S.def.sync(ctx, S.i) || 0; } catch (e) { sv = 0; }
      if (sv >= 1) return done();
      if (Math.abs(sv - S.p) > 0.02) { S.p = sv; draw(); }
      return;
    }
    if (st.info) { S.p = S.t / st.info; if (S.p >= 1) return done(); draw(); return; }
    if (st.poll) {
      var v = 0; try { v = st.poll(ctx, S.mem, dt) || 0; } catch (e) { v = 0; }
      if (v) { S.c += v === true ? 1 : v; var p = S.c / (st.need || 1); if (Math.abs(p - S.p) > 0.02 || p >= 1) { S.p = p; if (p >= 1) return done(); draw(); } }
    }
  }
  function skip(close) {
    if (!S) return;
    var def = S.def;
    if (close) { M.toast(T("教学已关闭，可以从主菜单重新开始", "Tutorial closed; restart it from the main menu")); finish(false); if (def.onClose) { try { def.onClose(); } catch (e) {} } }
    else if (S.wait <= 0) { if (def.onSkip) { try { def.onSkip(S.i); } catch (e) {} } S.flash = false; next(); }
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

  // ---- the courses --------------------------------------------------------------
  // Both tutorials are courses on the training camp (src/zombie/course.js and
  // src/zombie/client/campview.js, in the lazily loaded zombie pack): a place of
  // their own instead of a real match. This only loads the pack and starts one.
  var starting = false;
  async function startCourse(kind) {
    var Zr = root._foZ;
    if (starting || !Zr || !Zr.entry) return;
    starting = true;
    var note = M.el("div", "fm-toast", T("正在载入训练营…", "Loading the training camp…")); document.body.appendChild(note);
    try {
      await Zr.entry.load();
      await Zr.courseView.start(kind);
    } catch (e) { console.error("[meta] course start failed", e); M.toast(T("训练营载入失败：", "The training camp failed to load: ") + (e && e.message || e)); }
    note.remove(); starting = false;
  }
  function startBasic() { return startCourse("basic"); }

  M.tutor = { start: start, stop: function () { if (S) finish(false); }, active: function () { return S ? S.def.id : null; }, startBasic: startBasic, startCourse: startCourse, state: function () { return S; } };
  M.register({
    install: function () { M.css(CSS); },
    onMatchStart: function () { if (S) bind(); },
    onMatchEnd: function () { if (S && S.def.course) finish(false); }, // a course ends with its match
    update: update
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
