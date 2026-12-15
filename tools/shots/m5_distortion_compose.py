"""M5 水晶扭曲对比：原版录像（完整原片 user_ref_01.mp4，峡谷红方水晶）vs 旧 / 新（m5_distortion.ts 录的嚎哭深渊水晶，完整 8 秒时间线）。
按两边爆炸前的全屏黑闪（explosion_fullblack，定义 3.95 秒）对时。输出（只在本机 share 目录）：
  frames/t_<原片秒>.png ：原片 2.0–3.6 秒每 0.2 秒一张，上排 红方 原版 | 旧 | 新，下排 蓝方 旧 | 新（同一定义时刻）
  distortion_slowmo.mp4 ：并排 0.5× 慢放（① 红方 原版|旧|新 原版声音 ② 同段 新版声音 ③ 蓝方 旧|新）
用法: research/.venv/bin/python tools/shots/m5_distortion_compose.py <录屏目录> [输出目录]"""
import os, sys, subprocess, json
import numpy as np
from PIL import Image, ImageDraw, ImageFont
CAP = sys.argv[1] if len(sys.argv) > 1 else '/tmp/m5d'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/share/aram3d/M5/explosions/distortion'
REF = '/workspace/share/aram3d/M5/explosions/reference/user_ref_01.mp4'
FONT = '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
REF_CROP = (204, 80, 1636, 920)   # 原片 2400×1080 里的游戏画面（两侧是手机录屏黑边/锁图标），裁成 16:9
TMP = os.path.join(CAP, '_compose'); os.makedirs(TMP, exist_ok=True); os.makedirs(f'{OUT}/frames', exist_ok=True)
def run(*a): subprocess.run(a, check=True)
def luma(path, vf=''):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-vf', (vf + ',' if vf else '') + 'scale=128:72,format=gray', '-f', 'rawvideo', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.uint8).reshape(-1, 72, 128).mean((1, 2))
def black_t(path, lo, hi, vf=''):
    m = luma(path, vf); i0, i1 = int(lo * 30), int(hi * 30); return (i0 + int(m[i0:i1].argmin())) / 30
x, y, w, h = REF_CROP
REF_BLACK = black_t(REF, 5.0, 7.5, f'crop={w}:{h}:{x}:{y}')
caps = {k: f'{CAP}/{k}.mp4' for k in ['old_nexus_red', 'new_nexus_red', 'old_nexus_blue', 'new_nexus_blue']}
OUR_BLACK = {k: black_t(v, 3.5, 5.5) for k, v in caps.items() if os.path.exists(v)}
PRE = 0.5; DEF_BLACK = 3.95
REF_T0 = REF_BLACK - (OUR_BLACK['new_nexus_red'] - PRE)  # 原片里「死亡第 0 帧」
print('black flash: ref', REF_BLACK, 'ours', OUR_BLACK, '-> ref death t0', round(REF_T0, 3))
def our_t(k, t_ref): return t_ref - REF_BLACK + OUR_BLACK[k]
def ref_frame(t):
    p = f'{TMP}/ref.png'; run('ffmpeg', '-y', '-v', 'error', '-ss', f'{t:.4f}', '-i', REF, '-frames:v', '1', '-vf', f'crop={w}:{h}:{x}:{y}', p); return Image.open(p).convert('RGB')
def our_frame(k, t):
    i = max(0, int(round(t * 30)) - 1)  # png 第 i 张 = 第 i+1 次 step 之后（t=(i+1)/30）
    return Image.open(f'{CAP}/{k}/{i:05d}.png').convert('RGB')
PW, PH = 800, 450
f1 = ImageFont.truetype(FONT, 26); f2 = ImageFont.truetype(FONT, 18)
def panel(im, title, sub):
    im = im.resize((PW, PH), Image.LANCZOS); d = ImageDraw.Draw(im)
    d.rectangle((0, 0, PW, 62), fill=(10, 12, 18)); d.text((10, 2), title, font=f1, fill=(255, 225, 150)); d.text((10, 36), sub, font=f2, fill=(205, 210, 220)); return im
times = [round(2.0 + 0.2 * i, 1) for i in range(9)]
for t in times:
    dt = t - REF_T0  # 定义时间（死亡后秒数）
    S = Image.new('RGB', (3 * PW, 2 * PH + 40), (6, 8, 12)); d = ImageDraw.Draw(S)
    S.paste(panel(ref_frame(t), '原版录像 峡谷红方水晶（user_ref_01.mp4）', f'原片 {t:.2f}s　= 死亡后 {dt:+.2f}s（按黑闪对齐）'), (0, 0))
    for j, (k, nm) in enumerate([('old_nexus_red', '旧'), ('new_nexus_red', '新')]):
        tt = our_t(k, t); S.paste(panel(our_frame(k, tt), f'{nm}：嚎哭深渊 红方水晶', f'录屏 {tt:.2f}s　= 死亡后 {tt - PRE:+.2f}s'), ((j + 1) * PW, 0))
    for j, (k, nm) in enumerate([('old_nexus_blue', '旧'), ('new_nexus_blue', '新')]):
        if k not in OUR_BLACK: continue
        tt = t - REF_T0 + PRE  # 蓝方无原版录像：取同一定义时刻
        S.paste(panel(our_frame(k, tt), f'{nm}：嚎哭深渊 蓝方水晶（无原版录像）', f'录屏 {tt:.2f}s　= 死亡后 {tt - PRE:+.2f}s'), ((j + 1) * PW, PH))
    d.text((14, PH + 30), f'原片 {t:.1f}s', font=ImageFont.truetype(FONT, 64), fill=(255, 255, 255))
    d.text((14, PH + 120), f'定义时间 {dt:+.2f}s\n扭曲发射器：distort_in\n（pinch，0–4.5 s，强度 0.1×渐变）\n冲击波 distort 4.0 s 起', font=ImageFont.truetype(FONT, 26), fill=(200, 210, 230))
    d.text((14, 2 * PH + 6), '上排 = 红方（左原版录像 | 中旧 | 右新）；下排 = 蓝方 旧 | 新（同一定义时刻）。旧/新 是同一局（seed=5）同一帧，只差扭曲实现。', font=f2, fill=(180, 185, 195))
    S.save(f'{OUT}/frames/t_{t:.1f}.png')
