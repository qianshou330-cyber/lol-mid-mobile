"""gap #7 操作反馈对比图：左 = 原版（wad 里拉出来的贴图原样 / 系统定义，不是游戏截图），右 = 本项目游戏内关键帧。
用法: python3 tools/shots/controls_feedback_compare.py [交付目录]"""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont
OUT = sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/gaps/controls_feedback'
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
TEX = os.path.join(ROOT, '.gap_assets/public/riot/vfx/controls/tex')
KF = os.path.join(OUT, 'keyframes'); os.makedirs(os.path.join(OUT, 'compare'), exist_ok=True)
FONT = next((f for f in ['/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', '/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc'] if os.path.exists(f)), None)
F = ImageFont.truetype(FONT, 18) if FONT else ImageFont.load_default(); FS = ImageFont.truetype(FONT, 14) if FONT else F
tn = lambda p: p.lower().replace('assets/', '').replace('/', '__').rsplit('.', 1)[0] + '.png'
ITEMS = [  # (名字, 说明, 原版贴图路径[], 关键帧)
 ('range_circle', '射程圈 TargeterDefinitionRange（安妮 Q，castRange 625）', ['assets/spells/textures/circularrangeindicatorul.tex'], 'c_Annie_Q.png'),
 ('line_local', '直线 TargeterDefinitionLine（伊泽瑞尔 Q，lineWidth 80，castRangeDisplayOverride 1150）', ['assets/spells/textures/locallinemissilebase.tex', 'assets/spells/textures/locallinemissiletarget.tex'], 'c_Ezreal_Q.png'),
 ('line_global', '全局直线 useGlobalLineIndicator（伊泽瑞尔 R，lineWidth 160）', ['assets/spells/textures/globallinemissilebase.tex', 'assets/spells/textures/globallinemissiletarget.tex'], 'c_Ezreal_R.png'),
 ('line_override', '直线贴图覆盖 textureBase/TargetOverrideName（金克丝 R）', ['assets/characters/jinx/hud/textures/skillshot_jinx_base_02.tex', 'assets/characters/jinx/hud/textures/skillshot_jinx_arrow_02.tex'], 'c_Jinx_R.png'),
 ('cone', '锥形 TargeterDefinitionCone（安妮 W，coneAngleDegrees 27.5，coneRange 690，textureConeOverrideName）', ['assets/spells/textures/annie_w.tex'], 'c_Annie_W.png'),
 ('cone_default', '锥形默认贴图（德莱厄斯 E，coneAngleDegrees 25，castRangeDisplayOverride 535）', ['assets/spells/textures/conicrangeindicator.tex'], 'c_Darius_E.png'),
 ('aoe', '范围圈 TargeterDefinitionAoe + 射程圈（安妮 R，castRadius 250 / castRange 600）', ['assets/spells/textures/aoe.tex', 'assets/spells/textures/circularrangeindicatorul.tex'], 'c_Annie_R.png'),
 ('aoe_override', '范围圈贴图覆盖 textureRadiusOverrideName（金克丝 E）', ['assets/characters/jinx/hud/textures/aoe_jinx.tex'], 'c_Jinx_E.png'),
 ('wall', '墙 TargeterDefinitionWall（亚索 W，length 350 / thickness 100，1 级）', ['assets/spells/textures/walltargetcursor.tex'], 'c_Yasuo_W.png'),
 ('range_override', '射程圈贴图覆盖 textureOverrideName + textureOrientation 3（锤石 E）', ['assets/characters/thresh/hud/textures/directionalrectangle_circle.tex'], 'c_Thresh_E.png'),
 ('moveto', '右键移动落点 Shared/Particles/Cursor_Moveto（6 个发射器，均未写 isGroundLayer）', ['assets/shared/particles/movement_indicator.dds', 'assets/shared/particles/line03.dds', 'assets/shared/particles/color-movetogreen.dds', 'assets/shared/particles/black001.dds'], 'm01_moveto_f1.png'),
]
def find_tex(p):
    base = tn(p).rsplit('.', 1)[0]
    for f in os.listdir(TEX):
        if f.rsplit('.', 1)[0] == base: return os.path.join(TEX, f)
    return None
done = []
for name, desc, texs, kf in ITEMS:
    kp = os.path.join(KF, kf)
    if not os.path.exists(kp): print('缺关键帧', kf); continue
    shot = Image.open(kp).convert('RGB'); shot = shot.resize((800, int(800 * shot.height / shot.width)))
    tiles = []
    for t in texs:
        fp = find_tex(t)
        if not fp: print('缺贴图', t); continue
        im = Image.open(fp).convert('RGB'); im.thumbnail((200, 200)); tiles.append((t, im))
    LW = max(420, 210 * min(2, len(tiles)) + 10); H = max(shot.height, 230 * ((len(tiles) + 1) // 2)) + 70
    can = Image.new('RGB', (LW + 10 + shot.width, H), (24, 24, 28)); d = ImageDraw.Draw(can)
    d.text((8, 6), '原版：wad 贴图原样（不是游戏截图）', font=F, fill=(255, 220, 120)); d.text((LW + 18, 6), '本项目：游戏内截图', font=F, fill=(140, 220, 255))
    d.line([(LW + 4, 0), (LW + 4, H)], fill=(120, 120, 120), width=2)
    for i, (t, im) in enumerate(tiles):
        x, y = 8 + (i % 2) * 210, 36 + (i // 2) * 230; can.paste(im, (x, y)); d.text((x, y + im.height + 2), t.rsplit('/', 1)[-1], font=FS, fill=(200, 200, 200))
    can.paste(shot, (LW + 14, 36)); d.text((8, H - 28), desc, font=FS, fill=(230, 230, 230))
    can.save(os.path.join(OUT, 'compare', f'{name}.png')); done.append(name)
# 25 英雄全量缩略图
logp = os.path.join(OUT, 'indicators.log.json')
if os.path.exists(logp):
    L = [x for x in json.load(open(logp)) if x.get('indicator')]
    cols = 8; tw, th = 320, 180; rows = (len(L) + cols - 1) // cols
    can = Image.new('RGB', (cols * tw, rows * (th + 22) + 30), (20, 20, 24)); d = ImageDraw.Draw(can)
    d.text((6, 4), f'本项目游戏内截图：{len(L)} 个出指示器的 QWER（自身技能按原版直接施放，不出指示器，见 indicators.log.json）', font=F, fill=(140, 220, 255))
    for i, x in enumerate(L):
        kp = os.path.join(KF, f"c_{x['champ']}_{x['slot']}.png")
        if not os.path.exists(kp): continue
        im = Image.open(kp).convert('RGB').resize((tw, th)); px, py = (i % cols) * tw, 30 + (i // cols) * (th + 22)
        can.paste(im, (px, py)); d.text((px + 4, py + th + 2), f"{x['champ']} {x['slot']}: {' + '.join(x.get('drawn') or [])}"[:46], font=FS, fill=(220, 220, 220))
    can.save(os.path.join(OUT, 'compare', 'all_indicators.png'))
print('done', done)
