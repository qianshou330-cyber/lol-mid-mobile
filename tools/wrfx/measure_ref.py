"""gap/vfx_ingame：官方参考逐帧量化（不进 Riot 素材，只读 /workspace/share 下的官方录屏 / 截图）。
输出 JSON：每个量都带「文件@帧号 + 算法」。帧号 = 60fps 视频的 0 起帧序号。
用法：python3 tools/wrfx/measure_ref.py > /workspace/share/aram3d/gaps/vfx_1to1/ingame/metrics/ref_measure.json
"""
import subprocess, json, sys, numpy as np
from PIL import Image
D = '/workspace/share/aram3d/gaps/vfx_1to1/ingame/ref_official/'
IIG = '/workspace/share/aram3d/gaps/ref_sites/interfaceingame/league-of-legends-wild-rift-recall.png'
REFV = '/workspace/share/aram3d/gaps/ref_video_1205/src/ref_video.webm'
def frame(path, i, w=1146, h=646):
    b = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-vf', f'select=eq(n\\,{i})', '-vsync', '0', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True).stdout
    return np.frombuffer(b, np.uint8).reshape(h, w, 3).astype(np.float32) / 255
def hsv(a):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]; mx = a.max(-1); mn = a.min(-1); d = mx - mn + 1e-6
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    return h, d / (mx + 1e-6), mx
def topmean(px, q=0.8):
    if len(px) == 0: return None
    L = px @ np.array([0.2126, 0.7152, 0.0722]); k = L >= np.quantile(L, q)
    return [round(float(x) * 255) for x in px[k].mean(0)]
