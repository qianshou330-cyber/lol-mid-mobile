# gap/wr_ui batch2 并排对比：左 = 原版参考图（按高缩到 786 = 393@2x），右 = 我们 852×393@2x 实截；再拼总览。图只写到 /workspace/share（不进 git）。
# 用法：python3 tools/wr_ui/compare_batch2.py [/workspace/share/aram3d/gaps/wr_ui]
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/gaps/wr_ui'); REF = ROOT / 'refs'; B = ROOT / 'batch2'; SH = B / 'shots'
PAIRS = [('ability-information', '01_ability-information.png', '01_ability-information.png'), ('boots-item', '04_boots-item.png', '02_boots-item.png'),
         ('destroy-the-enemy-nexus', '10_destroy-the-enemy-nexus.png', '03_destroy-the-enemy-nexus.png'), ('first-turret-destroyed', '12_first-turret-destroyed.png', '04_first-turret-destroyed.png'),
         ('items-received', '14_items-received.png', '05_items-received.png')]
H = 786
try: FONT = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 30)
except Exception: FONT = ImageFont.load_default()
outs = []
for name, rf, of in PAIRS:
    r = Image.open(REF / rf).convert('RGB'); r = r.resize((round(r.width * H / r.height), H), Image.LANCZOS)
    o = Image.open(SH / of).convert('RGB'); o = o.resize((round(o.width * H / o.height), H), Image.LANCZOS)
    g = 16; c = Image.new('RGB', (r.width + o.width + g, H + 50), (18, 18, 22)); c.paste(r, (0, 50)); c.paste(o, (r.width + g, 50))
    d = ImageDraw.Draw(c); d.text((10, 8), f'原版参考 {name}（Interface In Game，按高缩放）', fill=(230, 210, 150), font=FONT); d.text((r.width + g + 10, 8), '我们 852×393 @2x（gap/wr_ui）', fill=(150, 220, 240), font=FONT)
    p = B / f'compare_{name}.png'; c.save(p); outs.append(c); print(p, c.size)
W = max(x.width for x in outs); ov = Image.new('RGB', (W, sum(x.height for x in outs) + 10 * len(outs)), (8, 8, 10)); y = 0
for x in outs: ov.paste(x, (0, y)); y += x.height + 10
ov.save(B / 'overview_batch2.png'); print(B / 'overview_batch2.png', ov.size)
q = 85; sm = ov.resize((ov.width // 2, ov.height // 2), Image.LANCZOS)
while True:
    sm.save('/tmp/wr_ui_batch2_overview.jpg', quality=q)
    if Path('/tmp/wr_ui_batch2_overview.jpg').stat().st_size < 1.45e6 or q < 40: break
    q -= 8
print('/tmp/wr_ui_batch2_overview.jpg', Path('/tmp/wr_ui_batch2_overview.jpg').stat().st_size, q)
