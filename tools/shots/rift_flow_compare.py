#!/usr/bin/env python3
# T-32 峡谷手机大厅流程：参考图（左）/ 我们（右）并排对比 + 50% 叠加图，852×393。
# 用法：python3 tools/shots/rift_flow_compare.py [TAG=flow] [OUT=/workspace/share/aram3d/gaps/rift_online/ui_flow_clone/impl]
# 参考图是第三方手游截图：只缩放后用于给人看的对比图（输出在 /workspace/share，不进仓库、不裁剪、不进素材）。
import sys, subprocess, os, hashlib, glob
from PIL import Image, ImageDraw, ImageFont
TAG = sys.argv[1] if len(sys.argv) > 1 else 'flow'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/workspace/share/aram3d/gaps/rift_online/ui_flow_clone/impl'
REF = '/workspace/share/aram3d/gaps/rift_online/B3/ref_mobile'
# (编号, 参考图, 我们的截图, 说明)；前 7 张 = P1 验收对比图，08 = 补充（同一选人页的筛选态）
PAIRS = [
    ('1', 'ref_05', '01_mode', '选择模式'),
    ('2', 'ref_06', '04_queue', '派对房间·匹配中'),
    ('3', 'ref_07', '03_pos', '位置偏好弹窗'),
    ('4', 'ref_04', '05_accept', '接受对战 已接受 n/10'),
    ('5', 'ref_01', '06_select_all', '选英雄·全部'),
    ('6', 'ref_10', '08_select_hint', '选英雄·技能提示'),
    ('7', 'ref_02', '09_plan', '准备开战 位置展示'),
    ('8', 'ref_03', '07_select_filter', '补充：选英雄·按位置筛选'),
]
W, H = 852, 393
fp = subprocess.run(['fc-match', '-f', '%{file}', 'Noto Sans CJK SC'], capture_output=True, text=True).stdout
f = ImageFont.truetype(fp, 14)
def lab(im, t):
    d = ImageDraw.Draw(im); tw = d.textlength(t, font=f); d.rectangle((0, H - 22, tw + 12, H), fill=(0, 0, 0)); d.text((6, H - 21), t, font=f, fill=(255, 255, 0)); return im
os.makedirs(f'{OUT}/compare', exist_ok=True); md5 = []
for n, r, o, desc in PAIRS:
    rp = sorted(glob.glob(f'{REF}/{r}_*.png'))[0]
    op = f'{OUT}/shots/{TAG}_{o}.png'
    if not os.path.exists(op): print('缺图', op); continue
    ref = Image.open(rp).convert('RGB').resize((W, H), Image.LANCZOS); ours = Image.open(op).convert('RGB')
    if ours.size != (W, H): ours = ours.resize((W, H), Image.LANCZOS)
    c = Image.new('RGB', (W * 2 + 6, H), (255, 0, 255))
    c.paste(lab(ref.copy(), f'参考 {r}（第三方手游截图，仅对比）'), (0, 0)); c.paste(lab(ours.copy(), f'我们 {TAG} · {desc}'), (W + 6, 0))
    fn = f'{OUT}/compare/{n}_{r}_vs_{o}_852x393.png'; c.save(fn)
    ov = f'{OUT}/compare/overlay50_{n}_{r}_{o}_852x393.png'; Image.blend(ref, ours, 0.5).save(ov)
    for x in (fn, ov): md5.append(f'{hashlib.md5(open(x, "rb").read()).hexdigest()}  {os.path.basename(x)}')
open(f'{OUT}/compare/md5.txt', 'w').write('\n'.join(md5) + '\n'); print('\n'.join(md5))
