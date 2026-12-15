#!/usr/bin/env python3
"""部署第 ① 步：瘦身结果的独立复核（与 slim_assets.py 内的逐文件校验分开再跑一遍）。
用法：python3 tools/deploy/compare_slim.py <manifest.json> <slim_stats.json> <site_dir> <out.json>
  gzip      解压后与原文件逐字节相同
  webp/png  解码后 RGBA 像素与原图逐像素相同、尺寸相同
  json-min  解析后与原 JSON 相等
  json-split 各分片 systems 合并后 + 索引其余字段 == 原 JSON
  font      站点里所有 JS / JSON / HTML 出现的字符，凡原字体有字形的，瘦身字体也都有
"""
import sys, json, gzip, io, os, collections
from PIL import Image
from fontTools.ttLib import TTFont
man, st, site, out = sys.argv[1:5]
man = json.load(open(man)); st = json.load(open(st))
src = {f['p']: man['sources'][f['src']] + '/' + f['p'] for f in man['files']}
SLIM = os.environ.get('SLIM', '/workspace/aram3d_assets_slim')
res = collections.Counter(); bad = []
split_groups = collections.defaultdict(list)
for f in st['files']:
    m = f['method']; a = src.get(f['p']); b = SLIM + '/' + f['out']
    try:
        if m == 'gzip':
            ok = gzip.decompress(open(b, 'rb').read()) == open(a, 'rb').read()
        elif m in ('webp', 'png'):
            A = Image.open(a).convert('RGBA'); B = Image.open(b).convert('RGBA')
            ok = A.size == B.size and A.tobytes() == B.tobytes()
        elif m == 'json-min':
            A = json.load(open(a, encoding='utf-8')); B = json.load(open(b, encoding='utf-8'))
            ok = A == B
            if not ok and f['p'].endswith('/assets.json'):
                # vfx 包的 assets.json：只允许 .png→.webp 的路径改写，且改写后的每个 webp 都真实存在
                d = os.path.dirname(b); webps = [x for x in json.dumps(B).split('"') if x.endswith('.webp')]
                ok = json.loads(json.dumps(B).replace('.webp"', '.png"')) == A and all(os.path.exists(os.path.join(d, w)) for w in webps)
                m = 'json-min(assets.json 仅 png→webp 改名)'
        elif m == 'json-split':
            split_groups[f['p']].append(b); continue
        elif m == 'copy':
            ok = os.path.getsize(a) == os.path.getsize(b)
        else:
            continue
    except Exception as e:
        ok = False; print('ERR', f['p'], e)
    res[(m, ok)] += 1
    if not ok: bad.append(f['p'])
for p, outs in split_groups.items():
    orig = json.load(open(src[p], encoding='utf-8'))
    idx = [o for o in outs if o.endswith('/' + os.path.basename(p))]
    merged = json.load(open(idx[0], encoding='utf-8')) if idx else {}
    parts = merged.pop('split', [])
    for o in outs:
        if o in idx: continue
        merged.setdefault('systems', {}).update(json.load(open(o, encoding='utf-8'))['systems'])
    ok = merged == orig and len(parts) == len(outs) - 1
    res[('json-split', ok)] += 1
    if not ok: bad.append(p)
# 字体覆盖
chars = set()
for dp, _, fs in os.walk(site):
    for n in fs:
        if n.endswith(('.js', '.json', '.html')):
            chars |= set(open(os.path.join(dp, n), encoding='utf-8', errors='ignore').read())
font = {}
for f in st['files']:
    if f['method'] != 'font': continue
    A = TTFont(src[f['p']], fontNumber=0).getBestCmap(); B = TTFont(SLIM + '/' + f['out'], fontNumber=0).getBestCmap()
    need = {c for c in chars if ord(c) in A}
    miss = sorted(c for c in need if ord(c) not in B)
    font[f['p']] = {'orig_glyph_chars': len(A), 'slim_glyph_chars': len(B), 'site_chars_in_orig': len(need), 'missing_in_slim': ''.join(miss)}
    res[('font', not miss)] += 1
    if miss: bad.append(f['p'])
r = {'counts': {f'{m}:{"ok" if ok else "BAD"}': n for (m, ok), n in sorted(res.items())}, 'bad': bad, 'font': font}
json.dump(r, open(out, 'w'), ensure_ascii=False, indent=1)
print(json.dumps(r, ensure_ascii=False, indent=1)[:3000])
