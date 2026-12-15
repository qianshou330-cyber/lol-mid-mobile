# 分区域映射工具（gap/rift_hud 第 6 轮）：世界 (x,z) → 小地图内框归一化 (u,v) 的分片仿射（Delaunay 三角剖分，逐三角形线性插值）。
# 控制点 = 我们游戏里的真实世界坐标 ↔ 参考图（ref_wildrift/wr_minimap_ref.png，只按路径读，不复制、不内嵌像素）上同一地标的位置：
#   - 18 座塔（外塔 / 二塔 / 高地塔）：在参考图上用红塔图标做模板匹配（模板在运行时从参考图里取，不落盘），
#     蓝方被头像 / 小兵盖住的 3 座（上路二塔、下路二塔、下路外塔）按地图中心对称（S = 蓝 + 红 = (812, 459) 设备像素，其余 6 对实测一致）补；
#   - 两边泉水（内框角上）、两边水晶（参考图里方框圆环图标）、10 个营地（橙色图标颜色分块）、小龙坑（V 图标）、大龙坑（小龙坑关于 S 的对称点）。
#   - 外圈 12 个点：用全部控制点最小二乘拟合的全局仿射延伸到地图外，保证整张内框都落在三角网里。
# 输出：写进描图 JSON 的 "warp" 字段（Riot 衍生数据，不进 git）：w = 世界坐标，n = 归一化坐标，t = 三角形下标。
# 用法：python3 tools/rift_hud/wr_warp.py [JSON路径]
import json, sys
import numpy as np, cv2
from scipy.spatial import Delaunay
REF = '/workspace/share/aram3d/gaps/rift_hud/ref_wildrift/wr_minimap_ref.png'
OUT = sys.argv[1] if len(sys.argv) > 1 else '/workspace/aram3d/assets_riot/public/riot/ui/rift_minimap_wr.json'
X0, Y0, BOX = 192, 17, 428
S = np.array([812.0, 459.0])
ref = cv2.imread(REF)
# 红塔模板（红方中路高地塔，中心在塔身「5」处），在内框里找局部最大
T = ref[95 - 13:95 + 14, 540 - 10:540 + 11]
ax0, ay0 = 180, 5
R = cv2.matchTemplate(ref[ay0:457, ax0:632], T, cv2.TM_CCOEFF_NORMED)
def peak(x, y, rad=7):
    sx, sy = x - ax0 - 10, y - ay0 - 13
    ty, tx = max(0, sy - rad), max(0, sx - rad)
    win = np.ascontiguousarray(R[ty:sy + rad + 1, tx:sx + rad + 1])
    _, mv, _, ml = cv2.minMaxLoc(win)
    return (tx + ml[0] + ax0 + 10, ty + ml[1] + ay0 + 13, round(float(mv), 2))
# 初值（人工在参考图上点的大概位置）→ 模板匹配精修
red = {'outer_top': (307, 24), 'inner_top': (435, 24), 'inhibitor_top': (524, 30),
       'outer_mid': (457, 191), 'inner_mid': (493, 128), 'inhibitor_mid': (540, 95),
       'outer_bot': (612, 331), 'inner_bot': (612, 200), 'inhibitor_bot': (605, 111)}
blue_vis = {'outer_top': (199, 128), 'outer_mid': (355, 268), 'inner_mid': (318, 331),
            'inhibitor_top': (207, 347), 'inhibitor_mid': (272, 364), 'inhibitor_bot': (288, 429)}
mirror = {'top': 'bot', 'mid': 'mid', 'bot': 'top'}
ref_pts = {}
for k, p in red.items(): ref_pts[('red', k)] = peak(*p)
for k, p in blue_vis.items(): ref_pts[('blue', k)] = peak(*p)
for k in red:
    if ('blue', k) not in ref_pts:
        sub, lane = k.split('_'); rp = ref_pts[('red', f'{sub}_{mirror[lane]}')]
        ref_pts[('blue', k)] = (S[0] - rp[0], S[1] - rp[1], 'sym')
# 世界坐标（我们游戏：tools/shots 探针读出的塔位，sub + 车道）
W_T = {('blue', 'outer_top'): (981, 10441), ('blue', 'outer_mid'): (5846, 6396), ('blue', 'outer_bot'): (10504, 1029),
       ('blue', 'inner_top'): (1512, 6699), ('blue', 'inner_mid'): (5048, 4812), ('blue', 'inner_bot'): (6919, 1483),
       ('blue', 'inhibitor_top'): (1169, 4287), ('blue', 'inhibitor_mid'): (3651, 3696), ('blue', 'inhibitor_bot'): (4281, 1253),
       ('red', 'outer_top'): (4318, 13875), ('red', 'outer_mid'): (8955, 8510), ('red', 'outer_bot'): (13866, 4505),
       ('red', 'inner_top'): (7943, 13411), ('red', 'inner_mid'): (9767, 10113), ('red', 'inner_bot'): (13327, 8226),
       ('red', 'inhibitor_top'): (10481, 13650), ('red', 'inhibitor_mid'): (11134, 11207), ('red', 'inhibitor_bot'): (13624, 10572)}
