// M5.2 峡谷对局录屏：开场 → 三路对线（上 / 中 / 下各一段，镜头跟兵线交战点）→ 快进到第一座防御塔快被推掉，实时录它倒下 →
// 快进到第一座水晶枢纽 → 快进到门牙塔 / 水晶，录到胜利演出。逐帧步进（30fps = 实时），每段在左上角加中文字幕（时间来自对局时钟）。
// 用法：npx tsx tools/shots/m5_2_video.ts [输出目录] [端口=4231] [玩家英雄=Ezreal] [分路=bot]
import { chromium, type Page } from 'playwright-core';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const OUT = process.argv[2] ?? '/workspace/share/aram3d/M5/M5.2'; const PORT = process.argv[3] ?? '4231';
const CH = process.argv[4] ?? 'Ezreal', ROLE = process.argv[5] ?? 'bot';
const TMP = '/tmp/m5/video_frames'; rmSync(TMP, { recursive: true, force: true }); mkdirSync(TMP, { recursive: true }); mkdirSync(`${OUT}/screens`, { recursive: true });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const p: Page = await b.newPage({ viewport: { width: 1280, height: 720 } });
const log: string[] = [];
p.on('pageerror', e => { log.push('pageerror ' + e.message); console.log('[pageerror]', e.message); });
await p.goto(`http://127.0.0.1:${PORT}/game.html?map=map11&capture=1&champ=${CH}&role=${ROLE}&autoplay&fog=0`);
await p.waitForFunction(() => (window as any).__game, null, { timeout: 600000 }); await p.evaluate(() => (window as any).__game.ready);
const G = (c: string) => p.evaluate(async c => { const G = (window as any).__game; return await eval(c); }, c);
let f = 0; const segs: { a: number; b: number; text: string }[] = [];
const rec = async () => { await p.screenshot({ path: `${TMP}/${String(f++).padStart(5, '0')}.jpg`, type: 'jpeg', quality: 88 }); };
const step = async (n = 1, follow?: string) => { for (let i = 0; i < n; i++) { if (follow && i % 15 === 0) await G(follow); await G('G.step(1/30)'); await rec(); } };
const clock = async () => { const t = await G('G.world.time'); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`; };
const seg = async (text: string, fn: () => Promise<void>) => { const a = f; const t = await clock(); await fn(); segs.push({ a, b: f - 1, text: `${text}（${t}）` }); log.push(`${t} ${text} frames ${a}-${f - 1}`); console.log(t, text); };
const LANE_CAM = (L: string) => `(() => { const w = G.world; const ms = w.units.filter(u => u.alive && u.kind === 'minion' && u.laneName === '${L}'); let best = null, bd = 1e9;
  for (const a of ms) if (a.team === 100) for (const c of ms) if (c.team === 200) { const d = Math.hypot(a.x - c.x, a.z - c.z); if (d < bd) { bd = d; best = [(a.x + c.x) / 2, (a.z + c.z) / 2]; } }
  if (!best) { const cs = w.champions().filter(u => u.alive && u.ai.lane === '${L}'); if (cs.length) best = [cs[0].x, cs[0].z]; }
  if (best) { G.cam.locked = false; G.lookAt(best[0], best[1]); } })()`;
const AT = (id: string) => `(() => { const u = G.world.units.find(u => u.id === ${id}); if (u) { G.cam.locked = false; G.lookAt(u.x, u.z); } })()`;
const ffUntil = async (cond: string, maxSec: number) => { for (let s = 0; s < maxSec; s += 5) { if (await G(cond) || await G('!!G.world.winner')) return true; await G('G.ff(5)'); } return false; };
const LANES: Record<string, string> = { top: '上路', mid: '中路', bot: '下路', base: '基地' };

await G('G.idle()');
await seg('开局 · 泉水', async () => { await G('G.cam.locked = true'); await step(60); });
await G('G.ff(70)'); await G('G.idle()');
for (const L of ['top', 'mid', 'bot']) await seg(`对线 · ${LANES[L]}`, async () => { await G(LANE_CAM(L)); await G('G.idle()'); await step(240, LANE_CAM(L)); });
await p.screenshot({ path: `${OUT}/screens/video_laning_bot.png` });
// 推塔：快进到任一座防御塔血量 < 22%，实时录到它倒下
const near = (kind: string, pct: number) => `G.world.units.find(u => u.alive && u.isStructure && u.kind === '${kind}' && u.sub !== 'shrine' && u.hp / u.maxHp < ${pct})?.id ?? null`;
const recDeath = async (kind: string, pct: number, label: string, maxSec: number) => {
  if (!(await ffUntil(`${near(kind, pct)} !== null`, maxSec))) { log.push(`没等到 ${label}`); return; }
  const id = await G(near(kind, pct)); if (id === null) return;
  const info = await G(`(() => { const u = G.world.units.find(u => u.id === ${id}); return [u.team, u.sub, u.laneName]; })()`);
  const name = `${info[0] === 100 ? '蓝方' : '红方'}${LANES[info[2]] ?? ''}${kind === 'turret' ? ({ outer: '一塔', inner: '二塔', inhibitor: '高地塔', nexus: '门牙塔' } as any)[info[1]] : kind === 'inhibitor' ? '水晶枢纽' : '水晶'}`;
  await G(AT(String(id))); await G('G.idle()');
  await seg(`${label} · ${name}`, async () => { for (let i = 0; i < 30 * 40 && await G(`!!G.world.units.find(u => u.id === ${id} && u.alive)`); i++) await step(1, i % 30 === 0 ? AT(String(id)) : undefined); await step(kind === 'nexus' ? 30 * 9 : 30 * 4); });
  await p.screenshot({ path: `${OUT}/screens/video_${kind}_down.png` });
};
await recDeath('turret', 0.22, '推塔', 40 * 60);
await recDeath('inhibitor', 0.3, '推水晶枢纽', 40 * 60);
const winnerBefore = await G('G.world.winner');
if (!winnerBefore) await recDeath('nexus', 0.35, '推水晶', 50 * 60);
log.push('end ' + await G('JSON.stringify(G.info())'));
await b.close();
// 合成：每段左上角字幕
const font = '/workspace/aram3d/assets_riot/public/riot/fonts/notosanscjk-regular.ttf';
const vf = segs.map(s => `drawtext=fontfile=${font}:text='${s.text.replace(/[:']/g, m => '\\' + m)}':x=24:y=96:fontsize=26:fontcolor=0xf0e6d2:box=1:boxcolor=0x010a13@0.6:boxborderw=10:enable='between(n,${s.a},${s.b})'`).join(',');
execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '30', '-i', `${TMP}/%05d.jpg`, '-vf', vf || 'null', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', `${OUT}/rift_laning_push.mp4`]);
writeFileSync(`${OUT}/rift_video_log.txt`, log.join('\n') + `\nframes ${f}\n`); console.log(log.join('\n'));
