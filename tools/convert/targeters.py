"""gap #7 技能指示器数据：每个现有英雄 QWER 的原版 mTargeterDefinitions（CDragon 原始 bin，只读）+ 规则里的 castRange / castRadius / lineWidth + mSpell.castRangeDisplayOverride（显示用射程）
→ .gap_assets/public/riot/vfx/controls/targeters.json（不进 git，跟 controls 包放一起）。
数值一律原样搬，不换算不补；locator 的 basePosition / orientationType 枚举含义没有反查到，前端按推断解释（README 标「未核实」）。
贴图：targeter 里的 *OverrideName 按原路径先从 Global.wad 拉，拉不到再从 Champions/<英雄>.wad.client 拉，放 .gap_assets/controls_feedback/raw。
用法: /tmp/gapvenv/bin/python tools/convert/targeters.py（先跑 vfx_controls.py，之后跑 npx tsx tools/convert/vfx_controls_assets.ts）"""
import os, sys, json, subprocess
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
RAW = os.path.join(ROOT, '.gap_assets/controls_feedback/raw')
PUB = os.path.join(ROOT, '.gap_assets/public/riot/vfx/controls')
WADFETCH = os.environ.get('WADFETCH', '/tmp/aram3d_gap/wadfetch2.py'); MANIFEST = '/workspace/aram3d/research/riot_cdn/game.manifest'
PY = os.environ.get('WADPY', sys.executable)
os.makedirs(RAW, exist_ok=True); os.makedirs(PUB, exist_ok=True)

def per_level(v):
    if isinstance(v, dict) and 'mPerLevelValues' in v: return v['mPerLevelValues']
    return v

def clean(x):
    if isinstance(x, dict):
        if 'mPerLevelValues' in x: return x['mPerLevelValues']
        o = {}
        for k, v in x.items():
            if k == '__type': o['type'] = v.replace('TargeterDefinition', '').replace('DrawablePositionLocator', 'Locator')
            else: o[k] = clean(v)
        return o
    if isinstance(x, list): return [clean(v) for v in x]
    return x

champs = [c['id'] for c in json.load(open(os.path.join(ROOT, 'config/champions.json')))['champions']]
out = {'_src': 'assets_riot/raw/cdragon/<champ>.bin.json .../mSpell/mClientData/mTargeterDefinitions；castRange/castRadius/lineWidth 取自 rules/champions/<id>.json（同一 SpellDataResource）', 'champions': {}}
texs = {}
for c in champs:
    rules = json.load(open(os.path.join(ROOT, f'assets_riot/public/riot/rules/champions/{c}.json')))
    b = json.load(open(os.path.join(ROOT, f'assets_riot/raw/cdragon/{c.lower()}.bin.json')))
    row = {}
    for s in 'QWER':
        r = rules['spells'][s]; o = (b.get(r['path']) or {}).get('mSpell') or {}
        td = ((o.get('mClientData') or {}).get('mTargeterDefinitions')) or []
        defs = [clean(x) for x in td]
        for d in defs:
            for k, v in d.items():
                if k.endswith('OverrideName') and isinstance(v, str): texs.setdefault(v.lower(), c)
        row[s] = {'path': r['path'], 'targeting': r.get('targeting'), 'castRange': r.get('castRange'), 'castRadius': r.get('castRadius'),
                  'castConeAngle': r.get('castConeAngle'), 'lineWidth': r.get('lineWidth'),
                  'castRangeDisplayOverride': o.get('castRangeDisplayOverride'), 'castConeDistance': o.get('castConeDistance'), 'targeters': defs}
    out['champions'][c] = row

miss = [t for t in texs if not os.path.exists(os.path.join(RAW, t))]
if miss:
    r = subprocess.run([PY, WADFETCH, MANIFEST, 'Global.wad.client', 'get', *miss, '--out', RAW], capture_output=True, text=True); print(r.stdout[-1500:], r.stderr[-800:])
for t, c in texs.items():
    if os.path.exists(os.path.join(RAW, t)): continue
    r = subprocess.run([PY, WADFETCH, MANIFEST, f'Champions/{c}.wad.client', 'get', t, '--out', RAW], capture_output=True, text=True); print(c, t, r.stdout[-300:], r.stderr[-300:])
out['textures'] = {t: os.path.exists(os.path.join(RAW, t)) for t in sorted(texs)}
json.dump(out, open(os.path.join(PUB, 'targeters.json'), 'w'), indent=1, ensure_ascii=False)
print(json.dumps(out['textures'], indent=1))
