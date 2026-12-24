/*
 * src/meta/account.js - online accounts: register and sign in with a user name
 * and a password, and keep the player's progress with the account.
 *
 * Backend: a Supabase project (auth + one table), talked to with plain fetch.
 *   - Passwords are handled by Supabase Auth only. They are sent over HTTPS to the
 *     auth endpoint and are never stored by this code, in the browser or in our table.
 *   - Supabase Auth identifies users by e-mail. Players only ever see a user name:
 *     it is turned into a made-up address (see emailFor) and e-mail confirmation is
 *     off in the project. No mail is ever sent.
 *   - Table public.profiles (tools/accounts.sql): one row per user with the user name,
 *     an is_dev flag and a JSON copy of the progress. Row level security lets a user
 *     read and write only their own row, and only the progress column.
 *   - The key below is the project's publishable key. It is meant to be public; the
 *     secret / service_role key must never be put in this repository.
 *
 * What is kept with the account: tutorials, loadouts and career numbers (SYNC), written
 * by this client. Shells, owned paints / knives and the sign-in streak are different:
 * once the database has the wallet functions (tools/accounts.sql, part 2) the server
 * keeps them and this client can only ask (src/meta/wallet.js); WALLET_KEYS are then
 * not taken from the client-written copy any more. Device settings stay local.
 * Signing in to an account that already has progress replaces the local progress;
 * what this browser had before is put aside and comes back on signing out. A new account
 * starts with it. The public site cannot be played without an account; that, and the rank
 * save that belongs to the account, is src/meta/cloudacct.js. The progress is still written by the client,
 * so it can be edited by a determined player: fine for looks, not for rankings.
 *
 * The developer account is an ordinary account whose row has is_dev = true; it owns
 * every paint and knife (_foM.dev.on()). No password is in this source any more.
 *
 * A player who is signed in and has no connection plays on; the progress is sent later.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;
  var CFG = {
    url: "https://mvbqerbtkkzmgbphkpam.supabase.co",
    key: "sb_publishable_O9-FIgNNx_o6_B1lycH3hA_S7sOig8I",
    // domains tried for the made-up address, in order (the auth server rejects some domains)
    domains: ["bigbraindevbros.github.io", "users.noreply.github.com"],
    timeout: 12000
  };
  var SESSION = "faceoff.auth.v1", GUEST = "faceoff.meta.guest";
  var SYNC = ["shells", "earned", "sign", "paints", "equip", "tut", "knives", "knife", "career", "contracts", "telemetry", "loadouts", "profiles", "aimview", "perf", "combatux"];
  var WALLET_KEYS = { shells: 1, earned: 1, sign: 1, paints: 1, knives: 1 }; // the server's once the wallet is on
  var S = { session: null, profile: null, dirty: false, pushing: false, lastPush: 0, status: "", timer: null };
  var store = root.localStorage;

  // ---- user names -----------------------------------------------------------------
  // 2 to 16 characters: letters, digits, underscore, Chinese. Compared without case.
  function cleanName(n) { return String(n == null ? "" : n).trim(); }
  function nameError(n) {
    n = cleanName(n);
    if (n.length < 2) return T("用户名至少 2 个字符", "The user name needs at least 2 characters");
    if (n.length > 16) return T("用户名最多 16 个字符", "The user name can have at most 16 characters");
    if (!/^[A-Za-z0-9_一-鿿]+$/.test(n)) return T("用户名只能用字母、数字、下划线和汉字", "Use letters, digits, underscore or Chinese characters only");
    if (local(n).length > 62) return T("用户名太长（汉字最多 12 个）", "The user name is too long");
    return "";
  }
  // the part before the @: lower-case ASCII as it is, anything else as _ + 4 hex digits, so two names never collide
  function local(n) {
    var s = cleanName(n).toLowerCase(), out = "p-";
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      out += /[a-z0-9]/.test(c) ? c : "_" + ("0000" + s.charCodeAt(i).toString(16)).slice(-4);
    }
    return out;
  }
  function emailFor(n, k) { return local(n) + "@" + CFG.domains[k || 0]; }

  // ---- HTTP -------------------------------------------------------------------------
  function req(method, path, body, token, extra) {
    var ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    var t = ctl ? setTimeout(function () { ctl.abort(); }, CFG.timeout) : null;
    var h = { apikey: CFG.key, "Content-Type": "application/json" }, k;
    if (token) h.Authorization = "Bearer " + token;
    for (k in (extra || {})) h[k] = extra[k];
    var opt = { method: method, headers: h, signal: ctl ? ctl.signal : undefined };
    if (body != null) opt.body = JSON.stringify(body);
    if (extra && extra._keepalive) { opt.keepalive = true; delete h._keepalive; }
    return root.fetch(CFG.url + path, opt).then(function (r) {
      if (t) clearTimeout(t);
      return r.text().then(function (txt) {
        var j = null; try { j = txt ? JSON.parse(txt) : null; } catch (e) { j = null; }
        return { ok: r.ok, status: r.status, body: j };
      });
    }, function (e) { if (t) clearTimeout(t); return { ok: false, status: 0, body: null, net: true, err: String(e && e.message || e) }; });
  }
  function code(r) { var b = r.body || {}; return String(b.error_code || b.code || b.error || ""); }
  function message(r) {
    var c = code(r), b = r.body || {}, raw = String(b.msg || b.message || b.error_description || "");
    if (r.net) return T("连不上账号服务器，请检查网络后再试。", "The account server cannot be reached. Check the connection and try again.");
    if (c === "user_already_exists" || /already registered/i.test(raw)) return T("这个用户名已经被注册了", "That user name is already taken");
    if (c === "invalid_credentials" || /invalid login/i.test(raw)) return T("用户名或密码不对", "Wrong user name or password");
    if (c === "weak_password") return T("密码太短，至少 6 位", "The password is too short: at least 6 characters");
    if (r.status === 429 || /rate limit/i.test(raw)) return T("操作太频繁，过一会儿再试", "Too many attempts, try again in a while");
    if (c === "signup_disabled") return T("服务器暂时关闭了注册", "Registration is closed on the server for now");
    return T("服务器返回了错误：", "The server answered with an error: ") + (raw || c || r.status);
  }

  // call a database function. Resolves to { ok, body, missing, net }: `missing` = the
  // database does not have that function (the SQL script was not run yet), `net` = no answer.
  function rpc(fn, args, anon) {
    return (anon ? Promise.resolve(null) : token()).then(function (tk) {
      if (!tk && !anon) return { ok: false, status: 0, body: null, auth: true };
      return req("POST", "/rest/v1/rpc/" + fn, args || {}, tk).then(function (r) {
        var c = code(r);
        if (!r.ok && (r.status === 404 || c === "PGRST202" || c === "42883")) r.missing = true;
        return r;
      });
    });
  }

  // ---- session ------------------------------------------------------------------------
  function loadSession() { try { S.session = JSON.parse(store.getItem(SESSION) || "null"); } catch (e) { S.session = null; } if (S.session && !S.session.refresh) S.session = null; }
  function saveSession() { try { if (S.session) store.setItem(SESSION, JSON.stringify(S.session)); else store.removeItem(SESSION); } catch (e) {} }
  function takeTokens(b, name, k) {
    S.session = { access: b.access_token, refresh: b.refresh_token, exp: Date.now() + (b.expires_in || 3600) * 1000, uid: b.user && b.user.id, name: name || (S.session && S.session.name), dom: k != null ? k : (S.session && S.session.dom) || 0 };
    saveSession();
  }
  // a valid access token, refreshed when it is about to run out; null when signed out
  function token() {
    if (!S.session) return Promise.resolve(null);
    if (S.session.exp - Date.now() > 60000) return Promise.resolve(S.session.access);
    return req("POST", "/auth/v1/token?grant_type=refresh_token", { refresh_token: S.session.refresh }).then(function (r) {
      if (r.ok && r.body && r.body.access_token) { takeTokens(r.body); return S.session.access; }
      if (!r.net && (r.status === 400 || r.status === 401 || r.status === 403)) { dropSession(); changed(); } // the session was revoked or has run out
      return null;
    });
  }
  function dropSession() { S.session = null; S.profile = null; S.acct = null; S.next = null; saveSession(); if (M.wallet && M.wallet.left) M.wallet.left(); restoreGuest(); if (M.cloud) M.cloud.leave(); }
  function walletOn() { return !!(M.wallet && M.wallet.server && M.wallet.server()); }

  // ---- progress -------------------------------------------------------------------------
  function snapshot() {
    var o = {}; SYNC.forEach(function (k) { if (M.data[k] !== undefined) o[k] = JSON.parse(JSON.stringify(M.data[k])); });
    var a = M.cloud && M.cloud.snapshot(); if (a) o.acct = a; else if (S.acct) o.acct = S.acct; // rank and match history (cloudacct.js)
    if (S.next) o.next = S.next; // progress of the new version (next/): not ours, only carried along because the whole column is written
    return o;
  }
  // the rank save of this account: the server's copy or this browser's, whichever is further on
  function rank(row) {
    var d = row && row.data; S.acct = d && d.acct || S.acct || null; S.next = d && d.next || S.next || null;
    if (M.cloud && S.session) { try { M.cloud.enter(S.session.uid, (S.profile && S.profile.username) || S.session.name, d && d.acct); } catch (e) { if (root.console) root.console.warn("[account] rank", e); } }
  }
  function applyData(d) {
    var skip = walletOn() ? WALLET_KEYS : {};
    SYNC.forEach(function (k) { if (skip[k]) return; if (d && d[k] != null && (M.data[k] == null || (typeof d[k] === typeof M.data[k] && Array.isArray(d[k]) === Array.isArray(M.data[k])))) M.data[k] = JSON.parse(JSON.stringify(d[k])); });
    if (M.data.paints.indexOf("stock") < 0) M.data.paints.unshift("stock");
    rawSave();
  }
  function keepGuest() { try { if (!store.getItem(GUEST)) store.setItem(GUEST, JSON.stringify(snapshot())); } catch (e) {} }
  function restoreGuest() {
    var g = null; try { g = JSON.parse(store.getItem(GUEST) || "null"); store.removeItem(GUEST); } catch (e) { g = null; }
    if (g) applyData(g);
  }
  function changed() { // looks and menu chips depend on who is signed in
    try { if (M.skins && M.skins.refresh) M.skins.refresh(); } catch (e) {}
    try { if (M.knife && M.knife.apply) M.knife.apply(); } catch (e) {}
    try { if (M.menu && M.menu.refresh) M.menu.refresh(); } catch (e) {}
  }
  function fetchProfile() {
    return token().then(function (tk) {
      if (!tk) return null;
      return req("GET", "/rest/v1/profiles?select=username,is_dev,data&id=eq." + encodeURIComponent(S.session.uid), null, tk).then(function (r) {
        if (!r.ok) { S.status = message(r); return null; }
        var row = r.body && r.body[0];
        if (!row) { S.status = T("账号资料还没建好（数据库脚本运行了吗？）", "The profile row is missing (was the database script run?)"); return null; }
        S.profile = { username: row.username, is_dev: !!row.is_dev };
        return row;
      });
    });
  }
  function push(keepalive) {
    if (!S.session || S.pushing) return Promise.resolve(false);
    S.pushing = true; S.dirty = false;
    return token().then(function (tk) {
      if (!tk) { S.pushing = false; return false; }
      return req("PATCH", "/rest/v1/profiles?id=eq." + encodeURIComponent(S.session.uid), { data: snapshot(), updated_at: new Date().toISOString() }, tk, keepalive ? { Prefer: "return=minimal", _keepalive: true } : { Prefer: "return=minimal" }).then(function (r) {
        S.pushing = false; S.lastPush = Date.now();
        if (!r.ok) { S.dirty = true; S.status = message(r); return false; }
        S.status = "";
        return true;
      });
    });
  }
  // every M.save() marks the progress as changed; it is sent a few seconds later
  var rawSave = M.save;
  M.save = function () { rawSave(); if (S.session) S.dirty = true; };

  // after signing in or registering: take the account's progress, or give a new account the guest's
  function enter(isNew) {
    keepGuest();
    return fetchProfile().then(function (row) {
      if (!row) return false;
      var has = row.data && typeof row.data === "object" && Object.keys(row.data).length > 0;
      // what the player had before signing in: a brand-new account may carry part of it over
      var carry = { shells: M.data.shells, paints: (M.data.paints || []).slice(), knives: (M.data.knives || []).slice() };
      return (M.wallet && M.wallet.sync ? M.wallet.sync(carry, true) : Promise.resolve()).then(function () {
        if (has && !isNew) applyData(row.data); else S.dirty = true;
        rank(row); S.dirty = true;
        changed();
        if (S.dirty) push();
        return true;
      });
    });
  }

  // ---- register / sign in / sign out ------------------------------------------------------
  function passError(p) { return String(p || "").length < 6 ? T("密码至少 6 位", "The password needs at least 6 characters") : ""; }
  function register(name, pass, k) {
    k = k || 0;
    var e = nameError(name) || passError(pass); if (e) return Promise.resolve({ ok: false, msg: e });
    name = cleanName(name);
    return req("POST", "/auth/v1/signup", { email: emailFor(name, k), password: String(pass), data: { username: name } }).then(function (r) {
      if (!r.ok && code(r) === "email_address_invalid" && k + 1 < CFG.domains.length) return register(name, pass, k + 1);
      if (!r.ok) return { ok: false, msg: message(r), net: !!r.net };
      if (!r.body || !r.body.access_token) return { ok: false, msg: T("服务器要求邮箱验证：请在 Supabase 里关掉 Confirm email。", "The server asks for e-mail confirmation: turn off Confirm email in Supabase.") };
      takeTokens(r.body, name, k);
      return enter(true).then(function (ok) { return { ok: true, msg: ok ? "" : S.status }; });
    });
  }
  function signIn(name, pass, k) {
    k = k || 0;
    var e = nameError(name) || (pass ? "" : T("请输入密码", "Enter the password")); if (e) return Promise.resolve({ ok: false, msg: e });
    name = cleanName(name);
    return req("POST", "/auth/v1/token?grant_type=password", { email: emailFor(name, k), password: String(pass) }).then(function (r) {
      // the account may have been created under the next domain of the list
      if (!r.ok && !r.net && code(r) === "invalid_credentials" && k + 1 < CFG.domains.length) return signIn(name, pass, k + 1).then(function (x) { return x.ok ? x : { ok: false, msg: message(r) }; });
      if (!r.ok || !r.body || !r.body.access_token) return { ok: false, msg: message(r), net: !!r.net };
      takeTokens(r.body, name, k);
      return enter(false).then(function (ok) { return { ok: true, msg: ok ? "" : S.status }; });
    });
  }
  function signOut() {
    if (!S.session) return Promise.resolve();
    var tk = S.session.access;
    return (S.dirty ? push() : Promise.resolve()).then(function () {
      req("POST", "/auth/v1/logout?scope=local", null, tk); // best effort
      dropSession(); changed();
    });
  }

  // ---- UI -------------------------------------------------------------------------------------
  var INPUT = "padding:10px 12px;background:#101a2a;border:2px solid #000;color:#F2EBDC;font:600 15px/1 inherit;user-select:text";
  // opt.gate = the sign-in page in front of the game: it can only be left by signing in, or, when the
  // server cannot be reached, by playing this visit without an account
  function open(opt) {
    opt = opt || {};
    var gate = !!opt.gate, down = false, dlg = M.modal("", opt.done, gate), mode = "in", busy = false;
    if (gate) dlg.veil.classList.add("fm-gate");
    function draw(msg, okMsg) {
      var p = S.profile, html = "<h2>" + (gate ? T("登录后开始游戏", "Sign in to play") : T("账号", "Account")) + "<small>ACCOUNT</small></h2>";
      if (S.session) {
        html += "<p>" + T("已登录：", "Signed in as ") + "<b style='color:#2FE0CF'>" + M.esc((p && p.username) || S.session.name || "") + "</b>" +
          (p && p.is_dev ? " <b style='color:#FFD166'>DEV</b> · " + T("所有涂装和刀都可以直接使用", "every paint and knife can be used") : "") + "</p>" +
          "<p>" + T("段位、战绩、弹壳、涂装、刀和教程进度都保存在这个账号里，Windows 和 Mac 用同一个账号登录就是同一份。", "Rank, statistics, shells, paints, knives and tutorials are saved to this account automatically and follow you to other devices.") + "</p>" +
          (walletOn() ? "<p style='opacity:.8'>" + T("弹壳和已拥有的涂装、刀由服务器记账，改本地存档不会生效。", "Shells and owned paints and knives are kept by the server; editing the local save changes nothing.") + "</p>" : "") +
          (S.status ? "<p style='color:#ff7a6b'>" + M.esc(S.status) + "</p>" : "") + (okMsg ? "<p style='color:#2FE0CF'>" + M.esc(okMsg) + "</p>" : "") +
          "<div class='fm-row'><button class='fm-btn' data-a='sync'>" + T("立即同步", "Sync now") + "</button><button class='fm-btn' data-a='wardrobe'>" + T("打开衣柜", "Open the wardrobe") + "</button>" +
          "<button class='fm-btn' data-a='out'>" + T("退出登录", "Sign out") + "</button><button class='fm-btn' data-a='close'>" + T("关闭", "Close") + "</button></div>";
      } else {
        var reg = mode === "reg";
        html += "<div class='fm-row' style='margin-top:6px'><button class='fm-btn" + (reg ? "" : " pri") + "' data-a='tab-in'>" + T("登录", "Sign in") + "</button><button class='fm-btn" + (reg ? " pri" : "") + "' data-a='tab-reg'>" + T("注册新账号", "Register") + "</button></div>" +
          "<p>" + (reg ? T("用户名 2 到 16 个字符（字母、数字、下划线、汉字），密码至少 6 位。没有找回密码的功能，请记好。这个浏览器里原来的段位和进度会带进新账号。", "User name: 2 to 16 characters (letters, digits, underscore, Chinese). Password: at least 6 characters. There is no password recovery, so keep it safe. Your current shells and paints go into the new account.")
            : T("段位、弹壳和皮肤都存在账号里，换电脑登录同一个账号就能接着玩。", "Rank, shells and skins are kept in the account: sign in with the same one on any computer and go on.")) + "</p>" +
          "<div class='fm-row' style='flex-direction:column;align-items:stretch;gap:10px;max-width:320px'>" +
          "<input data-f='name' maxlength='16' placeholder='" + T("用户名", "User name") + "' autocomplete='username' spellcheck='false' style='" + INPUT + "'>" +
          "<input data-f='pass' type='password' placeholder='" + T("密码", "Password") + "' autocomplete='" + (reg ? "new-password" : "current-password") + "' style='" + INPUT + "'>" +
          (reg ? "<input data-f='pass2' type='password' placeholder='" + T("再输一次密码", "Password again") + "' autocomplete='new-password' style='" + INPUT + "'>" : "") + "</div>" +
          (msg ? "<p style='color:#ff7a6b'>" + M.esc(msg) + "</p>" : "") +
          "<div class='fm-row'><button class='fm-btn pri' data-a='go'" + (busy ? " disabled" : "") + ">" + (busy ? T("请稍候…", "Please wait…") : reg ? T("注册", "Register") : T("登录", "Sign in")) + "</button>" + (!gate ? "<button class='fm-btn' data-a='close'>" + T("关闭", "Close") + "</button>" : down ? "<button class='fm-btn' data-a='temp'>" + T("临时进入（不保存）", "Enter once (nothing saved)") + "</button>" : "") + "</div>";
      }
      var keep = {}; dlg.box.querySelectorAll("input").forEach(function (i) { keep[i.dataset.f] = i.value; });
      dlg.box.innerHTML = html;
      dlg.box.querySelectorAll("input").forEach(function (i) { if (keep[i.dataset.f] != null) i.value = keep[i.dataset.f]; });
    }
    function val(f) { var i = dlg.box.querySelector("[data-f=" + f + "]"); return i ? i.value : ""; }
    function go() {
      if (busy) return;
      var name = val("name"), pass = val("pass");
      if (mode === "reg" && pass !== val("pass2")) return draw(T("两次输入的密码不一样", "The two passwords are not the same"));
      busy = true; draw();
      (mode === "reg" ? register(name, pass) : signIn(name, pass)).then(function (r) {
        busy = false;
        if (!r.ok) { down = !!r.net; return draw(r.msg); }
        if (gate) { M.sfx("buy_ok"); M.toast(M.fmt(T("已登录：{n}", "Signed in as {n}"), { n: (S.profile && S.profile.username) || name })); return dlg.close(); }
        M.sfx("buy_ok"); M.toast(M.fmt(T("已登录：{n}", "Signed in as {n}"), { n: (S.profile && S.profile.username) || name }));
        draw("", r.msg ? "" : T("进度已同步", "Progress synced"));
      });
    }
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b || b.disabled) return;
      var a = b.dataset.a;
      if (a === "close") return dlg.close();
      if (a === "temp") { M.cloud.playTemp(); return dlg.close(); }
      if (a === "tab-in") { mode = "in"; return draw(); }
      if (a === "tab-reg") { mode = "reg"; return draw(); }
      if (a === "go") return go();
      if (a === "wardrobe") { dlg.close(); if (M.skins) M.skins.open(); return; }
      if (a === "sync") return push().then(function (ok) { return (M.wallet && M.wallet.sync ? M.wallet.sync() : Promise.resolve()).then(function () { draw("", ok ? T("已同步", "Synced") : ""); }); });
      if (a === "out") return signOut().then(function () { if (M.cloud && M.cloud.state.gate) return dlg.close(); draw(); });
    });
    dlg.box.addEventListener("keydown", function (e) { if (e.code === "Enter" || e.code === "NumpadEnter") go(); });
    draw();
  }

  // ---- wiring -------------------------------------------------------------------------------
  loadSession();
  M.account = { open: open, register: register, signIn: signIn, signOut: signOut, push: push, touch: function () { if (S.session) S.dirty = true; }, name: function () { return S.session ? ((S.profile && S.profile.username) || S.session.name) : ""; },
    signedIn: function () { return !!S.session; }, uid: function () { return S.session ? S.session.uid : ""; }, rpc: rpc, emailFor: emailFor, nameError: nameError, state: S, config: CFG };
  // skins.js and knife.js ask this: the developer account owns every paint and knife
  M.dev = { on: function () { return !!(S.session && S.profile && S.profile.is_dev); }, open: open };
  M.register({
    install: function () {
      if (S.session) fetchProfile().then(function (row) { // a returning player: take what the account has
        return (M.wallet && M.wallet.sync ? M.wallet.sync() : Promise.resolve()).then(function () {
          if (row && row.data && Object.keys(row.data).length) applyData(row.data);
          rank(row); if (row) S.dirty = true;
          changed();
        });
      });
      else if (M.wallet && M.wallet.peek) M.wallet.peek(); // signed out: is there a gift worth signing in for?
      if (!S.timer && root.setInterval) S.timer = root.setInterval(function () { if (S.dirty && S.session && Date.now() - S.lastPush > 4000) push(); }, 2000);
      if (root.addEventListener) root.addEventListener("pagehide", function () { if (S.dirty && S.session) push(true); });
    }
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
