// What separates the four bot levels. Index = level 0..3. Distances in units, times in seconds, angles in radians.
// team: how often a bot joins a mate's fight. call: seconds until a mate's sighting has been said and understood.
export const LEVELS = [
  { // 0: a complete beginner on a trackpad must be able to win
    reaction: 0.78, fov: 0.85, omega: 4.6, zeta: 0.58, maxTurn: 2.8, err: 85, errMin: 34, tau: 1.5, headP: 0.02, tol: 2.4,
    stopFrac: 1.1, counter: false, recoil: 0, tapDelay: 0.62, burstPause: 1.0, strafe: 0, crouch: 0.04, walk: 0, hearing: 0.4, hearErr: 220,
    nades: 0, retreatHp: 0, hold: 0.1, preaim: 0.15, lead: 0, team: 0, call: 2,
  },
  { // 1: casual player
    reaction: 0.41, fov: 1.0, omega: 9, zeta: 0.66, maxTurn: 5.5, err: 38, errMin: 12.5, tau: 0.65, headP: 0.16, tol: 1.7,
    stopFrac: 0.42, counter: false, recoil: 0.42, tapDelay: 0.31, burstPause: 0.45, strafe: 0.2, crouch: 0.12, walk: 0.15, hearing: 0.65, hearErr: 140,
    nades: 0, retreatHp: 18, hold: 0.25, preaim: 0.45, lead: 0.3, team: 0.45, call: 1.1,
  },
  { // 2: regular player
    reaction: 0.31, fov: 1.15, omega: 12, zeta: 0.72, maxTurn: 9, err: 26, errMin: 8.5, tau: 0.5, headP: 0.3, tol: 1.4,
    stopFrac: 0.34, counter: true, recoil: 0.65, tapDelay: 0.24, burstPause: 0.32, strafe: 0.6, crouch: 0.22, walk: 0.55, hearing: 0.85, hearErr: 80,
    nades: 0.45, retreatHp: 28, hold: 0.35, preaim: 0.8, lead: 0.7, team: 0.8, call: 0.7,
  },
  { // 3: strong player, still human: reaction never below 0.18 s
    reaction: 0.215, fov: 1.3, omega: 18, zeta: 0.8, maxTurn: 14, err: 13, errMin: 3.6, tau: 0.28, headP: 0.58, tol: 1.05,
    stopFrac: 0.3, counter: true, recoil: 0.9, tapDelay: 0.18, burstPause: 0.24, strafe: 0.85, crouch: 0.28, walk: 0.7, hearing: 1, hearErr: 45,
    nades: 0.8, retreatHp: 32, hold: 0.4, preaim: 0.95, lead: 1, team: 1, call: 0.45,
  },
];
