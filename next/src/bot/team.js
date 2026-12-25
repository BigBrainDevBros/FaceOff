// What makes bots of one side a team: they share what they see (as calls that take a moment to say), agree on a plan while the round is
// frozen, and each asks taskFor() what to do now. People on the side count as members too: bots cover them, trade for them and go where they mark.
// Knows only public facts (score, zone, how many are alive) and the 'spot' / 'mark' events of its own side.
import { createRng } from '../sim/rng.js';
import { graphOf, dist2d, dist3d } from './nav.js';
import { LEVELS } from './levels.js';

const THINK = 12, CALL_KEEP = 6, MARK_KEEP = 14; // ticks between two decisions; seconds a call and a mark stay interesting
const centreOf = (z) => [(z.min[0] + z.max[0]) / 2, z.min[1], (z.min[2] + z.max[2]) / 2];
const inBox = (z, p, m = 0) => p[0] >= z.min[0] - m && p[0] <= z.max[0] + m && p[2] >= z.min[2] - m && p[2] <= z.max[2] + m && p[1] >= z.min[1] - 24 && p[1] <= z.max[1];
const mid = (list) => list.reduce((c, s) => [c[0] + s.pos[0] / list.length, c[1] + s.pos[1] / list.length, c[2] + s.pos[2] / list.length], [0, 0, 0]);
const angle = (at, a, b) => { const x = Math.atan2(a[0] - at[0], a[2] - at[2]) - Math.atan2(b[0] - at[0], b[2] - at[2]); return Math.abs(Math.atan2(Math.sin(x), Math.cos(x))); };

/** Places that matter for zone `i` as seen from `team`: posts to watch it from, spots inside it, ways the enemy may come. */
function surveyZone(sim, team, i) {
  const map = sim.map, z = map.zones[i], c = centreOf(z), nodes = graphOf(map).nodes, own = mid(map.spawns[team]), foe = mid(map.spawns[1 - team]), up = (p, h) => [p[0], p[1] + h, p[2]];
  const watches = (p) => [c, [z.min[0] + 20, z.min[1], z.min[2] + 20], [z.max[0] - 20, z.min[1], z.max[2] - 20]].some((q) => sim.world.visible(up(p, 60), up(q, 50)));
  const ours = (p) => dist2d(p, own) < dist2d(p, foe) + 200;
  const cover = (map.cover || []).filter((k) => k && k.pos).map((k) => ({ pos: k.pos, peek: k.peek && k.peek.length ? k.peek : [k.pos], crouch: k.crouch }));
  const posts = cover.filter((k) => { const d = dist2d(k.pos, c); return d > 120 && d < 1000 && ours(k.pos) && k.peek.some(watches); });
  if (posts.length < 3) for (const n of nodes) { const d = dist2d(n, c); if (d > 200 && d < 900 && ours(n) && watches(n) && posts.every((k) => dist2d(k.pos, n) > 160)) posts.push({ pos: n, peek: [n] }); if (posts.length >= 6) break; }
  const inside = [...cover.map((k) => k.pos), ...nodes].filter((n) => inBox(z, n, -14)); if (!inside.length) inside.push(c);
  const doors = nodes.filter((n) => { const d = dist2d(n, c); return d > 260 && d < 800 && !inBox(z, n, 40) && watches(n); }).sort((a, b) => dist2d(a, foe) - dist2d(b, foe)).slice(0, 8);
  return { z, c, posts, inside, doors, own, foe };
}

