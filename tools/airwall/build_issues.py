"""空气墙排查：从 data/*.json 选代表性问题点 + 截图脚本参数 → data/issues.json（只读数据，不改 src）"""
import json, math
D = '/workspace/share/aram3d/gaps/airwall/data'
L = lambda f: json.load(open(f'{D}/{f}'))
st = {m: L(f'static_{m}.json') for m in ['map11', 'map12']}
wk = {m: L(f'walk_{m}.json') for m in ['map11', 'map12']}
ds = {m: L(f'dash_{m}.json') for m in ['map11', 'map12']}
nb = L('nearest_bias.json')
MAPN = {'map11': '峡谷', 'map12': '大乱斗'}
issues = []
def add(**k): issues.append(k)
def inner(x, z, m):  # 不在地图外圈边上（截图好看）
    lim = 14700 if m == 'map11' else 12700
    return 900 < x < lim - 900 and 900 < z < lim - 900

# ---- 大乱斗：塔可穿过 ----
S = [r for r in wk['map12']['struct'] if r['kind'] == 'turret']
tur = {}
for r in S: tur.setdefault((r['sx'], r['sz'], r['team'], r['sub']), []).append(r)
tl = [{'x': k[0], 'z': k[1], 'team': k[2], 'sub': k[3], 'pass': sum(1 for r in v if r['passedThrough']), 'n': len(v), 'minD': min(r['minD'] for r in v)} for k, v in tur.items()]
t0 = [t for t in tl if t['sub'] == 'outer' and t['team'] == 100][0]
a = math.radians(45); D0 = 88.4 + 350
add(id='A1', map='map12', sev='P1', type='穿墙', title='大乱斗防御塔可以直接穿过（8 座塔全部）',
    coords=[[t['x'], t['z']] for t in tl], detail=tl,
    phen=f"走路测试从塔一侧点到另一侧：32/32 次英雄中心直接穿过塔心（最近距离 {min(t['minD'] for t in tl)}–{max(t['minD'] for t in tl)}），不绕行。原版 Map12 导航格里没有建筑墙，塔靠单位碰撞半径挡人（wad radius 88.4）；我们 world.separate() 跳过了防御塔，A* 也不知道塔。",
    shot=dict(map='map12', champ='Garen', kind='walk', x=t0['x'] - math.cos(a) * D0, z=t0['z'] - math.sin(a) * D0, tx=t0['x'] + math.cos(a) * D0, tz=t0['z'] + math.sin(a) * D0, frames=34, look=[t0['x'], t0['z']], marks=[dict(x=t0['x'], z=t0['z'], c='red', t='塔心')]))
# ---- 大乱斗：水晶 / 召唤水晶旁卡住 ----
cl = [r for r in wk['map12']['click'] if r['flags']]
w1 = max(cl, key=lambda r: r.get('maxStill', 0))
add(id='A2', map='map12', sev='P1', type='空气墙/卡住', title='大乱斗水晶枢纽、召唤水晶旁走路被顶住、原地抖动或到不了',
    coords=[[r['end'][0], r['end'][1]] for r in cl if 'end' in r], detail=cl,
    phen=f"点地走路 {len(wk['map12']['click'])} 次里 {len(cl)} 次失败（{sum(1 for r in cl if '超时未到' in r['flags'])} 次超时没走到、{sum(1 for r in cl if '原地卡住≥0.5s' in r['flags'])} 次原地卡住 ≥0.5 s，最长 {max(r['maxStill'] for r in cl)/30:.1f} s），全部在水晶枢纽 / 召唤水晶旁：A* 路线直穿建筑，separate() 每帧把人推回圈外，下一帧又往里走。（推开圈比 wad 半径小见 #13。）",
    shot=dict(map='map12', champ='Garen', kind='walk', x=w1['x'], z=w1['z'], tx=w1['tx'], tz=w1['tz'], frames=int(w1['t'] * 30), look=[(w1['end'][0] + w1['tx']) / 2, (w1['end'][1] + w1['tz']) / 2], marks=[dict(x=w1['tx'], z=w1['tz'], c='yellow', t='点击目标')]))
# ---- 冲刺不能越墙 ----
def pick_dash(m, spell, excl=()):
    rows = [r for r in ds[m]['spells'][spell]['rows'] if r.get('cls') == '应过墙未过' and inner(r['x'], r['z'], m)]
    rows.sort(key=lambda r: -math.hypot(r['exp'][0] - r['end'][0], r['exp'][1] - r['end'][1]) + (1e4 if (r['x'], r['z']) in excl else 0))
    return rows[0]
