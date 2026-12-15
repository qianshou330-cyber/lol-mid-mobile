# gap/rift_hud 第 10 轮：小地图黑边单独测量（排除框外场景）。
# 做法：沿四条边每 1 CSS 取一条垂直于边的剖面（3x 设备像素），在边线附近 ±3 CSS 内找「比两侧都暗」的那段：
#   线宽 = 暗度过半宽（FWHM，按两侧底色和最暗值的中点阈值），线色 = 最暗处 3 像素均值，线心位置。
# 另外：把小地图外框外侧 >1.5 CSS 的像素在两张图里都换成同一个灰（框外遮罩），再按 element_diff 的黑边掩膜重算差异像素。
# 用法：python3 tools/rift_hud/border_measure.py <我方截图> [输出 json]
import sys, json, numpy as np
from PIL import Image
REF = '/workspace/share/aram3d/gaps/rift_hud/ref_wildrift/wr_minimap_ref.png'
ours = np.array(Image.open(sys.argv[1]).convert('RGB')).astype(float)
ref = np.array(Image.open(REF).convert('RGB').resize((2556, 1179), Image.LANCZOS)).astype(float)
MM = (57.9, 4.6, 131.6)
def profiles(A, side):
    x0, y0, s = MM; out = []
    for t in np.arange(30, s - 6, 1.0):  # 避开左上大圆角（半径 24）
        if side == 'L': xs = np.arange(x0 - 3, x0 + 3, 1 / 3); ys = np.full_like(xs, y0 + t)
        if side == 'R': xs = np.arange(x0 + s - 3, x0 + s + 3, 1 / 3); ys = np.full_like(xs, y0 + t)
        if side == 'T': ys = np.arange(y0 - 3, y0 + 3, 1 / 3); xs = np.full_like(ys, x0 + t)
        if side == 'B': ys = np.arange(y0 + s - 3, y0 + s + 3, 1 / 3); xs = np.full_like(ys, x0 + t)
        P = A[(ys * 3).astype(int).clip(0, A.shape[0] - 1), (xs * 3).astype(int).clip(0, A.shape[1] - 1)]
        L = P.mean(1); i = int(np.argmin(L)); lo = L[i]; side_a = np.median(L[:4]); side_b = np.median(L[-4:])
        th = lo + 0.5 * (min(side_a, side_b) - lo); w = 0; j = i
        while j >= 0 and L[j] <= th: j -= 1
        k = i
        while k < len(L) and L[k] <= th: k += 1
        w = (k - j - 1) / 3; pos = (xs if side in 'LR' else ys)[i]
        out.append((w, P[max(0, i - 1):i + 2].mean(0), pos, min(side_a, side_b) - lo))
    ws = np.array([o[0] for o in out]); cs = np.array([o[1] for o in out]); ps = np.array([o[2] for o in out]); ct = np.array([o[3] for o in out])
    good = ct > 20
    return dict(width_css=round(float(np.median(ws[good])), 2) if good.any() else None, color=np.median(cs[good], 0).round().astype(int).tolist() if good.any() else None,
                center_css=round(float(np.median(ps[good])), 2) if good.any() else None, contrast=round(float(np.median(ct)), 1), n=int(good.sum()))
res = {s: {'ours': profiles(ours, s), 'ref': profiles(ref, s)} for s in 'LTRB'}
# 框外遮罩后的黑边差异
H, Wd = 600, 960; yy, xx = np.mgrid[0:H, 0:Wd] / 3.0
x0, y0, s = MM
inside = (xx >= x0 - 1.5) & (xx < x0 + s + 1.5) & (yy >= y0 - 1.5) & (yy < y0 + s + 1.5)
border = ((xx >= x0 - 1) & (xx < x0 + s + 1) & (yy >= y0 - 1) & (yy < y0 + s + 1)) & ~((xx >= x0 + 1.2) & (xx < x0 + s - 1.2) & (yy >= y0 + 1.2) & (yy < y0 + s - 1.2))
A = ours[:H, :Wd].copy(); R = ref[:H, :Wd].copy(); A[~inside] = 128; R[~inside] = 128
d = np.abs(A - R).max(2) > 40
res['masked_border_diff'] = {'band_px': int(border.sum()), 'diff_px': int((d & border).sum())}
# 只看线条本身：参考里黑边那几个像素（band 内 L<40）上我方是不是也黑
line = border & (R.mean(2) < 40)
res['ref_line_pixels'] = {'n': int(line.sum()), 'ours_also_dark(L<40)': int((line & (A.mean(2) < 40)).sum()), 'diff_px': int((d & line).sum())}
print(json.dumps(res, ensure_ascii=False, indent=1))
if len(sys.argv) > 2: json.dump(res, open(sys.argv[2], 'w'), ensure_ascii=False, indent=1)
