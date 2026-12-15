"""特效参考数值提取（polish）：只读原版 VfxSystemDefinitionData 里每个发射器的少量参数当调参参考，不在游戏里解析/播放 Riot VFX。
对每个英雄：skin0.bin 的 linked bin（英雄 wad 里的 *_Multi_*.bin）→ 默认皮肤(Skin0/Base)的特效系统 → 每个发射器取
texture / texDiv(图集列行) / blendMode / birthColor / Color 峰值 / birthScale0 / scale0 / particleLifetime / rate / isGroundLayer / primitive 等。
输出 assets_riot/raw/_meta/_vfxbin_<champ>.json（Riot 数据，不进 git）。
用法: research/.venv/bin/python tools/fetch/fetch_vfxbins.py [英雄ID...]"""
import sys, os, io, json, xxhash
sys.path.insert(0, os.path.dirname(__file__))
import fetch_m0_lib as L
from wadfetch import wad_read
from cdtb.binfile import BinFile

CFG = json.load(open(os.path.join(L.ROOT, 'config/champions.json'), encoding='utf-8'))['champions']
want = [c['id'] for c in CFG if not sys.argv[1:] or c['id'] in sys.argv[1:]]
def const(v):
    if isinstance(v, dict):
        if 'constantValue' in v: return v['constantValue']
        dyn = v.get('dynamics')
        if isinstance(dyn, dict) and dyn.get('values'): return dyn['values'][0]
        return None
    return v
def peak(v):  # 动态颜色/缩放取最大值（亮度峰）
    if isinstance(v, dict) and isinstance(v.get('dynamics'), dict) and v['dynamics'].get('values'):
        vals = v['dynamics']['values']
        if isinstance(vals[0], list): return [max(x[i] for x in vals) for i in range(len(vals[0]))]
        return max(vals)
    return const(v)
KEEP = ['texDiv', 'blendMode', 'isGroundLayer', 'isSingleParticle', 'lifetime', 'particleLinger', 'pass', 'numFrames', 'frameRate', 'startFrame', 'isRandomStartFrame', 'isUniformScale', 'texAddressModeBase', 'colorLookUpTypeY', 'disableBackfaceCull', 'alphaRef', 'miscRenderFlags', 'meshRenderFlags']
for c in want:
    lc = c.lower(); W = 'Champions/%s.wad.client' % c
    b = BinFile(io.BytesIO(open(os.path.join(L.RAW, 'data/characters/%s/skins/skin0.bin' % lc), 'rb').read()))
    rf, byh = L.wad(W); systems = {}
    for p in b.linked_files:
        h = xxhash.xxh64_intdigest(p.lower())
        if h not in byh: continue
        j = BinFile(io.BytesIO(wad_read(rf, byh[h]))).to_serializable()
        for k, v in j.items():
            if not (isinstance(v, dict) and v.get('__type') == 'VfxSystemDefinitionData'): continue
            name = str(v.get('particlePath') or v.get('particleName') or k)
            ems = []
            for e in (v.get('complexEmitterDefinitionData') or []) + (v.get('simpleEmitterDefinitionData') or []):
                tex = str(e.get('texture') or '')
                r = {'emitter': e.get('emitterName'), 'tex': tex.lower(), 'primitive': (e.get('primitive') or {}).get('__type'),
                     'birthColor': const(e.get('birthColor')), 'colorPeak': peak(e.get('Color') or e.get('color')),
                     'birthScale0': const(e.get('birthScale0')), 'scale0Peak': peak(e.get('scale0')), 'particleLifetime': const(e.get('particleLifetime')),
                     'rate': const(e.get('rate')), 'birthVelocity': const(e.get('birthVelocity'))}
                for kk in KEEP:
                    if kk in e: r[kk] = e[kk]
                if e.get('particleColorTexture'): r['colorTex'] = str(e['particleColorTexture']).lower()
                ems.append(r)
            systems[k if k.startswith('{') is False else name] = {'name': name, 'emitters': ems}
    out = os.path.join(L.META, '_vfxbin_%s.json' % lc)
    json.dump({'champion': c, 'systems': systems}, open(out, 'w'), indent=0)
    print(c, len(systems), 'systems', sum(len(s['emitters']) for s in systems.values()), 'emitters')
