/* FaceOff Next Developer Auto Mode (Continuous Autonomous Bot-Match Loop & Native AUTO Button).
 * No floating developer overlay is mounted; strictly isolated from online multiplayer.
 */
let strafeDir = 1;
let tick = 0;
let lastBuyRound = -1;
let overTicks = 0;
let lastLoopMs = 0;

export function isDevAutoEnabled() {
  return !!(
    typeof globalThis.BB !== 'undefined' &&
    globalThis.BB.dev &&
    typeof globalThis.BB.dev.isAutoEnabled === 'function' &&
    globalThis.BB.dev.isAutoEnabled('faceoff')
  );
}

export function isDevAutoActive() {
  return !!(
    isDevAutoEnabled() &&
    typeof globalThis.BB.dev.isAutoActive === 'function' &&
    globalThis.BB.dev.isAutoActive('faceoff')
  );
}

export function toggleDevAuto() {
  if (!isDevAutoEnabled()) return false;
  const next = globalThis.BB.dev.setAutoActive('faceoff', !isDevAutoActive());
  if (!next) { lastBuyRound = -1; overTicks = 0; }
  return next;
}

export function stepDevAuto(input, me, players, dt, isOnline = false) {
  if (!isDevAutoActive() || isOnline || !input || !me || !me.alive) return;
  tick++;
  if (tick % 48 === 0) strafeDir = -strafeDir;

  if (typeof input.setAction === 'function') {
    input.setAction('left', strafeDir < 0);
    input.setAction('right', strafeDir > 0);
    input.setAction('forward', (tick % 120) < 65);
    input.setAction('back', false);
  }

  let best = null;
  let bestDist = Infinity;
  for (const p of players || []) {
    if (!p || !p.alive || p.team === me.team || p.id === me.id) continue;
    const dx = p.x - me.x;
    const dy = (p.y || 0) - (me.y || 0);
    const dz = p.z - me.z;
    const d = Math.hypot(dx, dy, dz);
    if (d < bestDist) {
      bestDist = d;
      best = { dx, dy, dz, d };
    }
  }

  if (best && typeof input.addLook === 'function') {
    const targetYaw = Math.atan2(best.dx, best.dz);
    const curYaw = typeof me.yaw === 'number' ? me.yaw : targetYaw;
    let diff = targetYaw - curYaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    const turn = Math.max(-0.18, Math.min(0.18, diff * Math.min(1, (dt || 0.016) * 10)));
    input.addLook(turn, 0);
    if (typeof input.setAction === 'function') {
      input.setAction('fire', Math.abs(diff) < 0.35 && (tick % 10) < 5);
    }
  }

  if (me.ammo === 0 && typeof input.setAction === 'function') {
    input.setAction('reload', true);
  }
}

export function stepDevAutoLoop(app, nowMs) {
  if (!isDevAutoActive()) return;
  const t = typeof nowMs === 'number' ? nowMs : Date.now();
  if (t - lastLoopMs < 400) return;
  lastLoopMs = t;

  const S = app && app.session;
  if (!S) {
    lastBuyRound = -1;
    overTicks = 0;
    const level = app && app.settings ? (app.settings.get('botLevel') ?? 1) : 1;
    if (app && typeof app.start === 'function') {
      app.start({ mode: 'bots', level });
    }
    return;
  }
  // Never automate online multiplayer
  if (S.remote || S.isOnline || S.kind !== 'local') return;

  const rs = app.sim && app.sim.rules && app.sim.rules.state;
  if (!rs) return;

  if (rs.phase === 'freeze' && rs.round !== lastBuyRound) {
    lastBuyRound = rs.round;
    overTicks = 0;
    if (typeof app.buy === 'function') {
      try {
        app.buy('ak47');
        app.buy('m4a1');
        app.buy('kevlar');
        app.buy('helmet');
      } catch {}
    }
    return;
  }

  if (rs.phase === 'over') {
    overTicks++;
    if (overTicks >= 4) {
      overTicks = 0;
      lastBuyRound = -1;
      const level = app && app.settings ? (app.settings.get('botLevel') ?? 1) : 1;
      if (typeof app.start === 'function') {
        app.start({ mode: 'bots', level });
      }
    }
    return;
  }
  overTicks = 0;
}
