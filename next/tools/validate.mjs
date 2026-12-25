// Shape checks for the documented sim data (architecture.md). Used by test/contract.test.mjs and soak.mjs.
// Extra fields are fine; a missing or mistyped documented field, or anything that is not plain JSON, is a problem.
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const int = (v) => Number.isInteger(v);
const bool = (v) => typeof v === 'boolean';
const str = (v) => typeof v === 'string';
const vec3 = (v) => Array.isArray(v) && v.length === 3 && v.every(num);
const id = (v) => int(v) && v >= 0;
const oneOf = (...a) => (v) => a.includes(v);
const score = (v) => Array.isArray(v) && v.length === 2 && v.every(int);
const nvec = (n) => (v) => Array.isArray(v) && v.length === n && v.every(num);
const impact = (i) => !!i && vec3(i.pos) && vec3(i.n) && str(i.mat) && bool(i.exit) && (i.player === 0 || id(i.player));
const KIND = oneOf('he', 'flash', 'smoke', 'fire');

export const PHASES = ['warmup', 'freeze', 'live', 'end', 'over'];
export const EVENTS = {
  shot: { id, weapon: str, from: vec3, dir: vec3, shotIndex: int, seq: int, impacts: (v) => Array.isArray(v) && v.every(impact), end: vec3, silenced: bool },
  dryfire: { id }, reload: { id, weapon: str, dur: num }, draw: { id, weapon: str, dur: num }, scope: { id, level: int },
  swing: { id, heavy: bool, hit: oneOf('none', 'world', 'player'), pos: (v, e) => vec3(v) || (e.hit === 'none' && v == null) },
  hurt: { id, by: id, weapon: str, dmg: num, armorDmg: num, hp: num, group: oneOf('head', 'chest', 'stomach', 'arm', 'leg'), pos: vec3, dir: vec3, kill: bool, wall: bool },
  death: { id, by: id, weapon: str, head: bool, wall: bool, pos: vec3, dir: vec3, assist: id },
  step: { id, pos: vec3, mat: str, loud: (v) => v !== undefined }, jump: { id }, land: { id, speed: num },
  throw: { id, kind: str, gid: id }, bounce: { gid: id, pos: vec3, mat: str },
  detonate: { gid: id, kind: KIND, pos: vec3, n: vec3 }, expire: { gid: id }, blind: { id, by: id, dur: num, amount: num },
  phase: { phase: oneOf(...PHASES), round: int, dur: num }, roundend: { winner: int, reason: oneOf('elim', 'time', 'zone'), score }, matchend: { winner: int, score },
  zone: { state: oneOf('set', 'open', 'taken', 'contested', 'lost'), team: int, i: id }, spot: { id, by: id, team: oneOf(0, 1), pos: vec3 }, mark: { id, team: oneOf(0, 1), pos: vec3 },
  buy: { id, item: str, cost: num }, chat: { id, text: str },
};

/** First thing in `v` that would not survive JSON unchanged, as "path: why", or null. */
export function jsonProblem(v, at = '$', seen = new Set()) {
  if (v === null || str(v) || bool(v)) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? null : `${at}: ${v}`;
  if (typeof v !== 'object') return `${at}: ${typeof v}`;
  const proto = Object.getPrototypeOf(v);
  if (!Array.isArray(v) && proto !== Object.prototype && proto !== null) return `${at}: ${proto.constructor?.name || 'class instance'}`;
  if (seen.has(v)) return `${at}: cycle`;
  seen.add(v);
  for (const k of Object.keys(v)) {
    if (v[k] === undefined) { if (Array.isArray(v)) return `${at}[${k}]: undefined`; continue; }
    const p = jsonProblem(v[k], `${at}.${k}`, seen); if (p) return p;
  }
  seen.delete(v);
  return null;
}

/** Problems with one event; unknown types only need to be JSON. */
export function eventProblems(e) {
  if (!e || !str(e.t)) return ['event without a type'];
  const out = [], bad = jsonProblem(e); if (bad) out.push(`${e.t} not JSON: ${bad}`);
  for (const [k, ok] of Object.entries(EVENTS[e.t] || {})) if (!ok(e[k], e)) out.push(`${e.t}.${k} = ${JSON.stringify(e[k])}`);
  return out;
}

const PLAYER = {
  id, team: oneOf(0, 1), seat: id, name: str, bot: bool, pos: vec3, vel: vec3, yaw: num, pitch: num, onGround: bool, duck: (v) => num(v) && v >= 0 && v <= 1,
  hp: (v) => num(v) && v >= 0 && v <= 100, armor: (v) => num(v) && v >= 0, helmet: bool, alive: bool, money: (v) => num(v) && v >= 0,
  weapons: (w) => !!w && [1, 2, 3].every((s) => w[s] === null || (str(w[s]?.id) && num(w[s].mag) && w[s].mag >= 0 && num(w[s].reserve) && w[s].reserve >= 0)) && Array.isArray(w[4]) && w[4].every(str),
  slot: int, lastSlot: int, punch: nvec(2), scope: oneOf(0, 1, 2), lastCmdSeq: int,
  stats: (s) => !!s && ['kills', 'deaths', 'assists', 'damage', 'headshots', 'mvps'].every((k) => num(s[k])),
  move: (v) => !!v && typeof v === 'object', fire: (v) => !!v && typeof v === 'object',
};
export function playerProblems(p) {
  const out = [], bad = jsonProblem(p); if (bad) out.push(`player not JSON: ${bad}`);
  for (const [k, ok] of Object.entries(PLAYER)) if (!ok(p[k])) out.push(`player.${k} = ${JSON.stringify(p[k])}`);
  return out;
}
export function ruleStateProblems(s) {
  const ok = s && PHASES.includes(s.phase) && num(s.until) && int(s.round) && score(s.score) && score(s.lossStreak) && int(s.winner) && str(s.reason);
  return ok ? [] : [`rules.state = ${JSON.stringify(s)}`];
}
