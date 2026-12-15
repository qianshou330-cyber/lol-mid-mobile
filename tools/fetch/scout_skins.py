"""红方皮肤挑选：列出英雄 wad 里全部 skin bin，比较 animationGraphData / skeleton 是否与默认皮肤一致。
只下载 skin bin（几 KB），写 assets_riot/raw/_meta/_skins_<champ>.json（不进 git）。
用法: research/.venv/bin/python tools/fetch/scout_skins.py Garen Yasuo ...  （缺省：config/champions.json 全部）"""
import sys, os, json
sys.path.insert(0, os.path.dirname(__file__))
import fetch_m0_lib as L
import xxhash

CFG = json.load(open(os.path.join(os.path.dirname(__file__), '../../config/champions.json'), encoding='utf-8'))
names = sys.argv[1:] or [c['id'] for c in CFG['champions']]
for c in names:
    W = ['Champions/%s.wad.client' % c]
    rf, byh = L.wad(W[0]); lc = c.lower()
    skins = [n for n in range(0, 100) if xxhash.xxh64_intdigest('data/characters/%s/skins/skin%d.bin' % (lc, n)) in byh]
    rows = []
    base = None
    for n in skins:
        sb = L.binjson('data/characters/%s/skins/skin%d.bin' % (lc, n), W)
        mp = L.find_key(sb, 'skinMeshProperties') or {}
        r = {'skin': n, 'name': L.find_key(sb, 'championSkinName'), 'graph': L.find_key(sb, 'animationGraphData'),
             'skn': (mp.get('simpleSkin') or '').lower(), 'skl': (mp.get('skeleton') or '').lower(), 'texture': (mp.get('texture') or '').lower(),
             'hide': mp.get('initialSubmeshToHide', '')}
        if n == 0: base = r
        r['sameGraph'] = bool(base and r['graph'] and str(r['graph']).lower() == str(base['graph']).lower())
        r['sameSkl'] = bool(base and r['skl'] == base['skl'])
        r['ownMesh'] = bool(base and r['skn'] != base['skn'])
        rows.append(r)
    json.dump(rows, open(os.path.join(L.META, '_skins_%s.json' % lc), 'w'), indent=1, default=str)
    ok = [r for r in rows if r['skin'] and r['sameGraph']]
    print('%-10s skins=%d  sameGraph=%s' % (c, len(rows), [(r['skin'], r['name'], 'mesh' if r['ownMesh'] else 'chroma/tex', 'skl=' if r['sameSkl'] else 'skl!') for r in ok][:12]))
