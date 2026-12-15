#!/usr/bin/env python3
"""T-31 第二阶段：把美术交付的 HUD 素材（只读，不改原文件）压缩 + 合图，输出到 src/ui/touch/art/（进 git）。
用法：python3 tools/ui/build_hud_atlas.py [美术目录=/workspace/share/aram3d/gaps/hud_arc/art]
- 大图（普攻键 / 技能环 / 摇杆底盘 / 小地图框 / 小地图遮罩）各自一个文件；小图合成一张 hud_atlas.png（shelf 打包，间隔 2px），坐标写进 hud_atlas.json。
- 全部转 PNG8（256 色 + alpha 量化）。04_recall_icon 用了 Riot 解包图，不进 git、不处理（回城键运行时直接用 /riot/hud/recall/teleporthome.png）。
- 14 信号键没有功能、13 单图标 / 12 里没有数据的（延迟 / FPS / 蓝条）、15 推车（头顶血条是 Riot 原版贴图）暂不使用，不进包。
替换美术：同文件名覆盖美术目录里的 png，重跑本脚本即可（CSS 按百分比取图，换图不改尺寸比例就不用动代码）。"""
import json, os, sys
from PIL import Image
SRC = sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/gaps/hud_arc/art'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../src/ui/touch/art')
os.makedirs(OUT, exist_ok=True)
SINGLE = {'attack': '01_attack_sword.png', 'skillring': '02_skill_ring.png', 'joybase': '09_joystick_base.png', 'mmframe': '10_minimap_frame.png', 'mmmask': '10_minimap_mask.png'}
ATLAS = {'lvcyan': '03_levelup_cyan.png', 'lvgold': '03_levelup_gold.png', 'lasthit': '05_lasthit_icon.png', 'trinket': '06_trinket_icon.png',
         'itemframe': '07_active_item_frame.png', 'itembadge': '07_active_item_badge.png', 'coins': '08_gold_coins.png', 'goldbox': '08_gold_box_frame.png',
         'joyknob': '09_joystick_knob.png', 'allyring': '11_ally_ring.png', 'allybg': '11_ally_hpbar_bg.png', 'allyfill': '11_ally_hpbar_fill.png',
         'topbg': '12_topbar_bg.png', 'topshield': '12_topbar_shield.png', 'topvs': '12_topbar_vs.png', 'gear': '13_settings_gear_btn.png', 'recstrip': '16_rec_strip_bg.png'}
def q8(im: Image.Image) -> Image.Image:
    im = im.convert('RGBA'); p = im.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE); return p
def save(im: Image.Image, path: str):
    q8(im).save(path, optimize=True)
raw = 0; out = 0; info = {}
for k, f in SINGLE.items():
    p = os.path.join(SRC, f); im = Image.open(p); raw += os.path.getsize(p)
    if k == 'mmmask': im.convert('LA').save(os.path.join(OUT, f'{k}.png'), optimize=True)   # 遮罩只用 alpha：灰度 + alpha
    else: save(im, os.path.join(OUT, f'{k}.png'))
    out += os.path.getsize(os.path.join(OUT, f'{k}.png')); info[k] = list(im.size)
items = []
for k, f in ATLAS.items():
    p = os.path.join(SRC, f); im = Image.open(p).convert('RGBA'); raw += os.path.getsize(p); items.append((k, im))
items.sort(key=lambda t: -t[1].height)
AW, pad = 512, 2; x = y = rowh = 0; pos = {}
for k, im in items:
    if x + im.width + pad > AW: x = 0; y += rowh + pad; rowh = 0
    pos[k] = [x, y, im.width, im.height]; x += im.width + pad; rowh = max(rowh, im.height)
AH = y + rowh + pad; AH = (AH + 3) // 4 * 4
atlas = Image.new('RGBA', (AW, AH), (0, 0, 0, 0))
for k, im in items: atlas.paste(im, tuple(pos[k][:2]))
save(atlas, os.path.join(OUT, 'hud_atlas.png')); out += os.path.getsize(os.path.join(OUT, 'hud_atlas.png'))
json.dump({'atlas': [AW, AH], 'sprites': pos, 'single': info}, open(os.path.join(OUT, 'hud_atlas.json'), 'w'), ensure_ascii=False, indent=1)
print(f'原图 {raw} B → 压缩合图后 {out} B；atlas {AW}x{AH}；sprites {len(pos)}')
