# gameplay1 nexus_v2：逐阶段对比图（上排参考 / 下排我们，同 ref_vs_ours 格式）。参考帧现从 ref_video.webm 抽（不进 git）。
# 用法：python3 tools/shots/nexus_v2_phases.py <out.png> <ref_death_s> "<名>:<参考 t>:<目录>:<我们 t>" ...   （t = 距水晶被拆秒数；目录 = 录制帧目录，'-' = 第一行只放参考）
import json, os, subprocess, sys, tempfile
from PIL import Image, ImageDraw, ImageFont
OUT, RD = sys.argv[1], float(sys.argv[2]); cols = [c.split(':') for c in sys.argv[3:]]
REF = '/workspace/share/aram3d/gaps/ref_video_1205/src/ref_video.webm'
W, H = 640, 295; font = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc', 16)
tmp = tempfile.mkdtemp(prefix='nx2p_')
def lab(im, s):
    d = ImageDraw.Draw(im); d.rectangle([0, 0, 8 + int(d.textlength(s, font=font)), 22], fill=(0, 0, 0)); d.text((4, 1), s, font=font, fill=(255, 230, 160))
rows = 2 if all(c[2] != '-' for c in cols) else 1
sheet = Image.new('RGB', (W * len(cols) + 4 * (len(cols) - 1), H * 2 + 4), (20, 20, 20))
for i, (name, rt, d, ot) in enumerate(cols):
    rt = float(rt); f = f'{tmp}/r{i}.png'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-ss', f'{RD + rt:.3f}', '-i', REF, '-frames:v', '1', '-vf', 'crop=2560:1181:0:130', f], check=True)
    r = Image.open(f).convert('RGB').resize((W, H)); lab(r, f'参考 {name}  t={rt:+.2f}s'); sheet.paste(r, (i * (W + 4), 0))
    if d == '-':
        continue
    info = json.load(open(f'{d}/info.json')); k = info['killFrame']; fps = info['FPS']; n = round(k - 0.5 + float(ot) * fps)
    o = Image.open(f'{d}/{n:05d}.jpg').convert('RGB').resize((W, H)); lab(o, f'改后 {name}  t={float(ot):+.2f}s'); sheet.paste(o, (i * (W + 4), H + 4))
sheet.save(OUT); print(OUT, sheet.size)
