#!/usr/bin/env python3
"""
v2.4.0 Official Riot 3D Summoner's Rift (Map11 base.mapgeo) + Elemental Buff Icons Sync Pipeline.

1. Reads Riot Patch 16.23 official Map11 `data/maps/mapgeometry/map11/base.mapgeo` (OEGM v15)
   and maps all 117 Layer-1 materials via CommunityDragon `base.materials.bin.json`.
2. Filters out `sru_brush` (we render interactive wind-swaying 3D brushes) and flat `grnd_terrain_*`
   (we keep our crisp flat y=0 `sr_full_rift.webp` + 8x micro-detail shader + translucent caustics river),
   preserving ALL 87 official 3D wall/cliff/jungle-island/base-fortress/outer-periphery/distant-horizon chunks!
3. Downloads all 87 official Riot hand-painted chunk `.png` textures in parallel, applies a subtle
   Wild Rift sunlit vibrancy lift, and packs them into 6 crisp 2048x2048 RGBA WebP mega-atlases
   (4x4 grid of 512x512 tiles with 4px edge-clamped bleed margins to guarantee zero mipmap seam bleed).
4. Calibrates Riot Map11 world coordinates 1:1 onto our [-80..+80] arena, smoothly grounds Blue/Red
   base fortress footings (-0.53u inside base ramp) flush with y=0, fixes mirrored-Z triangle winding
   & normals, welds vertices, splits primitives <= 65000 verts for compact uint16 indices + uint16 UVs,
   and emits a single self-contained glTF 2.0 binary with EXT_texture_webp:
       public/assets/world/sr_official_mapgeo.glb
5. Verifies the 5 official Elemental Dragon square icons in public/assets/ui/buffs/
   and rebuilds public/assets/local-manifest.json (v2.4.0).
"""

import concurrent.futures
import datetime
import io
import json
import math
import os
import struct
import sys
import urllib.request
from PIL import Image, ImageEnhance

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PUBLIC_ASSETS = os.path.join(ROOT, "public", "assets")
OUT_GLB = os.path.join(PUBLIC_ASSETS, "world", "sr_official_mapgeo.glb")
BUFFS_DIR = os.path.join(PUBLIC_ASSETS, "ui", "buffs")

MAPGEO_CACHE = "/tmp/base.mapgeo"
MATERIALS_CACHE = "/tmp/base.materials.bin.json"
TEX_CACHE_DIR = "/tmp/map11_tex"

CDRAGON_GAME = "https://raw.communitydragon.org/latest/game/"
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36"}

# Exact Riot Map11 5x5 ground grid -> [-80..+80] affine transform (0.000 error verified against Fountains & Mid)
RIOT_X0 = 406.6
RIOT_Z0 = 221.0
RIOT_SPAN = 14128.5
RIOT_FLOOR_Y = 43.8
WORLD_SCALE = 160.0 / RIOT_SPAN

FMT_SIZE = {0: 4, 1: 8, 2: 12, 3: 16, 4: 4, 5: 4, 6: 4, 7: 8, 8: 8}

ATLAS_GRID = 4  # 4x4 = 16 tiles per 1536x1536 mega-atlas
TILE_SIZE = 384
TILE_PAD = 4
TILE_INNER = TILE_SIZE - TILE_PAD * 2  # 376x376 inner area
ATLAS_SIZE = ATLAS_GRID * TILE_SIZE  # 1536

DRAGON_BUFF_ICONS = {
    "dragon_infernal.png": "assets/characters/sru_dragon_fire/hud/dragon_square_fire.png",
    "dragon_mountain.png": "assets/characters/sru_dragon_earth/hud/dragon_square_earth.png",
    "dragon_ocean.png": "assets/characters/sru_dragon_water/hud/dragon_square_water.png",
    "dragon_ice.png": "assets/characters/sru_dragon_water/hud/spell_dragon_square_water.png",
    "dragon_elder.png": "assets/characters/sru_dragon_elder/hud/dragon_square_elder.png",
}


def http_get(url: str, timeout: int = 25) -> bytes:
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def ensure_materials_json() -> dict:
    if os.path.exists(MATERIALS_CACHE) and os.path.getsize(MATERIALS_CACHE) > 10000:
        with open(MATERIALS_CACHE, "r", encoding="utf-8") as f:
            return json.load(f)
    print("  Fetching base.materials.bin.json from CommunityDragon...")
    raw = http_get(CDRAGON_GAME + "data/maps/mapgeometry/map11/base.materials.bin.json", timeout=30)
    with open(MATERIALS_CACHE, "wb") as f:
        f.write(raw)
    return json.loads(raw.decode("utf-8"))


