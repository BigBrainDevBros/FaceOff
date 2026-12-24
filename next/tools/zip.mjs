// node tools/zip.mjs --out file.zip : stand-alone upload for a static host (Bilibili Toy): index.html + app.js only,
// relative paths, so it works under any path and inside an iframe. Same input gives the same bytes.
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib'; import { fileURLToPath } from 'node:url';
import { arg } from './lib.mjs'; import { bundle, BUDGET } from './bundle.mjs';

export function zip(entries) { // [[name, string|Buffer]]
  const parts = [], central = []; let off = 0;
  const DATE = 0x21, TIME = 0; // 1980-01-01, fixed for determinism
  for (const [name, data] of entries) {
    const raw = Buffer.from(data), packed = zlib.deflateRawSync(raw, { level: 9 }), n = Buffer.from(name), crc = zlib.crc32(raw);
    const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(8, 8); head.writeUInt16LE(TIME, 10); head.writeUInt16LE(DATE, 12); head.writeUInt32LE(crc, 14); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(raw.length, 22); head.writeUInt16LE(n.length, 26);
    const dir = Buffer.alloc(46); dir.writeUInt32LE(0x02014b50, 0); dir.writeUInt16LE(20, 4); dir.writeUInt16LE(20, 6); dir.writeUInt16LE(8, 10); dir.writeUInt16LE(TIME, 12); dir.writeUInt16LE(DATE, 14); dir.writeUInt32LE(crc, 16); dir.writeUInt32LE(packed.length, 20); dir.writeUInt32LE(raw.length, 24); dir.writeUInt16LE(n.length, 28); dir.writeUInt32LE(off, 42);
    parts.push(head, n, packed); central.push(dir, n); off += head.length + n.length + packed.length;
  }
  const cd = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = arg('out'); if (!out) { console.error('usage: node tools/zip.mjs --out file.zip'); process.exit(2); }
  const { js, html, bytes } = await bundle();
  if (bytes > BUDGET.fail) { console.error('bundle is over the size budget'); process.exit(1); }
  const absolute = /\b(?:src|href)\s*=\s*["']\/(?!\/)/.exec(html); if (absolute) { console.error('index.html uses an absolute path:', absolute[0]); process.exit(1); }
  const z = zip([['index.html', html], ['app.js', js]]);
  fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, z);
  console.log(`${out}: ${(z.length / 1024).toFixed(0)} KB (index.html + app.js, ${(bytes / 1024).toFixed(0)} KB unpacked)`);
}
