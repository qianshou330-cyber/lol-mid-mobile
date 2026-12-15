# aram3d v7 · Blender 4.2 headless：Wild Rift 胜利牌匾 3D 资产（金属浮雕牌匾 + 冰蓝碎晶聚拢动画 + 3D 金蓝羽翼展开）
# 运行：/home/box/apps/blender-4.2.23-linux-x64/blender -b --factory-startup --python tools/blender/victory_v7.py -- <输出.glb>
# 坐标：Blender 里在 XZ 平面建模（X 右、Z 上、-Y 朝镜头），导出 glTF 后为 X 右、Y 上、+Z 朝镜头。1 单位 = 胜利页 unit（100 px × 屏高/393）。
# 牌匾外轮廓 = src/ui/touch/victoryFx.ts PLATE（1024×512 画布、中心 (512,280)、plateW 322 → 3.22 单位 / 1024 px），保证 3D 牌匾与 2D「胜利」字严丝合缝。
# 时间轴（秒，场景 30 fps，单条动画 "Victory"）：0–0.72 碎晶从水晶处飞出、外扩、旋转聚拢拼成牌匾面；0.40–0.72 金框从右侧甩入定位；
#   0.90 交给胜利页（闪光、冰→古铜、字样由 Three.js 做）；0.90–1.62 两侧羽翼逐片展开（之后的呼吸微动由 Three.js 程序驱动）。
import bpy, bmesh, math, random, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = argv[0] if argv else '/tmp/victory_v7.glb'
FPS = 30
rng = random.Random(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
scn = bpy.context.scene
scn.render.fps = FPS; scn.frame_start = 0; scn.frame_end = int(round(1.8 * FPS))
S = 3.22 / 1024.0
def P(x, y): return (x * S, -(y - 280) * S)   # 画布坐标 → (X, Z)

# ---------------- 材质（名字是 Three.js 端替换材质的钥匙） ----------------
def mat(name, base, metal=0.0, rough=0.5, emis=None, es=0.0, alpha=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*base, 1); b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rough
    if emis: b.inputs['Emission Color'].default_value = (*emis, 1); b.inputs['Emission Strength'].default_value = es
    if alpha < 1: b.inputs['Alpha'].default_value = alpha; m.blend_method = 'BLEND'
    return m
M = {
  'Gold': mat('Gold', (1.0, 0.72, 0.32), 1.0, 0.26),
  'Bronze': mat('Bronze', (0.30, 0.19, 0.08), 1.0, 0.42),
  'Silver': mat('Silver', (0.62, 0.86, 0.88), 1.0, 0.30),
  'Ice': mat('Ice', (0.55, 0.85, 1.0), 0.0, 0.08, (0.25, 0.6, 1.0), 1.5, 0.7),
  'IceEdge': mat('IceEdge', (0.4, 0.9, 1.0), 0.0, 0.1, (0.3, 0.85, 1.0), 3.0),
  'Crack': mat('Crack', (0.6, 0.95, 1.0), 0.0, 0.1, (0.4, 0.9, 1.0), 4.0),
  'Gem': mat('Gem', (0.6, 0.9, 1.0), 0.0, 0.05, (0.3, 0.75, 1.0), 4.0),
  'FieldBack': mat('FieldBack', (0.16, 0.11, 0.05), 0.6, 0.6),
  'WingIce': mat('WingIce', (0.2, 0.65, 0.9), 0.0, 0.2, (0.1, 0.55, 1.0), 2.0, 0.5),
  'WingRim': mat('WingRim', (1.0, 0.8, 0.45), 1.0, 0.25, (0.3, 0.8, 1.0), 0.5),
}

# ---------------- 轮廓 ----------------
def bez_q(p0, p1, p2, n): return [tuple((1-t)**2*p0[i] + 2*(1-t)*t*p1[i] + t*t*p2[i] for i in range(2)) for t in [k/n for k in range(1, n+1)]]
def bez_c(p0, p1, p2, p3, n): return [tuple((1-t)**3*p0[i] + 3*(1-t)**2*t*p1[i] + 3*(1-t)*t*t*p2[i] + t**3*p3[i] for i in range(2)) for t in [k/n for k in range(1, n+1)]]
SEGS = [('L', 252, 142), ('Q', 300, 142, 322, 116), ('L', 340, 104), ('C', 374, 150, 414, 196, 408, 258), ('C', 402, 316, 382, 350, 362, 380), ('Q', 286, 360, 162, 378), ('L', 54, 400), ('L', 0, 454)]
def plate_outline():
    pts = [(0, 142)]; cur = (0, 142)
    for g in SEGS:
        if g[0] == 'L': nxt = [(g[1], g[2])] if g[1] - cur[0] < 120 else [tuple(cur[i] + (g[1+i] - cur[i]) * k / 3 for i in range(2)) for k in range(1, 4)]
        elif g[0] == 'Q': nxt = bez_q(cur, (g[1], g[2]), (g[3], g[4]), 5)
        else: nxt = bez_c(cur, (g[1], g[2]), (g[3], g[4]), (g[5], g[6]), 8)
        pts += nxt; cur = pts[-1]
    right = pts                       # 顶部中点 → 右侧 → 底部中点
    left = [(-x, y) for x, y in reversed(right[1:-1])]
    loop = right + left               # 顺时针（画布 y 向下）
    return [P(x, y) for x, y in loop]

def to_obj(name, bm, mats, parent=None, smooth=30):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); scn.collection.objects.link(ob)
    for m in mats: me.materials.append(M[m])
    if parent: ob.parent = parent
    for p in me.polygons: p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(smooth))
    return ob

