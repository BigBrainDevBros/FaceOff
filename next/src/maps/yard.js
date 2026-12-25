// "Yard": an original map. A small freight depot in a sunny harbour quarter, 2200 x 2500 units.
// Three lanes run north-south. West: the rail lane, long sightline. Middle: a stone court with a customs booth, an
// arcade and a raised terrace. East: the warehouse, close quarters, floor at 64. Team 0 starts south (+z), team 1 north (-z).
// The big walls mirror across z = 0 so both sides need the same time to every lane; cover and dressing differ.
//
//   x  -1100 ... -700 | -700 ... -420 | -420 ........ 380 | 400 ........ 1100
//      rail lane      | block, tunnel | court    terrace  | warehouse / truck bays
import { createKit, spread } from './kit.js';
import * as NAV from './yard.nav.js';

const K = createKit(), { box, ramp, clip, ngon, stairs, prop, facade } = K;
const OCHRE = '#d9b07a', SAND = '#dcc9a6', ROSE = '#cf9a80', WHITE = '#e4dccb', PALE = '#cfc6ae', TRIM = '#ddd2bb', BASE = '#a39a8a', TILE = '#bf6c48', BRICK = '#c08a72';
const WOOD = '#b69468', GREEN = '#5d7a6c', BLUE = '#58788c', TEAL = '#4f7f80', RUST = '#a4583c', GREY = '#8d9294';
const sides = [[1, 'S'], [-1, 'N']];
// mirrored box: z given for the south half
const mbox = (s, x0, x1, y0, y1, z0, z1, ...r) => box(x0, x1, y0, y1, Math.min(s * z0, s * z1), Math.max(s * z0, s * z1), ...r);

// ---- ground -------------------------------------------------------------------------------------------------------
box(-1180, -700, -48, 0, -1300, 1300, 'sett', '#b3aca0');
box(-700, 380, -48, 0, -620, 620, 'flag', '#cbbd9f');
box(-700, 420, -48, 0, 620, 1300, 'sett', '#b8ad9b');
box(-700, 420, -48, 0, -1300, -620, 'flag', '#c4b9a2');
box(420, 1180, -48, 0, 620, 1300, 'asphalt', '#8f8d89');
box(420, 1180, -48, 0, -1300, -620, 'asphalt', '#8f8d89');
box(380, 1180, -48, 64, -620, 620, 'conc', '#a9a59c');

// ---- outer walls ----------------------------------------------------------------------------------------------------
box(-1180, -1100, 0, 300, -420, 420, 'brick', BRICK);
for (const [s] of sides) {
  mbox(s, -1180, -1100, 0, 248, 420, 1300, s > 0 ? 'stucco' : 'brick', s > 0 ? SAND : '#b8937f');
  mbox(s, -1100, -420, 0, 280, 1236, 1300, 'stucco', s > 0 ? ROSE : SAND);
  mbox(s, -420, 460, 0, 330, 1236, 1300, 'stucco', s > 0 ? OCHRE : WHITE);
  mbox(s, 460, 1100, 0, 220, 1236, 1300, 'brick', s > 0 ? BRICK : '#b8937f');
  mbox(s, 1100, 1180, 0, 240, 620, 1300, 'brick', s > 0 ? '#b8937f' : BRICK);
}
// ---- west block between the rail lane and the court, with the crooked tunnel ----------------------------------------
for (const [s] of sides) mbox(s, -700, -420, 0, 264, 208, 1080, 'stucco', s > 0 ? SAND : ROSE);
box(-700, -624, 0, 128, -80, 208, 'stucco', SAND);
box(-496, -420, 0, 128, -208, 80, 'stucco', PALE);
box(-700, -420, 128, 264, -208, 208, 'stucco', PALE);
box(-624, -576, 0, 48, 152, 200, 'wood', WOOD, { model: 'crate' });
box(-544, -496, 0, 40, -200, -168, 'wood', WOOD, { model: 'crate' });

// ---- buildings between the starts and the court, each with one archway ------------------------------------------------
// The west half has a second way through: an alley with a double bend that comes out under the arcade.
for (const [s, tint] of [[1, OCHRE], [-1, WHITE]]) {
  mbox(s, -100, 60, 140, 300, 620, 940, 'stucco', tint); mbox(s, 60, 420, 0, 300, 620, 940, 'stucco', tint);
  mbox(s, -420, -100, 132, 300, 620, 940, 'stucco', tint); mbox(s, -316, -100, 0, 132, 620, 710, 'stucco', tint);
  mbox(s, -190, -100, 0, 132, 710, 940, 'stucco', tint); mbox(s, -420, -290, 0, 132, 810, 940, 'stucco', tint);
  mbox(s, -420, -376, 0, 46, 764, 810, 'wood', '#94714c', { model: 'crate' });
  prop('frame', -240, 0, s * 940, s > 0 ? '+z' : '-z', { w: 100, h: 132, t: 10, look: 'stone', tint: TRIM });
  prop('walllamp', -290, 104, s * 850, '+x'); prop('walllamp', -318, 104, s * 709, s > 0 ? '+z' : '-z');
}
prop('archway', -20, 0, 620, '-z', { w: 160, h: 140, tint: TRIM }); prop('archway', -20, 0, 940, '+z', { w: 160, h: 140, tint: TRIM });
prop('archway', -20, 0, -620, '+z', { w: 160, h: 140, tint: TRIM }); prop('archway', -20, 0, -940, '-z', { w: 160, h: 140, tint: TRIM });

