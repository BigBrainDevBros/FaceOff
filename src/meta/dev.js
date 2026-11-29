/*
 * src/meta/dev.js - the developer account.
 *
 * TEMPORARY, asked for by the repository owner: one hard-coded account whose name
 * and password are written right here. Signing in with it makes every gun paint
 * and every knife count as owned in this browser (nothing is added to the saved
 * lists, so signing out puts things back). There is no server: this is not real
 * authentication, and since the repository is public anyone can read the password.
 * It unlocks looks only. Replace it with a real account check before it guards
 * anything that matters.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;
  var ACCOUNT = { name: "DEV", password: "IAMADEVBRO" };

  function on() { return M.data.dev === ACCOUNT.name; }
  function refresh() {
    if (M.skins && M.skins.refresh) { try { M.skins.refresh(); } catch (e) {} }
    if (M.knife && M.knife.apply) { try { M.knife.apply(); } catch (e) {} }
    if (M.menu && M.menu.refresh) { try { M.menu.refresh(); } catch (e) {} }
  }
  function signIn(name, password) {
    if (String(name).trim().toUpperCase() !== ACCOUNT.name || String(password) !== ACCOUNT.password) return false;
    M.data.dev = ACCOUNT.name; M.save(); refresh();
    return true;
  }
  function signOut() { M.data.dev = ""; M.save(); refresh(); }

  function open() {
    var dlg = M.modal("");
    function draw(msg) {
      dlg.box.innerHTML = "<h2>" + T("账号", "Account") + "<small>ACCOUNT</small></h2>" + (on()
        ? "<p>" + T("已登录：", "Signed in as ") + "<b style='color:#2FE0CF'>" + ACCOUNT.name + "</b> · " + T("所有涂装和所有刀都可以直接使用。", "every paint and every knife can be used.") + "</p>" +
          "<div class='fm-row'><button class='fm-btn' data-a='wardrobe'>" + T("打开衣柜", "Open the wardrobe") + "</button><button class='fm-btn' data-a='out'>" + T("退出登录", "Sign out") + "</button><button class='fm-btn' data-a='close'>" + T("关闭", "Close") + "</button></div>"
        : "<p>" + T("目前只有开发者账号。普通玩家不需要登录，进度存在这个浏览器里。", "Only the developer account exists for now. Players do not need to sign in; progress is kept in this browser.") + "</p>" +
          "<div class='fm-row' style='flex-direction:column;align-items:stretch;gap:10px;max-width:320px'>" +
          "<input class='fm-in' data-f='name' placeholder='" + T("账号名", "Account name") + "' autocomplete='off' spellcheck='false' style='padding:10px 12px;background:#101a2a;border:2px solid #000;color:#F2EBDC;font:600 15px/1 inherit'>" +
          "<input class='fm-in' data-f='pass' type='password' placeholder='" + T("密码", "Password") + "' autocomplete='off' style='padding:10px 12px;background:#101a2a;border:2px solid #000;color:#F2EBDC;font:600 15px/1 inherit'></div>" +
          (msg ? "<p style='color:#ff7a6b'>" + msg + "</p>" : "") +
          "<div class='fm-row'><button class='fm-btn pri' data-a='in'>" + T("登录", "Sign in") + "</button><button class='fm-btn' data-a='close'>" + T("关闭", "Close") + "</button></div>");
      var first = dlg.box.querySelector("input"); if (first) setTimeout(function () { try { first.focus({ preventScroll: true }); } catch (e) {} }, 0);
    }
    function tryIn() {
      var n = dlg.box.querySelector("[data-f=name]"), p = dlg.box.querySelector("[data-f=pass]");
      if (signIn(n ? n.value : "", p ? p.value : "")) { M.sfx("buy_ok"); M.toast(T("已登录 DEV · 全部涂装和刀已解锁", "Signed in as DEV · every paint and knife unlocked")); draw(); }
      else draw(T("账号名或密码不对", "Wrong account name or password"));
    }
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      var a = b.dataset.a;
      if (a === "close") return dlg.close();
      if (a === "in") return tryIn();
      if (a === "out") { signOut(); return draw(); }
      if (a === "wardrobe") { dlg.close(); if (M.skins) M.skins.open(); }
    });
    dlg.box.addEventListener("keydown", function (e) { if (e.code === "Enter" && !on()) tryIn(); });
    draw();
  }
  M.dev = { on: on, signIn: signIn, signOut: signOut, open: open };
})(typeof globalThis !== "undefined" ? globalThis : window);
