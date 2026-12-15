"""M5.2 峡谷规则数据提取（数值全部来自 Riot 数据，不手填）：
  - 本地 map11.bin（M5.1 已拉，dump 在 _meta/_map11_bin.json）Modes/CLASSIC：常量、击杀赏金、死亡时间（含分段增长）、经验曲线、复活点、兵营 BarracksConfig
  - base_srx.materials.bin：兵营（三路 × 两方）+ 兵线路径 MinionPath_Top/Mid/Bot（Segments 相对 transform 原点）
  - CommunityDragon 原始 bin JSON：SRU 小兵 / SR 各层防御塔 / 水晶枢纽 / 水晶 / 泉水塔（SRUAP_Turret_Order5、SRUAP_MageCrystal）CharacterRecord
输出（不进 git）：assets_riot/public/riot/rules/map11.json
用法: research/.venv/bin/python tools/data/extract_rules_map11.py"""
import os, sys, io, json, urllib.request
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../fetch'))
import fetch_m0_lib  # noqa: F401  设置 cdtb 哈希表路径
from cdtb.binfile import BinFile
ROOT = os.path.join(os.path.dirname(__file__), '../..')
RAW = os.path.join(ROOT, 'assets_riot/raw'); CD = os.path.join(RAW, 'cdragon'); OUT = os.path.join(ROOT, 'assets_riot/public/riot')
CDR = 'https://raw.communitydragon.org/latest/game/'
UA = {'User-Agent': 'aram3d-local-fan-project/0.1'}

def cdragon(char):
    dst = os.path.join(CD, f'{char}.bin.json')
    if not os.path.exists(dst):
        with urllib.request.urlopen(urllib.request.Request(f'{CDR}data/characters/{char}/{char}.bin.json', headers=UA), timeout=60) as r: open(dst, 'wb').write(r.read())
    return json.load(open(dst))
def mf(r, k, d=0.0):
    v = r.get(k); return v.get('baseValue', d) if isinstance(v, dict) else d
def record_stats(r):
    ba = r.get('basicAttack') or {}
    return {'hp': mf(r, 'baseHPModifiable'), 'hpRegen': mf(r, 'baseStaticHPRegenModifiable'), 'ad': mf(r, 'baseDamageModifiable'),
            'armor': mf(r, 'baseArmorModifiable'), 'mr': mf(r, 'baseMR'), 'moveSpeed': mf(r, 'baseMoveSpeedModifiable'),
            'range': mf(r, 'attackRangeModifiable'), 'attackSpeed': mf(r, 'attackSpeedModifiable', 0.625) or 0.625,
            'attackSpeedRatio': mf(r, 'attackSpeedRatioModifiable', 0.625) or 0.625,
            'attackTotalTime': ba.get('mAttackTotalTime'), 'attackCastTime': ba.get('mAttackCastTime'), 'attackCastOffset': ba.get('mAttackDelayCastOffsetPercent', 0.0),
            'gold': r.get('goldGivenOnDeath', 0.0), 'xp': r.get('expGivenOnDeath', 0.0), 'globalGold': r.get('globalGoldGivenOnDeath', 0.0),
            'radius': r.get('overrideGameplayCollisionRadius', r.get('pathfindingCollisionRadius', 50.0)), 'healthBarHeight': r.get('healthBarHeight', 100.0),
            'selectionHeight': r.get('selectionHeight', 100.0), 'tags': r.get('unitTagsString', ''), 'items': r.get('mClientSideItemInventory', [])}

d = json.load(open(os.path.join(RAW, '_meta/_map11_bin.json')))
mode = d['Maps/Shipping/Map11/Modes/CLASSIC']
consts = {}
for g in d[mode['mGameModeConstants']]['mGroups'].values():
    for n, x in (g.get('mConstants') or {}).items():
        if 'mValue' in x and not n.startswith('{'): consts[n] = x['mValue']
kill = next(d[c] for c in mode['Configs'] if d.get(c, {}).get('__type') == '{9f30b8a6}')

