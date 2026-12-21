/*
 * src/meta/wallet.js - shells (弹壳): a cosmetic-only currency.
 * Earned by the daily sign-in, by finishing matches and by finishing the
 * tutorials; spent on gun paints (skins.js) and knives (knife.js). It never buys
 * anything that changes how a gun shoots.
 *
 * Two ways of keeping it:
 *   - a guest (not signed in): in this browser only, as before;
 *   - a signed-in account: on the server. The balance, the owned paints / knives and
 *     the sign-in streak live in the database (tools/accounts.sql, part 2) and only
 *     change through its functions: fo_sign, fo_earn (capped per reward, per day and
 *     in rate), fo_buy (server prices), fo_claim_gift. M.data.shells / paints /
 *     knives / sign are then a copy for the menus; editing them changes nothing,
 *     the next answer from the server overwrites them.
 * If the database does not have those functions yet, a signed-in account works the
 * old way (client-written), so the game keeps working before the SQL script is run.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T;
  var SIGN = { base: 50, step: 10, max: 120 };          // day 1 = 50, +10 per consecutive day, capped
  var MATCH = { win: 40, loss: 15, draw: 25, zombieWave: 12, zombieKills: 4, cap: 400, tutorial: 150 };
  var FLAG = "faceoff.wallet.on";                        // uid whose wallet is known to be on the server
  var W = { on: false, w: null, gifts: [], peeked: null, queue: [], busy: false, timer: null, syncing: null };

  function store() { try { return root.localStorage; } catch (e) { return null; } }
  function acct() { return M.account; }
  function signedIn() { return !!(acct() && acct().signedIn()); }
  function server() { return W.on && signedIn(); }
  function refreshUi() {
    try { if (M.skins && M.skins.refresh) M.skins.refresh(); } catch (e) {}
    try { if (M.knife && M.knife.apply) M.knife.apply(); } catch (e) {}
    try { if (M.menu && M.menu.refresh) M.menu.refresh(); } catch (e) {}
  }
  // take the server's wallet as the truth and copy it for the menus
  function take(w) {
    if (!w || typeof w !== "object") return;
    W.w = w; W.gifts = Array.isArray(w.gifts) ? w.gifts : [];
    M.data.shells = w.shells | 0; M.data.earned = w.earned | 0;
    M.data.paints = ["stock"].concat((w.paints || []).filter(function (x) { return x !== "stock"; }));
    M.data.knives = (w.knives || []).slice();
    var sg = w.sign || {};
    M.data.sign = { last: sg.last || "", streak: sg.streak | 0, total: sg.total | 0 };
    M.save(); refreshUi();
    if (w.warning && W.warnShown !== w.warning) { W.warnText = String(w.warning); warn(); }
    var g = gift();
    if (g && g.state === "claim" && !W.told) { W.told = true; M.toast(M.fmt(T("{t}：{n} 弹壳，{d} 天内在主页领取", "{t}: {n} shells, claim it on the home screen within {d} days"), { t: g.title, n: g.amount, d: g.days }), 5000); }
  }
  // A warning the developers put on this account (profiles.warning). It is shown once, outside a match;
  // closing it tells the server it was read.
  function warn() {
    var text = W.warnText; if (!text || !M.modal) return;
    var c = M.ctx; if (c && c.game && c.game.inMatch) return;            // not in the middle of a round: the timer tries again
    W.warnText = null; W.warnShown = text;
    var dlg = M.modal("<h3>" + T("来自开发组的警告", "A warning from the developers") + "</h3><p style='line-height:1.75;margin:10px 0 0'>" + M.esc(text).replace(/\n/g, "<br>") + "</p><div style='text-align:right;margin-top:16px'><button class='fm-btn pri' data-a='ok' style='display:inline-block;width:auto;min-width:120px;flex:none'>" + T("知道了", "I understand") + "</button></div>",
      function () { acct().rpc("fo_ack_warning", {}).then(function (r) { if (!r || !r.ok || !r.body || !r.body.ok) W.warnShown = null; }); });
    var ok = dlg.box.querySelector("[data-a='ok']"); if (ok) ok.addEventListener("click", function () { dlg.close(); });
  }
  function setOn(v) {
    W.on = !!v;
    var st = store(); if (!st) return;
    try { if (v && signedIn()) st.setItem(FLAG, acct().uid()); else st.removeItem(FLAG); } catch (e) {}
  }
  // read the wallet (after signing in, at start, after "sync now"). `carry` = what a
  // guest had, offered to a brand-new account. Resolves when local data is up to date.
  function sync(carry, fresh) {
    if (!signedIn()) return Promise.resolve(false);
    if (fresh) { W.on = false; W.w = null; W.gifts = []; }
    if (W.syncing) return W.syncing;
    W.syncing = acct().rpc("fo_wallet", { p_carry: carry || null }).then(function (r) {
      W.syncing = null;
      if (r.missing) { setOn(false); return false; }              // database not upgraded: old client-side wallet
      if (r.ok && r.body && r.body.ok) { setOn(true); take(r.body.wallet); flush(); return true; }
      return W.on;                                                   // no answer: keep what we believed
    }, function () { W.syncing = null; return W.on; });
    return W.syncing;
  }
  function left() { W.on = false; W.w = null; W.gifts = []; W.queue = []; W.warnText = null; W.warnShown = null; setOn(false); peek(); }
  // signed out: which gifts run, so the menu can say "sign in to take it"
  function peek() {
    if (!acct() || !acct().rpc || signedIn()) return Promise.resolve();
    return acct().rpc("fo_gifts", {}, true).then(function (r) {
      W.peeked = r.ok && Array.isArray(r.body) ? r.body : null;
      if (M.menu && M.menu.refresh) M.menu.refresh();
    }, function () {});
  }

  var ERR = {
    daily: ["今天的弹壳已经到上限（3000），明天再来", "Today's shell limit (3000) is reached"],
    rate: ["结算太频繁，这次没有弹壳", "Too many payouts in a row: no shells this time"],
    short: ["弹壳不够", "Not enough shells"],
    signed: ["今天已经签到过了，明天再来", "Already signed in today"],
    claimed: ["这份礼物已经领过了", "This gift was already taken"],
    ended: ["这份礼物已经过期", "This gift has ended"],
    "new": ["这份礼物只发给公告之前注册的账号", "This gift is only for accounts made before the announcement"],
    net: ["连不上服务器，稍后会自动重试", "The server cannot be reached; it will be retried"]
  };
  function errText(e) { var x = ERR[e]; return x ? T(x[0], x[1]) : T("服务器没有受理：", "The server refused: ") + e; }
  // one call that changes the wallet; resolves to the function's answer ({ok, error, awarded, wallet})
  function call(fn, args) {
    return acct().rpc(fn, args).then(function (r) {
      if (r.missing) { setOn(false); return { ok: false, error: "missing" }; }
      if (!r.ok || !r.body) return { ok: false, error: "net", net: true };
      if (r.body.wallet) take(r.body.wallet);
      return r.body;
    }, function () { return { ok: false, error: "net", net: true }; });
  }
  // rewards wait in a queue so that a lost connection does not lose them
  function flush() {
    if (W.busy || !W.queue.length || !server()) return;
    var job = W.queue[0];
    if (Date.now() - job.at > 15 * 60000) { W.queue.shift(); return flush(); }
    W.busy = true;
    call("fo_earn", { p_kind: job.kind, p_amount: job.n, p_ref: job.ref || null }).then(function (b) {
      W.busy = false;
      if (b.net) return;                                     // stays queued; the timer tries again
      W.queue.shift();
      if (b.ok) M.toast("+" + b.awarded + " " + T("弹壳", "shells") + (job.why ? " · " + job.why : "") + (b.awarded < job.n ? " · " + T("已到今日上限", "daily limit") : ""));
      else if (b.error !== "once" && b.error !== "missing") M.toast(errText(b.error));
      flush();
    });
  }
  function kindOf(why) {
    why = String(why || "");
    return /^contracts?:/.test(why) ? "contract" : /^rivalry:/.test(why) ? "rivalry" : "other";
  }

  // add(n, why[, kind, ref]): kind is the server's reward kind (match / zombie / tutorial /
  // contract / rivalry / other); callers that give none are filed by their `why`.
  function add(n, why, kind, ref) {
    n = Math.max(0, Math.round(n)); if (!n) return 0;
    if (server()) {
      var k = kind || kindOf(why);
      W.queue.push({ kind: k, n: n, ref: ref || null, why: /^[a-z]+s?:/.test(String(why || "")) ? "" : why, at: Date.now() });
      if (W.queue.length > 24) W.queue.shift();
      flush();
      return n;
    }
    M.data.shells += n; M.data.earned += n; M.save();
    M.toast("+" + n + " " + T("弹壳", "shells") + (why ? " · " + why : ""));
    if (M.menu && M.menu.refresh) M.menu.refresh();
    return n;
  }
  // guests only; a signed-in account buys through buy()
  function spend(n) { if (server() || M.data.shells < n) return false; M.data.shells -= n; M.save(); if (M.menu && M.menu.refresh) M.menu.refresh(); return true; }
  // buy a paint or a knife. Resolves to { ok, msg }.
  function buy(kind, id, price) {
    var key = kind === "knife" ? "knives" : "paints";
    if (!server()) {
      if (M.data.shells < price) return Promise.resolve({ ok: false, msg: M.fmt(T("弹壳不够，还差 {n}", "Not enough shells, {n} short"), { n: price - M.data.shells }) });
      M.data.shells -= price;
      M.data[key] = (M.data[key] || []).concat([id]); M.save();
      if (M.menu && M.menu.refresh) M.menu.refresh();
      return Promise.resolve({ ok: true });
    }
    return call("fo_buy", { p_kind: kind, p_id: id }).then(function (b) {
      if (b.ok) return { ok: true };
      if (b.error === "missing") return buy(kind, id, price);
      return { ok: false, msg: b.error === "short" ? M.fmt(T("弹壳不够，还差 {n}", "Not enough shells, {n} short"), { n: b.short | 0 }) : errText(b.error) };
    });
  }

  // ---- daily sign-in ---------------------------------------------------------
  function ymd(d) { return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2); }
  function yesterday(of) { return ymd(new Date((of ? new Date(of + "T12:00:00") : new Date()).getTime() - 864e5)); }
  function today() { return server() && W.w && W.w.today ? String(W.w.today) : M.today(); } // the server's day for an account
  function canSign() { return M.data.sign.last !== today(); }
  function nextReward() {
    var s = M.data.sign, streak = s.last === yesterday(server() && W.w ? today() : null) ? s.streak + 1 : 1;
    return { streak: streak, amount: Math.min(SIGN.max, SIGN.base + SIGN.step * (streak - 1)) };
  }
  function signIn() {
    if (!canSign()) { M.toast(T("今天已经签到过了，明天再来", "Already signed in today")); return false; }
    if (server()) {
      call("fo_sign", {}).then(function (b) {
        if (b.ok) { M.sfx("buy_ok"); M.toast("+" + b.awarded + " " + T("弹壳", "shells") + " · " + M.fmt(T("连续签到第 {n} 天", "day {n} streak"), { n: b.streak })); }
        else M.toast(errText(b.error));
        if (M.menu && M.menu.refresh) M.menu.refresh();
      });
      return true;
    }
    var r = nextReward(), s = M.data.sign;
    s.streak = r.streak; s.last = M.today(); s.total = (s.total || 0) + 1; M.save();
    M.sfx("buy_ok");
    add(r.amount, M.fmt(T("连续签到第 {n} 天", "day {n} streak"), { n: r.streak }));
    return true;
  }

  // ---- gifts (server only) -----------------------------------------------------
  // what the menu shows: { id, amount, title, until, state: "claim" | "signin" | "claimed" | "new" }
  function gift() {
    var list = server() ? W.gifts : (!signedIn() && W.peeked) || [], g = null, i;
    for (i = 0; i < list.length; i++) { if (!list[i].claimed && (list[i].eligible !== false)) { g = list[i]; break; } }
    if (!g) return null;
    var end = new Date(g.ends_at), left = Math.max(0, end.getTime() - Date.now());
    if (!(left > 0)) return null;
    return { id: g.id, amount: g.amount | 0, title: T(g.zh || "礼物", g.en || "Gift"), until: end, days: Math.ceil(left / 864e5), state: server() ? "claim" : "signin" };
  }
  function claimGift(id) {
    if (!server()) { if (acct()) acct().open(); return Promise.resolve(false); }
    return call("fo_claim_gift", { p_id: id }).then(function (b) {
      if (b.ok) { M.sfx("buy_ok"); M.toast("+" + b.awarded + " " + T("弹壳", "shells") + " · " + T("礼物已到账", "gift received"), 3200); }
      else M.toast(errText(b.error));
      if (M.menu && M.menu.refresh) M.menu.refresh();
      return !!b.ok;
    });
  }

  // ---- match rewards ----------------------------------------------------------
  var paid = null; // one payout per match
  function bind(ctx) {
    var ev = ctx.sim && ctx.sim.events; if (!ev || !ev.on) return;
    var token = (paid = {});
    function once(fn) { return function (e) { if (paid !== token || token.done) return; if (ctx.spectate || ctx.params.has("auto")) return; token.done = true; fn(e || {}); }; }
    ev.on("match:end", once(function (e) {
      if (ctx.gameMode === "zombie") return; // zombie runs pay on zombie:end
      if (M.anticheat && M.anticheat.tainted && M.anticheat.tainted()) { M.toast(T("这局检测到数据被修改：不发弹壳，赢了也不加段位分", "Modified game data was detected: no shells, and a win adds no rank points")); return; }
      var me = M.me(), team = me ? me.team : 0;
      var won = e.winnerTeam === team, draw = e.winnerTeam === null || e.winnerTeam === undefined;
      add(draw ? MATCH.draw : won ? MATCH.win : MATCH.loss, draw ? T("平局", "draw") : won ? T("对局胜利", "match won") : T("打完一局", "match played"), "match");
    }));
    ev.on("zombie:end", once(function (e) {
      var base = (e.wave || 0) * MATCH.zombieWave + Math.floor((e.kills || 0) / MATCH.zombieKills);
      var n = Math.min(MATCH.cap, Math.round(base * (e.shellMul || 1)));
      add(n, M.fmt(T("撑到第 {w} 波", "reached wave {w}"), { w: e.wave || 0 }), "zombie");
    }));
  }

  // ---- unified profile save code (export / import) ---------------------------
  var REC_Z_KEY = "fo.zombie.records.v1";
  function fnv(str) {
    var h = 2166136261 >>> 0;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h.toString(16).padStart(8, "0");
  }
  function b64enc(s) {
    if (typeof btoa === "function") return btoa(unescape(encodeURIComponent(s)));
    return Buffer.from(s, "utf8").toString("base64");
  }
  function b64dec(s) {
    if (typeof atob === "function") return decodeURIComponent(escape(atob(s)));
    return Buffer.from(s, "base64").toString("utf8");
  }
  function exportCode() {
    var zRec = {};
    try { zRec = JSON.parse(root.localStorage.getItem(REC_Z_KEY) || "{}"); } catch (e) { zRec = {}; }
    var raw = JSON.stringify({ v: 2, meta: M.data, zombie: zRec });
    return "FO2:" + fnv(raw) + ":" + b64enc(raw);
  }
  function importCode(code) {
    try {
      var s = String(code || "").trim();
      var parts = s.split(":");
      if (parts.length !== 3 || parts[0] !== "FO2") return { ok: false, reason: "format" };
      var raw = b64dec(parts[2]);
      if (fnv(raw) !== parts[1]) return { ok: false, reason: "checksum" };
      var parsed = JSON.parse(raw);
      if (!parsed || parsed.v !== 2 || !parsed.meta || typeof parsed.meta !== "object") return { ok: false, reason: "schema" };
      var m = parsed.meta, srv = server(); // an account's shells and items are the server's: a save code cannot set them
      if (!srv && typeof m.shells === "number") M.data.shells = Math.max(0, Math.round(m.shells));
      if (!srv && typeof m.earned === "number") M.data.earned = Math.max(0, Math.round(m.earned));
      if (!srv && m.sign && typeof m.sign === "object") M.data.sign = m.sign;
      if (!srv && Array.isArray(m.paints)) M.data.paints = m.paints.indexOf("stock") >= 0 ? m.paints : ["stock"].concat(m.paints);
      if (m.equip && typeof m.equip === "object") M.data.equip = m.equip;
      if (m.tut && typeof m.tut === "object") M.data.tut = m.tut;
      if (m.career && typeof m.career === "object") M.data.career = m.career;
      if (m.contracts && typeof m.contracts === "object") M.data.contracts = m.contracts;
      if (m.telemetry && typeof m.telemetry === "object") M.data.telemetry = m.telemetry;
      if (m.loadouts && typeof m.loadouts === "object") M.data.loadouts = m.loadouts;
      if (m.profiles && typeof m.profiles === "object") M.data.profiles = m.profiles;
      if (m.aimview && typeof m.aimview === "object") M.data.aimview = m.aimview;
      if (m.perf && typeof m.perf === "object") M.data.perf = m.perf;
      if (m.combatux && typeof m.combatux === "object") M.data.combatux = m.combatux;
      if (typeof m.touchSens === "number") M.data.touchSens = m.touchSens;
      if (!srv && Array.isArray(m.knives)) M.data.knives = m.knives;
      if (typeof m.knife === "string") M.data.knife = m.knife;
      if (m.gfx === "real" || m.gfx === "toon") M.data.gfx = m.gfx;
      if (m.ink === "full" || m.ink === "thin" || m.ink === "off") M.data.ink = m.ink;
      M.save();
      if (parsed.zombie && typeof parsed.zombie === "object") {
        try { root.localStorage.setItem(REC_Z_KEY, JSON.stringify(parsed.zombie)); } catch (e2) {}
      }
      if (M.gfx && M.gfx.apply) { try { M.gfx.apply(); } catch (e4) {} }
      if (M.skins && M.skins.refresh) { try { M.skins.refresh(); } catch (e3) {} }
      if (M.menu && M.menu.refresh) M.menu.refresh();
      return { ok: true };
    } catch (e) { return { ok: false, reason: "parse" }; }
  }
  function openSync() {
    var code = exportCode();
    var dlg = M.modal(
      "<h2>" + T("档案备份 / 恢复", "Profile Save Code") + "<small>SYNC</small></h2>" +
      "<p>" + T("复制下方存档码可备份弹壳、涂装、生涯战绩与僵尸纪录；在另一台设备粘贴即可恢复。", "Copy this code to back up your shells, gun paints, career stats, and Zombie records; paste it on another browser to restore.") + "</p>" +
      "<textarea class='fm-sync-out' readonly></textarea>" +
      "<div class='fm-row' style='margin-top:8px'><button class='fm-btn pri' data-a='copy'>" + T("复制存档码", "Copy Save Code") + "</button></div>" +
      "<p style='margin-top:14px'>" + T("粘贴存档码以恢复：", "Paste a Save Code to restore:") + "</p>" +
      "<textarea class='fm-sync-in' placeholder='FO2:...'></textarea>" +
      "<div class='fm-row'><button class='fm-btn pri' data-a='load'>" + T("恢复档案", "Restore Profile") + "</button><button class='fm-btn' data-a='close'>" + T("关闭", "Close") + "</button></div>"
    );
    var taOut = dlg.box.querySelector(".fm-sync-out"), taIn = dlg.box.querySelector(".fm-sync-in");
    taOut.value = code;
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      var a = b.dataset.a;
      if (a === "copy") {
        taOut.select();
        try { navigator.clipboard.writeText(taOut.value); } catch (err) {}
        M.toast(T("存档码已复制", "Save code copied"));
      } else if (a === "load") {
        var res = importCode(taIn.value);
        if (res.ok) { M.toast(T("档案已恢复！", "Profile restored!")); dlg.close(); }
        else M.toast(T("存档码无效或已损坏", "Invalid or corrupted save code"));
      } else if (a === "close") dlg.close();
    });
  }

  if (M.css && root.document) M.css(".fm-dock .fm-chip.go.fm-gift{background:#FFD166;color:#1a1304;border-color:#ffe7a8;margin-bottom:8px}.fm-dock .fm-chip.go.fm-gift i{color:#5a3d00;opacity:.95}.fm-dock .fm-chip.go.fm-gift:hover{filter:brightness(1.06);color:#1a1304}");
  // a returning player whose wallet was on the server last time: stay in server mode until told otherwise
  (function () { var st = store(); try { if (st && signedIn() && st.getItem(FLAG) === acct().uid()) W.on = true; } catch (e) {} })();
  M.wallet = { add: add, spend: spend, buy: buy, canSign: canSign, nextReward: nextReward, signIn: signIn, exportCode: exportCode, importCode: importCode, openSync: openSync,
    server: server, sync: sync, left: left, peek: peek, warn: warn, gift: gift, claimGift: claimGift, state: W, SIGN: SIGN, MATCH: MATCH };
  M.register({
    onMatchStart: bind,
    install: function () {
      if (!W.timer && root.setInterval) W.timer = root.setInterval(function () {
        if (W.warnText) warn();
        if (W.queue.length) flush();
        else if (server() && Date.now() - (W.lastSync || 0) > 10 * 60000) { W.lastSync = Date.now(); sync(); }
      }, 15000);
      if (W.timer && W.timer.unref) W.timer.unref(); // a test run under Node must be able to end
    }
  });
})(typeof globalThis !== "undefined" ? globalThis : window);