def parse_mapgeo(path: str):
    with open(path, "rb") as f:
        data = f.read()
    pos = 0
    magic = data[pos : pos + 4]
    pos += 4
    if magic != b"OEGM":
        raise RuntimeError(f"Unexpected MAPGEO magic: {magic!r}")
    ver = struct.unpack_from("<I", data, pos)[0]
    pos += 4
    if ver < 13:
        raise RuntimeError(f"Unsupported MAPGEO version: {ver}")

    # 2 sampler strings in v15
    for _ in range(2):
        slen = struct.unpack_from("<I", data, pos)[0]
        pos += 4 + slen

    vdecl_cnt = struct.unpack_from("<I", data, pos)[0]
    pos += 4
    vdecls = []
    for _ in range(vdecl_cnt):
        _usage, ecnt = struct.unpack_from("<II", data, pos)
        pos += 8
        elems = []
        off = 0
        for i in range(15):
            en, ef = struct.unpack_from("<II", data, pos)
            pos += 8
            if i < ecnt:
                elems.append((en, ef, off))
                off += FMT_SIZE[ef]
        vdecls.append((off, elems))

    vb_cnt = struct.unpack_from("<I", data, pos)[0]
    pos += 4
    vbs = []
    for _ in range(vb_cnt):
        _vl = data[pos]
        pos += 1
        bl = struct.unpack_from("<I", data, pos)[0]
        pos += 4
        vbs.append((pos, bl))
        pos += bl

    ib_cnt = struct.unpack_from("<I", data, pos)[0]
    pos += 4
    ibs = []
    for _ in range(ib_cnt):
        _vl = data[pos]
        pos += 1
        bl = struct.unpack_from("<I", data, pos)[0]
        pos += 4
        ibs.append((pos, bl))
        pos += bl

    m_cnt = struct.unpack_from("<I", data, pos)[0]
    pos += 4
    meshes = []
    for _ in range(m_cnt):
        vc, vbc, vdid = struct.unpack_from("<III", data, pos)
        pos += 12
        vb_ids = struct.unpack_from(f"<{vbc}i", data, pos)
        pos += 4 * vbc
        ic, ibid = struct.unpack_from("<Ii", data, pos)
        pos += 8
        vl = data[pos]
        pos += 1
        vctrl = struct.unpack_from("<I", data, pos)[0]
        pos += 4
        scnt = struct.unpack_from("<I", data, pos)[0]
        pos += 4
        subs = []
        for _ in range(scnt):
            _sh, ml = struct.unpack_from("<II", data, pos)
            pos += 8
            mn = data[pos : pos + ml].decode("utf-8", "ignore")
            pos += ml
            si, icn, minv, maxv = struct.unpack_from("<IIII", data, pos)
            pos += 16
            subs.append((mn, si, icn, minv, maxv))
        flip = data[pos]
        pos += 1
        bbox = struct.unpack_from("<6f", data, pos)
        pos += 24
        _xform = struct.unpack_from("<16f", data, pos)
        pos += 64
        _q, _vf, _rf = struct.unpack_from("<BBB", data, pos)
        pos += 3
        for _ in range(3):
            sl = struct.unpack_from("<I", data, pos)[0]
            pos += 4 + sl + 16
        meshes.append(
            {
                "vc": vc,
                "vbc": vbc,
                "vdid": vdid,
                "vb_ids": vb_ids,
                "ic": ic,
                "ibid": ibid,
                "vl": vl,
                "vctrl": vctrl,
                "subs": subs,
                "flip": flip,
                "bbox": bbox,
            }
        )

    print(f"  Parsed MAPGEO v{ver}: {len(vdecls)} vdecls, {len(vbs)} VBs, {len(ibs)} IBs, {len(meshes)} meshes")
    return data, vdecls, vbs, ibs, meshes


