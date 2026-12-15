#!/usr/bin/env python3
"""vfx/faithful 审计：25 英雄 × P/Q/W/E/R/普攻弹道/普攻命中/身上 buff 的技能特效「还原度」。

数据源（全部本地、只读）：
  - champFx.MAP（tools/audit/dump_champfx_map.ts 导出，含每行注释）：每个技能槽实际播放的原版特效键；
  - assets_riot/public/riot/vfx/champions/defs.json：champions.<英雄>.keys / keysRed（skin0 / 红方皮肤 ResourceResolver）、转换后的系统；
  - assets_riot/raw/_meta/_vfxdef_champions_raw.json：同一份 bin 的完整读数（转换前，字段不丢）；
  - assets_riot/public/riot/vfx/champions/assets.json：已转换的贴图 / 网格；
  - 字段语义与运行时支持度：FIELD 表（来源：LTK meta-wiki VfxEmitterDefinitionData 文档 + src/render/vfx/runtime.ts 实现，逐项人工核对）。
分类：
  A 原版还原          所有键都解析到原版系统，系统里没有「忽略 / 错误」的高影响字段，触发时机来自数据（法术数据 / 动作事件）；
  B 贴图原版但逻辑简化 有原版系统，但触发 / 位置 / 时长是推断，或系统里有运行时不支持的字段、缺资源、原版键没播；
  C 自制 / 缺失        这个槽没有任何原版系统在播（MAP 为空或键解析不到）。
用法：python3 tools/audit/vfx_fidelity.py [--out 目录] [--before]   （--before：按 b0fb5e9 运行时的支持度打分，对照用）
输出：audit.md / audit.json / windwall_fields.md / windwall_fields.csv / shared_gaps.md
"""
import json, os, re, subprocess, sys, collections, csv, argparse

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, 'assets_riot/raw/_meta/_vfxdef_champions_raw.json')
DEFS = os.path.join(ROOT, 'assets_riot/public/riot/vfx/champions/defs.json')
ASSETS = os.path.join(ROOT, 'assets_riot/public/riot/vfx/champions/assets.json')
CHAMPS = ['Annie', 'Ashe', 'Ezreal', 'Darius', 'Malphite', 'Garen', 'Yasuo', 'Lux', 'Jinx', 'MasterYi', 'Teemo', 'XinZhao', 'Ahri', 'Thresh', 'Vayne',
          'LeeSin', 'Zed', 'Katarina', 'Braum', 'Morgana', 'Caitlyn', 'Sejuani', 'Amumu', 'Soraka', 'Lucian']
CN = {'Annie': '安妮', 'Ashe': '艾希', 'Ezreal': '伊泽瑞尔', 'Darius': '德莱厄斯', 'Malphite': '墨菲特', 'Garen': '盖伦', 'Yasuo': '亚索', 'Lux': '拉克丝', 'Jinx': '金克丝',
      'MasterYi': '易', 'Teemo': '提莫', 'XinZhao': '赵信', 'Ahri': '阿狸', 'Thresh': '锤石', 'Vayne': '薇恩', 'LeeSin': '李青', 'Zed': '劫', 'Katarina': '卡特琳娜',
      'Braum': '布隆', 'Morgana': '莫甘娜', 'Caitlyn': '凯特琳', 'Sejuani': '瑟庄妮', 'Amumu': '阿木木', 'Soraka': '索拉卡', 'Lucian': '卢锡安'}
SLOTS = ['P', 'Q', 'W', 'E', 'R', 'ATK', 'HIT', 'BUFF']
SLOT_CN = {'P': '被动/待机', 'Q': 'Q', 'W': 'W', 'E': 'E', 'R': 'R', 'ATK': '普攻弹道/出手', 'HIT': '普攻命中', 'BUFF': '身上 buff'}

