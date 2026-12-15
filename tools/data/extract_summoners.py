"""M5.3b 召唤师技能 + 打野宠物物品数值提取（不进 git 的输出）。
输入：
  - Shared/Spells/SummonerSmite 等召唤师技能定义：客户端 Shared/* 条目不在任何有名字的 wad 文件里（map11/map12/common.bin 都没有），
    取 CommunityDragon 对客户端 bin 的导出 shared.cdtb.bin.json（与 M5.3 CharacterRecord 用的是同一来源）；
  - Items/1101/1102/1103（打野宠物蛋）：CommunityDragon items.cdtb.bin.json；
  - 惩戒图标：Global.wad assets/spells/icons2d/summoner_smite.dds（原版 DDS，PIL 解码成 png，不改像素）；
    宠物进化后的惩戒图标 data/spells/icons2d/110x_smite.dds 在已索引的 wad 里找不到，取 CommunityDragon 同路径 png（客户端原图转码）；
  - 中文名/说明：Data Dragon zh_CN summoner.json / item.json。
输出：assets_riot/public/riot/rules/summoners.json；assets_riot/public/riot/hud/summoners/*.png
用法: CDTB_HASHES_DIR=research/riot_cdn research/.venv/bin/python tools/data/extract_summoners.py [ddragon 版本=16.22.1]"""
import os, sys, json, urllib.request, io
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
sys.path.insert(0, os.path.join(ROOT, 'tools/fetch'))
RAW = os.path.join(ROOT, 'assets_riot/raw'); PUB = os.path.join(ROOT, 'assets_riot/public/riot')
CD = os.path.join(RAW, 'cdragon'); os.makedirs(CD, exist_ok=True)
ARGS = [a for a in sys.argv[1:] if a != 'ext']; EXT = 'ext' in sys.argv[1:]  # gap 召唤师技能 B0：ext 模式只读本机缓存、只写 .gap_assets（见文件末尾 ext 段说明）
VER = ARGS[0] if ARGS else '16.22.1'
UA = {'User-Agent': 'aram3d-local-fan-project/0.1'}
def dl(url, dst):
    if os.path.exists(dst): return dst
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r: d = r.read()
    os.makedirs(os.path.dirname(dst), exist_ok=True); open(dst, 'wb').write(d); return dst
CDB = 'https://raw.communitydragon.org/latest/game/data'
shared = json.load(open(dl(f'{CDB}/shared.cdtb.bin.json', os.path.join(CD, 'shared.cdtb.bin.json'))))
items = json.load(open(dl(f'{CDB}/items.cdtb.bin.json', os.path.join(CD, 'items.cdtb.bin.json'))))

def first(v):
    return v[0] if isinstance(v, list) and v else v
def dvals(arr):
    out = {}
    for e in arr or []:
        if 'mName' in e: out[e['mName']] = e.get('mValue', 0.0) if 'mValue' in e else (e.get('mValues', [0.0])[0] if e.get('mValues') else 0.0)
    return out
STAT = {1: 'armor', 2: 'ad', 6: 'mr', 12: 'hp'}   # mStat 编号（CDragon/cdtb 约定：0=AP 缺省, 1=护甲, 2=攻击力, 6=魔抗, 12=生命）；mStatFormula 2 = bonus
def calc(c):
    o = {'parts': []}
    for p in c.get('mFormulaParts', []):
        t = p.get('__type')
        if t == 'ByCharLevelInterpolationCalculationPart': o['parts'].append({'byLevelInterp': [p.get('mStartValue', 0), p.get('mEndValue', 0)]})
        elif t == 'StatByCoefficientCalculationPart': o['parts'].append({'stat': STAT.get(p.get('mStat', 0), 'ap'), 'bonus': p.get('mStatFormula') == 2, 'coef': round(p.get('mCoefficient', 0), 6)})
        elif t == 'ByCharLevelBreakpointsCalculationPart': o['parts'].append({'byLevelBreakpoints': {'level1': p.get('mLevel1Value', 0), 'perLevel': p.get('mInitialBonusPerLevel', 0), 'breakpoints': [[b.get('mLevel'), b.get('mBonusPerLevelAtAndAfter', 0)] + ([b['mAdditionalBonusAtThisLevel']] if 'mAdditionalBonusAtThisLevel' in b else []) for b in p.get('mBreakpoints', [])]}})  # gap B3b：第 3 项 = 该级一次性加值（传送升级后冷却）
        else: o['parts'].append({'raw': t})
    return o

