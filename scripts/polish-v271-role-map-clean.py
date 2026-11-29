#!/usr/bin/env python3
"""
v2.7.1 Clean 3D Rift Map Pipeline (Pure Python + Pillow, zero numpy/cv2).

1. Reads public/assets/ui/client/pos_map_south.png (512x288, preserved intact).
2. Removes the static vertical blue light beam above the Blue Nexus (x~149.5, y in 0..174)
   using a 4-pass diagonal-parapet-preserving algorithm (slope dy/dx = -3.65) that keeps
   the Baron Lane stone parapet wall and the natural Blue Nexus base crystal glow intact.
3. Upscales 2x via Lanczos to 1024x576 + subtle UnsharpMask and writes
   public/assets/ui/client/pos_map_south_clean.webp (< 100 KB).
4. Runs pixel self-assertions (beam removed, base crystal glow intact, dimensions & size).
5. Regenerates compact sorted public/assets/local-manifest.json at version v2.7.1.
"""

from __future__ import annotations

import datetime
import json
import math
import os
from pathlib import Path
from PIL import Image, ImageFilter

REPO_ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = REPO_ROOT / "public" / "assets"
SRC_MAP = ASSETS_DIR / "ui" / "client" / "pos_map_south.png"
OUT_MAP = ASSETS_DIR / "ui" / "client" / "pos_map_south_clean.webp"
MANIFEST_PATH = ASSETS_DIR / "local-manifest.json"


def smoothstep(edge0: float, edge1: float, x: float) -> float:
    if edge1 == edge0:
        return 0.0 if x < edge0 else 1.0
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


def lerp_rgb(a: tuple[float, float, float], b: tuple[float, float, float], t: float) -> tuple[float, float, float]:
    return (
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    )


def rgb_dist(a: tuple[float, float, float], b: tuple[float, float, float]) -> float:
    dr = a[0] - b[0]
    dg = a[1] - b[1]
    db = a[2] - b[2]
    return math.sqrt(dr * dr + dg * dg + db * db)


def sample_bilinear(buf: list[list[tuple[float, float, float]]], w: int, h: int, fx: float, fy: float) -> tuple[float, float, float]:
    fx = max(0.0, min(float(w - 1), fx))
    fy = max(0.0, min(float(h - 1), fy))
    x0 = int(math.floor(fx))
    y0 = int(math.floor(fy))
    x1 = min(w - 1, x0 + 1)
    y1 = min(h - 1, y0 + 1)
    tx = fx - x0
    ty = fy - y0
    c00 = buf[y0][x0]
    c10 = buf[y0][x1]
    c01 = buf[y1][x0]
    c11 = buf[y1][x1]
    top = lerp_rgb(c00, c10, tx)
    bot = lerp_rgb(c01, c11, tx)
    return lerp_rgb(top, bot, ty)


def avg_rgb(cols: list[tuple[float, float, float]]) -> tuple[float, float, float]:
    n = float(len(cols))
    return (
        sum(c[0] for c in cols) / n,
        sum(c[1] for c in cols) / n,
        sum(c[2] for c in cols) / n,
    )


def luminance(rgb: tuple[float, float, float]) -> float:
    return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]


