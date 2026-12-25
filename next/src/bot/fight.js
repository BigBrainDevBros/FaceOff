// An enemy is in sight and the reaction time is over: aim, stop, shoot, side-step.
import { BTN, clamp, TICK } from '../shared.js';
import { dist3d } from './nav.js';
import { wrap, yawTo, pitchTo } from './aim.js';
import { SHOTGUN, SHOT_RANGE, SNIPER, preferred } from './hands.js';

export function createFight(B, { clearSight, headPoint, chestPoint }, { dropGoal, roomTo }) {
  const { lv, L, rng, aim, rand, chance } = B;
  /** Writes into A what the hands and feet should do this tick. f: { p, q, eye, now, w, S, speed, maxSpeed } */
  return function fight(A, { p, q, eye, now, w, S, speed, maxSpeed }) {
    const { see, mem, st } = B;
    st.mode = 'fight'; st.roam = null; st.hold = null; dropGoal(); st.lookOff = 0;
    const d = dist3d(eye, q.pos), knife = p.slot === 3, sniper = !!(w && SNIPER.test(w.id)), auto = !!(S && S.auto), tooFar = !!(w && SHOTGUN.test(w.id)) && d > SHOT_RANGE;
    if (now >= st.headAt) { st.head = chance(L.headP); st.headAt = now + rand(0.8, 1.6); }
    A.omega = L.omega; const mate = B.team && !knife && B.team.mateInLine(p, eye, q.pos);
    const chest = chestPoint(q), head = headPoint(q);
    let point = st.head && !knife ? head : chest;
    if (see.partHead) point = head; else if (point === head && !clearSight(eye, head)) point = chest;
    const onHead = point === head;
    const lead = (2 * L.zeta / L.omega) * L.lead;
    point = [point[0] + q.vel[0] * lead, point[1] + q.vel[1] * lead * 0.5, point[2] + q.vel[2] * lead];
    const sigma = L.errMin + (L.err - L.errMin) * Math.exp(-Math.max(0, now - mem.acqAt) / L.tau) + Math.hypot(q.vel[0], q.vel[2]) * 0.05 * (1.4 - L.preaim) + speed * 0.03;
    aim.noise(now, sigma * (onHead ? 0.6 : 0.85), TICK);
    A.goalYaw = yawTo(eye, point) + Math.atan(aim.ox / d); A.goalPitch = pitchTo(eye, point) + Math.atan(aim.oy / d);
    const err = Math.hypot(wrap(A.goalYaw - aim.yaw) * Math.cos(aim.pitch), A.goalPitch - aim.pitch), tol = Math.max(0.012, Math.atan(((onHead ? 7 : 13) * L.tol) / d));

    const tx = (q.pos[0] - p.pos[0]) / d, tz = (q.pos[2] - p.pos[2]) / d; // towards the enemy
    const strafeLeft = [-tz * st.strafeDir, tx * st.strafeDir];
    const wantsStop = !knife && !(lv === 0 && d < 250);
    if (knife || tooFar) { A.wish = [tx, tz]; if (knife && d < 80) A.fire = true; }
    else {
      if (now >= st.moveUntil) { // between shots: strafe or stand
        if (st.move === 'stop' && !st.fire && chance(L.strafe)) { st.move = 'strafe'; st.moveUntil = now + rand(0.18, 0.42); st.strafeDir = -st.strafeDir; }
        else { st.move = 'stop'; st.moveUntil = now + rand(0.3, 0.75); }
      }
      if (st.move === 'strafe' && !st.fire && !roomTo(p, strafeLeft[0], strafeLeft[1])) { st.strafeDir = -st.strafeDir; st.move = 'stop'; }
      if (st.move === 'strafe' && !st.fire) A.wish = strafeLeft;
      else if (speed > L.stopFrac * maxSpeed * 0.8 && L.counter && wantsStop) A.wish = [-p.vel[0] / speed, -p.vel[2] / speed];
      else if (lv === 0 && !st.fire && d > 700 && st.move === 'stop') A.wish = [tx, tz];
    }
    A.duck = st.crouch && st.fire && d > 250 && d < 1500;

    if (mate) { st.fire = false; st.onFor = 0; if (roomTo(p, strafeLeft[0], strafeLeft[1])) A.wish = strafeLeft; else st.strafeDir = -st.strafeDir; return; } // never through a mate: step out from behind him
    if (!knife && w && S) {
      if (tooFar && w.mag > 0) { st.fire = false; const other = preferred(p, lv, true, d); if (other !== p.slot) A.slot = other; }
      else if (w.mag === 0) { st.fire = false; const other = preferred(p, lv, true, d); if (other !== p.slot) A.slot = other; else A.reload = true; }
      else {
        if (sniper && p.scope === 0 && d > 220) { if (!st.scopeAt || now - st.scopeAt > 0.5) { A.alt = !(B.last & BTN.ALT); if (A.alt && !st.scopeAt) st.scopeAt = now; } }
        const scoped = !sniper || p.scope > 0 || d <= 220 || (st.scopeAt && now - st.scopeAt > 0.8);
        const steady = speed <= Math.max(12, L.stopFrac * maxSpeed) || (d < 200) || lv === 0 && speed < maxSpeed;
        st.onFor = err < tol * 3.5 ? st.onFor + TICK : 0;
        const onTarget = err < tol || st.onFor > 0.55 + (3 - lv) * 0.2;
        if (auto) {
          if (!st.fire && onTarget && steady && scoped && now >= st.nextShot) {
            st.fire = true; st.fireAt = now; st.burstMag = w.mag;
            st.burst = lv === 0 ? 2 + Math.floor(rng.next() * 8) : d < 550 ? 30 : d < 1300 ? 3 + Math.floor(rng.next() * (lv === 1 ? 6 : 3)) : lv === 1 ? 3 : 1 + Math.floor(rng.next() * 2);
            if (lv === 0 && !/^(ak47|m4a1s|m4a4|galil|famas|aug|sg553)$/.test(w.id)) st.burst += 3;
          }
          if (st.fire) {
            A.fire = true;
            if (st.burstMag - w.mag >= st.burst || (err > tol * 6 && now - st.fireAt > 0.25)) { A.fire = false; st.fire = false; st.nextShot = now + L.burstPause * rand(0.7, 1.3) * (d > 1300 ? 1.3 : 1); st.onFor = 0; }
          }
        } else if (onTarget && steady && scoped && now >= st.nextShot && !(B.last & BTN.FIRE)) {
          A.fire = true; st.fire = false; st.onFor = 0;
          st.nextShot = now + Math.max(60 / (S.rpm || 300), L.tapDelay * rand(0.8, 1.3) * (d > 900 ? 1.5 : 1));
          if (sniper) st.scopeAt = 0;
        }
      }
    } else if (!knife && (A.slot = preferred(p, lv, true, d)) === p.slot) A.slot = 0;
    if (lv >= 2 && w && S && S.mag && w.mag < S.mag * 0.15 && d > 900 && !st.fire) A.reload = true;
  };
}
