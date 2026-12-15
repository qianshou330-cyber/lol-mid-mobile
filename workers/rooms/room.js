/**
 * 联机第 ③ 步：房间服务器（Cloudflare Durable Object）。
 *
 * 一个 Durable Object = 一个房间（名字 = 5 位房号）；另有一个名字固定为 "__index" 的实例做房间列表。
 * 服务器不跑模拟，只做：成员 / 座位 / 房主管理 + 消息转发。锁步的 tick 由房主客户端排定（见 src/net/lockstep.ts）。
 * 用 WebSocket 休眠 API（ctx.acceptWebSocket）：两条消息之间不计时长费；房间元数据存在 ctx.storage（SQLite 后端），休眠醒来后从存储恢复。
 *
 * 浏览器只连同源的 /ws（Pages Functions functions/ws.js 转发到这里），不直接访问 *.workers.dev（workers_dev = false）。
 *
 * 客户端 → 服务器（JSON）：
 *   { t: 'to-host', d }            转给房主（附 from = 发送者 cid）
 *   { t: 'to-all', d }             房主专用：转给所有人（不含自己）
 *   { t: 'to', cid, d }            房主专用：转给某一人
 *   { t: 'stage', stage }          房主专用：lobby / select / game / end（影响房间列表与能否新加入）
 *   { t: 'title', title }          房主专用：改房间名
 *   { t: 'ping', at }
 * 服务器 → 客户端：
 *   { t: 'welcome', code, cid, seat, host, stage, members }   加入成功
 *   { t: 'members', host, stage, members }                    成员变化（members: [{cid, name, seat, online}]）
 *   { t: 'msg', from, d }                                     转发来的消息
 *   { t: 'peer', ev: 'join'|'leave'|'rejoin', cid }           给房主的成员事件
 *   { t: 'error', code }                                      room_full / in_game / bad_name / closed
 *   { t: 'pong', at, now }
 */
const MAX_HUMANS = 5;
const NAME_RE = /^[^\u0000-\u001f<>]{1,16}$/u;
const KEEP_MS = 10 * 60 * 1000; // 所有人都断开后保留房间 10 分钟（等重连），然后清空

