#!/usr/bin/env python3
"""T-24 gap/lobby 逐页像素核对（每次改完重跑）：
  python3 tools/lobby/compare.py tools/lobby/specs/<页>.json <输出目录>
输入：spec 里 ref（原版，2796×1290）、ours（我们，2796×1290，tools/lobby/shot_*.ts 截）。
输出（<输出目录>/compare/）：
  sbs.png       并排（左原版 / 右我们）
  overlay50.png 50% 透明叠加
  heat.png      逐像素差热力图（每像素 RGB 最大通道差，0 黑 → 255 红黄白），附 diff_stats
  text_overlay.png 只保留文字区的叠加（原版 R 通道 / 我们 G 通道：黄色 = 重合，红 = 只有原版，绿 = 只有我们）
  deviation.md / deviation.json 元素偏差表 + 取色表
元素外框的量法（两张图用同一个方法，不用手填的数）：在 window（852 坐标，含余量）里找「颜色离 color 的欧氏距离 < tol」的像素，
取外接框（每行 / 列至少 min 个像素，去孤点），换算回逻辑像素（÷ 3.282）。量不出来（< min 像素）记「未测」。
判定：left/top/right/bottom 每边 |差| ≤ 1 逻辑像素 = 通过；content=true（内容本来就不同，如昵称 / 数字）只比 left/top/bottom（居中的只比 top/bottom + 中心 x）。
颜色：spot（852 坐标的小方块）取中位数，每通道 |差| ≤ 8 = 通过。
"""
import sys, os, json
import numpy as np
from PIL import Image, ImageDraw, ImageFont
S = 2796 / 852
spec = json.load(open(sys.argv[1])); OUT = os.path.join(sys.argv[2], 'compare'); os.makedirs(OUT, exist_ok=True)
R = np.asarray(Image.open(spec['ref']).convert('RGB')).astype(np.int16)
O = np.asarray(Image.open(spec['ours']).convert('RGB')).astype(np.int16)
assert R.shape == O.shape == (1290, 2796, 3), (R.shape, O.shape)
FONT = '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
def lab(im, t, xy, size=36, fill=(255, 230, 0)):
    d = ImageDraw.Draw(im); f = ImageFont.truetype(FONT, size); d.rectangle([xy[0] - 4, xy[1] - 2, xy[0] + d.textlength(t, font=f) + 4, xy[1] + size + 8], fill=(0, 0, 0)); d.text(xy, t, font=f, fill=fill)
# 并排 / 叠加 / 热力
ri, oi = Image.fromarray(R.astype(np.uint8)), Image.fromarray(O.astype(np.uint8))
sbs = Image.new('RGB', (2796 * 2 + 20, 1290), (255, 0, 255)); sbs.paste(ri, (0, 0)); sbs.paste(oi, (2816, 0))
lab(sbs, '原版 ' + spec.get('ref_label', ''), (20, 1230)); lab(sbs, '我们 ' + spec.get('ours_label', ''), (2836, 1230)); sbs.save(os.path.join(OUT, 'sbs.png'))
Image.blend(ri, oi, 0.5).save(os.path.join(OUT, 'overlay50.png'))
D = np.abs(R - O).max(axis=2).astype(np.float32)
IG = np.zeros((1290, 2796), bool)  # spec.ignore：原版里我们没做的区域（如开着的弹窗），不进统计，热力图标灰
for x0, y0, x1, y1 in spec.get('ignore', []): IG[round(y0 * S):round(y1 * S), round(x0 * S):round(x1 * S)] = True
D = np.where(IG, 0, D)
def heat(d):
    t = np.clip(d / 255.0, 0, 1); r = np.clip(t * 3, 0, 1); g = np.clip(t * 3 - 1, 0, 1); b = np.clip(t * 3 - 2, 0, 1)
    return (np.dstack([r, g, b]) * 255).astype(np.uint8)
