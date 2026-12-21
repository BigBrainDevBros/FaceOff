#!/usr/bin/env node
/** @module tools/apply-patches.js — Apply Patches module. */

const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const base = opt('--base', 'build/base/game.js'), out = opt('--out', 'build/unpacked/assets/game.js');
const patches = require('./bundle-patches.js');
const count = (s, sub) => s.split(sub).length - 1;
if (args.includes('--doc')) {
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
  if (na === 1) { present++; continue; }
  if (nb === 0 && na === 0 && p.reworked) { reworked.push(p.id); continue; }
  if (nb !== 1) { console.error(`${p.id}: anchor found ${nb} times (patched form found ${na} times)`); process.exit(1); }
  src = src.replace(p.before, () => p.after);
  applied++;
}
if (args.includes('--check')) { console.log('all ' + patches.length + ' anchors unique'); process.exit(0); }
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, src);
console.log(`applied ${applied} patches (${present} already present${reworked.length ? ', reworked upstream: ' + reworked.join(' ') : ''}): ${before} -> ${src.length} bytes (+${src.length - before})`);
