#!/usr/bin/env python3
# 手机版 M3：改前 / 改后对比图 + 和牵手实拍截图的并排图。用法：python3 tools/shots/m3_compare.py
import os, glob
from PIL import Image, ImageDraw, ImageFont
OUT = os.environ.get('M3_OUT', '/workspace/share/aram3d/deploy/m3_mobile_landscape')
S, C = f'{OUT}/shots', f'{OUT}/compare'
USER = '/workspace/share/aram3d/deploy/3_rooms/user_bug/02_iphone_landscape_select_small.png'
FONT = '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
f = lambda n: ImageFont.truetype(FONT, n)
DEVN = {'iphoneTb': 'iPhone 14 横屏·带工具栏 844×340', 'iphoneFs': 'iPhone 14 横屏·全屏 844×390', 'seTb': 'iPhone SE 横屏·带工具栏 667×325', 'pixel': 'Pixel 7 横屏 863×360', 'i16': 'iPhone 16 Pro 横屏·带工具栏 874×340'}
W = 1100
def fit(im, w): return im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
def panel(ims, caps, title, w=W):
    ims = [fit(i.convert('RGB'), w) for i in ims]; hh = max(i.height for i in ims); top = 90
    out = Image.new('RGB', (w * len(ims) + 20 * (len(ims) + 1), hh + top + 20), (24, 24, 28)); d = ImageDraw.Draw(out)
    d.text((20, 10), title, font=f(30), fill=(240, 230, 200))
    for k, (im, cap) in enumerate(zip(ims, caps)):
        x = 20 + k * (w + 20); d.text((x, 52), cap, font=f(24), fill=(200, 200, 210)); out.paste(im, (x, top))
    return out
os.makedirs(C, exist_ok=True); made = []
for a in sorted(glob.glob(f'{S}/after_*_*.png')):
    name = os.path.basename(a)[len('after_'):]; b = f'{S}/before_{name}'
    if not os.path.exists(b): continue
    dev, page = name.split('_', 1); page = page[:-4]
    o = panel([Image.open(b), Image.open(a)], ['改前（1282fed）', '改后（M3）'], f'{DEVN.get(dev, dev)} · {page}')
    p = f'{C}/{dev}_{page}.png'; o.save(p, optimize=True); made.append(p)
# 并排：牵手实拍（iPhone 16 Pro，874×402pt @3x）| 改前模拟 | 改后模拟。模拟 = 874×340 画布截图贴到 y=62，上方 62px 用页面底色填（iOS 26 横屏顶部被遮区域显示页面底色，推断，见 README）
def sim(p, bg):
    im = Image.open(p).convert('RGB'); k = im.width / 874; full = Image.new('RGB', (im.width, round(402 * k)), bg); full.paste(im, (0, round(62 * k))); return full
bi, ai = f'{S}/before_i16_06_select.png', f'{S}/after_i16_06_select.png'
if os.path.exists(USER) and os.path.exists(bi) and os.path.exists(ai):
    o = panel([Image.open(USER), sim(bi, (5, 8, 13)), sim(ai, (10, 26, 40))], ['牵手实拍（iPhone 16 Pro 横屏）', '改前·Chrome 模拟 874×340 + 顶部 62px 页面底色 #05080d', '改后·同样模拟，底色 #0a1a28'], '选英雄 · 和牵手实拍截图并排（模拟方式见 README「黑带」一节）', w=900)
    p = f'{C}/sidebyside_user_select_i16.png'; o.save(p, optimize=True); made.append(p)
print('\n'.join(made)); print(len(made), '张')
