#!/usr/bin/env python3
"""T-24 gap/lobby ④ 位置偏好弹窗：从牵手真机图 ref_07 做整屏底图（弹窗 + 被模糊压暗的房间背景）和 5 个位置徽记。
  只抹动态内容：标题 / 列标题 / 小标 / 卡内位置名 / 「任何位置」 / 「儲存」 文字，卡内徽记（5 个），常用英雄头像（15 个，抹成环内深色圆）。框、金线、环、复选框、? / ✕ / 信息键等图形原样烤在底图里。
输出（assets_ref/public/ref/role/，按 Riot 素材处理，不进 git）：
  bg_role.jpg          整屏底图（2796×1290，4:4:4）
  emb_<role>_<L|S>.png 位置徽记 RGBA（L = 大卡：真机图里只有「巴龍=上路」「中路」是大的；S = 小卡：「飛龍=下路」「輔助」「打野」是小的）。
                       另一尺寸的版本由现有尺寸缩放 + 亮度归一得到（推断，列入美术清单）
  meta.json            徽记原位 / 卡片 / 头像圆心（852 坐标）
用法：python3 tools/lobby/crop_role_assets.py [输出目录=assets_ref/public/ref]"""
import sys, os, json
import numpy as np, cv2
D = '/workspace/share/aram3d/gaps/lobby/04_role/ref/'
OUT = os.path.join(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../assets_ref/public/ref'), 'role')
os.makedirs(OUT, exist_ok=True)
S = 2796 / 852
JPG = [cv2.IMWRITE_JPEG_QUALITY, 95, cv2.IMWRITE_JPEG_SAMPLING_FACTOR, cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444]
p = lambda v: int(round(v * S))
im = cv2.imread(D + 'ref_07_role.png', cv2.IMREAD_COLOR); H, W = im.shape[:2]
# 卡片（852 坐标，来自逐像素边缘）：x0,x1；y0,y1
CARDS = {'g': (169.1, 271.8, 138, 290), 'b': (303.5, 405.4, 138, 290), 's1': (436.0, 514.7, 138, 290), 's2': (520.8, 599.4, 138, 290), 's3': (606.4, 683.0, 138, 290)}
# 要抹的文字窗口（852 坐标）：窗口内比局部背景亮的像素 → 掩膜
TXT = {'title': (355, 50, 493, 76), 'h1': (190, 94, 254, 114), 'h1s': (198, 115, 244, 129), 'h2': (324, 94, 386, 114), 'h2s': (336, 115, 372, 129), 'h3': (530, 94, 592, 114),
       'n_g': (190, 232, 252, 250), 'n_b': (326, 232, 384, 250), 'n_s1': (448, 234, 502, 248), 'n_s2': (532, 234, 588, 248), 'n_s3': (616, 234, 670, 248),
       'any': (185, 308, 232, 327), 'save': (408, 309, 445, 328)}
def text_mask(win, thr=16, pad=3):
    """窗口内比局部背景亮的像素 → 墨迹外框 + pad 像素的矩形（背景是平滑暗渐变 / 淡线，矩形 inpaint 后看不出）"""
    x0, y0, x1, y1 = [p(v) for v in win]; sub = im[y0:y1, x0:x1].astype(np.float32); lum = sub.mean(2)
    bg = cv2.medianBlur(lum.astype(np.uint8), 61).astype(np.float32); m = (np.abs(lum - bg) > thr)
    full = np.zeros((H, W), np.uint8)
    if m.sum() < 20: return full
    ys, xs = np.where(m); q = p(pad)
    full[max(0, y0 + ys.min() - q): y0 + ys.max() + q, max(0, x0 + xs.min() - q): x0 + xs.max() + q] = 1; return full
HFILL = set(TXT)  # 竖向渐变底（金卡下半 / 蓝卡 / 储存键）：逐行在矩形左右邻点间线性插值，比 inpaint 干净
mask = np.zeros((H, W), np.uint8); hf = []
for k, win in TXT.items():
    m = text_mask(win, pad=1.5)
    if k in HFILL: hf.append(m)
    else: mask |= m
# 徽记：卡内菱形里偏暖亮色（青铜）区域（菱形细线更暗，不在里面）
EMB_WIN = {'g': (181, 162, 260, 232), 'b': (315, 148, 394, 232), 's1': (448, 168, 503, 233), 's2': (532, 168, 588, 233), 's3': (617, 168, 672, 233)}
emb_mask = {}
for k, (x0, y0, x1, y1) in EMB_WIN.items():
    a, b, c, d = p(y0), p(y1), p(x0), p(x1); sub = im[a:b, c:d].astype(np.int32); B, G, R = sub[..., 0], sub[..., 1], sub[..., 2]
    med = np.dstack([cv2.medianBlur(sub[..., i].astype(np.uint8), 81) for i in range(3)]).astype(np.int32); dev = np.abs(sub - med).max(2)
    lum = (R + G + B) / 3
    m = (((R - B > 22) & (lum > 78)) if k == 'g' else ((dev > 12) & (R > B + 2))).astype(np.uint8); m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(m)
    keep = np.zeros_like(m)
    for i in range(1, n):
        if st[i, cv2.CC_STAT_AREA] > 40: keep[lab == i] = 1
    keep = cv2.dilate(keep, np.ones((13, 13) if k == 'g' else (9, 9), np.uint8)); full = np.zeros((H, W), np.uint8); full[a:b, c:d] = keep; emb_mask[k] = full; mask |= full
# 头像：圆心 / 内半径（852 坐标）
CIRC = {'g': ([189.0, 220.4, 252.0], 271.1, 11.7), 'b': ([322.85, 354.6, 385.6], 271.1, 11.9),
        's1': ([453.0, 475.3, 497.6], 269.2, 8.3), 's2': ([538.4, 560.0, 582.0], 269.2, 8.3), 's3': ([622.1, 644.0, 666.0], 269.2, 8.3)}
base = cv2.inpaint(im, mask, 5, cv2.INPAINT_TELEA)
for m in hf:
    ys, xs = np.where(m > 0)
    if not len(ys): continue
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    Lc = base[y0:y1, x0 - 4:x0 - 1].astype(np.float32).mean(1); Rc = base[y0:y1, x1 + 1:x1 + 4].astype(np.float32).mean(1); t = np.linspace(0, 1, x1 - x0)[None, :, None]
    base[y0:y1, x0:x1] = (Lc[:, None, :] * (1 - t) + Rc[:, None, :] * t).astype(np.uint8)
yy, xx = np.mgrid[0:H, 0:W]
for k, (xs, cy, r) in CIRC.items():
    for cx in xs:
        d = np.hypot(xx / S - cx, yy / S - cy); ring = (d >= r - 1.2) & (d < r - 0.3)
        col = np.array((44, 50, 56) if k not in ('g',) else (46, 50, 52), np.float32)
        base[d < r + 0.15] = col  # 环内部填成环内侧平均色（程序画的头像会盖住）
cv2.imwrite(OUT + '/bg_role.jpg', base, JPG)
# ---- 徽记 RGBA：alpha = 与「抹掉徽记后的背景」的差
bg_only = base
def cut(k):
    m = emb_mask[k]; ys, xs = np.where(m > 0); y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    cr = im[y0:y1, x0:x1].astype(np.float32); bg = bg_only[y0:y1, x0:x1].astype(np.float32)
    dist = np.abs(cr - bg).max(2); a = np.clip((dist - 14) / 40, 0, 1); a = np.where(m[y0:y1, x0:x1] > 0, a, 0)
    rgba = np.dstack([cr, a * 255]).astype(np.uint8); return rgba, (x0 / S, y0 / S, x1 / S, y1 / S)
ROLE_OF = {'g': 'top', 'b': 'mid', 's1': 'bot', 's2': 'support', 's3': 'jungle'}  # 巴龍 / 中路 / 飛龍 / 輔助 / 打野（ref_07 的默认顺序）
meta = {'cards': CARDS, 'circles': {k: [xs, cy, r] for k, (xs, cy, r) in CIRC.items()}, 'emb': {}, 'role_of_card': ROLE_OF}
have = {}
for k, role in ROLE_OF.items():
    rgba, box = cut(k); size = 'L' if k in ('g', 'b') else 'S'; have[(role, size)] = rgba; meta['emb'][k] = {'role': role, 'size': size, 'box': box}
def meanc(rgba): m = rgba[..., 3] > 200; return rgba[..., :3][m].mean(0)
Lm = np.mean([meanc(have[(r, 'L')]) for r in ('top', 'mid')], 0); Sm = np.mean([meanc(have[(r, 'S')]) for r in ('bot', 'support', 'jungle')], 0)
Lw = np.mean([have[(r, 'L')].shape[1] for r in ('top', 'mid')]); Sw = np.mean([have[(r, 'S')].shape[1] for r in ('bot', 'support', 'jungle')]); sc = Lw / Sw
meta['scale_LS'] = sc; meta['mean_L'] = Lm.tolist(); meta['mean_S'] = Sm.tolist()
def conv(rgba, f, gain):
    h, w = rgba.shape[:2]; o = cv2.resize(rgba, (int(round(w * f)), int(round(h * f))), interpolation=cv2.INTER_AREA if f < 1 else cv2.INTER_CUBIC)
    o = o.astype(np.float32); o[..., :3] = np.clip(o[..., :3] * gain, 0, 255); return o.astype(np.uint8)
for r in ('top', 'mid'):
    cv2.imwrite(f'{OUT}/emb_{r}_L.png', have[(r, 'L')]); cv2.imwrite(f'{OUT}/emb_{r}_S.png', conv(have[(r, 'L')], 1 / sc, Sm / Lm))
for r in ('bot', 'support', 'jungle'):
    cv2.imwrite(f'{OUT}/emb_{r}_S.png', have[(r, 'S')]); cv2.imwrite(f'{OUT}/emb_{r}_L.png', conv(have[(r, 'S')], sc, Lm / Sm))
# 摆放表（852 坐标）：每个 (位置, 大/小) 的宽高 + 中心相对「菱形中心」(卡片中线 x, DCY[size]) 的偏移；另一尺寸的版本 = 现有的按 sc 缩放（推断）
DCY = {'L': 192.9, 'S': 182.7}; CX = {'g': 220.45, 'b': 354.45, 's1': 475.35, 's2': 560.1, 's3': 644.7}
place = {}
for k, e in meta['emb'].items():
    x0, y0, x1, y1 = e['box']; role, size = e['role'], e['size']; w, h = x1 - x0, y1 - y0
    place.setdefault(role, {})[size] = {'w': w, 'h': h, 'dx': (x0 + x1) / 2 - CX[k], 'dy': (y0 + y1) / 2 - DCY[size], 'exact': True}
for role, d in place.items():
    if 'L' in d and 'S' not in d: q = d['L']; d['S'] = {'w': q['w'] / sc, 'h': q['h'] / sc, 'dx': q['dx'] / sc, 'dy': q['dy'] / sc, 'exact': False}
    if 'S' in d and 'L' not in d: q = d['S']; d['L'] = {'w': q['w'] * sc, 'h': q['h'] * sc, 'dx': q['dx'] * sc, 'dy': q['dy'] * sc, 'exact': False}
meta['place'] = place; meta['dcy'] = DCY
json.dump(meta, open(OUT + '/meta.json', 'w'), ensure_ascii=False, indent=1)
print(json.dumps({k: v for k, v in meta.items() if k in ('emb', 'scale_LS', 'mean_L', 'mean_S')}, ensure_ascii=False, indent=1))
