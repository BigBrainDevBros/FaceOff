// "Snowline": an original map. A cable car station high up, 2000 x 2200 units, fresh snow under a thin winter sun.
// The hall with the big wheel is the middle: two doors on the ground, a gallery above it reached from a terrace.
// South-west and north-east a lodge with rooms, south-east and north-west a small wood; two garages for parked cabins.
// The map turns by 180 degrees: what one team has on its left, the other has on its left too. Team 0 starts south (+z).
//
//   north      lodge side ->  court  passage   NW wood | N square | NE lodge
//   middle     west garage | hall with the wheel | east garage
//   south      SW lodge | S square | SE wood    passage  court
import { createKit, spread } from './kit.js';
import * as NAV from './snowline.nav.js';

const K = createKit(), { box, clip, ngon, mound } = K, sides = [1, -1];
const SNOW = '#f3f6fa', PINE = '#7a5238', DARK = '#54392a', RED = '#a4473a', BLUE = '#50708a', CREAM = '#e9dcc3', GREY = '#a9adb0', STONE = '#9c9a96', OAK = '#b08a5e', MUSTARD = '#c89a45', SLATE = '#5b646d', TRIM = '#d8cbb3', GREEN = '#4d6b58';
// every helper takes the south half; s = -1 turns it by 180 degrees
const flip = { '+x': '-x', '-x': '+x', '+z': '-z', '-z': '+z' }, dir = (s, d) => (s > 0 ? d : flip[d]);
const span = (s, a, b) => (s > 0 ? [a, b] : [-b, -a]);
const pbox = (s, x0, x1, y0, y1, z0, z1, ...r) => box(...span(s, x0, x1), y0, y1, ...span(s, z0, z1), ...r);
const pclip = (s, x0, x1, y0, y1, z0, z1) => clip(...span(s, x0, x1), y0, y1, ...span(s, z0, z1));
const pstairs = (s, x0, x1, y0, y1, z0, z1, d, tint) => K.stairs(...span(s, x0, x1), y0, y1, ...span(s, z0, z1), dir(s, d), tint);
const pp = (s, kind, x, y, z, face = 0, o = {}) => K.prop(kind, s * x, y, s * z, typeof face === 'string' ? dir(s, face) : face + (s > 0 ? 0 : Math.PI), o.to ? { ...o, to: [s * o.to[0], o.to[1], s * o.to[2]] } : o);
const wall = (s, face, at, a0, a1, y0, y1, o = {}) => K.facade(dir(s, face), s * at, ...span(s, a0, a1), y0, y1, { baseTint: '#8d8b88', trim: TRIM, ...o, gaps: (o.gaps || []).map((g) => span(s, ...g)).sort((a, b) => a[0] - b[0]), pipe: (o.pipe || []).map((v) => s * v), floors: (o.floors || []).map((f) => ({ ...f, at: f.at.map((v) => s * v) })) });

// ---- ground ------------------------------------------------------------------------------------------------------------
box(-280, 280, -48, 0, -200, 200, 'planks', '#8f6f52');
box(-1080, -280, -48, 0, -200, 200, 'snow', SNOW); box(280, 1080, -48, 0, -200, 200, 'snow', SNOW);
for (const s of sides) {
  pbox(s, -1080, 0, -48, 0, 200, 640, 'snow', SNOW); pbox(s, 0, 1080, -48, 0, 200, 640, 'snow', SNOW); pbox(s, -1080, -480, -48, 0, 640, 1180, 'snow', SNOW); pbox(s, 480, 1080, -48, 0, 640, 1180, 'snow', SNOW);
  pbox(s, -480, 480, -48, 0, 640, 1180, 'sett', '#c3c8cf'); // swept clean between the houses
  pbox(s, -906, -574, 0, 2, 434, 766, 'planks', '#9a7a5c', { bevel: 0 }); pbox(s, -1000, -652, 0, 2, -176, 196, 'conc', '#a9adb2', { bevel: 0 });
}

