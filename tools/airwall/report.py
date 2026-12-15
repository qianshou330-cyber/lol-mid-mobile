"""空气墙排查 ④：标注局内截图、画小地图标点、全图差异热力图、写 AUDIT.md（只读数据）"""
import json, math, base64, os, numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
A = '/workspace/share/aram3d/gaps/airwall'; D = f'{A}/data'; SH = f'{A}/shots'
import os; PUB = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../assets_riot/public/riot')
F = lambda s: ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc', s)
issues = json.load(open(f'{D}/issues.json')); shots = json.load(open(f'{SH}/shots.json')) if os.path.exists(f'{SH}/shots.json') else {}
mm = json.load(open(f'{PUB}/minimap/minimap.json'))['maps']
COL = {'red': (255, 60, 60), 'yellow': (255, 220, 0), 'white': (255, 255, 255), 'green': (60, 230, 90), 'cyan': (0, 220, 255)}
def txt(d, xy, s, c=(255, 255, 255), size=18):
    x, y = xy; f = F(size)
    for dx in (-2, -1, 0, 1, 2):
        for dy in (-2, -1, 0, 1, 2): d.text((x + dx, y + dy), s, font=f, fill=(0, 0, 0))
    d.text((x, y), s, font=f, fill=c)
# ---- 局内截图标注 ----
for sid, s in shots.items():
    raw = f'{SH}/{sid}_ingame_raw.png'
    if not os.path.exists(raw): continue
    im = Image.open(raw).convert('RGB'); d = ImageDraw.Draw(im)
    tr = [tuple(p) for p in s['trailS']]
    if len(tr) > 1: d.line(tr, fill=COL['cyan'], width=4)
    for (x, y), m in zip(s['marksS'], s.get('marks', [])):
        c = COL.get(m['c'], (255, 255, 0)); d.ellipse([x - 12, y - 12, x + 12, y + 12], outline=c, width=4); txt(d, (x + 14, y - 12), m['t'], c)
    (sx, sy), (ex, ey) = s['startS'], s['endS']
    d.ellipse([sx - 10, sy - 10, sx + 10, sy + 10], outline=COL['green'], width=4); txt(d, (sx + 12, sy + 4), '起点', COL['green'])
    d.ellipse([ex - 10, ey - 10, ex + 10, ey + 10], outline=COL['red'], width=4); txt(d, (ex + 12, ey + 4), '我们的落点/终点', COL['red'])
    iss = next(i for i in issues if sid.startswith(i['id']) and (sid == i['id'] or sid == i['id'] + 'b'))
    txt(d, (16, 60), f"#{iss['rank']} {iss['sev']} {iss['title']}", (255, 255, 255), 20)
    txt(d, (16, 88), f"起点 ({s['start'][0]:.0f},{s['start'][1]:.0f}) → 终点 ({s['end'][0]},{s['end'][1]})  {s['kind']} {s.get('champ')} {s.get('slot') or ''}", (220, 220, 220), 16)
    im.save(f'{SH}/{sid}_ingame.png')
# ---- 小地图标点（桌面小地图同一套线性映射 src/ui/minimap.ts w2c） ----
def w2m(m, x, z, S):
    b = mm[m]; return ((x - b['x0']) / (b['x1'] - b['x0']) * S, (1 - (z - b['z0']) / (b['z1'] - b['z0'])) * S)
for i in issues:
    m = i['map']; S = 640; im = Image.open(f'{PUB}/minimap/{mm[m]["image"]}').convert('RGB').resize((S, S)); d = ImageDraw.Draw(im)
    for k, (x, z) in enumerate(i['coords'][:12]):
        u, v = w2m(m, x, z, S); r = 11 if k == 0 else 7
        d.ellipse([u - r, v - r, u + r, v + r], outline=(255, 40, 40) if k == 0 else (255, 200, 0), width=3)
    u, v = w2m(m, *i['coords'][0], S); txt(d, (min(S - 120, u + 14), max(0, v - 14)), f"#{i['rank']}", (255, 60, 60), 22)
    txt(d, (8, S - 34), f"#{i['rank']} {i['sev']} ({i['coords'][0][0]:.0f},{i['coords'][0][1]:.0f})", (255, 255, 255), 18)
    im.save(f'{SH}/{i["id"]}_minimap.png')