for (const [s] of sides) {
  // gate from the start to the truck bay
  mbox(s, 420, 460, 0, 240, 940, 1000, 'stucco', s > 0 ? OCHRE : WHITE); mbox(s, 420, 460, 0, 240, 1140, 1236, 'stucco', s > 0 ? OCHRE : WHITE);
  mbox(s, 420, 460, 130, 240, 1000, 1140, 'stucco', s > 0 ? OCHRE : WHITE); mbox(s, 420, 460, 0, 300, 640, 940, 'stucco', s > 0 ? OCHRE : WHITE);
  // gate to the rail lane
  mbox(s, -700, -420, 136, 264, 1080, 1236, 'stucco', s > 0 ? SAND : ROSE);
  // warehouse end wall with the dock door
  mbox(s, 380, 760, 0, 284, 620, 640, 'brick', BRICK); mbox(s, 888, 1100, 0, 284, 620, 640, 'brick', BRICK); mbox(s, 760, 888, 184, 284, 620, 640, 'brick', BRICK);
  mbox(s, 760, 888, 0, 64, 620, 640, 'conc', '#aca79b'); // door sill: the floor between hall and dock
  prop('frame', 824, 64, s * 640, s > 0 ? '+z' : '-z', { w: 128, h: 120, t: 10, look: 'paint', tint: GREY });
  prop('frame', 824, 64, s * 620, s > 0 ? '-z' : '+z', { w: 128, h: 120, t: 10, look: 'paint', tint: GREY });
  // loading dock: stairs on one side, ramp in front
  mbox(s, 600, 1000, 0, 64, 640, 760, 'conc', '#b5afa3', { bevel: 1.5 });
  stairs(504, 600, 0, 64, s > 0 ? 648 : -752, s > 0 ? 752 : -648, '+x', '#b5afa3');
  ramp(900, 1000, 0, 64, s > 0 ? 760 : -904, s > 0 ? 904 : -760, s > 0 ? '-z' : '+z', 'conc', '#aaa598');
  for (const x of [620, 780, 880]) prop('bumper', x, 40, s * 760, s > 0 ? '+z' : '-z');
}
// ---- warehouse ------------------------------------------------------------------------------------------------------
// west wall (towards the terrace): two doors, thin enough to shoot through
box(380, 400, 0, 284, 236, 620, 'brick', BRICK); box(380, 400, 0, 284, -620, -236, 'brick', BRICK); box(380, 400, 0, 284, -140, 140, 'brick', BRICK);
box(380, 400, 180, 284, 140, 236, 'brick', BRICK); box(380, 400, 180, 284, -236, -140, 'brick', BRICK);
for (const s of [1, -1]) for (const f of ['+x', '-x']) prop('frame', f === '+x' ? 400 : 380, 64, s * 188, f, { w: 96, h: 116, t: 9, look: 'planks', tint: TEAL });
box(1100, 1180, 0, 300, -620, 620, 'brick', BRICK);
// roof with four skylight openings
for (const z of [[-620, -430], [-210, 210], [430, 620]]) box(400, 1100, 236, 252, z[0], z[1], 'conc', '#b9b3a6');
for (const z of [[-430, -210], [210, 430]]) for (const x of [[400, 540], [700, 820], [980, 1100]]) box(x[0], x[1], 236, 252, z[0], z[1], 'conc', '#b9b3a6');
for (const z of [-320, 320]) for (const x of [620, 900]) prop('skylight', x, 236, z, 0, { w: 160, d: 220 });
// dividing wall: two passages and a serving hatch
const DIV = '#c9c0ac'; box(400, 440, 64, 236, -8, 8, 'stucco', DIV); box(560, 680, 64, 236, -8, 8, 'stucco', DIV); box(800, 900, 64, 236, -8, 8, 'stucco', DIV); box(1020, 1100, 64, 236, -8, 8, 'stucco', DIV);
box(440, 560, 184, 236, -8, 8, 'stucco', DIV); box(900, 1020, 184, 236, -8, 8, 'stucco', DIV); box(680, 800, 64, 108, -8, 8, 'stucco', DIV); box(680, 800, 156, 236, -8, 8, 'stucco', DIV);
prop('sill', 740, 108, 0, 0, { w: 124, d: 24, look: 'planks', tint: WOOD });
for (const z of [-480, -105, 105, 480]) { prop('truss', 750, 236, z, 0, { w: 700, h: 26 }); }
for (const [face, at, a0, a1] of [['-x', 1100, -620, 620], ['+x', 400, -620, -236], ['+x', 400, -140, 140], ['+x', 400, 236, 620], ['-z', 620, 400, 760], ['-z', 620, 888, 1100], ['+z', -620, 400, 760], ['+z', -620, 888, 1100]]) {
  const m = (a0 + a1) / 2, put = (y, o) => (face[1] === 'x' ? prop('strip', at, y, m, face, o) : prop('strip', m, y, at, face, o)); put(64, { w: a1 - a0, h: 76, d: 0.6, look: 'stucco', tint: '#d9d3c4' }); put(140, { w: a1 - a0, h: 3, d: 0.8, look: 'paint', tint: '#5d7f86' });
}
// goods, south hall
box(600, 856, 64, 184, 176, 224, 'wood', WOOD, { model: 'rack' });
box(960, 1024, 64, 128, 330, 394, 'wood', WOOD, { model: 'crate' }); box(1024, 1072, 64, 112, 338, 386, 'wood', '#94714c', { model: 'crate' });
box(400, 456, 64, 112, 330, 402, 'wood', WOOD, { model: 'crate' }); box(520, 616, 64, 104, 480, 544, 'wood', '#b08e60', { model: 'sacks' });
box(1036, 1100, 64, 134, 60, 160, 'metal', GREEN, { look: 'paint', mat: 'metal', model: 'cabinet' });
box(910, 966, 64, 112, 120, 176, 'wood', '#94714c', { model: 'crate' });
// goods, north hall
box(676, 724, 64, 184, -424, -168, 'wood', WOOD, { model: 'rack' });
box(884, 948, 64, 128, -300, -236, 'wood', WOOD, { model: 'crate' }); box(948, 996, 64, 112, -292, -244, 'wood', '#94714c', { model: 'crate' });
box(884, 932, 128, 176, -292, -244, 'wood', '#b08e60', { model: 'crate' });
box(480, 544, 64, 128, -400, -336, 'wood', WOOD, { model: 'crate' }); box(1020, 1092, 64, 116, -470, -374, 'paint', '#c08a3a', { model: 'machine' });
box(560, 608, 64, 104, -120, -48, 'wood', '#b08e60', { model: 'sacks' });
for (const z of [-520, -320, -110, 110, 320, 520]) prop('hanglamp', 760, 236, z);

