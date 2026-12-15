#!/usr/bin/env python3
"""从 UI.wad teamframes uibase + uiframesonleft + fonts.bin 抽出布局，写 config/teamframes_layout.json。不访问网络。"""
import json, re, os
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
GA = ROOT / '.gap_assets' / 'teamframes'
DUMP = Path(os.environ.get('TF_DUMP', GA / 'clientstates/gameplay/ux/lol/teamframes/uibase.dump.txt'))
LEFT = Path(os.environ.get('TF_LEFT', GA / 'clientstates/gameplay/ux/lol/teamframes/uiframesonleft.dump.txt'))
FONTS = ROOT / '.gap_assets' / 'fonts.bin.dump.txt'
OUT = Path(os.environ.get('TF_OUT', ROOT / 'config/teamframes_layout.json'))
PFX = 'ClientStates/Gameplay/UX/LoL/TeamFrames/UIBase/'
WANT_FONTS = {'HUD_LevelTiny', 'HUD_RespawnTimer'}
# 单槽相对坐标原点：官方 HitRegion 左上（1527, 796）
ORIGIN = [1527.0, 796.0]

def fnum(s):
    return [round(float(x), 3) for x in s.split(',')]

def blocks(path):
    cur = None
    for line in open(path, encoding='utf-8'):
        if line.startswith('<BinEntry') or line.startswith('<BinPatchEntry'):
            if cur: yield cur
            cur = [line]
        elif cur is not None:
            cur.append(line)
    if cur: yield cur

def grab(t, pat):
    m = re.search(pat, t)
    return m.group(1) if m else None

def parse_el(header, t):
    m = re.match(r"<Bin(?:Patch)?Entry '([^']+)'(?: (\S+))?", header)
    if not m: return None, None
    name, typ = m.group(1), m.group(2) or 'BinPatch'
    short = name[len(PFX):] if name.startswith(PFX) else name
    pos = grab(t, r"<Position VEC2_FLOAT \(([^)]+)\)>")
    size = grab(t, r"<Size VEC2_FLOAT \(([^)]+)\)>")
    uv = grab(t, r"<mTextureUV VEC4_FLOAT \(([^)]+)\)>")
    tex = grab(t, r"<mTextureName PATH '([^']+)'>")
    tw, th = grab(t, r"<mTextureSourceResolutionWidth U32 (\d+)>"), grab(t, r"<mTextureSourceResolutionHeight U32 (\d+)>")
    font = grab(t, r"<FontDescription LINK '([^']+)'>")
    align = grab(t, r"<TextAlignmentHorizontal U8 (\d+)>")
    layer = grab(t, r"<Layer U32 (\d+)>")
    e = {'type': typ}
    if pos:
        abspos = fnum(pos)
        e['abs'] = abspos
        e['pos'] = [round(abspos[0] - ORIGIN[0], 3), round(abspos[1] - ORIGIN[1], 3)]
    if size: e['size'] = fnum(size)
    if uv: e['uv'] = fnum(uv)
    if tex: e['tex'] = tex
    if tw and th: e['texRes'] = [int(tw), int(th)]
    if font: e['font'] = font.split('/')[-1]
    if align is not None: e['align'] = int(align)
    if layer is not None: e['layer'] = int(layer)
    fps = grab(t, r"<FramesPerSecond FLOAT ([^>]+)>")
    frames = grab(t, r"<TotalNumberOfFrames FLOAT ([^>]+)>")
    fpr = grab(t, r"<NumberOfFramesPerRowInAtlas FLOAT ([^>]+)>")
    if fps: e['fps'] = float(fps)
    if frames: e['frames'] = int(float(frames))
    if fpr: e['framesPerRow'] = int(float(fpr))
    return short, e

els = {}
for b in blocks(DUMP):
    short, e = parse_el(b[0], ''.join(b))
    if short: els[short] = e

