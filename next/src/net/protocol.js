// Packets. FAST channel: commands (guest -> host) and snapshots (host -> guest), binary. SURE channel: small packed objects { k: kind, ... }.
import { TICK, clamp } from '../shared.js';
import { WEAPONS } from '../sim/weapons.js';
import { Writer, dictionary, hash } from './codec.js';

export const VERSION = 2;
/** Same build and same map on both sides, otherwise prediction cannot work. */
export const buildTag = (map) => hash([VERSION, dictionary, JSON.stringify(WEAPONS), JSON.stringify(map.brushes), JSON.stringify(map.spawns)].join('|'));
export const PKT = { CMD: 1, SNAP: 2 };
export const LIMIT = {
  late: 16, ahead: 128, tail: 8, // ticks: a command is waited for, may come early, still counts after its player died
  perTick: 4, resend: 5, // commands: run per tick when catching up; repeated in every packet at the least
  silent: 2000, grace: 15000, away: 12000, drive: 1200, // ms: silence before a duel stops, time to come back, the same after the page was closed or reloaded, silence before a bot takes over in 2v2
  pauses: 3, pauseTime: 45000, // a duel waits for one guest this often and this long in all, then it goes on without waiting
};
const f32 = Math.fround, PITCH = 89 * Math.PI / 180, wrap = (a) => (Math.abs(a) > 64 ? Math.atan2(Math.sin(a), Math.cos(a)) : a), num = (v, d) => (Number.isFinite(v) ? v : d);

/** The command exactly as it arrives on the other side. The guest predicts with this form, so nothing is lost by sending it. */
export function tidyCmd(c, tick) {
  const frac = num(c.fireFrac, -1), o = { seq: tick, tick, buttons: (c.buttons | 0) & 0xffff, yaw: f32(wrap(num(c.yaw, 0))), pitch: f32(clamp(num(c.pitch, 0), -PITCH, PITCH)), slot: clamp(num(c.slot, 0) | 0, 0, 4), fireFrac: frac >= 0 ? Math.round(Math.min(1, frac) * 250) / 250 : -1, viewTick: Math.round(num(c.viewTick, tick) * 64) / 64 };
  if (o.fireFrac >= 0 && Number.isFinite(c.fireYaw) && Number.isFinite(c.firePitch)) { o.fireYaw = f32(wrap(c.fireYaw)); o.firePitch = f32(clamp(c.firePitch, -PITCH, PITCH)); }
  return o;
}
/** head: { snap, ev, time }: last snapshot and event received, sender's clock in ms. cmds: consecutive ticks, oldest first. */
export function writeCmds(head, cmds) {
  const w = new Writer(256); w.u8(PKT.CMD); w.uint(head.snap); w.uint(head.ev); w.u32(head.time); w.uint(cmds.length ? cmds[0].tick : 0); w.u8(cmds.length); let p = { buttons: 0, yaw: 0, pitch: 0, view: 0 };
  for (const c of cmds) {
    const view = Math.round((c.tick - c.viewTick) * 64), aim = c.fireYaw !== undefined, f = (c.buttons !== p.buttons ? 1 : 0) | (c.yaw !== p.yaw ? 2 : 0) | (c.pitch !== p.pitch ? 4 : 0) | (c.slot ? 8 : 0) | (c.fireFrac >= 0 ? 16 : 0) | (view !== p.view ? 32 : 0) | (aim ? 64 : 0);
    w.u8(f); if (f & 1) w.uint(c.buttons); if (f & 2) w.f32(c.yaw); if (f & 4) w.f32(c.pitch); if (f & 8) w.u8(c.slot); if (f & 16) w.u8(Math.round(c.fireFrac * 250)); if (f & 32) w.int(view - p.view); if (aim) { w.f32(c.fireYaw); w.f32(c.firePitch); } p = { buttons: c.buttons, yaw: c.yaw, pitch: c.pitch, view };
  }
  return w.done();
}
export function readCmds(r) {
  const head = { snap: r.uint(), ev: r.uint(), time: r.u32() }, cmds = []; let tick = r.uint(), p = { buttons: 0, yaw: 0, pitch: 0, view: 0 }; const n = r.u8(); if (n > 32) throw new Error('too many commands');
  for (let i = 0; i < n; i++, tick++) {
    const f = r.u8(), c = { buttons: f & 1 ? r.uint() : p.buttons, yaw: f & 2 ? r.f32() : p.yaw, pitch: f & 4 ? r.f32() : p.pitch, slot: f & 8 ? r.u8() : 0, fireFrac: f & 16 ? r.u8() / 250 : -1 }, view = f & 32 ? p.view + r.int() : p.view;
    if (f & 64) { c.fireYaw = r.f32(); c.firePitch = r.f32(); } if (!Number.isFinite(c.yaw) || !Number.isFinite(c.pitch) || c.fireFrac > 1) throw new Error('bad command');
    p = { buttons: c.buttons, yaw: c.yaw, pitch: c.pitch, view }; c.viewTick = tick - view / 64; cmds.push(tidyCmd(c, tick));
  }
  return { head, cmds };
}
export const cleanName = (s) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069<>]/g, '').trim().slice(0, 20) || 'player';
export const cleanText = (s) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 120);
export const MS = TICK * 1000;
