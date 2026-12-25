// "Kiln": an original map. A brickworks at the end of a summer day, 2000 x 2300 units, low sun from the west.
// In the middle stands a long kiln: it can be walked through, and it can be climbed. Holes in its deck, made for feeding
// the fire, let the player above and the player inside see and shoot each other.
// West: the drying shed, close quarters between racks. East: the open clay yard with heaps, tubs and the mixing house.
// Everything that matters mirrors across z = 0, so both teams need the same time to every zone. Team 0 starts south (+z).
//
//   x  -980 ........ -600 | -600 ... -300 | -300 ... 220 | 220 ... 420 | 440 ........ 980
//      drying shed        | west lane     | kiln         | east lane   | clay yard, mixing house
import { createKit, spread } from './kit.js';
import * as NAV from './kiln.nav.js';

const K = createKit(), { box, ramp, clip, ngon, mound, stairs, prop, facade } = K;
const RED = '#b57a60', DEEP = '#97624e', PALE = '#d9b48c', LIME = '#ead9bb', ROSE = '#d99b78', CLAY = '#b9805a', RAW = '#c4a27f', DUST = '#c9a57e';
const PLANK = '#7d6148', TIMBER = '#a5845c', TEAL = '#3f6d6a', INDIGO = '#48607a', RUST = '#a4583c', STEEL = '#8d9294', TRIM = '#e3cfae', ROOF = '#a85c3e';
const sides = [1, -1], F = (s) => (s > 0 ? '+z' : '-z'), B = (s) => (s > 0 ? '-z' : '+z');
// z is given for the south half; s = -1 puts the same thing in the north half
const mbox = (s, x0, x1, y0, y1, z0, z1, ...r) => box(x0, x1, y0, y1, Math.min(s * z0, s * z1), Math.max(s * z0, s * z1), ...r);
const mramp = (s, x0, x1, y0, y1, z0, z1, ...r) => ramp(x0, x1, y0, y1, Math.min(s * z0, s * z1), Math.max(s * z0, s * z1), ...r);
const mclip = (s, x0, x1, y0, y1, z0, z1) => clip(x0, x1, y0, y1, Math.min(s * z0, s * z1), Math.max(s * z0, s * z1));

// ---- ground ---------------------------------------------------------------------------------------------------------
box(-1060, -600, -48, 0, -640, 640, 'dirt', '#b98f6b');
box(-600, 440, -48, 0, -640, 640, 'sett', '#c59a7c');
box(440, 1060, -48, 0, -640, 640, 'dirt', '#c08457');
for (const s of sides) { mbox(s, -1060, -460, -48, 0, 640, 1200, 'dirt', '#b98f6b'); mbox(s, -460, 460, -48, 0, 640, 1200, 'sett', '#cbab89'); mbox(s, 460, 1060, -48, 0, 640, 1200, 'dirt', '#bd8a62'); }

