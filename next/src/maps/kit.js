// Small building kit for maps. Pure data: runs in Node and in the browser.
//
// A map is brushes (collision AND the big visible shapes) plus props (visible dressing only, never collision).
// Extra brush fields understood by src/render/mapview.js, ignored by the simulation:
//   look   surface family (see SURFACE); decides the picture, while `mat` decides sound, penetration and decals
//   tint   '#rrggbb' multiplied into the surface
//   model  draw a fitted model instead of plain faces ('crate', 'container', 'truck', ...); same outer size as the brush
//   hide   collision only (for instance the ramp under visible stairs)
//   bevel  chamfer of the edges in units
// Players-only volumes use clip:true and are never drawn.
export const SURFACE = {
  stucco: 'plaster', stone: 'concrete', conc: 'concrete', brick: 'brick', flag: 'concrete', sett: 'concrete', asphalt: 'concrete',
  wood: 'wood', planks: 'wood', paint: 'metal', plate: 'metal', roof: 'tile', tile: 'tile', glass: 'glass', dirt: 'dirt', sand: 'sand', snow: 'sand', grate: 'grate', fabric: 'wood',
};
const YAW = { '+z': 0, '-z': Math.PI, '+x': Math.PI / 2, '-x': -Math.PI / 2 };

export function createKit() {
  const brushes = [], props = [];
  const K = {
    brushes, props,
    // box(x0,x1, y0,y1, z0,z1, look, tint, options): min/max pairs per axis, easy to read next to a floor plan
    box(x0, x1, y0, y1, z0, z1, look, tint = '#ffffff', o = {}) {
      const b = { type: 'box', min: [x0, y0, z0], max: [x1, y1, z1], mat: o.mat || SURFACE[look], look, tint, ...o }; brushes.push(b); return b;
    },
    ramp(x0, x1, y0, y1, z0, z1, dir, look, tint = '#ffffff', o = {}) {
      const b = { type: 'ramp', min: [x0, y0, z0], max: [x1, y1, z1], dir, mat: o.mat || SURFACE[look], look, tint, ...o }; brushes.push(b); return b;
    },
    clip(x0, x1, y0, y1, z0, z1) { const b = { type: 'box', min: [x0, y0, z0], max: [x1, y1, z1], mat: 'concrete', clip: true }; brushes.push(b); return b; },
    // upright prism from a convex outline [[x,z]...]; planes satisfy n.p <= d inside
    prism(outline, y0, y1, look, tint = '#ffffff', o = {}) {
      let area = 0; for (let i = 0; i < outline.length; i++) { const a = outline[i], c = outline[(i + 1) % outline.length]; area += a[0] * c[1] - c[0] * a[1]; }
      const pts = area < 0 ? outline.slice().reverse() : outline, planes = [[0, 1, 0, y1], [0, -1, 0, -y0]], verts = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], c = pts[(i + 1) % pts.length], l = Math.hypot(c[0] - a[0], c[1] - a[1]), nx = (c[1] - a[1]) / l, nz = -(c[0] - a[0]) / l;
        planes.push([nx, 0, nz, nx * a[0] + nz * a[1]]); verts.push([a[0], y0, a[1]], [a[0], y1, a[1]]);
      }
      const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
      const b = { type: 'convex', planes, verts, min: [Math.min(...xs), y0, Math.min(...zs)], max: [Math.max(...xs), y1, Math.max(...zs)], mat: o.mat || SURFACE[look], look, tint, ...o }; brushes.push(b); return b;
    },
    ngon(cx, cz, r, n, y0, y1, look, tint, o) { const p = []; for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n) * 2 * Math.PI; p.push([cx + Math.cos(a) * r / Math.cos(Math.PI / n), cz + Math.sin(a) * r / Math.cos(Math.PI / n)].map((v) => Math.round(v * 100) / 100)); } return K.prism(p, y0, y1, look, tint, o); },
    // heap or boulder: like ngon but leaning in, r at the foot and top at the head. `rough` moves the corners in and out (0..1)
    mound(cx, cz, r, top, n, y0, y1, look, tint = '#ffffff', o = {}) {
      const planes = [[0, 1, 0, y1], [0, -1, 0, -y0]], foot = [], k = top / r, { rough = 0, turn = 0, wide = 1, ...rest } = o, at = (v) => Math.round(v * 100) / 100;
      for (let i = 0; i < n; i++) { const a = ((i + 0.5) / n) * 2 * Math.PI + turn, q = r * (1 - rough * (0.5 + 0.5 * Math.sin(i * 12.9898 + cx * 0.7 + cz * 0.3)) * 0.35); foot.push([Math.cos(a) * q * wide, Math.sin(a) * q]); }
      const verts = foot.flatMap(([x, z]) => [[at(cx + x), y0, at(cz + z)], [at(cx + x * k), y1, at(cz + z * k)]]);
      for (let i = 0; i < n; i++) { // the face through two corners at the foot and one at the head
        const a = verts[i * 2], b = verts[((i + 1) % n) * 2], c = verts[i * 2 + 1], u = b.map((v, j) => v - a[j]), w = c.map((v, j) => v - a[j]); let m = [u[2] * w[1] - u[1] * w[2], u[0] * w[2] - u[2] * w[0], u[1] * w[0] - u[0] * w[1]]; const l = Math.hypot(...m), s = m[0] * (a[0] + b[0] - 2 * cx) + m[2] * (a[2] + b[2] - 2 * cz) < 0 ? -l : l; m = m.map((v) => v / s);
        planes.push([...m, Math.max(...verts.map((v) => v[0] * m[0] + v[1] * m[1] + v[2] * m[2]))]);
      }
      const side = (j, f) => f(...verts.map((v) => v[j])), b = { type: 'convex', planes, verts, slope: true, min: [side(0, Math.min), y0, side(2, Math.min)], max: [side(0, Math.max), y1, side(2, Math.max)], mat: rest.mat || SURFACE[look], look, tint, ...rest }; brushes.push(b); return b;
    },
    // visible stairs (8 high, 12 deep) over a smooth ramp collider
    stairs(x0, x1, y0, y1, z0, z1, dir, tint) { K.ramp(x0, x1, y0, y1, z0, z1, dir, 'stone', tint, { hide: true }); props.push({ kind: 'stairs', min: [x0, y0, z0], max: [x1, y1, z1], dir, tint }); },
    prop(kind, x, y, z, face = 0, o = {}) { const p = { kind, pos: [x, y, z], yaw: typeof face === 'string' ? YAW[face] : face, scale: 1, ...o }; props.push(p); return p; },
    // Dressing for one wall. face: which way it looks; at: its plane; a0..a1: extent along the wall; gaps: openings [from,to] without base strip.
    facade(face, at, a0, a1, y0, y1, o = {}) {
      const { gaps = [], base = 16, baseTint = '#a59c8c', cornice = true, floors = [], pipe = [], course = [], trim = '#d9cdb4' } = o;
      const put = (kind, a, y, extra) => (face[1] === 'x' ? K.prop(kind, at, y, a, face, extra) : K.prop(kind, a, y, at, face, extra));
      if (base) { let s = a0; for (const g of [...gaps, [a1, a1]]) { if (g[0] - s > 4) put('strip', (s + g[0]) / 2, y0, { w: g[0] - s, h: base, d: 2.5, look: 'stone', tint: baseTint }); s = g[1]; } }
      if (cornice) { put('strip', (a0 + a1) / 2, y1 - 12, { w: a1 - a0, h: 12, d: 7, look: 'stone', tint: trim }); put('strip', (a0 + a1) / 2, y1 - 20, { w: a1 - a0, h: 8, d: 4, look: 'stone', tint: trim }); }
      for (const y of course) put('strip', (a0 + a1) / 2, y, { w: a1 - a0, h: 7, d: 3, look: 'stone', tint: trim });
      for (const { at: list, y, kind = 'window', ...f } of floors) for (const a of list) put(kind, a, y, { w: 44, h: 64, trim, ...f });
      for (const a of pipe) put('downpipe', a, y0, { h: y1 - y0 - 16 });
      return K;
    },
  };
  return K;
}
// evenly spaced positions between a and b (exclusive of the margins)
export const spread = (a, b, n) => Array.from({ length: n }, (_, i) => Math.round(a + ((i + 0.5) / n) * (b - a)));
