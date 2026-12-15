"""技能特效素材拉取（只拉贴图和小模型，不解析 Riot VFX 系统定义）。
对 config/champions.json 里的英雄：在英雄 wad 里列出 assets/characters/<c>/skins/<默认/红方皮肤目录>/particles/ 下的
.tex/.dds/.png/.scb/.sco，按文件名归类到 普攻(BA)/Q/W/E/R，只下载这五类；未归类的只记数不下载。
输出 assets_riot/raw/<原路径> 和 assets_riot/raw/_meta/_vfx_<champ>.json（不进 git）。
用法: research/.venv/bin/python tools/fetch/fetch_vfx.py [英雄ID...]（缺省：config 里全部）"""
import sys, os, json, re
sys.path.insert(0, os.path.dirname(__file__))
import fetch_m0_lib as L

CFG = json.load(open(os.path.join(os.path.dirname(__file__), '../../config/champions.json'), encoding='utf-8'))
want = [c for c in CFG['champions'] if not sys.argv[1:] or c['id'] in sys.argv[1:]]
EXT = ('.tex', '.dds', '.png', '.scb', '.sco')
# 文件名归类：去掉英雄名、皮肤名(base/skinNN)后，按下划线分词找 q/w/e/r/spell1-4/ba/aa/attack/crit
CAT = [('BA', r'(ba|aa|basicattack|autoattack|attack\d*|crit\w*|ba\d+|aa\d+|atk\w*|basicatk\w*)'), ('Q', r'(q|q\d|spell1)'), ('W', r'(w|w\d|spell2)'), ('E', r'(e|e\d|spell3)'), ('R', r'(r|r\d|spell4|ult|ultimate)')]
# 少数英雄的特效文件名不带技能字母，用技能本名补充（按 DDragon 技能顺序人工核对过）
ALIAS = {'zed': {'shuriken': 'Q', 'crossswipe': 'E', 'ultswirls': 'R'}, 'katarina': {'dagger': 'Q', 'deathlotus': 'R'},
         'yasuo': {'tornado': 'Q', 'windwall': 'W'}, 'thresh': {'lantern': 'W', 'hook': 'Q'}, 'caitlyn': {'trap': 'W', 'net': 'E'},
         'teemo': {'mushroom': 'R', 'shroom': 'R', 'dart': 'Q'}, 'amumu': {'bandage': 'Q', 'despair': 'W', 'tantrum': 'E', 'curse': 'R'}}
def classify(stem, champ):
    s = stem.lower().replace(champ.lower(), ' ')
    toks = [t for t in re.split(r'[_\-\s\.]+', s) if t]
    for t in toks:
        for k, cat in ALIAS.get(champ.lower(), {}).items():
            if t.startswith(k): return cat
    for cat, rx in CAT:
        if any(re.fullmatch(rx, t) for t in toks): return cat
    return None

lows = {c['id'].lower() for c in want}
pref = re.compile(r'^assets/characters/(%s)/skins/([^/]+)/particles/.+' % '|'.join(map(re.escape, lows)))
names = {}  # hash -> name（只保留目标英雄的 particles）
import xxhash
with open(os.path.join(L.ROOT, 'research/riot_cdn/hashes.game.txt')) as f:
    for line in f:
        k, _, v = line.rstrip('\n').partition(' ')
        if '/particles/' in v and pref.match(v) and v.endswith(EXT): names[int(k, 16)] = v

for ch in want:
    c = ch['id']; lc = c.lower(); W = ['Champions/%s.wad.client' % c]
    rf, byh = L.wad(W[0])
    present = sorted(v for h, v in names.items() if h in byh and v.startswith('assets/characters/%s/' % lc))
    # 两套皮肤各自的贴图目录：从 _meta 的 texture 路径取（炫彩/换色皮肤常沿用 base 目录）
    dirs = {}
    for s in sorted({0, ch['red']}):
        m = json.load(open(os.path.join(L.META, '%s_skin%d.json' % (lc, s))))
        mm = re.match(r'assets/characters/[^/]+/skins/([^/]+)/', m.get('texture') or m.get('skn') or '')
        dirs[s] = mm.group(1) if mm else ('base' if s == 0 else 'skin%02d' % s)
    out = {'champion': c, 'skins': {}, 'unclassified': {}}
    for s, d in dirs.items():
        files = [p for p in present if p.split('/')[4] == d and '.assetization_' not in p]
        stems = {}
        for p in files:  # 同名 .tex/.dds 只取一个（优先 .tex），.sco/.scb 优先 .scb
            stem, ext = os.path.splitext(p)
            rank = {'.tex': 0, '.png': 1, '.dds': 2, '.scb': 0, '.sco': 1}[ext]
            kind = 'model' if ext in ('.scb', '.sco') else 'tex'
            k = (stem, kind)
            if k not in stems or rank < stems[k][0]: stems[k] = (rank, p)
        cats = {k: [] for k in ['BA', 'Q', 'W', 'E', 'R']}; unc = []
        for (stem, kind), (_, p) in sorted(stems.items()):
            cat = classify(os.path.basename(stem), c)
            (cats[cat] if cat else unc).append(p)
        got = {}
        for cat, ps in cats.items():
            got[cat] = []
            for p in ps:
                data = L.get(p, W)
                got[cat].append({'path': p, 'bytes': len(data) if data else 0, 'ok': data is not None})
        out['skins'][str(s)] = {'dir': d, 'files': got}
        out['unclassified'][str(s)] = len(unc)
        print('#', c, 'skin%d' % s, d, {k: len(v) for k, v in got.items()}, 'unclassified', len(unc))
    json.dump(out, open(os.path.join(L.META, '_vfx_%s.json' % lc), 'w'), indent=1)
print('# downloaded %d chunks, %.1f MB' % (L.STATS['chunks'], L.STATS['bytes'] / 1e6))
