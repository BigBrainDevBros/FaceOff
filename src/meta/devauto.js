/* FaceOff Classic Developer Auto Mode (Internal QA Combat & Movement AI).
 * Visible and active ONLY when developer access is active.
 */
(function (root) {
  'use strict';

  var strafeDir = 1;
  var strafeTick = 0;
  var mounted = false;

  function isActive() {
    return !!(root.BB && root.BB.dev && typeof root.BB.dev.isAutoActive === 'function' && root.BB.dev.isAutoActive('faceoff'));
  }

  function onUpdate(ctx) {
    if (!isActive() || !ctx || !ctx.input) return;
    if (ctx.net && ctx.net.online) return;
    if (ctx.game && !ctx.game.inMatch) return;
    strafeTick++;
    if (strafeTick % 45 === 0) strafeDir = -strafeDir;

    var inp = ctx.input;
    if (inp.left !== undefined) inp.left = strafeDir < 0;
    if (inp.right !== undefined) inp.right = strafeDir > 0;
    if (inp.forward !== undefined) inp.forward = (strafeTick % 120) < 70;
    if (inp.back !== undefined) inp.back = false;

    var players = (ctx.sim && ctx.sim.players) || ctx.players || [];
    var me = (ctx.sim && ctx.sim.local) || ctx.me;
    if (me && me.alive && players.length) {
      var best = null, bestDist = Infinity;
      for (var i = 0; i < players.length; i++) {
        var p = players[i];
        if (!p || !p.alive || p.team === me.team || p === me) continue;
        if (ctx.sim && typeof ctx.sim.canSee === 'function' && !ctx.sim.canSee(me, p)) continue;
        var dx = p.x - me.x, dy = (p.y || 0) - (me.y || 0), dz = p.z - me.z;
        var d = Math.hypot(dx, dy, dz);
        if (d < bestDist) { bestDist = d; best = { dx: dx, dy: dy, dz: dz, d: d }; }
      }
      if (best) {
        var yaw = Math.atan2(best.dx, best.dz);
        var pitch = Math.atan2(best.dy, Math.max(0.1, Math.hypot(best.dx, best.dz)));
        if (typeof inp.setView === 'function') inp.setView(yaw, pitch);
        else if (inp.yaw !== undefined) { inp.yaw = yaw; if (inp.pitch !== undefined) inp.pitch = pitch; }
        if (inp.fire !== undefined) inp.fire = (strafeTick % 12) < 6;
      }
    }
    if (me && me.ammo === 0 && inp.reload !== undefined) inp.reload = true;
  }

  function mount() {
    if (mounted) return;
    if (!(root.BB && root.BB.dev && typeof root.BB.dev.mountAutoButton === 'function')) return;
    mounted = true;
    root.BB.dev.mountAutoButton({
      game: 'faceoff',
      label: 'Auto',
      position: 'bottom-left',
      onToggle: function () {}
    });
  }

  root.FODevAuto = { step: onUpdate, isActive: isActive, mount: mount };
  if (root._foM && typeof root._foM.register === 'function') {
    root._foM.register({ install: mount, update: onUpdate });
  }
  mount();
  if (typeof root.addEventListener === 'function') {
    root.addEventListener('bb:dev-ready', mount);
    root.addEventListener('DOMContentLoaded', mount);
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
