// Turns a map definition into merged, dressed and lit geometry. buildMapView keeps the result, so the menu backdrop
// and every match on the same map share one build.
import * as THREE from 'three';
import { toBuffer } from './geometry.js';
import { buildGeometry, meshesOf } from './mapgeo.js';
import { createMaterials } from './materials.js';
import { createBake } from './bake.js';
import { lookOf } from './look.js';

export function buildMapView(map, renderer) {
  const cache = renderer.views || (renderer.views = new Map()); let v = cache.get(map); if (!v) { v = create(map, renderer); cache.set(map, v); }
  v.show(); return v;
}
function create(map, R) {
  const t0 = performance.now(), mats = createMaterials(R, map), geo = buildGeometry(map), /* materials first: they lay out the sign atlas */ group = new THREE.Group(), meshes = []; group.name = 'map'; let tris = 0;
  for (const { batch, look, far } of meshesOf(geo)) {
    const contact = look === 'contact', geom = toBuffer(batch), mesh = new THREE.Mesh(geom, contact ? mats.contact : mats.M[look] || mats.M.stone); mesh.name = look; mesh.matrixAutoUpdate = false; mesh.userData.box = geom.boundingBox; tris += batch.idx.length / 3; group.add(mesh);
    if (contact) mesh.renderOrder = 1; else mesh.receiveShadow = !far && look !== 'glow';
    if (far) { const L = geom.attributes.aLight.array; for (let i = 0; i < L.length; i += 4) { L[i] = 74; L[i + 1] = 72; L[i + 2] = 68; L[i + 3] = 215; } }
    else if (!contact) { meshes.push({ mesh, look, batch: { smp: batch.smp, count: batch.pos.length / 3 } }); if (look !== 'glow' && look !== 'sign') { mesh.layers.enable(2); if (look !== 'leaf') mesh.layers.enable(3); mesh.castShadow = true; } }
  }
  const buildMs = performance.now() - t0, k = map.sun.intensity / Math.PI, col = new THREE.Color(map.sun.color); let bake = null, users = 0, dead = false;
  const view = { group, map, ready: false, stats: { buildMs: Math.round(buildMs), triangles: tris, meshes: group.children.length, bakeMs: 0 }, get probe() { return bake && bake.probe.sample ? bake.probe : null; }, lamps: geo.lamps,
    setLow(low) { mats.setLow(low); },
    show() { users++; if (!dead && !group.parent) { R.scene.add(group); R.mapShown(view); } }, update() {}, onEvent() {},
    // called by the renderer once per frame until the light is ready
    prepare(n) { if (view.ready || !view.loaded) return; const t = performance.now(); if (!bake) { bake = createBake(R.gl, R.scene, map, meshes, geo.lamps, geo.solid, [col.r * k, col.g * k, col.b * k], lookOf(map).env); view.stats.vertices = bake.vertices; } if (bake.step(n)) { view.ready = true; } view.stats.bakeMs = Math.round(view.stats.bakeMs + performance.now() - t); },
    dispose() { users = Math.max(0, users - 1); if (!users) { R.scene.remove(group); R.mapShown(null); } },
    destroy() { dead = true; R.scene.remove(group); for (const m of group.children) m.geometry.dispose(); mats.dispose(); } };
  group.visible = false; mats.ready.then(() => { view.loaded = true; group.visible = true; R.shadowsDirty(); });
  return view;
}
