// The production bundle as data: used by build.mjs, zip.mjs and the tests. Nothing is written here.
import { build } from 'esbuild'; import { createHash } from 'node:crypto'; import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm'; import { root } from './lib.mjs';

export const BUDGET = { fail: 6 * 1024 * 1024, warn: 4 * 1024 * 1024 };
const LOADERS = { '.webp': 'dataurl', '.jpg': 'dataurl', '.png': 'dataurl', '.svg': 'text' };
const DISCLAIMER = 'FaceOff Next. Inspired by Counter-Strike 2; not affiliated with Valve. No Valve assets or code, nothing reverse engineered.';
const ALWAYS_LICENSED = ['three', 'peerjs'];

const packageOf = (input) => { const m = /(?:^|.*\/)node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input); return m && m[1]; };

function notice(name) {
  const dir = path.join(root, 'node_modules', name), pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const file = fs.readdirSync(dir).sort().find((f) => /^licen[cs]e/i.test(f));
  const text = file ? fs.readFileSync(path.join(dir, file), 'utf8') : `License: ${pkg.license}`;
  return `/*! ${name} ${pkg.version} (${pkg.license})\n${text.replace(/\r/g, '').replace(/\*\//g, '* /').trim()}\n*/`;
}

/** Makes the script safe to sit inside an HTML <script> element too. */
export const htmlSafe = (js) => js.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');

// a trial build takes src/trial/account.js for every import of the account module; plain constants let the minifier drop what a trial has not (see src/trial/trial.js)
const trialParts = (kind) => ({ name: 'trial', setup(b) {
  b.onResolve({ filter: /account\/account\.js$/ }, () => ({ path: path.join(root, 'src/trial/account.js') }));
  b.onLoad({ filter: /trial[\\/]trial\.js$/ }, () => ({ contents: `export const TRIAL = true; export const ROOMS = ${kind !== 'page'};` }));
} });

export async function bundle({ dev = false, trial = '' } = {}) {
  const r = await build({ absWorkingDir: root, entryPoints: ['src/app.js'], bundle: true, format: 'iife', target: 'es2022', minify: !dev, sourcemap: false, legalComments: 'none', charset: 'utf8', outfile: 'app.js', write: false, metafile: true, loader: LOADERS, logLevel: 'error', ...(trial ? { plugins: [trialParts(trial)] } : {}) });
  const used = new Set(ALWAYS_LICENSED); for (const i of Object.keys(r.metafile.inputs)) { const p = packageOf(i); if (p) used.add(p); }
  const banner = [`/*! ${DISCLAIMER} */`, ...[...used].sort().map(notice)].join('\n');
  const js = htmlSafe(`${banner}\n${r.outputFiles[0].text}`);
  new vm.Script(js, { filename: 'app.js' }); // the escapes above must not break the script
  const template = fs.readFileSync(path.join(root, 'tools/template.html'), 'utf8').replace(/\r/g, '');
  const html = template.replaceAll('__HASH__', createHash('sha256').update(js).digest('hex').slice(0, 10));
  const bytes = Buffer.byteLength(js) + Buffer.byteLength(html);
  return { js, html, bytes, meta: r.metafile };
}

/** [[module, bytes]] largest first: src/<folder or file>, or a package name. */
export function sizeByModule(meta) {
  const sum = new Map();
  for (const [file, v] of Object.entries(meta.outputs['app.js'].inputs)) {
    const key = packageOf(file) || file.split('/').slice(0, 2).join('/');
    sum.set(key, (sum.get(key) || 0) + v.bytesInOutput);
  }
  return [...sum].sort((a, b) => b[1] - a[1]);
}
