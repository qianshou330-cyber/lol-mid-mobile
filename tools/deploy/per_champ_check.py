#!/usr/bin/env python3
"""部署第 ① 步：逐英雄 404 检查。
用法：python3 tools/deploy/per_champ_check.py <verify目录> <site目录> <输出.md>
1) 实测：verify/*.json 里每个英雄相关请求（路径里含英雄名，大小写不敏感）的状态码，统计请求数和非 200 个数
2) 静态：输出目录里该英雄的文件都在（单位模型两套皮肤、技能图标、头像、语音 / 音效银行、vfx 分片）
"""
import sys, json, os, glob, re
vd, site, out = sys.argv[1:4]
champs = [c['id'] for c in json.load(open('config/champions.json'))['champions']]
runs = {os.path.basename(p)[:-5]: json.load(open(p)) for p in sorted(glob.glob(vd + '/*.json')) if not os.path.basename(p).startswith('summary')}
files = set()
for dp, _, fs in os.walk(site):
    for n in fs: files.add(os.path.relpath(os.path.join(dp, n), site).lower())
rows = ['# 逐英雄 404 检查', '', '实测列：所有断网验证场景里，路径含该英雄名的请求数 / 其中状态不是 200/206 的个数 / 出现在哪些场景。静态列：输出目录里路径含该英雄名的文件数，以及单位目录、vfx 分片、语音、音效是否存在。', '',
        '| 英雄 | 实测请求 | 非 200 | 场景 | 输出目录文件数 | 单位皮肤目录 | vfx 分片 | vo_ | sfx_ |', '|---|---:|---:|---|---:|---|---|---|---|']
total_bad = 0
for c in champs:
    k = c.lower(); n = 0; bad = []; sc = []
    for name, r in runs.items():
        hit = {u: s for u, s in r['all'].items() if k in u.lower()}
        if hit: sc.append(name)
        n += len(hit); bad += [f'{u} {s}' for u, s in hit.items() if s not in (200, 206, 304)]
    total_bad += len(bad)
    fk = [f for f in files if k in f]
    skins = sorted({m.group(1) for f in fk for m in [re.match(rf'riot/units/{k}_skin(\d+)/', f)] if m})
    vfx = any(f == f'riot/vfx/champions/defs.{k}.json' for f in fk)
    vo = any(f.startswith(f'riot/audio/vo_{k}/') for f in fk); sfx = any(f.startswith(f'riot/audio/sfx_{k}/') for f in fk)
    rows.append(f"| {c} | {n} | {len(bad)} | {','.join(sc)} | {len(fk)} | {','.join(skins) or '无'} | {'有' if vfx else '无'} | {'有' if vo else '无'} | {'有' if sfx else '无'} |")
    for b in bad: rows.append(f'|  | ↳ {b} | | | | | | | |')
rows += ['', f'合计非 200：{total_bad}', '']
open(out, 'w').write('\n'.join(rows) + '\n'); print('\n'.join(rows))