# uiframesonleft 是 PTCH，条目名与 uibase 相同，覆盖 Position / Size / LayoutStyle
left = {}
for b in blocks(LEFT):
    short, e = parse_el(b[0], ''.join(b))
    if not short: continue
    raw = ''.join(b)
    if 'LayoutStyleVerticalList' in raw:
        e['layoutStyle'] = 'verticalList'
        cha = grab(raw, r'<ColumnHorizontalAlignment U8 (\d+)>')
        if cha is not None: e['columnHorizontalAlignment'] = int(cha)
    left[short] = e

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
region_key = 'TeamFrames/TeamFrameLayout/TeamFrameLayoutRegion'
left_region = left.get(region_key, {})
out = {
    '_note': 'wad 读数：UI.wad clientstates/gameplay/ux/lol/teamframes/uibase + uiframesonleft + gameplay.teamframes.bin + fonts.bin。SourceResolution 1600×1200。默认 uibase 是右下单槽模板；左侧竖列来自 uiframesonleft 对 TeamFrameLayoutRegion 的覆盖（Position (2, 180) Size (64, 444) Anchor (0, 0.5)，LayoutStyleVerticalList）。单槽 pos 已减去 HitRegion 原点 (1527, 796)。屏幕摆放见 teamFrameLayout()：源坐标 × h/1200，Anchor (0, 0.5) 未按竖直居中解释，标未核实。',
    'source': {
        'uibase': 'UI.wad clientstates/gameplay/ux/lol/teamframes/uibase',
        'left': 'UI.wad clientstates/gameplay/ux/lol/teamframes/uiframesonleft',
        'flipped': 'UI.wad clientstates/gameplay/ux/lol/teamframes/uiflipped（本批不用：左下横条变体）',
        'controller': 'UI.wad gameplay.teamframes.bin',
        'fonts': 'UI.wad fonts.bin（颜色按 B,G,R,A 存，转 RGB）',
        'sourceResolution': [1600, 1200],
        'slotOrigin': ORIGIN,
        'iconBaseMaterial': 'TeamFrame0_Icon_BaseMaterial 含 BinType 77，dump 时跳过；头像由运行时 Icon_Data 赋值，不影响布局。',
    },
    'atlas': {
        'hud': { 'tex': 'assets/ux/lol/clarity_hudatlas.tex', 'url': '/riot/ux/lol/clarity_hudatlas.png', 'size': [1024, 1024], 'local': True },
        'teamframes': { 'tex': 'uiautoatlas/.../teamframes/atlas_0.tex', 'url': '/riot/ux/lol/teamframes_atlas_0.png', 'size': [512, 128], 'local': True, 'usedBy': 'Reciprocity 拳碰 / 我的错图标，本批未接线' },
        'ability': { 'tex': 'assets/ux/lol/clarity_abilityatlas.tex', 'local': True, 'url': '/riot/ux/lol/clarity_abilityatlas.png', 'size': [1024, 1024], 'usedBy': 'UltSheenFX（CooldownCompleteEffect）' },
        'voice': { 'tex': 'assets/ux/menu/voicepanelatlas.tex', 'local': False, 'usedBy': 'VoiceChatHalo，本批跳过' },
        'objective': { 'tex': 'assets/ux/lol/objectivealignment_atlas.tex', 'local': False, 'usedBy': '目标投票图标，本批跳过' },
    },
    'missingAtlas': [
        'assets/ux/menu/voicepanelatlas.tex',
        'assets/ux/lol/objectivealignment_atlas.tex',
    ],
    'fonts': fonts,
    'leftRegion': {
        'pos': left_region.get('abs') or left_region.get('pos'),
        'size': left_region.get('size'),
        'layoutStyle': left.get('TeamFrames/TeamFrameLayout', {}).get('layoutStyle', 'verticalList'),
        'columnHorizontalAlignment': left.get('TeamFrames/TeamFrameLayout', {}).get('columnHorizontalAlignment'),
        'anchor': [0.0, 0.5],
        'anchorNote': '未核实：按源坐标 (2, 180) 左上直接缩放，没有把区域竖直中心对齐到屏幕 50%。',
    },
    'slotStride': 93,
    'maxAllies': 4,
    'implemented': [
        'Icon_Data', 'Frame', 'FrameUnderlay', 'FrameDead', 'FrameDeadUnderlay',
        'HPBackdrop', 'HPFrame', 'HPBarTextureGreen',
        'PARBarTextureBlue', 'PARBarTextureYellow',
        'Ult', 'UltBg', 'UltCooldownFX', 'Level', 'Timer', 'HitRegion',
    ],
    'skipped': {
        'VoiceChatHalo': '缺 voicepanelatlas，未拉、未自绘',
        'ObjPlan': '缺 objectivealignment_atlas；模拟也没有投票状态',
        'Reciprocity': 'atlas 本地已有，模拟没有拳碰/我的错状态，本批未接线',
        'teamframesreplay / lolemotes / enemyrespawntimers': '程序约定本批不拉，列进缺口',
    },
    'elements': els,
    'leftOverrides': left,
}
OUT.write_text(json.dumps(out, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print('wrote', OUT, 'elements', len(els), 'left', list(left), 'fonts', list(fonts), 'textures', texs)
