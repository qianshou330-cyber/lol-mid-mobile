#!/usr/bin/env python3
"""部署第 ① 步：大乱斗单人一局用到的素材清单（可重复跑）。

素材源 = assets_riot/public（主工作区软链接，只读） ∪ .gap_assets/public（程序2 补转的原版素材；同路径以 assets_riot 为准，与 dev server 一致）。
规则（每个文件都记一条理由）：
  A. 代码 / config 里写死的 /riot/... 路径（字符串字面量）
  B. 按加载代码展开的模板路径（英雄池、皮肤、银行、包等，见下面各段注释）
  C. 已纳入的 JSON 里引用的文件（tex/…、unit.json 的贴图、vfx assets.json 等），递归
  D. 实测：capture/*.json 里 dev server 一局中真实请求到的 /riot/ 文件（拿来核对，A–C 漏掉的会补进并标「实测补」）
峡谷专属（map11、sru_ 野怪、峡谷前端/图标/音频银行等）默认不收；设 ARAM3D_RIFT=1 时收峡谷 + 分段 map + riot_m512。不设时输出必须与改前逐字节相同。
用法：python3 tools/deploy/asset_manifest.py <输出 json> [capture 目录]
"""
import json, os, re, sys, glob

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
# 第三个源：/workspace/aram3d_store/.gap_assets/public（商城 / 藏品 / 到账提示切图，gap/store 分支落地时只放在那个 worktree，已合进 master 的代码要用）
SRCS = [os.path.join(ROOT, 'assets_riot/public'), os.path.join(ROOT, '.gap_assets/public'), '/workspace/aram3d_store/.gap_assets/public']
RIFT = os.environ.get('ARAM3D_RIFT') == '1'  # 峡谷手机版：收峡谷 + 分段 map + riot_m512；默认关，输出不变
OUT = sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/deploy/1_assets_build/manifest.json'
CAP = sys.argv[2] if len(sys.argv) > 2 else '/workspace/share/aram3d/deploy/1_assets_build/capture'

# ---------- 素材全集（相对 public/ 的路径，如 riot/tex/x.ctex）----------
ALL = {}
for s in reversed(SRCS):  # 后写的覆盖：assets_riot 优先
    for r, _, fs in os.walk(s):
        for f in fs:
            p = os.path.join(r, f); ALL[os.path.relpath(p, s)] = p
def size(p): return os.path.getsize(ALL[p])

# 带峡谷：用 .gap_assets 里带 parts 的 map.json 覆盖 assets_riot 的，并把 5 个分段登记进 ALL（运行时读分段，不读 map.bin）
if RIFT:
    GAP = SRCS[1]
    for mid in ('map11', 'map12'):
        pj = f'riot/map/{mid}/map.json'
        gp = os.path.join(GAP, pj)
        if os.path.exists(gp):
            try: parts = json.load(open(gp, encoding='utf-8')).get('parts')
            except Exception: parts = None
            if parts:
                ALL[pj] = gp
                for part in parts:
                    rel = f"riot/map/{mid}/{part['file']}"
                    fp = os.path.join(GAP, rel)
                    if os.path.exists(fp): ALL[rel] = fp

CH = [c['id'] for c in json.load(open(os.path.join(ROOT, 'config/champions.json')))['champions']]
CHL = [c.lower() for c in CH]

