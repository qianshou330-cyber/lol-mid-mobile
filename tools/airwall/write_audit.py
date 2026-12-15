"""空气墙排查：汇总写 /workspace/share/aram3d/gaps/airwall/AUDIT.md"""
import json, os
A = '/workspace/share/aram3d/gaps/airwall'; D = f'{A}/data'
L = lambda f: json.load(open(f'{D}/{f}'))
st = {m: L(f'static_{m}.json') for m in ['map11', 'map12']}; wk = {m: L(f'walk_{m}.json') for m in ['map11', 'map12']}; ds = {m: L(f'dash_{m}.json') for m in ['map11', 'map12']}
nb = L('nearest_bias.json'); iss = L('issues.json'); shots = json.load(open(f'{A}/shots/shots.json'))
MN = {'map11': '峡谷', 'map12': '大乱斗'}
o = []; w = o.append
w('# aram3d 空气墙 / 穿墙排查（只查不改）\n')
w('- 日期：2026-12-09（UTC+8）；代码基准：`gap/gameplay2` HEAD `bfb2129`，临时只读 worktree `/workspace/aram3d_airwall`（已删除）。没改 `src`，没提交、没合并、没 push、没部署。')
w('- 工具：`/workspace/share/aram3d/gaps/airwall/tools/`（static_compare / nearest_bias / walk_test / dash_test / shots / build_issues / report / write_audit）；原始数据 `data/`；截图 `shots/`；热力图 `heatmap_map11.png`、`heatmap_map12.png`。')
w('- 严重程度：P0 卡死 / 进入地图外；P1 主要通道或核心操作的空气墙 / 穿墙；P2 边缘细节。**本轮没发现 P0。**')
w('- 标注：「推断」= 没有原版实测；「Wiki」= 非 wad 读数；「未核实」= 还没验证。\n')
w('## 1. 原版导航格：来源和对齐\n')
w('| 地图 | 原版文件（wad 解出，本机已有） | 游戏实际读取 | 原点 min (x, z) | 格子 | 尺寸 | 逐格一致 |')
w('|---|---|---|---|---|---|---|')
for m in ['map11', 'map12']:
    s = st[m]; h = s['header']
    w(f"| {MN[m]} | `assets_riot/raw/assets/maps/navgrid/{m}/{os.path.basename(s['rawFile'])}` | `assets_riot/public/riot/map/{m}/navgrid.bin` | ({h['min'][0]:.2f}, {h['min'][2]:.2f}) | {h['cellSize']:.0f} | {h['W']}×{h['H']} | 标志位 {s['flagSame']}/{s['N']}，墙位 {s['wallSame']}/{s['N']} |")
w('')
w('- 格子 ↔ 世界坐标：`cx = floor((x − min.x) / 50)`，`cz = floor((z − min.z) / 50)`，格心 = `min + (c + 0.5) × 50`（与 `src/game/nav.ts cellOf` 相同；aimesh_ngrid v7.1 头里直接写着 min / cellSize / 尺寸，游戏 map.json 头逐项相同）。')
w('- 峡谷用哪份：`map11.bin` MapSkins/Default 的 `mNavigationMesh` = `AIPath_SRX_2.aimesh_ngrid`（游戏用的就是它）；老的 `AIPath.aimesh_ngrid`（Odyssey / 星之守护者等皮肤用）和它差 693 个墙格，不参与对比。')
a11 = st['map11']['align']; a12 = st['map12']['align']
w(f"- 对齐校验：峡谷 {sum(1 for a in a11 if a['struct'])}/{len(a11)} 个建筑（塔、召唤水晶、水晶枢纽、泉水塔）中心正好落在原版 StructureWall 格（flag 70 = 墙 + 建筑墙 + 透明墙）；大乱斗两座泉水塔落在墙格（flag 2 / 66），其余 12 个建筑落在可走格（原版 Map12 导航格不含建筑墙，靠单位碰撞，推断）。英雄出生点由 nearestWalkable 取格心，都在可走格。")
w(f"- 可走区连通性：两图可走格都只有 1 个连通块（8 邻接、禁止切角，同 A*），没有能落进去出不来的孤岛；两个可走格只靠一个角相连的「斜缝」0 处。")
w('')
w('## 2. 逐格对比（静态）\n')
w(f"判定：原版「英雄中心可站」= 原版格子不是墙（大乱斗再扣掉建筑 wad 半径圆，推断）；我们 = `nav.walkable()` 再扣掉 `world.separate()` 的建筑推开圈（只推非防御塔建筑，r = 0.8R + 0.5×英雄半径 {st['map11']['champR']:.0f}，推出点可走才推）。连通块按 8 邻接聚类，**噪点阈值：≤ {st['map11']['noiseThreshold']} 格的块算边缘噪点**。\n")
w('| 地图 | 空气墙（原版能走、我们走不了） | 穿墙（原版走不了、我们能进） |')
w('|---|---|---|')
for m in ['map11', 'map12']:
    T = st[m]['totals']
    f = lambda t: f"{T[t]['cells']} 格 / {T[t]['cells']*2500:,} 平方单位（{T[t]['clusters']} 块；过滤噪点后 {T[t]['realClusters']} 块 {T[t]['realCells']} 格）"
    w(f"| {MN[m]} | {f('airwall')} | {f('passwall')} |")
