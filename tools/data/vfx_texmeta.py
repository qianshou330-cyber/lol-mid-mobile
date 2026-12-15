"""polish：由原版发射器参数（_vfxbin_*.json）+ 贴图本身推出每张特效贴图的绘制方式，写 config/vfx_tex.json（只含贴图名和数值，不含 Riot 文件）：
  frames [列,行] + nf 帧数 + anim('random' 每粒子随机取一格 / 'life' 按寿命播完 / 数字=每秒帧数)  ← texDiv/numFrames/isRandomStartFrame/frameRate
  blend 'add' | 'alpha' | 'premul'  ← blendMode 0/4=加色(SRC_ALPHA,ONE)、1=普通透明、5=预乘；没写 blendMode 的按加色；贴图无 alpha 一律加色
  ribbon true  ← 原版只用在 CameraTrail/Beam/Trail 上，或贴图长宽比 ≥2.5 的条带：沿运动方向拉成带子画，不能当方形公告板
  flags：'mesh'(原版只贴在模型上，UV 不是给公告板的) / 'lookup'(颜色查找表/溶解/扭曲图，不是可见贴图) / 'strip-sprite'(条带被当方形粒子用)
用法: python3 tools/data/vfx_texmeta.py  （先跑 tools/fetch/fetch_vfxbins.py）"""
import json, os, re, collections
import numpy as np
from PIL import Image
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
import importlib.util
spec = importlib.util.spec_from_file_location('audit', os.path.join(ROOT, 'tools/data/vfx_audit.py'))
import sys; argv = sys.argv; sys.argv = [argv[0]]; import io, contextlib
with contextlib.redirect_stdout(io.StringIO()): A = importlib.util.module_from_spec(spec); spec.loader.exec_module(A)
sys.argv = argv
out = {}; flags = collections.defaultdict(list)
for r in A.rows:
    path = r['tex']; stem = path.split('/')[-1]; uses = A.bins.get(stem, []); p = r['png'] or {}
    m = out.setdefault(path, {})
    if uses:
        divs = collections.Counter(tuple(int(x) for x in u['texDiv']) for u in uses if u.get('texDiv') and min(u['texDiv']) >= 1 and max(u['texDiv']) >= 2)
        if divs:
            c, rr = divs.most_common(1)[0][0]; m['frames'] = [c, rr]
            nfs = [u['numFrames'] for u in uses if u.get('numFrames')]; m['nf'] = int(min(max(nfs), c * rr)) if nfs else c * rr
            fr = [u['frameRate'] for u in uses if u.get('frameRate')]
            m['anim'] = round(float(fr[0]), 1) if fr else ('random' if any(u.get('isRandomStartFrame') for u in uses) else 'life')
        bl = collections.Counter({0: 'add', 4: 'add', None: 'add', 1: 'alpha', 5: 'premul'}.get(u.get('blendMode'), 'add') for u in uses)
        m['blend'] = bl.most_common(1)[0][0]
        prims = {(u.get('primitive') or 'Quad').replace('VfxPrimitive', '') for u in uses}
        if prims and prims <= {'CameraTrail', 'Beam', 'Trail', 'CameraSegmentBeam', 'Arbitrary Trail', 'ArbitraryTrail'}: m['ribbon'] = True
        if prims and all('Mesh' in x for x in prims): flags['mesh'].append(path)
        cols = [u['birthColor'] for u in uses if isinstance(u.get('birthColor'), list)]
        if cols: m['binColor'] = '#%02x%02x%02x' % tuple(int(min(1, max(0, v)) * 255) for v in np.median(np.array(cols), 0)[:3])
        sc = [s for s in r['binScale'] if s]; 
        if sc: m['binSize'] = int(max(sc))
    if r['asColorTex'] or re.search(r'(distort|dissolve|erosion|_lut|colorramp|color-hold|_ramp|gradientmap|_nm$|normal)', stem): flags['lookup'].append(path)
    if p.get('alphaFlat'): m['blend'] = 'add'; m['opaque'] = True  # 无 alpha（黑底）：暗底衬用亮度当 alpha
    if p and max(p['w'], p['h']) / min(p['w'], p['h']) >= 2.5: m['ribbon'] = True
    if m.get('ribbon') and r['field'] == 'tex' and not r['where'].endswith('trail'): flags['strip-sprite'].append(f"{r['champ']}.{r['where']} {path}")
    if not uses: flags['no-bin-ref'].append(path)
json.dump({'_note': '由 tools/data/vfx_texmeta.py 从原版发射器参数推出（帧图集/混合方式/条带），src/render/vfx.ts 读取；spells.json 里同名字段优先。', 'tex': out}, open(os.path.join(ROOT, 'config/vfx_tex.json'), 'w'), indent=0, ensure_ascii=False)
for k, v in flags.items(): print('##', k, len(set(v))); [print('  ', x) for x in sorted(set(v))]