print('frames ok')
# ---------- 慢放视频 ----------
SS, DUR, SLOW = 2.0, 5.6, 2.0  # 原片 2.0–7.6 秒（死亡前 0.3 秒 → 爆炸后约 1.4 秒），0.5× 慢放
BAR = 70
def bar(path, texts):
    im = Image.new('RGB', (3 * 640, BAR), (10, 12, 18)); d = ImageDraw.Draw(im)
    for i, (a, b) in enumerate(texts): d.text((i * 640 + 10, 4), a, font=ImageFont.truetype(FONT, 22), fill=(255, 225, 150)); d.text((i * 640 + 10, 38), b, font=ImageFont.truetype(FONT, 16), fill=(200, 205, 215))
    im.save(path)
def seg(out, srcs, texts, audio_idx):
    # srcs: [(path, start, vf)]，最多 3 个，每个缩到 640×360；不足 3 个补黑
    inp, fl = [], []
    for i, (p, st, vf) in enumerate(srcs):
        inp += ['-ss', f'{st:.4f}', '-t', f'{DUR:.3f}', '-i', p]
        fl.append(f'[{i}:v]{vf + "," if vf else ""}fps=30,scale=640:360,setsar=1,setpts={SLOW}*PTS[v{i}]')
    n = len(srcs); pads = ''.join(f'[v{i}]' for i in range(n))
    if n < 3: fl.append(f'color=c=0x06080c:s={640 * (3 - n)}x360:d={DUR * SLOW}[pad]'); pads += '[pad]'
    lab = f'{out}.bar.png'; bar(lab, texts); inp += ['-loop', '1', '-t', f'{DUR * SLOW:.3f}', '-i', lab]
    fl.append(f'{pads}hstack=inputs=3[h];[{n}:v]scale=1920:{BAR}[l];[l][h]vstack,format=yuv420p[v]')
    fl.append(f'[{audio_idx}:a]aresample=48000,aformat=channel_layouts=stereo,atempo={1 / SLOW},apad,atrim=0:{DUR * SLOW}[a]')
    run('ffmpeg', '-y', '-v', 'error', *inp, '-filter_complex', ';'.join(fl), '-map', '[v]', '-map', '[a]', '-t', f'{DUR * SLOW:.3f}', '-r', '30',
        '-c:v', 'libx264', '-crf', '18', '-preset', 'medium', '-c:a', 'aac', '-b:a', '192k', out)
rv = f'crop={w}:{h}:{x}:{y}'
parts = []
for ai, an in [(0, '声音：原版录像（0.5× 慢放，变速不变调）'), (2, '声音：新版（原版音频事件离线混音，0.5×）')]:
    o = f'{TMP}/red_{ai}.mp4'
    seg(o, [(REF, SS, rv), (caps['old_nexus_red'], our_t('old_nexus_red', SS), ''), (caps['new_nexus_red'], our_t('new_nexus_red', SS), '')],
        [('原版录像 峡谷红方水晶', f'原片 {SS:.1f}–{SS + DUR:.1f}s，0.5× 慢放；{an}'), ('旧：嚎哭深渊 红方水晶', '按全屏黑闪对齐'), ('新：嚎哭深渊 红方水晶', '扭曲：遮罩/深度/轴向修正')], ai)
    parts.append(o)
if 'new_nexus_blue' in OUR_BLACK:
    o = f'{TMP}/blue.mp4'; st = SS - REF_T0 + PRE
    seg(o, [(caps['old_nexus_blue'], st, ''), (caps['new_nexus_blue'], st, '')],
        [('旧：嚎哭深渊 蓝方水晶', f'无原版录像；与上面同一定义时段，0.5× 慢放'), ('新：嚎哭深渊 蓝方水晶', '声音：新版')], 1)
    parts.append(o)
lst = f'{TMP}/list.txt'; open(lst, 'w').write('\n'.join(f"file '{p}'" for p in parts))
run('ffmpeg', '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', f'{OUT}/distortion_slowmo.mp4')
json.dump({'ref_black': REF_BLACK, 'our_black': OUR_BLACK, 'ref_death_t0': REF_T0, 'frames': times, 'slowmo': {'ref_ss': SS, 'dur': DUR, 'slow': SLOW}}, open(f'{OUT}/align.json', 'w'), indent=1)
print('ok')
