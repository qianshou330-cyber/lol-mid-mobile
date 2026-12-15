#!/usr/bin/env python3
"""从已落地的 playerframe uibase.dump.txt 抽出技能栏布局，写 config/abilitybar_layout.json。不访问网络。"""
import json, re, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
DUMP = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / '.gap_assets/levelup/uibase.dump.txt')
OUT = Path(sys.argv[2] if len(sys.argv) > 2 else ROOT / 'config/abilitybar_layout.json')
text = DUMP.read_text()
entries = re.split(r"\n(?=<BinEntry )", text)

def fnum(s):
    return [round(float(x), 3) for x in s.split(',')]

def parse(e):
    m = re.search(r"<BinEntry '([^']+)' (\S+)", e)
    if not m:
        return None
    def grab(pat):
        mm = re.search(pat, e)
        return mm.group(1) if mm else None
    pos = grab(r"<Position VEC2_FLOAT \(([^)]+)\)>")
    size = grab(r"<Size VEC2_FLOAT \(([^)]+)\)>")
    uv = grab(r"<mTextureUV VEC4_FLOAT \(([^)]+)\)>")
    tex = grab(r"<mTextureName PATH '([^']+)'>")
    font = grab(r"<FontDescription LINK '([^']+)'>")
    align = grab(r"<TextAlignmentHorizontal U8 (\d+)>")
    layer = grab(r"<Layer U32 (\d+)>")
    typ = m.group(2)
    fps = grab(r"<FramesPerSecond FLOAT ([^>]+)>")
    frames = grab(r"<TotalNumberOfFrames FLOAT ([^>]+)>")
    fpr = grab(r"<NumberOfFramesPerRowInAtlas FLOAT ([^>]+)>")
    fin = grab(r"<mFinishBehavior U8 (\d+)>")
    return {
        'path': m.group(1), 'type': typ,
        'pos': fnum(pos) if pos else None,
        'size': fnum(size) if size else None,
        'uv': fnum(uv) if uv else None,
        'tex': tex, 'font': font,
        'align': int(align) if align else None,
        'layer': int(layer) if layer else None,
        'fps': float(fps) if fps else None,
        'frames': int(float(frames)) if frames else None,
        'framesPerRow': int(float(fpr)) if fpr else None,
        'finishBehavior': int(fin) if fin else None,
    }

by_name = {}
for e in entries:
    p = parse(e)
    if p:
        by_name[p['path']] = p

P = 'ClientStates/Gameplay/UX/LoL/PlayerFrame/UIBase/Player_Frame_Root/PlayerSpells'

def el(suffix):
    p = by_name.get(f'{P}/{suffix}')
    if not p:
        raise SystemExit(f'missing {suffix}')
    o = {k: p[k] for k in ('pos', 'size', 'uv', 'tex', 'font', 'align', 'layer', 'type', 'fps', 'frames', 'framesPerRow', 'finishBehavior') if p.get(k) is not None}
    return o

def ability(i):
    a = f'Ability{i}/Ability{i}_'
    pips = f'Ability{i}/Pips/Ability{i}_'
    return {
        'icon': el(f'{a}IconLoc'),
        'iconOom': el(f'{a}IconOom'),
        'cost': el(f'{a}Cost'),
        'costBg': el(f'{a}CostBg'),
        'cooldown': el(f'{a}Cooldown'),
        'cooldownFX': el(f'{a}CooldownFX'),
        'cooldownGem': el(f'{a}CooldownGem'),
        'hotkey': el(f'{a}HotKey'),
        'borderAvailable': el(f'{a}BorderAvailable'),
        'borderUnavailable': el(f'{a}BorderUnavailable'),
        'overlayUnavailable': el(f'{a}OverlayUnavailable'),
        'mouseover': el(f'{a}Mouseover'),
        'pipRect': el(f'{pips}PipRect'),
        'fullPip': el(f'{pips}FullPip0'),
        'emptyPip': el(f'{pips}EmptyPip0'),
        # SheenFX = CooldownCompleteEffect，GlintFX = CooldownJumpEffect（gameplay.playerframe.bin）
        'sheenFX': el(f'{a}SheenFX'),
        'glintFX': el(f'{a}GlintFX'),
        'toggleFX': el(f'{a}ToggleFX'),
    }

