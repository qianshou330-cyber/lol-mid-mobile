import type { World, Unit } from '../../game/sim/world';
import { collectBuffs, type BuffView } from '../playerBuffs';
import { portraitOf } from '../targetFrame';
import { riftUnitName } from './unitNames';

/**
 * 峡谷手机版 B3：手机 HUD 补两块（只在 !NO_RIFT 时由 TouchHud 建；生产大乱斗包 NO_RIFT = true 不建，触控层和原来一样）。
 *  - 增益栏：自己身上的正 / 负向 buff（数据 = 电脑版 PlayerBuffs 同一个 collectBuffs，图标是 wad 原版 png；正向金框、负向红框同原版 Border 颜色意思）。
 *    位置在头像血条 / 蓝条下面（原版 PlayerBuffs 在头像框上方；手机上方被小地图 / 比分占满，挪到血条下：非 wad 读数）。点一下图标 = 2 秒说明（名字 + 剩余秒）。
 *  - 目标框：点画面上的单位选中（TouchHud.gate）或自己正在打的目标；头像（同电脑版 TargetFrame.portraitOf）+ 等级 + 血条 / 蓝条（带数字）+ 名字。
 *    位置在队友头像下面（原版 TargetFrame 在屏幕上方居中；手机上方居中是比分栏，挪到左上内侧：非 wad 读数）。
 * 只读模拟状态，不下指令。尺寸全部「非 wad 读数」（按 iPhone 横屏 44px 触控区 / 12px 字号下限定）。
 */
export const EXTRAS_CSS = `
#tc-root .mx-buffs{position:absolute;display:flex;flex-wrap:wrap;gap:2px;pointer-events:none}
#tc-root .mx-b{position:relative;width:22px;height:22px;border-radius:3px;border:1px solid #c8aa6e;background:#0a1420 center/cover no-repeat;pointer-events:auto;box-sizing:border-box}
#tc-root .mx-b.neg{border-color:#d0463c}
#tc-root .mx-b i{position:absolute;inset:0;background:conic-gradient(rgba(0,0,0,.6) var(--a,0deg),transparent 0)}
#tc-root .mx-b s{position:absolute;right:0;bottom:-2px;font:800 12px/1 system-ui,sans-serif;color:#fff;text-decoration:none;text-shadow:0 0 2px #000,0 0 2px #000}
#tc-root .mx-tip{position:absolute;display:none;max-width:220px;padding:4px 8px;font:600 12px/1.35 system-ui,"PingFang SC",sans-serif;color:#f0e6d2;pointer-events:none;z-index:5}
#tc-root .mx-tip.on{display:block}
#tc-root .mx-tip b{color:#c8aa6e;display:block}
#tc-root.panel .mx-tf,#tc-root.panel .mx-buffs{display:none!important} /* T-31：设置面板打开时目标框 / 增益栏让位（只在峡谷版的样式里） */
#tc-root .mx-tf{display:none;padding:3px 5px 4px;gap:5px;align-items:center;pointer-events:none}
#tc-root .mx-tf.on{display:flex}
#tc-root .mx-tf .pt{position:relative;flex:none;width:34px;height:34px;border-radius:4px;border:1px solid #785a28;background:#0a1420 center/cover no-repeat}
#tc-root .mx-tf.en .pt{border-color:#d0463c}#tc-root .mx-tf.al .pt{border-color:#4fc3f7}
#tc-root .mx-tf .lv{position:absolute;right:-4px;bottom:-4px;min-width:17px;height:17px;border-radius:9px;background:#010a13;border:1px solid #c8aa6e;color:#f0e6d2;font:700 12px/15px system-ui,sans-serif;text-align:center}
#tc-root .mx-tf .col{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
#tc-root .mx-tf .nm{font:700 12px/14px system-ui,"PingFang SC",sans-serif;color:#f0e6d2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#tc-root .mx-tf .bar{position:relative;height:15px;background:rgba(0,0,0,.7);border:1px solid rgba(200,170,110,.6);border-radius:2px;overflow:hidden}
#tc-root .mx-tf .bar.mp{height:7px}
#tc-root .mx-tf .bar i{display:block;height:100%;width:0;background:linear-gradient(180deg,#5fd35f,#1e8f24)}
#tc-root .mx-tf.en .bar.hp i{background:linear-gradient(180deg,#e05a4a,#9c1e14)}
#tc-root .mx-tf .bar.mp i{background:linear-gradient(180deg,#5fa8ff,#1d5cc0)}
#tc-root .mx-tf .bar b{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:700 12px/1 system-ui,sans-serif;color:#fff;text-shadow:0 0 2px #000,0 0 2px #000}
`;
const el = (tag: string, cls: string, parent: HTMLElement, html = '') => { const e = document.createElement(tag); e.className = cls; if (html) e.innerHTML = html; parent.appendChild(e); return e; };
const POS_MAX = 10, NEG_MAX = 5; // 手机两行各 5 格（非 wad 读数；原版 PlayerBuffs 正 12 / 负 10）
type Cell = { e: HTMLElement; cd: HTMLElement; st: HTMLElement; url: string; key: string; view: BuffView | null };

