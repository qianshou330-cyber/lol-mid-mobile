"""地图资产拉取（按地图 ID 参数化，Map12 嚎哭深渊 / Map11 召唤师峡谷通用）：
<variant>.mapgeo、<variant>.materials.bin、全部材质贴图、光照贴图、navgrid。
并把 materials.bin 转成 JSON（材质表 + 摆放），写 assets_riot/raw/_meta/map<ID>.json（不进 git）。
用法: research/.venv/bin/python tools/fetch/fetch_map.py [地图ID=12] [变体=base] [导航网格=aipath]
峡谷: ARAM3D_ALLOW_MAP11=1 … fetch_map.py 11 base_srx aipath_srx_2"""
import os, sys, io, json, struct
sys.path.insert(0, os.path.dirname(__file__))
import fetch_m0_lib as L  # 复用 M0 的 CDN 拉取函数
from cdtb.binfile import BinFile

MID = int(sys.argv[1]) if len(sys.argv) > 1 else 12
VAR = sys.argv[2] if len(sys.argv) > 2 else 'base'
NAV = sys.argv[3] if len(sys.argv) > 3 else 'aipath'  # 峡谷默认皮肤 Default = Base_SRX + AIPath_SRX_2（map11.bin MapSkins/Default）
if MID == 11 and not L.ALLOW_MAP11: sys.exit('Map11（召唤师峡谷）拉取已禁用：按用户顺序要等 M1+M2 完成；确需拉取请显式设 ARAM3D_ALLOW_MAP11=1')
M = f'map{MID}'
W = [f'Maps/Shipping/Map{MID}.wad.client']
mg = L.get(f'data/maps/mapgeometry/{M}/{VAR}.mapgeo', W)
mb = L.get(f'data/maps/mapgeometry/{M}/{VAR}.materials.bin', W)
if mg is None or mb is None: sys.exit(f'{M}/{VAR}: mapgeo 或 materials.bin 拿不到')
if L.get(f'assets/maps/navgrid/{M}/{NAV}.aimesh_ngrid', W) is None: print('警告：navgrid 拿不到，需要从几何生成可走区域')
mats = BinFile(io.BytesIO(mb)).to_serializable()

# mapgeo 里引用的光照贴图（扫描 ASSETS/...tex 字符串）
import re
lm = sorted({m.decode().lower() for m in re.findall(rb'ASSETS/Maps/Lightmaps/[A-Za-z0-9_/]+\.tex', mg)})
tex = set(lm)
for k, v in mats.items():
    if isinstance(v, dict) and v.get('__type') == 'StaticMaterialDef':
        for s in v.get('samplerValues', []):
            if s.get('texturePath'): tex.add(s['texturePath'].lower())
# 草色贴图：Map<ID>.bin MapSkins/Default.mGrassTintTexture（草丛材质 USE_GRASS_TINT_MAP 用；嚎哭深渊不用）
GRASS = {11: 'assets/maps/info/map11/grasstint_srx.tex'}.get(MID)
if GRASS: tex.add(GRASS)
missing = [t for t in sorted(tex) if L.get(t, W) is None]

# 摆放：所有带 Character.Skin 的放置物（塔、水晶枢纽、基地水晶、泉水塔）+ 血包 GdsMapObject
place = []
def walk(o):
    if isinstance(o, dict):
        if 'transform' in o and isinstance(o.get('Character'), dict):
            place.append({'kind': 'unit', 'name': o.get('name'), 'transform': o['transform'], 'skin': o['Character'].get('Skin'),
                          'record': o['Character'].get('CharacterRecord'), 'team': (o.get('Team') or {}).get('Team')})
        elif o.get('__type') == 'GdsMapObject' and str(o.get('name', '')).startswith('Info_HealthPack'):
            place.append({'kind': 'healthpack', 'name': o['name'], 'transform': o['transform']})
        for v in o.values(): walk(v)
    elif isinstance(o, list):
        for v in o: walk(v)
walk(mats)
materials = {k: v for k, v in mats.items() if isinstance(v, dict) and v.get('__type') == 'StaticMaterialDef'}
json.dump({'map': M, 'variant': VAR, 'materials': materials, 'placements': place, 'lightmaps': lm, 'grassTint': GRASS, 'missing': missing}, open(os.path.join(L.META, f'{M}.json'), 'w'), indent=1)
print('materials', len(materials), 'placements', len(place), 'textures', len(tex), 'missing', missing)