for m, iid in [('map11', 'R1'), ('map12', 'A3')]:
    sp = ds[m]['spells']; tot = {k: (v['应过墙未过'], v['n']) for k, v in sp.items() if v['rule'] == 'pass'}
    r = pick_dash(m, 'Lucian.E')
    add(id=iid, map=m, sev='P1', type='空气墙（位移）', title=f'{MAPN[m]}冲刺技能撞墙就停 / 贴墙滑，不能像原版那样越墙',
        coords=[[r['x'], r['z']]], detail={'perSpell': tot},
        phen='路上有墙、终点在墙后可走区时：' + '，'.join(f"{k} {a}/{n}" for k, (a, n) in tot.items()) + ' 次没过去。原因：冲刺走 moveToward()，每步只判终点能不能站，撞墙就沿 x/z 轴滑或停。原版（Wiki Dash）大多数冲刺可以穿过地形，只要终点可站；薇恩 Q 等少数例外。',
        shot=dict(map=m, champ='Lucian', kind='dash', slot='E', x=r['x'], z=r['z'], dir=r['dir'], frames=40, look=[(r['x'] + r['exp'][0]) / 2, (r['z'] + r['exp'][1]) / 2], marks=[dict(x=r['exp'][0], z=r['exp'][1], c='yellow', t='原版应落点(Wiki)')]))
# ---- 冲刺穿墙不稳定 / 薇恩 Q 穿墙 ----
for m, iid in [('map11', 'R2'), ('map12', 'A4')]:
    sp = ds[m]['spells']; tun = {k: (v.get('tunnel', 0), v['n']) for k, v in sp.items() if v['rule'] != 'blink' and k != 'Flash'}
    v = sp['Vayne.Q']; rows = [r for r in v['rows'] if r.get('cls') == '不该过墙却过了' and inner(r['x'], r['z'], m)]; rows.sort(key=lambda r: -r['travelled']); r = rows[0]
    add(id=iid, map=m, sev='P1', type='穿墙（位移）', title=f'{MAPN[m]}冲刺偶尔能穿墙（步长切墙角 / 终点被换到远处），薇恩 Q 也能翻墙',
        coords=[[r['x'], r['z']]], detail={'tunnel': tun, 'vayne': (v['不该过墙却过了'], v['n'])},
        phen=f"同样的墙有时过得去有时过不去：逐帧位移线段穿过墙格的次数 " + '，'.join(f"{k} {a}/{n}" for k, (a, n) in tun.items()) + f"。薇恩 Q（原版受地形阻挡）{v['不该过墙却过了']}/{v['n']} 次到了墙另一侧，最远走了 {r['travelled']}（射程 300）：终点在墙里时被 nearestWalkable 换成远处的格子，再一路滑过去。",
        shot=dict(map=m, champ='Vayne', kind='dash', slot='Q', x=r['x'], z=r['z'], dir=r['dir'], frames=40, look=[(r['x'] + r['end'][0]) / 2, (r['z'] + r['end'][1]) / 2], marks=[dict(x=r['exp'][0], z=r['exp'][1], c='yellow', t='原版应停(墙前)')]))
# ---- 闪现 ----
for m, iid in [('map11', 'R3'), ('map12', 'A5')]:
    f = ds[m]['spells']['Flash']; rows = [r for r in f['rows'] if r['cls'] == '应过墙未过' and inner(r['x'], r['z'], m)]; rows.sort(key=lambda r: -r['dWiki']); r = rows[0]
    add(id=iid, map=m, sev='P1', type='空气墙（闪现）', title=f'{MAPN[m]}闪现目标点在墙里时一律落在墙前，过了半堵墙也翻不过去',
        coords=[[r['x'], r['z']]], detail={k: f[k] for k in ['n', 'match', '应过墙未过', '落点偏差', 'matchTaskRule', 'inWall']},
        phen=f"闪现贴墙测试 {f['n']} 次：和任务书规则（墙前最近可走点）一致 {f['matchTaskRule']} 次；和 Wiki Blink 规则（放到离目标最近的可走点，过半墙可落墙后）一致 {f['match']} 次，{f['应过墙未过']} 次原版应翻过去而我们停在墙前。flashDest() 是沿施放方向每 25 往回找（代码注释已写「非 wad」）。两条规则冲突，需要拍板。",
        shot=dict(map=m, champ='Garen', kind='flash', x=r['x'], z=r['z'], dir=r['dir'], frames=12, look=[(r['x'] + r['expWiki'][0]) / 2, (r['z'] + r['expWiki'][1]) / 2], marks=[dict(x=r['expWiki'][0], z=r['expWiki'][1], c='yellow', t='Wiki规则落点')]))
