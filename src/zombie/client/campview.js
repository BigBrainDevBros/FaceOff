/*
 * src/zombie/client/campview.js - browser side of the training camp and of the two
 * tutorial courses (sim side: src/zombie/campmap.js, src/zombie/course.js).
 *
 *  - Z.campMap.register(ctx): the generated map goes into the asset memory (Z.mapGen).
 *  - Z.campView: the roller doors (they roll up when the course opens them, with a
 *    lamp that turns from red to green), a sign over every doorway and the pulsing
 *    pad of the first room.
 *  - Z.courseView.start(kind): starts a course ("basic" or "zombie") and shows its
 *    stages in the tutorial box of src/meta/tutorial.js. When the course is over
 *    the player goes back to the menu (the zombie course: to the zombie lobby).
 */
(function (Z) {
  "use strict";
  var L = Z.lib.L;
  var V = { g: null, doors: [], pad: null, active: false, t: 0 };
  function M() { return globalThis._foM; }

  // texture class of the camp materials (painted lines, pads, lamps and targets stay plain)
  var CAMP_TEX = { fa: "concrete", fb: "concrete", fs: "concrete", wall: "plaster", wall2: "concrete", trim: "metal", frame: "metal", block: "concrete", beam: "metal",
    crate: "planks", crate2: "planks", counter: "planks" };
  Z.campMap.register = async function (ctx) { if (!Z.mapGen) return; var b = Z.campMap.build(); b.tex = CAMP_TEX; await Z.mapGen.register(ctx, b); };

  function sign(THREE, zh, en, n) {
    var c = document.createElement("canvas"); c.width = 512; c.height = 128;
    var x = c.getContext("2d");
    x.fillStyle = "#101a2a"; x.fillRect(0, 0, 512, 128);
    x.fillStyle = "#f29e33"; x.fillRect(0, 0, 112, 128);
    x.fillStyle = "#101a2a"; x.font = "900 84px system-ui, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText(String(n), 56, 68);
    x.fillStyle = "#f2ebdc"; x.textAlign = "left"; x.font = "800 56px system-ui, 'PingFang SC', 'Microsoft YaHei', sans-serif"; x.fillText(zh, 136, 52);
    x.fillStyle = "#8fa3bd"; x.font = "700 26px system-ui, sans-serif"; x.fillText(en.toUpperCase(), 138, 102);
    var tex = new THREE.CanvasTexture(c); if ("colorSpace" in tex && THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), new THREE.MeshBasicMaterial({ map: tex }));
  }

  function build(ctx) {
    var THREE = ctx.THREE, g = new THREE.Group(); g.name = "zombie.campview";
    var b = Z.campMap.build(), lay = b.json.zombie, D = Z.campMap.dims;
    V.doors = lay.gates.map(function (gt, k) {
      var grp = new THREE.Group(); grp.position.set(0, D.DOORH, gt.z); g.add(grp); // anchored at the top: it rolls up
      var slab = new THREE.Mesh(new THREE.BoxGeometry(D.DOOR * 2, D.DOORH, 0.14), new THREE.MeshLambertMaterial({ color: 0x4a5566 }));
      slab.position.y = -D.DOORH / 2; grp.add(slab);
      for (var i = 0; i < 6; i++) { // slats
        var s = new THREE.Mesh(new THREE.BoxGeometry(D.DOOR * 2, 0.05, 0.18), new THREE.MeshLambertMaterial({ color: 0x323b49 }));
        s.position.y = -0.3 - i * 0.42; grp.add(s);
      }
      var stripe = new THREE.Mesh(new THREE.BoxGeometry(D.DOOR * 2, 0.22, 0.17), new THREE.MeshBasicMaterial({ color: 0xf2c033 }));
      stripe.position.y = -D.DOORH + 0.16; grp.add(stripe);
      var lamp = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.14, 0.1), new THREE.MeshBasicMaterial({ color: 0xe04a3a }));
      lamp.position.set(0, D.DOORH + 0.28, gt.z + D.T + 0.06); g.add(lamp);
      var r = lay.rooms[k + 1], sg = sign(THREE, r.name.zh, r.name.en, k + 2);
      sg.position.set(0, D.DOORH + 0.85, gt.z + D.T + 0.02); g.add(sg);
      return { grp: grp, lamp: lamp, open: 0 };
    });
    var first = sign(THREE, lay.rooms[0].name.zh, lay.rooms[0].name.en, 1); // behind the start, for whoever turns round
    first.position.set(0, D.DOORH + 0.85, -0.02); first.rotation.y = Math.PI; g.add(first);
    V.pad = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.0), new THREE.MeshBasicMaterial({ color: 0x2fe0cf, transparent: true, opacity: 0.5, depthWrite: false }));
    V.pad.rotation.x = -Math.PI / 2; V.pad.position.set(lay.pad[0], 0.03, lay.pad[1]); g.add(V.pad);
    return g;
  }
  function start(ctx) {
    V.active = ctx.mapId === "camp";
    if (!V.active) { if (V.g) V.g.visible = false; return; }
    if (!V.g) V.g = build(ctx);
    if (V.g.parent !== ctx.scene) ctx.scene.add(V.g);
    if (Z.tex && Z.campMap.build().textured) Z.tex.finish(ctx, ctx.scene.getObjectByName("map:camp"));
    V.g.visible = true; V.t = 0;
    V.doors.forEach(function (d) { d.open = 0; d.grp.scale.y = 1; d.lamp.material.color.setHex(0xe04a3a); });
  }
  function stop() { V.active = false; if (V.g) V.g.visible = false; }
  function update(dt, ctx) {
    if (!V.active) return;
    var cs = ctx.sim.state.zm && ctx.sim.state.zm.course; if (!cs) return;
    V.t += dt;
    V.doors.forEach(function (d, k) {
      var want = cs.gates[k] ? 1 : 0;
      if (d.open !== want) { d.open += Math.max(-dt * 1.6, Math.min(dt * 1.6, want - d.open)); if (Math.abs(want - d.open) < 0.01) d.open = want; }
      d.grp.scale.y = Math.max(0.02, 1 - d.open); d.grp.visible = d.open < 0.99;
      d.lamp.material.color.setHex(want ? 0x4be06a : 0xe04a3a);
    });
    // the "shop is at ..." hint line only while the stage is about buying
    var sg = Z.course.KINDS[cs.kind][cs.stage], shopping = !!sg && /^(buy|ammo|gun|mag)$/.test(sg.id);
    if (V.shopping !== shopping) { V.shopping = shopping; document.body.classList.toggle("zb-nohint", !shopping); }
    V.pad.visible = cs.kind === "basic" && cs.stage === 0;
    V.pad.material.opacity = 0.35 + 0.25 * Math.sin(V.t * 4);
  }
  Z.campView = { start: start, stop: stop, update: update, state: V };

  // ---- the course as a tutorial ----------------------------------------------------
  var CV = { kind: null, bound: null };
  function def(kind) {
    var list = Z.course.KINDS[kind];
    return {
      id: kind, reward: 150, course: true,
      mode: function (ctx) { return ctx.gameMode === "zombie" && Z.course.active(ctx.sim); },
      steps: list.map(function (s) { return { t: s.t, d: s.d }; }),
      // progress of step i, 1 = done (the sim is the judge; this only shows it)
      sync: function (ctx, i) {
        var cs = ctx.sim.state.zm && ctx.sim.state.zm.course; if (!cs) return 0;
        if (cs.done || cs.stage > i) return 1;
        return Math.min(0.98, Z.course.progress(ctx.sim));
      },
      onSkip: function (i) { var sim = Z.ctx.sim, cs = sim.state.zm && sim.state.zm.course; if (cs && cs.stage === i) Z.course.skip(sim); },
      onClose: function () { leave(kind, false); },
      onDone: function () { setTimeout(function () { leave(kind, true); }, 1400); }
    };
  }
  function leave(kind, finished) {
    var c = Z.ctx;
    try { if (c.game.inMatch) c.game.quitMatch(); } catch (e) { console.error("[course] quit", e); }
    // after the zombie course the player wanted zombie mode: open its lobby
    if (kind === "zombie" && finished) setTimeout(function () { try { Z.ui.openLobby(); } catch (e) {} }, 400);
  }
  async function startCourse(kind) {
    var c = Z.ctx; CV.kind = Z.course.KINDS[kind] ? kind : "basic";
    await Z.client.start({ mapId: "camp", course: CV.kind, seed: 1, bot: false });
  }
  // called by client/main.js when a match on the camp has started
  function onMatchStart(ctx) {
    var cs = ctx.sim.state.zm && ctx.sim.state.zm.course, m = M();
    document.body.classList.toggle("zb-course", !!cs);
    if (!CV.css) { CV.css = document.createElement("style"); CV.css.textContent = ".zb-course .zb-hud,.zb-course .zb-ready,.zb-course.zb-nohint .zb-hint{display:none}"; document.head.appendChild(CV.css); }
    if (!cs || !m || !m.tutor) return;
    m.tutor.start(def(cs.kind));
    var h = ctx.modules && ctx.modules.hud;
    if (h && h.toast) h.toast(T(cs.kind === "zombie" ? L("僵尸模式训练课 · 不计成绩，不会死", "Zombie training course · no score, you cannot die") : L("基础训练课 · 不计成绩，不会死", "Basic training course · no score, you cannot die")), "");
  }
  function onMatchEnd() { document.body.classList.remove("zb-course"); document.body.classList.remove("zb-nohint"); V.shopping = null; }
  function T(v) { return typeof v === "string" ? v : (Z.lang === "en" ? v.en : v.zh); }

  // first time into zombie mode: offer the course before the lobby
  function offer(next) {
    var m = M();
    if (!m || !m.modal || !m.data || m.data.tut.zombie) return next();
    var dlg = m.modal(
      "<h2>" + m.T("第一次玩僵尸模式？", "First time in zombie mode?") + "<small>TRAINING</small></h2>" +
      "<p>" + m.T("这里和 1v1 不一样：枪不送子弹、打僵尸挣钱、刀砍头秒杀。训练营里有一节 3 分钟左右的训练课，打的是不会动的假人，最后放 5 只慢僵尸，不计成绩也不会死。完成有 150 弹壳。", "This is not 1v1: guns come without ammo, kills pay, and a knife to the head kills outright. The training camp has a course of about 3 minutes with dummies that do not move and 5 slow zombies at the end. No score, and you cannot die. Finishing pays 150 shells.") + "</p>" +
      "<div class='fm-row'><button class='fm-btn pri' data-a='go'>" + m.T("去训练营", "Go to the training camp") + "</button>" +
      "<button class='fm-btn' data-a='no'>" + m.T("不用，直接进大厅", "No thanks, open the lobby") + "</button></div>");
    dlg.box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      dlg.close();
      if (b.dataset.a === "go") startCourse("zombie");
      else { m.data.tut.zombie = "skipped"; m.save(); next(); }
    });
  }
  Z.courseView = { start: startCourse, onMatchStart: onMatchStart, onMatchEnd: onMatchEnd, offer: offer, def: def };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
