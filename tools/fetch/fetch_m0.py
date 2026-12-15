"""M0 资产拉取：从 Riot 公开补丁 CDN 按需取 skin bin / 动画 bin / skn / skl / tex / anm。
输出 assets_riot/raw/<原路径> 和 assets_riot/raw/_meta/<unit>.json（不进 git）。
用法: python fetch_m0.py [--map=12] [过滤词...]  （需 research/.venv：cdtb、zstandard、xxhash）
英雄名单读 config/champions.json；--map=N 时额外拉 _meta/mapN.json 摆放数据里引用到的全部单位（塔/水晶/NPC/传送门）。"""
import sys, os, io, json, re
sys.path.insert(0, os.path.dirname(__file__))
from fetch_m0_lib import *
from fetch_m0_lib import RAW, META, get, binjson, find_key

UNITS = []
CFG = json.load(open(os.path.join(os.path.dirname(__file__), '../../config/champions.json'), encoding='utf-8'))
for ch in CFG['champions']:
    c = ch['id']
    for s in sorted({0, ch['red']}): UNITS.append((c.lower(), s, ['Champions/%s.wad.client' % c], 'champion'))
for t in ['melee', 'ranged', 'siege', 'super']:
    for side in ['order', 'chaos']: UNITS.append(('ha_%sminion%s' % (side, t), 0, FALLBACK, 'minion'))
for c, s in [('turret', 28), ('turret', 29), ('turret', 30), ('turret', 31), ('nexus', 24), ('nexus', 25), ('inhibitor', 22), ('inhibitor', 23),
             ('ha_ap_ordershrineturret', 0), ('ha_ap_chaosturretshrine', 0)]:
    UNITS.append((c, s, FALLBACK, 'structure'))
# M1：地图上的 NPC 和传送门（materials.bin 摆放里引用）
for c in ['ha_ap_viking', 'ha_ap_hermit', 'ha_hexgate', 'ha_hexgate_exit']:
    UNITS.append((c, 0, FALLBACK, 'prop'))
ARGS = [a for a in sys.argv[1:] if not a.startswith('--map=')]
for a in sys.argv[1:]:
    if a.startswith('--map='):
        mid = a.split('=', 1)[1]; mm = json.load(open(os.path.join(META, 'map%s.json' % mid)))
        have = {(u[0], u[1]) for u in UNITS}
        if mid == '11':  # M5.2：峡谷小兵（SRU_*Minion*，Map11.wad）
            for t in ['melee', 'ranged', 'siege', 'super']:
                for side in ['order', 'chaos']: UNITS.append(('sru_%sminion%s' % (side, t), 0, ['Maps/Shipping/Map11.wad.client'] + FALLBACK, 'minion')); have.add(('sru_%sminion%s' % (side, t), 0))
            # M5.3：野怪/史诗野怪（摆放里没有 skin 路径的元素龙、远古龙、河蟹、死亡后分裂的小石甲虫、放出的先锋）
            for c in ['sru_dragon_air', 'sru_dragon_earth', 'sru_dragon_fire', 'sru_dragon_water', 'sru_dragon_hextech', 'sru_dragon_chemtech',
                      'sru_dragon_elder', 'sru_crab', 'sru_krugminimini', 'sru_riftherald_mercenary', 'sru_baronspawn', 'sru_hordemite']:
                UNITS.append((c, 0, ['Maps/Shipping/Map11.wad.client'] + FALLBACK, 'monster')); have.add((c, 0))
            # M5.3：经典外观红/蓝 buff（skin0），可在 map11 规则里切换（默认用 placement 的当前皮肤）
            for c in ['sru_red', 'sru_blue']: UNITS.append((c, 0, ['Maps/Shipping/Map11.wad.client'] + FALLBACK, 'monster')); have.add((c, 0))
        for p in mm['placements']:
            m = re.search(r'Characters/([^/]+)/Skins/Skin(\d+)', p.get('skin') or '', re.I)
            if not m: continue
            key = (m.group(1).lower(), int(m.group(2)))
            if key in have: continue
            have.add(key); kind = 'structure' if re.search('turret|inhibitor|nexus|barracks', key[0]) else ('monster' if re.match(r'sru_(?!storekeeper|faelight)', key[0]) else 'prop')
            UNITS.append((key[0], key[1], ['Maps/Shipping/Map%s.wad.client' % mid] + FALLBACK, kind))
if ARGS: UNITS = [u for u in UNITS if any(a in u[0] for a in ARGS)]

for char, skin, wads, kind in UNITS:
    uid = '%s_skin%d' % (char, skin); print('#', uid)
    sb = binjson('data/characters/%s/skins/skin%d.bin' % (char, skin), wads)
    if sb is None: json.dump({'id': uid, 'error': 'no skin bin'}, open(os.path.join(META, uid + '.json'), 'w')); continue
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
print('# downloaded %d chunks, %.1f MB' % (STATS['chunks'], STATS['bytes'] / 1e6))

# 第二遍：下载每个 unit 动画图里引用的全部 anm（同一 wad 优先，再回退 Map12/Common；Map11 需 ARAM3D_ALLOW_MAP11=1）
for char, skin, wads, kind in UNITS:
    uid = '%s_skin%d' % (char, skin)
    meta = json.load(open(os.path.join(META, uid + '.json')))
    files = sorted({f for c in meta.get('clips', {}).values() for f in c['files']})
    miss = [f for f in files if get(f, wads) is None]
    meta['missing_anm'] = miss
    json.dump(meta, open(os.path.join(META, uid + '.json'), 'w'), indent=1, default=str)
    print('#', uid, 'anm', len(files), 'missing', len(miss))
print('# total downloaded %d chunks, %.1f MB' % (STATS['chunks'], STATS['bytes'] / 1e6))