passive = {
    'icon': el('Passive/Passive_IconLoc'),
    'iconOom': el('Passive/Passive_IconOom'),
    'cooldown': el('Passive/Passive_Cooldown'),
    'cooldownFX': el('Passive/Passive_CooldownFX'),
    'borderAvailable': el('Passive/Passive_BorderAvailable'),
    'borderUnavailable': el('Passive/Passive_BorderUnavailable'),
    'overlayUnavailable': el('Passive/Passive_OverlayUnavailable'),
    'mouseover': el('Passive/Passive_Mouseover'),
    'sheenFX': el('Passive/Passive_SheenFX'),
    'glintFX': el('Passive/Passive_GlintFX'),
    'toggleFX': el('Passive/Passive_ToggleFX'),
}

tip_path = 'ClientStates/Gameplay/UX/LoL/PlayerFrame/UIBase/Player_Frame_Root/Player_Frame/SpellToolTip'
tip = by_name[tip_path]
tooltip = {k: tip[k] for k in ('pos', 'size', 'font', 'align', 'layer', 'type') if tip.get(k) is not None}

a0, a1 = ability(0)['icon']['pos'], ability(1)['icon']['pos']
out = {
    'source': 'UI.wad clientstates/gameplay/ux/lol/playerframe/uibase（.gap_assets/levelup/uibase.dump.txt）',
    'sourceResolution': [1600, 1200],
    'atlas': {
        'tex': 'assets/ux/lol/clarity_hudatlas.tex',
        'size': [1024, 1024],
        'url': '/riot/ux/lol/clarity_hudatlas.png',
    },
    'abilityAtlas': {
        'tex': 'assets/ux/lol/clarity_abilityatlas.tex',
        'size': [1024, 1024],
        'url': '/riot/ux/lol/clarity_abilityatlas.png',
    },
    'spacing': [round(a1[0] - a0[0], 3), round(a1[1] - a0[1], 3)],
    'ability': [ability(i) for i in range(4)],
    'passive': passive,
    'tooltip': tooltip,
    'fonts': {
        'HUD_SpellCost': {'size': 12, 'color': [255, 255, 255, 255], 'hash': '88ace038', 'type': 'BeaufortBold'},
        'HUD_CounterBig': {'size': 17, 'color': [255, 255, 255, 255], 'hash': '016026ea', 'type': 'BeaufortBold'},
        'HUD_CounterMedium': {'size': 13, 'color': [255, 255, 255, 255], 'hash': 'ac8e0885', 'type': 'BeaufortBold'},
        'HUD_HotKeys': {'size': 12, 'color': [255, 255, 255, 255], 'hash': '78f49c6d', 'type': 'BeaufortBold', 'outlineSize': 1},
        'HUD_Message': {'size': 12, 'color': [204, 206, 160, 255], 'hash': '88ace038', 'type': 'BeaufortBold'},
    },
    'notes': [
        '静态框、耗蓝底、冷却径向图、等级小格、边框均来自 clarity_hudatlas.tex。',
        'SheenFX（CooldownCompleteEffect）和 GlintFX（CooldownJumpEffect）贴图是 clarity_abilityatlas.tex，第 5 项收尾已接上。',
        '所有 pip 在 uibase 里坐标相同，运行时在 PipRect 内排布；具体算法未写在 bin 里。',
        'ToggleFX、CooldownGemSheenFX 本批不接：前者要切换技能状态，后者与 SheenFX 几乎同位置同动画，叠上会重影。',
    ],
}
OUT.write_text(json.dumps(out, ensure_ascii=False, indent=2) + '\n')
print('wrote', OUT, 'bytes', OUT.stat().st_size)
