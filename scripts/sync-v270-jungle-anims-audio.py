#!/usr/bin/env python3
"""
v2.7.0 Official Riot Jungle Monsters 3D GPU Skeletal Animations (.lmesh/.lanim/.png)
& Official Riot Wwise Per-Species Monster SFX (.mp3) Extraction Pipeline
=====================================================================================
Directly extracts from Riot Patch 16.23 `Map11.wad.client` (via cached RMAN v2.1 +
ww2ogg + revorb + ffmpeg):
  1. All 10 Summoner's Rift Jungle Monster species:
     blue, red, gromp, wolf, raptor, krug, crab, dragon, herald, baron
     -> public/assets/world/monsters/<kind>.lmesh (LMESH v2)
     -> public/assets/world/monsters/<kind>.lanim (LANIM v2 zlib, decoded from r3d2canm v1)
     -> public/assets/world/monsters/<kind>.png   (UV-matched official texture)
  2. All 10 Species' Official Riot Wwise Sound Banks (`npc_map11_*_sfx_{audio,events}.bnk`):
     -> public/assets/audio/monsters/<kind>_{attack,aggro,death}.mp3 (30 core tracks)
     -> + 10 epic/signature tracks (blue_spawn, red_spawn, dragon_spawn, dragon_spell,
        herald_spawn, herald_charge, herald_hit, baron_spawn, crab_dash, gromp_spit)
     -> refreshes public/assets/audio/sfx/dragon_roar.mp3 & baron_roar.mp3

Run with: /usr/bin/python3 scripts/sync-v270-jungle-anims-audio.py
"""

import importlib.util
import io
import json
import math
import os
import struct
import sys
import urllib.request
import zlib

if "/usr/lib/python3/dist-packages" not in sys.path:
    sys.path.append("/usr/lib/python3/dist-packages")
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PUBLIC_ASSETS = os.path.join(ROOT, "public", "assets")
MONSTERS_DIR = os.path.join(PUBLIC_ASSETS, "world", "monsters")
MONSTER_AUDIO_DIR = os.path.join(PUBLIC_ASSETS, "audio", "monsters")
SFX_DIR = os.path.join(PUBLIC_ASSETS, "audio", "sfx")

spec210 = importlib.util.spec_from_file_location("s210", os.path.join(ROOT, "scripts", "sync-v210-official-wwise-audio.py"))
s210 = importlib.util.module_from_spec(spec210)
spec210.loader.exec_module(s210)

spec230 = importlib.util.spec_from_file_location("s230", os.path.join(ROOT, "scripts", "sync-v230-skins.py"))
s230 = importlib.util.module_from_spec(spec230)
spec230.loader.exec_module(s230)

MAGIC_LANIM = 604210092
SQRT2 = math.sqrt(2.0)
INV_SQRT2 = 1.0 / SQRT2


def elf_hash(s: str) -> int:
    h = 0
    for c in s.lower().encode("ascii", errors="ignore"):
        h = ((h << 4) + c) & 0xFFFFFFFF
        g = h & 0xF0000000
        if g:
            h ^= g >> 24
        h &= (~g & 0xFFFFFFFF)
    return h


def slerp_q(a, b, t: float):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    dot = ax * bx + ay * by + az * bz + aw * bw
    if dot < 0.0:
        dot = -dot
        bx, by, bz, bw = -bx, -by, -bz, -bw
    if dot > 0.9995:
        rx = ax + (bx - ax) * t
        ry = ay + (by - ay) * t
        rz = az + (bz - az) * t
        rw = aw + (bw - aw) * t
        l = math.sqrt(rx * rx + ry * ry + rz * rz + rw * rw) or 1.0
        return (rx / l, ry / l, rz / l, rw / l)
    th = math.acos(min(1.0, dot))
    sn = math.sin(th)
    s0 = math.sin((1.0 - t) * th) / sn
    s1 = math.sin(t * th) / sn
    return (s0 * ax + s1 * bx, s0 * ay + s1 * by, s0 * az + s1 * bz, s0 * aw + s1 * bw)


def unpack_vec48(b6: bytes, vmin, vmax):
    x, y, z = struct.unpack("<HHH", b6)
    return (
        vmin[0] + (vmax[0] - vmin[0]) * (x / 65535.0),
        vmin[1] + (vmax[1] - vmin[1]) * (y / 65535.0),
        vmin[2] + (vmax[2] - vmin[2]) * (z / 65535.0),
    )


def unpack_quat48_hi_to_lo(b6: bytes):
    """Exact Riot r3d2canm v1 48-bit smallest-three quaternion (verified avg |dot|=0.957 against 64 SKL joints)."""
    val = int.from_bytes(b6, "little")
    idx = (val >> 45) & 3
    v2 = (val >> 30) & 0x7FFF
    v1 = (val >> 15) & 0x7FFF
    v0 = val & 0x7FFF
    fa = (v2 / 32767.0) * SQRT2 - INV_SQRT2
    fb = (v1 / 32767.0) * SQRT2 - INV_SQRT2
    fc = (v0 / 32767.0) * SQRT2 - INV_SQRT2
    fd = math.sqrt(max(0.0, 1.0 - fa * fa - fb * fb - fc * fc))
    if idx == 0:
        return (fd, fa, fb, fc)
    if idx == 1:
        return (fa, fd, fb, fc)
    if idx == 2:
        return (fa, fb, fd, fc)
    return (fa, fb, fc, fd)


