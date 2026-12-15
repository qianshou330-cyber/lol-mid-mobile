// gap vfx_aim（牵手 12-11 18:38 追加）：Effekseer for WebGL 运行时接入（只峡谷）。
// 运行时 / 特效包都是外部 MIT 文件，不进 git、不进打包：运行时从 /vfx/efk/ 动态加载（.gap_assets/public/vfx/efk，来源见 gaps/vfx_aim/ASSETS_MANIFEST.md）。
// 文件缺失 / wasm 初始化失败 = 静默不出 Effekseer 特效，对局照常。大乱斗 gameApp 不 new 本类，不插 script、不建 context。
// 挂法：three 主渲染 + 泛光 / 描边之后、UI 之前，用同一个相机矩阵 context.draw()，然后 renderer.resetState()（官方 three 示例的做法）。
// 手机端：同屏上限 6 个、实例上限 1500（桌面 14 / 4000；Light 光环一个就占约 430 个实例）；超上限先停最旧的；同一目标 0.18 秒内只出一次受击。
import * as THREE from 'three';
import type { GameEvent, Unit } from '../../game/sim/world';

interface EfkHandle { exists: boolean; stop(): void; setLocation(x: number, y: number, z: number): void; setRotation(x: number, y: number, z: number): void; setScale(x: number, y: number, z: number): void; setSpeed(s: number): void }
interface EfkEffect { isLoaded?: boolean }
interface EfkContext {
  init(gl: WebGLRenderingContext | WebGL2RenderingContext, settings?: object): void; update(frames?: number): void; draw(): void;
  setProjectionMatrix(m: ArrayLike<number>): void; setCameraMatrix(m: ArrayLike<number>): void;
  loadEffect(path: string, scale?: number, onload?: () => void, onerror?: (reason: string, path: string) => void): EfkEffect; play(e: EfkEffect, x: number, y: number, z: number): EfkHandle | null; stopAll(): void;
  getRestInstancesCount(): number; getDrawTime(): number; getUpdateTime(): number;
}
interface EfkGlobal { initRuntime(path: string, ok: () => void, err: () => void): void; createContext(): EfkContext; releaseContext(c: EfkContext): void }

const BASE = '/vfx/efk/';
/** 特效 → 文件 / 缩放（Effekseer 示例以 1 = 1 米左右制作；峡谷 1 米 ≈ 100 单位以下，缩放为表现参数，按截图调） */
export const EFK_SET = {
  hit: { file: 'fx/ToonHit.efkefc', scale: 22, use: '普攻受击火花（英雄普攻命中英雄 / 野怪 / 小兵）' },
  blow: { file: 'fx/Blow1.efkefc', scale: 13, use: '技能命中斩击 / 冲击（Q/W/E 伤害命中）' },
  cure: { file: 'fx/Cure1.efkefc', scale: 80, use: '回血 / 护盾魔法阵（技能治疗）' },
  light: { file: 'fx/Light.efkefc', scale: 46, use: '增益光环（升级、回城到家）' },
} as const;
type Key = keyof typeof EFK_SET;

