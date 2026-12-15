// 部署第 ① 步：核对 Opus 转码后 Chrome decodeAudioData 的结果与原 Vorbis 对齐（时长、开头没有多出的静音 / 错位）。
// 用法：npx tsx tools/deploy/opus_check.ts <slim_stats.json> [抽样数]  → 打印每个样本的时长差与最佳对齐偏移（采样点，48 kHz 上下文）
import { chromium } from 'playwright-core';
import { readFileSync, writeFileSync } from 'node:fs';
const st = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const N = Number(process.argv[3] ?? 40);
const man = JSON.parse(readFileSync(process.env.MANIFEST ?? '/workspace/share/aram3d/deploy/1_assets_build/manifest.json', 'utf8'));
const srcOf = new Map<string, string>(man.files.map((f: any) => [f.p, man.sources[f.src] + '/' + f.p]));
const opus = st.files.filter((f: any) => f.method === 'opus');
const pick = opus.filter((_: any, i: number) => i % Math.max(1, Math.floor(opus.length / N)) === 0).slice(0, N);
const SLIM = process.env.SLIM ?? '/workspace/aram3d_assets_slim';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
const p = await b.newPage();
await p.route('http://check.local/**', r => { const u = new URL(r.request().url()); const f = decodeURIComponent(u.pathname.slice(1)); r.fulfill({ body: readFileSync(f), contentType: 'audio/ogg' }); });
await p.goto('http://check.local/' + encodeURIComponent(SLIM + '/' + pick[0].out)).catch(() => {});
const rows: any[] = [];
for (const f of pick) {
  const a = '/' + srcOf.get(f.p)!, o = '/' + SLIM + '/' + f.out;
  const r = await p.evaluate(`(async () => { const a = ${JSON.stringify(a)}, o = ${JSON.stringify(o)};
    const ctx = new OfflineAudioContext(1, 1, 48000);
    const dec = async (u) => ctx.decodeAudioData(await (await fetch('http://check.local' + u.split('/').map(encodeURIComponent).join('/'))).arrayBuffer());
    const A = await dec(a), O = await dec(o);
    const x = A.getChannelData(0), y = O.getChannelData(0);
    // 在 ±400 采样内找相关性最大的偏移
    let best = 0, bestC = -1; const n = Math.min(x.length, y.length, 48000);
    for (let d = -400; d <= 400; d += 1) { let c = 0, ex = 0, ey = 0; for (let i = 500; i < n - 500; i += 3) { const u = x[i], v = y[i + d] ?? 0; c += u * v; ex += u * u; ey += v * v; } const cc = c / Math.sqrt(ex * ey + 1e-12); if (cc > bestC) { bestC = cc; best = d; } }
    let peak = 0; for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
    let tail = 0; for (let i = x.length; i < y.length; i++) tail = Math.max(tail, Math.abs(y[i]));
    return { lenA: A.length, lenO: O.length, chA: A.numberOfChannels, chO: O.numberOfChannels, offset: best, corr: +bestC.toFixed(4), peak: +peak.toFixed(3), tailPeak: +tail.toFixed(4) };
  })()`) as any;
  rows.push({ p: f.p, ...r }); console.log(f.p, JSON.stringify(r));
}
const off = rows.map(r => r.offset), dl = rows.map(r => r.lenO - r.lenA);
console.log('样本', rows.length, '偏移(采样) min/max', Math.min(...off), Math.max(...off), '长度差 min/max', Math.min(...dl), Math.max(...dl), '多出尾部最大幅度', Math.max(...rows.map(r => r.tailPeak)), '最低相关', Math.min(...rows.filter(r => r.peak > 0.01).map(r => r.corr)));
if (process.env.OUT) writeFileSync(process.env.OUT, JSON.stringify({ rows, offsetMin: Math.min(...off), offsetMax: Math.max(...off), lenDiffMin: Math.min(...dl), lenDiffMax: Math.max(...dl), maxTailPeak: Math.max(...rows.map(r => r.tailPeak)) }, null, 1));
await b.close();
