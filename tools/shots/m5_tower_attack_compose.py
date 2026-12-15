#!/usr/bin/env python3
"""M5 塔攻击对照合成：旧 | 新 | 原版录像 并排（带声：音轨 1 = 新（默认）、2 = 旧、3 = 录像），以及关键帧对照图。
输入：tools/shots/m5_tower_attack.ts 的 /tmp/m5t/<用例>_<old|new>.mp4 + .json + 帧图目录；原版录像 assets_riot/ref_video/user_ref_tower_attack.mp4（不进 git）。
用法：python3 tools/shots/m5_tower_attack_compose.py [输出目录=/workspace/share/aram3d/M5/tower_attack]"""
import json, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont
SRC = '/tmp/m5t'; OUT = sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/M5/tower_attack'
REF = 'assets_riot/ref_video/user_ref_tower_attack.mp4'
FONT = '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'
if not os.path.exists(FONT): FONT = '/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc'
# 用例 → 原版录像片段（秒）；关键帧：录像里人工挑的同相位帧（30fps 帧号，0 起）：出手 / 飞行中 / 命中
CASES = {
    'minion_blue': dict(ref=(0, 7), title='蓝塔打小兵', keys=[('第 2 发', 2, (123, 127, 133))]),
    'heat_red': dict(ref=(8, 24), title='红塔打英雄·升温全程', keys=[('第 1 发（未升温）', 1, (281, 287, 293)), ('满温（第 4 发以后）', -1, (617, 623, 629))]),
    'champ_blue': dict(ref=(25, 34), title='蓝塔打英雄', keys=[('第 2 发', 2, (765, 771, 777))]),
}
os.makedirs(f'{OUT}/keyframes', exist_ok=True)
def sh(*a): subprocess.run(a, check=True)
def shots(case, fx):
    """每发的 出手（弹体生成）/ 命中（attackHit）模拟时间（秒，相对录制开始）；有两座塔同时打时取打得最多的那座"""
    j = json.load(open(f'{SRC}/{case}_{fx}.json')); S = j['shots']
    from collections import Counter
    if not S: return []
    tid = Counter(e['turret'] for e in S if e['k'] == 'launch').most_common(1)[0][0]
    la = [e['t'] for e in S if e['k'] == 'launch' and e['turret'] == tid]; hi = [e['t'] for e in S if e['k'] == 'hit' and e['turret'] == tid]
    out = []
    for t in la:
        h = next((x for x in hi if x > t), None)
        if h is not None and h - t < 1.2: out.append((t, h))
    return out
def dedup(ts, gap=0.05):
    r = []
    for t in sorted(ts):
        if not r or t - r[-1] > gap: r.append(t)
    return r
font = ImageFont.truetype(FONT, 26); small = ImageFont.truetype(FONT, 20)
def cell(img, label):
    im = img.convert('RGB').resize((640, 360)); c = Image.new('RGB', (640, 400), (16, 16, 20)); c.paste(im, (0, 40))
    ImageDraw.Draw(c).text((12, 6), label, font=small, fill=(240, 240, 240)); return c
for case, C in CASES.items():
    old, new = f'{SRC}/{case}_old.mp4', f'{SRC}/{case}_new.mp4'
    if not (os.path.exists(old) and os.path.exists(new)): print('skip', case); continue
    s, e = C['ref']; d = e - s
    lab = lambda t: f"drawtext=fontfile={FONT}:text='{t}':x=12:y=6:fontsize=26:fontcolor=white"
    fc = (f"[0:v]scale=640:360,pad=640:400:0:40:color=0x101014,{lab('旧（?fx=old 简化精灵）')}[a];"
          f"[1:v]scale=640:360,pad=640:400:0:40:color=0x101014,{lab('新（原版 VFX 定义）')}[b];"
          f"[2:v]scale=640:360,pad=640:400:0:40:color=0x101014,{lab(f'原版录像 {s}–{e}s')}[c];"
          f"[a][b][c]hstack=inputs=3,drawtext=fontfile={FONT}:text='{C['title']}':x=w-tw-12:y=8:fontsize=22:fontcolor=0xffd070[v]")
    dst = f"{OUT}/{case}_旧_新_录像.mp4"
    sh('ffmpeg', '-y', '-loglevel', 'error', '-t', str(d), '-i', old, '-t', str(d), '-i', new, '-ss', str(s), '-t', str(d), '-i', REF,
       '-filter_complex', fc, '-map', '[v]', '-map', '1:a', '-map', '0:a', '-map', '2:a',
       '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2',
       '-metadata:s:a:0', 'title=新', '-metadata:s:a:1', 'title=旧', '-metadata:s:a:2', 'title=原版录像',
       '-disposition:a:0', 'default', '-disposition:a:1', '0', '-disposition:a:2', '0', '-t', str(d), dst)
    print('video', dst)
    # 关键帧
    so, sn = shots(case, 'old'), shots(case, 'new')
    for name, n, refk in C['keys']:
        rows = []
        for phase, k in zip(('出手', '飞行中', '命中'), range(3)):
            r = []
            for fx, S in (('old', so), ('new', sn)):
                if not S: r.append(Image.new('RGB', (640, 360))); continue
                t0, t1 = S[n - 1] if n > 0 else S[-1]
                t = (t0 + 0.03, (t0 + t1) / 2, t1 + 0.05)[k]; fr = min(int(round(t * 30)), len(os.listdir(f'{SRC}/{case}_{fx}')) - 1)
                r.append(cell(Image.open(f'{SRC}/{case}_{fx}/{fr:05d}.jpg'), f"{'旧' if fx == 'old' else '新'} · {phase}  t={t:.2f}s"))
            r.append(cell(Image.open(f'/workspace/.tw/f/{refk[k]:04d}.png'), f'录像 · {phase}  {refk[k] / 30:.2f}s'))
            rows.append(r)
        W = Image.new('RGB', (640 * 3, 400 * 3 + 44), (8, 8, 10)); ImageDraw.Draw(W).text((12, 8), f"{C['title']} · {name}   （旧 | 新 | 原版录像）", font=font, fill=(255, 208, 112))
        for i, r in enumerate(rows):
            for j, c in enumerate(r): W.paste(c, (j * 640, 44 + i * 400))
        p = f"{OUT}/keyframes/{case}_{name.split('（')[0].replace(' ', '')}.jpg"; W.save(p, quality=90); print('key', p)
