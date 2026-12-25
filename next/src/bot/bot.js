// Computer players. createBot(sim, id, level 0..3).think() returns the same Cmd a human's input produces; call it once
// per tick, before sim.step. A bot knows only what a player could: what is in its field of view and not behind walls or
// smoke, what it hears (sim.events), where the damage came from, the map, and its own state. Deterministic.
// This file runs one tick in order; the parts live beside it: senses, travel, places, fight, quiet, nades, hands.
import { BTN, clamp, eyeHeight, TICK } from '../shared.js';
import { createRng } from '../sim/rng.js';
import { statsFor } from '../sim/weapons.js';
import { LEVELS } from './levels.js';
import { graphOf, dist2d, dist3d } from './nav.js';
import { createAim, wrap, yawTo } from './aim.js';
import { helpOut, shop } from './buy.js';
import { gun, nadeList, preferred } from './hands.js';
import { createSenses } from './senses.js'; import { createTravel } from './travel.js'; import { createPlaces } from './places.js';
import { createFight } from './fight.js'; import { createQuiet } from './quiet.js'; import { createNades } from './nades.js';

// forward, then clockwise in steps of 45 degrees
const OCTANTS = [BTN.FWD, BTN.FWD | BTN.RIGHT, BTN.RIGHT, BTN.BACK | BTN.RIGHT, BTN.BACK, BTN.BACK | BTN.LEFT, BTN.LEFT, BTN.FWD | BTN.LEFT];

