"""小地图原版资源拉取（M5 小地图）：底图（Map11/Map12 MapSkins/Default.mMinimapBackgroundConfig）、
小地图图标（assets/ux/minimap/icons/*）、HUD 小地图 UI 定义（clientstates/gameplay/ux/lol/lolminimap/*）及其图集。
输出 assets_riot/raw/<原路径>（不进 git）。用法: ARAM3D_ALLOW_MAP11=1 python fetch_minimap.py [额外路径...]"""
import sys, os, re
sys.path.insert(0, os.path.dirname(__file__))
import fetch_m0_lib as L
W = ['UI.wad.client', 'Global.wad.client', 'FINAL/DATA.wad.client', 'Maps/Shipping/Map11.wad.client', 'Maps/Shipping/Map12.wad.client', 'Maps/Shipping/Common.wad.client']
BASE = ['assets/maps/info/map11/2dlevelminimap_base_baron1.tex', 'assets/maps/info/map12/2dlevelminimap.tex']
ICONS = ['icon_ui_tower_minimap', 'icon_ui_inhibitor_minimap_v2', 'icon_ui_nexus_minimap_v2', 'tower', 'inhibitor', 'nexus',
 'camp', 'camp_respawn', 'camp_respawn_urgent', 'lesser_jungle_icon_v2', 'smallcamp', 'red', 'blue', 'baron', 'baron_minimap_icon',
 'dragon', 'dragon_minimap_icon', 'dragon_chemtech', 'dragon_cloud', 'dragon_elder', 'dragon_hextech', 'dragon_infernal', 'dragon_mountain', 'dragon_ocean',
 'riftherald', 'sru_riftherald_minimap_icon', 'horde', 'grub', 'scuttle', 'sru_crab', 'crab', 'minionmapcircle', 'mapcircle', 'champion_dead',
 'jungle_camp_1', 'jungle_camp_next', 'jungle_camp_current', 'shop', 'fountain01', 'timergrey', 'timeryellow', 'atakhan_v', 'atakhan_r',
 'tower_low', 'tower_medium', 'dummy_enemy_circle', 'dummy_friendly_circle', 'empty32']
paths = BASE + [f'assets/ux/minimap/icons/{n}.tex' for n in ICONS] + sys.argv[1:]
for p in paths:
    if p.endswith('.tex') and '/icons/' in p:
        d = L.get(p, W)
        if d is None: L.get(p[:-4] + '.dds', W)
    else: L.get(p, W)

# ---- 抽小地图定义（原版 UI 数据）→ assets_riot/raw/_meta/minimap_defs.json（不进 git）----
import io, json
from cdtb.binfile import BinFile
def bj(p): return BinFile(io.BytesIO(open(os.path.join(L.RAW, p), 'rb').read())).to_serializable()
def ents(j): return j.get('entries', j) if isinstance(j, dict) else j
mm = ents(bj('gameplay.lolminimap.bin')); md = next(v for v in mm.values() if isinstance(v, dict) and v.get('__type') == 'MinimapData')
def icon(ic):
    o = {'size': ic.get('mSize'), 'min': ic.get('mMinScale'), 'max': ic.get('mMaxScale'), 'rel': ic.get('mRelativeTeams', False),
         'tex': (ic.get('mBaseTexture') or {}).get('mBase'), 'color': (ic.get('mBaseColor') or {}).get('mBase')}
    if ic.get('mTeamColors'): o['teamColors'] = {k: v.get('mBase') for k, v in ic['mTeamColors'].items()}
    if ic.get('mTeamTextures'): o['teamTex'] = {k: v.get('mBase') for k, v in ic['mTeamTextures'].items()}
    return o
icons = {('#' + str(k)): icon(v) for k, v in md['mIcons'].items()}; icons.update({k: icon(v) for k, v in md['mCustomIcons'].items()})
ui = ents(bj('clientstates/gameplay/ux/lol/lolminimap/uibase')); P = 'ClientStates/Gameplay/UX/LoL/LoLMinimap/UIBase/'
def el(n):
    v = ui[P + n]; r = v['Position']['UIRect']; t = v.get('TextureData') or {}
    return {'pos': r.get('Position'), 'size': r.get('Size'), 'src': [r.get('SourceResolutionWidth'), r.get('SourceResolutionHeight')], 'tex': t.get('mTextureName'), 'uv': t.get('mTextureUV'), 'color': v.get('Color')}
layout = {n: el(n) for n in ['Minimap/MinimapFrame', 'Minimap/MinimapContent', 'Minimap/MinimapRegion', 'MinimapTimer/MinimapTimerGroup/MinimapTimerFrame', 'MinimapTimer/MinimapTimerGroup/MinimapTimerSoonIcon', 'MinimapTimer/MinimapTimerGroup/MinimapTimerImminentIcon']}
timers = {k: v for k, v in mm.items() if isinstance(v, dict) and v.get('__type') == '{a21d6491}'}
bg = {}
for m in ['map11', 'map12']:
    j = ents(bj(f'data/maps/shipping/{m}/{m}.bin')); d = j[f'Maps/Shipping/{m.capitalize()}/MapSkins/Default']['mMinimapBackgroundConfig']
    bg[m] = {'default': d['mDefaultTextureName'], 'custom': {k: {'size': v.get('mSize'), 'tex': v.get('mTextureName')} for k, v in (d.get('mCustomMinimapBackgrounds') or {}).items()}}
    if not bg[m]['custom']:  # 默认皮肤没写自定义尺寸时，取同图其它皮肤里同一张底图的 mSize
        for k, v in j.items():
            c = (v.get('mMinimapBackgroundConfig') or {}).get('mCustomMinimapBackgrounds') if isinstance(v, dict) else None
            for cc in (c or {}).values():
                if cc.get('mTextureName') == d['mDefaultTextureName']: bg[m]['size'] = cc.get('mSize')
json.dump({'icons': icons, 'layout': layout, 'timers': timers, 'backgrounds': bg}, open(os.path.join(L.META, 'minimap_defs.json'), 'w'), indent=1)
print('minimap_defs.json', len(icons), 'icons', {m: (b['default'], b.get('size')) for m, b in bg.items()})