hh = heat(D); hh[IG] = (70, 70, 70); hm = Image.fromarray(hh); lab(hm, f"逐像素差 max(|ΔR|,|ΔG|,|ΔB|)：均值 {D.sum() / (~IG).sum():.1f}，≤8 的像素占 {((D <= 8) & ~IG).sum() / (~IG).sum() * 100:.1f}%" + ('（灰块 = 不比的区域）' if IG.any() else ''), (20, 1230)); hm.save(os.path.join(OUT, 'heat.png'))
stats = {'mean': round(float(D.sum() / (~IG).sum()), 2), 'p_le8': round(float(((D <= 8) & ~IG).sum() / (~IG).sum() * 100), 2), 'p_le24': round(float(((D <= 24) & ~IG).sum() / (~IG).sum() * 100), 2)}
# 元素外框
def ink(A, el):
    x0, y0, x1, y1 = [round(v * S) for v in el['window']]; x0, y0 = max(0, x0), max(0, y0)
    sub = A[y0:y1, x0:x1]
    if el.get('lum'):  # 亮度和 > lum 的像素（白字压在深色底条 / 光晕上，用亮度阈值才不会把底条边缘量进去）
        m = sub.sum(axis=2) > el['lum']
    elif el.get('dev'):  # 与窗口中值的差 > dev 的像素（不依赖文字颜色，适合灰暗 / 带渐变底的文字）
        med = np.median(sub.reshape(-1, 3), axis=0); m = np.abs(sub - med).max(axis=2) > el['dev']
    else:
        c = np.array([int(el['color'][i:i + 2], 16) for i in (1, 3, 5)]); m = np.sqrt(((sub - c) ** 2).sum(axis=2)) < el.get('tol', 60)
    mn = el.get('min', 2); cols = np.where(m.sum(axis=0) >= mn)[0]; rows = np.where(m.sum(axis=1) >= mn)[0]
    if len(cols) < 2 or len(rows) < 2: return None
    return [round((x0 + cols[0]) / S, 1), round((y0 + rows[0]) / S, 1), round((x0 + cols[-1] + 1) / S, 1), round((y0 + rows[-1] + 1) / S, 1)]
rows = []; boxes = []
def align(el):
    """裁图类元素：在 window 里拿原版块去我们图上找最佳平移（±15 px），返回逻辑像素偏移和对齐后的平均差"""
    x0, y0, x1, y1 = [round(v * S) for v in el['window']]; best = None; a = R[y0:y1, x0:x1].astype(np.float32)
    for dy in range(-15, 16):
        for dx in range(-15, 16):
            if y0 + dy < 0 or x0 + dx < 0 or y1 + dy > 1290 or x1 + dx > 2796: continue
            d = float(np.abs(a - O[y0 + dy:y1 + dy, x0 + dx:x1 + dx]).mean())
            if best is None or d < best[0]: best = (d, dx, dy)
    return best
for el in spec['elements']:
    if el.get('deleted'):  # 有意删除的元素：不测，表里单列
        rows.append({'id': el['id'], 'name': el['name'], 'ref': el['window'], 'ours': None, 'content': False, 'note': el.get('note', ''), 'd': None, 'pass': 'del'}); boxes.append((el, None, None)); continue
    if el.get('kind') == 'align':
        b = align(el); dx, dy = round(b[1] / S, 1), round(b[2] / S, 1)
        row = {'id': el['id'], 'name': el['name'], 'ref': el['window'], 'ours': [round(el['window'][0] + dx, 1), round(el['window'][1] + dy, 1), round(el['window'][2] + dx, 1), round(el['window'][3] + dy, 1)], 'content': False, 'note': (el.get('note', '') + f'；图块对齐：平移 ({dx:+g}, {dy:+g})，对齐后平均差 {b[0]:.1f}').lstrip('；'), 'd': [dx, dy, dx, dy]}
        row['pass'] = abs(dx) <= 1 and abs(dy) <= 1; rows.append(row); boxes.append((el, None, None)); continue
    a, b = ink(R, el), ink(O, el); row = {'id': el['id'], 'name': el['name'], 'ref': a, 'ours': b, 'content': el.get('content', False), 'note': el.get('note', '')}
    if a and b:
        d = [round(b[i] - a[i], 1) for i in range(4)]; row['d'] = d
        if el.get('only_y'): chk = [d[1], d[3]]  # 内容 / 宽度都不同（名字长度不同等）：只比上下
        elif el.get('content'): chk = [d[1], d[3]] + ([round((b[0] + b[2]) / 2 - (a[0] + a[2]) / 2, 1)] if el.get('center') else [d[0]])
        else: chk = d
        row['pass'] = all(abs(v) <= 1.0 for v in chk)
    else: row['d'] = None; row['pass'] = None
    rows.append(row); boxes.append((el, a, b))
# 文字区叠加
tm = np.zeros((1290, 2796), bool)
for x0, y0, x1, y1 in spec.get('text_regions', []): tm[round(y0 * S):round(y1 * S), round(x0 * S):round(x1 * S)] = True
lr, lo = R.mean(axis=2), O.mean(axis=2)
to = np.zeros((1290, 2796, 3), np.uint8); to[..., 0] = np.where(tm, lr, lr * 0.15); to[..., 1] = np.where(tm, lo, lo * 0.15)
toi = Image.fromarray(to); d = ImageDraw.Draw(toi)
for el, a, b in boxes:
    if a: d.rectangle([a[0] * S, a[1] * S, a[2] * S, a[3] * S], outline=(255, 80, 80), width=2)
    if b: d.rectangle([b[0] * S, b[1] * S, b[2] * S, b[3] * S], outline=(80, 255, 80), width=2)
