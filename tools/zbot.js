// Scripted zombie-mode player for headless tests and the balance simulation.
// The code lives in src/zombie/brain.js (the in-game AI teammate uses the same brain).
//   const { makeBot } = require('./zbot.js');
//   const bot = makeBot({ id: 0, seed: 1, skill: 'mid' }); cmds[0] = bot.command(sim);
require('../src/zombie/brain.js');
module.exports = globalThis._foZ.brain;
