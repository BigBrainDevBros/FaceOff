// Sound synthesis without WebAudio: every effect is computed into Float32Arrays from seeded noise, decaying modes and
// swept filters, so it runs (and is tested) in Node as well. Nothing here is sampled or copied. Owner: ui+audio.
export const SR = 44100;
const TAU = Math.PI * 2;
export function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export const buf = (sec) => new Float32Array(Math.ceil(sec * SR));
const at = (sec) => Math.round(sec * SR);

// --- layers: each adds into `o` ---
// Filtered noise burst. type 'lp' | 'bp' | 'hp'; f -> f2 is the cutoff sweep with time constant ft; d = decay, a = attack
export function noise(o, r, { t = 0, g = 1, d = 0.05, a = 0.0005, type = 'lp', f = 4000, f2 = f, ft = 0.03, q = 0.7, len = d * 7, grain = 0 }) {
  // narrow or low bands carry little of the white noise: make up for it so `g` means about the same everywhere
  g *= Math.min(3.5, Math.max(1, 0.5 * Math.sqrt(SR / 2 / (type === 'hp' ? SR : type === 'bp' ? 1.57 * f / q : Math.sqrt(f * f2) * 1.2))));
  const i0 = at(t), n = Math.min(o.length - i0, at(len + a)); let lo = 0, bp = 0, k = 0, gr = 1; const damp = 1 / q, kd = Math.exp(-1 / (d * SR)); let env = 1;
  for (let i = 0; i < n; i++) {
    if ((i & 15) === 0) k = 2 * Math.sin(Math.PI * Math.min(0.24, ((f2 + (f - f2) * Math.exp(-i / (ft * SR))) / SR) / 1));
    if (grain && (i % 90) === 0) gr = r() < grain ? 0.15 + r() * 0.25 : 1; // crunchy surfaces: the noise breaks up
    const x = (r() * 2 - 1) * gr; let hp = 0;
    for (let j = 0; j < 2; j++) { lo += k * bp * 0.5; hp = x - lo - damp * bp; bp += k * hp * 0.5; }
    const e = i < a * SR ? i / (a * SR) : (env *= kd); o[i0 + i] += g * e * (type === 'lp' ? lo : type === 'hp' ? hp : bp * damp);
  }
  return o;
}
// Sine with a falling pitch: thumps
export function thump(o, { t = 0, g = 1, f = 150, f2 = 50, ft = 0.02, d = 0.08, a = 0.001 }) {
  const i0 = at(t), n = Math.min(o.length - i0, at(d * 8)); let p = 0;
  for (let i = 0; i < n; i++) { const s = i / SR; p += TAU * (f2 + (f - f2) * Math.exp(-s / ft)) / SR; o[i0 + i] += g * Math.sin(p) * (1 - Math.exp(-s / a)) * Math.exp(-s / d); }
  return o;
}
// Sum of decaying partials [freq, gain, decay]: metal, wood, glass
export function modes(o, r, list, { t = 0, g = 1, spread = 0.02, a = 0.0002 } = {}) {
  const i0 = at(t);
  for (const [f0, g0, d] of list) { const f = f0 * (1 + (r() * 2 - 1) * spread), w = TAU * f / SR, n = Math.min(o.length - i0, at(d * 7)), ph = r() * 0.6; for (let i = 0; i < n; i++) o[i0 + i] += g * g0 * Math.sin(w * i + ph) * Math.exp(-i / (d * SR)) * (1 - Math.exp(-i / (a * SR))); }
  return o;
}
export function tone(o, { t = 0, f, g = 1, d = 0.1, a = 0.005, shape = 0 }) { const i0 = at(t), n = Math.min(o.length - i0, at(a + d * 7)); for (let i = 0; i < n; i++) { const s = i / SR, x = Math.sin(TAU * f * s); o[i0 + i] += g * (shape ? Math.tanh(x * shape) / Math.tanh(shape) : x) * (s < a ? s / a : Math.exp(-(s - a) / d)); } return o; }
const click = (o, r, t, g, f = 3500, d = 0.0035) => noise(o, r, { t, g, d, type: 'bp', f, q: 1.1, a: 0.0001 });
const metal = (o, r, t, g, k = 1, d = 1) => { modes(o, r, [[1450 * k, 0.5, 0.018 * d], [2380 * k, 0.6, 0.014 * d], [3920 * k, 0.45, 0.01 * d], [6100 * k, 0.3, 0.006 * d]], { t, g, spread: 0.05 }); return click(o, r, t, g * 1.6, 3300 * k, 0.004); };
function lowpass(o, f) { const k = 1 - Math.exp(-TAU * f / SR); let y = 0; for (let i = 0; i < o.length; i++) o[i] = y += k * (o[i] - y); return o; }
function highpass(o, f) { const k = 1 - Math.exp(-TAU * f / SR); let y = 0; for (let i = 0; i < o.length; i++) { y += k * (o[i] - y); o[i] -= y; } return o; }

