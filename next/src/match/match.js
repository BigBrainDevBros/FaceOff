// One running match on this screen: hands the session's events and players to every module that shows something, and places the camera.
// Everything it needs comes in through `parts`, so it runs in Node with stand-ins. Owner: lead.
import { BTN } from '../shared.js';
import { aimPoint, createSpectate, eyeOf } from './spectate.js';

const BODY_EYE = 20; // height of the camera above your own body

/**
 * parts: { renderer, input, settings, viewmodel, hud, audio, buyMenu, menu, progress, view, fx, camera, character(team) }
 * `view`, `fx` and `camera` belong to this match and go with it; the rest outlives it.
 */
export function createMatch(session, parts) {
  const { renderer, input, settings, viewmodel, hud, audio, buyMenu, menu, progress, view, fx, camera } = parts;
  const chars = new Map(), spectate = createSpectate(); let inspecting = 0, clicking = 0, closed = false;
  // the order matters: the camera moves first, the pictures and sounds follow it
  const listeners = [camera, viewmodel, fx, audio, hud, view].filter((m) => m.onEvent);

  function sample(tick) {
    const c = input.sample(tick), look = c.buttons & BTN.INSPECT, click = c.buttons & BTN.FIRE;
    if (look && !inspecting) viewmodel.inspect(); inspecting = look;
    if (click && !clicking) { const me = session.predicted; if (me && !me.alive) spectate.next(me, session.remotes().values()); } clicking = click;
    return c;
  }

  function context(me, remotes, now, fps) {
    return {
      sim: session.sim, session, me, meId: session.meId, remotes, alpha: session.alpha, now: now / 1000, settings, ping: session.ping, fps, profile: session.sim.profile,
      spectating: 0, view: { pos: session.eye().slice(), yaw: input.yaw, pitch: input.pitch, roll: 0, fov: 90, thirdPerson: false },
    };
  }

  function tell(events, ctx) {
    for (const e of events) {
      if (e.t === 'phase' && e.phase === 'freeze') { input.yaw = ctx.view.yaw = ctx.me.yaw; input.pitch = ctx.view.pitch = 0; } // a new round: look the way the spawn points
      for (const m of listeners) m.onEvent(e, ctx);
      if (progress.onEvent) progress.onEvent(e, ctx);
      if (e.t === 'matchend') progress.onMatchEnd({ ...ctx, spectating: 0, invalid: session.fair?.level === 2 }, e); // whoever watches a mate at the end has still played; a match with broken rules does not count
    }
  }

  function placeCamera(dt, ctx) {
    const c = camera.update(dt, ctx), v = ctx.view, mate = spectate.update(dt, ctx.me, ctx.remotes.values()); ctx.cam = c; input.scale = c.sensScale || 1;
    if (mate) { ctx.spectating = mate.id; v.pos = eyeOf(mate); v.yaw = mate.yaw; v.pitch = mate.pitch; }
    else { v.fov = c.fov; v.pos[1] += c.dy || 0; v.yaw += c.yaw; v.pitch += c.pitch; v.roll = c.roll || 0; if (!ctx.me.alive) { v.pos[1] = ctx.me.pos[1] + BODY_EYE; v.thirdPerson = true; } }
    renderer.camera.position.set(...v.pos); renderer.camera.rotation.set(v.pitch, v.yaw, v.roll); renderer.setFov(v.fov); renderer.camera.updateMatrixWorld();
  }

  function drawPlayers(dt, events, ctx) {
    for (const [id, p] of ctx.remotes) {
      let ch = chars.get(id); if (ch && ch.team !== p.team) { ch.dispose(); ch = null; } // sides swap at half time
      if (!ch) { ch = parts.character(p.team); ch.team = p.team; chars.set(id, ch); }
      for (const e of events) ch.onEvent(e, ctx, id);
      ch.update(dt, p, ctx); if (p.hidden || id === ctx.spectating) ch.group.visible = false;
    }
    for (const [id, ch] of chars) if (!ctx.remotes.has(id)) { ch.dispose(); chars.delete(id); }
  }

  const M = {
    session, view, ctx: null,
    /** One picture. Plays the ticks that are due, then draws. */
    frame(dt, now, fps) {
      const events = session.advance(dt, sample), me = session.predicted; if (closed) return; // a listener may have left the match
      if (!me) { renderer.render(dt, null, false); return; }
      const ctx = M.ctx = context(me, session.remotes(), now, fps);
      tell(events, ctx); if (closed) return;
      placeCamera(dt, ctx); drawPlayers(dt, events, ctx);
      viewmodel.update(dt, ctx); ctx.muzzle = viewmodel.muzzleWorld ? viewmodel.muzzleWorld(renderer.camera) : null;
      for (const m of [fx, view, audio, hud, buyMenu, menu]) { m.update(dt, ctx); if (closed) return; }
      renderer.render(dt, ctx, me.alive && !(me.scope > 0));
    },
    /** Shows the mates what is under the crosshair. */
    mark() { const me = session.predicted; if (!me || !me.alive || !session.mark) return; const at = aimPoint(session.sim.world, session.eye(), input.yaw, input.pitch); if (at) session.mark(at); },
    close() { if (closed) return; closed = true; session.close(); view.dispose(); fx.dispose(); for (const c of chars.values()) c.dispose(); chars.clear(); },
  };
  return M;
}
