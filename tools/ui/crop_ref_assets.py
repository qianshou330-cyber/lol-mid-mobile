#!/usr/bin/env python3
"""T-32 P2（牵手 12-05 11:14「直接裁参考截图来用最好了」）：从参考截图裁大厅 / 局内 HUD 素材。
本脚本只含坐标和处理步骤，不含图；输出图按 Riot 素材对待——不进 git（.gitignore 已加 assets_ref/），运行时路径 /ref/…，只进峡谷部署包。
用法：python3 tools/ui/crop_ref_assets.py [输出目录=assets_ref/public/ref] [--share <目录>] [--overlay <美术交付目录，如 art_selfdraw/ref_fix>]（--share 再复制一份给美术看；--overlay 最后把美术交付的同名 lobby/ hud/ 文件覆盖到输出目录，代码不用改）
源图（2796×1290 = 932×430@3x，和手机 3x 屏接近 1:1）：
  大厅  /workspace/share/aram3d/gaps/rift_online/B3/ref_mobile/ref_02/05/06
  HUD   /workspace/share/aram3d/gaps/phonefix_ref/user_ref_skill_layout_1204.png
处理：矩形裁切 → 压在上面的文字 / 头像 / 按钮用 OpenCV inpaint 抹掉（会糊，标「需美术补」）→ 需要透明的按圆形 / 多边形 / 颜色 mask 抠 alpha。
坐标单位 = 源图像素（目测 + 放大核对，±6px）。清单（尺寸 / 放大倍数 / 是否需美术补）写到 <share>/crop_list.json，由 crop_list.md 汇总。"""
import sys, os, json, shutil
import numpy as np, cv2
from PIL import Image
G = '/workspace/share/aram3d/gaps'
REF = f'{G}/rift_online/B3/ref_mobile'
SRC = {'ref_02': f'{REF}/ref_02_cb36ee16.png', 'ref_05': f'{REF}/ref_05_f0a5f173.png', 'ref_06': f'{REF}/ref_06_7da5a700.png', 'hud': f'{G}/phonefix_ref/user_ref_skill_layout_1204.png'}
args = sys.argv[1:]; share = None
if '--share' in args: i = args.index('--share'); share = args[i + 1]; del args[i:i + 2]
overlay = None
if '--overlay' in args: i = args.index('--overlay'); overlay = args[i + 1]; del args[i:i + 2]
OUT = args[0] if args else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../assets_ref/public/ref')
LOG = []
def load(k): return cv2.imread(SRC[k], cv2.IMREAD_COLOR)  # BGR
def inpaint(img, rects, circles=(), r=9):
    m = np.zeros(img.shape[:2], np.uint8)
    for x0, y0, x1, y1 in rects: m[y0:y1, x0:x1] = 255
    for cx, cy, rr in circles: cv2.circle(m, (cx, cy), rr, 255, -1)
    return cv2.inpaint(img, m, r, cv2.INPAINT_TELEA)
def mask_of(shape, rects=(), circles=()):
    m = np.zeros(shape[:2], np.uint8)
    for x0, y0, x1, y1 in rects: m[y0:y1, x0:x1] = 255
    for cx, cy, rr in circles: cv2.circle(m, (cx, cy), rr, 255, -1)
    return m
def pfill(img, m):
    """大块区域用 push-pull 金字塔平滑填充（比 inpaint 的放射条纹干净，但会是一片柔和渐变 → 需美术补）"""
    f = img.astype(np.float32); w = (m == 0).astype(np.float32)
    pyr = [(f * w[..., None], w)]
    while min(pyr[-1][1].shape) > 4:
        a, b = pyr[-1]; pyr.append((cv2.pyrDown(a), cv2.pyrDown(b)))
    a, b = pyr[-1]; cur = a / np.maximum(b, 1e-4)[..., None]
    for a, b in reversed(pyr[:-1]):
        up = cv2.resize(cur, (b.shape[1], b.shape[0]), interpolation=cv2.INTER_LINEAR)
        bb = np.clip(b, 0, 1)[..., None]; cur = (a / np.maximum(b, 1e-4)[..., None]) * (bb > 0.999) + up * (bb <= 0.999)
        cur = np.where(bb > 0.999, cur, up * (1 - bb) + (a / np.maximum(b, 1e-4)[..., None]) * bb)
    out = img.copy(); out[m > 0] = np.clip(cur[m > 0], 0, 255).astype(np.uint8); return out
