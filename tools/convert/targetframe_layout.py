#!/usr/bin/env python3
"""从 UI.wad targetframe uibase + fonts.bin 抽出布局，写 config/targetframe_layout.json。不访问网络。"""
import json, re, os
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
GA = ROOT / '.gap_assets'
DUMP = Path(os.environ.get('TF_DUMP', GA / 'targetframe/clientstates/gameplay/ux/lol/targetframe/uibase.dump.txt'))
FONTS = GA / 'fonts.bin.dump.txt'
CTRL = Path(os.environ.get('TF_CTRL', GA / 'targetframe/gameplay.targetframe.bin.dump.txt'))
OUT = Path(os.environ.get('TF_OUT', ROOT / 'config/targetframe_layout.json'))
PFX = 'ClientStates/Gameplay/UX/LoL/TargetFrame/UIBase/'
WANT_FONTS = {'HUD_CounterTiny', 'HUD_ResourceTarget', 'HUD_LevelTiny', 'HUD_TargetFrameScore', 'HUD_StatsSmall'}

def fnum(s):
    return [round(float(x), 3) for x in s.split(',')]

def blocks(path):
    cur = None
    for line in open(path, encoding='utf-8'):
        if line.startswith('<BinEntry'):
            if cur: yield cur
            cur = [line]
        elif cur is not None:
            cur.append(line)
    if cur: yield cur

def grab(t, pat):
    m = re.search(pat, t)
    return m.group(1) if m else None

els = {}
for b in blocks(DUMP):
    m = re.match(r"<BinEntry '([^']+)' (\S+)", b[0])
    if not m: continue
    t = ''.join(b)
    name = m.group(1)
    short = name[len(PFX):] if name.startswith(PFX) else name
    pos = grab(t, r"<Position VEC2_FLOAT \(([^)]+)\)>")
    size = grab(t, r"<Size VEC2_FLOAT \(([^)]+)\)>")
    uv = grab(t, r"<mTextureUV VEC4_FLOAT \(([^)]+)\)>")
    tex = grab(t, r"<mTextureName PATH '([^']+)'>")
    tw, th = grab(t, r"<mTextureSourceResolutionWidth U32 (\d+)>"), grab(t, r"<mTextureSourceResolutionHeight U32 (\d+)>")
    font = grab(t, r"<FontDescription LINK '([^']+)'>")
    align = grab(t, r"<TextAlignmentHorizontal U8 (\d+)>")
    layer = grab(t, r"<Layer U32 (\d+)>")
    e = {'type': m.group(2)}
    if pos: e['pos'] = fnum(pos)
    if size: e['size'] = fnum(size)
    if uv: e['uv'] = fnum(uv)
    if tex: e['tex'] = tex
    if tw and th: e['texRes'] = [int(tw), int(th)]
    if font: e['font'] = font.split('/')[-1]
    if align is not None: e['align'] = int(align)
    if layer is not None: e['layer'] = int(layer)
    # buff grid style
    if 'LayoutStyleGrid' in t:
        hj = grab(t, r"<HorizontalJustification U8 (\d+)>")
        ra = grab(t, r"<RowHorizontalAlignment U8 (\d+)>")
        e['grid'] = {'horizontalJustification': int(hj) if hj else 0, 'rowHorizontalAlignment': int(ra) if ra else 0}
    els[short] = e

res = {}
for b in blocks(FONTS):
    m = re.match(r'<BinEntry \{(\w+)\} FontResolutionData', b[0])
    if m:
        mm = re.search(r'<fontSize U32 (\d+)>', ''.join(b))
        res[m.group(1)] = int(mm.group(1)) if mm else None
fonts = {}
for b in blocks(FONTS):
    m = re.match(r"<BinEntry 'UX/Fonts/Descriptions/([^']+)' GameFontDescription", b[0])
    if not m or m.group(1) not in WANT_FONTS: continue
    t = ''.join(b); f = {}
    mm = re.search(r"<typeData LINK 'UX/Fonts/Types/([^']+)'>", t)
    f['type'] = mm.group(1) if mm else None
    mm = re.search(r'<resolutionData LINK \{(\w+)\}>', t)
    f['size'] = res.get(mm.group(1)) if mm else None
    for k in ('Color', 'outlineColor'):
        mm = re.search('<' + k + r' RGBA \(([^)]+)\)>', t)
        if mm:
            b_, g_, r_, a_ = [int(x) for x in mm.group(1).split(',')]
            f[k] = [r_, g_, b_, a_]
    fonts[m.group(1)] = f

texs = sorted({e['tex'] for e in els.values() if e.get('tex')})
out = {
    '_note': 'wad 读数：UI.wad clientstates/gameplay/ux/lol/targetframe/uibase + gameplay.targetframe.bin + fonts.bin。SourceResolution 1600×1200。场景本身没有 Position / Anchor，屏幕摆放见 targetFrameLayout()，标未核实。',
    'source': {
        'uibase': 'UI.wad clientstates/gameplay/ux/lol/targetframe/uibase',
        'controller': 'UI.wad gameplay.targetframe.bin',
        'fonts': 'UI.wad fonts.bin（颜色按 B,G,R,A 存，转 RGB）',
        'sourceResolution': [1600, 1200],
        'sceneLayer': 24,
    },
    'atlas': {
        'hud': { 'tex': 'assets/ux/lol/clarity_hudatlas.tex', 'url': '/riot/ux/lol/clarity_hudatlas.png', 'size': [1024, 1024], 'local': True },
        'statspanel': { 'tex': 'assets/ux/lol/statspanel_atlas.tex', 'size': [512, 512], 'local': False },
        'perks': { 'tex': 'assets/ux/lol/perksatlas.tex', 'size': [512, 512], 'local': False },
        'resource': { 'tex': 'assets/ux/lol/clarity_resourceatlas.tex', 'size': [512, 128], 'local': False },
        'vnRating': { 'tex': 'assets/ux/common/vietnameseratinglabels.tex', 'local': False, 'skip': '越南分级标签，中文界面不用' },
    },
    'missingAtlas': ['assets/ux/lol/statspanel_atlas.tex', 'assets/ux/lol/perksatlas.tex', 'assets/ux/lol/clarity_resourceatlas.tex'],
    'fonts': fonts,
    'buffs': {
        'posMax': 10, 'negMax': 10,
        'cell': [36, 35],
        'positiveRegion': els['TargetFrame/TargetBuffsPositiveLayout/TargetBuffsPositiveLayoutRegion'],
        'negativeRegion': els['TargetFrame/TargetBuffsNegativeLayout/TargetBuffsNegativeLayoutRegion'],
        'positiveGrid': els.get('TargetFrame/TargetBuffsPositiveLayout', {}).get('grid', {}),
        'negativeGrid': els.get('TargetFrame/TargetBuffsNegativeLayout', {}).get('grid', {}),
    },
    'elements': els,
}
OUT.write_text(json.dumps(out, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print('wrote', OUT, 'elements', len(els), 'fonts', list(fonts), 'textures', texs)
