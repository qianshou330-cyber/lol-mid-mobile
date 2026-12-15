// 联机第 ③ 步：房间列表 GET /api/rooms；新建房号 POST /api/rooms → { code }（房间在房主连上 /ws 时才真正出现在列表里）
const index = env => env.ROOMS.get(env.ROOMS.idFromName('__index'));
export async function onRequestGet(context) {
  if (!context.env.ROOMS) return Response.json({ rooms: [], error: 'rooms binding missing' }, { status: 500 });
  const r = await index(context.env).fetch('https://index/__index/list');
  return new Response(r.body, { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
export async function onRequestPost(context) {
  if (!context.env.ROOMS) return Response.json({ error: 'rooms binding missing' }, { status: 500 });
  for (let i = 0; i < 8; i++) {
    const code = String(10000 + Math.floor(Math.random() * 90000));
    const r = await index(context.env).fetch(`https://index/__index/has?code=${code}`); const j = await r.json();
    if (!j.has) return Response.json({ code }, { headers: { 'cache-control': 'no-store' } });
  }
  return Response.json({ error: 'busy' }, { status: 503 });
}