// ---- outer walls: a dry stone wall against avalanches, snow on top ---------------------------------------------------------
for (const s of sides) {
  pbox(s, -1080, -1000, 0, 236, -200, 780, 'stone', STONE); pbox(s, 1000, 1080, 0, 236, 200, 900, 'stone', STONE);
  pbox(s, -1080, -720, 0, 280, 780, 1180, 'planks', PINE); pbox(s, 720, 1080, 0, 260, 900, 1180, 'planks', BLUE);
  pbox(s, -720, -240, 0, 250, 1100, 1180, 'stone', STONE); pbox(s, -240, 360, 0, 300, 1100, 1180, 'stucco', CREAM); pbox(s, 360, 720, 0, 250, 1100, 1180, 'stone', STONE);
  for (let i = 0; i < 6; i++) { pp(s, 'cushion', -1040, 236, -110 + i * 160, 0, { w: 88, d: 170, h: 26 }); if (i < 5) pp(s, 'cushion', 1040, 236, 270 + i * 140, 0, { w: 88, d: 150, h: 26 }); }
  pp(s, 'cushion', -480, 250, 1140, 0, { w: 490, d: 88, h: 22 }); pp(s, 'cushion', 540, 250, 1140, 0, { w: 370, d: 88, h: 22 });
}
// ---- station houses between the starts and the squares -------------------------------------------------------------------------
for (const s of sides) {
  pbox(s, -480, -240, 0, 240, 640, 940, 'planks', RED); pbox(s, -240, -20, 0, 280, 640, 940, 'stucco', CREAM);
  pbox(s, 110, 330, 0, 280, 640, 940, 'stucco', '#dcd3c4'); pbox(s, 330, 480, 0, 230, 640, 940, 'planks', GREEN); pbox(s, -20, 110, 140, 280, 640, 940, 'stucco', '#e2d8c5');
  pbox(s, -20, 24, 0, 140, 770, 800, 'planks', DARK); // half a wall in the passage: no straight look from the start into the square
  // covered ways out of the start court
  pbox(s, -480, -240, 0, 200, 940, 964, 'planks', DARK); pbox(s, -480, -240, 0, 200, 1080, 1100, 'planks', DARK); pbox(s, -480, -240, 132, 200, 964, 1080, 'planks', DARK);
  pbox(s, 360, 480, 0, 200, 940, 964, 'planks', DARK); pbox(s, 360, 480, 0, 200, 1080, 1100, 'planks', DARK); pbox(s, 360, 480, 132, 200, 964, 1080, 'planks', DARK);
}
for (const s of sides) {
  for (const [at, f] of [[640, '-z'], [940, '+z']]) pp(s, 'archway', 45, 0, at, f, { w: 130, h: 140, tint: TRIM });
  pp(s, 'frame', -240, 0, 1022, '+x', { w: 116, h: 132, t: 10, look: 'planks', tint: MUSTARD }); pp(s, 'frame', -480, 0, 1022, '-x', { w: 116, h: 132, t: 10, look: 'planks', tint: MUSTARD });
  pp(s, 'frame', 360, 0, 1022, '-x', { w: 116, h: 132, t: 10, look: 'planks', tint: MUSTARD }); pp(s, 'frame', 480, 0, 1022, '+x', { w: 116, h: 132, t: 10, look: 'planks', tint: MUSTARD });
  pp(s, 'hanglamp', -360, 132, 1022, 0); pp(s, 'hanglamp', 420, 132, 1022, 0); pp(s, 'hanglamp', 60, 140, 720, 0); pp(s, 'hanglamp', 60, 140, 870, 0);
}

