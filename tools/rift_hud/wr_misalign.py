# 错位表（第 6 轮，分区域映射）：每个地标在「我们峡谷手机小地图」上的位置 vs 手游参考图上同一个点。
#  - 我们的位置：描图 JSON 里的 warp 三角网（与 src/ui/touch/riftMinimapWR.ts 同一算法）把世界坐标映到内框归一化，
#    CSS = 小地图外框左上 (57.9, 4.6) + 描边 0.67 + 归一化·(132 − 2·0.67)。
#  - 参考点：参考图原图设备像素 / (2796/852) = CSS（参考截图和我们的截图同一套 CSS 坐标）。
#    塔用模板匹配精修 + 中心对称补被挡的 3 座；营地用橙色图标分块；见 wr_warp.py。另列第 5 轮人工读数，作对照。
#  - 墙检查：点在描图多边形里（图层叠放顺序 地面→路→河→基地→墙，取最上层；没有任何多边形 = 底色，底色画的是墙色，也算墙）。
# 用法：python3 tools/rift_hud/wr_misalign.py <wr_probe.json（可选，浏览器里读的结构 / 营地世界坐标）>
import json, sys, numpy as np
from matplotlib.path import Path
J = '/workspace/aram3d/assets_riot/public/riot/ui/rift_minimap_wr.json'
SH = '/workspace/share/aram3d/gaps/rift_hud/wildrift/'
d = json.load(open(J)); Wp = d['warp']
K = 2796 / 852; MM = (57.9, 4.6, 132.0); BW = 0.67; S_ = MM[2] - 2 * BW
tris = [(np.array([Wp['w'][i] for i in t]), np.array([Wp['n'][i] for i in t])) for t in Wp['t']]
def aff(P, Q):
    A = np.c_[P, np.ones(3)]; return np.linalg.solve(A, Q)
def bary_in(P, x, z, eps=1e-9):
    a, b, c = P; den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
    l1 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (z - c[1])) / den; l2 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (z - c[1])) / den
    return l1 >= -eps and l2 >= -eps and 1 - l1 - l2 >= -eps
def w2n(x, z):
    for P, Q in tris:
        if bary_in(P, x, z): M = aff(P, Q); return np.array([x, z, 1.0]) @ M
    raise ValueError('outside mesh')
def css(x, z): u, v = w2n(x, z); return MM[0] + BW + u * S_, MM[1] + BW + v * S_
lay = {l['name']: l for l in d['layers']}
paths = {k: [Path(p['pts'] + [p['pts'][0]], closed=True) for p in l['polys'] if len(p['pts']) >= 3] for k, l in lay.items()}
def cls_at(x, z, r=0.0):
    u, v = w2n(x, z); top = None
    for k in ['ground', 'path', 'river', 'base', 'base_red', 'wall']:
        if sum(p.contains_point((u, v)) for p in paths[k]) % 2: top = k
    return ('base(红)' if top == 'base_red' else top) or '底色(墙色)'
ctrl = {c[0]: c for c in json.load(open(SH + 'wr_warp_points.json'))['control']}
old = {r[0]: r for r in json.load(open(SH + 'misalign_landmarks.json'))}
lane = {'top': '上路', 'mid': '中路', 'bot': '下路'}; tier = {'outer': '外塔', 'inner': '二塔', 'inhibitor': '高地塔'}
rows = []
def add(group, zh, key, wx, wz, oldkey=None, note=''):
    ox, oy = css(wx, wz)
    rp = ctrl.get(key); rx = ry = None
    if rp: rx, ry = rp[2][0] / K, rp[2][1] / K
    o = old.get(oldkey or zh); od = None
    if o and o[3] is not None: od = float(np.hypot(ox - o[3] / K, oy - o[4] / K))
    rows.append(dict(group=group, zh=zh, ours=(ox, oy), ref=(rx, ry) if rp else None, old=od, cls=cls_at(wx, wz), note=note))
for team, tz in (('blue', '蓝方'), ('red', '红方')):
    for t in ('outer', 'inner', 'inhibitor'):
        for l in ('top', 'mid', 'bot'):
            key = f'{team}_{t}_{l}'; zh = f'{tz}{lane[l]}{tier[t]}'
            note = '参考图上被挡，按中心对称补' if json.load(open(SH + 'wr_warp_points.json'))['turret_src'][key][2] == 'sym' else ''
            w = [c for c in [ctrl[key]]][0][1]
            add('塔', zh, key, w[0], w[1], note=note)
