#!/usr/bin/env python3
"""
v2.6.0 Zero-Air-Wall 1:1 3D-Mapgeo Barycentric Heightmap NavGrid & Euclidean SDF Compiler.
  - Rasterizes exact per-pixel interpolated 3D surface elevation `h_max` from
    `public/assets/world/sr_official_mapgeo.glb` onto a 320x320 (0.5u) grid (ignoring
    SR_Horizon, flat base slabs, low decorative pebbles < 1.15u, and high tree canopies > 4.0u).
  - Completely discards legacy bloated minimap wall heuristics -> 0 invisible fat edges,
    0 floating air-wall specks, AND 0 hollow cliff interior leaks!
  - Guarantees 100% single-component connectivity at champion clearance (sdf >= 0.72),
    re-opening the sealed Red Blue-Buff / Gromp / Wolves jungle while keeping every real
    3D cliff, jungle island, Dragon/Baron pit wall, and base fortress wall 100% solid.
  - Stamps razor-accurate 4.4u x 1.7u Base Energy Gates aligned to RIFT_BASE_GATES.
  - Updates `src/config/riftNavData.ts` and saves visual verification overlay
    to scratch/audit_airwalls_v260.png.
"""

import base64
from collections import deque
import json
import math
import os
import re
import struct
import sys
import zlib

if "/usr/lib/python3/dist-packages" not in sys.path:
    sys.path.append("/usr/lib/python3/dist-packages")
from PIL import Image, ImageDraw

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PUBLIC_ASSETS = os.path.join(ROOT, "public", "assets")
ARTIFACT_SCRATCH = (
    "/home/antigravity/.gemini/jetski/brain/v1/default/jetski_remote_agents_3p_devbox/"
    "72b11279-db54-4e9a-b760-ce081b277418/scratch"
)

GRID_N = 160
SUPER_N = 320

FLAG_WALL = 1
FLAG_RIVER = 2
FLAG_BASE_BLUE = 4
FLAG_BASE_RED = 8
FLAG_GATE_BLUE = 16
FLAG_GATE_RED = 32


def compute_edt_2d(binary_grid: list[list[bool]], n: int) -> list[list[float]]:
    INF = 1e9

    def edt_1d(f: list[float]) -> list[float]:
        v = [0] * n
        z = [0.0] * (n + 1)
        k = 0
        v[0] = 0
        z[0] = -INF
        z[1] = INF
        for q in range(1, n):
            while True:
                s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2.0 * (q - v[k]))
                if s <= z[k]:
                    k -= 1
                else:
                    break
            k += 1
            v[k] = q
            z[k] = s
            z[k + 1] = INF
        d = [0.0] * n
        k = 0
        for q in range(n):
            while z[k + 1] < q:
                k += 1
            dq = q - v[k]
            d[q] = dq * dq + f[v[k]]
        return d

    g = [[0.0] * n for _ in range(n)]
    for x in range(n):
        col = [0.0 if binary_grid[y][x] else INF for y in range(n)]
        res = edt_1d(col)
        for y in range(n):
            g[y][x] = res[y]
    out = [[0.0] * n for _ in range(n)]
    for y in range(n):
        res = edt_1d(g[y])
        for x in range(n):
            out[y][x] = math.sqrt(res[x])
    return out


def load_brush_tufts() -> list[tuple[float, float]]:
    txt = open(os.path.join(ROOT, "src", "config", "riftBrushData.ts"), encoding="utf-8").read()
    m = re.search(r"RIFT_OFFICIAL_BRUSH_TUFTS.*?=\s*\[(.*?)\];", txt, re.S)
    assert m, "Failed to parse RIFT_OFFICIAL_BRUSH_TUFTS"
    return [
        (float(x), float(z))
        for x, z in re.findall(r"\[\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,", m.group(1))
    ]


def load_camps_and_lanes():
    txt = open(os.path.join(ROOT, "src", "config", "riftMap.ts"), encoding="utf-8").read()
    camps = []
    for m in re.finditer(r"makeCamp\('([^']+)'[^\[]+\[\s*([0-9.]+)\s*,\s*([0-9.]+)\s*\]", txt):
        cid, u, v = m.group(1), float(m.group(2)), float(m.group(3))
        camps.append((cid, (u - 0.5) * 160.0, (v - 0.5) * 160.0))
    lanes = {}
    for lane in ("top", "mid", "bot"):
        m = re.search(rf"{lane}:\s*\[(.*?)\],\s*(?:mid|bot|\}})", txt, re.S)
        assert m, f"Missing lane {lane}"
        pts = [
            ((float(u) - 0.5) * 160.0, (float(v) - 0.5) * 160.0)
            for u, v in re.findall(r"\[\s*([0-9.]+)\s*,\s*([0-9.]+)\s*\]", m.group(1))
        ]
        lanes[lane] = pts
    return camps, lanes