# ---------------- 字段支持度 ----------------
# 原始 bin 字段名 → (修后状态, 修前(b0fb5e9)状态, 影响权重, 运行时实现说明)
# 状态：支持 / 部分 / 忽略 / 错误 / 不适用。权重：画面影响（3 高 / 1.5 中 / 0.5 低 / 0 无）。
S, P_, I, E_, NA = '支持', '部分', '忽略', '错误', '不适用'
FIELD = {
    'rate': (S, S, 0, 'curve(rate, 发射器归一化年龄) × 画质密度'), 'particleLifetime': (S, S, 0, 'birth() 抽取，-1 = 跟发射器同生共死'),
    'lifetime': (S, S, 0, '从系统开始算的结束时刻（≤ timeBeforeFirstEmission 时当持续时长）'), 'timeBeforeFirstEmission': (S, S, 0, '发射器开始时刻'),
    'isSingleParticle': (S, S, 0, '只发一次（rate 个）'), 'emitterName': (NA, NA, 0, '名字'), 'texture': (S, S, 0, '主贴图（assetRemappingTable 换皮）'),
    'birthScale0': (S, S, 0, 'birth() 抽取'), 'scale0': (S, S, 0, '按粒子归一化年龄的曲线，与出生值相乘'), 'isUniformScale': (S, S, 0, '只用 x 分量'),
    'blendMode': (S, S, 0, '0/4 叠加（4 = c·a + dst）、1 透明、3 alpha 测试；2 减法另列'),
    'Color': (S, S, 0, '寿命曲线 × birthColor'), 'birthColor': (S, S, 0, 'birth() 抽取'), 'pass': (S, S, 0, 'renderOrder = 20 + pass'),
    'particleLinger': (S, P_, 0, 'VFXF：发射器结束后按 particleLingerType（438471a）；修前一律「停止时刻 + L」'),
    'particleLingerType': (S, I, 1.5, '0 截到出生起 L、1/2 当前年龄 + L（不延长原寿命，推断）'), 'emitterLinger': (S, E_, 1.5, '系统年龄（438471a）；修前从 stop() 算'),
    'bindWeight': (S, S, 0, '跟随移动发射器的比例（跟随型系统）'), 'primitive': (S, S, 0, '见图元表'), 'SpawnShape': (S, S, 0, '见形状表'),
    'birthRotation0': (S, P_, 0, 'Euler Z→X→Y；相机面片只取 X（7a9f0f6）'), 'birthRotationalVelocity0': (S, P_, 0, '同上'),
    'miscRenderFlags': (S, S, 0, 'bit0 DisableZBuffer = 关深度测试（LTK 文档确认，原 README 记为推断）；bit1/bit2 不影响画面'),
    'birthVelocity': (S, S, 0, 'birth() 抽取，按形状 / 发射器朝向转'), 'EmitterPosition': (S, P_, 0, 'VFXF：概率表按粒子抽（522d8cd）；修前只取常量/曲线'),
    'particleColorTexture': (S, P_, 0, '按 colorLookUp 坐标乘；有溶解 / 网格+mult 时丢弃、面片+mult 按 mult UV（5ae8fce）'),
    'importance': (P_, P_, 0.5, '不按画质档实例化（最高画质下只有 4 Very High 在 EffectsQuality 低档被剔除；我们等同最高档）'),
    'texDiv': (S, S, 0, 'flipbook 格子'), 'numFrames': (S, S, 0, 'flipbook 帧数'), 'birthDrag': (S, S, 0, '速度按 1 − drag·dt 衰减'),
    'isLocalOrientation': (S, S, 0, '粒子朝向跟发射器'), 'alphaRef': (S, S, 0, 'alpha 小于 ref/255 丢弃'),
    'isRandomStartFrame': (S, P_, 0, '与 UV 出生随机共用随机数（650447b）'), 'FlexShapeDefinition': (NA, NA, 0, '技能动态参数缩放；我们没有 DynamicParameterData 输入（等同缺省 1）'),
    'disableBackfaceCull': (S, S, 0, '运行时一律双面'), 'birthUvScrollRate': (S, P_, 0, 'birth()，随机与 UV 共用（650447b）'),
    'textureMult': (S, S, 0, '第二层贴图乘（偏移 / 滚动 / texDivMult）'), 'isGroundLayer': (P_, P_, 0.5, '贴地 +1（推断）'),
    'alphaErosionDefinition': (S, S, 0, '溶解：drive 曲线 + feather + 通道'), 'meshRenderFlags': (NA, NA, 0, 'bit0 只对蒙皮网格强制写深度'),
    'particleIsLocalOrientation': (S, S, 0, '跟随发射器当前朝向'), 'colorLookUpTypeY': (P_, P_, 0.3, '3 = 出生随机；0/1/2 与 scales/offsets 只部分实现（V 缺省 0.5，文档为 1）'),
    'worldAcceleration': (S, P_, 0, 'VFXF：积分值、按粒子年龄取曲线、不受阻力（aa5f396）；修前取 0 时刻值加进速度、被阻力衰减'),
    'birthUVOffset': (S, P_, 0, 'birth()，随机与 UV 共用'), 'isDirectionOriented': (S, E_, 0, '速度朝向；VFXF 修好 directionVelocityScale NaN（fb807d7）'),
    'useNavmeshMask': (I, I, 0.5, '不按导航网格裁剪'), 'depthBiasFactors': (I, I, 0.3, '没有深度偏移'),
    'birthOrbitalVelocity': (S, I, 1.5, 'VFXF：绕发射器原点公转（383f619，合成顺序推断）'), 'uvMode': (P_, I, 1.5, 'VFXF：2 LockAlpha（9992191）；1 屏幕空间、3/4/5 局部空间未做'),
    'isRotationEnabled': (NA, NA, 0, '文档：不管它都旋转'), 'disabled': (S, S, 0, '跳过'), 'colorLookUpScales': (P_, P_, 0.3, '只用 Y'),
    'uvScale': (S, S, 0, '格内 UV 缩放'), 'directionVelocityScale': (S, E_, 1.5, 'VFXF：{c} 取值、max(MinScale, 速度×Scale)（fb807d7）；修前 NaN → 粒子不画'),
    'reflectionDefinition': (P_, I, 1.5, 'VFXF：fresnel 边缘项（d7b68c6，线性叠加推断）；reflectionMap 环境反射未做'),
    'particleUVScrollRate': (P_, P_, 0.5, '当前值 × 年龄近似（应为积分）'), 'softParticleParams': (I, I, 0.5, '没有软粒子（与地面 / 模型相交处不淡出）'),
    'startFrame': (S, S, 0, '起始帧'), 'texAddressModeBase': (I, I, 1.0, '一律 repeat（clamp / mirror 未做）'),
    'paletteDefinition': (I, I, 3.0, '转换器 vfx_parse.py 丢了该字段，29 张调色板贴图也没转换（运行时着色器已有 palette 分支）'),
    'colorLookUpOffsets': (P_, P_, 0.3, '只用 Y'), 'fieldCollectionDefinition': (P_, P_, 1.5, '只做 fieldDrag；加速度 / 噪声 / 轨道 / 吸引场忽略'),
    'rotation0': (I, I, 1.5, '寿命旋转曲线未做'), 'censorModulateValue': (NA, NA, 0, '和谐版本色'), 'colorRenderFlags': (NA, NA, 0, '色盲模式'),
    'frameRate': (S, S, 0, 'flipbook 播放速度'), 'directionVelocityMinScale': (S, I, 0.5, 'VFXF（fb807d7）'), 'uvRotation': (I, I, 1.0, 'UV 旋转未做'),
    'Filtering': (I, I, 0.3, '未做'), 'Linger': (I, I, 1.0, 'Linger 替换曲线未做'), 'emitterUvScrollRate': (S, S, 0, '发射器 UV 滚动'),
    'distortionDefinition': (P_, P_, 0.5, '屏幕扭曲：强度 / 法线贴图近似'), 'birthAcceleration': (S, S, 0, 'birth()'),
    'colorLookUpTypeX': (I, I, 0.5, '只按 Y 取'), 'uvScrollClamp': (S, S, 0, '夹到 [-1,1]'), 'childParticleSetDefinition': (P_, P_, 1.5, '只在跟随型系统里起子系统'),
    'stencilRef': (I, I, 0.3, '没有模板'), 'stencilMode': (I, I, 0.3, '没有模板'), 'isFollowingTerrain': (S, S, 0, '贴地形'),
    'hasPostRotateOrientation': (I, I, 0.5, '未做'), 'postRotateOrientationAxis': (I, I, 0.5, '未做'), 'birthFrameRate': (P_, P_, 0.3, '只取常量'),
    'rateByVelocityFunction': (I, I, 1.0, '按速度发射未做'), 'drag': (I, I, 1.0, '寿命阻力曲线未做'), 'falloffTexture': (I, I, 1.0, '衰减贴图未做'),
    'TextureFlipV': (S, S, 0, '格内翻转'), 'TextureFlipU': (S, S, 0, '格内翻转'), 'velocity': (I, I, 1.5, '寿命速度曲线未做'),
    'birthUvRotateRate': (I, I, 1.0, 'UV 旋转未做'), 'particleUVRotateRate': (I, I, 1.0, 'UV 旋转未做'), 'timeActiveDuringPeriod': (I, I, 1.5, '周期发射门未做'),
    'period': (I, I, 1.5, '周期发射门未做'), 'materialOverrideDefinitions': (I, I, 2.0, '材质替换未做'), 'acceleration': (I, I, 1.0, '寿命加速度曲线未做'),
    'isTexturePixelated': (S, I, 0.3, 'VFXF：点采样（3837f55）'), 'LegacySimple': (I, I, 0.5, '简单发射器的 legacy 字段未转换'), 'sliceTechniqueRange': (I, I, 0.5, '未做'),
    '{cb13aff1}': (I, I, 0.3, '未命名字段'), 'ParticlesShareRandomValue': (I, I, 0.5, '未做'), 'doesCastShadow': (I, I, 0.3, '没有粒子阴影'),
    'useEmissionMeshNormalForBirth': (I, I, 0.5, '未做'), 'modulationFactor': (S, S, 0, '颜色乘子'), 'emissionMeshScale': (S, S, 0, '发射网格缩放'),
    'emissionMeshName': (S, S, 0, '在网格顶点上出生'), 'translationOverride': (I, I, 0.5, '未做'), 'ChanceToNotExist': (I, I, 0.5, '未做（总是存在）'),
    'IsEmitterSpace': (I, I, 0.5, '未做'), 'offsetLifetimeScaling': (I, I, 0.3, '未做'), 'Audio': (I, I, 0.3, '发射器音频未做'),
    'flexScaleBirthScale': (NA, NA, 0, '动态参数'), 'uvTransformCenter': (I, I, 0.3, '未做'), 'HasVariableStartTime': (I, I, 0.3, '未做'),
}
PRIM = {  # 图元 → (修后, 修前, 权重, 说明)
    None: (S, S, 0, '缺省 = 相机面片'), 'VfxPrimitiveCameraQuad': (S, S, 0, '广告牌'), 'VfxPrimitiveCameraUnitQuad': (P_, P_, 0.5, '按普通相机面片画'),
    'VfxPrimitiveArbitraryQuad': (S, E_, 1.5, 'VFXF：UV 两轴互换（ddc16c1）'), 'VfxPrimitiveMesh': (S, S, 0, '.scb 网格 / 蒙皮网格'),
    'VfxPrimitiveAttachedMesh': (S, S, 0, '叠单位模型 / 挂 .scb'), 'VfxPrimitiveRay': (S, S, 0, '射线'), 'VfxPrimitiveBeam': (P_, P_, 0.5, '光束条带近似'),
    'VfxPrimitiveCameraTrail': (P_, P_, 0.5, '条带拖尾近似'), 'VfxPrimitiveArbitraryTrail': (P_, P_, 1.0, '按相机朝向条带画（近似）'),
    'VfxPrimitivePlanarProjection': (I, I, 3.0, '贴地投影未做（落成普通面片）'),
}
SHAPE = {
    None: (S, S, 0, '点'), 'VfxShapeLegacy': (S, S, 0, 'emitOffset + 旋转'), '{ee39916f}': (S, S, 0, '点（emitOffset vec3）'),
    'VfxShapeBox': (S, E_, 1.0, 'VFXF：半边长 + 表面/内部按文档（e7e4c84）；修前 ±Size/2、不分表面/内部'),
    'VfxShapeCylinder': (S, P_, 0.5, 'VFXF：按文档（e7e4c84）；修前速度只在 flags&1 时转'), 'VfxShapeSphere': (S, P_, 0.5, 'VFXF：按文档（e7e4c84）；修前方向分布不同'),
}
BEFORE = False
CODE_LITERALS = []
BUFFISH = re.compile(r'buf|debuff|_mark|stun|slow|root|shield', re.I)
SKINISH = re.compile(r'skin\d|recall|dance|taunt|joke|laugh|death', re.I)


