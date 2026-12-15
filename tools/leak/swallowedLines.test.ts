// r3 被吞代码修复：行尾 // 注释插在语句中间，把同一行后面的代码吞掉。三处：
//   src/ui/touch/mobileHud.ts：大乱斗手机「画质」「声音」按钮的 tap(this.tabQ / this.tabV, ...)（e3b81fd 引入，P1）
//   src/ui/touch/wrStyle.ts：底图交叉淡入时垫底那层 under.renderOrder = ic.mesh.renderOrder - 0.01（4c564ce 引入）
//   src/app/frontWR5.ts：教程页终点徽章的 el.tDust = new Dust(...)（7661f55 引入）
// 用 TypeScript 7 编译器 API 解析出 AST（注释不进 AST），断言这几处调用 / 赋值作为真实节点存在。
// 运行：npx tsx tools/leak/swallowedLines.test.ts [源码根目录，默认当前目录；可指向改前版本的工作树做对照]
import assert from 'node:assert/strict';
import * as path from 'node:path';
import { API } from 'typescript/unstable/sync';
import { isCallExpression, isPropertyAccessExpression, isBinaryExpression, isNewExpression, SyntaxKind } from 'typescript/unstable/ast';

const root = path.resolve(process.argv[2] ?? '.');
const api = new API();
let fail = 0;
const txt = (sf: any, n: any) => sf.text.slice(n.getStart(sf), n.end).replace(/\s+/g, ' ');

function load(rel: string) {
  const f = path.resolve(root, rel);
  const snap = api.updateSnapshot({ openFiles: [f] });
  const proj = snap.getDefaultProjectForFile(f);
  const sf: any = proj?.program.getSourceFile(f);
  assert.ok(sf, '解析不到文件：' + f);
  const nodes: any[] = [];
  const walk = (n: any) => { nodes.push(n); n.forEachChild(walk); };
  sf.forEachChild(walk);
  return { sf, nodes };
}
function check(name: string, ok: boolean, detail: string) {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${detail ? '：' + detail : ''}`);
  if (!ok) fail++;
}
// 调用 tap(this.<prop>, ...)，返回第二个实参的文本
function tapCalls(rel: string, prop: string) {
  const { sf, nodes } = load(rel);
  return nodes.filter(n => isCallExpression(n) && (n.expression as any)?.text === 'tap' && n.arguments.length >= 1
    && isPropertyAccessExpression(n.arguments[0]) && n.arguments[0].expression?.kind === SyntaxKind.ThisKeyword && n.arguments[0].name?.text === prop)
    .map(n => (n.arguments[1] ? txt(sf, n.arguments[1]) : ''));
}
try {
  for (const [prop, arg] of [['tabQ', "() => this.settings('q')"], ['tabV', "() => this.settings('v')"]] as const) {
    const got = tapCalls('src/ui/touch/mobileHud.ts', prop);
    check(`mobileHud：tap(this.${prop}, ...) 是真实调用`, got.includes(arg), got.length ? '实参 ' + got.join(' | ') : '找不到');
  }
  {
    const { sf, nodes } = load('src/ui/touch/wrStyle.ts');
    const got = nodes.filter(n => isBinaryExpression(n) && n.operatorToken?.kind === SyntaxKind.EqualsToken && txt(sf, n.left) === 'under.renderOrder').map(n => txt(sf, n.right));
    check('wrStyle：under.renderOrder = ... 是真实赋值', got.includes('ic.mesh.renderOrder - 0.01'), got.length ? '右值 ' + got.join(' | ') : '找不到');
  }
  {
    const { sf, nodes } = load('src/app/frontWR5.ts');
    const got = nodes.filter(n => isBinaryExpression(n) && n.operatorToken?.kind === SyntaxKind.EqualsToken && txt(sf, n.left) === 'el.tDust'
      && isNewExpression(n.right) && (n.right.expression as any)?.text === 'Dust').map(n => txt(sf, n));
    check('frontWR5：el.tDust = new Dust(...) 是真实赋值', got.length === 1, got.length ? got.join(' | ') : '找不到');
  }
} catch (e) {
  console.error('FAIL：' + (e instanceof Error ? e.message : String(e)));
  fail++;
} finally {
  api.close();
}
console.log(fail ? `swallowedLines: FAIL（${fail} 项）` : 'swallowedLines: PASS（3 处被吞代码都作为真实节点存在）');
process.exit(fail ? 1 : 0);
