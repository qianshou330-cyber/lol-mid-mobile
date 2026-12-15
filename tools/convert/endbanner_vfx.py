"""gap #9 胜负横幅：读原版对局结束横幅的 VFX 定义，写 config/end_banner_vfx.json（全部 wad 读数，不加工）。
原版结构：UI.wad clientstates/gameplay/ux/endofgame/uibase —— EndOfGameMainScene（Layer 1000，淡入 / 淡出 0.5 s）
  EOG_VictoryGroup / EOG_DefeatGroup 各一个 UiElementParticleSystemData（1600×1200 源分辨率，Anchor (0.5,0.5)，IgnoreGlobalScale），
  VfxSystem = ClientStates/Gameplay/UX/EndOfGame/EndOfGame_VFX/EoG_{Victory,Defeat}_VFX（UI.wad gameplay.endofgame.bin）。
输入（不进 git）：.gap_assets/endbanner/gameplay.endofgame.bin.dump.txt、.gap_assets/endbanner/clientstates/gameplay/ux/endofgame/uibase.dump.txt（wadfetch2.py 拉、dumpbin.py 转文本）
用法: /tmp/gapvenv/bin/python tools/convert/endbanner_vfx.py"""
import re, os, json
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
GA = os.path.join(ROOT, '.gap_assets/endbanner')
if not os.path.exists(os.path.join(GA, 'gameplay.endofgame.bin.dump.txt')):
    alt = '/workspace/aram3d_gap/.gap_assets/endbanner'
    if os.path.exists(os.path.join(alt, 'gameplay.endofgame.bin.dump.txt')): GA = alt
T = open(os.path.join(GA, 'gameplay.endofgame.bin.dump.txt')).read()
U = open(os.path.join(GA, 'clientstates/gameplay/ux/endofgame/uibase.dump.txt')).read()
F = r'(-?[\d.]+(?:e-?\d+)?)'
def entry(txt, name):
    i = txt.index(f"<BinEntry '{name}'"); j = txt.find('\n<BinEntry', i + 1); return txt[i:j if j > 0 else None]
def nums(s): return [float(x) for x in re.findall(F, s)]
def block(e, key):
    """取 <key EMBEDDED ...[ ... ]> 整块（按缩进配对）"""
    e = '\n' + e; m = re.search(r'\n(\s*)<' + key + r' (EMBEDDED|STRUCT)[^\n]*\[\n', e)
    if not m: return None
    ind = m.group(1); end = e.find('\n' + ind + ']>', m.end()); return e[m.end():end]
def value(e, key):
    b = block(e, key)
    if b is None: return None
    out = {}
    c = re.search(r'^\s{0,10}<constantValue \w+ \(?([^)>]*)\)?>', b, re.M)
    if c: out['c'] = nums(c.group(1))
    tm = re.search(r'<times LIST\(FLOAT\) \[\n(.*?)\]>', b, re.S); vs = re.search(r'<values LIST\((\w+)\) \[\n(.*?)\n\s*\]>', b, re.S)
    if tm and vs:
        out['times'] = nums(tm.group(1))
        out['values'] = [nums(l) for l in vs.group(2).strip().split('\n')] if vs.group(1) != 'FLOAT' else [[x] for x in nums(vs.group(2))]
    return out
