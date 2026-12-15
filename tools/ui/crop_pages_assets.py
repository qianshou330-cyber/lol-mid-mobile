#!/usr/bin/env python3
"""T-33（牵手 12-05 12:32「Interface In Game … 用来做还没做的新页面」）：从 IIG 4K 截图裁峡谷新页面素材（结算 / 计分板 …）。
本脚本只含坐标和处理步骤，不含图；输出按 Riot 素材对待——不进 git（.gitignore 已有 assets_ref/），运行时 /ref/pages/…，只进峡谷部署包，缺图时前端回退程序画的面板。
用法：python3 tools/ui/crop_pages_assets.py [输出目录=assets_ref/public/ref] [--share <目录>] [--overlay <美术交付目录，如 art_selfdraw/ref_fix>]（--share 再复制一份 + crop_list.json 给美术看；--overlay 同 crop_ref_assets.py：最后把美术交付的 <目录>/pages/ 下同名文件覆盖到输出目录，另认 EXTRA 里的新增件；有 .webp 变体的一起重生成）
源图：/workspace/share/aram3d/gaps/ref_sites/interfaceingame/league-of-legends-wild-rift-<名>.png（3840×2160，2020 年版；画面偏软，像是上采样）。
坐标单位 = 源图像素（放大网格目测，±6px）。鼠标指针 / 教程遮罩如落在裁剪框里先抹掉（见各项 note）。"""
import sys, os, json, shutil
import numpy as np, cv2
from PIL import Image
IIG = '/workspace/share/aram3d/gaps/ref_sites/interfaceingame/league-of-legends-wild-rift-'
args = sys.argv[1:]; share = None
if '--share' in args: i = args.index('--share'); share = args[i + 1]; del args[i:i + 2]
overlay = None
if '--overlay' in args: i = args.index('--overlay'); overlay = args[i + 1]; del args[i:i + 2]
OUT = args[0] if args else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../assets_ref/public/ref')
LOG = []
_cache = {}
def load(n):
    if n not in _cache: _cache[n] = cv2.imread(IIG + n + '.png', cv2.IMREAD_COLOR)
    return _cache[n]
def pfill(img, m):
    """push-pull 金字塔平滑填充（大块区域；会是一片柔和渐变 → 需美术补）"""
    f = img.astype(np.float32); w = (m == 0).astype(np.float32)
    pyr = [(f * w[..., None], w)]
    while min(pyr[-1][1].shape) > 1:
        a, b = pyr[-1]; pyr.append((cv2.pyrDown(a), cv2.pyrDown(b)))
    a, b = pyr[-1]; cur = a / np.maximum(b, 1e-4)[..., None]
    if (b < 1e-4).any(): cur[b < 1e-4] = a.reshape(-1, 3).sum(0) / max(b.sum(), 1e-4)  # 最粗一层仍有空洞：用整体均值
    for a, b in reversed(pyr[:-1]):
        up = cv2.resize(cur, (b.shape[1], b.shape[0]), interpolation=cv2.INTER_LINEAR)
        bb = np.clip(b, 0, 1)[..., None]
        cur = np.where(bb > 0.999, a / np.maximum(b, 1e-4)[..., None], up * (1 - bb) + (a / np.maximum(b, 1e-4)[..., None]) * bb)
    out = img.copy(); out[m > 0] = np.clip(cur[m > 0], 0, 255).astype(np.uint8); return out
def hfill(img, x0, x1, y0=0, y1=None):
    """横向线性插值（左右对称的横幅底：逐行用洞左 / 右边缘颜色插值）"""
    out = img.astype(np.float32).copy(); y1 = img.shape[0] if y1 is None else y1
    a = out[y0:y1, x0 - 1:x0].copy(); b = out[y0:y1, x1:x1 + 1].copy(); t = (np.arange(x0, x1) - x0 + 1) / (x1 - x0 + 1)
    out[y0:y1, x0:x1] = a + (b - a) * t[None, :, None]; return np.clip(out, 0, 255).astype(np.uint8)
def bbox_of(img, region, cond, pad=6):
    """在 region 里按条件找图标外接框（避免目测坐标偏差）"""
    x0, y0, x1, y1 = region; c = img[y0:y1, x0:x1]; m = cond(c).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8)); ys, xs = np.nonzero(m)
    return (x0 + int(xs.min()) - pad, y0 + int(ys.min()) - pad, x0 + int(xs.max()) + 1 + pad, y0 + int(ys.max()) + 1 + pad)
def rmask(shape, rects):
    m = np.zeros(shape[:2], np.uint8)
    for x0, y0, x1, y1 in rects: m[y0:y1, x0:x1] = 255
    return m