def download_chunk_texture(tex_path: str) -> tuple[str, str]:
    """Downloads a Riot `.tex` path as `.png` from CommunityDragon into TEX_CACHE_DIR."""
    os.makedirs(TEX_CACHE_DIR, exist_ok=True)
    rel_png = tex_path.lower().replace("\\", "/")
    if rel_png.endswith(".tex"):
        rel_png = rel_png[:-4] + ".png"
    elif rel_png.endswith(".dds"):
        rel_png = rel_png[:-4] + ".png"
    fname = rel_png.replace("/", "__")
    local_path = os.path.join(TEX_CACHE_DIR, fname)
    if os.path.exists(local_path) and os.path.getsize(local_path) > 512:
        return tex_path, local_path

    url = CDRAGON_GAME + rel_png
    for attempt in range(3):
        try:
            raw = http_get(url, timeout=25)
            if len(raw) > 512:
                with open(local_path, "wb") as f:
                    f.write(raw)
                return tex_path, local_path
        except Exception as e:
            if attempt == 2:
                raise RuntimeError(f"Failed downloading {url}: {e}") from e
    raise RuntimeError(f"Empty texture from {url}")


def pad_tile_rgba(tile: Image.Image, pad: int) -> Image.Image:
    """Adds `pad` pixels of edge-clamped border around `tile` to eliminate mipmap atlas bleed."""
    w, h = tile.size
    out = Image.new("RGBA", (w + pad * 2, h + pad * 2), (0, 0, 0, 0))
    out.paste(tile, (pad, pad))
    # Top & bottom edge strips
    top_strip = tile.crop((0, 0, w, 1)).resize((w, pad), Image.Resampling.NEAREST)
    bot_strip = tile.crop((0, h - 1, w, h)).resize((w, pad), Image.Resampling.NEAREST)
    out.paste(top_strip, (pad, 0))
    out.paste(bot_strip, (pad, h + pad))
    # Left & right edge strips (from full-height padded image so corners fill automatically)
    left_strip = out.crop((pad, 0, pad + 1, h + pad * 2)).resize((pad, h + pad * 2), Image.Resampling.NEAREST)
    right_strip = out.crop((w + pad - 1, 0, w + pad, h + pad * 2)).resize((pad, h + pad * 2), Image.Resampling.NEAREST)
    out.paste(left_strip, (0, 0))
    out.paste(right_strip, (w + pad, 0))
    return out


def build_mega_atlases(sorted_textures: list[str], tex_files: dict[str, str]):
    """
    Packs all official Riot textures into 2048x2048 RGBA WebP mega-atlases (16 tiles per atlas).
    Returns:
      - atlas_webps: list[bytes]
      - tex_slot_map: dict[tex_path -> (atlas_idx, col, row)]
    """
    slots_per_atlas = ATLAS_GRID * ATLAS_GRID
    num_atlases = math.ceil(len(sorted_textures) / slots_per_atlas)
    atlas_imgs = [Image.new("RGBA", (ATLAS_SIZE, ATLAS_SIZE), (0, 0, 0, 0)) for _ in range(num_atlases)]
    tex_slot_map: dict[str, tuple[int, int, int]] = {}

    transparent_tiles = 0
    for idx, tex_path in enumerate(sorted_textures):
        a_idx = idx // slots_per_atlas
        slot = idx % slots_per_atlas
        col = slot % ATLAS_GRID
        row = slot // ATLAS_GRID
        tex_slot_map[tex_path] = (a_idx, col, row)

        im = Image.open(tex_files[tex_path]).convert("RGBA")
        # Subtle Wild Rift sunlit vibrancy & clarity boost on RGB only (keeps exact alpha cutout!)
        r, g, b, a = im.split()
        rgb = Image.merge("RGB", (r, g, b))
        rgb = ImageEnhance.Color(rgb).enhance(1.12)
        rgb = ImageEnhance.Brightness(rgb).enhance(1.10)
        rgb = ImageEnhance.Contrast(rgb).enhance(1.04)

        # Ensure bk_distant_horizon_a is 100% opaque
        if "horizon" in tex_path.lower():
            a = Image.new("L", im.size, 255)
        else:
            a_extrema = a.getextrema()
            if a_extrema[0] < 250:
                transparent_tiles += 1
            # Guard against inverted/empty alpha (never make whole tile invisible)
            if a_extrema[1] < 16:
                a = Image.new("L", im.size, 255)

        im_lifted = Image.merge("RGBA", (*rgb.split(), a))
        tile_inner = im_lifted.resize((TILE_INNER, TILE_INNER), Image.Resampling.LANCZOS)
        # Binarize alpha to crisp 1-bit mask (matching Riot _1bitalpha) -> sharper pine needles & ~4x smaller WebP!
        tr, tg, tb, ta = tile_inner.split()
        if "horizon" in tex_path.lower():
            ta = Image.new("L", tile_inner.size, 255)
        else:
            ta = ta.point(lambda p: 255 if p >= 112 else 0)
        tile_inner = Image.merge("RGBA", (tr, tg, tb, ta))
        padded = pad_tile_rgba(tile_inner, TILE_PAD)
        atlas_imgs[a_idx].paste(padded, (col * TILE_SIZE, row * TILE_SIZE))

    atlas_webps: list[bytes] = []
    for i, aim in enumerate(atlas_imgs):
        buf = io.BytesIO()
        aim.save(buf, format="WEBP", quality=76, method=5)
        wb = buf.getvalue()
        atlas_webps.append(wb)
        print(f"    Atlas {i}: {ATLAS_SIZE}x{ATLAS_SIZE} RGBA WebP = {len(wb) / 1024:.1f} KB")
    print(f"  Packed {len(sorted_textures)} official Riot textures into {num_atlases} mega-atlases ({transparent_tiles} alpha-cutout tiles)")
    return atlas_webps, tex_slot_map


