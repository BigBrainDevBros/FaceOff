/* FaceOff Classic Developer Auto Mode (Continuous Autonomous Bot-Match Loop & Native AUTO Button).
 * No floating developer overlay is mounted; strictly isolated from online multiplayer.
 */
(function (root) {
  'use strict';

  var strafeDir = 1;
  var strafeTick = 0;
  var loopTimer = null;
  var endTicks = 0;

  function isEnabled() {
    return !!(root.BB && root.BB.dev && typeof root.BB.dev.isAutoEnabled === 'function' && root.BB.dev.isAutoEnabled('faceoff'));
  }

  function isActive() {
    return !!(isEnabled() && typeof root.BB.dev.isAutoActive === 'function' && root.BB.dev.isAutoActive('faceoff'));
  }

  function toggle() {
    if (!isEnabled()) return false;
    var next = root.BB.dev.setAutoActive('faceoff', !isActive());
    syncLoop(next);
    return next;
  }

  function startLocalBotMatch() {
    var M = root._foM;
    try {
      if (M && M.ctx && M.ctx.modules && M.ctx.modules.menu && typeof M.ctx.modules.menu.start === 'function') {
        M.ctx.modules.menu.start({ gameMode: '1v1', difficulty: 'normal', ranked: false });
        return true;
      }
      if (M && M.ctx && M.ctx.game && typeof M.ctx.game.startMatch === 'function') {
        M.ctx.game.startMatch({ gameMode: '1v1', difficulty: 'normal', ranked: false });
        return true;
      }
    } catch (e) { /* keep loop safe */ }
    var lobBtn = document.querySelector('.nvb[data-act="lobby"]');
    if (lobBtn) { lobBtn.click(); return true; }
    return false;
  }

  function loopStep() {
    if (!isActive()) return;
    var M = root._foM;
    var ctx = M && M.ctx;
    if (ctx && ctx.net && ctx.net.online) return;
    if (!ctx || !ctx.game || !ctx.game.inMatch) {
      endTicks++;
      if (endTicks >= 3) {
        endTicks = 0;
        startLocalBotMatch();
      }
      return;
    }
    endTicks = 0;
  }

  function syncLoop(on) {
    if (on && !loopTimer) loopTimer = setInterval(loopStep, 500);
    else if (!on && loopTimer) { clearInterval(loopTimer); loopTimer = null; endTicks = 0; }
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

  var wired = false;
  function init() {
    if (wired) return;
    if (!(root.BB && root.BB.dev && typeof root.BB.dev.onChange === 'function')) return;
    wired = true;
    syncLoop(isActive());
    root.BB.dev.onChange(function () { syncLoop(isActive()); });
  }

  root.FODevAuto = { step: onUpdate, isActive: isActive, isEnabled: isEnabled, toggle: toggle, init: init };
  if (root._foM && typeof root._foM.register === 'function') {
    root._foM.register({ install: init, update: onUpdate });
  }
  init();
  if (typeof root.addEventListener === 'function') {
    root.addEventListener('bb:dev-ready', init);
    root.addEventListener('DOMContentLoaded', init);
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('click', function (e) {
      var b = e.target && e.target.closest && e.target.closest('[data-a="devauto"]');
      if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      var on = toggle();
      b.classList.toggle('pri', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }, true);
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
