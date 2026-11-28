#!/usr/bin/env python3
"""
v1.9.2 Official Riot 3D Base Gates, Tri-Planar Fortress Walls & Howling Abyss Bridge Assets
==========================================================================================
Downloads, converts, and validates verified HTTP 200 official Riot assets from CommunityDragon:
1. Summoner's Rift Official 3D Base Energy Gates (.skn -> .glb) + Official Barrier/Floor Glow VFX:
   - public/assets/world/basedoor_order.glb  (sruap_order_basedoor_rg.skn + sruap_order_basedoor.png)
   - public/assets/world/basedoor_chaos.glb  (sruap_chaos_basedoor_rg.skn + sruap_chaos_basedoor.png)
   - public/assets/vfx/map/basedoor_order_{barrier,barrier_mult,groundglow_top,groundglow_bottom,glow}.webp
   - public/assets/vfx/map/basedoor_chaos_{barrier,barrier_mult,arearing,glow}.webp
2. Summoner's Rift Official Hand-Painted Stone Fortress Wall Facades (cropped & seamlessly tiled
   directly from Riot's 2048x2048 Map11 base wall atlases for Tri-Planar slope-blended 3D walls):
   - public/assets/world/map/sr_wall_order_stone.webp (Blue Demacian mossy stone walls)
   - public/assets/world/map/sr_wall_chaos_stone.webp (Red Noxian dark slate-obsidian walls)
3. Howling Abyss (ARAM) Official 3D Bridge Chains, Chasm Supports, Carved Stone Parapets & Health Relic VFX:
   - public/assets/world/ha_chains.glb        (ha_ap_chains.skn + ha_ap_chains.png)
   - public/assets/world/ha_cutaway.glb       (ha_ap_cutaway.skn + ha_ap_cutaway.png)
   - public/assets/world/map/aram_lane_walls_stone.webp (clean masonry crop from structure_lane_walls.png)
   - public/assets/vfx/map/ha_relic_{halo,cylinder,spark}.webp (official ha_ap_healthrelic particles)
4. Rebuilds public/assets/local-manifest.json (v1.9.2).
"""
import io
import json
import math
import os
import struct
import urllib.request
from datetime import datetime, timezone
from PIL import Image, ImageEnhance, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PUBLIC_ASSETS = os.path.join(ROOT, "public", "assets")
CDRAGON = "https://raw.communitydragon.org/latest/game/"
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36"}


def fetch(rel_path: str) -> bytes:
    url = rel_path if rel_path.startswith("http") else CDRAGON + rel_path
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()