def st(t):
    return t[1] if BEFORE else t[0]


def emitter_issues(e):
    """一个原始发射器 → [(字段, 状态, 权重, 说明)]（只列 部分 / 忽略 / 错误）"""
    out = []
    for f, v in e.items():
        if f == '__type' or v is None:
            continue
        if f == 'primitive':
            t = PRIM.get((v or {}).get('__type'), (I, I, 2.0, '未知图元'))
            key = 'primitive:' + str((v or {}).get('__type'))
        elif f == 'SpawnShape':
            t = SHAPE.get((v or {}).get('__type'), (P_, P_, 0.5, '未知形状'))
            key = 'SpawnShape:' + str((v or {}).get('__type'))
        elif f == 'blendMode' and v == 2:
            t = (P_, P_, 1.0, 'blendMode 2（减法）在世界粒子里按叠加画'); key = 'blendMode:2'
        elif f == 'uvMode':
            t = ((S, I, 1.5, 'LockAlpha（9992191）') if v == 2 else (I, I, 1.0, f'uvMode {v} 未做')); key = f'uvMode:{v}'
        elif f == 'importance':
            continue  # 最高画质：不影响
        else:
            t = FIELD.get(f, (I, I, 0.5, '运行时未引用（未逐项核实）')); key = f
        s = st(t)
        if s in (P_, I, E_):
            out.append((key, s, t[2], t[3]))
    return out


