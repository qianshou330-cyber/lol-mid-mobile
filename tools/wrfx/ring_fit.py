#!/usr/bin/env python3
"""护盾外缘半径：官方 / 本方同一算法（第 10 轮）。
官方 lux_2.mp4 的旧读数 0.964 用的是人工标注圆心 (565,335)，圆心偏移会把环「抹宽」，半径虚高；
这里改为：金色像素（hue 30–62°、S>0.3、V>0.6，录屏再加「与盾前基准帧差 > 0.10」）按 3px 环计数，
在圆心 ±14px 内网格搜索使峰值环计数最大的圆心，读 峰值环半径 与 「计数 ≥ 峰值一半的最外一环」半径（环中心值，同官方算法）。
用法：ring_fit.py off <mp4 帧目录>   |   ring_fit.py cap <capdir> <scene_after> <ring: lux|ally>
"""
import sys, glob, json, numpy as np
from PIL import Image

def gold(a):
    a = a.astype(float) / 255; r, g, b = a[..., 0], a[..., 1], a[..., 2]
    mx = a.max(2); mn = a.min(2); d = mx - mn + 1e-9
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    s = d / (mx + 1e-9)
    return (h >= 30) & (h <= 62) & (s > 0.3) & (mx > 0.6)

def fit(m, cx0, cy0, sector=None, span=14, step=2, rmax=110):
    ys, xs = np.nonzero(m); best = None
    for cx in range(cx0 - span, cx0 + span + 1, step):
        for cy in range(cy0 - span, cy0 + span + 1, step):
            dx, dy = xs - cx, ys - cy
            sel = np.ones(len(xs), bool) if sector is None else sector(dx, dy)
            rr = np.hypot(dx, dy)[sel]
            h, _ = np.histogram(rr, bins=np.arange(0, rmax + 3, 3))
            sc = h.max()
            if best is None or sc > best[0]: best = (sc, cx, cy, h)
    sc, cx, cy, h = best
    pk = int(h.argmax()); half = [i for i in range(len(h)) if h[i] >= sc / 2]
    return dict(ctr=(cx, cy), peak=int(sc), peak_r=pk * 3 + 1.5, outer_half_r=max(half) * 3 + 1.5)

def cap(capdir, scene, frames=range(30, 70, 4)):
    base = np.asarray(Image.open(f'{capdir}/{scene}/00002.jpg').convert('RGB')).astype(float) / 255
    T = json.load(open(f'{capdir}/{scene}.json'))['trace'][0]
    px, py = T['p']['x'], T['p']['y']; ax, ay = T['ally']['x'], T['ally']['y']
    lux_sec = lambda dx, dy: (dx < 5) | (dy < -40)
    dar_sec = lambda dx, dy: (dx > -5) | (dy > 40)
    out = {'lux': [], 'ally': []}
    for f in frames:
        a = np.asarray(Image.open(f'{capdir}/{scene}/{f:05d}.jpg').convert('RGB'))
        m = gold(a) & (np.abs(a.astype(float) / 255 - base).max(2) > 0.10)
        m[:, 700:] = False; m[:40, :] = False
        out['lux'].append(fit(m, int(px), int(py - 34), lux_sec, span=26)); out['ally'].append(fit(m, int(ax + 12), int(ay - 34), dar_sec, span=30))
    return out

if __name__ == '__main__':
    if sys.argv[1] == 'cap':
        o = cap(sys.argv[2], sys.argv[3])
        for k, v in o.items():
            pr = [x['peak_r'] for x in v]; oh = [x['outer_half_r'] for x in v]; cs = [x['ctr'] for x in v]
            print(k, 'peak_r med', float(np.median(pr)), 'outer_half med', float(np.median(oh)), 'ctr med', [float(np.median([c[0] for c in cs])), float(np.median([c[1] for c in cs]))])
