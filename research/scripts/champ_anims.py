import sys, json, os, re
sys.path.insert(0, os.path.dirname(__file__))
os.environ.setdefault('CDTB_HASHES_DIR', '/workspace/aram3d/research/riot_cdn')
from wadfetch import PatcherManifest, RemoteFile, wad_toc, wad_read, STATS
import xxhash
from cdtb.binfile import BinFile
import io
m = PatcherManifest('/workspace/aram3d/research/riot_cdn/game.manifest')
res = {}
for c in sys.argv[1:]:
    pf = [f for f in m.files.values() if f.name.endswith('Champions/%s.wad.client' % c)][0]
    rf = RemoteFile(pf); _, ents = wad_toc(rf); byh = {e['hash']: e for e in ents}
    p = 'data/characters/%s/animations/skin0.bin' % c.lower()
    e = byh.get(xxhash.xxh64_intdigest(p))
    if not e: res[c] = 'NO_ANIM_BIN'; continue
    b = BinFile(io.BytesIO(wad_read(rf, e)))
    s = b.to_serializable()
    clips = {}
    def walk(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if k in ('mClipDataMap', 'mClipDataMap'.lower()) and isinstance(v, dict):
                    for ck, cv in v.items():
                        js = json.dumps(cv, default=str)
                        fs = re.findall(r'"([^"]+\.anm)"', js)
                        clips[str(ck)] = fs
                walk(v)
        elif isinstance(o, list):
            for v in o: walk(v)
    walk(s)
    # 确认每个 anm 在 wad 里真实存在
    missing = sorted({f for fs in clips.values() for f in fs if xxhash.xxh64_intdigest(f.lower()) not in byh})
    res[c] = {'clips': clips, 'missing_anm': missing}
json.dump(res, open('/workspace/aram3d/research/champ_anim_clips.json', 'w'), indent=1)
def find(cl, pat):
    return sorted(k for k in cl if re.fullmatch(pat, k, re.I))
for c, r in res.items():
    if isinstance(r, str): print(c, r); continue
    cl = r['clips']
    print(c, 'clips', len(cl), '| idle', find(cl, r'idle\w*')[:3], '| run', find(cl, r'run\w*')[:3], '| attack', find(cl, r'attack\w*')[:3],
          '| Q', find(cl, r'spell1\w*')[:3], '| W', find(cl, r'spell2\w*')[:3], '| E', find(cl, r'spell3\w*')[:3], '| R', find(cl, r'spell4\w*')[:3], '| missing', len(r['missing_anm']))
print('# %d chunks %.1fMB' % (STATS['chunks'], STATS['bytes'] / 1e6))
