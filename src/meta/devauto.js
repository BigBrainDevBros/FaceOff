/* FaceOff Autonomous AUTO Mode (Real-Save Direct Operation, Reliable Input & Multi-Mode Loop).
 * - Uses FaceOff's real ctx.input / ctx.sim pipeline (updates inp.keys directly AND dispatches M.ownEvents
 *   so movement, aiming, firing, reloading, and jumping work reliably on desktop and mobile even without pointer lock).
 * - Auto-starts local bot matches across all supported modes (classic 1v1, 3v3, 5v5, 100v100, escalation, zombie, practice),
 *   auto-buys optimal loadout in buy phases, hunts/strafes/bursts/reloads with stuck-recovery, and loops post-match screens.
 * - Strictly isolated from online multiplayer (ctx.net && ctx.net.online) and ranked matches.
 */
(function (root) {
  'use strict';

  var M = root._foM;
  var OWN = (M && (M.ownEvents = M.ownEvents || new WeakSet())) || new WeakSet();
  var DEFAULT_BINDS = {
    forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD',
    jump: 'Space', crouch: 'ControlLeft', walk: 'ShiftLeft',
    reload: 'KeyR', fire: 'Mouse0', alt: 'Mouse2', use: 'KeyE', buy: 'KeyB'
  };
  var strafeDir = 1;
  var strafeTick = 0;
  var loopTimer = null;
  var endTicks = 0;
  var lastBuyRound = -1;
  var held = {};
  var lastPos = null;
  var stuckCount = 0;
  var stuckJumpTicks = 0;
  var reverseTicks = 0;
  var detourTicks = 0;
  var detourSign = 1;

  function logDiag(level, msg) {
    try {
      if (root.BB && root.BB.dev && typeof root.BB.dev.recordDiag === 'function') {
        root.BB.dev.recordDiag('faceoff', level, msg, null);
      }
    } catch (_) {}
  }

  function isEnabled() {
    return !!(root.BB && root.BB.dev && typeof root.BB.dev.isAutoEnabled === 'function' && root.BB.dev.isAutoEnabled('faceoff'));
  }

  function isActive() {
    return !!(isEnabled() && typeof root.BB.dev.isAutoActive === 'function' && root.BB.dev.isAutoActive('faceoff'));
  }

  function isOnlineOrRanked(ctx) {
    if (!ctx) return false;
    if (ctx.net && ctx.net.online) return true;
    if (ctx.game && ctx.game.ranked) return true;
    if (ctx.sim && ctx.sim.state && ctx.sim.state.match && ctx.sim.state.match.ranked) return true;
    return false;
  }

  function binds(ctx) {
    try {
      var b = (ctx && ctx.input && typeof ctx.input.bindings === 'function') ? ctx.input.bindings() : null;
      return b && typeof b === 'object' ? Object.assign({}, DEFAULT_BINDS, b) : DEFAULT_BINDS;
    } catch (e) {
      return DEFAULT_BINDS;
    }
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
    var inp = ctx && ctx.input;
    var b = binds(ctx);
    var code = b[action];
    var changed = !!held[action] !== want;
    held[action] = want;

    // Always synchronize inp.keys directly so movement/combat never stalls even if focus or pointer-lock is absent
    if (code && inp && inp.keys && typeof inp.keys.add === 'function' && typeof inp.keys.delete === 'function') {
      if (want) {
        inp.keys.add(code);
        if (action === 'fire' && changed && inp.state) {
          inp.state.firePress = Math.min(2, (inp.state.firePress || 0) + 1);
          inp.state.lastFireDownAt = (typeof performance !== 'undefined' ? performance.now() : Date.now());
        }
      } else {
        inp.keys.delete(code);
      }
    }
    if (changed && code && !/^Mouse/.test(code)) {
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
    var allowed = isEnabled();
    var dockBtns = document.querySelectorAll('[data-a="devauto"]');
    for (var i = 0; i < dockBtns.length; i++) {
      dockBtns[i].hidden = !allowed;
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
    if (!next) { lastBuyRound = -1; stuckCount = 0; reverseTicks = 0; detourTicks = 0; }
    syncLoop(next);
    syncButtons();
    return next;
  }

  function currentMode() {
    var ctx = M && M.ctx;
    var gm = (ctx && ctx.sim && ctx.sim.state && ctx.sim.state.match && ctx.sim.state.match.gameMode)
      || (ctx && ctx.gameMode)
      || (ctx && ctx.settings && typeof ctx.settings.get === 'function' && ctx.settings.get('gameMode'))
      || 'classic';
    if (gm === '1v1') return 'classic';
    return gm;
  }

  function isBuyMode(gm) {
    return gm === 'classic' || gm === '3v3' || gm === '5v5' || gm === '100v100';
  }

  function startLocalBotMatch() {
    var ctx = M && M.ctx;
    var gm = currentMode();
    var mapId = (ctx && ctx.settings && typeof ctx.settings.get === 'function' && ctx.settings.get('mapId')) || undefined;
    var diff = (ctx && ctx.settings && typeof ctx.settings.get === 'function' && ctx.settings.get('difficulty')) || 'normal';
    var opts = { gameMode: gm, difficulty: diff, ranked: false };
    if (mapId) opts.mapId = mapId;
    try {
      if (ctx && ctx.modules && ctx.modules.menu && typeof ctx.modules.menu.start === 'function') {
        ctx.modules.menu.start(opts);
        return true;
      }
      if (ctx && ctx.game && typeof ctx.game.startMatch === 'function') {
        ctx.game.startMatch(opts);
        return true;
      }
    } catch (e) {
      logDiag('warn', 'AUTO startLocalBotMatch failed: ' + (e && e.message ? e.message : String(e)));
    }
    var lobBtn = typeof document !== 'undefined' && document.querySelector('.nvb[data-act="lobby"]');
    if (lobBtn) { lobBtn.click(); return true; }
    return false;
  }

  function loopStep() {
    try {
      if (!isActive()) return;
      var ctx = M && M.ctx;
      if (isOnlineOrRanked(ctx)) {
        releaseAll(ctx);
        return;
      }
      if (typeof document !== 'undefined') {
        var dismiss = document.querySelector('.fm-veil [data-a="no"], .fm-veil [data-close="1"]');
        if (dismiss) { dismiss.click(); return; }
      }
      // Auto-unpause local matches so AUTO never gets stuck on pause overlay
      if (ctx && ctx.game && ctx.game.inMatch && ctx.hud && ctx.hud.paused) {
        if (ctx.modules && ctx.modules.menu && typeof ctx.modules.menu.showPause === 'function') {
          try { ctx.modules.menu.showPause(false); return; } catch (_) {}
        }
      }
      var phase = ctx && ctx.sim && ctx.sim.state && ctx.sim.state.match && ctx.sim.state.match.phase;
      if (!ctx || !ctx.game || !ctx.game.inMatch || phase === 'matchEnd') {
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
    } catch (err) {
      logDiag('error', 'AUTO loopStep error: ' + (err && err.message ? err.message : String(err)));
    }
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
    if (!isBuyMode(currentMode())) return;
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

  function readMagAmmo(me) {
    if (!me) return { mag: 1, reserve: 1 };
    if (typeof me.ammo === 'number') return { mag: me.ammo, reserve: 1 };
    if (me.ammo && typeof me.ammo === 'object' && me.inv && me.slot) {
      var w = me.inv[me.slot];
      if (w && me.ammo[w]) {
        return {
          mag: typeof me.ammo[w].mag === 'number' ? me.ammo[w].mag : 1,
          reserve: typeof me.ammo[w].reserve === 'number' ? me.ammo[w].reserve : 1
        };
      }
    }
    if (typeof me.mag === 'number') return { mag: me.mag, reserve: 1 };
    return { mag: 1, reserve: 1 };
  }

  function onUpdate(ctx) {
    try {
      if (!ctx || !ctx.input) return;
      if (!isActive() || isOnlineOrRanked(ctx) || (ctx.game && !ctx.game.inMatch) || (ctx.hud && ctx.hud.paused)) {
        releaseAll(ctx);
        lastPos = null;
        stuckCount = 0;
        stuckJumpTicks = 0;
        reverseTicks = 0;
        return;
      }

      var inp = ctx.input;
      // Ensure local-match input pipeline accepts movement & look even without desktop pointer lock
      if (inp.state && !inp.state.locked) inp.state.locked = true;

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
        stuckCount = 0;
        stuckJumpTicks = 0;
        reverseTicks = 0;
        return;
      }

      autoBuy(ctx, me);

      // During buy/freeze phase, skip movement & firing until round goes live
      var phase = ctx.sim && ctx.sim.state && ctx.sim.state.match && ctx.sim.state.match.phase;
      if (phase === 'buy' || phase === 'freeze') {
        releaseAll(ctx);
        return;
      }

      strafeTick++;
      if (strafeTick % 40 === 0) strafeDir = -strafeDir;

      var myPos = posOf(me);
      if (myPos && strafeTick % 16 === 0) {
        if (lastPos && Math.hypot(myPos.x - lastPos.x, myPos.z - lastPos.z) < 0.35) {
          stuckCount++;
          strafeDir = -strafeDir;
          detourSign = -detourSign;
          stuckJumpTicks = 7;
          detourTicks = 30;
          if (stuckCount >= 3) {
            reverseTicks = 18;
            stuckCount = 0;
          }
        } else {
          stuckCount = 0;
        }
        lastPos = myPos;
      }

      var bestVis = null, bestVisDist = Infinity;
      var bestAny = null, bestAnyDist = Infinity;
      var targets = Array.isArray(players) ? players.slice() : [];
      var zmList = ctx.sim && ctx.sim.state && ctx.sim.state.zm && ctx.sim.state.zm.zombies;
      var isZombieMode = Array.isArray(zmList) && zmList.length > 0;
      if (isZombieMode) {
        for (var z = 0; z < zmList.length; z++) {
          if (zmList[z] && zmList[z].alive !== false && (zmList[z].hp == null || zmList[z].hp > 0)) targets.push(zmList[z]);
        }
      }
      if (myPos && targets.length) {
        for (var i = 0; i < targets.length; i++) {
          var p = targets[i];
          if (!p || p.alive === false || p === me || p.id === me.id) continue;
          if (p.team !== undefined && me.team !== undefined && p.team === me.team) continue;
          var pp = posOf(p);
          if (!pp) continue;
          var dx = pp.x - myPos.x, dy = (pp.y - myPos.y) + 0.14, dz = pp.z - myPos.z;
          var d = Math.hypot(dx, dy, dz);
          var info = { dx: dx, dy: dy, dz: dz, d: d };
          var vis = !(ctx.sim && typeof ctx.sim.canSee === 'function') || !!ctx.sim.canSee(me, p);
          if (vis && d < bestVisDist) { bestVisDist = d; bestVis = info; }
          if (d < bestAnyDist) { bestAnyDist = d; bestAny = info; }
        }
      }

      var tgt = bestVis || bestAny;
      if (tgt) {
        var yaw = Math.atan2(tgt.dx, tgt.dz);
        if (!bestVis && detourTicks > 0) {
          detourTicks--;
          yaw += detourSign * 1.15;
        }
        var pitch = Math.max(-1.2, Math.min(1.2, Math.atan2(tgt.dy, Math.max(0.1, Math.hypot(tgt.dx, tgt.dz)))));
        if (typeof inp.setView === 'function') inp.setView(yaw, pitch);
        if (inp.state) { inp.state.yaw = yaw; inp.state.pitch = pitch; }
        else if (inp.yaw !== undefined) { inp.yaw = yaw; if (inp.pitch !== undefined) inp.pitch = pitch; }
      }

      if (reverseTicks > 0) {
        reverseTicks--;
        setHold(ctx, 'forward', false);
        setHold(ctx, 'back', true);
        setHold(ctx, 'left', strafeDir < 0);
        setHold(ctx, 'right', strafeDir > 0);
        setHold(ctx, 'fire', !!bestVis);
      } else if (bestVis) {
        var kiteDist = isZombieMode ? 8.0 : 4.5;
        setHold(ctx, 'left', strafeDir < 0);
        setHold(ctx, 'right', strafeDir > 0);
        setHold(ctx, 'forward', bestVis.d > (isZombieMode ? 15 : 12));
        setHold(ctx, 'back', bestVis.d < kiteDist);
        setHold(ctx, 'alt', !isZombieMode && bestVis.d > 14);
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

      var ammoInfo = readMagAmmo(me);
      if (ammoInfo.mag === 0 && ammoInfo.reserve === 0 && me.inv && me.slot === 'primary' && me.inv.secondary && typeof inp.queueSelect === 'function') {
        inp.queueSelect('secondary');
      }
      setHold(ctx, 'reload', (ammoInfo.mag === 0 && ammoInfo.reserve > 0) || (!bestVis && ammoInfo.mag > 0 && ammoInfo.mag <= 6 && ammoInfo.reserve > 0));
    } catch (err) {
      logDiag('error', 'AUTO onUpdate error: ' + (err && err.message ? err.message : String(err)));
      try { releaseAll(ctx); } catch (_) {}
    }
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