def poly_face(bm, pts, y):
    vs = [bm.verts.new((x, y, z)) for x, z in pts]
    f = bm.faces.new(vs); f.normal_update()
    if f.normal.y > 0: f.normal_flip()          # 正面朝 -Y（镜头）
    return f

def extrude(bm, faces, depth):
    r = bmesh.ops.extrude_face_region(bm, geom=faces)
    vs = [e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=vs, vec=(0, depth, 0))   # 正面在 -Y，往 +Y 挤出厚度
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])

def add_bevel(ob, w, seg=3, angle=40):
    md = ob.modifiers.new('bev', 'BEVEL'); md.width = w; md.segments = seg; md.limit_method = 'ANGLE'; md.angle_limit = math.radians(angle); md.profile = 0.6; md.harden_normals = False
    bpy.context.view_layer.objects.active = ob; ob.select_set(True); bpy.ops.object.modifier_apply(modifier='bev'); ob.select_set(False)

def empty(name, loc=(0, 0, 0), parent=None):
    e = bpy.data.objects.new(name, None); e.location = loc; scn.collection.objects.link(e)
    if parent: e.parent = parent
    return e

def uv_planar(ob, x0, x1, z0, z1):
    me = ob.data; uv = me.uv_layers.new(name='UVMap')
    mw = ob.matrix_world
    for poly in me.polygons:
        for li in poly.loop_indices:
            v = mw @ me.vertices[me.loops[li].vertex_index].co
            uv.data[li].uv = ((v.x - x0) / (x1 - x0), (v.z - z0) / (z1 - z0))

OUTER = plate_outline()
xs = [p[0] for p in OUTER]; zs = [p[1] for p in OUTER]; BB = (min(xs), max(xs), min(zs), max(zs))
print('plate bbox', BB, len(OUTER))

ROOT = empty('VictoryV7')
FRAME = empty('Frame', parent=ROOT)
SHARDS = empty('Shards', parent=ROOT)

# ---------------- ① 金框（外金边 + 暗铜沟槽），倒角金属 ----------------
def ring(name, outer, inset, y, depth, mats, bev, parent):
    bm = bmesh.new(); f = poly_face(bm, outer, y)
    r = bmesh.ops.inset_individual(bm, faces=[f], thickness=inset, depth=0, use_even_offset=True)
    bmesh.ops.delete(bm, geom=[f], context='FACES')
    extrude(bm, bm.faces[:], depth)
    ob = to_obj(name, bm, mats, parent); 
    if bev: add_bevel(ob, bev, 2)
    return ob
