"""gap #8 死亡回放：从 UI.wad 的 deathrecap 布局定义读出各元素位置 / 尺寸 / 图集 UV / 文案 key / 字体，写 config/deathrecap_layout.json。
输入（都不进 git）：
  .gap_assets/deathrecap/clientstates/gameplay/ux/deathrecap/uibase(.dump.txt)  —— UI.wad.client（wadfetch2.py 拉，dumpbin.py 转文本）
  .gap_assets/fonts.bin.dump.txt                                                —— UX/Fonts/Descriptions（颜色按 B,G,R,A 存，转 RGB）、FontResolutionData（字号）
  .gap_assets/cursors/ux/hud/globals.dump.txt                                   —— HudColorData 的 mDeathRecap*DamageColor（第一组 = 默认，第二组 = 色盲模式，未核实）
  .gap_assets/inv/extracted/zh_cn/data/menu/en_us/lol.stringtable               —— Global.zh_CN.wad 中文文案（cdtb RstFile，按 key 哈希查）
全部是 wad 读数，不加工。用法: /tmp/gapvenv/bin/python tools/convert/deathrecap_layout.py
"""
import json, re, os, sys
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
GA = os.path.join(ROOT, '.gap_assets')
UIB = os.path.join(GA, 'deathrecap/clientstates/gameplay/ux/deathrecap/uibase.dump.txt')
FONTS = os.path.join(GA, 'fonts.bin.dump.txt'); GLB = os.path.join(GA, 'cursors/ux/hud/globals.dump.txt')
RST = os.path.join(GA, 'inv/extracted/zh_cn/data/menu/en_us/lol.stringtable')
PFX = 'ClientStates/Gameplay/UX/DeathRecap/UIBase/'

def blocks(path):
    cur = None
    for line in open(path, encoding='utf-8'):
        if line.startswith('<BinEntry'):
            if cur: yield cur
            cur = [line]
        elif cur is not None: cur.append(line)
    if cur: yield cur
def vec(s): return [float(x) for x in s.split(',')]
def short(p): return p[len(PFX):] if p.startswith(PFX) else p

els = {}; fonts_used = set()
for b in blocks(UIB):
    m = re.match(r"<BinEntry '([^']+)' (\w+)", b[0])
    if not m or not m.group(1).startswith(PFX): continue
    t = ''.join(b); e = {'type': m.group(2)}
    for k, rx in [('pos', r'<Position VEC2_FLOAT \(([^)]+)\)'), ('size', r'<Size VEC2_FLOAT \(([^)]+)\)'), ('anchor', r'<Anchor VEC2_FLOAT \(([^)]+)\)'), ('uv', r'<mTextureUV VEC4_FLOAT \(([^)]+)\)')]:
        mm = re.search(rx, t)
        if mm: e[k] = vec(mm.group(1))
    mm = re.search(r"<mTextureName PATH '([^']+)'", t)
    if mm: e['tex'] = mm.group(1)
    mm = re.search(r'<mTextureSourceResolutionWidth U32 (\d+)>\s*<mTextureSourceResolutionHeight U32 (\d+)>', t)
    if mm: e['texRes'] = [int(mm.group(1)), int(mm.group(2))]
    for k, rx, f in [('layer', r'<Layer U32 (\d+)>', int), ('enabled', r'<Enabled BOOL (\w+)>', lambda v: v == 'True'), ('alignH', r'<TextAlignmentHorizontal U8 (\d+)>', int), ('alignV', r'<TextAlignmentVertical U8 (\d+)>', int),
                     ('perPixelUvsX', r'<PerPixelUvsX BOOL (\w+)>', lambda v: v == 'True'), ('tra', r"<TRAKey STRING '([^']+)'>", str), ('scene', r"<Scene LINK '([^']+)'>", short),
                     ('region', r"<Region LINK '([^']+)'>", short), ('frame', r"<FrameElement LINK '([^']+)'>", short), ('layoutStyle', r'<LayoutStyle STRUCT (\w+)', str),
                     ('endAlpha', r'<endAlpha U8 (\d+)>', int), ('font', r"<FontDescription LINK 'UX/Fonts/Descriptions/([^']+)'>", str)]:
        mm = re.search(rx, t)
        if mm: e[k] = f(mm.group(1))
    if 'font' in e: fonts_used.add(e['font'])
    mm = re.search(r'<TextureData STRUCT (\w+)', t)
    if mm and mm.group(1) != 'AtlasData': e['texKind'] = mm.group(1)
    for k, rx in [('sliceUs', r'<TextureUs VEC2_FLOAT \(([^)]+)\)'), ('sliceVs', r'<TextureVs VEC4_FLOAT \(([^)]+)\)'), ('sliceTB', r'<TopBottomHeights VEC2_FLOAT \(([^)]+)\)')]:
        mm = re.search(rx, t)
        if mm: e[k] = vec(mm.group(1))
    mm = re.search(r'<Elements LIST2\(LINK\) \[(.*?)\]>', t, re.S)
    if mm: e['elements'] = [short(x) for x in re.findall(r"'([^']+)'", mm.group(1))]
    # 其余顶层标量字段原样带上（排除已读的）
    extra = {}
    for k, ty, v in re.findall(r'^  <(\w+) (U8|U16|U32|S32|FLOAT|BOOL|STRING|HASH|LINK|VEC2_FLOAT|VEC4_FLOAT|RGBA) ([^>]*)>', t, re.M):
        if k in ('name', 'Scene', 'Layer', 'Enabled', 'TextAlignmentHorizontal', 'TextAlignmentVertical', 'PerPixelUvsX', 'TRAKey', 'Region', 'FrameElement', 'FontDescription'): continue
        extra[k] = v.strip("'")
    if extra: e['extra'] = extra
    els[short(m.group(1))] = e