// ---- the hall ----------------------------------------------------------------------------------------------------------------------
const HW = '#86685a';
for (const s of sides) {
  // long wall: door x 60..180, and a band of windows that can be seen but not climbed through
  pbox(s, -280, 60, 0, 250, 184, 200, 'planks', HW); pbox(s, 180, 280, 0, 250, 184, 200, 'planks', HW); pbox(s, 60, 180, 130, 250, 184, 200, 'planks', HW);
  // short wall west: door z -140..-30 on the ground, door z 122..182 on the gallery
  pbox(s, -280, -264, 0, 250, -184, -140, 'planks', HW); pbox(s, -280, -264, 130, 250, -140, -30, 'planks', HW); pbox(s, -280, -264, 0, 250, -30, 118, 'planks', HW); pbox(s, -280, -264, 0, 136, 118, 184, 'planks', HW); pbox(s, -280, -264, 232, 250, 118, 184, 'planks', HW);
  // gallery with a board parapet and a gap to jump down
  pbox(s, -264, 60, 124, 136, 118, 184, 'planks', OAK); pbox(s, -40, 40, 124, 136, 0, 118, 'planks', OAK);
  pbox(s, -190, -40, 136, 176, 118, 124, 'planks', PINE); pbox(s, 40, 46, 136, 176, 30, 118, 'planks', PINE); pbox(s, 54, 60, 136, 176, 118, 184, 'planks', PINE);
  for (const [x, z] of [[-150, 124], [50, 124]]) pbox(s, x - 7, x + 7, 0, 124, z - 6, z + 8, 'planks', DARK);
  pp(s, 'frame', 120, 0, 200, '+z', { w: 120, h: 130, t: 10, look: 'planks', tint: MUSTARD }); pp(s, 'frame', -280, 0, -85, '-x', { w: 110, h: 130, t: 10, look: 'planks', tint: MUSTARD }); pp(s, 'frame', -280, 136, 151, '-x', { w: 66, h: 96, t: 8, look: 'planks', tint: MUSTARD });
  pbox(s, 196, 264, 0, 60, -30, 22, 'wood', OAK, { model: 'crate' }); pbox(s, -264, -176, 0, 46, 40, 84, 'wood', PINE, { model: 'bench' });
  for (const [x, z] of [[-150, 20], [150, 110]]) pp(s, 'hanglamp', x, 250, z, 0); pp(s, 'hanglamp', -120, 124, 156, 0);
  pp(s, 'truss', 0, 250, 90, 0, { w: 528, h: 24 });
  wall(s, '+z', 200, -280, 280, 0, 250, { gaps: [[60, 180]], floors: [{ y: 150, at: [-220, -130, -40, 230], kind: 'factorywindow', w: 64, h: 56 }, { y: 48, at: [-200, -110, -20], kind: 'window', w: 56, h: 64, shutter: RED }] });
  wall(s, '-x', -280, -200, 200, 0, 250, { gaps: [[-140, -30]], cornice: true, floors: [{ y: 150, at: [-85, 40], kind: 'factorywindow', w: 64, h: 56 }] });
  pp(s, 'sign', 120, 150, 202, '+z', { w: 128, h: 26, text: 'GONDELBAHN', tint: '#7a2f28' });
  pp(s, 'icicles', -120, 238, 208, '+z', { w: 260 }); pp(s, 'icicles', 230, 238, 208, '+z', { w: 90 });
}
ngon(0, 0, 66, 18, 0, 92, 'paint', '#7f8d96', { model: 'drum' }); K.prop('tyrebull', 0, 92, 0, 0, { r: 82 });
box(-300, 300, 250, 262, -220, 220, 'planks', DARK); K.prop('tileroof', 0, 262, 0, 0, { w: 620, d: 460, h: 96, look: 'snow', tint: SNOW }); clip(-300, 300, 262, 470, -220, 220);

// ---- terraces: up the stairs, over the way to the garage, into the gallery ---------------------------------------------------------------
for (const s of sides) {
  pbox(s, -560, -280, 122, 136, 112, 320, 'planks', OAK); pstairs(s, -560, -462, 0, 136, 320, 524, '-z', '#a7a39c');
  for (const [x, z] of [[-548, 124], [-420, 124], [-548, 308], [-420, 308], [-296, 308]]) pbox(s, x - 9, x + 9, 0, 122, z - 9, z + 9, 'planks', DARK, { model: 'column' });
  pbox(s, -452, -280, 136, 178, 312, 320, 'planks', PINE); pbox(s, -560, -553, 136, 178, 170, 320, 'planks', PINE); pbox(s, -470, -462, 136, 178, 320, 420, 'planks', PINE); pbox(s, -420, -330, 136, 178, 112, 119, 'planks', PINE);
  pbox(s, -400, -340, 136, 186, 210, 262, 'wood', OAK, { model: 'crate' }); pbox(s, -540, -470, 136, 168, 128, 154, 'wood', PINE, { model: 'bench' });
  pbox(s, -440, -376, 0, 96, 226, 290, 'planks', OAK, { model: 'stack' }); // under the terrace: closes the look from the lodge yard to the far square
  pp(s, 'hanglamp', -420, 122, 190, 0); pp(s, 'cushion', -400, 178, 316, 0, { w: 60, d: 12, h: 5 });
  pp(s, 'icicles', -366, 122, 322, '+z', { w: 160 });
}

