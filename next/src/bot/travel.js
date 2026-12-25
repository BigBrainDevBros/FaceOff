// Getting from here to there: path following, jumps, and what to do when stuck.
import { graphOf, nearestNode, wayOut, findPath, clearWalk, floorAt, dist2d, dist3d } from './nav.js';

const ROOM = 22; // half the width a shortcut needs: nobody walks a line to the inch

export function createTravel(B) {
  const { sim, id, rng, chance } = B;
  function plan(p, target) {
    const { nav } = B;
    const g = graphOf(sim.map);
    nav.goalPos = target.slice(); nav.goalNode = nearestNode(g, sim.world, target);
    let start = nearestNode(g, sim.world, p.pos, true);
    const out = p.onGround && start >= 0 && !clearWalk(sim.world, p.pos, g.nodes[start]) && Math.abs(g.nodes[start][1] - p.pos[1]) <= 18 ? wayOut(g, sim.world, p.pos) : null;
    nav.via = out && out.at; if (out) start = out.i;
    let rest = findPath(g, start, nav.goalNode, nav.weight, nav.blocked);
    if (!rest.length && start !== nav.goalNode && nav.blocked.size) { nav.blocked.clear(); rest = findPath(g, start, nav.goalNode, nav.weight); } // better the blocked way than none
    nav.path = start >= 0 && (rest.length || start === nav.goalNode) ? [{ i: start, type: 'walk' }, ...rest.filter((s) => s.i !== start)] : [];
    nav.k = 0; nav.wpAt = nav.planAt = sim.time;
    // never walk back to a node that is behind us: skip ahead as long as the next one can be walked to from here
    while (nav.path[nav.k + 1] && nav.path[nav.k + 1].type === 'walk' && clearWalk(sim.world, p.pos, g.nodes[nav.path[nav.k + 1].i], ROOM)) nav.k++;
    nav.cut = nav.k; nav.exact = -1;
  }
  function dropGoal() { const { nav } = B; nav.goalPos = null; nav.path = []; nav.k = 0; }
  // near a point is good enough only if the way on is clear from here, or the bot ends up leaning on a door frame
  function onward(p, k, target, now) {
    const { nav } = B, next = nav.path[k + 1];
    if (next && next.type !== 'walk') return true;
    if (now - nav.wpAt > 1.5 && nav.exact !== k) return true; // a mate is standing on the point
    return (B.seq + id) % 3 === 0 && nav.exact !== k && clearWalk(sim.world, p.pos, next ? graphOf(sim.map).nodes[next.i] : target);
  }
  // one tick of path following: returns [dx, dz] (unit, world) or null when there. Sets nav.jump.
  function goTo(p, target, now) {
    const { nav } = B;
    nav.jump = false;
    if (nav.blocked.size && now > nav.blockedUntil) nav.blocked.clear();
    // a noisy, moving target (footsteps through a wall) must not make us replan every few ticks
    if (!nav.goalPos || (dist3d(target, nav.goalPos) > 120 && now - nav.planAt > 0.9)) plan(p, target);
    const nodes = graphOf(sim.map).nodes;
    let k = nav.k, wp = nav.path[k] && nodes[nav.path[k].i];
    if (p.onGround) { // fell off a ledge the path was following: plan again from down here
      if (nav.groundY - p.pos[1] > 30 && wp && wp[1] - p.pos[1] > 22 && nav.path[k].type !== 'jump') { plan(p, target); k = nav.k; wp = nav.path[k] && nodes[nav.path[k].i]; }
      nav.groundY = p.pos[1];
    }
    if (nav.via) { // in a nook: out of it first
      const dx = nav.via[0] - p.pos[0], dz = nav.via[2] - p.pos[2], d = Math.hypot(dx, dz);
      if (d < 12 || now - nav.planAt > 1.5) nav.via = null; else { nav.arrived = false; return [dx / d, dz / d]; }
    }
    if (wp) {
      const next = nav.path[k + 1], hd = dist2d(p.pos, wp), dy = wp[1] - p.pos[1];
      const tight = next && next.type === 'jump';
      if (hd < (tight ? 26 : 42) && dy < 30 && dy > -48 && (tight || hd < 14 || onward(p, k, target, now))) { if (nav.retried === nav.path[k].i) nav.retried = -1; nav.k++; nav.wpAt = now; }
      else if (next && nav.exact !== k && next.type === 'walk' && nav.path[k].type === 'walk' && (B.seq + id) % 10 === 0 && clearWalk(sim.world, p.pos, nodes[next.i], ROOM)) { nav.k++; nav.cut = nav.k; nav.wpAt = now; }
      // drifted off the straight line of a shortcut: a corner is in the way now, so walk round it after all
      else if (k > 0 && nav.cut === k && (B.seq + id) % 10 === 5 && Math.abs(dy) <= 18 && !clearWalk(sim.world, p.pos, wp)) { for (let j = k - 1; j >= 0 && j >= k - 4; j--) if (clearWalk(sim.world, p.pos, nodes[nav.path[j].i])) { nav.k = nav.cut = j; nav.wpAt = now; break; } }
      else if (dy > 90 && nav.path[k].type !== 'jump' && hd < 200) { plan(p, target); }
      else if (now - nav.wpAt > 5) { block(now); plan(p, target); }
      k = nav.k; wp = nav.path[k] && nodes[nav.path[k].i];
    }
    const last = !wp;
    const to = wp || target, dx = to[0] - p.pos[0], dz = to[2] - p.pos[2], d = Math.hypot(dx, dz);
    if (last && (d < 40 || (nav.path.length === 0 && !clearWalk(sim.world, p.pos, target) && d > 300))) { nav.arrived = true; return null; }
    nav.arrived = false;
    if (wp && nav.path[k].type === 'jump' && p.onGround) {
      const dy = wp[1] - p.pos[1];
      if (dy > 18 ? d < 96 : d > 40 && !floorAt(sim.world, p.pos[0] + (dx / d) * 30, p.pos[1], p.pos[2] + (dz / d) * 30, 40)) nav.jump = true;
    }
    return d > 1e-3 ? [dx / d, dz / d] : null;
  }
  function block(now) { // that way did not work: avoid it for a while
    const { nav } = B;
    const k = nav.k, step = nav.path[k]; if (!step) return;
    if (k > 0) { nav.blocked.add(nav.path[k - 1].i + '>' + step.i); nav.blockedUntil = now + 10; }
    nav.weight[step.i] = Math.min(12, nav.weight[step.i] * 2.5);
  }
  // Wants to move but has not got 20 units anywhere (on the floor plan) for 0.6 s: back off and hop, then give up on
  // that link, then on the whole errand. Returns the direction to push now.
  function unstick(p, wish, now, fighting) {
    const { mem, nav, st } = B;
    if (now < nav.backUntil) return fighting ? null : nav.backDir;
    if (!wish) { nav.anchor = null; return wish; }
    if (nav.stuck && dist2d(p.pos, nav.stuckAt) > 110) nav.stuck = 0;
    if (!nav.anchor) { nav.anchor = p.pos.slice(); nav.anchorAt = now; nav.far = p.pos.slice(); nav.farAt = now; return wish; }
    // shaking back and forth is no progress either: a second, longer look
    let shaking = false;
    if (now - nav.farAt >= 2.4) { shaking = !fighting && dist2d(p.pos, nav.far) < 48; nav.far = p.pos.slice(); nav.farAt = now; }
    if (!shaking) {
      if (dist2d(p.pos, nav.anchor) > 20) { nav.anchor = p.pos.slice(); nav.anchorAt = now; return wish; }
      if (now - nav.anchorAt < 0.6) return wish;
    }
    nav.anchor = null; nav.stuck++; nav.stuckAt = p.pos.slice();
    if (fighting) { nav.backUntil = now + 0.8; st.move = 'stop'; st.strafeDir = -st.strafeDir; return null; } // stand and shoot
    const turn = chance(0.5) ? 1 : -1;
    if (nav.stuck === 1 && nav.k > 0 && nav.path[nav.k]) {
      if (nav.retried === nav.path[nav.k].i) nav.stuck = 2; // been back once for this one already: the way itself is shut
      else { nav.retried = nav.path[nav.k].i; nav.exact = --nav.k; } // turned the corner too early: back to the last point, and right onto it this time
    }
    if (nav.stuck === 1) { nav.backDir = [-wish[0], -wish[1]]; nav.backUntil = now + 0.25; }
    else if (nav.stuck === 2) { block(now); dropGoal(); st.hold = null; nav.backDir = [-wish[1] * turn, wish[0] * turn]; nav.backUntil = now + 0.35; }
    else {
      block(now); dropGoal(); st.hold = null; st.roam = null; mem.seenAt = mem.heardAt = -99;
      const a = rng.next() * Math.PI * 2; nav.backDir = [Math.cos(a), Math.sin(a)]; nav.backUntil = now + 0.6;
      if (nav.stuck > 5) nav.stuck = 1;
    }
    nav.hopUntil = nav.backUntil + 0.7;
    return nav.backDir;
  }
  // can it take a side step of 48 units this way?
  function roomTo(p, dx, dz) {
    const x = p.pos[0] + dx * 48, z = p.pos[2] + dz * 48;
    const h = sim.world.hull([p.pos[0], p.pos[1] + 19, p.pos[2]], [x, p.pos[1] + 19, z], 16, 52);
    return h.frac > 0.99 && floorAt(sim.world, x, p.pos[1], z, 36);
  }

  return { plan, dropGoal, goTo, unstick, roomTo };
}
