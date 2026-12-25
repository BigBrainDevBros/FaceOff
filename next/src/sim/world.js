// Collision world: convex brushes (box, ramp, convex) behind a bounding volume tree.
//
// Every brush becomes a list of outward planes n.p <= d. Rays use the real faces. Hull sweeps move the player origin
// (centre of the feet) against the same faces pushed out by the hull, plus bevel planes (axis planes and edge x axis planes),
// which makes the test the exact sum of brush and hull: no phantom corners on slopes and rotated walls.
//
// Brush flags: clip = blocks hulls only; noshoot = same for rays (bullets and sight pass); nohull = blocks rays only;
// see = sight passes (glass and grate always let sight through).

const GAP = 1 / 64; // distance a hull keeps from a surface
const TOL = 1e-3; // a hull this deep in a face still counts as touching
const SEE = { glass: 1, grate: 1 };

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
function unit(a) { const l = Math.sqrt(dot(a, a)); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : null; }

// corners of a convex solid given by planes
function cornersOf(planes) {
  const out = [];
  for (let i = 0; i < planes.length; i++) for (let j = i + 1; j < planes.length; j++) for (let k = j + 1; k < planes.length; k++) {
    const a = planes[i], b = planes[j], c = planes[k], bc = cross(b, c), det = dot(a, bc); if (Math.abs(det) < 1e-7) continue;
    const ca = cross(c, a), ab = cross(a, b), v = [0, 1, 2].map((m) => (a[3] * bc[m] + b[3] * ca[m] + c[3] * ab[m]) / det);
    if (planes.every((p) => dot(p, v) <= p[3] + 1e-4) && !out.some((q) => Math.abs(q[0] - v[0]) + Math.abs(q[1] - v[1]) + Math.abs(q[2] - v[2]) < 1e-3)) out.push(v);
  }
  return out;
}
// faces of the hull of a few points
function facesOf(verts) {
  const out = [];
  for (let i = 0; i < verts.length; i++) for (let j = 0; j < verts.length; j++) for (let k = i + 1; k < verts.length; k++) {
    if (j === i || j === k) continue; const n = unit(cross(sub(verts[j], verts[i]), sub(verts[k], verts[i]))); if (!n) continue;
    const d = dot(n, verts[i]); if (verts.every((v) => dot(n, v) <= d + 1e-4)) addPlane(out, n, d);
  }
  return out;
}
function addPlane(list, n, d) { for (const p of list) if (dot(p, n) > 0.99999 && Math.abs(p[3] - d) < 0.01) return; list.push([n[0], n[1], n[2], d]); }

/** Outward planes of a brush. `real` = how many are true faces; the rest are bevels for hull sweeps. */
export function brushPlanes(b) {
  let planes = [], verts;
  if (b.type === 'convex') {
    if (b.planes && b.planes.length > 3) {
      const V = b.verts && b.verts.length > 3 ? b.verts : null;
      for (const q of b.planes) {
        const l = Math.hypot(q[0], q[1], q[2]) || 1; let n = [q[0] / l, q[1] / l, q[2] / l], d = q[3] / l;
        if (V) { // the corners decide: works for either sign convention of the author
          let hi = -Infinity, lo = Infinity; for (const v of V) { const x = dot(n, v); if (x > hi) hi = x; if (x < lo) lo = x; }
          const out = Math.min(Math.abs(hi - d), Math.abs(hi + d)), inn = Math.min(Math.abs(lo - d), Math.abs(lo + d));
          if (inn + 1e-3 < out) { n = [-n[0], -n[1], -n[2]]; d = -lo; } else d = hi;
        }
        addPlane(planes, n, d);
      }
      verts = V || cornersOf(planes);
    } else { verts = b.verts; planes = facesOf(verts); }
  } else {
    const [x0, y0, z0] = b.min, [x1, y1, z1] = b.max;
    planes = [[1, 0, 0, x1], [-1, 0, 0, -x0], [0, 1, 0, y1], [0, -1, 0, -y0], [0, 0, 1, z1], [0, 0, -1, -z0]];
    if (b.type === 'ramp') {
      const h = y1 - y0, ax = b.dir[1] === 'x' ? 0 : 2, up = b.dir[0] === '+' ? 1 : -1, run = b.max[ax] - b.min[ax], l = Math.hypot(h, run), n = [0, run / l, 0]; n[ax] = -up * h / l;
      const foot = [x0, y0, z0]; foot[ax] = up > 0 ? b.min[ax] : b.max[ax];
      // the slope replaces the top and the low side; those two stay as bevels
      const low = [0, 0, 0, up > 0 ? -b.min[ax] : b.max[ax]]; low[ax] = -up;
      planes = planes.filter((p) => p[1] !== 1 && !(p[ax] === -up)); planes.unshift([n[0], n[1], n[2], dot(n, foot)]);
      return { planes: planes.concat([[0, 1, 0, y1], low]), real: planes.length, min: b.min, max: b.max };
    }
    return { planes, real: 6, min: b.min, max: b.max };
  }
  const min = [0, 1, 2].map((i) => Math.min(...verts.map((v) => v[i]))), max = [0, 1, 2].map((i) => Math.max(...verts.map((v) => v[i])));
  const real = planes.length;
  for (let i = 0; i < 3; i++) for (const s of [1, -1]) { const n = [0, 0, 0]; n[i] = s; addPlane(planes, n, s > 0 ? max[i] : -min[i]); }
  // edges of the solid (two corners sharing two faces) against the three axes
  const on = verts.map((v) => { const s = []; for (let i = 0; i < real; i++) if (Math.abs(dot(planes[i], v) - planes[i][3]) < 0.01) s.push(i); return s; });
  for (let i = 0; i < verts.length; i++) for (let j = i + 1; j < verts.length; j++) {
    if (on[i].filter((x) => on[j].includes(x)).length < 2) continue; const e = sub(verts[j], verts[i]);
    for (let k = 0; k < 3; k++) { const ax = [0, 0, 0]; ax[k] = 1; const n = unit(cross(e, ax)); if (!n) continue;
      for (const s of [1, -1]) { const m = [n[0] * s, n[1] * s, n[2] * s], d = dot(m, verts[i]); if (verts.every((v) => dot(m, v) <= d + 1e-3)) addPlane(planes, m, d); } }
  }
  return { planes, real, min, max };
}

