"""第十轮对比视频：官方 ｜ r9 ｜ r10（另附命中点居中的 asheRmid 段）。先 1× 再 0.25× 慢放；H.264 CRF 26。
用法：python3 tools/wrfx/compose_r10.py <r9 录屏目录> <r10 录屏目录> <输出目录>
对齐：官方按事件帧号，本项目按 r9 录屏 trace 的事件帧（r8 / r9 同一确定性模拟，帧号一致）。
"""
import json, os, sys, subprocess, shutil
from PIL import Image, ImageDraw, ImageFont
R6, R7, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
REFD = '/workspace/share/aram3d/gaps/vfx_1to1/ingame/ref_official/'
FONT = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 22)
FONTS = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 16)
PW, PH, HB = 640, 360, 58  # 第八轮：表头加高到两行（列名一行、副标题一行），避免 r9_wr 列的标签和别的文字叠在一起
TMP = '/tmp/vfx_r10/compose'; os.makedirs(TMP, exist_ok=True)
def offframes(video, a, b, tag):
    d = f'{TMP}/off_{tag}'
    if not os.path.exists(d + '/done'):
        shutil.rmtree(d, ignore_errors=True); os.makedirs(d)
        vf = f'select=between(n\\,{a}\\,{b}),setsar=1,scale={PW}:{PH}:force_original_aspect_ratio=decrease:flags=lanczos,setsar=1,pad={PW}:{PH}:(ow-iw)/2:(oh-ih)/2,setsar=1'
        subprocess.run(['ffmpeg', '-v', 'error', '-i', video, '-vf', vf, '-vsync', '0', '-start_number', str(a), d + '/%05d.png'], check=True)
        open(d + '/done', 'w').write('1')
    return d
