// Computer players. createBot(sim, id, level 0..3).think() returns the same Cmd a human's input produces; call it once
// per tick, before sim.step. A bot knows only what a player could: what is in its field of view and not behind walls or
// smoke, what it hears (sim.events), where the damage came from, the map, and its own state. Deterministic.
import { BTN, clamp, eyeHeight, TICK } from '../shared.js';
import { createRng } from '../sim/rng.js';
import { statsFor } from '../sim/weapons.js';
import * as grenadeSim from '../sim/grenades.js';
import * as hitboxSim from '../sim/hitboxes.js';
import { LEVELS } from './levels.js';
import { graphOf, nearestNode, findPath, clearWalk, floorAt, dist2d, dist3d } from './nav.js';
import { createAim, wrap, yawTo, pitchTo } from './aim.js';
import { shop } from './buy.js';

// forward, then clockwise in steps of 45 degrees
const OCTANTS = [BTN.FWD, BTN.FWD | BTN.RIGHT, BTN.RIGHT, BTN.BACK | BTN.RIGHT, BTN.BACK, BTN.BACK | BTN.LEFT, BTN.LEFT, BTN.FWD | BTN.LEFT];
const SNIPER = /^(awp|ssg08|scout|scar20|g3sg1)$/;
const centre = (list) => { const c = [0, 0, 0]; for (const s of list) for (let i = 0; i < 3; i++) c[i] += s.pos[i] / list.length; return c; };

