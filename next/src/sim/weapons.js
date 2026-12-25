// Weapon and grenade tables, one base set plus two feel profiles. Owner: gunplay.
//
// "competitive" stays close to the publicly documented values of the genre (community spreadsheets, wikis).
// "casual" (default) is made for players without a thousand hours: the first shot lands exactly on the crosshair when
// standing or creeping, the random part of a spray is under half, recoil is 70 % of the same learnable shape.
// Damage, armour, price and ammo are the same in both, so knowledge carries over.
//
// Units: damage at 0 range; `rangeMod` = share of damage kept per 500 u; `armorPen` = share that goes through armour;
// `acc` in thousandths of a radian (max. cone radius); `rec` = seconds until the firing penalty is down to a tenth;
// recoil points in degrees [up, left], cumulative, index = shots already fired; `wall` = penetration power (1 = pistol).

export const PROFILES = {
  // view: share of the recoil that the camera shows. The bullet always follows the full recoil, so with 1 the crosshair IS the bullet.
  // moveFrom/movePow: moving penalty starts at this share of the top speed and grows with this power.
  casual: { id: 'casual', view: 1, recoil: 0.7, moveFrom: 0.42, movePow: 1.3, settleTo: 0.085, hitPad: 0.6, tag: 0.72, tagTime: 0.4, flinch: 0, draw: 0.8, airGrace: 0.05, blind: 0.72, neckIsHead: true, reloadBreak: true },
  competitive: { id: 'competitive', view: 0.5, recoil: 1, moveFrom: 0.34, movePow: 0.25, settleTo: 0.13, hitPad: 0, tag: 0.5, tagTime: 0.55, flinch: 1, draw: 1, airGrace: 0, blind: 1, neckIsHead: false, reloadBreak: false },
};

// Recoil paths, drawn for this project (key points, straight lines between them).
const path = (n, keys) => {
  const out = [];
  for (let i = 0; i <= n; i++) {
    let k = 0; while (k < keys.length - 2 && keys[k + 1][0] < i) k++;
    const a = keys[k], b = keys[k + 1], u = Math.min(1, Math.max(0, (i - a[0]) / (b[0] - a[0])));
    out.push([a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]);
  }
  return out;
};
const R = {
  ak47: path(30, [[0, 0, 0], [1, 0.5, 0.05], [2, 1.35, -0.05], [3, 2.6, -0.2], [5, 5.3, -0.25], [7, 7.6, 0.35], [9, 9, 1.5], [12, 9.6, 2.9], [14, 9.7, 2.6], [17, 9.9, 0.2], [20, 10.1, -2.3], [23, 10.3, -3.4], [26, 10.2, -2.4], [30, 10.4, 0.6]]),
  m4a4: path(30, [[0, 0, 0], [1, 0.4, 0], [3, 1.9, 0.15], [6, 4.7, 0.1], [8, 6.3, -0.4], [11, 7.5, -1.7], [14, 7.7, -2.2], [17, 7.9, -0.6], [21, 8.1, 1.8], [24, 8.2, 2.3], [30, 8.4, -0.3]]),
  m4a1s: path(20, [[0, 0, 0], [1, 0.35, 0], [3, 1.5, 0.1], [6, 3.5, 0.15], [9, 5, -0.5], [12, 5.7, -1.4], [15, 5.9, -0.7], [20, 6.2, 1]]),
  mp9: path(30, [[0, 0, 0], [1, 0.25, 0], [4, 1.8, -0.2], [8, 4.2, -0.6], [12, 5.6, 0.5], [16, 6.1, 1.8], [21, 6.4, 0.2], [26, 6.6, -1.7], [30, 6.8, -0.8]]),
  awp: path(5, [[0, 0, 0], [1, 2.4, 0.15], [5, 8, -0.3]]),
  deagle: path(7, [[0, 0, 0], [1, 2.9, -0.15], [2, 5.4, 0.35], [4, 9, -0.6], [7, 12, 0.5]]),
  glock: path(20, [[0, 0, 0], [1, 0.55, 0], [4, 2.1, -0.25], [8, 3.4, 0.45], [14, 4.4, -0.6], [20, 5, 0.2]]),
  usp: path(12, [[0, 0, 0], [1, 0.75, 0.05], [3, 2.1, -0.15], [6, 3.6, 0.4], [12, 5, -0.4]]),
  p250: path(13, [[0, 0, 0], [1, 1.1, -0.05], [3, 3, 0.3], [6, 5, -0.5], [13, 7, 0.4]]),
  galil: path(35, [[0, 0, 0], [1, 0.45, -0.05], [3, 2.1, 0.1], [6, 5, -0.3], [9, 7.4, -1.3], [12, 8.3, -2.6], [16, 8.6, -1], [20, 8.9, 1.9], [24, 9.1, 3.1], [29, 9.2, 0.8], [35, 9.4, -1.6]]),
  famas: path(25, [[0, 0, 0], [1, 0.35, 0.05], [3, 1.6, 0.2], [6, 4.1, 0.5], [9, 6, 1.2], [13, 6.7, -0.2], [17, 6.9, -1.9], [21, 7.1, -0.8], [25, 7.3, 1.2]]),
  mac10: path(30, [[0, 0, 0], [1, 0.35, 0.05], [4, 2.4, 0.4], [8, 5.2, 1.3], [12, 6.7, 0.1], [16, 7.2, -1.9], [21, 7.6, -0.4], [26, 7.9, 1.9], [30, 8.1, 0.6]]),
  ump45: path(25, [[0, 0, 0], [1, 0.4, 0], [3, 1.7, -0.2], [7, 4.2, -0.4], [11, 5.7, 0.8], [15, 6.1, 1.9], [20, 6.4, 0.1], [25, 6.6, -1.3]]),
  p90: path(50, [[0, 0, 0], [1, 0.2, 0], [5, 1.8, 0.3], [10, 3.8, -0.5], [16, 5, 1], [23, 5.4, -1.3], [31, 5.7, 1.4], [40, 5.9, -1.2], [50, 6.1, 0.5]]),
  nova: path(4, [[0, 0, 0], [1, 2.9, 0.2], [4, 7.5, -0.4]]),
  ssg08: path(5, [[0, 0, 0], [1, 1.5, 0.1], [5, 5, -0.2]]),
};