// ---- outer walls ------------------------------------------------------------------------------------------------------
box(-1060, -980, 0, 330, -640, 640, 'brick', RED); box(980, 1060, 0, 250, -640, 640, 'brick', DEEP);
for (const s of sides) {
  mbox(s, -980, -740, 0, 290, 640, 1120, 'stucco', s > 0 ? LIME : ROSE); mbox(s, -1060, -980, 0, 290, 640, 1200, 'stucco', s > 0 ? LIME : ROSE); // works office, west corner
  mbox(s, -980, -460, 0, 270, 1120, 1200, 'brick', s > 0 ? RED : DEEP); mbox(s, -460, 460, 0, 320, 1120, 1200, 'stucco', s > 0 ? ROSE : LIME); mbox(s, 460, 740, 0, 250, 1120, 1200, 'brick', s > 0 ? DEEP : RED);
  mbox(s, 700, 980, 0, 260, 640, 1200, 'stucco', s > 0 ? PALE : LIME); mbox(s, 980, 1060, 0, 260, 640, 1200, 'stucco', s > 0 ? PALE : LIME); // engine house, east corner
}
// ---- buildings between the starts and the works ---------------------------------------------------------------------------
for (const s of sides) {
  const A = s > 0 ? LIME : PALE, C = s > 0 ? PALE : ROSE;
  // west: solid, then an alley with a double bend, then the packing house with the archway, then solid again
  mbox(s, -600, -440, 0, 250, 640, 900, 'brick', s > 0 ? RED : DEEP);
  mbox(s, -440, -220, 130, 280, 640, 900, 'stucco', A); mbox(s, -440, -320, 0, 130, 800, 900, 'stucco', A); mbox(s, -340, -220, 0, 130, 640, 720, 'stucco', A);
  mbox(s, -220, 60, 0, 280, 640, 900, 'stucco', A);
  mbox(s, 60, 200, 144, 280, 640, 900, 'stucco', A); mbox(s, 200, 460, 0, 280, 640, 900, 'stucco', A);
  mbox(s, 460, 560, 0, 236, 640, 900, 'brick', s > 0 ? DEEP : RED);
  // gates out of the start court, west and east
  mbox(s, -500, -460, 0, 230, 900, 960, 'stucco', C); mbox(s, -500, -460, 0, 230, 1080, 1120, 'stucco', C); mbox(s, -500, -460, 132, 230, 960, 1080, 'stucco', C);
  mbox(s, 460, 500, 0, 230, 900, 960, 'stucco', C); mbox(s, 460, 500, 0, 230, 1080, 1120, 'stucco', C); mbox(s, 460, 500, 132, 230, 960, 1080, 'stucco', C);
  // beams over the two openings towards shed and clay yard
  mbox(s, -740, -600, 140, 250, 640, 700, 'brick', s > 0 ? RED : DEEP); mbox(s, 560, 700, 150, 236, 640, 700, 'brick', s > 0 ? DEEP : RED);
  for (const [at, f] of [[640, B(s)], [900, F(s)]]) { prop('archway', 130, 0, s * at, f, { w: 140, h: 144, tint: TRIM }); prop('frame', at === 640 ? -390 : -270, 0, s * at, f, { w: 100, h: 130, t: 9, look: 'planks', tint: TEAL }); }
  prop('frame', -670, 0, s * 640, B(s), { w: 140, h: 140, t: 10, look: 'planks', tint: PLANK }); prop('frame', 630, 0, s * 640, B(s), { w: 140, h: 150, t: 10, look: 'planks', tint: PLANK });
  prop('walllamp', -338, 104, s * 799, B(s)); prop('walllamp', -322, 104, s * 721, F(s)); prop('hanglamp', 130, 144, s * 770, 0);
}

// ---- the kiln -------------------------------------------------------------------------------------------------------------
// inside: chamber 260 x 440, 120 high, mouths north and south, doors west and east, chimney foot in the middle
for (const s of sides) {
  mbox(s, -220, -52, 0, 144, 220, 360, 'brick', RED); mbox(s, 52, 220, 0, 144, 220, 360, 'brick', RED); mbox(s, -52, 52, 116, 144, 220, 360, 'brick', RED); // end walls and mouth
  mbox(s, -220, -130, 0, 144, 48, 220, 'brick', RED); mbox(s, 130, 220, 0, 144, 48, 220, 'brick', RED);
  mbox(s, -220, 220, 144, 152, 220, 360, 'sett', DUST); mbox(s, -220, -130, 144, 152, 0, 220, 'sett', DUST); mbox(s, 130, 220, 144, 152, 0, 220, 'sett', DUST);
  // deck with two feeding holes on this side
  mbox(s, -130, 130, 134, 144, 172, 220, 'brick', DEEP); mbox(s, -130, 130, 134, 144, 44, 108, 'brick', DEEP); mbox(s, -130, -118, 134, 144, 108, 172, 'brick', DEEP); mbox(s, -54, 54, 134, 144, 108, 172, 'brick', DEEP); mbox(s, 118, 130, 134, 144, 108, 172, 'brick', DEEP);
  mbox(s, -130, 130, 144, 152, 172, 220, 'sett', DUST); mbox(s, -130, 130, 144, 152, 44, 108, 'sett', DUST); mbox(s, -130, -118, 144, 152, 108, 172, 'sett', DUST); mbox(s, -54, 54, 144, 152, 108, 172, 'sett', DUST); mbox(s, 118, 130, 144, 152, 108, 172, 'sett', DUST);
  for (const x of [-86, 86]) prop('hatch', x, 152, s * 140, 0, { w: 64, d: 64 });
  prop('archway', 0, 0, s * 360, F(s), { w: 104, h: 116, tint: TRIM }); prop('arch', 0, 0, s * 226, F(s), { w: 104, h: 116, d: 12, tint: DEEP });
  for (const x of [-136, 136]) prop('door', x, 0, s * 360, F(s), { w: 56, h: 84, tint: '#3a3230', trim: DEEP });
  // barrow ramp up to the deck on the west flank, parapet beside it
  mramp(s, -300, -220, 0, 152, 100, 420, s > 0 ? '-z' : '+z', 'stone', DUST); mbox(s, -308, -300, 0, 40, 330, 420, 'brick', DEEP);
  mbox(s, -220, -208, 152, 192, 180, 360, 'brick', RED, { bevel: 1.5 }); mbox(s, 60, 220, 152, 190, 348, 360, 'brick', RED, { bevel: 1.5 }); mbox(s, 208, 220, 152, 190, 120, 260, 'brick', RED, { bevel: 1.5 });
  // iron stairs down the east flank
  prop('walllamp', 52, 96, s * 300, '-x'); prop('walllamp', -52, 96, s * 300, '+x');
}
box(-220, -130, 112, 144, -48, 48, 'brick', RED); box(130, 220, 112, 144, -48, 48, 'brick', RED); box(-130, 130, 134, 144, -44, 44, 'brick', DEEP); box(-130, 130, 144, 152, -44, 44, 'sett', DUST);
box(-300, -220, 0, 152, 46, 100, 'brick', RED); box(-300, -220, 0, 152, -100, -46, 'brick', RED); box(-300, -220, 112, 152, -46, 46, 'brick', RED); // landing over the west door
for (const [x, f] of [[-300, '-x'], [220, '+x']]) prop('archway', x, 0, 0, f, { w: 92, h: 112, tint: TRIM });
box(-44, 44, 0, 134, -44, 44, 'brick', DEEP, { bevel: 2 }); ngon(0, 0, 58, 14, 152, 420, 'brick', RED); prop('chimney', 0, 420, 0, 0, { h: 560, r: 58, tint: RED });
prop('strip', 0, 152, 58, '+z', { w: 40, h: 60, d: 1.5, look: 'paint', tint: '#33302e' });
// left inside to be fired: stacks that give cover from both mouths
for (const s of sides) { mbox(s, 74, 130, 0, 84, 176, 220, 'brick', RAW, { model: 'bricks' }); mbox(s, -130, -88, 0, 46, 60, 104, 'brick', RAW, { model: 'bricks' }); }
// on the deck: coal, low enough to shoot over
box(120, 184, 152, 200, -40, 30, 'wood', '#6b5140', { model: 'crate' }); box(-150, -92, 152, 196, 252, 300, 'wood', '#6b5140', { model: 'crate' }); box(-150, -92, 152, 196, -300, -252, 'wood', '#6b5140', { model: 'crate' });
clip(-60, 60, 420, 430, -60, 60);