# ---- 全图热力图：静态逐格差异 + 动态测试问题点密度 ----
for m in ['map11', 'map12']:
    st = json.load(open(f'{D}/static_{m}.json')); W, H = st['header']['W'], st['header']['H']; cs = st['header']['cellSize']; mn = st['header']['min']
    O = np.frombuffer(base64.b64decode(st['O']), np.uint8).reshape(H, W); G = np.frombuffer(base64.b64decode(st['G']), np.uint8).reshape(H, W)
    K = 3; img = np.zeros((H, W, 3), np.uint8); img[O == 1] = (150, 150, 150); img[O == 0] = (35, 35, 40)
    heat = np.zeros((H, W), np.float32)
    def cell(x, z): return int((x - mn[0]) // cs), int((z - mn[2]) // cs)
    wk = json.load(open(f'{D}/walk_{m}.json')); ds = json.load(open(f'{D}/dash_{m}.json'))
    pts = [(r['x'], r['z']) for r in wk['joy'] if r['flags']] + [(r['x'], r['z']) for r in wk['click'] if r['flags']] + [(r['sx'], r['sz']) for r in wk['struct'] if r['passedThrough']]
    for k, v in ds['spells'].items():
        for r in v['rows']:
            if r.get('cls') and r['cls'] != 'match': pts.append((r['x'], r['z']))
    for x, z in pts:
        cx, cz = cell(x, z)
        if 0 <= cx < W and 0 <= cz < H: heat[cz, cx] += 1
    hi = Image.fromarray(np.uint8(np.clip(heat / max(1, heat.max()) * 255 * 4, 0, 255))).filter(ImageFilter.GaussianBlur(3)); h = np.asarray(hi).astype(np.float32) / 255
    h = h / max(1e-6, h.max())
    hm = img.astype(np.float32); hm = hm * (1 - 0.75 * h[..., None]) + np.array([255, 140, 0], np.float32) * 0.75 * h[..., None]
    a = (O == 1) & (G == 0); p = (O == 0) & (G == 1)
    hm[a] = (255, 40, 40); hm[p] = (40, 120, 255)
    im = Image.fromarray(np.uint8(hm)).transpose(Image.FLIP_TOP_BOTTOM).resize((W * K, H * K), Image.NEAREST)
    d = ImageDraw.Draw(im)
    for i in [i for i in issues if i['map'] == m]:
        x, z = i['coords'][0]; u = (x - mn[0]) / cs * K; v = (H - (z - mn[2]) / cs) * K
        d.ellipse([u - 14, v - 14, u + 14, v + 14], outline=(255, 255, 255), width=3); txt(d, (u + 16, v - 14), f"#{i['rank']}", (255, 255, 255), 22)
    T = st['totals']
    leg = Image.new('RGB', (W * K, 150), (20, 20, 24)); dl = ImageDraw.Draw(leg)
    txt(dl, (12, 8), f"{'峡谷 Map11' if m == 'map11' else '大乱斗 Map12'}  原版 {os.path.basename(st['rawFile'])} vs 游戏 navgrid.bin（{W}×{H} 格，{cs:.0f}/格）", (255, 255, 255), 20)
    txt(dl, (12, 40), f"■红 空气墙（原版能站、我们被推开）{T['airwall']['cells']} 格   ■蓝 穿墙（原版不能站、我们能进）{T['passwall']['cells']} 格   噪点阈值 ≤{st['noiseThreshold']} 格", (255, 220, 220), 17)
    txt(dl, (12, 68), f"橙色 = 动态测试失败点密度（摇杆/点地/建筑/位移/闪现 {len(pts)} 个）灰 = 原版可走 黑 = 墙", (255, 200, 140), 17)
    txt(dl, (12, 96), f"静态墙格 100% 一致（{st['wallSame']}/{st['N']}）：差异只来自建筑碰撞；白圈 = AUDIT.md 问题编号", (200, 200, 200), 17)
    out = Image.new('RGB', (W * K, H * K + 150)); out.paste(leg, (0, 0)); out.paste(im, (0, 150)); out.save(f'{A}/heatmap_{m}.png')
print('done', len(shots), 'shots')
