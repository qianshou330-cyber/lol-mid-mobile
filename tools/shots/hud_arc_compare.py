# T-31 gap hud_arc：并排 / 叠加 / 前后对比图。用法：python3 tools/shots/hud_arc_compare.py [输出目录]
# 参考图只用于「给人看的对比图」，不进游戏素材、不进 git（输出在 /workspace/share，不在仓库里）。
import sys, subprocess
from PIL import Image, ImageDraw, ImageFont
D = sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/gaps/hud_arc'
ref = Image.open('/workspace/share/aram3d/gaps/phonefix_ref/user_ref_skill_layout_1204.png').convert('RGB')
fp = subprocess.run(['fc-match', '-f', '%{file}', 'Noto Sans CJK SC'], capture_output=True, text=True).stdout; f = ImageFont.truetype(fp, 34)
def lab(im, t):
    d = ImageDraw.Draw(im); d.rectangle((0, 0, len(t) * 34 + 20, 48), fill=(0, 0, 0)); d.text((8, 4), t, font=f, fill=(255, 255, 255)); return im
for m, nm in (('map12', 'ARAM'), ('map11', '峡谷')):
    a = Image.open(f'{D}/shots/after_{m}_852x393.png').convert('RGB'); b = Image.open(f'{D}/shots/before_{m}_852x393.png').convert('RGB')
    S = a.size; r = ref.resize(S, Image.LANCZOS)
    for fn, x, y, tx, ty in (('ref_vs_ours', r, a, '参考图（左）', f'我们 {nm}（右）'), ('before_after', b, a, f'修改前 master 3db3c15 {nm}', f'修改后 gap/hud_arc {nm}')):
        c = Image.new('RGB', (S[0] * 2 + 6, S[1]), (255, 0, 255)); c.paste(lab(x.copy(), tx), (0, 0)); c.paste(lab(y.copy(), ty), (S[0] + 6, 0)); c.save(f'{D}/compare/{fn}_{m}_852x393.png')
    Image.blend(r, a, 0.5).save(f'{D}/compare/overlay50_ref_ours_{m}_852x393.png')
print('ok')
