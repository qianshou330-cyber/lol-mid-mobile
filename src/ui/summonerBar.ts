import { Panel, Label, Icon, FONT_TITLE, GOLD, TEXT, type UiLayer } from './ui';
import type { World, Unit } from '../game/sim/world';
import { SUM_SLOTS, SUMMONER_CFG, type SumSlot, type SummonerState } from '../game/sim/summoners';

/**
 * M5.3b 召唤师技能栏：技能栏里 R 右边两格（D/F，同原版位置），只在有召唤师技能的地图（峡谷）建。
 * 每格：原版图标（升级后按档位换图）、冷却遮罩 + 秒数（没有层数时显示下一层充能倒计时）、层数角标、键位。
 * 键位来自 config/summoners.json keys（原版默认 D/F；Map11 modespecificdata 的 evtCastAvatarSpell1/2 为空 = 用客户端默认）。
 */
export const SUM_ICON = 44, SUM_GAP = 4;
/** 两格总宽（技能栏要加宽这么多；gap B6：大乱斗开局带召唤师技能装配时也加宽，没装配时不变） */
export const SUM_BAR_W = 8 + 2 * SUM_ICON + SUM_GAP + 12;

/** r3_aram_alloc：每帧 / 每格都调（电脑版召唤师栏 + 手机 HUD），原来每次 Object.keys.map + 展开 + String + replace。
 *  结果只由 (cfg.icons, tier, pet.item) 决定：按 icons 对象建「最高档位」表、按 (cfg, tier, pet) 记最近一次结果。 */
const ICON_MAXT = new WeakMap<object, number>();
const ICON_LAST = new WeakMap<object, { tier: number; pet: string; url: string }>();
export function summonerIcon(s: SummonerState, u: Unit) {
  const ic = s.cfg.icons ?? NO_ICONS; const pet = u.ai.pet?.item ?? '';
  const memo = ICON_LAST.get(ic); if (memo && memo.tier === s.tier && memo.pet === pet) return memo.url;
  let mx = ICON_MAXT.get(ic); if (mx === undefined) { mx = Math.max(0, ...Object.keys(ic).map(Number)); ICON_MAXT.set(ic, mx); }
  const t = String(Math.min(s.tier, mx));
  const url = (ic[t] ?? ic['0'] ?? '').replace('{pet}', pet);
  if (memo) { memo.tier = s.tier; memo.pet = pet; memo.url = url; } else ICON_LAST.set(ic, { tier: s.tier, pet, url });
  return url;
}
const NO_ICONS: Record<string, string> = {};
interface Cell { slot: SumSlot; x: number; y: number; icon: Icon; cd: Panel; cdl: Label; ammo: Label; url: string }
export class SummonerBar {
  cells: Cell[] = [];
  constructor(private ui: UiLayer) {}
  /** x0：R 图标右边缘 + 间距；y：图标顶边（与 QWER 同一行，加点按钮在 QWER 上方，不重叠） */
  build(x0: number, y: number) {
    this.cells = SUM_SLOTS.map((slot, i) => {
      const x = x0 + 8 + i * (SUM_ICON + SUM_GAP);
      new Panel(this.ui, { x: x - 2, y: y - 2, w: SUM_ICON + 4, h: SUM_ICON + 4 }, { radius: 3, border: 0x785a28, z: 2 });
      const icon = new Icon(this.ui, { x, y, w: SUM_ICON, h: SUM_ICON }, null, 3);
      const cd = new Panel(this.ui, { x, y, w: SUM_ICON, h: 0 }, { radius: 0, top: 0x000000, bottom: 0x000000, border: 0x000000, borderW: 0, alpha: 0.62, z: 4 });
      const cdl = new Label(this.ui, x + SUM_ICON / 2, y + 12, '', { font: FONT_TITLE, size: 16, color: TEXT, anchorX: 'center', z: 6 });
      const ammo = new Label(this.ui, x + SUM_ICON - 4, y + SUM_ICON - 15, '', { font: FONT_TITLE, size: 12, color: 0xffffff, anchorX: 'right', z: 6 });
      new Label(this.ui, x + 3, y + SUM_ICON + 3, SUMMONER_CFG.keys[slot].toUpperCase(), { font: FONT_TITLE, size: 12, color: GOLD, z: 6 });
      icon.setVisible(false); return { slot, x, y, icon, cd, cdl, ammo, url: '' };
    });
  }
  update(W: World, P: Unit) {
    const S = W.summoners;
    for (const c of this.cells) {
      const s = S?.get(P, c.slot) ?? null;
      const url = s ? summonerIcon(s, P) : ''; if (url !== c.url) { c.url = url; c.icon.setVisible(!!url); if (url) c.icon.setUrl(url); }
      if (!s) { c.cd.layout({ x: c.x, y: c.y, w: SUM_ICON, h: 0 }); c.cdl.set(''); c.ammo.set(''); continue; }
      if (s.cd > 1e8) { // gap B6：传送引导 / 飞行、雪球标记窗口：不计冷却（cd = 1e9 占位），不画遮罩，格子里显示这一段还剩几秒，图标不变暗
        const tp = S!.tps.get(P), mk = S!.marks.get(P); const rem = tp ? tp.until - W.time : mk?.phase === 'mark' ? mk.until - W.time : 0;
        c.cd.layout({ x: c.x, y: c.y, w: SUM_ICON, h: 0 }); c.cdl.set(rem > 0 ? rem.toFixed(1) : ''); c.ammo.set(''); c.icon.setDim(!P.alive); continue;
      }
      const re = s.rechargeAt !== null ? Math.max(0, s.rechargeAt - W.time) : 0;
      const left = s.ammo <= 0 ? Math.max(re, s.cd) : s.cd; const tot = s.ammo <= 0 && re >= s.cd ? s.rechargeTime : s.maxCd;
      const f = left > 0 ? Math.min(1, left / Math.max(0.1, tot)) : 0;
      c.cd.layout({ x: c.x, y: c.y + SUM_ICON * (1 - f), w: SUM_ICON, h: SUM_ICON * f });
      c.cdl.set(left > 0 ? (left >= 1 ? String(Math.ceil(left)) : left.toFixed(1)) : '');
      c.ammo.set(s.maxAmmo > 1 ? String(s.ammo) : '');
      c.icon.setDim(!P.alive || left > 0);
    }
  }
}