// ---- squares -----------------------------------------------------------------------------------------------------------------------------------
for (const s of sides) {
  // drawn whole, solid in three pieces: a shot over the blade passes in front of the cab
  pbox(s, 236, 372, 0, 104, 410, 560, 'paint', RED, { model: 'groomer', front: dir(s, '-z'), nohull: true, noshoot: true });
  for (const [y0, y1, a, b, in_] of [[0, 38, 410, 424, 0], [0, 60, 424, 560, 0], [60, 104, 442, 554, 6]]) pbox(s, 236 + in_, 372 - in_, y0, y1, a, b, 'paint', RED, { hide: true });
  pbox(s, -330, -250, 0, 112, 520, 600, 'planks', MUSTARD, { model: 'booth', front: dir(s, '-z') });
  pbox(s, -170, 30, 0, 46, 420, 458, 'snow', SNOW, { model: 'bank' }); pbox(s, -262, -206, 0, 46, 350, 440, 'snow', SNOW, { model: 'bank' });
  pbox(s, 60, 170, 0, 104, 290, 376, 'paint', BLUE, { model: 'gondola' }); pbox(s, -120, -40, 0, 34, 590, 616, 'wood', PINE, { model: 'bench' });
  pbox(s, 300, 392, 0, 46, 240, 284, 'snow', SNOW, { model: 'bank' });
  // snow fence to the wood
  pbox(s, 480, 494, 0, 124, 430, 640, 'planks', DARK); pbox(s, 480, 494, 0, 124, 200, 300, 'planks', DARK); pclip(s, 474, 500, 124, 440, 430, 640); pclip(s, 474, 500, 124, 440, 200, 300);
  for (const [z, d] of [[535, 210], [250, 100]]) pp(s, 'cushion', 487, 124, z, 0, { w: 26, d, h: 8 });
  pp(s, 'skis', -160, 0, 638, '-z', { w: 130 }); pp(s, 'weeds', 140, 0, 630, 2, { n: 2 });
}

// ---- lodge --------------------------------------------------------------------------------------------------------------------------------------------
for (const s of sides) {
  const L = '#8d6244';
  pbox(s, -1000, -920, 0, 250, 420, 780, 'planks', PINE); // rooms nobody enters
  pbox(s, -920, -700, 0, 200, 766, 780, 'planks', L); pbox(s, -600, -560, 0, 200, 766, 780, 'planks', L); pbox(s, -700, -600, 126, 200, 766, 780, 'planks', L); // south wall, door
  pbox(s, -920, -906, 0, 200, 434, 766, 'planks', L); pbox(s, -920, -890, 0, 200, 420, 434, 'planks', L); pbox(s, -790, -560, 0, 200, 420, 434, 'planks', L); pbox(s, -890, -790, 126, 200, 420, 434, 'planks', L); // north wall, door
  pbox(s, -574, -560, 0, 200, 434, 540, 'planks', L); pbox(s, -574, -560, 0, 200, 640, 766, 'planks', L); pbox(s, -574, -560, 126, 200, 540, 640, 'planks', L); // east wall, door
  pbox(s, -756, -744, 0, 200, 434, 530, 'planks', PINE); pbox(s, -756, -744, 0, 200, 620, 660, 'planks', PINE); pbox(s, -756, -744, 126, 200, 530, 620, 'planks', PINE); pbox(s, -920, -744, 0, 200, 660, 672, 'planks', PINE); // two rooms and a store
  pbox(s, -930, -550, 200, 212, 410, 790, 'planks', DARK); pp(s, 'tileroof', -780, 212, 600, 0, { w: 480, d: 410, h: 120, look: 'snow', tint: SNOW }); pclip(s, -1000, -550, 212, 440, 410, 790);
  pbox(s, -906, -860, 0, 46, 540, 640, 'wood', OAK, { model: 'crate' }); pbox(s, -700, -640, 0, 46, 480, 570, 'wood', OAK, { model: 'crate' }); pbox(s, -744, -700, 0, 96, 640, 766, 'paint', BLUE, { model: 'cabinet' }); 
  for (const [x, z] of [[-830, 540], [-660, 600]]) pp(s, 'hanglamp', x, 200, z, 0);
  for (const [x, z, f, w] of [[-650, 780, '+z', 100], [-840, 420, '-z', 100], [-560, 590, '+x', 100], [-744, 575, '+x', 90]]) pp(s, 'frame', x, 0, z, f, { w, h: 126, t: 9, look: 'planks', tint: MUSTARD });
  wall(s, '-z', 420, -1000, -560, 0, 200, { gaps: [[-890, -790]], floors: [{ y: 56, at: [-960, -720, -630], kind: 'window', w: 60, h: 66, shutter: GREEN }] });
  wall(s, '+x', -560, 420, 780, 0, 200, { gaps: [[540, 640]], floors: [{ y: 56, at: [488, 706], kind: 'window', w: 60, h: 66, shutter: GREEN }] });
  wall(s, '+z', 780, -720, -560, 0, 200, { gaps: [[-700, -600]] }); pp(s, 'walllamp', -590, 112, 782, '+z'); pp(s, 'walllamp', -774, 112, 418, '-z'); pp(s, 'walllamp', -558, 112, 656, '+x');
  pp(s, 'icicles', -640, 200, 406, '-z', { w: 150 });
}