export class RoomDO {
  constructor(ctx, env) {
    this.ctx = ctx; this.env = env; this.meta = null;
  }
  async loadMeta() {
    if (!this.meta) this.meta = (await this.ctx.storage.get('meta')) ?? null;
    return this.meta;
  }
  async saveMeta() { await this.ctx.storage.put('meta', this.meta); }

  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/__index')) return this.indexFetch(request, url);
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected WebSocket', { status: 426 });
    const code = url.searchParams.get('room') ?? '';
    const cid = (url.searchParams.get('cid') ?? '').slice(0, 40);
    const name = (url.searchParams.get('name') ?? '').trim().slice(0, 16);
    const pair = new WebSocketPair(); const [client, server] = Object.values(pair);
    const reject = (c) => { server.accept(); server.send(JSON.stringify({ t: 'error', code: c })); server.close(4000, c); return new Response(null, { status: 101, webSocket: client }); };
    if (!/^[0-9]{5}$/.test(code)) return reject('bad_room');
    if (!/^[A-Za-z0-9_-]{8,40}$/.test(cid) || !NAME_RE.test(name)) return reject('bad_name');
    let m = await this.loadMeta();
    if (!m) { m = this.meta = { code, title: `${name} 的房间`, host: cid, stage: 'lobby', members: [], created: Date.now() }; }
    let mem = m.members.find(x => x.cid === cid);
    if (!mem) {
      if (m.stage !== 'lobby') return reject('in_game');
      const used = new Set(m.members.map(x => x.seat)); let seat = -1; for (let s = 0; s < MAX_HUMANS; s++) if (!used.has(s)) { seat = s; break; }
      if (seat < 0) return reject('room_full');
      mem = { cid, name, seat }; m.members.push(mem);
    } else mem.name = name;
    // 同一 cid 的旧连接（刷新页面 / 网络切换）直接关掉
    for (const ws of this.ctx.getWebSockets(cid)) { try { ws.close(4001, 'replaced'); } catch { /* 忽略 */ } }
    this.ctx.acceptWebSocket(server, [cid]);
    server.serializeAttachment({ cid });
    if (!m.members.some(x => x.cid === m.host && this.online(x.cid, server))) { if (m.stage === 'lobby') m.host = cid; } // 大厅里房主不在：新来的人当房主
    await this.saveMeta(); await this.ctx.storage.deleteAlarm();
    server.send(JSON.stringify({ t: 'welcome', code, cid, seat: mem.seat, host: m.host, stage: m.stage, title: m.title, members: this.memberList(server) }));
    const rejoin = m.stage !== 'lobby';
    this.sendHost({ t: 'peer', ev: rejoin ? 'rejoin' : 'join', cid }, cid);
    this.broadcast({ t: 'members', host: m.host, stage: m.stage, title: m.title, members: this.memberList(server) }, cid);
    await this.report();
    return new Response(null, { status: 101, webSocket: client });
  }

  online(cid, extra) { return this.ctx.getWebSockets(cid).some(w => w.readyState === 1 || w === extra); }
  memberList(extra) { return (this.meta?.members ?? []).map(x => ({ cid: x.cid, name: x.name, seat: x.seat, online: this.online(x.cid, extra) })); }
  cidOf(ws) { try { return ws.deserializeAttachment()?.cid ?? ''; } catch { return ''; } }
  send(ws, o) { try { ws.send(typeof o === 'string' ? o : JSON.stringify(o)); } catch { /* 忽略 */ } }
  broadcast(o, except) { const s = JSON.stringify(o); for (const ws of this.ctx.getWebSockets()) if (this.cidOf(ws) !== except) this.send(ws, s); }
  sendHost(o, except) { const h = this.meta?.host; if (!h || h === except) return; for (const ws of this.ctx.getWebSockets(h)) this.send(ws, o); }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== 'string') return;
    if (raw.length > 512 * 1024) return; // 追赶用的指令日志可能较大；再大的直接丢
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    const m = await this.loadMeta(); if (!m) return;
    const cid = this.cidOf(ws); const isHost = cid === m.host;
    switch (msg.t) {
      case 'ping': this.send(ws, { t: 'pong', at: msg.at, now: Date.now() }); return;
      case 'to-host': { const s = JSON.stringify({ t: 'msg', from: cid, d: msg.d }); for (const h of this.ctx.getWebSockets(m.host)) this.send(h, s); return; }
      case 'to-all': if (isHost) this.broadcast({ t: 'msg', from: cid, d: msg.d }, cid); return;
      case 'to': if (isHost && typeof msg.cid === 'string') { const s = JSON.stringify({ t: 'msg', from: cid, d: msg.d }); for (const w of this.ctx.getWebSockets(msg.cid)) this.send(w, s); } return;
      case 'stage': if (isHost && ['lobby', 'select', 'game', 'end'].includes(msg.stage)) { m.stage = msg.stage; await this.saveMeta(); this.broadcast({ t: 'members', host: m.host, stage: m.stage, title: m.title, members: this.memberList() }); await this.report(); } return;
      case 'title': if (isHost && typeof msg.title === 'string' && NAME_RE.test(msg.title.slice(0, 16))) { m.title = msg.title.slice(0, 16); await this.saveMeta(); this.broadcast({ t: 'members', host: m.host, stage: m.stage, title: m.title, members: this.memberList() }); await this.report(); } return;
      case 'leave': { // 主动离开（大厅里）：让出座位
        if (m.stage === 'lobby') m.members = m.members.filter(x => x.cid !== cid);
        try { ws.close(1000, 'leave'); } catch { /* 忽略 */ }
        await this.afterDrop(cid); return;
      }
    }
  }
  async webSocketClose(ws) { await this.afterDrop(this.cidOf(ws), ws); }
  async webSocketError(ws) { await this.afterDrop(this.cidOf(ws), ws); }
  async afterDrop(cid, closing) {
    const m = await this.loadMeta(); if (!m || !cid) return;
    const live = this.ctx.getWebSockets().filter(w => w !== closing && w.readyState === 1);
    if (m.stage === 'lobby' && !live.some(w => this.cidOf(w) === cid)) m.members = m.members.filter(x => x.cid !== cid); // 大厅里断开 = 离开
    if (m.host === cid && m.stage === 'lobby') { const next = m.members.find(x => live.some(w => this.cidOf(w) === x.cid)); if (next) m.host = next.cid; }
    await this.saveMeta();
    this.sendHost({ t: 'peer', ev: 'leave', cid }, cid);
    const ml = (m.members ?? []).map(x => ({ cid: x.cid, name: x.name, seat: x.seat, online: live.some(w => this.cidOf(w) === x.cid) }));
    const s = JSON.stringify({ t: 'members', host: m.host, stage: m.stage, title: m.title, members: ml }); for (const w of live) this.send(w, s);
    if (!live.length) await this.ctx.storage.setAlarm(Date.now() + (m.stage === 'lobby' ? 1000 : KEEP_MS));
    await this.report(live);
  }
  async alarm() {
    if (this.ctx.getWebSockets().some(w => w.readyState === 1)) return;
    const m = await this.loadMeta(); this.meta = null; await this.ctx.storage.deleteAll();
    if (m) await this.indexStub().fetch('https://index/__index/put', { method: 'POST', body: JSON.stringify({ code: m.code, gone: true }) }).catch(() => {});
  }
  indexStub() { return this.env.ROOMS.get(this.env.ROOMS.idFromName('__index')); }
  /** 把本房间的摘要报给房间列表 */
  async report(live) {
    const m = this.meta; if (!m) return;
    const ws = live ?? this.ctx.getWebSockets().filter(w => w.readyState === 1);
    const n = m.members.filter(x => ws.some(w => this.cidOf(w) === x.cid)).length;
    const hostName = m.members.find(x => x.cid === m.host)?.name ?? '';
    await this.indexStub().fetch('https://index/__index/put', { method: 'POST', body: JSON.stringify({ code: m.code, title: m.title, host: hostName, n, max: MAX_HUMANS, stage: m.stage, gone: n === 0 }) }).catch(() => {});
  }

  // ---------------- 房间列表（名字 "__index" 的实例） ----------------
  async indexFetch(request, url) {
    const rooms = (await this.ctx.storage.get('rooms')) ?? {};
    const now = Date.now();
    if (url.pathname.endsWith('/put') && request.method === 'POST') {
      const r = await request.json(); if (!/^[0-9]{5}$/.test(r.code ?? '')) return new Response('bad', { status: 400 });
      if (r.gone) delete rooms[r.code]; else rooms[r.code] = { code: r.code, title: String(r.title ?? '').slice(0, 16), host: String(r.host ?? '').slice(0, 16), n: r.n | 0, max: r.max | 0, stage: r.stage, at: now };
      await this.ctx.storage.put('rooms', rooms); return new Response('ok');
    }
    if (url.pathname.endsWith('/has')) { const c = url.searchParams.get('code') ?? ''; return Response.json({ has: !!rooms[c] && now - rooms[c].at < 3600e3 }); }
    // list：只列 1 小时内有更新的房间；超过的顺手清掉
    let dirty = false; for (const [k, v] of Object.entries(rooms)) if (now - v.at > 3600e3) { delete rooms[k]; dirty = true; }
    if (dirty) await this.ctx.storage.put('rooms', rooms);
    const list = Object.values(rooms).sort((a, b) => (a.stage === 'lobby' ? 0 : 1) - (b.stage === 'lobby' ? 0 : 1) || b.at - a.at).slice(0, 50);
    return Response.json({ rooms: list, now });
  }
}

export default {
  // 这个 Worker 不对外（workers_dev = false、没有路由）；只给 Pages Functions 通过 Durable Object 绑定调用
  async fetch() { return new Response('not found', { status: 404 }); },
};
