"""原版建筑爆炸 VFX 定义参数时间轴图（M5 爆炸对比用）。
读 assets_riot/public/riot/vfx/structures/defs.json（Riot 数据，本机），每个系统一张 PNG：
  每行一个发射器：深色条 = 发射窗口 [timeBeforeFirstEmission, lifetime]（与运行时同一语义），浅色条 = 最后一个粒子消失前；
  条内实线 = 粒子寿命内 Color.a（×birthColor.a）曲线，虚线 = scale0 曲线（归一化），左侧色块 = 寿命中点颜色；
  右侧标注混合模式 / 图元 / 发射量 / 粒子寿命 / 尺寸。竖线：触发事件、声音、动作碎裂等。
用法：research/.venv/bin/python tools/data/vfx_timeline.py [输出目录]"""
import json, sys, os
import matplotlib; matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib import font_manager as fm
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/M5/explosions/timeline'
os.makedirs(OUT, exist_ok=True)
for f in ['/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc']:
    if os.path.exists(f): fm.fontManager.addfont(f); plt.rcParams['font.family'] = fm.FontProperties(fname=f).get_name()
D = json.load(open(os.path.join(ROOT, 'assets_riot/public/riot/vfx/structures/defs.json')))

def curve(v, x, d):
    n = len(d)
    if not v: return list(d)
    def A(a):
        a = a if isinstance(a, list) else [a]
        return [a[i] if i < len(a) else (a[0] if a else d[i]) for i in range(n)]
    t, vs = v.get('t'), v.get('v')
    if not t or not vs:
        return A(v['c']) if 'c' in v else list(d)
    if x <= t[0] or len(vs) == 1: return A(vs[0])
    for i in range(1, len(t)):
        if x <= t[i]:
            k = (x - t[i - 1]) / max(1e-6, t[i] - t[i - 1]); a, b = A(vs[i - 1]), A(vs[i]); return [a[j] + (b[j] - a[j]) * k for j in range(n)]
    return A(vs[-1])
BLEND = {1: '透明', 3: '不透明(alpha测试)', 4: '叠加', 0: '叠加(0)', None: '叠加(缺省)'}
PRIM = {'VfxPrimitiveMesh': '网格', 'VfxPrimitiveRay': '射线', 'VfxPrimitiveArbitraryQuad': '任意面片'}
MAXL = 30

def window(e):
    s = e.get('timeBeforeFirstEmission') or 0; L = e.get('lifetime')
    if L is None: L = MAXL
    life = L - s if L > s else L
    pl = (e.get('particleLifetime') or {}).get('c', life) if e.get('particleLifetime') else life
    if e.get('particleLifetime') and e['particleLifetime'].get('rnd'):
        rn = e['particleLifetime']['rnd'][0]
        if rn: pl = pl * max(rn[1])
    end = s + (0 if e.get('isSingleParticle') else min(life, MAXL))
    return s, end, min(pl, MAXL)

