"""空气墙修复：改前 / 改后局内截图标注 + 左右拼图。用法：python3 tools/airwall/fix_compare.py <fix 目录> <issues.json>
输入 <dir>/shots_before|after/{shots.json,<id>_ingame_raw.png}（tools/airwall/shots.ts 产出）→ <dir>/<id>_compare.png"""
import json, os, sys
from PIL import Image, ImageDraw, ImageFont
D = sys.argv[1]; issues = {i['id']: i for i in json.load(open(sys.argv[2]))}
F = lambda s: ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc', s)
def txt(d, xy, s, c=(255, 255, 255), size=18):
    for dx in (-2, 0, 2):
        for dy in (-2, 0, 2): d.text((xy[0] + dx, xy[1] + dy), s, font=F(size), fill=(0, 0, 0))
    d.text(xy, s, font=F(size), fill=c)
def ann(tag, sid):
    m = json.load(open(f'{D}/shots_{tag}/shots.json')).get(sid); raw = f'{D}/shots_{tag}/{sid}_ingame_raw.png'
    if not m or not os.path.exists(raw): return None
    im = Image.open(raw).convert('RGB'); d = ImageDraw.Draw(im); tr = [tuple(p) for p in m['trailS']]
    if len(tr) > 1: d.line(tr, fill=(0, 220, 255), width=4)
    for (x, y), mk in zip(m['marksS'], m.get('marks', [])): d.ellipse([x - 12, y - 12, x + 12, y + 12], outline=(255, 255, 255), width=4); txt(d, (x + 14, y - 12), mk['t'])
    (sx, sy), (ex, ey) = m['startS'], m['endS']
    d.ellipse([sx - 10, sy - 10, sx + 10, sy + 10], outline=(60, 230, 90), width=4); txt(d, (sx + 12, sy + 4), '起点', (60, 230, 90))
    d.ellipse([ex - 10, ey - 10, ex + 10, ey + 10], outline=(255, 60, 60), width=4); txt(d, (ex + 12, ey + 4), '终点', (255, 60, 60))
    txt(d, (16, 16), ('改前 ' if tag == 'before' else '改后 ') + f"{m['kind']} {m.get('champ')} {m.get('slot') or ''}", (255, 220, 0), 26)
    txt(d, (16, 52), f"起点 ({m['start'][0]:.0f},{m['start'][1]:.0f}) → 终点 ({m['end'][0]},{m['end'][1]})", (230, 230, 230), 18)
    return im
ids = set()
for tag in ('before', 'after'):
    p = f'{D}/shots_{tag}/shots.json'
    if os.path.exists(p): ids |= set(json.load(open(p)).keys())
for sid in sorted(ids):
    a, b = ann('before', sid), ann('after', sid)
    if not a or not b: print('缺', sid); continue
    out = Image.new('RGB', (a.width + b.width + 8, a.height + 44), (20, 20, 20)); out.paste(a, (0, 44)); out.paste(b, (a.width + 8, 44))
    iss = issues.get(sid.rstrip('b'), {}); txt(ImageDraw.Draw(out), (12, 6), f"{sid} {iss.get('title', '')}", (255, 255, 255), 22)
    out.save(f'{D}/{sid}_compare.png'); print('写', f'{D}/{sid}_compare.png')
