"""M5 建筑爆炸对比：把 /tmp/m5x/*.mp4（m5_explosions.ts 录的）拼成对比视频 + 对比图。只在本机输出到 share 目录。
段：红方水晶 原版参考(峡谷) | 新（完整 8 秒时间线，先放原版声音再放我们的声音）→ 6 个用例 旧简化 | 新原版定义（声音用新版）。"""
import json, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont
SRC = '/tmp/m5x'; OUT = sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/M5/explosions'
REF = '/workspace/aram3d/assets_riot/ref_video/ref01_red_nexus_SR.mp4'
import numpy as np
def black_t(path):
    """画面最暗的一帧（爆炸前 explosion_fullblack 全屏黑闪，原版录像里也有）的时间"""
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-vf', 'scale=128:72,format=gray', '-f', 'rawvideo', '-'], capture_output=True, check=True).stdout
    m = np.frombuffer(raw, np.uint8).reshape(-1, 72, 128).mean((1, 2)); return float(m.argmin()) / 30
# 对时：两边都有 explosion_fullblack 的全屏黑闪（原版录像 30fps 逐帧亮度可见，约 0.15 秒），按它对齐；
# 我们的录像死亡在第 0.5 秒（pre），原版死亡第 0 帧 = 原版黑闪时刻 − (我们的黑闪 − 0.5)
FULL = '/tmp/m5x/nexus_red_new_full.mp4'
REF_BLACK, OUR_BLACK = black_t(REF), black_t(FULL)
REF_T0 = REF_BLACK - (OUR_BLACK - 0.5)   # 原版录像里的死亡第 0 帧
REF_SS = REF_T0 - 0.5                     # 原版从这里开始剪，两边第 0.5 秒都是死亡第 0 帧
print('align', REF_BLACK, OUR_BLACK, REF_T0)
TMP = '/tmp/m5x/compose'; os.makedirs(TMP, exist_ok=True); os.makedirs(OUT, exist_ok=True)
FONT = '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc'
W, PH, BAR = 960, 540, 64
def run(*a): subprocess.run(a, check=True)
def label_png(path, left, right, sub=''):
    im = Image.new('RGB', (2 * W, BAR), (12, 16, 24)); d = ImageDraw.Draw(im); f = ImageFont.truetype(FONT, 24); fs = ImageFont.truetype(FONT, 16)
    d.text((14, 6), left, font=f, fill=(255, 220, 150)); d.text((W + 14, 6), right, font=f, fill=(150, 220, 255))
    if sub: d.text((14, 38), sub, font=fs, fill=(200, 200, 200))
    im.save(path)
def pane(src, crop_ref=False):
    # 原版录像 2400×1080（20:9）→ 居中裁 16:9 → 960×540；我们的 1280×720 → 960×540
    return (f"crop=1920:1080:240:0,scale={W}:{PH}" if crop_ref else f"scale={W}:{PH}")
def sbs(out, left, right, lab, audio_from, dur, lt0=0.0, rt0=0.0, lref=False):
    run('ffmpeg', '-y', '-loglevel', 'error', '-ss', str(lt0), '-t', str(dur), '-i', left, '-ss', str(rt0), '-t', str(dur), '-i', right, '-loop', '1', '-t', str(dur), '-i', lab,
        '-filter_complex', f"[0:v]fps=30,{pane(left, lref)},setsar=1[a];[1:v]fps=30,{pane(right)},setsar=1[b];[a][b]hstack[h];[2:v]scale={2*W}:{BAR}[l];[l][h]vstack,format=yuv420p[v];"
                           f"[{audio_from}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:{dur}[au]",
        '-map', '[v]', '-map', '[au]', '-t', str(dur), '-r', '30', '-c:v', 'libx264', '-crf', '20', '-preset', 'medium', '-c:a', 'aac', '-b:a', '192k', out)
