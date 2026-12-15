"""M5 英雄技能特效（原版定义）：拉克丝 / 亚索 / 金克丝 skin0 的 VfxSystemDefinitionData → 运行时 JSON。
1. 英雄 wad（Champions/<C>.wad.client）里 skin0.bin 的 ResourceResolver（特效键 → 系统路径）+ linked bin（*_Multi_*.bin，系统定义所在）；
2. 主 bin DATA/Characters/<C>/<C>.bin 的 SpellObject：mMissileEffectKey / mHitEffectKey / castFrame / mAnimationName / 弹体宽度；
3. 动作图 Animations/Skin0.bin：每个片段的 ParticleEventData（键、骨骼、帧）/ SoundEventData；
4. skin0 的 idleParticlesEffects（常驻在骨骼上的特效，例：拉克丝法杖）。
敌我两色：同一个键带 _green / _red 后缀的系统（例 Lux_E_tar_aoe_green / _red）按观察者阵营选（runtime 侧）。
只导出 skin0 ResourceResolver 里的系统（去掉表情/回城/舞蹈/嘲讽/末日人机/噩梦人机这些和技能无关的键）+ 它们的子系统。
依赖贴图 / 网格按原路径从英雄 wad → Map12 → Common 补拉到 assets_riot/raw（不进 git）。
输出：assets_riot/public/riot/vfx/champions/defs.json（运行时读）、report.json；资源转换：VFX_PACK=champions npx tsx tools/convert/vfx_assets.ts
用法: research/.venv/bin/python tools/convert/vfx_champ.py [Champ ...]
不传参数时导出 Lux / Yasuo / Jinx。传入英雄名时只处理这些英雄，并与已有 defs.json 合并（保留未列出的英雄系统和资源表）。"""
import sys, os, io, json, re, collections
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../fetch')); sys.path.insert(0, os.path.dirname(__file__))
import fetch_m0_lib as L
from wadfetch import wad_read
from cdtb.binfile import BinFile, BinReader
import xxhash
import vfx_parse as VP

CHAMPS = sys.argv[1:] if len(sys.argv) > 1 else ['Lux', 'Yasuo', 'Jinx']
# 红方皮肤编号：config/champions.json 的 red（拉克丝 4 / 亚索 1 / 金克丝 2）
RED = {}
try:
    for c in json.load(open(os.path.join(L.ROOT, 'config/champions.json')))['champions']:
        if c.get('id') in CHAMPS and c.get('red'): RED[c['id']] = int(c['red'])
except Exception as e:
    print('WARN champions.json red', e)
PUB = os.path.join(L.ROOT, 'assets_riot/public/riot/vfx/champions'); os.makedirs(PUB, exist_ok=True)
SKIP = re.compile(r'(emote|recall|dance|taunt|joke|laugh|nightmare|doombot|_vo_|death_sound|respawn|_sound$|_OLD$|XinZhao|interactive)', re.I)
ANIM_FPS = 30.0

def cache_path(path):
    h = xxhash.xxh64_intdigest(path.lower()); dst = os.path.join(L.RAW, path.lower())
    if len(os.path.basename(dst)) > 200: dst = os.path.join(L.RAW, '_hashed', '%016x%s' % (h, os.path.splitext(path)[1].lower()))
    return h, dst

def raw_get(path, wads):
    h, dst = cache_path(path)
    if os.path.exists(dst): return open(dst, 'rb').read()
    for w in wads:
        try: rf, byh = L.wad(w)
        except Exception: continue
        if h in byh:
            d = wad_read(rf, byh[h]); os.makedirs(os.path.dirname(dst), exist_ok=True); open(dst, 'wb').write(d); return d
    return None

