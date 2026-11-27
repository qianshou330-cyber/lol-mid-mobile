#!/usr/bin/env python3
"""
Fetch & optimize all remaining Riot official assets from CommunityDragon (Phase A + B + C):
  - Phase A: Official Victory/Defeat crests, SR/HA Loading Screen wallpapers, 7 StatMod icons,
    Blue/Red/Baron/Dragon circular buff & announcement icons, Minimap Blue/Red/Infernal/Dead icons,
    Shop HUD icon, Stun icon.
  - Phase B: Official Lobby Blue Essence, Settings/Close/Back, Mastery 7, Party Banners,
    Summoner Profile Icon, Champion Frame, Official Riot Cursors (32x32), Official Role/Draft BGM.
  - Phase C: Official Riot 3D .skn + diffuse .png -> compact glTF 2.0 .glb models:
    Blue & Red Fountain Shopkeepers, River Honeyfruit Plant, Gromp, Murkwolf, Razorbeak, Krug!
  - Rebuilds public/assets/local-manifest.json with the exact 'assets/' prefix.
"""
import io
import json
import math
import os
import shutil
import struct
import subprocess
import urllib.request
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "public", "assets"))
BASE = "https://raw.communitydragon.org/latest/"
HEADERS = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64)"}


def fetch(rel_url: str) -> bytes:
    url = rel_url if rel_url.startswith("http") else BASE + rel_url
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=25) as r:
        return r.read()


def save_bytes(rel_path: str, data: bytes) -> str:
    dst = os.path.join(ROOT, rel_path)
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    with open(dst, "wb") as f:
        f.write(data)
    print(f"  [SAVED] {rel_path:42s} {len(data)/1024:7.1f} KB")
    return dst


def save_image(rel_path: str, raw: bytes, max_size=None, exact_size=None, fmt="PNG", quality=84, crop_box=None):
    img = Image.open(io.BytesIO(raw))
    if crop_box is not None:
        img = img.crop(crop_box)
    if fmt.upper() in ("JPEG", "JPG"):
        img = img.convert("RGB")
    elif img.mode not in ("RGB", "RGBA"):
        img = img.convert("RGBA")
    if exact_size is not None:
        img = img.resize(exact_size, Image.LANCZOS)
    elif max_size is not None:
        w, h = img.size
        if max(w, h) > max_size:
            sc = max_size / max(w, h)
            img = img.resize((max(1, round(w * sc)), max(1, round(h * sc))), Image.LANCZOS)
    out = io.BytesIO()
    if fmt.upper() == "WEBP":
        img.save(out, format="WEBP", quality=quality, method=5)
    elif fmt.upper() in ("JPEG", "JPG"):
        img.save(out, format="JPEG", quality=quality, optimize=True)
    else:
        img.save(out, format="PNG", optimize=True)
    save_bytes(rel_path, out.getvalue())
    return img.size


def parse_skn(raw: bytes):
    """Parse Riot binary .skn (v1..v4) into positions, normals, uvs, indices."""
    magic, major, minor = struct.unpack_from("<IHH", raw, 0)
    if magic != 0x00112233:
        raise ValueError(f"Bad SKN magic: {hex(magic)}")
    off = 8
    num_submeshes = 0
    if major >= 1:
        num_submeshes = struct.unpack_from("<I", raw, off)[0]
        off += 4
        # Each submesh header = 64B name + 4*uint32 (startVert, numVerts, startIdx, numIdx) = 80B
        off += num_submeshes * 80
    if major == 4:
        _flags = struct.unpack_from("<I", raw, off)[0]
        off += 4
    num_idx, num_verts = struct.unpack_from("<II", raw, off)
    off += 8
    vert_size = 52
    if major == 4:
        vert_size, _vert_type = struct.unpack_from("<II", raw, off)
        off += 8
        # Bounding box (6 floats) + bounding sphere (4 floats) = 40B
        off += 40

    indices = list(struct.unpack_from(f"<{num_idx}H", raw, off))
    off += num_idx * 2

    positions = []
    normals = []
    uvs = []
    for _ in range(num_verts):
        px, py, pz = struct.unpack_from("<3f", raw, off)
        # Skip bone indices (4B) + bone weights (16B) = 20B -> normal at +32, uv at +44
        nx, ny, nz = struct.unpack_from("<3f", raw, off + 32)
        u, v = struct.unpack_from("<2f", raw, off + 44)
        positions.append((px, py, pz))
        nlen = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
        normals.append((nx / nlen, ny / nlen, nz / nlen))
        uvs.append((u, v))
        off += vert_size

    return positions, normals, uvs, indices


