"""M5 建筑爆炸：解析原版 VFX 系统定义（VfxSystemDefinitionData），导出成运行时 JSON。
范围：水晶（Nexus skin24/25）、水晶枢纽（Inhibitor skin22/23）、防御塔（Turret skin28/29，嚎哭深渊外塔）的死亡/爆炸特效。
1. 读 skin bin → linked bin（按 xxh64 从 Map12/Common wad 取，缓存到 assets_riot/raw/_hashed/）→ ResourceResolver 把特效键映射到系统；
2. 读动作图（Animations/*.bin）里 Death / Destroyed_seq* 片段的 ParticleEventData / SoundEventData，得到「哪个系统、第几帧、配哪个声音」；
3. 每个发射器导出：时序（timeBeforeFirstEmission/lifetime/rate/isSingleParticle/particleLifetime/linger）、
   ValueFloat/Vector2/Vector3/Color（常量 + 动态曲线 times/values + 随机概率表）、速度/加速度/拖曳、混合模式、贴图 + UV/flipbook、
   distortion、网格/射线/任意四边形图元、朝向标志等；未知字段原样保留在 raw 里。
4. 列出依赖的贴图 / 网格（.tex/.scb/.skn/.skl/.anm），按定义从 wad 补拉到 assets_riot/raw/<原路径>（不进 git）。
输出：assets_riot/public/riot/vfx/structures/defs.json（运行时读）+ assets_riot/raw/_meta/_vfxdef_structures_raw.json（完整原始 JSON）。
用法: research/.venv/bin/python tools/convert/vfx_def.py"""
import sys, os, io, json, collections, re
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../fetch'))
import fetch_m0_lib as L
from wadfetch import wad_read
from cdtb.binfile import BinFile
import xxhash

WADS = ['Maps/Shipping/Map12.wad.client', 'Maps/Shipping/Common.wad.client']
PUB = os.path.join(L.ROOT, 'assets_riot/public/riot/vfx/structures')
os.makedirs(PUB, exist_ok=True)

def raw_get(path, save_as=None):
    """按原路径取 wad 条目；路径太长或要缓存时用哈希名"""
    h = xxhash.xxh64_intdigest(path.lower())
    dst = save_as or os.path.join(L.RAW, path.lower())
    if len(os.path.basename(dst)) > 200: dst = os.path.join(L.RAW, '_hashed', '%016x%s' % (h, os.path.splitext(path)[1].lower()))
    if os.path.exists(dst): return open(dst, 'rb').read()
    for w in WADS:
        rf, byh = L.wad(w)
        if h in byh:
            d = wad_read(rf, byh[h]); os.makedirs(os.path.dirname(dst), exist_ok=True); open(dst, 'wb').write(d); return d
    return None

def binj(path):
    d = raw_get(path); return None if d is None else BinFile(io.BytesIO(d)).to_serializable()

def fnv(s):
    h = 0x811c9dc5
    for c in s.lower().encode(): h = ((h ^ c) * 0x01000193) & 0xffffffff
    return '{%08x}' % h

# ---------- 结构：皮肤 / 动作图 / 死亡片段 ----------
STRUCT = {
    'nexus_order':     {'skin': 'Characters/Nexus/Skins/Skin24',     'anim': 'nexus/animations/root/skin24', 'clips': ['Death']},
    'nexus_chaos':     {'skin': 'Characters/Nexus/Skins/Skin25',     'anim': 'nexus/animations/root/skin24', 'clips': ['Death']},
    'inhibitor_order': {'skin': 'Characters/Inhibitor/Skins/Skin22', 'anim': 'inhibitor/animations/skin22', 'clips': ['Death_Base'], 'deathKey': 'HA_Order_Inhibitor_Explosion'},
    'inhibitor_chaos': {'skin': 'Characters/Inhibitor/Skins/Skin23', 'anim': 'inhibitor/animations/skin22', 'clips': ['Death_Base'], 'deathKey': 'HA_Order_Inhibitor_Explosion'},
    'turret_order':    {'skin': 'Characters/Turret/Skins/Skin28',    'anim': 'turret/animations/skin28', 'clips': ['Destroyed_seq', '{502619a4}', '{53261e5d}', '{52261cca}']},
    # 嚎哭深渊红方外塔摆的是 skin29（Turret_HA_Order_Red：蓝方同款塔身、红色贴图），动作图共用 Animations/Skin28；skin30/31 是混沌塔身（泉水塔用 31）
    'turret_chaos':    {'skin': 'Characters/Turret/Skins/Skin29',    'anim': 'turret/animations/skin28', 'clips': ['Destroyed_seq', '{502619a4}', '{53261e5d}', '{52261cca}']},
}
CLIP_NAMES = {'{502619a4}': 'Destroyed_seq_A', '{53261e5d}': 'Destroyed_seq_B', '{52261cca}': 'Destroyed_seq_C'}
ANIM_FPS = 30.0