// ---- garage for parked cabins ----------------------------------------------------------------------------------------------------------------------------
for (const s of sides) {
  const G = '#6d7f8c';
  pbox(s, -1000, -900, 0, 180, 196, 208, 'planks', G); pbox(s, -780, -640, 0, 180, 196, 208, 'planks', G); pbox(s, -900, -780, 132, 180, 196, 208, 'planks', G);
  pbox(s, -880, -640, 0, 180, -188, -176, 'planks', G); pbox(s, -1000, -880, 132, 180, -188, -176, 'planks', G);
  pbox(s, -652, -640, 0, 180, -176, 20, 'planks', G); pbox(s, -652, -640, 0, 180, 140, 196, 'planks', G); pbox(s, -652, -640, 132, 180, 20, 140, 'planks', G);
  pbox(s, -1010, -626, 180, 190, -196, 214, 'paint', '#7d8790', { model: 'sheetroof' }); pclip(s, -1010, -626, 190, 440, -196, 214);
  pbox(s, -880, -770, 0, 104, -46, 44, 'paint', RED, { model: 'gondola' }); pbox(s, -1000, -950, 0, 46, 60, 130, 'wood', OAK, { model: 'crate' }); pbox(s, -760, -700, 0, 46, 130, 180, 'wood', OAK, { model: 'crate' }); pbox(s, -960, -900, 0, 46, -130, -84, 'wood', OAK, { model: 'crate' }); pbox(s, -738, -690, 0, 96, -176, -110, 'paint', BLUE, { model: 'cabinet' });
  for (const z of [-110, 110]) pp(s, 'hanglamp', -825, 180, z, 0);
  for (const [x, z, f, w] of [[-840, 208, '+z', 120], [-940, -188, '-z', 120], [-640, 80, '+x', 120]]) pp(s, 'frame', x, 0, z, f, { w, h: 132, t: 9, look: 'planks', tint: MUSTARD });
  pp(s, 'cushion', -700, 200, 0, 0, { w: 100, d: 390, h: 14 }); pp(s, 'cushion', -900, 200, 0, 0, { w: 190, d: 390, h: 14 });
  pbox(s, -580, -510, 0, 46, -60, 20, 'snow', SNOW, { model: 'bank' }); pbox(s, -470, -400, 0, 96, -260, -200, 'planks', OAK, { model: 'stack' });
}

// ---- wood ---------------------------------------------------------------------------------------------------------------------------------------------------------
const tree = (s, x, z, r = 58, h = 210) => { ngon(s * x, s * z, 9, 7, 0, 96, 'wood', '#5b4637', { model: 'trunk' }); K.mound(s * x, s * z, r * 0.92, r * 0.14, 9, 96, 92 + h, 'planks', '#3f5a48', { model: 'fircrown', mat: 'wood', r }); };
for (const s of sides) {
  for (const [x, z, r, h] of [[580, 560, 60, 230], [700, 760, 62, 240], [870, 820, 56, 210], [930, 620, 60, 220], [760, 520, 56, 200], [640, 370, 60, 230], [900, 420, 58, 220], [560, 820, 54, 200], [780, 290, 54, 200]]) tree(s, x, z, r, h);
  mound(s * 650, s * 650, 62, 26, 8, 0, 84, 'stone', GREY, { rough: 0.6, cap: true, turn: s > 0 ? 0 : Math.PI }); mound(s * 850, s * 700, 50, 22, 7, 0, 60, 'stone', GREY, { rough: 0.6, cap: true, turn: s > 0 ? 0 : Math.PI }); mound(s * 850, s * 530, 66, 28, 9, 0, 88, 'stone', '#9b9fa3', { rough: 0.6, cap: true, turn: s > 0 ? 0 : Math.PI });
  mound(s * 730, s * 410, 48, 20, 7, 0, 58, 'stone', GREY, { rough: 0.5, cap: true, turn: s > 0 ? 0 : Math.PI });
  pbox(s, 560, 660, 0, 48, 460, 496, 'planks', OAK, { model: 'stack' }); pbox(s, 940, 1000, 0, 96, 480, 560, 'planks', OAK, { model: 'stack' });
  // wall between the wood and the lodge side, two ways through
  pbox(s, 494, 560, 0, 130, 200, 214, 'planks', DARK); pbox(s, 660, 860, 0, 130, 200, 214, 'planks', DARK); pbox(s, 960, 1000, 0, 130, 200, 214, 'planks', DARK);
  pp(s, 'cushion', 760, 130, 207, 0, { w: 200, d: 26, h: 8 }); pclip(s, 660, 860, 130, 440, 196, 218); pclip(s, 494, 560, 130, 440, 196, 218); pclip(s, 960, 1000, 130, 440, 196, 218);
  pbox(s, 560, 640, 0, 46, 970, 1030, 'wood', OAK, { model: 'crate' }); pbox(s, -640, -560, 0, 96, 900, 960, 'planks', OAK, { model: 'stack' });
  pbox(s, 610, 720, 0, 46, 880, 920, 'snow', SNOW, { model: 'bank' });
}

