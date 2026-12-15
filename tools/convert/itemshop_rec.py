"""gap 局内商店（itemshop 第 4 批）：推荐页数据。从 wad 转出，只含装备编号，写 config/shop_recommend.json（可进 git）。
输入（都不进 git）：
  research/bin_json/data__maps__shipping__map12__map12.bin.json      —— Map12 的 Modes/ARAM → mItemShopData → ItemShopGameModeData
  assets_riot/raw/cdragon/<英雄>.bin.json                           —— 每个英雄 bin 里的 ItemRecommendationOverrideSet（只取 mMapID=12、mModeNameStringId='ARAM' 的那条）
默认读 /workspace/aram3d（主线工作区）下的这两处；可以用 ARAM3D_ROOT 环境变量改。
全部是 wad 读数，不加工。大乱斗里没有 ARAM 覆盖的英雄原样记进 noAramOverride，不补数据。
第 5 批后（提交 C）加 map11 / CLASSIC：
  assets_riot/raw/_meta/_map11_bin.json                             —— Maps/Shipping/Map11/Modes/CLASSIC → mItemShopData → ItemShopGameModeData
  英雄 bin 里只取 mMapID=11、mModeNameStringId='CLASSIC'、**没有 mPosition** 的那条（我们没有分路概念，不替玩家挑分路；只有分路覆盖的英雄留空，记进 positionOnly）。
用法: python3 tools/convert/itemshop_rec.py
"""
import json, os, glob
ROOT = os.environ.get('ARAM3D_ROOT', '/workspace/aram3d')
OUT = os.path.join(os.path.dirname(__file__), '../../config/shop_recommend.json')
MAP12 = os.path.join(ROOT, 'research/bin_json/data__maps__shipping__map12__map12.bin.json')
MAP11 = os.path.join(ROOT, 'assets_riot/raw/_meta/_map11_bin.json')
CD = os.path.join(ROOT, 'assets_riot/raw/cdragon')
CHAMPS = [c['id'] for c in json.load(open(os.path.join(os.path.dirname(__file__), '../../config/champions.json')))['champions']]
iid = lambda s: s.split('/', 1)[1]

def section(mapfile, mapkey, mapid, modename, pick_ctx):
    """pick_ctx(context) -> 这条覆盖上下文算不算（map12: 只看 map/mode；map11: 还要求没有 mPosition）"""
    m = json.load(open(mapfile))
    mode = m['Maps/Shipping/Map%d/Modes/%s' % (mapid, modename)]
    rec_key = mode['mItemShopData']; gm = m[rec_key]
    assert gm['__type'] == 'ItemShopGameModeData'
    def qb(d): return {'items': [iid(x['Item']) for x in d['ItemsList']], 'rows': d.get('NumberOfRows'), 'defaultIndex': d.get('defaultIndex'), 'sortPopularToFront': d.get('SortPopularToFront', False)}
    sec = {
        'mode': modename, 'gameModeData': rec_key,
        'recFallback': {'mapId': gm.get('RecFallbackMapId'), 'modeName': gm.get('RecFallbackModeName')},
        'consumables': qb(gm['ConsumablesQuickBuyData']), 'boots': qb(gm['BootsQuickBuyData']),
        'champions': {}, 'noAramOverride': [], 'ambiguous': {}, 'positionOnly': [],
    }
    for cid in CHAMPS:
        f = os.path.join(CD, cid.lower() + '.bin.json')
        if not os.path.exists(f): sec['noAramOverride'].append(cid); continue
        d = json.load(open(f)); hits = []; anyctx = False
        for k, v in d.items():
            if isinstance(v, dict) and v.get('__type') == 'ItemRecommendationOverrideSet':
                for o in v['mOverrides']:
                    cs = [c for c in o['mOverrideContexts'] if c['mMapID'] == mapid and c['mModeNameStringId'] == modename]
                    if cs: anyctx = True
                    if any(pick_ctx(c) for c in cs): hits.append((k, o))
        if not hits:
            (sec['positionOnly'] if anyctx else sec['noAramOverride']).append(cid); continue
        if len(hits) > 1: sec['ambiguous'][cid] = [k for k, _ in hits]; continue
        k, o = hits[0]
        sec['champions'][cid] = {
            'set': k, 'forceOverride': bool(o.get('mForceOverride')),
            'starting': [[iid(i) for i in b['items']] for b in o.get('StartingItemBundles', [])],
            'ranges': [{'max': r.get('MaxCompletedItems'), 'items': [iid(i) for i in r['items']]} for r in o['mRecItemRanges']],
        }
    return sec

old = json.load(open(OUT)) if os.path.exists(OUT) else {}
out = {'_note': old.get('_note', ''),
       'map12': section(MAP12, 'map12', 12, 'ARAM', lambda c: True)}
out['map12'].pop('positionOnly')  # map12 没有分路覆盖，字段不写，保持第 4 批的数据原样
out['map11'] = section(MAP11, 'map11', 11, 'CLASSIC', lambda c: 'mPosition' not in c or c['mPosition'] is None)
out['map11']['_note'] = 'gap 局内商店 提交 C：峡谷（map11 / CLASSIC）。同第 4 批的转法，只取没有 mPosition 的覆盖；只有分路覆盖的英雄在 positionOnly，没有任何 CLASSIC 覆盖的在 noAramOverride（字段名沿用 map12，实为「没有覆盖」），都留空、不补数据。快速购买列表是 CLASSIC 的 ItemShopGameModeData（里面带控制守卫 / 饰品，第 5 批后在峡谷商店里可点）。'
json.dump(out, open(OUT, 'w'), ensure_ascii=False, indent=1)
for k in ('map12', 'map11'): print(k, 'champions', len(out[k]['champions']), 'none', out[k]['noAramOverride'], 'ambiguous', out[k]['ambiguous'], 'positionOnly', out[k].get('positionOnly'))
