// Shared by shot.mjs and smoke.mjs: paths, args, the one-browser-at-a-time lock, a tiny static server, finding a browser.
import http from 'node:http'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i < 0 ? d : process.argv[i + 1]; };
export const flag = (k) => process.argv.includes('--' + k);

/** Waits until no other browser run holds the lock; released on exit. */
export async function takeLock() {
  const lock = path.join(os.tmpdir(), 'faceoff-next-shot.lock');
  for (;;) {
    try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); break; } catch {
      try { process.kill(+fs.readFileSync(lock, 'utf8'), 0); } catch { try { fs.unlinkSync(lock); } catch {} }
      await new Promise((r) => setTimeout(r, 700));
    }
  }
  process.on('exit', () => { try { if (+fs.readFileSync(lock, 'utf8') === process.pid) fs.unlinkSync(lock); } catch {} });
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(1));
}

/** Serves the files of one flat folder on 127.0.0.1, whatever the path prefix. */
export async function serve(dir) {
  const srv = http.createServer((q, r) => {
    const f = path.join(dir, path.basename(new URL(q.url, 'http://x').pathname) || 'index.html');
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) { r.writeHead(404); return r.end(); }
    r.writeHead(200, { 'content-type': f.endsWith('.js') ? 'text/javascript; charset=utf-8' : 'text/html; charset=utf-8' }); r.end(fs.readFileSync(f));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${srv.address().port}/`, close: () => srv.close() };
}

/** { chromium, executablePath } or { missing: reason }. Overrides: PLAYWRIGHT (module), CHROME (executable). */
export function findBrowser() {
  const require = createRequire(import.meta.url);
  const mods = process.env.PLAYWRIGHT ? [process.env.PLAYWRIGHT] : ['/opt/npm-tools/node_modules/playwright', 'playwright', 'playwright-core'];
  let chromium = null;
  for (const m of mods) { try { ({ chromium } = require(m)); if (chromium) break; } catch {} }
  if (!chromium) return { missing: 'playwright not found (set PLAYWRIGHT)' };
  const bins = process.env.CHROME ? [process.env.CHROME] : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  let executablePath = bins.find((b) => fs.existsSync(b));
  if (!executablePath) { try { const p = chromium.executablePath(); if (fs.existsSync(p)) executablePath = p; } catch {} }
  return executablePath ? { chromium, executablePath } : { missing: 'no Chrome or Chromium found (set CHROME)' };
}

export const CHROME_ARGS = ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio', '--disable-background-networking', '--autoplay-policy=no-user-gesture-required'];
