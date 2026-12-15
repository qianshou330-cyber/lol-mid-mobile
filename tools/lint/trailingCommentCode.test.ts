// r3 扫描器 trailingCommentCode.ts 的测试。
// 1) 正样本：c6546d7 上已知的被吞代码（fps 的 H.fps.set、mobileHud 画质/声音按钮、wrStyle under.renderOrder、frontWR5 el.tDust、
//    plants.ts:120、spells.ts:154），用 git archive 导出 c6546d7 的 src 扫描，6 处都要抓到（白名单 2 处也要在命中里）。
// 2) 当前工作树 src：未白名单命中为 0，退出码 0。
// 3) 负样本：临时目录里写几段说明性注释（touchHud = null、stop()、qa=1 / 0、URL、a → b、整行注释掉的调用、注释里引用同一行前面的语句），都不应报。
// 4) 白名单失效提示：临时目录里放一份已修好的 plants.ts，应提示白名单项不再命中。
// 运行：npx tsx tools/lint/trailingCommentCode.test.ts
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname);
const root = path.resolve(here, '../..');
const scanner = path.join(here, 'trailingCommentCode.ts');
const tmp = fs.mkdtempSync(path.join(here, '.test_'));
let fail = 0;
const ok = (name: string, cond: boolean, detail = '') => { console.log(`${cond ? 'OK  ' : 'FAIL'} ${name}${detail ? '：' + detail : ''}`); if (!cond) fail++; };
function run(args: string[], extra: string[] = []) {
  const r = spawnSync('npx', ['tsx', scanner, ...args, '--all', ...extra], { cwd: root, encoding: 'utf8' });
  return { code: r.status ?? -1, out: (r.stdout ?? '') + (r.stderr ?? '') };
}
const hitLines = (out: string) => out.split('\n').filter(l => /^src\/.*行尾注释里有被吞的代码/.test(l) || /^白名单 src\//.test(l)).map(l => /^(?:白名单 )?(src\/[^:]+):(\d+)/.exec(l)).filter(Boolean).map(m => m![1] + ':' + m![2]);
try {
  // 1) 正样本
  const base = path.join(tmp, 'c6546d7');
  fs.mkdirSync(base);
  const tar = execFileSync('git', ['archive', 'c6546d7', 'src'], { cwd: root, maxBuffer: 1 << 28 });
  execFileSync('tar', ['-x', '-C', base], { input: tar });
  const pos = run([path.join(base, 'src')]);
  const got = hitLines(pos.out);
  const want = ['src/app/gameApp.ts:1249', 'src/ui/touch/mobileHud.ts:104', 'src/ui/touch/wrStyle.ts:414', 'src/app/frontWR5.ts:380', 'src/game/sim/plants.ts:120', 'src/game/sim/spells.ts:154'];
  for (const w of want) ok(`正样本 c6546d7 ${w} 被抓到`, got.includes(w));
  ok('正样本 c6546d7 没有多余命中', got.length === want.length, `命中 ${got.length} 处：${got.join('、')}`);
  ok('正样本扫描退出码 1', pos.code === 1, 'rc=' + pos.code);

  // 2) 当前树
  const cur = run(['src']);
  const curHits = cur.out.split('\n').filter(l => /^src\/.*行尾注释里有被吞的代码/.test(l));
  ok('当前 src 未白名单命中为 0 且退出码 0', cur.code === 0 && curHits.length === 0, `rc=${cur.code}；` + cur.out.trim().split('\n').pop());

  // 3) 负样本
  const neg = path.join(tmp, 'neg', 'src');
  fs.mkdirSync(neg, { recursive: true });
  fs.writeFileSync(path.join(neg, 'neg.ts'), [
    "const a = 1; // 手机版：桌面 touchHud = null",
    "const b = 2; // 跟随弹体的系统一直发射到 stop()",
    "// 淡入淡出（0.25s）；截图脚本直接 qa=1 / 0",
    "const c = 3; // 见 https://example.com/a/b?x=1; 说明",
    "const d = 4; // 流程 a → b; 然后结束",
    "// push(ng + hf(j), j);",
    "const base = f(x); // 否则沿用 angle const base = f(x);",
    "const e = 5; /* 块注释里的代码 g(); h = 1; */",
    "const s = '// 字符串里的 foo(); bar = 2;';",
    "const t = `模板 ${s} // 不是注释 baz();`;",
    "const u = 6; // 原 playerControls：J / cancel()",
    '',
  ].join('\n'));
  const ng = run([neg]);
  ok('负样本 11 行说明 / 字符串 / 模板 / 整行注释都不报', ng.code === 0 && hitLines(ng.out).length === 0, ng.out.trim().split('\n').filter(l => l.includes('被吞')).join(' | ') || 'rc=' + ng.code);

  // 4) 白名单失效提示
  const wl = path.join(tmp, 'wl', 'src', 'game', 'sim');
  fs.mkdirSync(wl, { recursive: true });
  fs.writeFileSync(path.join(wl, 'plants.ts'), 'const w = 1; // 已修好\n');
  // candidate4：仓库白名单已清空（plants.ts:120 / spells.ts:154 已修），这里用临时白名单文件（--allow=）验证「失效提示」功能仍有效
  const allowTmp = path.join(tmp, 'allow.json');
  fs.writeFileSync(allowTmp, JSON.stringify([{ file: 'src/game/sim/plants.ts', line: 120, contains: 'for (const o of w.units)', reason: 'test', owner: 'test' }]));
  const wr = run([path.join(tmp, 'wl', 'src')], ['--allow=' + allowTmp]);
  ok('白名单项不再命中时给出提示', wr.out.includes('白名单项已不再命中') && wr.out.includes('plants.ts:120'), wr.out.trim().split('\n').filter(l => l.includes('白名单')).join(' | '));
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(fail ? `trailingCommentCode.test: FAIL（${fail} 项）` : 'trailingCommentCode.test: PASS');
process.exit(fail ? 1 : 0);