// ---- yard round the kiln ----------------------------------------------------------------------------------------------------
for (const s of sides) {
  mbox(s, -76, 40, 0, 44, 468, 500, 'brick', RAW, { model: 'bricks' }); mbox(s, 236, 330, 0, 96, 470, 556, 'brick', RED, { model: 'bricks' }); mbox(s, 330, 384, 0, 48, 484, 532, 'brick', RAW, { model: 'bricks' });
  mbox(s, -210, -130, 0, 92, 560, 640, 'brick', RED, { model: 'bricks' });
  // wall between yard and clay yard, one gap a side; the middle stays open towards the mixing house
  mbox(s, 420, 440, 0, 124, 500, 640, 'brick', DEEP); mbox(s, 420, 440, 0, 124, 190, 360, 'brick', DEEP); prop('strip', 430, 124, s * 570, '+x', { w: 140, h: 6, d: 13, look: 'stone', tint: TRIM }); prop('strip', 430, 124, s * 570, '-x', { w: 140, h: 6, d: 13, look: 'stone', tint: TRIM }); prop('strip', 430, 124, s * 275, '+x', { w: 170, h: 6, d: 13, look: 'stone', tint: TRIM }); prop('strip', 430, 124, s * 275, '-x', { w: 170, h: 6, d: 13, look: 'stone', tint: TRIM });
  mclip(s, 414, 446, 130, 430, 500, 640); mclip(s, 414, 446, 130, 430, 190, 360);
  // lane between shed and kiln
  mbox(s, -600, -506, 0, 92, 290, 362, 'planks', TIMBER, { model: 'stack' }); mbox(s, -396, -300, 0, 96, 150, 214, 'brick', RAW, { model: 'bricks' }); mbox(s, -424, -376, 0, 48, 470, 550, 'planks', TIMBER, { model: 'stack' });
}
box(-450, -356, 0, 104, -56, 56, 'brick', RED, { model: 'bricks' }); box(-500, -450, 0, 88, -40, 56, 'brick', RAW, { model: 'bricks' });
box(336, 420, 0, 96, -56, 56, 'brick', RED, { model: 'bricks' }); 