def skin_info(skin):
    p = 'data/' + skin.lower() + '.bin'
    b = BinFile(io.BytesIO(open(os.path.join(L.RAW, p), 'rb').read()))
    j = b.to_serializable(); rr = {}; props = None
    for k, v in j.items():
        if not isinstance(v, dict): continue
        if v.get('__type') == 'ResourceResolver': rr = v.get('resourceMap') or {}
        if v.get('__type') == 'SkinCharacterDataProperties': props = v
    systems = {}
    for k, v in j.items():
        if isinstance(v, dict) and v.get('__type') == 'VfxSystemDefinitionData': systems[k] = v
    for lp in b.linked_files:
        lj = binj(lp)
        if not lj: continue
        for k, v in lj.items():
            if isinstance(v, dict) and v.get('__type') == 'VfxSystemDefinitionData': systems[k] = v
    return rr, props, systems

def anim_events(anim, clips):
    j = BinFile(io.BytesIO(open(os.path.join(L.RAW, 'data/characters/' + anim + '.bin'), 'rb').read())).to_serializable()
    g = next(v for v in j.values() if isinstance(v, dict) and 'mClipDataMap' in v)['mClipDataMap']
    out = {}
    for cn in clips:
        c = g.get(cn); evs = []
        if not c: continue
        for en, e in (c.get('mEventDataMap') or {}).items():
            t = e.get('__type'); f = float(e.get('mStartFrame') or 0)
            if t == 'ParticleEventData':
                evs.append({'type': 'particle', 'frame': f, 't': f / ANIM_FPS, 'key': e.get('mEffectKey'), 'legacy': e.get('mEffectName'),
                            'bone': [p.get('mBoneName') for p in e.get('mParticleEventDataPairList') or []], 'endFrame': e.get('mEndFrame'), 'detachable': e.get('mIsDetachable')})
            elif t == 'SoundEventData': evs.append({'type': 'sound', 'frame': f, 't': f / ANIM_FPS, 'sound': e.get('mSoundName')})
            elif t == 'SubmeshVisibilityEventData': evs.append({'type': 'submesh', 'frame': f, 't': f / ANIM_FPS, 'show': e.get('mShowSubmeshList') or [], 'hide': e.get('mHideSubmeshList') or []})
        anm = (c.get('mAnimationResourceData') or {}).get('mAnimationFilePath')
        out[CLIP_NAMES.get(cn, cn)] = {'anm': anm, 'endFrame': c.get('EndFrame'), 'events': sorted(evs, key=lambda x: x['frame'])}
    return out

# ---------- 数值归一化 ----------
def prob(t):
    if not isinstance(t, dict) or not t.get('keyTimes'): return None
    return [t['keyTimes'], t['keyValues']]
def val(v):
    """ValueFloat/Vector2/Vector3/Color/IntegratedValueVector3 → {c, t, v, rnd}"""
    if not isinstance(v, dict): return {'c': v}
    o = {}
    if 'constantValue' in v: o['c'] = v['constantValue']
    d = v.get('dynamics')
    if isinstance(d, dict):
        if d.get('times') is not None: o['t'] = d['times']; o['v'] = d.get('values')
        pts = d.get('probabilityTables')
        if pts:
            r = [prob(x) for x in pts]
            if any(r): o['rnd'] = r
    if v.get('__type') == 'IntegratedValueVector3': o['integrated'] = True
    o['type'] = v.get('__type')
    return o

TEXS = set(); MESHES = set(); SKINNED = set()
def tex(p):
    if not p: return None
    p = p.lower(); TEXS.add(p); return p