// ---- starts -------------------------------------------------------------------------------------------------------------------------------------------------------------
for (const s of sides) {
  pbox(s, -20, 110, 0, 96, 996, 1034, 'wood', s > 0 ? BLUE : RED, { model: 'stall' });
  pbox(s, -240, -180, 0, 46, 940, 990, 'wood', OAK, { model: 'crate' }); pbox(s, 290, 350, 0, 46, 940, 984, 'snow', SNOW, { model: 'bank' });
  pp(s, 'skis', 200, 0, 942, '+z', { w: 120 }); pp(s, 'cable', -230, 226, 942, 0, { to: [350, 232, 1096] });
}

// ---- wall dressing ---------------------------------------------------------------------------------------------------------------------------------------------------------
const W = (y, at, o = {}) => ({ y, at, ...o }), T1 = { shutter: RED }, T2 = { shutter: BLUE }, T3 = { shutter: GREEN };
for (const s of sides) {
  const a = s > 0 ? T1 : T2;
  wall(s, '-z', 640, -480, -240, 0, 240, { floors: [W(60, [-430, -290], { ...T3, w: 60, h: 66 }), W(160, [-360], { kind: 'factorywindow', w: 70, h: 48 })] });
  wall(s, '-z', 640, -240, 330, 0, 280, { gaps: [[-20, 110]], course: [148], floors: [W(168, [-190, -90, 45, 170, 270], a), W(48, [-190], { w: 48, h: 66, bars: true }), W(0, [220], { kind: 'door', w: 64, h: 112, tint: s > 0 ? RED : BLUE })] });
  wall(s, '-z', 640, 330, 480, 0, 230, { floors: [W(60, [420], { ...T2, w: 60, h: 66 })] });
  wall(s, '+z', 940, -240, 360, 0, 280, { gaps: [[-20, 110]], course: [148], floors: [W(168, [-190, -90, 45, 170, 280], a), W(0, [-110], { kind: 'door', w: 64, h: 112, tint: s > 0 ? BLUE : RED }), W(48, [270], { w: 48, h: 66, bars: true })] });
  wall(s, '-z', 1100, -240, 360, 0, 300, { course: [150], floors: [W(174, spread(-190, 310, 6), a), W(0, [-60], { kind: 'door', w: 70, h: 116, tint: MUSTARD }), W(52, [180], { w: 56, h: 66, shutter: RED })], pipe: [348] });
  wall(s, '+x', -240, 940, 1100, 0, 200, { gaps: [[964, 1080]] }); wall(s, '-x', 360, 940, 1100, 0, 200, { gaps: [[964, 1080]] }); wall(s, '-x', -480, 940, 1100, 0, 200, { gaps: [[964, 1080]] }); wall(s, '+x', 480, 940, 1100, 0, 200, { gaps: [[964, 1080]] });
  wall(s, '-x', -480, 640, 940, 0, 240, { floors: [W(60, [740], { ...T3, w: 60, h: 66 })] }); wall(s, '+x', 480, 640, 940, 0, 230, { floors: [W(60, [760, 870], { ...T2, w: 60, h: 66 })] });
  wall(s, '+x', -720, 780, 1100, 0, 280, { floors: [W(60, [850, 1030], { ...T1, w: 60, h: 66 }), W(170, [850, 940, 1030], { ...T1, w: 60, h: 66 })] }); wall(s, '-x', 720, 900, 1100, 0, 260, { floors: [W(0, [1010], { kind: 'rolldoor', w: 110, h: 120, tint: '#8a8f94' })] });
  wall(s, '-z', 900, 720, 1000, 0, 260, { floors: [W(150, [790, 900], { kind: 'factorywindow', w: 70, h: 52 })] });
  for (const [x, y, z, f] of [[-36, 118, 942, '+z'], [126, 118, 942, '+z'], [-36, 118, 638, '-z'], [126, 118, 638, '-z'], [46, 112, 202, '+z'], [194, 112, 202, '+z'], [-282, 112, -18, '-x'], [-482, 112, 1090, '-x'], [482, 112, 1090, '+x']]) pp(s, 'walllamp', x, y, z, f);
  pp(s, 'sign', 45, 226, 638, '-z', { w: 150, h: 30, text: s > 0 ? 'TALSTATION' : 'BERGSTATION', tint: s > 0 ? '#2f4a5e' : '#7a2f28' });
  for (const [x, z, w] of [[-360, 634, 200], [220, 634, 190], [-120, 946, 170]]) pp(s, 'icicles', x, x < -240 ? 228 : 268, z, z < 700 ? '-z' : '+z', { w });
  // roofs under snow
  for (const [x0, x1, z0, z1, y] of [[-480, -240, 640, 940, 240], [-240, 330, 640, 940, 280], [330, 480, 640, 940, 230], [-1080, -720, 780, 1180, 280], [720, 1080, 900, 1180, 260], [-240, 360, 1100, 1180, 300]]) pp(s, 'tileroof', (x0 + x1) / 2, y - 2, (z0 + z1) / 2, 0, { w: x1 - x0 + 26, d: z1 - z0 + 26, h: Math.min(120, (z1 - z0) * 0.32), look: 'snow', tint: SNOW });
  for (const [x, w] of [[-360, 240], [420, 120]]) pp(s, 'cushion', x, 200, 1020, 0, { w: w + 14, d: 172, h: 16 });
}

