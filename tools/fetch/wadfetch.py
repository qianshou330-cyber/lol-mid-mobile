"""按需从 Riot 公开补丁 CDN 拉取 .wad.client 里的单个文件（HTTP Range 只下载需要的 chunk），仅调研用。
用法: python wadfetch.py <manifest> <wad 名后缀> list [正则] | get <path>... --out DIR"""
import sys, re, os, struct, io, json, bisect, urllib.request, zstandard, gzip
from cdtb.patcher import PatcherManifest
import xxhash

CDN = 'https://lol.dyn.riotcdn.net/channels/public/bundles/%016X.bundle'
CACHE = '/workspace/aram3d/research/riot_cdn/chunk_cache'
os.makedirs(CACHE, exist_ok=True)
STATS = {'bytes': 0, 'chunks': 0}

def load_hashes(path='/workspace/aram3d/research/riot_cdn/hashes.game.txt', want=None):
    h = {}
    with open(path) as f:
        for line in f:
            k, _, v = line.rstrip('\n').partition(' ')
            if want is None or int(k, 16) in want:
                h[int(k, 16)] = v
    return h

class RemoteFile:
    def __init__(self, pf):
        self.pf = pf; self.starts = []; s = 0
        for c in pf.chunks: self.starts.append(s); s += c.target_size
        self.size = s; self.cache = {}
    def chunk(self, i):
        if i in self.cache: return self.cache[i]
        c = self.pf.chunks[i]
        cp = os.path.join(CACHE, '%016X' % c.chunk_id)
        if os.path.exists(cp): raw = open(cp, 'rb').read()
        else:
            raw = None; err = None
            import time
            for attempt in range(4):  # 偶发 403/5xx：两个 CDN 主机轮换 + 退避重试
              if raw is not None: break
              if attempt: time.sleep(2 * attempt)
              for host in ('lol.secure.dyn.riotcdn.net', 'lol.dyn.riotcdn.net'):
                for _ in range(2):
                    try:
                        req = urllib.request.Request('https://%s/channels/public/bundles/%016X.bundle' % (host, c.bundle.bundle_id), headers={'Range': 'bytes=%d-%d' % (c.offset, c.offset + c.size - 1)})
                        raw = urllib.request.urlopen(req, timeout=60).read(); break
                    except Exception as e: err = e
                if raw is not None: break
            if raw is None: raise err
            assert len(raw) == c.size, (len(raw), c.size)
            open(cp, 'wb').write(raw); STATS['bytes'] += len(raw); STATS['chunks'] += 1
        d = zstandard.ZstdDecompressor().decompress(raw, max_output_size=c.target_size)
        self.cache[i] = d; return d
    def read(self, off, n):
        out = bytearray(); i = bisect.bisect_right(self.starts, off) - 1
        while n > 0:
            d = self.chunk(i); o = off - self.starts[i]; take = min(n, len(d) - o)
            out += d[o:o + take]; off += take; n -= take; i += 1
        return bytes(out)

def wad_toc(rf):
    hdr = rf.read(0, 4); assert hdr[:2] == b'RW', hdr
    major, minor = hdr[2], hdr[3]
    assert major == 3, (major, minor)
    n = struct.unpack('<I', rf.read(268, 4))[0]
    raw = rf.read(272, n * 32); ents = []
    for i in range(n):
        h, off, csz, sz, typ, sub, _, _, chk = struct.unpack_from('<QIIIBBBBQ', raw, i * 32)
        ents.append(dict(hash=h, off=off, csize=csz, size=sz, type=typ & 0xF, sub=typ >> 4))
    return (major, minor), ents

def wad_read(rf, e):
    data = rf.read(e['off'], e['csize'])
    t = e['type']
    if t == 0: return data
    if t == 1: return gzip.decompress(data)
    if t == 3 or t == 4:
        # 4 = 子块 zstd；多个 frame 顺序拼接，逐帧解压
        dctx = zstandard.ZstdDecompressor(); out = bytearray(); buf = io.BytesIO(data)
        r = dctx.stream_reader(buf, read_across_frames=True)
        while True:
            b = r.read(1 << 20)
            if not b: break
            out += b
        if len(out) != e['size'] and t == 4:
            # 子块可能存在未压缩块，回退：无法在无 subchunk TOC 时精确解析
            pass
        return bytes(out)
    raise ValueError('unsupported type %d' % t)

if __name__ == '__main__':
    man, suffix, cmd, *args = sys.argv[1:]
    m = PatcherManifest(man)
    pf = [f for f in m.files.values() if f.name.endswith(suffix)]
    assert len(pf) == 1, [f.name for f in pf]
    rf = RemoteFile(pf[0]); ver, ents = wad_toc(rf)
    names = load_hashes(want={e['hash'] for e in ents})
    if cmd == 'list':
        pat = re.compile(args[0]) if args else None
        rows = []
        for e in ents:
            nm = names.get(e['hash'], '%016x' % e['hash'])
            if pat is None or pat.search(nm): rows.append((nm, e['size'], e['csize'], e['type']))
        for r in sorted(rows): print('%10d %10d t%d %s' % (r[1], r[2], r[3], r[0]))
        print('# wad', pf[0].name, 'v%d.%d' % ver, 'entries', len(ents), 'named', sum(1 for e in ents if e['hash'] in names), 'listed', len(rows), 'sum_size', sum(r[1] for r in rows), file=sys.stderr)
    elif cmd == 'get':
        out = args[args.index('--out') + 1]; paths = args[:args.index('--out')]
        byh = {e['hash']: e for e in ents}
        for p in paths:
            e = byh.get(xxhash.xxh64_intdigest(p.lower().encode()))
            if not e: print('MISSING', p); continue
            d = wad_read(rf, e); dst = os.path.join(out, p); os.makedirs(os.path.dirname(dst), exist_ok=True)
            open(dst, 'wb').write(d); print('OK %9d (expect %d) %s' % (len(d), e['size'], p))
    print('# downloaded %d chunks, %.1f MB' % (STATS['chunks'], STATS['bytes'] / 1e6), file=sys.stderr)
