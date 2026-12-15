#!/usr/bin/env python3
"""手机降级贴图（perf/mobile）：把 riot/ 下的 .ctex 去掉边长 > 上限（默认 512）的 mip 级，写到 <输出>/riot_m512/ 同路径。

用法：python3 tools/deploy/mobile_textures.py <源 riot 目录> <输出根目录> [上限=512] [只处理的子目录前缀，如 map/map11 …]
  例：python3 tools/deploy/mobile_textures.py /workspace/aram3d_assets_slim/riot /workspace/aram3d_mtex 512 map/map11 map/map12
产物：
  <输出>/riot_m512/<rel>         降级后的 ctex（源是 gzip 的就同样 gzip -9 存，和生产包一致）
  <输出>/riot_m512/index.json    {"max": 512, "files": [rel…]}：有降级版的 rel 列表（加载层只对列表里的走 riot_m512，其余照旧读 riot/）
  <输出>/mobile_textures_stats.json  每个文件的原/新尺寸和字节、以及 RGBA 显存估算（宽×高×4×4/3）
跳过（不写降级版）：本来就 ≤ 上限的；只有一级 mip、没法降的（列在 stats 的 noMips 里）。
产物不进 git；要进站点由 tools/deploy 的打包脚本拷进去（见 /workspace/share/aram3d/gaps/mobile_perf/INTERFACE.md §5）。
ctex 格式（src/assets/model.ts decodeCtex）：u32 magic, u32 fmt, u32 w, u32 h, u32 n，然后 n 段 [u32 len, data, 补齐到 4 字节]。
"""
import gzip, json, os, struct, sys

def main():
    src, out = sys.argv[1], sys.argv[2]
    cap = int(sys.argv[3]) if len(sys.argv) > 3 else 512
    prefixes = sys.argv[4:]
    dst_root = os.path.join(out, 'riot_m512')
    files, stats, nomips = [], [], []
    tot = {'srcBytes': 0, 'dstBytes': 0, 'srcVramMB': 0.0, 'dstVramMB': 0.0, 'count': 0}
    for dp, _, fns in os.walk(src, followlinks=True):
        for fn in fns:
            if not fn.endswith('.ctex'): continue
            p = os.path.join(dp, fn); rel = os.path.relpath(p, src).replace(os.sep, '/')
            if prefixes and not any(rel.startswith(x) for x in prefixes): continue
            raw = open(p, 'rb').read(); gz = raw[:2] == b'\x1f\x8b'
            b = gzip.decompress(raw) if gz else raw
            magic, fmt, w, h, n = struct.unpack_from('<5I', b, 0)
            mips, q = [], 20
            for _ in range(n):
                (ln,) = struct.unpack_from('<I', b, q); mips.append(b[q + 4:q + 4 + ln]); q += 4 + ((ln + 3) & ~3)
            vram = lambda W, H: W * H * 4 * 4 / 3 / 1048576
            tot['count'] += 1; tot['srcBytes'] += len(raw); tot['srcVramMB'] += vram(w, h)
            k = 0
            while k < n - 1 and max(w >> k, h >> k) > cap: k += 1
            if k == 0:
                tot['dstBytes'] += len(raw); tot['dstVramMB'] += vram(w, h)
                if max(w, h) > cap: nomips.append(rel)
                continue
            nw, nh = max(1, w >> k), max(1, h >> k)
            body = bytearray(struct.pack('<5I', magic, fmt, nw, nh, n - k))
            for m in mips[k:]:
                body += struct.pack('<I', len(m)) + m + b'\0' * (((len(m) + 3) & ~3) - len(m))
            data = gzip.compress(bytes(body), 9, mtime=0) if gz else bytes(body)
            d = os.path.join(dst_root, rel); os.makedirs(os.path.dirname(d), exist_ok=True)
            open(d, 'wb').write(data)
            files.append(rel); tot['dstBytes'] += len(data); tot['dstVramMB'] += vram(nw, nh)
            stats.append({'rel': rel, 'src': [w, h, n, len(raw)], 'dst': [nw, nh, n - k, len(data)]})
    os.makedirs(dst_root, exist_ok=True)
    json.dump({'max': cap, 'files': sorted(files)}, open(os.path.join(dst_root, 'index.json'), 'w'), ensure_ascii=False)
    tot = {k: (round(v, 1) if isinstance(v, float) else v) for k, v in tot.items()}
    json.dump({'cap': cap, 'prefixes': prefixes, 'total': tot, 'written': len(files), 'noMips': nomips, 'files': stats},
              open(os.path.join(out, 'mobile_textures_stats.json'), 'w'), ensure_ascii=False, indent=1)
    print(json.dumps({'cap': cap, 'total': tot, 'written': len(files), 'noMips': len(nomips)}, ensure_ascii=False))

if __name__ == '__main__':
    main()
