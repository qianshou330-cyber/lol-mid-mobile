#!/usr/bin/env python3
# T-31 gap hud_arc：生成 ui_clone_table.md 里的「逐项换算表」（参考 819×378 → 852×393，再和我们的实测对）。
# 用法：python3 tools/shots/hud_arc_table.py > /workspace/share/aram3d/gaps/phonefix/ui_clone/_table_rows.md
# 参考坐标是我（程序2）从参考图目测量出来的，全部是估计（±2px，819 空间），不是像素级测量；程序里的数在 config/touch_controls.json 的 arc 段。
import json, sys
D = '/workspace/share/aram3d/gaps/hud_arc/logs'
A = json.load(open('/workspace/aram3d_hudarc/config/touch_controls.json'))['arc']
KX, KY = 852 / 819, 393 / 378
def cv(x, y): return (x * KX, y * KY)
ours = {}
for m in ('map12', 'map11'):
    d = json.load(open(f'{D}/check_after_{m}_852x393.json'))
    for r in d['rows']: ours.setdefault(r['n'], r)
    ours['_joy'] = d['joy']; ours['_extra'] = d.get('extra', {})
def oc(n):
    r = ours.get(n)
    if not r: return None
    return (r['x'] + r['w'] / 2, r['y'] + r['h'] / 2, min(r['w'], r['h']) / 2)
rows = []
def add(name, ref, note, onm=None, r=None, status=''):
    x, y = cv(ref[0], ref[1]); rr = (ref[2] * (KX + KY) / 2) if len(ref) > 2 else None
    o = oc(onm) if onm else None
    if r is not None: o = r
    d = ''
    if o: d = f'({o[0]-x:+.1f}, {o[1]-y:+.1f})'
    rows.append(f"| {name} | ({ref[0]:g}, {ref[1]:g})" + (f" r{ref[2]:g}" if len(ref) > 2 else '') + f" | ({x:.1f}, {y:.1f})" + (f" r{rr:.1f}" if rr else '') + f" | " + (f"({o[0]:.1f}, {o[1]:.1f})" + (f" r{o[2]:.1f}" if len(o) > 2 else '') if o else '—') + f" | {d} | {status} | {note} |")
S = A['skillR'] * A['skillHalo']
add('摇杆（暗红底盘 + 细金环 + 小黑圆头）', (A['joy'][0], A['joy'][1], A['joy'][2]), '底盘外半径 52；圆头半径 12.3。我们：浮动摇杆，空闲时停在这个位置；底盘 / 圆头尺寸按图。样式（暗红底 + 内细环）= 第二阶段', None, ours['_joy'] and (ours['_joy']['x'] + ours['_joy']['w'] / 2, ours['_joy']['y'] + ours['_joy']['h'] / 2, ours['_joy']['w'] / 2), '已对位')
add('普攻键（深色圆 + 金边 + 青色剑 + 外圈暗晕）', A['atk'], '半径 38.1（直径 = 0.20 屏高）。比旧版（r0.13H=51）小；图里普攻比技能大 1.65 倍', 'tc-atk', None, '已对位')
for k in 'QWER':
    sx, sy = A['skill'][k]
    add(f'技能 {k}（深色圆 + 灰细环 + 暗色外晕）', (sx, sy, S), f'图标圆半径 {A["skillR"]}，外晕半径 {S:.2f}（晕 = 命中区）。' + {'Q': '弧最下面一个', 'W': '', 'E': '', 'R': '弧最上面、在普攻键正上方（x 仅差 3.6px）'}[k], f'tc-skill:{k}', None, '已对位')
for k in 'QWE':
    sx, sy = A['skill'][k]
    add(f'加点键 {k}（青色小圆环 + 向上箭头）', (sx + A['plusD'][0], sy + A['plusD'][1], A['plusR']), '在对应技能的左上；图里 3 个：两个青环 + 一个金环（金环 = 目测推断为「可加点」强调态，不确定）。我们：青环，可加点时才显示', f'tc-plus:{k}', None, '已对位（金环态第二阶段）')