cps = []
for key, w in W_T.items(): cps.append((f'{key[0]}_{key[1]}', w, ref_pts[key][:2]))
dragon = (482.0, 323.0)
# 泉水：参考图上泉水平台被头像 / 基地圆角盖住，没有图标；放在内框角上（离角 ~13 设备像素），否则三角网外推会把出生点推到小地图外
fountain = (205.0, 432.0)
others = [('blue_fountain', (105, 134), fountain), ('red_fountain', (14576, 14693), tuple(S - fountain)), ('blue_nexus', (1550.7, 1660.3), (233.3, 400.5)), ('red_nexus', (13243, 13235), (577.3, 56.8)),
          ('dragon', (9837.7, 4397.8), dragon), ('baron', (5007.0, 10471.0), tuple(S - dragon)),
          ('Order Wolves', (3813.4, 6466.8), (278.7, 277.5)), ('Order Blue', (3893.9, 7869.8), (291.5, 225.0)),
          ('Order OwlBear', (2177.8, 8429.7), (244.3, 198.6)), ('Chaos Blue', (11031.7, 6990.8), (520.0, 235.5)),
          ('Order Red', (7765.2, 4020.2), (390.1, 312.1)), ('Chaos Red', (7101.9, 10900.5), (420.7, 148.2)),
          ('Chaos OwlBear', (12625.6, 6434.2), (566.5, 261.7)), ('Chaos Wolves', (10979.8, 8356.9), (532.0, 183.1)),
          ('Order Small Golems', (8390.0, 2675.0), (469.8, 380.6)), ('Chaos Small Golems', (6449.0, 12199.0), (341.1, 80.0))]
cps += others
names = [c[0] for c in cps]; Wp = np.array([c[1] for c in cps], float)
Np = (np.array([c[2] for c in cps], float) - [X0, Y0]) / BOX
# 全局仿射（外圈用）
A = np.c_[Wp, np.ones(len(Wp))]; cu = np.linalg.lstsq(A, Np[:, 0], rcond=None)[0]; cv_ = np.linalg.lstsq(A, Np[:, 1], rcond=None)[0]
ring = []
for x in (-3000, 7425, 17850):
    for z in (-3000, 7425, 17850):
        if (x, z) != (7425, 7425): ring.append((x, z))
for x, z in [(-3000, 2500), (2500, -3000), (17850, 12350), (12350, 17850)]: ring.append((x, z))
Rw = np.array(ring, float); Rn = np.c_[Rw, np.ones(len(Rw))] @ np.c_[cu, cv_]
allW = np.r_[Wp, Rw]; allN = np.r_[Np, Rn]
tri = Delaunay(allW).simplices
def area(P, t): a, b, c = P[t[0]], P[t[1]], P[t[2]]; return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
sw = [np.sign(area(allW, t)) for t in tri]; sn = [np.sign(area(allN, t)) for t in tri]
flips = [i for i, t in enumerate(tri) if sw[i] * sn[i] >= 0]  # 世界 z 朝上、图像 v 朝下 → 正常情况两者符号相反
print('control', len(cps), 'ring', len(ring), 'tris', len(tri), 'flipped', len(flips))
for i in flips: print(' flip', [names[j] if j < len(names) else f'ring{j - len(names)}' for j in tri[i]])
# 不是控制点、但小地图上也画图标的位置（门牙塔 / 兵营水晶 / 锋喙鸟 / 河蟹）：按三角网算出归一化坐标，写进 warp.clear，给 wr_trace.py 清墙用
EXTRA = [(1748, 2270), (2177, 1807), (13052, 12612), (12611, 13084), (3211, 3218), (3468, 1231), (1173, 3583),
         (11275, 13657), (11594, 11670), (13599, 11320), (6969, 5422), (7861, 9575), (4400, 9600), (10500, 5170)]
def w2n(x, z):
    for t in tri:
        P = allW[t]; a, b, c = P; den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
        l1 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (z - c[1])) / den; l2 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (z - c[1])) / den
        if min(l1, l2, 1 - l1 - l2) >= -1e-9: return l1 * allN[t[0]] + l2 * allN[t[1]] + (1 - l1 - l2) * allN[t[2]]
clear = [[round(float(a), 5), round(float(b), 5)] for a, b in (w2n(x, z) for x, z in EXTRA)]
d = json.load(open(OUT))
d['warp'] = {'note': '分片仿射：世界 (x,z) 三角网 → 内框归一化 (u,v)；tools/rift_hud/wr_warp.py 生成',
             'names': names + [f'ring{i}' for i in range(len(ring))],
             'w': [[round(float(a), 1), round(float(b), 1)] for a, b in allW],
             'n': [[round(float(a), 5), round(float(b), 5)] for a, b in allN],
             't': [[int(a), int(b), int(c)] for a, b, c in tri], 'clear': clear}
json.dump(d, open(OUT, 'w'), separators=(',', ':'))
json.dump({'control': [[n, list(map(float, w)), [round(float(p[0]) * BOX + X0, 1), round(float(p[1]) * BOX + Y0, 1)]] for n, w, p in zip(names, Wp, Np)],
           'turret_src': {f'{k[0]}_{k[1]}': [float(v[0]), float(v[1]), v[2]] for k, v in ref_pts.items()}, 'flips': len(flips)},
          open('/workspace/share/aram3d/gaps/rift_hud/wildrift/wr_warp_points.json', 'w'), ensure_ascii=False, indent=1)
for k, v in sorted(ref_pts.items()): print(k, v)