lab(toi, '文字区：红 = 原版，绿 = 我们，黄 = 重合；框 = 量出来的外框', (20, 1230)); toi.save(os.path.join(OUT, 'text_overlay.png'))
# 取色
cols = []
for c in spec.get('colors', []):
    x0, y0, x1, y1 = [round(v * S) for v in c['spot']]
    if c.get('deleted'):
        cols.append({'name': c['name'], 'spot': c['spot'], 'ref': '#%02x%02x%02x' % tuple(np.median(R[y0:y1, x0:x1].reshape(-1, 3), axis=0).astype(int)), 'ours': '—', 'd': [0, 0, 0], 'pass': 'del', 'note': c.get('note', '')}); continue
    if c.get('text'):  # 文字色：窗口内亮度（暗字用 dark=true 取最暗）最极端 3% 像素的均值（不依赖字形 / 内容）
        def tc(I):
            sub = I[y0:y1, x0:x1].reshape(-1, 3); o = np.argsort(sub.sum(1)); n = max(5, len(o) // 33)
            return sub[o[:n] if c.get('dark') else o[-n:]].mean(axis=0).astype(int).tolist()
        a, b = tc(R), tc(O)
    else:
        a = np.median(R[y0:y1, x0:x1].reshape(-1, 3), axis=0).astype(int).tolist(); b = np.median(O[y0:y1, x0:x1].reshape(-1, 3), axis=0).astype(int).tolist()
    dd = [b[i] - a[i] for i in range(3)]; cols.append({'name': c['name'], 'spot': c['spot'], 'ref': '#%02x%02x%02x' % tuple(a), 'ours': '#%02x%02x%02x' % tuple(b), 'd': dd, 'pass': all(abs(v) <= c.get('tol', 8) for v in dd), 'note': c.get('note', '')})
json.dump({'stats': stats, 'elements': rows, 'colors': cols}, open(os.path.join(OUT, 'deviation.json'), 'w'), ensure_ascii=False, indent=1)
R_ = lambda t: f'<span style="color:red">**{t}**</span>'
L = [f"# 偏差表（{spec.get('title', '')}）", '', f"脚本：`tools/lobby/compare.py {sys.argv[1]}`（每次改完重跑）。单位：852×393 逻辑像素（真机图 1 逻辑 ≈ 3.28 px）。", '',
     f"逐像素差（全屏）：均值 {stats['mean']}，≤8 的像素 {stats['p_le8']}%，≤24 的像素 {stats['p_le24']}%（背景 / 3D 展示没做时这里必然大，看元素表）", '',
     '| # | 元素 | 原版外框 | 我们外框 | Δ左 / 上 / 右 / 下 | 结果 | 说明 |', '|---|---|---|---|---|---|---|']
for i, r in enumerate(rows, 1):
    f = lambda v: '未测' if v is None else '(' + ', '.join(f'{x:g}' for x in v) + ')'
    dd = '—' if r['d'] is None else ' / '.join(f'{x:+g}' for x in r['d'])
    res = '有意删除（牵手 12-07 决定）' if r['pass'] == 'del' else '未测' if r['pass'] is None else ('通过' if r['pass'] else R_('超差'))
    if r['d'] and r['pass'] is False: dd = R_(dd)
    L.append(f"| {i} | {r['name']}{'（内容不同，只比位置）' if r['content'] else ''} | {f(r['ref'])} | {f(r['ours'])} | {dd} | {res} | {r['note']} |")
L += ['', '| 取色点 | 位置 | 原版 | 我们 | ΔR/ΔG/ΔB | 结果 | 说明 |', '|---|---|---|---|---|---|---|']
for c in cols: L.append(f"| {c['name']} | {c['spot']} | `{c['ref']}` | `{c['ours']}` | {'—' if c['pass'] == 'del' else ' / '.join(f'{v:+d}' for v in c['d'])} | {'有意删除（牵手 12-07 决定）' if c['pass'] == 'del' else '通过' if c['pass'] else R_('超差')} | {c['note']} |")
open(os.path.join(OUT, 'deviation.md'), 'w').write('\n'.join(L) + '\n')
n = sum(1 for r in rows if r['pass'] is True); nd = sum(1 for r in rows if r['pass'] == 'del'); nf = sum(1 for r in rows if r['pass'] is False); nu = sum(1 for r in rows if r['pass'] is None)
print(f"elements pass {n} / fail {nf} / 有意删除 {nd} / unmeasured {nu}; colors pass {sum(1 for c in cols if c['pass'] is True)}/{len([c for c in cols if c['pass'] != 'del'])} (有意删除 {sum(1 for c in cols if c['pass'] == 'del')}); heat mean {stats['mean']}")