def save(rel, bgr, alpha=None, q=88, **meta):
    p = os.path.join(OUT, rel); os.makedirs(os.path.dirname(p), exist_ok=True)
    if rel.endswith('.jpg'): cv2.imwrite(p, bgr, [cv2.IMWRITE_JPEG_QUALITY, q])
    else:
        rgba = cv2.cvtColor(bgr, cv2.COLOR_BGR2BGRA)
        if alpha is not None: rgba[:, :, 3] = alpha
        Image.fromarray(cv2.cvtColor(rgba, cv2.COLOR_BGRA2RGBA)).save(p, optimize=True)
    h, w = bgr.shape[:2]; disp = meta.pop('disp_css')  # 在 852×393 画布里显示的 CSS 宽度
    LOG.append({'file': rel, 'w': w, 'h': h, 'bytes': os.path.getsize(p), 'disp_css_w': disp, 'x2': round(disp * 2 / w, 2), 'x3': round(disp * 3 / w, 2), **meta})
def glyph(img, box, lo, hi):
    """单色浅色图标（白 / 米色）抠成白色 + 亮度 alpha：alpha = (min(R,G,B) − lo) / (hi − lo)"""
    x0, y0, x1, y1 = box; c = img[y0:y1, x0:x1]; mn = c.min(axis=2).astype(np.float32)
    a = np.clip((mn - lo) / (hi - lo), 0, 1); a = cv2.GaussianBlur(a, (3, 3), 0)
    return np.full_like(c, 255), (a * 255).astype(np.uint8)
def badge(img, box, vmin=70):
    """徽章（金 + 蓝，压在深蓝行底上）：亮度 / 饱和度 mask → 闭运算 → 填外轮廓 → 羽化；边缘会带一点行底色 → 需美术补"""
    x0, y0, x1, y1 = box; c = img[y0:y1, x0:x1].copy(); hsv = cv2.cvtColor(c, cv2.COLOR_BGR2HSV)
    m = (((hsv[:, :, 2] > vmin) & (hsv[:, :, 1] > 60)) | (hsv[:, :, 2] > 150)).astype(np.uint8) * 255
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    big = [k for k in cs if cv2.contourArea(k) > 300]
    f = np.zeros_like(m); cv2.drawContours(f, big, -1, 255, -1)
    f = cv2.GaussianBlur(f, (5, 5), 0); return c, f
def colored_glyph(img, box):
    """彩色小徽记（压在近黑底上）：alpha = (V − 底色 V − 12) / 70，RGB 去掉底色混合（反预乘近似）"""
    x0, y0, x1, y1 = box; c = img[y0:y1, x0:x1].astype(np.float32); v = c.max(axis=2)
    bg = np.median(np.concatenate([c[0], c[-1], c[:, 0], c[:, -1]]), axis=0); bv = bg.max()
    a = np.clip((v - bv - 12) / 70, 0, 1); a = cv2.GaussianBlur(a, (3, 3), 0)
    rgb = np.clip((c - bg * (1 - a[..., None])) / np.maximum(a[..., None], 0.05), 0, 255)
    return rgb.astype(np.uint8), (a * 255).astype(np.uint8)

# ---------------- 结算 · 对局总结（game-summary.png） ----------------
gs = load('game-summary')
# 顶部横幅底（蓝色羽翼 + 光）：整条 y 0–280；抹掉 中央 VICTORY 牌匾、两侧比分、左上模式 / 时间、右上 3 个按钮（前端在中央叠官方 EoG 牌匾 + 中文「胜利 / 失败」）
hdr = gs[0:280, :].copy()
hdr = pfill(hdr, rmask(hdr.shape, [(170, 20, 820, 170), (3220, 40, 3800, 210)]))
hdr = hfill(hdr, 1170, 1350, 60, 200); hdr = hfill(hdr, 2490, 2610, 60, 200)  # 比分「40」「3」：逐行左右插值（翼光是横向线条，横插比金字塔糊块自然）
# 中央牌匾 1390–2460：边缘 150px 内从两侧翼光逐行插值过渡，中间用最左侧暗蓝底色（逐行），前端在上面叠官方牌匾
hf = hfill(hdr, 1390, 2460).astype(np.float32); edge = np.repeat(hdr[:, 20:60].astype(np.float32).mean(1, keepdims=True), 1070, 1)
d = np.minimum(np.arange(1070) + 1, 1070 - np.arange(1070)).astype(np.float32); wgt = np.clip(d / 150, 0, 1); wgt = wgt * wgt * (3 - 2 * wgt)
hf[:, 1390:2460] = hf[:, 1390:2460] * (1 - wgt[None, :, None]) + edge * wgt[None, :, None]; hdr = np.clip(hf, 0, 255).astype(np.uint8)
save('pages/end/header.jpg', hdr, src='game-summary', box=[0, 0, 3840, 280], disp_css=852, fix='是：中央牌匾处逐行插值到暗蓝底（前端叠官方牌匾，牌匾两侧各露约 40px 渐暗）、两侧比分处逐行横向插值（前端比分数字盖住）、左上模式文字和右上按钮处金字塔平滑填充；只有胜利版（参考无失败页），失败时同一张', transp='否')
WHITE = lambda c: c.min(axis=2) > 170
for n, reg in [('k', (1030, 290, 1130, 375)), ('d', (1140, 290, 1240, 375)), ('a', (1255, 290, 1360, 375)), ('gold', (1460, 290, 1590, 375))]:
    b = bbox_of(gs, reg, WHITE); rgb, a = glyph(gs, b, 60, 220)
    save(f'pages/end/col_{n}.png', rgb, a, src='game-summary', box=list(b), disp_css=14, fix='否（白色图标，亮度 alpha）', transp='是（亮度 alpha）')
