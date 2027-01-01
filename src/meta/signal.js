/*
 * src/meta/signal.js - how two browsers find each other: through Supabase, with PeerJS as second way.
 *
 * A match runs directly between the players' browsers (WebRTC). Before that, a small server has to carry
 * the introduction: "room ABCD is here", "here is how to reach me". That was only the public PeerJS
 * broker (0.peerjs.com, overseas, often slow or blocked). Now the same Supabase project that holds the
 * accounts does it as well. Both ways are used at the same time: every introduction is sent over both and
 * the copy that comes second is dropped, so one working way is enough, and a player whose page is still
 * the old version (PeerJS only) can be met too.
 *
 * Only the introduction goes through Supabase. The match itself (64 messages a second and more) would
 * use up the project's limit of 100 messages a second in one single game, so it stays between the browsers.
 *
 * The PeerJS library in the bundle is not changed: it opens a WebSocket to the broker, and this file hands
 * it a stand-in that speaks the broker's language (OPEN, ID-TAKEN, OFFER, ANSWER, CANDIDATE, EXPIRE ...).
 * All other WebSockets, and brokers of your own (window.FACEOFF_NET.peer), are left alone.
 * window.FACEOFF_NET = { signal: "peerjs" } switches this file off.
 *
 * On Supabase each peer listens on the public channel "fo-sig:<peer id>". Messages in it:
 *   { k: "claim", me, r }   may I have this id? (room codes and the lobby; random ids do not ask)
 *   { k: "taken", to }      no: somebody holds it
 *   { k: "sig", from, n, m: [{ type, payload }], ack }   introductions; ack: tell me that you got them
 *   { k: "ack", from, n }
 * Test: tools/signal-test.js
 */
