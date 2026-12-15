"""原版 VfxSystemDefinitionData → 运行时 JSON 的解析函数（与 vfx_def.py 同一套字段，抽出来给英雄特效 vfx_champ.py 用；
vfx_def.py 仍用它自己的副本，行为一致）。依赖资源路径收集在 TEXS / MESHES / SKINNED。"""
TEXS = set(); MESHES = set(); SKINNED = set()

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
         'TextureFlipU', 'TextureFlipV', 'uvScale', 'colorRenderFlags', 'disabled', 'stencilMode', 'stencilRef', 'renderPhaseOverride']

def emitter(e):
    o = {'name': e.get('emitterName'), 'tex': tex(e.get('texture'))}
    for k in TIMING + FLAGS:
        if k in e: o[k] = e[k]
    for k in VALUE_FIELDS:
        if k in e: o[k] = val(e[k])
    if e.get('particleColorTexture'): o['colorTex'] = tex(e['particleColorTexture'])
    if e.get('emissionMeshName'): o['emissionMeshName'] = e['emissionMeshName'].lower(); MESHES.add(o['emissionMeshName'])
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
    fc = e.get('fieldCollectionDefinition')
    if isinstance(fc, dict):
        o['fields'] = {k: [{kk: (val(vv) if isinstance(vv, dict) else vv) for kk, vv in x.items()} for x in v] for k, v in fc.items() if isinstance(v, list)}
    cp = e.get('childParticleSetDefinition')
    if isinstance(cp, dict):  # 子系统：childrenIdentifiers[].effectKey（同一皮肤 ResourceResolver 的键）
        o['children'] = {'ids': [{k: v for k, v in (x or {}).items() if k != '__type'} for x in cp.get('childrenIdentifiers') or []], 'probabilities': cp.get('childrenProbability'), 'type': cp.get('__type'),
                         **{k: v for k, v in cp.items() if k not in ('childrenIdentifiers', 'childrenProbability', '__type')}}
    sp = e.get('softParticleParams')
    if isinstance(sp, dict): o['soft'] = {k: v for k, v in sp.items() if k != '__type'}
    o['fieldsPresent'] = sorted(k for k in e.keys() if k != '__type')
    return o

def system(path, v):
    ems = (v.get('complexEmitterDefinitionData') or []) + (v.get('simpleEmitterDefinitionData') or [])
    remap = [{'from': r['oldAsset'].lower(), 'to': r['newAsset'].lower()} for r in v.get('assetRemappingTable') or []]
    for r in remap: TEXS.add(r['to']) if r['to'].endswith('.tex') else None
    return {'path': path, 'name': v.get('particleName'), 'flags': v.get('flags'), 'visibilityRadius': v.get('visibilityRadius'), 'buildUpTime': v.get('buildUpTime'),
            'soundPersistent': v.get('soundPersistentDefault'), 'soundOnCreate': v.get('soundOnCreateDefault'), 'remap': remap,
            'scaleDynamicallyWithAttachedBone': v.get('scaleDynamicallyWithAttachedBone'), 'transform': v.get('transform'), 'emitters': [emitter(e) for e in ems]}
