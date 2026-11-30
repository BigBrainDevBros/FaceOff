#!/usr/bin/env node
// Triangle counts and bounds of the hand-built zombie-mode models
// (src/zombie/client/modelkit.js). With --obj DIR it also writes one .obj per
// model (vertex colours as "v x y z r g b") for a look in any mesh viewer.
// usage: node tools/zombie-models.js [--obj DIR] [--check]
//   --check  exit 1 if a model is over its triangle budget or has bad numbers
const fs = require('fs'), path = require('path');
require('../src/zombie/client/modelkit.js');
const kit = globalThis._foZ.modelkit;
const args = process.argv.slice(2);
const objDir = args.includes('--obj') ? args[args.indexOf('--obj') + 1] : null;
const BUDGET = { negev: 3000, p90: 3000, nova: 3000, elite: 3000, decoy: 700, molotov: 700 };
let bad = 0;
for (const id of kit.ids) {
  const m = kit.build(id), parts = [m.main].concat(m.irons ? [m.irons] : []);
  const tris = parts.reduce((s, p) => s + p.tris, 0);
  const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  let finite = true;
  for (const p of parts) for (let i = 0; i < p.position.length; i++) {
    const v = p.position[i], k = i % 3;
    if (!Number.isFinite(v)) finite = false;
    if (v < mn[k]) mn[k] = v; if (v > mx[k]) mx[k] = v;
  }
  const over = tris > BUDGET[id];
  if (over || !finite) bad++;
  console.log(`${id.padEnd(8)} ${String(tris).padStart(5)} tris (budget ${BUDGET[id]})  x ${mn[0].toFixed(3)}..${mx[0].toFixed(3)}  y ${mn[1].toFixed(3)}..${mx[1].toFixed(3)}  z ${mn[2].toFixed(3)}..${mx[2].toFixed(3)}  icon ${kit.icon(id) ? 'yes' : 'no'}${over ? '  OVER BUDGET' : ''}${finite ? '' : '  NON-FINITE VERTEX'}`);
  if (objDir) {
    fs.mkdirSync(objDir, { recursive: true });
    const out = [];
    let base = 0;
    for (const p of parts) {
      const n = p.position.length / 3;
      for (let i = 0; i < n; i++) out.push(`v ${p.position[i * 3]} ${p.position[i * 3 + 1]} ${p.position[i * 3 + 2]} ${p.color[i * 3].toFixed(4)} ${p.color[i * 3 + 1].toFixed(4)} ${p.color[i * 3 + 2].toFixed(4)}`);
      for (let i = 0; i < n; i += 3) out.push(`f ${base + i + 1} ${base + i + 2} ${base + i + 3}`);
      base += n;
    }
    fs.writeFileSync(path.join(objDir, id + '.obj'), out.join('\n') + '\n');
  }
}
if (args.includes('--check') && bad) { console.error(bad + ' model(s) failed the check'); process.exit(1); }
