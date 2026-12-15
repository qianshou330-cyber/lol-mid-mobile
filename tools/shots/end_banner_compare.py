"""gap #9 胜负横幅对比图：上 = 原版素材（UI.wad / UI.zh_CN.wad 贴图原样 + EoG_*_VFX 发射器时间线，不是游戏截图——本地和公开资料里都没找到原版对局内横幅截图），
下 = 本项目游戏内关键帧（横幅附近裁切、放大），按 VFX 时间排开。用法: python3 tools/shots/end_banner_compare.py [交付目录]"""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont
OUT = sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/gaps/end_banner'
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
PNG = os.path.join(ROOT, '.gap_assets/public/riot/ux/endofgame')
FONT = '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'; F = ImageFont.truetype(FONT, 18); FS = ImageFont.truetype(FONT, 13)
V = json.load(open(os.path.join(ROOT, 'config/end_banner_vfx.json')))
os.makedirs(os.path.join(OUT, 'compare'), exist_ok=True)
KEYS = ['0.6', '1.5', '1.9', '2.3', '3.0', '4.0']
for kind, base, word in [('victory', 'assets_ux_endofgame_eog_base.png', 'assets_ux_endofgame_en_us_victory.png'), ('defeat', 'assets_ux_endofgame_eog_defeat_base.png', 'assets_ux_endofgame_en_us_defeat.png')]:
    W = 1500; c = Image.new('RGB', (W, 760), (24, 24, 28)); d = ImageDraw.Draw(c)
    d.text((10, 6), f'原版：wad 贴图原样 + EoG_{kind.capitalize()}_VFX 发射器数据（不是游戏截图；没有找到原版对局内横幅截图）', font=F, fill=(255, 220, 120))
    x = 10
    for name, lab in [(base, '底板 ' + base.replace('.png', '').split('_', 3)[-1] + '.tex'), (word, '字样 en_us/' + kind + '.tex（UI.zh_CN.wad）')]:
        im = Image.open(os.path.join(PNG, name)).convert('RGBA'); bg = Image.new('RGBA', im.size, (60, 60, 80, 255)); bg.alpha_composite(im)
        bg = bg.convert('RGB').resize((384, 192)); c.paste(bg, (x, 40)); d.text((x, 236), lab, font=FS, fill=(230, 230, 230)); x += 394
    y = 40
    for e in V[kind]['emitters']:
        play = e['blendMode'] == 1 and not e['palette'] and not e['texDiv']
        life = '∞' if (e['life'] or 0) < 0 else f"{e['life']:.2f}s"
        d.text((800, y), f"{'[播]  ' if play else '[未播]'} {e['name']:<16} t0={e['t0']:.2f}s 寿命={life} blend={e['blendMode']} {e['texture'].split('/')[-1]}{' 调色板' if e['palette'] else ''}{' flipbook' if e['texDiv'] else ''}{' 溶解' if e.get('erosion') else ''}",
               font=FS, fill=(230, 230, 230) if play else (150, 150, 150)); y += 15
    d.text((800, y + 4), '[播] = 本项目播了；[未播] = 没播（调色板 / flipbook / 减法混合要 vfx 运行时）', font=FS, fill=(200, 180, 120))
    d.line([(0, 300), (W, 300)], fill=(120, 120, 120), width=2)
    d.text((10, 306), '本项目：游戏内关键帧（1280×720，横幅附近裁切放大 ×2；t = 原版 VFX 时间线秒数）', font=F, fill=(140, 220, 255))
    for i, k in enumerate(KEYS):
        p = os.path.join(OUT, 'keyframes', f'{kind}_t{k}.png')
        if not os.path.exists(p): continue
        im = Image.open(p).convert('RGB'); s = im.height / 1200; cx, cy = im.width / 2 + 3 * s, im.height / 2 - 73 * s
        cr = im.crop((int(cx - 120), int(cy - 70), int(cx + 120), int(cy + 70))).resize((480, 280))
        X = 10 + (i % 3) * 495; Y = 340 + (i // 3) * 210
        cr = cr.resize((480, 180)) if False else cr.crop((0, 50, 480, 230)); c.paste(cr, (X, Y)); d.text((X, Y + 182), f't = {k} s', font=FS, fill=(230, 230, 230))
    c.save(os.path.join(OUT, f'compare/{kind}.png'))
print('ok')
