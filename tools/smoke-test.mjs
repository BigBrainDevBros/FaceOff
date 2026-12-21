#!/usr/bin/env node
/** @module tools/smoke-test.mjs — Smoke Test module. */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

// --- Constants & State ---
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let passed = 0;

// --- Internal Helpers ---
function check(name, fn) {
  fn();
  passed += 1;
}

// --- Module Execution ---
check('index.html entrypoint and deferred pack loader', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(html.includes('viewport-fit=cover'), 'Missing viewport-fit=cover in index.html');
  for (const script of ['assets/pack-00.js', 'assets/pack-01.js', 'assets/pack-02.js', 'assets/boot.js']) {
    const re = new RegExp(`<script[^>]*src=["']${script}["'][^>]*defer|<script[^>]*defer[^>]*src=["']${script}["']`, 'i');
    assert.ok(re.test(html), `Expected deferred script tag for ${script}`);
  }
  assert.equal(/<script\b[^>]*\bsrc\s*=\s*["']https?:\/\//i.test(html), false, 'Unexpected external script CDN in index.html');
});

check('shipped runtime packs exist and are non-empty', () => {
  for (const rel of ['assets/boot.js', 'assets/pack-00.js', 'assets/pack-01.js', 'assets/pack-02.js', 'assets/zombie-pack.js']) {
    const stat = fs.statSync(path.join(root, rel));
    assert.ok(stat.size > 1024, `Expected ${rel} > 1 KB, got ${stat.size}`);
  }
});

check('src/meta/manifest.json entries exist and parse cleanly', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/meta/manifest.json'), 'utf8'));
  assert.ok(Array.isArray(manifest.files) && manifest.files.length >= 20, 'Unexpected meta manifest file count');
  for (const file of manifest.files) {
    assert.equal(file, file.toLowerCase(), `Non-lowercase meta file: ${file}`);
    const full = path.join(root, 'src/meta', file);
    const code = fs.readFileSync(full, 'utf8');
    new vm.Script(code, { filename: `src/meta/${file}` });
  }
});

check('src/zombie/manifest.json entries exist and parse cleanly', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'src/zombie/manifest.json'), 'utf8'));
  for (const rel of Object.values(manifest.json || {})) {
    assert.equal(rel, rel.toLowerCase(), `Non-lowercase zombie JSON: ${rel}`);
    JSON.parse(fs.readFileSync(path.join(root, 'src/zombie', rel), 'utf8'));
  }
  for (const group of ['sim', 'client']) {
    const list = manifest[group] || [];
    assert.ok(list.length > 0, `Empty zombie manifest group: ${group}`);
    for (const rel of list) {
      assert.equal(rel, rel.toLowerCase(), `Non-lowercase zombie script: ${rel}`);
      const code = fs.readFileSync(path.join(root, 'src/zombie', rel), 'utf8');
      new vm.Script(code, { filename: `src/zombie/${rel}` });
    }
  }
});

check('bilingual readme parity and version sync', () => {
  for (const rel of ['readme.md', 'readme.zh-cn.md']) {
    const txt = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.ok(txt.includes('V10.1'), `Missing V10.1 version badge in ${rel}`);
    assert.equal(/[\u{1F300}-\u{1FAFF}]/u.test(txt), false, `Found emoji in ${rel}`);
  }
});

console.log(`smoke-test: ${passed}/${passed} passed`);