def save_asset(rel_path: str, data: bytes):
    full = os.path.join(PUBLIC_ASSETS, rel_path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    with open(full, "wb") as f:
        f.write(data)
    print(f"  ✓ {rel_path} ({len(data)/1024:.1f} KB)")


def save_webp(rel_path: str, im: Image.Image, quality: int = 88, lossless: bool = False):
    buf = io.BytesIO()
    im.save(buf, format="WEBP", quality=quality, lossless=lossless, method=5)
    save_asset(rel_path, buf.getvalue())


def parse_skn(raw: bytes):
    magic, major, minor = struct.unpack_from("<IHH", raw, 0)
    if magic != 0x00112233:
        raise ValueError(f"Bad SKN magic: {hex(magic)}")
    off = 8
    if major >= 1:
        num_submeshes = struct.unpack_from("<I", raw, off)[0]
        off += 4 + num_submeshes * 80
    if major == 4:
        off += 4
    num_idx, num_verts = struct.unpack_from("<II", raw, off)
    off += 8
    vert_size = 52
    if major == 4:
        vert_size, _vert_type = struct.unpack_from("<II", raw, off)
        off += 8 + 40
    indices = list(struct.unpack_from(f"<{num_idx}H", raw, off))
    off += num_idx * 2
    positions, normals, uvs = [], [], []
    for _ in range(num_verts):
        px, py, pz = struct.unpack_from("<3f", raw, off)
        nx, ny, nz = struct.unpack_from("<3f", raw, off + 32)
        u, v = struct.unpack_from("<2f", raw, off + 44)
        positions.append((px, py, pz))
        nlen = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
        normals.append((nx / nlen, ny / nlen, nz / nlen))
        uvs.append((u, v))
        off += vert_size
    return positions, normals, uvs, indices


def build_glb_from_skn(
    skn_raw: bytes,
    tex_raw: bytes,
    *,
    target_height: float | None = None,
    target_span_x: float | None = None,
    tex_max_size: int = 512,
    rotate_y_rad: float = 0.0,
    roughness: float = 0.72,
    metallic: float = 0.16,
    emissive_factor: list[float] | None = None,
) -> bytes:
    positions, normals, uvs, indices = parse_skn(skn_raw)
    if abs(rotate_y_rad) > 1e-6:
        cy, sy = math.cos(rotate_y_rad), math.sin(rotate_y_rad)
        positions = [(x * cy + z * sy, y, -x * sy + z * cy) for (x, y, z) in positions]
        normals = [(x * cy + z * sy, y, -x * sy + z * cy) for (x, y, z) in normals]

    xs = [p[0] for p in positions]
    ys = [p[1] for p in positions]
    zs = [p[2] for p in positions]
    cx, cz = (min(xs) + max(xs)) * 0.5, (min(zs) + max(zs)) * 0.5
    min_y, max_y = min(ys), max(ys)
    span_x = max(1e-4, max(xs) - min(xs))
    span_y = max(1e-4, max_y - min_y)

    if target_span_x is not None:
        scale = target_span_x / span_x
    elif target_height is not None:
        scale = target_height / span_y
    else:
        scale = 1.0

    norm_pos = []
    n_min = [1e9, 1e9, 1e9]
    n_max = [-1e9, -1e9, -1e9]
    for (x, y, z) in positions:
        nx, ny, nz = (x - cx) * scale, (y - min_y) * scale, (z - cz) * scale
        norm_pos.append((nx, ny, nz))
        n_min[0] = min(n_min[0], nx); n_min[1] = min(n_min[1], ny); n_min[2] = min(n_min[2], nz)
        n_max[0] = max(n_max[0], nx); n_max[1] = max(n_max[1], ny); n_max[2] = max(n_max[2], nz)

    im = Image.open(io.BytesIO(tex_raw)).convert("RGBA")
    w, hh = im.size
    if max(w, hh) > tex_max_size:
        sc = tex_max_size / max(w, hh)
        im = im.resize((max(1, round(w * sc)), max(1, round(hh * sc))), Image.LANCZOS)
    if im.getextrema()[3] == (255, 255):
        im = im.convert("RGB")
    tex_io = io.BytesIO()
    im.save(tex_io, format="PNG", optimize=True)
    tex_png = tex_io.getvalue()

    def pad4(b: bytes) -> bytes:
        rem = len(b) % 4
        return b if rem == 0 else b + b"\x00" * (4 - rem)

    pos_bytes = struct.pack(f"<{len(norm_pos)*3}f", *[c for p in norm_pos for c in p])
    norm_bytes = struct.pack(f"<{len(normals)*3}f", *[c for n in normals for c in n])
    uv_bytes = struct.pack(f"<{len(uvs)*2}f", *[c for t in uvs for c in t])
    use_u32 = len(norm_pos) > 65535
    idx_bytes = struct.pack(f"<{len(indices)}{'I' if use_u32 else 'H'}", *indices)

    chunks = [pos_bytes, norm_bytes, uv_bytes, idx_bytes, tex_png]
    offsets, lengths, bin_buf = [], [], bytearray()
    for ch in chunks:
        offsets.append(len(bin_buf))
        lengths.append(len(ch))
        bin_buf.extend(pad4(ch))

    mat_obj = {
        "pbrMetallicRoughness": {
            "baseColorTexture": {"index": 0},
            "metallicFactor": metallic,
            "roughnessFactor": roughness,
        },
        "doubleSided": True,
    }
    if emissive_factor is not None:
        mat_obj["emissiveTexture"] = {"index": 0}
        mat_obj["emissiveFactor"] = emissive_factor

    gltf = {
        "asset": {"version": "2.0", "generator": "lol-mid-mobile-v192-skn2glb"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2}, "indices": 3, "material": 0}]}],
        "materials": [mat_obj],
        "textures": [{"sampler": 0, "source": 0}],
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 10497, "wrapT": 10497}],
        "images": [{"bufferView": 4, "mimeType": "image/png"}],
        "buffers": [{"byteLength": len(bin_buf)}],
        "bufferViews": [
            {"buffer": 0, "byteOffset": offsets[0], "byteLength": lengths[0], "target": 34962},
            {"buffer": 0, "byteOffset": offsets[1], "byteLength": lengths[1], "target": 34962},
            {"buffer": 0, "byteOffset": offsets[2], "byteLength": lengths[2], "target": 34962},
            {"buffer": 0, "byteOffset": offsets[3], "byteLength": lengths[3], "target": 34963},
            {"buffer": 0, "byteOffset": offsets[4], "byteLength": lengths[4]},
        ],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": len(norm_pos), "type": "VEC3", "min": n_min, "max": n_max},
            {"bufferView": 1, "componentType": 5126, "count": len(normals), "type": "VEC3"},
            {"bufferView": 2, "componentType": 5126, "count": len(uvs), "type": "VEC2"},
            {"bufferView": 3, "componentType": 5125 if use_u32 else 5123, "count": len(indices), "type": "SCALAR"},
        ],
    }
    json_raw = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    pad_len = (4 - (len(json_raw) % 4)) % 4
    json_bytes = json_raw + (b" " * pad_len)
    assert len(json_bytes) % 4 == 0 and b"\x00" not in json_bytes
    json.loads(json_bytes.decode("utf-8"))
    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_buf)
    header = struct.pack("<3I", 0x46546C67, 2, total_len)
    c0 = struct.pack("<2I", len(json_bytes), 0x4E4F534A) + json_bytes
    c1 = struct.pack("<2I", len(bin_buf), 0x004E4942) + bytes(bin_buf)
    print(f"    -> normalized bbox X=[{n_min[0]:.2f},{n_max[0]:.2f}] Y=[{n_min[1]:.2f},{n_max[1]:.2f}] Z=[{n_min[2]:.2f},{n_max[2]:.2f}]")
    return header + c0 + c1


