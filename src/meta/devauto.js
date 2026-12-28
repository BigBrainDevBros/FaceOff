/* FaceOff Classic Developer Auto Mode (Internal QA Combat & Movement AI).
 * Visible and active ONLY when authorized server-side via BBArcade Developer Portal.
 */
(function () {
  'use strict';

  var strafeDir = 1;
  var strafeTick = 0;

  function isActive() {
    return !!(window.BB && window.BB.dev && typeof window.BB.dev.isAutoActive === 'function' && window.BB.dev.isAutoActive('faceoff'));
  }

  function step(ctx) {
    if (!isActive() || !ctx || !ctx.input) return;
    strafeTick++;
    if (strafeTick % 45 === 0) strafeDir = -strafeDir;

    var inp = ctx.input;
    if (inp.left !== undefined) inp.left = strafeDir < 0;
    if (inp.right !== undefined) inp.right = strafeDir > 0;
    if (inp.forward !== undefined) inp.forward = (strafeTick % 120) < 70;
    if (inp.back !== undefined) inp.back = false;

    if (typeof ctx.autoAim === 'function') {
      ctx.autoAim();
    } else if (ctx.players && ctx.me && ctx.me.alive) {
      var best = null, bestDist = Infinity;
      for (var i = 0; i < ctx.players.length; i++) {
        var p = ctx.players[i];
        if (!p || !p.alive || p.team === ctx.me.team || p === ctx.me) continue;
        var dx = p.x - ctx.me.x, dy = (p.y || 0) - (ctx.me.y || 0), dz = p.z - ctx.me.z;
        var d = Math.hypot(dx, dy, dz);
        if (d < bestDist) { bestDist = d; best = { dx: dx, dy: dy, dz: dz, d: d }; }
      }
      if (best && inp.yaw !== undefined) {
        inp.yaw = Math.atan2(best.dx, best.dz);
        if (inp.pitch !== undefined) inp.pitch = Math.atan2(best.dy, Math.max(0.1, Math.hypot(best.dx, best.dz)));
        if (inp.fire !== undefined) inp.fire = (strafeTick % 12) < 6;
      }
    }
    if (ctx.me && ctx.me.ammo === 0 && inp.reload !== undefined) {
      inp.reload = true;
    }
  }

  function mount() {
    if (!(window.BB && window.BB.dev && typeof window.BB.dev.mountAutoButton === 'function')) return;
    window.BB.dev.mountAutoButton({
      game: 'faceoff',
      label: 'Auto',
      position: 'bottom-left',
      onToggle: function () {}
    });
  }

  window.FODevAuto = { step: step, isActive: isActive };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
})();