// ---- drying shed ------------------------------------------------------------------------------------------------------------------
const POST = { model: 'column' };
for (const s of sides) {
  mbox(s, -980, -760, 0, 190, 588, 600, 'planks', PLANK); mbox(s, -660, -600, 0, 190, 588, 600, 'planks', PLANK); mbox(s, -760, -660, 128, 190, 588, 600, 'planks', PLANK); // end wall
  mbox(s, -612, -600, 0, 190, 470, 588, 'planks', PLANK); mbox(s, -612, -600, 0, 190, 190, 370, 'planks', PLANK); mbox(s, -612, -600, 128, 190, 370, 470, 'planks', PLANK); mbox(s, -612, -600, 128, 190, 0, 50, 'planks', PLANK); mbox(s, -612, -600, 0, 190, 50, 90, 'planks', PLANK); mbox(s, -612, -600, 0, 44, 90, 190, 'planks', PLANK); mbox(s, -612, -600, 118, 190, 90, 190, 'planks', PLANK); // wall to the lane: a door, a hatch to look through, the middle door
  mbox(s, -770, -612, 0, 190, 250, 262, 'planks', '#8f7050'); mbox(s, -980, -930, 0, 190, 250, 262, 'planks', '#8f7050'); mbox(s, -930, -770, 140, 190, 250, 262, 'planks', '#8f7050'); prop('frame', -850, 0, s * 262, F(s), { w: 160, h: 140, t: 8, look: 'planks', tint: PLANK }); // cross wall, its opening out of line with the doors
  // racks
  mbox(s, -860, -810, 0, 104, 400, 588, 'brick', RAW, { model: 'dryrack' }); mbox(s, -980, -930, 0, 104, 330, 470, 'brick', RAW, { model: 'dryrack' }); mbox(s, -740, -690, 0, 104, 330, 470, 'brick', RAW, { model: 'dryrack' });
  mbox(s, -900, -850, 0, 104, 80, 200, 'brick', RAW, { model: 'dryrack' }); mbox(s, -760, -710, 0, 48, 96, 180, 'brick', RAW, { model: 'bricks' });
  for (const z of [30, 340, 480]) prop('hanglamp', -790, 190, s * z, 0);
  // roof in three strips, light falls in between
  for (const [a, b] of [[0, 150], [230, 400], [460, 620]]) { mbox(s, -990, -590, 190, 200, a, b, 'paint', '#8b6a55', { model: 'sheetroof' }); }
  for (const z of [262, 588]) prop('truss', -796, 190, s * z, 0, { w: 368, h: 20 });
  prop('frame', -710, 0, s * 600, F(s), { w: 100, h: 128, t: 9, look: 'planks', tint: TEAL }); prop('frame', -600, 0, s * 420, '+x', { w: 100, h: 128, t: 9, look: 'planks', tint: TEAL }); prop('frame', -600, 44, s * 140, '+x', { w: 100, h: 74, t: 7, look: 'planks', tint: TEAL });
}
box(-820, -740, 0, 60, -30, 30, 'wood', TIMBER, { model: 'crate' }); prop('frame', -600, 0, 0, '+x', { w: 100, h: 128, t: 9, look: 'planks', tint: TEAL }); clip(-990, -590, 200, 430, -620, 620);

// ---- clay yard ----------------------------------------------------------------------------------------------------------------------
// mixing house: walls on four sides with open corners, the drum in the middle
for (const s of sides) {
  mbox(s, 600, 736, 0, 176, 156, 170, 'brick', DEEP); mbox(s, 520, 534, 0, 176, 156, 170, 'brick', DEEP); mbox(s, 806, 820, 0, 176, 156, 170, 'brick', DEEP); mbox(s, 520, 534, 0, 176, 60, 76, 'brick', DEEP); 
  mbox(s, 508, 832, 176, 190, 0, 182, 'paint', '#96604a', { model: 'sheetroof' });
  mbox(s, 632, 690, 0, 52, 100, 156, 'wood', TIMBER, { model: 'crate' }); prop('hanglamp', 600, 176, s * 90, 0); prop('hanglamp', 750, 176, s * 90, 0);
}
box(520, 534, 0, 44, -60, 60, 'brick', DEEP); box(520, 534, 122, 176, -60, 60, 'brick', DEEP); prop('frame', 520, 44, 0, '-x', { w: 120, h: 78, t: 7, look: 'planks', tint: TEAL }); prop('frame', 534, 44, 0, '+x', { w: 120, h: 78, t: 7, look: 'planks', tint: TEAL });
ngon(668, 0, 52, 14, 0, 92, 'paint', '#7d8f7c', { model: 'drum' }); box(806, 820, 0, 176, -60, 60, 'brick', DEEP); prop('hopper', 668, 100, 0, 0, { w: 90, h: 76, tint: RUST }); clip(500, 840, 190, 430, -190, 190);
for (const s of sides) {
  mound(886, s * 400, 92, 34, 11, 0, 92, 'dirt', CLAY, { soft: true, rough: 0.5 }); mound(662, s * 372, 70, 26, 10, 0, 74, 'dirt', '#a97250', { soft: true, rough: 0.5, turn: 1 }); mound(800, s * 590, 60, 20, 9, 0, 52, 'dirt', CLAY, { soft: true, rough: 0.4 });
  mbox(s, 520, 606, 0, 88, 440, 566, 'paint', s > 0 ? TEAL : INDIGO, { model: 'tub' }); mbox(s, 880, 960, 0, 88, 190, 316, 'paint', RUST, { model: 'tub' });
  mbox(s, 926, 980, 0, 48, 60, 130, 'brick', RAW, { model: 'bricks' });
  prop('rails', 563, 0, s * 330, 0, { len: 560 });
}
prop('rails', 920, 0, 0, 0, { len: 1180 }); prop('belt', 700, 176, 0, 0, { to: [1010, 330, 0], w: 34, tint: '#9a6b3e' });

