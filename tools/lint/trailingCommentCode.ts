// r3 扫描器：找出「行尾 // 注释后面还跟着代码」被注释吞掉的情况（fps 文字、手机画质/声音按钮等 6 处都是这样引入的）。
// 做法：用 TypeScript 7 编译器 API 解析每个文件得到 AST，从各节点的前导 / 尾随注释范围收集注释（注释位置由解析器给出，字符串、模板串、正则里的 // 不会误当注释）。
// 对每条 // 注释，从注释里每个「前面是空白、以 ASCII 标识符或 { 开头」的位置切开，把后半段当作 TS 解析：
//   - 后半段能解析成 ≥1 条完整语句且没有语法错误；
//   - 后半段里有调用、赋值 / 声明、for/while/if/return/throw 等语句之一；
//   - 片段里至少有一个 ; 或 }（被吞的语句以 ; 或 } 结束）；「桌面 touchHud = null」「一直发射到 stop()」这类说明不算；
//   - 每条语句本身像代码：表达式语句须以 ; 或 } 结束，或是调用 / 赋值 / 自增；声明、for、if 等结构语句直接算；
//   - 整行都是注释的不算（有意注释掉的代码）；注释里重复写出同一行注释前面已有语句的不算（说明里引用代码）。
// 取满足条件的最早切点，报出 文件:行号 和被吞片段。纯说明文字、URL、a → b 这类不会被当成语句。
// 白名单：tools/lint/trailingCommentCode.allow.json（已知、别人正在修的命中）；白名单项不再命中时提示删除。
// 运行：npx tsx tools/lint/trailingCommentCode.ts [目录或文件...]（默认 src，递归 .ts/.tsx）[--all]（连白名单项一起列出）
// 退出码：有未白名单的命中 → 1；否则 0。
import * as fs from 'node:fs';
import * as path from 'node:path';
import { API } from 'typescript/unstable/sync';
import * as S from 'typescript/unstable/ast/scanner';
import { SyntaxKind } from 'typescript/unstable/ast';

const args = process.argv.slice(2);
const showAll = args.includes('--all');
const roots = args.filter(a => !a.startsWith('--'));
if (!roots.length) roots.push('src');
const here = path.dirname(new URL(import.meta.url).pathname);
const allowArg = args.find(a => a.startsWith('--allow='));
const allowFile = allowArg ? path.resolve(allowArg.slice(8)) : path.join(here, 'trailingCommentCode.allow.json');

type Allow = { file: string; line: number; contains: string; reason: string; owner: string };
const allow: Allow[] = fs.existsSync(allowFile) ? JSON.parse(fs.readFileSync(allowFile, 'utf8')) : [];

function listFiles(p: string, out: string[]) {
  const st = fs.statSync(p);
  if (st.isDirectory()) { for (const e of fs.readdirSync(p).sort()) if (e !== 'node_modules') listFiles(path.join(p, e), out); }
  else if (/\.(tsx?|mts|cts|m?js|cjs)$/.test(p) && !/\.d\.[mc]?ts$/.test(p)) out.push(path.resolve(p));
}
// 报告和白名单用相对仓库根（src 的上一级）的路径，扫描别的目录（如导出的旧版本）也能对上白名单
const repoRel = (f: string) => { const i = f.lastIndexOf('/src/'); return i >= 0 ? f.slice(i + 1) : path.relative(process.cwd(), f); };
const files: string[] = [];
for (const r of roots) listFiles(r, files);

const api = new API();
const fragDir = fs.mkdtempSync(path.join(here, '.frag_'));
let fragSeq = 0;

function parseFragment(code: string): any | null {
  // TS 7 的 API 会按路径缓存文件内容，同一个路径改写后再解析拿到的还是旧内容，所以每段用一个新文件名
  const f = path.join(fragDir, `frag_${++fragSeq}.ts`);
  fs.writeFileSync(f, code);
  try {
    const snap = api.updateSnapshot({ openFiles: [f] });
    const proj = snap.getDefaultProjectForFile(f);
    if (!proj) return null;
    const diags = proj.program.getSyntacticDiagnostics(f);
    if (diags && diags.length) return null;
    return proj.program.getSourceFile(f) ?? null;
  } finally { try { fs.unlinkSync(f); } catch {} }
}

const STRUCT = new Set<number>([SyntaxKind.VariableStatement, SyntaxKind.ForStatement, SyntaxKind.ForOfStatement, SyntaxKind.ForInStatement,
  SyntaxKind.WhileStatement, SyntaxKind.DoStatement, SyntaxKind.IfStatement, SyntaxKind.ReturnStatement, SyntaxKind.ThrowStatement,
  SyntaxKind.Block, SyntaxKind.SwitchStatement, SyntaxKind.TryStatement, SyntaxKind.FunctionDeclaration, SyntaxKind.BreakStatement, SyntaxKind.ContinueStatement]);