def card(out, lines, dur=2.5):
    im = Image.new('RGB', (2 * W, PH + BAR), (8, 10, 16)); d = ImageDraw.Draw(im); f = ImageFont.truetype(FONT, 34); fs = ImageFont.truetype(FONT, 22)
    y = 160
    for i, l in enumerate(lines): d.text((80, y), l, font=f if i == 0 else fs, fill=(240, 230, 200) if i == 0 else (200, 205, 215)); y += 60 if i == 0 else 38
    p = out + '.png'; im.save(p)
    run('ffmpeg', '-y', '-loglevel', 'error', '-loop', '1', '-t', str(dur), '-i', p, '-f', 'lavfi', '-t', str(dur), '-i', 'anullsrc=r=48000:cl=stereo',
        '-r', '30', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', '-shortest', out)
NAMES = {'nexus': '水晶 Nexus', 'inhibitor': '水晶枢纽 Inhibitor', 'turret': '防御塔 Turret'}
SIDE = {'blue': '蓝方', 'red': '红方'}
parts = []
c0 = f'{TMP}/00_card.mp4'; card(c0, ['建筑爆炸：原版 VFX 定义重做 — 对比', '嚎哭深渊（ARAM）模型；新 = 解析原版 VfxSystemDefinitionData 的运行时；旧 = 之前的简化粒子', '红方水晶有原版参考录像（召唤师峡谷，PC）；其余用例「无原版参考录像」，对照定义参数时间轴图', '每段第 0.5 秒 = 死亡第 0 帧']); parts.append(c0)
# 1. 红方水晶 vs 原版
full = f'{SRC}/nexus_red_new_full.mp4'
if os.path.exists(full):
    for i, (af, an) in enumerate([(0, '原版录像声音'), (1, '我们的声音（原版音频事件）')]):
        lab = f'{TMP}/lab_ref{i}.png'
        label_png(lab, '原版参考：召唤师峡谷 红方水晶（PC 录屏，模型/特效定义与嚎哭深渊不同）', '新：嚎哭深渊 红方水晶（原版定义，完整 8 秒时间线）', f'声音：{an}；按两边爆炸前的全屏黑闪对齐（原版录像 {REF_BLACK:.2f}s / 新 {OUR_BLACK:.2f}s），0.5 秒 = 死亡第 0 帧')
        o = f'{TMP}/10_ref{i}.mp4'; sbs(o, REF, full, lab, af, min(7.6 - REF_SS, 8.6), lt0=REF_SS, rt0=0, lref=True); parts.append(o)
# 2. 旧 vs 新
for kind in ['nexus', 'inhibitor', 'turret']:
    for side in ['blue', 'red']:
        old, new = f'{SRC}/{kind}_{side}_old.mp4', f'{SRC}/{kind}_{side}_new.mp4'
        if not (os.path.exists(old) and os.path.exists(new)): print('missing', kind, side); continue
        lab = f'{TMP}/lab_{kind}_{side}.png'
        ref = '有原版参考（见开头并排）' if (kind, side) == ('nexus', 'red') else '无原版参考录像'
        extra = '；水晶：游戏演出跳过动作前 2.25 秒（旧：动作 ×1.3，声音从头；新：动作/特效/声音同一时钟 1.0×）' if kind == 'nexus' else ''
        label_png(lab, f'旧：简化粒子 — {SIDE[side]}{NAMES[kind]}', f'新：原版定义 — {SIDE[side]}{NAMES[kind]}', f'{ref}；声音取新版{extra}')
        d = float(json.load(open(f'{SRC}/{kind}_{side}_new.json'))['frames']) / 30
        o = f'{TMP}/20_{kind}_{side}.mp4'; sbs(o, old, new, lab, 1, d); parts.append(o)
lst = f'{TMP}/list.txt'; open(lst, 'w').write('\n'.join(f"file '{p}'" for p in parts))
run('ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k', f'{OUT}/explosions_compare.mp4')
# 对比图：每个用例 旧/新 两行（红方水晶多一行原版），列 = 死亡后若干秒
def grab(src, t, path, ref=False):
    run('ffmpeg', '-y', '-loglevel', 'error', '-ss', f'{t:.3f}', '-i', src, '-frames:v', '1', '-vf', pane(src, ref).replace(f'{W}:{PH}', '480:270'), path)
TS = {'nexus': [0.3, 1.0, 1.6, 1.9, 2.3, 3.0, 4.5], 'inhibitor': [0.1, 0.25, 0.4, 0.7, 1.2, 2.0, 4.0], 'turret': [0.1, 0.4, 0.8, 1.15, 1.4, 2.0, 4.5]}
os.makedirs(f'{OUT}/images', exist_ok=True)
def sheet(rows, ts, title, path):
    f = ImageFont.truetype(FONT, 20); fs = ImageFont.truetype(FONT, 15)
    im = Image.new('RGB', (150 + 480 * len(ts), 44 + 290 * len(rows)), (12, 16, 24)); d = ImageDraw.Draw(im); d.text((10, 8), title, font=f, fill=(240, 230, 200))
    for r, (name, src, ref, off) in enumerate(rows):
        d.text((10, 44 + 290 * r + 120), name, font=f, fill=(220, 220, 220))
        for c, t in enumerate(ts):
            p = f'{TMP}/g.png'; grab(src, t + off, p, ref); im.paste(Image.open(p), (150 + 480 * c, 44 + 290 * r))
            if r == 0: d.text((150 + 480 * c + 6, 48), f't={t:.2f}s', font=fs, fill=(255, 255, 0))
    im.save(path)
for kind in ['nexus', 'inhibitor', 'turret']:
    for side in ['blue', 'red']:
        old, new = f'{SRC}/{kind}_{side}_old.mp4', f'{SRC}/{kind}_{side}_new.mp4'
        if not os.path.exists(new): continue
        rows = [('旧 简化', old, False, 0.5), ('新 原版定义', new, False, 0.5)]
        ref = '' if (kind, side) == ('nexus', 'red') else '（无原版参考录像）'
        sheet(rows, TS[kind], f'{SIDE[side]}{NAMES[kind]}：旧 vs 新{ref}　时间 = 死亡后秒数（游戏演出时间）', f'{OUT}/images/{kind}_{side}_old_vs_new.png')
if os.path.exists(full):
    ts = [0.3, 1.0, 2.0, 2.6, 3.2, 3.6, 4.0, 4.6, 5.5, 6.5]
    sheet([('原版 峡谷', REF, True, REF_T0), ('新 嚎哭深渊', full, False, 0.5)], ts, '红方水晶：原版参考（召唤师峡谷）vs 新（嚎哭深渊，完整定义时间线）　t = 死亡第 0 帧后秒数', f'{OUT}/images/nexus_red_vs_ref.png')
print('ok', parts)