out = {}
# ---------- 回城：IIG recall.png（3840×2160，调色板 PNG）。人工定位的椭圆环中心 / 半径见 README，这里只取环带像素的颜色与角向亮度
im = np.array(Image.open(IIG).convert('RGB')).astype(np.float32) / 255
cx, cy, rx, ry = 1920.0, 1212.0, 150.0, 122.0   # 人工读数：rc_crop.png 中环外缘 x 270–570、y 490–735（crop 原点 1500,600）
yy, xx = np.mgrid[0:im.shape[0], 0:im.shape[1]]
rr = np.sqrt(((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2)
band = (rr > 0.80) & (rr < 1.02)
h, s, v = hsv(im); cyan = band & (h > 170) & (h < 215) & (s > 0.3) & (v > 0.55)
ang = (np.degrees(np.arctan2(yy - cy, xx - cx)) + 360) % 360
prof = [float(v[cyan & (ang >= a) & (ang < a + 30)].mean()) if (cyan & (ang >= a) & (ang < a + 30)).any() else 0.0 for a in range(0, 360, 30)]
# 径向剖面：环带内 → 外的平均亮度（找最亮半径 = 外缘亮线）
rad = [float(v[(rr >= r0) & (rr < r0 + 0.05) & (h > 170) & (h < 215)].mean()) if ((rr >= r0) & (rr < r0 + 0.05) & (h > 170) & (h < 215)).any() else 0.0 for r0 in np.arange(0.5, 1.1, 0.05)]
out['recall'] = {
  'src': 'gaps/ref_sites/interfaceingame/league-of-legends-wild-rift-recall.png（回城进度条 0.8，单张静帧）',
  'ring_outer_diameter_px': 300, 'hpbar_width_px': 310, 'ring_d_over_hpbar': round(300 / 310, 3),
  'ring_rim_rgb': topmean(im[cyan], 0.8), 'ring_mean_rgb': topmean(im[cyan], 0.0),
  'angular_value_30deg': [round(x, 3) for x in prof],
  'radial_value_0.50_to_1.05': [round(x, 3) for x in rad],
  'algo': '椭圆环带 0.80–1.02（归一化半径）内 hue 170–215°、S>0.3、V>0.55 的像素；rim = 亮度前 20% 均值；角向 = 每 30° 扇区 V 均值（0° = 屏幕右，顺时针）'}
# ---------- 拉克丝 W（护盾）：lux_2.mp4
L = frame(D + 'lux_2.mp4', 420); h, s, v = hsv(L)
lcx, lcy = 565, 335   # 人工读数：lux420_grid2.png（拉克丝身体中心）
yy, xx = np.mgrid[0:646, 0:1146]; rr = np.hypot(xx - lcx, yy - lcy)
gold = (h > 30) & (h < 62) & (s > 0.3) & (v > 0.6)
radial = [(int(r0), int((gold & (rr >= r0) & (rr < r0 + 3)).sum())) for r0 in range(30, 80, 3)]
mxc = max(c for _, c in radial); rim_r = max(r0 for r0, c in radial if c >= 0.5 * mxc) + 1.5   # 外缘 = 计数 ≥ 峰值一半的最外一圈
rimpx = L[gold & (np.abs(rr - rim_r) < 4)]
inner = L[(rr < rim_r - 12) & (rr > 20) & gold]
pop = frame(D + 'lux_2.mp4', 268); hp, sp, vp = hsv(pop)
popmask = (vp > 0.9) & (np.hypot(xx - 0, yy - 0) >= 0)
out['shield'] = {
  'src': 'gaps/vfx_1to1/ingame/ref_official/lux_2.mp4（Wild Rift 官网拉克丝 W 技能演示，1146×646 60fps）',
  'rim_radius_px@420': rim_r, 'champ_height_px@420': 70, 'rim_radius_over_champ_h': round(rim_r / 70, 3), 'center_from_feet_over_h': round((380 - 335) / 70, 3),
  'hpbar_width_px@420': 93, 'radial_gold_count': radial, 'rim_rgb': topmean(rimpx, 0.8), 'inner_rgb': topmean(inner, 0.0),
  'algo': '以人工标注的身体中心 (565,335)、头 y≈310 / 脚 y≈380 为准；gold = hue 30–62°、S>0.3、V>0.6；按 3px 半径环计数，计数 ≥ 峰值一半的最外一圈 = 护盾外缘半径'}
# ---------- 艾希 R：ashe_4.mp4
def blob(a, kind):
    h, s, v = hsv(a); m = (v > 0.85) & (s < 0.35) if kind == 'white' else (v > 0.8) & (s > 0.25) & (h > 170) & (h < 225)
    m[int(646 * .38):, int(1146 * .70):] = False; m[:65] = False; m[int(646 * .45):, :252] = False; return m
m178 = blob(frame(D + 'ashe_4.mp4', 178), 'white'); ys, xs = np.nonzero(m178)
flash_r = float(np.sqrt(len(xs) / np.pi))
m196 = blob(frame(D + 'ashe_4.mp4', 196), 'cyan')
from scipy import ndimage
lab, nl = ndimage.label(ndimage.binary_closing(m196, iterations=3)); sizes = ndimage.sum(np.ones_like(lab), lab, range(1, nl + 1)); m196 = (lab == 1 + int(np.argmax(sizes))) & m196   # 最大连通块 = 箭身 + 拖尾
ys2, xs2 = np.nonzero(m196)
P = np.stack([xs2, ys2], 1).astype(float); P -= P.mean(0); ev, evec = np.linalg.eigh(np.cov(P.T)); ax = evec[:, -1]
proj = P @ ax; trail_len = float(np.quantile(proj, 0.99) - np.quantile(proj, 0.01)); trail_w = float(2 * np.sqrt(ev[0]) * 2)
f433 = frame(D + 'ashe_4.mp4', 433); m433 = blob(f433, 'white') | blob(f433, 'cyan'); ys3, xs3 = np.nonzero(m433)
imp_r = float(np.sqrt(len(xs3) / np.pi))
fl = frame(D + 'ashe_4.mp4', 178); a1 = fl[m178]
tr = frame(D + 'ashe_4.mp4', 196)[m196]
out['asheR'] = {
  'src': 'gaps/vfx_1to1/ingame/ref_official/ashe_4.mp4（Wild Rift 官网艾希 R 技能演示，1146×646 60fps）',
  'champ_height_px@172': 46,
  'muzzle_flash_equiv_radius_px@178': round(flash_r, 1), 'muzzle_over_champ_h': round(flash_r / 46, 3), 'muzzle_rgb': topmean(a1, 0.5),
  'trail_length_px@196': round(trail_len, 1), 'trail_over_champ_h': round(trail_len / 46, 2), 'trail_width_px@196': round(trail_w, 1), 'trail_rgb': topmean(tr, 0.5),
  'impact_equiv_radius_px@433': round(imp_r, 1), 'impact_over_champ_h': round(imp_r / 46, 2), 'impact_rgb': topmean(f433[m433], 0.5),
  'algo': 'white = V>0.85 且 S<0.35；cyan = hue 170–225° 且 S>0.25、V>0.8；排除右下技能键 / 顶栏 / 左下摇杆；等效半径 = sqrt(像素数/π)；拖尾长度 = 最大连通块（闭运算 3 次后）主轴投影 1%–99% 分位差，宽度 = 次轴 2σ×2；艾希身高 46px 为 #172 人工读数'}
json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
