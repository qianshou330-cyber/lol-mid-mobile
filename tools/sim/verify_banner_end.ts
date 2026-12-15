/** round3 P2：进结算页清掉局内播报（node + jsdom，无浏览器）。真实 AnnouncementBanner + 真实 RiftAnnounce（DOM 播报层），不建 WebGL 节点。
 *  用法：JSDOM_DIR=<装了 jsdom 的目录> npx tsx tools/sim/verify_banner_end.ts */
import { registerHooks, createRequire } from 'node:module';
registerHooks({ load(url: string, ctx: any, next: any) { if (/\.(png|jpe?g|webp|svg|gif|mp3|ogg|wav|woff2?|ttf)(\?.*)?$/.test(url)) return { format: 'module', source: 'export default ""', shortCircuit: true }; return next(url, ctx); } });
const { JSDOM } = createRequire((process.env.JSDOM_DIR ?? '/tmp/r3touch') + '/package.json')('jsdom');
const win = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://127.0.0.1/' }).window as any; const g = globalThis as any;
for (const k of ['window', 'document', 'HTMLElement', 'Element', 'Node', 'Event', 'location', 'Image']) { try { g[k] = k === 'window' ? win : win[k] ?? win.document; } catch { Object.defineProperty(g, k, { value: win[k], configurable: true }); } }
g.document = win.document; Object.defineProperty(g, 'navigator', { value: win.navigator, configurable: true });
g.__DEBUG_HOOKS__ = false; g.__SITE__ = false; g.__SITE_RIFT__ = false;
const { AnnouncementBanner } = await import('../../src/ui/announcementBanner');
const { RiftAnnounce } = await import('../../src/ui/touch/riftAnnounce');
const results: { name: string; ok: boolean }[] = []; const check = (name: string, ok: boolean, d = '') => { results.push({ name, ok }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (d ? ' — ' + d : '')); };
const ban: any = new AnnouncementBanner({} as any); const dom = new RiftAnnounce(); ban.dom = dom;
const on = () => dom.root.classList.contains('on'); const txt = () => dom.root.textContent ?? '';
const SOLDIER = '我方将派出超级士兵!';
// 1) 局内：播报正常显示
ban.enqueue({ id: 'dampener:1', pri: 60, text: SOLDIER, style: 'text', ally: true }, 100); ban.update(100);
check('局内：播报排队后显示在播报层', on() && txt().includes(SOLDIER), 'on=' + on() + ' text=' + txt());
// 2) 队列里还有排着的
ban.enqueue({ id: 'x:1', pri: 50, text: '排队中的第二条', style: 'text', ally: true }, 100); ban.enqueue({ id: 'x:2', pri: 40, text: '排队中的第三条', style: 'text', ally: false }, 100);
check('清除前：队列里有排着的播报', ban.q.length === 2, 'q=' + ban.q.length);
// 3) 进结算：clear()
ban.clear();
check('进结算后：播报层隐藏（没有 .on）', !on());
check('进结算后：队列清空、当前播报清空', ban.q.length === 0 && ban.current === null, 'q=' + ban.q.length);
// 4) 结算页期间：不会再冒出来（update / enqueue / onEvents）
ban.update(101); ban.update(110); ban.enqueue({ id: 'late:1', pri: 99, text: '结算期间迟到的播报', style: 'text', ally: true }, 111); ban.update(112); ban.onEvents([{ t: 'kill' } as any], {} as any, {} as any);
check('结算页期间：update / 新入队 / 事件 都不再显示播报', !on() && ban.q.length === 0, 'on=' + on() + ' q=' + ban.q.length);
// 5) 新对局 reset() 后恢复正常
ban.reset(); ban.enqueue({ id: 'new:1', pri: 60, text: '新对局播报', style: 'text', ally: true }, 0); ban.update(0);
check('新对局 reset() 后播报恢复正常', on() && txt().includes('新对局播报'), 'text=' + txt());
const bad = results.filter(r => !r.ok).length; console.log('汇总：' + (results.length - bad) + '/' + results.length + ' 通过'); process.exit(bad ? 1 : 0);
