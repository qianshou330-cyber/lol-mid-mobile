/**
 * 手机版 M3：结算页的手机横屏布局（只在触屏设备上由 gameApp.buildEnd 调；桌面结算页一行没改）。
 * 桌面版按 1280×720 的固定坐标排（「继续」按钮在 y=676），手机横屏画布只有 ~340 高，按钮会掉到屏幕外。
 * 这里按「可见安全区」（FrontView.safeRect，画布 CSS 坐标）排：左边两队成绩表，右边胜负 + 本局奖励 + 继续按钮；背景铺满整块画布。
 * 正文 ≥ 12px、按钮 ≥ 44px（tools/shots/m3_scan.ts 检查）。
 */
import { Panel, Label, Button, Icon, FONT_TITLE, GOLD, TEXT, TEXT_DIM, BLUE, RED, type UiLayer, type Screen } from '../ui';
import { audio } from '../../audio/audio';
import { STORE_TEX, toastLines, toastRewardFromGrant } from '../../app/store';
import type { GrantSummary } from '../../app/wallet';

export interface EndRow { icon: string; name: string; me: boolean; blue: boolean; level: number; k: number; d: number; a: number; cs: number; gold: number; dmg: number; items: string[] }
export interface MobileEndOpts {
  ui: UiLayer; scr: Screen;
  /** 画布 CSS 尺寸（背景铺满）和可见安全区（内容） */
  cw: number; ch: number; rect: { x: number; y: number; w: number; h: number };
  win: boolean; time: string; rows: EndRow[]; postBg: string;
  button: { label: string; onClick: () => void; skin: { normal: string; hover?: string } };
  summary: GrantSummary | null;
}
export function buildMobileEnd(o: MobileEndOpts) {
  const { ui, scr, rect: R } = o;
  scr.build(() => {
    new Icon(ui, { x: 0, y: 0, w: o.cw, h: o.ch }, o.postBg, -10, { fit: 'cover' });
    new Panel(ui, { x: 0, y: 0, w: o.cw, h: o.ch }, { radius: 0, top: 0x000000, bottom: 0x000000, border: 0, borderW: 0, alpha: 0.35, z: -9 });
    // 左：成绩表（两队各 5 行）
    // 成绩表略加宽，装备改 1 行 × 6 格，好在 SE（667×375）上把图标放大且不挤、不溢出
    const TW = Math.max(420, Math.min(600, R.w * 0.72)), x0 = R.x, y0 = R.y;
    new Panel(ui, { x: x0, y: y0, w: TW, h: R.h }, { radius: 6, alpha: 0.9 });
    const COLS: [string, number][] = [['K / D / A', 0.42], ['补刀', 0.515], ['金币', 0.595], ['伤害', 0.675]];
    const hy = y0 + 4;
    new Label(ui, x0 + 8, hy, '英雄', { size: 12, color: TEXT_DIM });
    COLS.forEach(([t, f]) => new Label(ui, x0 + TW * f, hy, t, { size: 12, color: TEXT_DIM, anchorX: 'center' }));
    new Label(ui, x0 + TW - 6, hy, '装备', { size: 12, color: TEXT_DIM, anchorX: 'right' });
    const top = hy + 16, gapT = 4, rh = (R.h - (top - y0) - gapT - 4) / 10, isz = Math.min(28, rh - 4);
    const itemArea = TW * 0.30, itemGap = 1;
    const itemS = Math.max(16, Math.min(28, rh - 4, (itemArea - 6) / 6 - itemGap));
    o.rows.forEach((r, i) => {
      const y = top + i * rh + (i >= 5 ? gapT : 0), cy = y + rh / 2;
      if (r.me) new Panel(ui, { x: x0 + 3, y: y + 1, w: TW - 6, h: rh - 2 }, { radius: 3, top: 0x1e2a3a, bottom: 0x1e2a3a, border: GOLD, borderW: 1, alpha: 0.6, z: 1 });
      new Icon(ui, { x: x0 + 6, y: cy - isz / 2, w: isz, h: isz }, r.icon, 3);
      new Label(ui, x0 + 12 + isz, cy - 8, `${r.name}${r.me ? '（你）' : ''}`, { size: 12, color: r.blue ? BLUE : RED, z: 4 });
      new Label(ui, x0 + TW * 0.335, cy - 8, `Lv${r.level}`, { size: 12, color: TEXT_DIM, anchorX: 'right', z: 4 });
      [`${r.k} / ${r.d} / ${r.a}`, String(r.cs), String(r.gold), String(r.dmg)].forEach((t, k) => new Label(ui, x0 + TW * COLS[k][1], cy - 8, t, { size: 12, color: TEXT, anchorX: 'center', z: 4 }));
      r.items.forEach((u, k) => { if (u) new Icon(ui, { x: x0 + TW - 6 - (6 - k) * (itemS + itemGap), y: cy - itemS / 2, w: itemS, h: itemS }, u, 3); });
    });
    // 右：胜负 / 用时 / 本局奖励 / 继续
    const rx = x0 + TW + 10, rw = R.x + R.w - rx, rcx = rx + rw / 2;
    const ic = Math.min(56, R.h * 0.18);
    new Icon(ui, { x: rcx - ic / 2, y: y0, w: ic, h: ic }, `/riot/frontend/postgame/icon-${o.win ? 'victory' : 'defeat'}.png`, 2);
    new Label(ui, rcx, y0 + ic + 2, o.win ? 'VICTORY' : 'DEFEAT', { font: FONT_TITLE, size: 30, color: o.win ? GOLD : RED, anchorX: 'center' });
    new Label(ui, rcx, y0 + ic + 40, `${o.win ? '胜利' : '失败'} · 用时 ${o.time}`, { size: 14, color: TEXT, anchorX: 'center' });
    const lines = o.summary ? toastLines(toastRewardFromGrant(o.summary)) : [];
    const bh = 48, by = R.y + R.h - bh;
    if (lines.length) {
      const ry = y0 + ic + 64, rhh = by - 8 - ry; const lh = Math.max(30, Math.min(36, (rhh - 26) / lines.length));
      new Panel(ui, { x: rx, y: ry, w: rw, h: Math.min(rhh, 28 + lines.length * lh) }, { radius: 6, top: 0x0a1428, bottom: 0x010a13, border: GOLD, borderW: 1.5, alpha: 0.85, z: 22 });
      new Label(ui, rcx, ry + 6, '本局奖励', { font: FONT_TITLE, size: 14, color: GOLD, anchorX: 'center', z: 24 });
      lines.forEach((ln, i) => {
        const ly = ry + 26 + i * lh;
        new Icon(ui, { x: rx + 8, y: ly, w: 26, h: 26 }, ln.icon, 24, { fit: 'cover' });
        new Label(ui, rx + 40, ly + 5, ln.text, { size: 12, color: GOLD, maxWidth: rw - 48, z: 25 });
      });
      audio.play(STORE_TEX.toastSfx, { bus: 'ui', db: -2 });
    }
    const bw = Math.min(200, rw);
    new Button(ui, { x: rcx - bw / 2, y: by, w: bw, h: bh }, o.button.label, o.button.onClick, { size: 18, skin: o.button.skin, z: 10 });
  });
}
