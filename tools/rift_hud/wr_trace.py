# 描图工具（gap/rift_hud 第 5 步）：读参考图 ref_wildrift/wr_minimap_ref.png（只读，不复制、不进 git），
# 把小地图内框（参考原图设备像素 x 192..620, y 17..445）的底图按颜色分成 墙 / 地面 / 路 / 河 / 基地，
# 去掉压在上面的图标（英雄头像、塔、营地菱形）后用最近邻补上，再用 cv2.findContours 描成多边形，
# 输出 JSON（坐标归一化到内框 0..1）→ /workspace/aram3d/assets_riot/public/riot/ui/rift_minimap_wr.json（gitignored，Riot 衍生数据）。
# 另输出一张分类预览到 share 目录供人工核对（也不进 git）。
import json, os, sys
import numpy as np, cv2
from PIL import Image
REF = '/workspace/share/aram3d/gaps/rift_hud/ref_wildrift/wr_minimap_ref.png'
OUT = sys.argv[1] if len(sys.argv) > 1 else '/workspace/aram3d/assets_riot/public/riot/ui/rift_minimap_wr.json'
PREV = '/workspace/share/aram3d/gaps/rift_hud/wildrift/wr_trace_preview.png'
X0, Y0, X1, Y1 = 192, 17, 620, 445
ref = np.array(Image.open(REF).convert('RGB')).astype(np.float32)
m = ref[Y0:Y1, X0:X1]; H, W = m.shape[:2]
hsv = cv2.cvtColor(m.astype(np.uint8), cv2.COLOR_RGB2HSV).astype(int)
hue, S, V = hsv[..., 0], hsv[..., 1], hsv[..., 2]
r, g, b = [m[..., i].astype(int) for i in range(3)]
red_icon = (r > g + 40) & (r > b + 40)
blue_icon = (b > r + 50) & (b > g + 25) & (b > 110)
orange = (r > 170) & (g > 110) & (g < 200) & (b < 90)
green = (g > r + 50) & (g > b + 50)
icon = (red_icon | blue_icon | orange | green).astype(np.uint8)
icon = cv2.morphologyEx(icon, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
icon = cv2.dilate(icon, np.ones((3, 3), np.uint8), iterations=1).astype(bool)
yy, xx = np.mgrid[0:H, 0:W]; R = 79.0
outside = (xx < R) & (yy < R) & ((R - xx) ** 2 + (R - yy) ** 2 > R * R)
valid = ~icon & ~outside
cls = np.full((H, W), -1, np.int8)
river = (hue >= 86) & (hue <= 101) & (S > 80)          # 河道：青色相（参考取样 hue 93~95、饱和 112~116）
cls[valid & river] = 3
cls[valid & (cls < 0) & (V < 24)] = 0                   # 墙：近黑
cls[valid & (cls < 0) & (V > 140) & (S < 50)] = 4       # 基地：浅灰
cls[valid & (cls < 0) & (S < 42) & (V >= 50)] = 2       # 路：中性灰
cls[valid & (cls < 0)] = 1                              # 地面：偏蓝灰
# 最近邻填充无效像素
inv = (cls < 0).astype(np.uint8)
_, lab = cv2.distanceTransformWithLabels(inv, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
lut = np.zeros(lab.max() + 1, np.int8); ys, xs = np.where(inv == 0); lut[lab[ys, xs]] = cls[ys, xs]
filled = np.where(inv == 1, lut[lab], cls).astype(np.uint8)
# 平滑：多数滤波
filled = cv2.medianBlur(filled, 7)
# 河道被中间的英雄头像截断：沿河道方向（左上→右下）做闭运算把断口接上
riv = (filled == 3).astype(np.uint8)
ker = np.eye(31, dtype=np.uint8)
riv = cv2.morphologyEx(riv, cv2.MORPH_CLOSE, ker)
filled[riv == 1] = 3
# ---- 第 6 轮人工修图（德邦 18:56）：几何约束 + 去斑点 + 路 / 地面分开 ----
names = ['wall', 'ground', 'path', 'river', 'base']
uu, vv = xx / W, yy / H
# ① 基地：内框左下 / 右上两个四分之一圆（半径 0.29，按参考图浅色基地圆弧量），圈内只有「墙（近黑）」和「基地」，不再混进河道青色
RB = 0.29
base_b = (uu ** 2 + (1 - vv) ** 2) < RB ** 2; base_r = ((1 - uu) ** 2 + vv ** 2) < RB ** 2; inbase = base_b | base_r
# ② 河道：只允许在左上→右下那条河带里（参考图河道中线 v ≈ 0.30 + 0.57·(u − 0.09)，半宽 0.13），河带外的青色斑点归地面
river_band = np.abs(vv - (0.30 + 0.57 * (uu - 0.09))) < 0.17   # 第 8 轮：0.13 → 0.17，把大龙坑弯（参考图是河）包进来
filled[(filled == 3) & ~river_band] = 1
# 河道整形：参考图河道被云影 / 头像切碎，闭运算（椭圆 25）接上、开运算（椭圆 9）去毛刺，只留大块（> 800 px）
riv = ((filled == 3) & river_band).astype(np.uint8)
riv = cv2.morphologyEx(riv, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (25, 25)))
riv = cv2.morphologyEx(riv, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
n, lab, st, _ = cv2.connectedComponentsWithStats(riv, 8); riv = np.isin(lab, [i for i in range(1, n) if st[i, 4] > 800]) & river_band & ~inbase
filled[(filled == 3) & ~riv] = 1; filled[riv] = 3
# ---- 第 8 轮①（德邦 19:34）：河道按参考加宽 ----
# 参考图河道的青色（hue 86~101、饱和 >80、V>20）单独取出来：沿河道方向闭运算接上被头像截断的地方，开运算去毛刺，
# 只留和我们河道相连的大块，外轮廓内填满（补掉河道里的图标），限制在河道带内、基地圈外。再和我们原来的河道取并集 → 只会加宽、不会变窄。
refr = ((hue >= 86) & (hue <= 101) & (S > 80) & (V > 20)).astype(np.uint8)
refr = cv2.morphologyEx(refr, cv2.MORPH_CLOSE, np.eye(31, dtype=np.uint8))
refr = cv2.morphologyEx(refr, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
n, lab, st, _ = cv2.connectedComponentsWithStats(refr, 8)
keep = [i for i in range(1, n) if ((filled == 3) & (lab == i)).sum() > 300]
refr = np.isin(lab, keep).astype(np.uint8)
cnts, _ = cv2.findContours(refr, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
fr = np.zeros_like(refr); cv2.drawContours(fr, cnts, -1, 1, -1)
refr = (fr == 1) & river_band & ~inbase
filled[refr] = 3
# 中路穿过河道处参考图被两个英雄头像盖住，并集后河道中间留了一个灰色孤岛 → 闭运算（椭圆 21）补上，参考图上是墙（近黑）的像素不补
riv_c = cv2.morphologyEx((filled == 3).astype(np.uint8), cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (21, 21)))
filled[(riv_c == 1) & (filled != 3) & ~((V < 24) & valid) & river_band & ~inbase] = 3
# 白斑：基地圈外的浅灰（参考图上的云影光斑）不是基地，归地面
filled[(filled == 4) & ~inbase] = 1
# ③ 去斑点：每一类里面积 < 50 px（内框 428² 像素）的连通块删掉，用周围最近的类别补
def despeckle(f, amin=50):
    f = f.astype(np.int16)
    for k in range(5):
        n, lab, st, _ = cv2.connectedComponentsWithStats((f == k).astype(np.uint8), 4)
        small = np.isin(lab, [i for i in range(1, n) if st[i, 4] < amin])
        f[small] = -1
    inv = (f < 0).astype(np.uint8)
    if inv.any():
        _, lab = cv2.distanceTransformWithLabels(inv, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
        lut = np.zeros(lab.max() + 1, np.int16); ys, xs = np.where(inv == 0); lut[lab[ys, xs]] = f[ys, xs]
        f = np.where(inv == 1, lut[lab], f)
    return f.astype(np.uint8)
filled = despeckle(filled)
# ④ 路和地面分开：三条路按几何画——上路 = 左边条 + 上边条，下路 = 右边条 + 下边条（宽 0.085，按参考图左路亮带 u 0.007~0.085 量），
#    中路 = 左下→右上对角带（半宽 0.035）。路带里除了河、基地以外一律是路（墙也清掉）；路带外原来分成「路」的浅灰归地面。
LW = 0.085
lane_top = ((uu < LW) & (vv < 1 - RB + 0.02)) | ((vv < LW) & (uu < 1 - RB + 0.02))
lane_bot = ((uu > 1 - LW) & (vv > RB - 0.02)) | ((vv > 1 - LW) & (uu > RB - 0.02))
lane_mid = (np.abs(uu + vv - 1) / np.sqrt(2) < 0.035)
lane = (lane_top | lane_bot | lane_mid) & ~inbase
filled[(filled == 2) & ~lane] = 1
filled[lane & (filled != 3)] = 2
filled[inbase] = np.where(filled[inbase] == 0, 0, 4)
# ⑤ 图标处清墙：所有塔 / 水晶 / 营地 / 泉水 / 大小龙坑（三角网控制点，wr_warp.py 生成后写在 JSON 的 warp 里）周围半径 0.03 不许是墙
prev_json = json.load(open(OUT)) if os.path.exists(OUT) else {}
warp = prev_json.get('warp')
if warp:
    for nm, (pu, pv) in list(zip(warp['names'], warp['n'])) + [('clear', q) for q in warp.get('clear', [])]:
        if nm.startswith('ring'): continue
        disk = (uu - pu) ** 2 + (vv - pv) ** 2 < 0.03 ** 2
        fix = disk & (filled == 0)
        filled[fix] = np.where(inbase[fix], 4, np.where(lane[fix], 2, 1))
filled = despeckle(filled)
# 配色：路比地面亮 20 级（分得清），其余按参考图取样后在离线渲染里扫一遍取差异最少的一组（路 66/72/82、基地 150/152/158、河 34/66/72）
colors = {'wall': [17, 17, 17], 'ground': [46, 52, 60], 'path': [66, 72, 82], 'river': [34, 66, 72], 'base': [150, 152, 158]}
# ---- 第 8 轮②：红方基地（右上角基地圈）单独一层 base_red，按参考图取样 (84,76,76)（暗红偏粉）；蓝方基地仍用 base (150,152,158) ----
names = names + ['base_red']
base_r_region = ((1 - uu) ** 2 + vv ** 2) < RB ** 2
filled = filled.astype(np.int16); filled[(filled == 4) & base_r_region] = 5
colors['base_red'] = [84, 76, 76]
layers = []
for k, nm in enumerate(names):
    mask = (filled == k).astype(np.uint8) * 255
    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    cnts, hier = cv2.findContours(mask, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    polys = []
    for i, c in enumerate(cnts):
        if cv2.contourArea(c) < 25: continue
        ap = cv2.approxPolyDP(c, 1.2, True).reshape(-1, 2)
        if len(ap) < 3: continue
        polys.append({'hole': bool(hier[0][i][3] != -1), 'pts': [[round(float(x) / W, 4), round(float(y) / H, 4)] for x, y in ap]})
    layers.append({'name': nm, 'color': colors[nm], 'polys': polys})
data = {'warp': warp} if warp else {}
data.update({'note': 'Wild Rift 小地图底图描图（从参考截图按颜色分类 + 轮廓描边），Riot 衍生数据，不进 git；坐标归一化到小地图内框',
        'ref_box_dev': [X0, Y0, X1, Y1], 'layers': layers})
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(data, open(OUT, 'w'), separators=(',', ':'))
prev = np.zeros((H, W, 3), np.uint8)
for k, nm in enumerate(names): prev[filled == k] = colors[nm]
Image.fromarray(np.concatenate([m.astype(np.uint8), prev], 1)).save(PREV)
print(json.dumps({nm: len(l['polys']) for nm, l in zip(names, layers)}), 'bytes', os.path.getsize(OUT))
