import { audio, type Vol } from './audio';
import { Panel, Label, Button, GOLD, GOLD_DIM, TEXT, TEXT_DIM, FONT_TITLE, type UiLayer } from '../ui/ui';
/**
 * 游戏内音量面板（WebGL，和 HUD 同一套 Panel/Label/Button）：总音量 / 音效 / 音乐 / 语音 四个滑条，拖动或点击设置，存 localStorage（AudioSys.setVol）。
 * 在调用方的 screen.build() 里创建；toggle() 显示 / 隐藏。
 */
const ROWS: [keyof Vol, string][] = [['master', '总音量'], ['sfx', '音效'], ['music', '音乐'], ['voice', '语音']];
export function buildVolumePanel(ui: UiLayer, x: number, y: number) {
  const W = 300, H = 212, nodes: { setVisible(v: boolean): unknown }[] = [];
  nodes.push(new Panel(ui, { x, y, w: W, h: H }, { radius: 4, alpha: 0.96, z: 40 }));
  nodes.push(new Label(ui, x + 16, y + 12, '声音设置', { font: FONT_TITLE, size: 16, color: GOLD, z: 42 }));
  const tx = x + 92, tw = 150;
  ROWS.forEach(([k, name], i) => {
    const ry = y + 50 + i * 40;
    nodes.push(new Label(ui, x + 16, ry - 2, name, { size: 14, color: TEXT, z: 42 }));
    const fill = new Panel(ui, { x: tx, y: ry + 4, w: 1, h: 8 }, { radius: 2, top: GOLD, bottom: 0x8a6d3b, border: GOLD, borderW: 0, alpha: 1, z: 43 });
    const knob = new Panel(ui, { x: tx, y: ry - 2, w: 10, h: 20 }, { radius: 2, top: 0xf0e6d2, bottom: 0xc8aa6e, border: GOLD_DIM, borderW: 1, alpha: 1, z: 44 });
    const val = new Label(ui, tx + tw + 14, ry - 1, '', { size: 13, color: TEXT_DIM, z: 42 });
    const set = (v: number) => {
      const w = Math.max(1, tw * v); fill.layout({ x: tx, y: ry + 4, w, h: 8 }); knob.layout({ x: tx + tw * v - 5, y: ry - 2, w: 10, h: 20 }); val.set(`${Math.round(v * 100)}`);
    };
    const track = new Button(ui, { x: tx - 6, y: ry - 4, w: tw + 12, h: 24 }, '', () => {}, { z: 41, snd: null, drag: px => { const v = Math.max(0, Math.min(1, (px - tx) / tw)); audio.setVol(k, v); set(v); } });
    track.panel.layout({ x: tx, y: ry + 4, w: tw, h: 8 });
    set(audio.vol[k]); nodes.push(track, fill, knob, val);
  });
  let shown = false; const vis = (v: boolean) => { shown = v; nodes.forEach(n => n.setVisible(v)); };
  vis(false);
  return { toggle: () => vis(!shown), set: vis, get shown() { return shown; }, nodes }; // nodes：手机版 M2 只用来挪位置（src/ui/touch/mobileHud.ts），不改功能
}