def main():
    global BEFORE
    ap = argparse.ArgumentParser(); ap.add_argument('--out', default='/workspace/share/aram3d/M5/skill_vfx_faithful/audit'); ap.add_argument('--before', action='store_true')
    a = ap.parse_args(); BEFORE = a.before; os.makedirs(a.out, exist_ok=True)
    raw = json.load(open(RAW)); defs = json.load(open(DEFS)); assets = json.load(open(ASSETS))
    texs = set(assets['tex']); meshes = set(assets['mesh'])
    dump = json.loads(subprocess.check_output(['npx', 'tsx', 'tools/audit/dump_champfx_map.ts'], cwd=ROOT))
    MAP, COM = dump['MAP'], dump['comments']
    src = open(os.path.join(ROOT, 'src/render/champFx.ts')).read().split('\n')
    end = next(i for i, l in enumerate(src) if l.startswith('};'))
    global CODE_LITERALS
    CODE_LITERALS = sorted(set(re.findall(r"'([A-Z][A-Za-z]+_[A-Za-z0-9_]+)'", '\n'.join(src[end + 1:]))))

    def keys_of(champ):
        return defs['champions'][champ].get('keys', {})

    def resolve(champ, s):
        ks = keys_of(champ); low = s.lower()
        if s in ks:
            return [s]
        return sorted(k for k in ks if k.lower().startswith(low))

    def strings(o):
        if isinstance(o, str):
            yield o
        elif isinstance(o, dict):
            for k, v in o.items():
                if k in ('bone', 'at'):
                    continue
                yield from strings(v)
        elif isinstance(o, list):
            for v in o:
                yield from strings(v)

    def systems_tree(champ, path, seen):
        """系统 + 子系统（childParticleSetDefinition 的 effectKey 在同一英雄键表里解析）"""
        if path in seen or path not in raw:
            return
        seen.add(path); yield path
        for e in (raw[path].get('complexEmitterDefinitionData') or []) + (raw[path].get('simpleEmitterDefinitionData') or []):
            cp = e.get('childParticleSetDefinition') or {}
            for cid in cp.get('childrenIdentifiers') or []:
                k = (cid or {}).get('effectKey')
                p = keys_of(champ).get(k) if k else None
                if p:
                    yield from systems_tree(champ, p, seen)

    TAG = re.compile(r'_(P|Q|W|E|R|BA|I|Idle|Passive)(\d|_|$)', re.I)

    def slot_tag(k):
        m = TAG.search(k[len(k.split('_')[0]):] if '_' in k else k)
        if not m:
            return None
        t = m.group(1).upper()
        return {'BA': 'ATK', 'I': 'P', 'IDLE': 'P', 'PASSIVE': 'P'}.get(t, t)

    entries = []
    for champ in CHAMPS:
        m = MAP[champ]; com = COM.get(champ, {}); ch = defs['champions'][champ]
        slot_keys = {s: set() for s in SLOTS}; slot_src = {s: [] for s in SLOTS}
        for mk, mv in m.items():
            if mk in ('idle',):
                if mv is True:
                    for it in ch.get('idle') or []:
                        slot_keys['P'].add(it['key'])
                    slot_src['P'].append('idle: skin0 idleParticlesEffects（数据）')
                continue
            target = {'passive': 'P', 'Q': 'Q', 'W': 'W', 'E': 'E', 'R': 'R', 'buff': 'BUFF'}.get(mk)
            for s in strings(mv):
                for k in resolve(champ, s):
                    if mk == 'attack':
                        tgt = 'HIT' if (isinstance(mv, dict) and mv.get('hit') == s) else 'ATK'
                    else:
                        tgt = target
                    if not tgt:
                        continue
                    slot_keys[tgt].add(k)
                    if tgt == 'BUFF':
                        t2 = slot_tag(k)
                        if t2 in ('Q', 'W', 'E', 'R', 'P'):
                            slot_keys[t2].add(k)
            c = com.get(mk, '')
            if c:
                tgts = ['ATK', 'HIT'] if mk == 'attack' else [target] if target else []
                for t in tgts:
                    slot_src[t].append(f'{mk}: {c}')
        # champFx 里 MAP 之外直接写死的键（如 Thresh_W_Shield、Morgana_R_Beam），按键名的槽标记归槽
        for lit in CODE_LITERALS:
            if not lit.startswith(champ + '_'):
                continue
            for k in resolve(champ, lit):
                t = slot_tag(k)
                if t in slot_keys:
                    slot_keys[t].add(k)
                    if f'代码直写 {lit}' not in slot_src[t]:
                        slot_src[t].append(f'代码直写 {lit}')
        mapped_all = set().union(*slot_keys.values())
        # 原版键表里属于该槽、但 champFx 没播的键（排除皮肤 / 表情 / 回城等无槽标记的键）
        unplayed = {s: [] for s in SLOTS}
        for k in keys_of(champ):
            t = slot_tag(k)
            if t and t in unplayed and k not in mapped_all:
                unplayed[t].append(k)
        for slot in SLOTS:
            keys = sorted(slot_keys[slot]); paths = []
            seen = set()
            for k in keys:
                p = keys_of(champ).get(k)
                if p:
                    paths.extend(systems_tree(champ, p, seen))
            issues = collections.Counter(); iss_w = {}; n_em = 0; miss = set(); notes = {}
            for p in paths:
                for e in (raw[p].get('complexEmitterDefinitionData') or []) + (raw[p].get('simpleEmitterDefinitionData') or []):
                    if e.get('disabled'):
                        continue
                    n_em += 1
                    for f, s_, w, note in emitter_issues(e):
                        issues[(f, s_)] += 1; iss_w[(f, s_)] = w; notes[f] = note
                    t = (e.get('texture') or '').lower()
                    if t and t not in texs:
                        miss.add(t)
                    pm = ((e.get('primitive') or {}).get('mMesh') or {}).get('mSimpleMeshName')
                    if pm and pm.lower() not in meshes:
                        miss.add(pm.lower())
            src = ' / '.join(slot_src[slot])
            logic = bool(re.search(r'推断|模拟没有|没有.*事件|近似|自制|补一发|不播|按键名|脚本', src))
            issue_score = sum(iss_w[k] * n / max(1, n_em) for k, n in issues.items())
            high = [k for k in issues if iss_w[k] >= 1.5]
            up = sorted(unplayed[slot]) if slot != 'BUFF' else sorted(k for k in keys_of(champ) if k not in mapped_all and BUFFISH.search(k) and not SKINISH.search(k))
            if not paths and not up:
                cls = 'N'  # 原版键表里也没有这个槽的特效：不适用
            elif not paths:
                cls = 'C'
            elif logic or high or miss or (len(up) >= 3):
                cls = 'B'
            else:
                cls = 'A'
            score = 0 if cls == 'N' else (100 + min(20, len(up))) if cls == 'C' else round(10 * logic + 4 * issue_score + 5 * len(miss) + min(10, len(up)), 1)
            entries.append({'champ': champ, 'slot': slot, 'class': cls, 'score': score, 'keys': keys, 'systems': [p.split('/')[-1] for p in paths],
                            'emitters': n_em, 'issues': [{'field': f, 'status': s_, 'emitters': n, 'weight': iss_w[(f, s_)], 'note': notes.get(f, '')} for (f, s_), n in issues.most_common()],
                            'missingAssets': sorted(miss), 'unplayedKeys': up, 'source': src, 'logicInferred': logic,
                            'hasRedSkin': bool(ch.get('keysRed')) and any(ch['keysRed'].get(k) != keys_of(champ).get(k) for k in keys)})
    json.dump({'before': BEFORE, 'entries': entries}, open(os.path.join(a.out, 'audit_before.json' if BEFORE else 'audit.json'), 'w'), ensure_ascii=False, indent=1)
    if BEFORE:
        print('before written'); return
    affected(a.out, entries, raw, defs)
    write_md(a.out, entries, raw, defs)
    shared_gaps(a.out, entries)
    windwall(a.out, raw, defs)