# ---- 手机摇杆 ----
for m, iid in [('map11', 'R4'), ('map12', 'A6')]:
    J = wk[m]['joy']; rev = [r for r in J if '反向' in r['flags'] and inner(r['x'], r['z'], m)]; rev.sort(key=lambda r: r['along']); r = rev[0]
    sk = [r2 for r2 in J if '贴墙不滑' in r2['flags']]
    add(id=iid, map=m, sev='P1', type='空气墙（手机摇杆）', title=f'{MAPN[m]}手机摇杆往墙上推：原地不动或往反方向绕路',
        coords=[[r['x'], r['z']]] + [[s['x'], s['z']] for s in sk[:6]], detail={'n': len(J), '反向': len([1 for x in J if '反向' in x['flags']]), '贴墙不滑': len(sk), '前方可走却走不动': len([1 for x in J if '前方可走却走不动' in x['flags']])},
        phen=f"摇杆贴墙测试 {len(J)} 次（墙法线 0/±45/±70°，1 s）：{len([1 for x in J if '反向' in x['flags']])} 次往反方向走（最多倒退 {-rev[0]['along']}），{len(sk)} 次斜推墙时完全不滑。摇杆每帧 cmdMove(前方 400)，目标在墙里时 nearestWalkable 用切比雪夫环 + 扫描顺序先到先得，偏向 -x/-z，选中的格子可能在英雄脚下或墙另一侧。",
        shot=dict(map=m, champ='Garen', kind='joy', x=r['x'], z=r['z'], dir=r['dir'], frames=30, look=[r['x'], r['z']], marks=[dict(x=r['x'] + r['dir'][0] * 400, z=r['z'] + r['dir'][1] * 400, c='white', t='摇杆指向(前方400)')]))
    if sk:
        s = [s for s in sk if inner(s['x'], s['z'], m)] or sk; s = s[0]
        issues[-1]['shot2'] = dict(map=m, champ='Garen', kind='joy', x=s['x'], z=s['z'], dir=s['dir'], frames=30, look=[s['x'], s['z']], marks=[dict(x=s['x'] + s['dir'][0] * 400, z=s['z'] + s['dir'][1] * 400, c='white', t='摇杆指向(前方400)')])
# ---- 根因：nearestWalkable 偏差 ----
for m, iid in [('map11', 'R5'), ('map12', 'A7')]:
    s = nb[m]['summary']; w0 = [r for r in nb[m]['worst'] if inner(r['x'], r['z'], m)][0]
    ez = ds[m]['spells']['Ezreal.E']; rows = [r for r in ez['rows'] if 'travelled' in r and inner(r['x'], r['z'], m)]; rows.sort(key=lambda r: -r['travelled']); e = rows[0]
    add(id=iid, map=m, sev='P1' if m == 'map11' else 'P2', type='落点偏差（根因）', title=f'{MAPN[m]}「最近可走点」找错：瞬移 / 点墙走路 / 冲刺终点被换到远处或墙另一侧',
        coords=[[e['x'], e['z']], w0['ours'], w0['best']], detail={'nearestBias': s, 'ezrealOver': (sum(1 for r in ez['rows'] if r.get('travelled', 0) > ez['range'] + 100), ez['n']), 'ezrealMax': e['travelled']},
        phen=f"墙边 {s['n']} 个随机点：nearestWalkable 选的格子离真正最近格 >50 的 {s['apartGt50']} 个、>200 的 {s['apartGt200']} 个（最远 {s['apartMax']}），{s['sideDiff']} 个跟真正最近点隔着墙。伊泽瑞尔 E（射程 475）{sum(1 for r in ez['rows'] if r.get('travelled', 0) > ez['range'] + 100)}/{ez['n']} 次超出射程 100 以上，最远瞬移 {e['travelled']}。",
        shot=dict(map=m, champ='Ezreal', kind='dash', slot='E', x=e['x'], z=e['z'], dir=e['dir'], frames=20, look=[(e['x'] + e['end'][0]) / 2, (e['z'] + e['end'][1]) / 2], marks=[dict(x=e['exp'][0], z=e['exp'][1], c='yellow', t='最近可走点')]))
