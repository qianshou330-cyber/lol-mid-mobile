// r3 fps 修复：gameApp.ts 左上角 fps 文字不再更新——提交 8e2781b（= 1bbd2c2）把行尾注释「// r3 alloc_p2：…」插在了 H.time.set 和 H.fps.set 之间，
// 同一行后面的 H.fps.set(...) 被注释吞掉。本测试用 TypeScript 7 的编译器 API 解析 gameApp.ts 得到 AST，
// 断言 AST 里存在真正的 H.fps.set(...) 调用表达式（注释不进 AST，被注释吞掉时计数为 0）。
// 顺带用 AST 节点的前导 / 尾随注释范围列出本文件里「注释里还带着代码样子（调用 + 分号、for/if、赋值）」的注释，只打印，不断言。
// 运行：npx tsx tools/leak/fpsLineNotCommented.test.ts [gameApp.ts 路径，默认 src/app/gameApp.ts]
import assert from 'node:assert/strict';
import * as path from 'node:path';
import { API } from 'typescript/unstable/sync';
import { isCallExpression, isPropertyAccessExpression } from 'typescript/unstable/ast';
import * as S from 'typescript/unstable/ast/scanner';

const file = path.resolve(process.argv[2] ?? 'src/app/gameApp.ts');
const api = new API();
let code = 0;
try {
  const snap = api.updateSnapshot({ openFiles: [file] });
  const proj = snap.getDefaultProjectForFile(file);
  assert.ok(proj, '拿不到工程：' + file);
  const sf: any = proj!.program.getSourceFile(file);
  assert.ok(sf, '解析不到文件：' + file);
  const text: string = sf.text;
  const ls = S.computeLineStarts(text);
  const lineOf = (p: number) => { let lo = 0, hi = ls.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ls[m] <= p) lo = m; else hi = m - 1; } return lo + 1; };

  const calls: number[] = [];
  const comments = new Map<number, number>();
  const codeLike = (c: string) => (/[A-Za-z_$][\w$]*\s*\(/.test(c) && /;/.test(c)) || /\bfor\s*\(|\bif\s*\(/.test(c) || /[\w$\]\)]\s*=[^=][^]*;/.test(c);
  const visit = (n: any) => {
    if (isCallExpression(n) && isPropertyAccessExpression(n.expression)) {
      const e: any = n.expression;
      if (e.name?.text === 'set' && isPropertyAccessExpression(e.expression) && e.expression.name?.text === 'fps' && e.expression.expression?.text === 'H') calls.push(n.getStart(sf));
    }
    const s = n.getStart(sf);
    if (s > n.pos) S.forEachLeadingCommentRange(text, n.pos, (a: number, b: number) => { comments.set(a, b); });
    S.forEachTrailingCommentRange(text, n.end, (a: number, b: number) => { comments.set(a, b); });
    n.forEachChild(visit);
  };
  visit(sf);
  S.forEachLeadingCommentRange(text, sf.endOfFileToken.pos, (a: number, b: number) => { comments.set(a, b); });

  const fpsInComment = [...comments].filter(([a, b]) => text.slice(a, b).includes('H.fps.set(')).map(([a]) => lineOf(a));
  const suspicious = [...comments].filter(([a, b]) => codeLike(text.slice(a, b))).map(([a, b]) => `  ${path.relative(process.cwd(), file)}:${lineOf(a)}: ${text.slice(a, b).replace(/\n/g, ' ').slice(0, 200)}`);

  console.log(`AST 里真正的 H.fps.set( 调用：${calls.length} 处${calls.length ? '（第 ' + calls.map(lineOf).join('、') + ' 行）' : ''}；注释里出现 H.fps.set( 的注释：${fpsInComment.length} 处${fpsInComment.length ? '（第 ' + fpsInComment.join('、') + ' 行）' : ''}`);
  if (suspicious.length) console.log('注释里带代码样子的注释（仅列出，人工判断）：\n' + suspicious.join('\n'));
  assert.ok(calls.length >= 1, 'AST 里找不到 H.fps.set( 调用表达式：fps 文字的更新被注释吞掉了');
  console.log('PASS：H.fps.set(...) 是真正的调用表达式，没有被注释吞掉');
} catch (e) {
  console.error('FAIL：' + (e instanceof Error ? e.message : String(e)));
  code = 1;
} finally {
  api.close();
}
process.exit(code);