/** teamOf(player): the shared head of his side (team.js), when he plays in a crew. */
export function createBot(sim, id, level = 1, teamOf = null) {
  const lv = clamp(Math.round(level) || 0, 0, 3), L = LEVELS[lv];
  const rng = createRng((Math.imul((sim.rng.s ^ 0x9e3779b9) >>> 0, 0x85ebca6b) ^ Math.imul(id + 1, 0xc2b2ae35) ^ lv) >>> 0);
  const aim = createAim(rng), rand = (a, b) => a + rng.next() * (b - a), chance = (p) => rng.next() < p;
  // B is the bot's whole memory. see, mem: what it knows about the enemy; nav, st: where it is going and what it is doing. All four start anew with every life.
  const B = { sim, id, lv, L, rng, aim, rand, chance, team: null, seq: 0, last: 0, see: null, mem: null, nav: null, st: null };
  const senses = createSenses(B), travel = createTravel(B), places = createPlaces(B, travel, senses), fight = createFight(B, senses, travel), quiet = createQuiet(B, travel, places), nades = createNades(B, places);
  let tickSeen = -1, roundSeen = null, wasAlive = false;

  function newLife(p) {
    B.see = { id: 0, vis: false, point: null, partHead: false };
    B.mem = { seenAt: -99, seenPos: null, heardAt: -99, heardPos: null, alarmAt: -99, reactAt: Infinity, acqAt: 0, blindUntil: 0, contactNo: 0 };
    const nav = B.nav = { path: [], k: 0, cut: -1, exact: -1, retried: -1, via: null, goalPos: null, goalNode: -1, weight: null, blocked: new Set(), blockedUntil: 0, wpAt: 0, lastPos: p.pos.slice(), anchor: null, anchorAt: 0, far: null, farAt: 0, planAt: -9, stuck: 0, stuckAt: null, backDir: null, backUntil: 0, hopUntil: 0, dither: 0, groundY: p.pos[1], arrived: false };
    const g = graphOf(sim.map);
    nav.weight = g.nodes.map(() => 1 + rng.next() * 0.9); // different routes every round
    const old = B.st;
    B.st = {
      mode: 'roam', roam: null, hold: null, order: null, lookOff: 0, lookAt: 0, visited: old && old.visited ? old.visited : new Float64Array(g.nodes.length).fill(-60),
      born: sim.time, via: false, fire: false, burst: 0, burstMag: 0, fireAt: 0, nextShot: 0, onFor: 0, move: 'stop', moveUntil: 0, strafeDir: chance(0.5) ? 1 : -1,
      head: false, headAt: 0, crouch: false, walk: false, walkFor: -1, scopeAt: 0, slotAt: 0, retreatAt: -99, retreatNode: -1, retreated: false,
      nade: null, nadeFor: -1, waitUntil: 0, openAt: sim.time + (sim.rules.config ? sim.rules.config.freezeTime || 0 : 0) + rand(2, 9), boughtRound: -1, buyAt: sim.time + rand(0.3, 2.5), peekFor: -1, peekUntil: 0, cp: 0, cy: 0,
    };
    aim.set(p.face ? p.face.yaw : yawTo(p.pos, places.enemySpawn(p)), 0); // face into the map at spawn
  }

  function idle(p, yaw = p ? p.yaw : 0, pitch = 0) {
    B.last = 0;
    return { seq: B.seq, buttons: 0, yaw, pitch, slot: 0, fireFrac: -1, viewTick: sim.tick };
  }

  function think() {
    B.seq++;
    const p = sim.players.get(id); if (!p) return idle(null);
    const now = sim.time, rules = sim.rules.state || {}, fresh = sim.tick !== tickSeen; tickSeen = sim.tick;
    if (!p.alive || rules.phase === 'over') { wasAlive = false; return idle(p, aim.yaw, aim.pitch); }
    if (!wasAlive || rules.round !== roundSeen || dist3d(p.pos, B.nav.lastPos) > 700) { wasAlive = true; roundSeen = rules.round; newLife(p); }
    const { see, mem, nav, st } = B; B.team = teamOf ? teamOf(p) : null;
    if (fresh) senses.listen(p, now);
    if (p.blind > 0.45) mem.blindUntil = now + 0.05; // flashed: the white screen
    const eye = [p.pos[0], p.pos[1] + eyeHeight(p) + ((p.move && p.move.stepOffset) || 0), p.pos[2]];

    // buying: a moment after the round starts, like a person opening the menu
    if ((rules.phase === 'freeze' || rules.phase === 'warmup') && st.boughtRound !== rules.round && now >= st.buyAt) { st.boughtRound = rules.round; shop(sim, p, lv, rng); }
    else if (rules.phase === 'freeze' && B.team && st.giftRound !== rules.round && now > st.buyAt + 1.2) { st.giftRound = rules.round; helpOut(sim, p, lv, rng); }

    if ((sim.tick + id) % (see.vis || now - mem.seenAt < 1 ? 2 : 4) === 0) senses.look(p, eye, now);
    if (see.vis && now < mem.blindUntil) see.vis = false;
    const q = see.vis ? sim.players.get(see.id) : null;
    const engaged = !!(q && q.alive && now >= mem.reactAt);
    if ((sim.tick + id) % 16 === 0) places.markVisited(p, now);

    if (rules.phase === 'freeze') { // look around a little, nothing else
      if (now >= st.lookAt) { st.lookAt = now + rand(0.6, 1.8); st.lookOff = rand(-0.5, 0.5); }
      aim.move(yawTo(p.pos, places.enemySpawn(p)) + st.lookOff, 0, 5, 0.8, 3, TICK);
      st.born = now;
      const c = idle(p, aim.yaw, aim.pitch), slot = preferred(p, lv, false, 0);
      if (slot !== p.slot && now >= st.slotAt) { c.slot = slot; st.slotAt = now + 0.8; }
      return c;
    }

    const contactAt = Math.max(mem.seenAt, mem.heardAt), contactAge = now - contactAt;
    const contactPos = mem.seenAt >= mem.heardAt - 0.3 ? mem.seenPos : mem.heardPos;
    const task = B.team && B.team.taskFor(p), hurry = rules.phase === 'live' && rules.until - now < 30 && !task;
    const w = gun(p, p.slot), S = w ? statsFor(w.id, sim.profile) : null;
    const speed = Math.hypot(p.vel[0], p.vel[2]), maxSpeed = (S && ((p.scope > 0 && S.speedScoped) || S.speed)) || 245;
    const A = { wish: null, jump: false, duck: false, walk: false, fire: false, alt: false, reload: false, slot: 0, goalYaw: aim.yaw, goalPitch: 0, omega: L.omega * 0.6 }; // what hands and feet do this tick

    // retreat when badly hurt, once per life
    if (!st.retreated && L.retreatHp && p.hp <= L.retreatHp && !hurry && contactPos && contactAge < 2.5 && (!q || !engaged || dist3d(eye, q.pos) > 500)) {
      const spot = places.hideSpot(p, contactPos);
      st.retreated = true; if (spot) { st.retreatAt = now; st.retreatNode = spot; travel.dropGoal(); }
    }
    const retreating = now - st.retreatAt < 6 && st.retreatNode !== -1;

    if (st.nade && (engaged || now - st.nade.at > 3.5 || !nadeList(p).length && st.nade.stage < 2)) st.nade = null;

    const f = { p, q, eye, now, w, S, speed, maxSpeed, rules, contactAt, contactPos, contactAge, hurry, retreating, engaged, task };
    if (engaged) fight(A, f); else { quiet(A, f); nades.choose(f); }
    nades.act(A, f);

    aim.move(A.goalYaw, A.goalPitch, A.omega, L.zeta, L.maxTurn, TICK);

    // pull against the kick of our own gun, as far as this level knows how
    const punch = p.punch || [0, 0], k = Math.min(1, TICK * (8 + lv * 6));
    st.cp += (punch[0] * L.recoil - st.cp) * k; st.cy += (punch[1] * L.recoil - st.cy) * k;
    const yaw = wrap(aim.yaw - st.cy), pitch = clamp(aim.pitch - st.cp, -1.55, 1.55);

    // feet
    if (st.mode !== 'fight' && now < st.waitUntil) { A.wish = null; A.jump = false; } // let our own grenade go off
    for (const g of sim.grenades || []) { // never step into flames; get out when standing in them
      if (g.state !== 'fire') continue;
      const dx = g.pos[0] - p.pos[0], dz = g.pos[2] - p.pos[2], d = Math.hypot(dx, dz);
      if (d < 190 && Math.abs(g.pos[1] - p.pos[1]) < 100) { A.wish = d < 150 ? [-dx / (d || 1), -dz / (d || 1)] : A.wish && A.wish[0] * dx + A.wish[1] * dz > 0 ? null : A.wish; }
    }
    A.wish = travel.unstick(p, A.wish, now, engaged);
    nav.lastPos = p.pos.slice();
    if (now < nav.hopUntil && now >= nav.backUntil && !engaged && A.wish) { A.jump = true; if (!p.onGround) A.duck = true; }
    let buttons = 0;
    if (A.wish) {
      // keys only give eight directions: alternate between the two nearest so that the walk goes exactly where it is meant to
      const s = Math.sin(yaw), c = Math.cos(yaw), f = -s * A.wish[0] - c * A.wish[1], r = c * A.wish[0] - s * A.wish[1];
      const q = Math.atan2(r, f) / (Math.PI / 4); let oct = Math.floor(q); nav.dither += q - oct; if (nav.dither >= 1) { nav.dither -= 1; oct++; }
      buttons |= OCTANTS[(oct + 8) % 8];
    }
    if (A.jump && p.onGround && !(B.last & BTN.JUMP)) buttons |= BTN.JUMP;
    if (A.duck || (!p.onGround && p.vel[1] > -120 && st.mode !== 'fight')) buttons |= BTN.DUCK; // crouch jump
    if (A.walk && !A.jump) buttons |= BTN.WALK;
    if (A.fire) buttons |= BTN.FIRE;
    if (A.alt) buttons |= BTN.ALT;
    if (A.reload && !(B.last & BTN.RELOAD)) buttons |= BTN.RELOAD;
    if (A.slot === p.slot || (A.slot && now < st.slotAt)) A.slot = 0;
    if (A.slot) st.slotAt = now + 0.5;
    const pressed = buttons & BTN.FIRE && !(B.last & BTN.FIRE);
    B.last = buttons;
    return { seq: B.seq, buttons, yaw, pitch, slot: A.slot, fireFrac: pressed ? rng.next() : -1, viewTick: sim.tick };
  }

  return {
    think,
    level: lv,
    /** Walk there (ignoring the usual roaming) until something more important happens. */
    moveTo(pos) { const { st } = B; if (st) { st.order = pos.slice(); st.hold = null; st.roam = null; } },
    // for tests and debug overlays
    get state() { const { see, nav, st } = B; return st && { mode: st.mode, sees: see.vis, stuck: nav.stuck, target: nav.goalPos, path: nav.path, k: nav.k, order: st.order, holding: !!st.hold, task: B.team && B.team.taskFor(sim.players.get(id)) }; },
  };
}