// ---- the line itself, and the mountain (never reachable) -------------------------------------------------------------------------------------------------------------------------
for (const s of sides) {
  pp(s, 'pylon', 0, 0, 1380, 0, { h: 780 });
  for (const x of [-40, 40]) pp(s, 'cable', x, 300, 200, 0, { to: [x, 770, 1380] });
  for (const [x, z] of [[40, 430], [-40, 760], [40, 1090]]) pp(s, 'cabin', x, 300 + (470 * (z - 200)) / 1180 - 168, z, 0, { tint: [RED, MUSTARD, BLUE][Math.round(z / 330) % 3] });
  const R = (i) => { const v = Math.sin(i * 91.7 + 3.1) * 43758.5; return v - Math.floor(v); };
  for (let i = 0; i < 16; i++) { const side = i < 9, t = R(i), u = R(i + 40); pp(s, 'fir', side ? -1140 - u * 190 : -900 + i * 0 + t * 1500, 0, side ? -1050 + (i / 9) * 2150 : 1250 + u * 160, i, { h: 420 + R(i + 80) * 220 }); }
  for (const [x, z, w, d, h, tint, seed] of [[-620, 1480, 380, 280, 330, '#8d6244', 3], [480, 1500, 340, 280, 300, CREAM, 5], [1440, 700, 340, 340, 320, '#8a4a3c', 8]]) pp(s, 'house', x, 0, z, 0, { w, d, h, tint, shutter: GREEN, seed, roof: 'snow' });
}
clip(-1080, 1080, 440, 456, -1180, 1180);

