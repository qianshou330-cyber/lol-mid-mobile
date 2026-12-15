import { Panel, Label, Button, GOLD, TEXT, TEXT_DIM, FONT_TITLE, type UiLayer } from './ui';
import type { Quality, QChoice } from '../render/quality';
import type { PerfMon } from '../render/perf';
/**
 * 桌面性能：游戏内画质面板（WebGL，和声音面板同一套 Panel/Label/Button）：自动 / 高 / 中 / 低 + 帧率显示开关。
 * 选择存 localStorage（Quality.choose / PerfMon.show）。在调用方的 screen.build() 里创建；toggle() 显示 / 隐藏。
 */
const CHOICES: [QChoice, string][] = [['auto', '自动'], ['high', '高'], ['mid', '中'], ['low', '低']];
export function buildQualityPanel(ui: UiLayer, x: number, y: number, q: Quality, perf: PerfMon) {
  const W = 300, H = 168, nodes: { setVisible(v: boolean): unknown }[] = [];
  nodes.push(new Panel(ui, { x, y, w: W, h: H }, { radius: 4, alpha: 0.96, z: 40 }));
  nodes.push(new Label(ui, x + 16, y + 12, '画质设置', { font: FONT_TITLE, size: 16, color: GOLD, z: 42 }));
  const btns = CHOICES.map(([c, name], i) => { const b = new Button(ui, { x: x + 16 + i * 68, y: y + 44, w: 60, h: 30 }, name, () => { q.choose(c); refresh(); }, { size: 14, z: 41 }); nodes.push(b); return { c, b }; });
  const cur = new Label(ui, x + 16, y + 86, '', { size: 13, color: TEXT, z: 42 }); nodes.push(cur);
  const fpsBtn = new Button(ui, { x: x + 16, y: y + 120, w: 120, h: 30 }, '显示帧率', () => { perf.show(!perf.shown, true); refresh(); }, { size: 13, z: 41 }); nodes.push(fpsBtn);
  const note = new Label(ui, x + 148, y + 126, '', { size: 12, color: TEXT_DIM, z: 42 }); nodes.push(note);
  const refresh = () => {
    btns.forEach(({ c, b }) => b.setActive(q.choice === c));
    cur.set(`当前：${q.label}`); fpsBtn.setActive(perf.shown);
    note.set(q.needsReload ? '抗锯齿刷新后生效' : '');
  };
  let shown = false; const vis = (v: boolean) => { shown = v; nodes.forEach(n => n.setVisible(v)); if (v) refresh(); };
  vis(false);
  return { toggle: () => vis(!shown), set: vis, refresh, get shown() { return shown; }, nodes }; // nodes：手机版 M2 只用来挪位置（src/ui/touch/mobileHud.ts），不改功能
}
