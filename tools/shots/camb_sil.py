# T-33 镜头 B：剪影高度。python3 tools/shots/camb_sil.py <shots/camb 目录> <TAG> <dist...> → 每个距离英雄 / 小兵模型像素包围盒（CSS px，截图 DPR 3 ÷ 3）
# 做法：<TAG>_camb_<d>.png 与 <TAG>_camb_<d>_nohero.png（只隐藏英雄模型）逐像素相减，差 > 24 的像素当模型，取最大连通块的包围盒（去掉远处粒子 / 动画噪点）
import sys, json
import numpy as np
from PIL import Image
from scipy import ndimage
D, tag, *ds = sys.argv[1:]; out = {}
for d in ds:
    a = np.asarray(Image.open(f'{D}/{tag}_camb_{d}.png').convert('RGB')).astype(int); r = {}
    for k in ['hero', 'minion']:
        b = np.asarray(Image.open(f'{D}/{tag}_camb_{d}_no{k}.png').convert('RGB')).astype(int)
        m = np.abs(a - b).max(axis=2) > 24; lab, n = ndimage.label(ndimage.binary_closing(m, iterations=3))
        if not n: r[k] = None; continue
        sz = ndimage.sum(m, lab, range(1, n + 1)); i = int(np.argmax(sz)) + 1; ys, xs = np.where(lab == i); s = a.shape[1] / 852
        r[k] = {'h_css': round((ys.max() - ys.min() + 1) / s, 1), 'w_css': round((xs.max() - xs.min() + 1) / s, 1), 'box_css': [round(xs.min() / s), round(ys.min() / s), round(xs.max() / s), round(ys.max() / s)]}
    out[d] = r
print(json.dumps(out, ensure_ascii=False))