def clean_static_beam(src_img: Image.Image) -> Image.Image:
    im = src_img.convert("RGB")
    w, h = im.size
    assert (w, h) == (512, 288), f"Expected 512x288 source map, got {(w, h)}"

    pix = im.load()
    buf: list[list[tuple[float, float, float]]] = [
        [(float(pix[x, y][0]), float(pix[x, y][1]), float(pix[x, y][2])) for x in range(w)]
        for y in range(h)
    ]

    # ------------------------------------------------------------------
    # Pass 1: Top sky atmospheric bloom attenuation (y in 0..42, x in 120..180)
    # ------------------------------------------------------------------
    pass1 = [row[:] for row in buf]
    for y in range(0, 43):
        v_decay = 1.0 - smoothstep(0.0, 42.0, float(y))
        left_sky = avg_rgb([buf[y][x] for x in range(114, 120)])
        right_sky = avg_rgb([buf[y][x] for x in range(181, 187)])
        for x in range(120, 181):
            u = (x - 120.0) / 60.0
            target = lerp_rgb(left_sky, right_sky, u)
            bell = math.sin(math.pi * u) ** 1.3
            alpha = min(0.78, 0.78 * v_decay * bell)
            cur = buf[y][x]
            clamped = (min(cur[0], target[0]), min(cur[1], target[1]), min(cur[2], target[2]))
            pass1[y][x] = lerp_rgb(cur, clamped, alpha)

    # ------------------------------------------------------------------
    # Pass 2: Wall-preserving surgical vertical beam removal (y in 0..174)
    # ------------------------------------------------------------------
    pass2 = [row[:] for row in pass1]
    cx = 149.5
    slope_dydx = -3.65  # Diagonal Baron Lane outer stone parapet wall tangent

    # Unit tangent step along wall (dx, dy)
    t_norm = math.hypot(1.0, slope_dydx)
    t_dx = 1.0 / t_norm
    t_dy = slope_dydx / t_norm

    for y in range(0, 175):
        base_fade = 1.0 - smoothstep(162.0, 174.5, float(y))
        # Continuously transition core width from sky shaft (9.5px) -> parapet (4.6px) -> crystal flare (7.6px)
        sky_to_wall = smoothstep(70.0, 86.0, float(y))
        core_w = 9.5 * (1.0 - sky_to_wall) + (4.6 + 3.0 * smoothstep(132.0, 168.0, float(y))) * sky_to_wall
        lx = cx - core_w - 2.0
        rx = cx + core_w + 2.0
        left_h = avg_rgb([
            sample_bilinear(pass1, w, h, lx - 1.5, float(y)),
            sample_bilinear(pass1, w, h, lx - 0.5, float(y)),
        ])
        right_h = avg_rgb([
            sample_bilinear(pass1, w, h, rx + 0.5, float(y)),
            sample_bilinear(pass1, w, h, rx + 1.5, float(y)),
        ])
        h_diff = rgb_dist(left_h, right_h)

        # Smooth vertical window where the diagonal Baron parapet crosses the beam
        wall_y_gate = smoothstep(82.0, 90.0, float(y)) * (1.0 - smoothstep(158.0, 168.0, float(y)))
        x_lo_esc = cx - core_w - 2.5
        x_hi_esc = cx + core_w + 2.5

        for x in range(132, 168):
            dist = abs(float(x) - cx)
            m = (1.0 - smoothstep(core_w - 1.6, core_w + 2.6, dist)) * base_fade
            if m <= 1e-4:
                continue

            u_h = max(0.0, min(1.0, (float(x) - lx) / (rx - lx)))
            interp_h = lerp_rgb(left_h, right_h, u_h)
            interp = interp_h

            if wall_y_gate > 1e-3:
                # Escape beam along diagonal parapet tangent (slope_dydx = -3.65)
                dx_hi = max(0.0, x_hi_esc - float(x))
                y_hi = max(76.0, min(166.0, float(y) + dx_hi * slope_dydx))
                dx_lo = min(0.0, x_lo_esc - float(x))
                y_lo = max(82.0, min(167.0, float(y) + dx_lo * slope_dydx))

                col_hi = avg_rgb([
                    sample_bilinear(pass1, w, h, x_hi_esc + s * t_dx, y_hi + s * t_dy)
                    for s in (-1.2, 0.0, 1.2)
                ])
                col_lo = avg_rgb([
                    sample_bilinear(pass1, w, h, x_lo_esc + s * t_dx, y_lo + s * t_dy)
                    for s in (-1.2, 0.0, 1.2)
                ])
                d_diff = rgb_dist(col_lo, col_hi)
                if h_diff > d_diff + 10.0:
                    wall_w = min(0.92, (h_diff - d_diff) / 88.0) * wall_y_gate
                    u_d = max(0.0, min(1.0, (float(x) - x_lo_esc) / (x_hi_esc - x_lo_esc)))
                    interp_d = lerp_rgb(col_lo, col_hi, u_d)
                    interp = lerp_rgb(interp_h, interp_d, wall_w)

            cur = pass1[y][x]
            if dist > core_w - 1.0:
                target = (min(cur[0], interp[0]), min(cur[1], interp[1]), min(cur[2], interp[2]))
            else:
                target = interp
            pass2[y][x] = lerp_rgb(cur, target, m)

    # Convert Pass 2 float buffer to PIL Image
    clean_im = Image.new("RGB", (w, h))
    out_pix = clean_im.load()
    for y in range(h):
        row = pass2[y]
        for x in range(w):
            r, g, b = row[x]
            out_pix[x, y] = (
                max(0, min(255, int(round(r)))),
                max(0, min(255, int(round(g)))),
                max(0, min(255, int(round(b)))),
            )

    # ------------------------------------------------------------------
    # Pass 3: Micro-seam feather (GaussianBlur r=0.8, w <= 0.40 strictly inside seam)
    # ------------------------------------------------------------------
    blurred = clean_im.filter(ImageFilter.GaussianBlur(radius=0.8))
    blur_pix = blurred.load()
    for y in range(0, 171):
        y_w = 1.0 - smoothstep(158.0, 170.0, float(y))
        for x in range(142, 158):
            x_w = math.sin(math.pi * (x - 141.5) / 16.0)
            w_f = min(0.40, 0.40 * max(0.0, x_w) * y_w)
            if w_f <= 1e-4:
                continue
            cr, cg, cb = out_pix[x, y]
            br, bg, bb = blur_pix[x, y]
            out_pix[x, y] = (
                int(round(cr + (br - cr) * w_f)),
                int(round(cg + (bg - cg) * w_f)),
                int(round(cb + (bb - cb) * w_f)),
            )

    # ------------------------------------------------------------------
    # Pass 4: 2x Lanczos Super-Resolution (1024x576) + crisp UnsharpMask
    # ------------------------------------------------------------------
    upscaled = clean_im.resize((1024, 576), Image.Resampling.LANCZOS)
    sharpened = upscaled.filter(ImageFilter.UnsharpMask(radius=1.2, percent=65, threshold=3))
    return sharpened