VALUE_FIELDS = ['rate', 'particleLifetime', 'bindWeight', 'EmitterPosition', 'Color', 'birthColor', 'birthScale0', 'scale0', 'birthRotation0', 'rotation0',
                'birthRotationalVelocity0', 'birthVelocity', 'velocity', 'birthAcceleration', 'acceleration', 'worldAcceleration', 'birthDrag', 'drag',
                'birthOrbitalVelocity', 'birthUvScrollRate', 'birthUVOffset', 'birthUVRotateRate', 'birthFrameRate', 'frameRate', 'emissionSurface',
                'directionVelocityScale', 'directionVelocityMinScale', 'emissionMeshScale', 'birthTranslation', 'scaleBias', 'scaleEmitOffsetByBoundObjectSize', 'particleUVScrollRate']
TIMING = ['timeBeforeFirstEmission', 'lifetime', 'isSingleParticle', 'particleLinger', 'emitterLinger', 'particleLingerType', 'isEmitterSpace', 'timeActiveDuringPeriod', 'period']
FLAGS = ['blendMode', 'pass', 'alphaRef', 'isGroundLayer', 'isDirectionOriented', 'isUniformScale', 'isLocalOrientation', 'particleIsLocalOrientation', 'isFollowingTerrain',
         'disableBackfaceCull', 'miscRenderFlags', 'meshRenderFlags', 'texDiv', 'numFrames', 'startFrame', 'isRandomStartFrame', 'uvMode', 'uvScrollClamp', 'colorLookUpTypeX',
         'colorLookUpTypeY', 'colorLookUpOffsets', 'colorLookUpScales', 'depthBiasFactors', 'importance', 'modulationFactor', 'emissionMeshName', 'isRotationEnabled',
         'doesCastShadow', 'isTexturePixelated', 'texAddressModeBase', 'uvRotation', 'colorblindVisibility', 'useNavmeshMask', 'textureFlipU', 'textureFlipV', 'emitterUvScrollRate',
         'TextureFlipU', 'TextureFlipV', 'uvScale', 'colorRenderFlags']  # 后 4 个：M5 塔攻击特效用到

def emitter(e):
    o = {'name': e.get('emitterName'), 'tex': tex(e.get('texture'))}
    for k in TIMING + FLAGS:
        if k in e: o[k] = e[k]
    for k in VALUE_FIELDS:
        if k in e: o[k] = val(e[k])
    if e.get('particleColorTexture'): o['colorTex'] = tex(e['particleColorTexture'])
    if e.get('emissionMeshName'): o['emissionMeshName'] = e['emissionMeshName'].lower(); MESHES.add(o['emissionMeshName'])  # 在网格表面发射
    sh = e.get('SpawnShape')
    if isinstance(sh, dict):
        s = {'type': sh.get('__type')}
        for k, v in sh.items():
            if k != '__type': s[k] = val(v) if isinstance(v, dict) and str(v.get('__type', '')).startswith(('Value', 'Integrated')) else v
        o['shape'] = s
    pr = e.get('primitive')
    if isinstance(pr, dict):
        p = {'type': pr.get('__type')}
        m = pr.get('mMesh') or {}
        if m.get('mSimpleMeshName'): p['mesh'] = m['mSimpleMeshName'].lower(); MESHES.add(p['mesh'])
        if m.get('mMeshName'):
            p['skn'] = m['mMeshName'].lower(); p['skl'] = (m.get('mMeshSkeletonName') or '').lower(); p['anm'] = (m.get('mAnimationName') or '').lower()
            SKINNED.add((p['skn'], p['skl'], p['anm']))
        for k, v in pr.items():
            if k not in ('__type', 'mMesh'): p[k] = v
        o['primitive'] = p
    tm = e.get('textureMult')
    if isinstance(tm, dict):
        o['textureMult'] = {'tex': tex(tm.get('textureMult')), **{k: (val(v) if isinstance(v, dict) else v) for k, v in tm.items() if k not in ('textureMult', '__type')}}
    dd = e.get('distortionDefinition')
    if isinstance(dd, dict): o['distortion'] = {'strength': dd.get('distortion'), 'mode': dd.get('distortionMode'), 'normalMap': tex(dd.get('normalMapTexture'))}
    ae = e.get('alphaErosionDefinition')
    if isinstance(ae, dict): o['erosion'] = {'drive': val(ae.get('erosionDriveCurve')), 'featherIn': ae.get('erosionFeatherIn'), 'featherOut': ae.get('erosionFeatherOut'),
                                             'sliceWidth': ae.get('erosionSliceWidth'), 'map': tex(ae.get('erosionMapName')), 'channel': ae.get('erosionMapChannelMixer'), 'addressMode': ae.get('erosionMapAddressMode')}
    rf = e.get('reflectionDefinition')
    if isinstance(rf, dict): o['reflection'] = {k: v for k, v in rf.items() if k != '__type'}
    fc = e.get('fieldCollectionDefinition')
    if isinstance(fc, dict):
        o['fields'] = {k: [{kk: (val(vv) if isinstance(vv, dict) else vv) for kk, vv in x.items()} for x in v] for k, v in fc.items() if isinstance(v, list)}
    fl = e.get('FlexShapeDefinition')
    if isinstance(fl, dict): o['flex'] = {k: v for k, v in fl.items() if k != '__type'}
    sp = e.get('softParticleParams')
    if isinstance(sp, dict): o['soft'] = {k: v for k, v in sp.items() if k != '__type'}
    o['fieldsPresent'] = sorted(k for k in e.keys() if k != '__type')
    return o

