// Browser check: node tools/shot.mjs --name x [--q "auto=1"] [--wait 3] [--size 1280x720] [--eval file.js] [--steps n]
// Builds to a temp folder, serves it, opens Chrome (software GL), runs the optional async function body in the page
// (globals: __next), prints its result and page errors, writes shots/<name>.jpg. One at a time: takes a lock.
import { execFileSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { root, arg, takeLock, serve, findBrowser, CHROME_ARGS } from './lib.mjs';
const found = findBrowser(); if (found.missing) { console.log('SKIP:', found.missing); process.exit(0); }
await takeLock();
setTimeout(() => { console.log('TIMEOUT'); process.exit(1); }, 150000).unref();
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fnext-')); process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
execFileSync('node', [path.join(root, 'tools/build.mjs'), '--dev', '--out', dir], { stdio: 'inherit' });
const srv = await serve(dir);
const [w, h] = arg('size', '1280x720').split('x').map(Number), b = await found.chromium.launch({ executablePath: found.executablePath, args: CHROME_ARGS });
const p = await b.newPage({ viewport: { width: w, height: h } }); p.on('pageerror', (e) => console.log('PAGE ERROR', e.stack || e.message)); p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !/GPU stall|favicon|ERR_/.test(m.text())) console.log(m.type(), m.text().slice(0, 400)); });
await p.goto(`${srv.url}?${arg('q', '')}`); await p.waitForSelector('html[data-ready="1"]', { state: 'attached', timeout: 60000 }); await p.waitForTimeout(1000 * arg('wait', 2));
if (arg('eval')) console.log('eval:', JSON.stringify(await p.evaluate(`(async()=>{${fs.readFileSync(arg('eval'), 'utf8')}})()`)));
fs.mkdirSync(path.join(root, 'shots'), { recursive: true }); const f = path.join(root, 'shots', arg('name', 'shot') + '.jpg'); await p.screenshot({ path: f, type: 'jpeg', quality: 82 }); console.log(f); await b.close(); srv.close(); process.exit(0);
