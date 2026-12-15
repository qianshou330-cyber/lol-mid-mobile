# T-31 第二阶段对比图：左 = 参考图（第三方手游，只给人看，不进游戏素材 / git），右 = 我们（p2 截图）。852×393 必出；667×375 / 926×428 另出。
# 另出：阶段一（after）vs 阶段二（p2）。用法：python3 tools/shots/hud_arc_compare_p2.py [输出目录]
import sys, subprocess
from PIL import Image, ImageDraw, ImageFont
D = sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/gaps/hud_arc'
ref = Image.open('/workspace/share/aram3d/gaps/phonefix_ref/user_ref_skill_layout_1204.png').convert('RGB')
fp = subprocess.run(['fc-match', '-f', '%{file}', 'Noto Sans CJK SC'], capture_output=True, text=True).stdout; f = ImageFont.truetype(fp, 34)
def lab(im, t):
    d = ImageDraw.Draw(im); d.rectangle((0, 0, len(t) * 34 + 20, 48), fill=(0, 0, 0)); d.text((8, 4), t, font=f, fill=(255, 255, 255)); return im
for m, nm in (('map12', 'ARAM'), ('map11', '峡谷')):
    for vp in ('852x393', '667x375', '926x428'):
        a = Image.open(f'{D}/shots/p2_{m}_{vp}.png').convert('RGB'); S = a.size
        r = ref.resize(S, Image.LANCZOS)  # 参考图 2796×1290 ≈ 2.17:1，和 852×393 同比例；其它视口按同图拉伸成目标比例（仅供对照）
        c = Image.new('RGB', (S[0] * 2 + 6, S[1]), (255, 0, 255)); c.paste(lab(r.copy(), '参考图（左）'), (0, 0)); c.paste(lab(a.copy(), f'我们 {nm} 第二阶段（右）'), (S[0] + 6, 0)); c.save(f'{D}/compare/p2_ref_vs_ours_{m}_{vp}.png')
    a1 = Image.open(f'{D}/shots/after_{m}_852x393.png').convert('RGB'); a2 = Image.open(f'{D}/shots/p2_{m}_852x393.png').convert('RGB'); S = a2.size
    c = Image.new('RGB', (S[0] * 2 + 6, S[1]), (255, 0, 255)); c.paste(lab(a1.copy(), f'阶段一 197fdbe {nm}'), (0, 0)); c.paste(lab(a2.copy(), f'阶段二 {nm}'), (S[0] + 6, 0)); c.save(f'{D}/compare/p2_phase1_vs_phase2_{m}_852x393.png')
# 生产 NO_RIFT ARAM 包的截图也出一张对照
P = f'{D}/prod/shots/prod_aram_852x393.png'
a = Image.open(P).convert('RGB'); S = a.size; r = ref.resize(S, Image.LANCZOS); c = Image.new('RGB', (S[0] * 2 + 6, S[1]), (255, 0, 255)); c.paste(lab(r, '参考图（左）'), (0, 0)); c.paste(lab(a, '我们 生产 NO_RIFT ARAM 包（右）'), (S[0] + 6, 0)); c.save(f'{D}/compare/p2_ref_vs_ours_PROD_aram_852x393.png')
print('ok')
