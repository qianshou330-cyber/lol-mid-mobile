"""polish：改前/改后对比图。每英雄一张 compare/<NN>_<英雄>.png（左改前 2×2，右改后 2×2），再拼 25 英雄总图 compare_all.jpg（5 列）。
用法: python3 tools/shots/vfx_montage.py /workspace/share/aram3d/polish/vfx"""
import sys, os, glob
from PIL import Image, ImageDraw, ImageFont
D = sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/polish/vfx'
os.makedirs(os.path.join(D, 'compare'), exist_ok=True)
try: F = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 34); FS = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 22)
except Exception: F = FS = ImageFont.load_default()
tiles = []
for b in sorted(glob.glob(os.path.join(D, 'before', '*.png'))):
    name = os.path.basename(b); a = os.path.join(D, 'after', name)
    if not os.path.exists(a): continue
    B, A = Image.open(b).convert('RGB'), Image.open(a).convert('RGB'); w, h = B.size
    im = Image.new('RGB', (w * 2 + 20, h + 50), (20, 22, 28)); im.paste(B, (0, 50)); im.paste(A, (w + 20, 50))
    d = ImageDraw.Draw(im); hero = name[3:-4]
    d.text((10, 6), f'{hero}  改前', font=F, fill=(230, 230, 230)); d.text((w + 30, 6), f'{hero}  改后', font=F, fill=(255, 220, 120))
    im.save(os.path.join(D, 'compare', name)); t = im.resize((im.width // 3, im.height // 3)); tiles.append(t)
if tiles:
    cols = 5; tw, th = tiles[0].size; rows = (len(tiles) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * tw, rows * th), (10, 10, 12))
    for i, t in enumerate(tiles): sheet.paste(t, ((i % cols) * tw, (i // cols) * th))
    sheet.save(os.path.join(D, 'compare_all.jpg'), quality=88); print(len(tiles), 'tiles', sheet.size)
