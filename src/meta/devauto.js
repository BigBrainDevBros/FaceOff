/* FaceOff Developer Auto Mode (Fully Autonomous Bot-Match Loop & Native AUTO Button).
 * - Uses FaceOff's real ctx.input / ctx.sim pipeline (M.ownEvents for anti-cheat-safe key events).
 * - Auto-starts local 1v1 bot matches, auto-buys optimal loadout in buy phase, hunts/strafes/bursts/reloads,
 *   and loops through post-match screens continuously until AUTO is disabled.
 * - Strictly isolated from online multiplayer (ctx.net && ctx.net.online) and ranked matches.
 */
(function (root) {
  'use strict';

  var M = root._foM;
  var OWN = (M && (M.ownEvents = M.ownEvents || new WeakSet())) || new WeakSet();
  var strafeDir = 1;
  var strafeTick = 0;
  var loopTimer = null;
  var endTicks = 0;
  var lastBuyRound = -1;
  var held = {};

  function isEnabled() {
    return !!(root.BB && root.BB.dev && typeof root.BB.dev.isAutoEnabled === 'function' && root.BB.dev.isAutoEnabled('faceoff'));
  }

  function isActive() {
    return !!(isEnabled() && typeof root.BB.dev.isAutoActive === 'function' && root.BB.dev.isAutoActive('faceoff'));
  }

  function binds(ctx) {
    try { return (ctx && ctx.input && typeof ctx.input.bindings === 'function') ? ctx.input.bindings() : {}; }
    catch (e) { return {}; }
  }

  function dispatchKey(code, down) {
    if (!code || typeof KeyboardEvent === 'undefined' || typeof document === 'undefined') return;
    try {
      var e = new KeyboardEvent(down ? 'keydown' : 'keyup', { code: code, key: '', bubbles: true, cancelable: true });
      OWN.add(e);
      document.dispatchEvent(e);
    } catch (err) {}
  }

  function setHold(ctx, action, down) {
    var want = !!down;
    if (!!held[action] === want) return;
    held[action] = want;
    var inp = ctx && ctx.input;
    var b = binds(ctx);
    var code = b[action];
    if (code && /^Mouse/.test(code) && inp && inp.keys) {
      if (want) {
        inp.keys.add(code);
        if (action === 'fire' && inp.state) {
          inp.state.firePress = Math.min(2, (inp.state.firePress || 0) + 1);
          inp.state.lastFireDownAt = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        }
      } else {
        inp.keys.delete(code);
      }
    } else if (code) {
      dispatchKey(code, want);
    }
    if (inp && inp[action] !== undefined) inp[action] = want;
  }

  function releaseAll(ctx) {
    var keys = Object.keys(held);
    for (var i = 0; i < keys.length; i++) {
      if (held[keys[i]]) setHold(ctx, keys[i], false);
    }
    held = {};
  }

  function syncButtons() {
    if (typeof document === 'undefined') return;
    var on = isActive();
    var dockBtns = document.querySelectorAll('[data-a="devauto"]');
    for (var i = 0; i < dockBtns.length; i++) {
      dockBtns[i].classList.toggle('pri', on);
      dockBtns[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    var padBtns = document.querySelectorAll('[data-k="devauto"]');
    for (var j = 0; j < padBtns.length; j++) {
      padBtns[j].classList.toggle('on', on);
      padBtns[j].setAttribute('aria-pressed', on ? 'true' : 'false');
    }
  }

  function toggle() {
    if (!isEnabled()) return false;
    var next = root.BB.dev.setAutoActive('faceoff', !isActive());
    if (!next && M && M.ctx) releaseAll(M.ctx);
    if (!next) lastBuyRound = -1;
    syncLoop(next);
    syncButtons();
    return next;
  }

  function startLocalBotMatch() {
    var ctx = M && M.ctx;
    try {
      if (ctx && ctx.modules && ctx.modules.menu && typeof ctx.modules.menu.start === 'function') {
        ctx.modules.menu.start({ gameMode: '1v1', difficulty: 'normal', ranked: false });
        return true;
      }
      if (ctx && ctx.game && typeof ctx.game.startMatch === 'function') {
        ctx.game.startMatch({ gameMode: '1v1', difficulty: 'normal', ranked: false });
        return true;
      }
    } catch (e) { /* keep loop safe */ }
    var lobBtn = typeof document !== 'undefined' && document.querySelector('.nvb[data-act="lobby"]');
    if (lobBtn) { lobBtn.click(); return true; }
    return false;
  }

  function loopStep() {
    if (!isActive()) return;
    var ctx = M && M.ctx;
    if (ctx && ctx.net && ctx.net.online) return;
    if (typeof document !== 'undefined') {
      var dismiss = document.querySelector('.fm-veil [data-a="no"], .fm-veil [data-close="1"]');
      if (dismiss) { dismiss.click(); return; }
    }
    if (!ctx || !ctx.game || !ctx.game.inMatch) {
      releaseAll(ctx);
      lastBuyRound = -1;
      endTicks++;
      if (endTicks >= 3) {
        endTicks = 0;
        if (typeof document !== 'undefined') {
          var again = document.querySelector('[data-act="again"], [data-a="again"]');
          if (again) { again.click(); return; }
        }
        startLocalBotMatch();
      }
      return;
    }
    endTicks = 0;
  }

  function syncLoop(on) {
    if (on && !loopTimer) loopTimer = setInterval(loopStep, 450);
    else if (!on && loopTimer) { clearInterval(loopTimer); loopTimer = null; endTicks = 0; }
  }

  function posOf(p) {
    if (!p) return null;
    if (Array.isArray(p.pos)) return { x: p.pos[0], y: p.pos[1], z: p.pos[2] };
    if (typeof p.x === 'number') return { x: p.x, y: p.y || 0, z: p.z || 0 };
    return null;
  }

  function autoBuy(ctx, me) {
    var sim = ctx && ctx.sim;
    var inp = ctx && ctx.input;
    if (!sim || !inp || typeof inp.queueBuy !== 'function') return;
    if (typeof sim.canShop === 'function' && !sim.canShop(me)) return;
    var round = (sim.state && typeof sim.state.round === 'number') ? sim.state.round : 0;
    if (round === lastBuyRound) return;
    lastBuyRound = round;
    var can = function (id) {
      if (typeof sim.canBuy !== 'function') return true;
      try { var r = sim.canBuy(me, id); return r === true || (r && r.ok); } catch (e) { return false; }
    };
    var order = ['armor_heavy', 'armor_light', 'ak47', 'm4a4', 'mac10', 'deagle', 'flash'];
    for (var i = 0; i < order.length; i++) {
      if (can(order[i])) inp.queueBuy(order[i]);
    }
    if (typeof inp.queueSelect === 'function') inp.queueSelect('primary');
  }

  var lastPos = null;
  var stuckJumpTicks = 0;

  function onUpdate(ctx) {
    if (!ctx || !ctx.input) return;
    if (!isActive() || (ctx.net && ctx.net.online) || (ctx.game && (ctx.game.ranked || !ctx.game.inMatch))) {
      releaseAll(ctx);
      lastPos = null;
      stuckJumpTicks = 0;
      return;
    }

    var players = (ctx.sim && ctx.sim.state && ctx.sim.state.players) || (ctx.sim && ctx.sim.players) || ctx.players || [];
    var me = null;
    if (ctx.localId !== undefined && Array.isArray(players)) {
      for (var m = 0; m < players.length; m++) {
        if (players[m] && players[m].id === ctx.localId) { me = players[m]; break; }
      }
    }
    if (!me) me = (ctx.sim && ctx.sim.local) || ctx.me;
    if (!me || !me.alive) {
      releaseAll(ctx);
      lastPos = null;
      stuckJumpTicks = 0;
      return;
    }

    autoBuy(ctx, me);

    strafeTick++;
    if (strafeTick % 40 === 0) strafeDir = -strafeDir;

    var myPos = posOf(me);
    if (myPos && strafeTick % 24 === 0) {
      if (lastPos && Math.hypot(myPos.x - lastPos.x, myPos.z - lastPos.z) < 0.35) {
        strafeDir = -strafeDir;
        stuckJumpTicks = 6;
      }
      lastPos = myPos;
    }

    var bestVis = null, bestVisDist = Infinity;
    var bestAny = null, bestAnyDist = Infinity;
    if (myPos && Array.isArray(players)) {
      for (var i = 0; i < players.length; i++) {
        var p = players[i];
        if (!p || !p.alive || p.team === me.team || p === me || p.id === me.id) continue;
        var pp = posOf(p);
        if (!pp) continue;
        var dx = pp.x - myPos.x, dy = pp.y - myPos.y, dz = pp.z - myPos.z;
        var d = Math.hypot(dx, dy, dz);
        var info = { dx: dx, dy: dy, dz: dz, d: d };
        var vis = !(ctx.sim && typeof ctx.sim.canSee === 'function') || !!ctx.sim.canSee(me, p);
        if (vis && d < bestVisDist) { bestVisDist = d; bestVis = info; }
        if (d < bestAnyDist) { bestAnyDist = d; bestAny = info; }
      }
    }

    var tgt = bestVis || bestAny;
    var inp = ctx.input;
    if (tgt) {
      var yaw = Math.atan2(tgt.dx, tgt.dz);
      var pitch = Math.max(-1.2, Math.min(1.2, Math.atan2(tgt.dy, Math.max(0.1, Math.hypot(tgt.dx, tgt.dz)))));
      if (typeof inp.setView === 'function') inp.setView(yaw, pitch);
      if (inp.state) { inp.state.yaw = yaw; inp.state.pitch = pitch; }
      else if (inp.yaw !== undefined) { inp.yaw = yaw; if (inp.pitch !== undefined) inp.pitch = pitch; }
    }

    if (bestVis) {
      setHold(ctx, 'left', strafeDir < 0);
      setHold(ctx, 'right', strafeDir > 0);
      setHold(ctx, 'forward', bestVis.d > 12);
      setHold(ctx, 'back', bestVis.d < 4.5);
      setHold(ctx, 'alt', bestVis.d > 14);
      var fireOn = bestVis.d <= 9 ? true : (bestVis.d > 16 ? (strafeTick % 8) < 4 : (strafeTick % 10) < 6);
      setHold(ctx, 'fire', fireOn);
    } else {
      setHold(ctx, 'fire', false);
      setHold(ctx, 'alt', false);
      setHold(ctx, 'forward', true);
      setHold(ctx, 'back', false);
      setHold(ctx, 'left', (strafeTick % 90) < 18 && strafeDir < 0);
      setHold(ctx, 'right', (strafeTick % 90) < 18 && strafeDir > 0);
    }

    if (stuckJumpTicks > 0) {
      stuckJumpTicks--;
      setHold(ctx, 'jump', stuckJumpTicks > 2);
    } else {
      setHold(ctx, 'jump', false);
    }

    var ammo = typeof me.ammo === 'number' ? me.ammo : (typeof me.mag === 'number' ? me.mag : 1);
    setHold(ctx, 'reload', ammo === 0 || (!bestVis && ammo > 0 && ammo <= 6));
  }

  var wired = false;
  function init() {
    if (wired) return;
    if (!(root.BB && root.BB.dev && typeof root.BB.dev.onChange === 'function')) return;
    wired = true;
    syncLoop(isActive());
    syncButtons();
    root.BB.dev.onChange(function () {
      syncLoop(isActive());
      syncButtons();
      if (!isActive() && M && M.ctx) releaseAll(M.ctx);
    });
  }

  root.FODevAuto = { step: onUpdate, isActive: isActive, isEnabled: isEnabled, toggle: toggle, init: init, releaseAll: releaseAll };
  if (M && typeof M.register === 'function') {
    M.register({ install: init, update: onUpdate });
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
      toggle();
    }, true);
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