def vfill(img, m):
    """竖向线性插值填充（竖旗身这种上下渐变的面：逐列用洞上 / 下边缘的颜色插值）"""
    out = img.astype(np.float32).copy(); h = img.shape[0]
    for x in range(img.shape[1]):
        col = m[:, x] > 0; y = 0
        while y < h:
            if not col[y]: y += 1; continue
            y0 = y
            while y < h and col[y]: y += 1
            a = out[y0 - 1] [x] if y0 > 0 else out[min(y, h - 1)][x]; b = out[y][x] if y < h else a
            n = y - y0 + 1
            for k in range(y0, y): out[k, x] = a + (b - a) * (k - y0 + 1) / n
    return np.clip(out, 0, 255).astype(np.uint8)
def save(rel, bgr, alpha=None, q=88, **meta):
    p = os.path.join(OUT, rel); os.makedirs(os.path.dirname(p), exist_ok=True)
    if rel.endswith('.jpg'): cv2.imwrite(p, bgr, [cv2.IMWRITE_JPEG_QUALITY, q])
    else:
        rgba = cv2.cvtColor(bgr, cv2.COLOR_BGR2BGRA)
        if alpha is not None: rgba[:, :, 3] = alpha
        Image.fromarray(cv2.cvtColor(rgba, cv2.COLOR_BGRA2RGBA)).quantize(256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE).save(p, optimize=True)
    h, w = bgr.shape[:2]; disp = meta.pop('disp_css')  # 在 852×393 画布里显示的 CSS 宽度
    LOG.append({'file': rel, 'w': w, 'h': h, 'bytes': os.path.getsize(p), 'disp_css_w': disp, 'x2': round(disp * 2 / w, 2), 'x3': round(disp * 3 / w, 2), **meta})
def circle_alpha(n, r, feather=2.0, inner=0.0):
    yy, xx = np.mgrid[0:n, 0:n]; d = np.hypot(xx - n / 2 + 0.5, yy - n / 2 + 0.5)
    a = np.clip((r - d) / feather, 0, 1)
    if inner > 0: a *= np.clip((d - inner) / feather, 0, 1)
    return (a * 255).astype(np.uint8)
def ccrop(img, cx, cy, r): return img[cy - r:cy + r, cx - r:cx + r].copy()

# ---------------- 大厅 ----------------
r05 = load('ref_05')
bg = pfill(r05, mask_of(r05.shape, [(200, 20, 570, 115), (60, 380, 720, 885), (1230, 160, 1570, 245), (1060, 930, 1740, 1012), (2160, 470, 2570, 835), (2480, 20, 2585, 112),
                   (330, 1150, 700, 1290), (1300, 1150, 1620, 1290), (2240, 1150, 2460, 1290)], circles=[(1398, 578, 342)]))