// ---- court ----------------------------------------------------------------------------------------------------------
box(228, 380, 0, 64, -296, 296, 'stone', '#cdbf9f', { bevel: 1.5 });
stairs(228, 380, 0, 64, 296, 392, '-z', '#cdbf9f'); stairs(228, 380, 0, 64, -392, -296, '+z', '#cdbf9f');
box(228, 242, 64, 100, 128, 296, 'stone', TRIM, { bevel: 1.5 }); box(228, 242, 64, 100, -296, -128, 'stone', TRIM, { bevel: 1.5 });
box(180, 228, 0, 40, -24, 40, 'wood', WOOD, { model: 'crate' });
box(332, 380, 64, 112, -36, 36, 'wood', '#94714c', { model: 'crate' });
prop('awning', 380, 196, 188, '-x', { w: 130, d: 60, tint: '#b8563e' }); prop('awning', 380, 196, -188, '-x', { w: 130, d: 60, tint: '#4f7a86' });
// customs booth in the centre and its cover
box(-92, 52, 0, 132, -64, 64, 'stucco', '#d6d2c2', { model: 'booth' }); clip(-98, 58, 132, 430, -70, 70);
box(-156, -92, 0, 64, -8, 56, 'wood', WOOD, { model: 'crate' }); box(-140, -92, 0, 48, 56, 104, 'wood', '#94714c', { model: 'crate' });
box(52, 116, 0, 64, -56, 8, 'wood', WOOD, { model: 'crate' }); box(52, 100, 0, 48, -104, -56, 'wood', '#94714c', { model: 'crate' });
// low walls, planter with the olive tree, well
box(-70, 90, 0, 44, 372, 396, 'stone', '#c9bb9c', { bevel: 2 }); box(-150, 10, 0, 44, -396, -372, 'stone', '#c9bb9c', { bevel: 2 });
ngon(150, 520, 48, 8, 0, 32, 'stone', TRIM, { bevel: 2 }); box(142, 158, 32, 150, 512, 528, 'wood', '#6f5a43', { hide: true }); prop('tree', 150, 32, 520, 0.4, { h: 210 });
ngon(-190, -500, 46, 8, 0, 38, 'stone', TRIM, { model: 'well' }); box(-199, -181, 38, 62, -509, -491, 'stone', TRIM, { hide: true });
// arcade along the west side
for (const z of [-464, -278, -93, 93, 278, 464]) box(-316, -288, 0, 140, z - 14, z + 14, 'stone', '#d3c6a8', { model: 'column' });
box(-420, -284, 140, 158, -482, 482, 'stone', '#cfc2a4'); ramp(-420, -276, 158, 206, -490, 490, '-x', 'roof', TILE);
for (const z of [-371, -185.5, 0, 185.5, 371]) prop('arch', -302, 0, z, '+x', { w: 158, h: 140, d: 24, tint: '#d3c6a8' });
box(-420, -372, 0, 48, 380, 444, 'wood', WOOD, { model: 'crate' }); box(-420, -380, 0, 44, -400, -300, 'wood', '#8f7350', { model: 'bench' });
clip(-420, -276, 158, 430, -490, 490);
for (const s of [1, -1]) { // goods set down across the arcade: nobody looks through it, everybody steps out into the court
  mbox(s, -420, -316, 0, 96, 66, 120, 'wood', WOOD, { model: 'crate' }); mbox(s, -288, -232, 0, 92, 108, 164, 'planks', '#a9835a', { model: 'stack' }); mbox(s, -288, -204, 0, 92, 250, 306, 'wood', '#94714c', { model: 'crate' });
}