CLS_CN = {'A': '原版还原', 'B': '贴图原版但逻辑简化', 'C': '自制/缺失', 'N': '不适用'}


def write_md(out, entries, raw, defs):
    allE = entries; entries = [e for e in entries if e['class'] != 'N']; na = [e for e in allE if e['class'] == 'N']
    cnt = collections.Counter(e['class'] for e in entries)
    L = ['# 25 英雄技能特效还原度审计（vfx/faithful 修后运行时）', '',
         '生成：`python3 tools/audit/vfx_fidelity.py`（只读：champFx.MAP + defs.json + raw bin 读数 + assets.json；字段支持度表见脚本 FIELD/PRIM/SHAPE）。', '',
         f'共 {len(allE)} 项（25 英雄 × 8 槽），其中 {len(na)} 项不适用（原版键表里也没有该槽特效：' + '、'.join(f"{CN[e['champ']]} {SLOT_CN[e['slot']]}" for e in na) + '）。',
         f'其余 {len(entries)} 项：A 原版还原 {cnt["A"]} / B 贴图原版但逻辑简化 {cnt["B"]} / C 自制或缺失 {cnt["C"]}。', '',
         '分类规则：A = 所有键都解析到原版系统、系统里没有高影响（权重 ≥1.5）的未支持字段、触发来自数据；B = 有原版系统但触发/位置/时长为推断（champFx 注释）、或有高影响未支持字段、缺资源、该槽有 ≥3 个原版键没播；C = 该槽没有任何原版系统在播。',
         '分数（越大差得越远）：C = 100 + 未播原版键数；其余 = 10×逻辑推断 + 4×Σ(字段权重×受影响发射器占比) + 5×缺资源数 + 未播原版键数（上限 10）。', '',
         '## 按差距排序', '', '| # | 英雄 | 槽 | 分类 | 分数 | 系统数/发射器 | 主要缺口（材料类型） | 证据 |', '|---|---|---|---|---|---|---|---|']
    srt = sorted(entries, key=lambda e: -e['score'])
    for i, e in enumerate(srt, 1):
        gaps = []
        if e['class'] == 'C':
            gaps.append('逻辑：没有原版系统在播')
        if e['logicInferred']:
            gaps.append('逻辑：触发/位置/时长推断')
        for it in e['issues'][:4]:
            if it['weight'] >= 1:
                gaps.append(f"{it['field']}（{it['status']}，{it['emitters']} 发射器）")
        if e['missingAssets']:
            gaps.append(f"缺资源 {len(e['missingAssets'])}（贴图/mesh）")
        if e['unplayedKeys']:
            gaps.append(f"未播原版键 {len(e['unplayedKeys'])}：{', '.join(e['unplayedKeys'][:4])}{'…' if len(e['unplayedKeys']) > 4 else ''}")
        ev = (e['source'] or '（MAP 无注释）').replace('|', '/')
        L.append(f"| {i} | {CN[e['champ']]} {e['champ']} | {SLOT_CN[e['slot']]} | {CLS_CN[e['class']]} | {e['score']} | {len(e['systems'])}/{e['emitters']} | {'；'.join(gaps) or '—'} | {ev[:160]} |")
    L += ['', '## 需要牵手找视频素材', '',
          '只列需要原版画面才能定的项（C 类全部、B 类里触发/位置/时长是推断的）。镜头：默认俯视（LoL 默认相机高度，施法者居中）；时长：从施法前 0.5 秒到特效完全消失。皮肤：默认皮肤；该槽有红方专用系统时再要一段红色方（对局里敌方视角或 Skin1）。', '',
          '| # | 英雄 | 技能 | 皮肤 | 镜头 | 时长 | 要看的细节 |', '|---|---|---|---|---|---|---|']
    vid = [e for e in srt if e['class'] == 'C' or e['logicInferred']]
    for i, e in enumerate(vid, 1):
        dur = '6–10 秒' if e['slot'] == 'R' else '3–5 秒' if e['slot'] in ('ATK', 'HIT') else '4–8 秒'
        skin = '默认 + 红方' if e['hasRedSkin'] else '默认'
        what = '原版是否有特效、出现时机、挂点' if e['class'] == 'C' else '触发时机、出现位置/挂点、持续多久、怎么收尾'
        if e['unplayedKeys']:
            what += f"；这些原版系统何时出现：{', '.join(e['unplayedKeys'][:5])}"
        L.append(f"| {i} | {CN[e['champ']]} | {SLOT_CN[e['slot']]} | {skin} | 默认俯视，命中/落点要拍到 | {dur} | {what} |")
    L += ['', '## 逐项明细', '']
    for e in entries:
        L.append(f"### {CN[e['champ']]} {e['champ']} · {SLOT_CN[e['slot']]} — {CLS_CN[e['class']]}（{e['score']}）")
        L.append(f"- 键：{', '.join(e['keys']) or '—'}")
        L.append(f"- 系统（含子系统）：{', '.join(e['systems']) or '—'}；发射器 {e['emitters']}")
        L.append(f"- 触发来源（champFx 注释）：{e['source'] or '—'}")
        if e['issues']:
            L.append('- 运行时未完全支持的字段：' + '；'.join(f"{it['field']} {it['status']}×{it['emitters']}" for it in e['issues']))
        if e['missingAssets']:
            L.append('- 缺资源：' + ', '.join(e['missingAssets']))
        if e['unplayedKeys']:
            L.append('- 原版键表里属于该槽但没播：' + ', '.join(e['unplayedKeys']))
        L.append('')
    open(os.path.join(out, 'audit.md'), 'w').write('\n'.join(L))
    print('audit.md', cnt)