// Loudest 40 ms window in dB, weighted like the ear hears it at game volume (less bass, more presence)
export function loudness(o) {
  const w = Math.min(o.length, at(0.04)), kl = 1 - Math.exp(-TAU * 150 / SR), kh = 1 - Math.exp(-TAU * 1800 / SR), q = new Float32Array(o.length); let l1 = 0, l2 = 0, h = 0, s = 0, m = 0;
  for (let i = 0; i < o.length; i++) { l1 += kl * (o[i] - l1); let x = o[i] - l1; l2 += kl * (x - l2); x -= l2; h += kh * (x - h); x += 0.6 * (x - h); q[i] = x * x; s += q[i]; if (i >= w) s -= q[i - w]; if (s > m) m = s; }
  return 10 * Math.log10(m / w + 1e-12);
}
export const peak = (o) => { let m = 0; for (let i = 0; i < o.length; i++) { const v = Math.abs(o[i]); if (v > m) m = v; } return m; };
// Brings a sound to `db`, rounds peaks off below 0.95 and fades the last few ms
export function finish(o, db) {
  const p = peak(o) || 1; for (let i = 0; i < o.length; i++) o[i] /= p;
  let g = Math.pow(10, (db - loudness(o)) / 20); const src = o.slice();
  for (let pass = 0; pass < 3; pass++) { for (let i = 0; i < o.length; i++) o[i] = Math.tanh(src[i] * g / 0.95) * 0.95; const e = db - loudness(o); if (Math.abs(e) < 0.2) break; g *= Math.pow(10, Math.min(6, e) / 20); }
  const f = Math.min(o.length, at(0.012)); for (let i = 0; i < f; i++) o[o.length - 1 - i] *= i / f;
  return o;
}