# ---- 峡谷召唤水晶推开圈（噪点级） ----
c = [c for c in st['map11']['clusters'] if c['type'] == 'airwall']
hd = st['map11']['header']
cells = [(hd['min'][0] + (i % hd['W'] + 0.5) * hd['cellSize'], hd['min'][2] + (i // hd['W'] + 0.5) * hd['cellSize']) for cc in c for i in (cc.get('cells') or [])]
sh = shots_prev = json.load(open('/workspace/share/aram3d/gaps/airwall/shots/shots.json'))
add(id='R6', map='map11', sev='P2', type='空气墙（静态，噪点级）', title=f"峡谷蓝方中路 / 下路召唤水晶推开圈比原版建筑墙略大（共 {sum(cc['n'] for cc in c)} 格，每块 ≤2 格）",
    coords=[[round(x), round(z)] for x, z in cells], detail=[cc | {'cells': None} for cc in c],
    phen=f"原版格子可走，但 separate() 用圆形推开（r = 0.8×213.75 + 0.5×英雄半径 {st['map11']['champR']:.0f} = {0.8*213.75+0.5*st['map11']['champR']:.1f}）。按噪点阈值（≤2 格）过滤后为 0；局内放上去实测只被推开 5–8 单位，基本无感。",
    shot=dict(map='map11', champ='Garen', kind='place', x=3324, z=3358, frames=8, look=[3324, 3358], dist=1100, marks=[dict(x=3324, z=3358, c='yellow', t='放在这里(原版可站)'), dict(x=3211, z=3218, c='red', t='召唤水晶中心')]))
# ---- 大乱斗水晶 / 召唤水晶推开圈比 wad 半径小 ----
ring = [c for c in st['map12']['clusters'] if c['type'] == 'passwall' and not c['noise'] and ('nexus/nexus' in c['near'] or 'inhibitor/inhibitor' in c['near'])]
rs = [a for a in st['map12']['align'] if a['kind'] in ('nexus', 'inhibitor')]
add(id='A8', map='map12', sev='P2', type='穿墙（静态）', title=f"大乱斗水晶枢纽 / 召唤水晶的推开圈比 wad 半径小，外圈 {sum(c['n'] for c in ring)} 格能踩进去",
    coords=[[round(a['x']), round(a['z'])] for a in rs], detail=ring,
    phen=f"推开半径 0.8R + 0.5×{st['map12']['champR']:.0f}：水晶 {0.8*304+0.5*st['map12']['champR']:.0f}（wad 304）、召唤水晶 {0.8*213.75+0.5*st['map12']['champR']:.0f}（wad 213.75），差出的圆环 {sum(c['n'] for c in ring)} 格。原版建筑的寻路碰撞半径是否就是 wad radius（推断，未核实）。",
    shot=dict(map='map12', champ='Garen', kind='place', x=rs[0]['x'] + 0, z=rs[0]['z'], frames=8, look=[rs[0]['x'], rs[0]['z']], dist=1300, marks=[]))
nx = [a for a in rs if a['kind'] == 'nexus' and a['team'] == 100][0]
import math as _m
for ang in range(0, 360, 15):
    px, pz = nx['x'] + _m.cos(_m.radians(ang)) * 285, nx['z'] + _m.sin(_m.radians(ang)) * 285
    O = None
    break
issues[-1]['shot'] = dict(map='map12', champ='Garen', kind='place', x=nx['x'] + 285 * 0.7071, z=nx['z'] + 285 * 0.7071, frames=8, look=[nx['x'], nx['z']], dist=1300, marks=[dict(x=nx['x'], z=nx['z'], c='red', t='水晶枢纽中心(wad 半径304)'), dict(x=nx['x'] + 285 * 0.7071, z=nx['z'] + 285 * 0.7071, c='yellow', t='距中心285：原版应在建筑里')])
# ---- 峡谷凸角走不动 ----
J = wk['map11']['joy']; fw = [r for r in J if '前方可走却走不动' in r['flags']]
add(id='R7', map='map11', sev='P2', type='卡住（凸角）', title='峡谷凸墙角斜着走会被卡一下（moveToward 只沿 x / z 轴滑）',
    coords=[[r['x'], r['z']] for r in fw], detail=fw,
    phen=f"摇杆测试 {len(J)} 次里 {len(fw)} 次前方 150 内是空的但 1 s 只走了 75–96（应 340）。moveToward 两个轴都被挡就直接算「到达」，路点被丢掉。点地走路 540 次 0 失败，影响小。",
    shot=dict(map='map11', champ='Garen', kind='joy', x=fw[0]['x'], z=fw[0]['z'], dir=fw[0]['dir'], frames=30, look=[fw[0]['x'], fw[0]['z']], marks=[dict(x=fw[0]['x'] + fw[0]['dir'][0] * 400, z=fw[0]['z'] + fw[0]['dir'][1] * 400, c='white', t='摇杆指向(前方400)')]))
ORDER = ['R4', 'A1', 'R1', 'R3', 'R5', 'R2', 'A6', 'A2', 'A3', 'A5', 'A4', 'A7', 'A8', 'R7', 'R6']  # 严重程度：先峡谷；手机摇杆 / 塔穿越最显眼
issues.sort(key=lambda i: ORDER.index(i['id']))
for k, i in enumerate(issues): i['rank'] = k + 1
json.dump(issues, open(f'{D}/issues.json', 'w'), ensure_ascii=False, indent=1)
for i in issues: print(i['id'], i['sev'], i['map'], i['title'], i['coords'][:2])
