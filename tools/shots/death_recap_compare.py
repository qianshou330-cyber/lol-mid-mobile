"""gap #8 死亡回放对比图（原版一侧只用真实素材）：
  1) compare/condensed.png：左 = 原版游戏截图（League of Legends Wiki 「File:Death Recap V914.png」，9.14 版英文客户端，这是唯一找到的真实原版画面；不在本地 wad 里，只放在 .gap_assets/deathrecap/ref，不进 git），
     右 = 本项目精简视图关键帧裁切（放大到同宽）。版本 / 语言不同：原版截图是英文 9.14，本项目是当前 wad + zh_CN 文案。
  2) compare/detailed.png：详细视图没有找到原版截图 → 左侧只放 wad 原样贴图（deathrecapatlas 整张，标注各元素的 UV 框），图上写明「不是游戏截图」；右 = 本项目详细视图。
用法: python3 tools/shots/death_recap_compare.py [交付目录]"""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont
OUT = sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/gaps/death_recap'
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
FONT = '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
F = ImageFont.truetype(FONT, 18); FS = ImageFont.truetype(FONT, 13)
os.makedirs(os.path.join(OUT, 'compare'), exist_ok=True)
L = json.load(open(os.path.join(ROOT, 'config/deathrecap_layout.json')))['elements']
def ours(name, box):
    im = Image.open(os.path.join(OUT, 'keyframes', name)).convert('RGB'); w, h = im.size; s = h / 1200
    x0, y0, x1, y1 = box; X = lambda x: w / 2 + (x - 800) * s
    return im.crop((int(X(x0)), int(y0 * s), int(X(x1)), int(y1 * s)))
def panel(left, right, ltitle, lsub, rtitle, rsub, W=900):
    l = left.resize((W, int(W * left.height / left.width)), Image.LANCZOS); r = right.resize((W, int(W * right.height / right.width)), Image.LANCZOS)
    H = 70 + l.height + 70 + r.height + 10
    c = Image.new('RGB', (W + 20, H), (24, 24, 28)); d = ImageDraw.Draw(c)
    d.text((10, 6), ltitle, font=F, fill=(255, 220, 120)); d.text((10, 32), lsub, font=FS, fill=(200, 180, 120)); c.paste(l, (10, 60))
    y = 60 + l.height + 10; d.line([(0, y), (W + 20, y)], fill=(120, 120, 120), width=2)
    d.text((10, y + 6), rtitle, font=F, fill=(140, 220, 255)); d.text((10, y + 32), rsub, font=FS, fill=(150, 190, 220)); c.paste(r, (10, y + 60))
    return c
ref = Image.open(os.path.join(ROOT, '.gap_assets/deathrecap/ref/Death_Recap_V914.png')).convert('RGB')
oc = ours('dr01_condensed.png', (478, 55, 1118, 186))
panel(ref, oc, '原版：游戏截图（League of Legends Wiki「File:Death Recap V914.png」，9.14 版英文客户端）',
      '真实原版画面，但版本 / 语言和本项目不同；本地 wad 里没有原版截图。只用于对比，不进 git。',
      '本项目：精简视图（Overview + DeathRecapCondensed，当前 wad 布局 / 贴图 + zh_CN 文案）', 'gaps/death_recap/keyframes/dr01_condensed.png 顶部居中裁切，放大到同宽（中间的「你已被击杀」是 M5.3c 公告横幅，不是死亡回放）').save(os.path.join(OUT, 'compare/condensed.png'))
at = Image.open(os.path.join(ROOT, '.gap_assets/public/riot/ux/deathrecap/deathrecapatlas.png')).convert('RGBA'); bg = Image.new('RGBA', at.size, (40, 40, 60, 255)); bg.alpha_composite(at); d = ImageDraw.Draw(bg)
for k, e in L.items():
    if 'DRDetailed' not in k or not e.get('uv') or 'deathrecapatlas' not in e.get('tex', ''): continue
    u = e['uv']; d.rectangle([u[0], u[1], u[2], u[3]], outline=(255, 80, 200), width=2)
if (b := L.get('DeathRecap/DRDetailed/DRDetailedFrame/DRDetailed_Backdrop')): d.rectangle([b['sliceUs'][0], b['sliceVs'][0], b['sliceUs'][1], b['sliceVs'][3]], outline=(80, 255, 120), width=2)
od = ours('dr02_detailed.png', (478, 55, 1118, 640))
panel(bg.convert('RGB'), od, '原版：没有找到详细视图的原版截图 → 这里只放 wad 原样贴图（不是游戏截图）',
      'UI.wad assets/ux/deathrecap/deathrecapatlas.tex 整张；粉框 = DRDetailed 元素的 mTextureUV，绿框 = 背板 AtlasData3SliceV 范围',
      '本项目：详细视图（DRDetailed：每个来源一行，三色伤害条 + 技能分项）', 'gaps/death_recap/keyframes/dr02_detailed.png 顶部居中裁切').save(os.path.join(OUT, 'compare/detailed.png'))
print('ok')