def fnv1a(t):
    h = 0x811c9dc5
    for c in t.lower().encode(): h = ((h ^ c) * 0x01000193) & 0xffffffff
    return '{%08x}' % h
# 单位标签名（bin 里存的是 FNV-1a 哈希，cdtb 认不出的显示成 {xxxxxxxx}）：用 Map11 CharacterRecord 的 unitTagsString 里出现过的名字反查
_TAGS = set()
try:
    for r in json.load(open(os.path.join(PUB, 'rules/map11.json')))['units'].values():
        for t in (r.get('tags') or '').split('|'): _TAGS.add(t.strip())
except Exception: pass
_TAGS |= {'Monster_Epic', 'Monster_Medium', 'Monster_Large', 'Monster_Small', 'Minion', 'Champion'}
TAGH = {fnv1a(t): t for t in _TAGS if t}
def tagname(t): return TAGH.get(t.lower(), t)

def spell(name):
    s = shared[f'Shared/Spells/{name}']; m = s['mSpell']
    dv = {}
    for e in m.get('DataValues', []) or m.get('mDataValues', []):
        n = e.get('name') or e.get('mName')
        if n: dv[n] = round(first(e.get('values') or e.get('mValues') or [0.0]), 6)
    tf = (m.get('TargetingForgivenessDefinitions') or [{}])[0]
    return {
        'path': f'Shared/Spells/{name}', 'source': 'CommunityDragon shared.cdtb.bin.json（客户端 bin 导出）',
        'cooldown': first(m.get('cooldownTime')), 'maxAmmo': first(m.get('mMaxAmmo')), 'ammoRechargeTime': first(m.get('mAmmoRechargeTime')),
        'castRange': first(m.get('castRange')), 'castRadius': first(m.get('castRadius')), 'castRangeUseBoundingBoxes': bool(m.get('castRangeUseBoundingBoxes')),
        'castFrame': m.get('castFrame'), 'forgivenessRange': tf.get('ForgivenessRange'), 'cooldownNotAffectedByCDR': bool(m.get('mCooldownNotAffectedByCDR')),
        'canCastWhileDisabled': bool(m.get('canCastWhileDisabled')), 'requiredUnitTags': [tagname(t) for t in (m.get('mRequiredUnitTags') or {}).get('mObjectTagList', [])], 'requiredUnitTagsRaw': (m.get('mRequiredUnitTags') or {}).get('mObjectTagList', []),
        'affectsTypeFlags': m.get('mAffectsTypeFlags'), 'spellTags': m.get('mSpellTags', []), 'gameModes': (m.get('mPlatformSpellInfo') or {}).get('mGameModes', []),
        'passives': [p.get('mBuff') for p in m.get('mSpellPassives', [])], 'iconName': first(m.get('mImgIconName')),
        'dataValues': dv, 'calculations': {k: calc(v) for k, v in (m.get('mSpellCalculations') or {}).items()},
    }