NOTE = ('口径说明（b0fb5e9..HEAD 共 19 个提交）：下表 13 行 = 改了 vfx/runtime.ts 的运行时提交（其余 6 个：录屏脚本 6263122 / 939a5b5、审计工具 ebda6ae / e1a5a8c、'
        '只改 champFx 亚索 W 的 ba1e1db / bdae043，不在表内）。13 行里 3837f55 只影响 25 英雄中的亚索（W），其余 12 个会改其他英雄的画面。'
        '这 12 个里，提交说明标「共用运行时缺陷」的是 6 个（fb807d7、7a9f0f6、ddc16c1、438471a、aa5f396、e7e4c84），'
        '另外 6 个（9992191、522d8cd、650447b、383f619、d7b68c6、5ae8fce）没标缺陷，是「补上原来忽略的字段 / 语义」，同样会改其他英雄。'
        '之前口头说的「7 个共用修复」= 6 个标缺陷 + 650447b（UV 随机），口径偏窄，会漏掉另外 5 个同样影响其他英雄的提交；准确口径以本表为准。'
        '`?vfxf=0` 关掉上述全部运行时变化（含 ba1e1db / bdae043 的亚索 W 新做法）。')
FIXES = [  # 本分支每个运行时提交 → 判定「这个发射器的画面会变」的条件（原始 bin 字段）
    ('9992191 uvMode 2 LockAlpha', lambda e, p: e.get('uvMode') == 2),
    ('fb807d7 directionVelocityScale（NaN）/ MinScale', lambda e, p: 'directionVelocityScale' in e),
    ('522d8cd EmitterPosition 概率表', lambda e, p: bool(((e.get('EmitterPosition') or {}).get('dynamics') or {}).get('probabilityTables'))),
    ('650447b UV 出生随机共用', lambda e, p: any(((e.get(f) or {}).get('dynamics') or {}).get('probabilityTables') for f in ('birthUVOffset', 'birthUvScrollRate')) or (e.get('isRandomStartFrame') and e.get('colorLookUpTypeY') == 3)),
    ('383f619 birthOrbitalVelocity', lambda e, p: 'birthOrbitalVelocity' in e),
    ('7a9f0f6 相机面片滚转只取 X', lambda e, p: (p in (None, 'VfxPrimitiveCameraQuad', 'VfxPrimitiveCameraUnitQuad')) and not e.get('isDirectionOriented') and any(abs(x) > 1e-6 for f in ('birthRotation0', 'birthRotationalVelocity0') for x in (((e.get(f) or {}).get('constantValue') or [0, 0, 0])[1:3] if isinstance((e.get(f) or {}).get('constantValue'), list) else []))),
    ('3837f55 isTexturePixelated', lambda e, p: bool(e.get('isTexturePixelated'))),
    ('ddc16c1 ArbitraryQuad UV', lambda e, p: p == 'VfxPrimitiveArbitraryQuad'),
    ('438471a emitterLinger / particleLingerType', lambda e, p: 'emitterLinger' in e or 'particleLinger' in e),
    ('d7b68c6 reflection fresnel', lambda e, p: bool(e.get('reflectionDefinition')) and p in ('VfxPrimitiveMesh', 'VfxPrimitiveAttachedMesh') and any((e['reflectionDefinition'].get('fresnelColor') or [0])) ),
    ('aa5f396 worldAcceleration 积分', lambda e, p: 'worldAcceleration' in e),
    ('5ae8fce particleColorTexture 丢弃 / mult UV', lambda e, p: bool(e.get('particleColorTexture')) and (bool(e.get('alphaErosionDefinition')) or bool((e.get('textureMult') or {}).get('textureMult')))),
    ('e7e4c84 盒子 / 圆柱 / 球形状', lambda e, p: (e.get('SpawnShape') or {}).get('__type') in ('VfxShapeBox', 'VfxShapeCylinder', 'VfxShapeSphere') or (((e.get('SpawnShape') or {}).get('__type') == 'VfxShapeLegacy') and 'birthAcceleration' in e and (e.get('SpawnShape') or {}).get('emitRotationAngles'))),
]


