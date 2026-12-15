#!/usr/bin/env python3
"""T-24 gap/lobby ⑤ 接受对战弹窗：从牵手真机图 ref_04 做整屏底图 + 倒计时进度环（展开成长条，由着色器按剩余时间画弧）。
  ref_04 = 被模糊压暗的匹配中房间 + 大圆面板（夜景山谷图 + 蓝色进度环 + 外圈刻度环 + 模式徽章 + 梯形「接受」键）。
  底图 bg_accept.jpg：整屏，抹掉 4 处文字（进入对战 / 副标 / 已接受：n/10 / 接受），蓝色进度环抹成「空轨道」（环带 r 127.2–146 换成旋转对称的轨道径向剖面，取自环尾后面的空轨道）。
  ring.png：把环带 r 127.2–146 沿圆周展开（宽 N 列 = 360°，高 M 行 = 径向），RGBA：alpha = 与空轨道的差（over 合成后精确还原原图），梯形键区域 alpha = 0。
            s = 从底部（θ=180°）起逆时针的弧长（°）；原图里环头在 s≈Lref，末段 TAIL° 是发白的环头（程序画时按当前剩余时间贴到环头上，前面的环身按 s 取）。
  btn_dim.png：梯形「接受」键（抹字，压暗 ×0.5，alpha = 梯形）→ 「已接受」后盖在键上。
输出（assets_ref/public/ref/accept/，按 Riot 素材处理，不进 git）：bg_accept.jpg ring.png btn_dim.png meta.json
用法：python3 tools/lobby/crop_accept_assets.py [输出目录=assets_ref/public/ref]"""
import sys, os, json
import numpy as np, cv2
D = '/workspace/share/aram3d/gaps/lobby/05_accept/ref/'
OUT = os.path.join(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../assets_ref/public/ref'), 'accept')
os.makedirs(OUT, exist_ok=True)
S = 2796 / 852; JPG = [cv2.IMWRITE_JPEG_QUALITY, 95, cv2.IMWRITE_JPEG_SAMPLING_FACTOR, cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444]
p = lambda v: int(round(v * S))
im = cv2.imread(D + 'ref_04_accept.png', cv2.IMREAD_COLOR); H, W = im.shape[:2]
CX, CY = 427.95, 197.5; R0, R1 = 127.2, 138.0
yy, xx = np.mgrid[0:H, 0:W]; X, Y = xx / S, yy / S; d = np.hypot(X - CX, Y - CY); ang = np.degrees(np.arctan2(X - CX, -(Y - CY))) % 360
# 梯形键（环在这里被键盖住）：键里偏蓝的像素取凸包再外扩 2px
_b = (((im[..., 0].astype(int) - im[..., 2].astype(int)) > 45) & (Y >= 291) & (Y < 336) & (X > 360) & (X < 495)).astype(np.uint8)
_b = cv2.morphologyEx(_b, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8)); _cs, _ = cv2.findContours(_b, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
_hull = cv2.convexHull(np.vstack([c.reshape(-1, 2) for c in _cs if cv2.contourArea(c) > 2000]))
BTNm = np.zeros((H, W), np.uint8); cv2.fillConvexPoly(BTNm, _hull, 1); BTNm = cv2.dilate(BTNm, np.ones((p(2) | 1, p(2) | 1), np.uint8)); BTN = BTNm > 0
cv2.imwrite('/tmp/btn_mask.png', BTNm * 255)
# ---- 空轨道径向剖面：环头之后（θ 214–224°）、不在键里
T_r = np.arange(R0 - 0.5, R1 + 0.5, 0.1); T = []
sel = (ang >= 214) & (ang < 224) & ~BTN
for r in T_r:
    m = sel & (d >= r - 0.1) & (d < r + 0.1)
    T.append(im[m].mean(0) if m.sum() else (T[-1] if T else im[sel].mean(0)))
T = np.array(T, np.float32)
Tof = lambda dd: np.stack([np.interp(dd, T_r, T[:, c]) for c in range(3)], -1)
# ---- 文字：窗口内与局部背景差大的像素 → 掩膜（膨胀）→ inpaint
TXT = {'head': (390, 197, 470, 224), 'sub': (350, 225, 510, 238), 'cnt': (390, 240, 470, 257), 'btn': (398, 304, 462, 326)}
mask = np.zeros((H, W), np.uint8)
for k, (x0, y0, x1, y1) in TXT.items():
    a, b, c, e = p(y0), p(y1), p(x0), p(x1); sub = im[a:b, c:e].astype(np.float32); lum = sub.mean(2)
    bg = cv2.medianBlur(lum.astype(np.uint8), 41).astype(np.float32); thr = 26 if k != 'sub' else 14
    m = (np.abs(lum - bg) > thr).astype(np.uint8); m = cv2.dilate(m, np.ones((9, 9), np.uint8)); mask[a:b, c:e] |= m
base = cv2.inpaint(im, mask, 5, cv2.INPAINT_TELEA)
# ---- 环带换成空轨道（键区域不动）
band = (d >= R0) & (d < R1) & ~BTN
base[band] = np.clip(Tof(d[band]), 0, 255).astype(np.uint8)
cv2.imwrite(OUT + '/bg_accept.jpg', base, JPG)
# ---- 展开
N, M = 3000, int(round((R1 - R0) * S))
ss = np.arange(N) * 360.0 / N; th = np.radians(180 - ss)
rr = R1 - (np.arange(M) + 0.5) * (R1 - R0) / M
gx = (CX + rr[:, None] * np.sin(th)[None, :]) * S; gy = (CY - rr[:, None] * np.cos(th)[None, :]) * S
P = cv2.remap(im, gx.astype(np.float32), gy.astype(np.float32), cv2.INTER_LINEAR).astype(np.float32)
Tm = Tof(np.broadcast_to(rr[:, None], (M, N))).astype(np.float32)
inbtn = cv2.remap(BTNm.astype(np.float32), gx.astype(np.float32), gy.astype(np.float32), cv2.INTER_LINEAR) > 0.3
diff = np.abs(P - Tm).max(2); a = np.clip(diff / 40.0, 0, 1); a[inbtn] = 0
Cc = np.where(a[..., None] > 1e-3, Tm + (P - Tm) / np.maximum(a[..., None], 1e-3), P); Cc = np.clip(Cc, 0, 255)
rgba = np.dstack([Cc, a * 255]).astype(np.uint8); cv2.imwrite(OUT + '/ring.png', rgba)
# 环头弧长：alpha 列均值 > 0.25 的最大 s（从起点连续往后找，遇到连续 3° 空白即停）
colA = a.mean(0); on = colA > 0.25; L = 0; gap = 0
for i in range(N):
    if on[i]: L = ss[i]; gap = 0
    else:
        gap += 360.0 / N
        if gap > 3 and L > 30: break
# ---- 键压暗
bm = _b.copy()
ys, xs = np.where(bm > 0); y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
cr = (base[y0:y1, x0:x1].astype(np.float32) * 0.5); al = cv2.GaussianBlur(bm[y0:y1, x0:x1].astype(np.float32), (3, 3), 0) * 255
cv2.imwrite(OUT + '/btn_dim.png', np.dstack([cr, al]).astype(np.uint8))
meta = {'centre': [CX, CY], 'r0': R0, 'r1': R1, 'N': N, 'M': M, 'Lref': L, 'tail': 47.0, 'btn_box': [x0 / S, y0 / S, x1 / S, y1 / S], 'track': 'T(r) 取自 θ 214–224°'}
json.dump(meta, open(OUT + '/meta.json', 'w'), ensure_ascii=False, indent=1); print(json.dumps(meta, ensure_ascii=False))