def system(path, v):
    ems = (v.get('complexEmitterDefinitionData') or []) + (v.get('simpleEmitterDefinitionData') or [])
    remap = [{'from': r['oldAsset'].lower(), 'to': r['newAsset'].lower()} for r in v.get('assetRemappingTable') or []]
    for r in remap: TEXS.add(r['to']) if r['to'].endswith('.tex') else None
    return {'path': path, 'name': v.get('particleName'), 'flags': v.get('flags'), 'visibilityRadius': v.get('visibilityRadius'), 'buildUpTime': v.get('buildUpTime'),
            'soundPersistent': v.get('soundPersistentDefault'), 'soundOnCreate': v.get('soundOnCreateDefault'), 'remap': remap, 'emitters': [emitter(e) for e in ems]}

out = {'format': 'aram3d-vfxdef@1', 'note': '原版 VfxSystemDefinitionData 解析结果（Riot 数据，只在本机，不进 git）', 'structures': {}, 'systems': {}}
raw_all = {}
for sid, s in STRUCT.items():
    rr, props, systems = skin_info(s['skin'])
    ev = anim_events(s['anim'], s['clips'])
    rr_by_hash = {fnv(k) if not k.startswith('{') else k: (k, v) for k, v in rr.items()}
    triggers = []
    for cn, c in ev.items():
        for e in c['events']:
            if e['type'] != 'particle' or not e.get('key'): continue
            k = e['key']; name, path = rr_by_hash.get(k if k.startswith('{') else fnv(k), (k, None))
            if path is None and k in rr: path = rr[k]
            e['key'] = name; e['system'] = path
    if s.get('deathKey'):
        triggers.append({'clip': 'Death_Base', 'type': 'particle', 'frame': 0, 't': 0, 'key': s['deathKey'], 'system': rr.get(s['deathKey']),
                         'note': '动作图里没有粒子事件；系统只在 ResourceResolver 里，按死亡瞬间（与 Audio_Death 同时）触发'})
    # 红方皮肤（*_Red）共用蓝方的系统，用系统里的 assetRemappingTable 换成红方贴图（remapRed）
    used = set()
    for cn, c in ev.items():
        for e in c['events']:
            if e.get('system'): used.add(e['system'])
    for t in triggers: used.add(t['system'])
    for p in sorted(used):
        if p in systems and p not in out['systems']:
            out['systems'][p] = system(p, systems[p]); raw_all[p] = systems[p]
    missing = [p for p in used if p not in systems]
    out['structures'][sid] = {'skin': s['skin'], 'skinName': (props or {}).get('championSkinName'), 'legacyDeathParticle': (props or {}).get('particleOverride_DeathParticle'),
                              'clips': ev, 'extraTriggers': triggers, 'remapRed': sid.endswith('chaos'), 'missingSystems': missing}

