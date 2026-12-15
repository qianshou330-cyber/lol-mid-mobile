"""gap 局内商店（itemshop 第 0 批）：从 UI.wad 的 itemshop 布局定义读出各元素位置 / 尺寸 / 图集 UV / 文案 key / 字体 / 按钮状态，写 config/itemshop_layout.json。
输入（都不进 git）：
  .gap_assets/itemshop/uibase.bin.dump.txt              —— UI.wad.client clientstates/gameplay/ux/itemshop/uibase（tools/fetch/wadfetch.py 拉，.gap_assets/dumpbin.py 转文本）
  .gap_assets/itemshop/gameplay.itemshop.bin.dump.txt   —— UI.wad.client gameplay.itemshop.bin（HudItemShopData：分组 / 面板 / 默认饮品）
  .gap_assets/fonts.bin.dump.txt                        —— UX/Fonts/Descriptions（颜色按 B,G,R,A 存，转 RGB）、FontResolutionData（字号）
  .gap_assets/inv/extracted/zh_cn/data/menu/en_us/lol.stringtable —— Global.zh_CN.wad 中文文案（cdtb RstFile，按 key 的 xxh3 查）
全部是 wad 读数，不加工。用法: /workspace/.gapvenv/bin/python tools/convert/itemshop_layout.py
"""
import json, re, os, sys
import xxhash
from cdtb.rstfile import RstFile
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
GA = os.path.join(ROOT, '.gap_assets')
UIB = os.path.join(GA, 'itemshop/uibase.bin.dump.txt'); HUD = os.path.join(GA, 'itemshop/gameplay.itemshop.bin.dump.txt')
FONTS = os.path.join(GA, 'fonts.bin.dump.txt')
RST = os.path.join(GA, 'inv/extracted/zh_cn/data/menu/en_us/lol.stringtable')
PFX = 'ClientStates/Gameplay/UX/ItemShop/UIBase/ItemShop'

def blocks(path):
    cur = None
    for line in open(path, encoding='utf-8'):
        if line.startswith('<BinEntry'):
            if cur: yield cur
            cur = [line]
        elif cur is not None: cur.append(line)
    if cur: yield cur
def vec(s): return [float(x) for x in s.split(',')]
def short(p):
    if p.startswith(PFX + '/'): return p[len(PFX) + 1:]
    if p == PFX: return ''
    return p

STATES = [('default', 'DefaultStateElements'), ('hover', 'HoverStateElements'), ('clicked', 'ClickedStateElements'), ('inactive', 'InactiveStateElements'),
          ('selected', 'SelectedStateElements'), ('selectedHover', 'SelectedHoverStateElements'), ('selectedClicked', 'SelectedClickedStateElements')]