def make_seamless_x_strip(crop: Image.Image, out_w: int, out_h: int) -> Image.Image:
    """Makes a horizontal stone course seamlessly tileable along X via 22% feather overlap."""
    im = crop.convert("RGB").resize((out_w, out_h), Image.LANCZOS)
    half = out_w // 2
    shifted = Image.new("RGB", (out_w, out_h))
    shifted.paste(im.crop((half, 0, out_w, out_h)), (0, 0))
    shifted.paste(im.crop((0, 0, half, out_h)), (half, 0))
    mask = Image.new("L", (out_w, out_h), 0)
    px = mask.load()
    for x in range(out_w):
        dx = abs(x - half) / half
        t = max(0.0, min(1.0, (0.95 - dx) / 0.30))
        s = int((t * t * (3.0 - 2.0 * t)) * 255)
        for y in range(out_h):
            px[x, y] = s
    return Image.composite(im, shifted, mask)


def compose_stratified_wall(atlas_bytes: bytes, courses: list[tuple[int, int, int, int, int, float]]) -> Image.Image:
    """
    Composes a 512x512 horizontally-seamless official Riot stone fortress wall from top coping (y=0)
    down to grounded stone foundation (y=512), with soft vertical mortar feathering between courses.
    Each tuple: (x0, y0, x1, y1, rotate_deg, brightness_scale).
    """
    atlas = Image.open(io.BytesIO(atlas_bytes)).convert("RGBA")
    w, h = atlas.size
    out_w, out_h = 512, 512
    n = len(courses)
    overlap = 20
    band_h = (out_h + overlap * (n - 1)) // n
    canvas = Image.new("RGB", (out_w, out_h))

    y_cur = 0
    for idx, (x0, y0, x1, y1, rot_deg, bri) in enumerate(courses):
        box = (int(x0 * w / 2048), int(y0 * h / 2048), int(x1 * w / 2048), int(y1 * h / 2048))
        crop = atlas.crop(box)
        if rot_deg:
            crop = crop.rotate(rot_deg, expand=True)
        # Trim 6px inset if edge touched alpha
        if crop.getextrema()[3][0] < 245:
            cw, ch = crop.size
            crop = crop.crop((6, 6, max(12, cw - 6), max(12, ch - 6)))
        cur_h = (out_h - y_cur) if idx == n - 1 else band_h
        strip = make_seamless_x_strip(crop, out_w, cur_h)
        if abs(bri - 1.0) > 1e-3:
            strip = ImageEnhance.Brightness(strip).enhance(bri)
        if idx == 0:
            canvas.paste(strip, (0, 0))
        else:
            # Soft feather over the overlap band so stone courses join smoothly like mortar
            m = Image.new("L", (out_w, cur_h), 255)
            mpx = m.load()
            for y in range(min(overlap, cur_h)):
                t = y / max(1, overlap)
                v = int((t * t * (3.0 - 2.0 * t)) * 255)
                for x in range(out_w):
                    mpx[x, y] = v
            canvas.paste(strip, (0, y_cur), m)
        y_cur += band_h - overlap

    canvas = ImageEnhance.Contrast(canvas).enhance(1.12)
    canvas = ImageEnhance.Sharpness(canvas).enhance(1.15)
    return canvas


