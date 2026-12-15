// T-32：大乱斗前端「不退化」自动检查。同一套固定种子操作分别在改前（BASE 端口，master）和改后（FLOW 端口，gap/ui_flow）跑，逐像素比，期望差异 = 0。
// 用法：BASE=4268 FLOW=4269 [OUT=<目录>] npx tsx tools/shots/aram_front_pixdiff.ts
//  手机横屏（i16l 852×393）：大乱斗 登录 / 大厅 / 匹配中 / 对局确认 / 选英雄 / 加载；桌面 1280×720：大乱斗 大厅、峡谷 大厅（桌面峡谷也不该变）。
//  匹配中那张的循环视频按真实时间播放（改前自己跑两次也不同），屏蔽视频所在矩形，屏蔽区写进日志。
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { session, sleep, GUEST_INIT } from './rift_flow_lib';
const BASE = process.env.BASE ?? '4268', FLOW = process.env.FLOW ?? '4269';
const OUT = process.env.OUT ?? '/workspace/share/aram3d/gaps/rift_online/ui_flow_clone/impl';
const D = `${OUT}/aram_diff`; mkdirSync(D, { recursive: true }); mkdirSync(`${OUT}/logs`, { recursive: true });
const masks: Record<string, number[][]> = {};
async function mobile(port: string, tag: string) {
  const S = await session('i16l', `http://127.0.0.1:${port}/game.html?touch=1&s3tc=0&map=map12&capture=1&seed=1`); const { e, p, G, step, tapText, tapBtn, settle } = S;
  const shot = async (n: string) => { await settle(); await p.screenshot({ timeout: 180000, path: `${D}/${tag}_m_${n}.png` }); };
  await G('G.ready'); await step(10); await shot('01_login');
  await tapText('游客'); await step(20); await shot('02_lobby');
  await tapText('寻找对局'); await step(45);
  const v = await G('(() => { const b = G.flow.H.lobby.q.vid; const [x, y] = G.ui.uiToClient(b.rect.x, b.rect.y); const s = G.ui.frame?.s ?? 1; return [Math.floor(x) - 1, Math.floor(y) - 1, Math.ceil(b.rect.w * s) + 2, Math.ceil(b.rect.h * s) + 2]; })()'); masks.m_03_queue = [v];
  await shot('03_queue');
  for (let i = 0; i < 2000 && (await G('G.flow.stage')) !== 'ready'; i++) await step(1);
  await step(20); masks.m_04_ready = [v]; await shot('04_ready');
  await tapBtn('G.flow.H.lobby.rc.accept');
  for (let i = 0; i < 3000 && !(await G('G.flow.stage === "select" && !!G.flow.H.sel')); i++) { await step(1); if (i % 30 === 0) await sleep(30); }
  await step(30); await shot('05_select');
  for (let i = 0; i < 6000 && (await G('G.flow.stage')) !== 'loading'; i++) { await step(1); if (i % 60 === 0) await sleep(20); }
  await step(5);
  // 加载页的进度条 / 百分比 / 状态字 / 转圈按真实加载进度变（改前自己跑两次也不同）：屏蔽这些节点所在矩形
  masks.m_06_loading = await G(`(() => { const H = G.flow.H.load, s = G.ui.frame?.s ?? 1; const R = (x, y, w, h) => { const [a, b] = G.ui.uiToClient(x, y); return [Math.floor(a) - 2, Math.floor(b) - 2, Math.ceil(w * s) + 4, Math.ceil(h * s) + 4]; };
    const out = []; for (const c of H.cards ?? []) { out.push(R(c.x, c.y - 1, c.w, 6)); out.push(R(c.pct.x - 44, c.pct.y, 48, 20)); }
    if (H.status) out.push(R(H.status.x - 120, H.status.y, 124, 20)); if (H.dash) out.push(R(H.dash.rect.x, H.dash.rect.y, H.dash.rect.w, H.dash.rect.h)); return out; })()`);
  await shot('06_loading');
  const errs = e.errors; await e.b.close(); return errs;
}
async function desktop(port: string, tag: string) {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const errs: string[] = [];
  for (const map of ['map12', 'map11']) {
    const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
    await ctx.addInitScript('globalThis.__name = (f) => f; { let s = 12345; Math.random = () => ((s = (s * 16807) % 2147483647) / 2147483647); }');
    await ctx.addInitScript(GUEST_INIT); const p = await ctx.newPage(); p.on('pageerror', x => errs.push(String(x)));
    await p.route('**/*', r => new URL(r.request().url()).hostname === '127.0.0.1' || r.request().url().startsWith('data:') || r.request().url().startsWith('blob:') ? r.continue() : r.abort());
    await p.goto(`http://127.0.0.1:${port}/game.html?s3tc=0&map=${map}&capture=1&seed=1`, { timeout: 600000 }); await p.waitForFunction('!!window.__game', null, { timeout: 600000 });
    const G = (c: string) => p.evaluate(`(async () => { const G = window.__game; return ${c}; })()`) as Promise<any>;
    await G('G.ready'); await G('(G.flow.guest(), 0)'); for (let i = 0; i < 20; i++) await G('(G.step(1/30), 0)');
    for (let i = 0; i < 6; i++) { await G('(G.step(0), G.ui.idle?.())'); await sleep(120); }
    await p.screenshot({ timeout: 180000, path: `${D}/${tag}_d_${map}_lobby.png` }); await ctx.close();
  }
  await b.close(); return errs;
}
const res: any = { base: BASE, flow: FLOW, at: new Date().toString() };
for (const [port, tag] of [[BASE, 'base'], [FLOW, 'flow']]) { res[`${tag}_errors`] = [...await mobile(port, tag), ...await desktop(port, tag)]; }
// 截图是设备像素（DPR 3），屏蔽矩形是 CSS 像素：按 DPR 换算
const dpr = 3; for (const k of Object.keys(masks)) masks[k] = masks[k].map(r => r.map(v => v * dpr));
writeFileSync(`${D}/masks.json`, JSON.stringify(masks));
res.diff = JSON.parse(execFileSync('python3', ['tools/shots/rift_flow_pixdiff.py', D, 'base', 'flow', `${D}/masks.json`]).toString());
res.pass = Object.values(res.diff).every((d: any) => typeof d === 'object' && d.diff_px === 0);
writeFileSync(`${OUT}/logs/aram_pixdiff.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res.diff), '\n总结：', res.pass ? '大乱斗像素差异 = 0（通过）' : '有差异（不通过）');
