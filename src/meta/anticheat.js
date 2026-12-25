/*
 * src/meta/anticheat.js - anti-cheat: what runs, when, and what happens on a finding.
 * The detectors are in acwatch.js, the fog of war in acfog.js; this file feeds them
 * from the running game and talks to the other player's client and to the server.
 *
 * The game is peer to peer and its code is public, so nothing on a player's own
 * machine can be trusted by itself. The design therefore has layers:
 *
 *   1. Take the data away (acfog.js). The host no longer sends the guest the position
 *      of enemies the guest's side cannot see or hear. A wallhack has nothing to draw.
 *   2. Check the other side from here. Each client watches the other human with what it
 *      receives anyway: the host watches the guest's aim (Aim) and the commands the
 *      bundle already sanitises (sim._ac); the guest watches the host's aim and checks
 *      the host's simulation against the rules (HostAudit): health, money, speed, fire
 *      rate, magazine size, damage. This needs no trust in the other client.
 *   3. Check this client. An unmodified client that is being cheated with (a console
 *      command, a user script) notices it: game state that changed between two
 *      simulation steps, game data that changed during a match, a view that turned
 *      without the mouse, input events that no device made. It then says so to the
 *      other player, pays no shells for the match and reports itself. A cheater who
 *      edits the client can remove this layer; layers 1 and 2 are for them.
 *   4. Know who it is. Signed-in players prove their account to each other through the
 *      server (a one-use ticket bound to a nonce from the other side), so a report
 *      names an account and a banned account cannot show a ticket.
 *
 *   0. Keep the console out. On the public site the game's objects are not reachable from the
 *      page (entry.js, bundle patches P43..P48), and key or mouse events made by a script are
 *      dropped before the game sees them.
 *
 * What a finding does depends on what it is. Broken rules are facts: health that went up,
 * a player in the air for longer than any jump, a changed weapon table, sixty shots a
 * second. Those end the match (the honest side loses no points). Statistics are not facts:
 * aim, reaction time, an odd view turn. They are shown, logged and reported, and never end
 * anything. No code in this file bans an account.
 *
 * Messages between the two clients ride the game's reliable channel as {t:"ac", ...};
 * a client without this file ignores them.
 */
