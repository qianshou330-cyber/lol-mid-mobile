/**
 * 联机第 ③ 步：联机流程控制（房间浮层 ↔ 选英雄 ↔ 加载 ↔ 锁步对局 ↔ 回房间）。
 * gameApp 只通过这里接线：openNet（大厅按钮 / ?room= 链接）、开局参数（startGame 读 pending）、对局里的 NetGame。
 */
import type { FrontFlow, DraftSnap } from '../app/front';
import { NetClient, newRoomCode, type ServerMsg } from './netClient';
import { RoomUi } from './roomUi';
import { NetGame, NET, type NetSetup, type NetHuman, type NetSumSetup } from './lockstep';
import type { RunePage } from '../game/sim/runeCatalog';
import { CLIENT_CAPS, parseCaps, summonersFor, runesFor } from './netCaps'; // gap B7 联机能力位

const ROOM_KEY = 'aram3d.net.room';
export interface NetFlowHost {
  flow(): FrontFlow | null;
  defaultName(): string;
  tip(s: string): void;
  /** 对局结束回到大厅时（gameApp backToLobby 之后）不用调用；重连中途进入对局时由 netLoading 触发 startGame */
}

export class NetFlow {
  readonly c = new NetClient();
  readonly ui: RoomUi;
  game: NetGame | null = null;
  /** startGame 取走的开局参数 */
  pending: { setup: NetSetup; seat: number; game: NetGame } | null = null;
  private sel: { names: string[]; humans: NetHuman[] } | null = null;
  private err = '';
  constructor(private h: NetFlowHost) {
    this.ui = new RoomUi({
      defaultName: () => h.defaultName(),
      create: async name => { const code = await newRoomCode(); this.joinRoom(code, name); },
      join: async (code, name) => this.joinRoom(code, name),
      start: () => this.hostStart(),
      leave: () => { this.c.leave(); this.reset(); this.forget(); this.ui.showEntry(); },
      close: () => { this.c.leave(); this.reset(); this.forget(); },
    });
    this.c.onMsg = m => this.onMsg(m);
    this.c.onState = s => {
      if (s === 'retry') this.ui.status(this.game ? '网络断开，正在重连…' : '连接断开，正在重连…');
      else if (s === 'open') { this.ui.status(this.game ? '' : ''); }
      else if (s === 'closed' && !this.game) this.ui.status('');
    };
    (window as any).__net = this.probe(); // 只读状态（测试脚本读；生产版也保留：不含任何密钥）
  }
  /** gap B7：房主记下的各客户端能力位（cid → 能力集合）。成员离开（peer leave）时删；重连 welcome 后客户端会再报一次 */
  private caps = new Map<string, Set<string>>();
  /** gap B7：上次把能力位报给了哪个房主（大厅里换房主后要给新房主再报一次） */
  private capsHost = '';
  private sendCaps() { const c = this.c; if (c.isHost || !c.host || c.host === this.capsHost) return; c.toHost({ k: 'caps', caps: CLIENT_CAPS }); this.capsHost = c.host; }
  get active() { return !!this.c.code; }
  /** 打开联机浮层（大厅按钮 / ?room= 链接） */
  open(code = '') {
    // 同一标签页刷新 / 重新打开分享链接：本标签页刚在这个房间里（sessionStorage 记着）→ 直接用原名字重进，找回原座位
    let last: { code: string; name: string } | null = null; try { last = JSON.parse(sessionStorage.getItem(ROOM_KEY) ?? 'null'); } catch { /* 忽略 */ }
    if (code && last && last.code === code && last.name) { this.joinRoom(code, last.name); return; }
    this.ui.showEntry(this.err, code); this.err = '';
  }
  private joinRoom(code: string, name: string) { this.reset(); this.wasOpen = false; this.c.join(code, name); this.ui.status(`正在进入房间 ${code}…`); try { sessionStorage.setItem(ROOM_KEY, JSON.stringify({ code, name })); } catch { /* 忽略 */ } }
  private reset() { this.game = null; this.pending = null; this.sel = null; this.h.flow()?.netReset(); }
  private forget() { try { sessionStorage.removeItem(ROOM_KEY); } catch { /* 忽略 */ } }
  private wasOpen = false;

