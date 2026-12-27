#!/usr/bin/env node
/*
 * tools/signal-test.js - src/meta/signal.js against a pretend Supabase Realtime and a pretend PeerJS broker.
 * It drives the stand-in socket exactly as the PeerJS library does (open, send, close, messages by type).
 * Nothing goes over the network.
 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const CFG = { url: "https://x.supabase.co", key: "pk" };
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log("  FAIL " + m); } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function world() {
  const W = { sup: true, http: true, peer: true, peerSilent: false, lag: 1, channels: new Map(), broker: new Map(), broadcasts: 0, httpPosts: 0, sockets: new Set() };
  const send = (s, o) => setTimeout(() => { if (!s.dead && s.onmessage) s.onmessage({ data: JSON.stringify(o) }); }, W.lag);
  W.cast = (topic, payload, not) => { W.broadcasts++; for (const s of W.channels.get("realtime:" + topic) || []) if (s !== not) send(s, { topic: "realtime:" + topic, event: "broadcast", ref: null, payload: { type: "broadcast", event: "s", payload } }); };
  W.WebSocket = class {
    constructor(url) {
      this.url = url; this.readyState = 0; this.real = true; W.sockets.add(this); this.isSup = url.includes("supabase.co"); this.isPeer = url.includes("0.peerjs.com");
      if (this.isPeer) { const q = new URL(url.replace("wss", "https")).searchParams; this.id = q.get("id"); this.token = q.get("token"); }
      setTimeout(() => {
        if (this.dead) return;
        if (this.isPeer && W.peerSilent) return; // a blocked address: nothing ever comes back
        if ((this.isSup && !W.sup) || (this.isPeer && !W.peer)) { this.drop(); return; }
        this.readyState = 1; if (this.onopen) this.onopen({});
        if (this.isPeer) {
          const old = W.broker.get(this.id);
          if (old && old.token !== this.token) { send(this, { type: "ID-TAKEN", payload: { msg: "ID is taken" } }); return; }
          W.broker.set(this.id, this); send(this, { type: "OPEN" });
        }
      }, W.lag);
    }
    drop() { if (this.dead) return; this.dead = true; this.readyState = 3; this.leave(); if (this.onclose) this.onclose({}); }
    leave() { W.sockets.delete(this); if (this.isPeer && W.broker.get(this.id) === this) W.broker.delete(this.id); for (const s of W.channels.values()) s.delete(this); }
    close() { this.dead = true; this.readyState = 3; this.leave(); }
    send(text) {
      if (this.dead) return; const m = JSON.parse(text);
      if (this.isPeer) {
        if (m.type === "HEARTBEAT") return; const to = W.broker.get(m.dst);
        if (to) send(to, { type: m.type, src: this.id, dst: m.dst, payload: m.payload }); else if (m.type === "OFFER") setTimeout(() => send(this, { type: "EXPIRE", src: m.dst, dst: this.id }), 60);
        return;
      }
      if (m.event === "phx_join") { if (!W.channels.has(m.topic)) W.channels.set(m.topic, new Set()); W.channels.get(m.topic).add(this); send(this, { topic: m.topic, event: "phx_reply", ref: m.ref, payload: W.refuse ? { status: "error", response: { reason: "too many" } } : { status: "ok", response: {} } }); }
      else if (m.event === "heartbeat") { if (!W.deaf) send(this, { topic: "phoenix", event: "phx_reply", ref: m.ref, payload: { status: "ok", response: {} } }); }
      else if (m.event === "broadcast") W.cast(m.topic.replace("realtime:", ""), m.payload.payload, this);
    }
  };
  W.fetch = async (url, o) => {
    W.httpPosts++; if (!W.http) return { ok: false, status: 429 };
    if (url !== CFG.url + "/realtime/v1/api/broadcast" || o.headers.apikey !== CFG.key) return { ok: false, status: 401 };
    for (const m of JSON.parse(o.body).messages) W.cast(m.topic, JSON.parse(JSON.stringify(m.payload))); return { ok: true, status: 202 };
  };
  return W;
}
function browser(W, net) {
  const box = { console, setTimeout, clearTimeout, setInterval, clearInterval, URL, Promise, JSON, Math, WebSocket: W.WebSocket, fetch: (...a) => W.fetch(...a), FACEOFF_NET: net || {} }; box.globalThis = box;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../src/meta/signal.js"), "utf8"), box);
  Object.assign(box._foM.signal.times, { join: 60, claim: 25, other: 50, alone: 45, ack: 60, batch: 5, beat: 40, retry: [10, 20] });
  box._foM.signal.install(CFG); return box;
}
// what the PeerJS library does with its socket
function peer(box, id, token) {
  const P = { id, got: [], open: false, taken: false, closed: false, ws: new box.WebSocket(`wss://0.peerjs.com:443/peerjs?key=peerjs&id=${id}&token=${token || Math.random()}&version=1.5.5`) };
  P.ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.type === "OPEN") P.open = true; else if (m.type === "ID-TAKEN") P.taken = true; else P.got.push(m); };
  P.ws.onclose = () => { P.closed = true; };
  P.send = (type, dst, payload) => P.ws.send(JSON.stringify({ type, dst, payload }));
  P.types = () => P.got.map((m) => m.type).join();
  P.until = async (f, ms = 600) => { const t = Date.now(); while (!f(P) && Date.now() - t < ms) await wait(2); return !!f(P); };
  return P;
}
const oldPage = (W) => ({ WebSocket: W.WebSocket });
const G = (c) => "faceoff-g" + c.repeat(10);

async function meet(a, b, label, onlyOne = true) { // guest a calls host b
  a.send("OFFER", b.id, { sdp: "o", connectionId: "c1" }); a.send("CANDIDATE", b.id, { candidate: 1, connectionId: "c1" }); a.send("CANDIDATE", b.id, { candidate: 2, connectionId: "c1" });
  await b.until((p) => p.got.length >= 3); await wait(30);
  ok(b.got.filter((m) => m.type === "OFFER").length === 1 && b.got.length === 3, label + ": offer and both addresses arrive once, got " + b.types());
  ok(b.got.every((m) => m.src === a.id), label + ": from the right peer"); ok(b.got[0] && b.got[0].type === "OFFER", label + ": offer first");
  b.send("ANSWER", a.id, { sdp: "a", connectionId: "c1" }); await a.until((p) => p.got.length); await wait(onlyOne ? 80 : 20);
  ok(a.types() === "ANSWER" && a.got[0].src === b.id, label + ": answer arrives once, got " + a.types());
}

(async () => {
  let W, A, B, a, b, c;
  for (const [label, set] of [["both ways", {}], ["PeerJS blocked", { peerSilent: true }], ["PeerJS refused", { peer: false }], ["Supabase down", { sup: false }], ["Supabase full", { refuse: true }], ["Supabase does not deliver", { http: false }]]) {
    W = Object.assign(world(), set); A = browser(W); B = browser(W);
    b = peer(B, "faceoff-ABCDE"); a = peer(A, G("a")); ok(await b.until((p) => p.open) && await a.until((p) => p.open), label + ": both open");
    await meet(a, b, label); a.ws.close(); b.ws.close(); await wait(10); ok(W.sockets.size === 0, label + ": no socket left, " + W.sockets.size);
  }
  // both ways gone: the library hears it as a lost broker
  W = Object.assign(world(), { sup: false, peer: false }); a = peer(browser(W), G("a")); ok(await a.until((p) => p.closed) && !a.open, "nothing works: closed");

  // old pages know PeerJS only
  W = world(); b = peer(oldPage(W), "faceoff-OLDAB"); a = peer(browser(W), G("a")); await b.until((p) => p.open); await a.until((p) => p.open); await meet(a, b, "new guest, old host");
  W = world(); b = peer(browser(W), "faceoff-NEWAB"); a = peer(oldPage(W), G("a")); await b.until((p) => p.open); await a.until((p) => p.open); await meet(a, b, "old guest, new host");
  // one player can reach only Supabase, the other only PeerJS: honest failure, not silence
  // nobody there
  for (const [label, set] of [["both", {}], ["no PeerJS", { peer: false }], ["PeerJS silent", { peerSilent: true }], ["no Supabase", { sup: false }]]) {
    W = Object.assign(world(), set); a = peer(browser(W), G("a")); await a.until((p) => p.open); a.send("OFFER", "faceoff-NOONE", { sdp: 1 });
    const said = await a.until((p) => p.got.length, 500); ok(said && a.types() === "EXPIRE" && a.got[0].src === "faceoff-NOONE", label + ": nobody there is said once, got " + a.types());
  }
  // PeerJS says "not here", but the host answers on Supabase
  W = world(); b = peer(browser(W), "faceoff-SUPAB"); await b.until((p) => p.open); W.broker.delete("faceoff-SUPAB"); a = peer(browser(W), G("a")); await a.until((p) => p.open); await meet(a, b, "host only on Supabase"); await wait(80); ok(a.types() === "ANSWER", "no false alarm: " + a.types());

  // ids: one holder
  for (const [label, set] of [["both", {}], ["no PeerJS", { peer: false }], ["no Supabase", { sup: false }]]) {
    W = Object.assign(world(), set); a = peer(browser(W), "faceoff-lobby-v4"); await a.until((p) => p.open); b = peer(browser(W), "faceoff-lobby-v4"); await b.until((p) => p.open || p.taken); ok(a.open && b.taken && !b.open, label + ": second one is told that the id is taken");
    a.ws.close(); await wait(10); c = peer(browser(W), "faceoff-lobby-v4"); await c.until((p) => p.open || p.taken); ok(c.open, label + ": free again after the holder left");
  }
  for (let i = 0; i < 25; i++) {
    W = Object.assign(world(), { peer: i % 2 === 0, lag: 1 + i % 5 }); const all = [1, 2, 3, 4].map(() => peer(browser(W), "faceoff-lobby-v4")); for (const p of all) await p.until((q) => q.open || q.taken || q.closed); await wait(60);
    ok(all.filter((p) => p.open).length === 1, `at the same moment, round ${i}: one holder, got ${all.filter((p) => p.open).length}`);
  }
  // a way that breaks later comes back, the other carries on meanwhile
  W = world(); b = peer(browser(W), "faceoff-KEEPS"); await b.until((p) => p.open); await wait(60);
  for (const s of [...W.sockets]) if (s.isSup) s.drop(); await wait(5); ok(!b.closed, "Supabase lost: still reachable"); await wait(120); ok([...W.sockets].some((s) => s.isSup) && [...W.sockets].filter((s) => s.isSup).length === 1, "Supabase is back");
  for (const s of [...W.sockets]) if (s.isPeer) s.drop(); await wait(120); ok(!b.closed && W.broker.has("faceoff-KEEPS"), "PeerJS is back");
  a = peer(browser(W), G("a")); await a.until((p) => p.open); await meet(a, b, "after both came back");
  W.sup = W.peer = false; for (const s of [...W.sockets]) s.drop(); ok(await b.until((p) => p.closed), "both lost: the library is told");
  // a connection that died without a word is noticed by the heartbeat
  W = Object.assign(world(), { peer: false }); b = peer(browser(W), "faceoff-SLEEP"); await b.until((p) => p.open); W.deaf = true; W.sup = false; ok(await b.until((p) => p.closed, 300), "silent death noticed");

  // others are left alone
  W = world(); const X = browser(W); ok(new X.WebSocket("wss://example.org/x").real && new X.WebSocket("wss://my.server/peerjs?key=peerjs&id=q&token=1").real && X.WebSocket.OPEN === 1, "other sockets untouched");
  ok(new (browser(W, { signal: "peerjs" }).WebSocket)("wss://0.peerjs.com:443/peerjs?key=peerjs&id=q&token=1").real, "can be switched off");
  // strangers in the channel
  W = world(); b = peer(browser(W), "faceoff-JUNKS"); await b.until((p) => p.open); for (const j of [null, 1, {}, { k: "sig" }, { k: "sig", from: "x", m: 5 }, { k: "sig", from: "x", m: [null, { type: "OPEN" }, { type: "ID-TAKEN" }] }, { k: "taken", to: "?" }]) W.cast("fo-sig:faceoff-JUNKS", j); await wait(20); ok(!b.got.length && !b.closed && !b.taken, "junk ignored");
  // what one introduction costs of the project's message allowance
  W = world(); b = peer(browser(W), "faceoff-COUNT"); a = peer(browser(W), G("a")); await b.until((p) => p.open); await a.until((p) => p.open); const n0 = W.broadcasts; a.send("OFFER", b.id, { s: 1 }); for (let i = 0; i < 12; i++) a.send("CANDIDATE", b.id, { i }); await b.until((p) => p.got.length === 13); b.send("ANSWER", a.id, { s: 1 }); for (let i = 0; i < 12; i++) b.send("CANDIDATE", a.id, { i }); await a.until((p) => p.got.length === 13); ok(a.got.length === 13 && b.got.length === 13 && W.broadcasts - n0 <= 5, "one introduction takes at most 5 broadcasts, took " + (W.broadcasts - n0));

  console.log(`signal-test: ${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})();