for n, b in [('mvp', (1645, 665, 1880, 940)), ('svp', (3425, 1545, 3660, 1820))]:
    c, a = badge(gs, b)
    save(f'pages/end/{n}.png', c, a, src='game-summary', box=list(b), disp_css=40, fix='是：按亮度 / 饱和度抠，边缘和底部蓝色缎带暗部带深蓝行底色；源图偏软', transp='是（颜色 mask）')

# ---------------- 局内计分板（scoreboard.png） ----------------
sb = load('scoreboard')
BRIGHT = lambda c: c.max(axis=2) > 110
for n, reg in [('team_blue', (1330, 240, 1440, 365)), ('team_gold', (1440, 240, 1560, 365))]:
    b = bbox_of(sb, reg, BRIGHT); rgb, a = colored_glyph(sb, b)
    save(f'pages/sb/{n}.png', rgb, a, src='scoreboard', box=list(b), disp_css=20, fix='是：近黑底上按亮度抠，边缘有暗晕', transp='是（亮度 alpha）')
for n, reg, lo in [('tab_trophy', (3680, 540, 3800, 660), 120), ('tab_stats', (3680, 930, 3800, 1050), 40), ('tab_champ', (3680, 1310, 3800, 1440), 40), ('tab_misc', (3680, 1700, 3800, 1830), 40)]:
    b = bbox_of(sb, reg, lambda c, lo=lo: c.min(axis=2) > lo + 60); rgb, a = glyph(sb, b, lo, lo + 100)
    save(f'pages/sb/{n}.png', rgb, a, src='scoreboard', box=list(b), disp_css=20, fix='否（米白图标，亮度 alpha；trophy 在选中金光底上，阈值调高）', transp='是（亮度 alpha）')

os.makedirs(OUT, exist_ok=True)
# ---------------- 结算 · MVP 投票（vote-for-mvp.png） ----------------
# 点赞按钮里的大拇指（米色）→ 白色 + 亮度 alpha，前端画圆底 + 金边，选中时把图标染金
vm = load('vote-for-mvp')
b = bbox_of(vm, (395, 1495, 505, 1610), lambda c: c.min(axis=2) > 120, pad=9); rgb, a = glyph(vm, b, 45, 140)
save('pages/vote/like.png', rgb, a, src='vote-for-mvp', box=list(b), disp_css=24, fix='否（米色图标转白色，亮度 alpha）', transp='是（亮度 alpha）')

# ---------------- 局内计分板 · 现行版录屏（ref_video_1205/keyframes/kf_t0028_50.png，2560×1440；12-05 德邦：计分板以视频为准） ----------------
# 顶边正中的金色 V 形饰件（连着一小段金线；前端用 CSS 画整条金线，饰件压在正中）
VID = '/workspace/share/aram3d/gaps/ref_video_1205/keyframes/'
vf = cv2.imread(VID + 'kf_t0028_50.png', cv2.IMREAD_COLOR)
x0_, y0_, x1_, y1_ = 1120, 130, 1312, 172; cc = vf[y0_:y1_, x0_:x1_].astype(np.float32)
a = np.clip((cc[..., 2] - cc[..., 0] - 25) / 55, 0, 1); a = cv2.GaussianBlur(a, (3, 3), 0)  # 金色 = 红减蓝大；深底 / 绿场景 → 0
rgb = np.clip(cc * 1.08, 0, 255).astype(np.uint8); a = (a * 255).astype(np.uint8)
save('pages/sb/orn.png', rgb, a, src='ref_video_1205/kf_t0028_50', box=[1120, 130, 1312, 172], disp_css=60, fix='否（视频帧，压缩模糊；美术可重绘同尺寸透明 PNG）', transp='是（金色度 alpha：R−B）')