const S = (z, yaw) => [-60, 60, 180, -160].map((x) => ({ pos: [(yaw ? -1 : 1) * (x + 45), 0, z], yaw }));
const area = (zh, en, x0, x1, y0, y1, z0, z1) => ({ name: { zh, en }, min: [x0, y0, z0], max: [x1, y1, z1] });
const both = (zh, en, x0, x1, y0, y1, z0, z1) => [area('南' + zh, 'South ' + en, x0, x1, y0, y1, z0, z1), area('北' + zh, 'North ' + en, -x1, -x0, y0, y1, -z1, -z0)];
const turn = (via) => [...via, ...via.slice(0, -1).reverse().map(([x, y, z]) => [-x, y, -z])]; // a route that turns with the map
export default {
  id: 'snowline', name: { zh: '雪线', en: 'Snowline' }, modes: ['duel', 'duo'], twin: 'turn', navSpacing: 190,
  brushes: K.brushes, props: K.props, spawns: [S(1062, 0), S(-1062, Math.PI)],
  sky: 'winter', sun: { dir: [0.86, 0.50, 0.10], color: '#ffeeda', intensity: 3.3 }, lights: [],
  look: {
    sky: { zenith: [0.17, 0.33, 0.60], horizon: [0.66, 0.78, 0.90], haze: [0.98, 0.90, 0.80], glow: [1.0, 0.88, 0.70], cloud: [0.98, 1.0, 1.04], shade: [0.55, 0.62, 0.74], cover: 0.07, far: [0.22, 0.29, 0.40], near: [0.15, 0.21, 0.25], ground: [0.74, 0.79, 0.86], hills: 2, peak: 1 },
    fog: { color: '#c3d1de', density: 0.00026 }, env: [0.40, 0.49, 0.62],
    menu: [[[-420, 190, 560], [0, 120, 180]], [[-520, 186, 300], [-200, 130, 0]], [[420, 120, 560], [60, 150, 200]], [[230, 170, -160], [-60, 60, 60]], [[640, 100, 330], [320, 110, -40]], [[-700, 120, 330], [-420, 90, 160]]],
  },
  nav: { nodes: NAV.NAV_NODES, links: NAV.NAV_LINKS },
  zones: [
    { id: 'hall', name: { zh: '索道大厅', en: 'Wheel Hall' }, min: [-264, 0, -184], max: [264, 120, 184] },
    { id: 'west', name: { zh: '西车库', en: 'West Garage' }, min: [-1000, 0, -176], max: [-652, 170, 196] },
    { id: 'east', name: { zh: '东车库', en: 'East Garage' }, min: [652, 0, -196], max: [1000, 170, 176] },
  ],
  routes: [
    { id: 'hall', name: { zh: '穿过大厅', en: 'Through The Hall' }, via: [[60, 0, 1062], [70, 0, 850], [40, 0, 700], [120, 0, 240], [120, 0, 0], [0, 0, -100], [-120, 0, -240], [-40, 0, -700], [-70, 0, -850], [-60, 0, -1062]] },
    { id: 'terrace', name: { zh: '露台和廊桥', en: 'Terrace And Bridge' }, via: turn([[60, 0, 1062], [70, 0, 850], [-200, 0, 560], [-510, 0, 560], [-510, 136, 290], [-300, 136, 150], [0, 136, 140], [0, 136, 0]]) },
    { id: 'lodge', name: { zh: '西边木屋', en: 'West Lodge' }, via: [[-60, 0, 1062], [-360, 0, 1022], [-650, 0, 830], [-650, 0, 700], [-840, 0, 480], [-840, 0, 300], [-830, 0, 100], [-930, 0, -240], [-820, 0, -600], [-620, 0, -940], [-420, 0, -1022], [-60, 0, -1062]] },
    { id: 'wood', name: { zh: '东边树林', en: 'East Wood' }, via: [[60, 0, 1062], [420, 0, 1022], [620, 0, 940], [820, 0, 600], [930, 0, 240], [830, 0, -100], [840, 0, -300], [840, 0, -480], [650, 0, -700], [650, 0, -830], [360, 0, -1022], [60, 0, -1062]] },
  ].map((r) => ({ ...r, pts: (NAV.NAV_ROUTES || {})[r.id] || [] })),
  callouts: [
    area('索道大厅', 'Wheel Hall', -280, 280, -10, 123, -200, 200), area('廊桥', 'Gallery', -280, 280, 124, 260, -200, 200),
    ...both('出生点', 'Start', -240, 360, -10, 300, 940, 1100), ...both('门洞', 'Passage', -20, 110, -10, 200, 640, 940), ...both('露台', 'Terrace', -560, -280, 60, 300, 112, 524), ...both('木屋', 'Lodge', -920, -560, -10, 212, 420, 780),
    ...both('树林', 'Wood', 480, 1000, -10, 300, 200, 900), ...both('西侧院', 'Lodge Yard', -720, -240, -10, 300, 780, 1100), ...both('东侧院', 'Wood Yard', 360, 720, -10, 300, 900, 1100),
    area('西车库', 'West Garage', -1000, -640, -10, 190, -188, 208), area('东车库', 'East Garage', 640, 1000, -10, 190, -208, 188),
    ...both('广场', 'Square', -560, 480, -10, 300, 200, 640), ...both('木屋后', 'Behind Lodge', -1000, -560, -10, 300, 208, 420), area('西道', 'West Lane', -640, -280, -10, 121, -200, 200), area('东道', 'East Lane', 280, 640, -10, 121, -200, 200),
  ],
  bounds: { min: [-1080, -48, -1180], max: [1080, 456, 1180] },
  cover: [...(NAV.NAV_COVER || [])],
};
