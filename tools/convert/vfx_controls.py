"""gap #7 操作反馈 vfx 包（controls）：原版右键移动落点 Shared/Particles/Cursor_Moveto → 运行时 JSON（vfx_parse.py 同一套字段）。
来源：CDragon 导出的 shared bin（assets_riot/raw/cdragon/shared.cdtb.bin.json，只读），系统定义 + 子系统；
依赖贴图 / 网格按原路径从 Global.wad 拉到 .gap_assets/controls_feedback/raw（不进 git）。
另外拉技能指示器用的全局贴图（shared bin 条目 {fb25811b}：CircularRangeIndicator / ConicRangeIndicator / 直线 base·target / aoe 等）。
输出：.gap_assets/public/riot/vfx/controls/defs.json、report.json；之后跑 npx tsx tools/convert/vfx_controls_assets.ts 转贴图 / 网格。
用法: /tmp/gapvenv/bin/python tools/convert/vfx_controls.py（研究环境 python 也行，只用标准库）"""
import sys, os, json, subprocess
sys.path.insert(0, os.path.dirname(__file__))
import vfx_parse as VP
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
SHARED = os.path.join(ROOT, 'assets_riot/raw/cdragon/shared.cdtb.bin.json')
RAW = os.path.join(ROOT, '.gap_assets/controls_feedback/raw')
PUB = os.path.join(ROOT, '.gap_assets/public/riot/vfx/controls')
WADFETCH = os.environ.get('WADFETCH', '/tmp/aram3d_gap/wadfetch2.py'); MANIFEST = '/workspace/aram3d/research/riot_cdn/game.manifest'
PY = os.environ.get('WADPY', sys.executable)
SYSTEMS = ['Shared/Particles/Cursor_Moveto']
TARGETER_TABLE = '{fb25811b}'  # 全局指示器贴图表（字段名部分未反查出来，按贴图名对应）

os.makedirs(PUB, exist_ok=True); os.makedirs(RAW, exist_ok=True)
D = json.load(open(SHARED))
out = {'structures': {}, 'systems': {}, 'assets': {'tex': {}, 'scb': {}, 'skinned': []}}
todo = list(SYSTEMS); seen = set()
while todo:
    p = todo.pop()
    if p in seen: continue
    seen.add(p); v = D.get(p)
    if not v: print('MISSING system', p); continue
    s = VP.system(p, v); out['systems'][p] = s
    for e in s['emitters']:
        for cid in (e.get('children') or {}).get('ids', []):
            ck = cid.get('effectKey') or cid.get('effectName')
            if ck and ck in D: todo.append(ck)
tt = {k: v for k, v in D[TARGETER_TABLE].items() if k != '__type'}
need = sorted({x.lower() for x in VP.TEXS} | {x.lower() for x in VP.MESHES} | {v.lower() for v in tt.values()})
miss = [x for x in need if not os.path.exists(os.path.join(RAW, x))]
if miss:
    r = subprocess.run([PY, WADFETCH, MANIFEST, 'Global.wad.client', 'get', *miss, '--out', RAW], capture_output=True, text=True); print(r.stdout[-2000:], r.stderr[-1000:])
for p in sorted(VP.TEXS): out['assets']['tex'][p.lower()] = os.path.exists(os.path.join(RAW, p.lower()))
for p in sorted(VP.MESHES): out['assets']['scb'][p.lower()] = os.path.exists(os.path.join(RAW, p.lower()))
out['targeterTextures'] = {k: v.lower() for k, v in tt.items()}
json.dump(out, open(os.path.join(PUB, 'defs.json'), 'w'), indent=1)
rep = {'systems': list(out['systems']), 'tex': out['assets']['tex'], 'scb': out['assets']['scb'], 'targeter': {k: (v, os.path.exists(os.path.join(RAW, v))) for k, v in out['targeterTextures'].items()},
       'groundLayer': {p: [(e.get('name'), e.get('isGroundLayer')) for e in s['emitters']] for p, s in out['systems'].items()}}
json.dump(rep, open(os.path.join(PUB, 'report.json'), 'w'), indent=1, ensure_ascii=False); print(json.dumps(rep, indent=1, ensure_ascii=False))
