"""M5.5 第 2 批：默认回城特效（原版 VfxSystemDefinitionData，Shared 表）。
来源：shared.cdtb.bin.json
  Shared/Particles/TeleportHome   引导（持续音字段 soundPersistentDefault = Play_sfx_Recall_Shared_buffactivate）
  Shared/Particles/teleportarrive 到达（soundPersistentDefault = Play_sfx_Recall_return）
产物：assets_riot/public/riot/vfx/recall/defs.json（再跑 VFX_PACK=recall npx tsx tools/convert/vfx_assets.ts）。
贴图从 Common / Global / Map11 / Map12 的 WAD 补拉到 assets_riot/raw（不进 git）。只导出这两条系统，不碰挑战者 / 荣誉装饰回城，也不做皮肤专属回城粒子。
缺素材只报告、不替代。
用法: ARAM3D_ALLOW_MAP11=1 research/.venv/bin/python tools/convert/vfx_recall.py
"""
import sys, os, json, io
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../fetch'))
sys.path.insert(0, os.path.dirname(__file__))
os.environ.setdefault('ARAM3D_ALLOW_MAP11', '1')
import fetch_m0_lib as L
import vfx_parse as P
from cdtb.binfile import BinFile

PUB = os.path.join(L.ROOT, 'assets_riot/public/riot/vfx/recall')
os.makedirs(PUB, exist_ok=True)
WADS = [
    'Maps/Shipping/Common.wad.client',
    'DATA/FINAL/Global.wad.client',
    'Maps/Shipping/Map11.wad.client',
    'Maps/Shipping/Map12.wad.client',
]
SHARED_JSON = os.path.join(L.RAW, 'cdragon/shared.cdtb.bin.json')

# 官方绑定的系统路径
NAMED = [
    'Shared/Particles/TeleportHome',
    'Shared/Particles/teleportarrive',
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
    shared = json.load(open(SHARED_JSON, encoding='utf-8'))
    systems = {k: v for k, v in shared.items() if isinstance(v, dict) and v.get('__type') == 'VfxSystemDefinitionData'}
    keys = {}
    want = list(NAMED)

    out = {'systems': {}, 'champions': {'_recall': {'keys': keys}}}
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