export function createBot(sim, id, level = 1) {
  const lv = clamp(Math.round(level) || 0, 0, 3), L = LEVELS[lv];
  const rng = createRng((Math.imul((sim.rng.s ^ 0x9e3779b9) >>> 0, 0x85ebca6b) ^ Math.imul(id + 1, 0xc2b2ae35) ^ lv) >>> 0);
  const aim = createAim(rng), rand = (a, b) => a + rng.next() * (b - a), chance = (p) => rng.next() < p;
  let seq = 0, tickSeen = -1, roundSeen = null, wasAlive = false, lastButtons = 0;
  // what the bot knows about the enemy
  let see, mem;
  // what it is doing
  let nav, st;

  function newLife(p) {
    see = { id: 0, vis: false, point: null, partHead: false };
    mem = { seenAt: -99, seenPos: null, heardAt: -99, heardPos: null, alarmAt: -99, reactAt: Infinity, acqAt: 0, blindUntil: 0, contactNo: 0 };
    nav = { path: [], k: 0, goalPos: null, goalNode: -1, weight: null, blocked: new Set(), blockedUntil: 0, wpAt: 0, lastPos: p.pos.slice(), anchor: null, anchorAt: 0, far: null, farAt: 0, planAt: -9, stuck: 0, stuckAt: null, backDir: null, backUntil: 0, hopUntil: 0, dither: 0, groundY: p.pos[1], arrived: false };
    const g = graphOf(sim.map);
    nav.weight = g.nodes.map(() => 1 + rng.next() * 0.9); // different routes every round
    st = {
      mode: 'roam', roam: null, hold: null, order: null, lookOff: 0, lookAt: 0, visited: st && st.visited ? st.visited : new Float64Array(g.nodes.length).fill(-60),
      born: sim.time, via: false, fire: false, burst: 0, burstMag: 0, fireAt: 0, nextShot: 0, onFor: 0, move: 'stop', moveUntil: 0, strafeDir: chance(0.5) ? 1 : -1,
      head: false, headAt: 0, crouch: false, walk: false, walkFor: -1, scopeAt: 0, slotAt: 0, retreatAt: -99, retreatNode: -1, retreated: false,
      nade: null, nadeFor: -1, waitUntil: 0, openAt: sim.time + (sim.rules.config ? sim.rules.config.freezeTime || 0 : 0) + rand(2, 9), boughtRound: -1, buyAt: sim.time + rand(0.3, 2.5), peekFor: -1, peekUntil: 0, cp: 0, cy: 0,
    };
    aim.set(p.face ? p.face.yaw : yawTo(p.pos, enemySpawn(p)), 0); // face into the map at spawn
  }
  const enemySpawn = (p) => { const s = sim.map.spawns && sim.map.spawns[1 - p.team]; return s && s.length ? centre(s) : [0, 0, 0]; };

  // ---- senses ------------------------------------------------------------------------------
  const clearSight = (a, b) => {
    const w = sim.world;
    if (w.visible ? !w.visible(a, b) : false) return false;
    return !(grenadeSim.smokeBlocks && grenadeSim.smokeBlocks(sim, a, b));
  };
  function headPoint(q) {
    const list = hitboxSim.hitboxesFor && hitboxSim.hitboxesFor(q), h = list && list.find((c) => c.group === 'head');
    return h ? [(h.a[0] + h.b[0]) / 2, (h.a[1] + h.b[1]) / 2, (h.a[2] + h.b[2]) / 2] : [q.pos[0], q.pos[1] + eyeHeight(q) + 1, q.pos[2]];
  }
  const chestPoint = (q) => [q.pos[0], q.pos[1] + 48 - 12 * (q.duck || 0), q.pos[2]];

  function look(p, eye, now) {
    let best = null, bd = Infinity, bestPoint = null, bestHead = false;
    if (now >= mem.blindUntil) for (const q of sim.players.values()) {
      if (q.team === p.team || !q.alive) continue;
      const chest = chestPoint(q), d = dist3d(eye, chest);
      const off = Math.abs(wrap(yawTo(eye, chest) - aim.yaw));
      if (d > 90 && (off > L.fov || Math.abs(pitchTo(eye, chest) - aim.pitch) > 0.95)) continue;
      if (d >= bd) continue;
      const head = headPoint(q), wantHead = st.head;
      const order = wantHead ? [head, chest] : [chest, head];
      let pt = null;
      for (const c of order) if (clearSight(eye, c)) { pt = c; break; }
      if (!pt) { const feet = [q.pos[0], q.pos[1] + 14, q.pos[2]]; if (clearSight(eye, feet)) pt = feet; }
      if (pt) { best = q; bd = d; bestPoint = pt; bestHead = pt === head; }
    }
    if (best) {
      if (!see.vis) {
        if (now - mem.seenAt > 0.5 || see.id !== best.id) {
          const off = Math.abs(wrap(yawTo(eye, bestPoint) - aim.yaw)), expected = off < 0.18 && now - Math.max(mem.seenAt, mem.heardAt) < 4;
          const t = L.reaction * rand(0.88, 1.18) * (off > 0.6 ? 1.3 : 1) * (expected ? 0.88 : 1);
          mem.reactAt = now + Math.max(0.18, t); mem.acqAt = mem.reactAt; mem.contactNo++;
          // caught by surprise, the flick goes to the body more often than to the head
          st.head = chance(L.headP * (off > 0.4 ? 0.7 : 1)); st.headAt = now + rand(0.8, 1.6); st.crouch = chance(L.crouch);
          // a fresh flick starts off the mark
          aim.ox = aim.gauss() * L.err * 0.5; aim.oy = aim.gauss() * L.err * 0.3;
        } else mem.reactAt = Math.min(mem.reactAt, now + 0.1);
      }
      see.vis = true; see.id = best.id; see.partHead = bestHead;
      mem.seenAt = now; mem.seenPos = best.pos.slice();
    } else see.vis = false;
  }

  function hearAt(p, pos, now, noise, spread) {
    const k = spread * clamp(dist3d(p.pos, pos) / 900, 0.25, 1.5);
    mem.heardPos = [pos[0] + aim.gauss() * k * noise, pos[1], pos[2] + aim.gauss() * k * noise]; mem.heardAt = now;
  }
  function listen(p, now) {
    for (const e of sim.events) {
      if (e.t === 'hurt') {
        if (e.id !== id) continue;
        const by = sim.players.get(e.by);
        if (by && by.team !== p.team && e.dir) { // the damage indicator gives a direction, not a distance
          const d = 600, pos = [p.pos[0] - e.dir[0] * d, p.pos[1], p.pos[2] - e.dir[2] * d];
          hearAt(p, pos, now, 0.4, L.hearErr); mem.alarmAt = now + Math.max(0.18, L.reaction * 0.9);
        }
        continue;
      }
      const range = e.t === 'step' ? (e.loud === false || e.loud === 0 ? 0 : 1100) : e.t === 'jump' ? 650 : e.t === 'land' ? (e.speed === undefined || e.speed === 0 || e.speed > 180 ? 800 : 0)
        : e.t === 'shot' ? (e.silenced ? 1100 : 3200) : e.t === 'reload' ? 500 : 0;
      if (!range || e.id === id) continue;
      const q = sim.players.get(e.id); if (!q || q.team === p.team) continue;
      const pos = e.pos || e.from || q.pos;
      if (dist3d(p.pos, pos) > range * L.hearing) continue;
      hearAt(p, pos, now, 1, L.hearErr);
    }
  }

  // ---- getting around ----------------------------------------------------------------------
  function plan(p, target) {
    const g = graphOf(sim.map);
    nav.goalPos = target.slice(); nav.goalNode = nearestNode(g, sim.world, target);
    const start = nearestNode(g, sim.world, p.pos, true);
    let rest = findPath(g, start, nav.goalNode, nav.weight, nav.blocked);
    if (!rest.length && start !== nav.goalNode && nav.blocked.size) { nav.blocked.clear(); rest = findPath(g, start, nav.goalNode, nav.weight); } // better the blocked way than none
    nav.path = start >= 0 && (rest.length || start === nav.goalNode) ? [{ i: start, type: 'walk' }, ...rest.filter((s) => s.i !== start)] : [];
    nav.k = 0; nav.wpAt = nav.planAt = sim.time;
    // never walk back to a node that is behind us: skip ahead as long as the next one can be walked to from here
    while (nav.path[nav.k + 1] && nav.path[nav.k + 1].type === 'walk' && clearWalk(sim.world, p.pos, g.nodes[nav.path[nav.k + 1].i])) nav.k++;
  }
  function dropGoal() { nav.goalPos = null; nav.path = []; nav.k = 0; }
  // one tick of path following: returns [dx, dz] (unit, world) or null when there. Sets nav.jump.
  function goTo(p, target, now) {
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
    if (wp) {
      const next = nav.path[k + 1], hd = dist2d(p.pos, wp), dy = wp[1] - p.pos[1];
      const tight = next && next.type === 'jump';
      if (hd < (tight ? 26 : 42) && dy < 30 && dy > -48) { nav.k++; nav.wpAt = now; }
      else if (next && next.type === 'walk' && nav.path[k].type === 'walk' && (seq + id) % 10 === 0 && clearWalk(sim.world, p.pos, nodes[next.i])) { nav.k++; nav.wpAt = now; }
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
    const k = nav.k, step = nav.path[k]; if (!step) return;
    if (k > 0) { nav.blocked.add(nav.path[k - 1].i + '>' + step.i); nav.blockedUntil = now + 10; }
    nav.weight[step.i] = Math.min(12, nav.weight[step.i] * 2.5);
  }
  // Wants to move but has not got 20 units anywhere (on the floor plan) for 0.6 s: back off and hop, then give up on
  // that link, then on the whole errand. Returns the direction to push now.
  function unstick(p, wish, now, fighting) {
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

  // ---- where to go when nothing is happening -------------------------------------------------
  function progressOf(p, node) {
    const own = sim.map.spawns && sim.map.spawns[p.team], a = own && own.length ? centre(own) : p.pos, b = enemySpawn(p), x = dist2d(node, a);
    return x / (x + dist2d(node, b) || 1);
  }
  function pickRoam(p, now) {
    const nodes = graphOf(sim.map).nodes; if (!nodes.length) return enemySpawn(p);
    if (!st.via) {
      st.via = true;
      const mid = nodes.filter((n) => { const k = progressOf(p, n); return k > 0.32 && k < 0.68; });
      if (mid.length) return mid[Math.floor(rng.next() * mid.length)];
    }
    let best = 0, bs = -Infinity;
    for (let i = 0; i < nodes.length; i++) {
      const age = Math.min(60, now - st.visited[i]), s = age * (0.35 + rng.next()) * (progressOf(p, nodes[i]) > 0.4 ? 1.5 : 1) - dist2d(p.pos, nodes[i]) * 0.004;
      if (s > bs) { bs = s; best = i; }
    }
    return nodes[best];
  }
  function markVisited(p, now) {
    const nodes = graphOf(sim.map).nodes;
    for (let i = 0; i < nodes.length; i++) if (dist2d(p.pos, nodes[i]) < 260 && Math.abs(nodes[i][1] - p.pos[1]) < 80) st.visited[i] = now;
  }
  // map.cover: { pos = feet when hidden, peek = [places to step out to], yaw = towards the likely enemy, crouch = low cover }
  function coverFor(p, r) {
    const to = enemySpawn(p);
    const list = (sim.map.cover || []).map((c) => (Array.isArray(c) ? { pos: c } : c)).filter((c) => {
      if (!c || !c.pos || dist2d(c.pos, p.pos) > r || Math.abs(c.pos[1] - p.pos[1]) > 90) return false;
      return c.yaw === undefined || -Math.sin(c.yaw) * (to[0] - c.pos[0]) - Math.cos(c.yaw) * (to[2] - c.pos[2]) > 0; // made for this side
    });
    return list.length ? list[Math.floor(rng.next() * list.length)] : null;
  }
  function startHold(p, now, c) {
    const peeks = c.peek && c.peek.length ? c.peek : [c.pos];
    st.hold = { c, phase: 'go', until: now + rand(5, 7 + 2 * lv), next: 0, peek: peeks[Math.floor(rng.next() * peeks.length)] };
  }
  // go to the cover, then step out to look and back again
  function holdCover(p, now) {
    const h = st.hold, c = h.c;
    if (h.phase === 'go') {
      const wish = goTo(p, c.pos, now);
      if (dist2d(p.pos, c.pos) < 34 || nav.arrived) { h.phase = 'peek'; h.next = now + rand(1, 2.5); h.until = now + rand(3, 5 + lv); dropGoal(); }
      else if (now > h.until) st.hold = null;
      return { wish, duck: false };
    }
    if (now >= h.next) { h.phase = h.phase === 'peek' && lv > 0 ? 'hide' : 'peek'; h.next = now + (h.phase === 'hide' ? rand(0.5, 1.3) : rand(1, 2.6)); }
    const at = h.phase === 'peek' ? h.peek : c.pos, d = dist2d(p.pos, at);
    if (now > h.until) st.hold = null;
    return { wish: d > 14 ? [(at[0] - p.pos[0]) / d, (at[2] - p.pos[2]) / d] : null, duck: h.phase === 'hide' && !!c.crouch };
  }
  // a spot close by that the enemy (last known place) cannot see
  function hideSpot(p, threat) {
    const nodes = graphOf(sim.map).nodes, te = [threat[0], threat[1] + 60, threat[2]];
    const cands = [...(sim.map.cover || []).map((c) => (Array.isArray(c) ? c : c && c.pos)).filter(Boolean), ...nodes]
      .map((n) => [dist2d(p.pos, n) - dist2d(threat, n) * 0.4, n]).filter((c) => dist2d(p.pos, c[1]) < 900 && dist2d(p.pos, c[1]) > 90).sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < Math.min(8, cands.length); i++) { const n = cands[i][1]; if (!clearSight(te, [n[0], n[1] + 50, n[2]])) return n; }
    return null;
  }
  // can it take a side step of 48 units this way?
  function roomTo(p, dx, dz) {
    const x = p.pos[0] + dx * 48, z = p.pos[2] + dz * 48;
    const h = sim.world.hull([p.pos[0], p.pos[1] + 19, p.pos[2]], [x, p.pos[1] + 19, z], 16, 52);
    return h.frac > 0.99 && floorAt(sim.world, x, p.pos[1], z, 36);
  }

  // ---- weapons ------------------------------------------------------------------------------
  const gun = (p, s) => (s === 1 || s === 2 || s === 3 ? p.weapons[s] : null);
  const hasAmmo = (w) => !!w && (w.mag > 0 || w.reserve > 0);
  const nadeList = (p) => (Array.isArray(p.weapons[4]) ? p.weapons[4] : []);
  function preferred(p, fighting, d) {
    const a = p.weapons[1], b = p.weapons[2];
    if (hasAmmo(a)) {
      if (fighting && a.mag === 0 && b && b.mag > 0 && d < 900) return 2;
      if (fighting && lv >= 2 && SNIPER.test(a.id) && d < 220 && b && b.mag > 0) return 2;
      return 1;
    }
    if (hasAmmo(b)) return 2;
    return 3;
  }

  function lob(eye, target) {
    const dx = dist2d(eye, target), dy = target[1] - eye[1], v = 680, g = 320;
    const root = v ** 4 - g * (g * dx * dx + 2 * dy * v * v);
    const theta = clamp(root > 0 && dx > 1 ? Math.atan((v * v - Math.sqrt(root)) / (g * dx)) : 0.75, -0.3, 0.8);
    return (theta - 0.175) / 0.89; // the throw itself adds up to ten degrees of lift
  }

  function idle(p, yaw = p ? p.yaw : 0, pitch = 0) {
    lastButtons = 0;
    return { seq, buttons: 0, yaw, pitch, slot: 0, fireFrac: -1, viewTick: sim.tick };
  }

  function think() {
    seq++;
    const p = sim.players.get(id); if (!p) return idle(null);
    const now = sim.time, rules = sim.rules.state || {}, fresh = sim.tick !== tickSeen; tickSeen = sim.tick;
    if (!p.alive || rules.phase === 'over') { wasAlive = false; return idle(p, aim.yaw, aim.pitch); }
    if (!wasAlive || rules.round !== roundSeen || dist3d(p.pos, nav.lastPos) > 700) { wasAlive = true; roundSeen = rules.round; newLife(p); }
    if (fresh) listen(p, now);
    if (p.blind > 0.45) mem.blindUntil = now + 0.05; // flashed: the white screen
    const eye = [p.pos[0], p.pos[1] + eyeHeight(p) + ((p.move && p.move.stepOffset) || 0), p.pos[2]];

    // buying: a moment after the round starts, like a person opening the menu
    if ((rules.phase === 'freeze' || rules.phase === 'warmup') && st.boughtRound !== rules.round && now >= st.buyAt) { st.boughtRound = rules.round; shop(sim, p, lv, rng); }

    if ((sim.tick + id) % (see.vis || now - mem.seenAt < 1 ? 2 : 4) === 0) look(p, eye, now);
    if (see.vis && now < mem.blindUntil) see.vis = false;
    const q = see.vis ? sim.players.get(see.id) : null;
    const engaged = !!(q && q.alive && now >= mem.reactAt);
    if ((sim.tick + id) % 16 === 0) markVisited(p, now);

    if (rules.phase === 'freeze') { // look around a little, nothing else
      if (now >= st.lookAt) { st.lookAt = now + rand(0.6, 1.8); st.lookOff = rand(-0.5, 0.5); }
      aim.move(yawTo(p.pos, enemySpawn(p)) + st.lookOff, 0, 5, 0.8, 3, TICK);
      st.born = now;
      const c = idle(p, aim.yaw, aim.pitch), slot = preferred(p, false, 0);
      if (slot !== p.slot && now >= st.slotAt) { c.slot = slot; st.slotAt = now + 0.8; }
      return c;
    }

    const contactAt = Math.max(mem.seenAt, mem.heardAt), contactAge = now - contactAt;
    const contactPos = mem.seenAt >= mem.heardAt - 0.3 ? mem.seenPos : mem.heardPos;
    const hurry = rules.phase === 'live' && rules.until - now < 30;
    const w = gun(p, p.slot), S = w ? statsFor(w.id, sim.profile) : null;
    const speed = Math.hypot(p.vel[0], p.vel[2]), maxSpeed = (S && ((p.scope > 0 && S.speedScoped) || S.speed)) || 245;
    let wish = null, jump = false, duck = false, walk = false, fire = false, alt = false, reload = false, slot = 0;
    let goalYaw = aim.yaw, goalPitch = 0, omega = L.omega * 0.6;

    // retreat when badly hurt, once per life
    if (!st.retreated && L.retreatHp && p.hp <= L.retreatHp && !hurry && contactPos && contactAge < 2.5 && (!q || !engaged || dist3d(eye, q.pos) > 500)) {
      const spot = hideSpot(p, contactPos);
      st.retreated = true; if (spot) { st.retreatAt = now; st.retreatNode = spot; dropGoal(); }
    }
    const retreating = now - st.retreatAt < 6 && st.retreatNode !== -1;

    if (st.nade && (engaged || now - st.nade.at > 3.5 || !nadeList(p).length && st.nade.stage < 2)) st.nade = null;

    if (engaged) {
      st.mode = 'fight'; st.roam = null; st.hold = null; dropGoal(); st.lookOff = 0;
      const d = dist3d(eye, q.pos), knife = p.slot === 3, sniper = !!(w && SNIPER.test(w.id)), auto = !!(S && S.auto);
      if (now >= st.headAt) { st.head = chance(L.headP); st.headAt = now + rand(0.8, 1.6); }
      omega = L.omega;
      const chest = chestPoint(q), head = headPoint(q);
      let point = st.head && !knife ? head : chest;
      if (see.partHead) point = head; else if (point === head && !clearSight(eye, head)) point = chest;
      const onHead = point === head;
      const lead = (2 * L.zeta / L.omega) * L.lead;
      point = [point[0] + q.vel[0] * lead, point[1] + q.vel[1] * lead * 0.5, point[2] + q.vel[2] * lead];
      const sigma = L.errMin + (L.err - L.errMin) * Math.exp(-Math.max(0, now - mem.acqAt) / L.tau) + Math.hypot(q.vel[0], q.vel[2]) * 0.05 * (1.4 - L.preaim) + speed * 0.03;
      aim.noise(now, sigma * (onHead ? 0.6 : 0.85), TICK);
      goalYaw = yawTo(eye, point) + Math.atan(aim.ox / d); goalPitch = pitchTo(eye, point) + Math.atan(aim.oy / d);
      const err = Math.hypot(wrap(goalYaw - aim.yaw) * Math.cos(aim.pitch), goalPitch - aim.pitch), tol = Math.max(0.012, Math.atan(((onHead ? 7 : 13) * L.tol) / d));

      const tx = (q.pos[0] - p.pos[0]) / d, tz = (q.pos[2] - p.pos[2]) / d; // towards the enemy
      const strafeLeft = [-tz * st.strafeDir, tx * st.strafeDir];
      const wantsStop = !knife && !(lv === 0 && d < 250);
      if (knife) { wish = [tx, tz]; if (d < 80) fire = true; }
      else {
        if (now >= st.moveUntil) { // between shots: strafe or stand
          if (st.move === 'stop' && !st.fire && chance(L.strafe)) { st.move = 'strafe'; st.moveUntil = now + rand(0.18, 0.42); st.strafeDir = -st.strafeDir; }
          else { st.move = 'stop'; st.moveUntil = now + rand(0.3, 0.75); }
        }
        if (st.move === 'strafe' && !st.fire && !roomTo(p, strafeLeft[0], strafeLeft[1])) { st.strafeDir = -st.strafeDir; st.move = 'stop'; }
        if (st.move === 'strafe' && !st.fire) wish = strafeLeft;
        else if (speed > L.stopFrac * maxSpeed * 0.8 && L.counter && wantsStop) wish = [-p.vel[0] / speed, -p.vel[2] / speed];
        else if (lv === 0 && !st.fire && d > 700 && st.move === 'stop') wish = [tx, tz];
      }
      duck = st.crouch && st.fire && d > 250 && d < 1500;

      if (!knife && w && S) {
        if (w.mag === 0) { st.fire = false; const other = preferred(p, true, d); if (other !== p.slot) slot = other; else reload = true; }
        else {
          if (sniper && p.scope === 0 && d > 220) { if (!st.scopeAt || now - st.scopeAt > 0.5) { alt = !(lastButtons & BTN.ALT); if (alt && !st.scopeAt) st.scopeAt = now; } }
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
              fire = true;
              if (st.burstMag - w.mag >= st.burst || (err > tol * 6 && now - st.fireAt > 0.25)) { fire = false; st.fire = false; st.nextShot = now + L.burstPause * rand(0.7, 1.3) * (d > 1300 ? 1.3 : 1); st.onFor = 0; }
            }
          } else if (onTarget && steady && scoped && now >= st.nextShot && !(lastButtons & BTN.FIRE)) {
            fire = true; st.fire = false; st.onFor = 0;
            st.nextShot = now + Math.max(60 / (S.rpm || 300), L.tapDelay * rand(0.8, 1.3) * (d > 900 ? 1.5 : 1));
            if (sniper) st.scopeAt = 0;
          }
        }
      } else if (!knife && (slot = preferred(p, true, d)) === p.slot) slot = 0;
      if (lv >= 2 && w && S && S.mag && w.mag < S.mag * 0.15 && d > 900 && !st.fire) reload = true;
    } else {
      st.fire = false; st.onFor = 0; st.scopeAt = 0;
      const known = contactPos && contactAge < (hurry ? 4 : 9) && rules.phase !== 'end';
      let target = null, lookAt = null, holdYaw = null;

      if (st.order) { // told where to go (tests, scripted scenes)
        st.mode = 'roam'; target = st.order;
        if (dist2d(p.pos, target) < 48 && Math.abs(p.pos[1] - target[1]) < 48) { st.order = null; target = null; dropGoal(); }
      } else if (retreating) {
        st.mode = 'retreat'; target = st.retreatNode;
        if (contactPos) lookAt = contactPos;
      } else if (known) {
        st.mode = 'hunt'; st.roam = null; st.hold = null;
        // a strong player sometimes waits for the enemy to step out again
        if (lv >= 2 && st.peekFor !== mem.contactNo && contactAge < 0.6 && mem.seenAt >= mem.heardAt && !hurry) { st.peekFor = mem.contactNo; st.peekUntil = chance(L.hold) ? now + rand(0.8, 2.2) : 0; }
        target = now < st.peekUntil ? null : contactPos;
        lookAt = contactPos;
        if (st.walkFor !== mem.contactNo) { st.walkFor = mem.contactNo; st.walk = chance(L.walk); }
        walk = st.walk && !hurry && dist3d(p.pos, contactPos) < 900;
        if (target && dist2d(p.pos, contactPos) < 90 && Math.abs(p.pos[1] - contactPos[1]) < 80) { mem.seenAt = mem.heardAt = -99; dropGoal(); st.roam = null; }
      } else {
        st.mode = 'roam';
        if (st.hold && (hurry || rules.phase === 'end')) st.hold = null;
        if (st.hold) {
          const h = holdCover(p, now); wish = h.wish; duck = h.duck; jump = st.hold ? nav.jump && st.hold.phase === 'go' : false;
          if (st.hold && st.hold.phase !== 'go') { holdYaw = st.hold.c.yaw; if (holdYaw === undefined) lookAt = enemySpawn(p); }
        } else {
          if (!st.roam) st.roam = pickRoam(p, now);
          target = st.roam;
        }
      }

      if (target) {
        wish = goTo(p, target, now); jump = nav.jump;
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
      if (focus && wish && !alarmed && dist3d(p.pos, focus) > 1400 && along) focus = null;
      if (holdYaw !== null && holdYaw !== undefined && !alarmed) { // watch the angle this cover was made for
        goalYaw = holdYaw + st.lookOff * 0.25; goalPitch = 0;
      } else if (focus) {
        goalYaw = yawTo(eye, focus) + (known || alarmed ? st.lookOff * 0.12 : st.lookOff * 0.5);
        goalPitch = pitchTo(eye, [focus[0], focus[1] + (lv >= 2 ? 62 : 45), focus[2]]);
        if (alarmed) omega = L.omega;
      } else if (along && dist2d(p.pos, along) > 40) {
        goalYaw = yawTo(eye, along) + st.lookOff; goalPitch = pitchTo(eye, [along[0], along[1] + 60, along[2]]);
      } else goalYaw = aim.yaw + st.lookOff * 0.02;
      if (nav.jump && wish) { goalYaw = Math.atan2(-wish[0], -wish[1]); goalPitch = 0; }
      goalPitch = clamp(goalPitch - (lv === 0 ? 0.07 : 0), -0.6, 0.6);
      aim.noise(now, 3, TICK);

      // gun handling while it is quiet
      const want = preferred(p, false, 0);
      if (!st.nade && want !== p.slot) slot = want;
      else if (w && S && S.mag && w.reserve > 0 && w.mag < S.mag) {
        const quiet = now - mem.seenAt;
        if ((w.mag < S.mag * 0.55 && quiet > 2.5) || (w.mag < S.mag * 0.25 && quiet > 1) || (lv === 0 && w.mag < S.mag && quiet > 4)) reload = true;
      }
      if (p.scope > 0 && !known && !(lastButtons & BTN.ALT) && now - mem.seenAt > 2) alt = true;

      // grenades: one try per contact, and sometimes one early in the round at a spot he is likely to pass
      if (!st.nade && L.nades && nadeList(p).length && p.onGround && rules.phase === 'live') {
        const age = now - contactAt, key = Math.floor(contactAt * 2);
        if (st.mode === 'hunt' && st.nadeFor !== key && age > 0.5 && age < 5) {
          st.nadeFor = key;
          const d = dist2d(p.pos, contactPos);
          if (d > 380 && d < 1400 && chance(L.nades)) st.nade = { at: now, stage: 0, t: 0, target: contactPos.slice() };
        } else if (st.mode === 'roam' && st.openAt && now > st.openAt) {
          st.openAt = 0;
          const spots = graphOf(sim.map).nodes.filter((n) => { const d = dist2d(p.pos, n), k = progressOf(p, n); return d > 450 && d < 1200 && k > 0.45 && k < 0.8; });
          if (spots.length && chance(L.nades * 0.6)) st.nade = { at: now, stage: 0, t: 0, target: spots[Math.floor(rng.next() * spots.length)].slice() };
        }
      }
    }

    if (st.nade) {
      const n = st.nade;
      reload = false;
      if (n.stage < 3) {
        wish = null; jump = false; omega = L.omega * 0.8;
        goalYaw = yawTo(eye, n.target); goalPitch = lob(eye, [n.target[0], n.target[1] + 8, n.target[2]]);
        slot = p.slot === 4 ? 0 : 4;
      }
      if (n.stage === 0 && p.slot === 4) { n.stage = 1; n.t = now + 0.85; }
      else if (n.stage === 1 && now >= n.t && Math.abs(wrap(goalYaw - aim.yaw)) < 0.12 && Math.abs(goalPitch - aim.pitch) < 0.12) {
        const c = Math.cos(aim.pitch), dir = [-Math.sin(aim.yaw) * c, Math.sin(aim.pitch), -Math.cos(aim.yaw) * c];
        if (sim.world.ray(eye, dir, 260)) st.nade = null; // would bounce back at our own feet
        else { n.stage = 2; n.t = now + 0.2; }
      }
      if (st.nade && n.stage === 2) { fire = now < n.t; if (!fire) { n.stage = 3; n.t = now + 0.6; st.waitUntil = now + 1.7; } }
      else if (st.nade && n.stage === 3 && now >= n.t) st.nade = null;
    } else if (p.slot === 4 && !slot) slot = preferred(p, engaged, 0);

    aim.move(goalYaw, goalPitch, omega, L.zeta, L.maxTurn, TICK);

    // pull against the kick of our own gun, as far as this level knows how
    const punch = p.punch || [0, 0], k = Math.min(1, TICK * (8 + lv * 6));
    st.cp += (punch[0] * L.recoil - st.cp) * k; st.cy += (punch[1] * L.recoil - st.cy) * k;
    const yaw = wrap(aim.yaw - st.cy), pitch = clamp(aim.pitch - st.cp, -1.55, 1.55);

    // feet
    if (st.mode !== 'fight' && now < st.waitUntil) { wish = null; jump = false; } // let our own grenade go off
    for (const g of sim.grenades || []) { // never step into flames; get out when standing in them
      if (g.state !== 'fire') continue;
      const dx = g.pos[0] - p.pos[0], dz = g.pos[2] - p.pos[2], d = Math.hypot(dx, dz);
      if (d < 190 && Math.abs(g.pos[1] - p.pos[1]) < 100) { wish = d < 150 ? [-dx / (d || 1), -dz / (d || 1)] : wish && wish[0] * dx + wish[1] * dz > 0 ? null : wish; }
    }
    wish = unstick(p, wish, now, engaged);
    nav.lastPos = p.pos.slice();
    if (now < nav.hopUntil && now >= nav.backUntil && !engaged && wish) { jump = true; if (!p.onGround) duck = true; }
    let buttons = 0;
    if (wish) {
      // keys only give eight directions: alternate between the two nearest so that the walk goes exactly where it is meant to
      const s = Math.sin(yaw), c = Math.cos(yaw), f = -s * wish[0] - c * wish[1], r = c * wish[0] - s * wish[1];
      const q = Math.atan2(r, f) / (Math.PI / 4); let oct = Math.floor(q); nav.dither += q - oct; if (nav.dither >= 1) { nav.dither -= 1; oct++; }
      buttons |= OCTANTS[(oct + 8) % 8];
    }
    if (jump && p.onGround && !(lastButtons & BTN.JUMP)) buttons |= BTN.JUMP;
    if (duck || (!p.onGround && p.vel[1] > -120 && st.mode !== 'fight')) buttons |= BTN.DUCK; // crouch jump
    if (walk && !jump) buttons |= BTN.WALK;
    if (fire) buttons |= BTN.FIRE;
    if (alt) buttons |= BTN.ALT;
    if (reload && !(lastButtons & BTN.RELOAD)) buttons |= BTN.RELOAD;
    if (slot === p.slot || (slot && now < st.slotAt)) slot = 0;
    if (slot) st.slotAt = now + 0.5;
    const pressed = buttons & BTN.FIRE && !(lastButtons & BTN.FIRE);
    lastButtons = buttons;
    return { seq, buttons, yaw, pitch, slot, fireFrac: pressed ? rng.next() : -1, viewTick: sim.tick };
  }

  return {
    think,
    level: lv,
    /** Walk there (ignoring the usual roaming) until something more important happens. */
    moveTo(pos) { if (st) { st.order = pos.slice(); st.hold = null; st.roam = null; } },
    // for tests and debug overlays
    get state() { return st && { mode: st.mode, sees: see.vis, stuck: nav.stuck, target: nav.goalPos, path: nav.path, k: nav.k, order: st.order, holding: !!st.hold }; },
  };
}
