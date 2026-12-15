#!/usr/bin/env python3
"""T-24 gap/lobby ② 选模式：从牵手真机图 ref_05（2796×1290 = iPhone 16 横屏 852×393 @3.282，港台服）做页面底图。
底图 = 原图只抹掉「我们要自己画的文字」（小矩形 inpaint）；圆形模式徽章 / 金色双弧 / 奖励卡 / 头像 / 返回箭头 / 问号 / 锁 / 信息键等图形原样保留在底图里
（它们没有单独拆图；要拆成独立素材请交美术，见 02_mode/README.md）。输出按 Riot 素材对待：不进 git（assets_ref/ 已 gitignore），运行时 /ref/mode/bg_mode2.jpg。
用法：python3 tools/lobby/crop_mode_assets.py [输出目录=assets_ref/public/ref]"""
import sys, os
import numpy as np, cv2
SRC = '/workspace/share/aram3d/gaps/lobby_match_ref/orig_user10/ref_05_f0a5f173.png'
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../assets_ref/public/ref')
S = 2796 / 852
img = cv2.imread(SRC, cv2.IMREAD_COLOR)
# 要抹的文字（852 坐标，含 1px 余量）；图标（箭头 / ? / 锁 / 信息键 / 头像 / 卡面）不抹
TEXT = {
  'title':   (88, 9, 141, 26),
  'center':  (385, 53, 477, 70),
  'lock_t':  (105, 122, 149, 138),    # 傳奇積分（锁图标在 150 之后，不抹）
  'lock_s':  (105, 138, 160, 150),    # 於大師III解鎖
  'rank':    (105, 190, 148, 205),    # 積分對戰
  'pvp':     (105, 251, 166, 265),    # 玩家 VS 玩家
  'hint':    (328, 289, 507, 304),    # 提示行（? 图标在 508 之后，不抹）
  'rwd':     (670, 200, 730, 213),    # 再進行2場遊戲
  'cnt':     (704, 230, 745, 243),    # 0/9,066
  'tab1':    (113, 363, 203, 381),    # 主要模式：S23
  'tab2':    (426, 363, 484, 381),    # 冒險模式
  'tab3':    (706, 363, 740, 381),    # 自訂
}
# 只抹文字笔画：矩形内「和 17×17 中值滤波差 > 阈值」的像素（文字比底色亮 / 暗得多），膨胀 2px 后 inpaint；其余像素（光晕、山脉、金色选中光）原样
med = cv2.medianBlur(img, 25)
m = np.zeros(img.shape[:2], np.uint8)
FAINT = {'lock_t', 'lock_s', 'rank', 'cnt'}  # tab2 / tab3 的灰字比雾底亮 50+，阈值 3 会把整片雾带进蒙版（填出一块块亮斑）→ 走默认 12 以上  # 灰暗文字：阈值放低
for k, (x0, y0, x1, y1) in TEXT.items():
    a, b, c, d = round(y0 * S), round(y1 * S), round(x0 * S), round(x1 * S)
    dev = np.abs(img[a:b, c:d].astype(np.int16) - med[a:b, c:d].astype(np.int16)).max(axis=2)
    if k == 'hint':  # 提示行有半透明深色底条：用「比底条亮得多」的亮度阈值，只抹字，不动底条边缘
        g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)[a:b, c:d]; sub = img[a:b, c:d].astype(np.int16); gold = (sub[:, :, 2] > 130) & (sub[:, :, 2] - sub[:, :, 0] > 28)  # 金字（R 高 B 低）
        m[a:b, c:d] = np.where((g > 165) | gold, 255, 0)
    else:
        m[a:b, c:d] = np.where(dev > (3 if k in FAINT else 22 if k in ('tab2', 'tab3') else 12), 255, 0)
m = cv2.dilate(m, np.ones((3, 3), np.uint8), iterations=3)
out = cv2.inpaint(img, m, 4, cv2.INPAINT_TELEA)
# 页签 2 / 3：山脚雾上的灰字，Telea 会把上方亮雾带进来 → 改用「只取同矩形内没被盖住的像素做归一化平均」填（保持原来的明暗，不提亮）
for k in ('tab2', 'tab3'):
    x0, y0, x1, y1 = TEXT[k]; a, b, c, d = round(y0 * S), round(y1 * S), round(x0 * S), round(x1 * S)
    mm = m[a:b, c:d] > 0; keep = (~mm).astype(np.float32)[..., None]; src = img[a:b, c:d].astype(np.float32)
    for ks in (7, 15, 31):
        num = cv2.blur(src * keep, (ks, ks)); den = cv2.blur(keep[..., 0], (ks, ks))[..., None]
        fill = num / np.maximum(den, 1e-3); ok = den[..., 0] > 0.15
        sel = mm & ok; out[a:b, c:d][sel] = fill[sel].clip(0, 255).astype(np.uint8); mm = mm & ~ok; keep = np.where(mm[..., None], 0, 1).astype(np.float32)
os.makedirs(os.path.join(OUT, 'mode'), exist_ok=True)
cv2.imwrite(os.path.join(OUT, 'mode', 'bg_mode2.jpg'), out, [cv2.IMWRITE_JPEG_QUALITY, 92])
print('->', os.path.join(OUT, 'mode', 'bg_mode2.jpg'))
