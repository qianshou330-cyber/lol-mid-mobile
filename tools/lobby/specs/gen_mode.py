# 生成 specs/mode.json（② 选择模式）。元素外框 = 文字笔画外框（与窗口中值差 > dev），颜色 = 窗口内最亮 / 最暗 3% 像素均值。
import json, sys
E, C = [], []
def t(id, name, win, dev, center=False, note='内容不同（繁体 → 国服简体）', **k):
    E.append(dict(id=id, name=name, window=win, dev=dev, content=True, center=center, note=note, min=2, **k))
t('title', '标题「選擇模式」→「选择模式」', [86, 8, 145, 27], 60)
t('center', '中央标题「玩家 VS 玩家」→「匹配模式」', [380, 52, 478, 70], 60, center=True)
t('locked', '左 1 项名「傳奇積分」→「峡谷之巅」', [105, 122, 148.5, 138], 14)
t('lockedSub', '左 1 项副标「於大師III解鎖」→「达到大师III解锁」', [105, 139, 170, 150], 10)
t('rank', '左 2 项名「積分對戰」→「排位赛」', [105, 190, 160, 205], 14)
t('pvp', '左 3 项名「玩家 VS 玩家」→「匹配模式」', [105, 251, 170, 265], 60)
t('hint1', '提示行白字', [326, 289, 432, 304], 0, lum=560)
t('hint2', '提示行金字', [434, 289, 507, 304], 0, lum=500)
t('reward', '奖励卡「再進行2場遊戲」', [668, 200, 732, 213], 45)
t('count', '进度数字「0/9,066」', [704, 230, 745, 243], 45, center=True, note='内容相同；原版字体比 Noto 窄，只比中心')
t('tab1', '页签「主要模式：S23」', [113, 363, 205, 381], 0, lum=560, note='内容相同；用亮度阈值（金色光晕不算）')
t('tab2', '页签「冒險模式」→「冒险模式」', [426, 363, 484, 381], 14, center=True)
t('tab3', '页签「自訂」→「自定义」', [704, 363, 745, 381], 14, center=True)

def al(id, name, win, note='烤在底图里的图形（同源像素），字块对齐只为证明没有整体偏移'):
    E.append(dict(id=id, name=name, window=win, kind='align', note=note))
al('a_ring', '中央圆环 + 金色双弧', [330, 80, 525, 280]); al('a_card', '奖励卡（图 + 卡框）', [662, 98, 745, 225]); al('a_avatar', '头像 + 段位徽', [662, 226, 700, 252])
al('a_back', '返回箭头', [58, 8, 84, 28]); al('a_help', '标题旁问号', [146, 9, 166, 27]); al('a_circ1', '左列圆徽 1（锁定）', [93, 112, 125, 150]); al('a_circ3', '左列圆徽 3（选中）', [93, 245, 125, 275])
al('a_hq', '提示行末问号', [506, 289, 524, 305])
def c(name, spot, text=False, tol=8, note='', **k): C.append(dict(name=name, spot=spot, text=text, tol=tol, note=note, **k))
tt = '文字峰值色（最亮 3% 像素均值）；前端页面像素比 3 后容差回到 ±8'
c('标题字色', [88, 10, 140, 25], True, 8, tt); c('中央标题字色', [388, 53, 462, 66], True, 8, tt)
c('选中项名字色', [107, 252, 165, 264], True, 8, tt); c('提示行白字色', [328, 291, 432, 304], True, 8, tt)
c('页签 1 字色', [115, 366, 200, 379], True, 8, tt); c('奖励卡字色', [670, 200, 732, 213], True, 8, tt)
c('置灰项名字色', [107, 125, 147, 138], True, 8, tt); c('页签 2 字色', [430, 366, 480, 379], True, 8, tt)
for n, s in [('底图·天空', [200, 30, 210, 40]), ('底图·山脉', [600, 330, 610, 340]), ('底图·卡片', [690, 150, 700, 160]), ('底图·进度条底', [690, 238, 700, 242]), ('底图·提示行底', [380, 287.5, 390, 289])]:
    c(n, s, note='烤在底图里（同源）')
d = dict(title='② 选择模式（真机图 ref_05 2796×1290）', ref='/workspace/share/aram3d/gaps/lobby/02_mode/ref/ref_05.png', ours='/workspace/share/aram3d/gaps/lobby/02_mode/ours/mode.png',
         ref_label='真机图 ref_05', ours_label='gap/lobby', elements=E, colors=C, text_regions=[e['window'] for e in E])
json.dump(d, open('tools/lobby/specs/mode.json', 'w'), ensure_ascii=False, indent=1)
