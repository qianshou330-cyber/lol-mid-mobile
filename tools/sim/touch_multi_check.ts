/** 触控层多点触控回归（node + jsdom，无浏览器）：真实 World（ARAM 地图）+ 真实 TouchHud + 合成 PointerEvent。
 *  用法：JSDOM_DIR=<装了 jsdom 的目录> npx tsx tools/sim/touch_multi_check.ts
 *  只读模拟状态、不改模拟；判定用 spells[i].cd > 0（commit 立即设冷却）。 */
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { registerHooks } from 'node:module';
// 资源文件（png / svg / webp 等）在 vite 里是 URL 字符串；node 里一律给空串（只测逻辑，不渲染）
registerHooks({ load(url: string, ctx: any, next: any) { if (/\.(png|jpe?g|webp|svg|gif|mp3|ogg|wav|woff2?|ttf)(\?.*)?$/.test(url)) return { format: 'module', source: 'export default ""', shortCircuit: true }; return next(url, ctx); } });
const JD = process.env.JSDOM_DIR ?? '/tmp/r3touch';
const { JSDOM } = createRequire(JD + '/package.json')('jsdom');
const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { pretendToBeVisual: false, url: 'http://127.0.0.1/', pieces: undefined });
const win = dom.window as any; const g = globalThis as any;
for (const k of ['window', 'document', 'HTMLElement', 'Element', 'Node', 'Event', 'MouseEvent', 'getComputedStyle']) { try { g[k] = k === 'window' ? win : k === 'document' ? win.document : win[k]; } catch { Object.defineProperty(g, k, { value: win[k], configurable: true }); } }
Object.defineProperty(g, 'navigator', { value: win.navigator, configurable: true });
Object.defineProperty(win, 'innerWidth', { value: 852, configurable: true }); Object.defineProperty(win, 'innerHeight', { value: 393, configurable: true });
g.requestAnimationFrame = () => 0; win.requestAnimationFrame = () => 0; g.performance ??= win.performance;
g.__DEBUG_HOOKS__ = false; g.__SITE__ = false; g.__SITE_RIFT__ = false;
for (const k of ['location', 'history', 'Image', 'HTMLCanvasElement', 'HTMLImageElement', 'CustomEvent', 'KeyboardEvent', 'MutationObserver', 'DOMParser', 'XMLSerializer', 'Audio', 'screen', 'visualViewport', 'matchMedia']) { if (win[k] !== undefined && g[k] === undefined) try { g[k] = win[k]; } catch { Object.defineProperty(g, k, { value: win[k], configurable: true }); } }
g.localStorage = win.localStorage; g.sessionStorage = win.sessionStorage;
const PUB = 'assets_riot/public';
g.fetch = async (url: string) => { const p = PUB + url; const b = fs.readFileSync(p); return { ok: true, json: async () => JSON.parse(b.toString()), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; };

const { NavGrid } = await import('../../src/game/nav');
const { World } = await import('../../src/game/sim/world');
const { thinkChampion } = await import('../../src/game/sim/ai');
const { SPELLS, applyAramChampDef } = await import('../../src/game/sim/data');
const { loadShop } = await import('../../src/game/sim/shop');
const { execCommand } = await import('../../src/game/sim/commands');
const champs = (await import('../../config/champions.json')).default as any;
const maps = (await import('../../config/maps.json')).default as any;
const { mountTouchHud } = await import('../../src/ui/touch/touchHud');

const ver = JSON.parse(fs.readFileSync(PUB + '/riot/ddragon/current.json', 'utf8')).version;
const m = JSON.parse(fs.readFileSync(PUB + '/riot/map/map12/map.json', 'utf8')); const nb = fs.readFileSync(PUB + '/riot/map/map12/' + m.navgrid.file);
const N = m.navgrid.width * m.navgrid.height; const ab = nb.buffer.slice(nb.byteOffset, nb.byteOffset + nb.byteLength);
const nav = new NavGrid(m.navgrid, new Uint16Array(ab, m.navgrid.flagsOffset, N), new Float32Array(ab, m.navgrid.heightsOffset, N));
const rules = JSON.parse(fs.readFileSync(PUB + '/riot/rules/map12.json', 'utf8'));
const mk = (id: string) => { const c = champs.champions.find((x: any) => x.id === id); const dd = JSON.parse(fs.readFileSync(PUB + '/riot/ddragon/' + ver + '/data/zh_CN/champion/' + id + '.json', 'utf8')).data[id]; const r = JSON.parse(fs.readFileSync(PUB + '/riot/rules/champions/' + id + '.json', 'utf8')); return applyAramChampDef({ id, key: id.toLowerCase(), name: dd.name, dd: { ...dd, spells: dd.spells.map((s: any) => ({ ...s, image: '' })) }, rules: r, spells: SPELLS[id] ?? {}, ranged: dd.stats.attackrange > 300, skinRed: c?.red } as any); };
const w = new World(nav, rules, m.placements, maps.maps.map12.lanes.mid, 1);
w.shop = await loadShop(ver);
const P = w.addChampion(mk(process.env.CHAMP ?? 'Ezreal'), 100, 0); const E = w.addChampion(mk('Garen'), 200, 0);
w.configureSummoners(null);
P.controlled = true; P.manualLevel = true; P.invuln = true;
for (let i = 0; i < 12; i++) w.step(1 / 30, thinkChampion);
const reset = () => { P.spells.forEach(s => { s.rank = Math.max(1, s.rank); s.cd = 0; }); P.mp = P.maxMp; P.castLock = 0; P.path = []; P.dest = null; P.target = null; E.x = E.px = P.x + 500; E.z = E.pz = P.z + 300; };

const orders: string[] = [];
const host: any = new Proxy({
  world: () => w, player: () => P, recall() {}, toggleShop() {}, tip: (s: string) => { orders.push('tip:' + s); }, spellFail() {}, toggleCamLock() {}, phase: () => 'game', shopOpen: () => false, camLocked: () => true, panelOpen: () => false, scoreboardOpen: () => false,
  order: (t: string, a: any) => { orders.push(t); return execCommand(w, P, { tick: 0, seat: 0, seq: 0, type: t as any, args: a }); },
  ground: (px: number, py: number) => [(px - 426) * 10 + P.x, (py - 196) * 10 + P.z], screenOf: (x: number, z: number) => ({ x: 426 + (x - P.x) / 10, y: 196 + (z - P.z) / 10 }),
  targeting: { active: null as any, wantsIndicator: () => true, mouseAt() {}, cancel() { this.active = null; } }, sumAim: { show() {}, hide() {} }, uiButtonAt: () => false,
  minimap: new Proxy({}, { get: () => () => null }),
}, { get: (t: any, k: string) => (k in t ? t[k] : () => null) });
const hud: any = mountTouchHud(host);
hud.layout();
const doc = win.document as Document;
const q = (sel: string) => doc.querySelector(sel) as HTMLElement;
const Ctr = (e: HTMLElement) => ({ x: Number(e.dataset.cx), y: Number(e.dataset.cy) });
// jsdom 没有布局：取消圈的命中矩形按 place() 写进去的 dataset 补出来（取消区 = 圆）
const cancelEl = q('.tc-cancel'); const cc = Ctr(cancelEl), cr = Number(cancelEl.dataset.r);
cancelEl.getBoundingClientRect = () => ({ left: cc.x - cr, right: cc.x + cr, top: cc.y - cr, bottom: cc.y + cr, width: 2 * cr, height: 2 * cr, x: cc.x - cr, y: cc.y - cr, toJSON() {} } as DOMRect);
const SK = (s: string) => q('.tc-skill[data-slot=' + s + ']'); const joyZone = q('.tc-joyzone'); const atkBtn = q('.tc-atk');
const PE: any = win.PointerEvent ?? win.MouseEvent;
const fire = (type: string, target: Element, id: number, x: number, y: number) => { const e: any = new PE(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: id, pointerType: 'touch', isPrimary: id === 1 }); if (e.pointerId === undefined) { Object.defineProperty(e, 'pointerId', { value: id }); Object.defineProperty(e, 'pointerType', { value: 'touch' }); } target.dispatchEvent(e); };
const root = hud.root as HTMLElement;
const D = (id: number, el: HTMLElement, x: number, y: number) => fire('pointerdown', el, id, x, y), M = (id: number, x: number, y: number) => fire('pointermove', root, id, x, y), U = (id: number, x: number, y: number) => fire('pointerup', root, id, x, y);
const play = (sec: number) => { const n = Math.round(sec * 30); for (let i = 0; i < n; i++) { w.step(1 / 30, thinkChampion); /* 摇杆 30Hz 定时器：jsdom 里用真实时间太慢，直接手动 tick */ if (hud.joy) hud.joyTick(); } };
const cds = () => P.spells[0].cd; const joyPos = () => Ctr(hud.joyBase); void joyZone;
const results: { name: string; ok: boolean; detail: any }[] = [];
const rec = (name: string, ok: boolean, detail: any = {}) => { results.push({ name, ok, detail }); console.log((ok ? 'PASS ' : 'FAIL ') + name + ' ' + JSON.stringify(detail)); };
const rj = (e: HTMLElement) => Ctr(e);
const joyStart = { x: 120, y: 300 };
const dist = () => Math.hypot(P.x - x0, P.z - z0); let x0 = 0, z0 = 0;
const begin = () => { orders.length = 0; reset(); hud.log.length = 0; x0 = P.x; z0 = P.z; };
const joyPush = (dx: number) => { D(1, hud.joyZone, joyStart.x, joyStart.y); M(1, joyStart.x + dx, joyStart.y); };

