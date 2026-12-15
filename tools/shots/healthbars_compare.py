"""gap 头顶血条：拼「原版参考」+ 和本项目截图并排。
原版参考 = 原版贴图（spotlighthealthbaratlas / clarity_hudatlas 整张 png）按原版布局定义（config/healthbars_layout.json，wad 读数）逐元素摆放拼出来的，
不是游戏截图；文字按 bin 的字体描述（FZDHTK、字号、颜色）画。每张并排图左边标「原版：贴图 + 布局定义拼出」，右边标「本项目：游戏内截图」。
用法：python3 tools/shots/healthbars_compare.py <交付目录>（读 <目录>/keyframes/*.png，写 <目录>/compare/*.png 和 compare_all.png）
"""
import json, os, sys
from PIL import Image, ImageDraw, ImageFont
ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
OUT = sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/gaps/healthbars'
L = json.load(open(os.path.join(ROOT, 'config/healthbars_layout.json'), encoding='utf-8'))
C = json.load(open(os.path.join(ROOT, 'config/healthbars.json'), encoding='utf-8'))
ATL = os.path.join(ROOT, '.gap_assets/public/riot/ux/floatinghealthbars')
FONT = os.path.join(ROOT, 'assets_riot/public/riot/fonts/fzdhtk.ttf')
atlas = {n: Image.open(os.path.join(ATL, n + '.png')).convert('RGBA') for n in ['spotlighthealthbaratlas', 'clarity_hudatlas']}
E, S, HC = L['elements'], L['styles'], L['hudColors']
K = 3  # 放大倍数（像素放大，便于看清）