save('lobby/bg_mode.jpg', bg, src='ref_05', box=[0, 0, 2796, 1290], disp_css=852, fix='是：左侧模式列表 / 中央徽章 + 双弧 / 右侧活动卡 / 标题 / 底部文字处为程序平滑填充（一片柔和渐变，山脉 / 极光细节没了）', transp='否')
ring = ccrop(r05, 1398, 578, 334)  # 放大核对：徽章中心 = 环心 (1398,578)；金色双弧外沿 r≈328，暗色圆底 r≈300，刻度圈 r≈270；裁切原点 (1064,244)
ring = cv2.inpaint(ring, mask_of(ring.shape, [(1280 - 1064, 462 - 244, 1516 - 1064, 698 - 244)]), 9, cv2.INPAINT_TELEA)  # 抹掉中间徽章（程序在上面放官方徽章）
hsv = cv2.cvtColor(ring, cv2.COLOR_BGR2HSV); goldm = ((hsv[:, :, 0] > 10) & (hsv[:, :, 0] < 35) & (hsv[:, :, 1] > 60) & (hsv[:, :, 2] > 120)).astype(np.uint8) * 255
goldm = cv2.dilate(goldm, np.ones((3, 3), np.uint8)); ra = np.maximum(circle_alpha(668, 300, 3), cv2.bitwise_and(goldm, circle_alpha(668, 333, 2)))
save('lobby/mode_ring.png', ring, ra, src='ref_05', box=[1064, 244, 1732, 912], disp_css=203, fix='是：暗色圆底（r≤300）+ 金色双弧（颜色 mask）；圆底半透明处带极光底色，中间徽章为 inpaint', transp='是（圆形 + 金色 mask）')
r06 = load('ref_06')
bgp = pfill(r06, mask_of(r06.shape, [(940, 0, 1345, 1150), (1100, 0, 1700, 150), (200, 30, 820, 140), (1800, 20, 1960, 112), (1975, 20, 2640, 1290), (1640, 950, 1980, 1062),
                    (200, 1080, 620, 1290), (1560, 1140, 1960, 1272)]))
save('lobby/bg_party.jpg', bgp, src='ref_06', box=[0, 0, 2796, 1290], disp_css=852, fix='是：竖旗 / 右侧好友栏 / 顶部标签 / 文字处为程序平滑填充（4 道光帘保留在背景里；被好友栏压住的山脉没了）', transp='否')
ban = r06[0:1150, 940:1345].copy()
ban = vfill(ban, mask_of(ban.shape, [(1100 - 940, 0, 405, 180), (1060 - 940, 718, 1222 - 940, 776), (1092 - 940, 880, 1190 - 940, 980)], [(1140 - 940, 513, 146)]))  # 头像 / 名字 / 位置小图标 / 顶部匹配标签：逐列上下插值
a = np.zeros(ban.shape[:2], np.uint8)
cv2.fillPoly(a, [np.array([(14, 0), (385, 0), (385, 1000), (200, 1150), (14, 1000)], np.int32)], 255)
hsv = cv2.cvtColor(ban, cv2.COLOR_BGR2HSV); goldm = ((hsv[:, :, 0] > 12) & (hsv[:, :, 0] < 32) & (hsv[:, :, 1] > 70) & (hsv[:, :, 2] > 110)).astype(np.uint8) * 255
goldm[:960] = 0; a = np.maximum(a, goldm); a = cv2.GaussianBlur(a, (3, 3), 0)
save('lobby/banner_me.png', ban, a, src='ref_06', box=[940, 0, 1345, 1150], disp_css=113, fix='是：头像 / 名字 / 位置小图标 / 顶部匹配标签处为逐列插值填充（旗身纹理没了）；边缘按多边形 + 金色 mask 抠，底部金饰边缘不干净', transp='是（多边形 + 颜色）')
gh = r06[92:781, 1350:1622].copy()
save('lobby/banner_ghost.png', gh, None, src='ref_06', box=[1350, 92, 1622, 781], disp_css=83, fix='是：光帘半透明，未抠 alpha（不透明，含背景）；程序在用 bg_party 时不画光帘，此图只给美术参考', transp='应透明，未做')
# 準備開戰发光路线：按颜色（青 / 金高亮）分离，分到 上 / 中 / 下 三条线，各出一张白色亮度 alpha 图（程序按我 = 金、队友 = 青上色）
r02 = load('ref_02'); hsv = cv2.cvtColor(r02, cv2.COLOR_BGR2HSV).astype(np.float32)
H_, S_, V_ = hsv[:, :, 0], hsv[:, :, 1], hsv[:, :, 2]
cyan = ((H_ > 78) & (H_ < 105) & (((S_ > 60) & (V_ > 150)) | ((S_ > 22) & (V_ > 205)))); goldc = ((H_ > 15) & (H_ < 35) & (S_ > 60) & (V_ > 170))
glow = (cyan | goldc).astype(np.float32) * np.clip((V_ - 120) / 135, 0, 1)
yy, xx = np.mgrid[0:1290, 0:2796].astype(np.float32)
def segd(p, q):
    px, py = p; qx, qy = q; vx, vy = qx - px, qy - py; t = np.clip(((xx - px) * vx + (yy - py) * vy) / (vx * vx + vy * vy), 0, 1)
    return np.hypot(xx - (px + t * vx), yy - (py + t * vy))
