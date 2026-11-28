#!/usr/bin/env python3
"""
v1.9.3 Official Riot Dragon Pit, Blue/Red Jungle 3D Cliff Textures & 3D Gromp Cave Prop
=======================================================================================
1. Extracts strictly opaque (alpha == 255), horizontally seamless stratified cliff rock
   facades directly from Riot's official 2048px Summoner's Rift / SRX atlases:
   - public/assets/world/map/sr_cliff_dragon_pit.webp  (earth_river_dragoncamp_island_a)
   - public/assets/world/map/sr_jungle_cliff_blue.webp (earth_south_bluecamp_island_a + _chunk_jungle_west_island_b)
   - public/assets/world/map/sr_jungle_cliff_red.webp  (_chunk_jungle_south_island_b)
2. Converts Riot's official 3D Gromp cliff cave prop (.skn -> strict GLB 2.0 with 0x20 JSON padding):
   - public/assets/world/sru_gromp_prop.glb (sru_gromp_prop.skn + sru_gromp_prop_tx_cm.png)
3. Rebuilds public/assets/local-manifest.json (v1.9.3, string-array schema).
"""
import io
import json
import math
import os
import struct
import urllib.request
from datetime import datetime, timezone
from PIL import Image, ImageEnhance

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


def save_webp(rel_path: str, im: Image.Image, quality: int = 88):
    buf = io.BytesIO()
    im.save(buf, format="WEBP", quality=quality, method=5)
    save_asset(rel_path, buf.getvalue())


def largest_opaque_rect(im_rgba: Image.Image, search_box: tuple[int, int, int, int]) -> Image.Image:
    """Finds the largest strictly-opaque (alpha >= 250) rectangle inside search_box (histogram DP)."""
    sub = im_rgba.crop(search_box)
    w, h = sub.size
    alpha = sub.getchannel("A")
    px = alpha.load()
    heights = [0] * w
    best_area = 0
    best_rect = (0, 0, w, h)
    for y in range(h):
        for x in range(w):
            heights[x] = heights[x] + 1 if px[x, y] >= 250 else 0
        stack = []
        for x in range(w + 1):
            cur_h = heights[x] if x < w else 0
            start_x = x
            while stack and stack[-1][1] > cur_h:
                sx, sh = stack.pop()
                area = sh * (x - sx)
                if area > best_area:
                    best_area = area
                    best_rect = (sx, y - sh + 1, x, y + 1)
                start_x = sx
            stack.append((start_x, cur_h))
    x0, y0, x1, y1 = best_rect
    # Inset 3px to stay well clear of edge anti-aliasing
    if (x1 - x0) > 20 and (y1 - y0) > 20:
        x0 += 3; y0 += 3; x1 -= 3; y1 -= 3
    crop = sub.crop((x0, y0, x1, y1))
    assert crop.getchannel("A").getextrema()[0] >= 245, f"Non-opaque leak in {search_box}: {best_rect}"
    return crop.convert("RGB")


def make_seamless_x_strip(crop: Image.Image, out_w: int, out_h: int) -> Image.Image:
    im = crop.convert("RGB").resize((out_w, out_h), Image.LANCZOS)
    half = out_w // 2
    shifted = Image.new("RGB", (out_w, out_h))
    shifted.paste(im.crop((half, 0, out_w, out_h)), (0, 0))
    shifted.paste(im.crop((0, 0, half, out_h)), (half, 0))
    mask = Image.new("L", (out_w, out_h), 0)
    px = mask.load()
    for x in range(out_w):
        dx = abs(x - half) / half
        t = max(0.0, min(1.0, (0.94 - dx) / 0.30))
        s = int((t * t * (3.0 - 2.0 * t)) * 255)
        for y in range(out_h):
            px[x, y] = s
    return Image.composite(im, shifted, mask)


