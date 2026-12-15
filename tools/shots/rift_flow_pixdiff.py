#!/usr/bin/env python3
# T-32：两组截图逐像素对比（改前 base / 改后 flow），可选每张图的屏蔽矩形（实时播放的视频区域）。
# 用法：python3 tools/shots/rift_flow_pixdiff.py <shots目录> <标签A> <标签B> [masks.json]   输出 JSON：每张 diff 像素数（屏蔽外）
import sys, glob, os, json
from PIL import Image, ImageChops, ImageDraw
root, a, b = sys.argv[1:4]; masks = json.load(open(sys.argv[4])) if len(sys.argv) > 4 and os.path.exists(sys.argv[4]) else {}
out = {}
for fa in sorted(glob.glob(f'{root}/{a}_*.png')):
    n = os.path.basename(fa)[len(a) + 1:]; fb = f'{root}/{b}_{n}'
    if not os.path.exists(fb): out[n] = 'B 缺图'; continue
    A = Image.open(fa).convert('RGB'); B = Image.open(fb).convert('RGB')
    if A.size != B.size: out[n] = f'尺寸不同 {A.size} {B.size}'; continue
    df = ImageChops.difference(A, B).convert('L').point(lambda v: 255 if v else 0)
    m = masks.get(n.rsplit('.', 1)[0], [])
    if m:
        d = ImageDraw.Draw(df)
        for r in m: d.rectangle((r[0], r[1], r[0] + r[2], r[1] + r[3]), fill=0)
    px = sum(1 for v in df.getdata() if v); out[n] = {'diff_px': px, 'bbox': df.getbbox(), 'masked': m}
print(json.dumps(out, ensure_ascii=False))
