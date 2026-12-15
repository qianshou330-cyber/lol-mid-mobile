"""polish：按英雄列出"检查了哪些贴图 / 修了哪些"。输入：polish/vfx/audit.json（改前状态的逐贴图审计）、
config/vfx_tex.json（现在的帧/混合/条带参数）、tools/data/vfx_polish_patch.py 的 PATCH（换贴图）。
输出 markdown 到 stdout。用法: python3 tools/data/vfx_fixlist.py <audit.json> > fixlist.md"""
import json, os, sys, importlib.util
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
audit = json.load(open(sys.argv[1]))
meta = json.load(open(os.path.join(ROOT, 'config/vfx_tex.json')))['tex']
src = open(os.path.join(ROOT, 'tools/data/vfx_polish_patch.py'), encoding='utf-8').read()
PATCH = eval(src[src.index('PATCH = [') + 8: src.index(']\nd = json') + 1])
patched = {(c, p): (v, why) for c, p, v, why in PATCH}
by = {}
for e in audit: by.setdefault(e['champ'], []).append(e)
out = ['# 白块 / 混合方式修复清单（逐英雄）', '',
       '改前渲染器：所有贴图一律加色混合、整张贴图当一个方形公告板画（图集/条带/遮罩都会变方块或白条）。',
       '改后：按原版 bin 的 texDiv/numFrames 切帧播放、按 blendMode 选混合、条带贴图（CameraTrail/Beam）画成沿运动方向的拖尾、'
       '加色粒子下垫一层暗底衬（雪地上不发白）；仍会出方块的贴图换成同英雄原版本来画在粒子上的贴图。', '',
       '图例：🔧=修了 ✔=检查无问题', '']
nfix = nchk = 0
for champ, es in by.items():
    rows = []; seen = set()
    for e in es:
        t = e['tex']; key = (e['where'], e['field'])
        if key in seen: continue
        seen.add(key); m = meta.get(t, {}); png = e['png'] or {}
        fixes = []
        pk = (champ, e['where'].replace('.vfx.', '.vfx.', 1)) if champ != '_shared' else None
        if pk in patched and e['field'] == 'tex':
            v, why = patched[pk]; fixes.append(f"换贴图/着色（{why}）")
        if m.get('frames') and not (e['ours'] or {}).get('frames'):
            fixes.append(f"图集 {m['frames'][0]}×{m['frames'][1]} 原来整张画 → 按帧播放（{m.get('anim')}）")
        if m.get('ribbon'):
            fixes.append('条带贴图原来当方形公告板 → 画成拖尾/朝运动方向的条')
        if m.get('blend') in ('alpha', 'premul'):
            fixes.append(f"混合方式 加色 → {'普通透明' if m['blend']=='alpha' else '预乘'}（原版 blendMode）")
        if png.get('alphaFlat') or m.get('opaque'):
            fixes.append('alpha 满幅不透明 → 暗底衬按亮度取形（否则底衬是一块暗方块）')
        dims = f"{png.get('w')}×{png.get('h')}" if png else '?'
        st = '🔧' if fixes else '✔'; nchk += 1; nfix += bool(fixes)
        rows.append(f"| {st} | {e['where']}.{e['field']} | `{t.split('/')[-1]}` {dims} | {'；'.join(fixes) or '—'} |")
    out += [f'## {champ}', '', '| | 位置 | 贴图 | 修复 |', '|---|---|---|---|'] + rows + ['']
extra = [f"- {c}.{p}：{why}" for (c, p), (v, why) in patched.items() if not any(e['champ'] == c and e['where'] == p for e in audit)]
out[6:6] = [f'合计检查 {nchk} 处贴图引用，修 {nfix} 处。', ''] + (['审计后新增的修补：'] + extra + [''] if extra else [])
print('\n'.join(out))
