/*
 * src/meta/acfog.js - fog of war for online matches: the host stops telling the guest
 * where enemies are while the guest's side has no way to know.
 *
 * Before this, every snapshot carried the exact position of every player, so a guest
 * with a modified client (or a script reading the game state) saw everyone through
 * walls. A wallhack needs data; this takes the data away at the source.
 *
 * Host side. For the guest's team, an enemy is "known" when any of these holds:
 *   - the round is not in its combat phase, or the enemy is dead;
 *   - the game itself reveals them (the timed position exposure, revealUntil);
 *   - they are within 5 m of someone on the guest's team;
 *   - someone on the guest's team has a line of sight to them. The test is generous on
 *     purpose: it also looks from where the viewer will be in a quarter second and half
 *     a metre to each side, at where the enemy will be, at head, chest and feet. So an
 *     enemy about to come round a corner is sent before they can be seen, and nobody
 *     pops into view late. Smoke does not hide (only walls do);
 *   - they were known within the last 0.35 s.
 * Otherwise the snapshot carries the last known position, view and stance instead of
 * the real ones, and `hid: 1`. Sounds work as they do for ears: a loud footstep within
 * 28 m, a shot, a reload close by moves the last known position to where the noise
 * was made; steps the guest could not hear are removed from the event stream (they
 * carried a position too). A reload that was out of earshot is sent on under another
 * name (ac:weapon:reloadEnd), without sound, for the guest's audit of magazine sizes.
 *
 * Guest side. A player marked hid is not drawn, and is not interpolated from the
 * stale position when they appear again.
 *
 * Nothing here changes the simulation: the host edits the copy it sends, never its
 * own state. Only used when the other side said it understands `hid` (see anticheat.js).
 */