# 平面多边形内缩（斜接限长 + 反向边塌缩，避免尖角处自交外刺）
def orient_ccw(pts):
    a = sum(pts[i][0] * pts[(i+1) % len(pts)][1] - pts[(i+1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))
    return pts if a > 0 else list(reversed(pts))
def offset(pts, d, lim=2.2):
    n = len(pts); out = []
    for i in range(n):
        p0, p1, p2 = Vector((*pts[i-1], 0)), Vector((*pts[i], 0)), Vector((*pts[(i+1) % n], 0))
        e1 = (p1 - p0).normalized(); e2 = (p2 - p1).normalized()
        n1 = Vector((-e1.y, e1.x, 0)); n2 = Vector((-e2.y, e2.x, 0))   # CCW → 左法线朝内
        m = n1 + n2
        if m.length < 1e-6: m = n1
        m.normalize(); c = max(1e-3, m.dot(n1)); L = min(lim * d, d / c)
        q = p1 + m * L; out.append([q.x, q.y])
    for _ in range(8):
        bad = False
        for i in range(n):
            j = (i + 1) % n
            oe = (pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]); ne = (out[j][0] - out[i][0], out[j][1] - out[i][1])
            if oe[0] * ne[0] + oe[1] * ne[1] < 0:
                mx, mz = (out[i][0] + out[j][0]) / 2, (out[i][1] + out[j][1]) / 2; out[i] = [mx, mz]; out[j] = [mx, mz]; bad = True
        if not bad: break
    return [tuple(p) for p in out]
OUTER = orient_ccw(OUTER)
# 金框截面（d = 从外沿往里的距离，y = 前后，负 = 朝镜头）；mat 0 金 / 1 暗铜沟槽
# R2（牵手 12-13 像素级精修）：金框更厚更立体（外圈鼓包 0.086 → 0.125 深、内唇加高），对照官方 f_7.0 / f_7.1 的粗金边
PROFILE = [(0.0, 0.03, 0), (0.0, -0.05, 0), (0.008, -0.088, 0), (0.024, -0.114, 0), (0.044, -0.125, 0), (0.064, -0.114, 0), (0.078, -0.085, 0), (0.086, -0.044, 1),
           (0.094, -0.022, 1), (0.112, -0.018, 1), (0.120, -0.048, 0), (0.128, -0.064, 0), (0.136, -0.058, 0), (0.142, -0.032, 0), (0.145, 0.03, 0)]
PW = 0.72   # R3：金框改细（官方 24_victory 纤细雕花框）
PROFILE = [(x * PW, y, m) for x, y, m in PROFILE]
def sweep(name, outline, prof, mats, parent):
    loops = [offset(outline, d) if d > 0 else outline for d, _, _ in prof]
    bm = bmesh.new(); V = [[bm.verts.new((p[0], y, p[1])) for p in loops[k]] for k, (_, y, _) in enumerate(prof)]
    n = len(outline)
    for k in range(len(prof) - 1):
        for i in range(n):
            j = (i + 1) % n
            q = [V[k][i], V[k][j], V[k+1][j], V[k+1][i]]
            try: f = bm.faces.new(q); f.material_index = prof[k][2]
            except ValueError: pass
    # 背面封口（最外与最内两圈之间）
    for i in range(n):
        j = (i + 1) % n
        try: bm.faces.new([V[-1][i], V[-1][j], V[0][j], V[0][i]])
        except ValueError: pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    return to_obj(name, bm, mats, parent, smooth=48)
frame = sweep('FrameGold', OUTER, PROFILE, ['Gold', 'Bronze'], FRAME)
FIELD = offset(OUTER, 0.142 * PW)
# 冠峰 + 两侧尖刺 + 下方银青刃片 + 底部中央 V 饰（都在框后、挤出带倒角）
def solid(name, canvas_pts, y, depth, m, bev, parent, mirror=False):
    pts = [P(-x if mirror else x, yy) for x, yy in canvas_pts]
    bm = bmesh.new(); f = poly_face(bm, pts, y); extrude(bm, [f], depth)
    ob = to_obj(name, bm, [m], parent); add_bevel(ob, bev, 3); return ob
solid('Crown', [(-150, 150), (-96, 96), (-34, 70), (0, 34), (34, 70), (96, 96), (150, 150)], 0.0, 0.08, 'Gold', 0.03, FRAME)
solid('CrownInner', [(-70, 150), (-40, 108), (0, 90), (40, 108), (70, 150)], -0.025, 0.04, 'Bronze', 0.012, FRAME)
for m, tag in ((False, 'R'), (True, 'L')):
    solid('Spike' + tag, [(156, 150), (206, 84), (236, 68), (254, 150)], 0.01, 0.07, 'Gold', 0.022, FRAME, m)
