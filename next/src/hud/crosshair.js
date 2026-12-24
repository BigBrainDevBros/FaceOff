// Crosshair drawing, shared by the HUD and the settings preview. Owner: ui+audio.
import { crosshairRects, CROSSHAIR } from './model.js';
// drawCrosshair(canvas, cfg, { height, gap, clear }): the canvas centre is the aim point and one canvas pixel is one device pixel.
// height = screen height in device pixels (default 1080), gap = pixels opened by spread (style 'dynamic').
export function drawCrosshair(canvas, cfg, state = {}) {
  const g = canvas.getContext('2d'), W = canvas.width, H = canvas.height, c = { ...CROSSHAIR, ...cfg }, cx = W >> 1, cy = H >> 1;
  if (state.clear !== false) g.clearRect(0, 0, W, H);
  const h = state.height || 1080, R = crosshairRects(c, h, state.gap || 0), o = c.outline ? Math.max(1, Math.round((c.outlineThick || 1) * h / 1080)) : 0;
  g.globalAlpha = Math.max(0.05, Math.min(1, c.alpha ?? 1));
  if (o) { g.fillStyle = '#000'; for (const [x, y, w, k] of R) g.fillRect(cx + x - o, cy + y - o, w + 2 * o, k + 2 * o); for (const [x, y, w, k] of R) g.clearRect(cx + x, cy + y, w, k); }
  g.fillStyle = c.color || CROSSHAIR.color; for (const [x, y, w, k] of R) g.fillRect(cx + x, cy + y, w, k);
  g.globalAlpha = 1;
}