def affected(out, entries, raw, defs):
    seen = {}
    for en in entries:
        for sysn in en['systems']:
            seen.setdefault(sysn, set()).add((en['champ'], en['slot']))
    path_of = {p.split('/')[-1]: p for p in raw}
    L = ['# 本分支各运行时提交影响到的英雄 / 技能槽（只统计 25 英雄 champFx 已接的系统）', '', '判定：该槽播放的系统（含子系统）里有满足条件的发射器 = 画面会变。条件见 tools/audit/vfx_fidelity.py 的 FIXES。', '',
         NOTE, '',
         '| 提交 | 涉及发射器 | 涉及英雄数 | 英雄（槽） |', '|---|---|---|---|']
    for name, pred in FIXES:
        champs = collections.defaultdict(set); n = 0
        for sysn, users in seen.items():
            p = path_of.get(sysn)
            if not p:
                continue
            for e in (raw[p].get('complexEmitterDefinitionData') or []) + (raw[p].get('simpleEmitterDefinitionData') or []):
                try:
                    hit = pred(e, (e.get('primitive') or {}).get('__type'))
                except Exception:
                    hit = False
                if hit:
                    n += 1
                    for c, sl in users:
                        champs[c].add(SLOT_CN[sl])
        L.append(f"| {name} | {n} | {len(champs)} | {'；'.join(f'{CN[c]}（' + '、'.join(sorted(v)) + '）' for c, v in sorted(champs.items(), key=lambda kv: CHAMPS.index(kv[0])))} |")
    open(os.path.join(out, 'affected_by_fix.md'), 'w').write('\n'.join(L))
    print('affected_by_fix.md')


HOURS = {  # 共用运行时缺口 → (估时小时, 说明)
    'paletteDefinition': (3, '转换器补 paletteDefinition + 转 29 张调色板贴图（需从 wad 取 .tex）+ 着色器已有分支对齐文档'),
    'primitive:VfxPrimitivePlanarProjection': (4, '贴地投影图元（投到地形）'),
    'materialOverrideDefinitions': (4, '材质替换（换单位材质 / 子网格）'),
    'fieldCollectionDefinition': (4, '力场：加速度 / 噪声 / 轨道 / 吸引'),
    'rotation0': (1, '寿命旋转曲线'), 'velocity': (1.5, '寿命速度曲线'), 'drag': (1, '寿命阻力曲线'), 'acceleration': (1, '寿命加速度曲线'),
    'period': (1, '周期发射门 period / timeActiveDuringPeriod'), 'timeActiveDuringPeriod': (0, '同上'),
    'childParticleSetDefinition': (3, '静止系统也起子系统'), 'uvRotation': (1.5, 'UV 旋转（uvRotation / birthUvRotateRate / particleUVRotateRate）'),
    'birthUvRotateRate': (0, '同上'), 'particleUVRotateRate': (0, '同上'), 'texAddressModeBase': (1, 'clamp / mirror / border 寻址'),
    'softParticleParams': (3, '软粒子（需要深度贴图）'), 'falloffTexture': (2, '衰减贴图'), 'Linger': (2, 'Linger 替换曲线'),
    'rateByVelocityFunction': (1.5, '按速度发射'), 'SpawnShape:VfxShapeBox': (1, '盒子形状按文档（半边长 + 表面概率）'),
    'SpawnShape:VfxShapeCylinder': (0.5, '圆柱按文档'), 'SpawnShape:VfxShapeSphere': (0.5, '球按文档'),
    'reflectionDefinition': (3, 'reflectionMap 环境反射；fresnel 公式需原版画面核对'), 'uvMode:1': (2, '屏幕空间 UV'), 'uvMode:3': (2, '局部空间 UV'),
    'primitive:VfxPrimitiveArbitraryTrail': (3, '任意朝向拖尾'), 'primitive:VfxPrimitiveCameraTrail': (2, '拖尾按文档（宽度 / UV / 切线）'),
    'primitive:VfxPrimitiveBeam': (2, '光束按文档（mBeam 字段）'), 'blendMode:2': (1, '世界粒子减法混合（需原版画面核对）'),
    'particleUVScrollRate': (0.5, '积分 + 裸常量 = 固定偏移'), 'colorLookUpTypeX': (1, '颜色查找 X/Y 类型、scale/offset、缺省 V=1'),
    'useNavmeshMask': (2, '导航网格裁剪'), 'distortionDefinition': (2, '扭曲按文档'),
}


