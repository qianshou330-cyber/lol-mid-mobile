"""小地图交付图：改前/改后并排（峡谷、大乱斗）、和用户参考图并排、刷新状态拼图。
用法: research/.venv/bin/python tools/shots/minimap_compose.py（读 /workspace/share/aram3d/M5/minimap/raw/）"""
from PIL import Image, ImageDraw, ImageFont
D = '/workspace/share/aram3d/M5/minimap'; R = D + '/raw'
REF = '/workspace/share/aram3d/M5/M5.3/ref/minimap_ref_user.png'
try: F = ImageFont.truetype('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc', 24, index=2)
except Exception: F = ImageFont.load_default()
def mm(n, tag, box=380):  # 右下角裁图（截图 1600×900）
    a = Image.open(f'{R}/{n}_{tag}_full.png').convert('RGB'); return a.crop((1600 - box, 900 - box, 1600, 900))
def panel(ims, titles, scale=2, pad=16, top=46):
    ims = [i.resize((int(i.width * scale), int(i.height * scale)), Image.LANCZOS) for i in ims]
    H = max(i.height for i in ims); W = sum(i.width for i in ims) + pad * (len(ims) + 1)
    o = Image.new('RGB', (W, H + top + pad), (18, 20, 24)); d = ImageDraw.Draw(o); x = pad
    for i, t in zip(ims, titles): o.paste(i, (x, top)); d.text((x, 8), t, fill=(235, 225, 200), font=F); x += i.width + pad
    return o
for n, zh, t in [('rift', '峡谷', '200.7 s'), ('aram', '大乱斗', '150.7 s')]:
    panel([mm(n, 'before'), mm(n, 'after')], [f'{zh} 改前（{t}，seed=5）', f'{zh} 改后（同一时刻同一种子）']).save(f'{D}/{n}_before_after.png')
ref = Image.open(REF).convert('RGB'); ours = mm('rift', 'after', 268)
panel([ref, ours.resize(ref.size, Image.LANCZOS)], ['用户参考图（原版峡谷小地图）', '改后（峡谷 200.7 s，放大到同尺寸）'], scale=1).save(f'{D}/vs_reference.png')
panel([mm('rift_spawnsoon', 'after', 268), mm('rift', 'after', 268), mm('rift_dragon', 'after', 268)],
      ['82.7 s：8 秒后刷新（黄沙漏）', '200.7 s：灰沙漏 / 小龙 1:40', '305.7 s：元素龙已刷新'], scale=1.6).save(f'{D}/rift_spawn_states.png')
print('ok')