const n = (zh, en) => ({ zh, en: en || zh });
const NO_ACC = { stand: 0, crouch: 0, move: 0, jump: 0, land: 0, fire: 0, spread: 0, rec: 0.3, recDuck: 0.25 };
const gun = (o) => ({ headMul: 4, side: null, auto: false, silenced: false, scope: null, wall: 1, range: 8192, tracer: true, shellSize: 1, ...o });

export const WEAPONS = {
  ak47: gun({
    id: 'ak47', name: n('AK-47'), role: n('一枪爆头，多远都行；后坐力最大', 'One head shot at any range; the hardest recoil'), slot: 1, side: 1, price: 2700, kill: 300, damage: 36, armorPen: 0.775, rangeMod: 0.98, rpm: 600, mag: 30, reserve: 90, speed: 215, auto: true, reload: 2.43, draw: 1, wall: 2, recoil: R.ak47,
    acc: { stand: 6.4, crouch: 4.8, move: 175, jump: 140, land: 30, fire: 7.8, spread: 0.6, rec: 0.368, recDuck: 0.305 },
    casual: { acc: { stand: 0, crouch: 0, move: 46, jump: 75, land: 8, fire: 5.4, spread: 0, rec: 0.28, recDuck: 0.23 } },
  }),
  m4a4: gun({
    id: 'm4a4', name: n('M4A4'), role: n('30 发，好控制；戴头盔的要两枪爆头', '30 rounds, easy to control; a helmet takes two head shots'), slot: 1, side: 0, price: 2900, kill: 300, damage: 33, armorPen: 0.7, rangeMod: 0.97, rpm: 666, mag: 30, reserve: 90, speed: 225, auto: true, reload: 3.07, draw: 1.1, wall: 2, recoil: R.m4a4,
    acc: { stand: 4.9, crouch: 3.7, move: 138, jump: 136, land: 28, fire: 7, spread: 0.6, rec: 0.34, recDuck: 0.28 },
    casual: { acc: { stand: 0, crouch: 0, move: 42, jump: 72, land: 8, fire: 6.4, spread: 0, rec: 0.3, recDuck: 0.25 } },
  }),
  m4a1s: gun({
    id: 'm4a1s', name: n('M4A1-S'), role: n('消音，最稳；只有 20 发', 'Silenced and the steadiest; only 20 rounds'), slot: 1, side: 0, price: 2900, kill: 300, damage: 38, armorPen: 0.7, rangeMod: 0.94, rpm: 600, mag: 20, reserve: 80, speed: 225, auto: true, reload: 3.07, draw: 1.1, silenced: true, tracer: false, wall: 2, recoil: R.m4a1s,
    acc: { stand: 4.9, crouch: 3.7, move: 122, jump: 130, land: 28, fire: 6.4, spread: 0.5, rec: 0.34, recDuck: 0.28 },
    casual: { acc: { stand: 0, crouch: 0, move: 40, jump: 70, land: 8, fire: 6.2, spread: 0, rec: 0.3, recDuck: 0.25 } },
  }),
  awp: gun({
    id: 'awp', name: n('AWP'), role: n('一枪一个；最贵，动起来就打不准，打空要赔很多', 'One shot, one kill; the most expensive, useless on the move'), slot: 1, price: 4750, kill: 100, damage: 115, armorPen: 0.975, rangeMod: 0.99, rpm: 41, mag: 5, reserve: 30, speed: 200, scopedSpeed: 100, reload: 3.67, draw: 1.25, wall: 2.6, shellSize: 1.7, recoil: R.awp,
    // time = seconds until the scoped accuracy is reached; fov = horizontal 4:3 field of view per level
    scope: { fov: [40, 10], time: 0.32 },
    acc: { stand: 60, crouch: 45, move: 176, jump: 190, land: 40, fire: 54, spread: 0.2, rec: 0.345, recDuck: 0.25 }, scoped: { stand: 2, crouch: 1.6, move: 176, jump: 190, land: 40, fire: 54, spread: 0.2, rec: 0.345, recDuck: 0.25 },
    casual: { scope: { fov: [40, 10], time: 0.26 }, acc: { stand: 48, crouch: 38, move: 80, jump: 170, land: 20, fire: 30, spread: 0, rec: 0.3, recDuck: 0.24 }, scoped: { stand: 0, crouch: 0, move: 62, jump: 150, land: 14, fire: 30, spread: 0, rec: 0.3, recDuck: 0.24 } },
  }),
  mp9: gun({
    id: 'mp9', name: n('MP9'), role: n('边跑边打最快；远了就没威力', 'The best gun to run with; weak at range'), slot: 1, price: 1250, kill: 600, damage: 26, armorPen: 0.6, rangeMod: 0.87, rpm: 857, mag: 30, reserve: 120, speed: 240, auto: true, reload: 2.13, draw: 1, wall: 1, shellSize: 0.75, recoil: R.mp9,
    acc: { stand: 10, crouch: 7.5, move: 28, jump: 45, land: 8, fire: 3.7, spread: 0.6, rec: 0.28, recDuck: 0.22 },
    casual: { acc: { stand: 0, crouch: 0, move: 9, jump: 26, land: 4, fire: 3.4, spread: 0, rec: 0.25, recDuck: 0.2 } },
  }),
  deagle: gun({
    id: 'deagle', name: n('沙漠之鹰', 'Desert Eagle'), role: n('近距离一枪爆头；连点会飘，只有 7 发', 'One head shot up close; kicks hard, only 7 rounds'), slot: 2, price: 700, kill: 300, damage: 53, armorPen: 0.932, rangeMod: 0.78, headMul: 2.5, rpm: 215, mag: 7, reserve: 35, speed: 230, reload: 2.2, draw: 1.2, wall: 2, shellSize: 1.1, recoil: R.deagle,
    acc: { stand: 4.2, crouch: 3.4, move: 48, jump: 180, land: 40, fire: 72, spread: 2, rec: 0.81, recDuck: 0.45 },
    casual: { acc: { stand: 0, crouch: 0, move: 34, jump: 85, land: 10, fire: 30, spread: 0, rec: 0.5, recDuck: 0.4 } },
  }),
  glock: gun({
    id: 'glock', name: n('格洛克 18', 'Glock-18'), role: n('跑动也准，弹匣大；几乎打不穿护甲', 'Accurate on the move, big magazine; armour stops most of it'), slot: 2, side: 1, price: 200, kill: 300, damage: 30, armorPen: 0.47, rangeMod: 0.85, rpm: 400, mag: 20, reserve: 120, speed: 240, reload: 2.27, draw: 1, wall: 1, shellSize: 0.75, recoil: R.glock,
    acc: { stand: 7.6, crouch: 5.7, move: 14, jump: 96, land: 10, fire: 40, spread: 2, rec: 0.33, recDuck: 0.275 },
    casual: { acc: { stand: 0, crouch: 0, move: 7, jump: 42, land: 4, fire: 13, spread: 0, rec: 0.24, recDuck: 0.2 } },
  }),
  usp: gun({
    id: 'usp', name: n('USP 消音型', 'USP-S'), role: n('安静、准，远一点也稳；打有甲的身体很慢', 'Quiet and exact, steady at range; slow against body armour'), slot: 2, side: 0, price: 200, kill: 300, damage: 35, armorPen: 0.505, rangeMod: 0.91, rpm: 352, mag: 12, reserve: 24, speed: 240, reload: 2.17, draw: 1, silenced: true, tracer: false, wall: 1, shellSize: 0.8, recoil: R.usp,
    acc: { stand: 4.9, crouch: 3.7, move: 14, jump: 87, land: 10, fire: 46, spread: 2.5, rec: 0.35, recDuck: 0.29 },
    casual: { acc: { stand: 0, crouch: 0, move: 7, jump: 40, land: 4, fire: 14, spread: 0, rec: 0.25, recDuck: 0.21 } },
  }),
  p250: gun({
    id: 'p250', name: n('P250'), role: n('便宜就能破甲；只有 13 发', 'Cheap answer to armour; only 13 rounds'), slot: 2, price: 300, kill: 300, damage: 38, armorPen: 0.64, rangeMod: 0.9, rpm: 375, mag: 13, reserve: 26, speed: 240, reload: 2.2, draw: 1, wall: 1, shellSize: 0.75, recoil: R.p250,
    acc: { stand: 6.8, crouch: 5.2, move: 20, jump: 105, land: 14, fire: 42, spread: 2, rec: 0.35, recDuck: 0.29 },
    casual: { acc: { stand: 0, crouch: 0, move: 13, jump: 52, land: 5, fire: 17, spread: 0, rec: 0.27, recDuck: 0.22 } },
  }),
  mac10: gun({
    id: 'mac10', name: n('MAC-10'), role: n('最便宜的冲锋枪，贴脸射速最高；远了乱飞', 'Cheapest SMG and fastest up close; wild at range'), slot: 1, price: 1050, kill: 600, damage: 30, armorPen: 0.6, rangeMod: 0.76, rpm: 850, mag: 30, reserve: 90, speed: 240, auto: true, reload: 2.57, draw: 0.95, wall: 1, shellSize: 0.85, recoil: R.mac10,
    acc: { stand: 15, crouch: 12, move: 14, jump: 40, land: 6, fire: 3.4, spread: 1, rec: 0.3, recDuck: 0.24 },
    casual: { acc: { stand: 0, crouch: 0, move: 6, jump: 20, land: 3, fire: 4.2, spread: 0, rec: 0.26, recDuck: 0.21 } },
  }),
  ump45: gun({
    id: 'ump45', name: n('UMP-45'), role: n('冲锋枪里单发最重、破甲好；射速慢', 'Heaviest SMG bullet, good on armour; fires slowly'), slot: 1, price: 1200, kill: 600, damage: 35, armorPen: 0.65, rangeMod: 0.8, rpm: 600, mag: 25, reserve: 100, speed: 230, auto: true, reload: 3.1, draw: 1.05, wall: 1.2, shellSize: 0.95, recoil: R.ump45,
    acc: { stand: 9, crouch: 6.8, move: 38, jump: 60, land: 10, fire: 4.2, spread: 0.6, rec: 0.3, recDuck: 0.24 },
    casual: { acc: { stand: 0, crouch: 0, move: 17, jump: 34, land: 5, fire: 3.8, spread: 0, rec: 0.26, recDuck: 0.21 } },
  }),
  p90: gun({
    id: 'p90', name: n('P90'), role: n('50 发，压枪轻松；贵，击败奖励少', '50 rounds and little recoil; expensive, small kill reward'), slot: 1, price: 2350, kill: 300, damage: 26, armorPen: 0.69, rangeMod: 0.86, rpm: 857, mag: 50, reserve: 100, speed: 230, auto: true, reload: 3.3, draw: 1, wall: 1.1, shellSize: 0.8, recoil: R.p90,
    acc: { stand: 10, crouch: 7.6, move: 22, jump: 60, land: 9, fire: 2.9, spread: 0.6, rec: 0.32, recDuck: 0.26 },
    casual: { acc: { stand: 0, crouch: 0, move: 11, jump: 30, land: 4, fire: 2.9, spread: 0, rec: 0.27, recDuck: 0.22 } },
  }),
  // pellets: a fixed star around the aim line, turned at random: n shots, `cone` = its radius in mrad. shells: loaded one by one, a click stops loading.
  nova: gun({
    id: 'nova', name: n('Nova 霰弹枪', 'Nova'), role: n('转角一枪带走；隔一条街没有用', 'Ends a fight at a corner; useless across a street'), slot: 1, price: 1050, kill: 900, damage: 30, headMul: 2, armorPen: 0.55, rangeMod: 0.56, rpm: 68, mag: 8, reserve: 24, speed: 220, range: 3000, reload: 0.52, shells: true, pellets: { n: 9, cone: 40 }, draw: 1, wall: 0.6, shellSize: 1.6, recoil: R.nova,
    acc: { stand: 5, crouch: 4, move: 20, jump: 40, land: 8, fire: 10, spread: 0, rec: 0.45, recDuck: 0.38 },
    casual: { pellets: { n: 9, cone: 42 }, acc: { stand: 0, crouch: 0, move: 10, jump: 28, land: 4, fire: 8, spread: 0, rec: 0.4, recDuck: 0.32 } },
  }),
  galil: gun({
    id: 'galil', name: n('加利尔 AR', 'Galil AR'), role: n('便宜的步枪，35 发；爆头打不死戴头盔的人', 'A cheap rifle with 35 rounds; a helmet survives the head shot'), slot: 1, side: 1, price: 1800, kill: 300, damage: 30, armorPen: 0.775, rangeMod: 0.98, rpm: 640, mag: 35, reserve: 90, speed: 215, auto: true, reload: 3.0, draw: 1.05, wall: 2, recoil: R.galil,
    acc: { stand: 9, crouch: 6.8, move: 130, jump: 138, land: 28, fire: 7.6, spread: 0.6, rec: 0.38, recDuck: 0.31 },
    casual: { acc: { stand: 0, crouch: 0, move: 44, jump: 74, land: 8, fire: 6.4, spread: 0, rec: 0.33, recDuck: 0.27 } },
  }),
  famas: gun({
    id: 'famas', name: n('法玛斯', 'FAMAS'), role: n('守点便宜好用；25 发，换弹慢', 'Cheap and steady for holding; 25 rounds, slow reload'), slot: 1, side: 0, price: 1950, kill: 300, damage: 30, armorPen: 0.7, rangeMod: 0.96, rpm: 666, mag: 25, reserve: 90, speed: 220, auto: true, reload: 3.2, draw: 1, wall: 2, recoil: R.famas,
    acc: { stand: 6.4, crouch: 4.8, move: 125, jump: 136, land: 28, fire: 7, spread: 0.6, rec: 0.35, recDuck: 0.29 },
    casual: { acc: { stand: 0, crouch: 0, move: 40, jump: 72, land: 8, fire: 5.6, spread: 0, rec: 0.27, recDuck: 0.22 } },
  }),
  ssg08: gun({
    id: 'ssg08', name: n('SSG 08'), role: n('轻便狙，跳着走也快；打身体要两枪', 'Light sniper that lets you move; two shots to the body'), slot: 1, price: 1700, kill: 300, damage: 88, armorPen: 0.85, rangeMod: 0.985, rpm: 48, mag: 10, reserve: 40, speed: 235, scopedSpeed: 225, reload: 3.2, draw: 1.15, wall: 2.3, shellSize: 1.3, recoil: R.ssg08,
    scope: { fov: [40, 15], time: 0.25, keep: true }, // keep: stays on the scope while the bolt works
    acc: { stand: 32, crouch: 24, move: 120, jump: 130, land: 25, fire: 26, spread: 0.3, rec: 0.3, recDuck: 0.24 }, scoped: { stand: 3, crouch: 2.4, move: 95, jump: 60, land: 25, fire: 26, spread: 0.3, rec: 0.3, recDuck: 0.24 },
    casual: { scope: { fov: [40, 15], time: 0.16, keep: true }, acc: { stand: 26, crouch: 20, move: 60, jump: 110, land: 14, fire: 18, spread: 0, rec: 0.27, recDuck: 0.22 }, scoped: { stand: 0, crouch: 0, move: 45, jump: 55, land: 10, fire: 18, spread: 0, rec: 0.27, recDuck: 0.22 } },
  }),
  knife: gun({
    id: 'knife', name: n('刀', 'Knife'), slot: 3, price: 0, kill: 1500, damage: 40, armorPen: 0.85, rangeMod: 1, headMul: 1, rpm: 150, mag: 0, reserve: 0, speed: 250, auto: true, reload: 0, draw: 1, wall: 0, tracer: false, recoil: [[0, 0]], acc: NO_ACC,
    // light: first swing after a pause does `first`, follow-ups `next`; back = from behind
    melee: { light: { first: 40, next: 25, back: 90, cycle: 0.4, reach: 50 }, heavy: { first: 65, next: 65, back: 180, cycle: 1, reach: 38 }, width: 7 },
  }),
};

