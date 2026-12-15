/**
 * 音频（polish）：WebAudio 播放客户端原版音频（Wwise 银行解出来的 ogg + 客户端前端 ogg），只读本机 /riot/audio/（assets_riot，不进 git）。
 * - 四路音量：总音量 / 音效 / 音乐 / 语音，存 localStorage `aram3d.volume`
 * - 事件：/riot/audio/<组>/index.json 里的原版 Wwise 事件树（随机 r / 顺序 q / 叠加 l / 连播 c / 单个 w，v=dB，d=延迟秒，loop）
 * - 3D：简单的距离衰减 + 左右声像（听者 = 镜头焦点）
 * - 录屏：截图模式逐帧步进，浏览器里不真正出声；每次播放/停止都按虚拟时间记进 log，录完由 tools/audio/mix.py 离线混音再合进视频
 */
export type Bus = 'sfx' | 'music' | 'voice' | 'ui';
export interface Vol { master: number; sfx: number; music: number; voice: number }
const VOL_KEY = 'aram3d.volume';
const DEF_VOL: Vol = { master: 0.8, sfx: 0.8, music: 0.55, voice: 0.9 };
type Node = { w?: number; r?: Node[]; q?: Node[]; l?: Node[]; c?: Node[]; v?: number; d?: number; loop?: number; music?: number[] };
interface GroupIndex { events: Record<string, Node | Node[]>; have: number[] }
export interface PlayOpts { bus?: Bus; db?: number; pos?: [number, number]; loop?: boolean; delay?: number; rate?: number; fadeIn?: number; tag?: string; maxDist?: number; /** 从音频的第 offset 秒开始播（事件级：先抵掉各层的 delay） */ offset?: number }
export interface LogEntry { k: 'play' | 'stop'; t: number; id: number; url?: string; gain?: number; pan?: number; loop?: boolean; rate?: number; fade?: number; bus?: Bus; tag?: string; off?: number }

/** 原版银行里的音量是给 Wwise 总线混音用的（普遍 -10~-20 dB），这里整体抬一点（团战时几十个声叠加，抬太多会削波） */
export const BANK_BOOST_DB = 6;
const dbToGain = (db: number) => Math.pow(10, db / 20);

export class AudioSys {
  ctx: AudioContext | null = null; master!: GainNode; buses = {} as Record<Bus, GainNode>;
  vol: Vol; logOnly: boolean; log: LogEntry[] = []; t = 0;
  listener: [number, number] = [0, 0];
  private buf = new Map<string, Promise<AudioBuffer | null>>();
  private groups = new Map<string, Promise<GroupIndex | null>>();
  private live = new Map<number, { src: AudioBufferSourceNode | null; gain: GainNode | null; bus: Bus; pan?: StereoPannerNode; pos?: [number, number]; db?: number; maxDist?: number }>();
  private nextId = 1; private seq = new Map<object, number>(); private lastPick = new Map<object, number>();
  private recent = new Map<string, number[]>();
  missing = new Set<string>();
  constructor(opts: { logOnly?: boolean } = {}) {
    this.logOnly = !!opts.logOnly;
    let v: Partial<Vol> = {}; try { v = JSON.parse(localStorage.getItem(VOL_KEY) ?? '{}'); } catch { /* ignore */ }
    this.vol = { ...DEF_VOL, ...v };
  }
  /** 浏览器要求用户手势后才能出声：第一次点击时调用 */
  unlock() {
    if (this.logOnly) return;
    if (!this.ctx) {
      const ctx = this.ctx = new AudioContext(); this.master = ctx.createGain();
      // 总线末端一个压限器（团战叠声防削波；录屏离线混音用同样的软限幅）
      const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -6; comp.knee.value = 6; comp.ratio.value = 8; comp.attack.value = 0.003; comp.release.value = 0.2;
      this.master.connect(comp); comp.connect(ctx.destination);
      for (const b of ['sfx', 'music', 'voice', 'ui'] as Bus[]) { const g = ctx.createGain(); g.connect(this.master); this.buses[b] = g; }
      this.applyVol();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }
  setVol(k: keyof Vol, v: number) { this.vol[k] = Math.max(0, Math.min(1, v)); localStorage.setItem(VOL_KEY, JSON.stringify(this.vol)); this.applyVol(); }
  private busVol(b: Bus) { return b === 'music' ? this.vol.music : b === 'voice' ? this.vol.voice : this.vol.sfx; }
  private applyVol() {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.vol.master, t, 0.03);
    for (const b of Object.keys(this.buses) as Bus[]) this.buses[b].gain.setTargetAtTime(this.busVol(b), t, 0.03);
  }
  /** 每帧调用：推进虚拟时间（录屏日志用） */
  tick(dt: number) { this.t += dt; }