def shared_gaps(out, entries):
    agg = collections.defaultdict(lambda: {'emitters': 0, 'champs': set(), 'status': '', 'weight': 0, 'note': ''})
    for e in entries:
        for it in e['issues']:
            g = agg[it['field']]; g['emitters'] += it['emitters']; g['champs'].add(e['champ']); g['status'] = it['status']; g['weight'] = it['weight']; g['note'] = it['note']
    rows = sorted(agg.items(), key=lambda kv: -(kv[1]['weight'] * kv[1]['emitters']))
    L = ['# 共用运行时缺口（25 英雄已接系统里仍未完全支持的字段，修后运行时）', '', '发射器数按「槽 × 系统」累计（同一系统被两个槽引用会算两次）。估时为单人实现 + 自测，不含原版画面核对。', '',
         '| 字段/图元 | 状态 | 影响权重 | 涉及发射器 | 涉及英雄数 | 估时(h) | 说明 | 英雄 |', '|---|---|---|---|---|---|---|---|']
    tot = 0
    for f, g in rows:
        if g['weight'] < 0.5:
            continue
        h = HOURS.get(f, (None, ''))
        if h[0]:
            tot += h[0]
        L.append(f"| {f} | {g['status']} | {g['weight']} | {g['emitters']} | {len(g['champs'])} | {h[0] if h[0] is not None else '未估'} | {(h[1] or g['note']).replace('|', '/')} | {', '.join(sorted(CN[c] for c in g['champs']))} |")
    L += ['', f'合计（已估项）约 {tot} 小时。']
    open(os.path.join(out, 'shared_gaps.md'), 'w').write('\n'.join(L))
    print('shared_gaps.md', len(rows))


def flat(v, depth=0):
    if isinstance(v, dict):
        t = v.get('__type', '')
        if 'constantValue' in v or 'dynamics' in v:
            s = f"c={json.dumps(v.get('constantValue'))}"
            d = v.get('dynamics') or {}
            if d.get('times') is not None:
                s += f" t={json.dumps(d['times'])} v={json.dumps(d.get('values'))}"
            if d.get('probabilityTables'):
                s += ' rnd=' + json.dumps([[p.get('keyTimes'), p.get('keyValues')] if p else None for p in d['probabilityTables']])
            return s
        return '{' + ', '.join(f'{k}: {flat(x, depth + 1)}' for k, x in v.items() if k != '__type') + '}' + (f' <{t}>' if t else '')
    return json.dumps(v, ensure_ascii=False)


def windwall(out, raw, defs):
    sy = [p for p in raw if re.search(r'yasuo.*w_windwall', p, re.I)]
    rows = []
    for p in sorted(sy):
        s = raw[p]
        for f in ('soundOnCreateDefault', 'soundPersistentDefault', 'flags', 'particleName', 'visibilityRadius', 'buildUpTime', 'transform'):
            if f in s:
                rows.append((p.split('/')[-1], '(系统)', f, flat(s[f]), '系统字段', '支持' if f.startswith('sound') else '不适用' if f != 'transform' else '忽略', 'bin读数'))
        for i, e in enumerate((s.get('complexEmitterDefinitionData') or []) + (s.get('simpleEmitterDefinitionData') or [])):
            for f, v in e.items():
                if f in ('__type',):
                    continue
                if f == 'primitive':
                    t = PRIM.get((v or {}).get('__type'), (I, I, 0, '?'))
                elif f == 'SpawnShape':
                    t = SHAPE.get((v or {}).get('__type'), (P_, P_, 0, '?'))
                elif f == 'uvMode':
                    t = (S, I, 0, 'LockAlpha（9992191）') if v == 2 else (I, I, 0, f'uvMode {v} 未做')
                elif f == 'importance':
                    t = (S, S, 0, f'importance {v}：最高画质下实例化（文档：低画质档才剔除 0/1/5）')
                elif f == 'blendMode' and v == 2:
                    t = (P_, P_, 0, 'blendMode 2（减法）在世界粒子里按叠加画')
                else:
                    t = FIELD.get(f, (I, I, 0, '运行时未引用'))
                fk = f + (':' + str((v or {}).get('__type')) if f in ('primitive', 'SpawnShape') else f':{v}' if f in ('uvMode', 'blendMode') else '')
                rows.append((p.split('/')[-1], f'{i} {e.get("emitterName")}', fk, flat(v)[:300], t[3], f'{t[1]}→{t[0]}' if t[0] != t[1] else t[0], 'bin读数'))
    with open(os.path.join(out, 'windwall_fields.csv'), 'w', newline='') as fh:
        w = csv.writer(fh); w.writerow(['系统', '发射器', '字段', 'bin读数', '运行时实现', '状态(修前→修后)', '来源']); w.writerows(rows)
    # 汇总：每个字段一行
    agg = collections.OrderedDict()
    for r in rows:
        a = agg.setdefault(r[2], {'n': 0, 'vals': [], 'impl': r[4], 'st': r[5]})
        a['n'] += 1
        if r[3] not in a['vals'] and len(a['vals']) < 3:
            a['vals'].append(r[3])
    L = ['# 亚索 W 风墙：bin 字段逐项对照（全部 windwall 系统）', '',
         f'系统 {len(sy)} 个：' + ', '.join(p.split('/')[-1] for p in sorted(sy)), '',
         '逐发射器明细见 windwall_fields.csv（每行 = 系统 × 发射器 × 字段，bin读数原样）。下表每个字段一行，bin读数列最多列 3 个不同值。', '',
         '| 字段 | 出现次数 | bin读数（示例） | 运行时实现 | 状态（修前→修后） | 来源 |', '|---|---|---|---|---|---|']
    for f, a in agg.items():
        L.append(f"| {f} | {a['n']} | {' ／ '.join(x.replace('|', '/')[:120] for x in a['vals'])} | {a['impl'].replace('|', '/')} | {a['st']} | bin读数 |")
    open(os.path.join(out, 'windwall_fields.md'), 'w').write('\n'.join(L))
    print('windwall rows', len(rows), 'fields', len(agg))


if __name__ == '__main__':
    main()
