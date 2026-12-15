"""gap/vfx_ingame：三栏对比视频（官方 ｜ 改前 ｜ 改后），先 1× 再 0.25× 慢放。逐帧用 PIL 拼，ffmpeg 编码（H.264 CRF 24，≤20MB）。
对齐：官方按事件帧号（ref_measure / timelines 里写的帧号），本项目按录屏 trace 里的事件帧（改前改后同一确定性模拟，帧号一致）。
用法：python3 tools/wrfx/compose.py <录屏目录 /tmp/vfx_ingame> <输出目录>
"""
import json, os, sys, subprocess, shutil
from PIL import Image, ImageDraw, ImageFont
CAP, OUT = sys.argv[1], sys.argv[2]
REFD = '/workspace/share/aram3d/gaps/vfx_1to1/ingame/ref_official/'
FONT = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 22)
FONTS = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 16)
PW, PH, HB = 640, 360, 40
TMP = '/tmp/vfx_ingame/compose'; os.makedirs(TMP, exist_ok=True)
def offframes(video, a, b, tag, crop=None):
    d = f'{TMP}/off_{tag}'
    if not os.path.exists(d + '/done'):
        shutil.rmtree(d, ignore_errors=True); os.makedirs(d)
        vf = f'select=between(n\\,{a}\\,{b})' + (f',crop={crop}' if crop else '') + f',setsar=1,scale={PW}:{PH}:force_original_aspect_ratio=decrease:flags=lanczos,setsar=1,pad={PW}:{PH}:(ow-iw)/2:(oh-ih)/2,setsar=1'  # 第二轮：三栏都等比缩放 + 上下/左右补黑边，不裁切、不拉伸
        subprocess.run(['ffmpeg', '-v', 'error', '-i', video, '-vf', vf, '-vsync', '0', '-start_number', str(a), d + '/%05d.png'], check=True)
        open(d + '/done', 'w').write('1')
    return d
