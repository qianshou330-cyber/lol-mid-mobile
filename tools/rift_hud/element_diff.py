# 左上 HUD 块逐元素差异（gap/rift_hud 第 9 轮）：参考图缩到 2556×1179（852×393 @3x），和对照场景截图同坐标比较。
# 每个像素只归到一个元素（按下面 ELEMS 的先后），差异像素 = RGB 三通道最大差 > 40（同 hud_diff.py）。
# 「差在哪里」的自动线索：颜色（元素内中位色差）、形状/描边（梯度边缘对不上的像素）、亮度。
# 参考图只按路径读，不内嵌像素。用法：python3 tools/rift_hud/element_diff.py <我方截图> [标签] [输出 json]
import sys, json, numpy as np
from PIL import Image
from scipy import ndimage as ndi
REF = '/workspace/share/aram3d/gaps/rift_hud/ref_wildrift/wr_minimap_ref.png'
SH = '/workspace/share/aram3d/gaps/rift_hud/wildrift/'
TH = 40; K = 3.282  # 参考图设备像素 / CSS px
ours = np.array(Image.open(sys.argv[1]).convert('RGB')).astype(int)
ref = np.array(Image.open(REF).convert('RGB').resize((2556, 1179), Image.LANCZOS)).astype(int)
H, Wd = 600, 960  # 只看 CSS 0..320 × 0..200
A = ours[:H, :Wd]; R = ref[:H, :Wd]
yy, xx = np.mgrid[0:H, 0:Wd] / 3.0
def rect(x, y, w, h): return (xx >= x) & (xx < x + w) & (yy >= y) & (yy < y + h)
def circ(cx, cy, r): return (xx - cx) ** 2 + (yy - cy) ** 2 <= r * r
def ring(cx, cy, r0, r1): d = (xx - cx) ** 2 + (yy - cy) ** 2; return (d <= r1 * r1) & (d > r0 * r0)
MM = (57.9, 4.6, 131.6)  # 小地图外框
mm = rect(MM[0], MM[1], MM[2], MM[2])
lm = json.load(open(SH + 'misalign_r6.json'))
def boxes(group, w, h):
    m = np.zeros((H, Wd), bool)
    for r in lm:
        if r['group'] in group: x, y = r['ref']; m |= rect(x - w / 2, y - h / 2, w, h)
    return m
dev = lambda p: (p[0] / K, p[1] / K)
CH = [(225, 52.5, 8.2), (249.5, 70, 7.2), (401.5, 206.5, 7.2), (561, 394.5, 7.2), (575.5, 417, 7.2), (387.5, 251, 7.2), (418.5, 367.5, 7.2), (526, 421.5, 7.2), (551.5, 434.5, 7.2)]
MIN = [(207.5, 260), (207.5, 270), (208, 279.5), (208, 290.5), (337, 299), (330, 306.5), (323.5, 313), (316.5, 320), (347, 429.5), (358, 429.5), (368, 429.5), (377, 429.5)]
EYE = [(366, 207.5), (547.5, 350)]  # 参考图河道上的青色眼睛图标（按河蟹算，推断）
champ = np.zeros((H, Wd), bool)
for x, y, r in CH: cx, cy = dev((x, y)); champ |= circ(cx, cy, r)
mins = np.zeros((H, Wd), bool)
for p in MIN: cx, cy = dev(p); mins |= circ(cx, cy, 2.0)
crab = np.zeros((H, Wd), bool)
for p in EYE: cx, cy = dev(p); crab |= rect(cx - 4, cy - 3, 8, 6)
border = mm & ~rect(MM[0] + 1.3, MM[1] + 1.3, MM[2] - 2.6, MM[2] - 2.6)
por_ring = np.zeros((H, Wd), bool); por_face = np.zeros((H, Wd), bool); por_hp = np.zeros((H, Wd), bool)
for i in range(4):
    cx = 206.1 + 27.2 * i; por_face |= circ(cx, 12.4, 6.6); por_ring |= ring(cx, 12.4, 6.6, 8.9) | rect(cx - 1.5, 2.5, 3, 2.5); por_hp |= rect(cx - 7.8, 22.3, 15.7, 2.8)
gold = rect(57.3, 140.5, 37.5, 37.8); gold_in = rect(58.8, 142, 34.5, 34.8)
item = rect(100.5, 140.5, 37.5, 37.8); item_in = rect(102, 142, 34.5, 34.8)
ELEMS = [  # (名字, 掩膜) —— 先到先得
    ('小地图·英雄头像环', champ & mm),
    ('小地图·小兵点', mins & mm),
    ('小地图·塔', boxes({'塔'}, 9.5, 11.5) & mm),
    ('小地图·水晶 / 泉水', boxes({'水晶', '泉水'}, 12, 12) & mm),
    ('小地图·营地 / 龙坑', boxes({'营地', '龙坑'}, 8, 8) & mm),
    ('小地图·河蟹（眼睛图标，推断）', crab & mm),
    ('小地图·黑边', border),
    ('小地图·底图（含迷雾、镜头框）', mm),
    ('头像行·头像', por_face), ('头像行·环 + 顶点', por_ring), ('头像行·血条', por_hp),
    ('金币框·图标 + 数字', gold_in), ('金币框·边框', gold),
    ('物品格·图标', item_in), ('物品格·边框', item),
    ('齿轮键', circ(205.4, 69.5, 11.45)), ('右侧键（齿轮下）', circ(205.4, 96, 11.45)),
]
d = np.abs(A - R).max(2); D = d > TH
def edges(img):
    g = img.mean(2); gx = ndi.sobel(g, 1); gy = ndi.sobel(g, 0); return np.hypot(gx, gy) > 120
Ea, Er = edges(A), edges(R)
Ea_d, Er_d = ndi.binary_dilation(Ea, iterations=2), ndi.binary_dilation(Er, iterations=2)
taken = np.zeros((H, Wd), bool); rows = []
for name, m in ELEMS:
    m = m & ~taken; taken |= m; n = int(m.sum())
    if n == 0: continue
    dp = int((D & m).sum())
    ca = np.median(A[m], 0).astype(int).tolist(); cr = np.median(R[m], 0).astype(int).tolist()
    e_miss = int((Er & ~Ea_d & m).sum()); e_extra = int((Ea & ~Er_d & m).sum())
    la, lr = float(A[m].mean()), float(R[m].mean())
    rows.append({'elem': name, 'px': n, 'diff_px': dp, 'pct': round(100 * dp / n, 1), 'median_ours': ca, 'median_ref': cr,
                 'edge_missing': e_miss, 'edge_extra': e_extra, 'lum_ours': round(la, 1), 'lum_ref': round(lr, 1)})
tot = int(taken.sum()); tdp = int((D & taken).sum())
out = {'shot': sys.argv[1], 'label': sys.argv[2] if len(sys.argv) > 2 else '', 'threshold': TH, 'hud_px': tot, 'hud_diff_px': tdp, 'hud_pct': round(100 * tdp / tot, 2), 'elems': rows}
if len(sys.argv) > 3: json.dump(out, open(sys.argv[3], 'w'), ensure_ascii=False, indent=1)
print(json.dumps({k: v for k, v in out.items() if k != 'elems'}, ensure_ascii=False))
for r in sorted(rows, key=lambda r: -r['diff_px']): print(f"{r['elem']:<22} {r['diff_px']:>7} / {r['px']:>7} ({r['pct']:>5}%)  ours {r['median_ours']} ref {r['median_ref']}  edge -{r['edge_missing']} +{r['edge_extra']}  lum {r['lum_ours']}/{r['lum_ref']}")
