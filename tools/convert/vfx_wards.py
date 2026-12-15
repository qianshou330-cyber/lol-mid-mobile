"""M5.4 第 2/3 批：眼 / 扫描原版 VfxSystemDefinitionData。
来源：items.cdtb.bin.json（3363/3364 ResourceResolver）、shared.cdtb.bin.json（SweepingLens Avatar）、
      JammerDevice skin0.bin（SightWard_Death → Sightward_Base_death）。
产物：assets_riot/public/riot/vfx/wards/defs.json（再跑 VFX_PACK=wards npx tsx tools/convert/vfx_assets.ts）。
贴图/网格从 Common/Global/Map11/Map12 补拉到 assets_riot/raw（不进 git）。
未在上述 bin 绑定的 troybin 不导出、不自行映射。
"""
import sys, os, json, io
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../fetch'))
sys.path.insert(0, os.path.dirname(__file__))
os.environ.setdefault('ARAM3D_ALLOW_MAP11', '1')
import fetch_m0_lib as L
import vfx_parse as P
from cdtb.binfile import BinFile

PUB = os.path.join(L.ROOT, 'assets_riot/public/riot/vfx/wards')
os.makedirs(PUB, exist_ok=True)
WADS = [
    'Maps/Shipping/Common.wad.client',
    'DATA/FINAL/Global.wad.client',
    'Maps/Shipping/Map11.wad.client',
    'Maps/Shipping/Map12.wad.client',
]
ITEMS_JSON = os.path.join(L.RAW, 'cdragon/items.cdtb.bin.json')
SHARED_JSON = os.path.join(L.RAW, 'cdragon/shared.cdtb.bin.json')
JAMMER_SKIN = 'data/characters/jammerdevice/skins/skin0.bin'

# 官方绑定的系统路径
NAMED = [
    'Items/3363/Particles/3363_ring',
    'Items/3363/Particles/3363_Tar',
    'Items/3363/Particles/3363_TrinketOrbLv2Audio',
    'Items/3364/Particles/3364_Buff',
    'Items/3364/Particles/3364_Global_Trinket_Spotter_Death',
    'Items/3364/Particles/3364_Alert',
    'Shared/Particles/Trinket_SweepingLens_Ward_Avatar',
    'Shared/Particles/Trinket_SweepingLens_NonChamp_Avatar',
    'Shared/Particles/Trinket_SweepingLens_Champ_Avatar',
]

def load_bin_systems(path):
    d = L.get(path, WADS)
    if not d:
        raw = os.path.join(L.RAW, path.lower())
        if os.path.exists(raw):
            d = open(raw, 'rb').read()
        else:
            print('MISSING bin', path); return {}
    j = BinFile(io.BytesIO(d)).to_serializable()
    return {k: v for k, v in j.items() if isinstance(v, dict) and v.get('__type') == 'VfxSystemDefinitionData'}

def main():
    P.TEXS.clear(); P.MESHES.clear(); P.SKINNED.clear()
    systems = {}
    items = json.load(open(ITEMS_JSON, encoding='utf-8'))
    shared = json.load(open(SHARED_JSON, encoding='utf-8'))
    for src in (items, shared):
        for k, v in src.items():
            if isinstance(v, dict) and v.get('__type') == 'VfxSystemDefinitionData':
                systems[k] = v

    jammer = load_bin_systems(JAMMER_SKIN)
    systems.update(jammer)
    # 绑定键
    keys = {}
    skin_path = os.path.join(L.RAW, JAMMER_SKIN.lower())
    if not os.path.exists(skin_path):
        d = L.get(JAMMER_SKIN, WADS)
        if d:
            os.makedirs(os.path.dirname(skin_path), exist_ok=True)
            open(skin_path, 'wb').write(d)
    if os.path.exists(skin_path):
        sj = BinFile(io.BytesIO(open(skin_path, 'rb').read())).to_serializable()
        for v in sj.values():
            if isinstance(v, dict) and v.get('__type') == 'ResourceResolver':
                for rk, rv in (v.get('resourceMap') or {}).items():
                    keys[rk] = rv

    want = list(NAMED)
    # 官方绑定的死亡系统（可能是完整路径或短名）
    death = keys.get('SightWard_Death')
    if death:
        want.append(death)
        print('Jammer SightWard_Death ->', death)
    else:
        # 按系统名兜底（仍必须是 skin0.bin 里存在的 VfxSystem）
        for k in jammer:
            if k.endswith('Sightward_Base_death') or k.endswith('SightWard_Base_death'):
                want.append(k); print('Jammer death by name', k)

    out = {'systems': {}, 'champions': {'_wards': {'keys': keys}}}
    missing = []
    by = {k.split('/')[-1]: (k, v) for k, v in systems.items()}
    seen = set()
    for path in want:
        if path in seen: continue
        v = systems.get(path)
        if not v:
            name = path.split('/')[-1]
            hit = by.get(name)
            if hit: path, v = hit
        if not v:
            missing.append(path); print('MISSING system', path); continue
        seen.add(path)
        sysd = P.system(path, v)
        out['systems'][path] = sysd
        print('OK', path, 'emitters', len(sysd.get('emitters') or []))

    assets = {'tex': {}, 'scb': {}, 'skinned': []}
    for pth in sorted(P.TEXS):
        d = L.get(pth, WADS); assets['tex'][pth] = bool(d)
        if not d: print('MISSING tex', pth)
    for pth in sorted(P.MESHES):
        d = L.get(pth, WADS); assets['scb'][pth] = bool(d)
        if not d: print('MISSING scb', pth)
    for skn, skl, anm in sorted(P.SKINNED):
        ok = True
        for x in (skn, skl, anm):
            if x and not L.get(x, WADS):
                ok = False; print('MISSING skinned', x)
        assets['skinned'].append({'skn': skn, 'skl': skl, 'anm': anm, 'ok': ok})
    out['assets'] = assets
    json.dump(out, open(os.path.join(PUB, 'defs.json'), 'w'), indent=1)
    rep = {
        'systems': {p.split('/')[-1]: len(s['emitters']) for p, s in out['systems'].items()},
        'emitters': sum(len(s['emitters']) for s in out['systems'].values()),
        'keys': keys,
        'tex': [sum(assets['tex'].values()), len(assets['tex'])],
        'scb': [sum(assets['scb'].values()), len(assets['scb'])],
        'skinned': [sum(x['ok'] for x in assets['skinned']), len(assets['skinned'])],
        'missingTex': [p for p, ok in assets['tex'].items() if not ok],
        'missingScb': [p for p, ok in assets['scb'].items() if not ok],
        'missingSkinned': [x for x in assets['skinned'] if not x['ok']],
        'missingSystems': missing,
    }
    json.dump(rep, open(os.path.join(PUB, 'report.json'), 'w'), indent=1)
    print(json.dumps(rep, indent=1, ensure_ascii=False))

if __name__ == '__main__':
    main()
