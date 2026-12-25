// node tools/soak.mjs [--seconds 30] [--matches 100] [--minutes 20] [--map id] [--rules duel|duo] [--profile casual|competitive] [--level n] [--maps file.mjs]
// Bots against bots, one a side and two a side, without a browser until the wall-clock budget or the match count is used up. Fails on exceptions, NaN,
// bad events, stuck or lost players, rounds that never end, or a slow tick. --minutes caps one match in game time.
import { createSim } from '../src/sim/sim.js'; import { createCrew } from '../src/bot/crew.js';
import { resolve } from 'node:path'; import { pathToFileURL } from 'node:url';
import { BTN, TICK } from '../src/shared.js';
import { arg } from './lib.mjs'; import { eventProblems, playerProblems, ruleStateProblems } from './validate.mjs';

const budget = +arg('seconds', 30) * 1000, maxMatches = +arg('matches', 100), cap = +arg('minutes', 20) * 60 / TICK;
const { MAPS } = await import(arg('maps') ? pathToFileURL(resolve(arg('maps'))).href : '../src/maps/index.js'), kinds = arg('rules') ? [arg('rules')] : ['duo', 'duel'];
const maps = arg('map') ? [arg('map')] : Object.keys(MAPS), profiles = arg('profile') ? [arg('profile')] : ['casual', 'competitive'];
const MOVE = BTN.FWD | BTN.BACK | BTN.LEFT | BTN.RIGHT, STUCK_TICKS = 5 / TICK, STUCK_DIST = 24, MAX_AVG_TICK_MS = 8;
const problems = new Map(); const problem = (kind, detail) => { const p = problems.get(kind) || { n: 0, detail }; p.n++; problems.set(kind, p); };
const reasons = {}, zones = {}, rounds = []; let teamKills = 0, kills = 0, gifts = 0; let ticks = 0, simMs = 0, maxMs = 0, matches = 0, finished = 0;
const start = performance.now(), left = () => budget - (performance.now() - start);

for (let m = 0; m < maxMatches && left() > 0; m++) {
  const map = MAPS[maps[m % maps.length]], turn = Math.floor(m / maps.length), mode = kinds[turn % kinds.length], profile = profiles[Math.floor(turn / kinds.length) % profiles.length], level = arg('level') != null ? +arg('level') : 1 + (m % 3), seed = 1000 + m;
  const where = `map=${map.id} rules=${mode} profile=${profile} level=${level} seed=${seed}`;
  matches++;
  try {
    const sim = createSim({ map, mode, profile, seed }), crew = createCrew(sim, { level }); crew.fill();
    const anchor = new Map(); let liveAt = null, lastRoundEnd = 0, over = false;
    for (let i = 0; i < cap && !over && left() > 0; i++) {
      const t0 = performance.now(), cmds = crew.cmds();
      const events = sim.step(cmds);
      const ms = performance.now() - t0; simMs += ms; ticks++; if (ms > maxMs) maxMs = ms;
      for (const e of events) {
        for (const x of eventProblems(e)) problem('event: ' + x.split(' = ')[0], `${x} (${where} tick=${sim.tick})`);
        if (e.t === 'phase' && e.phase === 'live') liveAt = sim.time;
        if (e.t === 'roundend') { reasons[e.reason] = (reasons[e.reason] || 0) + 1; if (liveAt != null) rounds.push(sim.time - liveAt); liveAt = null; lastRoundEnd = sim.time; }
        if (e.t === 'zone') zones[e.state] = (zones[e.state] || 0) + 1; if (e.t === 'buy' && e.to) gifts++;
        if (e.t === 'death') { const by = sim.players.get(e.by), v = sim.players.get(e.id); kills++; if (by && v && by !== v && by.team === v.team) teamKills++; }
        if (e.t === 'matchend') { over = true; finished++; }
      }
      const live = sim.rules.state.phase === 'live';
      for (const p of sim.players.values()) {
        if (![...p.pos, ...p.vel, p.yaw, p.pitch, p.hp, ...p.punch].every(Number.isFinite)) throw new Error('NaN in player ' + p.id);
        const { min, max } = map.bounds;
        if (p.alive && p.pos.some((v, k) => v < min[k] - 64 || v > max[k] + 64)) problem('player left the map', `${p.pos.map(Math.round)} ${where} tick=${sim.tick}`);
        // stuck: keeps pushing a direction for 5 s without getting anywhere
        if (!live || !p.alive || !(cmds[p.id].buttons & MOVE)) { anchor.delete(p.id); continue; }
        const a = anchor.get(p.id);
        if (!a || Math.hypot(p.pos[0] - a.pos[0], p.pos[2] - a.pos[2]) > STUCK_DIST) anchor.set(p.id, { pos: p.pos.slice(), tick: i });
        else if (i - a.tick >= STUCK_TICKS) { problem('stuck player', `at ${p.pos.map(Math.round)} ${where} tick=${sim.tick}`); anchor.set(p.id, { pos: p.pos.slice(), tick: i }); }
      }
      if (i % 640 === 0) { for (const p of sim.players.values()) for (const x of playerProblems(p)) problem('player: ' + x.split(' = ')[0], `${x} (${where})`); for (const x of ruleStateProblems(sim.rules.state)) problem('rules state', x); }
      if (sim.time - lastRoundEnd > 240) { problem('no round ended for 240 s', where); break; }
    }
  } catch (e) { problem('exception', `${where}\n${e.stack || e}`); }
}

const avg = ticks ? simMs / ticks : 0, sorted = rounds.slice().sort((a, b) => a - b), at = (q) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))].toFixed(1) : '-';
console.log(`matches ${matches} (${finished} finished), rounds ${rounds.length}, game time ${(ticks * TICK / 60).toFixed(1)} min in ${((performance.now() - start) / 1000).toFixed(1)} s`);
console.log(`round length s: min ${at(0)}  median ${at(0.5)}  max ${at(1)}`);
console.log(`win reasons: ${Object.entries(reasons).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`);
console.log(`zone events: ${Object.entries(zones).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}; kills ${kills} (team ${teamKills}), guns given ${gifts}`);
console.log(`tick ms: avg ${avg.toFixed(3)}  max ${maxMs.toFixed(1)}`);
if (avg > MAX_AVG_TICK_MS) problem('slow tick', `average ${avg.toFixed(2)} ms`);
if (!rounds.length && ticks * TICK > 200) problem('no round was ever decided', '');
for (const [kind, p] of problems) console.log(`FAIL ${kind} x${p.n}: ${p.detail}`);
if (!problems.size) console.log('OK');
process.exit(problems.size ? 1 : 0);