def compose_cliff_strata(strips: list[tuple[Image.Image, float]]) -> Image.Image:
    """Composes 512x512 seamless horizontal cliff strata from top mossy rim (y=0) to dark base (y=512)."""
    out_w, out_h = 512, 512
    n = len(strips)
    overlap = 26
    band_h = (out_h + overlap * (n - 1)) // n
    canvas = Image.new("RGB", (out_w, out_h))
    y_cur = 0
    for idx, (crop, bri) in enumerate(strips):
        cur_h = (out_h - y_cur) if idx == n - 1 else band_h
        s_im = make_seamless_x_strip(crop, out_w, cur_h)
        if abs(bri - 1.0) > 1e-3:
            s_im = ImageEnhance.Brightness(s_im).enhance(bri)
        if idx == 0:
            canvas.paste(s_im, (0, 0))
        else:
            prev = canvas.crop((0, y_cur, out_w, y_cur + overlap))
            curr = s_im.crop((0, 0, out_w, overlap))
            v_mask = Image.new("L", (out_w, overlap))
            vpx = v_mask.load()
            for yy in range(overlap):
                tt = yy / max(1, overlap - 1)
                val = int((tt * tt * (3.0 - 2.0 * tt)) * 255)
                for xx in range(out_w):
                    vpx[xx, yy] = val
            blended = Image.composite(curr, prev, v_mask)
            canvas.paste(blended, (0, y_cur))
            canvas.paste(s_im.crop((0, overlap, out_w, cur_h)), (0, y_cur + overlap))
        y_cur += band_h - overlap
    canvas = ImageEnhance.Contrast(canvas).enhance(1.18)
    canvas = ImageEnhance.Sharpness(canvas).enhance(1.22)
    return canvas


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
    target_height: float = 3.2,
    tex_max_size: int = 256,
    roughness: float = 0.84,
    metallic: float = 0.08,
) -> bytes:
    positions, normals, uvs, indices = parse_skn(skn_raw)
    xs = [p[0] for p in positions]
    ys = [p[1] for p in positions]
    zs = [p[2] for p in positions]
    cx, cz = (min(xs) + max(xs)) * 0.5, (min(zs) + max(zs)) * 0.5
    min_y, max_y = min(ys), max(ys)
    scale = target_height / max(1e-4, max_y - min_y)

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
    im = ImageEnhance.Brightness(im).enhance(1.35)
    tex_io = io.BytesIO()
    im.save(tex_io, format="PNG", optimize=True)
    tex_png = tex_io.getvalue()

    def pad4_bin(b: bytes) -> bytes:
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
        bin_buf.extend(pad4_bin(ch))

    gltf = {
        "asset": {"version": "2.0", "generator": "lol-mid-mobile-v193-skn2glb"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2}, "indices": 3, "material": 0}]}],
        "materials": [{
            "pbrMetallicRoughness": {
                "baseColorTexture": {"index": 0},
                "metallicFactor": metallic,
                "roughnessFactor": roughness,
            },
            "doubleSided": True,
        }],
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