// ---- rail lane --------------------------------------------------------------------------------------------------------
box(-1100, -996, 0, 48, -560, 560, 'conc', '#bdb5a5', { bevel: 2 }); ramp(-1100, -996, 0, 48, 560, 664, '-z', 'conc', '#b3ab9c'); ramp(-1100, -996, 0, 48, -664, -560, '+z', 'conc', '#b3ab9c');
prop('rails', -925, 0, 0, 0, { len: 2472 });
box(-980, -870, 0, 150, 130, 420, 'paint', '#7d4a3a', { model: 'wagon' });
box(-798, -700, 0, 100, -530, -290, 'paint', TEAL, { model: 'container' });
box(-884, -784, 0, 100, 640, 730, 'paint', RUST, { model: 'container' }); box(-748, -700, 0, 48, 592, 640, 'wood', '#94714c', { model: 'crate' });
box(-940, -820, 0, 42, -800, -776, 'conc', '#c0bab0', { model: 'barrier' }); box(-900, -780, 0, 42, 890, 914, 'conc', '#c0bab0', { model: 'barrier' });
box(-1100, -1036, 48, 112, -60, 4, 'wood', WOOD, { model: 'crate' }); box(-748, -700, 0, 56, 60, 124, 'wood', '#94714c', { model: 'crate' });
box(-872, -780, 0, 92, -96, 0, 'planks', '#a9835a', { model: 'stack' }); // sawn timber: splits the lane in the middle
box(-1100, -1052, 48, 96, 300, 364, 'wood', '#b08e60', { model: 'sacks' }); box(-1100, -1052, 48, 100, -420, -340, 'paint', BLUE, { model: 'barrels' });
clip(-980, -870, 150, 430, 130, 420); clip(-798, -700, 164, 430, -530, -290);
box(-1040, -996, 48, 166, -206, -136, 'planks', '#5f7f86', { model: 'booth' }); clip(-1044, -992, 166, 430, -210, -132); // ticket kiosk: breaks the view along the platform edge
box(-976, -874, 0, 150, -760, -600, 'paint', '#5b6f52', { model: 'wagon' }); clip(-976, -874, 150, 430, -760, -600);
// platform roof on posts against the wall
box(-1100, -1010, 196, 206, -300, 300, 'paint', '#8b8f8c', { model: 'sheetroof' });
for (const z of [-292, 0, 292]) prop('bracket', -1100, 196, z, '+x', { d: 86 });

// ---- truck bays ---------------------------------------------------------------------------------------------------------
box(660, 758, 0, 136, 766, 1020, 'paint', '#d9d6cc', { model: 'truck', front: '+z' });
box(640, 738, 0, 100, -1010, -770, 'paint', RUST, { model: 'container' }); box(640, 704, 0, 64, -1074, -1010, 'wood', WOOD, { model: 'crate' });
box(1036, 1100, 0, 64, 960, 1024, 'wood', WOOD, { model: 'crate' }); box(1044, 1100, 0, 48, 1024, 1072, 'wood', '#94714c', { model: 'crate' });
box(1030, 1100, 0, 52, -1100, -1020, 'paint', BLUE, { model: 'barrels' });
box(460, 508, 0, 48, 860, 940, 'wood', '#b08e60', { model: 'sacks' }); box(460, 524, 0, 48, -930, -866, 'wood', WOOD, { model: 'crate' });
clip(660, 758, 136, 430, 766, 1020); clip(640, 738, 164, 430, -1010, -770);

// a stall between each start and its arch, a bin store behind each side gate: nobody looks from one end of the map to the other
for (const [s, tint] of [[1, '#b8563e'], [-1, '#4f7a86']]) { mbox(s, -76, 36, 0, 96, 1010, 1050, 'wood', tint, { model: 'stall' }); mbox(s, 236, 306, 0, 92, 1076, 1156, 'planks', '#a9835a', { model: 'stack' }); mbox(s, 540, 640, 0, 100, 1090, 1176, 'paint', s > 0 ? BLUE : GREEN, { model: 'container' }); }

// ---- starts: a little cover, mostly dressing at the edges ----------------------------------------------------------------
box(-420, -356, 0, 64, 944, 1008, 'wood', WOOD, { model: 'crate' }); box(330, 420, 0, 40, 1186, 1236, 'wood', '#b08e60', { model: 'sacks' });
box(320, 420, 0, 88, 940, 976, 'wood', TEAL, { model: 'stall' });
box(-420, -330, 0, 88, -976, -940, 'wood', '#a4583c', { model: 'stall' }); box(-60, 20, 0, 34, -1236, -1204, 'wood', '#8f7350', { model: 'bench' });
box(-110, 70, 0, 34, 1204, 1236, 'wood', '#8f7350', { model: 'bench' }); box(356, 420, 0, 64, -1236, -1172, 'wood', WOOD, { model: 'crate' });
for (const [x, z] of [[-240, 1216], [180, 1216], [-240, -1216], [160, -1216], [-160, 604], [124, -604], [84, 606], [364, -604]]) { ngon(x, z, 13, 8, 0, 26, 'roof', '#b9714d', { model: 'pot' }); }