(function (root) {
  "use strict";
  var M = root._foM || (root._foM = {});
  var NEAR = 5, HOLD = 0.35, LEAD_T = 0.2, SIDE_V = 0.5, SIDE_T = 0.35;
  var HEAR_STEP = 28, HEAR_GUN = 120, HEAR_SILENCED = 30, HEAR_SMALL = 12;
  var OPT = { vision: true };
  var a0 = [0, 0, 0], b0 = [0, 0, 0], c0 = [0, 0, 0];

  function newState() { return { tick: -1, calcTick: -1, hidden: {}, lastSeen: {}, known: {}, stats: { rays: 0, masked: 0, dropped: 0, calcs: 0 } }; }
  function set(o, x, y, z) { o[0] = x; o[1] = y; o[2] = z; return o; }
  function remember(F, p) { F.known[p.id] = { pos: [p.pos[0], p.pos[1], p.pos[2]], yaw: p.yaw, pitch: p.pitch, crouched: !!p.crouched }; }

  // can V (a player of the receiving team) see E, generously? `full` adds the lead and side points of the viewer
  function los(w, V, E, F, full, leadV) {
    var eyeY = V.pos[1] + (V.crouched ? 1.17 : 1.62);
    var dx = E.pos[0] - V.pos[0], dz = E.pos[2] - V.pos[2], dl = Math.hypot(dx, dz) || 1, rx = -dz / dl, rz = dx / dl;
    var vp = [[V.pos[0], eyeY, V.pos[2]]], tp = [], i, j;
    function ray(a, b) { F.stats.rays++; return w.lineClear(a, b, OPT); }
    if (full) {
      // where the viewer can be a moment later, and half a metre to each side (only if they can get there)
      var vs = Math.hypot(V.vel[0], V.vel[2]);
      if (vs > 0.5) { set(a0, V.pos[0] + V.vel[0] * leadV, eyeY, V.pos[2] + V.vel[2] * leadV); if (ray(vp[0], a0)) vp.push(a0.slice()); }
      set(a0, V.pos[0] + rx * SIDE_V, eyeY, V.pos[2] + rz * SIDE_V); if (ray(vp[0], a0)) vp.push(a0.slice());
      set(a0, V.pos[0] - rx * SIDE_V, eyeY, V.pos[2] - rz * SIDE_V); if (ray(vp[0], a0)) vp.push(a0.slice());
    }
    var c = !!E.crouched, hy = c ? 1.2 : 1.68, cy = c ? 0.75 : 1.1;
    function body(x, z) { tp.push([x, E.pos[1] + hy, z], [x, E.pos[1] + cy, z], [x, E.pos[1] + 0.25, z]); }
    body(E.pos[0], E.pos[2]);
    var chest = tp[1];
    var es = Math.hypot(E.vel[0], E.vel[2]);
    if (es > 0.5) { set(b0, E.pos[0] + E.vel[0] * LEAD_T, E.pos[1] + cy, E.pos[2] + E.vel[2] * LEAD_T); if (ray(chest, b0)) body(b0[0], b0[2]); }
    set(b0, E.pos[0] + rx * SIDE_T, E.pos[1] + cy, E.pos[2] + rz * SIDE_T); if (ray(chest, b0)) tp.push(b0.slice());
    set(b0, E.pos[0] - rx * SIDE_T, E.pos[1] + cy, E.pos[2] - rz * SIDE_T); if (ray(chest, b0)) tp.push(b0.slice());
    for (i = 0; i < vp.length; i++) for (j = 0; j < tp.length; j++) if (ray(vp[i], tp[j])) return true;
    return false;
  }

  // work out who is hidden from player `recvId`'s side at this tick. opts.rtt = the guest's round trip in ms
  function decide(sim, recvId, F, opts) {
    var st = sim.state, R = st.players[recvId];
    if (!R || F.tick === st.tick) return F;
    var many = st.players.length > 2;
    F.tick = st.tick;
    if (many && F.calcTick >= 0 && st.tick - F.calcTick < 3) return F;   // team modes: three times fewer rays; HOLD covers the gap
    F.calcTick = st.tick; F.stats.calcs++;
    var combat = st.match && st.match.phase === "combat", viewers = [], i, j;
    for (i = 0; i < st.players.length; i++) if (st.players[i].team === R.team && st.players[i].alive) viewers.push(st.players[i]);
    var leadV = Math.max(0.15, Math.min(0.4, ((opts && opts.rtt) || 60) / 1000 + 0.12));
    for (i = 0; i < st.players.length; i++) {
      var E = st.players[i];
      if (E.team === R.team) continue;
      var hide = false;
      if (combat && E.alive && viewers.length && !(E.revealUntil > st.time)) {
        var seen = false;
        for (j = 0; j < viewers.length && !seen; j++) { var V = viewers[j], ddx = V.pos[0] - E.pos[0], ddy = V.pos[1] - E.pos[1], ddz = V.pos[2] - E.pos[2]; if (ddx * ddx + ddy * ddy + ddz * ddz < NEAR * NEAR) seen = true; }
        for (j = 0; j < viewers.length && !seen; j++) if (los(sim.world, viewers[j], E, F, viewers[j].id === recvId || !many, leadV)) seen = true;
        if (seen) F.lastSeen[E.id] = st.time;
        hide = !(seen || st.time - (F.lastSeen[E.id] == null ? -1e9 : F.lastSeen[E.id]) < HOLD);
      }
      F.hidden[E.id] = hide;
      if (!hide || !F.known[E.id]) remember(F, E);
    }
    return F;
  }

  // edit the snapshot the host is about to send (a copy of the state, never the state itself)
  function maskSnapshot(msg, st, recvId, F) {
    var R = st.players[recvId]; if (!R || !msg || !Array.isArray(msg.p)) return msg;
    for (var i = 0; i < msg.p.length; i++) {
      var p = st.players[i], r = msg.p[i];
      if (!p || !r || p.team === R.team) continue;
      if (F.hidden[p.id] && F.known[p.id]) {
        var k = F.known[p.id];
        r.pos = [k.pos[0], k.pos[1], k.pos[2]]; r.vel = [0, 0, 0]; r.yaw = k.yaw; r.pitch = k.pitch; r.crouched = k.crouched;
        r.grounded = true; r.airDuck = false; r.mode = "walk"; r.speed = 0; r.stepAcc = 0; r.lastGround = [k.pos[0], k.pos[1], k.pos[2]];
        r.hid = 1; F.stats.masked++;
      } else r.hid = 0;
    }
    return msg;
  }

  function dist(a, b) { var x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2]; return Math.sqrt(x * x + y * y + z * z); }
  // the nearest ear of the receiving team (humans hear; a bot team mate's ears are not the guest's)
  function earDist(st, recvId, pos) { var R = st.players[recvId]; return R ? dist(R.pos, pos) : 1e9; }

  // edit a batch of events ('{"t":"e","b":[[tick,[[type,payload],...]],...]}'): drop what the guest
  // could not have heard from a hidden enemy, and let audible noise move the last known position
  function filterEvents(text, st, recvId, F) {
    var any = false, id;
    for (id in F.hidden) if (F.hidden[id]) { any = true; break; }
    if (!any) return text;
    var msg; try { msg = JSON.parse(text); } catch (e) { return text; }
    if (!msg || msg.t !== "e" || !Array.isArray(msg.b)) return text;
    var changed = false;
    for (var bi = 0; bi < msg.b.length; bi++) {
      var list = msg.b[bi][1], out = [];
      for (var i = 0; i < list.length; i++) {
        var type = list[i][0], e = list[i][1] || {}, who = e.playerId, keep = true;
        var E = who != null ? st.players[who] : null;
        if (E && F.hidden[who]) {
          var heard = null;                      // where the guest hears it, if at all
          if (type === "player:step" || type === "player:land") { if (e.loud && e.pos && earDist(st, recvId, e.pos) <= HEAR_STEP) heard = e.pos; else keep = false; }
          else if (type === "player:jump") { if (e.pos && earDist(st, recvId, e.pos) <= HEAR_SMALL) heard = e.pos; else keep = false; }
          else if (type === "weapon:fire") {
            var d = earDist(st, recvId, e.origin || E.pos);
            if (e.melee) { if (d <= HEAR_SMALL) heard = E.pos; else keep = false; }
            else if (d <= (e.silenced ? HEAR_SILENCED : HEAR_GUN)) heard = E.pos;
          }
          else if (type === "weapon:reloadStart" || type === "weapon:reloadEnd" || type === "weapon:switch" || type === "weapon:ads" || type === "weapon:dryFire") { if (earDist(st, recvId, E.pos) <= HEAR_SMALL) heard = E.pos; else keep = false; }
          else if (type === "player:tagged" || type === "player:flashed") keep = false;
          if (heard && F.known[who]) { F.known[who].pos = [heard[0], heard[1], heard[2]]; }
        }
        if (keep) out.push(list[i]);
        else {
          changed = true; F.stats.dropped++;
          // the guest's audit of the host counts shots per magazine: it still has to learn of a reload it cannot hear
          if (type === "weapon:reloadEnd") out.push(["ac:weapon:reloadEnd", { playerId: who, weapon: e.weapon }]);
        }
      }
      msg.b[bi][1] = out;
    }
    return changed ? JSON.stringify(msg) : text;
  }

  // ---- wiring: host --------------------------------------------------------------------
  var H = { F: null, link: null, on: false, recv: -1, sim: null };
  // called every frame by anticheat.js while hosting; `fogPeer` = the guest understands hid
  function host(ctx, fogPeer) {
    var net = ctx && ctx.net;
    H.on = !!(net && net.role === "host" && fogPeer && ctx.sim && ctx.sim.world && ctx.sim.world.lineClear && ctx.gameMode !== "zombie");
    if (!net || net.role !== "host") return;
    if (H.sim !== ctx.sim) { H.sim = ctx.sim; H.F = newState(); }
    H.recv = net.remoteId;
    var link = net.link;
    if (!link || link._foFog) return;
    var send = link.send;
    link._foFog = true;
    link.send = function (ch, msg) {
      try {
        var c = M.ctx;
        if (H.on && c && c.net && c.net.link === link && c.sim === H.sim) {
          if (ch === "u" && msg && typeof msg === "object" && msg.t === "s") {
            decide(c.sim, H.recv, H.F, { rtt: c.net.session && c.net.session.rtt });
            maskSnapshot(msg, c.sim.state, H.recv, H.F);
          } else if (ch === "r" && typeof msg === "string" && msg.charCodeAt(5) === 34 && msg.slice(0, 9) === '{"t":"e",') {
            decide(c.sim, H.recv, H.F, { rtt: c.net.session && c.net.session.rtt });
            msg = filterEvents(msg, c.sim.state, H.recv, H.F);
          }
        }
      } catch (e) { if (!H.err) { H.err = 1; console.warn("[fog]", e); } }
      return send.call(link, ch, msg);
    };
  }

  // ---- wiring: guest ---------------------------------------------------------------------
  var G = { net: null, shown: {} };
  function guest(ctx) {
    var net = ctx && ctx.net;
    if (!net || net.role !== "client") return;
    if (G.net !== net) { G.net = net; G.shown = {}; }
    if (!net._foFog && typeof net.onMessage === "function") {
      var on = net.onMessage;
      net._foFog = true;
      net.onMessage = function (ch, msg) {
        var r = on.apply(this, arguments);
        try {
          if (msg && msg.t === "s" && msg.p && net.buf && net.buf.length) {
            var p = msg.p[net.remoteId];
            if (p && p.hid) net.buf.length = 0;            // do not slide in from the stale spot when they appear
          }
        } catch (e) {}
        return r;
      };
    }
  }
  // after the character models were posed: a hidden player is not drawn (called from the characters.update wrapper)
  function draw(ctx) {
    var net = ctx && ctx.net; if (!net || net.role !== "client" || !ctx.sim || !ctx.scene) return;
    var ps = ctx.sim.state.players;
    for (var i = 0; i < ps.length; i++) {
      var p = ps[i], s = G.shown[i] || (G.shown[i] = { root: null, wait: 0, forced: false });
      if (p.hid) s.wait = 3; else if (s.wait > 0) s.wait--;
      var hide = !!p.hid || s.wait > 0;
      if (!hide && !s.forced) continue;
      if (!s.root || !s.root.parent) s.root = ctx.scene.getObjectByName("player" + p.id);
      if (!s.root) continue;
      if (hide) { s.root.visible = false; s.forced = true; }
      else { s.root.visible = !!p.alive; s.forced = false; }
    }
  }
  function wrapDraw(ctx) {
    var ch = ctx && ctx.modules && ctx.modules.characters;
    if (!ch || ch._foFog || typeof ch.update !== "function") return;
    var orig = ch.update;
    ch.update = function (dt, c) { var r = orig.apply(this, arguments); try { draw(c || M.ctx); } catch (e) {} return r; };
    ch._foFog = 1;
  }

  M.acfog = { newState: newState, decide: decide, maskSnapshot: maskSnapshot, filterEvents: filterEvents, los: los, host: host, guest: guest, wrapDraw: wrapDraw, draw: draw,
    hostState: function () { return H; }, NEAR: NEAR, HOLD: HOLD };
})(typeof globalThis !== "undefined" ? globalThis : window);
