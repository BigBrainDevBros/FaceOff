#!/usr/bin/env node
// Applies tools/bundle-patches.js to a base game.js.
// usage: node tools/apply-patches.js [--base build/base/game.js] [--out build/unpacked/assets/game.js] [--check]
//   --check  only verify that every patch is either applicable (`before` occurs once) or already present
// Base = any assets/game.js that contains P1-P10 (unpack the packs with tools/pack.py unpack); patches
// that are already in the base are skipped, so the script can be re-run on the current game.js.
// A patch marked `reworked: true` in tools/bundle-patches.js is one whose hook was later rewritten
// inside the bundle by another change (its text here is historical); it is skipped when neither
// form is found.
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
const before = src.length;
let applied = 0, present = 0;
const reworked = [];
for (const p of patches) {
  const nb = count(src, p.before), na = count(src, p.after);
  if (na === 1) { present++; continue; } // already in the base (an `after` may contain its `before`)
  // a later patch may have changed this patch's text (P37 edits the function P35 adds): `marker` is a
  // piece of the patched form that stays, so the patch is not applied a second time
  if (p.marker && count(src, p.marker) >= 1) { present++; continue; }
  if (nb === 0 && na === 0 && p.reworked) { reworked.push(p.id); continue; } // hook rewritten by a later bundle change
  if (nb !== 1) { console.error(`${p.id}: anchor found ${nb} times (patched form found ${na} times)`); process.exit(1); }
  src = src.replace(p.before, () => p.after);
  applied++;
}
if (args.includes('--check')) { console.log('all ' + patches.length + ' anchors unique'); process.exit(0); }
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, src);
console.log(`applied ${applied} patches (${present} already present${reworked.length ? ', reworked upstream: ' + reworked.join(' ') : ''}): ${before} -> ${src.length} bytes (+${src.length - before})`);
