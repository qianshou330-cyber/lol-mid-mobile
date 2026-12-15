# 对照场景用：从参考图读出「有视野」的区域（参考图上亮的地面 / 路 / 河道 + 蓝方基地），输出内框归一化坐标上的 0/1 网格。
# 只给截图工具 tools/shots/rift_hud_scene.ts 用：它按这张网格改写我方视野格子，让对照场景里「哪里有视野」和参考图一致，
# 这样叠图差异只剩 UI 本身。输出文件是从参考图算出来的，放 share 目录，不进 git。
# 判据（参考图取样）：地面 有视野 (176,179,182) / 迷雾 (59,62,65)；河道 (93,159,168) / (30,51,55)；墙两种状态都很暗 → 按周围补。
import json, numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as ndi
REF = '/workspace/share/aram3d/gaps/rift_hud/ref_wildrift/wr_minimap_ref.png'
TRACE = '/workspace/aram3d/assets_riot/public/riot/ui/rift_minimap_wr.json'
OUT = '/workspace/share/aram3d/gaps/rift_hud/wildrift/ref_vision_mask.json'
S = 428; N = 128
ref = np.array(Image.open(REF).convert('RGB')).astype(int)[17:17 + S, 192:192 + S]
j = json.load(open(TRACE)); lab = {}
for l in j['layers']:
    im = Image.new('L', (S, S), 0); d = ImageDraw.Draw(im)
    for q in l['polys']:
        if len(q['pts']) >= 3: d.polygon([(x * S, y * S) for x, y in q['pts']], fill=0 if q.get('hole') else 255)
    lab[l['name']] = lab.get(l['name'], np.zeros((S, S), bool)) | (np.asarray(im) > 0)
L = ref.mean(2); sat = ref.max(2) - ref.min(2)
vis = ((lab['ground'] | lab['path']) & (L > 95) & (sat < 45)) | (lab['river'] & (L > 70)) | lab['base']
vis = ndi.binary_opening(vis, iterations=2)                 # 去掉图标里的亮点
lb, n = ndi.label(vis); sz = ndi.sum(vis, lb, range(1, n + 1)); vis = np.isin(lb, 1 + np.where(sz >= 150)[0])  # 去掉小于 150 px 的碎块（图标）
vis = ndi.binary_closing(vis, iterations=10)                # 墙块 / 图标处补上
vis = ndi.binary_fill_holes(vis)
grid = np.array(Image.fromarray((vis * 255).astype(np.uint8)).resize((N, N), Image.BILINEAR)) > 127
json.dump({'n': N, 'rows': [''.join('1' if v else '0' for v in r) for r in grid], 'visible_frac': round(float(vis.mean()), 3)}, open(OUT, 'w'))
print('visible frac', round(float(vis.mean()), 3), '->', OUT)
Image.fromarray((vis * 255).astype(np.uint8)).save('/tmp/ref_vis_mask.png')