# R3：去掉底部 3 个银白大三角尖牙（官方没有），只留一个纤细的深古铜金底徽
solid('BottomV', [(-34, 398), (0, 446), (34, 398), (0, 416)], 0.0, 0.05, 'Gold', 0.012, FRAME)
# 冠峰中心发光宝石
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.075, location=(P(0, 96)[0], -0.07, P(0, 96)[1]))
gem = bpy.context.active_object; gem.name = 'Gem'; gem.scale = (0.8, 0.55, 1.25); gem.data.materials.append(M['Gem']); gem.parent = FRAME
bpy.ops.object.select_all(action='DESELECT')
# 牌匾底板（碎晶后面的深古铜面，金色定格后 Three.js 才显出来）
bm = bmesh.new(); f = poly_face(bm, FIELD, 0.03); extrude(bm, [f], 0.02); fb = to_obj('FieldBack', bm, ['FieldBack'], FRAME)
uv_planar(fb, *BB)

# ---------------- ② 冰蓝碎晶（2D Voronoi 胞 ∩ 牌匾面，逐块挤成多面体晶块） ----------------
def inside(pt, poly):
    x, z = pt; c = False; n = len(poly)
    for i in range(n):
        x1, z1 = poly[i]; x2, z2 = poly[(i + 1) % n]
        if (z1 > z) != (z2 > z) and x < (x2 - x1) * (z - z1) / (z2 - z1) + x1: c = not c
    return c
def clip(subject, a, b):   # 保留 dot(p - mid, n) <= 0 的一侧（Sutherland–Hodgman，半平面是凸的）
    mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); n = (b[0] - a[0], b[1] - a[1])
    side = lambda p: (p[0] - mid[0]) * n[0] + (p[1] - mid[1]) * n[1]
    out = []
    for i in range(len(subject)):
        p, q = subject[i], subject[(i + 1) % len(subject)]; sp, sq = side(p), side(q)
        if sp <= 0: out.append(p)
        if (sp <= 0) != (sq <= 0):
            t = sp / (sp - sq); out.append((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))
    return out
# R4（牵手 12-13「质感像网页 SVG」）：去掉 inset 统一描边；牌匾碎成 30+ 块大小悬殊的尖锐碎片（各向异性 Voronoi → 长条尖片 / 三角斜切块），
# 每块正面是偏心晶脊顶点三角化出的多个斜切棱面（大块再二次凿切），背面收缩 → 边缘削薄成斜切锐棱；硬分面法线
AX = 0.74   # x 方向压缩后做 Voronoi → 胞沿 x 拉长
seeds = []; tries = 0
while len(seeds) < 7 and tries < 20000:
    tries += 1; p = (rng.uniform(BB[0], BB[1]), rng.uniform(BB[2], BB[3]))
    if inside(p, FIELD) and all(((p[0] - s[0]) * AX)**2 + (p[1] - s[1])**2 > 0.30**2 for s in seeds): seeds.append(p)
while len(seeds) < 20 and tries < 60000:   # R5：16–22 块厚实中大主晶
    tries += 1; p = (rng.uniform(BB[0], BB[1]), rng.uniform(BB[2], BB[3]))
    if inside(p, FIELD) and all(((p[0] - s[0]) * AX)**2 + (p[1] - s[1])**2 > 0.19**2 for s in seeds): seeds.append(p)