def build_glb_from_skn(skn_raw: bytes, tex_raw: bytes, target_height: float, tex_max_size=256, rotate_y_rad=0.0) -> bytes:
    positions, normals, uvs, indices = parse_skn(skn_raw)

    # Rotate optionally around Y
    cy, sy = math.cos(rotate_y_rad), math.sin(rotate_y_rad)
    if abs(rotate_y_rad) > 1e-6:
        positions = [(x * cy + z * sy, y, -x * sy + z * cy) for (x, y, z) in positions]
        normals = [(x * cy + z * sy, y, -x * sy + z * cy) for (x, y, z) in normals]

    # Compute bounds & normalize so minY=0, centered XZ, height=target_height
    xs = [p[0] for p in positions]
    ys = [p[1] for p in positions]
    zs = [p[2] for p in positions]
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    min_z, max_z = min(zs), max(zs)
    cx = (min_x + max_x) * 0.5
    cz = (min_z + max_z) * 0.5
    h = max(1e-4, max_y - min_y)
    scale = target_height / h

    norm_pos = []
    n_min = [1e9, 1e9, 1e9]
    n_max = [-1e9, -1e9, -1e9]
    for (x, y, z) in positions:
        nx = (x - cx) * scale
        ny = (y - min_y) * scale
        nz = (z - cz) * scale
        norm_pos.append((nx, ny, nz))
        if nx < n_min[0]: n_min[0] = nx
        if ny < n_min[1]: n_min[1] = ny
        if nz < n_min[2]: n_min[2] = nz
        if nx > n_max[0]: n_max[0] = nx
        if ny > n_max[1]: n_max[1] = ny
        if nz > n_max[2]: n_max[2] = nz

    # Optimize diffuse texture to compact PNG (glTF 2.0 universally supported)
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
    offsets = []
    lengths = []
    bin_buf = bytearray()
    for ch in chunks:
        offsets.append(len(bin_buf))
        lengths.append(len(ch))
        bin_buf.extend(pad4(ch))

    gltf = {
        "asset": {"version": "2.0", "generator": "lol-mid-mobile-skn2glb"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "meshes": [
            {
                "primitives": [
                    {
                        "attributes": {"POSITION": 0, "NORMAL": 1, "TEXCOORD_0": 2},
                        "indices": 3,
                        "material": 0,
                    }
                ]
            }
        ],
        "materials": [
            {
                "pbrMetallicRoughness": {
                    "baseColorTexture": {"index": 0},
                    "metallicFactor": 0.08,
                    "roughnessFactor": 0.82,
                },
                "doubleSided": True,
            }
        ],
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
            {
                "bufferView": 0,
                "componentType": 5126,
                "count": len(norm_pos),
                "type": "VEC3",
                "min": n_min,
                "max": n_max,
            },
            {"bufferView": 1, "componentType": 5126, "count": len(normals), "type": "VEC3"},
            {"bufferView": 2, "componentType": 5126, "count": len(uvs), "type": "VEC2"},
            {
                "bufferView": 3,
                "componentType": 5125 if use_u32 else 5123,
                "count": len(indices),
                "type": "SCALAR",
            },
        ],
    }

    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "

    total_len = 12 + 8 + len(json_bytes) + 8 + len(bin_buf)
    header = struct.pack("<III", 0x46546C67, 2, total_len)
    chunk0 = struct.pack("<II", len(json_bytes), 0x4E4F534A) + json_bytes
    chunk1 = struct.pack("<II", len(bin_buf), 0x004E4942) + bytes(bin_buf)
    return header + chunk0 + chunk1


