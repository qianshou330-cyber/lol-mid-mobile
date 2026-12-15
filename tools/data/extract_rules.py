"""M2 规则数据提取（数值全部来自 Riot 数据，不手填）：
  - 本地 map12.bin（M1 已拉）：ARAM 模式常量、死亡时间、经验曲线、兵营/小兵成长、复活点
  - CommunityDragon 原始 bin JSON（raw.communitydragon.org，缓存到 assets_riot/raw/cdragon/）：小兵/塔/水晶/血包 CharacterRecord、英雄技能 SpellDataResource
  - config/spells.json 里引用的原版特效贴图（skins/base/particles/*.png，CDragon 已从 .tex 转 png）
输出（不进 git）：assets_riot/public/riot/rules/map12.json、rules/champions/<id>.json、vfx/<champ>/<file>.png
用法: research/.venv/bin/python tools/data/extract_rules.py"""
import os, sys, json, urllib.request
from cdtb.binfile import BinFile
ROOT = os.path.join(os.path.dirname(__file__), '../..')
RAW = os.path.join(ROOT, 'assets_riot/raw'); CD = os.path.join(RAW, 'cdragon'); OUT = os.path.join(ROOT, 'assets_riot/public/riot')
os.makedirs(CD, exist_ok=True); os.makedirs(os.path.join(OUT, 'rules/champions'), exist_ok=True)
CDR = 'https://raw.communitydragon.org/latest/game/'
UA = {'User-Agent': 'aram3d-local-fan-project/0.1'}
def fetch(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r: return r.read()

def cdragon(path, cache):
    dst = os.path.join(CD, cache)
    if not os.path.exists(dst):
        try:
            data = fetch(CDR + path)
        except Exception as e: print('  CDragon 拿不到', path, e); return None
        open(dst, 'wb').write(data)
    return open(dst, 'rb').read()

def mf(r, k, d=0.0):
    v = r.get(k); return v.get('baseValue', d) if isinstance(v, dict) else d

def record_stats(r):
    ba = r.get('basicAttack') or {}
    return {'hp': mf(r, 'baseHPModifiable'), 'hpRegen': mf(r, 'baseStaticHPRegenModifiable'), 'ad': mf(r, 'baseDamageModifiable'),
            'armor': mf(r, 'baseArmorModifiable'), 'mr': mf(r, 'baseMR'), 'moveSpeed': mf(r, 'baseMoveSpeedModifiable'),
            'range': mf(r, 'attackRangeModifiable'), 'attackSpeed': mf(r, 'attackSpeedModifiable', 0.625) or 0.625,
            'attackSpeedRatio': mf(r, 'attackSpeedRatioModifiable', 0.625) or 0.625,
            'attackTotalTime': ba.get('mAttackTotalTime'), 'attackCastTime': ba.get('mAttackCastTime'), 'attackCastOffset': ba.get('mAttackDelayCastOffsetPercent', 0.0),
            'gold': r.get('goldGivenOnDeath', 0.0), 'xp': r.get('expGivenOnDeath', 0.0),
            'radius': r.get('overrideGameplayCollisionRadius', r.get('pathfindingCollisionRadius', 50.0)), 'healthBarHeight': r.get('healthBarHeight', 100.0),
            'selectionHeight': r.get('selectionHeight', 100.0), 'tags': r.get('unitTagsString', '')}

def char_records(char):
    b = cdragon(f'data/characters/{char}/{char}.bin.json', f'{char}.bin.json')
    return json.loads(b) if b else {}

# ---------------- 地图 / 模式 ----------------
d = BinFile(open(os.path.join(RAW, 'data/maps/shipping/map12/map12.bin'), 'rb')).to_serializable()
mode = d['Maps/Shipping/Map12/Modes/ARAM']
consts = {}
for g in d[mode['mGameModeConstants']]['mGroups'].values():
    for n, x in (g.get('mConstants') or {}).items():
        if 'mValue' in x: consts[n] = x['mValue']
bar = d['{2bb5fd67}']  # ARAM 兵营配置（10 份 BarracksConfig 里 4 份同参：首波 50s、间隔 25s、成长 40s，取其一）
MT = {4: 'melee', 5: 'ranged', 6: 'siege', 7: 'super'}
barracks = {k: v for k, v in bar.items() if k not in ('units', '__type')}
barracks['units'] = []
for u in bar['units']:
    wb = u.get('WaveBehavior', {}); e = {'type': MT.get(u['MinionType'], str(u['MinionType'])), 'behavior': wb.get('__type'), 'upgrade': {k: v for k, v in (u.get('MinionUpgradeStats') or {}).items() if not k.startswith('{') and k != '__type'}}
    if 'SpawnCount' in wb: e['count'] = wb['SpawnCount']
    if 'SpawnCountPerInhibitorDown' in wb: e['perInhibitorDown'] = wb['SpawnCountPerInhibitorDown']
    if 'behaviors' in wb: e['timed'] = [{'start': b.get('StartTimeSecs', 0), 'counts': b['Behavior'].get('SpawnCountsByWave', [])} for b in wb['behaviors']]
    barracks['units'].append(e)
kill = d[mode['Configs'][1]]  # 击杀赏金配置 {9f30b8a6}
rules = {
    'source': 'map12.bin Modes/ARAM + CommunityDragon CharacterRecord',
    'constants': {k: consts[k] for k in ['ai_StartingGold', 'ai_AmbientGoldAmount', 'ai_AmbientGoldInterval', 'mission_AmbientGoldStartTime', 'ai_AmbientXPAmount', 'ai_AmbientXPInterval',
                  'ai_ExpRadius2', 'ai_GoldRadius2', 'dr_UnitToHero', 'dr_UnitToBuilding', 'dr_HeroToBuilding', 'dr_HeroToHero', 'dr_HeroToUnit', 'dr_BuildingToHero', 'dr_BuildingToUnit',
                  'gcd_AttackMinDelay', 'gcd_AttackMaxDelay', 'bar_MaxHP', 'ai_MinionTargetingHeroBoost', 'sp_RegenRadius'] if k in consts},
    'killGold': {'base': kill.get('BaseGold', [300])[0], 'firstBlood': kill.get('FirstBloodBonus', 0), 'assistWindow': kill.get('AssistDurationOverride', 10)},
    'deathTimes': d[mode['mDeathTimes']], 'xpCurve': d[mode['mExperienceCurveData']],
    'respawn': d[mode['DefaultRespawnPoints']]['RespawnPoints'], 'barracks': barracks, 'units': {},
}
for char, recs in [('ha_orderminionmelee', 0), ('ha_orderminionranged', 0), ('ha_orderminionsiege', 0), ('ha_orderminionsuper', 0), ('turret', 0), ('inhibitor', 0), ('nexus', 0), ('ha_ap_healthrelic', 0)]:
    for k, v in char_records(char).items():
        if isinstance(v, dict) and v.get('__type') == 'CharacterRecord':
            rules['units'][k] = record_stats(v)
json.dump(rules, open(os.path.join(OUT, 'rules/map12.json'), 'w'), indent=1)
print('rules/map12.json units', len(rules['units']))

# ---------------- 英雄 ----------------
champs = json.load(open(os.path.join(ROOT, 'config/champions.json'), encoding='utf-8'))['champions']
spells_cfg = json.load(open(os.path.join(ROOT, 'config/spells.json'), encoding='utf-8')) if os.path.exists(os.path.join(ROOT, 'config/spells.json')) else {}
def arr(s, k):
    v = s.get(k); return v if isinstance(v, list) else (v.get('values') if isinstance(v, dict) else None)
for ch in champs:
    cid = ch['id']; low = cid.lower(); recs = char_records(low)
    root = recs.get(f'Characters/{cid}/CharacterRecords/Root') or next((v for k, v in recs.items() if k.endswith('/CharacterRecords/Root')), None)
    if not root: print('  缺英雄记录', cid); continue
    out = {'id': cid, 'record': record_stats(root), 'spells': {}}
    for slot, sp in zip('QWER', root.get('spells', [])):
        obj = recs.get(sp, {}); s = obj.get('mSpell') or {}
        dv = {x.get('name'): x.get('values') for x in (s.get('DataValues') or []) if isinstance(x, dict)}
        rec = {'path': sp, 'cooldown': arr(s, 'cooldownTime'), 'mana': arr(s, 'mana'), 'castRange': arr(s, 'castRange'), 'castRadius': arr(s, 'castRadius'),
                               'castConeAngle': s.get('castConeAngle'), 'missileSpeed': s.get('missileSpeed'), 'castTime': s.get('spellCastTime', s.get('mCastTime')),
                               'lineWidth': (s.get('mLineWidth') or ((s.get('mMissileSpec') or {}).get('mMissileWidth') if isinstance(s.get('mMissileSpec'), dict) else None)),
                               'targeting': (s.get('mTargetingTypeData') or {}).get('__type'), 'dataValues': dv}
        # DataValuesModeOverride.ARAM；以及 {f9c2333e}（正式字段名未破解，结构为 mode→SpellEffectAmount，按冷却覆盖合并）
        mo = s.get('DataValuesModeOverride') or {}
        aram_mo = mo.get('ARAM') if isinstance(mo, dict) else None
        if isinstance(aram_mo, dict):
            adv = {x.get('name'): x.get('values') for x in (aram_mo.get('SpellDataValues') or []) if isinstance(x, dict) and x.get('name')}
            if adv: rec['dataValuesModeOverride'] = {'ARAM': adv}
        cd_tab = s.get('{f9c2333e}') or {}
        aram_cd = cd_tab.get('ARAM') if isinstance(cd_tab, dict) else None
        if isinstance(aram_cd, dict) and isinstance(aram_cd.get('value'), list):
            rec['cooldownModeOverride'] = {'ARAM': aram_cd['value']}
        out['spells'][slot] = rec
    ba = recs.get(f'Characters/{cid}/Spells/{cid}BasicAttack', {}).get('mSpell') or {}
    out['basicAttack'] = {'castTime': ba.get('spellCastTime'), 'missileSpeed': ba.get('missileSpeed', 0.0)}
    json.dump(out, open(os.path.join(OUT, f'rules/champions/{cid}.json'), 'w'), indent=1)
    print('champion', cid, {k: sorted(v['dataValues'].keys()) for k, v in out['spells'].items()})

# ---------------- 特效贴图（config/spells.json 引用的原版 particles png） ----------------
os.makedirs(os.path.join(OUT, 'vfx'), exist_ok=True); n = 0
def want_tex(ref):
    global n
    char, name = ref.split('/', 1); dst = os.path.join(OUT, 'vfx', char, name + '.png')
    if os.path.exists(dst): return
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    try:
        open(dst, 'wb').write(fetch(f'{CDR}assets/characters/{char}/skins/base/particles/{name}.png')); n += 1
    except Exception as e: print('  缺特效贴图', ref, e)
def walk(o):
    if isinstance(o, dict):
        for k, v in o.items():
            if k in ('tex', 'trail', 'glow', 'pickup') and isinstance(v, str): want_tex(v)
            else: walk(v)
    elif isinstance(o, list):
        for v in o: walk(v)
walk(spells_cfg)
print('vfx 新下载', n)