export class MobileExtras {
  private buffs: HTMLElement; private cells: Cell[] = []; private tip: HTMLElement; private tipUntil = 0; private tipCell: Cell | null = null;
  private tf: HTMLElement; private tfPt: HTMLElement; private tfLv: HTMLElement; private tfNm: HTMLElement; private tfHp: HTMLElement; private tfHpT: HTMLElement; private tfMp: HTMLElement; private tfMpI: HTMLElement; private tfMpT: HTMLElement;
  private tfKey = ''; private tfUrl = '';
  /** 点画面选中的单位（TouchHud.gate 写；死了 / 看不见就自动清） */
  selected: Unit | null = null;
  constructor(private root: HTMLElement, tap: (e: HTMLElement, fn: () => void) => void) {
    this.buffs = el('div', 'mh mx-buffs', root);
    for (let i = 0; i < POS_MAX + NEG_MAX; i++) {
      const e = el('div', 'mx-b tc-tap', this.buffs); const c: Cell = { e, cd: el('i', '', e), st: el('s', '', e), url: '', key: '', view: null };
      e.style.display = 'none'; this.cells.push(c); tap(e, () => this.showTip(c));
    }
    this.tip = el('div', 'mh mh-panel mx-tip', root);
    this.tf = el('div', 'mh mh-panel mx-tf', root);
    this.tfPt = el('div', 'pt', this.tf); this.tfLv = el('div', 'lv', this.tfPt);
    const col = el('div', 'col', this.tf); this.tfNm = el('div', 'nm', col);
    const hp = el('div', 'bar hp', col); this.tfHp = el('i', '', hp); this.tfHpT = el('b', '', hp);
    this.tfMp = el('div', 'bar mp', col); this.tfMpI = el('i', '', this.tfMp); this.tfMpT = el('b', '', this.tfMp);
  }
  /** 位置：增益栏 = 血条左沿、蓝条下面；目标框 = 队友头像下面（取 MobileHud 已排好的 DOM 矩形，不改 MobileHud） */
  layout(root: HTMLElement) {
    const q = (s: string) => (root.querySelector(s) as HTMLElement | null)?.getBoundingClientRect() ?? null;
    const mp = q('.mh-mp'), hp = q('.mh-hp'), heads = [...root.querySelectorAll('.mh-head')].map(x => x.getBoundingClientRect()).filter(r => r.width > 0);
    const gd = q('.mh-gold'), qn = q('.mh-qbn');
    if (hp && mp && hp.width > 0) Object.assign(this.buffs.style, { left: `${hp.left}px`, top: `${mp.bottom + 4}px`, width: `${Math.max(5 * 24, hp.width)}px` });
    else if (gd) Object.assign(this.buffs.style, { left: `${gd.left}px`, top: `${gd.bottom + 4}px`, width: `${Math.max(5 * 24, (qn ? qn.right : gd.right) - gd.left)}px` }); // T-31：自己的血蓝条藏掉后，增益栏挂在小地图下面那条金币 / 推荐装备条的下面
    const h0 = heads[0], hl = heads[heads.length - 1];
    const left = h0 ? h0.left : (hp ? hp.right + 12 : 300), top = h0 ? h0.bottom + 8 : 50;
    const gr = q('.mh-gear'); const left2 = gr && gr.width > 0 ? Math.max(left, gr.right + 4) : left; // T-31 第二阶段：设置齿轮占了头像条下面最左一格，目标框挪到它右边
    const sb = q('.mh-sbbtn'); const right = Math.min(hl ? hl.right : left2 + 150, sb && sb.width > 0 ? sb.left - 6 : 1e9); // 不压「战绩 / 锁定」两键
    const minW = root.classList.contains('map11') ? 150 : 100; // 峡谷：100 宽只放得下 3 个字、血量数字折行；150 放得下「水晶防御塔」「苍蓝雕纹魔像」和「8816 / 9000」一行（大乱斗照旧 100）
    Object.assign(this.tf.style, { left: `${left2}px`, top: `${top}px`, width: `${Math.max(minW, right - left2)}px` });
  }
  update(W: World | null, P: Unit | null, target: Unit | null) {
    if (!W || !P) { this.tf.classList.remove('on'); return; }
    this.updateBuffs(W, P); this.updateTarget(W, P, target);
    if (this.tipCell && (performance.now() > this.tipUntil || !this.tipCell.view)) { this.tip.classList.remove('on'); this.tipCell = null; }
    else if (this.tipCell?.view) this.fillTip(W, this.tipCell.view);
  }
  private updateBuffs(W: World, P: Unit) {
    // r3_aram_alloc：缓冲复用 + 下标循环（顺序同原来：先正向前 POS_MAX 个，再负向前 NEG_MAX 个；没有 buff 时不建任何数组）
    const all = collectBuffs(W, P); const list = this.listBuf; list.length = 0;
    if (all.length) { let np = 0, nn = 0; for (let i = 0; i < all.length; i++) { const b = all[i]; if (b.positive && np < POS_MAX) { list.push(b); np++; } } for (let i = 0; i < all.length; i++) { const b = all[i]; if (!b.positive && nn < NEG_MAX) { list.push(b); nn++; } } }
    for (let i = 0; i < this.cells.length; i++) {
      const c = this.cells[i]; const b = list[i] ?? null; c.view = b;
      if (!b) { if (c.key) { c.key = ''; c.e.style.display = 'none'; } continue; }
      if (c.url !== b.icon) { c.url = b.icon; c.e.style.backgroundImage = `url("${b.icon}")`; }
      const left = b.until != null ? Math.max(0, b.until - W.time) : 0, tot = b.duration ?? left;
      const deg = b.until != null && tot > 0 ? Math.round(360 * (1 - Math.min(1, left / tot))) : 0;
      const key = `${b.id}|${b.positive}|${deg}|${b.stacks ?? ''}`; if (key === c.key) continue; c.key = key;
      c.e.style.display = ''; c.e.classList.toggle('neg', !b.positive); c.cd.style.setProperty('--a', `${deg}deg`); c.st.textContent = b.stacks && b.stacks > 1 ? String(b.stacks) : '';
    }
  }
  private listBuf: BuffView[] = [];
  private showTip(c: Cell) {
    if (!c.view) return; this.tipCell = c; this.tipUntil = performance.now() + 2000;
    const r = c.e.getBoundingClientRect(); Object.assign(this.tip.style, { left: `${r.left}px`, top: `${r.bottom + 4}px` }); this.tip.classList.add('on');
  }
  private fillTip(W: World, b: BuffView) {
    const left = b.until != null ? Math.max(0, b.until - W.time) : null;
    const html = `<b>${b.title}</b>${b.body ? b.body.replace(/\n/g, '<br>') : ''}${left != null ? `<br>剩余 ${left >= 10 ? Math.ceil(left) : left.toFixed(1)} 秒` : ''}`;
    if ((this.tip as any).__h !== html) { (this.tip as any).__h = html; this.tip.innerHTML = html; }
  }
  private updateTarget(W: World, P: Unit, auto: Unit | null) {
    if (this.selected && (!this.selected.alive || !W.isVisibleTo(this.selected, P.team))) this.selected = null;
    const u = this.selected ?? (auto && auto.alive && auto !== P && W.isVisibleTo(auto, P.team) ? auto : null);
    if (!u) { if (this.tfKey) { this.tfKey = ''; this.tf.classList.remove('on'); } return; }
    const hasMp = u.kind === 'champion' && (u as any).parType !== 'none' && u.maxMp > 0;
    const key = `${u.id}|${Math.ceil(u.hp)}|${Math.round(u.maxHp)}|${hasMp ? Math.floor(u.mp) : ''}|${u.level}|${u === this.selected}`;
    if (key === this.tfKey) return; this.tfKey = key;
    this.tf.classList.add('on'); this.tf.classList.toggle('en', u.team !== P.team); this.tf.classList.toggle('al', u.team === P.team);
    const url = portraitOf(u) ?? ''; if (url !== this.tfUrl) { this.tfUrl = url; this.tfPt.style.backgroundImage = url ? `url("${url}")` : ''; }
    const showLv = u.kind === 'champion' || u.kind === 'monster'; this.tfLv.style.display = showLv ? '' : 'none'; this.tfLv.textContent = String(u.level);
    this.tfNm.textContent = this.root.classList.contains('map11') ? riftUnitName(u) : (u.name || u.kind); // 峡谷：建筑 / 野怪用 zh_CN stringtable 名（unitNames.ts）；大乱斗照旧
    this.tfHp.style.width = `${u.maxHp > 0 ? Math.max(0, Math.min(100, 100 * u.hp / u.maxHp)) : 0}%`; this.tfHpT.textContent = `${Math.ceil(u.hp)} / ${Math.round(u.maxHp)}`;
    this.tfMp.style.display = hasMp ? '' : 'none';
    if (hasMp) { this.tfMpI.style.width = `${Math.max(0, Math.min(100, 100 * u.mp / u.maxMp))}%`; this.tfMpT.textContent = ''; }
  }
  /** 自测用 */
  state() { return { target: this.tfKey, buffs: this.cells.filter(c => c.view).map(c => c.view!.id), tip: this.tip.classList.contains('on') }; }
}
