# M2c：两组截图逐像素对比。用法：python3 m2c_pixdiff.py <目录> <标签A> <标签B> [前缀=desktop]
# 另报 outside_video：去掉大厅匹配面板那块循环视频（470,84)-(810,176)（webm 按真实时间播放，改动前自己跑两次也不同）之后的差异像素数
import sys, glob, os, json
from PIL import Image, ImageChops
d, a, b = sys.argv[1:4]; pre = sys.argv[4] if len(sys.argv) > 4 else 'desktop'
out = {}
for fa in sorted(glob.glob(f'{d}/{pre}_{a}_*.png')):
    n = os.path.basename(fa)[len(f'{pre}_{a}_'):]; fb = f'{d}/{pre}_{b}_{n}'
    if not os.path.exists(fb): out[n] = 'B 缺图'; continue
    A = Image.open(fa).convert('RGB'); B = Image.open(fb).convert('RGB')
    if A.size != B.size: out[n] = f'尺寸不同 {A.size} {B.size}'; continue
    df = ImageChops.difference(A, B); bbox = df.getbbox(); px = sum(1 for p in df.get_flattened_data() if p != (0, 0, 0)) if bbox else 0
    ov = 0
    if bbox:
        W, H = df.size; d = df.load()
        for y in range(bbox[1], bbox[3]):
            for x in range(bbox[0], bbox[2]):
                if d[x, y] != (0, 0, 0) and not (470 <= x < 810 and 84 <= y < 176): ov += 1
    out[n] = {'diff_px': px, 'bbox': bbox, 'outside_video': ov}
print(json.dumps(out, ensure_ascii=False, indent=1))