(function (root) {
  "use strict";
  var M = root._foM, T = M.T, W = M.acwatch, FOG = M.acfog, U = W.util;
  var VERSION = 2;
  var DEV = (function () { try { return /^(localhost|127\.0\.0\.1|\[::1\])$/.test(root.location.hostname) && !/[?&]seal\b/.test(root.location.search); } catch (e) { return false; } })();
  var X = null;                                   // the running match, or null
  var P = { link: null };                         // the other player's client on the current link
  var LOG = [];                                   // findings of this session (newest last)
  var IN = { down: {}, input: null };            // device input seen (trusted events only)
  var e1 = [0, 0, 0], e2 = [0, 0, 0];

  function now() { return (root.performance && root.performance.now) ? root.performance.now() : Date.now(); }
  function sess() { var c = M.ctx; return (c && c.modules && c.modules.net && c.modules.net.sess) || null; }
  function signedIn() { return !!(M.account && M.account.signedIn && M.account.signedIn()); }
  function peerName() { var s = sess(); return (s && s.peer && s.peer.name) || ""; }
  function roomKey() { var s = sess(); return (s && s.match && s.match.key) || ""; }
  function rand(n) {
    var a = new Uint8Array(n), s = "", abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    if (root.crypto && root.crypto.getRandomValues) root.crypto.getRandomValues(a); else for (var i = 0; i < n; i++) a[i] = Math.floor(Math.random() * 256);
    for (var k = 0; k < n; k++) s += abc.charAt(a[k] & 63);
    return s;
  }

  // ---- findings ---------------------------------------------------------------------------
  var NAMES = {
    aim: ["瞄准数据不像人手操作", "aim that does not look human"],
    host_state: ["房主的对局数据违反规则", "the host's match data breaks the rules"],
    bad_input: ["发送了不可能的操作指令", "sent commands no real client sends"],
    wall_track: ["隔墙持续瞄准看不见的对手", "kept aiming at an unseen enemy through walls"],
    host_move: ["飞行、穿墙或超速", "flying, walking through walls or speeding"],
    host_clock: ["游戏速度被加快", "a sped-up game"],
    self_move: ["角色在飞行、穿墙或超速", "the character was flying, going through walls or speeding"],
    self_tamper: ["页面在游戏载入前就被脚本改动", "a script changed the page before the game loaded"],
    self_state: ["对局数据在两步模拟之间被改动", "match data was changed between two simulation steps"],
    self_data: ["武器或规则数据在对局中被改动", "weapon or rule data was changed during the match"],
    self_input: ["视角或按键不是由鼠标键盘产生的", "view or keys were not produced by a mouse or keyboard"]
  };
  function nameOf(kind) { var n = NAMES[kind]; return n ? T(n[0], n[1]) : kind; }
  function report(kind, score, detail, self) {
    if (!signedIn() || !M.account.rpc) return;
    var who = self ? (M.account.name ? M.account.name() : "") : ((P.verified && P.verified.name) || peerName());
    try {
      M.account.rpc("fo_report", { p_ticket: self ? null : (P.peerTicket || null), p_name: String(who || "").slice(0, 24), p_kind: kind, p_score: Math.round(score) | 0,
        p_room: String(roomKey()).slice(0, 64), p_detail: detail || {} }).then(function () {}, function () {});
    } catch (e) {}
  }
  function banner(text, ms) {
    if (!root.document) return;
    var b = root.document.querySelector(".fm-ac-banner");
    if (!b) { b = M.el("div", "fm-ac-banner"); root.document.body.appendChild(b); }
    b.textContent = text; b.style.display = "block";
    clearTimeout(banner.t); banner.t = setTimeout(function () { b.style.display = "none"; }, ms || 9000);
  }
  // a finding about the other player. Shown once per kind and match when it is strong.
  function flagPeer(kind, score, why, detail) {
    if (!X) return;
    var f = X.flags[kind];
    if (f && f.score >= score) { if (score >= 80 && HARD[kind]) X.hard[kind]++; if (X.hard[kind] >= 2) endMatch("peer", nameOf(kind) + (why ? "（" + why + "）" : "")); return; }
    f = X.flags[kind] = { who: "peer", kind: kind, score: score, why: why || "", at: Date.now(), name: peerName(), shown: f ? f.shown : false, sent: f ? f.sent : false };
    if (score >= 60 && !f.shown) {
      f.shown = true; LOG.push(f); if (LOG.length > 40) LOG.shift();
      banner(T("反作弊：对手", "Anti-cheat: the other player ") + nameOf(kind) + (why ? "（" + why + "）" : ""));
      if (!X.toldLeave) { X.toldLeave = true; M.toast(T("已记录并上报。可以按 Esc 离开这局。", "Recorded and reported. Press Esc to leave the match."), 6000); }
    }
    if (score >= 80 && HARD[kind]) { X.hard[kind] = (X.hard[kind] || 0) + 1; }
    if (score >= 60 && !f.sent) { f.sent = true; report(kind, score, Object.assign({ why: why }, detail || {}), false); }
  }
  // a finding about this client. The match pays nothing and the other player is told.
  function taint(kind, why, detail) {
    if (!X) return;
    var n = (X.taint[kind] = (X.taint[kind] || 0) + 1);
    if (n > 1) return;
    var f = { who: "self", kind: kind, score: 90, why: why || "", at: Date.now(), name: "" };
    LOG.push(f); if (LOG.length > 40) LOG.shift();
    banner(T("反作弊：检测到", "Anti-cheat: ") + nameOf(kind) + T("。这局不发弹壳，赢了也不加段位分，并已告知对方。", ". This match pays no shells, a win adds no rank points, and the other player was told."), 12000);
    send({ k: "taint", kind: kind, why: String(why || "").slice(0, 120) });
    report(kind, 90, Object.assign({ why: why }, detail || {}), true);
    if (HARD[kind]) endMatch("self", nameOf(kind) + (why ? "（" + why + "）" : ""));
  }

  // ---- ending a match -------------------------------------------------------------------------
  // only for broken rules, never for statistics (see the top of the file)
  var HARD = { self_state: 1, self_data: 1, self_move: 1, host_state: 1, host_move: 1 };
  function endMatch(who, text) {
    if (!X || X.ending || X.ended || X.dry) return;
    var mine = X; X.ending = who;
    if (!root.document) return;
    setTimeout(function () {
      var c = M.ctx; if (!c || X !== mine || !c.game || !c.game.inMatch || c.sim !== mine.sim) return;
      if (c.sim.state.match.phase === "matchEnd") return;
      if (who === "peer") { try { var p = c.account.save().pending; if (p && !p.unscored) p.unscored = "peercheat"; } catch (e) {} }
      try {
        var net = c.modules && c.modules.net;
        if (mine.net && net && net.leave) net.leave(""); else c.game.quitMatch();
      } catch (e) { try { c.game.quitMatch(); } catch (e2) {} }
      var dlg = M.modal("<h3>" + T("对局已终止", "Match ended") + "</h3><p style='line-height:1.75;margin:10px 0 0'>" +
        (who === "peer" ? T("反作弊确认对手", "The anti-cheat confirmed: the other player ") + M.esc(text) + T("。这局作废，你不扣段位分。", ". The match is void and you lose no rank points.")
          : T("反作弊在这台电脑上检测到：", "The anti-cheat found on this computer: ") + M.esc(text) + T("。这局不发弹壳。如果你没有用任何脚本或插件，请用“反馈”告诉我们。", ". The match pays no shells. If you use no script or extension, please tell us with Feedback.")) +
        "</p><div style='text-align:right;margin-top:16px'><button class='fm-btn pri' data-a='ok' style='display:inline-block;width:auto;min-width:120px;flex:none'>" + T("知道了", "OK") + "</button></div>");
      var ok = dlg.box.querySelector("[data-a='ok']"); if (ok) ok.addEventListener("click", function () { dlg.close(); });
    }, 2500);
  }
  // ---- the other client: hello, identity ----------------------------------------------------
  function send(msg) {
    var s = sess(); if (!s || !s.link || !s.link.open || P.link !== s.link) return;
    msg.t = "ac";
    try { s.link.send("r", msg); } catch (e) {}
  }
  function attach() {
    var s = sess(), link = s && s.link;
    if (!link || !link.open) return;
    if (P.link === link) {
      if (!P.hello && !P.old && now() - P.at > 7000) { P.old = true; M.toast(T("对方的游戏没有反作弊模块（旧版本，让对方刷新页面）", "The other player's game has no anti-cheat module (an old version: ask them to reload)"), 6000); }
      return;
    }
    P = { link: link, at: now(), hello: false, fog: false, old: false, nonce: "", myNonce: rand(22), verified: null, peerTicket: null, taint: null, toldId: false };
    link.onMessage(function (ch, msg) { if (P.link === link && msg && msg.t === "ac") { try { onPeer(msg); } catch (e) { console.warn("[anticheat]", e); } } });
    send({ k: "hi", v: VERSION, fog: 1, dev: DEV ? 1 : 0, nonce: P.myNonce });
  }
  function onPeer(msg) {
    if (msg.k === "hi") {
      var first = !P.hello;
      P.hello = true; P.fog = !!msg.fog; P.old = false;
      if (first && (!(msg.v >= 2) || msg.dev)) banner(msg.dev ? T("反作弊：对方用的是开发版（控制台可以改数据），这局请自己判断", "Anti-cheat: the other player runs a development build, which can be edited from the console")
        : T("反作弊：对方是旧版本，防护不完整，请让对方刷新页面", "Anti-cheat: the other player has an old version with less protection; ask them to reload"), 8000);
      P.nonce = /^[A-Za-z0-9_-]{8,64}$/.test(String(msg.nonce || "")) ? String(msg.nonce) : "";
      if (first) { send({ k: "hi", v: VERSION, fog: 1, dev: DEV ? 1 : 0, nonce: P.myNonce }); proveMe(); }
    } else if (msg.k === "tk") {
      if (msg.id && /^[0-9a-f-]{36}$/.test(String(msg.id))) checkPeer(String(msg.id));
      else if (!P.toldId) { P.toldId = true; P.verified = false; M.toast(T("对方没有登录账号（游客，身份未验证）", "The other player is not signed in (guest, not verified)"), 5000); }
    } else if (msg.k === "taint") {
      P.taint = String(msg.kind || "");
      var kind = /^self_[a-z_]{2,20}$/.test(P.taint) ? P.taint : "self_state";
      if (X) flagPeer(kind, 95, T("对方的客户端自己检测到的", "found by the other player's own client") + (msg.why ? T("：", ": ") + String(msg.why).slice(0, 120) : ""), { selfReported: true });
      if (X && HARD[kind]) endMatch("peer", nameOf(kind));
    }
  }
  // show the other side who I am: a ticket made for their nonce
  function proveMe() {
    if (!P.nonce) return;
    if (!signedIn() || !M.account.rpc) { send({ k: "tk", id: null }); return; }
    var link = P.link;
    M.account.rpc("fo_ticket", { p_nonce: P.nonce }).then(function (r) {
      if (P.link !== link) return;
      var b = r && r.body;
      if (r && r.ok && b && b.ok && b.ticket) send({ k: "tk", id: b.ticket });
      else {
        send({ k: "tk", id: null });
        if (b && b.error === "banned") { P.banned = true; setTimeout(function () { var n = M.ctx && M.ctx.modules && M.ctx.modules.net; if (P.link === link && n && n.leave) n.leave(T("这个账号被禁止联机", "This account is barred from online play")); }, 1500); }
        if (b && b.error === "banned") M.toast(T("这个账号已被禁止验证联机", "This account is banned from verified play") + (b.reason ? T("：", ": ") + b.reason : ""), 8000);
      }
    }, function () { if (P.link === link) send({ k: "tk", id: null }); });
  }
  function checkPeer(id) {
    if (!M.account || !M.account.rpc) return;
    var link = P.link;
    M.account.rpc("fo_ticket_check", { p_ticket: id, p_nonce: P.myNonce }, !signedIn()).then(function (r) {
      if (P.link !== link || P.toldId) return;
      var b = r && r.body;
      P.toldId = true;
      if (r && r.ok && b && b.ok) {
        P.verified = { name: String(b.name || ""), days: b.days | 0, dev: !!b.dev }; P.peerTicket = id;
        M.toast(M.fmt(T("对方已验证账号：{n}（注册 {d} 天）", "The other player is verified: {n} (account {d} days old)"), { n: P.verified.name, d: P.verified.days }), 5000);
      } else if (r && r.missing) { P.verified = null; }
      else { P.verified = false; M.toast(T("对方的账号验证没有通过（游客或被封禁）", "The other player could not be verified (guest or banned)"), 5000); }
    }, function () {});
  }

  // ---- this client: device input -------------------------------------------------------------
  function inPlay() {
    var c = M.ctx;
    return !!(X && c && c.game && c.game.inMatch && c.input && c.input.state && c.input.state.locked && !(M.touch && M.touch.active && M.touch.active()));
  }
  function mouseFactor(c) {
    var st = c.input.state, s = c.settings, sens = +s.get("sensitivity") || 1, f = 0.022 * Math.PI / 180 * sens;
    if (st.scopeFactor < 1) f *= st.scopeFactor * (+s.get("zoomSensitivity") || 1);
    return f;
  }
  function onMouseMove(e) {
    if (!inPlay()) return;
    if (!e.isTrusted) { X.input.untrusted("mousemove"); return; }
    var dx = e.movementX, dy = e.movementY;
    if (Math.abs(dx) > 3000 || Math.abs(dy) > 3000) return;
    X.input.mouse(dx, dy, mouseFactor(M.ctx), !!M.ctx.settings.get("invertY"));
  }
  // Key, mouse-button, movement and wheel events that no device made never reach the game. The touch pad
  // marks its own. Listening on the window in the capture phase puts this before every other listener.
  function drop(e) {
    if (e.isTrusted || (M.ownEvents && M.ownEvents.has(e))) return false;
    var c = M.ctx; if (!c || !c.game || !c.game.inMatch) return false;
    e.stopImmediatePropagation(); e.preventDefault(); return true;
  }
  function onKey(down, code, e) {
    if (e.isTrusted) { if (down) IN.down[code] = 1; else delete IN.down[code]; return; }
    if (down && inPlay()) X.input.untrusted(code);
  }
  function listen() {
    var d = root.document; if (!d || IN.bound) return;
    IN.bound = true;
    ["mousedown", "mouseup", "mousemove", "pointerdown", "pointerup", "pointermove", "wheel", "keydown", "keyup"].forEach(function (t) {
      root.addEventListener(t, function (e) {
        if (e.isTrusted || !drop(e)) return;
        if (X && inPlay() && (t === "mousedown" || t === "keydown" || t === "mousemove")) X.input.untrusted(t === "mousedown" ? "Mouse" + e.button : t === "keydown" ? e.code : t);
      }, { capture: true, passive: false });
    });
    d.addEventListener("mousemove", onMouseMove, true);
    d.addEventListener("mousedown", function (e) { onKey(true, "Mouse" + e.button, e); }, true);
    d.addEventListener("mouseup", function (e) { onKey(false, "Mouse" + e.button, e); }, true);
    d.addEventListener("keydown", function (e) { onKey(true, e.code, e); }, true);
    d.addEventListener("keyup", function (e) { onKey(false, e.code, e); }, true);
    root.addEventListener("blur", function () { IN.down = {}; });
  }
  function inputFrame(dt, c) {
    var st = c.input && c.input.state; if (!st) return;
    var me = c.local && c.local(), ph = c.sim.state.match && c.sim.state.match.phase;
    var check = inPlay() && me && me.alive && ph === "combat" && !c.spectate && !(c.hud && (c.hud.paused || c.hud.buyOpen)) && X.spawnGrace <= 0;
    if (me && !me.alive) X.spawnGrace = 0.5; else if (ph !== "combat") X.spawnGrace = 0.5; else if (X.spawnGrace > 0) X.spawnGrace -= dt;
    var av = M.data.aimview, assist = (M.aimassist && (!av || (av.enabled !== false && av.strength > 0))) ? 1.4 * U.DEG * Math.min(2, Math.max(0.25, dt * 60)) * 1.15 : 0;
    X.input.frame(st.yaw, st.pitch, !!check, assist);
    // the fire key is held, but no device pressed it
    if (check && c.input.bindings && c.input.keys) {
      var fire = c.input.bindings().fire;
      if (fire && c.input.keys.has(fire) && !IN.down[fire]) { if (!X.ghost) { X.ghost = true; X.input.ghostKey(fire); } } else X.ghost = false;
    }
  }

  // ---- this client: state and data ------------------------------------------------------------
  function hash(str) { var h = 2166136261 >>> 0; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; }
  // which entry of the weapon or rule tables changed: "weapons.ak47.damage 36->999"
  function dataText(sim) { try { return JSON.stringify([sim.data.weapons, sim.data.economy, sim.data.match]); } catch (e) { return ""; } }
  function dataDiff(sim, text) {
    var found = "", names = ["weapons", "economy", "match"];
    function walk(a, b, path, depth) {
      if (found || a === b) return;
      if (a && b && typeof a === "object" && typeof b === "object" && depth < 7) { for (var k in b) walk(a[k], b[k], path + "." + k, depth + 1); for (k in a) if (!(k in b)) walk(a[k], undefined, path + "." + k, depth + 1); return; }
      found = path + " " + JSON.stringify(a) + "->" + JSON.stringify(b);
    }
    try { var old = JSON.parse(text), cur = JSON.parse(dataText(sim)); for (var i = 0; i < 3; i++) walk(old[i], cur[i], names[i], 0); } catch (e) {}
    return found.slice(0, 110);
  }
  function dataHash(sim) {
    try { var d = sim.data; return hash(JSON.stringify([d.weapons, d.economy, d.utility, d.match && d.match.movement, d.match && d.match.shooting, d.match && d.match.hitbox, d.match && d.match.damage])); } catch (e) { return 0; }
  }
  // the fields a cheat would write, as a flat list of [label, value, label, value, ...]
  // (compared between the end of one simulation step and the start of the next)
  function fields(st) {
    var out = ["round", st.match.round, "phase", st.match.phase, "score0", st.match.score[0], "score1", st.match.score[1]], ps = st.players;
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i], n = "p" + i + ".";
      out.push(n + "hp", p.hp, n + "armor", p.armor, n + "money", p.money, n + "alive", p.alive ? 1 : 0,
        n + "x", Math.round(p.pos[0] * 1000), n + "y", Math.round(p.pos[1] * 1000), n + "z", Math.round(p.pos[2] * 1000),
        n + "primary", p.inv.primary || "", n + "secondary", p.inv.secondary || "", n + "utility", (p.inv.utility || []).join("+"),
        n + "vx", Math.round(p.vel[0] * 100), n + "vy", Math.round(p.vel[1] * 100), n + "vz", Math.round(p.vel[2] * 100), n + "grounded", p.grounded ? 1 : 0,
        n + "tagMul", p.tagMul, n + "flashUntil", p.flashUntil, n + "revealUntil", p.revealUntil, n + "slot", p.slot);
      for (var w in p.ammo) out.push(n + "ammo." + w, p.ammo[w].mag + "/" + p.ammo[w].reserve);
    }
    return out;
  }
  // "" when equal, else what changed: "p0.hp 37->100"
  function diff(a, b) {
    if (a.length !== b.length) return "shape";
    for (var i = 1; i < a.length; i += 2) if (a[i] !== b[i]) return a[i - 1] + " " + a[i] + "->" + b[i];
    return "";
  }
  function hookHost(net, sim) {
    if (net._foAcHost) return;
    net._foAcHost = true;
    var after = net.afterStep, next = net.nextCommand, seen = null;
    // after every simulation step (not every frame: a slow frame runs several steps)
    net.afterStep = function () {
      var r = after.apply(this, arguments);
      try { if (X && X.sim === sim) { seen = fields(sim.state); hostTick(M.ctx); ownMove(sim.state); } } catch (e) { if (!X.err) { X.err = 1; console.warn("[anticheat]", e); } }
      return r;
    };
    net.nextCommand = function () {
      try {
        if (X && X.sim === sim && seen) {
          var cur = fields(sim.state), d = diff(seen, cur);
          if (d) { X.stateHits++; seen = cur; taint("self_state", d, { diff: d }); }
        }
      } catch (e) {}
      return next.apply(this, arguments);
    };
  }

  // the same for a match against bots, where nothing calls nextCommand: around sim.step itself
  function hookSolo(sim) {
    if (sim._foAcSolo) return;
    sim._foAcSolo = true;
    var step = sim.step, seen = null;
    sim.step = function () {
      try {
        if (X && X.sim === sim && seen) { var cur = fields(sim.state), d = diff(seen, cur); if (d) { X.stateHits++; taint("self_state", d, { diff: d }); } }
      } catch (e) {}
      var r = step.apply(this, arguments);
      try { if (X && X.sim === sim) { seen = fields(sim.state); ownMove(sim.state); } } catch (e) { if (!X.err) { X.err = 1; console.warn("[anticheat]", e); } }
      return r;
    };
  }
  function closeTo(ps, me, pos) {
    for (var i = 0; i < ps.length; i++) { var p = ps[i]; if (i !== me && p && p.alive && Math.hypot(p.pos[0] - pos[0], p.pos[2] - pos[2]) < 1.1 && Math.abs(p.pos[1] - pos[1]) < 2.6) return true; }
    return false;
  }
  // this client's own player, checked like a stranger's (solo and host: the simulation runs here)
  function ownMove(st) {
    var p = st.players[X.me]; if (!X.move || !p) return;
    if (!p.alive || st.match.phase !== "combat") { X.move.reset(); return; }
    X.move.sample(st.tick, p.pos, closeTo(st.players, X.me, p.pos));
  }

  // ---- watching the other player: host side ----------------------------------------------------
  // the suspect's enemies as the suspect saw them: at view tick `vt` (the tick their client was drawing,
  // between two stored ticks), or now when that is not known
  function targetsAt(st, suspect, vt) {
    var out = [], h0 = null, h1 = null, f = 0, i;
    if (vt != null && vt >= 0) {
      var k = Math.floor(vt); f = vt - k;
      h0 = X.hist[k % 128]; h1 = X.hist[(k + 1) % 128];
      if (!h0 || h0.tick !== k) h0 = null;
      if (!h1 || h1.tick !== k + 1) h1 = null;
    }
    var eye = U.eyeOf(suspect, e1);
    for (i = 0; i < st.players.length; i++) {
      var p = st.players[i]; if (p.team === suspect.team || p.id === suspect.id) continue;
      var q = p;
      if (h0 && h0.p[i]) {
        var a = h0.p[i], b = h1 && h1.p[i] ? h1.p[i] : a;
        q = { pos: [a.pos[0] + (b.pos[0] - a.pos[0]) * f, a.pos[1] + (b.pos[1] - a.pos[1]) * f, a.pos[2] + (b.pos[2] - a.pos[2]) * f], crouched: f >= 0.5 ? b.crouched : a.crouched };
      }
      var vis = false;
      if (p.alive) { U.headOf(q, e2); vis = X.sim.sightClear ? X.sim.sightClear(eye, e2) : X.sim.world.lineClear(eye, e2, { vision: true }); }
      out.push({ id: p.id, pos: q.pos, crouched: q.crouched, alive: p.alive, visible: vis, moved: 0 });
    }
    return out;
  }
  function hostTick(c) {
    if (!c || !c.sim || c.sim !== X.sim || !c.net) return;
    var st = c.sim.state; if (st.tick === X.lastTick) return;
    X.lastTick = st.tick;
    var h = X.hist[st.tick % 128] || (X.hist[st.tick % 128] = { tick: -1, p: [] });
    h.tick = st.tick;
    for (var i = 0; i < st.players.length; i++) { var p = st.players[i], r = h.p[i] || (h.p[i] = { pos: [0, 0, 0], crouched: false }); r.pos[0] = p.pos[0]; r.pos[1] = p.pos[1]; r.pos[2] = p.pos[2]; r.crouched = p.crouched; }
    var S = st.players[X.suspect]; if (!S) return;
    if (st.match.phase !== "combat") { X.aim.sample(st.tick, { alive: false }, []); return; }
    var before = X.hist[(st.tick - 1) % 128];
    X.aim.sample(st.tick, { pos: S.pos, prevPos: before && before.tick === st.tick - 1 && before.p[X.suspect] ? before.p[X.suspect].pos : null, crouched: S.crouched, yaw: S.yaw, pitch: S.pitch, alive: S.alive }, targetsAt(st, S, c.net.curVt));
  }
  function bindHostEvents(c) {
    var ev = c.sim.events, sim = c.sim, sus = X.suspect;
    ev.on("weapon:fire", function (e) { if (X && X.sim === sim && e.playerId === sus && !e.melee) X.aim.fire(sim.state.tick); });
    ev.on("player:damage", function (e) {
      if (!X || X.sim !== sim || e.attacker !== sus || e.victim === sus) return;
      var d = e.from && e.pos ? Math.hypot(e.from[0] - e.pos[0], e.from[1] - e.pos[1], e.from[2] - e.pos[2]) : 0;
      X.aim.hit(sim.state.tick, e.victim, !!e.headshot, d);
    });
  }

  // ---- watching the other player: guest side ----------------------------------------------------
  function hookClient(net, sim) {
    if (net._foAcClient) return;
    net._foAcClient = true;
    var on = net.onMessage;
    net.onMessage = function (ch, msg) {
      try { if (X && X.sim === sim && msg) { if (msg.t === "s") clientSnapshot(msg); else if (msg.t === "e") clientEvents(msg); } } catch (e) { if (!X.err) { X.err = 1; console.warn("[anticheat]", e); } }
      return on.apply(this, arguments);
    };
  }
  function clientSnapshot(msg) {
    var ps = msg.p, tick = msg.k, host = ps[X.suspect]; if (!host || tick <= X.lastTick) return;
    X.lastTick = tick;
    var me = ps[X.me], list = [], i;
    for (i = 0; i < ps.length; i++) list.push({ id: i, hp: ps[i].hp, armor: ps[i].armor, money: ps[i].money, alive: ps[i].alive, pos: ps[i].pos, hid: ps[i].hid });
    X.audit.snapshot(tick, list, msg.m, X.suspect);
    X.clock.tick(tick, now());
    if (X.move) {
      if (!msg.m || msg.m.phase !== "combat" || !host.alive || host.hid) X.move.reset();
      else X.move.sample(tick, host.pos, closeTo(ps, X.suspect, host.pos));
    }
    if (!msg.m || msg.m.phase !== "combat" || !host.alive) { X.aim.sample(tick, { alive: false }, []); X.seenAt = null; X.loud = false; return; }
    if (host.hid) { X.aim.hidden(tick); X.hostPrev = null; return; }
    // every player of my side with their true position at this tick
    var myTeam = X.sim.state.players[X.me] ? X.sim.state.players[X.me].team : 1, targets = [], eye = U.eyeOf(host, e1);
    for (i = 0; i < ps.length; i++) {
      var p = ps[i], real = X.sim.state.players[i]; if (!real || real.team !== myTeam) continue;
      var vis = false, moved = 0;
      if (p.alive) { U.headOf(p, e2); vis = X.sim.world.lineClear(eye, e2, { vision: true }); }
      if (i === X.me && me) { moved = X.seenAt && !X.loud ? Math.hypot(me.pos[0] - X.seenAt[0], me.pos[2] - X.seenAt[2]) : 0; if (vis) { X.seenAt = [me.pos[0], me.pos[1], me.pos[2]]; X.loud = false; } }
      targets.push({ id: i, pos: p.pos, prevPos: X.prevSnap && tick - X.prevSnap.k <= 2 && X.prevSnap.p[i] ? X.prevSnap.p[i].pos : null, crouched: p.crouched, alive: p.alive, visible: vis, moved: moved });
    }
    // copies: the engine applies the snapshot's own arrays to the state and prediction then moves them
    var keep = { k: tick, p: [] };
    for (i = 0; i < ps.length; i++) keep.p.push({ pos: [ps[i].pos[0], ps[i].pos[1], ps[i].pos[2]] });
    X.prevSnap = keep;
    if (!X.seenAt && me) X.seenAt = [me.pos[0], me.pos[1], me.pos[2]];
    X.aim.sample(tick, { pos: host.pos, prevPos: X.hostPrev && tick - X.hostPrev.tick <= 2 ? X.hostPrev.pos : null, crouched: host.crouched, yaw: host.yaw, pitch: host.pitch, alive: host.alive }, targets);
    X.hostPrev = { tick: tick, pos: [host.pos[0], host.pos[1], host.pos[2]] };
  }
  function clientEvents(msg) {
    if (!Array.isArray(msg.b)) return;
    for (var i = 0; i < msg.b.length; i++) {
      var k = msg.b[i][0], list = msg.b[i][1]; if (!Array.isArray(list)) continue;
      for (var j = 0; j < list.length; j++) {
        var type = list[j][0], e = list[j][1] || {};
        X.audit.event(k, type, e);
        if (type === "weapon:fire" && e.playerId === X.suspect && !e.melee) X.aim.fire(k);
        else if (type === "weapon:fire" && e.playerId === X.me && !e.silenced) X.loud = true;
        else if (type === "player:damage" && e.attacker === X.suspect && e.victim !== X.suspect) X.aim.hit(k, e.victim, !!e.headshot, e.from && e.pos ? Math.hypot(e.from[0] - e.pos[0], e.from[1] - e.pos[1], e.from[2] - e.pos[2]) : 0);
        else if ((type === "player:step" || type === "player:land") && e.playerId === X.me && e.loud) X.loud = true;
      }
    }
  }

  // ---- match life cycle ------------------------------------------------------------------------
  // A tainted match cannot raise the rank. The base game's account keeps an "unscored" reason on
  // the match in progress; a win (or a draw, or a win by the other side leaving) of a tainted match
  // is entered with the reason "cheat": it goes into the history with no points. A loss still
  // counts, so getting caught on purpose is not a way out of a lost match.
  function guardRank(ctx) {
    var acc = ctx && ctx.account;
    if (!acc || acc._foAcGuard || typeof acc.finishMatch !== "function") return;
    acc._foAcGuard = true;
    function mark(res) {
      try { var p = acc.save && acc.save().pending; if (p && !p.unscored && res !== "loss" && M.anticheat.tainted()) p.unscored = "cheat"; } catch (e) {}
    }
    var fin = acc.finishMatch, ab = acc.abandon;
    acc.finishMatch = function (o) { mark(o && o.res); return fin.apply(this, arguments); };
    if (typeof ab === "function") acc.abandon = function (why) {
      var res = "loss";
      try { var p = acc.save().pending, sc = p && p.score || [0, 0]; res = why === "forfeit" ? "loss" : why === "peer-left" ? "win" : sc[0] > sc[1] ? "win" : "loss"; } catch (e) {}
      mark(res);
      return ab.apply(this, arguments);
    };
  }
  function start(ctx) {
    X = null;
    try { guardRank(ctx); } catch (e) {}
    if (!ctx || !ctx.sim || ctx.gameMode === "zombie") return;
    var net = ctx.net && (ctx.net.role === "host" || ctx.net.role === "client") ? ctx.net : null;
    X = { sim: ctx.sim, net: net, role: net ? net.role : "solo", me: ctx.localId, suspect: net ? (net.role === "host" ? net.remoteId : 0) : -1,
      hard: {}, clock: W.Clock(60), text: "", move: ctx.sim.world && ctx.sim.world.resolveCapsule && ctx.sim.data && ctx.sim.data.match ? W.Move(ctx.sim.world, ctx.sim.data.match.movement) : null,
      aim: W.Aim(), audit: W.HostAudit(ctx.DATA || ctx.sim.data), input: W.Input(), hist: [], lastTick: -1, flags: {}, taint: {}, stateHits: 0,
      data: dataHash(ctx.sim), dataAt: 0, verdictAt: 0, spawnGrace: 0.5, seenAt: null, loud: false, ghost: false };
    X.text = dataText(ctx.sim);
    if (root._foTampered) taint("self_tamper", "", {});
    try {
      if (!net && !ctx.spectate) hookSolo(ctx.sim);
      if (net && net.role === "host") { hookHost(net, ctx.sim); bindHostEvents(ctx); }
      if (net && net.role === "client") { hookClient(net, ctx.sim); FOG.guest(ctx); FOG.wrapDraw(ctx); }
    } catch (e) { console.warn("[anticheat] start", e); }
  }
  function judge(c, final) {
    var v;
    if (X.net) {
      v = X.aim.verdict();
      if (v.level !== "clean") flagPeer("aim", v.score, v.why.join(", "), { events: X.aim.state.events.slice(0, 12), role: X.role });
      if (X.role === "client") {
        v = X.move && X.move.verdict(); if (v && v.level === "strong") flagPeer("host_move", v.score, v.why.join(", "), { events: X.move.state.events.slice(0, 8) });
        v = X.clock.verdict(); if (v.level === "strong") flagPeer("host_clock", v.score, v.why.join(", "));
      }
      if (X.role === "client") { v = X.audit.verdict(); if (v.level !== "clean") flagPeer("host_state", v.score, v.why.join(", "), { events: X.audit.state.events.slice(0, 12) }); }
      if (X.role === "host" && c.sim._ac && c.sim._ac.players) {
        var a = c.sim._ac.players[X.suspect];
        if (a && ((a.turns | 0) + (a.bad | 0)) >= 12) flagPeer("bad_input", 80, "turn clamps " + (a.turns | 0) + ", bad fields " + (a.bad | 0));
        if (a && (a.wallTracks | 0) >= 3) flagPeer("wall_track", 60 + Math.min(30, 5 * (a.wallTracks | 0)), "x" + a.wallTracks);
      }
    }
    v = X.input.verdict();
    if (v.level === "strong") taint("self_input", v.why.join(", "), { events: X.input.state.events.slice(0, 10) });
    if (X.role !== "client" && X.data && dataHash(c.sim) !== X.data) { var dd = dataDiff(c.sim, X.text) || "weapons / rules table"; X.data = 0; taint("self_data", dd, { diff: dd }); }
    if (X.role !== "client" && X.move) { v = X.move.verdict(); if (v.score >= 80) taint("self_move", v.why.join(", "), { events: X.move.state.events.slice(0, 8) }); }
  }
  function update(dt, c) {
    c = c || M.ctx; if (!c) return;
    try {
      attach();
      if (c.net && c.net.role === "host") FOG.host(c, !!(P.hello && P.fog && P.link && c.net.link === P.link));
      if (X && X.sim === c.sim && !X.net && c.net && (c.net.role === "host" || c.net.role === "client")) start(c);   // the link came up after the match object
      if (!X || !c.sim || X.sim !== c.sim || !c.game || !c.game.inMatch) return;
      inputFrame(dt, c);
      var t = now();
      if (t - X.verdictAt > 2000) { X.verdictAt = t; judge(c, false); }
    } catch (e) { if (!update.err) { update.err = 1; console.warn("[anticheat]", e); } }
  }
  function end(ctx) {
    if (!X) return;
    try { judge(ctx || M.ctx, true); } catch (e) {}
    var strong = Object.keys(X.flags).filter(function (k) { return X.flags[k].score >= 60; });
    if (strong.length) M.toast(T("这局对手被反作弊标记：", "Anti-cheat flagged the other player this match: ") + strong.map(nameOf).join("、") + T("（已上报）", " (reported)"), 8000);
    X.ended = true;
  }

  // ---- panel ---------------------------------------------------------------------------------------
  function open() {
    var s = sess(), online = !!(s && s.link && s.link.open);
    var rows = [
      [T("迷雾（防透视）", "Fog of war (anti-wallhack)"), T("房主不再把你看不见、听不到的敌人位置发给对方", "the host no longer sends positions the other side cannot see or hear")],
      [T("互相检查", "Mutual checks"), T("双方互相统计对手的瞄准；客机按规则核对房主的血量、金钱、速度、射速、伤害", "each side measures the other's aim; the guest checks the host's health, money, speed, fire rate and damage against the rules")],
      [T("移动检查", "Movement check"), T("用自己的地图核对对方的位置：飞行、穿墙、超速都会被发现", "positions are checked against this computer's own map: flying, walking through walls and speeding are found")],
      [T("本机自检", "Self check"), T("对局数据被控制台或脚本改动、视角不是鼠标转的，都会被发现并告知对方", "match data changed by the console or a script, or a view not turned by the mouse, is noticed and the other player is told")],
      [T("服务器记账", "Server wallet"), M.wallet && M.wallet.server && M.wallet.server() ? T("已开启：弹壳和皮肤改本地存档无效", "on: editing the local save does not change shells or skins") : T("登录账号后开启", "on once you sign in")]
    ];
    var html = "<h2>" + T("反作弊", "Anti-cheat") + "<small>FAIR PLAY</small></h2>" +
      rows.map(function (r) { return "<p><b style='color:#2FE0CF'>" + M.esc(r[0]) + "</b><br><span style='opacity:.85'>" + M.esc(r[1]) + "</span></p>"; }).join("");
    if (online) {
      var who = P.verified ? M.fmt(T("已验证账号 {n}（注册 {d} 天）", "verified account {n} ({d} days old)"), { n: M.esc(P.verified.name), d: P.verified.days }) : P.verified === false ? T("游客 / 未验证", "guest / not verified") : T("验证中…", "checking…");
      html += "<p><b style='color:#FFD166'>" + T("当前对手", "Current opponent") + "</b><br>" + M.esc(peerName() || "?") + " · " + who + " · " +
        (P.hello ? (P.fog ? T("反作弊与迷雾已启用", "anti-cheat and fog active") : T("反作弊已启用", "anti-cheat active")) : P.old ? T("旧版本，没有反作弊", "old version, no anti-cheat") : T("握手中…", "handshake…")) + "</p>";
    }
    html += "<h2 style='margin-top:18px;font-size:20px'>" + T("本次记录", "This session") + "</h2>";
    if (!LOG.length) html += "<p style='opacity:.8'>" + T("没有发现异常。", "Nothing found.") + "</p>";
    else html += LOG.slice(-8).reverse().map(function (f) {
      return "<p style='border-left:3px solid " + (f.who === "self" ? "#ff7a6b" : "#FFD166") + ";padding-left:10px'><b>" + (f.who === "self" ? T("本机", "This client") : M.esc(f.name || T("对手", "Opponent"))) + "</b> · " + M.esc(nameOf(f.kind)) +
        (f.why ? "<br><span style='opacity:.8'>" + M.esc(f.why) + "</span>" : "") + "</p>";
    }).join("");
    html += "<p style='opacity:.7'>" + T("只有确凿的违规（改数据、飞行、穿墙、超射速）会自动结束对局；瞄准统计可能误判，只提示和上报。任何情况都不会自动封号。", "Only broken rules (edited data, flying, walking through walls, impossible fire rates) end a match. Aim statistics can be wrong: they are shown and reported only. Nothing bans an account automatically.") + "</p>" +
      "<div class='fm-row'><button class='fm-btn' data-a='close'>" + T("关闭", "Close") + "</button></div>";
    var dlg = M.modal(html);
    dlg.box.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b && b.dataset.a === "close") dlg.close(); });
  }

  if (M.css) M.css(".fm-ac-banner{display:none;position:fixed;left:50%;top:92px;transform:translateX(-50%);z-index:60;max-width:min(760px,86vw);padding:10px 18px;background:rgba(120,18,14,.94);border:2px solid #ff7a6b;color:#fff;font:700 15px/1.35 system-ui,sans-serif;letter-spacing:.02em;text-align:center;pointer-events:none;box-shadow:0 8px 24px rgba(0,0,0,.45)}");
  M.anticheat = {
    open: open, tainted: function () { return !!(X && M.ctx && X.sim === M.ctx.sim && Object.keys(X.taint).length); },
    peer: function () { return P; }, match: function () { return X; }, log: LOG, flagPeer: flagPeer, taint: taint, version: VERSION
  };
  M.register({ install: function () { listen(); }, onMatchStart: start, onMatchEnd: end, update: update });
})(typeof globalThis !== "undefined" ? globalThis : window);