// ---- wall dressing ----------------------------------------------------------------------------------------------------------
const W = (y, at, o = {}) => ({ y, at, ...o }), up = { shutter: GREEN }, ub = { shutter: BLUE }, ut = { shutter: '#8a5a44' };
for (const [face, at, y0, sh, tint] of [['+z', -620, 0, ub, BLUE], ['-z', 620, 0, up, GREEN], ['+z', 940, 1, up, GREEN], ['-z', -940, 1, ub, BLUE]]) {
  const low = y0 ? [W(0, [200], { kind: 'door', w: 60, h: 112, tint })] : [W(44, [-240, 240], { w: 40, h: 60, bars: true })], alley = y0 ? [-290, -190] : [-420, -316];
  facade(face, at, -420, -100, 0, 300, { gaps: [alley], floors: [W(176, [-360, -260, -160], sh), ...low.map((f) => ({ ...f, at: f.at.filter((x) => x < -100) }))], course: [150], pipe: [-120] });
  facade(face, at, 60, 420, 0, 300, { floors: [W(176, [120, 220, 320], sh), ...low.map((f) => ({ ...f, at: f.at.filter((x) => x > 60) }))], course: [150], pipe: [366] });
  facade(face, at, -100, 60, 0, 300, { base: 0, floors: [W(176, [-20], sh)], course: [150] });
}
facade('-z', 1236, -420, 460, 0, 330, { floors: [W(190, spread(-420, 420, 6), ut), W(48, [-330, 260], { w: 48, h: 70, bars: true }), W(0, [-180], { kind: 'door', w: 72, h: 116, tint: '#7b4a36' })], course: [158], pipe: [-408, 404] });
facade('+z', -1236, -420, 460, 0, 330, { floors: [W(190, spread(-420, 420, 6), ub), W(48, [-330, 260], { w: 48, h: 70, shutter: BLUE }), W(0, [120], { kind: 'door', w: 72, h: 116, tint: '#41606e' })], course: [158], pipe: [-408, 404] });
facade('-x', 420, 940, 1236, 0, 240, { gaps: [[1000, 1140]], floors: [], course: [150] }); facade('-x', 420, -1236, -940, 0, 240, { gaps: [[-1140, -1000]], course: [150] });
facade('+x', 460, 640, 1236, 0, 240, { gaps: [[1000, 1140]], cornice: false, floors: [W(150, [720, 830], { w: 48, h: 56, ...up })] }); facade('+x', 460, -1236, -640, 0, 240, { gaps: [[-1140, -1000]], cornice: false, floors: [W(150, [-830, -720], { w: 48, h: 56, ...ub })] });
facade('+x', -420, 940, 1236, 0, 264, { gaps: [[1080, 1236]], course: [150] }); facade('+x', -420, -1236, -940, 0, 264, { gaps: [[-1236, -1080]], course: [150] });
facade('+x', -420, 208, 620, 0, 264, { floors: [W(40, [262, 540], { w: 48, h: 72, ...up })] }); facade('+x', -420, -620, -208, 0, 264, { floors: [W(40, [-540, -240], { w: 48, h: 72, ...ut })] }); facade('+x', -420, -208, 208, 0, 264, { gaps: [[80, 208]], floors: [W(0, [-150], { kind: 'door', w: 56, h: 110, tint: '#7b4a36' })] });
facade('-x', -700, 208, 1080, 0, 264, { floors: [W(150, spread(230, 1060, 6), up), W(40, [330, 520, 860], { w: 44, h: 60, bars: true }), W(0, [990], { kind: 'door', w: 64, h: 112, tint: GREEN })], pipe: [240, 780] });
facade('-x', -700, -1080, -208, 0, 264, { floors: [W(150, spread(-1060, -230, 6), ut), W(40, [-900, -620], { w: 44, h: 60, bars: true }), W(0, [-1000], { kind: 'door', w: 64, h: 112, tint: '#7b4a36' })], pipe: [-780, -240] });
facade('-x', -700, -208, 208, 0, 264, { gaps: [[-208, -80]], floors: [W(160, [-100, 90], up)] }); facade('-x', -700, 1080, 1236, 0, 264, { base: 0 }); facade('-x', -700, -1236, -1080, 0, 264, { base: 0 });
facade('+x', -1100, -420, 420, 48, 300, { base: 0, floors: [W(222, spread(-420, 420, 7), { w: 60, h: 44, kind: 'factorywindow' }), W(48, [120], { kind: 'rolldoor', w: 110, h: 116, tint: '#6f8580' }), W(48, [-190], { kind: 'rolldoor', w: 110, h: 116, tint: '#6f8580' })], pipe: [-404, 404] });
facade('+x', -1100, 420, 1236, 0, 248, { base: 0, floors: [W(130, [760, 900, 1040, 1170], ut)], pipe: [700] }); facade('+x', -1100, -1236, -420, 0, 248, { base: 0, floors: [W(130, [-1160, -1010, -860, -720], { w: 60, h: 60, kind: 'factorywindow' })], pipe: [-680] });
facade('-z', 1236, -1100, -420, 0, 280, { floors: [W(150, [-1000, -850, -760, -560], ut), W(0, [-930], { kind: 'door', w: 64, h: 112, tint: '#7b4a36' })] }); facade('+z', -1236, -1100, -420, 0, 280, { floors: [W(150, [-1000, -850, -760, -560], up), W(0, [-930], { kind: 'door', w: 64, h: 112, tint: GREEN })] });
facade('-z', 1236, 460, 1100, 0, 220, { baseTint: BASE, floors: [W(0, [560], { kind: 'rolldoor', w: 130, h: 140, tint: '#7b8a90' }), W(120, [760, 900, 1030], { w: 72, h: 52, kind: 'factorywindow' })] }); facade('+z', -1236, 460, 1100, 0, 220, { floors: [W(0, [560], { kind: 'rolldoor', w: 130, h: 140, tint: '#8a6a50' }), W(120, [760, 900, 1030], { w: 72, h: 52, kind: 'factorywindow' })] });
facade('-x', 1100, 640, 1236, 0, 240, { floors: [W(120, [800, 1140], { w: 72, h: 52, kind: 'factorywindow' })], pipe: [900] }); facade('-x', 1100, -1236, -640, 0, 240, { floors: [W(120, [-1140, -800], { w: 72, h: 52, kind: 'factorywindow' })], pipe: [-880] });
for (const s of [1, -1]) facade(s > 0 ? '+z' : '-z', s * 640, 460, 1100, 64, 284, { base: 0, floors: [W(190, [540, 670, 990], { w: 72, h: 52, kind: 'factorywindow' })] });
facade('-x', 380, -620, 620, 64, 284, { base: 0, floors: [W(200, [-480, -330, 0, 330, 480], { w: 72, h: 48, kind: 'factorywindow' }), W(84, [-90, 70], { w: 40, h: 60, bars: true }), W(60, [-520, 480], { w: 48, h: 64, bars: true })] });
facade('-x', 1100, -620, 620, 64, 236, { cornice: false, base: 8, floors: [W(150, [-540, -380, -220, -90, 90, 220, 380, 540], { w: 84, h: 56, kind: 'factorywindow', lit: true })] });
for (const s of [1, -1]) facade(s > 0 ? '-z' : '+z', s * 620, 400, 1100, 64, 236, { base: 8, cornice: false, gaps: [[760, 888]] });
facade('+x', 400, -620, 620, 64, 236, { base: 8, cornice: false, gaps: [[-236, -140], [140, 236]] });
// lamps, signs, cables, vents, small clutter flat against walls
for (const [x, y, z, f] of [[-124, 118, 618, '-z'], [84, 118, -618, '+z'], [-124, 118, 942, '+z'], [84, 118, -942, '-z'], [-418, 110, 60, '+x'], [-702, 110, -60, '-x'], [418, 116, 985, '-x'], [418, 116, -985, '-x'], [740, 150, 642, '+z'], [740, 150, -642, '-z'], [-418, 116, 1060, '+x'], [-418, 116, -1060, '+x'], [378, 170, 60, '-x'], [-622, 112, 20, '+x'], [-560, 112, 206, '-z'], [-560, 112, -206, '+z'], [-418, 116, 300, '+x'], [-418, 116, -300, '+x']]) prop('walllamp', x, y, z, f);
prop('sign', 824, 206, 641, '+z', { w: 150, h: 34, text: 'DEPOT  7', tint: '#2f4a58' }); prop('sign', 824, 206, -641, '-z', { w: 150, h: 34, text: 'DEPOT  8', tint: '#6b3a2b' });
prop('sign', 418, 150, 1070, '-x', { w: 100, h: 24, text: 'MAGAZZINO', tint: '#2f4a58' }); prop('sign', 418, 150, -1070, '-x', { w: 100, h: 24, text: 'MAGAZZINO', tint: '#2f4a58' });
prop('sign', -418, 152, 1158, '+x', { w: 90, h: 24, text: 'BINARIO', tint: '#6b3a2b' }); prop('sign', -418, 152, -1158, '+x', { w: 90, h: 24, text: 'BINARIO', tint: '#6b3a2b' });
prop('sign', -1098, 170, -20, '+x', { w: 170, h: 30, text: 'PORTO  VECCHIO', tint: '#31454a' });
for (const [x, y, z, f] of [[-698 - 4, 150, 700, '-x'], [270, 190, 942, '+z'], [-310, 190, -942, '-z'], [382 - 4, 150, 420, '-x'], [1098, 180, 1010, '-x'], [462, 160, -900, '+x']]) prop('aircon', x, y, z, f);
for (const [a, b] of [[[-420, 250, 380], [380, 262, 300]], [[-420, 250, -160], [380, 270, -260]], [[-1100, 240, 620], [-700, 250, 560]], [[-1100, 240, -120], [-700, 250, -260]], [[-1100, 236, -840], [-700, 250, -900]], [[460, 230, 1060], [1100, 225, 960]], [[460, 230, -1040], [1100, 225, -1100]], [[-420, 250, 1010], [420, 226, 1120]], [[-420, 250, -1100], [420, 226, -1010]]]) prop('cable', ...a, 0, { to: b });
prop('laundry', -1100, 214, 830, 0, { to: [-700, 226, 850] }); 
for (const [x, z, n] of [[-690, 380, 3], [372, 560, 2], [-690, -680, 2], [1090, 700, 3], [-410, 640 + 4, 0]]) if (n) prop('weeds', x, 0, z, n, { n });

