"""M5.3c 最后一批：把 DATA.wad 里的旧格式 .troybin 解析并映射到现有 vfx 运行时（jungle 包）。

用户已批准使用旧格式 troybin。产物合并进 assets_riot/public/riot/vfx/jungle/defs.json
（再跑 VFX_PACK=jungle npx tsx tools/convert/vfx_assets.ts）。贴图/网格拉到 assets_riot/raw，不进 git。

二进制布局按 Riot inibin v2（SDBM 属性哈希），属性名对照社区已公开的 troy 字段表。
无法映射的参数写入 report.unmapped，并在 README 标「推断」。缺素材只报告，不替代。
"""
from __future__ import annotations
import sys, os, io, json, struct, re, math
from collections import defaultdict

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../fetch'))
sys.path.insert(0, os.path.dirname(__file__))
os.environ.setdefault('ARAM3D_ALLOW_MAP11', '1')
import fetch_m0_lib as L
import vfx_parse as P

PUB = os.path.join(L.ROOT, 'assets_riot/public/riot/vfx/jungle')
os.makedirs(PUB, exist_ok=True)
WADS = [
    'DATA/FINAL/DATA.wad.client',
    'DATA/FINAL/Global.wad.client',
    'Maps/Shipping/Common.wad.client',
    'Maps/Shipping/Map11.wad.client',
]

# 本批要解析的 troybin（小兵男爵光环、红/蓝身上、男爵死亡音效）。
# 先锋之眼持有者的 troybin 在哈希表里，但当前 DATA/Global wad 没有文件，见 MISSING_TROYBIN。
TROYBINS = {
    'sru_junglebuff_baron_meleemin_shield': 'data/particles/sru_junglebuff_baron_meleemin_shield.troybin',
    'sru_junglebuff_baron_minionlines': 'data/particles/sru_junglebuff_baron_minionlines.troybin',
    'exalted_buf': 'data/particles/exalted_buf.troybin',
    'exalted_buf_order': 'data/particles/exalted_buf_order.troybin',
    'exalted_buf_siege': 'data/particles/exalted_buf_siege.troybin',
    'exalted_speed': 'data/particles/exalted_speed.troybin',
    'sru_junglebuff_redbuff_health': 'data/particles/sru_junglebuff_redbuff_health.troybin',
    'sru_junglebuff_bluebuff_mana': 'data/particles/sru_junglebuff_bluebuff_mana.troybin',
    'redbuff_heal_01': 'data/particles/redbuff_heal_01.troybin',
    'sru_baron_death_sound': 'data/particles/sru_baron_death_sound.troybin',
    # 攻击/受击，只解析备案，不挂到身上光环
    'sru_junglebuff_baron_meleemin_shield_hit': 'data/particles/sru_junglebuff_baron_meleemin_shield_hit.troybin',
    'sru_junglebuff_baron_siegemin_cas': 'data/particles/sru_junglebuff_baron_siegemin_cas.troybin',
    'sru_junglebuff_baron_siegemin_mis': 'data/particles/sru_junglebuff_baron_siegemin_mis.troybin',
    'sru_junglebuff_baron_siegemin_tar': 'data/particles/sru_junglebuff_baron_siegemin_tar.troybin',
}
MISSING_TROYBIN = [
    'data/particles/sru_red_buff.troybin',
    'data/particles/sru_red_buff_child.troybin',
    'data/particles/sru_blue_buff.troybin',
    'data/particles/sru_blue_buff_child.troybin',
    'data/particles/sru_riftherald_buff_ready.troybin',
    'data/particles/sru_riftherald_constant_buff.troybin',
    'data/particles/sru_riftherald_buff_isolation.troybin',
    'data/particles/sru_riftherald_avatar_eyeglow.troybin',
]
# 挂到单位上的主系统路径前缀（运行时按 systems[path] 查找）
PATH_PREFIX = 'DATA/Particles/'

# ---------- inibin v2 / troybin 读取（SDBM 小写哈希） ----------
def ihash(value, ret=0):
    for c in value:
        ret = (ord(c.lower()) + ((65599 * ret) & 0xffffffff)) & 0xffffffff
    return ret

def ihash_key(section, name):
    return ihash(name, ihash('*', ihash(section)))

RE_TRUE = re.compile(r'^\s*true\s*$', re.I)
RE_FALSE = re.compile(r'^\s*false\s*$', re.I)
RE_INT = re.compile(r'^\s*[-+]?\d+\s*$')
RE_DEC = re.compile(r'^\s*[+-]?(?:\d+\.\d*|\d*\.\d+|\d+)(?:e[+-]?\d+)?\s*$', re.I)
RE_INTV = re.compile(r'^\s*(?:[-+]?\d+\s+)+(?:[-+]?\d+)\s*$')
RE_DECV = re.compile(r'^\s*(?:[+-]?(?:\d+\.\d*|\d*\.\d+|\d+)(?:e[+-]?\d+)?\s+)+([+-]?(?:\d+\.\d*|\d*\.\d+|\d+)(?:e[+-]?\d+)?)\s*$')

def sanitize(data):
    if RE_TRUE.match(data): return 1
    if RE_FALSE.match(data): return 0
    if RE_INTV.match(data): return tuple(int(x) for x in data.split() if x)
    if RE_DECV.match(data): return tuple(float(x) for x in data.split() if x)
    if RE_INT.match(data): return int(data)
    if RE_DEC.match(data): return float(data)
    return data

def _read_numbers(buf, fmt, count=1, mul=1):
    n = struct.unpack('<H', buf.read(2))[0]
    keys = [struct.unpack('<I', buf.read(4))[0] for _ in range(n)]
    sz = struct.calcsize(fmt)
    out = {}
    for k in keys:
        tmp = tuple(struct.unpack(fmt, buf.read(sz))[0] * mul for _ in range(count))
        out[k] = tmp[0] if count == 1 else tmp
    return out

