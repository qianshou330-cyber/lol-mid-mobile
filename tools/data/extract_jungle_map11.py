"""M5.3 峡谷野区数据提取（追加到 assets_riot/public/riot/rules/map11.json 的 jungle 段和 units 段，不进 git）：
  - base_srx.materials.bin：野怪营地实体（NeutralCampGeComponentDef：营地名、位置、小地图图标、CampLevel、计分板计时器编号）
  - map11.bin：JungleLocationMapInformation（营地编号/位置）、Order/ChaosJunglePath（原版默认刷野路线）、
              小龙脚本（DragonSpawnTime = 倒计时 + 235、DragonSpawnRate 300、ElderDragonSpawnRate 360、CampLevel、SpawnDurationSecs 6.5）
  - map11 摆放（_meta/map11.json → map.json placements）：每只野怪的原版位置/朝向/记录（skin 跟当前版本：红 buff skin3、蓝 buff skin4）
  - CommunityDragon CharacterRecord：生命/攻击/护甲/魔抗/移速/射程/攻速/金币/经验/经验半径/每级成长
刷新时间：除小龙（map11.bin 脚本）外，原版写在服务器脚本里、客户端数据没有 → 用 2026 赛季官方补丁说明/Wiki 的公开值（README 列为“推测/公开资料”）。
用法: research/.venv/bin/python tools/data/extract_jungle_map11.py"""
import os, re, sys, io, json, math, urllib.request
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../fetch'))
import fetch_m0_lib  # noqa: F401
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
def record(char):
    for k, v in cdragon(char).items():
        if isinstance(v, dict) and v.get('__type') == 'CharacterRecord' and k.endswith('/CharacterRecords/Root'):
            ba = v.get('basicAttack') or {}
            return k, {'hp': mf(v, 'baseHPModifiable'), 'hpRegen': mf(v, 'baseStaticHPRegenModifiable'), 'ad': mf(v, 'baseDamageModifiable'),
                       'armor': mf(v, 'baseArmorModifiable'), 'mr': mf(v, 'baseMR'), 'moveSpeed': mf(v, 'baseMoveSpeedModifiable'),
                       'range': mf(v, 'attackRangeModifiable'), 'attackSpeed': mf(v, 'attackSpeedModifiable', 0.625) or 0.625,
                       'attackSpeedRatio': mf(v, 'attackSpeedRatioModifiable', 0.625) or mf(v, 'attackSpeedModifiable', 0.625) or 0.625,
                       'attackTotalTime': ba.get('mAttackTotalTime'), 'attackCastTime': ba.get('mAttackCastTime'), 'attackCastOffset': ba.get('mAttackDelayCastOffsetPercent', 0.0),
                       'gold': v.get('goldGivenOnDeath', 0.0), 'xp': v.get('expGivenOnDeath', 0.0), 'globalGold': v.get('globalGoldGivenOnDeath', 0.0),
                       'xpRadius': v.get('experienceRadius', -1.0), 'goldRadius': v.get('goldRadius', -1.0), 'acquisition': v.get('acquisitionRange'),
                       'hpPerLevel': mf(v, 'hpPerLevelModifiable'), 'adPerLevel': mf(v, 'damagePerLevelModifiable'), 'armorPerLevel': mf(v, 'armorPerLevelModifiable'), 'mrPerLevel': mf(v, 'mrPerLevel'),
                       'radius': v.get('overrideGameplayCollisionRadius', v.get('pathfindingCollisionRadius', 50.0)), 'healthBarHeight': v.get('healthBarHeight', 100.0),
                       'selectionHeight': v.get('selectionHeight', 100.0), 'selectionRadius': v.get('selectionRadius', 100.0), 'tags': v.get('unitTagsString', ''), 'items': []}
    raise SystemExit('no record ' + char)