# ---------- M5 塔攻击：普攻 / 升温各档的蓄力、弹体、命中、锁定线 ----------
# 特效键 → 系统：皮肤 ResourceResolver（大乱斗 skin28/29；峡谷 skin32/35 只做核对，指向同一批 SRU_Order/SRU_Chaos 系统）
# 哪一发用哪个键：turret.bin 的 SpellObject TurretBasicAttack / 2 / 3 / 4（mMissileEffectKey / mMissileEffectPlayerKey / mHitEffectKey）+ CharacterRecord（extraAttacks、targetLaserEffects）
ATK_KEY = re.compile(r'^(Turret_BA|\{f118ff29\}|\{755c76df\})')
TB = binj('DATA/Characters/Turret/Turret.bin') or {}
spells = {}
for k, v in TB.items():
    if isinstance(v, dict) and v.get('__type') == 'SpellObject' and 'BasicAttack' in k:
        sp = v['mSpell']; mv = ((sp.get('mMissileSpec') or {}).get('movementComponent') or {})
        spells[k.split('/')[-1]] = {kk: sp.get(kk) for kk in ['mMissileEffectKey', 'mMissileEffectPlayerKey', 'mHitEffectKey', 'missileSpeed', 'castFrame', 'mAnimationName', 'mHitBoneName']}
        spells[k.split('/')[-1]].update({'startBone': mv.get('mStartBoneName'), 'targetHeightAugment': mv.get('mTargetHeightAugment'), 'offsetInitialTargetHeight': mv.get('mOffsetInitialTargetHeight')})
records = {}
for rn in ['HA_Outer', 'HA_Inhibitor', 'HA_Nexus', 'SR_Outer', 'SR_Inner', 'SR_Inhibitor', 'SR_Nexus', 'SR_NexusTurret']:
    r = TB.get('Characters/Turret/CharacterRecords/' + rn)
    if not r: continue
    tl = r.get('targetLaserEffects') or {}
    records[rn] = {'basicAttack': (r.get('basicAttack') or {}).get('mAttackName'), 'attackDelayCastOffsetPercent': (r.get('basicAttack') or {}).get('mAttackDelayCastOffsetPercent'),
                   'extraAttacks': [a.get('mAttackName') for a in r.get('extraAttacks') or []], 'hitFxScale': r.get('hitFxScale'),
                   'attackSpeed': (r.get('attackSpeedModifiable') or {}).get('baseValue'), 'heatResource': r.get('primaryAbilityResource'),
                   'laser': {kk: {'key': (vv or {}).get('effectKey'), 'bone': (vv or {}).get('boneName')} for kk, vv in tl.items() if kk != '__type'}}
out['turretAttack'] = {'spells': spells, 'records': records, 'skins': {}}
ATTACK = {'turret_order': ('Characters/Turret/Skins/Skin28', 'Order'), 'turret_chaos': ('Characters/Turret/Skins/Skin29', 'Chaos'),
          'sr_turret_order': ('Characters/Turret/Skins/Skin32', 'Order'), 'sr_turret_chaos': ('Characters/Turret/Skins/Skin35', 'Chaos')}
for sid, (skin, side) in ATTACK.items():
    if not os.path.exists(os.path.join(L.RAW, 'data/' + skin.lower() + '.bin')): continue  # 峡谷皮肤 bin 不在本机时跳过（ARAM3D_ALLOW_MAP11=1 拉过一次即可）
    rr, props, systems = skin_info(skin); keys = {}; miss = []
    for k, p in rr.items():
        if not ATK_KEY.match(k): continue
        if p not in systems: miss.append(p); continue
        if p not in out['systems']: out['systems'][p] = system(p, systems[p]); raw_all[p] = systems[p]
        # assetRemappingTable：系统本色（路径里的 SRU_Order / SRU_Chaos）与塔所属方不同才换贴图；skin28/29/32/35 都是同色，不换
        native = 'Order' if '/SRU_Order_' in p else 'Chaos' if '/SRU_Chaos_' in p else side
        keys[k] = {'system': p, 'remap': native != side}
    for lk in ['Yikes-Tower', 'Yikes-Champ', 'LaserSight_Beam_Disabled']:
        if lk not in rr: miss.append(lk + '（ResourceResolver 里没有这个键）')
    out['turretAttack']['skins'][sid] = {'skin': skin, 'skinName': (props or {}).get('championSkinName'), 'side': side, 'keys': keys, 'missing': miss}