def _read_bools(buf):
    n = struct.unpack('<H', buf.read(2))[0]
    keys = [struct.unpack('<I', buf.read(4))[0] for _ in range(n)]
    nb = n // 8 + (1 if n % 8 else 0)
    bits = buf.read(nb)
    return {keys[i]: int(bool((bits[i // 8] >> (i % 8)) & 1)) for i in range(n)}

def _read_strings(buf, slen):
    offs = _read_numbers(buf, '<H')
    data = buf.read(slen)
    if len(data) != slen:
        raise ValueError('troybin string table short')
    out = {}
    for k, o in offs.items():
        o = int(o)
        t = []
        while o < len(data) and data[o] != 0:
            t.append(chr(data[o])); o += 1
        out[k] = sanitize(''.join(t))
    return out

def read_troybin(blob: bytes):
    buf = io.BytesIO(blob)
    ver = struct.unpack('B', buf.read(1))[0]
    if ver != 2:
        raise ValueError(f'unsupported troybin version {ver}')
    slen = struct.unpack('<H', buf.read(2))[0]
    flags = struct.unpack('<H', buf.read(2))[0]
    conf = [
        (lambda b: _read_numbers(b, '<i', 1)),
        (lambda b: _read_numbers(b, '<f', 1)),
        (lambda b: _read_numbers(b, '<B', 1, 0.1)),
        (lambda b: _read_numbers(b, '<h', 1)),
        (lambda b: _read_numbers(b, '<B', 1)),
        _read_bools,
        (lambda b: _read_numbers(b, '<B', 3, 0.1)),
        (lambda b: _read_numbers(b, '<f', 3)),
        (lambda b: _read_numbers(b, '<B', 2, 0.1)),
        (lambda b: _read_numbers(b, '<f', 2)),
        (lambda b: _read_numbers(b, '<B', 4, 0.1)),
        (lambda b: _read_numbers(b, '<f', 4)),
        (lambda b: _read_strings(b, slen)),
        (lambda b: _read_numbers(b, '<q', 1)),
    ]
    raw = {}
    for i in range(16):
        if flags & (1 << i):
            if i >= len(conf):
                raise ValueError(f'unknown inibin flag {i}')
            raw.update(conf[i](buf))
    return raw

# ---------- 属性名表（section*name 哈希） ----------
def _flex(*args):
    out = list(args)
    out += [f'{a}_flex' for a in args]
    out += [f'{a}_flex{x}' for a in args for x in range(4)]
    return out

def _rand(mods, *args):
    out = list(args)
    out += [f'{a}{x}' for a in args for x in range(10)]
    out += [f'{a}{m}P' for a in args for m in mods]
    out += [f'{a}{m}P{x}' for a in args for m in mods for x in range(10)]
    return out

system_names = [
    'AudioFlexValueParameterName', 'AudioParameterFlexID', 'build-up-time', 'group-vis', 'group-scale-cap',
    'KeepOrientationAfterSpellCast', 'PersistThruDeath', 'PersistThruRevive', 'SelfIllumination',
    'SimulateEveryFrame', 'SimulateOncePerFrame', 'SimulateWhileOffScreen',
    'SoundEndsOnEmitterEnd', 'SoundOnCreate', 'SoundPersistent', 'SoundsPlayWhileOffScreen',
    'VoiceOverOnCreate', 'VoiceOverPersistent',
]
for x in range(50):
    system_names += [f'GroupPart{x}', f'GroupPart{x}Type', f'GroupPart{x}Importance',
                     f'Override-Offset{x}', f'Override-Rotation{x}', f'Override-Scale{x}']

group_names = [
    'ExcludeAttachmentType', 'KeywordsExcluded', 'KeywordsIncluded', 'KeywordsRequired',
    'Particle-ScaleAlongMovementVector', 'SoundOnCreate', 'SoundPersistent',
    'VoiceOverOnCreate', 'VoiceOverPersistent', 'dont-scroll-alpha-UV',
    'e-active', 'e-alpharef', 'e-beam-segments', 'e-censor-policy', 'e-disabled',
    'e-life', 'e-life-scale', 'e-linger', 'e-local-orient', 'e-period',
    'e-shape-name', 'e-shape-scale', 'e-shape-use-normal-for-birth',
    'e-soft-in-depth', 'e-soft-out-depth', 'e-soft-in-depth-delta', 'e-soft-out-depth-delta',
    'e-timeoffset', 'e-trail-cutoff', 'e-uvscroll', 'e-uvscroll-mult',
    'flag-brighter-in-fow', 'flag-disable-z', 'flag-force-animated-mesh-z-write', 'flag-projected',
    'p-alphaslicerange', 'p-animation', 'p-backfaceon', 'p-beammode', 'p-bindtoemitter',
    'p-coloroffset', 'p-colorscale', 'p-colortype', 'p-distortion-mode', 'p-distortion-power',
    'p-falloff-texture', 'p-fixedorbit', 'p-fixedorbittype', 'p-flexoffset', 'p-flexscale',
    'p-followterrain', 'p-frameRate', 'p-frameRate-mult', 'p-fresnel',
    'p-life-scale', 'p-life-scale-offset', 'p-life-scale-symX', 'p-life-scale-symY', 'p-life-scale-symZ',
    'p-linger', 'p-local-orient', 'p-lockedtoemitter', 'p-mesh', 'p-meshtex', 'p-meshtex-mult',
    'p-normal-map', 'p-numframes', 'p-numframes-mult', 'p-offsetbyheight', 'p-offsetbyradius',
    'p-orientation', 'p-projection-fading', 'p-projection-y-range',
    'p-randomstartframe', 'p-randomstartframe-mult',
    'p-reflection-fresnel', 'p-reflection-map', 'p-reflection-opacity-direct', 'p-reflection-opacity-glancing',
    'p-rgba', 'p-scalebias', 'p-scalebyheight', 'p-scalebyradius', 'p-scaleupfromorigin',
    'p-shadow', 'p-simpleorient', 'p-skeleton', 'p-skin', 'p-startframe', 'p-startframe-mult',
    'p-texdiv', 'p-texdiv-mult', 'p-texture', 'p-texture-mode', 'p-texture-mult', 'p-texture-mult-mode',
    'p-texture-pixelate', 'p-trailmode', 'p-type', 'p-uvmode', 'p-uvparallax-scale',
    'p-uvscroll-alpha-mult', 'p-uvscroll-no-alpha', 'p-uvscroll-rgb', 'p-uvscroll-rgb-clamp',
    'p-uvscroll-rgb-clamp-mult', 'p-vec-velocity-minscale', 'p-vec-velocity-scale', 'p-vecalign',
    'p-xquadrot-on', 'pass', 'rendermode', 'single-particle', 'submesh-list',
    'teamcolor-correction', 'uniformscale', 'ChildParticleName', 'ChildSpawnAtBone', 'ChildEmitOnDeath',
    'p-childProb', 'fluid-params',
]
group_names += _flex('p-scale', 'p-scaleEmitOffset')
group_names += _rand(['X', ''], *_flex('e-rate', 'p-life', 'p-rotvel'))
group_names += _rand(['X', 'Y'], *_flex('e-uvoffset'))
group_names += _rand(['X', 'Y', 'Z'], *_flex('p-offset', 'p-postoffset', 'p-vel'))
group_names += _rand(['R', 'G', 'B', 'A'], 'e-censor-modulate', 'e-rgba', 'p-fresnel-color',
                     'p-reflection-fresnel-color', 'p-xrgba')
group_names += _rand(['X', ''], 'e-color-modulate', 'e-framerate', 'p-bindtoemitter', 'p-life',
                     'p-quadrot', 'p-rotvel', 'p-scale', 'p-xquadrot', 'p-xscale', 'e-rate')
group_names += _rand(['X', 'Y'], 'e-ratebyvel', 'e-uvoffset', 'e-uvoffset-mult', 'p-uvscroll-rgb', 'p-uvscroll-rgb-mult')
group_names += _rand(['X', 'Y', 'Z'], 'Emitter-BirthRotationalAcceleration', 'Particle-Acceleration',
                     'Particle-Drag', 'Particle-Velocity', 'e-tilesize', 'p-accel', 'p-drag',
                     'p-offset', 'p-orbitvel', 'p-postoffset', 'p-quadrot', 'p-rotvel', 'p-scale',
                     'p-vel', 'p-worldaccel', 'p-xquadrot', 'p-xrgba-beam-bind-distance', 'p-xscale')
for x in range(10):
    group_names += [f'ChildParticleName{x}', f'ChildSpawnAtBone{x}', f'ChildEmitOnDeath{x}',
                    f'e-rotation{x}', f'e-rotation{x}-axis']
    group_names += _rand(['X', ''], f'e-rotation{x}')
for x in range(1, 10):
    group_names += [f'field-accel-{x}', f'field-attract-{x}', f'field-drag-{x}', f'field-noise-{x}', f'field-orbit-{x}']

field_names = ['f-axisfrac', 'f-localspace']
field_names += _rand(['X', ''], 'f-accel', 'f-drag', 'f-period', 'f-radius', 'f-veldelta')
field_names += _rand(['X', 'Y', 'Z'], 'f-accel', 'f-direction', 'f-pos')

def resolve_sections(raw):
    """把哈希键解成 [section][name]。先解 System 的 GroupPart*，再解各发射器。"""
    vals = defaultdict(dict)
    unks = dict(raw)
    def take(section, names):
        for n in names:
            h = ihash_key(section, n)
            if h in unks:
                vals[section][n] = unks.pop(h)
    take('System', system_names)
    groups = []
    for x in range(50):
        g = vals['System'].get(f'GroupPart{x}')
        if isinstance(g, str) and g:
            groups.append(g)
    for g in groups:
        take(g, group_names)
        for x in range(1, 10):
            fn = vals[g].get(f'field-noise-{x}') or vals[g].get(f'field-accel-{x}') or vals[g].get(f'field-drag-{x}')
            if isinstance(fn, str) and fn:
                take(fn, field_names)
    return dict(vals), unks

# ---------- 数值辅助 ----------
def as_list(v):
    if v is None: return []
    if isinstance(v, (list, tuple)): return list(v)
    return [v]

def as_float(v, default=0.0):
    if v is None: return default
    if isinstance(v, (int, float)): return float(v)
    if isinstance(v, (list, tuple)) and v: return float(v[0])
    return default

def as_vec(v, n, fill=0.0):
    xs = [float(x) for x in as_list(v)]
    if not xs: return [fill] * n
    if len(xs) == 1 and n > 1: return [xs[0]] * n
    return (xs + [fill] * n)[:n]

def is_path(v):
    return isinstance(v, str) and ('/' in v or v.lower().endswith(('.dds', '.tex', '.scb', '.sco', '.tga')))

def keyframes(section, base):
    """收集 base / base1.. 时间曲线。baseN = (t, *values) 或纯值。"""
    const = section.get(base)
    pts = []
    for i in range(1, 16):
        k = f'{base}{i}'
        if k not in section: break
        xs = as_list(section[k])
        if not xs: continue
        if len(xs) == 1: pts.append((float(i - 1), xs))
        else: pts.append((float(xs[0]), xs[1:]))
    return const, pts

def prob_table(section, base, axes):
    """baseXP1/baseXP2 或 baseP1（无轴）→ probabilityTables。"""
    tables = []
    any_t = False
    use_axes = axes if axes else ['']
    for ax in use_axes:
        times, values = [], []
        for i in range(1, 16):
            k = f'{base}{ax}P{i}'
            if k not in section: break
            xs = as_list(section[k])
            if len(xs) >= 2:
                times.append(float(xs[0])); values.append(float(xs[1]))
            elif len(xs) == 1:
                times.append(float(i - 1)); values.append(float(xs[0]))
        if times:
            tables.append([times, values]); any_t = True
        else:
            tables.append(None)
    return tables if any_t else None

def value(section, base, typ, n=1, default=None, extra_keys=()):
    """把 troy 的常量 + 编号关键帧 + 概率表收成运行时 {c,t,v,rnd,type}。"""
    const, pts = keyframes(section, base)
    if const is None and not pts and not any(f'{base}{ax}P{i}' in section for ax in ([''] + list('XYZRGBA')) for i in range(1, 16)):
        # 也看带轴的动态（p-quadrotYP1 之类已在 pts 吗？那是 base+axis 不是 baseN）
        has = False
        for ax in 'XYZRGBA':
            if any(f'{base}{ax}P{i}' in section for i in range(1, 16)):
                has = True; break
        if not has:
            return None if default is None else {'c': default if n == 1 else (default if isinstance(default, list) else [default] * n), 'type': typ}
    if n == 1:
        c = as_float(const, default if default is not None else 0.0)
    else:
        c = as_vec(const, n, 0.0) if const is not None else (default if isinstance(default, list) else [0.0] * n)
    o = {'c': c, 'type': typ}
    if pts:
        o['t'] = [p[0] for p in pts]
        if n == 1:
            o['v'] = [float(p[1][0] if p[1] else 0) for p in pts]
        else:
            o['v'] = [as_vec(p[1], n, 0.0) for p in pts]
    axes = {'ValueFloat': [''], 'ValueVector2': ['X', 'Y'], 'ValueVector3': ['X', 'Y', 'Z'],
            'ValueColor': ['R', 'G', 'B', 'A']}.get(typ, [''])
    rnd = prob_table(section, base, axes)
    if rnd: o['rnd'] = rnd
    return o

def color_over_life(section):
    """p-xrgba 常量 + p-xrgbaN = (t,r,g,b,a) → Color。"""
    const, pts = keyframes(section, 'p-xrgba')
    if const is None and not pts:
        return None
    c = as_vec(const, 4, 1.0) if const is not None and not is_path(const) else [1, 1, 1, 1]
    o = {'c': c, 'type': 'ValueColor'}
    if pts:
        o['t'] = [p[0] for p in pts]
        o['v'] = [as_vec(p[1], 4, 1.0) for p in pts]
    return o

def scale_over_life(section):
    const, pts = keyframes(section, 'p-xscale')
    if const is None and not pts:
        return None
    c = as_vec(const, 3, 1.0) if const is not None else [1, 1, 1]
    o = {'c': c, 'type': 'ValueVector3'}
    if pts:
        o['t'] = [p[0] for p in pts]
        o['v'] = [as_vec(p[1], 3, 1.0) for p in pts]
    rnd = prob_table(section, 'p-xscale', ['X', 'Y', 'Z'])
    if rnd: o['rnd'] = rnd
    return o

def norm_tex(p):
    if not p or not isinstance(p, str): return None
    p = p.replace('\\', '/').lower()
    if p.startswith('data/'):
        return p
    return p

def fetch_res(path, kind='tex'):
    """按 troy 路径去 wad 取资源；失败再试 assets/ 下同名 tex/dds/scb。"""
    cands = []
    p = path.replace('\\', '/').lower()
    cands.append(p)
    base = os.path.basename(p)
    stem, ext = os.path.splitext(base)
    if p.startswith('data/particles/'):
        cands.append('assets/shared/particles/' + base)
        cands.append('assets/shared/particles/' + stem + '.tex')
        cands.append('data/shared/particles/' + base)
        cands.append('data/shared/particles/' + stem + '.tex')
    if p.startswith('data/shared/particles/'):
        cands.append('assets/shared/particles/' + base)
        cands.append('assets/shared/particles/' + stem + '.tex')
        cands.append('data/particles/' + base)
        cands.append('data/particles/' + stem + '.tex')
    if kind == 'tex':
        for c in list(cands):
            st, e = os.path.splitext(c)
            if e in ('.dds', '.tga'):
                cands.append(st + '.tex')
            elif e == '.tex':
                cands.append(st + '.dds')
    seen = set(); found = None; used = None
    for c in cands:
        if c in seen: continue
        seen.add(c)
        d = L.get(c, WADS)
        if d:
            found = c; used = c; break
    return used, found is not None

# p-type → 运行时图元（对照社区 troy 文档 + 本文件里的网格/拖尾字段；标推断）
# 0 默认面向相机四边形；1 可旋转任意四边形；2 沿速度拉伸；3 静态网格；5 拖尾；11 附着网格（运行时不支持）
PTYPE = {
    0: ('quad', None),
    1: ('quad', 'VfxPrimitiveArbitraryQuad'),
    2: ('dir', 'VfxPrimitiveRay'),
    3: ('mesh', 'VfxPrimitiveMesh'),
    5: ('trail', 'VfxPrimitiveArbitraryTrail'),
    11: ('attached', 'VfxPrimitiveAttachedMesh'),
}

# 发射器里能直接对上运行时字段的 troy 键；其余进 unmapped
MAPPED = {
    'e-rate', 'e-life', 'e-linger', 'e-timeoffset', 'e-local-orient', 'e-period',
    'p-life', 'p-linger', 'p-texture', 'p-mesh', 'p-meshtex', 'p-rgba', 'p-xrgba',
    'p-scale', 'p-xscale', 'p-offset', 'p-vel', 'p-accel', 'p-worldaccel', 'p-drag',
    'p-orbitvel', 'p-rotvel', 'p-quadrot', 'p-bindtoemitter', 'p-texdiv', 'p-numframes',
    'p-startframe', 'p-randomstartframe', 'p-frameRate', 'p-uvscroll-rgb', 'p-type',
    'p-trailmode', 'p-local-orient', 'p-followterrain', 'p-backfaceon', 'uniformscale',
    'rendermode', 'pass', 'single-particle', 'e-alpharef', 'e-tilesize', 'e-color-modulate',
}

def map_emitter(name, sec, notes):
    used = set()
    unmapped = []
    em = {'name': name, 'tex': None}

    def eat(*keys):
        for k in keys:
            if k in sec: used.add(k)

    # 贴图：p-texture 或网格的 p-meshtex；p-rgba 若是路径则是颜色查找贴图
    tex = sec.get('p-texture') or sec.get('p-meshtex')
    if is_path(tex):
        em['tex'] = norm_tex(tex); eat('p-texture', 'p-meshtex'); P.TEXS.add(em['tex'])
    rgba = sec.get('p-rgba')
    if is_path(rgba):
        em['colorTex'] = norm_tex(rgba); eat('p-rgba'); P.TEXS.add(em['colorTex'])
    elif rgba is not None:
        em['birthColor'] = {'c': as_vec(rgba, 4, 1.0), 'type': 'ValueColor'}; eat('p-rgba')

    col = color_over_life(sec)
    if col:
        em['Color'] = col
        for k in list(sec):
            if k == 'p-xrgba' or re.match(r'p-xrgba\d+$', k) or re.match(r'p-xrgba[RGBA]P\d+$', k):
                used.add(k)

    # 时序
    if 'e-life' in sec:
        life = as_float(sec['e-life'], -1)
        em['lifetime'] = life; eat('e-life')
    if 'p-life' in sec or any(k.startswith('p-life') for k in sec):
        em['particleLifetime'] = value(sec, 'p-life', 'ValueFloat', 1, 1.0) or {'c': 1.0, 'type': 'ValueFloat'}
        for k in list(sec):
            if k == 'p-life' or re.match(r'p-life\d+$', k) or re.match(r'p-lifeP\d+$', k) or re.match(r'p-life_flex', k):
                used.add(k)
    if 'e-linger' in sec:
        em['emitterLinger'] = as_float(sec['e-linger']); eat('e-linger')
    if 'p-linger' in sec:
        em['particleLinger'] = as_float(sec['p-linger']); eat('p-linger')
    if 'e-timeoffset' in sec:
        em['timeBeforeFirstEmission'] = as_float(sec['e-timeoffset']); eat('e-timeoffset')
    if 'e-period' in sec:
        em['period'] = as_float(sec['e-period']); eat('e-period')
    if sec.get('single-particle'):
        em['isSingleParticle'] = 1; eat('single-particle')

    # 发射速率
    if 'e-rate' in sec or any(k.startswith('e-rate') for k in sec):
        em['rate'] = value(sec, 'e-rate', 'ValueFloat', 1, 1.0) or {'c': 1.0, 'type': 'ValueFloat'}
        for k in list(sec):
            if k == 'e-rate' or re.match(r'e-rate\d+$', k) or re.match(r'e-rateP\d+$', k) or re.match(r'e-rate[XY]P', k):
                used.add(k)

    # bind
    if 'p-bindtoemitter' in sec:
        bw = as_list(sec['p-bindtoemitter'])
        em['bindWeight'] = {'c': float(bw[0]) if bw else 1.0, 'type': 'ValueFloat'}
        eat('p-bindtoemitter')
        for k in list(sec):
            if re.match(r'p-bindtoemitter\d+$', k) or re.match(r'p-bindtoemitterP\d+$', k):
                used.add(k)
                unmapped.append((k, sec[k], 'p-bindtoemitter 额外分量/曲线未映射，只用了第一个常数'))

    # 位置 / 运动
    if any(k == 'p-offset' or k.startswith('p-offset') for k in sec):
        em['birthTranslation'] = value(sec, 'p-offset', 'ValueVector3', 3, [0, 0, 0])
        for k in list(sec):
            if k == 'p-offset' or re.match(r'p-offset\d+$', k) or re.match(r'p-offset[XYZ]P', k):
                used.add(k)
    if any(k == 'p-postoffset' or k.startswith('p-postoffset') for k in sec):
        # 运行时没有单独的 postoffset：加到 birthTranslation 上（推断）
        post = value(sec, 'p-postoffset', 'ValueVector3', 3, [0, 0, 0])
        if post and em.get('birthTranslation'):
            bt = em['birthTranslation']
            bt['c'] = [a + b for a, b in zip(as_vec(bt.get('c'), 3), as_vec(post.get('c'), 3))]
            notes.append(f'{name}.p-postoffset 加到 birthTranslation（推断）')
        elif post:
            em['birthTranslation'] = post
            notes.append(f'{name}.p-postoffset 映射为 birthTranslation（推断）')
        for k in list(sec):
            if k == 'p-postoffset' or re.match(r'p-postoffset\d+$', k) or re.match(r'p-postoffset[XYZ]P', k):
                used.add(k)

    if any(k == 'p-vel' or k.startswith('p-vel') for k in sec):
        em['birthVelocity'] = value(sec, 'p-vel', 'ValueVector3', 3, [0, 0, 0])
        for k in list(sec):
            if k == 'p-vel' or re.match(r'p-vel\d+$', k) or re.match(r'p-vel[XYZ]P', k):
                used.add(k)
    if any(k == 'p-worldaccel' or k.startswith('p-worldaccel') for k in sec):
        em['worldAcceleration'] = value(sec, 'p-worldaccel', 'ValueVector3', 3, [0, 0, 0])
        for k in list(sec):
            if k == 'p-worldaccel' or re.match(r'p-worldaccel', k):
                used.add(k)
    if any(k == 'p-accel' or k.startswith('p-accel') for k in sec):
        em['acceleration'] = value(sec, 'p-accel', 'ValueVector3', 3, [0, 0, 0])
        for k in list(sec):
            if k == 'p-accel' or re.match(r'p-accel', k):
                used.add(k)
    if any(k == 'p-drag' or k.startswith('p-drag') for k in sec):
        em['drag'] = value(sec, 'p-drag', 'ValueVector3', 3, [0, 0, 0])
        for k in list(sec):
            if k == 'p-drag' or re.match(r'p-drag', k):
                used.add(k)
    if any(k == 'p-orbitvel' or k.startswith('p-orbitvel') for k in sec):
        em['birthOrbitalVelocity'] = value(sec, 'p-orbitvel', 'ValueVector3', 3, [0, 0, 0])
        for k in list(sec):
            if k == 'p-orbitvel' or re.match(r'p-orbitvel', k):
                used.add(k)
    if any(k == 'p-rotvel' or k.startswith('p-rotvel') for k in sec):
        em['birthRotationalVelocity0'] = value(sec, 'p-rotvel', 'ValueVector3', 3, [0, 0, 0])
        for k in list(sec):
            if k == 'p-rotvel' or re.match(r'p-rotvel', k):
                used.add(k)
    if any(k == 'p-quadrot' or k.startswith('p-quadrot') for k in sec):
        em['birthRotation0'] = value(sec, 'p-quadrot', 'ValueVector3', 3, [0, 0, 0])
        for k in list(sec):
            if k == 'p-quadrot' or re.match(r'p-quadrot', k):
                used.add(k)
        used.add('p-xquadrot-on') if 'p-xquadrot-on' in sec else None
        if any(k.startswith('p-xquadrot') for k in sec):
            # 寿命内旋转曲线，运行时用 rotation0
            rx = value(sec, 'p-xquadrot', 'ValueVector3', 3, [0, 0, 0])
            if rx and (rx.get('t') or rx.get('c') not in ([0, 0, 0], 0)):
                em['rotation0'] = rx
            for k in list(sec):
                if k.startswith('p-xquadrot'): used.add(k)

    # 尺寸
    if any(k == 'p-scale' or k.startswith('p-scale') for k in sec if not k.startswith('p-scalebias') and not k.startswith('p-scaleby') and not k.startswith('p-scaleup') and not k.startswith('p-scaleEmit')):
        em['birthScale0'] = value(sec, 'p-scale', 'ValueVector3', 3, [1, 1, 1])
        for k in list(sec):
            if k == 'p-scale' or re.match(r'p-scale\d+$', k) or re.match(r'p-scale[XYZ]P', k) or re.match(r'p-scale_flex', k):
                used.add(k)
    scl = scale_over_life(sec)
    if scl:
        em['scale0'] = scl
        for k in list(sec):
            if k == 'p-xscale' or re.match(r'p-xscale', k):
                used.add(k)

    # UV / 帧
    if 'p-texdiv' in sec:
        em['texDiv'] = as_vec(sec['p-texdiv'], 2, 1.0); eat('p-texdiv')
    if 'p-numframes' in sec:
        em['numFrames'] = int(as_float(sec['p-numframes'], 1)); eat('p-numframes')
    if 'p-startframe' in sec:
        em['startFrame'] = int(as_float(sec['p-startframe'], 0)); eat('p-startframe')
    if sec.get('p-randomstartframe'):
        em['isRandomStartFrame'] = 1; eat('p-randomstartframe')
    if 'p-frameRate' in sec:
        em['frameRate'] = {'c': as_float(sec['p-frameRate']), 'type': 'ValueFloat'}; eat('p-frameRate')
    if any(k == 'p-uvscroll-rgb' or k.startswith('p-uvscroll-rgb') for k in sec):
        em['birthUvScrollRate'] = value(sec, 'p-uvscroll-rgb', 'ValueVector2', 2, [0, 0])
        em['particleUVScrollRate'] = em['birthUvScrollRate']
        for k in list(sec):
            if k.startswith('p-uvscroll-rgb') and not k.startswith('p-uvscroll-rgb-mult') and 'clamp' not in k:
                used.add(k)
        notes.append(f'{name}.p-uvscroll-rgb 同时写入 birthUvScrollRate 与 particleUVScrollRate（推断）')

    # 标志
    if 'rendermode' in sec:
        em['blendMode'] = int(as_float(sec['rendermode'], 0)); eat('rendermode')
        # 运行时：1=alpha，3=cutout，其余加法。rendermode 原样写入（推断与原版枚举一致）
        notes.append(f'{name}.rendermode={em["blendMode"]} 原样写入 blendMode（运行时 1=alpha、3=cutout、其余加法，推断）')
    if 'pass' in sec:
        em['pass'] = int(as_float(sec['pass'], 0)); eat('pass')
    if 'e-alpharef' in sec:
        em['alphaRef'] = as_float(sec['e-alpharef']); eat('e-alpharef')
    if sec.get('uniformscale'):
        em['isUniformScale'] = 1; eat('uniformscale')
    if sec.get('p-local-orient'):
        em['particleIsLocalOrientation'] = 1; eat('p-local-orient')
    if 'e-local-orient' in sec:
        if sec.get('e-local-orient'):
            em['isLocalOrientation'] = 1
        eat('e-local-orient')
    # 颜色查找贴图的取样方式（p-colortype / offset / scale）
    if 'p-colortype' in sec:
        ct = as_vec(sec['p-colortype'], 2, 0)
        em['colorLookUpTypeX'] = int(ct[0]); em['colorLookUpTypeY'] = int(ct[1])
        eat('p-colortype')
        notes.append(f'{name}.p-colortype 映射为 colorLookUpTypeX/Y（推断）')
    if 'p-coloroffset' in sec:
        em['colorLookUpOffsets'] = as_vec(sec['p-coloroffset'], 2, 0); eat('p-coloroffset')
        notes.append(f'{name}.p-coloroffset 映射为 colorLookUpOffsets（推断）')
    if 'p-colorscale' in sec:
        em['colorLookUpScales'] = as_vec(sec['p-colorscale'], 2, 1); eat('p-colorscale')
        notes.append(f'{name}.p-colorscale 映射为 colorLookUpScales（推断）')
    if 'flag-disable-z' in sec:
        eat('flag-disable-z')
        unmapped.append(('flag-disable-z', sec['flag-disable-z'], '运行时没有关深度检测的字段，未映射（推断：效果可能被遮挡）'))
    if sec.get('p-followterrain'):
        em['isFollowingTerrain'] = 1; eat('p-followterrain')
    if sec.get('p-backfaceon'):
        em['disableBackfaceCull'] = 1; eat('p-backfaceon')
    if 'e-color-modulate' in sec:
        em['modulationFactor'] = as_vec(sec['e-color-modulate'], 4, 1.0); eat('e-color-modulate')

    # 图元
    ptype = int(as_float(sec.get('p-type'), 0)) if 'p-type' in sec else 0
    eat('p-type')
    kind, prim = PTYPE.get(ptype, ('quad', None))
    if ptype not in PTYPE:
        unmapped.append(('p-type', ptype, '未知 p-type，按默认四边形（推断）'))
        notes.append(f'{name}.p-type={ptype} 未知，按默认四边形（推断）')
    if kind == 'dir':
        em['isDirectionOriented'] = 1
        em['primitive'] = {'type': prim}
        notes.append(f'{name}.p-type=2 映射为 VfxPrimitiveRay + isDirectionOriented（推断）')
    elif kind == 'mesh':
        mesh = sec.get('p-mesh')
        pr = {'type': 'VfxPrimitiveMesh'}
        if is_path(mesh):
            mp = norm_tex(mesh); pr['mesh'] = mp; P.MESHES.add(mp); eat('p-mesh')
        em['primitive'] = pr
    elif kind == 'trail':
        pr = {'type': 'VfxPrimitiveArbitraryTrail'}
        eat('p-trailmode')
        if 'e-tilesize' in sec:
            pr['mTrail'] = {'mBirthTilingSize': {'c': as_vec(sec['e-tilesize'], 3, 0.0), 'type': 'ValueVector3'}}
            eat('e-tilesize')
        em['primitive'] = pr
        notes.append(f'{name}.p-type=5 映射为 VfxPrimitiveArbitraryTrail（推断；运行时按相机朝向条带近似）')
    elif kind == 'attached':
        em['primitive'] = {'type': 'VfxPrimitiveAttachedMesh'}
        # 运行时会记 missing、不发射。不把 overlay 贴图改成四边形。
        notes.append(f'{name}.p-type=11 AttachedMesh：运行时不支持，不发射，不改用四边形替代')
    elif prim:
        em['primitive'] = {'type': prim}

    # 噪声场（简化）
    for i in range(1, 10):
        fk = f'field-noise-{i}'
        if fk in sec and isinstance(sec[fk], str):
            eat(fk)
            unmapped.append((fk, sec[fk], '场特效只记录引用，运行时噪声场未完整实现（推断不模拟）'))

    # flex：记录但不强行改尺寸（运行时 flex 支持有限）
    if 'p-flexscale' in sec or 'p-flexoffset' in sec:
        em['flex'] = {}
        if 'p-flexscale' in sec:
            em['flex']['scale'] = as_float(sec['p-flexscale']); eat('p-flexscale')
        if 'p-flexoffset' in sec:
            em['flex']['offset'] = as_float(sec['p-flexoffset']); eat('p-flexoffset')
        unmapped.append(('p-flexscale/p-flexoffset', em['flex'], '写入 flex，运行时未必按单位体型缩放（推断）'))

    # 其余未吃掉的键
    skip_prefix = ()  # already handled by regex
    for k, v in sec.items():
        if k in used: continue
        if k.startswith('p-xrgba') or k.startswith('p-xscale') or k.startswith('p-scale') or k.startswith('p-offset'):
            continue
        unmapped.append((k, v, '无对应运行时字段'))

    em['fieldsPresent'] = sorted(sec.keys())
    em['_unmapped'] = unmapped
    return em, unmapped


def map_system(stem, vals, unks, notes):
    syssec = vals.get('System') or {}
    groups = []
    for i in range(50):
        g = syssec.get(f'GroupPart{i}')
        if isinstance(g, str) and g:
            groups.append(g)
    emitters = []
    unmapped = []
    for g in groups:
        if g not in vals:
            notes.append(f'{stem}: GroupPart {g} 没有对应段落')
            continue
        em, um = map_emitter(g, vals[g], notes)
        emitters.append(em)
        unmapped.extend([{'emitter': g, 'key': a, 'value': b, 'why': c} for a, b, c in um])

    path = PATH_PREFIX + stem
    sysd = {
        'path': path,
        'name': stem,
        'flags': None,
        'visibilityRadius': None,
        'buildUpTime': syssec.get('build-up-time'),
        'soundPersistent': syssec.get('SoundPersistent'),
        'soundOnCreate': syssec.get('SoundOnCreate'),
        'remap': [],
        'scaleDynamicallyWithAttachedBone': None,
        'transform': None,
        'emitters': [{k: v for k, v in e.items() if k != '_unmapped'} for e in emitters],
        'source': 'DATA.wad troybin（旧格式，用户已批准）',
    }
    # 系统级未映射
    for k, v in syssec.items():
        if k.startswith('GroupPart') or k in ('SoundPersistent', 'SoundOnCreate', 'SimulateEveryFrame',
                                               'SimulateOncePerFrame', 'SoundsPlayWhileOffScreen', 'build-up-time'):
            continue
        unmapped.append({'emitter': 'System', 'key': k, 'value': v, 'why': '系统级字段未映射'})
    if unks:
        unmapped.append({'emitter': 'UNKNOWN_HASHES', 'key': 'count', 'value': len(unks),
                         'why': '未解码哈希 ' + ', '.join(f'{h:08X}' for h in list(unks)[:12])})
    return sysd, unmapped


def main():
    P.TEXS.clear(); P.MESHES.clear(); P.SKINNED.clear()
    existing = {}
    defs_path = os.path.join(PUB, 'defs.json')
    if os.path.exists(defs_path):
        existing = json.load(open(defs_path))
    out = existing if existing else {'systems': {}, 'assets': {}, 'champions': {'_jungle': {'keys': {}}}}
    out.setdefault('systems', {})
    out.setdefault('assets', {})
    out.setdefault('champions', {}).setdefault('_jungle', {}).setdefault('keys', {})

    report = {
        'format': 'DATA.wad troybin（旧格式，用户已批准）',
        'systems': {},
        'unmapped': {},
        'notes': [],
        'missingTroybin': [],
        'missingTex': [],
        'missingScb': [],
        'deathSound': None,
        'modernFoundNotHooked': [],
    }

    for stem, wadpath in TROYBINS.items():
        blob = L.get(wadpath, WADS)
        if not blob:
            report['missingTroybin'].append(wadpath)
            print('MISSING troybin', wadpath)
            continue
        raw = read_troybin(blob)
        vals, unks = resolve_sections(raw)
        notes = []
        sysd, unmapped = map_system(stem, vals, unks, notes)
        # 男爵光环：Avatar 的 p-life=-1 明显是持久覆盖。原版 e-life=0.1，
        # 若按字面映射，粒子会在 0.1s + linger 后被收掉。挂为光环时把发射器寿命改成 -1（推断）。
        if stem == 'sru_junglebuff_baron_meleemin_shield':
            for em in sysd['emitters']:
                if em.get('name') == 'Avatar' and as_float((em.get('particleLifetime') or {}).get('c'), 0) < 0:
                    old = em.get('lifetime')
                    em['lifetime'] = -1
                    notes.append(f'Avatar.e-life 原值 {old}，因 p-life=-1 且作为持久光环，发射器寿命改为 -1（推断）')
        # 小兵连线：短 e-life 只拖 0.7s；作为光环期间持续发射（推断）
        if stem == 'sru_junglebuff_baron_minionlines':
            for em in sysd['emitters']:
                old = em.get('lifetime')
                em['lifetime'] = -1
                notes.append(f'{em.get("name")}.e-life 原值 {old}，作为男爵小兵连线持久发射改为 -1（推断）')

        path = sysd['path']
        out['systems'][path] = sysd
        out['champions']['_jungle']['keys'][stem] = path
        report['systems'][stem] = {
            'path': path,
            'emitters': [e['name'] for e in sysd['emitters']],
            'soundPersistent': sysd.get('soundPersistent'),
            'soundOnCreate': sysd.get('soundOnCreate'),
        }
        report['unmapped'][stem] = unmapped
        report['notes'].extend(notes)
        print('OK', path, 'emitters', len(sysd['emitters']), 'unmapped', len(unmapped))

        if stem == 'sru_baron_death_sound':
            report['deathSound'] = {
                'isSoundOnly': True,
                'soundPersistent': sysd.get('soundPersistent'),
                'emitters': [e['name'] for e in sysd['emitters']],
                'note': '发射器 empty：p-life=0、p-scale=0、贴图 Black.DDS，只引用 Play_sfx_SRU_Baron_death_cast。上一批死亡粒子已播 death_cast，本批不再挂这个系统。',
            }

    # 哈希表里有、当前 wad 没有的 troybin
    for p in MISSING_TROYBIN:
        d = L.get(p, WADS)
        if not d:
            report['missingTroybin'].append(p)
            print('MISSING troybin (hash only)', p)
        else:
            print('UNEXPECTED hit', p, len(d))

    # 现代 Shared/Particles（cdragon/shared）：先锋之眼已改由 vfx_jungle.py 转换并在 jungleAura 挂钩；
    # 红/蓝 share 仍不挂（更像 Ivern 分享光环，不是身上旧 troybin，红蓝继续用 DATA.wad troybin）。
    shared = os.path.join(L.RAW, 'cdragon/shared.cdtb.bin.json')
    if os.path.exists(shared):
        sj = json.load(open(shared))
        report['modernHeraldEye'] = []
        for k in [
            'Shared/Particles/SRU_RiftHerald_Buff_Ready',
            'Shared/Particles/SRU_RiftHerald_Constant_Buff',
        ]:
            v = sj.get(k)
            if isinstance(v, dict) and v.get('__type') == 'VfxSystemDefinitionData':
                ems = (v.get('complexEmitterDefinitionData') or []) + (v.get('simpleEmitterDefinitionData') or [])
                report['modernHeraldEye'].append({
                    'path': k, 'emitters': len(ems),
                    'note': '已交 vfx_jungle.py / jungleAura.ts 挂钩，本转换器不重复导出',
                })
        for k in [
            'Shared/Particles/SRU_redBuffshare',
            'Shared/Particles/SRU_blueBuff_share',
        ]:
            v = sj.get(k)
            if isinstance(v, dict) and v.get('__type') == 'VfxSystemDefinitionData':
                ems = (v.get('complexEmitterDefinitionData') or []) + (v.get('simpleEmitterDefinitionData') or [])
                report['modernFoundNotHooked'].append({
                    'path': k, 'emitters': len(ems),
                    'note': '现代 VfxSystemDefinitionData，在 cdragon/shared 里；红蓝 share 还带 Ivern 网格，更像分享光环而不是身上旧特效，不挂。红/蓝身上特效仍用旧格式 troybin。',
                })

    # 拉贴图 / 网格
    tex_ok = {}
    for p in sorted(P.TEXS):
        used, ok = fetch_res(p, 'tex')
        tex_ok[p] = bool(ok)
        if ok and used and used != p:
            # 运行时按 defs 里的 tex 路径找 assets.json；若实际文件存在 used 路径，记 remap
            report['notes'].append(f'贴图 {p} 实际取到 {used}')
            # 把 emitter.tex 改成实际存在的 raw 路径，方便 vfx_assets 读取
            for s in out['systems'].values():
                if s.get('source', '').startswith('DATA.wad'):
                    for e in s.get('emitters') or []:
                        if e.get('tex') == p: e['tex'] = used
                        if e.get('colorTex') == p: e['colorTex'] = used
            P.TEXS.add(used)
        if not ok:
            report['missingTex'].append(p)
            print('MISSING tex', p)

    scb_ok = {}
    for p in sorted(P.MESHES):
        used, ok = fetch_res(p, 'scb')
        scb_ok[p] = bool(ok)
        if ok and used and used != p:
            report['notes'].append(f'网格 {p} 实际取到 {used}')
            for s in out['systems'].values():
                if s.get('source', '').startswith('DATA.wad'):
                    for e in s.get('emitters') or []:
                        if (e.get('primitive') or {}).get('mesh') == p:
                            e['primitive']['mesh'] = used
            P.MESHES.add(used)
        if not ok:
            report['missingScb'].append(p)
            print('MISSING scb', p)

    # 合并 assets 计数（保留旧包）
    oldtex = (out.get('assets') or {}).get('tex') or {}
    oldscb = (out.get('assets') or {}).get('scb') or {}
    oldsk = (out.get('assets') or {}).get('skinned') or []
    assets = {'tex': dict(oldtex), 'scb': dict(oldscb), 'skinned': list(oldsk)}
    for p in sorted(set(P.TEXS)):
        path = p
        # 以 raw 是否存在为准
        assets['tex'][path] = os.path.exists(os.path.join(L.RAW, path.lower()))
    for p in sorted(set(P.MESHES)):
        assets['scb'][p] = os.path.exists(os.path.join(L.RAW, p.lower()))
    out['assets'] = assets

    json.dump(out, open(os.path.join(PUB, 'defs.json'), 'w'), indent=1, ensure_ascii=False)
    report['tex'] = [sum(1 for v in assets['tex'].values() if v), len(assets['tex'])]
    report['scb'] = [sum(1 for v in assets['scb'].values() if v), len(assets['scb'])]
    json.dump(report, open(os.path.join(PUB, 'troybin_report.json'), 'w'), indent=1, ensure_ascii=False)
    print(json.dumps({k: report[k] for k in ('systems', 'missingTroybin', 'missingTex', 'missingScb', 'deathSound', 'modernFoundNotHooked')}, indent=1, ensure_ascii=False))

if __name__ == '__main__':
    main()