els = {}; fonts_used = set(); tra_used = set()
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
                     ('tra', r"<TRAKey STRING '([^']+)'>", str), ('scene', r"<Scene LINK '([^']+)'>", short), ('parentScene', r"<ParentScene LINK '([^']+)'>", short),
                     ('region', r"<Region LINK '([^']+)'>", short), ('hit', r"<HitRegionElement LINK '([^']+)'>", short),
                     ('endAlpha', r'<endAlpha U8 (\d+)>', int), ('font', r"<FontDescription LINK 'UX/Fonts/Descriptions/([^']+)'>", str),
                     ('ignoreGlobalScale', r'<IgnoreGlobalScale BOOL (\w+)>', lambda v: v == 'True')]:
        mm = re.search(rx, t)
        if mm: e[k] = f(mm.group(1))
    if 'font' in e: fonts_used.add(e['font'])
    if 'tra' in e: tra_used.add(e['tra'])
    mm = re.search(r'<TextureData STRUCT (\w+)', t)
    if mm and mm.group(1) != 'AtlasData': e['texKind'] = mm.group(1)
    for k, rx in [('sliceUs', r'<TextureUs VEC2_FLOAT \(([^)]+)\)'), ('sliceVs', r'<TextureVs VEC4_FLOAT \(([^)]+)\)'), ('sliceTB', r'<TopBottomHeights VEC2_FLOAT \(([^)]+)\)')]:
        mm = re.search(rx, t)
        if mm: e[k] = vec(mm.group(1))
    mm = re.search(r'<Elements LIST2\(LINK\) \[(.*?)\]>', t, re.S)
    if mm: e['elements'] = [short(x) for x in re.findall(r"'([^']+)'", mm.group(1))]
    if m.group(2) == 'UiElementGroupButtonData':
        st = {}
        for key, field in STATES:
            mm = re.search(r'<' + field + r' EMBEDDED UiElementGroupButtonState \[(.*?)\n  \]>', t, re.S)
            if mm: st[key] = [short(x) for x in re.findall(r"'([^']+)'", mm.group(1))]
        if st: e['states'] = st
    # 其余顶层标量字段原样带上（排除已读的）
    extra = {}
    for k, ty, v in re.findall(r'^  <(\w+) (U8|U16|U32|S32|FLOAT|BOOL|STRING|HASH|LINK|VEC2_FLOAT|VEC4_FLOAT|RGBA) ([^>]*)>', t, re.M):
        if k in ('name', 'Scene', 'ParentScene', 'Layer', 'Enabled', 'TextAlignmentHorizontal', 'TextAlignmentVertical', 'TRAKey', 'Region', 'FontDescription', 'HitRegionElement'): continue
        extra[k] = v.strip("'")
    if extra: e['extra'] = extra
    els[short(m.group(1))] = e

# HudItemShopData / StatFilterButtonDefinitions（在 uibase 里是 {ec2e9dc9}）
hud = {}
def norm(v): return v.strip("'")
for b in blocks(HUD):
    if not b[0].startswith('<BinEntry {ddb95d16} HudItemShopData'): continue
    t = ''.join(b)
    hud['groups'] = [{'epicness': [int(x) for x in re.findall(r'\d+', g.group(1))], 'name': g.group(2)} for g in re.finditer(r'<EpicnessesInGroup LIST\(U8\) \[(.*?)\]>\s*<groupName STRING \'([^\']+)\'>', t, re.S)]
    mm = re.search(r'<DefaultPotion LIST\(HASH\) \[(.*?)\]>', t, re.S); hud['defaultPotion'] = re.findall(r"'Items/(\d+)'", mm.group(1)) if mm else []
    for nm in ('BootsPanelDefinition', 'ConsumablesPanelDefinition', 'InventoryPanelDefinition'):
        mm = re.search(r'<' + nm + r' EMBEDDED \w+ \[(.*?)\n  \]>', t, re.S)
        if mm: hud[nm] = {'slots': [short(x) for x in re.findall(r"'([^']*Slot\d+)'", mm.group(1))], 'pin': short(re.search(r"<PinButton HASH '([^']+)'", mm.group(1)).group(1))}
    sc = {}
    for k, ty, v in re.findall(r'^  <(\w+) (HASH|LINK|STRING|FLOAT) ([^>]*)>', t, re.M): sc[k] = short(norm(v)) if ty in ('HASH', 'LINK') else (float(v) if ty == 'FLOAT' else norm(v))
    hud['refs'] = sc
for b in blocks(UIB):
    if not b[0].startswith('<BinEntry {ec2e9dc9} StatFilterButtonDefinitions'): continue
    t = ''.join(b); fl = {}
    for g in re.finditer(r'<(\w+) EMBEDDED StatFilterDefinition \[(.*?)\n  \]>', t, re.S):
        bd = re.search(r"<buttonDefinition HASH '([^']+)'", g.group(2)); cats = re.findall(r"'([^']+)'|\{(\w{8})\}", re.search(r'<MatchingCategories LIST\(HASH\) \[(.*?)\]>', g.group(2), re.S).group(1)) if 'MatchingCategories' in g.group(2) else []
        fl[g.group(1)] = {'button': short(bd.group(1)) if bd else None, 'categories': [a or '{' + b_ + '}' for a, b_ in cats]}
    hud['statFilters'] = fl