def fit(im):
    im = im.convert('RGB'); s = min(PW / im.width, PH / im.height); im = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)  # 等比（宽高同一缩放系数）
    c = Image.new('RGB', (PW, PH)); c.paste(im, ((PW - im.width) // 2, (PH - im.height) // 2)); return c
def ours(sc, i, n):
    i = max(0, min(n - 1, i)); return fit(Image.open(f'{CAP}/{sc}/{i:05d}.jpg'))
def panel(img, title, sub):
    c = Image.new('RGB', (PW, PH + HB), (12, 14, 18)); c.paste(img, (0, HB)); d = ImageDraw.Draw(c)
    d.text((10, 6), title, font=FONT, fill=(240, 230, 200)); d.text((PW - 10 - d.textlength(sub, font=FONTS), 12), sub, font=FONTS, fill=(160, 170, 180)); return c
def render(name, frames, fps=30):
    d = f'{TMP}/out_{name}'; shutil.rmtree(d, ignore_errors=True); os.makedirs(d)
    for k, f in enumerate(frames): f.save(f'{d}/{k:05d}.jpg', quality=90)
    out = f'{OUT}/{name}.mp4'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-framerate', str(fps), '-i', d + '/%05d.jpg', '-c:v', 'libx264', '-preset', 'medium', '-crf', '24', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], check=True)
    return out, os.path.getsize(out)
def row(o, b, a, labels, tag):
    W = Image.new('RGB', (PW * 3, PH + HB))
    for k, (img, (t, s)) in enumerate(zip((o, b, a), labels)): W.paste(panel(img, t, s + tag), (k * PW, 0))
    return W
def ev(sc, pred):
    T = json.load(open(f'{CAP}/{sc}.json'))['trace']
    for i, t in enumerate(T):
        if pred(t, T[i - 1] if i else None): return i
    return None
def build(eff, official, scb, sca, align_ours, windows, total1x, label_off):
    """official: ('video', file, align_frame60, start60, end60, crop) 或 ('still', path)；windows: [(名称, 官方中心帧60, 本项目中心帧, 前秒, 后秒)]"""
    nb = len(os.listdir(f'{CAP}/{scb}')); na = len(os.listdir(f'{CAP}/{sca}')); n = min(nb, na)
    if official[0] == 'video':
        _, vf, al, s60, e60, crop = official; od = offframes(REFD + vf if not vf.startswith('/') else vf, s60, e60, eff, crop)
        offimg = lambda f: fit(Image.open(f'{od}/{max(s60, min(e60, f)):05d}.png'))
    else:
        still = fit(Image.open(official[1])); offimg = lambda f: still; al = 0
    labels = [('官方 WR', label_off), (os.environ.get('CMP_B', '改前'), os.environ.get('CMP_B_SUB', ' ?wrfx=0')), (os.environ.get('CMP_A', '改后'), os.environ.get('CMP_A_SUB', ' gap/vfx_ingame'))]  # 第六轮：环境变量可改列名（官方 | 第五轮 | 第六轮）
    frames = []
    # 1×：以事件对齐，本项目 t = align_ours + (k - pre)
    pre = 15
    for k in range(int(total1x * 30)):
        t_ours = align_ours - pre + k; f60 = al + (k - pre) * 2
        frames.append(row(offimg(f60), ours(scb, t_ours, n), ours(sca, t_ours, n), labels, ' · 1×'))
    for (wn, oc, uc, a, b2) in windows:
        steps = int((a + b2) * 30 * 4)  # 0.25×：每 1/30s 素材 → 4 个输出帧
        for k in range(steps):
            tt = -a + k / 120.0
            frames.append(row(offimg(oc + int(round(tt * 60))), ours(scb, uc + int(tt * 30), n), ours(sca, uc + int(tt * 30), n), labels, ' · 0.25× ' + wn))
    return render('cmp_' + eff, frames)
os.makedirs(OUT, exist_ok=True); res = {}
# 艾希 R：官方脱手 #174（白闪起点）、命中 #427；本项目：箭体出现帧 / 命中爆裂帧（改后 trace）
rel = ev('asheR_after', lambda t, p: t['wr'] and t['wr']['live']['arrows'] > 0) or 10
hit = ev('asheR_after', lambda t, p: p and p['wr'] and p['wr']['live']['arrows'] > 0 and t['wr']['live']['arrows'] == 0) or 25
res['asheR'] = build('asheR', ('video', 'ashe_4.mp4', 174, 140, 470, None), 'asheR_before', 'asheR_after', rel, [('脱手', 174, rel, 0.25, 0.4), ('命中', 427, hit, 0.15, 0.6)], 2.6, ' ashe_4.mp4')
# 护盾：官方弹出起点 #259；本项目改后 trace 首个护盾帧
on = ev('shield_after', lambda t, p: t['wr'] and t['wr']['live']['shields'] > 0) or 10
off = ev('shield_after', lambda t, p: p and p['wr'] and p['wr']['live']['shields'] > 0 and t['wr']['live']['shields'] == 0) or 100
res['shield'] = build('shield', ('video', 'lux_2.mp4', 259, 225, 560, None), 'shield_before', 'shield_after', on, [('弹出', 259, on, 0.15, 0.5), ('消散', 526, off - 10, 0.2, 0.5)], 3.4, ' lux_2.mp4')
# 回城：官方只有静帧（interfaceingame，引导 0.8s）；本项目回城键在第 6 帧，引导从约第 21 帧开始
ch = ev('recall_after', lambda t, p: t['wr'] and t['wr']['live']['recall'] > 0) or 21
ar = ev('recall_after', lambda t, p: p and p['wr'] and p['wr']['live']['recall'] > 0 and t['wr']['live']['recall'] == 0) or 280
res['recall'] = build('recall', ('still', '/workspace/share/aram3d/gaps/ref_sites/interfaceingame/league-of-legends-wild-rift-recall.png'), 'recall_before', 'recall_after', ch, [('起势', 0, ch, 0.1, 0.6), ('到达', 0, ar - 12, 0.1, 0.7)], 9.4, ' 仅静帧（引导 0.8s）')
# 塔核心：官方 REF-V 15.4–16.6s（60fps 第 924–996 帧，裁到塔附近）
res['turret'] = build('turret', ('video', '/workspace/share/aram3d/gaps/ref_video_1205/src/ref_video.webm', 924, 924, 996, None), 'turret_before', 'turret_after', 15, [('常亮', 950, 60, 0.0, 0.8)], 3.5, ' REF-V 15.4s')
json.dump({k: {'file': v[0], 'bytes': v[1]} for k, v in res.items()}, sys.stdout, ensure_ascii=False, indent=1)
