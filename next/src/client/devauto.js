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

/** players: the others as this screen knows them (session.remotes().values()). Only for matches against bots; the caller sees to that. */
export function stepDevAuto(input, me, players, dt) {
  if (!isDevAutoActive() || !input || !me || !me.alive) return;
  tick++;
  if (tick % 48 === 0) strafeDir = -strafeDir;
  input.setAction('left', strafeDir < 0);
  input.setAction('right', strafeDir > 0);
  input.setAction('forward', (tick % 120) < 65);

  let best = null, bestDist = Infinity;
  for (const p of players || []) {
    if (!p.alive || p.hidden || p.team === me.team || p.id === me.id) continue;
    const dx = p.pos[0] - me.pos[0], dz = p.pos[2] - me.pos[2], dist = Math.hypot(dx, p.pos[1] - me.pos[1], dz);
    if (dist < bestDist) { bestDist = dist; best = { dx, dz }; }
  }
  let off = Infinity;
  if (best) {
    off = Math.atan2(-best.dx, -best.dz) - input.yaw; off = Math.atan2(Math.sin(off), Math.cos(off));
    input.yaw += off * Math.min(1, dt * 10);
  }
  input.setAction('fire', Math.abs(off) < 0.1 && (tick % 10) < 5);

  const gun = me.weapons && me.weapons[me.slot];
  input.setAction('reload', !!gun && gun.mag === 0);
}
