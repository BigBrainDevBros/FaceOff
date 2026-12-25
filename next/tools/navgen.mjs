// node tools/navgen.mjs <map>  ->  rewrites src/maps/<map>.nav.js: walking graph, routes and cover around the zones.
// Seeds are placed by hand in that file, routes in the map itself (`routes[].via`). Run it after changing a map.
import fs from 'node:fs';
import { buildNav, buildRoute, buildCover } from '../src/maps/navgen.js';
import { createWorld } from '../src/sim/world.js';

const id = process.argv[2] || 'yard'; if (!/^[a-z0-9]+$/.test(id)) throw new Error('map id expected');
const file = new URL(`../src/maps/${id}.nav.js`, import.meta.url);
if (!fs.existsSync(file)) fs.writeFileSync(file, 'export const NAV_SEEDS = [];\nexport const NAV_NODES = [];\nexport const NAV_LINKS = [];\nexport const NAV_ROUTES = {};\nexport const NAV_COVER = [];\n');
const old = await import(file), map = (await import(`../src/maps/${id}.js`)).default, world = createWorld(map);
const r = buildNav(map, old.NAV_SEEDS), J = JSON.stringify, rows = (a, n) => a.reduce((s, v, i) => s + (i % n ? ' ' : '\n  ') + J(v) + ',', '');
const routes = Object.fromEntries((map.routes || []).map((q) => [q.id, buildRoute(map, q.via)])), cover = (map.zones || []).flatMap((z) => buildCover(map, world, z));
fs.writeFileSync(file, `// Seeds are placed by hand; everything else is generated from the map by tools/navgen.mjs.\nexport const NAV_SEEDS = [${rows(old.NAV_SEEDS, 10)}\n];\nexport const NAV_NODES = [${rows(r.nodes, 10)}\n];\nexport const NAV_LINKS = [${rows(r.links, 12)}\n];\nexport const NAV_ROUTES = {${Object.entries(routes).map(([k, v]) => `\n  ${k}: ${J(v)},`).join('')}\n};\nexport const NAV_COVER = [${rows(cover, 2)}\n];\n`);
console.log(`${id}: ${r.nodes.length} nodes, ${r.links.length} links; routes ${Object.entries(routes).map(([k, v]) => `${k} ${v.length} points ${Math.round(v.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - v[i - 1][0], p[2] - v[i - 1][2]) : 0), 0))}`).join(', ')}; cover ${(map.zones || []).map((z) => `${z.id} ${[0, 1].map((s) => cover.filter((c) => c.zone === z.id && c.side === s).length).join('+')}`).join(', ')}`);
if (r.dropped.length) console.log('  left out, no way there and back:', J(r.dropped));
