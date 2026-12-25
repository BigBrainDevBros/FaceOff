// Everything that can go wrong with a room, as a code and as text for the player.
import { t } from '../i18n.js';
const TEXT = {
  'bad-code': ['房间号是 5 位字母和数字', 'A room code has 5 letters and digits'],
  broker: ['连不上联机服务器，请检查网络，或过一会儿再试', 'The matchmaking server cannot be reached. Check your network or try again in a moment'],
  'no-room': ['没有找到这个房间，请检查房间号，并让朋友保持房间打开', 'No room with that code. Check it and ask your friend to keep the room open'],
  full: ['这个房间已经满了', 'That room is full'],
  blocked: ['找到了房间，但双方的网络无法直接连通。换一个网络（例如手机热点）再试', 'The room was found, but your networks do not allow a direct connection. Try another network, such as a phone hotspot'],
  'blocked-here': ['找到了房间，但你这边的网络不让游戏直接连接。换一个网络（例如手机热点）再试', 'The room was found, but your network does not allow direct connections. Try another one, such as a phone hotspot'],
  timeout: ['连接超时，请再试一次', 'The connection timed out, please try again'],
  version: ['双方的游戏版本不一样，请都刷新页面', 'You are on different versions of the game. Both of you should reload the page'],
  map: ['缺少房主使用的地图，请刷新页面', 'The map of this room is missing here, please reload the page'],
  'host-left': ['房主关闭了房间', 'The host closed the room'],
  'host-gone': ['房主已经不在了，对局结束', 'The host is gone, so the match is over'],
  lost: ['和房主的连接断开了，15 秒内没有恢复', 'The connection dropped and did not come back within 15 seconds'],
  kicked: ['房主断开了连接：收到的数据不正常', 'Disconnected by the host: invalid data'],
  unsupported: ['这个浏览器不支持联机（WebRTC），请换用新版 Chrome、Edge、Firefox 或 Safari', 'This browser does not support online play (WebRTC). Use a recent Chrome, Edge, Firefox or Safari'],
};
export class NetError extends Error {
  constructor(code) { const c = TEXT[code] ? code : 'timeout'; super(t(...TEXT[c])); this.name = 'NetError'; this.code = c; this.msg = { zh: TEXT[c][0], en: TEXT[c][1] }; }
}