# ---------- 峡谷专属（排除）----------
RIFT_PATTERNS = [
    (r'^riot/map/map11/', '峡谷地图 map11'),
    (r'^riot/tex/map11__', '峡谷地图贴图 map11（大乱斗不引用）'),
    (r'^riot/tex/(sru_|sruap_)', '峡谷单位贴图（野怪 / 峡谷小兵 / 峡谷建筑）'),
    (r'^riot/units/(sru_|sruap_)', '峡谷单位（野怪 / 峡谷小兵 / 峡谷建筑）'),
    (r'^riot/units/vfxmesh_sru_', '峡谷野怪特效网格'),
    (r'^riot/rules/map11\.json$', '峡谷规则'),
    (r'^riot/rules/summoners\.json$', '召唤师技能规则（只有峡谷加载，data.ts mode=classic）'),
    (r'^riot/minimap/map11\.png$', '峡谷小地图'),
    (r'^riot/frontend/rift/', '峡谷前端（模式切换在生产版隐藏）'),
    (r'^riot/audio/(sru_|srx_global/|env_map11|env_global_emitters/)', '峡谷音频银行（gameSound.preload 只在 W.jungle / classic 时加载）'),
    (r'^riot/audio/mus_global/', '全局音乐银行（代码不引用；大乱斗用 mus_map12）'),
    (r'^riot/audio/items_global/', '饰品眼 / 控制守卫音效（大乱斗不创建 W.wards，生产版不构造 WardFx）'),
    (r'^riot/vfx/jungle/', '峡谷野怪光环特效包（生产版大乱斗不构造 JungleAura）'),
    (r'^riot/vfx/wards/', '眼 / 扫描特效包（生产版大乱斗不构造 WardFx）'),
    (r'^riot/units/(yellowtrinket|bluetrinket|jammerdevice)_', '眼单位（大乱斗没有眼）'),
    (r'^riot/units/vfxmesh_global_trinket_', '眼特效网格（大乱斗没有眼）'),
    (r'^riot/hud/announce/(baron|dragon|sru_voidgrub|sruriftherald)_?circle', '峡谷史诗野怪公告图标'),
    (r'^riot/hud/announce/underline_(cloud|infernal|mountain|ocean|void)\.png$', '峡谷龙 / 虚空公告下划线'),
    (r'^riot/hud/buffs/(3513_|crestof|s3_crest|dragon|elder_|exalted|hungerofthevoid|riftherald|stage\dinfernal|touchofthevoid|buffcamp)', '峡谷野怪 / 龙 / 男爵增益图标'),
]
LOGO_PATTERNS = [
    (r'^riot/frontend/login/lol-logo\.png$', '生产版不显示带「LEAGUE OF LEGENDS」字样的标志'),
    (r'^riot/frontend/loading/lol_icon\.png$', '生产版不显示 LoL 标志'),
]
NOT_USED = [
    (r'^riot/units/lolking_', 'lol-model-viewer 备用模型：所有英雄都有 riot 来源模型，生产版不走 lolking'),
    (r'^riot/units/_recall_clips_report\.json$', '转换报告'),
    (r'^riot/vfx/index\.json$', '转换报告（运行时不读）'),
    (r'(^|/)(report|troybin_report|convert_report)\.json$', '转换报告（运行时不读）'),
    (r'^riot/frontend/manifest\.json$', '拉取清单（运行时不读）'),
]
def rift_reason(p):
    for rx, why in ([] if RIFT else RIFT_PATTERNS) + LOGO_PATTERNS:
        if re.search(rx, p): return '峡谷专属/生产版不用：' + why
    for rx, why in NOT_USED:
        if re.search(rx, p): return '未使用：' + why
    return None

inc = {}   # p -> reason
def add(p, why):
    if p in ALL and p not in inc: inc[p] = why; return True
    return False

# ---------- A. 代码 / config 里的字面量 ----------
code_files = glob.glob(os.path.join(ROOT, 'src/**/*.ts'), recursive=True) + glob.glob(os.path.join(ROOT, 'config/*.json')) + [os.path.join(ROOT, f) for f in ('game.html',)]
code_text = {f: open(f, encoding='utf-8').read() for f in code_files}
LIT = re.compile(r"""['"`](/riot/[^'"`$\s]+)['"`]""")
for f, t in code_text.items():
    for m in LIT.finditer(t):
        s = m.group(1).lstrip('/').split('?')[0]
        add(s, 'A 代码字面量：' + os.path.relpath(f, ROOT))
# 代码里所有字符串字面量（供 B 段「按名字拼路径」用）
STR = set(m.group(1) for t in code_text.values() for m in re.finditer(r"""['"`]([^'"`\n$]{1,200})['"`]""", t))

# ---------- B. 模板路径展开 ----------
# B1 英雄：rules / ddragon / 前端 / 模型（每个皮肤目录）/ 音频银行
for c, cl in zip(CH, CHL):
    add(f'riot/rules/champions/{c}.json', 'B data.ts loadChampRules')
    add(f'riot/ddragon/16.22.1/data/zh_CN/champion/{c}.json', 'B data/ddragon.ts loadChampion')
    add(f'riot/ddragon/16.22.1/img/champion/{c}.png', 'B ddragon 英雄头像')
    for p in ALL:
        if p.startswith(f'riot/frontend/champ/{c}/'): add(p, 'B 前端英雄图（选人 / 加载 / 藏品）')
        if re.match(rf'^riot/units/{cl}_skin\d+/', p): add(p, 'B 英雄模型（所有已转皮肤：蓝方默认 / 红方换色 / 藏品可选）')
        if p.startswith(f'riot/audio/sfx_{cl}/') or p.startswith(f'riot/audio/vo_{cl}/'):
            pass  # 见 B4 银行