export function createWorld(map) {
  const B = map.brushes.filter((b) => b.type === 'convex' || (b.max[0] > b.min[0] && b.max[1] > b.min[1] && b.max[2] > b.min[2]));
  const N = B.length, built = B.map(brushPlanes), index = new Map(B.map((b, i) => [b, i]));
  const first = new Int32Array(N + 1), real = new Int32Array(N), kind = new Uint8Array(N); // kind bits: 1 stops hulls, 2 stops shots, 4 stops sight
  for (let i = 0; i < N; i++) { first[i + 1] = first[i] + built[i].planes.length; real[i] = built[i].real; const b = B[i], shot = !b.clip && !b.noshoot; kind[i] = (b.nohull ? 0 : 1) | (shot ? 2 : 0) | (shot && !b.see && !SEE[b.mat] ? 4 : 0); }
  const P = new Float64Array(first[N] * 4); for (let i = 0; i < N; i++) built[i].planes.forEach((p, k) => P.set(p, (first[i] + k) * 4));

  // ---- tree: 6 bounds per node; leaf: count > 0 and start into `order`; inner: start = right child, left child follows ----
  const nb = [], ns = [], nc = [], order = [];
  (function build(ids) {
    const id = ns.length, lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (const i of ids) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], built[i].min[k]); hi[k] = Math.max(hi[k], built[i].max[k]); }
    nb.push(...lo, ...hi); ns.push(0); nc.push(0);
    if (ids.length <= 2) { ns[id] = order.length; nc[id] = ids.length; order.push(...ids); return; }
    // surface area heuristic: the split with the cheapest pair of halves
    const mid = (i, k) => built[i].min[k] + built[i].max[k], area = (l) => { const a = [1e9, 1e9, 1e9], b = [-1e9, -1e9, -1e9], out = []; for (const i of l) { for (let k = 0; k < 3; k++) { a[k] = Math.min(a[k], built[i].min[k]); b[k] = Math.max(b[k], built[i].max[k]); } const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2]; out.push(x * y + y * z + z * x); } return out; };
    let best = null, cost = Infinity;
    for (let k = 0; k < 3; k++) { const s = ids.slice().sort((a, b) => mid(a, k) - mid(b, k) || a - b), A = area(s), Z = area(s.slice().reverse()); for (let h = 1; h < s.length; h++) { const c = A[h - 1] * h + Z[s.length - h - 1] * (s.length - h); if (c < cost) { cost = c; best = [s, h]; } } }
    build(best[0].slice(0, best[1])); ns[id] = ns.length; build(best[0].slice(best[1]));
  })([...B.keys()]);
  const bounds = new Float64Array(nb), start = new Int32Array(ns), count = new Int32Array(nc), list = new Int32Array(order), stack = new Int32Array(512), found = new Int32Array(Math.max(1, N));

  // brushes of `mask` that touch a box -> found[0..n)
  function query(x0, y0, z0, x1, y1, z1, mask) {
    let sp = 0, n = 0; if (!N) return 0; stack[sp++] = 0;
    while (sp) {
      const i = stack[--sp], o = i * 6; if (bounds[o] > x1 || bounds[o + 3] < x0 || bounds[o + 1] > y1 || bounds[o + 4] < y0 || bounds[o + 2] > z1 || bounds[o + 5] < z0) continue;
      if (count[i]) { for (let k = start[i], e = k + count[i]; k < e; k++) { const b = list[k], q = built[b]; if (kind[b] & mask && q.min[0] <= x1 && q.max[0] >= x0 && q.min[1] <= y1 && q.max[1] >= y0 && q.min[2] <= z1 && q.max[2] >= z0) found[n++] = b; } } else { stack[sp++] = start[i]; stack[sp++] = i + 1; }
    }
    return n;
  }

  /** Allocation-free sweep of the hull origin by d. Fills out { frac, nx, ny, nz, brush index, solid }. The hull stops GAP short of what it hits. */
  function sweep(out, x, y, z, dx, dy, dz, half, H, mask = 1) {
    out.frac = 1; out.nx = out.ny = out.nz = 0; out.brush = -1; out.solid = false;
    const cnt = query(x - half - 0.1 + Math.min(0, dx), y - 0.1 + Math.min(0, dy), z - half - 0.1 + Math.min(0, dz), x + half + 0.1 + Math.max(0, dx), y + H + 0.1 + Math.max(0, dy), z + half + 0.1 + Math.max(0, dz), mask);
    next: for (let c = 0; c < cnt; c++) {
      const b = found[c]; let enter = -1, at = -1, ea = -Infinity, leave = Infinity, top = -Infinity, ti = 0;
      for (let i = first[b] * 4, e = first[b + 1] * 4; i < e; i += 4) {
        const nx = P[i], ny = P[i + 1], nz = P[i + 2];
        const a = nx * x + ny * y + nz * z - P[i + 3] - half * (Math.abs(nx) + Math.abs(nz)) - (ny < 0 ? -ny * H : 0), dn = nx * dx + ny * dy + nz * dz;
        if (a > top) { top = a; ti = i; }
        if (a > -TOL) {
          if (dn > -1e-9 || a + dn >= GAP) continue next; // stays outside this face, so outside the brush
          const t = a > GAP ? (a - GAP) / -dn : 0; if (t > enter || (t === enter && a > ea)) { enter = t; at = i; ea = a; }
        } else if (dn > 0) { const t = -a / dn; if (t < leave) leave = t; }
      }
      if (at < 0) { // started inside: only moves that go deeper are stopped, so the hull can always leave
        out.solid = true; if (P[ti] * dx + P[ti + 1] * dy + P[ti + 2] * dz > -1e-9) continue; enter = 0; at = ti; leave = 1;
      }
      if (enter >= leave || enter > out.frac || (enter === out.frac && (enter === 1 || P[at + 1] <= out.ny))) continue; // same distance: the flatter ground wins
      out.frac = enter; out.nx = P[at]; out.ny = P[at + 1]; out.nz = P[at + 2]; out.brush = b;
    }
    return out;
  }
  // how deep a hull is in brush b (> 0 = inside) and the face that is nearest
  let faceAt = 0;
  function depth(b, x, y, z, half, H) {
    let top = -Infinity; for (let i = first[b] * 4, e = first[b + 1] * 4; i < e; i += 4) { const nx = P[i], ny = P[i + 1], nz = P[i + 2], a = nx * x + ny * y + nz * z - P[i + 3] - half * (Math.abs(nx) + Math.abs(nz)) - (ny < 0 ? -ny * H : 0); if (a > top) { top = a; faceAt = i; if (a > -TOL) return -a; } }
    return -top;
  }
  function fitsAt(x, y, z, half, H) { const n = query(x - half, y, z - half, x + half, y + H, z + half, 1); for (let i = 0; i < n; i++) if (depth(found[i], x, y, z, half, H) > TOL) return false; return true; }

  // ray against the faces of brush b; entry distance or -1; the exit distance goes to rayOut
  let rayOut = 0, rayFace = 0;
  function rayBrush(b, ox, oy, oz, dx, dy, dz, lim) {
    let enter = -Infinity, leave = Infinity;
    for (let i = first[b] * 4, e = i + real[b] * 4; i < e; i += 4) {
      const a = P[i] * ox + P[i + 1] * oy + P[i + 2] * oz - P[i + 3], dn = P[i] * dx + P[i + 1] * dy + P[i + 2] * dz;
      if (dn > -1e-12 && dn < 1e-12) { if (a > 0) return -1; continue; }
      const t = -a / dn; if (dn < 0) { if (t > enter) { enter = t; rayFace = i; } } else if (t < leave) leave = t; if (enter > leave || enter > lim) return -1;
    }
    rayOut = leave; return enter < 0 ? -1 : enter;
  }
  // the whole way of a ray through brush b: entry and exit distance with their faces, false when it misses; an entry behind the start counts as 0
  const cut = { t0: 0, t1: 0, f0: 0, f1: 0 };
  function chord(b, ox, oy, oz, dx, dy, dz, max) {
    let t0 = 0, t1 = max, f0 = -1, f1 = -1;
    for (let i = first[b] * 4, e = i + real[b] * 4; i < e; i += 4) {
      const a = P[i] * ox + P[i + 1] * oy + P[i + 2] * oz - P[i + 3], dn = P[i] * dx + P[i + 1] * dy + P[i + 2] * dz;
      if (dn > -1e-12 && dn < 1e-12) { if (a > 0) return false; continue; }
      const t = -a / dn; if (dn < 0) { if (t > t0) { t0 = t; f0 = i; } } else if (t < t1) { t1 = t; f1 = i; } if (t0 > t1) return false;
    }
    cut.t0 = t0; cut.t1 = t1; cut.f0 = f0; cut.f1 = f1; return true;
  }
  const inv = (v) => 1 / (Math.abs(v) < 1e-300 ? 1e-300 : v);
  let hitB = -1, hitF = 0, hitT = 0;
  function cast(ox, oy, oz, dx, dy, dz, max, mask, any) {
    hitB = -1; hitT = max; if (!N) return false; const ix = inv(dx), iy = inv(dy), iz = inv(dz); let sp = 0; stack[sp++] = 0;
    while (sp) {
      const i = stack[--sp], o = i * 6; let a = (bounds[o] - ox) * ix, b = (bounds[o + 3] - ox) * ix, t0 = a < b ? a : b, t1 = a < b ? b : a;
      a = (bounds[o + 1] - oy) * iy; b = (bounds[o + 4] - oy) * iy; if (a > b) { const c = a; a = b; b = c; } if (a > t0) t0 = a; if (b < t1) t1 = b;
      a = (bounds[o + 2] - oz) * iz; b = (bounds[o + 5] - oz) * iz; if (a > b) { const c = a; a = b; b = c; } if (a > t0) t0 = a; if (b < t1) t1 = b;
      if (t0 > t1 + 1e-6 || t1 < 0 || t0 > hitT) continue;
      if (count[i]) { for (let k = start[i], e = k + count[i]; k < e; k++) { const q = list[k]; if (!(kind[q] & mask)) continue; const t = rayBrush(q, ox, oy, oz, dx, dy, dz, hitT); if (t >= 0 && (hitB < 0 || t < hitT)) { hitB = q; hitF = rayFace; hitT = t; if (any) return true; } } }
      else { // the child whose middle is nearer along the ray first
        const l = i + 1, r = start[i], p = l * 6, q = r * 6, c = (bounds[p] + bounds[p + 3] - bounds[q] - bounds[q + 3]) * dx + (bounds[p + 1] + bounds[p + 4] - bounds[q + 1] - bounds[q + 4]) * dy + (bounds[p + 2] + bounds[p + 5] - bounds[q + 2] - bounds[q + 5]) * dz;
        if (c > 0) { stack[sp++] = l; stack[sp++] = r; } else { stack[sp++] = r; stack[sp++] = l; }
      }
    }
    return hitB >= 0;
  }

  const T = {}, W = {
    map, brushes: B, sweep, GAP,
    /** First surface a bullet meets; d must be a unit vector. A brush that contains the start is ignored. */
    ray(o, d, max) { if (!cast(o[0], o[1], o[2], d[0], d[1], d[2], max, 2, false)) return null; const b = B[hitB]; return { dist: hitT, pos: [o[0] + d[0] * hitT, o[1] + d[1] * hitT, o[2] + d[2] * hitT], n: [P[hitF], P[hitF + 1], P[hitF + 2]], mat: b.mat, brush: b }; },
    /** Everything solid for bullets on a ray, sorted by distance: [{ t0, t1, mat, n0, n1 }] with outward normals. t0 = 0 and n0 = null when the
     *  ray starts inside, t1 = max and n1 = null when it ends inside. Brushes may overlap or touch: whoever pays for walls joins them. */
    through(o, d, max) {
      const out = []; if (!N) return out; const ox = o[0], oy = o[1], oz = o[2], ix = inv(d[0]), iy = inv(d[1]), iz = inv(d[2]); let sp = 0; stack[sp++] = 0;
      while (sp) {
        const i = stack[--sp], q = i * 6; let a = (bounds[q] - ox) * ix, b = (bounds[q + 3] - ox) * ix, t0 = a < b ? a : b, t1 = a < b ? b : a;
        a = (bounds[q + 1] - oy) * iy; b = (bounds[q + 4] - oy) * iy; if (a > b) { const c = a; a = b; b = c; } if (a > t0) t0 = a; if (b < t1) t1 = b;
        a = (bounds[q + 2] - oz) * iz; b = (bounds[q + 5] - oz) * iz; if (a > b) { const c = a; a = b; b = c; } if (a > t0) t0 = a; if (b < t1) t1 = b;
        if (t0 > t1 + 1e-6 || t1 < 0 || t0 > max) continue; if (!count[i]) { stack[sp++] = start[i]; stack[sp++] = i + 1; continue; }
        for (let k = start[i], e = k + count[i]; k < e; k++) { const c = list[k]; if (kind[c] & 2 && chord(c, ox, oy, oz, d[0], d[1], d[2], max)) out.push({ t0: cut.t0, t1: cut.t1, mat: B[c].mat, n0: cut.f0 < 0 ? null : [P[cut.f0], P[cut.f0 + 1], P[cut.f0 + 2]], n1: cut.f1 < 0 ? null : [P[cut.f1], P[cut.f1 + 1], P[cut.f1 + 2]] }); }
      }
      return out.sort((a, b) => a.t0 - b.t0 || a.t1 - b.t1);
    },
    /** Way through one brush from an entry point. */
    exitDist(b, p, d) { const i = index.get(b); if (i === undefined) return 0; rayOut = 0; const k = 0.01; rayBrush(i, p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k, d[0], d[1], d[2], Infinity); return rayOut > 0 && rayOut < Infinity ? rayOut + k : 0; },
    /** Sweep a hull (origin = centre of the feet). opt.shot: collide like a bullet or grenade, i.e. ignore clip brushes. */
    hull(from, to, half, H, opt) {
      sweep(T, from[0], from[1], from[2], to[0] - from[0], to[1] - from[1], to[2] - from[2], half, H, opt && opt.shot ? 2 : 1); const f = T.frac;
      return { frac: f, pos: [from[0] + (to[0] - from[0]) * f, from[1] + (to[1] - from[1]) * f, from[2] + (to[2] - from[2]) * f], n: T.brush < 0 ? null : [T.nx, T.ny, T.nz], startSolid: T.solid, mat: T.brush < 0 ? null : B[T.brush].mat, brush: T.brush < 0 ? null : B[T.brush] };
    },
    /** Free line of sight (glass and grates do not block it). */
    visible(a, b) { const x = b[0] - a[0], y = b[1] - a[1], z = b[2] - a[2], l = Math.sqrt(x * x + y * y + z * z); return l < 0.01 || !cast(a[0], a[1], a[2], x / l, y / l, z / l, l - 0.01, 4, true); },
    fits: (p, half, H) => fitsAt(p[0], p[1], p[2], half, H),
    matOf: (i) => (i >= 0 ? B[i].mat : 'concrete'),
    /** Moves p (changed in place) to the nearest free place. Returns false when there is none close by. */
    unstick(p, half, H) {
      let [x, y, z] = p;
      for (let k = 0; k < 12; k++) {
        const n = query(x - half, y, z - half, x + half, y + H, z + half, 1); let best = TOL, f = -1; for (let i = 0; i < n; i++) { const d = depth(found[i], x, y, z, half, H); if (d > best) { best = d; f = faceAt; } }
        if (f < 0) { p[0] = x; p[1] = y; p[2] = z; return true; } const s = best + GAP; x += P[f] * s; y += P[f + 1] * s; z += P[f + 2] * s;
      }
      for (const r of [4, 12, 24, 40, 64]) for (const h of [0, r, -r]) for (let k = 0; k < 8; k++) { const a = p[0] + [1, 1, 0, -1, -1, -1, 0, 1][k] * r, c = p[2] + [0, 1, 1, 1, 0, -1, -1, -1][k] * r; if (fitsAt(a, p[1] + h, c, half, H)) { p[0] = a; p[1] += h; p[2] = c; return true; } }
      return false;
    },
  };
  return W;
}