  private load(url: string): Promise<AudioBuffer | null> {
    let p = this.buf.get(url);
    if (!p) {
      p = (async () => {
        if (this.logOnly || !this.ctx) return null;
        try { const r = await fetch(url); if (!r.ok) throw new Error(String(r.status)); return await this.ctx.decodeAudioData(await r.arrayBuffer()); }
        catch { this.missing.add(url); return null; }
      })();
      if (!this.logOnly && this.ctx) this.buf.set(url, p);
    }
    return p;
  }
  preload(urls: string[]) { if (this.logOnly || !this.ctx) return; urls.forEach(u => void this.load(u)); }

  /** 3D：距离衰减（600 内满音量，maxDist 处静音）+ 声像 */
  private spatial(pos: [number, number] | undefined, maxDist = 2600): [number, number] {
    if (!pos) return [1, 0];
    const dx = pos[0] - this.listener[0], dz = pos[1] - this.listener[1]; const d = Math.hypot(dx, dz);
    const g = d < 600 ? 1 : Math.max(0, 1 - (d - 600) / (maxDist - 600));
    return [g * g, Math.max(-0.8, Math.min(0.8, -dx / 1800))]; // 游戏 x 轴在屏幕上是反的（world3.scale.x = -1）
  }
  /** 播放一个 ogg；返回句柄（停循环用）。听不见（太远）就不播 */
  play(url: string, o: PlayOpts = {}): number {
    const bus = o.bus ?? 'sfx'; const [sg, pan] = this.spatial(o.pos, o.maxDist);
    const gain = dbToGain(o.db ?? 0) * sg; if (gain < 0.01 && !o.loop) return 0;
    const id = this.nextId++; const delay = o.delay ?? 0;
    this.log.push({ k: 'play', t: this.t + delay, id, url, gain: +(gain * (bus === 'ui' ? 1 : 1)).toFixed(4), pan: +pan.toFixed(3), loop: !!o.loop, rate: o.rate, fade: o.fadeIn, bus, tag: o.tag, ...(o.offset ? { off: +o.offset.toFixed(4) } : {}) });
    if (this.logOnly) { this.live.set(id, { src: null, gain: null, bus, pos: o.pos, db: o.db ?? 0, maxDist: o.maxDist }); return id; }
    if (!this.ctx) return 0;
    const ctx = this.ctx; const g = ctx.createGain(); const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(this.buses[bus]);
    const h = { src: null as AudioBufferSourceNode | null, gain: g, bus, pan: p, pos: o.pos, db: o.db ?? 0, maxDist: o.maxDist }; this.live.set(id, h);
    const t0 = ctx.currentTime;
    void this.load(url).then(b => {
      if (!b || !this.live.has(id)) return;
      const s = ctx.createBufferSource(); s.buffer = b; s.loop = !!o.loop; if (o.rate) s.playbackRate.value = o.rate; s.connect(g); h.src = s;
      const at = Math.max(ctx.currentTime, t0 + delay);
      if (o.fadeIn) { g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(gain, at + o.fadeIn); } else g.gain.value = gain;
      s.start(at, o.offset && !o.loop ? Math.min(o.offset, b.duration) : 0); s.onended = () => { if (!s.loop) this.live.delete(id); };
    });
    return id;
  }
  /** A12：循环声还在播吗（句柄 0 / 已 stop = 否） */
  isLive(id: number) { return this.live.has(id); }
  /** A12：循环声跟着听者（镜头）调音量 / 声像：按播放时的位置、dB、maxDist 和当前 listener 重算（play 只在开始那一刻算一次距离）。只改 WebAudio 增益，不写日志（录屏离线混音按开头那一刻的距离） */
  follow(id: number) {
    const h = this.live.get(id); if (!h || !h.pos || !h.gain || !h.pan || !this.ctx) return;
    const [sg, pan] = this.spatial(h.pos, h.maxDist); const t = this.ctx.currentTime;
    h.gain.gain.setTargetAtTime(dbToGain(h.db ?? 0) * sg, t, 0.12); h.pan.pan.setTargetAtTime(pan, t, 0.12);
  }
  stop(id: number, fade = 0.3) {
    const h = this.live.get(id); if (!h) return; this.live.delete(id);
    this.log.push({ k: 'stop', t: this.t, id, fade });
    if (!h.gain || !this.ctx) return; const t = this.ctx.currentTime;
    h.gain.gain.cancelScheduledValues(t); h.gain.gain.setValueAtTime(h.gain.gain.value, t); h.gain.gain.linearRampToValueAtTime(0, t + fade);
    try { h.src?.stop(t + fade + 0.02); } catch { /* not started */ }
  }
  stopTag(tag: string, fade = 0.5) { for (const e of this.log) if (e.k === 'play' && e.tag === tag && this.live.has(e.id)) this.stop(e.id, fade); }

