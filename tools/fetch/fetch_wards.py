"""M5.4 第 2 批：从 Map11 / Global WAD 按需拉取黄眼 / 真眼 / 蓝眼角色、小地图图标、物品图标。
产物只写 assets_riot/（已 gitignore），不进仓库。
用法: ARAM3D_ALLOW_MAP11=1 research/.venv/bin/python tools/fetch/fetch_wards.py
"""
import os, sys, json, re
os.environ['ARAM3D_ALLOW_MAP11'] = '1'
sys.path.insert(0, os.path.dirname(__file__))
from fetch_m0_lib import RAW, META, get, binjson, find_key, FALLBACK, STATS

W11 = ['Maps/Shipping/Map11.wad.client'] + FALLBACK
GLOBAL = ['Global.wad.client', 'DATA.wad.client'] + FALLBACK
UNITS = [
    ('yellowtrinket', 0, W11, 'prop'),
    ('jammerdevice', 0, W11, 'prop'),
    ('bluetrinket', 0, W11, 'prop'),
]

# 角色 bin（CharacterRecord，核对 HP / 视野半径）
for char, *_ in UNITS:
    for p in [
        f'data/characters/{char}/{char}.bin',
        f'data/characters/{char}/skins/skin0.bin',
        f'data/characters/{char}/skins/root.bin',
        f'data/characters/{char}/animations/skin0.bin',
    ]:
        binjson(p, W11)

for char, skin, wads, kind in UNITS:
    uid = f'{char}_skin{skin}'; print('#', uid)
    sb = binjson(f'data/characters/{char}/skins/skin{skin}.bin', wads)
    if sb is None:
        json.dump({'id': uid, 'error': 'no skin bin'}, open(os.path.join(META, uid + '.json'), 'w'))
        continue
    mp = find_key(sb, 'skinMeshProperties') or {}
    graph = find_key(sb, 'animationGraphData')
    meta = {'id': uid, 'char': char, 'skin': skin, 'kind': kind,
            'skn': (mp.get('simpleSkin') or '').lower(), 'skl': (mp.get('skeleton') or '').lower(),
            'texture': (mp.get('texture') or '').lower(), 'skinScale': mp.get('skinScale', 1.0),
            'hide': mp.get('initialSubmeshToHide', ''), 'overrides': [], 'graph': graph, 'clips': {},
            'name': find_key(sb, 'championSkinName')}
    for o in mp.get('materialOverride', []) or []:
        meta['overrides'].append({'submesh': o.get('submesh'), 'texture': (o.get('texture') or '').lower(), 'material': o.get('material')})
    for p in [meta['skn'], meta['skl'], meta['texture']] + [o['texture'] for o in meta['overrides'] if o['texture']]:
        if p: get(p, wads)
    if graph:
        gb = binjson('data/%s.bin' % graph.lower(), wads)
        cm = find_key(gb, 'mClipDataMap') if gb else None
        for ck, cv in (cm or {}).items():
            js = json.dumps(cv, default=str)
            meta['clips'][str(ck)] = {'type': cv.get('__type') if isinstance(cv, dict) else None,
                                      'files': [f.lower() for f in re.findall(r'"([^"]+\.anm)"', js)],
                                      'refs': re.findall(r'"m(?:ClipName|ClipNameList)"\s*:\s*(\[[^\]]*\]|"[^"]*")', js)}
        if cm:
            meta['graph_raw'] = cm
    json.dump(meta, open(os.path.join(META, uid + '.json'), 'w'), indent=1, default=str)

for char, skin, wads, kind in UNITS:
    uid = f'{char}_skin{skin}'
    p = os.path.join(META, uid + '.json')
    if not os.path.exists(p): continue
    meta = json.load(open(p))
    files = sorted({f for c in meta.get('clips', {}).values() for f in c.get('files', [])})
    miss = [f for f in files if get(f, wads) is None]
    meta['missing_anm'] = miss
    json.dump(meta, open(p, 'w'), indent=1, default=str)
    print('#', uid, 'anm', len(files), 'missing', len(miss), 'skn', meta.get('skn'), 'tex', meta.get('texture'))

# 小地图图标 + 物品图标
ICONS = [
    'assets/ux/minimap/icons/minimap_ward_green_full.tex',
    'assets/ux/minimap/icons/minimap_ward_green_enemy_new.tex',
    'assets/ux/minimap/icons/minimap_ward_green.tex',
    'assets/ux/minimap/icons/minimap_ward_green_enemy.tex',
    'assets/ux/minimap/icons/minimap_ward_green_low.tex',
    'assets/ux/minimap/icons/minimap_ward_blue_full.tex',
    'assets/ux/minimap/icons/minimap_ward_blue.tex',
    'assets/ux/minimap/icons/minimap_ward_pink_friendly.tex',
    'assets/ux/minimap/icons/minimap_ward_pink_enemy.tex',
    'assets/ux/minimap/icons/minimap_jammer_friendly.tex',
    'assets/ux/minimap/icons/minimap_jammer_enemy.tex',
]
ITEM_ICONS = [
    'assets/items/icons2d/3340_class_t1_wardingtotem.dds',
    'assets/items/icons2d/2055_class_t1_controlward.dds',
    'assets/items/icons2d/3363_class_t1_farsightalteration.dds',
    'assets/items/icons2d/3364_class_t1_oracleslens.dds',
]
UI = ['UI.wad.client'] + GLOBAL
for p in ICONS:
    get(p, UI)
for p in ITEM_ICONS:
    get(p, GLOBAL)

print('# total downloaded %d chunks, %.1f MB' % (STATS['chunks'], STATS['bytes'] / 1e6))
