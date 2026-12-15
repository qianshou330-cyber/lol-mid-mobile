#!/usr/bin/env python3
"""T-24 gap/lobby ③ 组队房间 + 匹配中：从牵手真机图做页面底图和「匹配中」覆盖块（只抹文字，其余图形原样烤进图里）。
  ref_08（房间状态，右上角开着「房间代码」弹窗）→ 房间状态底图；ref_06（匹配中，无弹窗）→ 匹配中覆盖块。
输出（assets_ref/public/ref/room/，按 Riot 素材处理，不进 git）：
  bg_party2.jpg      房间状态整屏底图（ref_08 抹字；弹窗区 x490–684 y33–320 换成 ref_06；弹窗盖住的右侧光帘用左侧光帘镜像补，标「推断」）
  q_strip.jpg q_tag.jpg q_tr.jpg q_btn.jpg q_key.jpg   匹配中覆盖块（ref_06 抹字；左上深色条、顶部蓝色标签、右上角、灰「取消」键、第三个小键变暗）
  q_lit_{1..4}.jpg   四个队友位的「亮光帘」（匹配中亮、房间状态暗）
  pos_default.png    旗底位置图标（RGBA 圆形，图标 + 外圈）
  meta.json          各块的 852 坐标矩形
用法：python3 tools/lobby/crop_room_assets.py [输出目录=assets_ref/public/ref]"""
import sys, os, json
import numpy as np, cv2
D = '/workspace/share/aram3d/gaps/lobby/03_room/ref/'
OUT = os.path.join(sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../assets_ref/public/ref'), 'room')
os.makedirs(OUT, exist_ok=True)
S = 2796 / 852
JPG = [cv2.IMWRITE_JPEG_QUALITY, 95, cv2.IMWRITE_JPEG_SAMPLING_FACTOR, cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444]  # 4:4:4：小图标（白点 / 细线）4:2:0 会渗色
p = lambda v: int(round(v * S))
im06 = cv2.imread(D + 'ref_06_queue.png', cv2.IMREAD_COLOR); im08 = cv2.imread(D + 'ref_08_room.png', cv2.IMREAD_COLOR)

# 要抹的文字（852 坐标 x0,y0,x1,y1）：整块矩形 inpaint（这些底都是平滑渐变 / 深色条，矩形抹后看不出；图标 / 外框不在矩形内）
TEXT = {
  'tag_text': [(386, 15, 470, 43)],      # 房间：玩家 VS 玩家 / 激鬥峽谷；匹配中：00:04 / 預計等候21秒（房子 / ✕ 不抹）
  'strip':    [(82, 18, 233, 32), (82, 32, 96, 44)],  # 匹配中左上条文字（‹ 不抹）
  'name':     [(322, 219, 374, 237)],    # 蓮華 熊寶
  'dd':       [(643, 20, 668, 34)],      # 下拉「全部」
  'srch':     [(623, 46, 668, 60.5)],      # 全部(0/0)
  'invite':   [(632, 238, 764, 253)],    # 邀請好友一起贏得勝利！
  'chat':     [(64, 331, 136, 349), (136, 331, 182, 346.5)],  # 蓮華 熊寶: 成功進入房間（BETA 小标不动）
  'pill':     [(533, 302, 560, 314)],    # 0/100
  'btn_start': [(660, 352, 740, 380)],   # 開始配對
  'btn_cancel': [(680, 354, 718, 373)],  # 取消
}
HFILL = {'tag_text', 'btn_start', 'btn_cancel', 'strip'}  # 水平渐变 / 竖向光纹：逐行在矩形左右两侧邻点之间线性插值（比 inpaint 保留光纹）
def erase(img, keys):
    m = np.zeros(img.shape[:2], np.uint8); out = img.copy()
    for k in keys:
        for x0, y0, x1, y1 in TEXT[k]:
            a, b, c, d = p(y0), p(y1), p(x0), p(x1)
            if k in HFILL:
                L = img[a:b, c - 4:c - 1].astype(np.float32).mean(1); R = img[a:b, d + 1:d + 4].astype(np.float32).mean(1); t = np.linspace(0, 1, d - c)[None, :, None]
                out[a:b, c:d] = (L[:, None, :] * (1 - t) + R[:, None, :] * t).astype(np.uint8)
            else: m[a:b, c:d] = 255
    return cv2.inpaint(out, m, 5, cv2.INPAINT_TELEA)
common = ['tag_text', 'name', 'dd', 'srch', 'invite', 'chat', 'pill']
e08 = erase(im08, common + ['btn_start']); e06 = erase(im06, common + ['strip', 'btn_cancel'])

# 房间状态底图 = e08；弹窗区换 e06
base = e08.copy(); pa = (p(33), p(320), p(490), p(684))  # y0,y1,x0,x1
base[pa[0]:pa[1], pa[2]:pa[3]] = e06[pa[0]:pa[1], pa[2]:pa[3]]
# 队友位（852 坐标；宽 80 + 每边 6 余量）：中心 140.2 / 238.6 / 455.3 / 553.7（光帘 100.3–180.1 / 198.7–278.5，左右镜像轴 x = 347）
SLOTS = [(94, 186), (193, 285), (409, 501), (507, 599)]
AX = 347.0 * S  # 镜像轴（像素）
def mir(x0, x1): return int(round(2 * AX - p(x1))), int(round(2 * AX - p(x0)))
YM = p(54)   # 镜像暗光帘从 y54 起（上面是顶部蓝色标签）
for tgt, src in ((2, 1), (3, 0)):
    sx0, sx1 = p(SLOTS[src][0]), p(SLOTS[src][1]); piece = e08[p(33):p(298), sx0:sx1][:, ::-1]; tx0, tx1 = mir(*SLOTS[src])
    for y0, x0 in ((p(54), max(tx0, p(490))), (p(33), max(tx0, p(526)))):  # 先整段 y54 起，再补 x≥526 的 y33–54 窄条（槽 4 顶部）
        y1 = p(298) if y0 == p(54) else p(54)
        if tgt == 2 and y0 == p(33): continue
        base[y0:y1, x0:tx1] = piece[y0 - p(33):y1 - p(33), x0 - tx0:]
cv2.imwrite(OUT + '/bg_party2.jpg', base, JPG)
# 匹配中覆盖块（ref_06）
meta = {'bg': 'bg_party2.jpg'}
def patch(name, x0, y0, x1, y1, src=e06):
    cv2.imwrite(f'{OUT}/{name}.jpg', src[p(y0):p(y1), p(x0):p(x1)], JPG); meta[name] = [x0, y0, x1, y1]
patch('q_strip', 0, 0, 300, 64); patch('q_tag', 330, 0, 532, 56); patch('q_tr', 532, 0, 601, 56)
patch('q_btn', 600, 338, 800, 388); patch('q_key', 556, 346, 602, 392)
for i, (a, b) in enumerate(SLOTS, 1):
    patch(f'q_lit_{i}', a, 64 if i < 3 else 56, b, 298)
# 位置默认图标（ref_06 旗底 (347.2,283.2) 外圈 r≈11 → 取 r 12.5 圆，RGBA）
cx, cy, r = 347.23 * S, 283.24 * S, 12.6 * S; x0, y0, x1, y1 = int(cx - r) - 1, int(cy - r) - 1, int(cx + r) + 2, int(cy + r) + 2
crop = im06[y0:y1, x0:x1]; yy, xx = np.mgrid[y0:y1, x0:x1]; dist = np.hypot(xx - cx, yy - cy)
alpha = np.clip((r - dist) / 1.5, 0, 1); rgba = np.dstack([crop, (alpha * 255).astype(np.uint8)])
cv2.imwrite(OUT + '/pos_default.png', rgba); meta['pos_default'] = [round(x0 / S, 2), round(y0 / S, 2), round(x1 / S, 2), round(y1 / S, 2)]
# 旗底位置图标处：底图里把图标抹成旗面底色（用圆外一圈的均值），否则选了具体位置后会和底图里的默认图标叠在一起
m = np.zeros(base.shape[:2], np.uint8); cv2.circle(m, (int(round(cx)), int(round(cy))), int(round(r + 2)), 255, -1)
base2 = cv2.inpaint(base, m, 6, cv2.INPAINT_TELEA); cv2.imwrite(OUT + '/bg_party2.jpg', base2, JPG)
json.dump(meta, open(OUT + '/meta.json', 'w'), indent=1)
# 自检：用这些块拼回两个状态，和原图比（排除文字矩形和头像）
def comp(queue):
    c = cv2.imread(OUT + '/bg_party2.jpg')
    if queue:
        for n in ['q_strip', 'q_tag', 'q_tr', 'q_btn', 'q_key'] + [f'q_lit_{i}' for i in range(1, 5)]:
            x0, y0, x1, y1 = meta[n]; c[p(y0):p(y1), p(x0):p(x1)] = cv2.imread(f'{OUT}/{n}.jpg')[:p(y1) - p(y0), :p(x1) - p(x0)]
    return c
for nm, q, ref in (('room', False, im08), ('queue', True, im06)):
    c = comp(q); cv2.imwrite(f'/tmp/room_comp_{nm}.png', c); d = np.abs(c.astype(int) - ref.astype(int)).max(2)
    if not q: d[pa[0]:pa[1], pa[2]:pa[3]] = 0
    print(nm, 'mean diff', round(d.mean(), 2), 'px>20:', int((d > 20).sum()))
    cv2.imwrite(f'/tmp/room_diff_{nm}.png', np.clip(d * 6, 0, 255).astype(np.uint8))
print('->', OUT)
