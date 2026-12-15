#!/usr/bin/env python3
"""第十轮：艾希 R 命中半径（命中点在画面中央，避免顶边截断）。
场景 asheRmid（tools/shots/vfx_ingame.ts：镜头 lookAt 直接对准被命中的敌人）。
口径同 measure_cap.ashe 的 impact_*：白 ∪ 青 掩膜 ∧ 与基准帧差>0.10 ∧ 不在 HUD 内，圆心 = 敌人身体中点，半径上限 3×身高；
峰值帧（命中区计数最大）等效半径 = sqrt(面积/π)/身高；另给 「被 HUD 矩形遮掉的圆盘比例」和「圆盘是否出画面」。
用法：python3 tools/wrfx/hit_mid.py <capdir> <scene_dir>   例如 /tmp/vfx_r10 asheRmid_after
"""
import sys, json, numpy as np
from PIL import Image
CAP, SC = sys.argv[1], sys.argv[2]
HUD = [(0, 0, 255, 200), (690, 0, 960, 62), (890, 40, 960, 230), (640, 235, 960, 540), (300, 430, 660, 540), (110, 300, 300, 490), (380, 0, 540, 32), (530, 200, 720, 250)]
HM = np.zeros((540, 960), bool)
for x0, y0, x1, y1 in HUD: HM[y0:y1, x0:x1] = True
def load(i): return np.asarray(Image.open(f'{CAP}/{SC}/{i:05d}.jpg').convert('RGB')).astype(np.float32) / 255
def hsv(a):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]; mx = a.max(-1); mn = a.min(-1); d = mx - mn + 1e-6
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    return h, d / (mx + 1e-6), mx
def wc(a):
    h, s, v = hsv(a); return ((v > 0.85) & (s < 0.35)) | ((v > 0.6) & (s > 0.25) & (h > 170) & (h < 225))
def topmean(px, q=0.5):
    L = px @ np.array([0.2126, 0.7152, 0.0722]); k = L >= np.quantile(L, q); return [round(float(x) * 255) for x in px[k].mean(0)]
T = json.load(open(f'{CAP}/{SC}.json')); tr = T['trace']; n = T['frames']
hf = tr[0]['hfoe']; Hp = hf['px'] * ((hf['y0'] + hf['H']) - max(hf['y0'], 0)) / hf['H']
hp = tr[0]['hp']
# 官方 impact_over_champ_h 除的是「艾希身高」（#172 她站画面中央 46px）。本场景艾希在画面外（屏幕位置不同，像素身高随位置变），所以取「艾希若站在命中点」的像素身高 = 敌人像素身高 × 艾希世界身高 / 敌人世界身高（同一屏幕位置，投影缩放相同）
Hash = Hp * hp['H'] / hf['H']; Hash_here = hp['px'] * ((hp['y0'] + hp['H']) - max(hp['y0'], 0)) / hp['H']
F = (tr[0]['foe']['x'], tr[0]['foe']['y'] - Hp * 0.5); base = load(2)
yy, xx = np.mgrid[0:540, 0:960]; disk = np.hypot(xx - F[0], yy - F[1]) < 3.0 * Hash
cnt = []
for i in range(n):
    a = load(i); m = wc(a) & (np.abs(a - base).max(-1) > 0.10) & ~HM & disk; cnt.append(int(m.sum()))
pk = int(np.argmax(cnt)); a = load(pk); m = wc(a) & (np.abs(a - base).max(-1) > 0.10) & ~HM & disk
r = float(np.sqrt(m.sum() / np.pi))
d2 = np.hypot(xx - F[0], yy - F[1]) < r
print(json.dumps({'scene': SC, 'foe_screen': [round(F[0]), round(F[1])], 'ashe_h_px_at_hit': round(Hash, 1), 'ashe_h_px_where_she_stands': round(Hash_here, 1), 'foe_h_px': round(Hp, 1), 'peak_f': pk, 'peak_px': cnt[pk],
  'impact_eq_r_over_h(艾希身高)': round(r / Hash, 2), 'impact_eq_r_px': round(r, 1), 'impact_rgb': topmean(a[m]),
  'hud_overlap_of_disk_pct': round(100 * float((HM & d2).sum()) / max(1, d2.sum()), 1),
  'disk_offscreen_pct': round(100 * (1 - float(((F[0] - r > 0) & (F[0] + r < 960) & (F[1] - r > 0) & (F[1] + r < 540))) ), 0),
  'series': cnt}, ensure_ascii=False))