// ---- case1：摇杆推着走 + 第二指拖 Q，Q 先松（摇杆还按着）
begin(); { const qc = rj(SK('Q')); joyPush(-45); play(0.4); const moved1 = dist(); D(2, SK('Q'), qc.x, qc.y); M(2, qc.x - 40, qc.y - 30); M(2, qc.x - 80, qc.y - 40); play(0.4); U(2, qc.x - 80, qc.y - 40); const cdAfter = cds(); play(0.2); const mv = dist(); U(1, joyStart.x - 45, joyStart.y); rec('case1 摇杆按着时 Q 先松 → 放出', cdAfter > 0, { cd: cdAfter, moved1: Math.round(moved1), movedTotal: Math.round(mv), log: hud.log.slice(-3), orders: orders.slice(-6) }); }
// ---- case2：摇杆先松，Q 后松
begin(); { const qc = rj(SK('Q')); joyPush(45); play(0.3); D(2, SK('Q'), qc.x, qc.y); M(2, qc.x - 70, qc.y - 30); play(0.2); U(1, joyStart.x + 45, joyStart.y); play(0.3); const mid = cds(); U(2, qc.x - 70, qc.y - 30); rec('case2 摇杆先松、Q 后松 → 放出', mid === 0 && cds() > 0, { cdBefore: mid, cd: cds(), log: hud.log.slice(-2) }); }
// ---- case3：摇杆 + Q 拖 + 第三指点普攻，Q 后松
begin(); { const qc = rj(SK('Q')), ac = rj(atkBtn); joyPush(45); play(0.2); D(2, SK('Q'), qc.x, qc.y); M(2, qc.x - 70, qc.y - 30); play(0.2); D(3, atkBtn, ac.x, ac.y); play(0.1); U(3, ac.x, ac.y); play(0.5); U(2, qc.x - 70, qc.y - 30); const c = cds(); U(1, joyStart.x + 45, joyStart.y); rec('case3 三指（摇杆 + 拖 Q + 点普攻）Q 松手 → 放出', c > 0, { cd: c, log: hud.log.slice(-4) }); }
// ---- 单指：点按 Q / 拖出松手 / 拖进取消区
begin(); { const qc = rj(SK('Q')); D(2, SK('Q'), qc.x, qc.y); U(2, qc.x, qc.y); rec('单指点按 Q → 放出', cds() > 0, { cd: cds(), log: hud.log.slice(-1) }); }
begin(); { const qc = rj(SK('Q')); D(2, SK('Q'), qc.x, qc.y); M(2, qc.x - 60, qc.y - 30); U(2, qc.x - 60, qc.y - 30); rec('单指拖出松手 → 放出', cds() > 0, { cd: cds(), log: hud.log.slice(-1) }); }
begin(); { const qc = rj(SK('Q')); D(2, SK('Q'), qc.x, qc.y); M(2, qc.x - 20, qc.y - 20); M(2, cc.x, cc.y); const hot = cancelEl.classList.contains('hot'); U(2, cc.x, cc.y); rec('单指拖进取消区松手 → 不放', hot && cds() === 0, { hot, cd: cds(), log: hud.log.slice(-1) }); }
begin(); { const qc = rj(SK('Q')); joyPush(-45); play(0.2); D(2, SK('Q'), qc.x, qc.y); M(2, qc.x - 20, qc.y - 20); M(2, cc.x, cc.y); U(2, cc.x, cc.y); const c = cds(); U(1, joyStart.x - 45, joyStart.y); rec('摇杆按着时 Q 拖进取消区松手 → 不放', c === 0, { cd: c, log: hud.log.slice(-2) }); }
begin(); { const qc = rj(SK('Q')); joyPush(-45); play(0.2); D(2, SK('Q'), qc.x, qc.y); M(2, qc.x - 60, qc.y - 30); hud.up({ pointerId: 2, clientX: qc.x, clientY: qc.y }, true); const c = cds(); U(1, joyStart.x - 45, joyStart.y); rec('Q 的 pointercancel → 不放，摇杆不受影响', c === 0, { cd: c }); }
const bad = results.filter(r => !r.ok).length; console.log('汇总：' + (results.length - bad) + '/' + results.length + ' 通过'); process.exit(bad ? 1 : 0);
