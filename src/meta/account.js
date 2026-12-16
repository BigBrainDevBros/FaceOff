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
 * the guest progress is put aside and comes back on signing out. A new account
 * starts with whatever the guest had. The progress is still written by the client,
 * so it can be edited by a determined player: fine for looks, not for rankings.
 *
 * The developer account is an ordinary account whose row has is_dev = true; it owns
 * every paint and knife (_foM.dev.on()). No password is in this source any more.
 *
 * If the server cannot be reached the game goes on as before, as a guest.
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
  var S = { session: null, profile: null, dirty: false, pushing: false, entering: false, lastPush: 0, status: "", timer: null };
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
    if (r.net) return T("连不上账号服务器。可以先以游客身份玩，稍后再试。", "The account server cannot be reached. You can play as a guest and try again later.");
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
    S.session = { access: b.access_token, refresh: b.refresh_token, exp: Date.now() + (b.expires_in || 3600) * 1000, uid: b.user && b.user.id, name: name || (S.session && S.session.name), dom: k != null ? k : (S.session && S.session.dom) || 0, owed: (k == null && S.session && S.session.owed) || undefined };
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
  function dropSession() { var uid = S.session && S.session.uid; S.session = null; S.profile = null; saveSession(); if (M.wallet && M.wallet.left) M.wallet.left(); if (M.cloudsave) M.cloudsave.left(uid); restoreGuest(); }
  function walletOn() { return !!(M.wallet && M.wallet.server && M.wallet.server()); }

  // ---- progress -------------------------------------------------------------------------
  function snapshot() { var o = {}; SYNC.forEach(function (k) { if (M.data[k] !== undefined) o[k] = JSON.parse(JSON.stringify(M.data[k])); }); return o; }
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
  // one or more columns of the signed-in player's own profile row, e.g. read("data"); null = no answer
  function read(select) {
    return token().then(function (tk) {
      if (!tk) return null;
      return req("GET", "/rest/v1/profiles?select=" + select + "&id=eq." + encodeURIComponent(S.session.uid), null, tk).then(function (r) { return (r.ok && r.body && r.body[0]) || null; });
    });
  }
  // The write replaces the whole data column, so it carries the rank and the zombie records
  // (cloudsave.js) with it. Two things follow from that:
  //   - They can only be carried once the row was read in this visit. When that read failed
  //     (no connection at start), it is done again before anything is written.
  //   - A page that was left open must not put its old copy back over what another device
  //     wrote since. So the write is conditional: cloudsave.pack() returns a filter on the
  //     marks this page last saw, and when no row matches, nothing was written and
  //     cloudsave.js reads again (missed()).
  function body() { var o = snapshot(), c = M.cloudsave ? M.cloudsave.pack(o) : ""; return c === false ? null : { data: o, cond: c }; }
  function push(keepalive) {
    if (!S.session || S.pushing) return Promise.resolve(false);
    S.pushing = true; S.dirty = false;
    var uid = S.session.uid, cs = M.cloudsave;
    function mine() { return !!S.session && S.session.uid === uid; }
    function fail(msg) { S.pushing = false; S.lastPush = Date.now(); if (mine()) S.dirty = true; if (msg) S.status = msg; return false; }
    return token().then(function (tk) {
      if (!tk) { fail(""); return false; } // no connection, or the session has just ended
      if (!cs) return body();
      if (cs.seen()) {
        if (keepalive) { // the page is closing: no time to wait for anything
          if (cs.state.plain) return null; // no condition and no time to look first: better nothing than an old copy
          cs.now(); return body();
        }
        return cs.sync().then(function () { return mine() ? body() : null; });
      }
      if (keepalive) return null;
      if (S.session.owed) { // the sign-in could not read the row: finish it now, it sends the progress itself
        S.pushing = false; S.lastPush = Date.now();
        enter(S.session.owed.isNew).then(function (ok) { if (!ok && mine()) S.dirty = true; }); // not this time: the timer tries again
        return false;
      }
      return fetchProfile().then(function (row) {
        if (!row || !mine()) return null;
        cs.enter(row.data);
        return body();
      });
    }).then(function (b) {
      if (b === false) return false;
      if (!b || !mine()) return fail("");
      var q = "/rest/v1/profiles?id=eq." + encodeURIComponent(uid), h = { Prefer: "return=minimal" };
      if (b.cond) { q += b.cond + "&select=id"; h.Prefer = "return=representation"; }
      if (keepalive) h._keepalive = true;
      return req("PATCH", q, { data: b.data, updated_at: new Date().toISOString() }, S.session.access, h).then(function (r) {
        if (!r.ok) {
          if (b.cond && r.status === 400 && code(r) !== "23514" && cs) cs.plain(); // the server does not take the condition: go without
          return fail(message(r));
        }
        if (b.cond && !(Array.isArray(r.body) && r.body.length)) { // another device wrote in between: nothing was changed
          if (!cs || !mine()) return fail("");
          return cs.missed().then(function () { return fail(""); }, function () { return fail(""); });
        }
        S.pushing = false; S.lastPush = Date.now(); S.status = "";
        if (cs && mine()) cs.pushed(b.data);
        return true;
      });
    }).catch(function () { return fail(""); });
  }
  // every M.save() marks the progress as changed; it is sent a few seconds later
  var rawSave = M.save;
  M.save = function () { rawSave(); if (S.session) S.dirty = true; };

  // After signing in or registering: take the account's progress, or give a new account the guest's.
  // Until that is done the session says so (owed), and it is done again at the next write or the next
  // visit: otherwise a sign-in whose first read failed would later write the guest's progress over the account's.
  function enter(isNew) {
    if (!S.session || S.entering) return Promise.resolve(false);
    var uid = S.session.uid;
    function mine() { return !!S.session && S.session.uid === uid; }
    S.entering = true;
    keepGuest();
    S.session.owed = { isNew: !!isNew }; saveSession();
    if (M.cloudsave) M.cloudsave.signing(isNew);
    return fetchProfile().then(function (row) {
      if (!row || !mine()) return false;
      var has = row.data && typeof row.data === "object" && Object.keys(row.data).length > 0;
      // what the player had before signing in: a brand-new account may carry part of it over
      var carry = { shells: M.data.shells, paints: (M.data.paints || []).slice(), knives: (M.data.knives || []).slice() };
      return (M.wallet && M.wallet.sync ? M.wallet.sync(carry, true) : Promise.resolve()).then(function () {
        if (!mine()) return false;
        if (has && !isNew) applyData(row.data); else S.dirty = true;
        delete S.session.owed; saveSession();
        if (M.cloudsave) M.cloudsave.enter(row.data); // the rank and the zombie records
        changed();
        S.entering = false;
        if (S.dirty) push();
        return true;
      });
    }).then(function (ok) { S.entering = false; return ok; }, function () { S.entering = false; return false; });
  }

  // ---- register / sign in / sign out ------------------------------------------------------
  function passError(p) { return String(p || "").length < 6 ? T("密码至少 6 位", "The password needs at least 6 characters") : ""; }
  function register(name, pass, k) {
    k = k || 0;
    var e = nameError(name) || passError(pass); if (e) return Promise.resolve({ ok: false, msg: e });
    name = cleanName(name);
    return req("POST", "/auth/v1/signup", { email: emailFor(name, k), password: String(pass), data: { username: name } }).then(function (r) {
      if (!r.ok && code(r) === "email_address_invalid" && k + 1 < CFG.domains.length) return register(name, pass, k + 1);
      if (!r.ok) return { ok: false, msg: message(r) };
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
      if (!r.ok || !r.body || !r.body.access_token) return { ok: false, msg: message(r) };
      takeTokens(r.body, name, k);
      return enter(false).then(function (ok) { return { ok: true, msg: ok ? "" : S.status }; });
    });
  }
  function signOut() {
    if (!S.session) return Promise.resolve();
    var tk = S.session.access;
    // a rank change of the last seconds goes to the account before the session ends
    if (M.cloudsave && M.cloudsave.seen()) M.cloudsave.now();
    return (S.dirty ? push() : Promise.resolve()).then(function () {
      req("POST", "/auth/v1/logout?scope=local", null, tk); // best effort
      dropSession(); changed();
    });
  }

  // ---- UI -------------------------------------------------------------------------------------
  var INPUT = "padding:10px 12px;background:#101a2a;border:2px solid #000;color:#F2EBDC;font:600 15px/1 inherit;user-select:text";
  // the rank's own line: cloudsave.js says where it stands, and offers a button when the player has to decide
  function rankLine() {
    var c = M.cloudsave && M.cloudsave.status(); if (!c) return "";
    return "<p style='" + (c.level === "ask" ? "color:#FFD166" : c.level === "ok" ? "" : "opacity:.8") + "'>" + M.esc(c.text) + "</p>" +
      (c.action ? "<div class='fm-row' style='margin-top:-6px'><button class='fm-btn pri' data-a='rank' data-c='" + c.action + "'>" + M.esc(c.label) + "</button></div>" : "");
  }
  function open() {
    var dlg = M.modal(""), mode = "in", busy = false;
    function draw(msg, okMsg) {
      var p = S.profile, html = "<h2>" + T("账号", "Account") + "<small>ACCOUNT</small></h2>";
      if (S.session) {
        html += "<p>" + T("已登录：", "Signed in as ") + "<b style='color:#2FE0CF'>" + M.esc((p && p.username) || S.session.name || "") + "</b>" +
          (p && p.is_dev ? " <b style='color:#FFD166'>DEV</b> · " + T("所有涂装和刀都可以直接使用", "every paint and knife can be used") : "") + "</p>" +
          "<p>" + T("弹壳、涂装、刀、教程进度和生涯战绩会自动保存到这个账号，换设备登录就能接着用。", "Shells, paints, knives, tutorial progress and career numbers are saved to this account automatically and follow you to other devices.") + "</p>" +
          rankLine() +
          (walletOn() ? "<p style='opacity:.8'>" + T("弹壳和已拥有的涂装、刀由服务器记账，改本地存档不会生效。", "Shells and owned paints and knives are kept by the server; editing the local save changes nothing.") + "</p>" : "") +
          (S.status ? "<p style='color:#ff7a6b'>" + M.esc(S.status) + "</p>" : "") + (okMsg ? "<p style='color:#2FE0CF'>" + M.esc(okMsg) + "</p>" : "") +
          "<div class='fm-row'><button class='fm-btn' data-a='sync'>" + T("立即同步", "Sync now") + "</button><button class='fm-btn' data-a='wardrobe'>" + T("打开衣柜", "Open the wardrobe") + "</button>" +
          "<button class='fm-btn' data-a='out'>" + T("退出登录", "Sign out") + "</button><button class='fm-btn' data-a='close'>" + T("关闭", "Close") + "</button></div>";
      } else {
        var reg = mode === "reg";
        html += "<div class='fm-row' style='margin-top:6px'><button class='fm-btn" + (reg ? "" : " pri") + "' data-a='tab-in'>" + T("登录", "Sign in") + "</button><button class='fm-btn" + (reg ? " pri" : "") + "' data-a='tab-reg'>" + T("注册新账号", "Register") + "</button></div>" +
          "<p>" + (reg ? T("用户名 2 到 16 个字符（字母、数字、下划线、汉字），密码至少 6 位。没有找回密码的功能，请记好。现在的弹壳、涂装、段位和战绩会带进新账号。", "User name: 2 to 16 characters (letters, digits, underscore, Chinese). Password: at least 6 characters. There is no password recovery, so keep it safe. Your current shells, paints, rank and stats go into the new account.")
            : T("不登录也能玩，进度只存在这个浏览器里。登录后进度跟着账号走。", "You can play without signing in; progress then stays in this browser. Signed in, it follows the account.")) + "</p>" +
          "<div class='fm-row' style='flex-direction:column;align-items:stretch;gap:10px;max-width:320px'>" +
          "<input data-f='name' maxlength='16' placeholder='" + T("用户名", "User name") + "' autocomplete='username' spellcheck='false' style='" + INPUT + "'>" +
          "<input data-f='pass' type='password' placeholder='" + T("密码", "Password") + "' autocomplete='" + (reg ? "new-password" : "current-password") + "' style='" + INPUT + "'>" +
          (reg ? "<input data-f='pass2' type='password' placeholder='" + T("再输一次密码", "Password again") + "' autocomplete='new-password' style='" + INPUT + "'>" : "") + "</div>" +
          (msg ? "<p style='color:#ff7a6b'>" + M.esc(msg) + "</p>" : "") +
          "<div class='fm-row'><button class='fm-btn pri' data-a='go'" + (busy ? " disabled" : "") + ">" + (busy ? T("请稍候…", "Please wait…") : reg ? T("注册", "Register") : T("登录", "Sign in")) + "</button><button class='fm-btn' data-a='close'>" + T("关闭", "Close") + "</button></div>";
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
        if (!r.ok) return draw(r.msg);
        M.sfx("buy_ok"); M.toast(M.fmt(T("已登录：{n}", "Signed in as {n}"), { n: (S.profile && S.profile.username) || name }));
        draw("", r.msg ? "" : T("进度已同步", "Progress synced"));
      });
    }
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b || b.disabled) return;
      var a = b.dataset.a;
      if (a === "close") return dlg.close();
      if (a === "tab-in") { mode = "in"; return draw(); }
      if (a === "tab-reg") { mode = "reg"; return draw(); }
      if (a === "go") return go();
      if (a === "wardrobe") { dlg.close(); if (M.skins) M.skins.open(); return; }
      if (a === "rank") { if (b.dataset.c === "choose") dlg.close(); if (M.cloudsave) M.cloudsave.act(b.dataset.c); if (b.dataset.c !== "choose") draw(); return; }
      if (a === "sync") return push().then(function (ok) { return (M.wallet && M.wallet.sync ? M.wallet.sync() : Promise.resolve()).then(function () { draw("", ok ? T("已同步", "Synced") : ""); }); });
      if (a === "out") return signOut().then(function () { draw(); });
    });
    dlg.box.addEventListener("keydown", function (e) { if (e.code === "Enter" || e.code === "NumpadEnter") go(); });
    draw();
  }

  // ---- wiring -------------------------------------------------------------------------------
  loadSession();
  M.account = { open: open, register: register, signIn: signIn, signOut: signOut, push: push, name: function () { return S.session ? ((S.profile && S.profile.username) || S.session.name) : ""; },
    signedIn: function () { return !!S.session; }, uid: function () { return S.session ? S.session.uid : ""; }, rpc: rpc, read: read, touch: function () { if (S.session) S.dirty = true; }, emailFor: emailFor, nameError: nameError, state: S, config: CFG };
  // skins.js and knife.js ask this: the developer account owns every paint and knife
  M.dev = { on: function () { return !!(S.session && S.profile && S.profile.is_dev); }, open: open };
  M.register({
    install: function () {
      var uid = S.session && S.session.uid;
      if (S.session && S.session.owed) enter(S.session.owed.isNew); // the last sign-in never got to read the row
      else if (S.session) fetchProfile().then(function (row) { // a returning player: take what the account has
        return (M.wallet && M.wallet.sync ? M.wallet.sync() : Promise.resolve()).then(function () {
          if (!S.session || S.session.uid !== uid) return;
          if (row && row.data && Object.keys(row.data).length) applyData(row.data);
          if (row && M.cloudsave) M.cloudsave.enter(row.data);
          changed();
        });
      });
      else if (M.wallet && M.wallet.peek) M.wallet.peek(); // signed out: is there a gift worth signing in for?
      if (!S.timer && root.setInterval) S.timer = root.setInterval(function () { if (S.dirty && S.session && Date.now() - S.lastPush > 4000) push(); }, 2000);
      if (root.addEventListener) root.addEventListener("pagehide", function () { if (S.dirty && S.session) push(true); });
    }
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