for p in ALL:
    # B2 地图 / 小地图 / 规则 / ddragon 公共数据 / 前端 / 界面（小目录整目录收，峡谷专属在下面排除）
    prefixes = [('riot/map/map12/', 'B loadMap(map12) / fogView'), ('riot/minimap/', 'B minimap.ts'), ('riot/rules/', 'B data.ts 规则'),
                 ('riot/ddragon/', 'B ddragon（装备 / 技能 / 被动图标与数据）'), ('riot/frontend/', 'B 前端流程（front/store/collection）'),
                 ('riot/hud/', 'B 局内 HUD'), ('riot/ux/', 'B 局内 UX 图集'), ('riot/itemshop/', 'B 商店提示'), ('riot/fonts/', 'B 字体'),
                 ('riot/units/ha_', 'B 大乱斗单位（小兵 / 神龛塔 / 血包 / 传送门 / 装饰）'), ('riot/units/index.json', 'B loader.loadIndex'),
                 ('riot/audio/fe/', 'B 前端声音 sounds.ts（按键名拼路径）'), ('riot/frontend/', 'B 前端')]
    if RIFT:
        prefixes += [('riot/map/map11/', 'B loadMap(map11) / fogView'),
                     ('riot/units/sru_', 'B 峡谷单位（野怪 / 峡谷小兵 / 峡谷建筑）'),
                     ('riot/units/sruap_', 'B 峡谷单位（sruap）')]
    for pre, why in prefixes:
        if p.startswith(pre): add(p, pre and why)
# 大乱斗建筑皮肤：map12 placements + 神龛塔
m12 = json.load(open(ALL['riot/map/map12/map.json']))
for pl in m12['placements']:
    u = pl.get('unit')
    if u:
        for p in ALL:
            if p.startswith(f'riot/units/{u}/'): add(p, 'B map12 placements 单位')
if RIFT and 'riot/map/map11/map.json' in ALL:
    m11 = json.load(open(ALL['riot/map/map11/map.json']))
    for pl in m11['placements']:
        u = pl.get('unit')
        if u:
            for p in ALL:
                if p.startswith(f'riot/units/{u}/'): add(p, 'B map11 placements 单位')
# B3 vfx 包：大乱斗会加载的包（runtime.loadPack / preloadPack）+ 旧粒子贴图（vfx.ts / nexusFx.ts 按名字拼 .png）
for pack in ['structures', 'champions', 'controls', 'fountain', 'recall']:
    add(f'riot/vfx/{pack}/defs.json', f'B vfx 包 {pack}'); add(f'riot/vfx/{pack}/assets.json', f'B vfx 包 {pack}')
add('riot/vfx/controls/targeters.json', 'A targeting.ts')
# vfx/faithful：英雄包补充字段（runtime.ts mergeExtra 用 BASE + 'defs.vfxf.json' 拼路径，A 段字面量扫不到）；缺了它线上静默跳过 fresnel 等补充字段，必须与 defs.json 一起发
add('riot/vfx/champions/defs.vfxf.json', 'B runtime.ts mergeExtra（vfx/faithful 补充字段，须与 defs.json 同发）')
if RIFT:
    for pack in ['jungle', 'wards']:
        add(f'riot/vfx/{pack}/defs.json', f'B vfx 包 {pack}（JungleAura / WardFx）')
        add(f'riot/vfx/{pack}/assets.json', f'B vfx 包 {pack}（JungleAura / WardFx）')
    # B3e：召唤师粒子包只进峡谷清单（if RIFT）。不设 ARAM3D_RIFT 时不加，以免 no-RIFT 清单多文件、破坏「不设时清单逐字节相同」闸门。
    # report.json 是转换报告，运行时不读，靠 NOT_USED 排除；这里只 add defs/assets，C 段会收 tex/mesh。
    add('riot/vfx/summoners/defs.json', 'B vfx 包 summoners（SummonerFx，仅峡谷包）')
    add('riot/vfx/summoners/assets.json', 'B vfx 包 summoners（SummonerFx，仅峡谷包）')
for p in ALL:
    m = re.match(r'^riot/vfx/(nexus|turret|ha_ap_healthrelic)/([^/]+)\.png$', p)
    if m: add(p, f'B vfx/{m.group(1)}（按名字拼 .png 的小包，整包收）')