def plot(path, sysdef, events, title, xmax=None):
    em = sysdef['emitters']; n = len(em)
    rows = []
    for e in em:
        s, end, pl = window(e); rows.append((e, s, end, pl))
    xm = xmax or min(14, max(end + pl for _, s, end, pl in rows) + 0.3)
    H = 0.42 * n + 2.4; fig, ax = plt.subplots(figsize=(16, H), dpi=110)
    for i, (e, s, end, pl) in enumerate(rows):
        y = n - 1 - i
        mid = curve(e.get('Color'), 0.5, [1, 1, 1, 1]); bc = curve(e.get('birthColor'), 0, [1, 1, 1, 1])
        col = [max(0, min(1, mid[j] * bc[j])) for j in range(3)]
        ax.barh(y, max(0.02, end - s), left=s, height=0.62, color='#3b5b92', alpha=0.95)
        ax.barh(y, end + pl - s, left=s, height=0.62, color='#3b5b92', alpha=0.25)
        ax.add_patch(plt.Rectangle((-0.022, y - 0.3), 0.016, 0.6, color=col, ec='k', lw=0.4, clip_on=False, transform=ax.get_yaxis_transform()))
        xs = [k / 40 for k in range(41)]
        a = [curve(e.get('Color'), x, [1, 1, 1, 1])[3] * bc[3] for x in xs]
        sc = [curve(e.get('scale0'), x, [1, 1, 1])[0] for x in xs]; sm = max(1e-6, max(abs(v) for v in sc))
        ax.plot([s + x * pl for x in xs], [y - 0.3 + 0.6 * min(1, v) for v in a], color='#ffcc33', lw=1.2)
        ax.plot([s + x * pl for x in xs], [y - 0.3 + 0.6 * v / sm for v in sc], color='#ff6666', lw=1, ls='--')
        rate = (e.get('rate') or {}).get('c'); sz = (e.get('birthScale0') or {}).get('c')
        sz = sz[0] if isinstance(sz, list) else sz
        prim = PRIM.get((e.get('primitive') or {}).get('type'), '面片')
        if (e.get('primitive') or {}).get('skn'): prim = '蒙皮网格'
        extra = (' 扭曲' if e.get('distortion') else '') + (' 侵蚀' if e.get('erosion') else '') + (' 地面' if e.get('isGroundLayer') else '') + (' 速度朝向' if e.get('isDirectionOriented') else '')
        txt = f"{BLEND.get(e.get('blendMode'), e.get('blendMode'))} | {prim}{extra} | {'单次 ' if e.get('isSingleParticle') else ''}{rate:g}{'' if e.get('isSingleParticle') else '/s'} | 寿命 {pl:.2f}s | 尺寸 {('%g' % round(sz, 1)) if sz is not None else '-'}"
        ax.text(xm + 0.05, y, txt, va='center', fontsize=7.5)
    for j, (t, lab, c) in enumerate(events):
        ax.axvline(t, color=c, lw=1.2, ls=':'); ax.text(t + 0.03, n + 0.1 + (j % 3) * 0.55, lab, va='bottom', ha='left', fontsize=8, color=c,
                                                         bbox=dict(fc='white', ec='none', alpha=0.8, pad=1))
    ax.set_yticks(range(n)); ax.set_yticklabels([e['name'] for e, *_ in rows][::-1], fontsize=8)
    ax.tick_params(axis='y', pad=16)
    ax.set_xlim(0, xm); ax.set_ylim(-0.7, n + 1.9); ax.set_xlabel('系统时间（秒，0 = 死亡动作第 0 帧 / 系统触发）')
    ax.grid(axis='x', alpha=0.3); fig.suptitle(title, fontsize=11, x=0.13, ha='left', y=1 - 0.12 / H)
    fig.text(0.13, 1 - 0.5 / H, '深色=发射窗口  浅色=到最后粒子消失  黄线=Color.a 随粒子寿命  红虚线=scale0（归一化）  左色块=寿命中点颜色（蓝方）', fontsize=8)
    plt.subplots_adjust(left=0.13, right=0.70, top=1 - 0.75 / H, bottom=0.6 / H)
    fig.savefig(path); plt.close(fig)

S = D['systems']
nex = S['Characters/Nexus/Skins/Skin24/Particles/HA_Order_Nexus_Explosion']
plot(f'{OUT}/nexus_HA_Order_Nexus_Explosion.png', nex,
     [(0, '触发+声音第0帧', 'g'), (2.25, '游戏演出跳过片头 2.25s', 'm'), (3.7, '声音爆炸层 delay 3.7s', 'r'), (4.0, '爆炸发射器 4.0s', 'k'), (4.1, '动作碎裂 ~4.1s', 'b'), (4.33, 'swirlies.troy(未实现)', 'gray')],
     'HA_Order_Nexus_Explosion（蓝/红共用，红方用 assetRemappingTable 换 14 张贴图）— 31 个发射器')
inh = S['Characters/Inhibitor/Skins/Skin22/Particles/HA_Order_Inhibitor_Explosion']
plot(f'{OUT}/inhibitor_HA_Order_Inhibitor_Explosion.png', inh, [(0, '死亡第0帧：声音+换子网格（系统触发时刻为推断）', 'g'), (1.4, '声音第4层 delay 1.4s', 'r')],
     'HA_Order_Inhibitor_Explosion（蓝/红共用，红方换 7 张贴图）— 10 个发射器')
for k, lab in [('HA_AP_Order_Turret_Shatter_03_Right', 'Destroyed_seq_B/C（游戏里用这个）'), ('HA_AP_Order_Turret_Shatter_03_Left', 'Destroyed_seq_A'), ('HA_AP_Order_Turret_Shatter_03', 'Destroyed_seq')]:
    plot(f'{OUT}/turret_{k}.png', S['Characters/Turret/Skins/Skin28/Particles/' + k], [(0, '第0帧：声音 break03 + State3', 'g'), (1.3, '1.3s 碎石子网格', 'b')],
         f'{k}（{lab}；蓝/红共用，红方换塔身贴图）— {len(S["Characters/Turret/Skins/Skin28/Particles/" + k]["emitters"])} 个发射器', xmax=7)
print('ok', os.listdir(OUT))
