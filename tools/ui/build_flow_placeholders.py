#!/usr/bin/env python3
# T-32 峡谷手机大厅流程：缺美术素材的「程序自绘占位图」（不是 Riot 素材、也不是参考图里的东西：纯渐变 / 几何形）。
# 输出 src/app/art_flow/*.png，前端 frontMobileRift.ts 直接 import。
# 替换约定：美术出图后「同名覆盖」src/app/art_flow/ 下对应文件（尺寸建议同下表，比例一致即可），不用改代码；
#   本脚本默认不覆盖已存在的文件（避免把美术图冲掉），要重新生成占位图加 --force。
# 用法：python3 tools/ui/build_flow_placeholders.py [--force]
import os, sys, math
from PIL import Image, ImageDraw, ImageFilter
D = os.path.join(os.path.dirname(__file__), '../../src/app/art_flow'); os.makedirs(D, exist_ok=True)
FORCE = '--force' in sys.argv
def save(im, name):
    p = os.path.join(D, name)
    if os.path.exists(p) and not FORCE: print('保留（已存在）', name); return
    im.save(p, optimize=True); print('写入', name, im.size)

# M-02 紫色极光山脉背景（占位：上深蓝 → 下紫的竖向渐变 + 两道模糊的青色极光带 + 底部暗色山形剪影）1024×472
W, H = 1024, 472; im = Image.new('RGB', (W, H))
px = im.load()
for y in range(H):
    t = y / (H - 1); c0, c1 = (14, 18, 52), (92, 64, 140)
    c = tuple(int(c0[i] + (c1[i] - c0[i]) * t ** 1.4) for i in range(3))
    for x in range(W): px[x, y] = c
aur = Image.new('L', (W, H), 0); d = ImageDraw.Draw(aur)
for k, (x0, y0, x1, y1) in enumerate([(-60, 40, 380, 110), (640, 0, 1100, 90)]):
    d.ellipse((x0, y0, x1, y1), fill=120 - 30 * k)
aur = aur.filter(ImageFilter.GaussianBlur(28)); im = Image.composite(Image.new('RGB', (W, H), (40, 170, 190)), im, aur)
mt = Image.new('L', (W, H), 0); d = ImageDraw.Draw(mt)
pts = [(0, H)] + [(x, H - 90 - 50 * math.sin(x / 70) - 30 * math.sin(x / 23 + 1)) for x in range(0, W + 1, 8)] + [(W, H)]
d.polygon(pts, fill=200); mt = mt.filter(ImageFilter.GaussianBlur(2))
im = Image.composite(Image.new('RGB', (W, H), (40, 32, 70)), im, mt)
save(im, 'bg_aurora.png')

# M-04 我的竖旗（占位：深色竖条 + 金色细边 + 底部金色 V 形尖）226×700
W, H = 226, 700; im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
body = [(0, 0), (W, 0), (W, H - 70), (W // 2, H - 10), (0, H - 70)]
d.polygon(body, fill=(14, 20, 32, 240))
for y in range(H - 70):
    a = int(40 * (1 - y / (H - 70))); d.line((2, y, W - 3, y), fill=(40, 70, 110, a))
d.line([(1, 0), (1, H - 70), (W // 2, H - 10), (W - 2, H - 70), (W - 2, 0)], fill=(200, 170, 110, 255), width=3)
d.line([(14, H - 92), (W // 2, H - 40), (W - 14, H - 92)], fill=(200, 170, 110, 255), width=4)
save(im, 'banner_me.png')

# M-03 空位的半透明蓝色光帘（占位）166×420
W, H = 166, 420; im = Image.new('RGBA', (W, H), (0, 0, 0, 0)); px = im.load()
for y in range(H):
    for x in range(W):
        fx = 1 - abs((x - W / 2) / (W / 2)) ** 3; fy = (1 - y / H) ** 0.8
        bottom = 1 if y < H - 40 else max(0, (H - y) / 40)
        a = int(110 * fx * fy * bottom); px[x, y] = (70, 120, 200, a)
save(im, 'banner_ghost.png')

# M-01 选模式页大徽章外的金色双弧环 + 暗色圆底（占位）400×400
S = 400; im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
d.ellipse((60, 60, S - 60, S - 60), fill=(10, 16, 40, 200), outline=(60, 80, 130, 255), width=2)
for k in range(0, 360, 6): r0, r1 = 118, 126; a = math.radians(k); d.line((S/2 + r0*math.cos(a), S/2 + r0*math.sin(a), S/2 + r1*math.cos(a), S/2 + r1*math.sin(a)), fill=(70, 90, 150, 255), width=2)
for a0 in (-40, 140): d.arc((10, 10, S - 10, S - 10), a0, a0 + 80, fill=(214, 178, 100, 255), width=5)
save(im, 'mode_ring.png')