def run_self_assertions(out_img: Image.Image) -> dict[str, float]:
    assert SRC_MAP.exists(), "Original pos_map_south.png must remain intact!"
    with Image.open(SRC_MAP) as orig:
        assert orig.size == (512, 288), f"Original map dimensions mutated: {orig.size}"

    assert out_img.size == (1024, 576), f"Expected 1024x576 output, got {out_img.size}"
    size_bytes = OUT_MAP.stat().st_size
    assert size_bytes < 100 * 1024, f"Output webp too large: {size_bytes} bytes (>= 100 KB)"

    pix = out_img.load()
    # Sky beam zone on 1024x576: x in [294..304], y in [20..140]
    sky_lums = [
        luminance(pix[x, y])
        for y in range(20, 141)
        for x in range(294, 305)
    ]
    sky_mean = sum(sky_lums) / len(sky_lums)
    assert sky_mean < 125.0, f"Static sky beam residue detected! sky_mean={sky_mean:.2f} (>= 125)"

    # Blue Nexus crystal base flare on 1024x576: x in [292..306], y in [346..366]
    nexus_peak = max(
        luminance(pix[x, y])
        for y in range(346, 367)
        for x in range(292, 307)
    )
    assert nexus_peak > 210.0, f"Blue Nexus crystal glow lost! nexus_peak={nexus_peak:.2f} (<= 210)"

    return {
        "size_bytes": float(size_bytes),
        "sky_beam_mean_lum": sky_mean,
        "nexus_crystal_peak_lum": nexus_peak,
    }


def regenerate_manifest(version: str = "v2.7.1") -> dict[str, object]:
    files: list[str] = []
    for root, _dirs, filenames in os.walk(ASSETS_DIR):
        for fn in filenames:
            if fn in ("local-manifest.json", ".gitkeep"):
                continue
            full = Path(root) / fn
            rel = full.relative_to(REPO_ROOT / "public").as_posix()
            files.append(f"./{rel}")
    files.sort()

    now_iso = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    payload = {
        "version": version,
        "count": len(files),
        "generatedAt": now_iso,
        "files": files,
    }
    MANIFEST_PATH.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    assert "./assets/ui/client/pos_map_south.png" in files
    assert "./assets/ui/client/pos_map_south_clean.webp" in files
    assert len(files) == 1483, f"Expected 1483 files in manifest, got {len(files)}"
    return payload


def main() -> None:
    with Image.open(SRC_MAP) as src_im:
        cleaned = clean_static_beam(src_im)

    cleaned.save(OUT_MAP, "WEBP", quality=92, method=6)
    run_self_assertions(cleaned)
    with Image.open(OUT_MAP) as saved_im:
        metrics = run_self_assertions(saved_im)
    manifest = regenerate_manifest("v2.7.1")

    print(
        f"[v2.7.1] pos_map_south_clean.webp generated: 1024x576, "
        f"{int(metrics['size_bytes'])} B ({metrics['size_bytes']/1024:.1f} KB), "
        f"sky_beam_mean_lum={metrics['sky_beam_mean_lum']:.2f} (<125), "
        f"nexus_crystal_peak_lum={metrics['nexus_crystal_peak_lum']:.2f} (>210)"
    )
    print(
        f"[v2.7.1] local-manifest.json updated: version={manifest['version']}, "
        f"count={manifest['count']}, generatedAt={manifest['generatedAt']}"
    )


if __name__ == "__main__":
    main()