// ---- gate lanes and starts ------------------------------------------------------------------------------------------------------------
for (const s of sides) {
  mbox(s, -640, -560, 0, 96, 940, 1010, 'brick', RED, { model: 'bricks' }); mbox(s, 560, 600, 0, 96, 1010, 1120, 'planks', TIMBER, { model: 'stack' }); mbox(s, 640, 700, 0, 60, 900, 960, 'wood', TIMBER, { model: 'crate' });
  mbox(s, 70, 182, 0, 96, 968, 1008, 'wood', s > 0 ? '#b8563e' : INDIGO, { model: 'stall' }); mbox(s, -460, -400, 0, 48, 1056, 1120, 'wood', TIMBER, { model: 'crate' }); mbox(s, 400, 460, 0, 64, 900, 960, 'wood', TIMBER, { model: 'crate' });
  mbox(s, -60, 40, 0, 34, 1090, 1120, 'wood', PLANK, { model: 'bench' });
  for (const [x, z] of [[262, 914], [-200, 914], [-14, 914], [214, 626], [-14, 626]]) ngon(x, s * z, 12, 8, 0, 25, 'roof', '#b9714d', { model: 'pot' });
}

// ---- wall dressing -----------------------------------------------------------------------------------------------------------------------
const W = (y, at, o = {}) => ({ y, at, ...o }), T1 = { shutter: TEAL }, T2 = { shutter: INDIGO }, T3 = { shutter: '#8a4d38' }, IRONW = { w: 56, h: 60, kind: 'factorywindow' };
for (const s of sides) {
  const a = s > 0 ? T1 : T2, b = s > 0 ? T3 : T1, zz = (p, q) => (s > 0 ? [p, q] : [-q, -p]), f = (face, at, p, q, y0, y1, o) => facade(face, s * at, p, q, y0, y1, o);
  f(F(s), 900, -440, 460, 0, 280, { gaps: [[-320, -220], [60, 200]], course: [148], floors: [W(170, [-380, -140, -40, 130, 270, 380], a), W(44, [-130, 330], { w: 44, h: 64, bars: true }), W(0, [-30], { kind: 'door', w: 60, h: 110, tint: TEAL })], pipe: [-210, 440] });
  f(B(s), 640, -440, 420, 0, 280, { gaps: [[-440, -340], [60, 200]], course: [148], floors: [W(170, [-390, -270, -150, -30, 130, 270, 370], b), W(44, [-60, 330], { w: 44, h: 64, bars: true })], pipe: [30] });
  f(B(s), 640, -600, -440, 0, 250, { floors: [W(140, [-520], { ...IRONW, w: 72 })] }); f(B(s), 640, 460, 560, 0, 236, { floors: [W(140, [510], IRONW)] }); f(B(s), 640, 700, 980, 0, 260, { floors: [W(150, [770, 890], T3), W(0, [840], { kind: 'rolldoor', w: 120, h: 130, tint: '#6f7f78' })] });
  f(B(s), 1120, -460, 460, 0, 320, { course: [152], floors: [W(182, spread(-440, 440, 7), s > 0 ? T2 : T3), W(48, [-240, 250], { w: 48, h: 68, bars: true }), W(0, [150], { kind: 'door', w: 70, h: 116, tint: s > 0 ? '#7b4a36' : TEAL })], pipe: [-444, 444] });
  f(B(s), 1120, -740, -500, 0, 270, { floors: [W(150, [-670, -560], IRONW)] }); f(B(s), 1120, 500, 700, 0, 250, { floors: [W(150, [650], IRONW)] });
  facade('+x', -740, ...zz(640, 1120), 0, 290, { course: [150], floors: [W(176, [700, 810, 920, 1030].map((v) => s * v), s > 0 ? T3 : T2), W(0, [s * 860], { kind: 'door', w: 64, h: 112, tint: TEAL })], pipe: [s * 1100] });
  facade('-x', 700, ...zz(640, 1120), 0, 260, { floors: [W(150, [760, 880, 1040].map((v) => s * v), s > 0 ? T1 : T3), W(40, [s * 820], { w: 44, h: 60, bars: true })], pipe: [s * 660] });
  facade('-x', -600, ...zz(700, 900), 0, 250, { floors: [W(140, [s * 800], IRONW)] }); facade('+x', 560, ...zz(700, 900), 0, 236, { floors: [W(130, [s * 800], IRONW)] });
  facade('+x', -460, ...zz(900, 1120), 0, 230, { gaps: [zz(960, 1080)], course: [140] }); facade('-x', 460, ...zz(900, 1120), 0, 230, { gaps: [zz(960, 1080)], course: [140] });
  facade('-x', -500, ...zz(900, 1120), 0, 230, { gaps: [zz(960, 1080)] }); facade('+x', 500, ...zz(900, 1120), 0, 230, { gaps: [zz(960, 1080)] });
  prop('frame', -460, 0, s * 1020, '+x', { w: 120, h: 132, t: 10, look: 'stone', tint: TRIM }); prop('frame', 460, 0, s * 1020, '-x', { w: 120, h: 132, t: 10, look: 'stone', tint: TRIM });
  for (const [x, y, z, face] of [[36, 120, 902, F(s)], [224, 120, 902, F(s)], [40, 120, 638, B(s)], [-462, 116, 938, '+x'], [462, 116, 938, '-x'], [-742, 0, 0, null], [560, 120, 638, B(s)], [-598, 120, 330, '+x'], [698, 120, 1090, '-x']]) if (face) prop('walllamp', x, y, s * z, face);
  prop('sign', 130, 212, s * 902, F(s), { w: 150, h: 30, text: s > 0 ? 'FORNACE  SUD' : 'FORNACE  NORD', tint: s > 0 ? '#31454a' : '#6b3a2b' }); prop('sign', -670, 176, s * 638, B(s), { w: 118, h: 24, text: 'ESSICCATOIO', tint: '#4d3c2e' }); prop('sign', 630, 184, s * 638, B(s), { w: 118, h: 24, text: 'ARGILLA', tint: '#4d3c2e' });
  prop('laundry', -460, 210, s * 1010, 0, { to: [-200, 214, s * 900] }); prop('cable', -220, 262, s * 640, 0, { to: [420, 262, s * 640] }); prop('cable', -600, 236, s * 660, 0, { to: [-740, 262, s * 900] });
  for (const [x, z, n] of [[-446, 626, 2], [410, 628, 3], [966, 520, 3], [-520, 1106, 2], [690, 1000, 2]]) prop('weeds', x, 0, s * z, n, { n });
}
facade('+x', -980, -600, 600, 0, 330, { base: 0, cornice: true, floors: [W(212, spread(-560, 560, 8), { w: 70, h: 56, kind: 'factorywindow' })] });
facade('-x', 980, -640, 640, 0, 250, { floors: [W(140, [-560, -430, -160, 160, 430, 560], { w: 76, h: 62, kind: 'factorywindow' }), W(0, [-340, 340], { kind: 'rolldoor', w: 120, h: 124, tint: '#6f7f78' })], pipe: [-250, 250] });
for (const s of sides) { facade('+x', 220, ...(s > 0 ? [48, 360] : [-360, -48]), 0, 152, { base: 14, baseTint: DEEP, cornice: false, course: [128] }); facade(F(s), s * 360, -220, 220, 0, 152, { gaps: [[-52, 52]], base: 14, baseTint: DEEP, cornice: false, course: [128] }); for (const z of [110, 250]) prop('bracket', 220, 124, s * z, '+x', { d: 26 }); }

