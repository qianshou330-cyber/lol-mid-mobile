"""把各英雄原版 Wwise 事件名映射到游戏里的触发点，写 config/audio_map.json（只有事件名，不含音频）。
英雄：技能 Q/W/E/R 的 施法(cast) / 弹道(missile) / 命中(hit)，普攻 cast/missile/hit、暴击，
语音（只有 zh_CN 包）：Q/W/E/R 施法台词、移动(Move2D)、攻击(Attack2D)、死亡(Death3D)、嘲讽/笑/玩笑、首次移动。
按 Data Dragon 的技能 ID（如 AnnieQ、AlphaStrike）+ 英雄名+键位 匹配事件名；匹配不到的留空并列进 missing。
用法: python3 tools/audio/build_audio_map.py"""
import os, re, json
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PUB = os.path.join(ROOT, 'assets_riot/public/riot/audio')
dd = json.load(open(os.path.join(ROOT, 'research/ddragon/champion_zh.json'), encoding='utf-8'))['data']
cfg = json.load(open(os.path.join(ROOT, 'config/champions.json'), encoding='utf-8'))['champions']
SLOTS = 'QWER'
# 原版银行里沿用旧技能脚本名的（Data Dragon ID 已改名）：按键位补上旧名
OLD = {'Ashe': {'W': ['Volley'], 'R': ['EnchantedCrystalArrow']},
       'Malphite': {'Q': ['SeismicShard'], 'W': ['MalphiteThunderclap', 'Obduracy'], 'E': ['Landslide'], 'R': ['UFSlash']},
       'Amumu': {'Q': ['BandageToss'], 'W': ['AuraofDespair'], 'E': ['Tantrum'], 'R': ['CurseoftheSadMummy']},
       'MasterYi': {'Q': ['AlphaStrike'], 'W': ['Meditate'], 'E': ['WujuStyle'], 'R': ['Highlander']}}
def ev(g):
    p = os.path.join(PUB, g, 'index.json')
    return list(json.load(open(p, encoding='utf-8'))['events']) if os.path.exists(p) else None
def spell_ids(cid):
    p = os.path.join(ROOT, f'research/ddragon/{cid}_zh.json')
    if os.path.exists(p): d = json.load(open(p, encoding='utf-8'))['data'][cid]; return [s['id'] for s in d['spells']]
    p = os.path.join(ROOT, 'assets_riot/raw/ddragon')
    return None
def tokens(cid, slot, sid):
    t = {f'{cid}{slot}'.lower()}
    if sid:
        s = sid.lower(); t.add(s)
        for suf in ('one', '1wrapper', 'wrapper', 'penta', 'missile', 'mis'):
            if s.endswith(suf): t.add(s[: -len(suf)])
    return sorted(t, key=len, reverse=True)
CAST = re.compile(r'_(oncast|cast|onspellcast|spellcast|missilecast|onmissilecast|activate|onbuffactivate|buffactivate)$', re.I)
MIS = re.compile(r'_(onmissilelaunch|missilelaunch|mis|missile)$', re.I)
HIT = re.compile(r'_(onhit|hit|onhitlocation|onhitunit|hitlocation|land)$', re.I)
def part(name, champ):
    m = re.match(r'Play_(sfx|vo)_([A-Za-z0-9]+?)_(.+)$', name)
    return (m.group(2), m.group(3)) if m else (None, None)
def pick(cands, rx):
    a = [c for c in cands if rx.search(c)]
    return a
out = {'_note': '原版 Wwise 事件名 → 游戏触发点（tools/audio/build_audio_map.py 生成）。语音组只来自 zh_CN 包。', 'champions': {}, 'missing': {}}
# 读 ddragon 技能 ID（本地 assets_riot/public/riot/ddragon，M0 时拉的）
DDV = json.load(open(os.path.join(ROOT, 'assets_riot/public/riot/ddragon/current.json')))['version']
ids = {}
for c in cfg:
    if not c.get('playable'): continue
    cid = c['id']; p = os.path.join(ROOT, f'assets_riot/public/riot/ddragon/{DDV}/data/zh_CN/champion/{cid}.json')
    ids[cid] = [s['id'] for s in json.load(open(p, encoding='utf-8'))['data'][cid]['spells']] if os.path.exists(p) else None
for c in cfg:
    if not c.get('playable'): continue
    cid = c['id']; lc = cid.lower(); sfx = ev('sfx_' + lc) or []; vo = ev('vo_' + lc)
    own = [e for e in sfx if e.lower().startswith(f'play_sfx_{lc}_')] or sfx
    m = {'sfx': 'sfx_' + lc, 'vo': ('vo_' + lc) if vo is not None else None, 'slots': {}, 'attack': {}, 'voice': {}}
    miss = []
    sid = ids.get(cid) or [None] * 4
    for i, s in enumerate(SLOTS):
        tk = tokens(cid, s, sid[i]) + [o.lower() for o in OLD.get(cid, {}).get(s, [])]
        cands = [e for e in own if any(re.search(r'_' + re.escape(t) + r'(_|$)', e.lower()) or re.search(r'_' + re.escape(t) + r'[a-z0-9]*_', e.lower()) for t in tk)]
        # 优先最短 spell 名（主技能），避免把 R 的子技能当主事件
        slot = {}
        for k, rx in (('cast', CAST), ('missile', MIS), ('hit', HIT)):
            a = sorted(pick(cands, rx), key=len)
            if a: slot[k] = a[0]
        if 'cast' not in slot and cands: slot['cast'] = sorted(cands, key=len)[0]
        if not slot: miss.append(f'sfx {s}')
        m['slots'][s] = slot
    ba = [e for e in own if re.search(r'basicattack', e, re.I) and not re.search(r'crit', e, re.I)]
    cr = [e for e in own if re.search(r'critattack', e, re.I)]
    for k, rx in (('cast', CAST), ('missile', MIS), ('hit', HIT)):
        a = sorted(pick(ba, rx), key=len)
        if a: m['attack'][k] = a[0]
        a = sorted(pick(cr, rx), key=len)
        if a: m['attack']['crit_' + k] = a[0]
    if not m['attack']: miss.append('sfx 普攻')
    if vo is None: miss.append('语音（没有 zh_CN 包）')
    else:
        v = m['voice']
        for i, s in enumerate(SLOTS):
            a = [e for e in vo if re.search(rf'spell3d{s}cast', e, re.I)] or [e for e in vo if any(t in e.lower() for t in tokens(cid, s, sid[i])) and 'cast' in e.lower()]
            if a: v[s] = sorted(a, key=len)[0]
        for k, rx in (('move', r'move2d(standard)?$|moveorder2d$'), ('attack', r'attack2d(general)?$|attackchampion2d$'), ('kill', r'_killchampion3d$|_kill3d(general)?$'), ('death', r'death3d$'), ('taunt', r'taunt3d'), ('joke', r'joke3d'), ('laugh', r'laugh3d'), ('firstmove', r'move2dfirst|firstmove')):
            a = sorted([e for e in vo if re.search(rx, e, re.I)], key=len)
            if a and k not in v: v[k] = a[0]
        for k in ('move', 'attack', 'death'):
            if k not in v: miss.append(f'语音 {k}')
    out['champions'][cid] = m
    if miss: out['missing'][cid] = miss
json.dump(out, open(os.path.join(ROOT, 'config/audio_map.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
for cid, m in out['champions'].items():
    print(cid, {s: '/'.join(k for k in v) for s, v in m['slots'].items()}, 'atk', list(m['attack']), 'vo', list(m['voice']))
print('missing', json.dumps(out['missing'], ensure_ascii=False))