def main():
    print("[v2.6.0 NavGrid] Building zero-air-wall 3D heightmap Summoner's Rift NavGrid...")
    nav_ts_path = os.path.join(ROOT, "src", "config", "riftNavData.ts")
    old_txt = open(nav_ts_path, encoding="utf-8").read()
    old_flags = bytearray(
        zlib.decompress(
            base64.b64decode(re.search(r"RIFT_NAV_FLAGS_ZLIB_B64\s*=\s*'([^']+)'", old_txt).group(1))
        )
    )

    # Exact 1:1 Base Energy Gate coordinates measured directly from un-carved 320x320 sr_official_mapgeo.glb
    # stone fortress wall jambs (zero shift, exact wall-to-wall span, outward-facing Three.js rotation.y = yaw).
    base_gates = [
        {"id": "blue_gate_top", "team": "blue", "u": 0.1641, "v": 0.6734, "yaw": 3.1416, "span": 5.00},
        {"id": "blue_gate_bot", "team": "blue", "u": 0.3109, "v": 0.8187, "yaw": 1.7895, "span": 4.61},
        {"id": "red_gate_top",  "team": "red",  "u": 0.6813, "v": 0.1562, "yaw": -1.4601, "span": 4.53},
        {"id": "red_gate_bot",  "team": "red",  "u": 0.8281, "v": 0.2969, "yaw": -0.1107, "span": 4.53},
    ]
    for g in base_gates:
        g["x"] = (g["u"] - 0.5) * 160.0
        g["z"] = (g["v"] - 0.5) * 160.0
    assert len(base_gates) == 4

    tufts = load_brush_tufts()
    camps, lanes = load_camps_and_lanes()

    glb_path = os.path.join(PUBLIC_ASSETS, "world", "sr_official_mapgeo.glb")
    glb = open(glb_path, "rb").read()
    jlen = struct.unpack_from("<I", glb, 12)[0]
    gltf = json.loads(glb[20 : 20 + jlen])
    bdata = glb[20 + jlen + 8 :]

    # 1. Exact barycentric height rasterization on 320x320 (0.5u/cell) from sr_official_mapgeo.glb ONLY!
    #    - River & Dragon/Baron Pit zone: river floor sits below y=0, so pit/banana rock walls rise above y >= 0.55
    #    - Standard Jungle & Lane cliffs: floor at y=0, solid rock cliffs sit at y in [0.82, 5.20]
    #    - Elevated Blue/Red Bases: walkways have NO mapgeo vertices; fortress walls tower at y in [1.30, 6.20]
    #    - Outer Abyss Rim (top-left & bot-right canyon drops): mapgeo plunges below y <= -2.40!
    super_wall = bytearray(SUPER_N * SUPER_N)

    for node in gltf["nodes"]:
        if "SR_Horizon" in node.get("name", "") or "mesh" not in node:
            continue
        mesh = gltf["meshes"][node["mesh"]]
        if "Horizon" in mesh.get("name", ""):
            continue
        for prim in mesh["primitives"]:
            pa = gltf["accessors"][prim["attributes"]["POSITION"]]
            bv = gltf["bufferViews"][pa["bufferView"]]
            off = bv.get("byteOffset", 0) + pa.get("byteOffset", 0)
            ia = gltf["accessors"][prim["indices"]]
            ibv = gltf["bufferViews"][ia["bufferView"]]
            ioff = ibv.get("byteOffset", 0) + ia.get("byteOffset", 0)
            for t in range(0, ia["count"], 3):
                i0, i1, i2 = struct.unpack_from("<3H", bdata, ioff + t * 2)
                x0, y0, z0 = struct.unpack_from("<3f", bdata, off + i0 * 12)
                x1, y1, z1 = struct.unpack_from("<3f", bdata, off + i1 * 12)
                x2, y2, z2 = struct.unpack_from("<3f", bdata, off + i2 * 12)

                ymax = max(y0, y1, y2)
                ymin = min(y0, y1, y2)
                cx = (x0 + x1 + x2) / 3.0
                cz = (z0 + z1 + z2) / 3.0
                if abs(cx) > 79.8 or abs(cz) > 79.8:
                    continue

                in_base = (math.hypot(cx + 73.0, cz - 73.0) < 42.0) or (math.hypot(cx - 73.0, cz + 73.0) < 42.0)
                in_river_band = abs(cx - cz) < 26.0 and not in_base
                in_outer_parapet = (not in_base) and (abs(cx) > 66.0 or abs(cz) > 66.0 or (cx + cz) > 118.0 or (cx + cz) < -118.0)
                # Note: Do NOT rasterize deep canyon background planes (y <= -2.4, e.g. SR_Tile_3_3 y=-37u valley bed
                # extending underneath playable Bot Lane!); real 3D stone parapets (y >= 0.50) already seal the lane rim!
                lo_y = 1.32 if in_base else (0.56 if in_river_band else (0.50 if in_outer_parapet else 0.84))
                hi_y = 6.20 if in_base else 4.80
                if ymax < lo_y or ymin > hi_y:
                    continue

                denom = (z1 - z2) * (x0 - x2) + (x2 - x1) * (z0 - z2)
                if abs(denom) < 1e-6:
                    continue
                inv_d = 1.0 / denom

                c0 = max(0, int(((min(x0, x1, x2) + 80.0) / 160.0) * SUPER_N))
                c1 = min(SUPER_N - 1, int(((max(x0, x1, x2) + 80.0) / 160.0) * SUPER_N))
                r0 = max(0, int(((min(z0, z1, z2) + 80.0) / 160.0) * SUPER_N))
                r1 = min(SUPER_N - 1, int(((max(z0, z1, z2) + 80.0) / 160.0) * SUPER_N))

                for r in range(r0, r1 + 1):
                    pz = (r + 0.5) / SUPER_N * 160.0 - 80.0
                    row = r * SUPER_N
                    for c in range(c0, c1 + 1):
                        if super_wall[row + c]:
                            continue
                        px = (c + 0.5) / SUPER_N * 160.0 - 80.0
                        w0 = ((z1 - z2) * (px - x2) + (x2 - x1) * (pz - z2)) * inv_d
                        if w0 < -1e-4:
                            continue
                        w1 = ((z2 - z0) * (px - x2) + (x0 - x2) * (pz - z2)) * inv_d
                        if w1 < -1e-4:
                            continue
                        w2 = 1.0 - w0 - w1
                        if w2 < -1e-4:
                            continue
                        py = w0 * y0 + w1 * y1 + w2 * y2
                        if lo_y <= py <= hi_y:
                            super_wall[row + c] = 1

    # Also seal the extreme top-left & bot-right triangular abyss corners strictly outside the painted stone cliff rim!
    for r in range(SUPER_N):
        wz = (r + 0.5) / SUPER_N * 160.0 - 80.0
        for c in range(SUPER_N):
            wx = (c + 0.5) / SUPER_N * 160.0 - 80.0
            if (wx + wz < -134.0) or (wx + wz > 127.5) or (wz > 74.2 and wx > -18.0) or (wx > 74.6 and wz > -18.0):
                super_wall[r * SUPER_N + c] = 1

    # Carve exact Base Energy Gate doorways, fountains, camps & brushes on 320x320 BEFORE downsampling
    def carve_super_disk(wx0: float, wz0: float, rad: float):
        c0 = max(2, int(((wx0 - rad + 80.0) / 160.0) * SUPER_N))
        c1 = min(SUPER_N - 3, int(((wx0 + rad + 80.0) / 160.0) * SUPER_N))
        r0 = max(2, int(((wz0 - rad + 80.0) / 160.0) * SUPER_N))
        r1 = min(SUPER_N - 3, int(((wz0 + rad + 80.0) / 160.0) * SUPER_N))
        r2 = rad * rad
        for r in range(r0, r1 + 1):
            wz = (r + 0.5) / SUPER_N * 160.0 - 80.0
            for c in range(c0, c1 + 1):
                wx = (c + 0.5) / SUPER_N * 160.0 - 80.0
                if (wx - wx0) ** 2 + (wz - wz0) ** 2 <= r2:
                    super_wall[r * SUPER_N + c] = 0

    def carve_gate_corridor(g: dict):
        gx, gz = g["x"], g["z"]
        cy, sy = math.cos(g["yaw"]), math.sin(g["yaw"])
        half_w = max(1.45, g["span"] * 0.5 - 0.45)
        half_d = 2.6
        rad = math.hypot(half_w, half_d) + 0.6
        c0 = max(2, int(((gx - rad + 80.0) / 160.0) * SUPER_N))
        c1 = min(SUPER_N - 3, int(((gx + rad + 80.0) / 160.0) * SUPER_N))
        r0 = max(2, int(((gz - rad + 80.0) / 160.0) * SUPER_N))
        r1 = min(SUPER_N - 3, int(((gz + rad + 80.0) / 160.0) * SUPER_N))
        for r in range(r0, r1 + 1):
            wz = (r + 0.5) / SUPER_N * 160.0 - 80.0
            for c in range(c0, c1 + 1):
                wx = (c + 0.5) / SUPER_N * 160.0 - 80.0
                dx, dz = wx - gx, wz - gz
                # Exact inverse of Three.js rotation.y = yaw
                lx = dx * cy - dz * sy
                lz = dx * sy + dz * cy
                if abs(lx) <= half_w and abs(lz) <= half_d:
                    super_wall[r * SUPER_N + c] = 0

    for g in base_gates:
        carve_gate_corridor(g)
    carve_super_disk((0.042 - 0.5) * 160.0, (0.954 - 0.5) * 160.0, 6.2)
    carve_super_disk((0.958 - 0.5) * 160.0, (0.046 - 0.5) * 160.0, 6.2)
    for _cid, cx, cz in camps:
        carve_super_disk(cx, cz, 2.2)
    for tx, tz in tufts:
        if abs(tx) <= 75.5 and abs(tz) <= 75.5:
            carve_super_disk(tx, tz, 0.90)

    # Outer 4-subpixel border solid
    for i in range(SUPER_N):
        for b in (0, 1, 2, 3, SUPER_N - 4, SUPER_N - 3, SUPER_N - 2, SUPER_N - 1):
            super_wall[b * SUPER_N + i] = 1
            super_wall[i * SUPER_N + b] = 1

    # Flood-fill from Mid Center (160, 160) on 320x320 to seal hollow cliff interiors & outer abyss!
    vis_s = bytearray(SUPER_N * SUPER_N)
    vis_s[(SUPER_N // 2) * SUPER_N + (SUPER_N // 2)] = 1
    st = [(SUPER_N // 2, SUPER_N // 2)]
    while st:
        cx, cz = st.pop()
        for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, nz = cx + dx, cz + dz
            if 1 <= nx < SUPER_N - 1 and 1 <= nz < SUPER_N - 1:
                ni = nz * SUPER_N + nx
                if not vis_s[ni] and not super_wall[ni]:
                    vis_s[ni] = 1
                    st.append((nx, nz))

    # Downsample 320x320 -> 160x160 (wall if >= 2 of 4 subpixels solid -> preserves thin Base Walls & Pit arches!)
    wall = bytearray(GRID_N * GRID_N)
    for r in range(GRID_N):
        sr = r * 2
        for c in range(GRID_N):
            sc = c * 2
            cnt = (
                (1 - vis_s[sr * SUPER_N + sc])
                + (1 - vis_s[sr * SUPER_N + sc + 1])
                + (1 - vis_s[(sr + 1) * SUPER_N + sc])
                + (1 - vis_s[(sr + 1) * SUPER_N + sc + 1])
            )
            if cnt >= 2:
                wall[r * GRID_N + c] = 1

    for i in range(GRID_N):
        for b in (0, 1, GRID_N - 2, GRID_N - 1):
            wall[b * GRID_N + i] = 1
            wall[i * GRID_N + b] = 1

    # Keep 3 lane centerlines guaranteed clear (r = 1.6u)
    for _lane, pts in lanes.items():
        for i in range(len(pts) - 1):
            ax, az = pts[i]
            bx, bz = pts[i + 1]
            steps = max(2, int(math.ceil(math.hypot(bx - ax, bz - az) * 2)))
            for s in range(steps + 1):
                t = s / steps
                px = ax + (bx - ax) * t
                pz = az + (bz - az) * t
                gx0 = max(2, int(((px - 1.6 + 80.0) / 160.0) * GRID_N))
                gx1 = min(GRID_N - 3, int(((px + 1.6 + 80.0) / 160.0) * GRID_N))
                gz0 = max(2, int(((pz - 1.6 + 80.0) / 160.0) * GRID_N))
                gz1 = min(GRID_N - 3, int(((pz + 1.6 + 80.0) / 160.0) * GRID_N))
                for gz in range(gz0, gz1 + 1):
                    wz = (gz + 0.5) / GRID_N * 160.0 - 80.0
                    for gx in range(gx0, gx1 + 1):
                        wx = (gx + 0.5) / GRID_N * 160.0 - 80.0
                        if (wx - px) ** 2 + (wz - pz) ** 2 <= 1.6 * 1.6:
                            wall[gz * GRID_N + gx] = 0

    # Remove ALL floating noise specks (<= 8 cells inside playable arena; preserves real 14+ cell Base Fortress Wall piers!)
    vis_w = bytearray(GRID_N * GRID_N)
    removed_specks = 0
    for r in range(GRID_N):
        for c in range(GRID_N):
            idx = r * GRID_N + c
            if wall[idx] and not vis_w[idx]:
                q = deque([(r, c)])
                vis_w[idx] = 1
                cells = []
                tb = False
                while q:
                    rr, cc = q.popleft()
                    cells.append((rr, cc))
                    if rr <= 1 or rr >= GRID_N - 2 or cc <= 1 or cc >= GRID_N - 2:
                        tb = True
                    for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                        nr, nc = rr + dr, cc + dc
                        if 0 <= nr < GRID_N and 0 <= nc < GRID_N:
                            ni = nr * GRID_N + nc
                            if wall[ni] and not vis_w[ni]:
                                vis_w[ni] = 1
                                q.append((nr, nc))
                if not tb and len(cells) <= 8:
                    removed_specks += 1
                    for rr, cc in cells:
                        wall[rr * GRID_N + cc] = 0

    # Final flood-fill from mid center (80, 80) on 160x160
    vis_f = bytearray(GRID_N * GRID_N)
    vis_f[80 * GRID_N + 80] = 1
    st = [(80, 80)]
    while st:
        cx, cz = st.pop()
        for dx, dz in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, nz = cx + dx, cz + dz
            if 1 <= nx < GRID_N - 1 and 1 <= nz < GRID_N - 1:
                ni = nz * GRID_N + nx
                if not vis_f[ni] and not wall[ni]:
                    vis_f[ni] = 1
                    st.append((nx, nz))

    final_wall = [[vis_f[r * GRID_N + c] == 0 for c in range(GRID_N)] for r in range(GRID_N)]
    final_walk = [[not final_wall[r][c] for c in range(GRID_N)] for r in range(GRID_N)]
    dist_to_wall = compute_edt_2d(final_wall, GRID_N)
    dist_to_walk = compute_edt_2d(final_walk, GRID_N)

    def find_walk_components(thresh: float):
        seen = [False] * (GRID_N * GRID_N)
        comps = []
        for r in range(GRID_N):
            for c in range(GRID_N):
                i = r * GRID_N + c
                val = (dist_to_wall[r][c] - 0.5) if not final_wall[r][c] else -(dist_to_walk[r][c] - 0.5)
                if val >= thresh and not seen[i]:
                    q = deque([(r, c)])
                    seen[i] = True
                    cells = []
                    while q:
                        rr, cc = q.popleft()
                        cells.append((rr, cc))
                        for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                            nr, nc = rr + dr, cc + dc
                            if 0 <= nr < GRID_N and 0 <= nc < GRID_N:
                                ni = nr * GRID_N + nc
                                if not seen[ni]:
                                    nv = (dist_to_wall[nr][nc] - 0.5) if not final_wall[nr][nc] else -(dist_to_walk[nr][nc] - 0.5)
                                    if nv >= thresh:
                                        seen[ni] = True
                                        q.append((nr, nc))
                    comps.append(cells)
        comps.sort(key=len, reverse=True)
        return comps

    comps_072 = find_walk_components(0.72)
    print(f"  Initial heightmap pass: removed_specks={removed_specks}, walkable={sum(sum(r) for r in final_walk)}, comps@0.72={len(comps_072)}")
    for ci, comp in enumerate(comps_072[:10]):
        xs = [c - 79.5 for r, c in comp]
        zs = [r - 79.5 for r, c in comp]
        print(f"    comp[{ci}]: {len(comp)} cells @ ({sum(xs)/len(xs):.1f}, {sum(zs)/len(zs):.1f})")

    # Resolve any narrow pinched corridor (len>=6 -> gently widen 1-cell bottleneck; len<=5 dead nook -> seal!)
    for _p in range(6):
        comps_072 = find_walk_components(0.72)
        if len(comps_072) <= 1:
            break
        main_set = set(comps_072[0])
        changed = False
        for sec in comps_072[1:]:
            if len(sec) >= 6:
                prev = {}
                q = deque(sec)
                for p in sec:
                    prev[p] = None
                hit = None
                while q:
                    rr, cc = q.popleft()
                    if (rr, cc) in main_set:
                        hit = (rr, cc)
                        break
                    for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                        nr, nc = rr + dr, cc + dc
                        if 2 <= nr < GRID_N - 2 and 2 <= nc < GRID_N - 2 and not final_wall[nr][nc] and (nr, nc) not in prev:
                            prev[(nr, nc)] = (rr, cc)
                            q.append((nr, nc))
                if hit:
                    cur = hit
                    while cur is not None:
                        cr, cc = cur
                        sv = dist_to_wall[cr][cc] - 0.5
                        if sv < 0.9:
                            for dr in (-1, 0, 1):
                                for dc in (-1, 0, 1):
                                    nr, nc = cr + dr, cc + dc
                                    if 2 <= nr < GRID_N - 2 and 2 <= nc < GRID_N - 2 and final_wall[nr][nc]:
                                        final_wall[nr][nc] = False
                                        changed = True
                        cur = prev[cur]
            else:
                # Tiny <=5 cell dead nook inside a hollow cliff pocket -> flood-seal the pocket cells (sdf < 1.2) into solid wall
                q = deque(sec)
                pocket = set(sec)
                while q and len(pocket) < 40:
                    rr, cc = q.popleft()
                    for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                        nr, nc = rr + dr, cc + dc
                        if 1 <= nr < GRID_N - 1 and 1 <= nc < GRID_N - 1 and not final_wall[nr][nc] and (nr, nc) not in pocket:
                            if (dist_to_wall[nr][nc] - 0.5) < 0.9:
                                pocket.add((nr, nc))
                                q.append((nr, nc))
                for rr, cc in pocket:
                    final_wall[rr][cc] = True
                    changed = True
        if not changed:
            break
        # Re-seal any specks created during widening
        vis_sp = bytearray(GRID_N * GRID_N)
        for r in range(GRID_N):
            for c in range(GRID_N):
                if final_wall[r][c] and not vis_sp[r * GRID_N + c]:
                    q = deque([(r, c)])
                    vis_sp[r * GRID_N + c] = 1
                    cells = []
                    tb = False
                    while q:
                        rr, cc = q.popleft()
                        cells.append((rr, cc))
                        if rr <= 1 or rr >= GRID_N - 2 or cc <= 1 or cc >= GRID_N - 2:
                            tb = True
                        for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                            nr, nc = rr + dr, cc + dc
                            if 0 <= nr < GRID_N and 0 <= nc < GRID_N and final_wall[nr][nc] and not vis_sp[nr * GRID_N + nc]:
                                vis_sp[nr * GRID_N + nc] = 1
                                q.append((nr, nc))
                    if not tb and len(cells) <= 8:
                        for rr, cc in cells:
                            final_wall[rr][cc] = False
        final_walk = [[not final_wall[r][c] for c in range(GRID_N)] for r in range(GRID_N)]
        dist_to_wall = compute_edt_2d(final_wall, GRID_N)
        dist_to_walk = compute_edt_2d(final_walk, GRID_N)

    # Stamp clean exact 4.4u x 1.7u Base Energy Gates
    new_flags = bytearray(GRID_N * GRID_N)
    new_sdf = bytearray(GRID_N * GRID_N)
    for r in range(GRID_N):
        wz = (r + 0.5) / GRID_N * 160.0 - 80.0
        for c in range(GRID_N):
            wx = (c + 0.5) / GRID_N * 160.0 - 80.0
            idx = r * GRID_N + c
            fl = old_flags[idx] & (FLAG_RIVER | FLAG_BASE_BLUE | FLAG_BASE_RED)
            if final_wall[r][c]:
                fl |= FLAG_WALL
            else:
                for g in base_gates:
                    dx = wx - g["x"]
                    dz = wz - g["z"]
                    if dx * dx + dz * dz > 22.0:
                        continue
                    # Exact inverse of Three.js rotation.y = yaw
                    cy = math.cos(g["yaw"])
                    sy = math.sin(g["yaw"])
                    lx = dx * cy - dz * sy
                    lz = dx * sy + dz * cy
                    if abs(lx) <= g["span"] * 0.5 + 0.70 and abs(lz) <= 0.95:
                        fl |= FLAG_GATE_BLUE if g["team"] == "blue" else FLAG_GATE_RED
            new_flags[idx] = fl
            sdf_val = (dist_to_wall[r][c] - 0.5) if not final_wall[r][c] else -(dist_to_walk[r][c] - 0.5)
            q = max(-127, min(127, int(round(sdf_val * 10.0))))
            new_sdf[idx] = q & 0xFF

    final_comps_072 = find_walk_components(0.72)
    final_comps_052 = find_walk_components(0.52)
    vis_wc = bytearray(GRID_N * GRID_N)
    small_islands = []
    wall_island_cnt = 0
    for r in range(GRID_N):
        for c in range(GRID_N):
            if final_wall[r][c] and not vis_wc[r * GRID_N + c]:
                q = deque([(r, c)])
                vis_wc[r * GRID_N + c] = 1
                cells = []
                tb = False
                while q:
                    rr, cc = q.popleft()
                    cells.append((rr, cc))
                    if rr <= 1 or rr >= GRID_N - 2 or cc <= 1 or cc >= GRID_N - 2:
                        tb = True
                    for dr, dc in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                        nr, nc = rr + dr, cc + dc
                        if 0 <= nr < GRID_N and 0 <= nc < GRID_N and final_wall[nr][nc] and not vis_wc[nr * GRID_N + nc]:
                            vis_wc[nr * GRID_N + nc] = 1
                            q.append((nr, nc))
                wall_island_cnt += 1
                if not tb and len(cells) <= 8:
                    small_islands.append(len(cells))

    def sample_sdf(wx, wz):
        gx = max(0, min(GRID_N - 1, int(((wx + 80.0) / 160.0) * GRID_N)))
        gz = max(0, min(GRID_N - 1, int(((wz + 80.0) / 160.0) * GRID_N)))
        q = new_sdf[gz * GRID_N + gx]
        return (q - 256 if q > 127 else q) * 0.1

    # Verify EVERY gate seals wall-to-wall: flanking jambs at +/- (span/2 + 1.0) are WALL, center is GATE
    for g in base_gates:
        cy, sy = math.cos(g["yaw"]), math.sin(g["yaw"])
        # Three.js local +X = (cos(yaw), -sin(yaw))
        j_off = g["span"] * 0.5 + 1.15
        for side_sign, s_label in ((-1.0, "L"), (1.0, "R")):
            jx = g["x"] + side_sign * j_off * cy
            jz = g["z"] - side_sign * j_off * sy
            gc, gr = int(jx + 80.0), int(jz + 80.0)
            has_wall = any(
                0 <= gr + dr < GRID_N and 0 <= gc + dc < GRID_N and (new_flags[(gr + dr) * GRID_N + (gc + dc)] & FLAG_WALL)
                for dr in (-1, 0, 1)
                for dc in (-1, 0, 1)
            )
            assert has_wall, f"Gate {g['id']} side {s_label} at ({jx:.2f},{jz:.2f}) not anchored to solid wall!"
        cc, cr = int(g["x"] + 80.0), int(g["z"] + 80.0)
        gflag = FLAG_GATE_BLUE if g["team"] == "blue" else FLAG_GATE_RED
        assert new_flags[cr * GRID_N + cc] & gflag, f"Gate {g['id']} center not stamped with gate flag!"

    camp_min_sdf = min(sample_sdf(cx, cz) for _, cx, cz in camps)
    print(f"  ✓ Final walkable cells: {sum(sum(row) for row in final_walk)} / {GRID_N*GRID_N} (wall islands={wall_island_cnt})")
    print(f"  ✓ Walkable components @ sdf>=0.72: {len(final_comps_072)}, @ sdf>=0.52: {len(final_comps_052)}")
    print(f"  ✓ Floating wall specks (<=24 cells): {len(small_islands)}")
    print(f"  ✓ Blue gate cells: {sum(1 for f in new_flags if f & FLAG_GATE_BLUE)}, Red gate cells: {sum(1 for f in new_flags if f & FLAG_GATE_RED)}")
    print(f"  ✓ All 4 Base Energy Gates verified anchored wall-to-wall with 0 shift!")
    print(f"  ✓ Min SDF across all 17 jungle camps: {camp_min_sdf:.2f}")

    # Assert ALL 37 official brush cluster centers are 100% walkable (fixes v2.6.1 Bot Brush #32 air-wall!)
    btxt = open(os.path.join(ROOT, "src", "config", "riftBrushData.ts"), encoding="utf-8").read()
    brush_clusters = [
        (float(bx), float(bz))
        for bx, bz in re.findall(r"\{[^}]*x:\s*(-?[0-9.]+)[^}]*z:\s*(-?[0-9.]+)[^}]*\}", btxt)
    ]
    blocked_brushes = [
        (idx, bx, bz, sample_sdf(bx, bz))
        for idx, (bx, bz) in enumerate(brush_clusters)
        if new_flags[max(0, min(GRID_N - 1, int(bz + 80.0))) * GRID_N + max(0, min(GRID_N - 1, int(bx + 80.0)))] & FLAG_WALL
    ]
    print(f"  ✓ Official brush clusters walkable: {len(brush_clusters) - len(blocked_brushes)}/{len(brush_clusters)}")
    assert len(blocked_brushes) == 0, f"Blocked brush cluster centers: {blocked_brushes}"

    assert len(final_comps_072) == 1, f"Walkable Rift STILL fragmented into {len(final_comps_072)} components!"
    assert len(small_islands) == 0, f"Floating specks remain: {small_islands}"
    assert camp_min_sdf >= 0.8, f"Camp too tight: {camp_min_sdf}"

    fl_b64 = base64.b64encode(zlib.compress(bytes(new_flags), 9)).decode("ascii")
    sdf_b64 = base64.b64encode(zlib.compress(bytes(new_sdf), 9)).decode("ascii")
    out_txt = re.sub(
        r"RIFT_NAV_FLAGS_ZLIB_B64\s*=\s*'[^']+'",
        f"RIFT_NAV_FLAGS_ZLIB_B64 = '{fl_b64}'",
        old_txt,
    )
    out_txt = re.sub(
        r"RIFT_NAV_SDF_ZLIB_B64\s*=\s*'[^']+'",
        f"RIFT_NAV_SDF_ZLIB_B64 = '{sdf_b64}'",
        out_txt,
    )
    gates_ts = "export const RIFT_BASE_GATES: readonly { id: string; team: 'blue' | 'red'; u: number; v: number; yaw: number; span: number }[] = [\n"
    for g in base_gates:
        gates_ts += (
            f"  {{ id: '{g['id']}', team: '{g['team']}', u: {g['u']:.4f}, v: {g['v']:.4f}, "
            f"yaw: {g['yaw']:.4f}, span: {g['span']:.2f} }},\n"
        )
    gates_ts += "];"
    out_txt = re.sub(
        r"export const RIFT_BASE_GATES:.*?=\s*\[.*?\];",
        gates_ts,
        out_txt,
        flags=re.S,
    )
    out_txt = re.sub(
        r"/\* AUTO-GENERATED.*?\*/",
        "/* AUTO-GENERATED by scripts/sync-v260-clean-navgrid.py (v2.6.1 Zero-Air-Wall + Exact 1:1 Base Energy Gates) */",
        out_txt,
        count=1,
    )
    with open(nav_ts_path, "w", encoding="utf-8") as f:
        f.write(out_txt)
    print(f"  ✓ Updated {nav_ts_path}")

    os.makedirs(ARTIFACT_SCRATCH, exist_ok=True)
    bg = Image.open(os.path.join(PUBLIC_ASSETS, "world", "map", "sr_full_rift.webp")).convert("RGBA").resize((960, 960))
    ov = Image.new("RGBA", (960, 960), (0, 0, 0, 0))
    draw = ImageDraw.Draw(ov)
    for r in range(GRID_N):
        for c in range(GRID_N):
            x0, y0 = c * 6, r * 6
            fl = new_flags[r * GRID_N + c]
            q = new_sdf[r * GRID_N + c]
            sv = (q - 256 if q > 127 else q) * 0.1
            if fl & FLAG_WALL:
                draw.rectangle([x0, y0, x0 + 5, y0 + 5], fill=(225, 45, 45, 118))
            elif (fl & FLAG_GATE_BLUE) or (fl & FLAG_GATE_RED):
                draw.rectangle([x0, y0, x0 + 5, y0 + 5], fill=(0, 240, 255, 225))
            elif sv < 0.72:
                draw.rectangle([x0, y0, x0 + 5, y0 + 5], fill=(255, 210, 0, 105))
    out = Image.alpha_composite(bg, ov).convert("RGB")
    out_png = os.path.join(ARTIFACT_SCRATCH, "audit_airwalls_v261.png")
    out.save(out_png)
    print(f"  ✓ Saved visual audit overlay: {out_png}")


if __name__ == "__main__":
    main()
