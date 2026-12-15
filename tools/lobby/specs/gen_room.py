# 生成 specs/room.json（③a 房间，原图 ref_08，右上「房间代码」弹窗区不比）和 specs/queue.json（③b 匹配中，原图 ref_06）。
import json
SH = '/workspace/share/aram3d/gaps/lobby/03_room/'
POPUP = [488, 31, 686, 322]  # ref_08 的「房间代码」弹窗 + 阴影（我们没做多人房间 → 不比）
def mk(kind):
    E, C = [], []
    def t(id, name, win, dev=0, center=False, note='', lum=0, only_y=False, content=False, **k):
        e = dict(id=id, name=name, window=win, content=content or center or only_y, center=center, note=note, min=2, **k)
        if lum: e['lum'] = lum
        else: e['dev'] = dev
        if only_y: e['only_y'] = True
        E.append(e)
    def al(id, name, win, note='烤在底图里的图形（同源像素），只为证明没有整体偏移'): E.append(dict(id=id, name=name, window=win, kind='align', note=note))
    def c(name, spot, text=False, tol=8, note='', **k): C.append(dict(name=name, spot=spot, text=text, tol=tol, note=note, **k))
    tt = '文字峰值色（最亮 3% 像素均值）'
    if kind == 'room':
        t('title', '标签行 1「玩家 VS 玩家」→「匹配模式」', [380, 14, 472, 31], 60, center=True, note='内容不同（字数 / 字形），只比上下 + 中心 x')
        t('sub', '标签行 2「激鬥峽谷」→「召唤师峡谷」', [398, 32, 458, 43], 22, center=True, note='内容不同（4 字 → 5 字），只比上下 + 中心 x')
        t('start', '大键字「開始配對」→「开始匹配」', [664, 353, 736, 372], 0, lum=560, center=True, note='内容不同（同 4 字），只比上下 + 中心 x')
        c('标签行 1 字色', [388, 17, 466, 29], True, 8, tt); c('大键字色', [670, 356, 731, 372], True, 8, tt)
    else:
        t('timer', '计时「00:04」', [398, 15, 454, 29], 60, note='同内容')
        t('est', '预计等候「預計等候21秒」→「预计等候21秒」', [392, 31.5, 460, 42], 0, lum=470, center=True, note='内容不同（繁 → 简字形，宽度略变），只比上下 + 中心 x')
        t('strip1', '提示行 1「熱門位置可能需要較長的配對時」', [80, 17, 236, 32], 55, content=True, note='内容不同（繁 → 简：配對 → 匹配），只比左 / 上 / 下')
        t('strip2', '提示行 2「間」→「间」', [80, 32, 96, 44], 55, note='内容相同的一个字，繁 → 简字形不同')
        t('cancel', '大键字「取消」', [676, 352, 726, 376], 0, lum=330, note='同内容')
        t('invite', '好友栏「邀請好友一起贏得勝利！」→ 简体', [632, 238, 764, 253], 40, center=True, note='内容不同（繁 → 简），只比上下 + 中心 x')
        t('srch', '搜索行「全部(0/0)」', [622, 46, 670, 62], 45, note='同内容')
        t('pill', '「0/100」', [533, 301, 561, 315], 40, note='同内容')
        c('计时字色', [407, 17, 444, 27], True, 8, tt); c('预计等候字色', [398, 33, 454, 41], True, 8, tt); c('提示行字色', [84, 20, 229, 30], True, 8, tt)
        c('取消字色', [684, 357, 715, 371], True, 8, tt); c('邀请字色', [638, 240, 757, 251], True, 8, tt)
    # 两个状态都有
    t('name', '旗上昵称「蓮華 熊寶」→ 我们的昵称', [320, 218, 376, 238], 40, only_y=True, note='内容不同（昵称长度不同），只比上下')
    t('dd', '下拉「全部」', [643, 20, 668, 35], 30, note='同内容')
    t('chatn', '聊天行名字', [64, 332, 121, 345.5], 45, only_y=True, note='内容不同（昵称长度不同），只比上下')
    t('chatm', '聊天行「成功進入房間」→「成功进入房间」', [112, 332, 184, 345.5], 60, only_y=True, note='内容不同（繁 → 简；起点随昵称长度），只比上下')
    al('a_house', '房子图标', [345, 12, 366, 34]); al('a_close', '✕ 图标', [488, 12, 510, 34]); al('a_poro', '睡着的 Poro', [660, 150, 760, 232])
    al('a_flagbot', '旗尾金饰', [300, 340, 396, 378]); al('a_keys', '右下三个小键', [556, 346, 602, 392] if kind == 'queue' else [556, 346, 600, 380], note='房间：三键亮；匹配中：第三键暗（覆盖块）')
    al('a_chatic', '聊天 / 语音图标', [75, 350, 140, 380]); al('a_tr', '右上排行 / 二维码图标', [550, 8, 600, 36])
    c('聊天名字色', [66, 334, 113, 344], True, 8, tt); c('聊天消息色', [118, 334, 180, 347], True, 8, tt); c('旗上昵称色', [327, 223, 368, 233], True, 8, tt); (c('下拉字色', [645, 22, 666, 33], True, 8, tt) if kind == 'queue' else None)
    for n, s in [('底图·天空', [240, 22, 250, 30]), ('底图·山脉', [60, 280, 70, 290]), ('底图·旗面', [320, 100, 330, 110]), ('底图·好友栏', [700, 100, 710, 110])]: c(n, s, note='烤在底图里（同源）')
    if kind == 'queue':
        for n, s in [('覆盖块·光帘', [120, 120, 130, 130]), ('覆盖块·提示条', [200, 10, 210, 16]), ('覆盖块·取消键底', [610, 350, 620, 358])]: c(n, s, note='匹配中覆盖块（同源）')
    ref, ours = (SH + 'ref/ref_08_room.png', SH + 'ours/room.png') if kind == 'room' else (SH + 'ref/ref_06_queue.png', SH + 'ours/queue.png')
    d = dict(title=('③a 组队房间（真机图 ref_08 2796×1290，右上弹窗区不比）' if kind == 'room' else '③b 匹配中（真机图 ref_06 2796×1290）'), ref=ref, ours=ours,
             ref_label='真机图 ' + ('ref_08' if kind == 'room' else 'ref_06'), ours_label='gap/lobby', elements=E, colors=C, text_regions=[e['window'] for e in E if e.get('kind') != 'align'])
    if kind == 'room': d['ignore'] = [POPUP]
    json.dump(d, open(f'tools/lobby/specs/{kind}.json', 'w'), ensure_ascii=False, indent=1)
mk('room'); mk('queue')