if EXT:
    # ---------- gap 召唤师技能 B0：ext 模式 ----------
    # 只读本机缓存（assets_riot/raw/cdragon/shared.cdtb.bin.json、ddragon zh_CN summoner.json），不联网、不改 assets_riot（主工作区共用），
    # 输出 .gap_assets/public/riot/rules/summoners_ext.json（不进 git）。惩戒仍由默认模式写 rules/summoners.json，这里不碰。
    # 额外字段（bin 原字段 → 本文件键）：mEffectAmount → effectAmount（下标 0 起，每项取 1 级值）；castRangeDisplayOverride → displayRange；
    #   missileSpeed / mLineWidth → missileSpeed / lineWidth；mTargetingTypeData.__type → targeting；cantCastWhileRooted；
    #   {f9c2333e} = CooldownTimeModeOverride、{b08bc498} = AmmoRechargeTimeModeOverride（字段名哈希 FNV-1a 小写反查命中，见 B0 README）→ modeOverrides.cooldown / ammoRechargeTime：{游戏模式: 值}；
    #   mPlatformSpellInfo.mGameModes → gameModes（技能在哪些模式开放）。
    if not os.path.exists(os.path.join(CD, 'shared.cdtb.bin.json')): sys.exit('ext 模式只读本机缓存：缺 ' + os.path.join(CD, 'shared.cdtb.bin.json'))
    EXT_SPELLS = ['SummonerFlash', 'SummonerDot', 'SummonerHeal', 'SummonerBarrier', 'SummonerBoost', 'SummonerExhaust', 'SummonerHaste', 'SummonerSnowball', 'SummonerTeleport']  # gap B3b：+ 传送
    EXT_SUB = ['SummonerSnowball_TargetMarked', 'SnowballFollowupCast', 'S12_SummonerTeleportUpgrade']   # 雪球命中后的二段技能（B4 用）；传送 10 分钟升级后（B3b 用）
    MO = {'{f9c2333e}': 'cooldown', '{b08bc498}': 'ammoRechargeTime'}
    def ext_spell(name):
        r = spell(name); m = shared[f'Shared/Spells/{name}']['mSpell']
        r['effectAmount'] = [first(e.get('value')) if e.get('value') else None for e in m.get('mEffectAmount', [])]
        while r['effectAmount'] and r['effectAmount'][-1] is None: r['effectAmount'].pop()
        r['displayRange'] = first(m.get('castRangeDisplayOverride')); r['missileSpeed'] = m.get('missileSpeed'); r['lineWidth'] = m.get('mLineWidth')
        r['targeting'] = (m.get('mTargetingTypeData') or {}).get('__type'); r['cantCastWhileRooted'] = bool(m.get('cantCastWhileRooted'))
        r['modeOverrides'] = {MO[k]: {mode: first(v.get('value')) for mode, v in m[k].items()} for k in MO if k in m}
        r['iconFile'] = r.pop('iconName', None)
        return r
    ext = {'_note': 'gap 召唤师技能 B0：tools/data/extract_summoners.py ext 生成；数值全部是客户端 bin 读数（CommunityDragon shared.cdtb.bin.json 本机缓存），非 wad 读数在 config/summoners.json', 'spells': {}, 'sub': {}}
    for n in EXT_SPELLS: ext['spells'][n] = ext_spell(n)
    for n in EXT_SUB: ext['sub'][n] = ext_spell(n)
    try:
        sj = json.load(open(os.path.join(PUB, f'ddragon/{VER}/data/zh_CN/summoner.json')))['data']
        for k, sp in ext['spells'].items():
            d = sj.get(k)
            if d: sp['zh'] = {'name': d['name'], 'description': d['description'], 'modes': d.get('modes'), 'key': d.get('key')}
    except Exception as e: print('本机 ddragon summoner.json 读不到', e)
    GAP = os.path.join(ROOT, '.gap_assets/public/riot')
    for k, sp in ext['spells'].items():
        f = (sp.get('iconFile') or '').lower().replace('.dds', '.png')
        if f and os.path.exists(os.path.join(GAP, 'hud/summoners', f)): sp['icons'] = {'base': {'png': f'/riot/hud/summoners/{f}', 'source': '原版 wad data/spells/icons2d/' + f.replace('.png', '.dds') + '（tools/data/fetch_summoner_icons.py）'}}
    os.makedirs(os.path.join(GAP, 'rules'), exist_ok=True); dst = os.path.join(GAP, 'rules/summoners_ext.json')
    json.dump(ext, open(dst, 'w'), ensure_ascii=False, indent=1); print('->', dst)
    for k, sp in ext['spells'].items(): print(k, sp['cooldown'], sp['castRange'], sp['displayRange'], sp['effectAmount'], sp['modeOverrides'], 'ARAM' in sp['gameModes'], 'CLASSIC' in sp['gameModes'], sp['dataValues'], sp.get('zh', {}).get('name'), bool(sp.get('icons')))
    sys.exit(0)

out = {'_note': 'M5.3b tools/data/extract_summoners.py 生成；数值全部是客户端 bin 读数（CommunityDragon 导出），非 wad 读数在 config/summoners.json', 'spells': {}, 'jungleItems': {}}
out['spells']['SummonerSmite'] = spell('SummonerSmite')
for p in ('SS_BaseSmite', 'SS_DogSmite'):
    v = shared.get(f'Shared/Particles/{p}')
    if v: out['spells']['SummonerSmite'].setdefault('particles', {})[p] = {'soundOnCreate': v.get('soundOnCreateDefault'), 'emitters': len(v.get('complexEmitterDefinitionData', []))}