def load_bin(data):
    """Parse a PROP bin. If an entry has an unknown field type (e.g. Malphite Skin0 StaticMaterialDef / BinType 181
    in cdtb 1.3.0), skip that entry using its length prefix and keep the ones already read
    (ResourceResolver / VfxSystemDefinitionData / SkinCharacterDataProperties)."""
    f = io.BytesIO(data)
    magic = f.read(4)
    if magic == b'PTCH':
        import struct as _st
        _st.unpack('<2L', f.read(8)); magic = f.read(4)
    if magic != b'PROP': raise ValueError('missing magic code')
    reader = BinReader(f)
    version, linked, entry_types = reader.read_binfile_header()
    entries = []
    for htype in entry_types:
        pos = f.tell()
        try:
            entries.append(reader.read_binfile_entry(htype))
        except Exception as e:
            import struct as _st
            length = _st.unpack_from('<L', data, pos)[0] if pos + 4 <= len(data) else 0
            end = min(pos + 4 + length, len(data))
            print('WARN skip bin entry', '0x%x' % (htype if isinstance(htype, int) else 0), e, 'seek', end)
            f.seek(end)
    class _B:
        def to_serializable(self):
            serialized = {e.path.to_serializable(): e.to_serializable() for e in entries}
            if linked is not None: serialized['__linked'] = linked
            return serialized
    b = _B(); b.entries = entries; b.linked_files = linked or []; b.version = version
    return b

def binj(path, wads):
    d = raw_get(path, wads); return None if d is None else load_bin(d).to_serializable()

def fnv(s):
    h = 0x811c9dc5
    for c in s.lower().encode(): h = ((h ^ c) * 0x01000193) & 0xffffffff
    return '{%08x}' % h

out = {'format': 'aram3d-vfxdef@1', 'note': '原版英雄技能 VfxSystemDefinitionData（Riot 数据，只在本机，不进 git）', 'champions': {}, 'systems': {}}
raw_all = {}
WAD_USED = {}
prev_defs = os.path.join(PUB, 'defs.json')
prev_raw = os.path.join(L.META, '_vfxdef_champions_raw.json')
prev_assets = None
if os.path.exists(prev_defs):
    prev = json.load(open(prev_defs))
    out['champions'] = dict(prev.get('champions') or {})
    out['systems'] = dict(prev.get('systems') or {})
    prev_assets = prev.get('assets')
    print('merge existing defs', len(out['champions']), 'champs', len(out['systems']), 'systems')
if os.path.exists(prev_raw):
    try: raw_all = json.load(open(prev_raw))
    except Exception: raw_all = {}