(function (root) {
  "use strict";
  var M = (root._foM = root._foM || {});
  var HOST = "0.peerjs.com", TOPIC = "fo-sig:";
  var T = { join: 6000, claim: 900, other: 1300, alone: 2500, ack: 2200, batch: 80, beat: 25000, retry: [2000, 5000, 15000, 30000] };
  var RANDOM = /^faceoff-[a-z][a-z0-9]{10}$/; // guests and queue members: nobody else can have such an id

  function rnd() { var s = ""; while (s.length < 16) s += Math.random().toString(36).slice(2); return s.slice(0, 16); }
  function later(f, ms) { return root.setTimeout(f, ms); }

  // One channel of one peer. cb: { ready, lost, msg }. `ready` once the id is ours, `lost("taken" | "down")` when not or no more.
  function supabaseLeg(Real, cfg, id, cb) {
    var me = rnd(), r = Math.random(), ws = null, ref = 0, ok = false, dead = false, beat = 0, waitBeat = false, timer = 0, topic = "realtime:" + TOPIC + id;
    function push(event, payload, t) { try { ws.send(JSON.stringify({ topic: t || topic, event: event, payload: payload, ref: String(++ref), join_ref: "1" })); } catch (e) { /* onclose follows */ } }
    function cast(p) { push("broadcast", { type: "broadcast", event: "s", payload: p }); }
    function end(why) {
      if (dead) return; dead = true; root.clearTimeout(timer); root.clearInterval(beat);
      if (ws) { ws.onopen = ws.onmessage = ws.onclose = ws.onerror = null; try { ws.close(); } catch (e) { /* closed */ } }
      if (why) cb.lost(why);
    }
    function ready() { if (dead || ok) return; ok = true; root.clearTimeout(timer); cb.ready(); }
    function heard(p) {
      if (!p || typeof p !== "object") return;
      if (p.k === "claim") {
        if (p.me === me) return;
        if (ok || r <= p.r) cast({ k: "taken", to: p.me }); else end("taken"); // asked at the same moment: the smaller number wins
      } else if (p.k === "taken") { if (p.to === me && !ok) end("taken"); }
      else if (ok) cb.msg(p);
    }
    try { ws = new Real(cfg.url.replace(/^http/, "ws") + "/realtime/v1/websocket?apikey=" + encodeURIComponent(cfg.key) + "&vsn=1.0.0"); } catch (e) { later(function () { end("down"); }, 0); return { close: end, up: function () { return false; } }; }
    timer = later(function () { end("down"); }, T.join);
    ws.onopen = function () {
      push("phx_join", { config: { broadcast: { ack: false, self: false }, presence: { key: "", enabled: false }, postgres_changes: [], private: false } });
      beat = root.setInterval(function () { if (waitBeat) { end("down"); return; } waitBeat = true; push("heartbeat", {}, "phoenix"); }, T.beat);
    };
    ws.onmessage = function (e) {
      var m; try { m = JSON.parse(e.data); } catch (x) { return; }
      if (!m) return;
      if (m.topic === "phoenix") { waitBeat = false; return; }
      if (m.topic !== topic) return;
      if (m.event === "phx_reply" && String(m.ref) === "1") {
        if (!m.payload || m.payload.status !== "ok") { end("down"); return; }
        root.clearTimeout(timer);
        if (RANDOM.test(id)) ready(); else { cast({ k: "claim", me: me, r: r }); timer = later(ready, T.claim); }
      } else if (m.event === "phx_close" || m.event === "phx_error") end("down");
      else if (m.event === "broadcast") heard(m.payload && m.payload.payload);
    };
    ws.onclose = ws.onerror = function () { end("down"); };
    return { close: function () { end(""); }, up: function () { return ok && !dead; } };
  }

  // The stand-in for the library's WebSocket.
  function Signal(Real, cfg, url) {
    var S = this, q = new root.URL(url.replace(/^ws/, "http")).searchParams, id = q.get("id") || "", closed = false, opened = false;
    var sup = null, supState = "wait", tries = 0, supTimer = 0, peer = null, peerState = "wait", peerTries = 0, peerTimer = 0, peerDead = 0, peerAsked = false, openTimer = 0, seq = 0;
    var seen = {}, order = [], out = {}, asked = {}, route = {}; // asked: OFFERs waiting to hear whether anybody is there
    S.readyState = 0; S.url = url; S.onopen = S.onmessage = S.onclose = S.onerror = null; S.bufferedAmount = 0; S.protocol = "";
    function give(m) { if (!closed && S.onmessage) S.onmessage({ data: JSON.stringify(m) }); }
    function finish() { if (closed) return; stop(); if (S.onclose) S.onclose({ code: 1006, reason: "", wasClean: false }); }
    function stop() {
      closed = true; S.readyState = 3; [supTimer, peerTimer, peerDead, openTimer].forEach(function (t) { root.clearTimeout(t); });
      Object.keys(out).forEach(function (d) { if (out[d] && out[d].timer) root.clearTimeout(out[d].timer); }); out = {};
      Object.keys(asked).forEach(function (d) { root.clearTimeout(asked[d].timer); }); asked = {};
      if (sup) sup.close(); if (peer) shutPeer();
    }
    function shutPeer() { var p = peer; peer = null; root.clearTimeout(peerDead); if (!p) return; p.onopen = p.onmessage = p.onclose = p.onerror = null; try { p.close(); } catch (e) { /* closed */ } }

    // OPEN as soon as both ways have answered, or one has and the other had its chance to say that the id is taken
    function decide() {
      if (closed || opened) return;
      if (supState === "taken" || peerState === "taken") { give({ type: "ID-TAKEN", payload: { msg: "ID is taken" } }); finish(); return; }
      if (!peerAsked && supState !== "wait") startPeer();
      if (supState === "down" && peerState === "down") { finish(); return; }
      var one = supState === "up" || peerState === "up", both = supState !== "wait" && peerState !== "wait";
      if (!one) return;
      if (both || RANDOM.test(id)) { open(); return; }
      if (!openTimer) openTimer = later(open, T.other);
    }
    function open() { if (closed || opened) return; root.clearTimeout(openTimer); opened = true; Object.keys(out).forEach(flush); give({ type: "OPEN" }); }

    function startSup() {
      supState = "wait";
      sup = supabaseLeg(Real, cfg, id, {
        ready: function () { supState = "up"; tries = 0; decide(); },
        msg: function (p) { fromSup(p); },
        lost: function (why) {
          sup = null; if (closed) return; supState = why;
          if (!opened) { decide(); return; }
          settle(); if (peerState !== "up" && peerState !== "wait") { finish(); return; }
          if (why === "down") supTimer = later(startSup, T.retry[Math.min(tries++, T.retry.length - 1)]);
        }
      });
    }
    function startPeer() {
      root.clearTimeout(peerTimer); peerAsked = true; peerState = "wait"; var p, gone = function () { if (peer !== p) return; shutPeer(); lostPeer("down"); };
      try { p = new Real(url); } catch (e) { later(function () { lostPeer("down"); }, 0); return; }
      peer = p; peerDead = later(gone, T.join); // a blocked address may never answer
      p.onmessage = function (e) {
        var m; try { m = JSON.parse(e.data); } catch (x) { return; }
        if (!m || peer !== p) return;
        if (m.type === "OPEN") { root.clearTimeout(peerDead); peerState = "up"; peerTries = 0; decide(); if (opened) Object.keys(asked).forEach(function (d) { asked[d].m.forEach(toPeer(d)); }); }
        else if (m.type === "ID-TAKEN") { shutPeer(); lostPeer("taken"); }
        else if (m.type === "ERROR" || m.type === "INVALID-KEY") { shutPeer(); lostPeer("down"); }
        else if (m.type === "EXPIRE") { if (asked[m.src]) { asked[m.src].peer = false; settle(m.src); } else if (route[m.src] !== "sup") give(m); }
        else if (m.type === "LEAVE") { if (route[m.src] !== "sup") give(m); }
        else if (m.src) arrived(m.src, m, "peer");
      };
      p.onclose = p.onerror = gone;
    }
    function lostPeer(why) {
      if (closed) return; peerState = why;
      if (!opened) { decide(); return; }
      Object.keys(asked).forEach(function (d) { asked[d].peer = false; }); settle();
      if (supState !== "up" && supState !== "wait") { finish(); return; }
      if (why === "down") peerTimer = later(startPeer, T.retry[Math.min(peerTries++, T.retry.length - 1)]);
    }

    function arrived(src, m, way) {
      var k = src + "|" + m.type + "|" + JSON.stringify(m.payload); if (way === "sup") route[src] = "sup";
      if (seen[k]) return; seen[k] = 1; order.push(k); if (order.length > 400) delete seen[order.shift()];
      if (asked[src]) { root.clearTimeout(asked[src].timer); delete asked[src]; }
      give({ type: m.type, src: src, dst: id, payload: m.payload });
    }
    function fromSup(p) {
      var from = typeof p.from === "string" ? p.from.slice(0, 80) : ""; if (!from) return;
      if (p.k === "ack") { route[from] = "sup"; if (asked[from]) { root.clearTimeout(asked[from].timer); delete asked[from]; } return; }
      if (p.k !== "sig" || !Array.isArray(p.m)) return;
      if (p.ack) post(from, { k: "ack", from: id, n: p.n });
      p.m.slice(0, 60).forEach(function (m) { if (m && /^(OFFER|ANSWER|CANDIDATE)$/.test(m.type)) arrived(from, m, "sup"); });
    }

    // Sending to somebody else's channel needs no membership in it: one request, and only that peer hears it.
    function post(dst, body) {
      try {
        return root.fetch(cfg.url + "/realtime/v1/api/broadcast", { method: "POST", headers: { apikey: cfg.key, "Content-Type": "application/json" }, body: JSON.stringify({ messages: [{ topic: TOPIC + dst, event: "s", payload: body, private: false }] }) })
          .then(function (r) { return !!r.ok; }, function () { return false; });
      } catch (e) { return Promise.resolve(false); }
    }
    function toPeer(dst) { return function (m) { if (peer && peerState === "up") try { peer.send(JSON.stringify({ type: m.type, payload: m.payload, dst: dst })); } catch (e) { /* its onclose follows */ } }; }
    function flush(dst) {
      var o = out[dst]; if (!o) return; delete out[dst]; root.clearTimeout(o.timer);
      var ask = o.m.some(function (m) { return m.type === "OFFER"; }) && !closed, n = ++seq;
      if (ask) {
        if (asked[dst]) root.clearTimeout(asked[dst].timer);
        var a = asked[dst] = { m: o.m.slice(), sup: true, peer: peerState === "up" || peerState === "wait", timer: 0 }, no = function () { if (asked[dst] === a) { a.sup = false; settle(dst); } };
        a.timer = later(no, T.ack); post(dst, { k: "sig", from: id, n: n, m: o.m, ack: 1 }).then(function (ok) { if (!ok) no(); });
      } else { if (asked[dst]) asked[dst].m = asked[dst].m.concat(o.m); post(dst, { k: "sig", from: id, n: n, m: o.m }); }
      o.m.forEach(toPeer(dst));
    }
    // nobody answered on Supabase, and PeerJS does not know the id or is not there: tell the library
    function settle(dst) {
      (dst ? [dst] : Object.keys(asked)).forEach(function (d) {
        var a = asked[d]; if (!a || a.sup || a.peer) return;
        delete asked[d]; give({ type: "EXPIRE", src: d, dst: id, payload: null });
      });
    }
    S.send = function (text) {
      if (closed) return; var m; try { m = JSON.parse(text); } catch (e) { return; }
      if (m.type === "HEARTBEAT") { if (peer && peerState === "up") try { peer.send(text); } catch (e) { /* its onclose follows */ } return; }
      if (!m.dst || !/^(OFFER|ANSWER|CANDIDATE)$/.test(m.type)) return;
      var o = out[m.dst] = out[m.dst] || { m: [], timer: 0 }; o.m.push({ type: m.type, payload: m.payload });
      if (opened && !o.timer) o.timer = later(function () { flush(m.dst); }, m.type === "CANDIDATE" ? T.batch : 0);
    };
    S.close = function () { if (!closed) stop(); };
    later(function () { if (closed) return; S.readyState = 1; if (S.onopen) S.onopen({}); startSup();
      // An id that several may want is asked for on Supabase first and on PeerJS after that. Asked at the same
      // time, one could win here and another there, and neither would have both.
      if (RANDOM.test(id)) startPeer(); else peerTimer = later(function () { if (!peerAsked) startPeer(); }, T.alone);
    }, 0);
  }

  function install(cfg) {
    var Real = root.WebSocket; if (!Real || Real._fo || !root.fetch || !root.URL) return false;
    function Socket(url, protocols) {
      var u = String(url), on = !(root.FACEOFF_NET && root.FACEOFF_NET.signal === "peerjs");
      if (on && u.indexOf("wss://" + HOST) === 0 && /[?&]id=/.test(u)) return new Signal(Real, cfg, u);
      return protocols === undefined ? new Real(url) : new Real(url, protocols);
    }
    Socket.prototype = Real.prototype; Socket._fo = true; ["CONNECTING", "OPEN", "CLOSING", "CLOSED"].forEach(function (k, i) { Socket[k] = i; });
    root.WebSocket = Socket; return true;
  }
  M.signal = { install: install, times: T, topic: TOPIC };
  if (M.account && M.account.config) install(M.account.config);
})(typeof globalThis !== "undefined" ? globalThis : window);
