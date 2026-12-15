"""第六轮对照关键帧：python3 tools/wrfx/review_r5r6.py <r5录屏目录> <r6录屏目录> <输出目录>。每张：上排 r5、下排 r6（同一事件帧），可选放大裁切。"""
import sys, os
from PIL import Image, ImageDraw, ImageFont
R5, R6, OUT = sys.argv[1], sys.argv[2], sys.argv[3]; os.makedirs(OUT, exist_ok=True)
F = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 26)
def img(d, sc, f): return Image.open(f'{d}/{sc}_after/{f:05d}.jpg').convert('RGB')
def sheet(name, sc, frames, crop=None, scale=1):
    rows = []
    for tag, d in (('r5', R5), ('r6', R6)):
        ims = []
        for f in frames:
            im = img(d, sc, f)
            if crop: im = im.crop(crop).resize((int((crop[2]-crop[0])*scale), int((crop[3]-crop[1])*scale)), Image.LANCZOS)
            dr = ImageDraw.Draw(im); dr.rectangle((0, 0, 190, 34), fill=(0, 0, 0)); dr.text((6, 3), f'{tag} f{f}', font=F, fill=(255, 235, 150)); ims.append(im)
        rows.append(ims)
    W, H = rows[0][0].size; c = Image.new('RGB', (W*len(frames), H*2))
    for j, ims in enumerate(rows):
        for i, im in enumerate(ims): c.paste(im, (i*W, j*H))
    c.save(f'{OUT}/{name}.png'); print(name, c.size)
sheet('shield_r5_r6', 'shield', [30, 60, 90])
sheet('shield_zoom_r5_r6', 'shield', [40, 70], crop=(330, 190, 630, 410), scale=2.2)
sheet('turret_smoke_debris_r5_r6', 'turret', [48, 54, 62])
sheet('turret_smoke_debris_zoom_r5_r6', 'turret', [48, 56, 66], crop=(330, 200, 690, 470), scale=1.8)
sheet('asheR_frostmist_r5_r6', 'asheR', [22, 24, 30])
sheet('asheR_frostmist_zoom_r5_r6', 'asheR', [24, 30], crop=(330, 40, 750, 330), scale=1.6)
sheet('recall_arrive_r5_r6', 'recall', [262, 268, 272])
sheet('recall_arrive_zoom_r5_r6', 'recall', [264, 270], crop=(330, 140, 630, 400), scale=2.0)
sheet('recall_channel_r5_r6', 'recall', [60, 120, 200])