  private onMsg(m: ServerMsg) {
    const c = this.c;
    if (m.t === 'error') { this.ui.status(''); this.forget(); const msg = m.code === 'room_full' ? '房间满了（最多 5 个真人）' : m.code === 'in_game' ? '这个房间已经开始了' : m.code === 'bad_name' ? '名字不能为空，也不能含特殊字符' : '进不了这个房间'; this.ui.showEntry(msg, c.code); return; }
    if (m.t === 'welcome') {
      this.ui.status('');
      this.capsHost = ''; this.sendCaps(); // gap B7：报客户端能力位（旧房主不认这条消息，原样忽略）
      const reconnect = this.wasOpen; this.wasOpen = true;
      if (this.game) { this.game.reconnected(); return; } // 同一页面断线重连
      if (m.stage === 'lobby') { this.showRoom(); return; }
      if (m.stage === 'game' || m.stage === 'end') { // 刷新页面回到对局：等房主（或房主刷新时等队友）发来开局参数 + 指令表
        this.ui.hide(); this.ui.status('正在重新连入对局…');
        const g = this.game = new NetGame(c, null, m.seat); this.wire(g);
        if (c.isHost) g.requestSync(); else g.needSync = true;
        return;
      }
      if (m.stage === 'select') { this.ui.hide(); this.ui.status('房间正在选英雄，等房主同步…'); if (reconnect) return; }
      return;
    }
    if (m.t === 'members') { this.sendCaps(); if (!this.game && !this.sel && this.ui.view === 'room') this.showRoom(); else if (!this.game && !this.sel && c.stage === 'lobby' && this.ui.view !== 'entry') this.showRoom(); return; }
    if (m.t === 'peer') {
      if (m.ev === 'leave') this.caps.delete(m.cid); // gap B7：成员离开 → 删它的能力位（重连后 welcome 会重报）
      if (this.game) { this.game.onServer(m); return; }
      if (c.isHost && this.sel && (m.ev === 'rejoin' || m.ev === 'join') && c.stage === 'select') { const f = this.h.flow(); c.to(m.cid, { k: 'sel-start', names: this.sel.names, humans: this.sel.humans, snap: f?.draft ? (f as any).draftSnap() : undefined }); }
      return;
    }
    if (m.t !== 'msg') return;
    const d = m.d; if (!d || typeof d !== 'object') return;
    if (this.game) { this.game.onServer(m); return; }
    if (c.isHost) {
      if (d.k === 'caps') { const s = parseCaps(d.caps); if (s) this.caps.set(m.from, s); return; } // gap B7：只取前 16 项、每项 32 字符
      if (d.k === 'act' && this.sel) { const seat = this.sel.humans.find(x => x.cid === m.from)?.seat ?? -1; if (seat > 0) this.h.flow()?.netAct(seat, d.a, d.arg); }
      return;
    }
    // 队友
    if (d.k === 'sel-start') { this.enterSelect(d.names, d.humans, d.snap); return; }
    if (d.k === 'sel' && this.sel) { this.h.flow()?.netSnap(d.snap as DraftSnap); return; }
    if (d.k === 'start') { this.beginGame(d.setup as NetSetup); return; }
  }
  private showRoom() { const c = this.c; this.ui.showRoom({ code: c.code, title: c.title, me: c.cid, host: c.host, members: c.members, stage: c.stage }); }

