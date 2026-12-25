// A match on this machine against a bot.
import { TICK } from '../shared.js';
import { createSim } from '../sim/sim.js';
import { createBot } from '../bot/bot.js';
import { t } from '../i18n.js';
import { cleanName, tidyCmd } from './protocol.js';
import { createEmitter, createEye, setWindow, slotOf } from './base.js';
import { createLocalView } from './interp.js';

export function createLocalSession({ map, mode, profile, level, name, seed }) {
  const sim = createSim({ map, mode, profile, seed: seed || 1 + Math.floor(Math.random() * 1e9) }), me = sim.addPlayer({ team: 0, name: cleanName(name) }), foe = sim.addPlayer({ team: 1, name: t('电脑', 'BOT'), bot: true }), bot = createBot(sim, foe.id, level);
  const em = createEmitter(), view = createLocalView(sim, me.id), eye = createEye(() => S.predicted); let acc = 0, extra = [];
  const S = {
    kind: 'local', sim, meId: me.id, ping: 0, alpha: 0, paused: false, status: { state: 'playing', left: 0 }, ident: { local: null, remote: null }, on: em.on,
    get predicted() { return sim.players.get(me.id); }, remotes: () => view(S.alpha), eye: () => eye.at(S.alpha), buy: (item) => sim.rules.buy(S.predicted, item), chat(text) { extra.push({ t: 'chat', id: me.id, text }); }, close() {},
    /** dt may be a made-up time: tests run matches faster than the clock. Set S.paused to stop the world (menu open). */
    advance(dt, sample) {
      const out = extra; extra = []; if (S.paused) return out; const seen = sim.tick - 1 + S.alpha, now = performance.now(); acc += Math.min(dt, 0.25); const n = Math.floor(acc / TICK + 1e-9); acc = Math.max(0, acc - n * TICK);
      for (let i = 0; i < n; i++) { setWindow(now - acc * 1000 - (n - 1 - i) * TICK * 1000, i === n - 1); eye.mark(); const c = sample(seen), T = sim.tick + 1, b = bot.think(); out.push(...sim.step({ [me.id]: { ...tidyCmd({ ...c, slot: slotOf(S.predicted, c), viewTick: seen }, T), tick: undefined }, [foe.id]: b })); }
      S.alpha = acc / TICK; return out;
    },
  };
  return S;
}