# ---------------- 局内商店 · 现行版录屏（ref_video_1205/keyframes/kf_t0233_00.png；12-05：商店以视频为准） ----------------
# 「买不起」锁徽（深色圆底 + 金边 + 米色锁）、「已拥有」绿勾徽：都是实心圆，按圆形 alpha 抠（圆外 = 装备图标，丢掉）
def circ(img, cx, cy, r, feather=1.5):
    x0, y0 = int(cx - r - 2), int(cy - r - 2); x1, y1 = int(cx + r + 3), int(cy + r + 3); c = img[y0:y1, x0:x1]
    yy, xx = np.mgrid[y0:y1, x0:x1]; d = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2); a = np.clip((r - d) / feather + 0.5, 0, 1)
    return c, (a * 255).astype(np.uint8), [x0, y0, x1, y1]
sf = cv2.imread(VID + 'kf_t0233_00.png', cv2.IMREAD_COLOR)
c, a, bx = circ(sf, 392, 357, 29); save('pages/shop/lock.png', c, a, src='ref_video_1205/kf_t0233_00', box=bx, disp_css=22, fix='否（视频帧，略糊；美术可重绘）', transp='是（圆形 alpha）')
c, a, bx = circ(sf, 461, 261, 20.5); save('pages/shop/owned.png', c, a, src='ref_video_1205/kf_t0233_00', box=bx, disp_css=16, fix='否（视频帧，略糊；美术可重绘）', transp='是（圆形 alpha）')

json.dump(LOG, open(os.path.join(OUT, 'pages', 'index.json'), 'w'), ensure_ascii=False, indent=1)
if share:
    os.makedirs(share, exist_ok=True); shutil.copytree(os.path.join(OUT, 'pages'), os.path.join(share, 'out'), dirs_exist_ok=True)
    json.dump(LOG, open(os.path.join(share, 'crop_list.json'), 'w'), ensure_ascii=False, indent=1)
for e in LOG: print(f"{e['file']:28s} {e['w']}×{e['h']} {e['bytes'] // 1024}KB 2x={e['x2']} 3x={e['x3']}")

# 美术补图覆盖（12-05 13:36 美术交 ref_fix/pages：end/ sb/ vote/ 同名）：只认清单里的同名文件 + EXTRA 新增件（_src、overview 等不拷）；尺寸以美术图为准（team_gold 90×93→90×97，不拉伸）
EXTRA = [
    'pages/end/header_defeat.jpg', 'pages/settings/bg.jpg',  # 失败版横幅：参考里没有失败页，美术按胜利版推的红色；设置页背景（美术 14:23 从 IIG 四张设置页去 UI 重建，852×393）
    # T-33 V1/V4 美术 12-05 17:19 补回：信号键 / 地面标记 / 提示条 / 电池（程序没有对应裁图，只靠 --overlay 拷到 assets_ref；不进 git）
    'pages/ping/btn_retreat.png', 'pages/ping/btn_danger.png',
    'pages/ping/ground_retreat.png', 'pages/ping/ground_danger.png', 'pages/ping/toast_bar.png',
    'pages/status/battery.png',
]
if overlay:
    for f in [e['file'] for e in LOG] + EXTRA:
        src = os.path.join(overlay, f)
        if not os.path.isfile(src): continue
        dst = os.path.join(OUT, f); os.makedirs(os.path.dirname(dst), exist_ok=True); shutil.copyfile(src, dst)
        w, h = Image.open(dst).size; print('美术覆盖', f, f'{w}×{h}')
        wp = os.path.splitext(dst)[0] + '.webp'
        if os.path.isfile(wp):
            im = Image.open(dst); im = im.convert('RGBA') if im.mode in ('RGBA', 'LA', 'P') else im.convert('RGB'); im.save(wp, 'WEBP', quality=85, method=6, alpha_quality=100); print('  WebP 重生成', os.path.basename(wp))
        for e in LOG:
            if e['file'] == f: e.update(w=w, h=h, bytes=os.path.getsize(dst), fix='美术已修（art_selfdraw/ref_fix/pages，见其 README）')
    json.dump(LOG, open(os.path.join(OUT, 'pages', 'index.json'), 'w'), ensure_ascii=False, indent=1)
