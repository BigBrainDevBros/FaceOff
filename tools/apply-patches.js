#!/usr/bin/env node
// Applies tools/bundle-patches.js to a base game.js.
// usage: node tools/apply-patches.js [--base build/base/game.js] [--out build/unpacked/assets/game.js] [--check]
//   --check  only verify that every `before` occurs exactly once in base (or every `after` once in out)
// Base = assets/game.js of main after round 1 (unpack the main packs with tools/pack.py unpack).
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const base = opt('--base', 'build/base/game.js'), out = opt('--out', 'build/unpacked/assets/game.js');
const patches = require('./bundle-patches.js');
const count = (s, sub) => s.split(sub).length - 1;
if (args.includes('--doc')) {
  // markdown for docs/bundle-patches.md
  const fence = (x) => '```js\n' + x + '\n```';
  console.log(patches.map((p) => `### ${p.id}. ${p.title}\n\nBefore:\n\n${fence(p.before)}\n\nAfter:\n\n${fence(p.after)}\n\nWhy: ${p.why}\n`).join('\n'));
  process.exit(0);
}
let src = fs.readFileSync(base, 'utf8');
if (count(src, patches[0].after) === 1 && count(src, patches[0].before) === 0) {
  // already patched: verify all
  const bad = patches.filter(p => count(src, p.after) !== 1);
  if (bad.length) { console.error('partially patched base; offending: ' + bad.map(p => p.id).join(',')); process.exit(1); }
  console.log('base already contains all ' + patches.length + ' patches');
  process.exit(0);
}
const before = src.length;
for (const p of patches) {
  const n = count(src, p.before);
  if (n !== 1) { console.error(`${p.id}: anchor found ${n} times`); process.exit(1); }
  src = src.replace(p.before, () => p.after);
}
if (args.includes('--check')) { console.log('all ' + patches.length + ' anchors unique'); process.exit(0); }
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, src);
console.log(`applied ${patches.length} patches: ${before} -> ${src.length} bytes (+${src.length - before})`);