BASE = (800, 1005)
LANES = {'top': (BASE, (945, 470)), 'mid': (BASE, (1360, 700)), 'bot': ((800, 1010), (1995, 1010))}
dists = {k: segd(*v) for k, v in LANES.items()}; near = np.hypot(xx - BASE[0], yy - BASE[1]) > 75
for k, d in dists.items():
    own = (d < 42) & near & np.all([d <= o for kk, o in dists.items() if kk != k], axis=0)
    # 线芯：上 / 中路的光线芯是近白色（饱和度低）→ 只在离路线中心 14px 内另取亮白像素（避开基地光柱：near 已排除基地圆）
    core = ((S_ < 90) & (V_ > 200) & (d < 14) & near).astype(np.float32) * np.clip((V_ - 170) / 85, 0, 1)
    al = (np.maximum(glow * own, core) * 255).astype(np.uint8); al = cv2.GaussianBlur(al, (5, 5), 0)
    white = np.full((1290, 2796, 3), 255, np.uint8)
    save(f'lobby/route_{k}.png', white, al, src='ref_02', box=[0, 0, 2796, 1290], disp_css=852, fix='是：按颜色分离，被图钉 / 信息条压住处断开，箭头不完整；落点和我们的图钉位置有 ±20px 偏差', transp='是（亮度 alpha，程序上色）')

# ---------------- 局内 HUD ----------------
hud = load('hud')
jb = ccrop(hud, 582, 923, 182); jb = inpaint(jb, [], circles=[(182, 182, 52)], r=7)
# 底盘透出的红树底色：降饱和到 25%（保留亮度和金色描边的一点色相），再压一点不透明度，避免在峡谷地面上成一块红褐圆
_h = cv2.cvtColor(jb, cv2.COLOR_BGR2HSV).astype(np.float32); _h[:, :, 1] *= 0.25; jb = cv2.cvtColor(_h.astype(np.uint8), cv2.COLOR_HSV2BGR)
save('hud/joybase.png', jb, (circle_alpha(364, 180, 3).astype(np.float32) * 0.82).astype(np.uint8), src='hud', box=[400, 741, 764, 1105], disp_css=104, fix='是：半透明底盘透出红树底色（程序已降饱和 25%、不透明度 ×0.82 应急）；中心摇杆头 inpaint', transp='是（圆形 mask）')
jk = ccrop(hud, 582, 923, 48)
save('hud/joyknob.png', jk, circle_alpha(96, 46, 2), src='hud', box=[534, 875, 630, 971], disp_css=24.6, fix='是：边缘带底盘底色', transp='是（圆形 mask）')
at = ccrop(hud, 2378, 1024, 140)
save('hud/attack.png', at, circle_alpha(280, 138, 3), src='hud', box=[2238, 884, 2518, 1164], disp_css=76.2, fix='是：键内半透明透出地面', transp='是（圆形 mask）')
cs = ccrop(hud, 2211, 1193, 62)
save('hud/lasthit.png', cs, circle_alpha(124, 60, 2), src='hud', box=[2149, 1131, 2273, 1255], disp_css=32.4, fix='是：键内透出地面 / 树枝', transp='是（圆形 mask）')
sk = ccrop(hud, 2198, 751, 96)
save('hud/skillring.png', sk, circle_alpha(192, 94, 2, inner=79), src='hud', box=[2102, 655, 2294, 847], disp_css=57.5, fix='是：外圈暗晕透出草地；中间挖空（r<79，技能图标由程序放）', transp='是（圆环 mask）')
mm = hud[15:396, 190:626].copy(); h_, w_ = mm.shape[:2]
outer = np.zeros((h_, w_), np.uint8); cv2.rectangle(outer, (0, 0), (w_ - 1, h_ - 1), 255, -1)
inner = np.zeros((h_, w_), np.uint8); cv2.rectangle(inner, (11, 11), (w_ - 12, h_ - 12), 255, -1)
save('hud/mmframe.png', mm, cv2.subtract(outer, inner), src='hud', box=[190, 15, 626, 396], disp_css=126, fix='是：只留 11px 边框带，塔 / 英雄图标压在边框上残留；圆角 / 缺角形状和我们的小地图遮罩不完全一致', transp='是（边框带 mask）')