for C in CHAMPS:
    lc = C.lower(); wads = ['Champions/%s.wad.client' % C, 'Maps/Shipping/Map12.wad.client', 'Maps/Shipping/Common.wad.client']; WAD_USED[C] = wads
    skin0 = os.path.join(L.RAW, 'data/characters/%s/skins/skin0.bin' % lc)
    if not os.path.exists(skin0):
        print('WARN missing skin0', C, skin0); continue
    try:
        sk = load_bin(open(skin0, 'rb').read()); sj = sk.to_serializable()
    except Exception as e:
        print('WARN unparsable skin0', C, e); continue
    rr = {}; props = {}
    for v in sj.values():
        if isinstance(v, dict) and v.get('__type') == 'ResourceResolver': rr = v.get('resourceMap') or {}
        if isinstance(v, dict) and v.get('__type') == 'SkinCharacterDataProperties': props = v
    systems = {k: v for k, v in sj.items() if isinstance(v, dict) and v.get('__type') == 'VfxSystemDefinitionData'}  # skin0.bin 自己也带一部分系统
    for lp in sk.linked_files:
        lj = binj(lp, wads)
        if not lj: continue
        for k, v in lj.items():
            if isinstance(v, dict) and v.get('__type') == 'VfxSystemDefinitionData': systems[k] = v
    # 主 bin：法术
    mb = binj('DATA/Characters/%s/%s.bin' % (C, C), wads) or {}
    spells = {}
    for k, v in mb.items():
        if not (isinstance(v, dict) and v.get('__type') == 'SpellObject'): continue
        sp = v.get('mSpell') or {}; ms = sp.get('mMissileSpec') or {}; mv = ms.get('movementComponent') or {}
        o = {kk: sp.get(kk) for kk in ['mAnimationName', 'castFrame', 'missileSpeed', 'mMissileEffectKey', 'mMissileEffectPlayerKey', 'mMissileEffectEnemyKey', 'mHitEffectKey', 'mHitEffectPlayerKey',
                                         'mHitEffectOrientType', 'mHitBoneName', 'mCastRange', 'mLineWidth'] if sp.get(kk) is not None}
        if ms.get('mMissileWidth') is not None: o['missileWidth'] = ms['mMissileWidth']
        if mv.get('mStartBoneName'): o['startBone'] = mv['mStartBoneName']
        if mv.get('mTargetHeightAugment') is not None: o['targetHeightAugment'] = mv['mTargetHeightAugment']
        if mv.get('mOffsetInitialTargetHeight') is not None: o['offsetInitialTargetHeight'] = mv['mOffsetInitialTargetHeight']
        spells[k.split('/')[-1]] = o
    # 动作图事件
    clips = {}
    aj = binj('DATA/Characters/%s/Animations/Skin0.bin' % C, wads) or {}
    g = next((v for v in aj.values() if isinstance(v, dict) and 'mClipDataMap' in v), {}).get('mClipDataMap') or {}
    for cn, c in g.items():
        evs = []
        for e in (c.get('mEventDataMap') or {}).values():
            t = e.get('__type'); f = float(e.get('mStartFrame') or 0)
            if t == 'ParticleEventData':
                key = e.get('mEffectKey'); 
                if key and key.startswith('{'): key = next((kk for kk in rr if fnv(kk) == key), key)
                evs.append({'type': 'particle', 'frame': f, 't': f / ANIM_FPS, 'key': key, 'bone': [p.get('mBoneName') for p in e.get('mParticleEventDataPairList') or []],
                            'endFrame': e.get('mEndFrame'), 'detachable': e.get('mIsDetachable'), 'loop': e.get('mIsLoop'), 'killOnEnd': e.get('mIsKillEvent')})
            elif t == 'SoundEventData': evs.append({'type': 'sound', 'frame': f, 't': f / ANIM_FPS, 'sound': e.get('mSoundName')})
        if any(x['type'] == 'particle' and not SKIP.search(x['key'] or '') for x in evs):
            clips[cn] = {'events': sorted(evs, key=lambda x: x['frame']), 'anm': ((c.get('mAnimationResourceData') or {}).get('mAnimationFilePath'))}
    keys = {}; miss = []
    for k, p in rr.items():
        if SKIP.search(k): continue
        if p not in systems: miss.append(p); continue
        keys[k] = p
    # 子系统（childParticleSetDefinition 的 effectKey 也走同一 ResourceResolver）
    todo = list(keys.values()); seen = set()
    while todo:
        p = todo.pop()
        if p in seen or p not in systems: continue
        seen.add(p); s = VP.system(p, systems[p]); out['systems'][p] = s; raw_all[p] = systems[p]
        for e in s['emitters']:
            for cid in (e.get('children') or {}).get('ids', []):
                ck = cid.get('effectKey') or cid.get('effectName')
                if not ck: continue
                cp = rr.get(ck) or next((rr[kk] for kk in rr if fnv(kk) == ck), None)
                if cp and cp not in keys.values(): keys.setdefault(next((kk for kk in rr if rr[kk] == cp), ck), cp); todo.append(cp)
                elif not cp: miss.append('child ' + ck)
    idle = [{'key': x.get('effectKey'), 'bone': x.get('boneName')} for x in props.get('idleParticlesEffects') or []]
    keysRed, missRed, redSkin = {}, [], None
    if C in RED:
        redSkin = RED[C]; rbin = os.path.join(L.RAW, 'data/characters/%s/skins/skin%d.bin' % (lc, redSkin))
        if os.path.exists(rbin):
            rsk = load_bin(open(rbin, 'rb').read()); rsj = rsk.to_serializable()
            rrr = {}; rsystems = {k: v for k, v in rsj.items() if isinstance(v, dict) and v.get('__type') == 'VfxSystemDefinitionData'}
            for v in rsj.values():
                if isinstance(v, dict) and v.get('__type') == 'ResourceResolver': rrr = v.get('resourceMap') or {}
            for lp in rsk.linked_files:
                lj = binj(lp, wads)
                if not lj: continue
                for k, v in lj.items():
                    if isinstance(v, dict) and v.get('__type') == 'VfxSystemDefinitionData': rsystems[k] = v
            for k, path in rrr.items():
                if SKIP.search(k): continue
                if path not in rsystems:
                    # 红方解析器里的路径可能与 skin0 相同（例：拉克丝皮肤 4），从已导出的 systems / skin0 表补
                    if path in systems or path in out['systems']: keysRed[k] = path; continue
                    missRed.append(path); continue
                keysRed[k] = path
            todo, rseen = list(keysRed.values()), set()
            while todo:
                path = todo.pop()
                if path in rseen: continue
                rseen.add(path)
                src = rsystems.get(path) or systems.get(path)
                if not src: continue
                if path not in out['systems']:
                    s = VP.system(path, src); out['systems'][path] = s; raw_all[path] = src
                else:
                    s = out['systems'][path]
                for e in s['emitters']:
                    for cid in (e.get('children') or {}).get('ids', []):
                        ck = cid.get('effectKey') or cid.get('effectName')
                        if not ck: continue
                        cp = rrr.get(ck) or next((rrr[kk] for kk in rrr if fnv(kk) == ck), None) or rr.get(ck)
                        if cp and cp not in keysRed.values(): keysRed.setdefault(next((kk for kk in rrr if rrr[kk] == cp), ck), cp); todo.append(cp)
            print(C, 'red skin%d' % redSkin, 'keysRed', len(keysRed), 'newSystems', sum(1 for p in keysRed.values() if p in rsystems and p not in seen), 'missing', len(missRed))
        else:
            print('WARN missing red skin bin', rbin)
    out['champions'][C] = {'skin': 'Characters/%s/Skins/Skin0' % C, 'redSkin': redSkin, 'keys': keys, 'keysRed': keysRed, 'spells': spells, 'clips': clips, 'idle': idle, 'missing': miss, 'missingRed': missRed,
                           'sfxEvents': ((props.get('skinAudioProperties') or {}).get('bankUnits') or [{}])[0].get('events')}
    print(C, 'keys', len(keys), 'systems', len(seen), 'spells', len(spells), 'clips', len(clips), 'missing', len(miss))