def sync_basedoor_models_and_vfx():
    print("\n[1/4] Syncing Riot Official 3D Base Energy Gates (Order Blue & Chaos Red)...")
    order_skn = fetch("assets/shared/particles/sruap_order_basedoor_rg.skn")
    order_tex = fetch("assets/shared/particles/sruap_order_basedoor.png")
    # Rotate +90deg around Y so original Z-span [-151.6..151.1] maps cleanly onto local X [-2.95..+2.95]!
    order_glb = build_glb_from_skn(
        order_skn,
        order_tex,
        target_span_x=6.8,
        tex_max_size=512,
        rotate_y_rad=math.pi * 0.5,
        roughness=0.58,
        metallic=0.22,
        emissive_factor=[0.22, 0.34, 0.44],
    )
    save_asset("world/basedoor_order.glb", order_glb)

    chaos_skn = fetch("assets/maps/particles/default/sruap_chaos_basedoor_rg.skn")
    chaos_tex = fetch("assets/maps/particles/default/sruap_chaos_basedoor.png")
    chaos_glb = build_glb_from_skn(
        chaos_skn,
        chaos_tex,
        target_span_x=6.8,
        tex_max_size=512,
        rotate_y_rad=math.pi * 0.5,
        roughness=0.56,
        metallic=0.26,
        emissive_factor=[0.42, 0.16, 0.12],
    )
    save_asset("world/basedoor_chaos.glb", chaos_glb)

    vfx_map = {
        "vfx/map/basedoor_order_barrier.webp": "assets/shared/particles/sru_order_basedoor_barrier.png",
        "vfx/map/basedoor_order_barrier_mult.webp": "assets/shared/particles/sru_order_basedoor_barrier_mult.png",
        "vfx/map/basedoor_order_groundglow_top.webp": "assets/shared/particles/sru_order_basedoor_groundglow_top.png",
        "vfx/map/basedoor_order_groundglow_bottom.webp": "assets/shared/particles/sru_order_basedoor_groundglow_bottom.png",
        "vfx/map/basedoor_order_glow.webp": "assets/shared/particles/sru_order_basedoor_glow.png",
        "vfx/map/basedoor_chaos_barrier.webp": "assets/shared/particles/sru_chaos_basedoor_barrier.png",
        "vfx/map/basedoor_chaos_barrier_mult.webp": "assets/shared/particles/sru_chaos_basedoor_barrier_mult.png",
        "vfx/map/basedoor_chaos_arearing.webp": "assets/maps/particles/default/sru_chaos_basedoor_arearing.png",
        "vfx/map/basedoor_chaos_glow.webp": "assets/maps/particles/default/sru_chaos_basedoor_glow.png",
    }
    for dst, src in vfx_map.items():
        im = Image.open(io.BytesIO(fetch(src))).convert("RGBA")
        save_webp(dst, im, quality=90)