print('seeds', len(seeds), tries, flush=True)
def area(poly): return 0.5 * sum(poly[i][0] * poly[(i+1) % len(poly)][1] - poly[(i+1) % len(poly)][0] * poly[i][1] for i in range(len(poly)))
FA = [(x * AX, z) for x, z in FIELD]; SA = [(x * AX, z) for x, z in seeds]
shards = []; SH_AREA = {}
for i, s in enumerate(SA):
    cell = FA[:]
    for j, o in enumerate(SA):
        if j != i: cell = clip(cell, s, o)
        if len(cell) < 3: break
    cell = [(x / AX, z) for x, z in cell]
    c2 = []
    for q in cell:
        if not c2 or (abs(q[0] - c2[-1][0]) + abs(q[1] - c2[-1][1])) > 1e-4: c2.append(q)
    if len(c2) > 2 and abs(c2[0][0] - c2[-1][0]) + abs(c2[0][1] - c2[-1][1]) < 1e-4: c2.pop()
    ar = abs(area(c2)) if len(c2) >= 3 else 0
    if len(c2) < 3 or ar < 0.002: continue
    cx = sum(q[0] for q in c2) / len(c2); cz = sum(q[1] for q in c2) / len(c2)
    k = 0.958   # R6：缝略拉开，配合双层缝隙辉光   # R4：碎晶之间留出细缝，缝里透出电青背光（官方的发光裂缝），不是描边几何
    loc = [((q[0] - cx) * k, (q[1] - cz) * k) for q in c2]
    bm = bmesh.new(); thick = 0.085 + rng.uniform(0, 0.04)   # R5：更厚
    f = poly_face(bm, loc, -0.035); extrude(bm, [f], thick)
    back = [fa for fa in bm.faces if fa.normal.y > 0.9]
    for fa in back:
        for vv in fa.verts: vv.co.x *= 0.80; vv.co.z *= 0.80      # 背面收缩 → 斜切锐棱、边缘削薄
    fc = [fa for fa in bm.faces if fa.normal.y < -0.9]
    CH = []
    if fc:
        # R6：正面外圈真正的 3D 45° 斜切倒角环（宽 = 深，朝镜头捕光；材质 IceEdge = 粗亮电青冰缝），不是 2D 平面描边
        ri = bmesh.ops.inset_individual(bm, faces=fc, thickness=0.03, depth=0.03, use_even_offset=True)
        CH = list(ri['faces'])
        r = bmesh.ops.poke(bm, faces=fc)
        rad = math.sqrt(ar)
        for vv in r['verts']:
            vv.co.x += rng.uniform(-0.35, 0.35) * rad; vv.co.z += rng.uniform(-0.3, 0.3) * rad   # 偏心晶脊
            vv.co.y -= rng.uniform(0.06, 0.11) * min(1.5, 0.6 + rad * 2.2)   # R5：棱面夹角更大 → 明暗分界更强
        if ar > 0.03:   # 大块二次凿切：每个三角棱面再戳一个小起伏 → 6–12+ 个不同朝向的切面
            tri = [fa for fa in r['faces']]
            r2 = bmesh.ops.poke(bm, faces=tri)
            for vv in r2['verts']: vv.co.y += rng.uniform(-0.03, 0.018)
    # R5：斜切侧壁单独材质槽 IceEdge（Three.js 里是冰晶边缘内部全反射的电青亮棱 → 拼合后立体发光裂缝网络）
    chs = set(CH)
    for fa in bm.faces:
        fa.normal_update()
        if abs(fa.normal.y) < 0.6 or fa in chs: fa.material_index = 1
    ob = to_obj('Shard_%02d' % len(shards), bm, ['Ice', 'IceEdge'], SHARDS, smooth=1)
    for pl in ob.data.polygons: pl.use_smooth = False
    ob.location = (cx, 0, cz)
    shards.append((ob, cx, cz)); SH_AREA[ob.name] = ar
bpy.context.view_layer.update()
for ob, cx, cz in shards: uv_planar(ob, *BB)
print('shards', len(shards))

# ---------------- ③ 3D 金蓝羽翼（每侧 3 层弯曲羽片：金边环 + 冰蓝发光羽面） ----------------
# R3（官方 24_victory）：羽翼不再是硬边羽片，而是一组柔滑弯曲的暗青能量羽丝（细飘带）+ 两条宽而极淡的雾化羽，
# 每条是沿中线扫出的 4 列 × 29 行网格：u = 沿长度，v = 横向 0..1（宽雾羽 v 再 +2），Three.js 端按 v 做软羽化（中心亮、两边渐隐）、按 u 做根部暗金 / 末梢渐隐
def stroke_mesh(name, th0, L, bend, curl, w, dy, haze, sg, parent, n=28):
    pts = []; x = z = 0.0; ds = L / n
    for k in range(n + 1):
        t = k / n
        ph = math.radians(th0 + bend * t + curl * max(0.0, t - 0.62) ** 2 / 0.1444)
        pts.append((x, z, ph, t)); x += math.cos(ph) * ds; z += math.sin(ph) * ds
    bm = bmesh.new(); rows = []
    for x, z, ph, t in pts:
        ww = w * math.sin(math.pi * (0.06 + 0.94 * t)) ** 0.6 * (1 - 0.45 * t) + 0.003
        nx, nz = -math.sin(ph), math.cos(ph); y = dy - 0.07 * math.sin(math.pi * t)
        rows.append([bm.verts.new((sg * (x + nx * ww * (a - 0.5)), y, z + nz * ww * (a - 0.5))) for a in (0, 1/3, 2/3, 1)])
    for k in range(n):
        for j in range(3):
            q = [rows[k][j], rows[k + 1][j], rows[k + 1][j + 1], rows[k][j + 1]]
            if sg < 0: q.reverse()
            bm.faces.new(q)
    ob = to_obj(name, bm, ['WingIce'], parent, smooth=80)
    me = ob.data; uv = me.uv_layers.new(name='UVMap')
    for poly in me.polygons:
        for lj in poly.loop_indices:
            vi = me.loops[lj].vertex_index; k, j = divmod(vi, 4)
            uv.data[lj].uv = (k / n, j / 3 + (2 if haze else 0))
    return ob
