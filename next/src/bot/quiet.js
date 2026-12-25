// Nobody to shoot at: hunt the last contact, hold a corner, roam, look around, reload.
import { BTN, clamp, TICK } from '../shared.js';
import { graphOf, dist2d, dist3d } from './nav.js';
import { yawTo, pitchTo } from './aim.js';
import { preferred } from './hands.js';

export function createQuiet(B, { goTo, dropGoal }, { enemySpawn, pickRoam, coverFor, startHold, holdCover }) {
  const { sim, lv, L, aim, rand, chance } = B;
  /** Something more important than chasing him: the zone, or a post that he has to come past anyway. */
  function stays(p, task, contactPos, now) {
    if (!task || lv === 0) return false; const d = dist2d(p.pos, contactPos), heard = now - B.mem.seenAt > 2.5; if (task.urgent) return d > 260;
    if (heard && (task.kind === 'help' || task.kind === 'mark' || d > 800)) return true; // a noise is no reason to leave a mate, or the place he pointed at
    return (task.kind === 'cover' || task.kind === 'setup') && B.st.hold && B.st.hold.phase !== 'go' && d > 350;
  }
  /** One tick of a team task: the way there, then the post or the spot in the zone. Returns { target, lookAt }. */
  function follow(A, p, task, now, contact) {
    const { nav, st } = B; st.mode = task.kind; st.roam = null;
    if (st.task !== task) { st.task = task; st.hold = null; dropGoal(); st.watch = null; st.watchAt = 0; }
    if (now >= st.watchAt) { st.watchAt = now + rand(1.6, 4); st.watch = task.watch && task.watch.length ? task.watch[Math.floor(B.rng.next() * task.watch.length)] : null; }
    const call = B.team.callFor(p), lookAt = contact || (call ? call.pos : null) || st.watch;
    while (task.via[task.k] && dist2d(p.pos, task.via[task.k]) < 130) { task.k++; dropGoal(); }
    if (task.via[task.k]) return { target: task.via[task.k], lookAt: contact || (call && dist2d(call.pos, p.pos) < 1100 ? call.pos : null) };
    if (task.post) {
      if (!st.hold) startHold(p, now, task.post); if (st.hold.phase !== 'go') st.hold.until = now + 1; else st.hold.until = now + 9;
      const h = holdCover(p, now); A.wish = h.wish; A.duck = h.duck; A.jump = !!st.hold && nav.jump && st.hold.phase === 'go'; return { target: null, lookAt: st.hold && st.hold.phase === 'go' ? null : lookAt };
    }
    if (dist2d(p.pos, task.target) < (task.kind === 'take' ? 30 : 60) && Math.abs(p.pos[1] - task.target[1]) < 60) { dropGoal(); A.duck = task.steady && lv >= 2 && !contact; return { target: null, lookAt }; }
    return { target: task.target, lookAt: contact || (call && task.kind === 'help' ? call.pos : null) };
  }
  /** Writes into A what the hands and feet should do this tick. f: { p, eye, now, w, S, rules, contactPos, contactAge, hurry, retreating, task } */
  return function quiet(A, { p, eye, now, w, S, rules, contactPos, contactAge, hurry, retreating, task }) {
    const { mem, nav, st } = B;
    st.fire = false; st.onFor = 0; st.scopeAt = 0;
    const known = contactPos && contactAge < (hurry ? 4 : 9) && rules.phase !== 'end';
    let target = null, lookAt = null, holdYaw = null;

    if (st.order) { // told where to go (tests, scripted scenes)
      st.mode = 'roam'; target = st.order;
      if (dist2d(p.pos, target) < 48 && Math.abs(p.pos[1] - target[1]) < 48) { st.order = null; target = null; dropGoal(); }
    } else if (retreating && !(task && task.urgent)) {
      st.mode = 'retreat'; target = st.retreatNode;
      if (contactPos) lookAt = contactPos;
    } else if (known && !stays(p, task, contactPos, now)) {
      st.mode = 'hunt'; st.roam = null; st.hold = null;
      // a strong player sometimes waits for the enemy to step out again
      if (lv >= 2 && st.peekFor !== mem.contactNo && contactAge < 0.6 && mem.seenAt >= mem.heardAt && !hurry) { st.peekFor = mem.contactNo; st.peekUntil = chance(L.hold) ? now + rand(0.8, 2.2) : 0; }
      target = now < st.peekUntil ? null : contactPos;
      lookAt = contactPos;
      if (st.walkFor !== mem.contactNo) { st.walkFor = mem.contactNo; st.walk = chance(L.walk); }
      A.walk = st.walk && !hurry && dist3d(p.pos, contactPos) < 900;
      if (target && dist2d(p.pos, contactPos) < 90 && Math.abs(p.pos[1] - contactPos[1]) < 80) { mem.seenAt = mem.heardAt = -99; dropGoal(); st.roam = null; }
    } else if (task) {
      ({ target, lookAt } = follow(A, p, task, now, known ? contactPos : null));
    } else {
      st.mode = 'roam';
      if (st.hold && (hurry || rules.phase === 'end')) st.hold = null;
      if (st.hold) {
        const h = holdCover(p, now); A.wish = h.wish; A.duck = h.duck; A.jump = st.hold ? nav.jump && st.hold.phase === 'go' : false;
        if (st.hold && st.hold.phase !== 'go') { holdYaw = st.hold.c.yaw; if (holdYaw === undefined) lookAt = enemySpawn(p); }
      } else {
        if (!st.roam) st.roam = pickRoam(p, now);
        target = st.roam;
      }
    }

    if (target) {
      A.wish = goTo(p, target, now); A.jump = nav.jump;
      if (nav.arrived && st.mode === 'roam') {
        st.roam = null; st.order = null; dropGoal();
        if (chance(L.hold) && !hurry && now - st.born < 45) { const c = coverFor(p, 450); if (c) startHold(p, now, c); }
      }
    }

    // where to look
    const nodes = graphOf(sim.map).nodes, ahead = nav.path[nav.k + 1] || nav.path[nav.k];
    const along = ahead ? nodes[ahead.i] : target;
    if (now >= st.lookAt) { st.lookAt = now + rand(0.7, 2); st.lookOff = chance(0.45) ? 0 : rand(-0.7, 0.7) * (lv === 0 ? 0.5 : 1); }
    const alarmed = now >= mem.alarmAt && now - mem.alarmAt < 1.5;
    let focus = null;
    if (alarmed && mem.heardPos) focus = mem.heardPos;
    else if (lookAt && (st.preaimFor === mem.contactNo || retreating || !known || chance(L.preaim * 0.08))) { st.preaimFor = mem.contactNo; focus = lookAt; }
    // without a clear idea of where he is, watch the way ahead
    if (focus && A.wish && !alarmed && dist3d(p.pos, focus) > 1400 && along) focus = null;
    if (holdYaw !== null && holdYaw !== undefined && !alarmed) { // watch the angle this cover was made for
      A.goalYaw = holdYaw + st.lookOff * 0.25; A.goalPitch = 0;
    } else if (focus) {
      A.goalYaw = yawTo(eye, focus) + (known || alarmed ? st.lookOff * 0.12 : st.lookOff * 0.5);
      A.goalPitch = pitchTo(eye, [focus[0], focus[1] + (lv >= 2 ? 62 : 45), focus[2]]);
      if (alarmed) A.omega = L.omega;
    } else if (along && dist2d(p.pos, along) > 40) {
      A.goalYaw = yawTo(eye, along) + st.lookOff; A.goalPitch = pitchTo(eye, [along[0], along[1] + 60, along[2]]);
    } else A.goalYaw = aim.yaw + st.lookOff * 0.02;
    if (nav.jump && A.wish) { A.goalYaw = Math.atan2(-A.wish[0], -A.wish[1]); A.goalPitch = 0; }
    A.goalPitch = clamp(A.goalPitch - (lv === 0 ? 0.07 : 0), -0.6, 0.6);
    aim.noise(now, 3, TICK);

    // gun handling while it is quiet
    const want = preferred(p, lv, false, 0);
    if (!st.nade && want !== p.slot) A.slot = want;
    else if (w && S && S.mag && w.reserve > 0 && w.mag < S.mag) {
      const quiet = now - mem.seenAt;
      if ((w.mag < S.mag * 0.55 && quiet > 2.5) || (w.mag < S.mag * 0.25 && quiet > 1) || (lv === 0 && w.mag < S.mag && quiet > 4)) A.reload = true;
    }
    if (p.scope > 0 && !known && !(B.last & BTN.ALT) && now - mem.seenAt > 2) A.alt = true;
  };
}