def emitter(e):
    g = lambda k, f=float: (f(re.search(k, e).group(1)) if re.search(k, e) else None)
    d = {'name': g(r"emitterName STRING '([^']+)'", str), 't0': g(r'timeBeforeFirstEmission FLOAT ' + F) or 0.0,
         'life': (value(e, 'particleLifetime') or {}).get('c', [None])[0], 'emitterLife': g(r'<lifetime OPTION\(FLOAT\) ' + F),
         'linger': g(r'particleLinger OPTION\(FLOAT\) ' + F), 'blendMode': g(r'blendMode U8 (\d+)', int) or 0, 'pass': g(r'pass S16 (-?\d+)', int) or 0,
         'offset': nums(re.search(r'emitOffset VEC3_FLOAT \(([^)]*)\)', e).group(1)) if 'emitOffset' in e else [0, 0, 0],
         'birthScale': value(e, 'birthScale0'), 'scale': value(e, 'scale0'), 'birthColor': value(e, 'birthColor'), 'color': value(e, 'Color'),
         'texture': g(r"<texture STRING '([^']+)'", str),
         'texDiv': nums(re.search(r'texDiv VEC2_FLOAT \(([^)]*)\)', e).group(1)) if 'texDiv' in e else None,
         'frameRate': g(r'<frameRate FLOAT ' + F), 'numFrames': g(r'<numFrames U16 (\d+)', int),
         'birthFrameRate': value(e, 'birthFrameRate'), 'isSingleParticle': 'isSingleParticle' in e,
         'miscRenderFlags': g(r'miscRenderFlags U8 (\d+)', int),
         'uniformScale': 'isUniformScale' in e}
    if 'paletteDefinition' in e:
        pb = block(e, 'paletteDefinition') or e
        mix = value(pb, 'palleteSrcMixColor')  # wad 原拼写 pallete
        sel = value(pb, 'paletteSelector')
        d['palette'] = {'texture': (re.search(r"paletteTexture STRING '([^']+)'", pb or e) or re.search(r"paletteTexture STRING '([^']+)'", e)).group(1),
                        'mix': (mix or {}).get('c'), 'selector': (sel or {}).get('c'),
                        'count': int(re.search(r'paletteCount S32 (\d+)', pb or e).group(1)) if re.search(r'paletteCount S32 (\d+)', pb or e) else 1}
    pos = value(e, 'EmitterPosition'); d['emitterPosition'] = pos
    if 'alphaErosionDefinition' in e:
        b = block(e, 'alphaErosionDefinition')
        d['erosion'] = {'drive': value(b, 'erosionDriveCurve'), 'featherIn': g(r'erosionFeatherIn FLOAT ' + F), 'featherOut': g(r'erosionFeatherOut FLOAT ' + F),
                        'sliceWidth': g(r'erosionSliceWidth FLOAT ' + F), 'map': re.search(r"erosionMapName STRING '([^']+)'", b).group(1),
                        'mixer': (value(b, 'erosionMapChannelMixer') or {}).get('c')}
    return d
out = {'_来源': 'UI.wad gameplay.endofgame.bin（EoG_Victory_VFX / EoG_Defeat_VFX 的 complexEmitterDefinitionData）+ clientstates/gameplay/ux/endofgame/uibase（EndOfGameMainScene）。tools/convert/endbanner_vfx.py 生成，勿手改',
       'scene': {k: nums(v)[0] for k, v in re.findall(r'<(Layer) U32 (\d+)>', entry(U, 'ClientStates/Gameplay/UX/EndOfGame/UIBase/EndOfGameMainScene'))}}
sc = entry(U, 'ClientStates/Gameplay/UX/EndOfGame/UIBase/EndOfGameMainScene')
out['scene']['transitionIn'], out['scene']['transitionOut'] = [float(x) for x in re.findall(r'TransitionTime FLOAT ' + F, sc)]
for k in ('Victory', 'Defeat'):
    el = entry(U, f'ClientStates/Gameplay/UX/EndOfGame/UIBase/EndOfGameMainScene/EOG_{k}Group/EoG_{k}_VFX_VC')
    sysE = entry(T, f'ClientStates/Gameplay/UX/EndOfGame/EndOfGame_VFX/EoG_{k}_VFX')
    out[k.lower()] = {'element': {'size': nums(re.search(r'<Size VEC2_FLOAT \(([^)]*)\)', el).group(1)), 'anchor': nums(re.search(r'<Anchor VEC2_FLOAT \(([^)]*)\)', el).group(1)),
                                  'srcRes': [int(x) for x in re.findall(r'SourceResolution\w+ U16 (\d+)', el)]},
                      'system': f'ClientStates/Gameplay/UX/EndOfGame/EndOfGame_VFX/EoG_{k}_VFX',
                      'emitters': [emitter(e) for e in sysE.split('<STRUCT VfxEmitterDefinitionData [')[1:]]}
json.dump(out, open(os.path.join(ROOT, 'config/end_banner_vfx.json'), 'w'), ensure_ascii=False, indent=1)
for k in ('victory', 'defeat'): print(k, [(e['name'], e['blendMode'], e['texture'].split('/')[-1]) for e in out[k]['emitters']])
print(out['scene'])