WINGS = {}
FEATHERS = []   # (obj, side, idx, final_rot, ang)
STROKES = [ # (起始朝向°, 长度, 总弯曲°, 末梢卷曲°, 宽, 深度, 雾羽)  官方羽丝：从牌匾两端先向外舒展，再向上回卷成涡卷（下方两条向下回卷）
  (34, 2.0, -10, 90, 0.38, 0.16, True), (-14, 1.4, 5, -60, 0.26, 0.16, True),
  (52, 1.75, -28, 150, 0.048, 0.10, False), (40, 2.05, -22, 140, 0.054, 0.09, False), (29, 2.25, -16, 130, 0.052, 0.08, False),
  (18, 2.15, -10, 120, 0.048, 0.07, False), (8, 1.85, -6, 105, 0.042, 0.06, False),
  (-14, 1.50, 8, -115, 0.042, 0.08, False), (-30, 1.15, 10, -105, 0.036, 0.09, False),
]
for side, sg in (('L', -1), ('R', 1)):
    W = empty('Wing' + side, loc=(sg * 1.02, 0.0, 0.04), parent=ROOT); WINGS[side] = W
    for idx, (th0, Ls, bend, curl, w, dy, haze) in enumerate(STROKES):
        ob = stroke_mesh('Feather%s_%02d' % (side, idx), th0, Ls, bend, curl, w, dy, haze, sg, W)
        ob.location = (sg * 0.02, 0, 0.02); ob.rotation_euler = (0, 0, 0)
        FEATHERS.append((ob, side, idx, ob.rotation_euler.copy(), max(th0, 10)))
print('feathers', len(FEATHERS))

# ---------------- 动画 ----------------
def key(ob, fr, loc=None, rot=None, sc=None):
    if loc is not None: ob.location = loc; ob.keyframe_insert('location', frame=fr)
    if rot is not None: ob.rotation_euler = rot; ob.keyframe_insert('rotation_euler', frame=fr)
    if sc is not None: ob.scale = sc; ob.keyframe_insert('scale', frame=fr)