# vfx.ts：/riot/vfx/${path}.png，path 来自 config/spells.json、config/vfx_tex.json 和代码字符串
names = set(STR)
for f in ('config/spells.json', 'config/vfx_tex.json'):
    def walk(x):
        if isinstance(x, str): names.add(x)
        elif isinstance(x, dict): [names.add(k) or walk(v) for k, v in x.items()]
        elif isinstance(x, list): [walk(v) for v in x]
    walk(json.load(open(os.path.join(ROOT, f))))
for n in names:
    add(f'riot/vfx/{n}.png', 'B vfx.ts 旧粒子贴图（spells.json / vfx_tex.json 里的名字）')
# B4 音频银行：gameSound SHARED_GROUPS + 英雄 sfx/vo（audio_map.json）+ hudSound HUD_GROUPS
amap = json.load(open(os.path.join(ROOT, 'config/audio_map.json')))['champions']
banks = ['env_map12', 'buildings', 'minions', 'eog', 'gameplay', 'mus_map12', 'announcer', 'hud', 'misc_map12']
for c in CH:
    if c in amap: banks += [amap[c]['sfx'], amap[c]['vo']]
if RIFT:
    for p in ALL:
        m = re.match(r'^riot/audio/([^/]+)/index\.json$', p)
        if m and re.match(r'^(sru_|srx_global$|env_map11|env_global_emitters$|items_global$)', m.group(1)):
            banks.append(m.group(1))
def ev_wems(node, out):
    """事件树里所有能播的 wem：w（单个）和 seg（音乐段，gameSound.ts 按 seg 拼 /riot/audio/mus_map12/<seg>.ogg）"""
    if isinstance(node, list): [ev_wems(n, out) for n in node]; return
    if not isinstance(node, dict): return
    for k, v in node.items():
        if k == 'w' and isinstance(v, int): out.add(v)
        elif k == 'seg' and isinstance(v, list): out.update(x for x in v if isinstance(x, int))
        else: ev_wems(v, out)
for b in banks:
    ip = f'riot/audio/{b}/index.json'
    if not add(ip, f'B 音频银行 {b}'): continue
    gi = json.load(open(ALL[ip])); ws = set()
    for ev in gi.get('events', {}).values(): ev_wems(ev, ws)
    for w in ws: add(f'riot/audio/{b}/{w}.ogg', f'B 银行 {b} 的事件引用')

# ---------- C. JSON 引用闭包 ----------
def jstrings(x, out):
    if isinstance(x, str): out.add(x)
    elif isinstance(x, dict):
        for k, v in x.items(): jstrings(v, out)
    elif isinstance(x, list):
        for v in x: jstrings(v, out)
def resolve(s, base_dir):
    s = s.split('?')[0]
    if not s or len(s) > 300: return []
    c = []
    t = s.lstrip('/')
    if t.startswith('riot/'): c.append(t)
    else:
        c.append('riot/' + t)
        c.append(os.path.normpath(os.path.join(base_dir, t)))
    return [x for x in c if x in ALL]
done = set()
queue = [p for p in inc if p.endswith('.json')] + ['@config']
while queue:
    p = queue.pop()
    if p in done: continue
    done.add(p)
    ss = set()
    if p == '@config':
        for f in glob.glob(os.path.join(ROOT, 'config/*.json')):
            if not RIFT and os.path.basename(f) == 'billboard.json': continue  # 广告牌只在峡谷（mapId=map11）
            jstrings(json.load(open(f)), ss)
        base = 'riot'
    else:
        if rift_reason(p): continue
        try: jstrings(json.load(open(ALL[p])), ss)
        except Exception: continue
        base = os.path.dirname(p)
    for s in ss:
        for q in resolve(s, base):
            if rift_reason(q): continue
            if add(q, f'C JSON 引用：{p}') and q.endswith('.json'): queue.append(q)
            # unit 目录：unit.json 引用到就带上 mesh.bin 与动作
    # vfx skinned：值是 units/<id>
    if p.endswith('assets.json') and p.startswith('riot/vfx/'):
        a = json.load(open(ALL[p]))
        for v in (a.get('skinned') or {}).values():
            for q in ALL:
                if q.startswith(f'riot/units/{v}/'):
                    if add(q, f'C vfx 蒙皮网格：{p}') and q.endswith('.json'): queue.append(q)
