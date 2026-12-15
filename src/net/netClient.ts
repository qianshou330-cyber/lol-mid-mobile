/**
 * 联机第 ③ 步：房间连接（同源 WebSocket /ws，见 functions/ws.js → workers/rooms/room.js）。
 * 只管连接、自动重连、收发 JSON；房间 / 锁步逻辑在 roomUi.ts、lockstep.ts。
 * 不需要登录：cid = 本机随机生成并存在 sessionStorage 的客户端编号（每个标签页一个）（刷新页面 / 断线重连时靠它找回原座位）。
 */
export interface Member { cid: string; name: string; seat: number; online: boolean }
export interface RoomInfo { code: string; title: string; host: string; n: number; max: number; stage: string; at: number }
export type ServerMsg =
  | { t: 'welcome'; code: string; cid: string; seat: number; host: string; stage: string; title: string; members: Member[] }
  | { t: 'members'; host: string; stage: string; title: string; members: Member[] }
  | { t: 'msg'; from: string; d: any }
  | { t: 'peer'; ev: 'join' | 'leave' | 'rejoin'; cid: string }
  | { t: 'error'; code: string }
  | { t: 'pong'; at: number; now: number };

export function clientId(): string {
  const k = 'aram3d.net.cid';
  // 测试：?cid= 指定（同一浏览器开多个页面时区分）；sessionStorage 让同一标签页刷新后保留、不同标签页不同
  const q = new URLSearchParams(location.search).get('cid'); if (q && /^[A-Za-z0-9_-]{8,40}$/.test(q)) return q;
  try { let v = sessionStorage.getItem(k); if (!v) { v = 'c' + Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join(''); sessionStorage.setItem(k, v); } return v; } catch { return 'c' + Math.random().toString(16).slice(2, 14).padEnd(12, '0'); }
}

export async function listRooms(): Promise<RoomInfo[]> { const r = await fetch('/api/rooms', { cache: 'no-store' }); if (!r.ok) throw new Error('rooms ' + r.status); return ((await r.json()).rooms ?? []) as RoomInfo[]; }
export async function newRoomCode(): Promise<string> { const r = await fetch('/api/rooms', { method: 'POST' }); if (!r.ok) throw new Error('new room ' + r.status); return (await r.json()).code as string; }

export class NetClient {
  ws: WebSocket | null = null;
  readonly cid = clientId();
  code = ''; name = ''; seat = -1; host = ''; stage = 'lobby'; title = ''; members: Member[] = [];
  connected = false; closed = false; private retry = 0; private timer = 0; private pingT = 0;
  rtt = 0; sentBytes = 0; recvBytes = 0; sentMsgs = 0; recvMsgs = 0;
  /** 收到服务器消息（welcome / members / msg / peer / error） */
  onMsg: (m: ServerMsg) => void = () => {};
  onState: (s: 'connecting' | 'open' | 'closed' | 'retry') => void = () => {};
  get isHost() { return this.host === this.cid; }
  join(code: string, name: string) { this.code = code; this.name = name; this.closed = false; this.open(); }
  private open() {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const u = `${proto}//${location.host}/ws?room=${encodeURIComponent(this.code)}&cid=${encodeURIComponent(this.cid)}&name=${encodeURIComponent(this.name)}`;
    this.onState('connecting');
    const ws = this.ws = new WebSocket(u);
    ws.onopen = () => { this.connected = true; this.retry = 0; this.onState('open'); clearInterval(this.pingT); this.pingT = window.setInterval(() => this.raw({ t: 'ping', at: performance.now() }), 5000); };
    ws.onmessage = e => {
      const s = String(e.data); this.recvBytes += s.length; this.recvMsgs++;
      let m: ServerMsg; try { m = JSON.parse(s); } catch { return; }
      if (m.t === 'welcome') { this.seat = m.seat; this.host = m.host; this.stage = m.stage; this.title = m.title; this.members = m.members; }
      else if (m.t === 'members') { this.host = m.host; this.stage = m.stage; this.title = m.title; this.members = m.members; }
      else if (m.t === 'pong') { this.rtt = performance.now() - m.at; return; }
      else if (m.t === 'error') { this.closed = ['room_full', 'in_game', 'bad_name', 'bad_room'].includes(m.code) || this.closed; }
      this.onMsg(m);
    };
    ws.onclose = e => {
      this.connected = false; clearInterval(this.pingT); if (this.ws !== ws) return;
      if (this.closed || e.code === 4001 || e.code === 4000) { this.onState('closed'); return; }
      this.onState('retry'); const d = Math.min(8000, 500 * 2 ** this.retry++); this.timer = window.setTimeout(() => this.open(), d);
    };
  }
  private raw(o: object) { if (!this.ws || this.ws.readyState !== 1) return false; const s = JSON.stringify(o); this.ws.send(s); this.sentBytes += s.length; this.sentMsgs++; return true; }
  toHost(d: object) { return this.raw({ t: 'to-host', d }); }
  toAll(d: object) { return this.raw({ t: 'to-all', d }); }
  to(cid: string, d: object) { return this.raw({ t: 'to', cid, d }); }
  setStage(stage: 'lobby' | 'select' | 'game' | 'end') { this.stage = stage; return this.raw({ t: 'stage', stage }); }
  leave() { this.closed = true; this.raw({ t: 'leave' }); clearTimeout(this.timer); clearInterval(this.pingT); try { this.ws?.close(1000); } catch { /* 忽略 */ } this.ws = null; }
  /** 测试用：模拟断网（不通知服务器，让它走断线流程），ms 后自动重连 */
  dropFor(ms: number) { const ws = this.ws; this.ws = null; clearInterval(this.pingT); try { ws?.close(4100, 'test-drop'); } catch { /* 忽略 */ } this.connected = false; this.onState('retry'); this.timer = window.setTimeout(() => this.open(), ms); }
}