// ---- guns ----
// crack: broadband snap; body: [g, start cutoff, end cutoff, decay]; bark: [g, centre Hz, Q, decay] (the "voice" of the gun);
// thump: [g, from Hz, to Hz, decay]; mech: [g, delay, pitch]; tail: [level dB below the shot, decay s, brightness Hz]
const RIFLE = { crack: 1, crackD: 0.007, body: [1.5, 7500, 700, 0.045], bark: [1.3, 950, 1.6, 0.035], thump: [1.1, 165, 52, 0.075], mech: [0.13, 0.052, 1], tail: [-13, 0.33, 2300], drive: 2.6, db: -9.5 };
const PISTOL = { crack: 0.9, crackD: 0.005, body: [1.2, 6500, 900, 0.028], bark: [1.2, 1250, 1.8, 0.022], thump: [0.7, 190, 70, 0.045], mech: [0.16, 0.036, 1.25], tail: [-15, 0.24, 2600], drive: 2.1, db: -11.5 };
const SMG = { crack: 0.8, crackD: 0.0045, body: [1.1, 6000, 850, 0.026], bark: [1.2, 1100, 1.7, 0.022], thump: [0.75, 170, 66, 0.045], mech: [0.17, 0.032, 1.15], tail: [-15, 0.22, 2300], drive: 2.1, db: -12 };
const SNIPER = { crack: 1.4, crackD: 0.011, body: [1.9, 8500, 420, 0.085], bark: [1.1, 620, 1.3, 0.06], thump: [1.6, 135, 36, 0.15], mech: [0, 0.1, 0.9], tail: [-9.5, 0.62, 1900], drive: 3.4, db: -7.5 };
const SHOTGUN = { crack: 1, crackD: 0.008, body: [2, 5200, 480, 0.07], bark: [1.2, 560, 1.2, 0.05], thump: [1.4, 140, 44, 0.11], mech: [0, 0.1, 0.9], tail: [-11, 0.42, 1700], drive: 3, db: -8.5 };
const SILENT = { crack: 0.16, crackD: 0.003, body: [0.8, 3000, 650, 0.03], bark: [1.1, 1500, 1.2, 0.018], thump: [0.55, 150, 62, 0.04], mech: [0.3, 0.034, 1.15], tail: [-20, 0.12, 1500], drive: 1.3, db: -17.5 };
const mix = (b, o) => ({ ...b, ...o });
export const GUNS = {
  ak47: mix(RIFLE, { bark: [1.6, 760, 1.5, 0.042], thump: [1.35, 150, 47, 0.09], body: [1.6, 6800, 600, 0.052], mech: [0.17, 0.056, 0.85] }),
  m4a4: mix(RIFLE, { bark: [1.2, 1180, 1.8, 0.03], body: [1.4, 8200, 850, 0.038], thump: [0.95, 175, 58, 0.065] }), m4a1s: mix(SILENT, { db: -13.5, thump: [0.75, 145, 55, 0.055] }), m4a1: mix(RIFLE, { bark: [1.2, 1150, 1.8, 0.03] }),
  galil: mix(RIFLE, { bark: [1.3, 1050, 2.2, 0.03], db: -10 }), famas: mix(RIFLE, { bark: [1.4, 1380, 2, 0.026], crackD: 0.006, db: -10 }), aug: mix(RIFLE, { bark: [1.2, 1000, 1.9, 0.032], thump: [1, 155, 55, 0.07] }), sg553: mix(RIFLE, { bark: [1.4, 860, 1.9, 0.036] }),
  awp: SNIPER, ssg08: mix(SNIPER, { crack: 1.3, bark: [1.2, 880, 1.5, 0.045], thump: [1.1, 150, 48, 0.1], tail: [-11, 0.5, 2400], db: -9 }),
  usp: mix(SILENT, { db: -14.6, bark: [1.2, 1750, 1.2, 0.014], thump: [0.5, 165, 72, 0.034] }), glock: mix(PISTOL, { bark: [1.2, 1500, 2, 0.018], db: -12 }), p2000: PISTOL, p250: mix(PISTOL, { bark: [1.2, 1080, 1.8, 0.024], thump: [0.9, 175, 62, 0.05], db: -11 }),
  fiveseven: mix(PISTOL, { bark: [1.1, 1700, 2, 0.018] }), tec9: mix(PISTOL, { bark: [1.4, 940, 2.2, 0.022] }), deagle: mix(PISTOL, { crack: 1.2, crackD: 0.008, body: [1.7, 6200, 520, 0.055], bark: [1.4, 720, 1.5, 0.04], thump: [1.5, 150, 45, 0.1], tail: [-11.5, 0.4, 2000], drive: 3, db: -9 }), revolver: mix(PISTOL, { body: [1.7, 5600, 500, 0.06], thump: [1.5, 140, 42, 0.1], drive: 3, db: -9 }),
  mp9: mix(SMG, { bark: [1.2, 1450, 2, 0.017] }), mac10: mix(SMG, { bark: [1.4, 820, 1.7, 0.026] }), mp7: mix(SMG, { bark: [1.2, 1250, 2, 0.018] }), mp5: mix(SILENT, { bark: [1.1, 1300, 1.2, 0.016] }), ump45: mix(SMG, { bark: [1.3, 640, 1.6, 0.03], thump: [1.1, 150, 52, 0.06] }), p90: mix(SMG, { bark: [1.1, 1600, 1.9, 0.016] }), bizon: mix(SMG, { bark: [1.2, 980, 1.9, 0.02] }),
  nova: SHOTGUN, xm1014: mix(SHOTGUN, { bark: [1.2, 640, 1.3, 0.042], mech: [0.16, 0.07, 0.9] }), mag7: mix(SHOTGUN, { bark: [1.3, 760, 1.4, 0.04] }), sawedoff: mix(SHOTGUN, { body: [2.1, 4600, 430, 0.08] }),
  negev: mix(RIFLE, { bark: [1.3, 900, 1.7, 0.032] }), m249: mix(RIFLE, { bark: [1.3, 700, 1.5, 0.04], thump: [1.2, 150, 50, 0.08] }), zeus: mix(PISTOL, { bark: [0.6, 2600, 1, 0.05] }),
};
const KIND = { rifle: RIFLE, pistol: PISTOL, smg: SMG, sniper: SNIPER, shotgun: SHOTGUN };
export const gunSpec = (id, kind = 'rifle', silenced = false) => { const g = GUNS[id] || KIND[kind] || RIFLE; return silenced && g.crack > 0.3 ? mix(SILENT, { thump: [0.7, 150, 58, 0.05] }) : g; };
export function gunshot(p, seed) {
  const r = rng(seed), v = () => 0.94 + r() * 0.12, o = buf(0.42);
  for (let i = 0; i < 40; i++) o[i] += p.crack * (i < 16 ? 1.3 : -0.9) * (1 - i / 44); // pressure wave
  noise(o, r, { g: p.crack * 1.5 * v(), d: p.crackD, type: 'hp', f: 1800, a: 0.0001 });
  noise(o, r, { g: p.body[0] * v(), d: p.body[3], f: p.body[1] * v(), f2: p.body[2], ft: p.body[3] * 0.6, a: 0.0003, len: 0.4 });
  noise(o, r, { g: p.bark[0] * 1.8 * v(), d: p.bark[3], type: 'bp', f: p.bark[1] * v(), q: p.bark[2], a: 0.0006, len: 0.3 });
  thump(o, { g: p.thump[0] * 0.62, f: p.thump[1] * v(), f2: p.thump[2], d: p.thump[3], ft: 0.018 });
  const pk = peak(o); for (let i = 0; i < o.length; i++) o[i] = Math.tanh(o[i] / pk * p.drive);
  if (p.mech[0]) { metal(o, r, p.mech[1] * v(), p.mech[0], p.mech[2]); metal(o, r, p.mech[1] * 1.55, p.mech[0] * 0.6, p.mech[2] * 0.8); }
  return finish(highpass(o, 28), p.db);
}
// Echo of the surroundings: a few hard reflections of the shot, then a darkening wash
export function gunTail(p, seed, close) {
  const r = rng(seed + 900), [db, d, f] = p.tail, o = buf(0.12 + d * 3.6), taps = [0.017, 0.029, 0.043, 0.067, 0.098, 0.139], dark = lowpass(close.slice(), f * 0.9);
  taps.forEach((t0, k) => { const s = at(t0 * (0.85 + r() * 0.3)), g = 0.5 * Math.exp(-k * 0.42) * (r() < 0.5 ? -1 : 1); for (let i = 0; i < dark.length && i + s < o.length; i++) o[i + s] += dark[i] * g; });
  noise(o, r, { t: 0.012, g: 0.32, d, f, f2: f * 0.22, ft: d * 0.8, a: 0.03, len: d * 3.4 });
  return finish(highpass(o, 60), p.db + db);
}