# 字体：颜色 BGR→RGB，字号取 FontResolutionData 的 fontSize
res = {}
for b in blocks(FONTS):
    m = re.match(r'<BinEntry \{(\w+)\} FontResolutionData', b[0])
    if m:
        mm = re.search(r'<fontSize U32 (\d+)>', ''.join(b)); res[m.group(1)] = int(mm.group(1)) if mm else None
fonts = {}
for b in blocks(FONTS):
    m = re.match(r"<BinEntry 'UX/Fonts/Descriptions/([^']+)' GameFontDescription", b[0])
    if not m or not (m.group(1) in fonts_used or m.group(1).startswith('HUD_ItemShop')): continue
    t = ''.join(b); f = {}
    mm = re.search(r"<typeData LINK 'UX/Fonts/Types/([^']+)'>", t); f['type'] = mm.group(1) if mm else None
    mm = re.search(r'<resolutionData LINK \{(\w+)\}>', t); f['size'] = res.get(mm.group(1)) if mm else None
    for k in ('Color', 'outlineColor'):
        mm = re.search('<' + k + r' RGBA \(([^)]+)\)>', t)
        if mm: b_, g_, r_, a_ = [int(x) for x in mm.group(1).split(',')]; f[k] = [r_, g_, b_, a_]
    fonts[m.group(1)] = f

# 文案（TRA key；原版 key 即 stringtable 的 key，按 xxh3 的低 40 位查）
rst = RstFile(RST)
def kh(k): return xxhash.xxh3_64_intdigest(k.lower().encode()) & ((1 << rst.hash_bits) - 1)
keys = sorted(tra_used | {g['name'] for g in hud.get('groups', [])} | {'shop_search_default', 'shop_search_placeholder', 'shop_all_items', 'shop_recommended', 'shop_item_sets', 'shop_tab_all', 'shop_tab_recommended',
              'shop_tab_itemsets', 'shop_close', 'shop_filter_all', 'shop_filter_popular', 'shop_filter_attack', 'shop_filter_assassin', 'shop_filter_marksman', 'shop_filter_defense', 'shop_filter_magic', 'shop_filter_utility',
              'shop_tab_allitems', 'shop_tab_recitems', 'shop_tab_itemset'})
strings = {k: rst.entries.get(kh(k)) for k in keys}
strings = {k: v for k, v in strings.items() if v is not None}  # 只留 stringtable 里真有的 key，探测不到的不写（不猜文案）

# 搜索栏默认文字：uibase 里 ItemShop_SearchBar_Default_Text 的文案由代码设置，key 找不到；stringtable 里只有一条「点击此处进行搜索」（哈希 0x1a76d9809a），按文本值取，标未核实（是不是商店搜索栏用的）
sd = rst.entries.get(0x1a76d9809a)
if sd: strings['{1a76d9809a}'] = sd
out = {'_来源': 'UI.wad clientstates/gameplay/ux/itemshop/uibase（ItemShop 场景，SourceResolution 1600×1200 像素）+ gameplay.itemshop.bin HudItemShopData + UX/Fonts/Descriptions（BGR→RGB）+ Global.zh_CN.wad lol.stringtable。tools/convert/itemshop_layout.py 生成，勿手改。strings 里值为 null 的 key 在 zh_CN stringtable 里没有（猜的备用 key，不使用）',
       'elements': els, 'hud': hud, 'fonts': fonts, 'strings': strings}
dst = os.path.join(ROOT, 'config/itemshop_layout.json')
json.dump(out, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, indent=0)
print(dst, len(els), 'elements', len(fonts), 'fonts', len(hud.get('statFilters', {})), 'statFilters', len(hud.get('groups', [])), 'groups', {k: v for k, v in strings.items() if v is not None})
print('strings', len(strings))
