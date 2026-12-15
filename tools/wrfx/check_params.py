#!/usr/bin/env python3
"""第七轮自检：wrfx 代码里读的时间线参数在 timelines/*.json 里都存在，且每个参数都带 src 来源标注。
用法：python3 tools/wrfx/check_params.py"""
import json, re, glob, sys, os
root = os.path.join(os.path.dirname(__file__), '..', '..', 'src', 'render', 'wrfx')
code = open(os.path.join(root, 'index.ts'), encoding='utf8').read()
tls = {os.path.basename(f)[:-5]: json.load(open(f, encoding='utf8')) for f in glob.glob(os.path.join(root, 'timelines', '*.json'))}
allkeys = {k for t in tls.values() for k in t.get('params', {})}
used = set(re.findall(r"\b(?:num|vec|arr|curve|rgb|col)\(\s*[A-Za-z_.]+\s*,\s*'([A-Za-z0-9_]+)'", code))
bad = 0
for k in sorted(used):
    if k not in allkeys: print('代码读了但时间线里没有：', k); bad += 1
for n, t in tls.items():
    for k, p in t.get('params', {}).items():
        if not isinstance(p, dict) or not p.get('src'): print('缺 src：', n, k); bad += 1
print(f'参数自检：代码引用 {len(used)} 个键，时间线 {len(tls)} 个文件 {len(allkeys)} 个参数，问题 {bad}')
sys.exit(1 if bad else 0)