export class EfkFx {
  private ctx: EfkContext | null = null; private fx: Partial<Record<Key, EfkEffect>> = {}; private live: { h: EfkHandle; t: number; k: Key }[] = [];
  private lastHit = new Map<number, number>(); private time = 0; private failed = '';
  readonly cap: number; enabled = true;
  stats = { played: 0, dropped: 0, stoppedOldest: 0, loaded: [] as string[], error: '' };
  /** 第六轮：wrfx 接管回城时，回城到家不再播 Effekseer Light（它不受 recallFx.hideFx 控制，是到达处残留黄白光的嫌疑来源） */
  skipRecallArrive = false;
  recallArriveLog: { t: number; played: boolean }[] = [];
  constructor(private renderer: THREE.WebGLRenderer, private height: (x: number, z: number) => number, private visible: (x: number, z: number) => boolean, private bodyY: (u: Unit) => number | null, mobile: boolean) {
    this.cap = mobile ? 6 : 14;
    void this.boot(mobile).catch(err => { this.failed = String(err); this.stats.error = this.failed; console.warn('[vfx_aim] Effekseer 未启用：', err); });
  }
  get ready() { return !!this.ctx; }
  private async boot(mobile: boolean) {
    const w = window as unknown as { effekseer?: EfkGlobal };
    if (!w.effekseer) await new Promise<void>((ok, bad) => { const s = document.createElement('script'); s.src = BASE + 'runtime/effekseer.min.js'; s.async = true; s.onload = () => ok(); s.onerror = () => bad(new Error('effekseer.min.js 加载失败（.gap_assets/public/vfx/efk 缺文件？）')); document.head.appendChild(s); });
    const efk = w.effekseer; if (!efk) throw new Error('window.effekseer 不存在');
    await new Promise<void>((ok, bad) => efk.initRuntime(BASE + 'runtime/effekseer.wasm', ok, () => bad(new Error('effekseer.wasm 初始化失败'))));
    const ctx = efk.createContext();
    ctx.init(this.renderer.getContext(), { instanceMaxCount: mobile ? 1500 : 4000, squareMaxCount: mobile ? 4000 : 10000 });
    await Promise.all((Object.keys(EFK_SET) as Key[]).map(k => new Promise<void>(ok => {
      const e = ctx.loadEffect(BASE + EFK_SET[k].file, EFK_SET[k].scale, () => { this.fx[k] = e; this.stats.loaded.push(k); ok(); }, (r, p) => { console.warn('[vfx_aim] Effekseer 特效加载失败', k, r, p); ok(); });
    })));
    this.ctx = ctx;
  }
  /** 在 LoL 坐标 (x, y, z) 播放（内部换成 three 坐标 -x） */
  play(k: Key, x: number, y: number, z: number, rotY = 0) {
    const c = this.ctx, e = this.fx[k]; if (!c || !e || !this.enabled) return null;
    this.live = this.live.filter(l => l.h.exists);
    if (this.live.length >= this.cap) { // 超上限：先停最旧的受击 / 斩击（短特效），光环 / 魔法阵尽量保留
      let i = this.live.findIndex(l => l.k === 'hit' || l.k === 'blow'); if (i < 0) i = 0;
      if (k === 'hit' && this.live[i].k !== 'hit') { this.stats.dropped++; return null; } // 满了且全是长特效：新的普攻火花直接不放
      const [o] = this.live.splice(i, 1); o.h.stop(); this.stats.stoppedOldest++;
    }
    const h = c.play(e, -x, y, z); if (!h) { this.stats.dropped++; return null; }
    if (rotY) h.setRotation(0, rotY, 0);
    this.live.push({ h, t: this.time, k }); this.stats.played++; return h;
  }
  onEvent(e: GameEvent) {
    if (!this.ctx || !this.enabled) return;
    if (e.t === 'damage' && e.src && e.src.kind === 'champion' && e.amount > 0) {
      const t = e.u; if (!this.visible(t.x, t.z)) return;
      const last = this.lastHit.get(t.id) ?? -1; if (this.time - last < 0.18) return; this.lastHit.set(t.id, this.time);
      const by = this.bodyY(t); const y = by === null ? this.height(t.x, t.z) + 90 : by;
      if (e.slot && e.slot !== 'R') this.play('blow', t.x, y, t.z, -(e.src.face ?? 0));
      else if (e.atk && (e.src.controlled || t.controlled)) this.play('hit', t.x, y, t.z); // 普攻火花只给和玩家有关的（团战里每个普攻都放会占满实例池）
    } else if (e.t === 'heal' && e.kind === 'spell' && e.amount > 0 && this.visible(e.u.x, e.u.z)) {
      this.play('cure', e.u.x, this.height(e.u.x, e.u.z) + 8, e.u.z);
    } else if (e.t === 'level' && e.u.kind === 'champion' && e.u.controlled && this.visible(e.u.x, e.u.z)) { // 只给玩家自己（电脑升级很频繁，全放会刷屏）
      this.play('light', e.u.x, this.height(e.u.x, e.u.z) + 5, e.u.z);
    } else if (e.t === 'recall' && e.ev === 'arrive' && this.visible(e.u.x, e.u.z)) {
      if (this.skipRecallArrive) this.recallArriveLog.push({ t: this.time, played: false });
      else { const h = this.play('light', e.u.x, this.height(e.u.x, e.u.z) + 5, e.u.z); this.recallArriveLog.push({ t: this.time, played: !!h }); }
    }
  }
  update(dt: number) { if (!this.ctx) return; this.time += dt; this.ctx.update(dt * 60); const L = this.live; let j = 0; for (let i = 0; i < L.length; i++) if (L[i].h.exists) L[j++] = L[i]; L.length = j; } // 审查复测 M-1：原地清掉已播完的句柄（原来只在 play() 里清，全播完后 draw() 仍每帧 context.draw + resetState）
  /** 主渲染之后调用：同一相机矩阵画 Effekseer，再把 three 的 GL 状态缓存重置 */
  draw(camera: THREE.Camera) {
    const c = this.ctx; if (!c || !this.live.length) return;
    camera.updateMatrixWorld();
    c.setProjectionMatrix((camera as THREE.PerspectiveCamera).projectionMatrix.elements); c.setCameraMatrix(camera.matrixWorldInverse.elements);
    c.draw(); this.renderer.resetState();
  }
  info() { return { recallArrive: this.recallArriveLog, skipRecallArrive: this.skipRecallArrive, ready: this.ready, cap: this.cap, live: this.live.filter(l => l.h.exists).length, rest: this.ctx?.getRestInstancesCount() ?? null, drawMs: this.ctx?.getDrawTime() ?? null, updMs: this.ctx?.getUpdateTime() ?? null, ...this.stats }; }
}