# unit.json → 同目录 mesh.bin + clips
for p in list(inc):
    if p.startswith('riot/units/') and p.endswith('/unit.json'):
        d = os.path.dirname(p); u = json.load(open(ALL[p]))
        add(d + '/mesh.bin', 'C unit.json 网格')
        for c in (u.get('clips') or {}).values():
            if isinstance(c, dict) and c.get('file'): add(d + '/' + c['file'], 'C unit.json 动作')

# ---------- 排除峡谷 / 未使用 ----------
excluded = {}
for p in list(inc):
    r = rift_reason(p)
    if r: excluded[p] = r; del inc[p]
if RIFT:
    for mid in ('map11', 'map12'):
        pj = f'riot/map/{mid}/map.json'
        if pj in ALL:
            try: parts = json.load(open(ALL[pj], encoding='utf-8')).get('parts')
            except Exception: parts = None
            if parts:
                mb = f'riot/map/{mid}/map.bin'
                if mb in inc:
                    excluded[mb] = '已分段，运行时不读'; del inc[mb]
                elif mb in ALL and mb not in excluded:
                    excluded[mb] = '已分段，运行时不读'
                info = f'riot/map/{mid}/map.parts.json'
                if info in inc:
                    excluded[info] = '核对用，运行时不读'; del inc[info]
                elif info in ALL and info not in excluded:
                    excluded[info] = '核对用，运行时不读'
                for part in parts:
                    add(f"riot/map/{mid}/{part['file']}", 'B loader.loadMap 分段')
    idx = 'riot_m512/index.json'
    if add(idx, 'B loader.ts 手机降级贴图列表（INTERFACE §3）'):
        for rel in json.load(open(ALL[idx], encoding='utf-8')).get('files') or []:
            add('riot_m512/' + rel, 'B 手机降级贴图（≤512²，map11/map12）')

# ---------- D. 实测核对 ----------
cap_files = sorted(glob.glob(os.path.join(CAP, '*.json')))
seen = {}; problems = []
for cf in cap_files:
    d = json.load(open(cf))
    for r in d['requests']:
        u = r['u'].lstrip('/')
        if not u.startswith('riot/'): continue
        seen.setdefault(u, set()).add(os.path.basename(cf))
for u, sc in sorted(seen.items()):
    if u in inc: continue
    if u not in ALL: problems.append({'u': u, 'why': 'dev 请求了但源里没有（dev 也是 404）', 'scenarios': sorted(sc)}); continue
    r = rift_reason(u)
    if r: problems.append({'u': u, 'why': 'dev 里请求了、生产版排除（生产版代码已不再请求，见 src/app/site.ts 的开关；由 verify_site.ts 的 404 检查兜底）：' + r, 'scenarios': sorted(sc)}); continue
    if u in excluded: continue  # 已分段的 map.bin 等主动排除的，不因旧 capture 再加回来（不设 RIFT 时 excluded 在此之前只有 rift_reason，上面已处理，本行不触发）
    add(u, '实测补（A–C 没覆盖到）：' + ','.join(sorted(sc)))

for p in ALL:
    if p not in inc and p not in excluded:
        excluded[p] = rift_reason(p) or '未被任何规则引用（代码 / config / 已纳入 JSON 都没有指向它，实测也没请求）'

files = sorted(inc)
res = {
    'generated_by': 'tools/deploy/asset_manifest.py', 'sources': SRCS,
    'all': {'files': len(ALL), 'bytes': sum(size(p) for p in ALL)},
    'included': {'files': len(files), 'bytes': sum(size(p) for p in files)},
    'excluded_total': {'files': len(excluded), 'bytes': sum(size(p) for p in excluded)},
    'captured_paths': len(seen), 'captured_not_in_manifest': problems,
    'captured_not_in_manifest_note': 'dev 下 JungleAura / WardFx / 模式切换图标 / LoL 标志会被请求；生产版（__SITE__）不构造、不显示，所以不打包。源里没有的文件（dev 也取不到）单独标出。',
    'files': [{'p': p, 'b': size(p), 'why': inc[p], 'src': next(i for i, x in enumerate(SRCS) if ALL[p].startswith(x))} for p in files],
    'excluded': [{'p': p, 'b': size(p), 'why': excluded[p]} for p in sorted(excluded)],
}
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(res, open(OUT, 'w'), ensure_ascii=False, indent=0)
print(json.dumps({k: res[k] for k in ('all', 'included', 'excluded_total', 'captured_paths')}, ensure_ascii=False), '实测里被生产版排除的', len(problems), '源里没有的', sum(1 for x in problems if '源里没有' in x['why']))