  // ---------- 原版 Wwise 事件 ----------
  /** gameplay1 A5b：个别组不在 /riot/audio（例：mus_map11 解码在 assets_ref → /ref/gameplay1/audio/…）。没登记的组 URL 不变 */
  private bases = new Map<string, string>();
  setBase(g: string, url: string) { this.bases.set(g, url); }
  gurl(g: string) { return this.bases.get(g) ?? `/riot/audio/${g}`; }
  group(g: string): Promise<GroupIndex | null> {
    let p = this.groups.get(g);
    if (!p) { p = fetch(`${this.gurl(g)}/index.json`).then(r => (r.ok ? r.json() : null)).catch(() => null); this.groups.set(g, p); }
    return p;
  }
  /** 只要事件在银行里有能播的 wem 就返回 true（异步：组还没加载完时返回 false） */
  private pick(n: Node, out: { w: number; db: number; d: number; loop: boolean }[], db: number, d: number, loop: boolean) {
    const v = db + (n.v ?? 0), dd = d + (n.d ?? 0), lp = loop || !!n.loop;
    if (n.w !== undefined) { out.push({ w: n.w, db: v, d: dd, loop: lp }); return; }
    if (n.l) { n.l.forEach(c => this.pick(c, out, v, dd, lp)); return; }
    if (n.c) { this.pick(n.c[0], out, v, dd, lp); return; } // 连播容器：只取第一段（够用）
    const arr = n.r ?? n.q; if (!arr?.length) return;
    let i: number;
    if (n.q) { i = (this.seq.get(n) ?? -1) + 1; if (i >= arr.length) i = 0; this.seq.set(n, i); }
    else { i = Math.floor(Math.random() * arr.length); if (arr.length > 1 && i === this.lastPick.get(n)) i = (i + 1) % arr.length; this.lastPick.set(n, i); }
    this.pick(arr[i], out, v, dd, lp);
  }
  /** 播原版事件。返回句柄列表（循环声要停） */
  async event(g: string, name: string, o: PlayOpts = {}): Promise<number[]> {
    const gi = await this.group(g); const ev = gi?.events[name];
    if (!ev) { this.missing.add(`${g}:${name}`); return []; }
    return this.playNodes(g, ev, o);
  }
  /** 同步版本：组已加载时立即播（录屏日志时间准确）；没加载就先加载、本次跳过 */
  eventNow(g: string, name: string, o: PlayOpts = {}): number[] {
    const p = this.groups.get(g); if (!p) { void this.group(g); return []; }
    const gi = (p as any).__v as GroupIndex | null | undefined;
    if (gi === undefined) { void p.then(v => ((p as any).__v = v)); return []; }
    const ev = gi?.events[name]; if (!ev) { this.missing.add(`${g}:${name}`); return []; }
    return this.playNodes(g, ev, o);
  }
  has(g: string, name: string) { const p = this.groups.get(g) as any; return !!p?.__v?.events[name]; }
  async loadGroup(g: string) { const p = this.group(g); const v = await p; (p as any).__v = v; return v; }
  /** 同一个事件短时间内最多叠 n 个（小兵、塔这类批量声） */
  limit(key: string, n: number, win = 0.12) {
    const a = (this.recent.get(key) ?? []).filter(t => this.t - t < win); if (a.length >= n) { this.recent.set(key, a); return false; }
    a.push(this.t); this.recent.set(key, a); return true;
  }
  private playNodes(g: string, ev: Node | Node[], o: PlayOpts) {
    const out: { w: number; db: number; d: number; loop: boolean }[] = [];
    for (const n of Array.isArray(ev) ? ev : [ev]) this.pick(n, out, BANK_BOOST_DB + (o.db ?? 0), o.delay ?? 0, !!o.loop);
    const off = o.offset ?? 0;
    return out.map(s => this.play(`${this.gurl(g)}/${s.w}.ogg`, { ...o, db: s.db, delay: Math.max(0, s.d - off), offset: Math.max(0, off - s.d), loop: s.loop }));
  }
  wemUrls(g: string, names: string[]): string[] {
    const gi = (this.groups.get(g) as any)?.__v as GroupIndex | undefined; if (!gi) return [];
    const s = new Set<number>(); const walk = (n: any) => { if (!n) return; if (Array.isArray(n)) return n.forEach(walk); if (n.w !== undefined) s.add(n.w); ['r', 'q', 'l', 'c'].forEach(k => n[k] && walk(n[k])); };
    names.forEach(nm => walk(gi.events[nm])); return [...s].map(w => `${this.gurl(g)}/${w}.ogg`);
  }
}

const params = new URLSearchParams(location.search);
/** 全局单例；截图模式（?capture）只记日志不出声 */
export const audio = new AudioSys({ logOnly: params.has('capture') });
if (__DEBUG_HOOKS__) (window as any).__audio = audio;
