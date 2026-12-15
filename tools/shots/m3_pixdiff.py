#!/usr/bin/env python3
# 手机版 M3：两组桌面截图逐像素对比（m2c_pixdiff.py 的修正版：原脚本循环里把目录变量 d 覆盖成了像素访问对象，第一张有差异的图之后都会报「B 缺图」）。
# 用法：python3 m3_pixdiff.py <目录> <标签A> <标签B> [前缀=desktop]
# outside_video：去掉大厅匹配面板那块循环视频 (470,84)-(810,176)（webm 按真实时间播放，改动前自己跑两次也不同）之后的差异像素数
import sys, glob, os, json
from PIL import Image, ImageChops
root, a, b = sys.argv[1:4]; pre = sys.argv[4] if len(sys.argv) > 4 else 'desktop'
out = {}
for fa in sorted(glob.glob(f'{root}/{pre}_{a}_*.png')):
    n = os.path.basename(fa)[len(f'{pre}_{a}_'):]; fb = f'{root}/{pre}_{b}_{n}'
    if not os.path.exists(fb): out[n] = 'B 缺图'; continue
    A = Image.open(fa).convert('RGB'); B = Image.open(fb).convert('RGB')
    if A.size != B.size: out[n] = f'尺寸不同 {A.size} {B.size}'; continue
    df = ImageChops.difference(A, B); bbox = df.getbbox(); px = ov = 0
    if bbox:
        pix = df.load()
        for y in range(bbox[1], bbox[3]):
            for x in range(bbox[0], bbox[2]):
                if pix[x, y] != (0, 0, 0):
                    px += 1
                    if not (470 <= x < 810 and 84 <= y < 176): ov += 1
    out[n] = {'diff_px': px, 'bbox': bbox, 'outside_video': ov}
print(json.dumps(out, ensure_ascii=False))
