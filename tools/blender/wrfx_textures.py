# gap/vfx_ingame 第二轮：贴图 + 碎片网格（Blender 5.3 后台，Cycles CPU，-t 2）
# 用法：blender -b -t 2 --python tools/blender/wrfx_textures.py -- <输出目录>
# 产物（不进 git，放 assets_riot/public/riot/wrfx/）：
#   wr_recall_runes.png  回城法阵符文层（外双环 + 24 个折线符文 + 内六芒星 + 内环刻度），白色 + 透明
#   wr_recall_ground.png 回城地面纹理（径向衰减的裂纹 / 石纹光，白色 + 透明）
#   wr_shield_swirl.png  护盾柔和漩涡纹（扭曲波纹 × 噪声，横向平铺）
#   wr_shard.glb         塔核爆炸碎片（不规则晶体碎块，单位尺寸 1）
import bpy, bmesh, math, sys, os, random
out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/tmp/wrfx'
os.makedirs(out, exist_ok=True)

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 16; sc.cycles.use_denoising = False
    sc.render.film_transparent = True; sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.color_mode = 'RGBA'
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
    sc.render.resolution_x = sc.render.resolution_y = 512; sc.render.resolution_percentage = 100
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); cam.data.type = 'ORTHO'; cam.data.ortho_scale = 2.0
    cam.location = (0, 0, 5); sc.collection.objects.link(cam); sc.camera = cam
    return sc

def emis_mat(name, strength=1.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
    o = nt.nodes.new('ShaderNodeOutputMaterial'); e = nt.nodes.new('ShaderNodeEmission'); e.inputs['Strength'].default_value = strength
    nt.links.new(e.outputs[0], o.inputs[0]); return m

def link(bm, name, mat):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob); me.materials.append(mat); return ob

def seg(bm, a, b, w):
    dx, dy = b[0] - a[0], b[1] - a[1]; l = math.hypot(dx, dy) or 1; nx, ny = -dy / l * w / 2, dx / l * w / 2
    vs = [bm.verts.new((a[0] + nx, a[1] + ny, 0)), bm.verts.new((b[0] + nx, b[1] + ny, 0)), bm.verts.new((b[0] - nx, b[1] - ny, 0)), bm.verts.new((a[0] - nx, a[1] - ny, 0))]
    bm.faces.new(vs)

def annulus(bm, r0, r1, n=192):
    for i in range(n):
        a0, a1 = 2 * math.pi * i / n, 2 * math.pi * (i + 1) / n
        bm.faces.new([bm.verts.new((r0 * math.cos(a0), r0 * math.sin(a0), 0)), bm.verts.new((r1 * math.cos(a0), r1 * math.sin(a0), 0)),
                      bm.verts.new((r1 * math.cos(a1), r1 * math.sin(a1), 0)), bm.verts.new((r0 * math.cos(a1), r0 * math.sin(a1), 0))])

def render(name):
    bpy.context.scene.render.filepath = os.path.join(out, name); bpy.ops.render.render(write_still=True)

# ---------- 1) 符文层 ----------
reset(); rnd = random.Random(11); bm = bmesh.new()
annulus(bm, 0.955, 0.975); annulus(bm, 0.80, 0.81); annulus(bm, 0.56, 0.57)
N = 24
for k in range(N):  # 符文：在 0.83–0.93 的环带内，每个由 2–4 段折线组成（局部坐标 u 切向、v 径向）
    a = 2 * math.pi * (k + 0.5) / N; cu, su = math.cos(a), math.sin(a)
    P = lambda u, v: ((0.88 + v) * cu - u * su, (0.88 + v) * su + u * cu)
    pts = [(-0.03, -0.045), (0.03, -0.045), (0.03, 0.045), (-0.03, 0.045), (0, -0.045), (0, 0.045), (-0.03, 0), (0.03, 0)]
    for _ in range(rnd.randint(2, 4)):
        i, j = rnd.sample(range(len(pts)), 2); seg(bm, P(*pts[i]), P(*pts[j]), 0.011)
for k in range(48):  # 内环刻度
    a = 2 * math.pi * k / 48; L = 0.05 if k % 4 == 0 else 0.025
    seg(bm, (0.79 * math.cos(a), 0.79 * math.sin(a)), ((0.79 - L) * math.cos(a), (0.79 - L) * math.sin(a)), 0.008)
for t in (0, 1):  # 六芒星
    v = [(0.55 * math.cos(math.pi / 2 + t * math.pi / 3 + 2 * math.pi * i / 3), 0.55 * math.sin(math.pi / 2 + t * math.pi / 3 + 2 * math.pi * i / 3)) for i in range(3)]
    for i in range(3): seg(bm, v[i], v[(i + 1) % 3], 0.012)
annulus(bm, 0.18, 0.195)
link(bm, 'runes', emis_mat('w', 1.0)); render('wr_recall_runes.png')