# 字体：颜色 BGR→RGB，字号取 FontResolutionData 第一个 fontSize
ft = open(FONTS, encoding='utf-8').read(); res = {}
for b in blocks(FONTS):
    m = re.match(r'<BinEntry \{(\w+)\} FontResolutionData', b[0])
    if m:
        mm = re.search(r'<fontSize U32 (\d+)>', ''.join(b)); res[m.group(1)] = int(mm.group(1)) if mm else None
fonts = {}
for b in blocks(FONTS):
    m = re.match(r"<BinEntry 'UX/Fonts/Descriptions/([^']+)' GameFontDescription", b[0])
    if not m or not (m.group(1) in fonts_used or m.group(1).startswith('HUD_DeathRecap')): continue
    t = ''.join(b); f = {}
    mm = re.search(r"<typeData LINK 'UX/Fonts/Types/([^']+)'>", t); f['type'] = mm.group(1) if mm else None
    mm = re.search(r'<resolutionData LINK \{(\w+)\}>', t); f['size'] = res.get(mm.group(1)) if mm else None
    for k in ('Color', 'outlineColor'):
        mm = re.search('<' + k + r' RGBA \(([^)]+)\)>', t)
        if mm: b_, g_, r_, a_ = [int(x) for x in mm.group(1).split(',')]; f[k] = [r_, g_, b_, a_]
    fonts[m.group(1)] = f

# 伤害类型颜色（HudColorData，BGR→RGB；出现两组：第一组默认，第二组按顺序推断为色盲模式，未核实）
gt = open(GLB, encoding='utf-8').read(); dmg = {}
for k, v in re.findall(r'<mDeathRecap(\w+)DamageColor RGBA \(([^)]+)\)>', gt):
    b_, g_, r_, a_ = [int(x) for x in v.split(',')]; dmg.setdefault(k, []).append([r_, g_, b_, a_])

# 文案
from cdtb.rstfile import RstFile, key_to_hash
rst = RstFile(RST)
KEYS = ['ui_deathrecap_menutitle', 'ui_deathrecap_totaldamage', 'ui_deathrecap_fightlength', 'ui_deathrecap_loc', 'ui_deathrecap_durationsecs', 'ui_deathrecap_damagetype',
        'ui_deathrecap_damagetype_physical', 'ui_deathrecap_damagetype_magic', 'ui_deathrecap_damagetype_true', 'ui_deathrecap_viewmore', 'ui_deathrecap_respawntext',
        'ui_deathrecap_abilityname_basicattack', 'ui_deathrecap_abilityname_items', 'ui_deathrecap_abilityname_runes', 'ui_deathrecap_abilityname_unknown',
        'ui_deathrecap_abilitydesc_basicattack', 'ui_deathrecap_abilitydesc_items', 'ui_deathrecap_abilitydesc_runes',
        'ui_deathrecap_hotkey_q', 'ui_deathrecap_hotkey_w', 'ui_deathrecap_hotkey_e', 'ui_deathrecap_hotkey_r', 'ui_deathrecap_hotkey_passive',
        'game_hud_deathrecap_damageformat_default', 'game_hud_deathrecap_multidamageformat_default', 'ui_deathrecap_showcase_killby', 'ui_deathrecap_showcase_kda']
strings = {k: rst.entries.get(key_to_hash(k, rst.hash_bits)) for k in KEYS}

out = {'_来源': 'UI.wad clientstates/gameplay/ux/deathrecap/uibase（DeathRecap 场景，1600×1200 源分辨率像素）+ UX/Fonts/Descriptions（BGR→RGB）+ HudColorData mDeathRecap*DamageColor（BGR→RGB）+ Global.zh_CN.wad lol.stringtable。tools/convert/deathrecap_layout.py 生成，勿手改',
       'elements': {k: v for k, v in els.items() if k.startswith('DeathRecap')}, 'fonts': fonts, 'damageColors': dmg, 'strings': strings}
dst = os.path.join(ROOT, 'config/deathrecap_layout.json')
json.dump(out, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print(dst, len(out['elements']), 'elements', len(fonts), 'fonts', dmg, {k: v for k, v in strings.items() if v is None})
