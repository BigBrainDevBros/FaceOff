/* FaceOff Next Developer Auto Mode (Internal QA Combat & Movement AI).
 * Visible and active ONLY when authorized server-side via BBArcade Developer Portal.
 */
let strafeDir = 1;
let tick = 0;

export function isDevAutoActive() {
  return !!(
    typeof globalThis.BB !== 'undefined' &&
    globalThis.BB.dev &&
    typeof globalThis.BB.dev.isAutoActive === 'function' &&
    globalThis.BB.dev.isAutoActive('faceoff')
  );
}

let devBtnMounted = false;
export function mountDevAutoButton() {
  if (devBtnMounted) return;
  if (typeof globalThis.BB !== 'undefined' && globalThis.BB.dev && typeof globalThis.BB.dev.mountAutoButton === 'function') {
    devBtnMounted = true;
    globalThis.BB.dev.mountAutoButton({
      game: 'faceoff',
      label: 'Auto',
      position: 'bottom-left',
      onToggle: () => {},
    });
  } else if (typeof globalThis.addEventListener === 'function') {
    globalThis.addEventListener('bb:dev-ready', mountDevAutoButton, { once: true });
  }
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
