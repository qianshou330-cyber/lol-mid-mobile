#!/usr/bin/env python3
"""
v2.6.1 Yellow Essence Icon Auto-Cutout & Black-Defringe Pipeline
- Reads a raw Yellow Essence icon (RGBA or opaque dark/light background)
- Automatically flood-fills opaque backgrounds if needed
- Cleans low-alpha noise (< 14) and de-fringes any dark semi-transparent border pixels (0 black edge!)
- Tight-crops around the glowing crystal + orbiting shards so small HUD/pill sizes stay crisp & legible
- Exports 128x128 pure transparent RGBA PNG to public/assets/ui/lobby/yellow_essence.png
"""
import os
import sys
from collections import deque
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_OUT = os.path.join(ROOT, "public", "assets", "ui", "lobby", "yellow_essence.png")


def auto_cutout_yellow_essence(src_path: str, out_path: str = DEFAULT_OUT) -> dict:
    im = Image.open(src_path).convert("RGBA")
    w, h = im.size
    px = im.load()

    # Step 1: If corners are opaque (e.g. JPEG/screenshot on dark or white background), flood-fill background -> alpha=0
    corners = [px[0, 0], px[w - 1, 0], px[0, h - 1], px[w - 1, h - 1]]
    opaque_corners = [c for c in corners if c[3] > 200]
    if len(opaque_corners) >= 3:
        bg_r = sum(c[0] for c in opaque_corners) / len(opaque_corners)
        bg_g = sum(c[1] for c in opaque_corners) / len(opaque_corners)
        bg_b = sum(c[2] for c in opaque_corners) / len(opaque_corners)
        vis = bytearray(w * h)
        q = deque()
        for sx, sy in ((0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)):
            vis[sy * w + sx] = 1
            q.append((sx, sy))
        while q:
            cx, cy = q.popleft()
            r, g, b, _a = px[cx, cy]
            dist = ((r - bg_r) ** 2 + (g - bg_g) ** 2 + (b - bg_b) ** 2) ** 0.5
            # Treat near-background neutral pixels as background; stop at warm amber/gold crystal
            sat = max(r, g, b) - min(r, g, b)
            if dist <= 46 or (dist <= 72 and sat < 26):
                px[cx, cy] = (0, 0, 0, 0)
                for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < w and 0 <= ny < h and not vis[ny * w + nx]:
                        vis[ny * w + nx] = 1
                        q.append((nx, ny))

    # Step 2: Strip faint alpha dust & de-fringe dark semi-transparent border pixels (anti-black-halo)
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a < 14:
                px[x, y] = (0, 0, 0, 0)
            elif a < 225 and max(r, g, b) < 95:
                # Replace dark fringe RGB with clean golden essence hue while preserving smooth alpha feather
                px[x, y] = (max(r, 238), max(g, 158), max(b, 32), a)

    # Step 3: Tight-crop core crystal + shards (alpha > 24) and center on clean 128x128 square canvas
    alpha = im.split()[3]
    mask = alpha.point(lambda a: 255 if a > 24 else 0)
    bbox = mask.getbbox()
    assert bbox is not None, "Cutout failed: empty image after background removal!"
    crop = im.crop(bbox)
    side = int(round(max(crop.size) * 1.12))
    sq = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    sq.paste(crop, ((side - crop.width) // 2, (side - crop.height) // 2), crop)
    out = sq.resize((128, 128), Image.Resampling.LANCZOS)

    # Final safety pass on resized borders to guarantee 0 black fringe and 0 opaque outer border pixels
    opx = out.load()
    dark_fringe = 0
    border_opaque = 0
    for y in range(128):
        for x in range(128):
            r, g, b, a = opx[x, y]
            if a < 8:
                opx[x, y] = (0, 0, 0, 0)
                a = 0
            elif a < 210 and max(r, g, b) < 70:
                opx[x, y] = (max(r, 238), max(g, 158), max(b, 32), a)
            if 1 <= a <= 200 and max(opx[x, y][:3]) < 55:
                dark_fringe += 1
            if (x == 0 or y == 0 or x == 127 or y == 127) and a > 0:
                border_opaque += 1

    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    out.save(out_path, "PNG", optimize=True)
    assert dark_fringe == 0, f"Black fringe detected: {dark_fringe} pixels"
    assert border_opaque == 0, f"Opaque border pixels detected: {border_opaque}"
    return {
        "out_path": out_path,
        "size": out.size,
        "bytes": os.path.getsize(out_path),
        "bbox": bbox,
        "dark_fringe_px": dark_fringe,
        "border_opaque_px": border_opaque,
    }


if __name__ == "__main__":
    src = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser("~/upload/image.png")
    out = sys.argv[2] if len(sys.argv) > 2 else DEFAULT_OUT
    res = auto_cutout_yellow_essence(src, out)
    print(f"[v2.6.1 Yellow Essence Cutout] OK -> {res}")
