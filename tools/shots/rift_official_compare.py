#!/usr/bin/env python3
# T-32 官方素材（只峡谷）：替换前（master）/ 替换后（gap/ui_flow）局内 HUD 并排对比，852×393 两张左右拼 + 每项放大框。
# 用法：python3 tools/shots/rift_official_compare.py [OUT=/workspace/share/aram3d/gaps/rift_online/ui_flow_clone/impl]
# 元素位置从 logs/official_<tag>_map11.json 读（getBoundingClientRect，CSS 像素）。截图是 Riot 素材的游戏画面，只放 /workspace/share，不进 git。
import sys, json, os, subprocess, hashlib
from PIL import Image, ImageDraw, ImageFont
OUT = sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/gaps/rift_online/ui_flow_clone/impl'
D = f'{OUT}/shots/official_assets'; C = f'{OUT}/compare/official_assets'; os.makedirs(C, exist_ok=True)
W, H = 852, 393
fp = subprocess.run(['fc-match', '-f', '%{file}', 'Noto Sans CJK SC'], capture_output=True, text=True).stdout; f = ImageFont.truetype(fp, 14)
def load(tag, kind='hud'): return Image.open(f'{D}/{tag}_map11_{kind}.png').convert('RGB').resize((W, H), Image.LANCZOS)
def js(tag): return json.load(open(f'{OUT}/logs/official_{tag}_map11.json'))
def lab(im, t):
    d = ImageDraw.Draw(im); tw = d.textlength(t, font=f); d.rectangle((0, H - 22, tw + 12, H), fill=(0, 0, 0)); d.text((6, H - 21), t, font=f, fill=(255, 255, 0)); return im
ITEMS = [  # (编号, 名称, 元素选择器, 用哪张图)
    ('1', '金币 goldicon.png', ['.mh-coin'], 'hud'),
    ('1b', '商店标题金币 goldicon.png', ['#mh-shop .coin'], 'shop'),
    ('2', '设置齿轮 clarity_hudatlas', ['.mh-gear'], 'hud'),
    ('3', '顶栏 VS Beaufort', ['.mh-score .sc i'], 'hud'),
    ('6', 'Beaufort 比分/计时/金币数字', ['.mh-score .sc b.b', '.mh-score .sc b.r', '.mh-gold .v'], 'hud'),
]
md5 = []
for n, name, sels, kind in ITEMS:
    try: a, b, ja, jb = load('before', kind), load('after', kind), js('before'), js('after')
    except Exception as e: print('缺', n, e); continue
    key = 'shop' if kind == 'shop' else 'hud'
    c = Image.new('RGB', (W * 2 + 6, H + 150), (30, 30, 30))
    for k, (im, j, t) in enumerate(((a, ja, f'替换前 master e654485'), (b, jb, f'替换后 gap/ui_flow · {name}'))):
        im = im.copy(); d = ImageDraw.Draw(im); boxes = []
        for s in sels:
            r = (j.get(key) or {}).get(s)
            if not r: continue
            x, y, w, h = r['rect']; boxes.append((x, y, w, h)); d.rectangle((x - 3, y - 3, x + w + 3, y + h + 3), outline=(255, 40, 40), width=2)
        c.paste(lab(im, t), (k * (W + 6), 0))
        src = Image.open(f'{D}/{"before" if k == 0 else "after"}_map11_{kind}.png').convert('RGB'); sc = src.size[0] / W; px = k * (W + 6) + 5
        for x, y, w, h in boxes:  # 每个框单独放大到高 140
            z = src.crop((int((x - 6) * sc), int((y - 6) * sc), int((x + w + 6) * sc), int((y + h + 6) * sc))); zr = 140 / z.size[1]
            z = z.resize((max(1, int(z.size[0] * zr)), 140), Image.LANCZOS); c.paste(z, (px, H + 5)); px += z.size[0] + 8
    fn = f'{C}/official_{n}_before_after_852x393.png'; c.save(fn); md5.append(f'{hashlib.md5(open(fn, "rb").read()).hexdigest()}  {os.path.basename(fn)}')
# ④⑤ 是大厅流程页（master 手机端没有这两页）：左 = master 同阶段截图（shots/base_*），右 = 我们（shots/flow_*）
for n, b0, b1, name in (('4', 'base_09_plan', 'flow_09_plan', '準備開戰 官方 map-south + pin_me'), ('5', 'base_02_party', 'flow_01_mode', '选模式 官方 game-select-icon-active / default')):
    pa, pb = f'{OUT}/shots/{b0}.png', f'{OUT}/shots/{b1}.png'
    if not (os.path.exists(pa) and os.path.exists(pb)): print('缺', n); continue
    c = Image.new('RGB', (W * 2 + 6, H), (30, 30, 30))
    c.paste(lab(Image.open(pa).convert('RGB').resize((W, H), Image.LANCZOS), f'替换前 master e654485（{b0[5:]}，master 无此页）'), (0, 0))
    c.paste(lab(Image.open(pb).convert('RGB').resize((W, H), Image.LANCZOS), f'替换后 gap/ui_flow · {name}'), (W + 6, 0))
    fn = f'{C}/official_{n}_before_after_852x393.png'; c.save(fn); md5.append(f'{hashlib.md5(open(fn, "rb").read()).hexdigest()}  {os.path.basename(fn)}')
open(f'{C}/md5.txt', 'w').write('\n'.join(md5) + '\n'); print('\n'.join(md5))
