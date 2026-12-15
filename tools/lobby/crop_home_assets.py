#!/usr/bin/env python3
"""T-24 gap/lobby ① 大厅主页：从国服 7.2 大厅视频截图（1836×868，见 lobby_match_ref/REPORT.md §1.1 H1）裁 UI 图标 / 底板。
只含坐标和处理步骤，不含图；输出按 Riot 素材对待：不进 git（assets_ref/ 已 gitignore），运行时 /ref/home/…，只进峡谷包。
坐标单位 = 852×393 逻辑像素（REPORT §2：x = 源像素×0.464，y = 源像素×0.453；待真机校准）。
不裁：头像（猫）、「风驰觉醒」英雄头像、「符文大乱斗」卡牌人物脸、全屏 3D 英雄背景 → 用我们自己的图 / 程序占位，列给美术。
处理：矩形裁切 → 压在上面的文字用 OpenCV inpaint 抹掉（会糊）→ 需要透明的按圆形 mask 抠 alpha。
用法：python3 tools/lobby/crop_home_assets.py [输出目录=assets_ref/public/ref]
"""
import sys, os, json
import numpy as np, cv2
SRC = '/workspace/share/aram3d/gaps/lobby_match_ref/web/cn72_home_1836x868.png'
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../assets_ref/public/ref')
SX, SY = 1836 / 852, 868 / 393
img = cv2.imread(SRC, cv2.IMREAD_COLOR)
def px(b): return (round(b[0] * SX), round(b[1] * SY), round(b[2] * SX), round(b[3] * SY))
def crop(b):
    x0, y0, x1, y1 = px(b); return img[y0:y1, x0:x1].copy(), (x0, y0)
def erase_text(c, org, boxes, thr=150, r=4):
    """boxes（852 坐标）里亮于 thr 的像素当文字，膨胀后 inpaint"""
    m = np.zeros(c.shape[:2], np.uint8); g = cv2.cvtColor(c, cv2.COLOR_BGR2GRAY)
    for b in boxes:
        x0, y0, x1, y1 = px(b); x0 -= org[0]; x1 -= org[0]; y0 -= org[1]; y1 -= org[1]
        x0, y0 = max(0, x0), max(0, y0); sub = g[y0:y1, x0:x1]
        m[y0:y1, x0:x1] = np.where(sub > thr, 255, 0)
    m = cv2.dilate(m, np.ones((3, 3), np.uint8), iterations=2)
    return cv2.inpaint(c, m, r, cv2.INPAINT_TELEA)
def circle_alpha(c, cx_cy_r_list, keep_inside=True, feather=1.5):
    h, w = c.shape[:2]; yy, xx = np.mgrid[0:h, 0:w].astype(np.float32); a = np.zeros((h, w), np.float32)
    for (cx, cy, rx, ry) in cx_cy_r_list:
        d = np.sqrt(((xx - cx) / rx) ** 2 + ((yy - cy) / ry) ** 2)
        e = np.clip((1 - d) * min(rx, ry) / feather + 0.5, 0, 1); a = np.maximum(a, e)
    if not keep_inside: a = 1 - a
    return np.dstack([c, (a * 255).astype(np.uint8)])
LOG = []
def save(name, c, box, note=''):
    p = os.path.join(OUT, 'home', name); os.makedirs(os.path.dirname(p), exist_ok=True); cv2.imwrite(p, c)
    LOG.append({'file': 'home/' + name, 'box852': box, 'w': int(c.shape[1]), 'h': int(c.shape[0]), 'note': note})
def plain(name, box, note=''):
    c, _ = crop(box); save(name, c, box, note)