w('')
w('- **地形本身零差异**：游戏直接读原版导航格，墙位逐格 100% 一致。静态差异全部来自建筑碰撞：')
w(f"  - 峡谷：只有蓝方中路 / 下路召唤水晶推开圈比原版建筑墙大出 3 格（每块 ≤2 格，噪点；局内实测只推开 5–8 单位）。")
ring = [c for c in st['map12']['clusters'] if c['type'] == 'passwall' and not c['noise']]
w(f"  - 大乱斗：8 座防御塔各 9–12 格能直接踩进去（塔不参与推开），2 座水晶枢纽 / 2 座召唤水晶推开圈比 wad 半径小，外圈 {sum(c['n'] for c in ring if 'nexus/nexus' in c['near'] or 'inhibitor/inhibitor' in c['near'])} 格能踩进去。")
w('- 热力图（红 = 空气墙格，蓝 = 穿墙格，橙 = 动态测试失败点密度，白圈 = 问题编号）：`heatmap_map11.png`、`heatmap_map12.png`。\n')
w('## 3. 自动化走路测试（headless，真实 World.step / cmdMove）\n')
w('测试点自动分类（地形边缘、墙角内 / 外、窄口、草丛、河道、野怪营地、塔和水晶附近、泉水和基地出口），每类随机 60 个；英雄盖伦（移速 340）。\n')
w('| 测试 | 峡谷 | 大乱斗 |'); w('|---|---|---|')
for k, lab in [('joy', '摇杆贴墙（每 1/30 s cmdMove 前方 400，墙法线 0/±45/±70°，1 s）'), ('click', '点地走路（到 600–2000 外随机可走点）'), ('struct', '建筑穿越（从建筑一侧走到另一侧）')]:
    cells = []
    for m in ['map11', 'map12']:
        S = wk[m]['summary'][k]
        if k == 'struct': cells.append(f"{S['passedThrough']}/{S['n']} 次穿过（塔 {S['byKind']['turret']}，召唤水晶 {S['byKind']['inhibitor']}，水晶 {S['byKind']['nexus']}）" + ('；峡谷建筑本身是墙格，绕着走' if m == 'map11' else ''))
        else: cells.append(f"{S['n']} 次：" + '，'.join(f"{a} {b}" for a, b in S.items() if a != 'n'))
    w(f"| {lab} | {cells[0]} | {cells[1]} |")
w('')
w('- 卡进墙 0 次、超出地图 0 次；峡谷点地走路 540 次全部按时到达。')
w('- 贴墙滑动：点地走路时能沿墙绕；**手机摇杆**推墙时有「反向」「不滑」两类问题（见 #1 / #7），根因是 `nav.nearestWalkable()`（见 #5）。')
w('- 大乱斗点地失败的全部在水晶枢纽 / 召唤水晶旁（见 #8）。\n')
w('## 4. 闪现 / 位移测试\n')
w('原版规则（Wiki，非 wad 读数）：Dash 页「大多数冲刺可以穿过地形，终点要在可走区；终点在墙里会放到附近可走点，走过墙一半以上可落到墙后」，薇恩 Q（Tumble）等列在「受地形阻挡」；Blink 页「瞬移终点在墙里 → 放到最近的可走点，可借此越过过半的墙」。任务书写的规则是「闪现撞墙落到墙前最近可走点」，和 Wiki 不一致，两种都对照了。\n')
w('测试点：贴墙格朝墙法线 0/±30° 施放，只统计路上有墙的情况。「应过墙未过」= 原版期望落点在墙后、我们停在墙前；「穿墙线段」= 冲刺过程中某一帧的位移线段穿过墙格。\n')
w('| 技能 | 规则 | 峡谷：次数 / 一致 / 应过墙未过 / 不该过却过 / 落点偏差 / 穿墙线段 | 大乱斗：同左 |'); w('|---|---|---|---|')
for k in ds['map11']['spells']:
    r = []
    for m in ['map11', 'map12']:
        v = ds[m]['spells'][k]; r.append(f"{v['n']} / {v['match']} / {v['应过墙未过']} / {v['不该过墙却过了']} / {v['落点偏差']} / {v.get('tunnel', '—')}")
    rule = {'pass': '冲刺可越墙', 'block': '受地形阻挡', 'blink': '瞬移'}[ds['map11']['spells'][k]['rule']]
    w(f"| {k} | {rule} | {r[0]} | {r[1]} |")
