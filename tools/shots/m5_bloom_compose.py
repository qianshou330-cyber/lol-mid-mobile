"""M5 泛光：把 tools/shots/m5_bloom.ts 的 /tmp/m5b/<用例>/{off,on} 拼成 加前|加后 并排图和并排视频（带声）。
用法：python3 tools/shots/m5_bloom_compose.py [输出目录]"""
import json, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont
SRC = os.environ.get('SRC', '/tmp/m5b')
OUT = sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/M5/bloom'
os.makedirs(OUT, exist_ok=True)
FONT = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 26)
# (用例, 文件名, 主图帧号)：主图 4 张放 OUT，其余关键帧放 OUT/extra
CASES = [('heat_red', '1_红塔满温打英雄', 196), ('minion_blue', '2_蓝塔打小兵', 46), ('aram_fight', '3_大乱斗团战', 60), ('rift_lane', '4_峡谷对线空画面', 59)]
os.makedirs(f'{OUT}/extra', exist_ok=True)
def pair(a, b, title):
    w, h = a.size; im = Image.new('RGB', (w * 2 + 8, h + 44), (20, 20, 24)); d = ImageDraw.Draw(im)
    im.paste(a, (0, 44)); im.paste(b, (w + 8, 44))
    d.text((10, 6), f'{title} · 加前（泛光关）', font=FONT, fill=(230, 230, 230)); d.text((w + 18, 6), '加后（泛光开）', font=FONT, fill=(255, 220, 120))
    return im
for cid, name, main in CASES:
    d = f'{SRC}/{cid}'
    if not os.path.isdir(d): print('missing', cid); continue
    j = json.load(open(f'{SRC}/{cid}.json')); b = j['bloom']
    for f in sorted(os.listdir(f'{d}/on')):
        k = int(f[:-4]); seed = j['url'].split('seed=')[1].split('&')[0]
        im = pair(Image.open(f'{d}/off/{f}').convert('RGB'), Image.open(f'{d}/on/{f}').convert('RGB'), f'{name}  seed={seed} 帧{k}')
        p = f'{OUT}/{name}.jpg' if k == main else f'{OUT}/extra/{name}_帧{k:03d}.jpg'; im.save(p, quality=90); print('img', p)
v = f'{SRC}/heat_red_video'
if os.path.exists(f'{v}/on.mp4'):
    p = f'{OUT}/红塔升温_加前_加后.mp4'
    fc = ("[0:v]drawtext=fontfile=/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc:text='加前（泛光关）':x=12:y=10:fontsize=30:fontcolor=white:box=1:boxcolor=black@0.5[a];"
          "[1:v]drawtext=fontfile=/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc:text='加后（泛光开）':x=12:y=10:fontsize=30:fontcolor=yellow:box=1:boxcolor=black@0.5[b];"
          "[a][b]hstack=inputs=2[v]")
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{v}/off.mp4', '-i', f'{v}/on.mp4', '-filter_complex', fc, '-map', '[v]', '-map', '1:a?', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', p], check=True)
    print('video', p)