def sync_official_fortress_wall_facades():
    print("\n[2/4] Extracting Official Riot Stone Fortress Wall Facades (Blue Order & Red Chaos)...")
    # Strictly opaque interior stone masonry slabs from Riot's 2048x2048 Blue Base wall atlas
    # Ordered naturally from sunlit mossy coping top -> carved Demacian ashlar -> grounded foundation base!
    south_atlas = fetch("assets/maps/kitpieces/summoners_rift/textures/_chunk_base_south_walls_b_alpha_3dcuv_atlas_color_1bitalpha.png")
    order_stone = compose_stratified_wall(
        south_atlas,
        [
            (776, 1004, 872, 1340, 90, 1.32),   # Top mossy parapet coping
            (584, 1012, 700, 1338, 90, 1.15),   # Upper sunlit carved Demacian stone
            (584, 1012, 700, 1338, 270, 1.04),  # Mid weathered ashlar masonry (varied orientation)
            (1122, 232, 1224, 610, 90, 1.18),   # Lower dark blue-slate fortress base
        ],
    )
    r_ch, g_ch, b_ch = order_stone.split()
    b_ch = b_ch.point(lambda v: min(255, int(v * 1.07)))
    order_stone = Image.merge("RGB", (r_ch, g_ch, b_ch))
    save_webp("world/map/sr_wall_order_stone.webp", order_stone, quality=88)

    # Strictly opaque interior stone masonry slabs from Riot's 2048x2048 Red Base wall atlas
    north_atlas = fetch("assets/maps/kitpieces/summoners_rift/textures/_chunk_base_north_walls_b_alpha_3dcuv_atlas_color_1bitalpha.png")
    chaos_stone = compose_stratified_wall(
        north_atlas,
        [
            (618, 1036, 984, 1140, 0, 1.16),    # Top cracked Noxian coping blocks
            (784, 316, 878, 736, 90, 1.02),     # Upper carved grey-ochre masonry
            (618, 1036, 984, 1140, 180, 0.96),  # Mid dark cut-stone courses
            (708, 868, 1096, 964, 0, 1.24),     # Lower iron-slate Noxian fortress base
        ],
    )
    r_ch, g_ch, b_ch = chaos_stone.split()
    r_ch = r_ch.point(lambda v: min(255, int(v * 1.10)))
    g_ch = g_ch.point(lambda v: int(v * 0.96))
    b_ch = b_ch.point(lambda v: int(v * 0.94))
    chaos_stone = Image.merge("RGB", (r_ch, g_ch, b_ch))
    save_webp("world/map/sr_wall_chaos_stone.webp", chaos_stone, quality=88)


