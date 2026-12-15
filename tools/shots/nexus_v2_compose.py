# gameplay1 nexus_v2：参考 / 改前 / 改后 三行拼接 mp4（H.264）+ 逐阶段对比图。参考帧从 ref_video.webm 现抽（不进 git）。
# 用法：python3 tools/shots/nexus_v2_compose.py <before_dir> <after_dir> <out_mp4> [ref_death_s=1.3] [dur=8.5]
import json, os, subprocess, sys, tempfile
from PIL import Image, ImageDraw, ImageFont
B, A, OUT = sys.argv[1], sys.argv[2], sys.argv[3]
RD = float(sys.argv[4]) if len(sys.argv) > 4 else 1.3; DUR = float(sys.argv[5]) if len(sys.argv) > 5 else 8.5
REF = '/workspace/share/aram3d/gaps/ref_video_1205/src/ref_video.webm'
W, H = 852, 393; FPS = 15
font = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 18)
tmp = tempfile.mkdtemp(prefix='nx2_')
# 参考：被拆前 0.5 s 起，裁成和手机横屏同一宽高比（2560×1181，上下各裁 130）
subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(RD - 0.5), '-t', str(DUR + 0.5), '-i', REF, '-vf', f'fps={FPS},crop=2560:1181:0:130,scale={W}:{H}', '-q:v', '3', f'{tmp}/r_%05d.jpg'], check=True)
def frames(d):
    info = json.load(open(f'{d}/info.json')); k = info['killFrame']
    return k, sorted(f for f in os.listdir(d) if f.endswith('.jpg'))
kb, fb = frames(B); ka, fa = frames(A)
fr = sorted(f for f in os.listdir(tmp) if f.startswith('r_'))
N = int((DUR + 0.5) * FPS)
def lab(im, s):
    d = ImageDraw.Draw(im); d.rectangle([0, 0, 8 + int(d.textlength(s, font=font)), 26], fill=(0, 0, 0)); d.text((4, 2), s, font=font, fill=(255, 230, 160))
for i in range(N):
    t = i / FPS - 0.5
    out = Image.new('RGB', (W, H * 3 + 4), (20, 20, 20))
    for row, (lst, d, k, name) in enumerate([(fr, tmp, 7, '参考 ref_video_1205'), (fb, B, kb, '改前 755f863'), (fa, A, ka, '改后 v3 0f8d193')]):
        j = i + (k - 8) if row else i
        j = max(0, min(len(lst) - 1, j)); im = Image.open(f'{d}/{lst[j]}').convert('RGB').resize((W, H))
        lab(im, f'{name}   t={t:+.2f}s（水晶被拆=0）'); out.paste(im, (0, row * (H + 2)))
    out.save(f'{tmp}/c_{i:05d}.jpg', quality=88)
subprocess.run(['ffmpeg', '-y', '-v', 'error', '-framerate', str(FPS), '-i', f'{tmp}/c_%05d.jpg', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '24', '-preset', 'slow', '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', OUT], check=True)
print(OUT, os.path.getsize(OUT) / 1e6, 'MB', N, 'frames', tmp)