def main():
    print("=== [1/4] Fetching Phase A Official UI / HUD / EOG / Loading / Minimap Assets ===")
    image_jobs = [
        # End of Game Victory / Defeat banners
        ("ui/eog/victory_banner.png", "game/assets/ux/endofgame/eog_base.png", 420, None, "PNG"),
        ("ui/eog/defeat_banner.png", "game/assets/ux/endofgame/eog_defeat_base.png", 420, None, "PNG"),
        ("ui/eog/helmet_emblem.png", "game/assets/ux/endofgame/ignb/helmet_emblem.png", 128, None, "PNG"),
        # Official Summoner's Rift & Howling Abyss Loading Screen Wallpapers
        ("ui/loading/sr_bg.webp", "game/assets/ux/loadingscreen/srbackground.png", 1280, None, "WEBP"),
        ("ui/loading/ha_bg.webp", "game/assets/ux/loadingscreen/habackground.png", 1280, None, "WEBP"),
        # 7 Official StatMod Icons (AD, AP, Armor, MR, AS, HP, MS)
        ("ui/stats/ad.png", "game/assets/perks/statmods/statmodsattackdamageicon.png", 32, None, "PNG"),
        ("ui/stats/ap.png", "game/assets/perks/statmods/statmodsabilitypowericon.png", 32, None, "PNG"),
        ("ui/stats/armor.png", "game/assets/perks/statmods/statmodsarmoricon.png", 32, None, "PNG"),
        ("ui/stats/mr.png", "game/assets/perks/statmods/statmodsmagicresicon.png", 32, None, "PNG"),
        ("ui/stats/as.png", "game/assets/perks/statmods/statmodsattackspeedicon.png", 32, None, "PNG"),
        ("ui/stats/hp.png", "game/assets/perks/statmods/statmodshealthplusicon.png", 32, None, "PNG"),
        ("ui/stats/ms.png", "game/assets/perks/statmods/statmodsmovementspeedicon.png", 32, None, "PNG"),
        # Official Circular Monster / Buff Icons (for Buff Strip & Announcements!)
        ("ui/buffs/blue.png", "game/assets/characters/sru_blue/hud/bluesentinel_circle.png", 64, None, "PNG"),
        ("ui/buffs/red.png", "game/assets/characters/sru_red/hud/brambleback_circle.png", 64, None, "PNG"),
        ("ui/buffs/baron.png", "game/assets/ux/announcements/baron_circle.png", 64, None, "PNG"),
        ("ui/buffs/dragon.png", "game/assets/ux/announcements/dragon_circle_fire.png", 64, None, "PNG"),
        # Official HUD Shop & Stun icons
        ("ui/hud/shop_icon.png", "game/assets/ux/lol/itemshophud-default.png", 48, None, "PNG"),
        ("ui/hud/stun.png", "game/assets/ux/lol/lol_ingame_stun.png", 48, None, "PNG"),
        # Official Minimap Supplement Icons (Blue Buff, Red Buff, Infernal Dragon, Dead Champion X)
        ("ui/minimap/blue_buff.png", "game/assets/ux/minimap/icons/blue.png", 40, None, "PNG"),
        ("ui/minimap/red_buff.png", "game/assets/ux/minimap/icons/red.png", 40, None, "PNG"),
        ("ui/minimap/dragon_infernal.png", "game/assets/ux/minimap/icons/dragon_infernal.png", 44, None, "PNG"),
        ("ui/minimap/champ_dead.png", "game/assets/ux/minimap/icons/champion_dead.png", 36, None, "PNG"),
        # Phase B: Official Riot Desktop Cursors (scaled strictly to 32x32 standard cursor hotspot!)
        ("ui/cursors/hand.png", "game/assets/ux/cursors/hand1.png", None, (32, 32), "PNG"),
        ("ui/cursors/enemy.png", "game/assets/ux/cursors/hoverenemy.png", None, (32, 32), "PNG"),
        ("ui/cursors/shop.png", "game/assets/ux/cursors/hovershop.png", None, (32, 32), "PNG"),
        # Phase B: Official Lobby & Client UI Sprites (replacing hand-written SVGs & placeholder badges!)
        ("ui/lobby/be_currency.png", "plugins/rcp-fe-lol-navigation/global/default/coin-currency.png", 40, None, "PNG"),
        ("ui/lobby/settings.png", "plugins/rcp-fe-lol-navigation/global/default/images/control-settings.png", 36, None, "PNG"),
        ("ui/lobby/close.png", "plugins/rcp-fe-lol-navigation/global/default/images/control-close.png", 36, None, "PNG"),
        ("ui/lobby/back.png", "plugins/rcp-fe-lol-parties/global/default/back_icon.png", 36, None, "PNG"),
        ("ui/lobby/mastery7.png", "plugins/rcp-fe-lol-postgame/global/default/banner-mastery-small-lvl7.png", 64, None, "PNG"),
        ("ui/lobby/banner_filled.png", "plugins/rcp-fe-lol-parties/global/default/banner-filled.png", 256, None, "PNG"),
        ("ui/lobby/banner_empty.png", "plugins/rcp-fe-lol-parties/global/default/banner-empty.png", 256, None, "PNG"),
        ("ui/lobby/summoner_icon.jpg", "plugins/rcp-be-lol-game-data/global/default/v1/profile-icons/4568.jpg", 128, None, "JPEG"),
    ]
    for dst, src, max_s, exact_s, fmt in image_jobs:
        raw = fetch(src)
        dims = save_image(dst, raw, max_size=max_s, exact_size=exact_s, fmt=fmt)
        print(f"    -> dims={dims}")

    print("\n=== [2/4] Fetching & Optimizing Phase B Official Riot BGM (Role Select & Champ Select) ===")
    bgm_jobs = [
        ("audio/bgm/role_assign.ogg", "plugins/rcp-fe-lol-champ-select/global/default/sounds/music-cs-draft-posassign-01.ogg", 24),
        ("audio/bgm/champ_select.ogg", "plugins/rcp-fe-lol-champ-select/global/default/sounds/music-cs-draft-pick-base-layer-01.ogg", 32),
    ]
    has_ffmpeg = shutil.which("ffmpeg") is not None
    for dst, src, max_sec in bgm_jobs:
        raw = fetch(src)
        if has_ffmpeg:
            proc = subprocess.run(
                [
                    "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
                    "-i", "pipe:0",
                    "-t", str(max_sec),
                    "-ac", "1", "-ar", "32000",
                    "-c:a", "libvorbis", "-q:a", "2",
                    "-af", f"afade=t=in:st=0:d=0.6,afade=t=out:st={max_sec-1.5}:d=1.5",
                    "-f", "ogg", "pipe:1",
                ],
                input=raw,
                capture_output=True,
                check=True,
            )
            save_bytes(dst, proc.stdout)
        else:
            save_bytes(dst, raw)

    print("\n=== [3/4] Fetching & Converting Phase C Official 3D Riot World Models (.skn -> .glb) ===")
    model_jobs = [
        # (dst_glb, skn_url, tex_url, target_height, tex_size, rot_y)
        (
            "world/shopkeeper_blue.glb",
            "game/assets/characters/sru_storekeepersouth/skins/base/sru_storekeepersouth.skn",
            "game/assets/characters/sru_storekeepersouth/skins/base/sru_storekeepersouth_tx_cm.png",
            2.45,
            256,
            0.0,
        ),
        (
            "world/shopkeeper_red.glb",
            "game/assets/characters/sru_storekeepernorth/skins/base/sru_storekeepernorth.skn",
            "game/assets/characters/sru_storekeepernorth/skins/base/sru_storekeepernorth_tx_cm.png",
            2.45,
            256,
            0.0,
        ),
        (
            "world/plant_honeyfruit.glb",
            "game/assets/characters/sru_plant_health/sru_plant_health.skn",
            "game/assets/characters/sru_plant_health/sru_plant_health_tx_cm.png",
            1.25,
            192,
            0.0,
        ),
        (
            "world/sru_gromp.glb",
            "game/assets/characters/sru_gromp/skins/base/sru_gromp.skn",
            "game/assets/characters/sru_gromp/skins/base/sru_gromp_base_tx_cm.png",
            1.85,
            256,
            0.0,
        ),
        (
            "world/sru_wolf.glb",
            "game/assets/characters/sru_murkwolf/skins/base/sru_murkwolf.skn",
            "game/assets/characters/sru_murkwolf/skins/base/sru_murkwolf.png",
            1.55,
            256,
            0.0,
        ),
        (
            "world/sru_raptor.glb",
            "game/assets/characters/sru_razorbeak/skins/base/sru_razorbeak.skn",
            "game/assets/characters/sru_razorbeak/skins/base/sru_razorbeak_tx_cm.png",
            1.65,
            256,
            0.0,
        ),
        (
            "world/sru_krug.glb",
            "game/assets/characters/sru_krug/skins/base/sru_krug.skn",
            "game/assets/characters/sru_krug/skins/base/sru_krug_base_tx_cm.png",
            1.75,
            256,
            0.0,
        ),
    ]
    for dst, skn_url, tex_url, h, tex_sz, ry in model_jobs:
        skn_raw = fetch(skn_url)
        tex_raw = fetch(tex_url)
        glb = build_glb_from_skn(skn_raw, tex_raw, h, tex_max_size=tex_sz, rotate_y_rad=ry)
        save_bytes(dst, glb)

    print("\n=== [4/4] Rebuilding public/assets/local-manifest.json (with 'assets/' prefix) ===")
    files = []
    pub_dir = os.path.dirname(ROOT)
    for dp, _, fns in os.walk(ROOT):
        for fn in sorted(fns):
            if fn in ("local-manifest.json", ".gitkeep"):
                continue
            rel = os.path.relpath(os.path.join(dp, fn), pub_dir).replace("\\", "/")
            files.append(rel)
    files.sort()
    manifest_path = os.path.join(ROOT, "local-manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump({"files": files}, f, indent=2)
    print(f"DONE! Total synced official local assets in manifest: {len(files)}")


if __name__ == "__main__":
    main()