// ---- surroundings (outside the walls, never reachable) -------------------------------------------------------------------------
const FAR = [[-1420, -900, 420, 300, 360, SAND], [-1440, -480, 380, 360, 460, OCHRE], [-1400, 40, 300, 420, 380, ROSE], [-1450, 560, 400, 420, 430, WHITE], [-1420, 1040, 380, 380, 340, SAND], [-1000, 1520, 420, 340, 430, OCHRE], [-560, 1500, 380, 320, 390, WHITE], [-60, 1530, 460, 360, 520, ROSE], [440, 1500, 380, 320, 400, SAND], [900, 1540, 420, 380, 340, OCHRE], [-960, -1520, 440, 340, 390, ROSE], [-470, -1500, 400, 320, 450, SAND], [0, -1530, 420, 360, 540, OCHRE], [470, -1500, 400, 320, 400, WHITE], [930, -1530, 420, 360, 350, ROSE], [1420, -880, 380, 420, 380, SAND], [1440, -300, 380, 460, 330, WHITE], [1420, 300, 360, 420, 420, ROSE], [1440, 820, 400, 420, 360, OCHRE],
  [-1900, -200, 420, 600, 560, PALE], [-1850, 900, 500, 500, 500, OCHRE], [1900, 500, 500, 700, 520, SAND], [300, 2000, 700, 400, 640, PALE], [-700, -2050, 700, 420, 620, WHITE], [700, -2000, 600, 400, 560, OCHRE]];
