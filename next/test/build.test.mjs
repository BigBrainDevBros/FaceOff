// The production build and the upload zip.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import zlib from 'node:zlib'; import vm from 'node:vm';
import { execFileSync } from 'node:child_process';
import { root } from '../tools/lib.mjs'; import { bundle, htmlSafe, BUDGET } from '../tools/bundle.mjs';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fnext-test-'));
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
const tool = (name, ...args) => execFileSync('node', [path.join(root, 'tools', name), ...args], { cwd: tmp, stdio: 'pipe' }).toString();

test('production bundle: deterministic, in budget, licensed, safe in HTML', async () => {
  const a = await bundle(), b = await bundle();
  assert.equal(a.js, b.js); assert.equal(a.html, b.html);
  assert.ok(a.bytes < BUDGET.fail, `${a.bytes} bytes`);
  new vm.Script(a.js);
  assert.doesNotMatch(a.js, /<\/script|<!--/i);
  for (const name of ['three', 'peerjs']) assert.ok(a.js.includes(`/*! ${name} `), `licence notice of ${name}`);
  assert.match(a.js, /not affiliated with Valve/);
  assert.equal(htmlSafe('x="</script><!--"'), 'x="<\\/script><\\!--"');
});

test('index.html has the icon, the preview text, the fallbacks and only relative paths', async () => {
  const { html } = await bundle();
  assert.match(html, /<script src="app\.js\?v=[0-9a-f]{10}">/);
  assert.match(html, /rel="icon" href="data:image\/svg\+xml,/);
  assert.match(html, /property="og:title" content="[^"]*\p{Script=Han}/u);
  assert.match(html, /property="og:description" content="[^"]*\p{Script=Han}/u);
  assert.match(html, /<noscript>[\s\S]*JavaScript[\s\S]*<\/noscript>/);
  assert.match(html, /WebGL2/); assert.match(html, /does not support WebGL2/);
  assert.doesNotMatch(html, /\b(src|href)\s*=\s*["'](\/|https?:)/);
});

test('build.mjs --check notices stale files', () => {
  const out = path.join(tmp, 'b');
  assert.throws(() => tool('build.mjs', '--check', '--out', out));
  tool('build.mjs', '--out', out);
  assert.match(tool('build.mjs', '--check', '--out', out), /up to date/);
  fs.appendFileSync(path.join(out, 'app.js'), ' ');
  assert.throws(() => tool('build.mjs', '--check', '--out', out));
});

test('zip.mjs packs exactly index.html and app.js, the same bytes every time', () => {
  tool('zip.mjs', '--out', 'a.zip'); tool('zip.mjs', '--out', 'b.zip');
  const z = fs.readFileSync(path.join(tmp, 'a.zip'));
  assert.ok(z.equals(fs.readFileSync(path.join(tmp, 'b.zip'))));
  const files = {};
  for (let p = 0; z.readUInt32LE(p) === 0x04034b50;) {
    const size = z.readUInt32LE(p + 18), n = z.readUInt16LE(p + 26), at = p + 30 + n + z.readUInt16LE(p + 28);
    const data = zlib.inflateRawSync(z.subarray(at, at + size));
    assert.equal(zlib.crc32(data), z.readUInt32LE(p + 14));
    files[z.subarray(p + 30, p + 30 + n).toString()] = data.toString();
    p = at + size;
  }
  assert.deepEqual(Object.keys(files).sort(), ['app.js', 'index.html']);
  assert.ok(files['index.html'].includes('app.js?v='));
});

test('the trial build is one file, has no account server in it and no way out to the first game', async () => {
  const { trialHtml } = await import('../tools/trial.mjs');
  for (const kind of ['file', 'page']) {
    const html = await trialHtml(kind);
    for (const bad of [/supabase/i, /faceoff\.auth\.v1/, /auth\/v1/, /href="\.\.\/"/, /src="app\.js/]) assert.ok(!bad.test(html), `${kind}: ${bad}`); // the message must not print the whole game
    assert.equal((html.match(/<\/script>/g) || []).length, 2);
  }
  assert.ok(/auth\/v1/.test((await bundle()).js)); // the real one keeps its accounts
});