w('')
f11, f12 = ds['map11']['spells']['Flash'], ds['map12']['spells']['Flash']
w(f"- 闪现（`flashDest`，400）：和任务书规则一致 {f11['matchTaskRule']}/{f11['n']}（峡谷）、{f12['matchTaskRule']}/{f12['n']}（大乱斗）；和 Wiki 规则一致 {f11['match']}/{f11['n']}、{f12['match']}/{f12['n']}。落点在墙里 0 次。")
w('- 冲刺：撞墙后沿 x / z 轴滑或停（`moveToward` 每步只判终点），所以大多数「应过墙」的情况过不去；但步长 = 速度/30（劫 W 2600/30≈87、赵信 E 2500/30≈83，大于 50 的格子），加上切墙角，同一堵墙有时又能穿过去。薇恩 Q 原版受地形阻挡，我们峡谷 134/520 次到了墙另一侧。')
w('- 终点在墙里时用 `nearestWalkable()` 换点：伊泽瑞尔 E 峡谷 118/520 次超出射程 100 以上（最远 922，射程 475）；薇恩 Q 最远走了 570（射程 300）。\n')
w('## 5. 问题清单（按严重程度）\n')
w('| # | 级别 | 地图 | 类型 | 问题 | 主要坐标（世界 x, z） | 截图 |'); w('|---|---|---|---|---|---|---|')
for i in iss:
    sh = [f"[局内]({'shots/' + i['id'] + '_ingame.png'})"] + ([f"[局内2](shots/{i['id']}b_ingame.png)"] if i['id'] + 'b' in shots else []) + [f"[小地图](shots/{i['id']}_minimap.png)"]
    co = '；'.join(f"({x:.0f}, {z:.0f})" for x, z in i['coords'][:4]) + (f" 等 {len(i['coords'])} 处" if len(i['coords']) > 4 else '')
    w(f"| {i['rank']} | {i['sev']} | {MN[i['map']]} | {i['type']} | {i['title']} | {co} | {' '.join(sh)} |")
w('')
for i in iss:
    w(f"### #{i['rank']} {i['sev']} {MN[i['map']]}：{i['title']}\n")
    w(f"- 类型：{i['type']}；编号 {i['id']}")
    w(f"- 坐标：" + '；'.join(f"({x:.0f}, {z:.0f})" for x, z in i['coords'][:12]) + (f" 等 {len(i['coords'])} 处（全部见 data/issues.json）" if len(i['coords']) > 12 else ''))
    w(f"- 现象：{i['phen']}")
    for sid in [i['id'], i['id'] + 'b']:
        if sid in shots:
            s = shots[sid]; w(f"- 局内复现（{s['kind']} {s.get('champ', '')} {s.get('slot') or ''}）：起点 ({s['start'][0]:.0f}, {s['start'][1]:.0f}) → 终点 ({s['end'][0]}, {s['end'][1]})；截图 `shots/{sid}_ingame.png`")
    w(f"- 小地图：`shots/{i['id']}_minimap.png`\n")
w('## 6. 没法比对 / 未核实\n')
w('- **元素峡谷地形变化**：原版 map11.bin 的 MapNavGridOverlays 引用 `NavGrid_Chemtech.ngrid_overlay`、`NavGrid_Infernal_SEASONAL`、`NavGrid_Mountain_SEASONAL`、`NavGrid_Ocean_SEASONAL`、`NavGrid_Tunnel_Base`、`NavGrid_Cup_Base`、`NavGrid_AtakhanTop/Bot` 等覆盖层，本机 assets_riot 里没有（只有两份基础 aimesh_ngrid）。按规矩没下载、没解包，所以龙魂地形 / 阿塔坎地形下的空气墙没法比对；游戏里目前也没有地形变化（jungle.ts 只有龙魂效果）。')
w('- 峡谷 136 个可走格带 BlueTeamOnly / RedTeamOnly + TransparentWall 标志（flag 1088 / 1216 / 5184 / 5312 / 2112 / 2240 / 6208 / 6336，在两边基地内侧），游戏不读这些位。是否影响通行未核实（这组是 VisionPathingFlags，推断只跟视野有关）。')
w('- 原版大乱斗防御塔 / 水晶的碰撞半径按 wad `radius`（塔 88.4、召唤水晶 213.75、水晶 304）推断，没有原版实测。')
w('- 原版冲刺 / 闪现落点规则来自 Wiki，不是 wad 读数；「过半墙」的精确阈值和「最近可走点」的搜索方式未核实。任务书规则（墙前）和 Wiki 规则冲突，需要拍板。')
w('- 英雄碰撞按盖伦 radius（35）计算推开圈，别的英雄半径不同时圈大小会略变。')
w('- 截图是桌面 1280×720 SwiftShader；手机摇杆问题是 headless 按 touchHud.joyTick 的同一逻辑（每 1/30 s cmdMove 前方 400）复现的，真机未试。\n')
w('## 7. 清理\n')
w('- 临时 worktree `/workspace/aram3d_airwall` 已 `git worktree remove`；自己起的 vite（127.0.0.1:4299）已按 PID 关掉；没碰其它 worktree / 端口。')
open(f'{A}/AUDIT.md', 'w').write('\n'.join(o) + '\n')
print('written', len(o))