FAR.forEach(([x, z, w, d, h, tint], i) => prop('house', x, 0, z, 0, { w, d, h, tint, shutter: [GREEN, BLUE, '#8a5a44'][i % 3], seed: i }));
prop('tower', -330, 0, -1880, 0, { h: 980, tint: SAND }); prop('crane', -2300, 0, 700, 0.5, { h: 1150 }); prop('crane', -2350, 0, -500, 0.2, { h: 1080 }); prop('crane', 1900, 0, 1900, 2.2, { h: 1050 });
for (const [x, z, h] of [[-1260, -700, 420], [-1250, 330, 460], [-1240, 800, 380], [-780, 1390, 460], [230, 1380, 480], [720, 1370, 400], [-700, -1390, 440], [720, -1380, 460], [250, -1385, 430], [1240, -620, 420], [1250, 560, 440]]) prop('cypress', x, 0, z, x, { h });
// roofs of the blocks inside the map
for (const [x0, x1, z0, z1, y] of [[-700, -420, 208, 1236, 264], [-700, -420, -1236, -208, 264], [-700, -420, -208, 208, 264], [-420, 420, 620, 940, 300], [-420, 420, -940, -620, 300], [-1100, -420, 1236, 1300, 280], [-1100, -420, -1300, -1236, 280], [-420, 460, 1236, 1300, 330], [-420, 460, -1300, -1236, 330]]) prop('tileroof', (x0 + x1) / 2, y, (z0 + z1) / 2, 0, { w: x1 - x0 + 20, d: z1 - z0 + 20, h: Math.min(x1 - x0, z1 - z0) * 0.2, tint: TILE });
clip(-1180, 1180, 430, 446, -1300, 1300);