function containsKind(n: any, pred: (k: number) => boolean): boolean {
  if (pred(n.kind)) return true;
  let hit = false;
  n.forEachChild((c: any) => { if (!hit && containsKind(c, pred)) hit = true; });
  return hit;
}
const isAssign = (n: any) => n.kind === SyntaxKind.BinaryExpression && n.operatorToken && n.operatorToken.kind >= SyntaxKind.FirstAssignment && n.operatorToken.kind <= SyntaxKind.LastAssignment;

function statementOk(st: any, code: string): boolean {
  if (STRUCT.has(st.kind)) return true;
  if (st.kind !== SyntaxKind.ExpressionStatement) return false;
  const t = code.slice(st.getStart(), st.end).trimEnd();
  if (t.endsWith(';') || t.endsWith('}')) return true;
  const e = st.expression;
  return e.kind === SyntaxKind.CallExpression || isAssign(e) || e.kind === SyntaxKind.PrefixUnaryExpression || e.kind === SyntaxKind.PostfixUnaryExpression;
}

function swallowed(body: string): string | null {
  // body：// 之后的注释内容
  for (let i = 0; i < body.length; i++) {
    if (i > 0 && !/\s/.test(body[i - 1])) continue;
    if (!/[A-Za-z_${]/.test(body[i])) continue;
    const frag = body.slice(i).trim();
    if (!/[;}]/.test(frag)) continue; // 被吞的代码至少有一条以 ; 或 } 结束的语句；「touchHud = null」「stop()」这类说明文字不算
    const sf = parseFragment(frag + '\n');
    if (!sf || !sf.statements.length) continue;
    const sts: any[] = [...sf.statements];
    if (!sts.every(s => statementOk(s, frag + '\n'))) continue;
    const interesting = containsKind(sf, k => k === SyntaxKind.CallExpression || k === SyntaxKind.NewExpression || k === SyntaxKind.VariableStatement)
      || sts.some(s => STRUCT.has(s.kind)) || (() => { let a = false; const w = (n: any) => { if (isAssign(n)) a = true; n.forEachChild(w); }; sf.forEachChild(w); return a; })();
    if (!interesting) continue;
    return frag;
  }
  return null;
}

type Hit = { file: string; line: number; frag: string; comment: string };
const hits: Hit[] = [];
try {
  for (const f of files) {
    const snap = api.updateSnapshot({ openFiles: [f] });
    const sf: any = snap.getDefaultProjectForFile(f)?.program.getSourceFile(f);
    if (!sf) { console.error('解析不到：' + f); continue; }
    const text: string = sf.text;
    const ls = S.computeLineStarts(text);
    const lineOf = (p: number) => { let lo = 0, hi = ls.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ls[m] <= p) lo = m; else hi = m - 1; } return lo + 1; };
    const comments = new Map<number, number>();
    const visit = (n: any) => {
      const s = n.getStart(sf);
      if (s > n.pos) S.forEachLeadingCommentRange(text, n.pos, (a: number, b: number) => { comments.set(a, b); });
      S.forEachTrailingCommentRange(text, n.end, (a: number, b: number) => { comments.set(a, b); });
      n.forEachChild(visit);
    };
    visit(sf);
    S.forEachLeadingCommentRange(text, sf.endOfFileToken.pos, (a: number, b: number) => { comments.set(a, b); });
    for (const [a, b] of [...comments].sort((x, y) => x[0] - y[0])) {
      if (text[a + 1] !== '/') continue; // 只看 // 注释
      const body = text.slice(a + 2, b);
      let frag = swallowed(body);
      // 整行都是注释：是有意注释掉的代码或说明，不是「行尾注释吞掉后面的代码」
      if (frag && text.slice(ls[lineOf(a) - 1], a).trim() === '') frag = null;
      // 注释里重复写出了同一行注释前面已有的语句：是说明里引用代码，不是被吞
      if (frag && text.slice(ls[lineOf(a) - 1], a).replace(/\s+/g, '').includes(frag.replace(/\s+/g, ''))) frag = null;
      if (frag) hits.push({ file: repoRel(f), line: lineOf(a), frag, comment: body.trim() });
    }
  }
} finally {
  try { fs.rmSync(fragDir, { recursive: true, force: true }); } catch {}
  api.close();
}

const used = new Set<number>();
let bad = 0;
for (const h of hits) {
  const ai = allow.findIndex((w, i) => !used.has(i) && w.file === h.file && w.line === h.line && h.frag.includes(w.contains));
  if (ai >= 0) { used.add(ai); if (showAll) console.log(`白名单 ${h.file}:${h.line}: ${h.frag}  （${allow[ai].reason}；负责人：${allow[ai].owner}）`); continue; }
  bad++;
  console.log(`${h.file}:${h.line}: 行尾注释里有被吞的代码 → ${h.frag}`);
}
const scanned = new Set(files.map(repoRel));
allow.forEach((w, i) => { if (!used.has(i) && scanned.has(w.file)) console.log(`提示：白名单项已不再命中，可删除 → ${w.file}:${w.line}（${w.contains}）`); });
console.log(`trailingCommentCode：扫描 ${files.length} 个文件，命中 ${hits.length} 处，其中白名单 ${used.size} 处，未白名单 ${bad} 处`);
process.exit(bad ? 1 : 0);