// ---- surroundings (never reachable) -----------------------------------------------------------------------------------------------------------
const FAR = [[-1400, -820, 420, 340, 380, LIME], [-1420, -300, 340, 420, 330, ROSE], [-1440, 300, 360, 460, 420, PALE], [-1400, 860, 420, 380, 360, LIME], [-820, 1460, 420, 320, 400, PALE], [-300, 1440, 380, 300, 460, LIME], [220, 1460, 420, 320, 420, ROSE], [720, 1420, 380, 300, 340, PALE],
  [-820, -1460, 420, 320, 380, ROSE], [-260, -1440, 400, 300, 450, PALE], [260, -1450, 400, 320, 400, LIME], [760, -1430, 400, 300, 360, ROSE], [1380, -860, 380, 380, 330, LIME], [1420, 820, 420, 420, 380, PALE], [1500, -120, 420, 520, 300, ROSE]];
FAR.forEach(([x, z, w, d, h, tint], i) => prop('house', x, 0, z, 0, { w, d, h, tint, shutter: [TEAL, INDIGO, '#8a4d38'][i % 3], seed: i + 40 }));
prop('chimney', 1330, 0, 300, 0, { h: 900, r: 62, tint: DEEP }); prop('chimney', -1330, 0, -1240, 0, { h: 820, r: 54, tint: RED });
for (const [x, z, h] of [[1180, -520, 460], [1200, -380, 520], [1190, 600, 480], [1210, 90, 430], [-1180, 560, 500], [-1190, 40, 520], [-1175, -600, 470], [-560, 1290, 480], [480, 1300, 500], [40, 1290, 430], [-600, -1290, 500], [500, -1300, 470], [60, -1295, 520]]) prop('poplar', x, 0, z, x, { h, tint: '#8d8444' });
for (const s of sides) for (const [x0, x1, z0, z1, y] of [[-980, -740, 640, 1120, 290], [-600, -440, 640, 900, 250], [-440, 460, 640, 900, 280], [460, 560, 640, 900, 236], [700, 980, 640, 1120, 260], [-980, -460, 1120, 1200, 270], [-460, 460, 1120, 1200, 320], [460, 740, 1120, 1200, 250]]) prop('tileroof', (x0 + x1) / 2, y - 2, s * (z0 + z1) / 2, 0, { w: x1 - x0 + 24, d: z1 - z0 + 24, h: Math.min(110, (z1 - z0) * 0.3), tint: ROOF });
clip(-1060, 1060, 430, 446, -1200, 1200);