const S = (z, yaw) => [-200, -80, 40, 160].map((x) => ({ pos: [x, 0, z], yaw }));
const area = (zh, en, x0, x1, y0, y1, z0, z1) => ({ name: { zh, en }, min: [x0, y0, z0], max: [x1, y1, z1] });
export default {
  id: 'yard', name: { zh: '旧港货场', en: 'Old Harbour Yard' },
  brushes: K.brushes, props: K.props, spawns: [S(1160, 0), S(-1160, Math.PI)],
  sky: 'day', sun: { dir: [0.60, 0.74, 0.30], color: '#ffe7c4', intensity: 4.2 }, lights: [],
  nav: { nodes: NAV.NAV_NODES, links: NAV.NAV_LINKS }, modes: ['duel', 'duo'], twin: 'mirror',
  // one of these opens late in a round; both teams need the same time to each
  zones: [
    { id: 'court', name: { zh: '岗亭', en: 'Customs Booth' }, min: [-240, 0, -150], max: [200, 130, 150] },
    { id: 'hall', name: { zh: '仓库中门', en: 'Warehouse Doors' }, min: [440, 60, -160], max: [860, 200, 160] },
    { id: 'rail', name: { zh: '站台', en: 'Platform' }, min: [-1100, 0, -170], max: [-700, 180, 170] },
  ],
  // ways from start to start; `via` is placed by hand, `pts` is worked out by tools/navgen.mjs
  routes: [
    { id: 'rail', name: { zh: '铁路', en: 'Rail Lane' }, via: [[-80, 0, 1160], [-560, 0, 1160], [-740, 0, 780], [-750, 0, 0], [-840, 0, -780], [-560, 0, -1160], [-80, 0, -1160]] },
    { id: 'arcade', name: { zh: '小巷和长廊', en: 'Alleys And Arcade' }, via: [[-80, 0, 1160], [-240, 0, 960], [-346, 0, 736], [-352, 0, 0], [-346, 0, -736], [-240, 0, -960], [-80, 0, -1160]] },
    { id: 'court', name: { zh: '中庭', en: 'Court' }, via: [[-80, 0, 1160], [-20, 0, 780], [150, 0, 0], [-20, 0, -780], [-80, 0, -1160]] },
    { id: 'hall', name: { zh: '仓库', en: 'Warehouse' }, via: [[40, 0, 1160], [440, 0, 1070], [480, 0, 704], [608, 64, 704], [824, 64, 630], [500, 64, 0], [824, 64, -630], [608, 64, -704], [480, 0, -704], [440, 0, -1070], [40, 0, -1160]] },
  ].map((r) => ({ ...r, pts: (NAV.NAV_ROUTES || {})[r.id] || [] })),
  callouts: [
    area('南出生点', 'South Start', -420, 420, -10, 300, 940, 1236), area('北出生点', 'North Start', -420, 420, -10, 300, -1236, -940),
    area('南门洞', 'South Arch', -100, 60, -10, 200, 620, 940), area('北门洞', 'North Arch', -100, 60, -10, 200, -940, -620),
    area('暗道', 'Tunnel', -700, -420, -10, 128, -208, 208), area('长廊', 'Arcade', -420, -284, -10, 140, -490, 490), area('露台', 'Terrace', 228, 380, -10, 300, -392, 392),
    area('岗亭', 'Booth', -160, 120, -10, 300, -110, 110), area('中庭南', 'Court South', -420, 380, -10, 300, 0, 620), area('中庭北', 'Court North', -420, 380, -10, 300, -620, 0),
    area('站台', 'Platform', -1100, -996, 20, 300, -664, 664), area('南侧门', 'South Gate', -700, -420, -10, 140, 1080, 1236), area('北侧门', 'North Gate', -700, -420, -10, 140, -1236, -1080),
    area('铁路南', 'Rail South', -1100, -700, -10, 300, 0, 1236), area('铁路北', 'Rail North', -1100, -700, -10, 300, -1236, 0),
    area('南装卸台', 'South Dock', 600, 1000, 30, 300, 620, 760), area('北装卸台', 'North Dock', 600, 1000, 30, 300, -760, -620),
    area('南卡车位', 'South Bay', 460, 1100, -10, 300, 640, 1236), area('北卡车位', 'North Bay', 460, 1100, -10, 300, -1236, -640),
    area('仓库南', 'Warehouse South', 400, 1100, 50, 250, 0, 620), area('仓库北', 'Warehouse North', 400, 1100, 50, 250, -620, 0),
  ],
  bounds: { min: [-1180, -48, -1300], max: [1180, 446, 1300] },
  // places worth holding: pos = feet when hidden, peek = where to step to look, yaw = towards the likely enemy, crouch = low cover
  cover: [
    { pos: [-1070, 48, 390], peek: [[-1020, 48, 390]], yaw: 0, crouch: true }, { pos: [-1070, 48, -450], peek: [[-1020, 48, -450]], yaw: Math.PI, crouch: true },
    { pos: [-925, 0, 450], peek: [[-840, 0, 450]], yaw: 0 }, { pos: [-750, 0, -560], peek: [[-830, 0, -560]], yaw: Math.PI },
    { pos: [-840, 0, 940], peek: [[-750, 0, 940]], yaw: 0, crouch: true }, { pos: [-880, 0, -830], peek: [[-790, 0, -830]], yaw: Math.PI, crouch: true },
    { pos: [-660, 0, -140], peek: [[-725, 0, -140]], yaw: Math.PI / 2 }, { pos: [-460, 0, 140], peek: [[-395, 0, 140]], yaw: -Math.PI / 2 },
    { pos: [10, 0, 420], peek: [[125, 0, 420], [-100, 0, 420]], yaw: 0, crouch: true }, { pos: [-70, 0, -420], peek: [[40, 0, -420], [-180, 0, -420]], yaw: Math.PI, crouch: true },
    { pos: [20, 0, 90], peek: [[90, 0, 90]], yaw: 0 }, { pos: [-60, 0, -90], peek: [[-130, 0, -90]], yaw: Math.PI },
    { pos: [264, 64, 200], peek: [[264, 64, 100]], yaw: Math.PI / 2, crouch: true }, { pos: [264, 64, -200], peek: [[264, 64, -100]], yaw: Math.PI / 2, crouch: true },
    { pos: [-80, 0, 660], peek: [[-120, 0, 580]], yaw: 0 }, { pos: [40, 0, -660], peek: [[80, 0, -590]], yaw: Math.PI },
    { pos: [620, 64, 40], peek: [[500, 64, 40]], yaw: 0 }, { pos: [850, 64, -40], peek: [[960, 64, -40]], yaw: Math.PI }, { pos: [740, 64, 34], peek: [[740, 64, 60]], yaw: 0 },
    { pos: [992, 64, 420], peek: [[930, 64, 420]], yaw: 0 }, { pos: [916, 64, -326], peek: [[850, 64, -326]], yaw: Math.PI },
    { pos: [709, 0, 1050], peek: [[790, 0, 1050]], yaw: 0 }, { pos: [672, 0, -1100], peek: [[770, 0, -1060]], yaw: Math.PI },
    ...(NAV.NAV_COVER || []),
  ],
};