# ---------- M5.3b 惩戒：Shared/Particles/SS_BaseSmite（基础惩戒命中特效）+ 打野宠物进化后的惩戒（Items/110x 的 110x_SmiteChild）+ 宠物进化（110x_SmiteUpgrade） ----------
# 来源：客户端 Shared/* 条目（Shared/Spells/SummonerSmite 同一批）不在任何有名字的 wad 文件里，取 CommunityDragon 对客户端 bin 的导出
# shared.cdtb.bin.json / items.cdtb.bin.json（tools/data/extract_summoners.py 下载到 assets_riot/raw/cdragon/）；系统和发射器按同一个 system() 解析。
# disabled 的发射器原样导出（runtime 跳过 disabled）。贴图从 Map12/Common 找不到时再找 Global / Map11（只补拉缺的文件）。
SMITE_SYS = {'smite_base': ('shared.cdtb.bin.json', 'Shared/Particles/SS_BaseSmite')}
for it in ('1101', '1102', '1103'):
    SMITE_SYS['smite_' + it] = ('items.cdtb.bin.json', 'Items/%s/Particles/%s_SmiteChild' % (it, it))
    SMITE_SYS['evolve_' + it] = ('items.cdtb.bin.json', 'Items/%s/Particles/%s_SmiteUpgrade' % (it, it))
_cd = {}
out['smite'] = {}
for key, (fn, path) in SMITE_SYS.items():
    fp = os.path.join(L.RAW, 'cdragon', fn)
    if not os.path.exists(fp): continue
    if fn not in _cd: _cd[fn] = json.load(open(fp))
    v = next((vv for kk, vv in _cd[fn].items() if kk.lower() == path.lower()), None)
    if not isinstance(v, dict): out['smite'][key] = {'system': path, 'missing': True}; continue
    out['systems'][path] = system(path, v); raw_all[path] = v
    out['smite'][key] = {'system': path, 'soundOnCreate': v.get('soundOnCreateDefault'), 'source': 'CommunityDragon ' + fn}
WADS_EXTRA = ['DATA/FINAL/Global.wad.client'.split('DATA/FINAL/')[-1]] + (['Maps/Shipping/Map11.wad.client'] if L.ALLOW_MAP11 else [])
_raw_get0 = raw_get
def raw_get(path, save_as=None):
    d = _raw_get0(path, save_as)
    if d is not None or not out.get('smite'): return d
    h = xxhash.xxh64_intdigest(path.lower()); dst = save_as or os.path.join(L.RAW, path.lower())
    if len(os.path.basename(dst)) > 200: dst = os.path.join(L.RAW, '_hashed', '%016x%s' % (h, os.path.splitext(path)[1].lower()))
    for w in WADS_EXTRA:
        try: rf, byh = L.wad(w)
        except Exception: continue
        if h in byh:
            d = wad_read(rf, byh[h]); os.makedirs(os.path.dirname(dst), exist_ok=True); open(dst, 'wb').write(d); return d
    return None

# ---------- 依赖资源：补拉 ----------
assets = {'tex': {}, 'scb': {}, 'skinned': []}
for p in sorted(TEXS):
    d = raw_get(p); assets['tex'][p] = bool(d)
for p in sorted(MESHES):
    d = raw_get(p); assets['scb'][p] = bool(d)
for skn, skl, anm in sorted(SKINNED):
    assets['skinned'].append({'skn': skn, 'skl': skl, 'anm': anm, 'ok': all(bool(raw_get(x)) for x in (skn, skl, anm) if x)})
out['assets'] = assets
json.dump(out, open(os.path.join(PUB, 'defs.json'), 'w'), indent=1)
json.dump(raw_all, open(os.path.join(L.META, '_vfxdef_structures_raw.json'), 'w'), indent=1, default=str)

# ---------- 报告 ----------
fields = collections.Counter(); nem = 0
for p, s in out['systems'].items():
    nem += len(s['emitters'])
    for e in s['emitters']: fields.update(e['fieldsPresent'])
rep = {'systems': {p.split('/')[-1]: len(s['emitters']) for p, s in out['systems'].items()}, 'emitters': nem, 'fields': fields.most_common(),
       'tex': [sum(assets['tex'].values()), len(assets['tex'])], 'scb': [sum(assets['scb'].values()), len(assets['scb'])], 'skinned': [sum(x['ok'] for x in assets['skinned']), len(assets['skinned'])],
       'missingTex': [p for p, ok in assets['tex'].items() if not ok], 'missingScb': [p for p, ok in assets['scb'].items() if not ok], 'missingSkinned': [x for x in assets['skinned'] if not x['ok']]}
json.dump(rep, open(os.path.join(PUB, 'report.json'), 'w'), indent=1)
print(json.dumps(rep, indent=1, ensure_ascii=False))
