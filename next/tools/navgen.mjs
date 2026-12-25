// node tools/navgen.mjs <map>  ->  rewrites src/maps/<map>.nav.js from its hand-placed seeds. Run after changing a map.
import fs from 'node:fs';
import { buildNav } from '../src/maps/navgen.js';

const id = process.argv[2] || 'yard'; if (!/^[a-z0-9]+$/.test(id)) throw new Error('map id expected');
const file = new URL(`../src/maps/${id}.nav.js`, import.meta.url), old = await import(file), map = (await import(`../src/maps/${id}.js`)).default;
const r = buildNav(map, old.NAV_SEEDS), J = JSON.stringify, rows = (a, n) => a.reduce((s, v, i) => s + (i % n ? ' ' : '\n  ') + J(v) + ',', '');
fs.writeFileSync(file, `// Seeds are placed by hand; nodes and links are generated from them by tools/navgen.mjs.\nexport const NAV_SEEDS = [${rows(old.NAV_SEEDS, 10)}\n];\nexport const NAV_NODES = [${rows(r.nodes, 10)}\n];\nexport const NAV_LINKS = [${rows(r.links, 12)}\n];\n`);
console.log(`${id}: ${r.nodes.length} nodes, ${r.links.length} links`);
