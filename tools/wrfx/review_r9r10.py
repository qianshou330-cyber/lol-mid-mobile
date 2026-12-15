"""第十轮对照关键帧：python3 tools/wrfx/review_r9r10.py <r9录屏目录> <r10录屏目录> <输出目录>。每张：上排 r9、下排 r10（同一事件帧），另附放大裁切。"""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont
R6, R7, OUT = sys.argv[1], sys.argv[2], sys.argv[3]; os.makedirs(OUT, exist_ok=True)
F = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 26)
def img(d, sc, f): return Image.open(f'{d}/{sc}/{f:05d}.jpg').convert('RGB')
def ev(sc, pred):
    T = json.load(open(f'{R7}/{sc}.json'))['trace']
    for i, t in enumerate(T):
        if pred(t, T[i - 1] if i else None): return i
def sheet(name, sc, frames, crop=None, scale=1, extra=()):
    rows = []
    for tag, d, s in (('r9', R6, sc + '_after'), ('r10', R7, sc + '_after'), *extra):
        if not os.path.isdir(f'{d}/{s}'): continue
        ims = []
        for f in frames:
            im = img(d, s, f)
            if crop: im = im.crop(crop).resize((int((crop[2]-crop[0])*scale), int((crop[3]-crop[1])*scale)), Image.LANCZOS)
            dr = ImageDraw.Draw(im); dr.rectangle((0, 0, 190, 34), fill=(0, 0, 0)); dr.text((6, 3), f'{tag} f{f}', font=F, fill=(255, 235, 150)); ims.append(im)
        rows.append(ims)
    W, H = rows[0][0].size; c = Image.new('RGB', (W*len(frames), H*len(rows)))
    for j, ims in enumerate(rows):
        for i, im in enumerate(ims): c.paste(im, (i*W, j*H))
    c.save(f'{OUT}/{name}.png'); print(name, c.size)
hit = ev('asheR_after', lambda t, p: p and p['wr'] and p['wr']['live']['arrows'] > 0 and t['wr']['live']['arrows'] == 0) or 25
ar = ev('recall_after', lambda t, p: p and p['wr'] and p['wr']['live']['recall'] > 0 and t['wr']['live']['recall'] == 0) or 280
sheet('shield_r9_r10', 'shield', [30, 60, 90])
sheet('shield_zoom_r9_r10', 'shield', [40, 70], crop=(330, 190, 630, 410), scale=2.2)
sheet('turret_smoke_debris_r9_r10', 'turret', [48, 54, 62, 80, 100])
sheet('turret_smoke_debris_zoom_r9_r10', 'turret', [48, 56, 66, 90], crop=(330, 200, 690, 470), scale=1.8)
sheet('asheR_trail_r9_r10', 'asheR', [hit - 8, hit - 4, hit - 1])
sheet('asheR_frostmist_r9_r10', 'asheR', [hit, hit + 3, hit + 8, hit + 20])
sheet('asheR_frostmist_zoom_r9_r10', 'asheR', [hit + 3, hit + 12], crop=(330, 40, 750, 330), scale=1.6)
ex = (('r9_wr', R7, 'recall_after_wr'),)
sheet('recall_arrive_r9_r10', 'recall', [ar - 6, ar, ar + 4, ar + 10], extra=ex)
sheet('recall_arrive_zoom_r9_r10', 'recall', [ar, ar + 6], crop=(330, 140, 630, 400), scale=2.0, extra=ex)
sheet('recall_channel_r9_r10', 'recall', [60, 120, 200])

# 第十轮新增：护盾（Lux 自己 + 盟友）圆形对比；命中点居中（r10 专有）；回城到达保留
sheet('shield_ring_r9_r10', 'shield', [40, 60], crop=(330, 120, 730, 420), scale=1.6)
mid = ev('asheRmid_after', lambda t, p: p and p['wr'] and p['wr']['live']['arrows'] > 0 and t['wr']['live']['arrows'] == 0) or 25
sheet('asheRmid_hit_r10', 'asheRmid', [mid, mid + 3, mid + 8, mid + 20])