def fit(im):
    im = im.convert('RGB'); s = min(PW / im.width, PH / im.height); im = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)
    c = Image.new('RGB', (PW, PH)); c.paste(im, ((PW - im.width) // 2, (PH - im.height) // 2)); return c
def ours(d, sc, i):
    n = len(os.listdir(f'{d}/{sc}')); i = max(0, min(n - 1, i)); return fit(Image.open(f'{d}/{sc}/{i:05d}.jpg'))
def panel(img, title, sub):
    c = Image.new('RGB', (PW, PH + HB), (12, 14, 18)); c.paste(img, (0, HB)); d = ImageDraw.Draw(c)
    d.text((10, 4), title, font=FONT, fill=(240, 230, 200)); d.text((10, 34), sub.strip(), font=FONTS, fill=(160, 170, 180)); return c
def render(name, frames, fps=30):
    d = f'{TMP}/out_{name}'; shutil.rmtree(d, ignore_errors=True); os.makedirs(d)
    for k, f in enumerate(frames): f.save(f'{d}/{k:05d}.jpg', quality=88)
    out = f'{OUT}/{name}.mp4'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-framerate', str(fps), '-i', d + '/%05d.jpg', '-c:v', 'libx264', '-preset', 'medium', '-crf', '26', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out], check=True)
    return out, os.path.getsize(out)
def row(imgs, labels, tag):
    W = Image.new('RGB', (PW * len(imgs), PH + HB))
    for k, (img, (t, s)) in enumerate(zip(imgs, labels)): W.paste(panel(img, t, s + (tag if k == 0 else '')), (k * PW, 0))
    return W
def ev(sc, pred):
    T = json.load(open(f'{R7}/{sc}.json'))['trace']
    for i, t in enumerate(T):
        if pred(t, T[i - 1] if i else None): return i
    return None
def build(eff, official, cols, align_ours, windows, total1x, label_off):
    """cols: [(目录, 场景名, 列标题, 副标题)]"""
    if official[0] == 'video':
        _, vf, al, s60, e60 = official; od = offframes(REFD + vf if not vf.startswith('/') else vf, s60, e60, eff)
        offimg = lambda f: fit(Image.open(f'{od}/{max(s60, min(e60, f)):05d}.png'))
    else:
        still = fit(Image.open(official[1])); offimg = lambda f: still; al = 0
    labels = [('官方 WR', label_off)] + [(t, s) for _, _, t, s in cols]
    frames = []; pre = 15
    for k in range(int(total1x * 30)):
        t = align_ours - pre + k; f60 = al + (k - pre) * 2
        frames.append(row([offimg(f60)] + [ours(d, sc, t) for d, sc, _, _ in cols], labels, ' · 1×'))
    for (wn, oc, uc, a, b2) in windows:
        for k in range(int((a + b2) * 30 * 4)):
            tt = -a + k / 120.0
            frames.append(row([offimg(oc + int(round(tt * 60)))] + [ours(d, sc, uc + int(tt * 30)) for d, sc, _, _ in cols], labels, ' · 0.25× ' + wn))
    return render('cmp_' + eff + '_r10', frames)
os.makedirs(OUT, exist_ok=True); res = {}
c3 = lambda sc: [(R6, sc + '_after', 'r9', ' 上一轮'), (R7, sc + '_after', 'r10', ' 本轮')]
rel = ev('asheR_after', lambda t, p: t['wr'] and t['wr']['live']['arrows'] > 0) or 10
hit = ev('asheR_after', lambda t, p: p and p['wr'] and p['wr']['live']['arrows'] > 0 and t['wr']['live']['arrows'] == 0) or 25
res['asheR'] = build('asheR', ('video', 'ashe_4.mp4', 174, 140, 470), c3('asheR'), rel, [('脱手', 174, rel, 0.25, 0.4), ('命中', 427, hit, 0.15, 0.8)], 2.6, ' ashe_4.mp4')
on = ev('shield_after', lambda t, p: t['wr'] and t['wr']['live']['shields'] > 0) or 10
off = ev('shield_after', lambda t, p: p and p['wr'] and p['wr']['live']['shields'] > 0 and t['wr']['live']['shields'] == 0) or 100
res['shield'] = build('shield', ('video', 'lux_2.mp4', 259, 225, 560), c3('shield'), on, [('弹出', 259, on, 0.15, 0.5), ('消散', 526, off - 10, 0.2, 0.5)], 3.4, ' lux_2.mp4')
ch = ev('recall_after', lambda t, p: t['wr'] and t['wr']['live']['recall'] > 0) or 21
ar = ev('recall_after', lambda t, p: p and p['wr'] and p['wr']['live']['recall'] > 0 and t['wr']['live']['recall'] == 0) or 280
rc = c3('recall') 
res['recall'] = build('recall', ('still', '/workspace/share/aram3d/gaps/ref_sites/interfaceingame/league-of-legends-wild-rift-recall.png'), rc, ch, [('起势', 0, ch, 0.1, 0.6), ('到达', 0, ar - 12, 0.1, 0.9)], 9.4, ' 官方静帧')
mid = ev('asheRmid_after', lambda t, p: p and p['wr'] and p['wr']['live']['arrows'] > 0 and t['wr']['live']['arrows'] == 0) or 25
res['asheRmid'] = build('asheRmid', ('video', 'ashe_4.mp4', 174, 140, 470), [(R7, 'asheRmid_after', 'r10', ' 命中点居中')], mid, [('命中', 427, mid, 0.15, 0.8)], 0.5, ' ashe_4.mp4')
res['turret'] = build('turret', ('video', '/workspace/share/aram3d/gaps/ref_video_1205/src/ref_video.webm', 924, 924, 996), c3('turret'), 15, [('爆炸', 950, 45, 0.3, 2.2)], 5.0, ' REF-V 15.4s')
# 第八轮：合并成一个视频。所有分段统一缩放到 1920 宽、再垫黑到同高（原来把 3 栏分段垫到 2560 宽，右边四分之一是黑的）
import glob
segs = [res[k][0] for k in ('asheR', 'shield', 'recall', 'turret') if k in res]
HH = PH + HB
fc = ''.join(f'[{i}:v]scale=1920:-2:flags=lanczos,pad=1920:{HH}:0:(oh-ih)/2:black,setsar=1[v{i}];' for i in range(len(segs))) + ''.join(f'[v{i}]' for i in range(len(segs))) + f'concat=n={len(segs)}:v=1:a=0[v]'
allp = f'{OUT}/../ingame_compare_all_r10.mp4'
subprocess.run(['ffmpeg', '-v', 'error', '-y'] + sum([['-i', x] for x in segs], []) + ['-filter_complex', fc, '-map', '[v]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '27', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', allp], check=True)
res['all'] = (allp, os.path.getsize(allp))
json.dump({k: {'file': v[0], 'bytes': v[1]} for k, v in res.items()}, sys.stdout, ensure_ascii=False, indent=1)
