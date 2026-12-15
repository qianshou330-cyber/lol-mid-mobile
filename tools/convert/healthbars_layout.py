"""gap 头顶血条：从 UI.wad 的 lolfloatinginfobars 布局定义里读出血条各元素的位置 / 尺寸 / 图集 UV，写 config/healthbars_layout.json。
输入是 cdtb 转出来的文本 dump（.gap_assets/dumpbin.py 生成）：
  clientstates/gameplay/ux/lol/lolfloatinginfobars/uibase.dump.txt   —— UiElement*Data：Position/Size（1600×1200 源分辨率）、TextureData（mTextureName + mTextureUV 像素）
  gameplay.lolfloatinginfobars.bin.dump.txt                           —— 各单位类型用哪个场景、哪个元素当底框 / 血条 / 刻度 / 蓝条
另外从 UX/HUD/Globals（鼠标指针那一项已经 dump 过）读 HudColorData 的小兵血条队伍色。全部是 wad 读数，不加工。
用法: python tools/convert/healthbars_layout.py [.gap_assets 目录]
"""
import json, re, sys, os
ROOT = os.path.join(os.path.dirname(__file__), '..', '..')
GA = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, '.gap_assets')
UIB = os.path.join(GA, 'healthbars/clientstates/gameplay/ux/lol/lolfloatinginfobars/uibase.dump.txt')
BIN = os.path.join(GA, 'healthbars/gameplay.lolfloatinginfobars.bin.dump.txt')
GLB = os.path.join(GA, 'cursors/ux/hud/globals.dump.txt')
PFX = 'ClientStates/Gameplay/UX/LoL/LoLFloatingInfoBars/UIBase/'
SCENES = ['ChampBars', 'FHBMinionSmall', 'FHBMinionMed', 'FHBMinionLarge', 'FHBObj', 'FHBEpic', 'FHBStructure', 'FHBEpicStructure']

def blocks(path):
    cur = None
    for line in open(path, encoding='utf-8'):
        if line.startswith('<BinEntry'):
            if cur: yield cur
            cur = [line]
        elif cur is not None: cur.append(line)
    if cur: yield cur

def vec(s): return [float(x) for x in s.split(',')]
def element(b, m):
    t = ''.join(b); e = {'type': m.group(2)}
    for k, rx in [('pos', r'<Position VEC2_FLOAT \(([^)]+)\)'), ('size', r'<Size VEC2_FLOAT \(([^)]+)\)'), ('uv', r'<mTextureUV VEC4_FLOAT \(([^)]+)\)')]:
        mm = re.search(rx, t)
        if mm: e[k] = vec(mm.group(1))
    mm = re.search(r"<mTextureName PATH '([^']+)'", t)
    if mm: e['tex'] = os.path.basename(mm.group(1)).replace('.tex', '')
    mm = re.search(r'<Layer U32 (\d+)>', t)
    if mm: e['layer'] = int(mm.group(1))
    mm = re.search(r'<Enabled BOOL (\w+)>', t)
    if mm: e['enabled'] = mm.group(1) == 'True'
    mm = re.search(r"<FontDescription LINK '([^']+)'", t)
    if mm: e['font'] = mm.group(1)
    mm = re.search(r'<TextAlignmentHorizontal U8 (\d+)>', t)
    if mm: e['alignH'] = int(mm.group(1))
    mm = re.search(r'<PerPixelUvsX BOOL (\w+)>', t)
    if mm: e['perPixelUvsX'] = mm.group(1) == 'True'
    return e if ('pos' in e or 'uv' in e) else None
els = {}
for b in blocks(UIB):
    m = re.match(r"<BinEntry '([^']+)' (\w+)", b[0])
    if not m or not m.group(1).startswith(PFX): continue
    name = m.group(1)[len(PFX):]; scene = name.split('/')[0]
    if scene not in SCENES or '/' not in name: continue
    e = element(b, m)
    if e: els[name] = e
# 底部状态栏血条 / 蓝条：UI.wad clientstates/gameplay/ux/lol/playerframe/uibase 的 PlayerResourceBars（gap #2 加点时已拉到 .gap_assets/levelup）
PF = os.path.join(GA, 'levelup/uibase.dump.txt'); PPFX = 'ClientStates/Gameplay/UX/LoL/PlayerFrame/UIBase/Player_Frame_Root/'
player = {}
for b in blocks(PF):
    m = re.match(r"<BinEntry '([^']+)' (\w+)", b[0])
    if not m or not m.group(1).startswith(PPFX + 'PlayerResourceBars/'): continue
    e = element(b, m)
    if e: player[m.group(1)[len(PPFX):]] = e

# 单位类型 → 场景里各角色元素（gameplay.lolfloatinginfobars.bin）
styles = {}
for b in blocks(BIN):
    m = re.match(r"<BinEntry \{(\w+)\} (\w+)", b[0])
    if not m: continue
    t = ''.join(b); sc = re.search(r"<Scene HASH '([^']+)'", t)
    if not sc: continue
    scene = sc.group(1)[len(PFX):]
    if scene not in SCENES or scene in styles: continue
    roles = {}
    for k, v in re.findall(r"<(\w+) HASH '" + re.escape(PFX) + r"([^']+)'>", t):
        roles.setdefault(k, v)
    for k, v in re.findall(r"(\w+) => '" + re.escape(PFX) + r"([^']+)'", t):
        roles.setdefault('bar_' + k, v)
    s = {'class': m.group(2), 'roles': roles}
    ticks = re.findall(r'<minHealth FLOAT ([\d.]+)>\s*<microTicksBetween U32 (\d+)>', t)
    if ticks: s['microTicksPerStandardTick'] = [[float(a), int(c)] for a, c in ticks]
    for k in ['LevelTextColorSelfColorblind', 'LevelTextColorAlly', 'LevelTextColorEnemy']:
        mm = re.search('<' + k + r' RGBA \(([^)]+)\)>', t)
        if mm: s[k] = [int(x) for x in mm.group(1).split(',')]
    styles[scene] = s

# HudColorData（bin 里 RGBA 字段实际按 B,G,R,A 存：敌方 (50,61,232) = 红；这里转成 RGB 再写）
colors = {}
gt = open(GLB, encoding='utf-8').read(); hm = re.search(r'HudColorData \[(.*?)\]>', gt, re.S)
for k, v in re.findall(r'<(m\w+Color) RGBA \(([^)]+)\)>', hm.group(1)):
    b_, g_, r_, a_ = [int(x) for x in v.split(',')]; colors.setdefault(k, [r_, g_, b_])
out = {'_来源': 'UI.wad clientstates/gameplay/ux/lol/lolfloatinginfobars/uibase + gameplay.lolfloatinginfobars.bin（布局，1600×1200 源分辨率像素，IgnoreGlobalScale）；UX/HUD/Globals HudColorData（队伍色，BGR→RGB）。tools/convert/healthbars_layout.py 生成，勿手改',
       'elements': els, 'playerFrame': player, 'styles': styles, 'hudColors': colors}
dst = os.path.join(ROOT, 'config/healthbars_layout.json')
json.dump(out, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print(dst, len(els), 'elements', list(styles))
