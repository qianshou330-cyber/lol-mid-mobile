/**
 * A3：峡谷触屏的死亡回放（DOM，852×393 横屏排版）。只读 DeathRecapLog 的快照（deathRecap.ts，和电脑版同一份记账，不改任何数值）。
 * 原版 DeathRecap 的素材 / 文案沿用电脑版（config/deathrecap_layout.json 的 wad 读数：文案、伤害类型颜色、小兵 / 塔 / 水晶 hud 头像）；
 * 手机排版没有原版依据（原版布局是 1600×1200 顶部居中，按屏高缩放到手机上字太小，M2 时有意不画），尺寸 / 位置是设计值：
 *   精简 = 标题行（死亡回放 + 「阵亡 · N 秒后复活」）+ 伤害圆环（总伤害）+ 战斗 / 控制时长 + 最多 5 个来源头像（击杀者红圈）；点一下展开 = 每个来源一行（头像、名字、三色伤害条、技能 / 数值）。
 * 阵亡文字：原先是 WebGL 红字，叠在「第一滴血」之类横幅上；现在写进本卡片标题行，红字清空（gameApp 调用方负责）。
 * 位置：顶部居中、横幅下面（横幅在 y≈30，卡片从 y=114 起），宽 316；不盖左边摇杆（x<230）和右边技能键（x>580）。
 * 画面不压暗：原版是否灰屏未核实（audit A3）。
 */