// ---- everything else ----
const STEP = {
  concrete: (o, r, k) => { thump(o, { g: 0.45, f: 140 * k, f2: 70, d: 0.022 }); noise(o, r, { g: 0.9, d: 0.016, type: 'bp', f: 900 * k, q: 0.8 }); noise(o, r, { t: 0.012, g: 0.4, d: 0.03, type: 'bp', f: 3300 * k, q: 0.8, grain: 0.35 }); noise(o, r, { t: 0.07 + r() * 0.015, g: 0.38, d: 0.02, type: 'bp', f: 2000 * k, q: 0.7, grain: 0.3 }); },
  tile: (o, r, k) => { thump(o, { g: 0.5, f: 180 * k, f2: 90, d: 0.016 }); modes(o, r, [[1250 * k, 0.45, 0.012], [2700 * k, 0.4, 0.008]], { g: 0.8 }); noise(o, r, { g: 0.8, d: 0.008, type: 'bp', f: 2400 * k, q: 0.9 }); noise(o, r, { t: 0.065, g: 0.4, d: 0.01, type: 'bp', f: 2900 * k, q: 1 }); },
  wood: (o, r, k) => { modes(o, r, [[128 * k, 1, 0.045], [235 * k, 0.75, 0.032], [410 * k, 0.4, 0.02], [720 * k, 0.2, 0.012]], { spread: 0.05, a: 0.0012 }); noise(o, r, { g: 0.9, d: 0.014, type: 'bp', f: 1500 * k, q: 0.7 }); noise(o, r, { t: 0.06, g: 0.4, d: 0.014, type: 'bp', f: 2300 * k, q: 0.8 }); if (r() < 0.35) noise(o, r, { t: 0.08, g: 0.12, d: 0.04, type: 'bp', f: 640, q: 6 }); },
  metal: (o, r, k) => { modes(o, r, [[310 * k, 0.7, 0.06], [735 * k, 0.5, 0.075], [1270 * k, 0.4, 0.055], [2140 * k, 0.4, 0.04], [3380 * k, 0.28, 0.025]], { spread: 0.07 }); noise(o, r, { g: 0.8, d: 0.011, type: 'bp', f: 1700 * k, q: 0.8 }); thump(o, { g: 0.5, f: 150, f2: 85, d: 0.03 }); },
  dirt: (o, r, k) => { thump(o, { g: 0.42, f: 105 * k, f2: 58, d: 0.03 }); noise(o, r, { g: 1, d: 0.032, type: 'bp', f: 700 * k, f2: 420, q: 0.7, grain: 0.45, a: 0.002 }); noise(o, r, { t: 0.05, g: 0.45, d: 0.03, type: 'bp', f: 1700 * k, q: 0.7, grain: 0.6, a: 0.003 }); },
  sand: (o, r, k) => { thump(o, { g: 0.35, f: 95 * k, f2: 55, d: 0.028 }); noise(o, r, { g: 0.9, d: 0.055, type: 'bp', f: 2600 * k, f2: 1300, q: 0.6, grain: 0.3, a: 0.009 }); noise(o, r, { t: 0.06, g: 0.4, d: 0.045, type: 'bp', f: 3400 * k, q: 0.6, a: 0.01 }); },
};
const IMPACT = {
  stone: (o, r) => { noise(o, r, { g: 1.2, d: 0.012, type: 'bp', f: 2600, q: 0.7 }); thump(o, { g: 0.6, f: 260, f2: 110, d: 0.02 }); noise(o, r, { t: 0.02, g: 0.35, d: 0.07, type: 'bp', f: 4200, q: 0.8, grain: 0.75 }); },
  wood: (o, r) => { modes(o, r, [[210, 1, 0.03], [390, 0.7, 0.022], [820, 0.4, 0.012]], { spread: 0.1 }); noise(o, r, { g: 0.9, d: 0.011, type: 'bp', f: 1500, q: 0.8 }); noise(o, r, { t: 0.015, g: 0.25, d: 0.04, type: 'bp', f: 3000, grain: 0.8 }); },
  metal: (o, r) => { const k = 0.8 + r() * 0.5; modes(o, r, [[890 * k, 0.5, 0.07], [1730 * k, 0.7, 0.09], [2890 * k, 0.55, 0.07], [4650 * k, 0.4, 0.045]], { spread: 0.05 }); noise(o, r, { g: 1.1, d: 0.007, type: 'bp', f: 3600, q: 0.8 }); },
  dirt: (o, r) => { thump(o, { g: 1, f: 170, f2: 70, d: 0.028 }); noise(o, r, { g: 0.9, d: 0.03, f: 1500, f2: 500, grain: 0.4 }); noise(o, r, { t: 0.03, g: 0.25, d: 0.06, type: 'bp', f: 2600, grain: 0.7 }); },
  glass: (o, r) => { for (let i = 0; i < 7; i++) modes(o, r, [[3200 + r() * 5200, 0.5, 0.02 + r() * 0.04]], { t: i * 0.011 * (0.5 + r()), g: 0.8 }); noise(o, r, { g: 1, d: 0.012, type: 'hp', f: 3000 }); },
};
const chord = (o, notes, { t = 0, g = 0.3, a = 0.04, d = 0.5 } = {}) => { for (const f of notes) { tone(o, { t, f, g, a, d }); tone(o, { t, f: f * 1.003, g: g * 0.6, a: a * 1.4, d }); tone(o, { t, f: f * 2, g: g * 0.16, a, d: d * 0.5 }); } };
// name -> [seconds, level dB, variants, maker(buffer, rng, variant)]
const D = {
  land: [0.3, -17, 3, (o, r) => { thump(o, { g: 1.2, f: 120, f2: 48, d: 0.05 }); noise(o, r, { g: 0.8, d: 0.03, type: 'bp', f: 700, q: 0.7 }); noise(o, r, { t: 0.02, g: 0.35, d: 0.05, type: 'bp', f: 2300, grain: 0.4 }); }],
  jump: [0.2, -26, 3, (o, r) => { noise(o, r, { g: 0.7, d: 0.04, type: 'bp', f: 1300, f2: 700, q: 0.7, a: 0.008 }); thump(o, { g: 0.5, f: 110, f2: 70, d: 0.025 }); }],
  cloth: [0.28, -30, 3, (o, r) => { noise(o, r, { g: 0.8, d: 0.06, type: 'bp', f: 1700, f2: 900, q: 0.6, a: 0.03, grain: 0.2 }); }],
  // weapon handling
  magout: [0.22, -22, 2, (o, r) => { click(o, r, 0, 0.7, 2600); metal(o, r, 0.016, 0.35, 0.8); noise(o, r, { t: 0.03, g: 0.35, d: 0.035, type: 'bp', f: 1900, f2: 1200, q: 1, a: 0.012 }); }],
  magin: [0.22, -19.5, 2, (o, r) => { noise(o, r, { g: 0.3, d: 0.02, type: 'bp', f: 1500, a: 0.012 }); thump(o, { t: 0.035, g: 0.8, f: 230, f2: 120, d: 0.018 }); metal(o, r, 0.037, 0.55, 0.75); click(o, r, 0.055, 0.5, 2200); }],
  bolt: [0.3, -19, 2, (o, r) => { metal(o, r, 0, 0.45, 0.95); noise(o, r, { t: 0.012, g: 0.3, d: 0.03, type: 'bp', f: 2600, a: 0.015 }); metal(o, r, 0.105 + r() * 0.01, 0.8, 0.8); thump(o, { t: 0.105, g: 0.5, f: 260, f2: 140, d: 0.014 }); }],
  slide: [0.2, -20.5, 2, (o, r) => { metal(o, r, 0, 0.4, 1.35); metal(o, r, 0.07, 0.75, 1.15); }],
  boltback: [0.25, -19, 2, (o, r) => { metal(o, r, 0, 0.5, 0.7); noise(o, r, { t: 0.02, g: 0.4, d: 0.04, type: 'bp', f: 2100, f2: 3000, a: 0.025 }); metal(o, r, 0.1, 0.65, 0.8); }],
  boltfwd: [0.25, -19, 2, (o, r) => { noise(o, r, { g: 0.35, d: 0.03, type: 'bp', f: 2800, f2: 2000, a: 0.02 }); metal(o, r, 0.075, 0.7, 0.75); thump(o, { t: 0.075, g: 0.4, f: 240, f2: 130, d: 0.014 }); metal(o, r, 0.14, 0.45, 0.6); }],
  shell: [0.18, -20, 3, (o, r) => { click(o, r, 0, 0.4, 1800); thump(o, { t: 0.02, g: 0.5, f: 280, f2: 170, d: 0.012 }); metal(o, r, 0.03, 0.5, 0.65); }],
  pump: [0.34, -18, 2, (o, r) => { metal(o, r, 0, 0.7, 0.6); noise(o, r, { t: 0.02, g: 0.35, d: 0.03, type: 'bp', f: 1500 }); metal(o, r, 0.15, 0.9, 0.68); thump(o, { t: 0.15, g: 0.6, f: 210, f2: 110, d: 0.02 }); }],
  draw: [0.32, -23, 2, (o, r) => { noise(o, r, { g: 0.5, d: 0.05, type: 'bp', f: 1500, f2: 900, a: 0.025 }); metal(o, r, 0.12, 0.4, 0.95); click(o, r, 0.19, 0.35, 2700); }],
  knifedraw: [0.4, -25, 2, (o, r) => { noise(o, r, { g: 0.5, d: 0.07, type: 'bp', f: 3500, f2: 6200, ft: 0.05, q: 2.5, a: 0.04 }); modes(o, r, [[3900, 0.25, 0.07], [6150, 0.18, 0.05]], { t: 0.07 }); }],
  dry: [0.09, -22, 2, (o, r) => { click(o, r, 0, 0.8, 3000); metal(o, r, 0.001, 0.4, 1.2, 0.6); }],
  scope: [0.1, -27, 2, (o, r) => { click(o, r, 0, 0.6, 2000); click(o, r, 0.028, 0.5, 3400); }],
  swing: [0.26, -22, 3, (o, r) => { noise(o, r, { g: 1, d: 0.045, type: 'bp', f: 600, f2: 1900, ft: 0.05, q: 1.4, a: 0.05 }); }],
  stab: [0.28, -15, 2, (o, r) => { noise(o, r, { g: 1, d: 0.03, f: 1500, f2: 500 }); thump(o, { g: 1, f: 190, f2: 70, d: 0.04 }); noise(o, r, { t: 0.02, g: 0.4, d: 0.05, type: 'bp', f: 2300, grain: 0.5 }); }],
  knifewall: [0.35, -17, 2, (o, r) => { modes(o, r, [[2100, 0.6, 0.05], [3570, 0.6, 0.06], [5480, 0.35, 0.04]]); click(o, r, 0, 1.2, 2800, 0.006); }],
  // hits
  flesh: [0.16, -16.5, 3, (o, r) => { thump(o, { g: 1, f: 210, f2: 85, d: 0.025 }); noise(o, r, { g: 0.9, d: 0.016, type: 'bp', f: 1050, q: 0.8 }); noise(o, r, { t: 0.008, g: 0.35, d: 0.022, type: 'bp', f: 2700, q: 0.8 }); }],
  kevlar: [0.16, -16.5, 3, (o, r) => { thump(o, { g: 0.9, f: 260, f2: 120, d: 0.02 }); noise(o, r, { g: 1, d: 0.012, type: 'bp', f: 1900, q: 0.9 }); modes(o, r, [[1420, 0.3, 0.015]]); }],
  dink: [0.55, -13, 2, (o, r) => { modes(o, r, [[2790, 0.85, 0.085], [4310, 0.9, 0.065], [5870, 0.5, 0.05], [7740, 0.35, 0.03], [1610, 0.2, 0.03]], { spread: 0.004 }); noise(o, r, { g: 1.3, d: 0.005, type: 'bp', f: 4200, q: 0.8, a: 0.0001 }); thump(o, { g: 0.4, f: 300, f2: 120, d: 0.016 }); }],
  headflesh: [0.24, -13.5, 2, (o, r) => { noise(o, r, { g: 1.4, d: 0.009, type: 'bp', f: 2500, q: 0.7, a: 0.0001 }); modes(o, r, [[830, 0.7, 0.02], [1390, 0.55, 0.016]]); thump(o, { g: 0.9, f: 240, f2: 90, d: 0.03 }); noise(o, r, { t: 0.014, g: 0.45, d: 0.035, type: 'bp', f: 1700, grain: 0.5 }); }],
  hurt: [0.26, -15, 2, (o, r) => { thump(o, { g: 1.3, f: 150, f2: 52, d: 0.05 }); noise(o, r, { g: 0.8, d: 0.025, f: 1700, f2: 500 }); }],
  kill: [0.5, -21, 1, (o, r) => { thump(o, { g: 0.35, f: 120, f2: 62, d: 0.05 }); tone(o, { t: 0.012, f: 523.25, g: 0.4, d: 0.05, a: 0.004 }); tone(o, { t: 0.075, f: 783.99, g: 0.42, d: 0.085, a: 0.005 }); }],
  whizz: [0.24, -17, 4, (o, r) => { noise(o, r, { g: 1.6, d: 0.003, type: 'hp', f: 2600, a: 0.0001 }); noise(o, r, { t: 0.002, g: 0.7, d: 0.04, type: 'bp', f: 3900 + r() * 900, f2: 1300, ft: 0.05, q: 4.5, a: 0.006 }); }],
  bodyfall: [0.5, -18, 2, (o, r) => { thump(o, { g: 1, f: 110, f2: 50, d: 0.06 }); noise(o, r, { g: 0.6, d: 0.05, type: 'bp', f: 600, a: 0.004 }); thump(o, { t: 0.17, g: 0.65, f: 95, f2: 48, d: 0.05 }); noise(o, r, { t: 0.17, g: 0.5, d: 0.06, type: 'bp', f: 1100, grain: 0.3 }); }],
  // grenades
  pin: [0.16, -24, 1, (o, r) => { metal(o, r, 0, 0.4, 1.6); metal(o, r, 0.05, 0.3, 2); }],
  throw: [0.24, -25, 2, (o, r) => { noise(o, r, { g: 1, d: 0.045, type: 'bp', f: 500, f2: 1300, q: 1.1, a: 0.045 }); }],
  bounce: [0.2, -18, 3, (o, r) => { modes(o, r, [[1180, 0.6, 0.03], [2060, 0.5, 0.028], [3310, 0.3, 0.018]], { spread: 0.08 }); thump(o, { g: 0.8, f: 230, f2: 120, d: 0.014 }); click(o, r, 0, 0.8, 2300); }],
  he: [0.7, -7, 2, (o, r) => { noise(o, r, { g: 1.5, d: 0.02, type: 'hp', f: 1200, a: 0.0001 }); noise(o, r, { g: 2.2, d: 0.14, f: 5000, f2: 260, ft: 0.07 }); thump(o, { g: 2, f: 115, f2: 30, d: 0.2 }); for (let i = 0; i < o.length; i++) o[i] = Math.tanh(o[i] * 1.6); noise(o, r, { t: 0.12, g: 0.2, d: 0.13, type: 'bp', f: 3000, grain: 0.75 }); }],
  hetail: [2.4, -17, 1, (o, r) => { noise(o, r, { t: 0.02, g: 1, d: 0.62, f: 1500, f2: 180, ft: 0.4, a: 0.04 }); thump(o, { g: 0.8, f: 60, f2: 32, d: 0.4 }); }],
  flash: [0.6, -8, 2, (o, r) => { noise(o, r, { g: 1.8, d: 0.012, type: 'hp', f: 1500, a: 0.0001 }); noise(o, r, { g: 1.8, d: 0.06, f: 9000, f2: 900, ft: 0.03 }); thump(o, { g: 1, f: 210, f2: 60, d: 0.06 }); for (let i = 0; i < o.length; i++) o[i] = Math.tanh(o[i] * 1.7); }],
  smoke: [2.4, -20, 1, (o, r) => { thump(o, { g: 1.6, f: 200, f2: 80, d: 0.03 }); noise(o, r, { g: 1.3, d: 0.02, type: 'bp', f: 1500 }); noise(o, r, { t: 0.02, g: 0.7, d: 0.62, type: 'bp', f: 5200, f2: 2300, ft: 0.7, q: 0.6, a: 0.05 }); }],
  ignite: [1.2, -13, 2, (o, r) => { IMPACT.glass(o, r); noise(o, r, { t: 0.05, g: 1.5, d: 0.26, f: 1400, f2: 420, ft: 0.2, a: 0.08 }); thump(o, { t: 0.05, g: 0.9, f: 90, f2: 45, d: 0.15, a: 0.02 }); }],
  // interface
  hover: [0.05, -39, 1, (o) => { tone(o, { f: 1500, g: 0.6, d: 0.007, a: 0.001 }); }],
  click: [0.09, -28, 1, (o, r) => { tone(o, { f: 620, g: 0.7, d: 0.013, a: 0.0008 }); click(o, r, 0, 0.6, 2600, 0.003); }],
  back: [0.11, -29, 1, (o, r) => { tone(o, { f: 430, g: 0.7, d: 0.017, a: 0.0008 }); click(o, r, 0, 0.4, 1700, 0.003); }],
  buy: [0.3, -23, 1, (o, r) => { metal(o, r, 0, 0.5, 0.8); thump(o, { g: 0.6, f: 220, f2: 120, d: 0.018 }); noise(o, r, { t: 0.03, g: 0.3, d: 0.045, type: 'bp', f: 1500, a: 0.015 }); metal(o, r, 0.11, 0.6, 0.95); }],
  sell: [0.26, -25, 1, (o, r) => { metal(o, r, 0, 0.5, 1); noise(o, r, { t: 0.02, g: 0.4, d: 0.05, type: 'bp', f: 1300, f2: 800, a: 0.02 }); }],
  error: [0.24, -25, 1, (o) => { tone(o, { f: 196, g: 0.8, d: 0.03, a: 0.002, shape: 2 }); tone(o, { t: 0.09, f: 165, g: 0.8, d: 0.045, a: 0.002, shape: 2 }); }],
  tick: [0.12, -25, 1, (o, r) => { modes(o, r, [[980, 0.7, 0.016], [1960, 0.3, 0.01]], { spread: 0 }); click(o, r, 0, 0.5, 2400, 0.003); }],
  chat: [0.16, -30, 1, (o) => { tone(o, { f: 880, g: 0.5, d: 0.03 }); tone(o, { t: 0.05, f: 1174.7, g: 0.4, d: 0.03 }); }],
  start: [1.5, -20, 1, (o, r) => { thump(o, { g: 1, f: 95, f2: 52, d: 0.2 }); chord(o, [146.8, 220, 293.7], { g: 0.24, a: 0.02, d: 0.3 }); noise(o, r, { g: 0.1, d: 0.2, type: 'bp', f: 2500, a: 0.03 }); }],
  win: [2.6, -19, 1, (o) => { chord(o, [146.8, 220, 293.7], { g: 0.2, a: 0.03, d: 0.4 }); chord(o, [196, 293.7, 392, 493.9], { t: 0.24, g: 0.2, a: 0.04, d: 0.55 }); thump(o, { t: 0.24, g: 0.5, f: 98, f2: 49, d: 0.2 }); }],
  lose: [2.6, -20, 1, (o) => { chord(o, [146.8, 174.6, 220], { g: 0.2, a: 0.04, d: 0.4 }); chord(o, [116.5, 174.6, 233.1], { t: 0.28, g: 0.22, a: 0.06, d: 0.55 }); }],
  matchwin: [4.4, -17.5, 1, (o) => { [[146.8, 220, 293.7], [174.6, 261.6, 349.2], [196, 293.7, 392], [220, 329.6, 440, 554.4]].forEach((c, i) => { chord(o, c, { t: i * 0.3, g: 0.2, a: 0.03, d: i === 3 ? 0.85 : 0.22 }); thump(o, { t: i * 0.3, g: 0.45, f: 110, f2: 55, d: 0.12 }); }); }],
  matchlose: [4.2, -19, 1, (o) => { [[220, 261.6, 329.6], [174.6, 220, 261.6], [146.8, 174.6, 220]].forEach((c, i) => chord(o, c, { t: i * 0.42, g: 0.22, a: 0.06, d: i === 2 ? 0.85 : 0.3 })); }],
};
for (const k in STEP) { D['step-' + k] = [0.24, -18, 6, (o, r) => STEP[k](o, r, 0.92 + r() * 0.16)]; }
for (const k in IMPACT) { D['hit-' + k] = [0.34, -18, 4, (o, r) => IMPACT[k](o, r)]; }
export const SOUNDS = D;
export const variants = (name) => (D[name] ? D[name][2] : 0);
export function render(name, v = 0) { const [sec, db, , make] = D[name]; let h = 7; for (const c of name) h = (h * 31 + c.charCodeAt(0)) % 100003; const o = buf(sec); make(o, rng(h + v * 7919), v); return finish(highpass(o, 25), db); }
// Fire crackle that loops without a seam (the end is cross-faded into the start)
export function fireLoop() { const n = 3, x = 0.3, r = rng(4242), a = buf(n + x), c = at(n); noise(a, r, { g: 0.6, d: 1e4, f: 520, len: n + x, q: 0.6 }); noise(a, r, { g: 0.12, d: 1e4, type: 'bp', f: 2600, len: n + x, grain: 0.5 }); for (let i = 0; i < 70; i++) click(a, r, r() * (n + x - 0.05), 0.4 + r() * 1.3, 1500 + r() * 3500, 0.002 + r() * 0.004); for (let i = 0; i < a.length - c; i++) { const k = i / (a.length - c); a[i] = a[i] * Math.sqrt(k) + a[c + i] * Math.sqrt(1 - k); } const o = a.slice(0, c), p = peak(o); const g = Math.min(0.9 / p, Math.pow(10, (-19 - loudness(o)) / 20)); for (let i = 0; i < o.length; i++) o[i] *= g; return o; }
