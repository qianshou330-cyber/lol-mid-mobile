#!/usr/bin/env python3
"""gaps B9 第 2 阶段：CommunityDragon 寻路遮罩图（navmeshmask{mountain,infernal}.png，512×512，白 = 可走）→ 按导航格取样。
用法：python3 tools/convert/navmask_sample.py   （读 .gap_assets/public/riot/map/map11/srx/navmask/*.png，写同目录 *.cells.json；不进 git）
坐标对齐：遮罩图第 0 行 = z 小端（不翻转），x ∈ [X0, X0+SX]、z ∈ [Z0, Z0+SZ]；用基础导航格的墙（全图）做标定，网格搜索对齐参数和阈值，
取「遮罩墙 = 导航墙」一致率最高的一组（山脉、炼狱遮罩各自搜，结果写进 cells.json 的 align）。每个导航格取格内 3×3 采样点的平均灰度（0–255）。
需要 numpy + Pillow（本机已有，不装包）。"""
import json, sys, numpy as np
from PIL import Image
R = sys.argv[1] if len(sys.argv) > 1 else '.'
m = json.load(open(f'{R}/assets_riot/public/riot/map/map11/map.json'))['navgrid']
NW, NH, CS = m['width'], m['height'], m['cellSize']; mn = m['min']
b = open(f'{R}/assets_riot/public/riot/map/map11/{m["file"]}', 'rb').read()
flags = np.frombuffer(b, dtype=np.uint16, count=NW * NH, offset=m['flagsOffset']).reshape(NH, NW); wall = (flags & 2) > 0
D = f'{R}/.gap_assets/public/riot/map/map11/srx/navmask'
off = (np.arange(3) + 0.5) / 3 * CS
def sample(img, x0, sx, z0, sz):
    H, W = img.shape; acc = np.zeros((NH, NW), np.float32)
    for ox in off:
        for oz in off:
            X = mn[0] + np.arange(NW) * CS + ox; Z = mn[2] + np.arange(NH) * CS + oz
            u = np.clip(np.floor((X - x0) / sx * W).astype(int), 0, W - 1); v = np.clip(np.floor((Z - z0) / sz * H).astype(int), 0, H - 1)
            acc += img[v][:, u]
    return acc / 9
for name in ['navmeshmaskmountain', 'navmeshmaskinfernal']:
    img = np.asarray(Image.open(f'{D}/{name}.png').convert('L')).astype(np.float32)
    best = None
    for sx in range(14740, 14881, 20):
        for sz in range(14760, 14901, 20):
            for x0 in range(-60, 61, 10):
                for z0 in range(-20, 101, 10):
                    s = sample(img, x0, sx, z0, sz)
                    for th in (32, 48, 64):
                        a = float(((s < th) == wall).mean())
                        if not best or a > best[0]: best = (a, sx, sz, x0, z0, th)
    a, sx, sz, x0, z0, th = best; s = sample(img, x0, sx, z0, sz)
    mw = s < th; tp = int((mw & wall).sum()); fp = int((mw & ~wall).sum()); fn = int((~mw & wall).sum())
    out = {'format': 'aram3d-navmask-cells@1', 'source': f'{name}.png', 'size': list(img.shape[::-1]), 'navgrid': {'width': NW, 'height': NH, 'cellSize': CS},
           'align': {'x0': x0, 'sx': sx, 'z0': z0, 'sz': sz, 'threshold': th, 'flipZ': False, 'agreeWithBaseNav': round(a, 4), 'wallPrecision': round(tp / (tp + fp), 3), 'wallRecall': round(tp / (tp + fn), 3)},
           'cells': [int(round(v)) for v in s.reshape(-1)]}
    json.dump(out, open(f'{D}/{name}.cells.json', 'w'))
    print(name, json.dumps(out['align'], ensure_ascii=False))