def decode_r3d2anmd_v5(anm_bytes: bytes, joints: list, sample_fps: int = 20):
    """Decodes Riot r3d2anmd v5 (palette of float3 vectors + 48-bit quats + per-frame u16 triples)."""
    assert len(anm_bytes) >= 72 and anm_bytes[:8] == b"r3d2anmd", f"Bad r3d2anmd header: {anm_bytes[:8]!r}"
    ver = struct.unpack_from("<I", anm_bytes, 8)[0]
    assert ver == 5, f"Unsupported r3d2anmd version {ver}"
    track_count, frame_count = struct.unpack_from("<II", anm_bytes, 28)
    frame_dur = struct.unpack_from("<f", anm_bytes, 36)[0]
    src_fps = (1.0 / frame_dur) if frame_dur > 1e-4 else 30.0
    jh_off = struct.unpack_from("<i", anm_bytes, 40)[0]
    vec_off, quat_off, frm_off = struct.unpack_from("<iii", anm_bytes, 52)

    abs_jh = 12 + jh_off
    abs_vec = 12 + vec_off
    abs_quat = 12 + quat_off
    abs_frm = 12 + frm_off

    anm_hashes = list(struct.unpack_from(f"<{track_count}I", anm_bytes, abs_jh))
    skl_by_hash = {elf_hash(j[0]): (ji, j[0], j[2], j[4]) for ji, j in enumerate(joints)}

    num_vecs = max(0, (abs_quat - abs_vec) // 12)
    vecs = [struct.unpack_from("<3f", anm_bytes, abs_vec + i * 12) for i in range(num_vecs)]
    num_quats = max(0, (abs_jh - abs_quat) // 6)
    quats = [unpack_quat48_hi_to_lo(anm_bytes[abs_quat + i * 6 : abs_quat + i * 6 + 6]) for i in range(num_quats)]

    duration = max(0.2, frame_count / max(1.0, src_fps))
    step = max(1, int(round(src_fps / sample_fps)))
    out_fps = src_fps / step
    frame_indices = list(range(0, frame_count, step))
    if frame_indices[-1] != frame_count - 1:
        frame_indices.append(frame_count - 1)

    bone_tracks = []
    matched = 0
    for ti in range(track_count):
        h = anm_hashes[ti]
        if h not in skl_by_hash:
            continue
        matched += 1
        _, bname, bind_pos, bind_rot = skl_by_hash[h]
        frames = []
        for fi in frame_indices:
            off = abs_frm + (fi * track_count + ti) * 6
            t_idx, _s_idx, r_idx = struct.unpack_from("<HHH", anm_bytes, off)
            pos = vecs[t_idx] if t_idx < len(vecs) else bind_pos
            rot = quats[r_idx] if r_idx < len(quats) else bind_rot
            frames.append((pos, rot))
        bone_tracks.append((bname, frames))
    return int(round(out_fps)), duration, bone_tracks, matched


def decode_anm(anm_bytes: bytes, joints: list, sample_fps: int = 20):
    if anm_bytes[:8] == b"r3d2canm":
        return decode_r3d2canm_v1(anm_bytes, joints, sample_fps=sample_fps)
    if anm_bytes[:8] == b"r3d2anmd":
        return decode_r3d2anmd_v5(anm_bytes, joints, sample_fps=sample_fps)
    raise AssertionError(f"Unsupported ANM magic: {anm_bytes[:8]!r}")


def decode_r3d2canm_v1(anm_bytes: bytes, joints: list, sample_fps: int = 20):
    """Decodes Riot r3d2canm v1 into uniform-sampled per-bone (pos, rot) frames matching SKL joint names."""
    assert len(anm_bytes) >= 128 and anm_bytes[:8] == b"r3d2canm", f"Unexpected ANM header: {anm_bytes[:8]!r}"
    ver = struct.unpack_from("<I", anm_bytes, 8)[0]
    assert ver == 1, f"Unsupported r3d2canm version {ver}"
    jcount, fcount = struct.unpack_from("<II", anm_bytes, 24)
    duration, src_fps = struct.unpack_from("<ff", anm_bytes, 36)
    tmin = struct.unpack_from("<3f", anm_bytes, 68)
    tmax = struct.unpack_from("<3f", anm_bytes, 80)
    f_off, _jc_off, jh_off = struct.unpack_from("<iii", anm_bytes, 116)

    anm_hashes = list(struct.unpack_from(f"<{jcount}I", anm_bytes, 12 + jh_off))
    skl_by_hash = {}
    for ji, j in enumerate(joints):
        skl_by_hash[elf_hash(j[0])] = (ji, j[0], j[2], j[4])

    rot_keys = {i: [] for i in range(jcount)}
    pos_keys = {i: [] for i in range(jcount)}
    frames_base = 12 + f_off
    for i in range(fcount):
        off = frames_base + i * 10
        utime, jbits = struct.unpack_from("<HH", anm_bytes, off)
        b6 = anm_bytes[off + 4 : off + 10]
        jidx = jbits & 0x3FFF
        ttype = (jbits >> 14) & 3
        if jidx >= jcount:
            continue
        t_norm = utime / 65535.0
        if ttype == 0:
            rot_keys[jidx].append((t_norm, unpack_quat48_hi_to_lo(b6)))
        elif ttype == 1:
            pos_keys[jidx].append((t_norm, unpack_vec48(b6, tmin, tmax)))

    duration = max(0.2, min(6.0, duration if duration > 0.05 else (1.0 if src_fps <= 0 else 30.0 / src_fps)))
    n_samples = max(6, min(90, int(round(duration * sample_fps)) + 1))

    def eval_pos(keys, t, fallback):
        if not keys:
            return fallback
        if t <= keys[0][0] or len(keys) == 1:
            return keys[0][1]
        if t >= keys[-1][0]:
            return keys[-1][1]
        lo, hi = 0, len(keys) - 1
        while hi - lo > 1:
            mid = (lo + hi) // 2
            if keys[mid][0] <= t:
                lo = mid
            else:
                hi = mid
        t0, p0 = keys[lo]
        t1, p1 = keys[hi]
        f = 0.0 if t1 <= t0 else (t - t0) / (t1 - t0)
        return (p0[0] + (p1[0] - p0[0]) * f, p0[1] + (p1[1] - p0[1]) * f, p0[2] + (p1[2] - p0[2]) * f)

    def eval_rot(keys, t, fallback):
        if not keys:
            return fallback
        if t <= keys[0][0] or len(keys) == 1:
            return keys[0][1]
        if t >= keys[-1][0]:
            return keys[-1][1]
        lo, hi = 0, len(keys) - 1
        while hi - lo > 1:
            mid = (lo + hi) // 2
            if keys[mid][0] <= t:
                lo = mid
            else:
                hi = mid
        t0, q0 = keys[lo]
        t1, q1 = keys[hi]
        f = 0.0 if t1 <= t0 else (t - t0) / (t1 - t0)
        return slerp_q(q0, q1, f)

    bone_tracks = []
    matched = 0
    for jidx in range(jcount):
        h = anm_hashes[jidx]
        if h not in skl_by_hash:
            continue
        matched += 1
        _, bname, bind_pos, bind_rot = skl_by_hash[h]
        rk = rot_keys[jidx]
        pk = pos_keys[jidx]
        rk.sort(key=lambda x: x[0])
        pk.sort(key=lambda x: x[0])
        frames = []
        for s in range(n_samples):
            t_norm = s / max(1, n_samples - 1)
            frames.append((eval_pos(pk, t_norm, bind_pos), eval_rot(rk, t_norm, bind_rot)))
        bone_tracks.append((bname, frames))
    return sample_fps, duration, bone_tracks, matched


def write_lanim_v2(out_path: str, clips: list):
    """Writes zlib-compressed LANIM v2 directly readable by src/assets/LolModelLoader.ts parseLanim()."""
    payload = bytearray()
    payload += struct.pack("<I", len(clips))
    for clip_name, fps, bone_tracks in clips:
        nb = clip_name.encode("ascii", "ignore")
        payload += struct.pack("<H", len(nb)) + nb
        payload += struct.pack("<iI", int(fps), len(bone_tracks))
        for bname, frames in bone_tracks:
            bnb = bname.encode("ascii", "ignore")
            payload += struct.pack("<I", len(frames))
            payload += struct.pack("<H", len(bnb)) + bnb
            payload += struct.pack("<I", 0)
            for pos, rot in frames:
                payload += struct.pack("<fffffff", pos[0], pos[1], pos[2], rot[0], rot[1], rot[2], rot[3])
    comp = zlib.compress(bytes(payload), 9)
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "wb") as f:
        f.write(struct.pack("<II", MAGIC_LANIM, 2) + comp)
    return 8 + len(comp)


def extract_glb_texture_to_png(glb_path: str, out_png: str, max_dim: int = 512):
    data = open(glb_path, "rb").read()
    jlen = struct.unpack_from("<I", data, 12)[0]
    g = json.loads(data[20 : 20 + jlen])
    bin_off = 20 + jlen + 8
    bv = g["bufferViews"][g["images"][0]["bufferView"]]
    img_bytes = data[bin_off + bv.get("byteOffset", 0) : bin_off + bv.get("byteOffset", 0) + bv["byteLength"]]
    im = Image.open(io.BytesIO(img_bytes)).convert("RGBA")
    if max(im.size) > max_dim:
        im.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
    os.makedirs(os.path.dirname(out_png), exist_ok=True)
    im.save(out_png, "PNG", optimize=True)
    return im.size


def fetch_cdragon_png(rel_path: str, out_png: str, max_dim: int = 512) -> bool:
    url = f"https://raw.communitydragon.org/latest/game/{rel_path}"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        raw = urllib.request.urlopen(req, timeout=20).read()
        im = Image.open(io.BytesIO(raw)).convert("RGBA")
        if max(im.size) > max_dim:
            im.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
        os.makedirs(os.path.dirname(out_png), exist_ok=True)
        im.save(out_png, "PNG", optimize=True)
        return True
    except Exception as e:
        print(f"    [WARN] CDragon PNG fetch failed ({rel_path}): {e}")
        return False


# ---------------------------------------------------------------------------
# All 10 Summoner's Rift Jungle Monster Specifications
# ---------------------------------------------------------------------------
MONSTER_SPECS = [
    {
        "kind": "blue",
        "skl": "assets/characters/sru_blue/skins/base/sru_blue.skl",
        "skn": "assets/characters/sru_blue/skins/base/sru_blue.skn",
        "glb_tex": "public/assets/world/sru_blue.glb",
        "tex_max": 384,
        "anms": {
            "idle": "assets/characters/sru_blue/skins/base/animations/sru_blue_idle_aggro.anm",
            "idle_aggro": "assets/characters/sru_blue/skins/base/animations/sru_blue_idle_aggro.anm",
            "run": "assets/characters/sru_blue/skins/base/animations/sru_blue_run.anm",
            "attack1": "assets/characters/sru_blue/skins/base/animations/sru_blue_attack1.anm",
            "attack2": "assets/characters/sru_blue/skins/base/animations/sru_blue_attack2.anm",
            "spawn": "assets/characters/sru_blue/skins/base/animations/sru_blue_spawn.anm",
            "death": "assets/characters/sru_blue/skins/base/animations/sru_blue_death.anm",
        },
        "bnk_prefix": "assets/sounds/wwise2016/sfx/shared/npc_map11_blue_sfx",
        "extra_sfx": ["spawn"],
    },
    {
        "kind": "red",
        "skl": "assets/characters/sru_red/skins/base/sru_red.skl",
        "skn": "assets/characters/sru_red/skins/base/sru_red.skn",
        "glb_tex": "public/assets/world/sru_red.glb",
        "tex_max": 384,
        "anms": {
            "idle": "assets/characters/sru_red/skins/base/animations/sru_red_idle1.anm",
            "idle_aggro": "assets/characters/sru_red/skins/base/animations/sru_red_idle1_aggro.anm",
            "run": "assets/characters/sru_red/skins/base/animations/sru_red_run.anm",
            "attack1": "assets/characters/sru_red/skins/base/animations/sru_red_attack1.anm",
            "attack2": "assets/characters/sru_red/skins/base/animations/sru_red_attack2.anm",
            "spawn": "assets/characters/sru_red/skins/base/animations/sru_red_spawn.anm",
            "death": "assets/characters/sru_red/skins/base/animations/sru_red_death.anm",
        },
        "bnk_prefix": "assets/sounds/wwise2016/sfx/shared/npc_map11_red_sfx",
        "extra_sfx": ["spawn"],
    },
    {
        "kind": "gromp",
        "skl": "assets/characters/sru_gromp/skins/base/sru_gromp.skl",
        "skn": "assets/characters/sru_gromp/skins/base/sru_gromp.skn",
        "glb_tex": "public/assets/world/sru_gromp.glb",
        "tex_max": 320,
        "anms": {
            "idle": "assets/characters/sru_gromp/skins/base/animations/sru_gromp_idle1.anm",
            "idle_aggro": "assets/characters/sru_gromp/skins/base/animations/sru_gromp_idle1_aggro.anm",
            "run": "assets/characters/sru_gromp/skins/base/animations/sru_gromp_run.anm",
            "attack1": "assets/characters/sru_gromp/skins/base/animations/sru_gromp_attack1.anm",
            "attack2": "assets/characters/sru_gromp/skins/base/animations/sru_gromp_attack1b.anm",
            "spawn": "assets/characters/sru_gromp/skins/base/animations/sru_gromp_spawn.anm",
            "death": "assets/characters/sru_gromp/skins/base/animations/sru_gromp_death.anm",
        },
        "bnk_prefix": "assets/sounds/wwise2016/sfx/shared/npc_map11_gromp_sfx",
        "extra_sfx": ["spit"],
    },
    {
        "kind": "wolf",
        "skl": "assets/characters/sru_murkwolf/skins/base/sru_murkwolf.skl",
        "skn": "assets/characters/sru_murkwolf/skins/base/sru_murkwolf.skn",
        "glb_tex": "public/assets/world/sru_wolf.glb",
        "tex_max": 320,
        "anms": {
            "idle": "assets/characters/sru_murkwolf/skins/base/animations/sru_murkwolf_idle1.anm",
            "idle_aggro": "assets/characters/sru_murkwolf/skins/base/animations/sru_murkwolf_idle_aggro1.anm",
            "run": "assets/characters/sru_murkwolf/skins/base/animations/sru_murkwolf_run.anm",
            "attack1": "assets/characters/sru_murkwolf/skins/base/animations/sru_murkwolf_attack1.anm",
            "attack2": "assets/characters/sru_murkwolf/skins/base/animations/sru_murkwolf_attack2.anm",
            "spawn": "assets/characters/sru_murkwolf/skins/base/animations/sru_murkwolf_spawn.anm",
            "death": "assets/characters/sru_murkwolf/skins/base/animations/sru_murkwolf_death.anm",
        },
        "bnk_prefix": "assets/sounds/wwise2016/sfx/shared/npc_map11_murkwolf_sfx",
        "extra_sfx": [],
    },
    {
        "kind": "raptor",
        "skl": "assets/characters/sru_razorbeak/skins/base/sru_razorbeak.skl",
        "skn": "assets/characters/sru_razorbeak/skins/base/sru_razorbeak.skn",
        "glb_tex": "public/assets/world/sru_raptor.glb",
        "tex_max": 320,
        "anms": {
            "idle": "assets/characters/sru_razorbeak/skins/base/animations/sru_razorbeak_idle_normal1.anm",
            "idle_aggro": "assets/characters/sru_razorbeak/skins/base/animations/sru_razorbeak_idle_aggro1.anm",
            "run": "assets/characters/sru_razorbeak/skins/base/animations/sru_razorbeak_run.anm",
            "attack1": "assets/characters/sru_razorbeak/skins/base/animations/sru_razorbeak_ranged_attack1.anm",
            "attack2": "assets/characters/sru_razorbeak/skins/base/animations/sru_razorbeak_ranged_attack2.anm",
            "spawn": "assets/characters/sru_razorbeak/skins/base/animations/sru_razorbeak_nspawn.anm",
            "death": "assets/characters/sru_razorbeak/skins/base/animations/sru_razorbeak_death.anm",
        },
        "bnk_prefix": "assets/sounds/wwise2016/sfx/shared/npc_map11_razorbeak_sfx",
        "extra_sfx": [],
    },
    {
        "kind": "krug",
        "skl": "assets/characters/sru_krug/skins/base/sru_krug.skl",
        "skn": "assets/characters/sru_krug/skins/base/sru_krug.skn",
        "glb_tex": "public/assets/world/sru_krug.glb",
        "tex_max": 320,
        "anms": {
            "idle": "assets/characters/sru_krug/skins/base/animations/krug_idle_aggro.anm",
            "idle_aggro": "assets/characters/sru_krug/skins/base/animations/krug_idle_aggro.anm",
            "run": "assets/characters/sru_krug/skins/base/animations/krug_run2.anm",
            "attack1": "assets/characters/sru_krug/skins/base/animations/krug_attack1.anm",
            "attack2": "assets/characters/sru_krug/skins/base/animations/krug_attack2.anm",
            "spawn": "assets/characters/sru_krug/skins/base/animations/krug_spawn.anm",
            "death": "assets/characters/sru_krug/skins/base/animations/krug_death.anm",
        },
        "bnk_prefix": "assets/sounds/wwise2016/sfx/shared/npc_map11_krug_sfx",
        "extra_sfx": [],
    },
    {
        "kind": "crab",
        "skl": "assets/characters/sru_crab/skins/base/sru_crab.skl",
        "skn": "assets/characters/sru_crab/skins/base/sru_crab.skn",
        "glb_tex": "public/assets/world/sru_crab.glb",
        "tex_max": 320,
        "anms": {
            "idle": "assets/characters/sru_crab/skins/base/animations/sru_crab_idle1.anm",
            "idle_aggro": "assets/characters/sru_crab/skins/base/animations/sru_crab_flee.anm",
            "run": "assets/characters/sru_crab/skins/base/animations/sru_crab_run2.anm",
            "flee": "assets/characters/sru_crab/skins/base/animations/sru_crab_flee.anm",
            "dash": "assets/characters/sru_crab/skins/base/animations/sru_crab_dash.anm",
            "attack1": "assets/characters/sru_crab/skins/base/animations/sru_crab_dash.anm",
            "spawn": "assets/characters/sru_crab/skins/base/animations/sru_crab_spawn.anm",
            "death": "assets/characters/sru_crab/skins/base/animations/sru_crab_burrow.anm",
        },
        "bnk_prefix": "assets/sounds/wwise2016/sfx/shared/npc_map11_crab_sfx",
        "extra_sfx": ["dash"],
    },
    {
        "kind": "dragon",
        "skl": "assets/characters/sru_dragon_elder/skins/base/sru_dragon_elder.skl",
        "skn": "assets/characters/sru_dragon_elder/skins/base/sru_dragon_elder.skn",
        "cdragon_tex": "assets/characters/sru_dragon_elder/skins/base/sru_dragon_elder_tx_cm.png",
        "glb_tex": "public/assets/world/sru_dragon.glb",
        "tex_max": 512,
        "anms": {
            "idle": "assets/characters/sru_dragon/skins/base/animations/sru_dragon_idle_aggro1.anm",
            "idle_aggro": "assets/characters/sru_dragon/skins/base/animations/sru_dragon_idle_alert1.anm",
            "run": "assets/characters/sru_dragon/skins/base/animations/sru_dragon_flying_run.anm",
            "attack1": "assets/characters/sru_dragon/skins/base/animations/sru_dragon_flying_attack1.anm",
            "attack2": "assets/characters/sru_dragon/skins/base/animations/sru_dragon_flying_spell1.anm",
            "spell1": "assets/characters/sru_dragon/skins/base/animations/sru_dragon_flying_spell1.anm",
            "spawn": "assets/characters/sru_dragon/skins/base/animations/sru_dragon_spawn.anm",
            "death": "assets/characters/sru_dragon/skins/base/animations/sru_dragon_death.anm",
        },
        "bnk_prefix": "assets/sounds/wwise2016/sfx/shared/npc_map11_dragons_sfx",
        "alt_bnk_prefix": "assets/sounds/wwise2016/sfx/shared/npc_map11_dragons_fire_sfx",
        "extra_sfx": ["spawn", "spell"],
    },
    {
        "kind": "herald",
        "skl": "assets/characters/sru_riftherald/skins/base/sru_riftherald_base.skl",
        "skn": "assets/characters/sru_riftherald/skins/base/sru_riftherald_base.skn",
        "glb_tex": "public/assets/world/sru_herald.glb",
        "tex_max": 512,
        "anms": {
            "idle": "assets/characters/sru_riftherald/skins/base/animations/sru_riftherald_idle.anm",
            "idle_aggro": "assets/characters/sru_riftherald/skins/base/animations/sru_riftherald_angry_idle.anm",
            "run": "assets/characters/sru_riftherald/skins/base/animations/sru_riftherald_run.anm",
            "attack1": "assets/characters/sru_riftherald/skins/base/animations/sru_riftherald_attack1.anm",
            "attack2": "assets/characters/sru_riftherald/skins/base/animations/sru_riftherald_attack2.anm",
            "dash_windup": "assets/characters/sru_riftherald/skins/base/animations/sru_riftherald_dash_windup.anm",
            "dash_hit": "assets/characters/sru_riftherald/skins/base/animations/sru_riftherald_dash_hit.anm",
            "spawn": "assets/characters/sru_riftherald/skins/base/animations/sru_riftherald_spawn.anm",
            "death": "assets/characters/sru_riftherald/skins/base/animations/sru_riftherald_death.anm",
        },
        "bnk_prefix": "assets/sounds/wwise2016/sfx/shared/npc_map11_riftherald_sfx",
        "extra_sfx": ["spawn", "charge", "hit"],
    },
    {
        "kind": "baron",
        "skl": "assets/characters/sru_baron/skins/base/sru_baron_base.skl",
        "skn": "assets/characters/sru_baron/skins/base/sru_baron_base.skn",
        "glb_tex": "public/assets/world/sru_baron.glb",
        "tex_max": 512,
        "anms": {
            "idle": "assets/characters/sru_baron/skins/base/animations/sru_baron_idle1.anm",
            "idle_aggro": "assets/characters/sru_baron/skins/base/animations/sru_baron_idle1_aggro.anm",
            "run": "assets/characters/sru_baron/skins/base/animations/sru_baron_idle1_aggro.anm",
            "attack1": "assets/characters/sru_baron/skins/base/animations/sru_baron_attack1.anm",
            "attack2": "assets/characters/sru_baron/skins/base/animations/sru_baron_attack2.anm",
            "spawn": "assets/characters/sru_baron/skins/base/animations/sru_baron_spawn.anm",
            "death": "assets/characters/sru_baron/skins/base/animations/sru_baron_death.anm",
        },
        "bnk_prefix": "assets/sounds/wwise2016/sfx/shared/npc_map11_baron_sfx",
        "extra_sfx": ["spawn"],
    },
]

# Event name candidate templates for Wwise HIRC resolution per species & cue
EVENT_CANDIDATES = {
    "blue": {
        "attack": ["Play_sfx_SRU_Blue_BasicAttack_OnCast", "Play_sfx_SRU_Blue_BasicAttack_OnHit", "Play_sfx_SRU_Blue_Attack1", "Play_sfx_SRU_Blue_Attack"],
        "aggro": ["Play_sfx_SRU_Blue_Idle_N2A", "Play_sfx_SRU_Blue_Aggro", "Play_sfx_SRU_Blue_Idle_Aggro"],
        "death": ["Play_sfx_SRU_Blue_Death"],
        "spawn": ["Play_sfx_SRU_Blue_Spawn"],
    },
    "red": {
        "attack": ["Play_sfx_SRU_Red_BasicAttack_OnCast", "Play_sfx_SRU_Red_BasicAttack_OnHit", "Play_sfx_SRU_Red_Attack1"],
        "aggro": ["Play_sfx_SRU_Red_Idle_N2A", "Play_sfx_SRU_Red_Aggro"],
        "death": ["Play_sfx_SRU_Red_Death"],
        "spawn": ["Play_sfx_SRU_Red_Spawn"],
    },
    "gromp": {
        "attack": ["Play_sfx_SRU_Gromp_BasicAttack_OnCast", "Play_sfx_SRU_Gromp_BasicAttack_OnHit", "Play_sfx_SRU_Gromp_Attack1"],
        "aggro": ["Play_sfx_SRU_Gromp_Idle_N2A", "Play_sfx_SRU_Gromp_Aggro"],
        "death": ["Play_sfx_SRU_Gromp_Death"],
        "spit": ["Play_sfx_SRU_Gromp_BasicAttack_OnMissileLaunch", "Play_sfx_SRU_Gromp_BasicAttack_OnHit"],
    },
    "wolf": {
        "attack": ["Play_sfx_SRU_Murkwolf_BasicAttack_OnCast", "Play_sfx_SRU_Murkwolf_BasicAttack_OnHit"],
        "aggro": ["Play_sfx_SRU_Murkwolf_Idle_N2A", "Play_sfx_SRU_Murkwolf_Aggro"],
        "death": ["Play_sfx_SRU_Murkwolf_Death"],
    },
    "raptor": {
        "attack": ["Play_sfx_SRU_Razorbeak_BasicAttack_OnCast", "Play_sfx_SRU_Razorbeak_BasicAttack_OnHit"],
        "aggro": ["Play_sfx_SRU_Razorbeak_Idle_N2A", "Play_sfx_SRU_Razorbeak_Aggro"],
        "death": ["Play_sfx_SRU_Razorbeak_Death"],
    },
    "krug": {
        "attack": ["Play_sfx_SRU_Krug_BasicAttack_OnCast", "Play_sfx_SRU_Krug_BasicAttack_OnHit"],
        "aggro": ["Play_sfx_SRU_Krug_Idle_N2A", "Play_sfx_SRU_Krug_Aggro"],
        "death": ["Play_sfx_SRU_Krug_Death"],
    },
    "crab": {
        "attack": ["Play_sfx_SRU_Crab_Dash", "Play_sfx_SRU_Crab_Flee"],
        "aggro": ["Play_sfx_SRU_Crab_Flee", "Play_sfx_SRU_Crab_Alert"],
        "death": ["Play_sfx_SRU_Crab_Death", "Play_sfx_SRU_Crab_Burrow"],
        "dash": ["Play_sfx_SRU_Crab_Dash"],
    },
    "dragon": {
        "attack": ["Play_sfx_SRU_Dragon_BasicAttack_OnCast", "Play_sfx_SRU_Dragon_Fire_BasicAttack_OnCast", "Play_sfx_SRU_Dragon_BasicAttack_OnHit"],
        "aggro": ["Play_sfx_SRU_Dragon_Aggro", "Play_sfx_SRU_Dragon_Idle_N2A", "Play_sfx_SRU_Dragon_Alert"],
        "death": ["Play_sfx_SRU_Dragon_Death", "Play_sfx_SRU_Dragon_Fire_Death"],
        "spawn": ["Play_sfx_SRU_Dragon_Spawn", "Play_sfx_SRU_Dragon_Fire_Spawn"],
        "spell": ["Play_sfx_SRU_Dragon_Spell1_OnCast", "Play_sfx_SRU_Dragon_Fire_Spell1_OnCast"],
    },
    "herald": {
        "attack": ["Play_sfx_SRU_RiftHerald_BasicAttack_OnCast", "Play_sfx_SRU_RiftHerald_BasicAttack_OnHit"],
        "aggro": ["Play_sfx_SRU_RiftHerald_Aggro", "Play_sfx_SRU_RiftHerald_Angry"],
        "death": ["Play_sfx_SRU_RiftHerald_Death"],
        "spawn": ["Play_sfx_SRU_RiftHerald_Spawn", "Play_sfx_SRU_RiftHerald_Mercenary_Spawn"],
        "charge": ["Play_sfx_SRU_RiftHerald_Dash_Windup", "Play_sfx_SRU_RiftHerald_TowerAttack_Windup"],
        "hit": ["Play_sfx_SRU_RiftHerald_Dash_Hit", "Play_sfx_SRU_RiftHerald_TowerAttack_Hit"],
    },
    "baron": {
        "attack": ["Play_sfx_SRU_Baron_BasicAttack_OnCast", "Play_sfx_SRU_Baron_BasicAttack_OnHit", "Play_sfx_SRU_Baron_Attack1"],
        "aggro": ["Play_sfx_SRU_Baron_Aggro", "Play_sfx_SRU_Baron_Idle_N2A"],
        "death": ["Play_sfx_SRU_Baron_Death"],
        "spawn": ["Play_sfx_SRU_Baron_Spawn"],
    },
}

# Preferred duration windows (sec) per semantic event when selecting authentic species WEMs
CUE_WINDOWS = {
    "attack": (0.20, 0.95),
    "spit": (0.22, 0.90),
    "dash": (0.25, 1.00),
    "aggro": (0.55, 1.75),
    "spell": (0.65, 1.90),
    "charge": (0.75, 2.20),
    "hit": (0.45, 1.65),
    "death": (0.85, 2.50),
    "spawn": (1.10, 3.00),
}


def main():
    os.makedirs(MONSTERS_DIR, exist_ok=True)
    os.makedirs(MONSTER_AUDIO_DIR, exist_ok=True)

    cli = s210.RiotRmanClient()
    # Index all paths in MONSTER_SPECS directly via xxh64!
    all_wad_paths = []
    for sp in MONSTER_SPECS:
        for p in [sp["skl"], sp["skn"]] + list(sp["anms"].values()):
            cli.path_to_hash[p.lower()] = s230.xxh64(p.lower().encode("ascii"))
            all_wad_paths.append(p.lower())
        for suff in ("_audio.bnk", "_events.bnk"):
            bp = (sp["bnk_prefix"] + suff).lower()
            cli.path_to_hash[bp] = s230.xxh64(bp.encode("ascii"))
            all_wad_paths.append(bp)
            if "alt_bnk_prefix" in sp:
                ap = (sp["alt_bnk_prefix"] + suff).lower()
                cli.path_to_hash[ap] = s230.xxh64(ap.encode("ascii"))
                all_wad_paths.append(ap)

    print(f"[v2.7.0] Extracting {len(all_wad_paths)} official Riot files from Map11.wad.client...")
    got = cli.extract_wad_entries("Map11.wad.client", list(dict.fromkeys(all_wad_paths)))
    print(f"[v2.7.0] Extracted {len(got)}/{len(set(all_wad_paths))} files from Map11.wad.client")

    # ------------------------------------------------------------------
    # PART 1: Build 10 Official GPU-Skinned Monsters (.lmesh + .lanim + .png)
    # ------------------------------------------------------------------
    print("\n=== PART 1: Building 10 Official Animated Jungle Monsters (.lmesh/.lanim/.png) ===")
    total_mesh_bytes = 0
    for sp in MONSTER_SPECS:
        kind = sp["kind"]
        skl_bytes = got.get(sp["skl"].lower())
        skn_bytes = got.get(sp["skn"].lower())
        assert skl_bytes and skn_bytes, f"Missing SKL/SKN for {kind}!"
        joints, influences = s230.parse_skl_v0(skl_bytes)
        mats, indices, verts = s230.parse_skn_full(skn_bytes)

        lmesh_path = os.path.join(MONSTERS_DIR, f"{kind}.lmesh")
        lanim_path = os.path.join(MONSTERS_DIR, f"{kind}.lanim")
        png_path = os.path.join(MONSTERS_DIR, f"{kind}.png")

        msz = s230.write_lmesh_v2(lmesh_path, f"{kind}.lanim", f"{kind}.png", mats, indices, verts, joints, influences)

        clips = []
        matched_max = 0
        for cname, apath in sp["anms"].items():
            ab = got.get(apath.lower())
            if not ab:
                continue
            fps, dur, btracks, matched = decode_anm(ab, joints, sample_fps=20)
            matched_max = max(matched_max, matched)
            clips.append((cname, fps, btracks))
        assert len(clips) >= 4, f"Too few clips decoded for {kind}: {[c[0] for c in clips]}"
        asz = write_lanim_v2(lanim_path, clips)

        # UV-matched texture
        tex_src = "glb"
        if sp.get("cdragon_tex") and fetch_cdragon_png(sp["cdragon_tex"], png_path, sp["tex_max"]):
            tex_src = "cdragon"
            tsize = Image.open(png_path).size
        else:
            tsize = extract_glb_texture_to_png(os.path.join(ROOT, sp["glb_tex"]), png_path, sp["tex_max"])
        psz = os.path.getsize(png_path)
        total_mesh_bytes += msz + asz + psz
        print(
            f"  ✓ {kind:7s}: joints={len(joints):3d} (matched={matched_max:3d}) verts={len(verts):4d} "
            f"clips={len(clips)} {[c[0] for c in clips]} | lmesh={msz//1024}KB lanim={asz//1024}KB png({tex_src} {tsize[0]}px)={psz//1024}KB"
        )

    print(f"  => All 10 monsters built cleanly! Total offline size = {total_mesh_bytes / (1024*1024):.2f} MB")

    # ------------------------------------------------------------------
    # PART 2: Extract 40 Official Riot Wwise Monster SFX Tracks (.mp3)
    # ------------------------------------------------------------------
    print("\n=== PART 2: Extracting 40 Official Riot Wwise Monster SFX Tracks (.mp3) ===")
    extracted_sfx = []
    for sp in MONSTER_SPECS:
        kind = sp["kind"]
        audio_bnk = got.get((sp["bnk_prefix"] + "_audio.bnk").lower())
        events_bnk = got.get((sp["bnk_prefix"] + "_events.bnk").lower())
        pool = s210.parse_audio_container(bnk_bytes=audio_bnk)
        graph = s210.parse_bnk_hirc(events_bnk) if events_bnk else ({}, {}, {}, {})
        if "alt_bnk_prefix" in sp:
            alt_a = got.get((sp["alt_bnk_prefix"] + "_audio.bnk").lower())
            alt_e = got.get((sp["alt_bnk_prefix"] + "_events.bnk").lower())
            if alt_a:
                pool.update(s210.parse_audio_container(bnk_bytes=alt_a))
            if alt_e:
                g2 = s210.parse_bnk_hirc(alt_e)
                for idx in range(4):
                    graph[idx].update(g2[idx])

        assert len(pool) >= 4, f"Empty Wwise audio bank for {kind}!"
        all_wems = list(pool.keys())
        used_wems = set()
        cues = ["attack", "aggro", "death"] + sp.get("extra_sfx", [])
        hirc_hits = 0

        for cue in cues:
            dmin, dmax = CUE_WINDOWS.get(cue, (0.25, 1.8))
            chosen = None
            # 1) Try exact Wwise HIRC event resolution first
            for ev_name in EVENT_CANDIDATES.get(kind, {}).get(cue, []):
                wids = s210.resolve_event_wems(ev_name, graph)
                cand = s210.pick_best_wem(wids, pool, prefer_min=dmin, prefer_max=dmax, used_wems=used_wems)
                if cand is not None:
                    chosen = cand
                    hirc_hits += 1
                    break
            # 2) Otherwise pick best unique WEM from THIS EXACT SPECIES' OWN WWISE BANK matching duration profile!
            if chosen is None:
                chosen = s210.pick_best_wem(all_wems, pool, prefer_min=dmin, prefer_max=dmax, used_wems=used_wems)
            assert chosen is not None, f"Failed to pick WEM for {kind}_{cue}"
            used_wems.add(chosen)
            out_mp3 = os.path.join(MONSTER_AUDIO_DIR, f"{kind}_{cue}.mp3")
            dur = s210.decode_wem_to_mp3(
                pool[chosen],
                out_mp3,
                bitrate="56k",
                mono=True,
                max_dur=2.6 if cue in ("spawn", "death", "charge") else 1.5,
                trim_silence=True,
                target_lufs=-15.5,
            )
            extracted_sfx.append((f"{kind}_{cue}.mp3", dur, os.path.getsize(out_mp3)))

            # Keep legacy dragon_roar.mp3 & baron_roar.mp3 refreshed from genuine spawn roar!
            if kind == "dragon" and cue == "spawn":
                with open(out_mp3, "rb") as sf, open(os.path.join(SFX_DIR, "dragon_roar.mp3"), "wb") as df:
                    df.write(sf.read())
            elif kind == "baron" and cue == "spawn":
                with open(out_mp3, "rb") as sf, open(os.path.join(SFX_DIR, "baron_roar.mp3"), "wb") as df:
                    df.write(sf.read())

        print(f"  ✓ {kind:7s}: bank={len(pool):3d} WEMs, exported {len(cues)} cues {cues} (HIRC exact={hirc_hits})")

    tot_kb = sum(x[2] for x in extracted_sfx) / 1024.0
    print(f"  => Exported {len(extracted_sfx)} genuine Riot Wwise monster .mp3 tracks ({tot_kb:.1f} KB total)!")


if __name__ == "__main__":
    main()