# ---- 营地实体（base_srx.materials.bin）----
mb = BinFile(io.BytesIO(open(os.path.join(RAW, 'data/maps/mapgeometry/map11/base_srx.materials.bin'), 'rb').read())).to_serializable()
names = {k: v['CampName'] for k, v in mb.items() if isinstance(v, dict) and v.get('__type') == 'NeutralCampIdentifier'}
ents = []
def walk(o):
    if isinstance(o, dict):
        if isinstance(o.get('NeutralCamp'), dict):
            nc = o['NeutralCamp']; t = o['transform'][3]
            ents.append({'name': names.get(nc['CampIdentifier'], nc['CampIdentifier']), 'position': [round(t[0], 1), round(t[1], 1), round(t[2], 1)],
                         'icon': nc.get('MinimapIcon'), 'campLevel': nc.get('CampLevel'), 'scoreboardTimer': nc.get('ScoreboardTimer')})
        for v in o.values(): walk(v)
    elif isinstance(o, list):
        for v in o: walk(v)
walk(mb)
d = json.load(open(os.path.join(RAW, '_meta/_map11_bin.json')))
def find(o, key):
    if isinstance(o, dict):
        if key in o: return o[key]
        for v in o.values():
            r = find(v, key)
            if r is not None: return r
    elif isinstance(o, list):
        for v in o:
            r = find(v, key)
            if r is not None: return r
loc = {x['name'].lower(): x for x in find(d, 'JungleLocationInformation')}
path = {k: [x.get('Camp', 0) for x in find(d, k) if x['__type'] == 'TakeCamp'] for k in ('OrderJunglePath', 'ChaosJunglePath')}

# ---- 刷新时间（秒，游戏内时钟）----
# 小龙：map11.bin 脚本（DragonSpawnTime = InitialCountdown + 235 → 5:00；DragonSpawnRate 300；ElderDragonSpawnRate 360）
# 其余：2026 赛季公开值（26.1 补丁说明 / LoL Wiki）：buff 与四个小营地 1:30（buff 5:00、小营地 2:15 刷新）；河蟹 2:55（2:30 刷新）；
#       虚空幼虫 8:00 一次、14:45 离开；峡谷先锋 15:00 一次、19:45 离开；男爵 20:00、6:00 刷新
T = {'buff': (90, 300), 'small': (90, 135), 'crab': (175, 150), 'dragon': (300, 300), 'elder': (None, 360), 'horde': (480, None), 'herald': (900, None), 'baron': (1200, 360)}
KIND = {'blue': 'buff', 'red': 'buff', 'wolves': 'small', 'wraiths': 'small', 'owlbear': 'small', 'small golems': 'small', 'crab': 'crab'}
ZH = {'blue': '蓝 buff（苍蓝雕纹魔像）', 'red': '红 buff（红色树精）', 'wolves': '暗影狼', 'wraiths': '锋喙鸟', 'owlbear': '魔沼蛙', 'small golems': '石甲虫', 'crab': '迅捷蟹',
      'dragon': '元素亚龙', 'horde': '虚空幼虫', 'sru_riftherald': '峡谷先锋', 'baron': '纳什男爵'}
UNIT = {'blue': ['sru_blue'], 'red': ['sru_red'], 'wolves': ['sru_murkwolf'], 'wraiths': ['sru_razorbeak'], 'owlbear': ['sru_gromp'], 'small golems': ['sru_krug'], 'crab': ['sru_crab'],
        'horde': ['sru_horde'], 'sru_riftherald': ['sru_riftherald'], 'baron': ['sru_baron']}
