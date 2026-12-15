import sys, os, io, json, re
os.environ.setdefault('CDTB_HASHES_DIR', '/workspace/aram3d/research/riot_cdn')
sys.path.insert(0, os.path.dirname(__file__))
from wadfetch import PatcherManifest, RemoteFile, wad_toc, wad_read
import xxhash
from cdtb.binfile import BinFile
m = PatcherManifest('/workspace/aram3d/research/riot_cdn/game.manifest')
for c, skins in [(a.split(':')[0], a.split(':')[1].split(',')) for a in sys.argv[1:]]:
    pf = [f for f in m.files.values() if f.name.endswith('Champions/%s.wad.client' % c)][0]
    rf = RemoteFile(pf); _, ents = wad_toc(rf); byh = {e['hash']: e for e in ents}
    for s in skins:
        p = 'data/characters/%s/skins/skin%s.bin' % (c.lower(), s)
        e = byh.get(xxhash.xxh64_intdigest(p))
        if not e: print(c, s, 'NO SKIN BIN'); continue
        js = json.dumps(BinFile(io.BytesIO(wad_read(rf, e))).to_serializable(), default=str)
        skn = re.findall(r'"([^"]+\.skn)"', js); skl = re.findall(r'"([^"]+\.skl)"', js); tex = re.findall(r'"texture": "([^"]+)"', js)
        anim = re.findall(r'"(Characters/[^"]+/Animations/[^"]+)"', js)
        name = re.findall(r'"skinClassification"|"mSkinName"', js)
        sz = sum(byh[xxhash.xxh64_intdigest(x.lower())]['size'] for x in set(skn + skl + tex) if xxhash.xxh64_intdigest(x.lower()) in byh)
        print(c, 'skin' + s, 'skn', skn[:1], 'skl', skl[:1], 'tex', tex[:1], 'animGraph', anim[:1], 'mesh+skl+tex MB %.2f' % (sz / 1e6))
