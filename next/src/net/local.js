// A match on this machine: one person, and computer players on all other places.
import { TICK } from '../shared.js';
import { createSim } from '../sim/sim.js';
import { MODES } from '../sim/rules.js';
import { createCrew } from '../bot/crew.js';
import { cleanName, tidyCmd } from './protocol.js';
import { createEmitter, createEye, seatsOf, setWindow, slotOf, teamOnly } from './base.js';
import { createLocalView } from './interp.js';

export function createLocalSession({ map, rules = 'duel', profile, level = 1, name, seed, team = 0, wait = false }) {
  const mode = MODES[rules] ? rules : 'duel', sim = createSim({ map, mode, profile, seed: seed || 1 + Math.floor(Math.random() * 1e9), wait }), me = sim.addPlayer({ team: team === 1 ? 1 : 0, name: cleanName(name) }), crew = createCrew(sim, { level }); crew.fill();
  const em = createEmitter(), view = createLocalView(sim, me.id), eye = createEye(() => S.predicted), status = { get state() { return sim.rules.state.wait ? 'lobby' : 'playing'; }, left: 0 }; let acc = 0, extra = [];
  const S = {
    kind: 'local', rules: mode, sim, meId: me.id, ping: 0, alpha: 0, paused: false, status, ident: { local: null, remote: null }, idents: new Map(), fair: { level: 0, notes: [] }, on: em.on,
    get predicted() { return sim.players.get(me.id); }, remotes: () => view(S.alpha), eye: () => eye.at(S.alpha), buy: (item) => sim.rules.buy(S.predicted, item), chat(text) { extra.push({ t: 'chat', id: me.id, text }); }, close() {},
    seats: () => seatsOf(sim, me.id, me.id, {}), mark: (pos) => sim.rules.mark(S.predicted, pos), sit: (t) => sim.setTeam(me.id, t), begin: () => sim.rules.begin(), setLevel: (n) => crew.setLevel(n),
    /** dt may be a made-up time: tests run matches faster than the clock. Set S.paused to stop the world (menu open). */
    advance(dt, sample) {
      const out = extra; extra = []; if (S.paused) return out; const seen = sim.tick - 1 + S.alpha, now = performance.now(); acc += Math.min(dt, 0.25); const n = Math.floor(acc / TICK + 1e-9); acc = Math.max(0, acc - n * TICK);
      for (let i = 0; i < n; i++) {
        setWindow(now - acc * 1000 - (n - 1 - i) * TICK * 1000, i === n - 1); eye.mark(); const c = sample(seen), T = sim.tick + 1, cmds = crew.cmds({}); cmds[me.id] = { ...tidyCmd({ ...c, slot: slotOf(S.predicted, c), viewTick: seen }, T), tick: undefined };
        for (const e of sim.step(cmds)) if (teamOnly(e, S.predicted.team)) out.push(e);
      }
      S.alpha = acc / TICK; return out;
    },
  };
  return S;
}
