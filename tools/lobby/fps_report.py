#!/usr/bin/env python3
"""把 fps.ts 的 json 汇成 markdown 表（logs/fps_compare.md 的「帧率自适应」一节）。用法：python3 tools/lobby/fps_report.py <logs 目录>"""
import json, sys, statistics as st
L = sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/gaps/lobby/logs'
def load(t): return json.load(open(f'{L}/fps_{t}.json'))['rounds']
PG = [('home', '前端：大厅主页'), ('mode', '前端：选模式'), ('party', '前端：派对房间（③ 新页）'), ('ingame', '进局后（峡谷）')]
def avg(rs, pg, k): return st.mean(r[pg][k] for r in rs)
def ratios(rs, pg): return '/'.join(str(r[pg].get('final_ratio', r[pg]['pixel_ratio'])) for r in rs)
def table(fixed, ad, title):
    F, A = load(fixed), load(ad); o = [f'### {title}', '', f'（固定 3：{len(F)} 轮；自适应：{len(A)} 轮）', '', '| 页面 | 像素比 固定→自适应结束时 | 平均帧率 固定→自适应 | 1% low 固定→自适应 |', '|---|---|---|---|']
    for pg, nm in PG:
        o.append(f"| {nm} | {F[0][pg]['pixel_ratio']} → {ratios(A, pg)} | {avg(F, pg, 'avg_fps'):.1f} → {avg(A, pg, 'avg_fps'):.1f} | {avg(F, pg, 'low1_fps'):.1f} → {avg(A, pg, 'low1_fps'):.1f} |")
    o += ['', '降档过程（每轮；t = 打开页面后的秒数，含首屏加载 / 1.5 秒起步缓冲）：', '']
    for i, r in enumerate(A, 1):
        ev = r['party']['events']; o.append(f'- 第 {i} 轮：' + '；'.join(f"{e['t']}s {e['from']}→{e['to']}（{e['why']}，该 0.5 秒窗口 {e['fps']}fps）" for e in ev))
        d = [e for e in ev if e['why'] == '降档']; first = d[0]['t'] if d else None; last_first_run = [e for e in d if e['t'] < 20]
        if last_first_run: o.append(f"  - 首次降档在 {last_first_run[0]['t']}s，降到最终档用了 {last_first_run[-1]['t'] - last_first_run[0]['t']:.1f}s（首次降档到最后一次降档）")
    return '\n'.join(o) + '\n'
print(table('fixed3', 'adaptive', '默认画质档（headless 手机起点 = 低）') + '\n' + table('fixed3_high', 'adaptive_high', '强制「高」画质档（?quality=high）'))