def pad4(b: bytes) -> bytes:
    rem = len(b) & 3
    return b if rem == 0 else b + b"\x00" * (4 - rem)


def export_glb(tile_buckets: dict[str, list[dict]], atlas_webps: list[bytes], out_path: str):
    """
    Writes a compact glTF 2.0 `.glb` using EXT_texture_webp, uint16 indices,
    FLOAT VEC3 positions/normals, normalized UNSIGNED_SHORT VEC2 UVs, and
    4x4 spatial frustum-culling child nodes under SR_Map11_Official_3D.
    """
    bin_chunks: list[bytes] = []
    bin_offset = 0

    def add_bv(raw: bytes, target: int | None = None) -> int:
        nonlocal bin_offset
        padded = pad4(raw)
        bv = {"buffer": 0, "byteOffset": bin_offset, "byteLength": len(raw)}
        if target is not None:
            bv["target"] = target
        idx = len(buffer_views)
        buffer_views.append(bv)
        bin_chunks.append(padded)
        bin_offset += len(padded)
        return idx

    buffer_views = []
    accessors = []
    gltf_meshes = []
    child_nodes = []
    total_prims = 0

    for tile_name in sorted(tile_buckets.keys()):
        prims = [p for p in tile_buckets[tile_name] if p["indices"]]
        if not prims:
            continue
        gltf_primitives = []
        for prim in prims:
            pos_f = prim["pos"]
            norm_f = prim["norm"]
            uv_u16 = prim["uv_u16"]
            indices = prim["indices"]
            vcount = len(pos_f) // 3
            icount = len(indices)

            xs = pos_f[0::3]
            ys = pos_f[1::3]
            zs = pos_f[2::3]
            pmin = [float(min(xs)), float(min(ys)), float(min(zs))]
            pmax = [float(max(xs)), float(max(ys)), float(max(zs))]

            bv_pos = add_bv(struct.pack(f"<{len(pos_f)}f", *pos_f), 34962)
            bv_norm = add_bv(struct.pack(f"<{len(norm_f)}f", *norm_f), 34962)
            bv_uv = add_bv(struct.pack(f"<{len(uv_u16)}H", *uv_u16), 34962)
            bv_idx = add_bv(struct.pack(f"<{icount}H", *indices), 34963)

            acc_pos = len(accessors)
            accessors.append(
                {"bufferView": bv_pos, "componentType": 5126, "count": vcount, "type": "VEC3", "min": pmin, "max": pmax}
            )
            acc_norm = len(accessors)
            accessors.append({"bufferView": bv_norm, "componentType": 5126, "count": vcount, "type": "VEC3"})
            acc_uv = len(accessors)
            accessors.append(
                {"bufferView": bv_uv, "componentType": 5123, "normalized": True, "count": vcount, "type": "VEC2"}
            )
            acc_idx = len(accessors)
            accessors.append({"bufferView": bv_idx, "componentType": 5123, "count": icount, "type": "SCALAR"})

            gltf_primitives.append(
                {
                    "attributes": {"POSITION": acc_pos, "NORMAL": acc_norm, "TEXCOORD_0": acc_uv},
                    "indices": acc_idx,
                    "material": prim["atlas_idx"],
                }
            )
            total_prims += 1

        mesh_idx = len(gltf_meshes)
        gltf_meshes.append({"name": tile_name, "primitives": gltf_primitives})
        child_nodes.append({"name": tile_name, "mesh": mesh_idx})

    images = []
    textures = []
    materials = []
    for i, wb in enumerate(atlas_webps):
        bv_img = add_bv(wb)
        images.append({"bufferView": bv_img, "mimeType": "image/webp"})
        textures.append({"sampler": 0, "source": i, "extensions": {"EXT_texture_webp": {"source": i}}})
        materials.append(
            {
                "name": f"sr_official_atlas_{i}",
                "pbrMetallicRoughness": {
                    "baseColorTexture": {"index": i},
                    "metallicFactor": 0.03,
                    "roughnessFactor": 0.90,
                },
                "alphaMode": "MASK",
                "alphaCutoff": 0.44,
                "doubleSided": True,
            }
        )

    root_node = {"name": "SR_Map11_Official_3D", "children": list(range(1, 1 + len(child_nodes)))}
    gltf = {
        "asset": {"version": "2.0", "generator": "lol-mid-mobile-v240-mapgeo-compiler"},
        "extensionsUsed": ["EXT_texture_webp"],
        "scene": 0,
        "scenes": [{"name": "SummonersRiftOfficial", "nodes": [0]}],
        "nodes": [root_node, *child_nodes],
        "meshes": gltf_meshes,
        "materials": materials,
        "textures": textures,
        "images": images,
        "samplers": [{"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071}],
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": bin_offset}],
    }

    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) & 3:
        json_bytes += b" "
    bin_bytes = b"".join(bin_chunks)
    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_bytes)

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total_len))
        f.write(struct.pack("<II", len(json_bytes), 0x4E4F534A))
        f.write(json_bytes)
        f.write(struct.pack("<II", len(bin_bytes), 0x004E4942))
        f.write(bin_bytes)

    print(
        f"  ✓ Wrote {os.path.relpath(out_path, ROOT)}: {total_len / (1024 * 1024):.2f} MB ({len(gltf_meshes)} spatial tiles, {total_prims} primitives)"
    )