def put(img, e, ax, ay, ox, oy, tint=None, f0=0.0, f1=1.0, uv=None):
    uv = uv or e.get('uv'); pos, size = e.get('pos'), e.get('size')
    if not (uv and pos and size): return
    src = atlas[e.get('tex', 'spotlighthealthbaratlas')].crop(tuple(int(v) for v in uv)).resize((int(size[0]), int(size[1])), Image.BILINEAR)
    if tint:
        r, g, b, a = src.split(); r = r.point(lambda v: v * tint[0] // 255); g = g.point(lambda v: v * tint[1] // 255); b = b.point(lambda v: v * tint[2] // 255); src = Image.merge('RGBA', (r, g, b, a))
    x0 = int(round(size[0] * f0)); x1 = int(round(size[0] * f1))
    if x1 <= x0: return
    src = src.crop((x0, 0, x1, src.size[1]))
    img.alpha_composite(src, (int(ox + pos[0] - ax + x0), int(oy + pos[1] - ay)))

def ref_unit(scene, hp=0.62, shield=0.0, rel='enemy', level=None, name=None, mp=None, maxhp=1000):
    st = S[scene]; r = st['roles']; anc = E[r['Anchor']]; ax, ay = anc['pos']
    img = Image.new('RGBA', (300, 90), (0, 0, 0, 0)); ox, oy = 150, 80
    if scene == 'ChampBars':
        put(img, E[f'ChampBars/Borders/ChampFHB_LevelBox_Default_{C["levelBox"][rel]}'], ax, ay, ox, oy)
        put(img, E['ChampBars/Borders/ChampFHB_Border_Default'], ax, ay, ox, oy)
        if mp is not None: put(img, E['ChampBars/ParTypeData/ChampPAR_BarTextureBlue'], ax, ay, ox, oy, f1=mp)
        tot = max(1.0, hp + shield); put(img, E[f'ChampBars/Meters/ChampHP_BarTexture{C["champBarType"][rel]}'], ax, ay, ox, oy, f1=hp / tot)
        if shield: put(img, E['ChampBars/Meters/ChampHP_AShieldBarTexture'], ax, ay, ox, oy, f0=hp / tot, f1=1)
        bar = E[f'ChampBars/Meters/ChampHP_BarTexture{C["champBarType"][rel]}']; tk = C['ticks']; per = tk['standardHp']; micro = tk['microBelow3000']
        d = ImageDraw.Draw(img); bx, by = ox + bar['pos'][0] - ax, oy + bar['pos'][1] - ay; bw = bar['size'][0]
        k = 1
        while k * per / (micro + 1) < maxhp * tot:
            f = k * per / (micro + 1) / (maxhp * tot)
            if f >= min(1, tot): break
            major = k % (micro + 1) == 0; tex = atlas['spotlighthealthbaratlas'].crop(tuple(tk['tickUv'])).resize((2 if major else 1, 11 if major else 6))
            img.alpha_composite(tex, (int(bx + bw * f - (1 if major else 0)), int(by))); k += 1
        lt, nt = E['ChampBars/Text/ChampFHB_Text_Level'], E['ChampBars/Text/ChampFHB_Text_Name']
        col = (247, 247, 247) if rel == 'self' else tuple(reversed(st['LevelTextColorAlly' if rel == 'ally' else 'LevelTextColorEnemy'][:3]))
        if level is not None:
            f = ImageFont.truetype(FONT, C['fonts']['level']['size']); d.text((ox + lt['pos'][0] + lt['size'][0] / 2 - ax, oy + lt['pos'][1] - ay + lt['size'][1] / 2), str(level), font=f, fill=col, anchor='mm')
        if name:
            f = ImageFont.truetype(FONT, C['fonts']['name']['size']); d.text((ox + nt['pos'][0] + nt['size'][0] / 2 - ax, oy + nt['pos'][1] - ay + nt['size'][1] / 2), name, font=f, fill=tuple(C['fonts']['name']['color']), anchor='mm')
    else:
        key = 'minion' if 'Minion' in scene and rel != 'neutral' else 'structure' if 'Structure' in scene else 'monster'
        tname = C['tint'][key].get(rel) or C['tint'][key].get('enemy') or C['tint'][key].get('neutral'); tint = HC.get(tname, [255, 255, 255])
        put(img, E[r['border']], ax, ay, ox, oy)
        put(img, E[r.get('bar_DefaultBar') or r['DefaultBar']], ax, ay, ox, oy, tint=tint, f1=hp)
    bb = img.getbbox() or (0, 0, 1, 1); img = img.crop((bb[0] - 4, bb[1] - 4, bb[2] + 4, bb[3] + 4))
    return img.resize((img.size[0] * K, img.size[1] * K), Image.NEAREST)

def ref_player(hp=1.0, mp=1.0):
    pf = L['playerFrame']; img = Image.new('RGBA', (280, 40), (0, 0, 0, 0))
    def meter(y, pre, bar, f):
        g = lambda n: pf[f'PlayerResourceBars/{pre}Meter/{n}']; p = 'PlayerHP' if pre == 'PlayerHP' else 'PlayerPar'
        bd, bt, bl, br = g(f'{p}_Backdrop'), g(bar), g(f'{p}_BookendLeft'), g(f'{p}_BookendRight'); k = 16 / 18
        def blit(e, x, w, f1=1.0):
            uv = [int(v) for v in e['uv']]; uv2 = [uv[0], uv[1], int(uv[0] + (uv[2] - uv[0]) * f1), uv[3]]
            if uv2[2] <= uv2[0]: return
            img.alpha_composite(atlas['clarity_hudatlas'].crop(tuple(uv2)).resize((max(1, int(w * f1)), 16)), (int(x), y))
        blit(bd, 10, 260); blit(bt, 10, 260, f); blit(bl, 10 - 4 * k, 4 * k); blit(br, 270, 4 * k)
    meter(2, 'PlayerHP', 'PlayerHP_BarTextureGreen', hp); meter(22, 'PlayerPAR', 'PlayerPar_BarTextureBlue', mp)
    return img.resize((img.size[0] * K, img.size[1] * K), Image.NEAREST)

def find_box(kf, scene, near, win=120):
    """在截图里找这个场景的边框（原版边框贴图做模板，带 alpha 掩码匹配），返回包含名字 / 等级块的裁剪框"""
    import cv2, numpy as np
    r = S[scene]['roles']; e = E[r['border']] if 'border' in r else E[f'{scene}/Borders/ChampFHB_Border_Default']
    t = atlas[e.get('tex', 'spotlighthealthbaratlas')].crop(tuple(int(v) for v in e['uv'])).resize((int(e['size'][0]), int(e['size'][1])), Image.BILINEAR)
    ta = np.array(t).astype(np.float32); tpl = ta[..., :3][..., ::-1].copy(); mask = (ta[..., 3:4] > 128).astype(np.float32).repeat(3, 2)
    im = np.array(Image.open(os.path.join(OUT, 'keyframes', kf)).convert('RGB')).astype(np.float32)[..., ::-1].copy()
    x0, y0 = max(0, near[0] - win - t.size[0] // 2), max(0, near[1] - win - t.size[1] // 2)
    sub = im[y0:near[1] + win + t.size[1] // 2, x0:near[0] + win + t.size[0] // 2]
    res = cv2.matchTemplate(sub, tpl, cv2.TM_CCOEFF_NORMED, mask=mask); res = np.nan_to_num(res, nan=-1, posinf=-1, neginf=-1); _, _, _, loc = cv2.minMaxLoc(res)
    bx, by = x0 + loc[0], y0 + loc[1]
    if scene == 'ChampBars':  # 等级块在边框左边，名字在上面：用整组元素的外接框
        anc = E[r['Anchor']]['pos']; els = [v for k, v in E.items() if k.startswith('ChampBars/') and v.get('pos') and v.get('size') and k.split('/')[-1] in ('ChampFHB_Border_Default', 'ChampFHB_LevelBox_Default_Self', 'ChampFHB_Text_Name')]
        ex0 = min(v['pos'][0] for v in els); ey0 = min(v['pos'][1] for v in els); ex1 = max(v['pos'][0] + v['size'][0] for v in els); ey1 = max(v['pos'][1] + v['size'][1] for v in els)
        dx, dy = bx - e['pos'][0], by - e['pos'][1]; return (ex0 + dx - 4, ey0 + dy - 4, ex1 + dx + 4, ey1 + dy + 4)
    return (bx - 4, by - 4, bx + t.size[0] + 4, by + t.size[1] + 4)

def ours(kf, box):
    im = Image.open(os.path.join(OUT, 'keyframes', kf)).convert('RGBA').crop(box)
    return im.resize((im.size[0] * K, im.size[1] * K), Image.NEAREST)

def side(name, left, right, title):
    f = ImageFont.truetype(FONT, 22); fs = ImageFont.truetype(FONT, 16)
    lt, rt = '左：原版（UI.wad 贴图 + lolfloatinginfobars 布局定义拼出，非截图）', '右：本项目（游戏内截图）'
    lw = max(left.size[0], int(fs.getlength(lt)) + 10); rw = max(right.size[0], int(fs.getlength(rt)) + 10)
    w = max(lw + rw + 60, int(f.getlength(title)) + 40); h = max(left.size[1], right.size[1]) + 90
    out = Image.new('RGBA', (w, h), (24, 28, 34, 255)); d = ImageDraw.Draw(out)
    d.text((20, 10), title, font=f, fill=(240, 230, 210))
    d.text((20, 46), lt, font=fs, fill=(200, 200, 200)); d.text((lw + 40, 46), rt, font=fs, fill=(200, 200, 200))
    out.alpha_composite(left, (20, 76)); out.alpha_composite(right, (lw + 40, 76))
    d.line([(lw + 30, 46), (lw + 30, h - 8)], fill=(90, 90, 90))
    os.makedirs(os.path.join(OUT, 'compare'), exist_ok=True); out.save(os.path.join(OUT, 'compare', name + '.png')); return out

CROPS = json.load(open(os.path.join(OUT, 'crops.json'), encoding='utf-8'))
rows = []
for c in CROPS:
    kw = c['ref']; scene = kw.pop('scene')
    left = ref_player(**kw) if scene == 'player' else ref_unit(scene, **kw)
    box = tuple(c['box']) if 'box' in c else find_box(c['kf'], c['find']['scene'], c['find']['near'])
    print(c['name'], box)
    rows.append(side(c['name'], left, ours(c['kf'], box), c['title']))
W = max(r.size[0] for r in rows); H = sum(r.size[1] for r in rows)
all_ = Image.new('RGBA', (W, H), (24, 28, 34, 255)); y = 0
for r in rows: all_.alpha_composite(r, (0, y)); y += r.size[1]
all_.convert('RGB').save(os.path.join(OUT, 'compare_all.png')); print('ok', len(rows))