F = lambda t: t * FPS
HIDE = (0.001, 0.001, 0.001)
# 碎晶：从水晶（牌匾中心下方）喷出 → 外扩、朝镜头翻滚 → 旋转聚拢拼合
order = list(range(len(shards))); rng.shuffle(order)
for rank, i in enumerate(order):
    ob, cx, cz = shards[i]
    # R2：官方大冰块从水晶及周围（牌匾下方）升起、向上 / 右上飞，边飞边转着落位；全部 0.62 s 前到位（中段不留空洞）
    t0 = 0.02 + 0.30 * ((rank * 7) % max(1, len(shards))) / max(1, len(shards) - 1) + rng.uniform(-0.02, 0.02)   # 错峰
    t2 = min(0.62, t0 + 0.34 + rng.uniform(0, 0.06)); t1 = t0 + (t2 - t0) * 0.5
    # R4：几块中大主晶从水晶坑涌起，大量中小碎片从画面较广范围（坑底 + 四周）聚拢
    # R6（官方 f_6.6）：起点分散到裂坑四周 360°（左 / 左下 / 右下 / 右上 / 正上方都有），错峰入场，远小近大
    ang = (rank / max(1, len(shards))) * 2 * math.pi + rng.uniform(-0.25, 0.25); rr = rng.uniform(1.5, 2.7)
    dep = rng.uniform(-0.25, 0.8)   # -Y = 朝镜头（近、大），+Y = 远（小）
    a = (math.cos(ang) * rr * 1.25, dep, -0.45 + math.sin(ang) * rr * 0.62)
    mid = (cx * 0.55 + 0.12 + rng.uniform(-0.15, 0.25), -rng.uniform(0.35, 0.9), cz * 0.5 - 0.28 + rng.uniform(-0.1, 0.1))
    mid = ((a[0] * 0.6 + cx * 0.4) + rng.uniform(-0.1, 0.1), a[1] * 0.5 - 0.2, (a[2] * 0.6 + cz * 0.4) + rng.uniform(0.0, 0.12))
    r0 = (rng.uniform(-3, 3), rng.uniform(-3, 3), rng.uniform(-3, 3)); r1 = tuple(v * 0.3 for v in r0)
    key(ob, 0, loc=a, rot=r0, sc=HIDE)
    key(ob, max(0, F(t0) - 1), loc=a, rot=r0, sc=HIDE)
    s0 = 0.32 + 0.4 * (0.6 - dep) / 1.3   # 远小近大（起点整体偏小，官方 f_6.6 碎晶中等偏小、疏朗）
    key(ob, F(t0), loc=a, rot=r0, sc=(s0, s0, s0))
    key(ob, F(t1), loc=mid, rot=r1, sc=(1.12, 1.12, 1.12))
    key(ob, F(t2), loc=(cx, 0, cz), rot=(0, 0, 0), sc=(1, 1, 1))
# 金框：0.40 从右侧斜着甩入，0.72 定位（轻微压过头回弹）
# R2：金框和碎晶一起合拢——0.26 s 从右下方贴着碎晶包上来（行程短、不再从画外单独甩入），0.56 压过头，0.66 定位
# R3：金框在碎晶乱飞时完全不出现；冰块合拢成形的最后阶段（0.52 s）直接在原位沿外缘铸形亮起（Three.js 端金色辉光脉冲），0.64 定型
FR0 = dict(loc=(0, 0, 0), rot=(0, 0, 0))
key(FRAME, 0, sc=HIDE, **FR0); key(FRAME, F(0.52) - 1, sc=HIDE, **FR0)
key(FRAME, F(0.52), sc=(1.035, 1.035, 1.035), **FR0)
key(FRAME, F(0.64), sc=(1, 1, 1), **FR0)
# 羽翼：0.90 交接后逐片展开（从贴着牌匾的收拢角度张开到位，缩放 0.2 → 1，尾段微回弹）
for ob, side, idx, rot, ang in FEATHERS:
    sg = -1 if side == 'L' else 1
    t0 = 0.92 + 0.035 * idx; t1 = t0 + 0.42; tm = t0 + 0.30
    fold = (0, sg * math.radians(0.6 * ang + 10), 0); over = (0, -sg * math.radians(4), 0)   # R3：羽丝几何已带朝向，静止角 = 0
    key(ob, 0, rot=fold, sc=HIDE); key(ob, F(t0) - 1, rot=fold, sc=HIDE)
    key(ob, F(t0), rot=fold, sc=(0.2, 0.2, 0.2)); key(ob, F(tm), rot=over, sc=(1.04, 1.04, 1.04)); key(ob, F(t1), rot=rot, sc=(1, 1, 1))
for ob in bpy.data.objects:
    ad = ob.animation_data
    if ad and ad.action:
        for fc in ad.action.fcurves:
            for kp in fc.keyframe_points: kp.interpolation = 'BEZIER'; kp.handle_left_type = kp.handle_right_type = 'AUTO_CLAMPED'
            fc.update()
# 隐藏关键帧用常量插值（不出现从 0 缩放「长出来」的过渡）
for ob in [s[0] for s in shards] + [f[0] for f in FEATHERS] + [FRAME]:
    for fc in ob.animation_data.action.fcurves:
        if fc.data_path == 'scale':
            for kp in fc.keyframe_points:
                if kp.co[1] < 0.01: kp.interpolation = 'CONSTANT'
scn.frame_set(0)
bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_apply=True, export_animations=True,
    export_animation_mode='SCENE', export_frame_range=True, export_frame_step=2, export_force_sampling=False, export_optimize_animation_size=True,
    export_materials='EXPORT', export_texcoords=True, export_normals=True, export_tangents=False, export_cameras=False, export_lights=False)
print('WROTE', OUT)