# 依赖资源
assets = {'tex': {}, 'scb': {}, 'skinned': []}
allw = sorted({w for ws in WAD_USED.values() for w in ws}, key=lambda w: (not w.startswith('Champions'), w))
for p in sorted(VP.TEXS): assets['tex'][p] = bool(raw_get(p, allw))
for p in sorted(VP.MESHES): assets['scb'][p] = bool(raw_get(p, allw))
for skn, skl, anm in sorted(VP.SKINNED): assets['skinned'].append({'skn': skn, 'skl': skl, 'anm': anm, 'ok': all(bool(raw_get(x, allw)) for x in (skn, skl, anm) if x)})
if prev_assets:
    for pth, ok in (prev_assets.get('tex') or {}).items():
        assets['tex'].setdefault(pth, ok)
    for pth, ok in (prev_assets.get('scb') or {}).items():
        assets['scb'].setdefault(pth, ok)
    have = {(x.get('skn'), x.get('skl'), x.get('anm')) for x in assets['skinned']}
    for x in prev_assets.get('skinned') or []:
        key = (x.get('skn'), x.get('skl'), x.get('anm'))
        if key not in have:
            assets['skinned'].append(x); have.add(key)
out['assets'] = assets
json.dump(out, open(os.path.join(PUB, 'defs.json'), 'w'), indent=1)
json.dump(raw_all, open(os.path.join(L.META, '_vfxdef_champions_raw.json'), 'w'), indent=1, default=str)
fields = collections.Counter(); nem = 0
for s in out['systems'].values():
    nem += len(s['emitters'])
    for e in s['emitters']: fields.update(e['fieldsPresent'])
rep = {'systems': len(out['systems']), 'emitters': nem, 'fields': fields.most_common(), 'tex': [sum(assets['tex'].values()), len(assets['tex'])], 'scb': [sum(assets['scb'].values()), len(assets['scb'])],
       'skinned': [sum(x['ok'] for x in assets['skinned']), len(assets['skinned'])], 'missingTex': [p for p, ok in assets['tex'].items() if not ok], 'missingScb': [p for p, ok in assets['scb'].items() if not ok],
       'missingSkinned': [x for x in assets['skinned'] if not x['ok']], 'missingSystems': {c: v['missing'] for c, v in out['champions'].items()}, 'missingSystemsRed': {c: v.get('missingRed') or [] for c, v in out['champions'].items()}}
json.dump(rep, open(os.path.join(PUB, 'report.json'), 'w'), indent=1, ensure_ascii=False)
print(json.dumps({k: v for k, v in rep.items() if k != 'fields'}, indent=1, ensure_ascii=False))