# ---------- 2) 地面纹理：Voronoi 裂纹 × 径向衰减，写进透明度 ----------
reset(); bpy.ops.mesh.primitive_plane_add(size=2.0); pl = bpy.context.active_object
m = bpy.data.materials.new('g'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
o = nt.nodes.new('ShaderNodeOutputMaterial'); mix = nt.nodes.new('ShaderNodeMixShader'); tr = nt.nodes.new('ShaderNodeBsdfTransparent'); em = nt.nodes.new('ShaderNodeEmission')
tc = nt.nodes.new('ShaderNodeTexCoord'); vor = nt.nodes.new('ShaderNodeTexVoronoi'); vor.feature = 'DISTANCE_TO_EDGE'; vor.inputs['Scale'].default_value = 7.0
cr = nt.nodes.new('ShaderNodeValToRGB'); cr.color_ramp.elements[0].position = 0.0; cr.color_ramp.elements[0].color = (1, 1, 1, 1); cr.color_ramp.elements[1].position = 0.06; cr.color_ramp.elements[1].color = (0.25, 0.25, 0.25, 1)
grad = nt.nodes.new('ShaderNodeTexGradient'); grad.gradient_type = 'SPHERICAL'
mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Location'].default_value = (0, 0, 0)
noi = nt.nodes.new('ShaderNodeTexNoise'); noi.inputs['Scale'].default_value = 4.0
mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; mul2 = nt.nodes.new('ShaderNodeMath'); mul2.operation = 'MULTIPLY'
nt.links.new(tc.outputs['Object'], vor.inputs['Vector']); nt.links.new(vor.outputs['Distance'], cr.inputs[0])
nt.links.new(tc.outputs['Object'], grad.inputs['Vector'])
nt.links.new(cr.outputs[0], mul.inputs[0]); nt.links.new(grad.outputs['Fac'], mul.inputs[1])
nt.links.new(tc.outputs['Object'], noi.inputs['Vector']); nt.links.new(mul.outputs[0], mul2.inputs[0]); nt.links.new(noi.outputs['Fac'], mul2.inputs[1])
nt.links.new(mul2.outputs[0], mix.inputs[0]); nt.links.new(tr.outputs[0], mix.inputs[1]); nt.links.new(em.outputs[0], mix.inputs[2]); nt.links.new(mix.outputs[0], o.inputs[0])
pl.data.materials.append(m); render('wr_recall_ground.png')

# ---------- 3) 护盾漩涡：Wave（扭曲大）× Noise，灰度写进透明度 ----------
reset(); bpy.ops.mesh.primitive_plane_add(size=2.0); pl = bpy.context.active_object
m = bpy.data.materials.new('s'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
o = nt.nodes.new('ShaderNodeOutputMaterial'); mix = nt.nodes.new('ShaderNodeMixShader'); tr = nt.nodes.new('ShaderNodeBsdfTransparent'); em = nt.nodes.new('ShaderNodeEmission')
tc = nt.nodes.new('ShaderNodeTexCoord'); wv = nt.nodes.new('ShaderNodeTexWave'); wv.wave_type = 'BANDS'; wv.bands_direction = 'DIAGONAL'
wv.inputs['Scale'].default_value = 1.3; wv.inputs['Distortion'].default_value = 5.0  # 第三轮：扭曲 9→5、条带更宽，纹理不再「硬」; wv.inputs['Detail'].default_value = 3.0; wv.inputs['Detail Scale'].default_value = 1.2
noi = nt.nodes.new('ShaderNodeTexNoise'); noi.inputs['Scale'].default_value = 3.0
cr = nt.nodes.new('ShaderNodeValToRGB'); cr.color_ramp.elements[0].position = 0.08; cr.color_ramp.elements[0].color = (0, 0, 0, 1); cr.color_ramp.elements[1].position = 1.0; cr.color_ramp.elements[1].color = (1, 1, 1, 1)  # 第三轮：渐变 0.35~0.9 → 0.08~1.0，边缘柔化
mul = nt.nodes.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'
nt.links.new(tc.outputs['Object'], wv.inputs['Vector']); nt.links.new(tc.outputs['Object'], noi.inputs['Vector'])
nt.links.new(wv.outputs['Fac'], cr.inputs[0]); nt.links.new(cr.outputs[0], mul.inputs[0]); nt.links.new(noi.outputs['Fac'], mul.inputs[1])
nt.links.new(mul.outputs[0], mix.inputs[0]); nt.links.new(tr.outputs[0], mix.inputs[1]); nt.links.new(em.outputs[0], mix.inputs[2]); nt.links.new(mix.outputs[0], o.inputs[0])
pl.data.materials.append(m); render('wr_shield_swirl.png')

# ---------- 4) 碎片网格：细长不规则晶体碎片（第三轮：由「抖动二十面体」改成双锥碎片，避免远看成实心方块）----------
reset(); bm = bmesh.new(); r2 = random.Random(5)
ring = [bm.verts.new((0.20 * math.cos(a) + r2.uniform(-0.04, 0.04), 0.09 * math.sin(a) + r2.uniform(-0.03, 0.03), r2.uniform(-0.12, 0.12))) for a in (0.2, 1.7, 3.3, 4.6)]
top = bm.verts.new((0.03, 0.0, 0.62)); bot = bm.verts.new((-0.02, 0.0, -0.38))
for k in range(4):
    a, b = ring[k], ring[(k + 1) % 4]; bm.faces.new((a, b, top)); bm.faces.new((b, a, bot))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
uvl = bm.loops.layers.uv.new('UVMap')
for f in bm.faces:
    for l in f.loops: l[uvl].uv = (0.5 + l.vert.co.x * 1.2, 0.5 + l.vert.co.z * 0.8)
me = bpy.data.meshes.new('wr_shard'); bm.to_mesh(me); bm.free(); ob = bpy.data.objects.new('wr_shard', me); bpy.context.scene.collection.objects.link(ob)
for o2 in bpy.context.scene.objects: o2.select_set(False)
ob.select_set(True); bpy.context.view_layer.objects.active = ob
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'wr_shard.glb'), export_format='GLB', use_selection=True, export_yup=True, export_normals=True, export_materials='NONE', export_apply=True)
print('WRFX_TEX_OK', sorted(os.listdir(out)))
