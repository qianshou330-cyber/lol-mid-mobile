// 联机第 ③ 步：同源 WebSocket 入口 /ws?room=12345&cid=…&name=… → 房间 Durable Object（绑定 ROOMS → Worker aram3d-rooms 的 RoomDO）
// 房间对象第一次被创建时按连接者所在地区给 locationHint（中国大陆 / 港澳台 → 亚太），之后再进同一房号的人会到同一处对象，hint 不再生效。
const hintOf = cf => {
  const c = String(cf?.country ?? '').toUpperCase(), k = String(cf?.continent ?? '').toUpperCase(), lon = Number(cf?.longitude);
  if (['CN', 'HK', 'MO', 'TW'].includes(c) || k === 'AS') return 'apac';
  if (k === 'OC') return 'oc'; if (k === 'AF') return 'afr'; if (k === 'SA') return 'sam';
  if (k === 'EU') return Number.isFinite(lon) && lon >= 16 ? 'eeur' : 'weur';
  if (k === 'NA') return Number.isFinite(lon) && lon <= -100 ? 'wnam' : 'enam';
  return undefined;
};
export async function onRequest(context) {
  const url = new URL(context.request.url);
  const room = url.searchParams.get('room') ?? '';
  if (!/^[0-9]{5}$/.test(room)) return new Response('invalid room', { status: 400 });
  if (!context.env.ROOMS) return new Response('rooms binding missing', { status: 500 });
  if (context.request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
  const hint = hintOf(context.request.cf);
  const id = context.env.ROOMS.idFromName(room);
  const stub = hint ? context.env.ROOMS.get(id, { locationHint: hint }) : context.env.ROOMS.get(id);
  return stub.fetch(context.request);
}