# 顶栏小图标
plain('id_badge.png', (107, 35, 121, 49), '昵称下身份小图标')
plain('mail.png', (454, 8, 470, 23), '邮件图标')
plain('cur_blue.png', (580, 9, 594, 25), '蓝色精萃图标')
plain('cur_coin.png', (648, 9, 662, 25), '圆环币图标（币种未核实）')
plain('plus.png', (728, 9, 742, 25), '「+」充值')
plain('gem.png', (759, 9, 773, 25), '菱形图标')
plain('net.png', (803, 1, 822, 29), '游戏自画 wifi / 电量（静态）')
# 活动图标（风驰觉醒 = 英雄头像，不裁，程序占位）
for n, cx in (('act_return', 654), ('act_glory', 760), ('act_first', 810)):
    plain(n + '.png', (cx - 17, 45, cx + 17, 73), '活动图标（含右上金点）')
# 右缘竖排圆键 / 群组 / ◀
for i, cy in enumerate((121, 153, 182)):
    b = (794, cy - 13, 820, cy + 13); c, o = crop(b); h, w = c.shape[:2]
    save(f'side_{i}.png', circle_alpha(c, [(w / 2, h / 2, w / 2 - 0.5, h / 2 - 0.5)]), b, '右缘圆键（好友栏折叠态）')
b = (793, 204, 821, 232); c, o = crop(b); h, w = c.shape[:2]; save('side_group.png', circle_alpha(c, [(w / 2, h / 2, w / 2 - 0.5, h / 2 - 0.5)]), b, '群组键')
plain('side_tab.png', (777, 144, 790, 167), '◀ 展开好友栏页签')
# 左侧入口卡：抹掉卡上文字，文字我们自己画
b = (46, 210, 102, 248); c, o = crop(b); save('card_codex.png', erase_text(c, o, [(48, 234, 100, 248)]), b, '峡谷宝典卡（文字已抹）')
b = (107, 210, 167, 248); c, o = crop(b); save('card_vip.png', erase_text(c, o, [(110, 234, 165, 248)]), b, '大会员卡（文字已抹）')
b = (46, 254, 165, 293); c, o = crop(b); save('card_event.png', erase_text(c, o, [(70, 278, 140, 293)], thr=170), b, '活动进行中卡（文字已抹）')
plain('recruit.png', (50, 329, 67, 350), '招募图标')
# 开始键：圆形抠 alpha，抹「开始」
b = (714, 283, 826, 393); c, o = crop(b); c = erase_text(c, o, [(748, 330, 793, 358)], thr=185, r=6); c = erase_text(c, o, [(738, 283, 806, 292)], thr=120, r=4); h, w = c.shape[:2]
save('start.png', circle_alpha(c, [((770 - 714) * SX, (339 - 283) * SY, 55 * SX, 55 * SY)]), b, '开始键（「开始」已抹）')
# 大乱斗入口红条（原「符文大乱斗」；抹字和「新符文」）
b = (586, 357, 666, 388); c, o = crop(b); save('mode_bar.png', erase_text(c, o, [(596, 364, 660, 384), (588, 357, 630, 364)], thr=140), b, '新模式入口红条（文字已抹）')
# 全屏底图：原图缩到 24×11 格的低频色场（只剩明暗 / 冷暖，看不出任何人物 / 场景细节）再放大 + 柔化，代替 3D 英雄展示大厅（需美术出大厅场景）
small = cv2.resize(img, (24, 11), interpolation=cv2.INTER_AREA)
bg = cv2.resize(small, (2796, 1290), interpolation=cv2.INTER_CUBIC); bg = cv2.GaussianBlur(bg, (0, 0), 60)
p = os.path.join(OUT, 'home', 'bg_home.jpg'); cv2.imwrite(p, bg, [cv2.IMWRITE_JPEG_QUALITY, 85])
LOG.append({'file': 'home/bg_home.jpg', 'box852': [0, 0, 852, 393], 'w': 2796, 'h': 1290, 'note': '低频色场占位（3D 英雄展示大厅未做，需美术）'})
json.dump(LOG, open(os.path.join(OUT, 'home', 'index.json'), 'w'), ensure_ascii=False, indent=1)
print(len(LOG), 'files ->', os.path.join(OUT, 'home'))