def sync_howling_abyss_official_walls_chains_relic():
    print("\n[3/4] Syncing Official Riot Howling Abyss 3D Chains, Cutaway Cliffs, Stone Bridge Walls & Health Relic VFX...")
    chains_skn = fetch("assets/characters/ha_ap_chains/skins/base/ha_ap_chains.skn")
    chains_tex = fetch("assets/characters/ha_ap_chains/skins/base/ha_ap_chains.png")
    # Original ha_ap_chains spans ~1592 along X -> normalize length along local Z (rotate 90deg Y) to span 22u along bridge!
    chains_glb = build_glb_from_skn(
        chains_skn,
        chains_tex,
        target_span_x=22.0,
        tex_max_size=256,
        rotate_y_rad=0.0,
        roughness=0.52,
        metallic=0.62,
    )
    save_asset("world/ha_chains.glb", chains_glb)

    cutaway_skn = fetch("assets/characters/ha_ap_cutaway/skins/base/ha_ap_cutaway.skn")
    cutaway_tex = fetch("assets/characters/ha_ap_cutaway/skins/base/ha_ap_cutaway.png")
    cutaway_glb = build_glb_from_skn(
        cutaway_skn,
        cutaway_tex,
        target_span_x=9.5,
        tex_max_size=256,
        rotate_y_rad=0.0,
        roughness=0.84,
        metallic=0.1,
    )
    save_asset("world/ha_cutaway.glb", cutaway_glb)

    # Clean horizontal seamless crop of Riot's structure_lane_walls.png (y=170..704: carved timber coping + Freljord stone bricks + base trim!)
    ha_wall_raw = fetch("assets/maps/kitpieces/howling_abyss/textures/structure_lane_walls.png")
    ha_im = Image.open(io.BytesIO(ha_wall_raw)).convert("RGB")
    hw, hh = ha_im.size
    clean_wall = ha_im.crop((0, int(hh * 0.166), hw, int(hh * 0.688))).resize((1024, 512), Image.LANCZOS)
    clean_wall = ImageEnhance.Contrast(clean_wall).enhance(1.08)
    save_webp("world/map/aram_lane_walls_stone.webp", clean_wall, quality=88)

    # Official Howling Abyss stone pier / pillar trim crop from structure_lane_walls2.png
    ha_wall2_raw = fetch("assets/maps/kitpieces/howling_abyss/textures/structure_lane_walls2.png")
    ha2_im = Image.open(io.BytesIO(ha_wall2_raw)).convert("RGB")
    w2, h2 = ha2_im.size
    # Clean carved vertical Freljord pillar + gold collar band at right side of structure_lane_walls2.png
    pillar_crop = ha2_im.crop((int(w2 * 0.845), int(h2 * 0.38), int(w2 * 0.995), int(h2 * 0.99))).resize((256, 512), Image.LANCZOS)
    save_webp("world/map/aram_pillar_stone.webp", pillar_crop, quality=88)

    # Official Howling Abyss Health Relic VFX particles (replacing BoxGeometry green cross!)
    relic_vfx = {
        "vfx/map/ha_relic_halo.webp": "assets/characters/ha_ap_healthrelic/skins/base/particles/ha_ap_healthrelic_base_halo_1.png",
        "vfx/map/ha_relic_cylinder.webp": "assets/characters/ha_ap_healthrelic/skins/base/particles/ha_ap_healthrelic_base_ha_health_pickup_cylinder.png",
        "vfx/map/ha_relic_spark.webp": "assets/characters/ha_ap_healthrelic/skins/base/particles/ha_ap_healthrelic_base_shrine_spark.png",
    }
    for dst, src in relic_vfx.items():
        im = Image.open(io.BytesIO(fetch(src))).convert("RGBA")
        save_webp(dst, im, quality=92)


def rebuild_manifest():
    print("\n[4/4] Rebuilding public/assets/local-manifest.json (v1.9.2)...")
    file_list = []
    total_bytes = 0
    for root_dir, _, filenames in os.walk(PUBLIC_ASSETS):
        for fn in filenames:
            if fn == "local-manifest.json":
                continue
            full = os.path.join(root_dir, fn)
            rel = "./assets/" + os.path.relpath(full, PUBLIC_ASSETS).replace(os.sep, "/")
            file_list.append(rel)
            total_bytes += os.path.getsize(full)
    file_list.sort()
    manifest = {
        "version": "1.9.2",
        "generatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "count": len(file_list),
        "files": file_list,
    }
    out = os.path.join(PUBLIC_ASSETS, "local-manifest.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"  ✓ local-manifest.json: {manifest['count']} self-hosted assets ({total_bytes/(1024*1024):.1f} MB)")


def main():
    sync_basedoor_models_and_vfx()
    sync_official_fortress_wall_facades()
    sync_howling_abyss_official_walls_chains_relic()
    rebuild_manifest()
    print("\nALL v1.9.2 OFFICIAL WALLS, BASEDOORS & HOWLING ABYSS ASSETS SYNCED!")


if __name__ == "__main__":
    main()