# 兵营 / 兵线（base_srx.materials.bin）
mb = BinFile(io.BytesIO(open(os.path.join(RAW, 'data/maps/mapgeometry/map11/base_srx.materials.bin'), 'rb').read())).to_serializable()
barracks_objs, paths = [], {}
def walk(o):
    if isinstance(o, dict):
        if isinstance(o.get('Barracks'), dict): barracks_objs.append(o)
        if str(o.get('name', '')).startswith('MinionPath_') and 'Segments' in o: paths[o['name']] = o
        for v in o.values(): walk(v)
    elif isinstance(o, list):
        for v in o: walk(v)
walk(mb)
LANE = {0: 'bot', 1: 'mid', 2: 'top'}
lanes = {}
for name, o in paths.items():
    ox, oz = o['transform'][3][0], o['transform'][3][2]
    lanes[name.split('_', 1)[1].lower()] = [[round(ox + s[0], 1), round(oz + s[2], 1)] for s in o['Segments']]
cfg_id = None; barracks_pos = []
for o in barracks_objs:
    b = o['Barracks']; team = (o.get('Team') or {}).get('Team', 100); cfg_id = cfg_id or b['BarracksConfig']
    barracks_pos.append({'team': team, 'lane': LANE[b['lane']], 'position': [o['transform'][3][0], o['transform'][3][2]], 'config': b['BarracksConfig']})
bar = d[cfg_id]
MT = {4: 'melee', 5: 'ranged', 6: 'siege', 7: 'super'}
barracks = {k: v for k, v in bar.items() if k not in ('units', '__type')}; barracks['units'] = []
for u in bar['units']:
    wb = u.get('WaveBehavior', {}); e = {'type': MT.get(u['MinionType'], str(u['MinionType'])), 'behavior': wb.get('__type'), 'upgrade': {k: v for k, v in (u.get('MinionUpgradeStats') or {}).items() if not k.startswith('{') and k != '__type'}}
    if 'SpawnCount' in wb: e['count'] = wb['SpawnCount']
    if 'SpawnCountPerInhibitorDown' in wb: e['perInhibitorDown'] = wb['SpawnCountPerInhibitorDown']
    if 'behaviors' in wb:
        e['timed'] = []
        for bb in wb['behaviors']:
            B = bb['Behavior']; e['timed'].append({'start': bb.get('StartTimeSecs', 0), 'counts': B.get('SpawnCountsByWave') or [B.get('SpawnCount', 0)]})
    barracks['units'].append(e)

rules = {
    'source': 'map11.bin Modes/CLASSIC + base_srx.materials.bin（兵营/兵线）+ CommunityDragon CharacterRecord', 'mode': 'classic',
    'constants': {k: v for k, v in consts.items() if isinstance(v, (int, float)) and not isinstance(v, bool)},
    'killGold': {'base': kill['BaseGold'][0], 'baseByLevel': kill['BaseGold'], 'firstBlood': kill.get('FirstBloodBonus', 0), 'assistWindow': kill.get('AssistDurationOverride', 10)},
    'deathTimes': d[mode['mDeathTimes']], 'xpCurve': d[mode['mExperienceCurveData']],
    'respawn': d[mode['DefaultRespawnPoints']]['RespawnPoints'], 'barracks': barracks, 'barracksPos': barracks_pos, 'lanes': lanes, 'units': {},
    'startXp': 0,
}
for char in ['sru_orderminionmelee', 'sru_orderminionranged', 'sru_orderminionsiege', 'sru_orderminionsuper',
             'sru_chaosminionmelee', 'sru_chaosminionranged', 'sru_chaosminionsiege', 'sru_chaosminionsuper',
             'turret', 'inhibitor', 'nexus', 'sruap_turret_order5', 'sruap_magecrystal']:
    for k, v in cdragon(char).items():
        if isinstance(v, dict) and v.get('__type') == 'CharacterRecord': rules['units'][k] = record_stats(v)
os.makedirs(os.path.join(OUT, 'rules'), exist_ok=True)
json.dump(rules, open(os.path.join(OUT, 'rules/map11.json'), 'w'), indent=1)
print('rules/map11.json units', len(rules['units']), 'lanes', {k: len(v) for k, v in lanes.items()}, 'barracks', len(barracks_pos))
print([k for k in rules['units'] if 'SRU' in k or 'SR_' in k or 'Root' in k])
