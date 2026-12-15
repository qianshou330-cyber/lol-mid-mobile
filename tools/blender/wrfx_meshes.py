# gap/vfx_ingame：局内 4 类 WR 风格特效的网格（Blender 5.3 后台生成，输出 glb，不进 git）
# 用法：/home/box/tools/blender-5.3-linux-x64/blender -b -t 2 --python tools/blender/wrfx_meshes.py -- <输出目录>
# 网格只是「形状载体」，尺寸都是单位 1，实际大小 / 颜色 / 时序全部在 src/render/wrfx/timelines/*.json 里按出处给。
import bpy, bmesh, math, sys, os
out = sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else '/tmp/wrfx'
os.makedirs(out, exist_ok=True)

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def export(obj, name):
    for o in bpy.context.scene.objects: o.select_set(False)
    obj.select_set(True); bpy.context.view_layer.objects.active = obj
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, name + '.glb'), export_format='GLB', use_selection=True,
                              export_yup=True, export_normals=True, export_materials="NONE", export_apply=True)

def mesh_obj(name, bm):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); return ob

# 1) 地面环（回城法阵 / 命中冲击环共用）：环带 r 0.80–1.00，128 段；UV.u = 角度/2π（扫光、缺口用），UV.v = 径向 0 内 → 1 外
def ring(name, rin=0.80, rout=1.0, seg=128):
    reset(); bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap'); vs = []
    for i in range(seg + 1):
        a = 2 * math.pi * i / seg
        vs.append((bm.verts.new((rin * math.cos(a), rin * math.sin(a), 0)), bm.verts.new((rout * math.cos(a), rout * math.sin(a), 0)), i / seg))
    for i in range(seg):
        (a0, b0, u0), (a1, b1, u1) = vs[i], vs[i + 1]
        f = bm.faces.new((a0, b0, b1, a1))
        for l, (u, v) in zip(f.loops, ((u0, 0), (u0, 1), (u1, 1), (u1, 0))): l[uv].uv = (u, v)
    export(mesh_obj(name, bm), name)

# 2) 护盾球：UV 球 r=1，48×32，平滑法线（fresnel 边缘光用）
def sphere(name):
    reset(); bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=32, radius=1.0)
    ob = bpy.context.active_object; ob.name = name; bpy.ops.object.shade_smooth(); export(ob, name)

# 3) 塔核心晶体：竖直八棱双锥胶囊（高 1、半径 0.30），上下尖、中段直；平滑法线
def crystal(name, r=0.30, h=1.0, sides=8):
    reset(); bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap')
    rings = [(-0.5 * h, 0.0), (-0.32 * h, r), (0.32 * h, r), (0.5 * h, 0.0)]
    grid = []
    for (y, rr) in rings:
        row = []
        for i in range(sides + 1):
            a = 2 * math.pi * i / sides
            row.append((bm.verts.new((rr * math.cos(a), rr * math.sin(a), y)) if (rr > 0 or i == 0) else None, i / sides))
        if rr == 0: row = [(row[0][0], i / sides) for i in range(sides + 1)]
        grid.append(row)
    for j in range(len(grid) - 1):
        for i in range(sides):
            a, b, c, d = grid[j][i][0], grid[j][i + 1][0], grid[j + 1][i + 1][0], grid[j + 1][i][0]
            vs = []
            for v in (a, b, c, d):
                if v not in vs: vs.append(v)
            if len(vs) < 3: continue
            f = bm.faces.new(vs)
            for l in f.loops: l[uv].uv = (i / sides, (l.vert.co.z / h) + 0.5)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = mesh_obj(name, bm)
    for p in ob.data.polygons: p.use_smooth = True
    # 竖直轴：Blender Z → glTF Y
    export(ob, name)

# 4) 定向受击扇：9 根沿 +X 的细长尖刺（锥），在 ±35° 扇面内展开；UV.u 沿刺长 0→1（根部 0，尖端 1）
def hitfan(name, n=9, spread=35.0):
    reset(); bm = bmesh.new(); uv = bm.loops.layers.uv.new('UVMap')
    import random; rnd = random.Random(7)
    for k in range(n):
        ang = math.radians(-spread + 2 * spread * k / (n - 1)) + math.radians(rnd.uniform(-4, 4))
        L = 0.65 + 0.35 * rnd.random(); w = 0.05 + 0.03 * rnd.random(); el = math.radians(rnd.uniform(-12, 18))
        d = (math.cos(ang) * math.cos(el), math.sin(ang) * math.cos(el), math.sin(el))
        # 局部正交基
        up = (0, 0, 1); sx = (d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0])
        ln = math.sqrt(sum(c * c for c in sx)) or 1; sx = tuple(c / ln for c in sx)
        sy = (d[1] * sx[2] - d[2] * sx[1], d[2] * sx[0] - d[0] * sx[2], d[0] * sx[1] - d[1] * sx[0])
        base = [bm.verts.new(tuple(w * (math.cos(t) * sx[i] + math.sin(t) * sy[i]) for i in range(3))) for t in (0, 2.094, 4.189)]
        tip = bm.verts.new(tuple(L * d[i] for i in range(3)))
        for i in range(3):
            f = bm.faces.new((base[i], base[(i + 1) % 3], tip))
            for l in f.loops: l[uv].uv = ((1.0 if l.vert is tip else 0.0), (i + (0.5 if l.vert is tip else (0 if l.vert is base[i] else 1))) / 3)
    ob = mesh_obj(name, bm); export(ob, name)

ring('wr_ring'); sphere('wr_sphere'); crystal('wr_crystal'); hitfan('wr_hitfan')
print('WRFX_MESHES_OK', out, sorted(os.listdir(out)))

