// Browser smoke run of the production build: node tools/smoke.mjs [--seconds 20] [--size 960x540] [--q "auto=1"]
// Loads it, plays a bot match, starts and leaves 3 matches, and fails on page errors, a blank scene or leaks.
// Skips (exit 0) when there is no browser. Overrides: PLAYWRIGHT, CHROME, SMOKE_SECONDS.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { arg, takeLock, serve, findBrowser, CHROME_ARGS } from './lib.mjs'; import { bundle } from './bundle.mjs';

const found = findBrowser(); if (found.missing) { console.log('SKIP:', found.missing); process.exit(0); }
const seconds = +arg('seconds', process.env.SMOKE_SECONDS || 20), [width, height] = arg('size', '960x540').split('x').map(Number);
const LIMITS = { drawCalls: 1500, triangles: 3e6, heapGrowthMB: 30, geometries: 60, textures: 20, domNodes: 200 };
await takeLock();
setTimeout(() => { console.log('FAIL: timeout'); process.exit(1); }, (seconds + 200) * 1000).unref();

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fnext-smoke-')); process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
const { js, html } = await bundle(); fs.writeFileSync(path.join(dir, 'app.js'), js); fs.writeFileSync(path.join(dir, 'index.html'), html);
const srv = await serve(dir), browser = await found.chromium.launch({ executablePath: found.executablePath, args: CHROME_ARGS });
const fails = [], errors = [];
try {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => errors.push(e.stack || e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/GPU stall/.test(m.text())) errors.push(m.text().slice(0, 300)); });
  // headless has no real pointer lock: pretend the canvas holds it so that mouse buttons reach the game
  await page.addInitScript(() => { let el = null; Object.defineProperty(Document.prototype, 'pointerLockElement', { get: () => el }); Element.prototype.requestPointerLock = function () { el = this; document.dispatchEvent(new Event('pointerlockchange')); return Promise.resolve(); }; Document.prototype.exitPointerLock = () => { el = null; document.dispatchEvent(new Event('pointerlockchange')); }; });
  await page.goto(`${srv.url}?${arg('q', 'auto=1')}`);
  await page.waitForSelector('html[data-ready="1"]', { state: 'attached', timeout: 60000 });
  await page.waitForFunction(() => globalThis.__next?.game?.ctx, null, { timeout: 60000 });
  const cdp = await page.context().newCDPSession(page);
  const heapMB = async () => { await cdp.send('HeapProfiler.collectGarbage'); return (await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576; };

  // play: walk, turn, jump, shoot, reload, switch weapons
  const moves = ['KeyW', 'KeyA', 'KeyW', 'KeyD', 'KeyS'];
  const until = Date.now() + seconds * 1000;
  for (let i = 0; Date.now() < until; i++) {
    const key = moves[i % moves.length];
    await page.keyboard.down(key);
    await page.evaluate((i) => { __next.input.yaw += Math.sin(i) * 0.7; dispatchEvent(new MouseEvent('mousedown', { button: 0 })); }, i);
    await page.waitForTimeout(350);
    await page.evaluate(() => dispatchEvent(new MouseEvent('mouseup', { button: 0 })));
    await page.keyboard.press(['KeyR', 'Digit3', 'Digit2', 'Digit1', 'Space', 'Digit4'][i % 6]);
    await page.waitForTimeout(350);
    await page.keyboard.up(key);
  }
  // counts for one whole frame (every render pass of it)
  const frame = await page.evaluate(() => new Promise((done) => {
    const info = __next.renderer.gl.info; info.autoReset = false;
    requestAnimationFrame(() => { info.reset(); requestAnimationFrame(() => { const r = { calls: info.render.calls, triangles: info.render.triangles }; info.autoReset = true; done(r); }); });
  }));
  console.log(`frame: ${frame.calls} draw calls, ${frame.triangles} triangles`);
  if (!frame.calls || !frame.triangles) fails.push('nothing was drawn');
  if (frame.calls > LIMITS.drawCalls) fails.push(`draw calls ${frame.calls} > ${LIMITS.drawCalls}`);
  if (frame.triangles > LIMITS.triangles) fails.push(`triangles ${frame.triangles} > ${LIMITS.triangles}`);

  const count = () => page.evaluate(() => ({ ...__next.renderer.gl.info.memory, domNodes: document.getElementsByTagName('*').length }));
  const cycle = async () => {
    await page.evaluate(async () => { await __next.app.start({ mode: 'bots', level: 1 }); });
    await page.waitForTimeout(2500);
    await page.evaluate(() => __next.app.leave());
    await page.waitForTimeout(400);
  };
  await page.evaluate(() => __next.app.leave()); await cycle(); // warm caches before the first reading
  const heap0 = await heapMB(), mem0 = await count();
  for (let i = 0; i < 3; i++) await cycle();
  const heap1 = await heapMB(), mem1 = await count();
  console.log(`heap ${heap0.toFixed(1)} -> ${heap1.toFixed(1)} MB over 3 matches; geometries ${mem0.geometries} -> ${mem1.geometries}, textures ${mem0.textures} -> ${mem1.textures}, DOM nodes ${mem0.domNodes} -> ${mem1.domNodes}`);
  if (heap1 - heap0 > LIMITS.heapGrowthMB) fails.push(`heap grew ${(heap1 - heap0).toFixed(1)} MB`);
  for (const k of ['geometries', 'textures', 'domNodes']) if (mem1[k] - mem0[k] > LIMITS[k]) fails.push(`${k} grew by ${mem1[k] - mem0[k]}`);
} catch (e) { fails.push(e.stack || String(e)); }
await browser.close(); srv.close();
for (const e of [...new Set(errors)].slice(0, 10)) console.log('PAGE ERROR', e);
if (errors.length) fails.push(`${errors.length} page errors`);
for (const f of fails) console.log('FAIL', f);
if (!fails.length) console.log('OK');
process.exit(fails.length ? 1 : 0);
