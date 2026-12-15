# 生成 specs/accept.json（⑤ 接受对战弹窗，原图 ref_04）。原图没有「拒绝」小字 → 那块不比（ignore）。
import json
SH = '/workspace/share/aram3d/gaps/lobby/05_accept/'
E, C = [], []
def t(id, name, win, dev, note='', **k): E.append(dict(id=id, name=name, window=win, content=k.pop('content', False), note=note, min=2, dev=dev, **k))
def al(id, name, win, note='烤在底图里的图形（同源像素），只为证明没有整体偏移'): E.append(dict(id=id, name=name, window=win, kind='align', note=note))
def c(name, spot, text=False, tol=8, note='', **k): C.append(dict(name=name, spot=spot, text=text, tol=tol, note=note, **k))
tt = '文字峰值色（最亮 3% 像素均值）'
t('head', '大字「進入對戰」→「进入对战」', [390, 199, 470, 222], 70, note='4 字对 4 字，繁 → 简字形')
t('sub', '副标「激鬥峽谷 · 玩家 vs 玩家 · 5V5」→「召唤师峡谷 · …」', [350, 226, 510, 237], 36, content=True, note='内容不同（激鬥峽谷 4 字 → 召唤师峡谷 5 字），只比上下 + 中心 x')
t('cnt', '计数「已接受：3/10」', [390, 241, 470, 256], 70, note='同内容')
t('btn', '键字「接受」', [410, 304, 450, 325], 0, lum=640, note='同内容')
al('a_ring_top', '进度环：顶部（着色器弧）', [380, 60, 480, 78], '环图块 = 原图展开的环带，着色器按剩余时间画弧：这里证明环位置 / 粗细 / 颜色对'); al('a_ring_right', '进度环：右侧', [548, 160, 566, 240]); al('a_ring_left', '进度环：左侧（含发白段）', [290, 160, 310, 270])
al('a_head', '进度环：环头（发白，剩余弧长终点）', [340, 285, 372, 318], '环头位置 = 剩余弧长 Lref（和原图同一时刻）'); al('a_gold', '圆面板金线', [292, 120, 308, 280]); al('a_tick', '外圈刻度环', [258, 150, 276, 250])
al('a_badge', '模式徽章', [385, 140, 470, 190]); al('a_btn', '梯形「接受」键框', [360, 290, 498, 336]); al('a_valley', '山谷夜景图', [330, 70, 530, 140])
c('大字色', [397, 203, 454, 216], True, 8, tt); c('副标字色', [356, 227, 496, 235], True, 8, tt); c('计数字色', [392, 244, 460, 254], True, 8, tt); c('键字色', [412, 306, 446, 322], True, 8, tt)
for n, s in [('环·顶部蓝', [426, 65, 430, 69]), ('环·右侧蓝', [556, 195, 560, 199]), ('环·左侧发白段', [303, 238, 307, 242]), ('空轨道（环头之后）', [334, 288, 338, 292]), ('山谷天空', [450, 100, 460, 110]), ('山谷下部', [500, 250, 510, 258]), ('键面', [400, 298, 408, 304]), ('背景·模糊房间左', [60, 200, 70, 210]), ('背景·模糊房间右', [780, 200, 790, 210])]: c(n, s, note='底图 / 环：同源' if n.startswith(('环', '空')) is False else '进度环（着色器弧，贴图同源）')
ref, ours = SH + 'ref/ref_04_accept.png', SH + 'ours/accept.png'
d = dict(title='⑤ 接受对战弹窗（真机图 ref_04 2796×1290，已接受 3/10，环头位置同原图）', ref=ref, ours=ours, ref_label='真机图 ref_04', ours_label='gap/lobby', elements=E, colors=C, text_regions=[e['window'] for e in E if e.get('kind') != 'align'], ignore=[[505, 298, 552, 330]])
json.dump(d, open('tools/lobby/specs/accept.json', 'w'), ensure_ascii=False, indent=1)
