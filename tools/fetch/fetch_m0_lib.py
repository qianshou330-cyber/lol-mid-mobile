"""CDN 拉取公共函数（M0/M1 共用）。原 M0 资产拉取：从 Riot 公开补丁 CDN 按需取 skin bin / 动画 bin / skn / skl / tex / anm。
输出 assets_riot/raw/<原路径> 和 assets_riot/raw/_meta/<unit>.json（不进 git）。
用法: python fetch_m0.py  （需 research/.venv：cdtb、zstandard、xxhash）"""
import sys, os, io, json, re
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
os.environ.setdefault('CDTB_HASHES_DIR', os.path.join(ROOT, 'research/riot_cdn'))
sys.path.insert(0, os.path.dirname(__file__))
from wadfetch import PatcherManifest, RemoteFile, wad_toc, wad_read, STATS
import xxhash
from cdtb.binfile import BinFile

RAW = os.path.join(ROOT, 'assets_riot/raw'); META = os.path.join(RAW, '_meta')
os.makedirs(META, exist_ok=True)
man = PatcherManifest(os.path.join(ROOT, 'research/riot_cdn/game.manifest'))
_wads = {}
def wad(suffix):
    if 'map11' in suffix.lower() and not ALLOW_MAP11:
        raise RuntimeError('Map11（召唤师峡谷）拉取已禁用；确需拉取请显式设 ARAM3D_ALLOW_MAP11=1')
    if suffix not in _wads:
        pf = [f for f in man.files.values() if f.name.endswith(suffix)]
        assert len(pf) == 1, (suffix, [f.name for f in pf])
        rf = RemoteFile(pf[0]); _, ents = wad_toc(rf)
        _wads[suffix] = (rf, {e['hash']: e for e in ents})
    return _wads[suffix]

# 召唤师峡谷（Map11）默认禁止拉取：用户定的顺序是大乱斗 M1+M2 做完后才做峡谷。
# 需要时显式设 ARAM3D_ALLOW_MAP11=1 才会把 Map11 当备用来源，且 wad() 会拒绝任何 Map11 请求。
ALLOW_MAP11 = os.environ.get('ARAM3D_ALLOW_MAP11') == '1'
FALLBACK = ['Maps/Shipping/Map12.wad.client'] + (['Maps/Shipping/Map11.wad.client'] if ALLOW_MAP11 else []) + ['Maps/Shipping/Common.wad.client']
def get(path, wads):
    path = path.lower()
    if path.startswith('{') and path.endswith('}'):  # 名字没反查出来的条目：直接按 xxh64 哈希取，存到 _hashed/
        h = int(path[1:-1], 16); path = '_hashed/' + path[1:-1] + '.tex'
    else: h = None
    dst = os.path.join(RAW, path)
    if os.path.exists(dst): return open(dst, 'rb').read()
    if h is None: h = xxhash.xxh64_intdigest(path)
    for w in wads + [x for x in FALLBACK if x not in wads]:
        rf, byh = wad(w)
        if h in byh:
            d = wad_read(rf, byh[h]); os.makedirs(os.path.dirname(dst), exist_ok=True)
            open(dst, 'wb').write(d); print('  OK %8d %s  [%s]' % (len(d), path, w.split('/')[-1])); return d
    print('  MISSING', path); return None

def binjson(path, wads):
    d = get(path, wads)
    return None if d is None else BinFile(io.BytesIO(d)).to_serializable()

def find_key(o, key):
    if isinstance(o, dict):
        for k, v in o.items():
            if k == key: return v
            r = find_key(v, key)
            if r is not None: return r
    elif isinstance(o, list):
        for v in o:
            r = find_key(v, key)
            if r is not None: return r
    return None