// speed = running speed with it in hand; fuse in seconds; carry = most you can hold
export const GRENADES = {
  he: { id: 'he', name: n('高爆手雷', 'HE Grenade'), slot: 4, side: null, price: 300, kill: 300, speed: 245, carry: 1, fuse: 1.55, damage: 98, radius: 350, armorPen: 0.575 },
  flash: { id: 'flash', name: n('闪光弹', 'Flashbang'), slot: 4, side: null, price: 200, kill: 300, speed: 245, carry: 2, fuse: 1.55, damage: 0, radius: 1900, blind: 4.8 },
  smoke: { id: 'smoke', name: n('烟雾弹', 'Smoke Grenade'), slot: 4, side: null, price: 300, kill: 300, speed: 245, carry: 1, fuse: 1.6, damage: 0, radius: 144, time: 18 },
  fire: { id: 'fire', name: n('燃烧弹', 'Molotov'), slot: 4, side: null, price: 400, priceCT: 500, kill: 300, speed: 245, carry: 1, fuse: 2.1, damage: 8, radius: 140, armorPen: 1, time: 7 },
};

const cache = {};
/** The full, frozen numbers of one weapon or grenade in one profile. `profile` defaults to casual. */
export function statsFor(id, profile = 'casual') {
  const key = profile + '/' + id; if (cache[key]) return cache[key];
  const P = PROFILES[profile] || PROFILES.casual, base = WEAPONS[id];
  if (!base) { const g = GRENADES[id]; return g ? (cache[key] = Object.freeze({ ...g, mag: 0, auto: false, rpm: 60, reload: 0, draw: 0.7 * P.draw, acc: NO_ACC, grenade: true, profile: P })) : undefined; }
  const { casual, ...rest } = base, s = { ...rest, ...(P.id === 'casual' ? casual : null) };
  s.draw = rest.draw * P.draw; s.cycle = 60 / s.rpm; s.profile = P;
  s.recoil = rest.recoil.map((q) => [q[0] * P.recoil * Math.PI / 180, q[1] * P.recoil * Math.PI / 180]);
  return (cache[key] = Object.freeze(s));
}