add('召唤师 1（橙色火焰图标 + 金边）', (A['sum'][0][0], A['sum'][0][1], A['sumR']), '左 = D（图是橙色火焰，推断为 D；顺序未核实）', 'tc-sum:D', None, '已对位')
add('召唤师 2（黄色人影图标 + 金边）', (A['sum'][1][0], A['sum'][1][1], A['sumR']), '右 = F', 'tc-sum:F', None, '已对位')
add('回城键（蓝色漩涡图标）', A['recall'], '图里在摇杆右上方、召唤师左边。我们：「回城」文字键；有现成图标 assets_riot/public/riot/hud/recall/teleporthome.png 可用（第二阶段，需确认）', 'tc-small.tc-recall', None, '已对位')
add('小键 A：右上（蓝色小兵图标 + 加号）', A['lastHit'], '目测推断 = 「补刀 / 攻击小兵」键（图标像棋子 + 加号）；我们的补刀键放这里（功能已有）', 'tc-small.tc-cs', None, '已对位')
add('小键 B：普攻正下方（菱形 + 向下箭头图标）', A['trinket'], '功能不确定（目测像饰品 / 眼位；没证据）。我们：把「饰品」放这里（峡谷才有）；大乱斗这个位置空着', 'tc-item.tc-ward:trinket', None, '已对位（底边被安全区上钳约 9px）')
add('装备主动 / 数字角标「1」圆键', (A['items'][0][0], A['items'][0][1], A['itemR']), '图里只有 1 个，在 R 键正上方。我们：主动装备最多 4 个，竖着往上排（699,130 → 91 → 51 ...），第 4 个放左边', 'tc-item', None, '已对位（第 1 个）')
add('小地图（圆角灰框，右下角缺角）', (A['mm'][0] + A['mm'][2] / 2, A['mm'][1] + A['mm'][2] / 2, A['mm'][2] / 2), '边长 126（= 0.333 屏高，旧版 0.34）。左边被安全区钳到 s.l+4（852 机型 s.l=62 → 比图右移 7.8px，图是 59pt 刘海机、我们的 iPhone 16 是 62）', 'mh-mm.tc-mm', None, '已对位（右移 7.8）')
add('队友头像 ×4（蓝环 + 头像 + 下方绿血条）', (A['heads']['x'], A['heads']['y'], A['heads']['r']), f'半径 {A["heads"]["r"]}，间距 {A["heads"]["step"]}，第一个中心 x={A["heads"]["x"]}（表中为第 1 个）。我们：同尺寸，随小地图一起右移', None, (lambda e: (e['cx'], e['cy'], e['r']))(ours['_extra']['head0']), '已对位（只显示）')
add('自己头像徽标（小地图左下角，绿环）', A['selfBadge'], '图里自己没有头像 / 血蓝条面板，只有这个小徽标。我们：同；原来的头像 + 等级 + 血 / 蓝条在 HUD 里藏掉（头顶血条承担，config arc.hideSelfBars 可恢复）', None, (lambda e: (e['cx'], e['cy'], e['r']))(ours['_extra']['pf']), '已对位 + 藏旧面板')
add('金币方块（金边 + 两枚金币 + 数字）', (A['mm'][0] + A['shop']['goldW'] / 2 - 2, A['mm'][1] + A['mm'][2] + A['shop']['dy'] + A['shop']['h'] / 2), '38×37.5；点它 = 商店（图里没说，沿用旧版）', 'mh-gold.tc-shop', None, '已对位')
add('推荐装备方块（图标 + 价格）', (A['mm'][0] + A['shop']['goldW'] + 4 + A['shop']['itemW'] / 2 - 2, A['mm'][1] + A['mm'][2] + A['shop']['dy'] + A['shop']['h'] / 2), '36 宽；点 = 买（沿用旧版一键买）', 'mh-qb', None, '已对位')
add('说明条（装备名 + 一行属性，半透明深底）', (A['mm'][0] + A['shop']['goldW'] + 4 + A['shop']['itemW'] + 2 + A['shop']['nameW'] / 2 - 2, A['mm'][1] + A['mm'][2] + A['shop']['dy'] + A['shop']['h'] / 2), '64 宽；我们：新增只读条，名称 + 第一条属性（如「+45 攻击」），不接触摸', None, (lambda e: (e['cx'], e['cy']))(ours['_extra']['qbn']), '已对位（新增）')
add('比分 / 时间 / KDA 条（右上，半透明深底顶到屏幕上沿）', ((A['score']['left'] + A['score']['right']) / 2, (A['score']['top'] + A['score']['h'] / 2)), f'x {A["score"]["left"]}–{A["score"]["right"]}，高 {A["score"]["h"]}。图里还有：蓝盾 + 蓝条、4000 金币数字、延迟 / FPS 小字——第二阶段', 'mh-score', None, '位置对位，内容第二阶段')
open('/dev/stdout', 'w').write('\n'.join(rows) + '\n')
