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
 * What is kept with the account: tutorials, loadouts, career numbers (SYNC), the zombie
 * records, daily results and run in progress, written by this client. The same account may
 * be used on several devices, also without a connection: the row is only replaced if it is
 * still the one this device knows (updated_at), and if another device was faster the two
 * copies are joined first (src/meta/cloudsave.js), so neither side's progress is lost. Shells, owned paints / knives and the sign-in streak are different:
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
  var M = root._foM, T = M.T, C = M.cloudsave;
  // bbarcade.fun publishes the same backend as BB.BACKEND (site-kit/bb-config.js); standalone uses the constants
  var BACKEND = (root.BB && root.BB.BACKEND) || {};
  var CFG = {
    url: BACKEND.url || "https://mvbqerbtkkzmgbphkpam.supabase.co",
    key: BACKEND.key || "sb_publishable_O9-FIgNNx_o6_B1lycH3hA_S7sOig8I",
    // domains tried for the made-up address, in order (the auth server rejects some domains)
    domains: BACKEND.domains || ["bigbraindevbros.github.io", "users.noreply.github.com"],
    timeout: 12000
  };
  var SESSION = "faceoff.auth.v1", GUEST = "faceoff.meta.guest", BB_UID = "faceoff.bb.uid";
  var SYNC = ["shells", "earned", "sign", "paints", "equip", "tut", "knives", "knife", "career", "contracts", "telemetry", "loadouts", "profiles", "aimview", "perf", "combatux"];
  var WALLET_KEYS = { shells: 1, earned: 1, sign: 1, paints: 1, knives: 1 }; // the server's once the wallet is on
  var S = { session: null, profile: null, dirty: false, pushing: null, lastPush: 0, wait: 4000, pull: false, base: null, zraw: "", entering: null, status: "", timer: null };
  var store = root.localStorage;
  var bbLocalOp = false, bbWired = false, activeDialogs = [];
  function bbAuth() {
    var b = root.BB && root.BB.auth;
    return b && b.client && b.status !== "off" ? b : null;
  }
  function notifyDialogs() {
    activeDialogs.slice().forEach(function (fn) { try { fn(); } catch (e) {} });
  }
  function bbIsNet(r) {
    var c = String((r && r.code) || ""), e = String((r && r.error) || "");
    return c === "net" || /连不上|没连上/.test(e);
  }
  function bbMsg(r) {
    var c = String((r && r.code) || ""), e = String((r && r.error) || "");
    if (c === "user_already_exists") return T("这个用户名已经被注册了", "That user name is already taken");
    if (/database error saving/i.test(e) || /有人用过|太像别人的/.test(e)) return T("这个用户名有人用过，或者太像别人的，换一个吧", "That user name was used lately or is too close to another one. Pick a different one");
    if (c === "invalid_credentials") return T("用户名或密码不对", "Wrong user name or password");
    if (c === "weak_password") return T("密码太短，至少 6 位", "The password is too short: at least 6 characters");
    if (c === "over_request_rate_limit" || /rate limit/i.test(c + " " + e) || /操作太频繁/.test(e)) return T("操作太频繁，过一会儿再试", "Too many attempts, try again in a while");
    if (c === "signup_disabled") return T("服务器暂时关闭了注册", "Registration is closed on the server for now");
    if (c === "no_session") return T("服务器要求邮箱验证：请在 Supabase 里关掉 Confirm email。", "The server asks for e-mail confirmation: turn off Confirm email in Supabase.");
    if (c === "user_banned") return T("这个账号停用了，或者已经并进别的账号里", "This account is disabled or merged into another account");
    if (c === "name") return T("这个名字不能用，换一个吧", "That name cannot be used");
    if (c === "bad") return T("用户名最多 24 个字，用汉字、字母、数字、下划线，中间可以隔一个空格、点或短横", "Use up to 24 characters: letters, digits, underscore or Chinese, with single spaces, dots or hyphens between them");
    if (c === "taken") return T("这个用户名已经有人用了", "That user name is taken");
    if (c === "often") return T(e || "30 天里最多改 3 次，过几天再来", "You can rename up to 3 times in 30 days. Try again later");
    if (c === "auth") return T("登录过期了，重新登录一次再改", "Sign in again, then rename");
    if (c === "off") return T("账号服务没有加载出来，刷新页面再试。", "Account service did not load. Reload the page and try again.");
    if (c === "PGRST202") return T("改名还没有开通，过一阵再来", "Renaming is not available yet");
    if (bbIsNet(r)) return T("连不上账号服务器，请检查网络后再试。", "The account server cannot be reached. Check the connection and try again.");
    return e || T("操作失败，再试一次", "That did not work, try again");
  }

  // ---- user names -----------------------------------------------------------------
  // 1 to 24 characters: letters, digits, underscore, Chinese, with single spaces, dots or
  // hyphens between them. Compared without case.
  var NAME_MAX = 24;
  function cleanName(n) { return String(n == null ? "" : n).trim().replace(/\s+/g, " "); }
  function nameError(n) {
    n = cleanName(n);
    if (!n) return T("先写个用户名", "Enter a user name");
    if (n.length > NAME_MAX) return T("用户名最多 24 个字符", "The user name can have at most 24 characters");
    if (!/^[A-Za-z0-9_一-鿿](?:[ .·-]?[A-Za-z0-9_一-鿿])*$/.test(n)) return T("用户名用汉字、字母、数字、下划线，中间可以隔一个空格、点或短横", "Use letters, digits, underscore or Chinese characters, with single spaces, dots or hyphens between them");
    return "";
  }
  // SHA-256 as hex (crypto.subtle is not available on every page this runs on)
  function digest(s) {
    var K = [], H = [], n = 2, i, j, t, frac = function (x) { return ((x - Math.floor(x)) * 4294967296) | 0; };
    for (; K.length < 64; n++) { for (j = 2; j * j <= n && n % j; j++); if (j * j > n) { if (H.length < 8) H.push(frac(Math.pow(n, 1 / 2))); K.push(frac(Math.pow(n, 1 / 3))); } }
    var b = unescape(encodeURIComponent(s)), len = b.length, w = [];
    for (i = 0; i < len; i++) w[i >> 2] |= b.charCodeAt(i) << (24 - i % 4 * 8);
    w[len >> 2] |= 128 << (24 - len % 4 * 8);
    var end = ((len + 8) >> 6) * 16 + 15; w[end] = len * 8;
    var rot = function (x, k) { return (x >>> k) | (x << (32 - k)); };
    for (i = 0; i <= end; i += 16) {
      var W = [], h = H.slice();
      for (j = 0; j < 64; j++) {
        if (j < 16) W[j] = w[i + j] | 0;
        else { var x = W[j - 15], y = W[j - 2]; W[j] = (W[j - 16] + (rot(x, 7) ^ rot(x, 18) ^ (x >>> 3)) + W[j - 7] + (rot(y, 17) ^ rot(y, 19) ^ (y >>> 10))) | 0; }
        t = (h[7] + (rot(h[4], 6) ^ rot(h[4], 11) ^ rot(h[4], 25)) + ((h[4] & h[5]) ^ (~h[4] & h[6])) + K[j] + W[j]) | 0;
        h = [(t + (rot(h[0], 2) ^ rot(h[0], 13) ^ rot(h[0], 22)) + ((h[0] & h[1]) ^ (h[0] & h[2]) ^ (h[1] & h[2]))) | 0, h[0], h[1], h[2], (h[3] + t) | 0, h[4], h[5], h[6]];
      }
      for (j = 0; j < 8; j++) H[j] = (H[j] + h[j]) | 0;
    }
    return H.map(function (v) { return ("0000000" + (v >>> 0).toString(16)).slice(-8); }).join("");
  }
  // the part before the @: lower-case ASCII as it is, anything else as _ + 4 hex digits, so two names never
  // collide. An address may have 64 characters there; a name that needs more (13 or more Chinese characters)
  // gets "q-" and a digest instead. Every name that fitted before keeps its address. bbarcade.fun
  // (site-kit/bb-auth.js) and the database (bb_name_local) use the same rule.
  function local(n) {
    var s = cleanName(n).toLowerCase(), out = "p-";
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      out += /[a-z0-9]/.test(c) ? c : "_" + ("0000" + s.charCodeAt(i).toString(16)).slice(-4);
    }
    return out.length > 62 ? "q-" + digest(s).slice(0, 40) : out;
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
    if (/database error saving/i.test(raw)) return T("这个用户名有人用过，或者太像别人的，换一个吧", "That user name was used lately or is too close to another one. Pick a different one");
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
  // Read-only peek of BB.auth state/storage (never copies refresh_token or writes faceoff.auth.v1).
  function peekBB() {
    var bb = bbAuth();
    if (!bb) return null;
    if (bb.status === "in" && bb.user && bb.user.id) {
      return { access: "", exp: 0, uid: String(bb.user.id), name: bb.name || "", dom: 0, bb: true };
    }
    if (bb.status === "wait") {
      try {
        var raw = JSON.parse(store.getItem("bb.auth") || "null");
        var b = raw && (raw.currentSession || raw);
        if (b && b.user && b.user.id) {
          return {
            access: b.access_token || "",
            exp: b.expires_at ? b.expires_at * 1000 : 0,
            uid: String(b.user.id),
            name: (b.user.user_metadata && b.user.user_metadata.username) || "",
            dom: 0,
            bb: true
          };
        }
      } catch (e) {}
    }
    return null;
  }
  function loadSession() {
    if (bbAuth()) { S.session = peekBB(); return; }
    try { S.session = JSON.parse(store.getItem(SESSION) || "null"); } catch (e) { S.session = null; }
    if (S.session && !S.session.refresh) S.session = null;
  }
  function saveSession() {
    if (bbAuth() || (S.session && S.session.bb)) return;
    try { if (S.session) store.setItem(SESSION, JSON.stringify(S.session)); else store.removeItem(SESSION); } catch (e) {}
  }
  function takeTokens(b, name, k) {
    S.session = { access: b.access_token, refresh: b.refresh_token, exp: Date.now() + (b.expires_in || 3600) * 1000, uid: b.user && b.user.id, name: name || (S.session && S.session.name), dom: k != null ? k : (S.session && S.session.dom) || 0 };
    saveSession();
  }
  // a valid access token, refreshed when it is about to run out; null when signed out
  // a deep copy of the synced part of the local progress
  function syncData() {
    var o = {}; SYNC.forEach(function (k) { if (M.data[k] !== undefined) o[k] = JSON.parse(JSON.stringify(M.data[k])); });
    return o;
  }
  function readBBUid() { try { return store.getItem(BB_UID) || ""; } catch (e) { return ""; } }
  function writeBBUid(uid) { try { if (uid) store.setItem(BB_UID, uid); else store.removeItem(BB_UID); } catch (e) {} }
  function clearForeignBB(lastUid) {
    if (!lastUid) return;
    var lastBase = C.base(lastUid);
    if (lastBase && lastBase.data) {
      var mine = syncData();
      if (lastBase.data.acct) mine.acct = C.copy(lastBase.data.acct);
      if (lastBase.data.next) mine.next = C.copy(lastBase.data.next);
      if (C.zombie.owner() === lastUid) { var z = C.zombie.read(); if (z) mine.zm = z; }
      var out = C.copy(mine);
      Object.keys(lastBase.data).forEach(function (k) { if (out[k] === undefined) out[k] = C.copy(lastBase.data[k]); });
      if (lastBase.sent || !C.same(C.fit(out), C.fit(lastBase.data))) {
        C.setLeft({ uid: lastUid, base: lastBase.data, mine: mine });
      }
    }
    C.zombie.write(null); C.setBase(null); writeBBUid("");
    restoreGuest();
  }
  function token(fast) {
    var bb = bbAuth();
    if (bb) {
      if (!S.session) return Promise.resolve(null);
      if (fast && S.session.access && S.session.exp - Date.now() > 5000) return Promise.resolve(S.session.access);
      var uid = S.session.uid;
      return Promise.resolve(bb.client.auth.getSession()).then(function (r) {
        var ses = r && r.data && r.data.session;
        if (!ses || !ses.access_token) {
          if (S.session && S.session.uid === uid && bb.status !== "wait") { dropSession(); changed(); notifyDialogs(); }
          return null;
        }
        if (ses.user && String(ses.user.id) !== uid) return null;
        if (S.session && S.session.uid === uid) {
          S.session.access = ses.access_token;
          S.session.exp = ses.expires_at ? ses.expires_at * 1000 : Date.now() + 3600000;
        }
        return ses.access_token;
      }, function () {
        if (S.session && S.session.uid === uid && S.session.access && S.session.exp - Date.now() > 5000) return S.session.access;
        return null;
      });
    }
    if (!S.session) return Promise.resolve(null);
    if (S.session.exp - Date.now() > 60000) return Promise.resolve(S.session.access);
    return req("POST", "/auth/v1/token?grant_type=refresh_token", { refresh_token: S.session.refresh }).then(function (r) {
      if (r.ok && r.body && r.body.access_token) { takeTokens(r.body); return S.session.access; }
      if (!r.net && (r.status === 400 || r.status === 401 || r.status === 403)) { dropSession(); changed(); } // the session was revoked or has run out
      return null;
    });
  }
  function syncFromBB() {
    if (bbLocalOp) return;
    var bb = bbAuth();
    if (!bb || bb.status === "wait") return;
    if (bb.status !== "in" || !bb.user || !bb.user.id) {
      if (S.session) { dropSession(); changed(); notifyDialogs(); }
      else {
        var stray = readBBUid();
        if (stray) {
          clearForeignBB(stray);
          if (M.wallet && M.wallet.left) M.wallet.left();
          if (M.cloud) M.cloud.leave();
          changed(); notifyDialogs();
        }
      }
      return;
    }
    var uid = String(bb.user.id), name = bb.name || "";
    if (S.session && S.session.uid === uid) {
      if (name && name !== S.session.name) {
        S.session.name = name;
        if (S.profile) S.profile.username = name;
        if (M.cloud) { try { M.cloud.enter(uid, name, null); } catch (x) {} }
        changed(); notifyDialogs();
      }
      return;
    }
    if (S.session && S.session.uid !== uid) dropSession();
    else {
      var prev = readBBUid();
      if (prev && prev !== uid) clearForeignBB(prev);
    }
    S.session = { access: "", exp: 0, uid: uid, name: name, dom: 0, bb: true };
    notifyDialogs();
    enter(false).then(function () { notifyDialogs(); });
  }
  // signed out here. What the account has not received yet is put aside for the next time this player signs in.
  function dropSession() {
    if (S.session) {
      var z = S.entering !== null && C.zombie.read(), left = S.entering !== null ? (z ? { zm: z } : null) : unsent(); // the account's progress was never here: only the records are this player's
      if (left) C.setLeft({ uid: S.session.uid, base: S.base ? S.base.data : null, mine: left });
      C.zombie.write(null); C.setBase(null);
    }
    S.session = null; S.profile = null; S.acct = null; S.next = null; S.base = null; S.entering = null; S.dirty = false; writeBBUid(""); saveSession();
    if (M.wallet && M.wallet.left) M.wallet.left(); restoreGuest(); if (M.cloud) M.cloud.leave();
  }
  function walletOn() { return !!(M.wallet && M.wallet.server && M.wallet.server()); }

  // ---- progress -------------------------------------------------------------------------
  function snapshot() {
    var o = syncData();
    var a = M.cloud && M.cloud.snapshot(); if (a) o.acct = a; else if (S.acct) o.acct = S.acct; // rank and match history (cloudacct.js)
    if (S.next) o.next = S.next; // progress of the new version (next/): not ours, only carried along because the whole column is written
    if (S.session && C.zombie.owner() === S.session.uid) { var z = C.zombie.read(); if (z) o.zm = z; }
    return o;
  }
  // the snapshot as it would be stored: what `server` has and this version does not know is kept, and
  // differences that mean nothing are left out, or two devices would keep answering each other
  function outgoing(server) {
    var o = snapshot(), w = walletOn(); server = server || {};
    Object.keys(server).forEach(function (k) { if (o[k] === undefined || (w && WALLET_KEYS[k])) o[k] = C.copy(server[k]); });
    if (o.acct && server.acct && C.same(C.without(o.acct, "updatedAt"), C.without(server.acct, "updatedAt"))) o.acct = C.copy(server.acct);
    return C.fit(o);
  }
  function unsent() { if (!S.session) return null; var o; try { o = outgoing(S.base && S.base.data); return S.base && C.same(o, S.base.data) && !S.base.sent ? null : S.base || S.dirty ? snapshot() : null; } catch (e) { return null; } }
  function setBase(b) { S.base = b; C.setBase(b); }
  // the rank save of this account. Without `joined` the server's copy or this browser's is used, whichever is further on
  function rank(d, joined) {
    S.acct = d && d.acct || S.acct || null; S.next = d && d.next || S.next || null;
    if (M.cloud && S.session) { try { M.cloud.enter(S.session.uid, (S.profile && S.profile.username) || S.session.name, d && d.acct, joined); } catch (e) { if (root.console) root.console.warn("[account] rank", e); } }
  }
  // take a joined save over into the running game
  function apply(d) {
    applyData(d);
    if (d.zm) C.zombie.write(d.zm);
    S.zraw = C.zombie.raw();
    rank(d, true); changed();
  }
  function applyData(d) {
    var skip = walletOn() ? WALLET_KEYS : {};
    SYNC.forEach(function (k) { if (skip[k]) return; if (d && d[k] != null && (M.data[k] == null || (typeof d[k] === typeof M.data[k] && Array.isArray(d[k]) === Array.isArray(M.data[k])))) M.data[k] = JSON.parse(JSON.stringify(d[k])); });
    if (M.data.paints.indexOf("stock") < 0) M.data.paints.unshift("stock");
    rawSave();
  }
  function keepGuest() { try { if (!store.getItem(GUEST)) store.setItem(GUEST, JSON.stringify(C.without(snapshot(), "zm"))); } catch (e) {} }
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
      return req("GET", "/rest/v1/profiles?select=username,is_dev,data,updated_at&id=eq." + encodeURIComponent(S.session.uid), null, tk).then(function (r) {
        if (!r.ok) { S.status = message(r); return null; }
        var row = r.body && r.body[0];
        if (!row) { S.status = T("账号资料还没建好（数据库脚本运行了吗？）", "The profile row is missing (was the database script run?)"); return null; }
        S.profile = { username: row.username, is_dev: !!row.is_dev };
        return row;
      });
    });
  }
  function playing() { var c = M.ctx; return !!(c && ((c.game && c.game.inMatch) || (c.account && c.account.inMatch))); }
  function time(t) { return Date.parse(t) || 0; }
  // the account's row was read: join it with this device's progress. False = not now (a match is running)
  function take(row) {
    var b = S.base, theirs = row.data && typeof row.data === "object" && !Array.isArray(row.data) ? row.data : {};
    // the last write arrived although its answer did not. Another device may have written since: every write
    // leaves its mark in the list data.sync, and a device that writes keeps the marks it found
    if (b && b.sent && (time(b.sent.at) === time(row.updated_at) || (Array.isArray(theirs.sync) && theirs.sync.indexOf(b.sent.mark) >= 0))) b = { uid: b.uid, stamp: row.updated_at, data: b.sent.data };
    if (b && C.same(C.without(C.without(theirs, "next"), "sync"), C.without(C.without(b.data, "next"), "sync"))) { if (theirs.next) S.next = theirs.next; } // nobody else wrote
    else {
      if (playing()) return false;
      var mine = snapshot(), all = C.merge(b ? b.data : null, mine, theirs, { wallet: walletOn() });
      if (!C.same(C.without(all, "sync"), mine)) apply(all);
    }
    setBase({ uid: S.session.uid, stamp: row.updated_at, data: C.copy(theirs) });
    return true;
  }
  // bring this device and the account to the same state. The row is replaced only if it still is the one we know;
  // otherwise it is read, joined and tried again.
  function step(n, row, keepalive) {
    var uid = S.session.uid;
    function here() { return !!(S.session && S.session.uid === uid); }
    if (!row && (n || S.pull || !S.base || S.base.sent)) {
      if (keepalive) return Promise.resolve(false); // no time to read: it stays in this browser and is joined next time
      return fetchProfile().then(function (r) { return r && here() ? step(n, r) : false; });
    }
    if (row) { if (!take(row)) return Promise.resolve(false); S.pull = false; }
    var b = S.base, out = outgoing(b.data), at = new Date().toISOString();
    S.dirty = false; S.zraw = C.zombie.raw();
    if (C.same(out, b.data)) { S.status = ""; return Promise.resolve(true); }
    var mark = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    out.sync = (Array.isArray(b.data.sync) ? b.data.sync : []).concat(mark).slice(-20);
    return token(keepalive).then(function (tk) {
      if (!tk || !here()) return false;
      setBase({ uid: uid, stamp: b.stamp, data: b.data, sent: { at: at, mark: mark, data: out } }); // written down first: the answer may get lost
      return req("PATCH", "/rest/v1/profiles?id=eq." + encodeURIComponent(uid) + "&updated_at=eq." + encodeURIComponent(b.stamp) + "&select=updated_at", { data: out, updated_at: at }, tk,
        keepalive ? { Prefer: "return=representation", _keepalive: true } : { Prefer: "return=representation" }).then(function (r) {
        if (!here()) return false;
        if (!r.ok) { S.status = message(r); return false; }
        var got = Array.isArray(r.body) && r.body[0];
        if (!got) return n < 3 ? step(n + 1) : false; // another device was faster
        setBase({ uid: uid, stamp: got.updated_at, data: out }); S.status = "";
        return true;
      });
    });
  }
  function push(keepalive) {
    if (!S.session) return Promise.resolve(false);
    if (S.pushing) return keepalive ? Promise.resolve(false) : S.pushing.then(function (ok) { return S.session && S.dirty && ok ? push() : ok; });
    var end = function (ok) { S.pushing = null; S.lastPush = Date.now(); S.wait = ok ? 4000 : Math.min(60000, S.wait * 2); if (!ok && S.session) S.dirty = true; return ok; };
    if (S.entering !== null && (keepalive || playing())) return Promise.resolve(false);
    S.pushing = (S.entering !== null ? enter(S.entering) : step(0, null, keepalive)).then(end, function (e) { if (root.console) root.console.warn("[account] sync", e); return end(false); });
    return S.pushing;
  }
  // every M.save() marks the progress as changed; it is sent a few seconds later
  var rawSave = M.save;
  M.save = function () { rawSave(); if (S.session) S.dirty = true; };

  // after signing in or registering: take the account's progress, or give a new account the guest's
  function enter(isNew) {
    keepGuest();
    var uid = S.session.uid, had = C.zombie.owner();
    if (S.session && S.session.bb) writeBBUid(uid);
    if (had && had !== uid) C.zombie.write(null); // somebody else's zombie records
    C.zombie.own(uid); S.base = null; S.entering = !!isNew; // until the account's progress is here; tried again if the connection drops
    return fetchProfile().then(function (row) {
      if (!row || !S.session || S.session.uid !== uid) return false;
      var has = row.data && typeof row.data === "object" && Object.keys(row.data).length > 0, left = C.left(uid);
      // what the player had before signing in: a brand-new account may carry part of it over
      var carry = { shells: M.data.shells, paints: (M.data.paints || []).slice(), knives: (M.data.knives || []).slice() };
      return (M.wallet && M.wallet.sync ? M.wallet.sync(carry, true) : Promise.resolve()).then(function () {
        if (!isNew && (has || left)) {
          var d = left ? C.merge(left.base, left.mine, row.data || {}, { wallet: walletOn() }) : row.data;
          applyData(d);
          var z = C.zombie.merge(undefined, C.zombie.read(), d.zm, true); if (z) C.zombie.write(z); // records made here before accounts kept them
          rank(d, !!left);
        } else rank(row.data);
        if (left) C.setLeft(null);
        setBase({ uid: uid, stamp: row.updated_at, data: has ? C.copy(row.data) : {} });
        S.entering = null; S.dirty = true; changed();
        push();
        return true;
      });
    });
  }
  // another name for this account, in all games: the server changes it, progress and password stay
  function rename(name) {
    var e = nameError(name); if (e) return Promise.resolve({ ok: false, msg: e });
    if (!S.session) return Promise.resolve({ ok: false, msg: T("请先登录", "Sign in first") });
    if (playing()) return Promise.resolve({ ok: false, msg: T("打完这一局再改名", "Finish the match first") });
    var uid = S.session.uid;
    var bb = bbAuth();
    if (bb) {
      bbLocalOp = true;
      return Promise.resolve().then(function () { return bb.rename(cleanName(name)); }).then(function (r) {
        bbLocalOp = false;
        if (!r || !r.ok) return { ok: false, msg: bbMsg(r) };
        if (!S.session || S.session.uid !== uid) return { ok: true, name: r.name, old: r.old };
        if (S.profile) S.profile.username = r.name;
        S.session.name = r.name;
        if (M.cloud) { try { M.cloud.enter(uid, r.name, null); } catch (x) {} }
        S.dirty = true; changed();
        return { ok: true, name: r.name, old: r.old };
      }, function (err) {
        bbLocalOp = false;
        return { ok: false, msg: bbMsg({ code: "net", error: String(err && err.message || err) }) };
      });
    }
    return rpc("bb_rename", { p_name: cleanName(name) }).then(function (r) {
      var d = r.body || {};
      if (r.missing) return { ok: false, msg: T("改名还没有开通，过一阵再来", "Renaming is not available yet") };
      if (!r.ok) return { ok: false, msg: r.auth ? T("连不上账号服务器，请检查网络后再试。", "The account server cannot be reached. Check the connection and try again.") : message(r) };
      if (!d.ok) return { ok: false, msg: d.code === "taken" ? T("这个用户名已经有人用了", "That user name is taken") : d.code === "often" ? T("30 天里最多改 3 次，", "You can rename 3 times in 30 days. Next: ") + String(d.next || "").slice(0, 10) + T(" 以后再来", "") : d.code === "name" ? T("这个名字不能用，换一个吧", "That name cannot be used") : d.code === "auth" ? T("登录过期了，重新登录一次再改", "Sign in again, then rename") : T("没改成，再试一次", "That did not work, try again") };
      if (!S.session || S.session.uid !== uid) return { ok: true, name: d.name };
      if (S.profile) S.profile.username = d.name;
      S.session.name = d.name; S.session.exp = 0; saveSession(); // the next request gets a token with the new name
      if (M.cloud) { try { M.cloud.enter(uid, d.name, null); } catch (x) {} }
      S.dirty = true; changed();
      return token().then(function () { return { ok: true, name: d.name, old: d.old }; });
    });
  }

  // ---- register / sign in / sign out ------------------------------------------------------
  function passError(p) { return String(p || "").length < 6 ? T("密码至少 6 位", "The password needs at least 6 characters") : ""; }
  // on bbarcade.fun the site's account kit signs in; this side then takes over its user and loads the progress
  function bbAuthOp(call, isNew, name) {
    bbLocalOp = true;
    var bb = bbAuth();
    return Promise.resolve().then(call).then(function (r) {
      if (!r || !r.ok) { bbLocalOp = false; return { ok: false, msg: bbMsg(r), net: bbIsNet(r) }; }
      if (!bb.user || !bb.user.id) { bbLocalOp = false; return { ok: false, msg: T("服务器未返回账号信息", "Server did not return account details") }; }
      if (S.session && S.session.uid !== String(bb.user.id)) dropSession();
      S.session = { access: "", exp: 0, uid: String(bb.user.id), name: bb.name || name, dom: 0, bb: true };
      return enter(isNew).then(function (ok) { bbLocalOp = false; return { ok: true, msg: ok ? "" : S.status }; }, function () { bbLocalOp = false; return { ok: true, msg: S.status }; });
    }, function (err) {
      bbLocalOp = false;
      return { ok: false, msg: bbMsg({ code: "net", error: String(err && err.message || err) }), net: true };
    });
  }
  // a returning player: join what the account has with what was played here
  function resumeSession() {
    if (!C.zombie.owner()) C.zombie.own(S.session.uid);
    S.base = C.base(S.session.uid); S.zraw = C.zombie.raw(); S.pull = true; S.dirty = true;
    fetchProfile().then(function (row) { return (M.wallet && M.wallet.sync ? M.wallet.sync() : Promise.resolve()).then(function () { if (row) changed(); return push(); }); });
  }
  function register(name, pass, k) {
    k = k || 0;
    var e = nameError(name) || passError(pass); if (e) return Promise.resolve({ ok: false, msg: e });
    name = cleanName(name);
    var bb = bbAuth();
    if (bb) return bbAuthOp(function () { return bb.signUp(name, String(pass)); }, true, name);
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
    var bb = bbAuth();
    if (bb) return bbAuthOp(function () { return bb.signIn(name, String(pass)); }, false, name);
    return req("POST", "/auth/v1/token?grant_type=password", { email: emailFor(name, k), password: String(pass) }).then(function (r) {
      // the account may have been created under the next domain of the list
      if (!r.ok && !r.net && code(r) === "invalid_credentials" && k + 1 < CFG.domains.length) return signIn(name, pass, k + 1).then(function (x) { return x.ok ? x : { ok: false, msg: message(r) }; });
      if (!r.ok || !r.body || !r.body.access_token) return { ok: false, msg: message(r), net: !!r.net };
      takeTokens(r.body, name, k);
      return enter(false).then(function (ok) { return { ok: true, msg: ok ? "" : S.status }; });
    });
  }
  function signOut() {
    var bb = bbAuth();
    if (bb) {
      if (!S.session) {
        if (bb.status === "in") return Promise.resolve().then(function () { return bb.signOut(); });
        return Promise.resolve();
      }
      return (unsent() ? push() : Promise.resolve()).then(function () {
        var done = function () { bbLocalOp = false; };
        bbLocalOp = true;
        dropSession(); changed();
        return Promise.resolve().then(function () { return bb.signOut(); }).then(done, done);
      });
    }
    if (!S.session) return Promise.resolve();
    var tk = S.session.access;
    return (unsent() ? push() : Promise.resolve()).then(function () {
      req("POST", "/auth/v1/logout?scope=local", null, tk); // best effort
      dropSession(); changed();
    });
  }

  // ---- UI -------------------------------------------------------------------------------------
  var INPUT = "padding:10px 12px;background:#101a2a;border:2px solid #000;color:#F2EBDC;font:600 15px/1 inherit;user-select:text";
  var PEN = "<svg viewBox='0 0 24 24' width='16' height='16' aria-hidden='true'><path d='M4 20l1-5L16 4l4 4L9 19z M13.5 6.5l4 4' fill='none' stroke='currentColor' stroke-width='2.4' stroke-linejoin='round'/></svg>";
  if (M.css) M.css(".fm-acname{color:#2FE0CF;overflow-wrap:anywhere}.fm-pen{display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;margin-left:6px;padding:0;vertical-align:middle;background:#16233a;border:2px solid #000;color:#F2EBDC;cursor:pointer}.fm-pen:hover,.fm-pen:focus-visible{background:#2FE0CF;color:#08121E}.fm-rename input{flex:1 1 200px;min-width:0}.kf .a{max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:1.3}.sq-tbl td:first-child{max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rk-nmro{flex-wrap:wrap;overflow-wrap:anywhere}");
  // opt.gate = the sign-in page in front of the game: it can only be left by signing in, or, when the
  // server cannot be reached, by playing this visit without an account
  function open(opt) {
    opt = opt || {};
    var onSync = null;
    var wrappedDone = function () {
      if (onSync) { var idx = activeDialogs.indexOf(onSync); if (idx >= 0) activeDialogs.splice(idx, 1); onSync = null; }
      if (typeof opt.done === "function") opt.done();
    };
    var gate = !!opt.gate, down = false, dlg = M.modal("", wrappedDone, gate), mode = "in", busy = false, naming = false;
    if (gate) dlg.veil.classList.add("fm-gate");
    function draw(msg, okMsg) {
      var p = S.profile, html = "<h2>" + (gate ? T("登录后开始游戏", "Sign in to play") : T("账号", "Account")) + "<small>ACCOUNT</small></h2>";
      if (S.session) {
        html += "<p>" + T("已登录：", "Signed in as ") + "<b class='fm-acname'>" + M.esc((p && p.username) || S.session.name || "") + "</b>" + (naming ? "" : " <button class='fm-pen' data-a='pen' title='" + T("改用户名", "Change the user name") + "' aria-label='" + T("改用户名", "Change the user name") + "'>" + PEN + "</button>") +
          ((p && p.is_dev) || (M.dev && M.dev.on()) ? " <b style='color:#FFD166'>DEV</b> · " + T("所有涂装和刀都可以直接使用", "every paint and knife can be used") : "") + "</p>" +
          (naming ? "<div class='fm-row fm-rename'><input data-f='rename' maxlength='24' value='" + M.esc((p && p.username) || S.session.name || "") + "' autocomplete='off' spellcheck='false' aria-label='" + T("新用户名", "New user name") + "' style='" + INPUT + "'><button class='fm-btn pri' data-a='name'" + (busy ? " disabled" : "") + ">" + (busy ? T("请稍候…", "Please wait…") : T("改名", "Rename")) + "</button><button class='fm-btn' data-a='unpen'>" + T("取消", "Cancel") + "</button></div>" +
            "<p style='opacity:.8'>" + T("所有 BB 游戏一起改，进度和密码不变。以后用新名字登录。30 天最多改 3 次。", "Changes in every BB game; progress and password stay. Sign in with the new name from then on. 3 times in 30 days.") + "</p>" + (msg ? "<p style='color:#ff7a6b'>" + M.esc(msg) + "</p>" : "") : "") +
          "<p>" + T("段位、战绩、弹壳、涂装、刀、教程和僵尸模式的纪录都保存在这个账号里，换电脑登录同一个账号就能接着玩。两台都玩过也不会互相盖掉。", "Rank, statistics, shells, paints, knives, tutorials and zombie records are saved to this account and follow you to other devices. Progress made on two devices is joined.") + "</p>" +
          (walletOn() ? "<p style='opacity:.8'>" + T("弹壳和已拥有的涂装、刀由服务器记账，改本地存档不会生效。", "Shells and owned paints and knives are kept by the server; editing the local save changes nothing.") + "</p>" : "") +
          (S.status ? "<p style='color:#ff7a6b'>" + M.esc(S.status) + "</p>" : "") + (okMsg ? "<p style='color:#2FE0CF'>" + M.esc(okMsg) + "</p>" : "") +
          "<div class='fm-row'><button class='fm-btn' data-a='sync'>" + T("立即同步", "Sync now") + "</button><button class='fm-btn' data-a='wardrobe'>" + T("打开衣柜", "Open the wardrobe") + "</button>" +
          "<button class='fm-btn' data-a='out'>" + T("退出登录", "Sign out") + "</button><button class='fm-btn' data-a='close'>" + T("关闭", "Close") + "</button></div>";
      } else {
        var reg = mode === "reg";
        html += "<div class='fm-row' style='margin-top:6px'><button class='fm-btn" + (reg ? "" : " pri") + "' data-a='tab-in'>" + T("登录", "Sign in") + "</button><button class='fm-btn" + (reg ? " pri" : "") + "' data-a='tab-reg'>" + T("注册新账号", "Register") + "</button></div>" +
          "<p>" + (reg ? T("用户名最多 24 个字（汉字、字母、数字、下划线，中间可以隔一个空格、点或短横），密码至少 6 位。没有找回密码的功能，请记好。这个浏览器里原来的段位和进度会带进新账号。", "User name: up to 24 characters (letters, digits, underscore, Chinese, with single spaces, dots or hyphens between them). Password: at least 6 characters. There is no password recovery, so keep it safe. Your current shells and paints go into the new account.")
            : T("段位、弹壳和皮肤都存在账号里，换电脑登录同一个账号就能接着玩。", "Rank, shells and skins are kept in the account: sign in with the same one on any computer and go on.")) + "</p>" +
          "<div class='fm-row' style='flex-direction:column;align-items:stretch;gap:10px;max-width:320px'>" +
          "<input data-f='name' maxlength='24' placeholder='" + T("用户名", "User name") + "' autocomplete='username' spellcheck='false' style='" + INPUT + "'>" +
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
    function doRename() {
      if (busy) return; var n = val("rename"); busy = true; draw();
      rename(n).then(function (r) { busy = false; if (!r.ok) return draw(r.msg); naming = false; M.sfx("buy_ok"); draw("", M.fmt(T("改好了，以后用 {n} 登录", "Done. Sign in as {n} from now on"), { n: r.name })); });
    }
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b || b.disabled) return;
      var a = b.dataset.a;
      if (a === "close") return dlg.close();
      if (a === "temp") { M.cloud.playTemp(); return dlg.close(); }
      if (a === "tab-in") { mode = "in"; return draw(); }
      if (a === "tab-reg") { mode = "reg"; return draw(); }
      if (a === "go") return go();
      if (a === "pen") { naming = true; draw(); var i = dlg.box.querySelector("[data-f=rename]"); if (i && i.select) { i.focus(); i.select(); } return; }
      if (a === "unpen") { naming = false; return draw(); }
      if (a === "name") return doRename();
      if (a === "wardrobe") { dlg.close(); if (M.skins) M.skins.open(); return; }
      if (a === "sync") return push().then(function (ok) { return (M.wallet && M.wallet.sync ? M.wallet.sync() : Promise.resolve()).then(function () { draw("", ok ? T("已同步", "Synced") : ""); }); });
      if (a === "out") return signOut().then(function () { if (M.cloud && M.cloud.state.gate) return dlg.close(); draw(); });
    });
    dlg.box.addEventListener("keydown", function (e) { if (e.code === "Enter" || e.code === "NumpadEnter") { if (naming) doRename(); else if (!S.session) go(); } });
    onSync = function () {
      if (gate && S.session) { dlg.close(); return; }
      draw();
    };
    activeDialogs.push(onSync);
    draw();
    return dlg;
  }

  // ---- wiring -------------------------------------------------------------------------------
  loadSession();
  M.account = { open: open, register: register, signIn: signIn, signOut: signOut, push: push, rename: rename, touch: function () { if (S.session) S.dirty = true; }, name: function () { return S.session ? ((S.profile && S.profile.username) || S.session.name) : ""; },
    signedIn: function () { return !!S.session; }, uid: function () { return S.session ? S.session.uid : ""; }, rpc: rpc, emailFor: emailFor, nameError: nameError, state: S, config: CFG };
  function bbDevUnlockAll() {
    var d = root.BB && root.BB.dev;
    if (!d) return false;
    return typeof d.isUnlockAllActive === "function" ? !!d.isUnlockAllActive() : !!(typeof d.isAuthorized === "function" && d.isAuthorized());
  }
  // skins.js and knife.js ask this: developer accounts and active Developer Mode sessions own every paint and knife
  M.dev = { on: function () { return !!(S.session && S.profile && S.profile.is_dev) || bbDevUnlockAll(); }, open: open };
  M.register({
    install: function () {
      if (root.BB && root.BB.dev && typeof root.BB.dev.onChange === "function") {
        root.BB.dev.onChange(function () { changed(); notifyDialogs(); });
      }
      var bb = bbAuth();
      if (bb && !bbWired) {
        bbWired = true;
        if (bb.on) bb.on(syncFromBB);
        if (bb.ready) Promise.resolve(bb.ready).then(syncFromBB);
      }
      if (bb) {
        var lastUid = readBBUid();
        if (!S.session) {
          if (lastUid && bb.status !== "wait") {
            clearForeignBB(lastUid);
            if (M.wallet && M.wallet.left) M.wallet.left();
            if (M.cloud) M.cloud.leave();
          }
          if (M.wallet && M.wallet.peek) M.wallet.peek();
        } else {
          if (lastUid && lastUid !== S.session.uid) clearForeignBB(lastUid);
          if (lastUid === S.session.uid) resumeSession(); // a returning player
          else enter(false); // first SSO visit or switched account while closed: back up guest and load cleanly
        }
      } else if (S.session) resumeSession(); // standalone returning player
      else if (M.wallet && M.wallet.peek) M.wallet.peek(); // signed out: is there a gift worth signing in for?
      if (!S.timer && root.setInterval) S.timer = root.setInterval(function () { if (!S.session || (root.document && root.document.hidden)) return; if (!S.dirty && C.zombie.raw() !== S.zraw) S.dirty = true; if (S.dirty && Date.now() - S.lastPush > S.wait) push(); }, 2000);
      if (root.addEventListener) root.addEventListener("pagehide", function () { if (S.timer && root.clearInterval) { root.clearInterval(S.timer); S.timer = null; } if (S.session && unsent()) push(true); });
      // back to this window after a while: another device may have been used meanwhile
      if (root.document && root.document.addEventListener) root.document.addEventListener("visibilitychange", function () {
        if (!S.session) return; if (root.document.visibilityState === "hidden") { if (unsent()) push(); return; }
        if (Date.now() - S.lastPush > 20000) { S.pull = true; S.dirty = true; push(); }
      });
    }
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
