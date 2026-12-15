# 世界坐标 → 手游小地图（参考图内框）仿射拟合。锚点 = 两边泉水、三路外塔（双方 6 座）、大龙坑、小龙坑。
# 参考点：ref 原图（2796×1290）设备像素，按网格人工读；蓝方下路外塔被右下角英雄头像盖住 → 不作为锚点。
# 内框 x 192..620, y 17..445 → 归一化 0..1（内框 = 131.6 − 2×0.67 描边 ≈ 130.3 CSS）。
import json, numpy as np
X0, Y0, X1, Y1 = 192, 17, 620, 445
S = 130.3
A = [  # name, world x, world z, ref dev x, ref dev y
 ('blue_fountain', 105, 134, 232, 400),
 ('red_fountain', 14576, 14693, 556, 60),
 ('blue_outer_top', 981, 10441, 200, 124),
 ('blue_outer_mid', 5846, 6396, 351, 262),
 ('red_outer_top', 4318, 13875, 300, 24),
 ('red_outer_mid', 8955, 8510, 456, 190),
 ('red_outer_bot', 13866, 4505, 611, 333),
 ('baron', 5007, 10471, 326, 142),  # 男爵坑 = 上河湾；橙圈 (394,99) 是红方野区营地，之前认错
 ('dragon', 9837.7, 4397.8, 476, 330),
]
P = np.array([[a[1], a[2], 1] for a in A], float)
U = np.array([(a[3] - X0) / (X1 - X0) for a in A]); V = np.array([(a[4] - Y0) / (Y1 - Y0) for a in A])
cu, *_ = np.linalg.lstsq(P, U, rcond=None); cv, *_ = np.linalg.lstsq(P, V, rcond=None)
print('u =', [float(f'{c:.9g}') for c in cu]); print('v =', [float(f'{c:.9g}') for c in cv])
rows = []
for i, a in enumerate(A):
    du = (P[i] @ cu - U[i]) * S; dv = (P[i] @ cv - V[i]) * S
    rows.append((a[0], round(float(du), 2), round(float(dv), 2), round(float(np.hypot(du, dv)), 2)))
for r in rows: print(r)
print('rms', round(float(np.sqrt(np.mean([r[3] ** 2 for r in rows]))), 2))
# 纯轴对齐（等比）对照
ax_u = np.array([a[1] / 14850 for a in A]); ax_v = np.array([1 - a[2] / 14850 for a in A])
print('axis rms', round(float(np.sqrt(np.mean(((ax_u - U) ** 2 + (ax_v - V) ** 2))) * S), 2))
json.dump({'anchors': A, 'u': cu.tolist(), 'v': cv.tolist(), 'residuals_css': rows, 'inner_box_dev': [X0, Y0, X1, Y1]}, open('wr_align.json', 'w'), indent=1)
