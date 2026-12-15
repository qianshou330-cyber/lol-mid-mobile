# gameplay1 nexus_v2：改前 / 改后 两排对比图（电脑端、失败方用）。用法：python3 tools/shots/nexus_v2_ba.py <out.png> <before_dir> <after_dir> "<名>:<t>" ...
import json, sys
from PIL import Image, ImageDraw, ImageFont
OUT, B, A = sys.argv[1:4]; cols = [c.split(':') for c in sys.argv[4:]]
font = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 16)
def get(d, t):
    info = json.load(open(f'{d}/info.json')); n = round(info['killFrame'] - 0.5 + t * info['FPS'])
    im = Image.open(f'{d}/{n:05d}.jpg').convert('RGB'); return im
w0, h0 = get(A, 0).size; W = 640; H = round(h0 * W / w0)
sheet = Image.new('RGB', (W * len(cols) + 4 * (len(cols) - 1), H * 2 + 4), (20, 20, 20))
for i, (name, t) in enumerate(cols):
    for r, (d, tag) in enumerate([(B, '改前 755f863'), (A, '改后')]):
        im = get(d, float(t)).resize((W, H)); dr = ImageDraw.Draw(im); s = f'{tag} {name} t={float(t):+.2f}s'
        dr.rectangle([0, 0, 8 + int(dr.textlength(s, font=font)), 22], fill=(0, 0, 0)); dr.text((4, 1), s, font=font, fill=(255, 230, 160)); sheet.paste(im, (i * (W + 4), r * (H + 4)))
sheet.save(OUT); print(OUT, sheet.size)
