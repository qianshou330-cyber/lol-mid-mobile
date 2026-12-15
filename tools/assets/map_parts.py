#!/usr/bin/env python3
"""峡谷手机版 B1（程序2）：把 map.bin 按 map.json 的 layout 切成 5 段（position / uv / lmuv / color / index），每段 gzip -9 单独存，
并写一份带 parts 字段的 map.json，供 src/assets/loader.ts 分段并行加载（INTERFACE v1.1 §4）。

用法：python3 tools/assets/map_parts.py [--gz] <源 riot 目录> <输出 riot 目录> [地图 id…，默认 map11]
  例：python3 tools/assets/map_parts.py assets_riot/public/riot .gap_assets/public/riot map11 map12
产物（不进 git；.gap_assets 已在 .git/info/exclude）：
  <输出>/map/<id>/map.json          原 map.json + parts: [{file, key, size, gzSize}]（其余字段逐字不变）
  <输出>/map/<id>/map.<key>.bin     该段原始字节（默认不压：tools/deploy/slim_assets.py 会对 .bin 统一 gzip -9，且遇到已是 gzip 的源文件会报错；
                                    --gz 时直接写 gzip -9 mtime=0，给不经 slim 的场合用）。gzSize 一律按 gzip -9 mtime=0 算，和 slim 产物字节数相同
  <输出>/map/<id>/map.parts.json    同一份 parts 和源 map.bin 的 md5（核对用，运行时不读）
源 map.bin 是 gzip（生产瘦身包）或原始都可以；切完逐段拼回和源 md5 对一遍，不一致就报错退出。
不改源目录；navgrid.bin 不切（几十 KB），运行时照旧从 riot/map/<id>/ 读。
"""
import gzip, hashlib, json, os, sys

KEYS = ['position', 'uv', 'lmuv', 'color', 'index']

def one(src, out, mid, gz_out=False):
    sd, od = os.path.join(src, 'map', mid), os.path.join(out, 'map', mid)
    m = json.load(open(os.path.join(sd, 'map.json'), encoding='utf-8'))
    raw = open(os.path.join(sd, 'map.bin'), 'rb').read()
    b = gzip.decompress(raw) if raw[:3] == b'\x1f\x8b\x08' else raw
    L = m['layout']; os.makedirs(od, exist_ok=True)
    parts, joined = [], bytearray()
    for k in sorted(KEYS, key=lambda k: L[k][0]):
        off, ln = L[k]
        if off != len(joined): raise SystemExit(f'{mid}: layout 不连续 {k} off={off} 期望 {len(joined)}')
        seg = b[off:off + ln]; joined += seg
        gz = gzip.compress(seg, 9, mtime=0); fn = f'map.{k}.bin'
        open(os.path.join(od, fn), 'wb').write(gz if gz_out else seg)
        parts.append({'file': fn, 'key': k, 'size': ln, 'gzSize': len(gz)})
    if bytes(joined) != b: raise SystemExit(f'{mid}: 拼回和源 map.bin 不一致')
    m2 = dict(m); m2['parts'] = parts
    json.dump(m2, open(os.path.join(od, 'map.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
    info = {'id': mid, 'srcMd5': hashlib.md5(b).hexdigest(), 'srcBytes': len(b), 'gzTotal': sum(p['gzSize'] for p in parts), 'parts': parts}
    json.dump(info, open(os.path.join(od, 'map.parts.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    return info

if __name__ == '__main__':
    a = sys.argv[1:]; gz_out = '--gz' in a; a = [x for x in a if x != '--gz']
    if len(a) < 2: print(__doc__); sys.exit(2)
    for mid in (a[2:] or ['map11']):
        i = one(a[0], a[1], mid, gz_out)
        print(json.dumps({k: i[k] for k in ('id', 'srcMd5', 'srcBytes', 'gzTotal')} | {'parts': [(p['key'], p['size'], p['gzSize']) for p in i['parts']]}, ensure_ascii=False))
