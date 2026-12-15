"""polish：把"当公告板画会出方块"的原版贴图换成同英雄、同技能里原版本来就画在粒子上的贴图（只换贴图/尺寸/颜色，不改技能逻辑）。
对 config/spells.json 原地修改，可重复执行；新英雄由 tools/data/m4_gen_spells.py 生成后要再跑一次本脚本。
每条：英雄, 路径(点分), 新值(dict 合并), 原因。用法: python3 tools/data/vfx_polish_patch.py"""
import json, os
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..')); P = os.path.join(ROOT, 'config/spells.json')
PATCH = [
 ('Annie', 'Q.vfx.projectile', {'tex': 'annie/annie_base_fireshapes_00', 'size': 110, 'color': '#ffa050', 'intensity': 1.4}, 'annie_base_q_mis_01 是贴在模型上的满幅漩涡纹理，当粒子画是方块'),
 ('Annie', 'W.vfx.cone', {'tex': 'annie/annie_base_fireshapes_00', 'color': '#ffb070', 'intensity': 1.3}, 'annie_base_flames2 是火焰网格的条纹贴图，当粒子画是矩形'),
 ('Annie', 'R.vfx.area', {'tex': 'annie/radialring_01', 'size': 560}, 'annie_bear_summon_ring 几乎透明的细碎点，雪地上看不见'),
 ('Malphite', 'W.vfx.self', {'tex': 'malphite/malphite_base_r_hard_glow', 'size': 200, 'color': '#ffa060', 'intensity': 1.2}, 'malphite_base_w_buf_hands_glow2 是贴在手部模型上的满幅云纹，当粒子画是红白方块'),
 ('Thresh', 'R.vfx.area', {'tex': 'thresh/thresh_base_lantern_ring_01', 'size': 900, 'intensity': 1.8}, 'thresh_base_r_floor 是满幅白色遮罩（原版配合颜色查找/乘法层），地面上是白色大方块'),
 ('Malphite', 'R.vfx.trail', {'tex': 'malphite/malphite_base_r_hard_glow', 'size': 280, 'color': '#ffb070', 'intensity': 1.3}, 'malphite_base_r_cas_trail_01 是满幅烟雾块，跟随冲刺时是一块方形'),
 ('Ezreal', 'R.vfx.projectile', {'color': '#ffd27a', 'intensity': 1.3}, '光束拖尾没着色 → 雪地上纯白长条；按原版金色'),
 ('Malphite', 'R.then.vfx.area', {'tex': 'malphite/malphite_base_e_hit_groundcrack', 'size': 650, 'frames': None, 'color': '#c0aa90', 'intensity': 1.6}, 'malphite_base_r_cloudring 是落地烟环网格的贴图，当地面贴花画是一块浅黄矩形；换成原版落地裂纹贴花'),
 ('Malphite', 'E.vfx.area', {'size': 620}, '裂纹贴花 820 太大，雪地上成一大片黑斑'),
 ('Garen', 'R.vfx.hit', {'tex': 'garen/garen_base_q_land_nova', 'size': 560, 'color': '#ffe08a', 'intensity': 1.5}, 'garen_base_r_sword_plane 是落剑网格（VfxPrimitiveMesh）的贴图，当公告板画是一大块黄白楔形；换成原版同套落地新星贴图'),
 ('MasterYi', 'Q.vfx.end', {'life': 0.8, 'intensity': 1.4}, '0.4 秒在截图时刻已经淡出，看不到收招'),
 ('Katarina', 'R.vfx.burst', {'intensity': 1.8, 'life': 0.6}, '刀刃旋风太淡太短'),
 ('Amumu', 'Q.vfx.projectile', {'tex': 'amumu/amumu_base_q_wisps', 'size': 140, 'color': '#e0d090', 'intensity': 1.3}, 'amumu_bandages 是绷带模型的平铺小贴图，当弹道画是小方块'),
]
d = json.load(open(P, encoding='utf-8')); done = []
for champ, path, val, why in PATCH:
    o = d[champ]
    for k in path.split('.'): o = o[k]
    old = o.get('tex'); o.update(val); done.append(f'{champ}.{path}: {old} → {o["tex"]}（{why}）')
json.dump(d, open(P, 'w', encoding='utf-8'), indent=2, ensure_ascii=False); open(P, 'a').write('\n')
print('\n'.join(done))