import type { World, Unit } from '../../game/sim/world';
import { portraitOf, abilityIcon, TCOL, s_, TYPES, SLOTS, type DrSnapshot, type DrSource, type DType } from '../deathRecap';
import CFG from '../../../config/deathrecap.json';
import { riftUnitName } from './unitNames';
const hex = (c: number) => '#' + c.toString(16).padStart(6, '0');
const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
export const RIFT_DEATH_CSS = `
#rd-card{position:fixed;left:50%;top:calc(114px + env(safe-area-inset-top,0px));transform:translateX(-50%);z-index:19;display:none;width:316px;box-sizing:border-box;padding:6px 8px 7px;border-radius:6px;background:rgba(8,12,20,.88);border:1px solid #6b5a2e;box-shadow:0 2px 10px rgba(0,0,0,.6);color:#e8e0cc;font:600 12px/1.2 system-ui,"Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif;pointer-events:auto;touch-action:manipulation;-webkit-user-select:none;user-select:none}
#rd-card.on{display:block}
#rd-card .hd{display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;white-space:nowrap}
#rd-card .hd b{color:#d8b45a;font-size:12px}
#rd-card .hd span{color:#ff6b6b;font-size:12px;text-shadow:0 1px 2px #000}
#rd-card .ov{display:flex;align-items:center;gap:10px}
#rd-card .ring{position:relative;flex:none;width:54px;height:54px;border-radius:50%}
#rd-card .ring:after{content:"";position:absolute;inset:7px;border-radius:50%;background:#05080e}
#rd-card .ring em{position:absolute;inset:0;z-index:1;display:flex;align-items:center;justify-content:center;font-style:normal;font-size:12px;font-weight:800;color:#fff}
#rd-card .st{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px;font-size:11px;color:#c8bfa8}
#rd-card .st b{color:#fff;font-weight:700}
#rd-card .pc i{font-style:normal}
#rd-card .pts{display:flex;gap:5px;margin-top:2px}
#rd-card .pt{position:relative;width:30px;height:30px;border-radius:50%;background:#1a2230 center/cover no-repeat;box-shadow:0 0 0 1.5px #5a6a80}
#rd-card .pt.k{box-shadow:0 0 0 2px #e04848}
#rd-card .pt.k:after{content:"杀";position:absolute;right:-4px;bottom:-4px;width:13px;height:13px;border-radius:50%;background:#e04848;color:#fff;font-size:9px;line-height:13px;text-align:center}
#rd-card .more{margin-top:5px;text-align:center;font-size:10px;color:#8e866f}
#rd-card .rows{display:flex;flex-direction:column;gap:4px;margin-top:4px}
#rd-card .row{display:flex;align-items:center;gap:6px;padding-top:4px;border-top:1px solid rgba(255,255,255,.1)}
#rd-card .row .pt{width:26px;height:26px;flex:none}
#rd-card .row .mid{flex:1;min-width:0}
#rd-card .row .nm{display:flex;justify-content:space-between;font-size:11px;white-space:nowrap;overflow:hidden}
#rd-card .row .nm b{color:#fff}
#rd-card .bar{display:flex;height:5px;margin:2px 0 3px;border-radius:2px;overflow:hidden;background:rgba(255,255,255,.08)}
#rd-card .ab{display:flex;gap:6px;flex-wrap:nowrap;overflow:hidden}
#rd-card .ab span{display:flex;align-items:center;gap:2px;font-size:9px;color:#c8bfa8;white-space:nowrap}
#rd-card .ab i{width:16px;height:16px;border-radius:3px;background:#1a2230 center/cover no-repeat}
`;
const MAX_ROWS = 3, MAX_AB = 4; // 手机竖向只有 393：详细视图最多 3 个来源 × 4 个技能（电脑版 5 × 8）
const secs = (n: number) => s_('ui_deathrecap_durationsecs').replace('@Value2@', n.toFixed(2));
const srcName = (s: DrSource) => !s.unit ? s_('ui_deathrecap_abilityname_unknown') : s.minions ? '小兵' : s.unit.kind === 'champion' ? (s.unit.def?.dd?.name ?? s.unit.name) : riftUnitName(s.unit);
export class RiftDeath {
  card: HTMLElement; detailed = false; private key = ''; private snap: DrSnapshot | null = null;
  constructor() {
    const st = document.createElement('style'); st.textContent = RIFT_DEATH_CSS; document.head.appendChild(st);
    this.card = document.createElement('div'); this.card.id = 'rd-card'; document.body.appendChild(this.card);
    const tog = (ev: Event) => { ev.preventDefault(); ev.stopPropagation(); this.detailed = !this.detailed; this.key = ''; this.render(); };
    this.card.addEventListener('click', tog);
    for (const t of ['touchstart', 'touchend', 'pointerdown', 'pointerup', 'mousedown']) this.card.addEventListener(t, e => e.stopPropagation());
  }
  /** 每帧：snap = DeathRecapLog.snap（只在玩家阵亡时有值）；复活 / 无快照 → 收起并回到精简视图。返回 true = 卡片在显示（调用方据此清掉原来的阵亡红字） */
  update(P: Unit, W: World, snap: DrSnapshot | null): boolean {
    const s = P.alive ? null : snap;
    if (s !== this.snap) { this.snap = s; this.detailed = false; this.key = ''; }
    this.render(s ? Math.max(0, Math.ceil(P.respawnAt - W.time)) : 0);
    return !!s;
  }
  private render(left = -1) {
    const s = this.snap; if (!s) { if (this.key !== 'off') { this.key = 'off'; this.card.classList.remove('on'); } return; }
    if (left < 0) left = Number(this.card.dataset.left ?? 0);
    const k = `${this.detailed ? 'd' : 'c'}|${left}`; if (k === this.key) return; this.key = k; this.card.dataset.left = String(left);
    const tot = s.total || 1; let a = 0; const seg: string[] = [];
    for (const t of TYPES) { const f = s.byType[t] / tot * 360; if (f > 0) seg.push(`${hex(TCOL[t])} ${a.toFixed(1)}deg ${(a + f).toFixed(1)}deg`); a += f; }
    const ring = `background:conic-gradient(${seg.length ? seg.join(',') : '#333 0deg 360deg'})`;
    const pct = TYPES.map(t => `<i style="color:${hex(TCOL[t])}">${Math.round(s.byType[t] / tot * 100)}%</i>`).join(' / ');
    const pt = (x: DrSource) => `<div class="pt${x.killer ? ' k' : ''}" style="background-image:url('${portraitOf(x)}')"></div>`;
    const hd = `<div class="hd"><b>${esc(s_('ui_deathrecap_menutitle'))}</b><span>阵亡 · ${left} 秒后复活</span></div>`;
    let body: string;
    if (!this.detailed) {
      body = `${hd}<div class="ov"><div class="ring" style="${ring}"><em>${Math.round(s.total)}</em></div><div class="st"><div>${esc(s_('ui_deathrecap_totaldamage'))} <b>${Math.round(s.total)}</b></div><div class="pc">${pct}</div><div>${esc(s_('ui_deathrecap_fightlength'))} <b>${secs(s.fight)}</b></div><div>${esc(s_('ui_deathrecap_loc'))} <b>${secs(s.loc)}</b></div></div></div><div class="pts">${s.sources.slice(0, CFG.maxSources.value).map(pt).join('')}</div><div class="more">${esc(s_('ui_deathrecap_viewmore'))}</div>`;
    } else {
      const max = Math.max(1, ...s.sources.map(x => x.total));
      const rows = s.sources.slice(0, MAX_ROWS).map(x => {
        const bar = TYPES.map(t => x.byType[t] > 0 ? `<div style="width:${(x.byType[t] / max * 100).toFixed(1)}%;background:${hex(TCOL[t])}"></div>` : '').join('');
        const ab = x.abilities.slice(0, MAX_AB).map(b => { const hk = (SLOTS as readonly string[]).includes(b.id) ? b.id : ''; return `<span><i style="background-image:url('${abilityIcon(x, b.id)}')"></i>${hk ? hk + ' ' : ''}${Math.round(b.total)}</span>`; }).join('');
        const kda = x.unit?.kind === 'champion' ? ` <span style="color:#8e866f;font-weight:600">${x.unit.k}/${x.unit.d}/${x.unit.a}</span>` : '';
        return `<div class="row">${pt(x)}<div class="mid"><div class="nm"><span><b>${esc(srcName(x))}</b>${kda}</span><b>${Math.round(x.total)}</b></div><div class="bar">${bar}</div><div class="ab">${ab}</div></div></div>`;
      }).join('');
      body = `${hd}<div class="st" style="flex-direction:row;gap:12px"><div>${esc(s_('ui_deathrecap_totaldamage'))} <b>${Math.round(s.total)}</b></div><div class="pc">${pct}</div></div><div class="rows">${rows}</div><div class="more">▲</div>`;
    }
    this.card.innerHTML = body; this.card.classList.add('on');
  }
  reset() { this.snap = null; this.detailed = false; this.key = ''; this.card.classList.remove('on'); }
}