ddi = {}
try: ddi = json.load(open(os.path.join(PUB, f'ddragon/{VER}/data/zh_CN/item.json')))['data']
except Exception: pass
for iid in ('1101', '1102', '1103'):
    v = items[f'Items/{iid}']
    parts = {k: f'Items/{iid}/Particles/{k2}' for k, k2 in (('smiteChild', f'{iid}_SmiteChild'), ('smiteUpgrade', f'{iid}_SmiteUpgrade'))}
    out['jungleItems'][iid] = {
        'path': f'Items/{iid}', 'source': 'CommunityDragon items.cdtb.bin.json', 'price': v.get('price'), 'requiredSpell': v.get('mRequiredSpellName'),
        'sellBackModifier': v.get('sellBackModifier'), 'dataValues': {k: round(x, 6) for k, x in dvals(v.get('mDataValues')).items()},
        'modeOverride': {m: dvals(o.get('DataValues')) for m, o in (v.get('DataValuesModeOverride') or {}).items()},
        'zh': (ddi.get(iid) or {}).get('name'), 'icon': f'/riot/ddragon/{VER}/img/item/{iid}.png',
        'particles': {k: next((kk for kk in items if kk.lower() == p.lower()), None) for k, p in parts.items()},
        'evolveSound': (next((vv for kk, vv in items.items() if kk.lower() == parts['smiteUpgrade'].lower()), {}) or {}).get('soundOnCreateDefault'),
    }

# 中文名 / 说明（Data Dragon）
try:
    sj = json.load(open(dl(f'https://ddragon.leagueoflegends.com/cdn/{VER}/data/zh_CN/summoner.json', os.path.join(PUB, f'ddragon/{VER}/data/zh_CN/summoner.json'))))['data']
    for k, s in out['spells'].items():
        d = sj.get(k)
        if d: s['zh'] = {'name': d['name'], 'description': d['description'], 'modes': d.get('modes'), 'key': d.get('key')}
except Exception as e: print('ddragon summoner.json 拿不到', e)
# 物品图标（Data Dragon 原图，HUD 显示宠物蛋）
for iid in out['jungleItems']:
    try: dl(f'https://ddragon.leagueoflegends.com/cdn/{VER}/img/item/{iid}.png', os.path.join(PUB, f'ddragon/{VER}/img/item/{iid}.png'))
    except Exception as e: print('物品图标拿不到', iid, e)

# 惩戒图标
from PIL import Image
HUD = os.path.join(PUB, 'hud/summoners'); os.makedirs(HUD, exist_ok=True)
icons = {}
try:
    import fetch_m0_lib as L
    os.environ.setdefault('CDTB_HASHES_DIR', os.path.join(ROOT, 'research/riot_cdn'))
    L.get('assets/spells/icons2d/summoner_smite.dds', ['Global.wad.client'])
except Exception as e: print('wad 拉取失败', e)
src = os.path.join(RAW, 'assets/spells/icons2d/summoner_smite.dds')
if os.path.exists(src):
    Image.open(src).convert('RGBA').save(os.path.join(HUD, 'summoner_smite.png')); icons['base'] = {'png': '/riot/hud/summoners/summoner_smite.png', 'source': 'Global.wad assets/spells/icons2d/summoner_smite.dds'}
for k, f in (('1101', '1101_smite'), ('1102', '1102_smite'), ('1103', '1103_smite'), ('avatar1', 'avatarsmite_firstupgrade')):
    dst = os.path.join(HUD, f + '.png')
    try:
        dl(f'https://raw.communitydragon.org/latest/game/data/spells/icons2d/{f}.png', dst)
        icons[k] = {'png': f'/riot/hud/summoners/{f}.png', 'source': f'CommunityDragon game/data/spells/icons2d/{f}.png（客户端 {f}.dds 转码；该文件不在已索引的 wad 里）'}
    except Exception as e: print('图标拿不到', f, e)
out['spells']['SummonerSmite']['icons'] = icons

dst = os.path.join(PUB, 'rules/summoners.json'); json.dump(out, open(dst, 'w'), ensure_ascii=False, indent=1)
print('->', dst); print(json.dumps(out['spells']['SummonerSmite']['dataValues'], ensure_ascii=False)); print({k: (v['price'], v['dataValues'].get('Breakpoint1'), v['dataValues'].get('TotalCounters'), v['zh']) for k, v in out['jungleItems'].items()}); print(icons.keys())
