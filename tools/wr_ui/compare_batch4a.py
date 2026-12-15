# gap/wr_ui batch4a 并排对比：左 = 原版参考图（按高缩到 786 = 393@2x），右 = 我们 852×393@2x 实截；再拼总览。图只写到 /workspace/share（不进 git）。
# 用法：python3 tools/wr_ui/compare_batch4a.py [/workspace/share/aram3d/gaps/wr_ui]
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/gaps/wr_ui'); REF = ROOT / 'refs'; B = ROOT / 'batch4a'; SH = B / 'shots'
PAIRS = [('amumu-champion', '03_amumu-champion.png', '01_amumu-champion.png'), ('braum-champion', '05_braum-champion.png', '02_braum-champion.png'), ('champion-pose', '07_champion-pose.png', '03_champion-pose.png'), ('champion-leaderboard', '06_champion-leaderboard.png', '04_champion-leaderboard.png')]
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
ov.save(B / 'overview_batch4a.png'); print(B / 'overview_batch4a.png', ov.size)
q = 85; sm = ov.resize((ov.width // 2, ov.height // 2), Image.LANCZOS)
while True:
    sm.save('/tmp/wr_ui_batch4a_overview.jpg', quality=q)
    if Path('/tmp/wr_ui_batch4a_overview.jpg').stat().st_size < 1.45e6 or q < 40: break
    q -= 8
print('/tmp/wr_ui_batch4a_overview.jpg', Path('/tmp/wr_ui_batch4a_overview.jpg').stat().st_size, q)