os.makedirs(OUT, exist_ok=True)
json.dump(LOG, open(os.path.join(OUT, 'index.json'), 'w'), ensure_ascii=False, indent=1)
if share:
    os.makedirs(share, exist_ok=True); shutil.copytree(OUT, os.path.join(share, 'out'), dirs_exist_ok=True)
    json.dump(LOG, open(os.path.join(share, 'crop_list.json'), 'w'), ensure_ascii=False, indent=1)
for e in LOG: print(f"{e['file']:24s} {e['w']}×{e['h']} {e['bytes']//1024}KB 2x={e['x2']} 3x={e['x3']}")
if overlay:  # 美术补好的图：只认清单里的同名文件（_src 等其他东西不拷），覆盖程序裁图
    for e in LOG:
        src = os.path.join(overlay, e['file'])
        if os.path.isfile(src): shutil.copyfile(src, os.path.join(OUT, e['file'])); print('美术覆盖', e['file'])

# 路线无损瘦身（12-05 授权）：route_* 是 2796×1290 满屏、绝大部分全透明 → 按 alpha>0 外接框裁边（留 4px 余量），
# 像素原样（无损 PNG，不量化），偏移写 lobby/routes.json，前端按偏移定位（缺 json 时按满屏处理）
from PIL import Image as _PI
_ro = {}
for _n in ('top', 'mid', 'bot'):
    _p = os.path.join(OUT, 'lobby', f'route_{_n}.png')
    if not os.path.isfile(_p): continue
    _im = _PI.open(_p).convert('RGBA'); W_, H_ = _im.size; _b0 = os.path.getsize(_p)
    _bb = _im.getchannel('A').getbbox()
    if not _bb: continue
    x0, y0, x1, y1 = max(0, _bb[0] - 4), max(0, _bb[1] - 4), min(W_, _bb[2] + 4), min(H_, _bb[3] + 4)
    _im.crop((x0, y0, x1, y1)).save(_p, optimize=True)
    _ro[f'route_{_n}.png'] = {'x': x0, 'y': y0, 'w': x1 - x0, 'h': y1 - y0, 'W': W_, 'H': H_}
    print(f'路线裁边 route_{_n}.png {W_}×{H_} {_b0}B → {x1 - x0}×{y1 - y0} {os.path.getsize(_p)}B 偏移 ({x0},{y0})')
if _ro: json.dump(_ro, open(os.path.join(OUT, 'lobby', 'routes.json'), 'w'), indent=1)

# 有损 WebP（12-05 德邦定）：背景 / 竖旗 / 双弧转 WebP q85（带透明的保留 alpha，alpha 无损），原 jpg / png 保留作回退和源；前端先读 .webp
for _f in ('lobby/bg_mode.jpg', 'lobby/bg_party.jpg', 'lobby/banner_me.png', 'lobby/mode_ring.png'):
    _p = os.path.join(OUT, _f)
    if not os.path.isfile(_p): continue
    _im = _PI.open(_p); _im = _im.convert('RGBA') if _im.mode in ('RGBA', 'LA', 'P') else _im.convert('RGB')
    _w = os.path.splitext(_p)[0] + '.webp'
    _im.save(_w, 'WEBP', quality=85, method=6, alpha_quality=100)
    print(f'WebP {_f} {os.path.getsize(_p)}B → {os.path.basename(_w)} {os.path.getsize(_w)}B ({_im.mode})')
