"""polish：特效贴图审计。对 config/spells.json 里每个 vfx 贴图（tex / trail）：
  - 原版用法：在 assets_riot/raw/_meta/_vfxbin_<champ>.json（tools/fetch/fetch_vfxbins.py 提取）里找同名贴图的发射器，
    取 texDiv(图集列×行)/numFrames/blendMode/primitive/birthColor/Color 峰值/birthScale0/粒子寿命；
  - 贴图本身：尺寸、alpha 分布、边缘亮度（边缘不透明且亮 = 当整张公告板画时会出"方块"）；
  - 我们的用法：所在英雄/技能/字段、frames、size、color、intensity。
输出 JSON（--json）和逐英雄表格（stdout，Markdown）。用法: python3 tools/data/vfx_audit.py [--json out.json]"""
import json, os, sys, glob, re
import numpy as np
from PIL import Image
ROOT = os.path.join(os.path.dirname(__file__), '../..'); META = os.path.join(ROOT, 'assets_riot/raw/_meta'); PNG = os.path.join(ROOT, 'assets_riot/public/riot/vfx')
spells = json.load(open(os.path.join(ROOT, 'config/spells.json')))
bins = {}
for f in glob.glob(os.path.join(META, '_vfxbin_*.json')):
    d = json.load(open(f))
    for sname, s in d['systems'].items():
        for e in s['emitters']:
            stem = os.path.splitext(os.path.basename(e['tex']))[0]
            if stem: bins.setdefault(stem, []).append(dict(e, system=s['name'].split('/')[-1], champ=d['champion']))
            if e.get('colorTex'): bins.setdefault('#colortex#' + os.path.splitext(os.path.basename(e['colorTex']))[0], []).append({'system': s['name']})
def png_stats(path):
    f = os.path.join(PNG, path + '.png')
    if not os.path.exists(f): return None
    im = np.asarray(Image.open(f).convert('RGBA')).astype(np.float32) / 255
    a = im[..., 3]; lum = im[..., :3].max(-1); h, w = a.shape; b = max(1, min(h, w) // 16)
    border = np.concatenate([x.ravel() for x in ((a * lum)[:b], (a * lum)[-b:], (a * lum)[:, :b], (a * lum)[:, -b:])])
    return {'w': w, 'h': h, 'alphaMean': round(float(a.mean()), 3), 'alphaFlat': bool(a.min() > 0.98), 'lumMean': round(float(lum.mean()), 3),
            'borderAL': round(float(border.mean()), 3), 'premulAL': round(float((a * lum).mean()), 3)}
def walk(o, at, out):
    if isinstance(o, dict):
        for k, v in o.items():
            if k in ('tex', 'trail') and isinstance(v, str): out.append((at, k, v, o))
            else: walk(v, at + [k], out)
rows = []
for champ, cfg in spells.items():
    if champ.startswith('_') and champ != '_shared': continue
    refs = []; walk(cfg, [], refs)
    for at, k, path, o in refs:
        stem = path.split('/')[-1]; uses = bins.get(stem, [])
        divs = sorted({tuple(u['texDiv']) for u in uses if u.get('texDiv') and max(u['texDiv']) >= 2}) ; blends = sorted({u.get('blendMode', 'default') for u in uses}, key=str)
        prims = sorted({(u.get('primitive') or 'Quad').replace('VfxPrimitive', '') for u in uses})
        rows.append({'champ': champ, 'where': '.'.join(at), 'field': k, 'tex': path, 'ours': {x: o.get(x) for x in ('size', 'frames', 'color', 'intensity', 'life', 'count')} if k == 'tex' else {},
                     'png': png_stats(path), 'binUses': len(uses), 'texDiv': divs, 'numFrames': sorted({u.get('numFrames') for u in uses if u.get('numFrames')}), 'blend': blends, 'prim': prims,
                     'asColorTex': ('#colortex#' + stem) in bins,
                     'binScale': sorted({round(max((u.get('birthScale0') or [0])[:2] if isinstance(u.get('birthScale0'), list) else [u.get('birthScale0') or 0]) * (max(u['scale0Peak'][:2]) if isinstance(u.get('scale0Peak'), list) else (u.get('scale0Peak') or 1))) for u in uses}),
                     'binColor': [u.get('birthColor') for u in uses][:3]})
if '--json' in sys.argv: json.dump(rows, open(sys.argv[sys.argv.index('--json') + 1], 'w'), indent=1, ensure_ascii=False)
for r in rows:
    p = r['png'] or {}
    print(f"| {r['champ']} | {r['where']}.{r['field']} | {r['tex'].split('/')[-1]} | {p.get('w')}x{p.get('h')} a̅={p.get('alphaMean')} edge={p.get('borderAL')} | ours frames={r['ours'].get('frames')} size={r['ours'].get('size')} | bin n={r['binUses']} div={r['texDiv']} nf={r['numFrames']} blend={r['blend']} prim={r['prim']} scale={r['binScale'][:4]} {'COLORTEX' if r['asColorTex'] else ''} |")
