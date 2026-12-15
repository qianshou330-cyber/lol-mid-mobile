#!/usr/bin/env python3
# 第 11 轮：水晶 / 泉水、营地 / 龙坑 两个元素的差异按原因拆开（和 element_diff.py 同一套阈值和掩膜）。
# 用法：python3 tools/rift_hud/icon_breakdown.py <我方截图> [输出 json]
# 每个元素的差异像素分成：
#   底图透出 = 掩膜内、图标区域（我方 ∪ 参考的图标像素，外扩 2~3 设备像素）以外的差异；
#   位置 = 图标区域内，整体平移（±3 设备像素内取最优）就能消掉的那部分；
#   形状/描边 = 图标区域内平移后仍有差，且只有一边是图标像素（轮廓、缺口、粗细不同）；
#   颜色 = 图标区域内平移后仍有差，但两边都是图标像素（渐变 / 明暗 / 色相）。
# 参考图只按路径读，不进 git。
import json, sys, numpy as np
from PIL import Image
from scipy import ndimage as ndi
REF = '/workspace/share/aram3d/gaps/rift_hud/ref_wildrift/wr_minimap_ref.png'; LM = '/workspace/share/aram3d/gaps/rift_hud/wildrift/misalign_r6.json'
ours = np.array(Image.open(sys.argv[1]).convert('RGB')).astype(int)
ref = np.array(Image.open(REF).convert('RGB').resize((2556, 1179), Image.LANCZOS)).astype(int)
lm = json.load(open(LM)); P = 12
# 先到先得：头像环 / 小兵点 / 塔 的掩膜先占走像素（和 element_diff.py 的 ELEMS 顺序一致），再算水晶和营地
Hh, Ww = 600, 960; K = 3.282
yy, xx = np.mgrid[0:Hh, 0:Ww] / 3.0
rect = lambda x, y, w, h: (xx >= x) & (xx < x + w) & (yy >= y) & (yy < y + h)
circ = lambda cx, cy, r: (xx - cx) ** 2 + (yy - cy) ** 2 <= r * r
CHs = [(225, 52.5, 8.2), (249.5, 70, 7.2), (401.5, 206.5, 7.2), (561, 394.5, 7.2), (575.5, 417, 7.2), (387.5, 251, 7.2), (418.5, 367.5, 7.2), (526, 421.5, 7.2), (551.5, 434.5, 7.2)]
MINs = [(207.5, 260), (207.5, 270), (208, 279.5), (208, 290.5), (337, 299), (330, 306.5), (323.5, 313), (316.5, 320), (347, 429.5), (358, 429.5), (368, 429.5), (377, 429.5)]
claimed = np.zeros((Hh, Ww), bool); TOWER_FIRST = True
for x, y, r in CHs: claimed |= circ(x / K, y / K, r)
for x, y in MINs: claimed |= circ(x / K, y / K, 2.0)
claimed_t = claimed.copy()
for r in lm:
    if r['group'] == '塔': x, y = r['ref']; claimed_t |= rect(x - 4.75, y - 5.75, 9.5, 11.5)
mmbox = rect(57.9, 4.6, 131.6, 131.6)
FREE = np.zeros(ours.shape[:2], bool); FREE[:Hh, :Ww] = mmbox & ~claimed_t
FREE_T = np.zeros(ours.shape[:2], bool); FREE_T[:Hh, :Ww] = mmbox & ~claimed
def pad(a): return np.pad(a, ((P, P), (P, P), (0, 0)))
O, R = pad(ours), pad(ref)
def sat(a): return (a.max(2) - a.min(2)) > 45
def orange(a): return (a[..., 0] > 150) & (a[..., 1] > 80) & (a[..., 2] < 90)
def lightgray(a): return (a.mean(2) > 115) & ((a.max(2) - a.min(2)) < 25)
def dark(a): return a.mean(2) < 40
def run(groups, w, h, iconfn, dil, free=None):
    FR = FREE if free is None else free
    tot = dict(底图透出=0, 位置=0, 形状描边=0, 颜色=0); per = []
    covered = np.zeros(ours.shape[:2], bool)
    for r in lm:
        if r['group'] not in groups: continue
        x, y = r['ref']; X, Y = int(round(x * 3)), int(round(y * 3)); hw, hh = int(w * 3 / 2), int(h * 3 / 2)
        ys, xs = slice(Y - hh, Y + hh), slice(X - hw, X + hw)
        m = np.zeros(ours.shape[:2], bool); m[ys, xs] = True; m &= FR & ~covered; covered |= m   # 重叠区只算一次（先到先得）
        a, b = ours, ref; D = (np.abs(a - b).max(2) > 40) & m
        ia, ib = iconfn(a), iconfn(b); icon = ndi.binary_dilation((ia | ib) & m, iterations=dil) & m
        d_out = (D & ~icon).sum(); d_in = (D & icon).sum()
        best = (d_in, 0, 0)
        Pm = np.pad(m & icon, P); 
        for dy in range(-3, 4):
            for dx in range(-3, 4):
                sh = O[Y - hh + P + dy:Y + hh + P + dy, X - hw + P + dx:X + hw + P + dx]; rf = R[Y - hh + P:Y + hh + P, X - hw + P:X + hw + P]
                ic = (m & icon)[Y - hh:Y + hh, X - hw:X + hw]
                d = ((np.abs(sh - rf).max(2) > 40) & ic).sum()
                if d < best[0]: best = (int(d), dx, dy)
        pos = int(d_in - best[0]); rest = D & icon
        both = rest & ia & ib; col = int(both.sum() * best[0] / max(1, d_in)); shape = int(best[0] - col)
        per.append(dict(zh=r['zh'], diff=int(D.sum()), 底图透出=int(d_out), 位置=pos, 形状描边=shape, 颜色=col, best_shift=[best[1], best[2]]))
        tot['底图透出'] += int(d_out); tot['位置'] += pos; tot['形状描边'] += shape; tot['颜色'] += col
    return tot, per
res = {}
res['水晶 / 泉水'] = run({'水晶', '泉水'}, 12, 12, lambda a: sat(a) | dark(a) & ndi.binary_dilation(sat(a), iterations=3), 3)
res['塔'] = run({'塔'}, 9.5, 11.5, lambda a: dark(a) | sat(a), 2, FREE_T)
res['营地 / 龙坑'] = run({'营地', '龙坑'}, 8, 8, lambda a: orange(a) | lightgray(a), 2)
out = {k: dict(total=v[0], sum=sum(v[0].values()), per=v[1]) for k, v in res.items()}
for k, v in out.items():
    print(k, v['sum'], v['total'])
    for p in v['per']: print('  ', p['zh'], p['diff'], {kk: p[kk] for kk in ('底图透出', '位置', '形状描边', '颜色')}, p['best_shift'])
if len(sys.argv) > 2: json.dump(out, open(sys.argv[2], 'w'), ensure_ascii=False, indent=1)
