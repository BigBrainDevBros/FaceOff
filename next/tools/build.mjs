// node tools/build.mjs [--out dir] [--dev] [--check] [--report]  ->  <out>/index.html + <out>/app.js (default: next/)
// --check writes nothing and fails if the files in <out> differ from a fresh production build.
import fs from 'node:fs'; import path from 'node:path';
import { root, arg, flag } from './lib.mjs'; import { bundle, sizeByModule, BUDGET } from './bundle.mjs';

const out = arg('out') ? path.resolve(arg('out')) : root, check = flag('check'), dev = flag('dev') && !check;
const { js, html, bytes, meta } = await bundle({ dev });
const kb = (n) => `${(n / 1024).toFixed(0)} KB`;

if (flag('report')) { console.log('size in app.js by module'); for (const [name, n] of sizeByModule(meta)) console.log(`  ${kb(n).padStart(8)}  ${name}`); }
if (!dev && bytes > BUDGET.fail) { console.error(`bundle ${kb(bytes)} is over the budget of ${kb(BUDGET.fail)}`); process.exit(1); }
if (!dev && bytes > BUDGET.warn) console.warn(`warning: bundle ${kb(bytes)} is over ${kb(BUDGET.warn)} (budget ${kb(BUDGET.fail)})`);

const files = [['app.js', js], ['index.html', html]];
if (check) {
  const stale = files.filter(([n, text]) => { try { return fs.readFileSync(path.join(out, n), 'utf8') !== text; } catch { return true; } }).map(([n]) => n);
  if (stale.length) { console.error(`out of date in ${out}: ${stale.join(', ')} (run: node tools/build.mjs)`); process.exit(1); }
  console.log(`up to date: app.js ${kb(Buffer.byteLength(js))}`);
} else {
  fs.mkdirSync(out, { recursive: true });
  for (const [n, text] of files) fs.writeFileSync(path.join(out, n), text);
  console.log(`built ${out}: app.js ${(Buffer.byteLength(js) / 1024).toFixed(0)} KB`);
}
