"""M5.3：野怪银行里一部分事件名没有出现在任何 bin 里（只有 FNV 哈希）。按同银行已知事件名的命名规律批量生成候选名，
哈希完全相等才采用（FNV-1 32 位，等同 Wwise 事件 ID）。结果写回各组 index.json 的 events 键（#哈希 → 名字），并记录到 names_guessed。
用法: python tools/audio/guess_monster_events.py"""
import json, os, glob, itertools
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PUB = os.path.join(ROOT, 'assets_riot/public/riot/audio')
def fnv1(s):
    h = 2166136261
    for ch in s.lower().encode(): h = (h * 16777619) & 0xFFFFFFFF; h ^= ch
    return h
X = {'sru_gromp': ['Gromp'], 'sru_krug': ['Krug'], 'sru_krugmini': ['KrugMini', 'Krug_Mini', 'Krug'], 'sru_krugminimini': ['KrugMiniMini', 'Krug_MiniMini', 'KrugMini', 'Krug'],
     'sru_murkwolf': ['Murkwolf', 'MurkWolf'], 'sru_murkwolfmini': ['MurkwolfMini', 'MurkWolfMini', 'Murkwolf'], 'sru_razorbeak': ['Razorbeak', 'RazorBeak'],
     'sru_razorbeakmini': ['RazorbeakMini', 'RazorBeakMini', 'Razorbeak'], 'sru_baron': ['Baron'], 'sru_horde': ['Horde', 'VoidGrub', 'Voidgrub'], 'sru_blue': ['Blue'], 'sru_red': ['Red'],
     'sru_crab': ['Crab'], 'sru_riftherald': ['RiftHerald'], 'sru_blue_base_voidborn': ['Blue_Base_Voidborn', 'Blue'], 'sru_red_base_voidborn': ['Red_Base_Voidborn', 'Red']}
ACT = ['death', 'spawn', 'aggro', 'aggro1', 'aggro2', 'aggro3', 'n2a', 'a2n', 'idle', 'idle1', 'idle2', 'idle_normal', 'normal', 'normal2', 'run', 'attack', 'attack1', 'attack2', 'attack3', 'attack4', 'attack5',
       'BasicAttack', 'BasicAttack2', 'BasicAttack3', 'BasicAttack4', 'Spawn', 'Death', 'Idle', 'Attack', 'Attack1', 'Attack2', 'Attack3', 'land', 'landing', 'emote', 'taunt', 'dance', 'laugh', 'wake', 'sleep', 'split', 'roar', 'hit', 'leap', 'jump', 'Spell1', 'Spell2', 'Spell3']
SUF = ['', '_cast', '_buffactivate', '_buffactive', '_OnCast', '_OnHit', '_OnMissileCast', '_OnMissileLaunch', '_hit', '_vox', '_vo', '_foley', '_reverb', '_cast_vox', '_OLD', '_OnCast_OLD', '_OnHit_OLD', '_oc', '_impact', '_ground', '_3D']
def cands(x):
    for pre, a, s in itertools.product([f'Play_sfx_SRU_{x}_', f'Play_sfx_SRU_{x}', f'Play_vo_SRU_{x}_', f'Play_sfx_SRU_{x}_SRU_{x}', f'Play_sfx_{x}_', f'Play_sfx_SRU_{x}_{x}'], ACT, SUF):
        yield pre + a + s
total = 0
for g, xs in X.items():
    p = os.path.join(PUB, g, 'index.json')
    if not os.path.exists(p): continue
    d = json.load(open(p)); ev = d['events']; unk = {int(k[1:]): k for k in ev if k.startswith('#')}
    got = {}
    for x in xs:
        for n in cands(x):
            h = fnv1(n)
            if h in unk and unk[h] not in got: got[unk[h]] = n
    for k, n in got.items(): ev[n] = ev.pop(k)
    d['names_guessed'] = sorted(set(d.get('names_guessed', [])) | set(got.values()))
    json.dump(d, open(p, 'w', encoding='utf-8'), ensure_ascii=False)
    total += len(got); print(g.ljust(24), 'guessed', len(got), 'still unnamed', len(unk) - len(got), sorted(got.values())[:12])
print('total', total)