export function createTeam(sim, team, level = 1) {
  const rng = createRng((Math.imul(sim.rng.s ^ 0x51ed270b, 0x9e3779b1) ^ (team + 1) * 7919) >>> 0), pick = (list) => list[Math.floor(rng.next() * list.length)], zones = sim.map.zones || [], surveys = [];
  let L = LEVELS[level], round = null, plan = null, ticked = -1; const calls = new Map(), fights = new Map(), tasks = new Map(), pending = []; let marks = [];
  const survey = (i) => (surveys[i] ||= surveyZone(sim, team, i));
  const members = () => [...sim.players.values()].filter((p) => p.team === team && p.alive), foesAlive = () => { let n = 0; for (const p of sim.players.values()) if (p.team !== team && p.alive) n++; return n; };

  // ---- the plan of a round ----
  const PLANS = ['split', 'together'];
  function newRound() {
    calls.clear(); fights.clear(); tasks.clear(); marks = []; pending.length = 0; const zone = sim.rules.state.zone; plan = { kind: 'free', routes: new Map(), posts: new Map() };
    const all = members().sort((a, b) => a.seat - b.seat); if (!all.length) return;
    plan.kind = all.length < 2 ? 'solo' : level === 0 ? 'together' : pick(PLANS);
    const routes = (sim.map.routes || []).slice(); for (let i = routes.length - 1; i > 0; i--) { const j = Math.floor(rng.next() * (i + 1)); [routes[i], routes[j]] = [routes[j], routes[i]]; }
    const posts = zone ? survey(zone.i).posts.slice() : [];
    all.forEach((p, k) => {
      const r = routes.length ? routes[plan.kind === 'together' ? 0 : k % routes.length] : null; let post = null;
      if (posts.length) { // the first one takes any post, the next one a post that looks in from another side
        const c = survey(zone.i).c, taken = [...plan.posts.values()], score = (q) => rng.next() * 0.8 + taken.reduce((s, t) => s + (dist2d(t.pos, q.pos) < 120 ? -9 : plan.kind === 'together' ? -dist2d(t.pos, q.pos) / 500 : angle(c, t.pos, q.pos)), 0);
        post = posts.map((q) => [score(q), q]).sort((a, b) => b[0] - a[0])[0][1];
      }
      if (post) plan.posts.set(p.id, post); if (r) plan.routes.set(p.id, wayTo(r, p, post ? post.pos : null, zone ? survey(zone.i).c : null));
    });
  }
  // the part of a route that brings a player from his spawn to where he turns off to `to`
  function wayTo(route, p, to, c) {
    const pts = team === 0 ? route.pts : route.pts.slice().reverse(); let end = pts.length - 1, best = Infinity;
    if (to || c) pts.forEach((q, i) => { const d = dist2d(q, to || c) + i * 40; if (d < best) { best = d; end = i; } });
    // turning back on oneself is worse than leaving the route early
    return pts.slice(0, end + 1).filter((q) => dist2d(q, p.pos) > 200);
  }

  // ---- what the team knows ----
  function listen() {
    const now = sim.time;
    for (const e of sim.events) {
      if (e.t === 'spot' && e.team === team) pending.push({ at: now + (e.by && sim.players.get(e.by)?.bot ? L.call : Math.max(0.3, L.call * 0.7)), id: e.id, by: e.by, pos: e.pos.slice(), seen: now });
      else if (e.t === 'mark' && e.team === team) marks = [...marks.filter((m) => m.by !== e.id), { by: e.id, pos: e.pos.slice(), until: now + MARK_KEEP, seen: now + L.call }];
      else if (e.t === 'hurt' && e.by && e.by !== e.id) for (const id of [e.id, e.by]) { const p = sim.players.get(id); if (p && p.team === team) fights.set(id, now); }
      else if (e.t === 'death') { calls.delete(e.id); fights.delete(e.id); }
    }
    while (pending.length && pending[0].at <= now) { const c = pending.shift(), old = calls.get(c.id); if (!old || old.seen <= c.seen) calls.set(c.id, c); }
    for (const [id, c] of calls) if (now - c.seen > CALL_KEEP || !sim.players.get(id)?.alive) calls.delete(id);
    marks = marks.filter((m) => now < m.until);
  }
  /** The freshest call about an enemy that somebody else made, nearest first: { id, by, pos, seen } or null. */
  function callFor(p, range = 1600) {
    let best = null, bd = range; for (const c of calls.values()) { const d = dist3d(c.pos, p.pos); if (c.by !== p.id && d < bd) { bd = d; best = c; } }
    return best;
  }

  // ---- who does what ----
  const seesPoint = (from, to) => sim.world.visible([from[0], from[1] + 60, from[2]], [to[0], to[1] + 50, to[2]]);
  /** A place from which `p` can shoot at the enemy from another side than his mate does. */
  function flank(p, call, mate) {
    let best = null, bs = Infinity;
    for (const n of graphOf(sim.map).nodes) {
      const de = dist2d(n, call.pos), dp = dist2d(n, p.pos); if (de < 220 || de > 900 || dp > 1100 || Math.abs(n[1] - call.pos[1]) > 160) continue;
      const a = angle(call.pos, n, mate.pos), s = dp + (a < 0.7 ? 500 : a > 2.4 ? 250 : 0) + Math.abs(de - 500) * 0.3; if (s < bs && seesPoint(n, call.pos)) { bs = s; best = n; }
    }
    return best;
  }
  const near = (p, list, q = p.pos) => list.length && list.every((m) => m.id === p.id || dist2d(m.pos, q) >= dist2d(p.pos, q));
  function decide(p) {
    const now = sim.time, S = sim.rules.state, cfg = sim.rules.config, old = tasks.get(p.id), all = members(), mates = all.filter((m) => m !== p), foes = foesAlive(), Z = S.zone && zones[S.zone.i] ? S.zone : null, sv = Z && survey(Z.i);
    const keep = (kind, make, ok = () => true) => (old && old.kind === kind && ok(old) ? old : { kind, via: [], k: 0, ...make() });
    const mine = Z ? Z.hold[team] : 0, theirs = Z ? Z.hold[1 - team] : 0, left = S.until - now, here = sv && inBox(sv.z, p.pos), danger = Z && Z.open && cfg.zoneHold - theirs < 7 && Z.owner === 1 - team;

    if (Z && Z.open && (danger || (here && Z.owner === team))) { // losing it right now, or winning it: nothing else matters
      return keep('take', () => ({ target: insideSpot(sv, p, mates), watch: sv.doors, urgent: true, steady: Z.owner === team }), (t) => t.urgent === true && t.steady === (Z.owner === team) && now < t.until);
    }
    const mark = marks.find((m) => m.by !== p.id && now >= m.seen); // a person points somewhere: the nearest bot goes
    if (mark && L.team > 0 && near(p, all.filter((m) => m.bot), mark.pos)) return keep('mark', () => ({ target: mark.pos, seen: mark.seen, watch: [] }), (t) => t.seen === mark.seen);
    // a mate is in a fight close by: come from another side, or straight on if there is none
    const m = mates.find((x) => now - (fights.get(x.id) ?? -9) < 2 && dist2d(x.pos, p.pos) < 1300), c = m && callFor(p);
    if (c && now - c.seen < 2.5) {
      if (old && old.kind === 'help' && old.id === c.id && dist2d(old.at, c.pos) < 260) return old;
      if (old && old.kind === 'help' || rng.next() < L.team) return { kind: 'help', id: c.id, at: c.pos, via: [], k: 0, target: flank(p, c, m) || c.pos, watch: [c.pos] };
    }
    if (!Z) return null;
    if (!Z.open) return keep('setup', () => ({ via: plan.routes.get(p.id) || [], post: plan.posts.get(p.id), target: sv.c, watch: sv.doors }));

    const inside = mates.some((x) => inBox(sv.z, x.pos)), wait = left > 35 && theirs < cfg.zoneHold * 0.45 && mine >= theirs - 1;
    if (Z.owner === 1 - team || Z.contested) { // they are in it: go in together, or alone when time runs out
      const others = mates.filter((x) => dist2d(x.pos, sv.c) < 750); if (Z.contested && inside) return coverTask(sv, p, mates, keep);
      if (level > 0 && wait && !others.length && mates.length) return coverTask(sv, p, mates, keep);
      return keep('take', () => ({ target: insideSpot(sv, p, mates), watch: sv.doors, retake: true }), (t) => now < t.until);
    }
    if (all.length < foes && wait && level > 0) return coverTask(sv, p, mates, keep); // outnumbered: let them come
    if (!inside && near(p, all.filter((x) => x.bot || inBox(sv.z, x.pos, 200)), sv.c)) return keep('take', () => ({ target: insideSpot(sv, p, mates), watch: sv.doors }), (t) => now < t.until);
    return coverTask(sv, p, mates, keep);
  }
  function coverTask(sv, p, mates, keep) {
    return keep('cover', () => {
      const free = sv.posts.filter((q) => mates.every((m) => dist2d(m.pos, q.pos) > 130)), mine = plan.posts.get(p.id), post = mine && free.includes(mine) ? mine : free.sort((a, b) => dist2d(a.pos, p.pos) - dist2d(b.pos, p.pos))[0];
      return { post, target: sv.c, watch: sv.doors };
    });
  }
  // where to stand in the zone: out of sight of the last known enemy, away from mates
  function insideSpot(sv, p, mates) {
    const known = [...calls.values()].map((c) => c.pos), list = sv.inside.length > 12 ? Array.from({ length: 12 }, () => pick(sv.inside)) : sv.inside;
    return list.map((n) => [rng.next() * 100 + dist2d(n, p.pos) * 0.2 + known.filter((k) => seesPoint(k, n)).length * 300 + mates.filter((m) => dist2d(m.pos, n) < 90).length * 300, n]).sort((a, b) => a[0] - b[0])[0][1];
  }

  return {
    get plan() { return plan; }, callFor,
    setLevel(n) { level = n; L = LEVELS[n]; },
    /** Once per tick, before the bots think. */
    step() {
      if (ticked === sim.tick) return; ticked = sim.tick; const S = sim.rules.state, key = `${S.round}:${S.zone ? S.zone.i : '-'}`;
      if (S.phase === 'freeze' && key !== round) { round = key; newRound(); }
      listen();
    },
    /** What `p` should do now, or null: { kind: 'setup'|'cover'|'take'|'help'|'mark', target, post?, via, k, watch, urgent?, steady? }. The object stays the same as long as the task does. */
    taskFor(p) {
      if (sim.rules.state.phase !== 'live' || !plan) return null;
      if (!tasks.has(p.id) || (sim.tick + p.id * 5) % THINK === 0) { const t = decide(p); if (t && t !== tasks.get(p.id)) t.until = sim.time + 4 + rng.next() * 3; tasks.set(p.id, t); }
      return tasks.get(p.id);
    },
    /** A mate standing between `p` and `at`, close to the line of fire. */
    mateInLine(p, eye, at) {
      const dx = at[0] - eye[0], dz = at[2] - eye[2], d = Math.hypot(dx, dz) || 1;
      for (const m of sim.players.values()) { if (m === p || !m.alive || m.team !== p.team) continue; const mx = m.pos[0] - eye[0], mz = m.pos[2] - eye[2], along = (mx * dx + mz * dz) / d; if (along < 0 || along > d - 20 || Math.abs(mx * dz - mz * dx) / d > 26) continue; const y = eye[1] + (at[1] - eye[1]) * along / d; if (y > m.pos[1] - 6 && y < m.pos[1] + 78) return m; }
      return null;
    },
  };
}
