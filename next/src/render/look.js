// What a map looks like above the rooftops: sky colours, clouds, hills on the horizon, fog, bounce light and the views
// of the menu. A map overrides any part of it in `map.look`; everything it leaves out is taken from here.
const DAY = {
  sky: {
    zenith: [0.115, 0.27, 0.60], horizon: [0.60, 0.72, 0.84], haze: [0.93, 0.82, 0.66], glow: [1, 0.84, 0.6],
    cloud: [1.02, 0.98, 0.92], shade: [0.62, 0.67, 0.75], cover: 0, // cover: 0 fair weather, 0.2 overcast
    far: [0.40, 0.50, 0.62], near: [0.34, 0.41, 0.44], hills: 1, peak: 0, // hills: height; peak: 0 round, 1 jagged with snow
    ground: [0.40, 0.35, 0.28],
  },
  fog: { color: '#b9c6cf', density: 0.00016 },
  env: [0.30, 0.40, 0.55], // sky light that the bake spreads into courts and rooms
  menu: [[[-300, 92, 560], [60, 70, -40]], [[-60, 100, 330], [330, 96, -160]], [[190, 150, 420], [-300, 60, -120]], [[330, 128, 60], [-260, 70, 60]], [[40, 110, -480], [-60, 70, 80]], [[-330, 84, -420], [120, 90, 120]]],
};
export function lookOf(map) { const l = map.look || {}; return { ...DAY, ...l, sky: { ...DAY.sky, ...l.sky }, fog: { ...DAY.fog, ...l.fog } }; }