mp = json.load(open(os.path.join(OUT, 'map/map11/map.json')))['placements']
mons = [p for p in mp if (p.get('unit') or '').startswith('sru_') and not any(s in p['unit'] for s in ('storekeeper', 'faelight', 'minion'))]
camps = []
for e in ents:
    n = e['name'].lower(); key = next((k for k in ['blue', 'red', 'wolves', 'wraiths', 'owlbear', 'small golems', 'crab', 'dragon', 'horde', 'sru_riftherald', 'baron'] if k in n), None)
    side = 100 if n.startswith('order') else 200 if n.startswith('chaos') else 300
    li = loc.get(n) or loc.get(n.replace('owlbear', 'owlbear')) or next((v for k, v in loc.items() if k.replace(' ', '') == n.replace(' ', '')), None)
    kind = KIND.get(key, key if key in ('dragon', 'horde', 'baron') else 'herald' if key == 'sru_riftherald' else key)
    c = {'id': e['name'], 'key': key, 'zh': ZH.get(key, key), 'side': side, 'kind': kind, 'position': [e['position'][0], e['position'][2]], 'icon': e['icon'], 'campLevel': e['campLevel'],
         'index': li.get('Index') if li else None, 'location': li.get('Location') if li else None, 'members': []}
    c['first'], c['respawn'] = T[kind]
    if kind == 'horde': c['despawn'] = 885
    if kind == 'herald': c['despawn'] = 1185
    if key != 'dragon':
        want = UNIT[key]; cand = [p for p in mons if any(p['unit'].startswith(u + '_') or p['unit'].startswith(u + 'mini') for u in want)]
        for p in cand:
            dd = math.hypot(p['position'][0] - c['position'][0], p['position'][2] - c['position'][1])
            if dd < 700: c['members'].append({'unit': p['unit'], 'record': p['record'], 'position': [round(p['position'][0], 1), round(p['position'][2], 1)], 'y': p['position'][1], 'yaw': p['yaw'], 'name': p['name']})
    camps.append(c)
# 小龙：元素类型（摆放里的模板，放在地图外）；每次刷新按类型轮换
dragon_types = ['fire', 'earth', 'water', 'air', 'hextech', 'chemtech']
units = {}
chars = ['sru_blue', 'sru_red', 'sru_gromp', 'sru_murkwolf', 'sru_murkwolfmini', 'sru_razorbeak', 'sru_razorbeakmini', 'sru_krug', 'sru_krugmini', 'sru_krugminimini', 'sru_crab',
         'sru_horde', 'sru_riftherald', 'sru_riftherald_mercenary', 'sru_baron', 'sru_dragon_elder'] + ['sru_dragon_' + t for t in dragon_types]
for ch in chars:
    k, r = record(ch); units[k] = r
rules = json.load(open(os.path.join(OUT, 'rules/map11.json')))
rules['units'].update(units)
rules['jungle'] = {
    'source': 'base_srx.materials.bin NeutralCamp + map11.bin JungleLocationInformation/JunglePath/小龙脚本 + map11 摆放 + CommunityDragon CharacterRecord；刷新时间见 extract_jungle_map11.py 注释',
    'camps': camps, 'path': {'100': path['OrderJunglePath'], '200': path['ChaosJunglePath']}, 'dragonTypes': dragon_types,
    # 红/蓝 buff 外观切换（用户定：默认经典外观）。classic = 同一角色文件里的 skin0（经典红/蓝，Map11.wad 的 NPC_Map11_Red/Blue_SFX 声音）；
    # current = Map11 placement 里当前版本的皮肤（红 skin3 / 蓝 skin4，NPC_Map11_*_Base_Voidborn_SFX 声音）
    'buffSkin': 'classic',
    'buffSkins': {'classic': {'sru_red': 'sru_red_skin0', 'sru_blue': 'sru_blue_skin0'},
                  'current': {m['unit'].rsplit('_skin', 1)[0]: m['unit'] for c in camps for m in c['members'] if re.match(r'sru_(red|blue)_skin', m['unit'])}},
    'script': {'DragonSpawnTimeFormula': 'InitialCountdown + 235', 'DragonSpawnRate': 300, 'ElderDragonSpawnRate': 360, 'SpawnDurationSecs': 6.5},
}
json.dump(rules, open(os.path.join(OUT, 'rules/map11.json'), 'w'), indent=1)
for c in camps: print(c['id'].ljust(20), c['kind'].ljust(7), c['side'], c['position'], c['index'], c['location'], c['first'], c['respawn'], [m['unit'] for m in c['members']])
print('path', path); print('units', len(units))