def sync_official_jungle_cliffs():
    print("\n[1/3] Extracting Official Riot Dragon Pit & Blue/Red Jungle 3D Cliff Wall Textures...")
    # 1) Official Dragon Pit Cliff Strata (earth_river_dragoncamp_island_a_1bitalpha.png)
    #    Cohesive dark weathered mossy granite + carved Dragon Pit stone arches (NO garish yellow stripe!)
    dragon_atlas = Image.open(
        io.BytesIO(fetch("assets/maps/kitpieces/srx/textures/earth_river_dragoncamp_island_a_1bitalpha.png"))
    ).convert("RGBA")
    d_top_moss = largest_opaque_rect(dragon_atlas, (340, 560, 960, 820))      # Natural mossy cliff rim
    d_mid_arch = largest_opaque_rect(dragon_atlas, (210, 80, 1260, 340))      # Carved Dragon Pit slate wall
    d_mid_rock = largest_opaque_rect(dragon_atlas, (1375, 58, 1650, 330))     # Weathered grey-olive cliff stone
    d_bot_base = largest_opaque_rect(dragon_atlas, (690, 1420, 1020, 1690))   # Grounded dark basalt stone base
    dragon_cliff = compose_cliff_strata([
        (d_top_moss, 1.38),
        (d_mid_arch, 1.56),
        (d_mid_rock, 1.24),
        (d_bot_base, 1.34),
    ])
    dragon_cliff = ImageEnhance.Color(dragon_cliff).enhance(0.76)
    save_webp("world/map/sr_cliff_dragon_pit.webp", dragon_cliff, quality=88)

    # 2) Official Blue Jungle Cliff Strata (earth_south_bluecamp_island_a + _chunk_jungle_west_island_b)
    #    Pure cool slate-violet basalt cliff rock + deep forest moss crown (NO yellow torch bleed!)
    west_atlas = Image.open(
        io.BytesIO(fetch("assets/maps/kitpieces/summoners_rift/textures/_chunk_jungle_west_island_b_alpha_3dcuv_atlas_color_1bitalpha.png"))
    ).convert("RGBA")
    blue_atlas = Image.open(
        io.BytesIO(fetch("assets/maps/kitpieces/srx/textures/earth_south_bluecamp_island_a.png"))
    ).convert("RGBA")
    b_top_moss = largest_opaque_rect(west_atlas, (210, 235, 680, 385))        # Deep forest-moss cliff rim
    b_mid_rock = largest_opaque_rect(blue_atlas, (315, 160, 610, 620)).rotate(90, expand=True)  # Faceted blue-slate cliff
    b_mid_west = largest_opaque_rect(west_atlas, (250, 470, 740, 760))        # Layered western mossy basalt
    b_bot_dark = largest_opaque_rect(west_atlas, (485, 1185, 860, 1275))      # Dark cool slate foundation (no torch!)
    blue_cliff = compose_cliff_strata([
        (b_top_moss, 1.32),
        (b_mid_rock, 1.48),
        (b_mid_west, 1.46),
        (b_bot_dark, 1.36),
    ])
    blue_cliff = ImageEnhance.Color(blue_cliff).enhance(0.78)
    rc, gc, bc = blue_cliff.split()
    bc = bc.point(lambda v: min(255, int(v * 1.08)))
    blue_cliff = Image.merge("RGB", (rc, gc, bc))
    save_webp("world/map/sr_jungle_cliff_blue.webp", blue_cliff, quality=88)

    # 3) Official Red Jungle Cliff Strata (_chunk_jungle_south_island_b)
    #    Warm earthy mossy cliff granite + grounded carved stone base
    south_atlas = Image.open(
        io.BytesIO(fetch("assets/maps/kitpieces/summoners_rift/textures/_chunk_jungle_south_island_b_alpha_3dcuv_atlas_color_1bitalpha.png"))
    ).convert("RGBA")
    r_top_moss = largest_opaque_rect(south_atlas, (540, 210, 860, 610)).rotate(90, expand=True)  # Olive moss cliff rim
    r_mid_cliff = largest_opaque_rect(south_atlas, (130, 160, 400, 680)).rotate(90, expand=True) # Layered south cliff stone
    r_mid_slab = largest_opaque_rect(south_atlas, (440, 740, 635, 1080)).rotate(90, expand=True) # Deep slate-earth rock face
    r_bot_stone = largest_opaque_rect(south_atlas, (440, 1220, 820, 1315))                       # Grounded stone ledge
    red_cliff = compose_cliff_strata([
        (r_top_moss, 1.34),
        (r_mid_cliff, 1.48),
        (r_mid_slab, 1.62),
        (r_bot_stone, 1.54),
    ])
    red_cliff = ImageEnhance.Color(red_cliff).enhance(0.78)
    rc, gc, bc = red_cliff.split()
    rc = rc.point(lambda v: min(255, int(v * 1.10)))
    gc = gc.point(lambda v: min(255, int(v * 1.03)))
    red_cliff = Image.merge("RGB", (rc, gc, bc))
    save_webp("world/map/sr_jungle_cliff_red.webp", red_cliff, quality=88)


def sync_official_gromp_cave_prop():
    print("\n[2/3] Converting Riot Official 3D Gromp Jungle Cave Prop (sru_gromp_prop.glb)...")
    skn = fetch("assets/characters/sru_gromp_prop/skins/base/sru_gromp_prop.skn")
    tex = fetch("assets/characters/sru_gromp_prop/skins/base/sru_gromp_prop_tx_cm.png")
    glb = build_glb_from_skn(skn, tex, target_height=3.4, tex_max_size=256, roughness=0.86, metallic=0.06)
    save_asset("world/sru_gromp_prop.glb", glb)


def rebuild_manifest():
    print("\n[3/3] Rebuilding public/assets/local-manifest.json (v1.9.3)...")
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
        "version": "1.9.3",
        "generatedAt": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "count": len(file_list),
        "files": file_list,
    }
    out = os.path.join(PUBLIC_ASSETS, "local-manifest.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
    print(f"  ✓ local-manifest.json: {manifest['count']} self-hosted assets ({total_bytes/(1024*1024):.1f} MB)")


if __name__ == "__main__":
    sync_official_jungle_cliffs()
    sync_official_gromp_cave_prop()
    rebuild_manifest()
    print("\nALL v1.9.3 OFFICIAL 3D JUNGLE CLIFF ASSETS SYNCED!")