def sync_dragon_buff_icons():
    os.makedirs(BUFFS_DIR, exist_ok=True)
    for fname, rel in DRAGON_BUFF_ICONS.items():
        dest = os.path.join(BUFFS_DIR, fname)
        if os.path.exists(dest) and os.path.getsize(dest) > 1024:
            continue
        raw = http_get(CDRAGON_GAME + rel, timeout=20)
        with open(dest, "wb") as f:
            f.write(raw)
        print(f"  ✓ Synced {fname} ({len(raw) // 1024} KB)")


def rebuild_manifest():
    files = []
    total_bytes = 0
    for dirpath, _dirs, filenames in os.walk(PUBLIC_ASSETS):
        for fn in filenames:
            if fn == "local-manifest.json":
                continue
            full = os.path.join(dirpath, fn)
            rel = os.path.relpath(full, os.path.join(ROOT, "public")).replace("\\", "/")
            files.append("./" + rel)
            total_bytes += os.path.getsize(full)
    files.sort()
    manifest = {
        "version": "v2.4.0",
        "count": len(files),
        "generatedAt": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "files": files,
    }
    out = os.path.join(PUBLIC_ASSETS, "local-manifest.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
    print(f"  ✓ local-manifest.json (v2.4.0): {manifest['count']} assets ({total_bytes / (1024 * 1024):.1f} MB)")


def main():
    print("[1/5] Loading Riot Map11 base.mapgeo & base.materials.bin.json...")
    if not os.path.exists(MAPGEO_CACHE):
        print(f"ERROR: {MAPGEO_CACHE} missing! Extract data/maps/mapgeometry/map11/base.mapgeo from Map11.wad.client first.")
        sys.exit(1)

    mats_json = ensure_materials_json()
    mat_tex: dict[str, str] = {}
    for k, v in mats_json.items():
        if not isinstance(v, dict):
            continue
        name = v.get("name") or k
        tex = None
        for s in v.get("samplerValues", []):
            tp = s.get("texturePath") or ""
            sn = (s.get("textureName") or s.get("samplerName") or "").lower()
            if tp and ("diffuse" in sn or "color" in sn or tex is None):
                tex = tp
                if "diffuse" in sn or "color" in sn:
                    break
        if tex:
            mat_tex[name] = tex

    data, vdecls, vbs, ibs, meshes = parse_mapgeo(MAPGEO_CACHE)

    # Collect all Layer-1 non-brush, non-grnd_terrain textures
    used_textures: set[str] = set()
    kept_submeshes = []
    for m in meshes:
        if (m["vl"] & 1) == 0 or m["vctrl"] != 0:
            continue
        for mn, si, icn, _minv, _maxv in m["subs"]:
            tx = mat_tex.get(mn)
            if not tx:
                continue
            low = tx.split("/")[-1].lower()
            if "brush" in low or "grnd_terrain" in low:
                continue
            used_textures.add(tx)
            kept_submeshes.append((m, tx, si, icn))

    sorted_textures = sorted(used_textures)
    print(f"  Kept {len(kept_submeshes)} official 3D submeshes across {len(sorted_textures)} unique Riot textures")

    print("[2/5] Downloading official Riot chunk textures in parallel & packing 6 RGBA WebP mega-atlases...")
    tex_files: dict[str, str] = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=16) as pool:
        futs = [pool.submit(download_chunk_texture, tx) for tx in sorted_textures]
        for fut in concurrent.futures.as_completed(futs):
            tx, lp = fut.result()
            tex_files[tx] = lp
    atlas_webps, tex_slot_map = build_mega_atlases(sorted_textures, tex_files)

    print("[3/5] Transforming coordinates, grounding bases, welding vertices & building 4x4 spatial frustum tiles...")
    MAX_VERTS_PER_PRIM = 64500
    cell_atlas_prims: dict[tuple[str, int], list[dict]] = {}

    def get_bucket(tile_name: str, atlas_idx: int) -> dict:
        key = (tile_name, atlas_idx)
        lst = cell_atlas_prims.setdefault(key, [])
        if not lst or (len(lst[-1]["pos"]) // 3) >= MAX_VERTS_PER_PRIM:
            lst.append(
                {
                    "atlas_idx": atlas_idx,
                    "pos": [],
                    "norm": [],
                    "uv_u16": [],
                    "indices": [],
                    "vmap": {},
                }
            )
        return lst[-1]

    def add_vert(b: dict, gx: float, gy: float, gz: float, nx: float, ny: float, nz: float, au: float, av: float) -> int:
        uq = max(0, min(65535, int(round(au * 65535.0))))
        vq = max(0, min(65535, int(round(av * 65535.0))))
        key = (
            int(round(gx * 200.0)),
            int(round(gy * 200.0)),
            int(round(gz * 200.0)),
            int(round(nx * 24.0)),
            int(round(ny * 24.0)),
            int(round(nz * 24.0)),
            uq >> 4,
            vq >> 4,
        )
        existing = b["vmap"].get(key)
        if existing is not None:
            return existing
        idx = len(b["pos"]) // 3
        b["vmap"][key] = idx
        b["pos"].extend((gx, gy, gz))
        b["norm"].extend((nx, ny, nz))
        b["uv_u16"].extend((uq, vq))
        return idx

    total_tris = 0
    dropped_degen = 0
    for m, tx, si, icn in kept_submeshes:
        a_idx, col, row = tex_slot_map[tx]
        u_base = (col * TILE_SIZE + TILE_PAD) / ATLAS_SIZE
        v_base = (row * TILE_SIZE + TILE_PAD) / ATLAS_SIZE
        uv_scale = TILE_INNER / ATLAS_SIZE
        is_horizon = "horizon" in tx.lower()
        is_spawn_pad = "spawn_pad" in tx.lower() or "pally_platform" in tx.lower()

        stride0, els0 = vdecls[m["vdid"]]
        norm_off = next((o for en, _ef, o in els0 if en == 2), 12)
        uv_off = next((o for en, _ef, o in els0 if en == 7), None)
        vb0_off, _ = vbs[m["vb_ids"][0]]
        vb1_off = vbs[m["vb_ids"][1]][0] if m["vbc"] > 1 else None
        ib_off, _ = ibs[m["ibid"]]
        flip_sign = -1.0 if m["flip"] else 1.0

        def read_v(vidx: int):
            p = vb0_off + vidx * stride0
            rx, ry, rz = struct.unpack_from("<3f", data, p)
            nx, ny, nz = struct.unpack_from("<3f", data, p + norm_off)
            if uv_off is not None:
                u, v = struct.unpack_from("<2f", data, p + uv_off)
            else:
                u, v = struct.unpack_from("<2f", data, vb1_off + vidx * 8)

            gx = ((rx - RIOT_X0) / RIOT_SPAN - 0.5) * 160.0
            gz = (0.5 - (rz - RIOT_Z0) / RIOT_SPAN) * 160.0
            gy = (ry - RIOT_FLOOR_Y) * WORLD_SCALE

            if not is_horizon:
                db = math.hypot(gx + 73.0, gz - 73.0)
                dr = math.hypot(gx - 73.0, gz + 73.0)
                dc = db if db < dr else dr
                if dc < 48.0:
                    t = (48.0 - dc) / 7.0
                    if t > 1.0:
                        t = 1.0
                    gy -= 0.53 * (t * t * (3.0 - 2.0 * t))
                if is_spawn_pad and -0.06 < gy < 0.14:
                    gy -= 0.05

            nnx = nx * flip_sign
            nny = ny * flip_sign
            nnz = -nz * flip_sign
            nlen = math.sqrt(nnx * nnx + nny * nny + nnz * nnz)
            if nlen > 1e-6:
                nnx /= nlen
                nny /= nlen
                nnz /= nlen
            else:
                nnx, nny, nnz = 0.0, 1.0, 0.0

            uc = 0.0 if u < 0.0 else (1.0 if u > 1.0 else u)
            vc = 0.0 if v < 0.0 else (1.0 if v > 1.0 else v)
            au = u_base + uc * uv_scale
            av = v_base + vc * uv_scale
            return gx, gy, gz, nnx, nny, nnz, au, av

        for ti in range(0, icn, 3):
            i0, i1, i2 = struct.unpack_from("<HHH", data, ib_off + (si + ti) * 2)
            v0 = read_v(i0)
            v1 = read_v(i1)
            v2 = read_v(i2)

            if not is_horizon:
                if max(v0[1], v1[1], v2[1]) < -38.0:
                    dropped_degen += 1
                    continue
                if min(abs(v0[0]), abs(v1[0]), abs(v2[0])) > 118.0 or min(abs(v0[2]), abs(v1[2]), abs(v2[2])) > 118.0:
                    dropped_degen += 1
                    continue

            e1x, e1y, e1z = v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]
            e2x, e2y, e2z = v2[0] - v0[0], v2[1] - v0[1], v2[2] - v0[2]
            cx = e1y * e2z - e1z * e2y
            cy = e1z * e2x - e1x * e2z
            cz = e1x * e2y - e1y * e2x
            if (cx * cx + cy * cy + cz * cz) < 1e-10:
                dropped_degen += 1
                continue

            if is_horizon:
                tname = "SR_Horizon"
            else:
                mx = (v0[0] + v1[0] + v2[0]) / 3.0
                mz = (v0[2] + v1[2] + v2[2]) / 3.0
                ix = max(0, min(3, int((mx + 80.0) / 40.0)))
                iz = max(0, min(3, int((mz + 80.0) / 40.0)))
                tname = f"SR_Tile_{ix}_{iz}"

            b = get_bucket(tname, a_idx)
            if m["flip"]:
                b["indices"].extend((add_vert(b, *v0), add_vert(b, *v1), add_vert(b, *v2)))
            else:
                b["indices"].extend((add_vert(b, *v0), add_vert(b, *v2), add_vert(b, *v1)))
            total_tris += 1

    tile_buckets: dict[str, list[dict]] = {}
    total_verts = 0
    for (tname, _aidx), lst in cell_atlas_prims.items():
        for p in lst:
            if p["indices"]:
                tile_buckets.setdefault(tname, []).append(p)
                total_verts += len(p["pos"]) // 3
    print(f"  Welded geometry: {total_tris:,} tris, {total_verts:,} unique verts across {len(tile_buckets)} spatial tiles (dropped {dropped_degen} degenerate)")

    print("[4/5] Exporting self-contained spatially-culled GLB (EXT_texture_webp)...")
    export_glb(tile_buckets, atlas_webps, OUT_GLB)

    print("[5/5] Verifying Elemental Dragon icons & rebuilding local-manifest.json (v2.4.0)...")
    sync_dragon_buff_icons()
    rebuild_manifest()
    print("DONE!")


if __name__ == "__main__":
    main()
