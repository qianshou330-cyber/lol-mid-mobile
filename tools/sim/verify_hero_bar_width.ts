/** round3 P2（A19）：峡谷手机英雄头顶血条宽。离线：用真实 HealthBars（src/ui/bars.ts）+ 假 UiLayer 画一个英雄，读 rectAll() 量血条身（ChampHP_BarTexture*）宽，不用浏览器。
 *  规格：spec_1to1 A19 参考 56.8 ±5（即 51.8–61.8）@393 屏高；champScale 从 gameApp.ts:243 读（手机峡谷，r3 A19 起为 0.54；bars.ts 的 champScaleCap 上限已删，合并 6）。
 *  用法：cd <worktree> && node_modules/.bin/tsx tools/sim/verify_hero_bar_width.ts */
import fs from 'node:fs';
(globalThis as any).document = undefined;
const { check, finish } = await import('./p2fix_kit');
const BARS = await import(process.cwd() + '/src/ui/bars');
const LAYOUT = JSON.parse(fs.readFileSync('config/healthbars_layout.json', 'utf8')); const CFG = JSON.parse(fs.readFileSync('config/healthbars.json', 'utf8'));
const ui: any = { tex() {}, root: { add() {} }, parent: null };
function barW(champScale: number | null, kind: 'champion' | 'minion' = 'champion') {
  const hb: any = new BARS.HealthBars(ui, (f: any) => f());
  const lab = { setVisible() {}, setColor() {}, set() {}, move() {} }; hb.label = () => lab; // Label 要 canvas，这里只量矩形
  if (champScale !== null) hb.champScale = champScale;
  hb.begin(); const u: any = { id: 1, kind, sub: 'melee', hp: 1000, maxHp: 1000, shield: 0, maxMp: 300, mp: 100, parType: 'mana', level: 6, name: 'Garen', alive: true, team: 100 };
  hb.unit(u, 400, 200, 'self'); const R = hb.rectAll() as number[]; const rects: number[][] = []; for (let i = 0; i < R.length; i += 4) rects.push(R.slice(i, i + 4));
  return rects;
}
// 找 HP 血条身：布局里 ChampHP_BarTexture* 的 size[0]（105 布局像素）× s。按 rect 里与 105*s 最接近且高 ≈ 11*s 的那一块
const layoutW = 105, layoutH = 11; // config/healthbars_layout.json ChampHP 条（UI.wad 1600×1200 源像素）
const find = (rects: number[][], k: number) => rects.find(r => Math.abs(r[2] - layoutW * k) < 0.01 && Math.abs(r[3] - layoutH * k) < 0.01);
const gaLine = fs.readFileSync('src/app/gameApp.ts', 'utf8').split('\n').find(l => /CFG\.id === 'map11' && wantTouchUi\(\)\) bars\.champScale = /.test(l)) ?? '';
const gameApp = Number(gaLine.match(/bars\.champScale = ([0-9.]+)/)?.[1]); const eff = gameApp;
check('gameApp.ts 峡谷手机 champScale = 0.54，且 bars.ts / healthbars.json 不再有 champScaleCap 上限', gameApp === 0.54 && CFG.champScaleCap === undefined && !fs.readFileSync('src/ui/bars.ts', 'utf8').includes('champK('), 'gameApp=' + gameApp + ' cap=' + CFG.champScaleCap);
const r6 = barW(gameApp); const b6 = find(r6, eff);
check('gameApp 设 champScale=' + gameApp + '：血条身宽 = 105 × ' + eff + ' = ' + (layoutW * eff).toFixed(1) + ' px，落在 A19 ±5 内（51.8–61.8）', !!b6 && b6[2] >= 51.8 && b6[2] <= 61.8, 'rect=' + JSON.stringify(b6) + '；A19 修前 105×0.6=63.0');
check('A19 目标 56.8：偏差 ≤ 1 px', !!b6 && Math.abs(b6[2] - 56.8) <= 1, 'w=' + b6?.[2]);
check('血条高 11×k ≈ 5.9 px（参考约 6）', !!b6 && Math.abs(b6[3] - 6) <= 0.6, 'h=' + b6?.[3]);
const r1 = barW(1); const b1 = find(r1, 1); check('桌面 / 大乱斗 champScale=1：不变（105×11）', !!b1, 'rect=' + JSON.stringify(b1));
const r0 = barW(null); check('未设 champScale（默认 1）：不变', !!find(r0, 1), 'n=' + r0.length);
const ra = barW(0.5); check('champScale=0.5：按 0.5 缩放（不被抬高）', !!find(ra, 0.5), '宽 ' + find(ra, 0.5)?.[2]);
const rm = barW(0.6, 'minion'); check('小兵血条不受 champScale 影响', rm.length > 0 && !find(rm, eff), 'n=' + rm.length);
finish('verify_hero_bar_width');