OTHER = [('水晶', '蓝方水晶', 'blue_nexus'), ('水晶', '红方水晶', 'red_nexus'), ('泉水', '蓝方泉水', 'blue_fountain'), ('泉水', '红方泉水', 'red_fountain'),
         ('龙坑', '大龙坑', 'baron'), ('龙坑', '小龙坑', 'dragon'),
         ('营地', '蓝方三狼', 'Order Wolves'), ('营地', '蓝方蓝 buff', 'Order Blue'), ('营地', '蓝方魔沼蛙', 'Order OwlBear'), ('营地', '红方蓝 buff', 'Chaos Blue'),
         ('营地', '蓝方红 buff', 'Order Red'), ('营地', '红方红 buff', 'Chaos Red'), ('营地', '红方魔沼蛙', 'Chaos OwlBear'), ('营地', '红方三狼', 'Chaos Wolves'),
         ('营地', '蓝方石甲虫', 'Order Small Golems'), ('营地', '红方石甲虫', 'Chaos Small Golems')]
for g, zh, key in OTHER:
    w = ctrl[key][1]; note = '参考图上没有泉水图标：放在内框角上（第 5 轮把水晶图标当成了泉水，已改正）' if g == '泉水' else ('V 图标的中心对称点（参考图大龙坑没有单独图标）' if key == 'baron' else '')
    add(g, zh, key, w[0], w[1], note=note)
# 不在参考图上的（只做墙检查）
probe = json.load(open(sys.argv[1])) if len(sys.argv) > 1 else None
extra = []
if probe:
    for s in probe['st']:
        if s['kind'] == 'turret' and s['sub'] == 'nexus': extra.append(('门牙塔', f"{'蓝' if s['team'] == 100 else '红'}方门牙塔", s['x'], s['z']))
        if s['kind'] == 'inhibitor': extra.append(('水晶（兵营）', f"{'蓝' if s['team'] == 100 else '红'}方兵营水晶", s['x'], s['z']))
extra += [('锋喙鸟', '蓝方锋喙鸟', 6969.0, 5422.0), ('锋喙鸟', '红方锋喙鸟', 7861.0, 9575.0), ('河蟹', '上河蟹', 4400.0, 9600.0), ('河蟹', '下河蟹', 10500.0, 5170.0)]
def stat(ds): return (float(np.mean(ds)), float(np.max(ds)), float(np.sqrt(np.mean(np.square(ds))))) if ds else (0, 0, 0)
out = ['# 错位表（第 6 轮，分区域映射）', '', '口径：CSS px（iPhone 16 横屏 852×393）。「我们」= 小地图上图标的位置（世界坐标经分片仿射）；「参考」= 手游参考图上同一个点；「第 5 轮」= 全局仿射下、对第 5 轮人工读数的错位（对照用；第 5 轮读数有几处读错了，见备注）。', '']
for grp in ['塔', '水晶', '泉水', '龙坑', '营地']:
    rs = [r for r in rows if r['group'] == grp]
    out += [f'## {grp}', '', '| 地标 | 我们 CSS (x, y) | 参考 CSS (x, y) | Δx | Δy | 距离 | 第 5 轮 | 底图类别 | 备注 |', '|---|---|---|---|---|---|---|---|---|']
    ds = []
    for r in rs:
        (ox, oy), rf = r['ours'], r['ref']
        dx, dy = ox - rf[0], oy - rf[1]; dd = float(np.hypot(dx, dy)); ds.append(dd)
        out.append(f"| {r['zh']} | ({ox:.1f}, {oy:.1f}) | ({rf[0]:.1f}, {rf[1]:.1f}) | {dx:+.1f} | {dy:+.1f} | {dd:.1f} | {'—' if r['old'] is None else f'{r[chr(111)+chr(108)+chr(100)]:.1f}'} | {r['cls']} | {r['note']} |")
    m, x, q = stat(ds); out += ['', f'{grp}：{len(ds)} 个，平均 {m:.2f}，最大 {x:.2f}，rms {q:.2f} CSS px。', '']
alld = [float(np.hypot(r['ours'][0] - r['ref'][0], r['ours'][1] - r['ref'][1])) for r in rows]
m, x, q = stat(alld); out += [f'**全部 {len(alld)} 个地标：平均 {m:.2f}，最大 {x:.2f}，rms {q:.2f} CSS px。**', '']
out += ['## 只做墙检查（参考图上没有对应图标）', '', '| 图标 | 世界 (x, z) | 我们 CSS (x, y) | 底图类别 |', '|---|---|---|---|']
walls = [r['zh'] for r in rows if r['cls'] in ('wall', '底色(墙色)')]
for g, zh, x_, z_ in extra:
    ox, oy = css(x_, z_); c = cls_at(x_, z_); out.append(f'| {zh} | ({x_:.0f}, {z_:.0f}) | ({ox:.1f}, {oy:.1f}) | {c} |')
    if c in ('wall', '底色(墙色)'): walls.append(zh)
out += ['', f"**落在墙里（含底色）的图标：{'、'.join(walls) if walls else '无'}。**", '']
open(SH + 'misalign_table.md', 'w').write('\n'.join(out) + '\n'); print('\n'.join(out))
json.dump([dict(r, ours=list(r['ours']), ref=list(r['ref'])) for r in rows], open(SH + 'misalign_r6.json', 'w'), ensure_ascii=False, indent=1)
