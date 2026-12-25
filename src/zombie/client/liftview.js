/*
 * src/zombie/client/liftview.js - browser side of the freight lift map: registers the
 * generated map (Z.mapGen from trainview.js) and moves the shaft around the platform.
 * During waves the platform rises (the shaft walls, floor openings and lamps slide
 * down); in breaks it stops at a lit floor landing.
 */
(function (Z) {
  "use strict";
  var V = { g: null, active: false, speed: 0, dist: 0 };
  var LOOP = 48; // one floor every 12 m, four floors per loop

  Z.liftMap.register = async function (ctx) { if (Z.mapGen) await Z.mapGen.register(ctx, Z.liftMap.build()); };

  function build(ctx) {
    var THREE = ctx.THREE, g = new THREE.Group(); g.name = "zombie.liftview";
    var mov = new THREE.Group(); g.add(mov); V.mov = mov;
    var wall = new THREE.MeshLambertMaterial({ color: 0x3a3d45 }), band = new THREE.MeshLambertMaterial({ color: 0x23252b });
    var lamp = new THREE.MeshBasicMaterial({ color: 0xffc46b }), dark = new THREE.MeshBasicMaterial({ color: 0x07080b });
    var W = 9.5, H = LOOP * 2;
    // four walls, two loops tall so the scroll wraps without a seam
    [[0, -W, W * 2, 0.4], [0, W, W * 2, 0.4], [-W, 0, 0.4, W * 2], [W, 0, 0.4, W * 2]].forEach(function (w) {
      var m = new THREE.Mesh(new THREE.BoxGeometry(w[2], H, w[3]), wall); m.position.set(w[0], 0, w[1]); g.add(m);
    });
    // bands, floor openings and lamps that move
    for (var y = -LOOP; y < LOOP; y += 4) {
      [[0, -W + 0.25, W * 2, 0.15], [0, W - 0.25, W * 2, 0.15], [-W + 0.25, 0, 0.15, W * 2], [W - 0.25, 0, 0.15, W * 2]].forEach(function (w) {
        var b = new THREE.Mesh(new THREE.BoxGeometry(w[2], 0.25, w[3]), band); b.position.set(w[0], y, w[1]); mov.add(b);
      });
      if ((y + LOOP) % 12 === 0) {
        var door = new THREE.Mesh(new THREE.BoxGeometry(5, 3.2, 0.1), dark); door.position.set(0, y + 1.6, -W + 0.3); mov.add(door);
        var l1 = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.15, 0.1), lamp); l1.position.set(0, y + 3.5, -W + 0.3); mov.add(l1);
        var door2 = door.clone(); door2.position.set(-W + 0.3, y + 1.6, 2); door2.rotation.y = Math.PI / 2; mov.add(door2);
      }
    }
    // landing at the stop: lit platform edge on the north side
    var land = new THREE.Group(); g.add(land); V.land = land;
    var ledge = new THREE.Mesh(new THREE.BoxGeometry(12, 0.3, 3), new THREE.MeshLambertMaterial({ color: 0x6b6a66 })); ledge.position.set(0, -0.15, -8); land.add(ledge);
    var sign = new THREE.Mesh(new THREE.BoxGeometry(3, 0.6, 0.08), new THREE.MeshBasicMaterial({ color: 0xe8d9a8 })); sign.position.set(0, 3.2, -9.2); land.add(sign);
    for (var i = -1; i <= 1; i++) { var lp = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.12, 0.3), lamp); lp.position.set(i * 4, 3.6, -9); land.add(lp); }
    return g;
  }

  function start(ctx) {
    V.active = ctx.mapId === "lift";
    if (!V.active) { if (V.g) V.g.visible = false; return; }
    if (!V.g) V.g = build(ctx);
    if (V.g.parent !== ctx.scene) ctx.scene.add(V.g);
    V.g.visible = true; V.speed = 0; V.dist = 0;
  }
  function stop() { V.active = false; if (V.g) V.g.visible = false; }
  function update(dt, ctx) {
    if (!V.active) return;
    var moving = ctx.sim.state.match.phase === "combat", target = moving ? 2.2 : 0;
    V.speed += Math.max(-1.5 * dt, Math.min(1.5 * dt, target - V.speed));
    V.dist += V.speed * dt;
    V.mov.position.y = -(V.dist % LOOP);
    V.land.visible = !moving || V.speed > 0.05;
    V.land.position.y = moving ? -V.dist + (V.landAt || 0) : 0;
    if (!moving) V.landAt = V.dist;
  }
  Z.liftView = { start: start, stop: stop, update: update };
})(typeof globalThis !== "undefined" ? (globalThis._foZ = globalThis._foZ || {}) : {});