const S = (z, yaw) => [-150, -30, 90, 210].map((x) => ({ pos: [x - 30, 0, z], yaw }));
const area = (zh, en, x0, x1, y0, y1, z0, z1) => ({ name: { zh, en }, min: [x0, y0, z0], max: [x1, y1, z1] });
export default {
  id: 'kiln', name: { zh: '窑厂', en: 'Kilnfield' }, modes: ['duel', 'duo'], twin: 'mirror',
  brushes: K.brushes, props: K.props, spawns: [S(1050, 0), S(-1050, Math.PI)],
  sky: 'evening', sun: { dir: [-0.80, 0.50, 0.16], color: '#ffc58a', intensity: 4.7 }, lights: [],
  look: {
    sky: { zenith: [0.09, 0.13, 0.32], horizon: [0.80, 0.46, 0.30], haze: [1.05, 0.52, 0.22], glow: [1.1, 0.60, 0.26], cloud: [1.10, 0.66, 0.42], shade: [0.36, 0.27, 0.38], cover: 0.05, far: [0.30, 0.20, 0.26], near: [0.17, 0.12, 0.13], ground: [0.44, 0.31, 0.22], hills: 1.3 },
    fog: { color: '#cfa386', density: 0.00017 }, env: [0.36, 0.34, 0.42],
    menu: [[[-520, 120, 470], [-60, 110, 0]], [[-180, 214, 300], [180, 150, -120]], [[330, 96, 420], [0, 120, 0]], [[860, 150, 250], [560, 70, -60]], [[380, 110, -520], [-40, 130, -40]], [[-560, 120, -430], [-200, 120, 60]]],
  },
  nav: { nodes: NAV.NAV_NODES, links: NAV.NAV_LINKS },
  zones: [
    { id: 'kiln', name: { zh: '窑洞', en: 'Kiln Chamber' }, min: [-130, 0, -220], max: [130, 130, 220] },
    { id: 'shed', name: { zh: '晾坯棚', en: 'Drying Shed' }, min: [-980, 0, -200], max: [-600, 180, 200] },
    { id: 'mixer', name: { zh: '搅拌房', en: 'Mixing House' }, min: [520, 0, -156], max: [820, 170, 156] },
  ],
  routes: [
    { id: 'shed', name: { zh: '晾坯棚', en: 'Drying Shed' }, via: [[-60, 0, 1050], [-480, 0, 1020], [-670, 0, 900], [-710, 0, 594], [-790, 0, 100], [-790, 0, -100], [-710, 0, -594], [-670, 0, -900], [-480, 0, -1020], [-60, 0, -1050]] },
    { id: 'deck', name: { zh: '小巷上窑顶', en: 'Alley And Kiln Deck' }, via: [[-60, 0, 1050], [-270, 0, 880], [-390, 0, 680], [-260, 0, 440], [-200, 152, 0], [-260, 0, -440], [-390, 0, -680], [-270, 0, -880], [-60, 0, -1050]] },
    { id: 'chamber', name: { zh: '穿过窑洞', en: 'Through The Kiln' }, via: [[60, 0, 1050], [130, 0, 770], [0, 0, 400], [86, 0, 0], [0, 0, -400], [130, 0, -770], [60, 0, -1050]] },
    { id: 'clay', name: { zh: '泥场', en: 'Clay Yard' }, via: [[60, 0, 1050], [480, 0, 1020], [630, 0, 770], [780, 0, 260], [860, 0, 0], [780, 0, -260], [630, 0, -770], [480, 0, -1020], [60, 0, -1050]] },
  ].map((r) => ({ ...r, pts: (NAV.NAV_ROUTES || {})[r.id] || [] })),
  callouts: [
    area('南出生点', 'South Start', -460, 460, -10, 300, 900, 1120), area('北出生点', 'North Start', -460, 460, -10, 300, -1120, -900),
    area('南门洞', 'South Arch', 60, 200, -10, 200, 640, 900), area('北门洞', 'North Arch', 60, 200, -10, 200, -900, -640), area('南巷', 'South Alley', -440, -220, -10, 200, 640, 900), area('北巷', 'North Alley', -440, -220, -10, 200, -900, -640),
    area('窑洞', 'Kiln Chamber', -220, 220, -10, 133, -360, 360), area('窑顶', 'Kiln Deck', -300, 220, 134, 430, -360, 360),
    area('搅拌房', 'Mixing House', 508, 832, -10, 200, -182, 182), area('泥场南', 'Clay South', 440, 980, -10, 300, 0, 640), area('泥场北', 'Clay North', 440, 980, -10, 300, -640, 0),
    area('晾坯棚南', 'Shed South', -980, -600, -10, 200, 0, 600), area('晾坯棚北', 'Shed North', -980, -600, -10, 200, -600, 0), area('西道', 'West Lane', -600, -220, -10, 300, -440, 440),
    area('砖场南', 'Brick Yard South', -600, 440, -10, 300, 0, 640), area('砖场北', 'Brick Yard North', -600, 440, -10, 300, -640, 0),
    area('西门南', 'West Gate South', -740, -460, -10, 300, 600, 1120), area('西门北', 'West Gate North', -740, -460, -10, 300, -1120, -600), area('东门南', 'East Gate South', 460, 700, -10, 300, 640, 1120), area('东门北', 'East Gate North', 460, 700, -10, 300, -1120, -640),
  ],
  bounds: { min: [-1060, -48, -1200], max: [1060, 446, 1200] },
  cover: [
    ...sides.flatMap((s) => { const y = s > 0 ? 0 : Math.PI, q = Math.PI / 2; return [
      { pos: [-20, 0, s * 524], peek: [[70, 0, s * 524], [-110, 0, s * 524]], yaw: y, crouch: true }, { pos: [283, 0, s * 580], peek: [[212, 0, s * 580]], yaw: y }, { pos: [100, 0, s * 390], peek: [[30, 0, s * 390]], yaw: y },
      { pos: [-250, 0, s * 600], peek: [[-250, 0, s * 540]], yaw: y }, { pos: [-560, 0, s * 400], peek: [[-510, 0, s * 400]], yaw: y, crouch: true }, { pos: [-400, 0, s * 576], peek: [[-340, 0, s * 560]], yaw: y },
      { pos: [-400, 0, s * 84], peek: [[-326, 0, s * 84], [-500, 0, s * 84]], yaw: y }, { pos: [102, 0, s * 150], peek: [[60, 0, s * 130]], yaw: q },
      { pos: [-835, 0, s * 370], peek: [[-780, 0, s * 370]], yaw: y }, { pos: [-740, 0, s * 285], peek: [[-820, 0, s * 285]], yaw: y }, { pos: [-875, 0, s * 220], peek: [[-820, 0, s * 220]], yaw: y },
      { pos: [562, 0, s * 592], peek: [[640, 0, s * 592]], yaw: y }, { pos: [676, 0, s * 190], peek: [[590, 0, s * 190], [770, 0, s * 190]], yaw: y }, { pos: [900, 0, s * 510], peek: [[780, 0, s * 500]], yaw: y }, { pos: [846, 0, s * 240], peek: [[846, 0, s * 170]], yaw: y }, { pos: [464, 0, s * 210], peek: [[464, 0, s * 160]], yaw: -q },
      { pos: [-600, 0, s * 1030], peek: [[-520, 0, s * 1030]], yaw: y }, { pos: [126, 0, s * 1030], peek: [[212, 0, s * 1030]], yaw: y },
    ]; }),
    ...(NAV.NAV_COVER || []),
  ],
};
