"""gap #7 描边对比图：左 = 原版 MouseOverEffectData 参数（globals.bin 原样读数 + 颜色色块，不是游戏截图——本地没有原版游戏画面），右 = 本项目游戏内关键帧（放大到单位附近）。
用法: python3 tools/shots/outline_compare.py [交付目录]"""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont
OUT = sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/gaps/controls_feedback/outline'
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
C = json.load(open(os.path.join(ROOT, 'config/outline.json'))); W = C['wad']
FONT = next((f for f in ['/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'] if os.path.exists(f)), None)
F = ImageFont.truetype(FONT, 18) if FONT else ImageFont.load_default(); FS = ImageFont.truetype(FONT, 14) if FONT else F
os.makedirs(os.path.join(OUT, 'compare'), exist_ok=True)
log = json.load(open(os.path.join(OUT, 'outline.log.json')))
bgr = lambda c: (c[2], c[1], c[0])
def card(rel, kind):
    im = Image.new('RGB', (430, 470), (24, 24, 28)); d = ImageDraw.Draw(im)
    d.text((8, 6), '原版：MouseOverEffectData 参数', font=F, fill=(255, 220, 120))
    d.text((8, 30), '（globals.bin 原样读数，不是游戏截图；本地没有原版画面）', font=FS, fill=(200, 180, 120))
    key = {'self': 'mSelfColor', 'ally': 'mAllyColor', 'enemy': 'mEnemyColor'}[rel]; c = W[key]
    d.text((8, 62), f'{key} = RGBA{tuple(c)}', font=FS, fill=(230, 230, 230))
    d.rectangle([8, 84, 108, 134], fill=bgr(c)); d.text((116, 92), '按 BGR 解释（本项目用的，未核实）', font=FS, fill=(230, 230, 230))
    d.rectangle([8, 142, 108, 192], fill=tuple(c[:3])); d.text((116, 150), '按 RGB 字面', font=FS, fill=(160, 160, 160))
    y = 210
    rows = ([('mMouseOverSize', W['mMouseOverSize']), ('mMouseOverColorFactor', W['mMouseOverColorFactor'])] if kind == 'hover' else [('mSelectedSize', W['mSelectedSize']), ('mSelectedColorFactor', round(W['mSelectedColorFactor'], 4))] if kind == 'selected' else
            [('mInteractionTimes', [round(x, 2) for x in W['mInteractionTimes']]), ('mInteractionSizes', W['mInteractionSizes'])])
    rows += [('mMouseOverBlurPassCount', W['mMouseOverBlurPassCount'])]
    for k, v in rows: d.text((8, y), f'{k} = {v}', font=FS, fill=(230, 230, 230)); y += 24
    return im
ITEMS = [('o02_hover_self', 'self', 'hover', '悬停自己'), ('o03_hover_ally_champ', 'ally', 'hover', '悬停友方英雄'), ('o04_hover_ally_minion', 'ally', 'hover', '悬停友方小兵'),
         ('o05_hover_enemy_minion', 'enemy', 'hover', '悬停敌方小兵'), ('o06_hover_enemy_turret', 'enemy', 'hover', '悬停敌方防御塔'), ('o07_selected', 'enemy', 'selected', '选中敌方小兵（指针挪开）'),
         ('o10_pulse_0.27s', 'enemy', 'pulse', '右键攻击后的交互脉冲（0.27 s）')]
done = []
for name, rel, kind, desc in ITEMS:
    kp = os.path.join(OUT, 'keyframes', name + '.png')
    if not os.path.exists(kp): print('缺', name); continue
    shot = Image.open(kp).convert('RGB'); w, h = shot.size
    crop = shot.crop((w // 2 - 330, h // 2 - 230, w // 2 + 330, h // 2 + 210)) if 'turret' not in name and 'selected' not in name and 'pulse' not in name else shot.crop((w // 2 - 480, h // 2 - 300, w // 2 + 480, h // 2 + 260))
    crop = crop.resize((660, int(660 * crop.height / crop.width)))
    L = card(rel, kind); H = max(L.height, crop.height + 40) + 30
    can = Image.new('RGB', (L.width + 12 + crop.width, H), (24, 24, 28)); can.paste(L, (0, 0)); d = ImageDraw.Draw(can)
    d.line([(L.width + 4, 0), (L.width + 4, H)], fill=(120, 120, 120), width=2)
    d.text((L.width + 14, 6), '本项目：游戏内截图（画面中央裁切）', font=F, fill=(140, 220, 255)); can.paste(crop, (L.width + 12, 34))
    d.text((8, H - 24), desc, font=FS, fill=(230, 230, 230)); can.save(os.path.join(OUT, 'compare', name + '.png')); done.append(name)
print('done', done)