  /** 房主：开始 → 选英雄 */
  private hostStart() {
    const c = this.c; if (!c.isHost) return;
    const humans: NetHuman[] = c.members.filter(m => m.online).map(m => ({ seat: m.seat, cid: m.cid, name: m.name })).sort((a, b) => a.seat - b.seat);
    // 房主坐 0 号位以外时也没关系：座位就是蓝方位置
    const used = new Set(humans.map(h => h.name)); const bot = (i: number) => { let n = `电脑${i}`; while (used.has(n)) n += '′'; used.add(n); return n; };
    const names = Array.from({ length: 10 }, (_v, i) => humans.find(h => h.seat === i)?.name ?? bot(i < 5 ? i + 1 : i - 4));
    c.setStage('select'); c.toAll({ k: 'sel-start', names, humans });
    this.enterSelect(names, humans);
  }
  private enterSelect(names: string[], humans: NetHuman[], snap?: DraftSnap) {
    const c = this.c; this.sel = { names, humans }; this.ui.hide(); this.ui.status('');
    const f = this.h.flow(); if (!f) return;
    const me = humans.find(h => h.cid === c.cid)?.seat ?? 0;
    void f.netSelect({
      me, names, humans: humans.map(h => h.seat), snap,
      net: {
        host: c.isHost,
        act: (a, arg) => c.toHost({ k: 'act', a, arg }),
        snap: s => c.toAll({ k: 'sel', snap: s }),
        done: (blue, red, sum, runes) => this.hostDone(blue, red, sum, runes),
      },
    });
  }
  /** 房主：选完英雄 → 定开局参数、广播、自己也开局 */
  private hostDone(blue: string[], red: string[], sum?: { loadout: NetSumSetup['loadout']; ai: boolean }, runes?: Record<number, RunePage>) {
    const sel = this.sel!; const q = new URLSearchParams(location.search);
    const delay = Math.max(2, Math.min(4, Number(q.get('delay') ?? NET.delay) || NET.delay));
    const seed = 1 + (crypto.getRandomValues(new Uint32Array(1))[0] % 2147483645);
    const setup: NetSetup = { seed, blue, red, humans: sel.humans, delay };
    (setup as any).names = sel.names;
    // gap B7：全房真人都报过 sum1 才带召唤师技能装配；有旧客户端 = 不带，并提示
    const sv = summonersFor(sel.humans, this.caps, this.c.cid, sum);
    if (sv) setup.summoners = sv; else if (sum) this.h.tip('房间里有旧版客户端，本局不带召唤师技能');
    const rv = runesFor(sel.humans, this.caps, this.c.cid, runes); if (rv) setup.runes = rv; else if (runes && Object.keys(runes).length) this.h.tip('房间里有旧版客户端，本局自选符文不生效（全员用推荐页）'); // gameplay1 B2 WR4
    this.c.setStage('game'); this.c.toAll({ k: 'start', setup });
    this.beginGame(setup);
  }
  private wire(g: NetGame) {
    g.tip = s => this.h.tip(s);
    g.onSetup = s => this.beginGame(s, g);
  }
  /** 开局（所有端）：转到加载页，gameApp.startGame 通过 pending 拿到联机参数 */
  private beginGame(setup: NetSetup, existing?: NetGame) {
    const c = this.c; const seat = setup.humans.find(h => h.cid === c.cid)?.seat ?? -1;
    const g = existing ?? new NetGame(c, setup, seat); if (!existing) { this.game = g; this.wire(g); }
    this.pending = { setup, seat, game: g }; this.ui.hide(); this.ui.status('');
    const names: string[] = (setup as any).names ?? Array.from({ length: 10 }, (_v, i) => setup.humans.find(h => h.seat === i)?.name ?? `电脑${i < 5 ? i + 1 : i - 4}`);
    this.h.flow()?.netLoading({ blue: setup.blue, red: setup.red, names, humans: setup.humans.map(h => h.seat), me: Math.max(0, seat) });
  }
  /** startGame 取开局参数（只取一次） */
  take() { const p = this.pending; this.pending = null; return p; }
  /** 对局结束、回到大厅后：回房间界面（房主把房间改回 lobby） */
  afterGame() {
    this.game = null; this.sel = null; this.h.flow()?.netReset();
    if (!this.c.code) return;
    if (this.c.isHost) this.c.setStage('lobby');
    this.showRoom();
  }
  probe() {
    const self = this;
    return {
      get code() { return self.c.code; }, get seat() { return self.c.seat; }, get host() { return self.c.isHost; }, get stage() { return self.c.stage; }, get members() { return self.c.members; },
      stats: () => self.game?.stats() ?? null,
      hashes: () => self.game?.M?.hashes ?? [],
      desyncs: () => self.game?.desyncs ?? [],
      /** 测试：模拟断网 ms 毫秒 */
      drop: (ms: number) => self.c.dropFor(ms),
    };
  }
}
