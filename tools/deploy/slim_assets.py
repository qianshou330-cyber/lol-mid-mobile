#!/usr/bin/env python3
"""部署第 ① 步：按清单（asset_manifest.py 的输出）把素材瘦身后写到暂存目录（默认 /workspace/aram3d_assets_slim/riot/…）。

压缩方法（每种都要求「不改观感」，做不到就保留原文件）：
  json   去空白（json 解析后紧凑输出，键顺序与数值不变）；vfx/champions/defs.json 按英雄拆成 defs.<英雄>.json（runtime.ts 按索引里的 split 合并回去）
  png    vfx 数据包里经 assets.json 加载的贴图 → WebP 无损（exact，透明像素的 RGB 也保留），assets.json 里的路径同步改成 .webp；
         解码回来逐像素比对，不一致或没变小就保留 PNG
         其余 PNG（界面等，代码里写死 .png）→ 仍是 PNG，只用 zlib 9 重新压（逐像素比对；带 gAMA/iCC 等色彩块的不动）
  ogg    一次性音效 / 语音（sfx_*、vo_*、announcer、gameplay、buildings、minions、hud、misc_map12、eog）→ Ogg Opus（单声道 56 kbps、立体声 96 kbps）；
         循环播放的（事件树里带 loop 的节点、环境声银行 env_map12）、音乐（mus_map12）、前端（fe）保持原 Vorbis，避免循环接缝变化；没小 10% 以上也保留原文件
  ttf    CJK 字体按用到的字符子集化（代码 / config / 已纳入 JSON 里出现的全部字符 + ASCII + GB2312 一级字 + 常用标点），字形本身不变
  bin/aclip/ctex/pmesh  gzip -9（文件名不变，浏览器里按魔数解压，见 src/assets/gunzip.ts）；没小 5% 以上就保留原文件
  其它（jpg、webm、otf、svg）原样拷贝
结果有缓存（按源文件 sha256 + 方法版本），重跑只处理变了的文件。
用法：python3 tools/deploy/slim_assets.py <manifest.json> <输出目录> <统计 json>
"""
import gzip, hashlib, io, json, os, re, shutil, subprocess, sys, glob
from concurrent.futures import ProcessPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MAN, OUTDIR, STATS = sys.argv[1], sys.argv[2], sys.argv[3]
CACHE = os.environ.get('SLIM_CACHE', '/workspace/aram3d_assets_slim_cache')
VER = 'v1'
m = json.load(open(MAN))
SRCS = m['sources']
FILES = m['files']
def src(f): return os.path.join(SRCS[f['src']], f['p'])

VFX_PACK = re.compile(r'^riot/vfx/(champions|structures|controls|fountain|recall)/')
OPUS_BANKS = re.compile(r'^riot/audio/(sfx_[a-z]+|vo_[a-z]+|announcer|gameplay|buildings|minions|hud|misc_map12|eog)/\d+\.ogg$')
GZ_EXT = ('.bin', '.aclip', '.ctex', '.pmesh')

# ---------- 循环用到的 wem（不转 Opus）----------
loop_wems = set()
def walk_loop(n, bank, inloop=False):
    if isinstance(n, list):
        for x in n: walk_loop(x, bank, inloop)
        return
    if not isinstance(n, dict): return
    lp = inloop or bool(n.get('loop'))
    for k, v in n.items():
        if k == 'w' and isinstance(v, int) and lp: loop_wems.add(f'riot/audio/{bank}/{v}.ogg')
        elif k == 'seg' and isinstance(v, list): loop_wems.update(f'riot/audio/{bank}/{x}.ogg' for x in v)  # 音乐段一律不动
        elif isinstance(v, (dict, list)): walk_loop(v, bank, lp)
for f in FILES:
    mm = re.match(r'^riot/audio/([^/]+)/index\.json$', f['p'])
    if mm: walk_loop(json.load(open(src(f))).get('events', {}), mm.group(1))

# ---------- vfx 包贴图（经 assets.json 加载的才转 WebP）----------
pack_tex = set()
for f in FILES:
    mm = re.match(r'^(riot/vfx/[^/]+)/assets\.json$', f['p'])
    if mm and VFX_PACK.match(f['p']):
        a = json.load(open(src(f)))
        for v in (a.get('tex') or {}).values():
            if v.endswith('.png'): pack_tex.add(mm.group(1) + '/' + v)
# 代码 / config 里按 .png 直接引用的文件不能改名：从 pack_tex 去掉
code_blob = '\n'.join(open(p, encoding='utf-8').read() for p in glob.glob(os.path.join(ROOT, 'src/**/*.ts'), recursive=True) + glob.glob(os.path.join(ROOT, 'config/*.json')))
pack_tex = {p for p in pack_tex if os.path.basename(p) not in code_blob}

# ---------- 字体子集字符集 ----------
def charset():
    cs = set(chr(c) for c in range(0x20, 0x7f))
    cs |= set(chr(c) for c in range(0x3000, 0x3040)) | set(chr(c) for c in range(0xff00, 0xfff0)) | set(chr(c) for c in range(0x2000, 0x2070))
    cs |= set('·×÷±°—…‰′″※←↑→↓■□▲△▼▽◆◇○●★☆')
    for hi in range(0xb0, 0xd8):  # GB2312 一级汉字（3755 个）
        for lo in range(0xa1, 0xff):
            try: cs.add(bytes([hi, lo]).decode('gb2312'))
            except UnicodeDecodeError: pass
    texts = [open(p, encoding='utf-8').read() for p in glob.glob(os.path.join(ROOT, 'src/**/*.ts'), recursive=True) + glob.glob(os.path.join(ROOT, 'config/*.json')) + [os.path.join(ROOT, 'site.html')]]
    for f in FILES:
        if f['p'].endswith('.json'):
            texts.append(json.dumps(json.load(open(src(f), encoding='utf-8')), ensure_ascii=False))
    for t in texts: cs |= set(t)
    return ''.join(sorted(c for c in cs if c >= ' '))

def sha(p):
    h = hashlib.sha256()
    with open(p, 'rb') as fh:
        for b in iter(lambda: fh.read(1 << 20), b''): h.update(b)
    return h.hexdigest()

def job(a):
    p, sp, method, extra = a
    key = hashlib.sha256((VER + method + sha(sp) + hashlib.sha256((extra or '').encode()).hexdigest()).encode()).hexdigest()
    ext = {'webp': '.webp'}.get(method, os.path.splitext(p)[1])
    cp = os.path.join(CACHE, key[:2], key + ext)
    outp = p[:-4] + '.webp' if method == 'webp' else p
    if not os.path.exists(cp):
        os.makedirs(os.path.dirname(cp), exist_ok=True)
        data, used = encode(p, sp, method, extra)
        # 先落 .m 再落数据（同内容的两个文件可能并发处理：以数据文件存在为准，此时 .m 一定已经在）
        pid = str(os.getpid())
        open(cp + '.m.' + pid, 'w').write(used); os.replace(cp + '.m.' + pid, cp + '.m')
        open(cp + '.' + pid, 'wb').write(data); os.replace(cp + '.' + pid, cp)
    used = open(cp + '.m').read()
    if used != method:  # 没压成（保留原格式）
        outp = p
    return p, outp, used, os.path.getsize(sp), cp

def encode(p, sp, method, extra):
    raw = open(sp, 'rb').read()
    if method == 'gzip':
        assert raw[:3] != b'\x1f\x8b\x08', '原文件已以 gzip 魔数开头：' + p
        z = gzip.compress(raw, 9, mtime=0)
        assert gzip.decompress(z) == raw
        return (z, 'gzip') if len(z) <= len(raw) * 0.95 else (raw, 'copy')
    if method == 'webp' or method == 'png':
        from PIL import Image
        im = Image.open(io.BytesIO(raw)); im.load()
        if any(k in im.info for k in ('gamma', 'icc_profile', 'srgb', 'chromaticity')): return raw, 'copy'
        mode = 'RGBA' if im.mode in ('RGBA', 'LA', 'PA') or 'transparency' in im.info else 'RGB'
        ref = im.convert(mode)
        buf = io.BytesIO()
        if method == 'webp':
            ref.save(buf, 'WEBP', lossless=True, exact=True, quality=100, method=6)
        else:
            im.save(buf, 'PNG', optimize=True, compress_level=9)
        out = buf.getvalue()
        back = Image.open(io.BytesIO(out)); back.load(); back = back.convert(mode)
        if back.tobytes() != ref.tobytes() or back.size != ref.size: return raw, 'copy'
        return (out, method) if len(out) < len(raw) * 0.97 else (raw, 'copy')
    if method == 'opus':
        info = subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'stream=channels', '-of', 'csv=p=0', sp], capture_output=True, text=True).stdout.strip()
        ch = int(info or 1); br = '56k' if ch == 1 else '96k'
        r = subprocess.run(['ffmpeg', '-v', 'error', '-i', sp, '-map_metadata', '-1', '-c:a', 'libopus', '-b:a', br, '-vbr', 'on', '-compression_level', '10', '-application', 'audio', '-f', 'ogg', '-'], capture_output=True)
        out = r.stdout
        if r.returncode != 0 or not out: return raw, 'copy'
        return (out, 'opus') if len(out) < len(raw) * 0.9 else (raw, 'copy')
    if method == 'font':
        from fontTools import subset
        from fontTools.ttLib import TTFont
        opts = subset.Options(); opts.layout_features = ['*']; opts.name_IDs = ['*']; opts.name_languages = ['*']; opts.notdef_outline = True; opts.glyph_names = False; opts.hinting = True
        f = TTFont(io.BytesIO(raw)); s = subset.Subsetter(opts); s.populate(text=extra); s.subset(f)
        buf = io.BytesIO(); f.save(buf); return buf.getvalue(), 'font'
    return raw, 'copy'

def main():
    os.makedirs(CACHE, exist_ok=True)
    cs = charset()
    jobs = []; json_files = []
    for f in FILES:
        p, sp = f['p'], src(f)
        if p.endswith('.json'): json_files.append(f); continue
        if p.endswith(GZ_EXT): jobs.append((p, sp, 'gzip', None))
        elif p.endswith('.png'): jobs.append((p, sp, 'webp' if p in pack_tex else 'png', None))
        elif p.endswith('.ogg') and OPUS_BANKS.match(p) and p not in loop_wems: jobs.append((p, sp, 'opus', None))
        elif p.endswith('.ttf'): jobs.append((p, sp, 'font', cs))
        else: jobs.append((p, sp, 'copy', None))
    # font 的缓存键要带字符集
    jobs = [(p, sp, mth, ex) for p, sp, mth, ex in jobs]
    if os.path.exists(OUTDIR): shutil.rmtree(OUTDIR)
    os.makedirs(OUTDIR)
    stats = []
    renamed = {}
    SRC_OF = {f['p']: src(f) for f in FILES}
    with ProcessPoolExecutor(int(os.environ.get('SLIM_JOBS', '6'))) as ex:
        for i, (p, outp, used, b0, cp) in enumerate(ex.map(job, [(p, sp, mth, ex_) for p, sp, mth, ex_ in jobs], chunksize=8)):
            dst = os.path.join(OUTDIR, outp); os.makedirs(os.path.dirname(dst), exist_ok=True)
            if used == 'copy': shutil.copyfile(SRC_OF[p], dst)
            else: shutil.copyfile(cp, dst)
            if outp != p: renamed[p] = outp
            stats.append({'p': p, 'out': outp, 'method': used, 'b0': b0, 'b1': os.path.getsize(dst)})
            if i % 1000 == 0: print('  …', i, '/', len(jobs), flush=True)
    # JSON：去空白；vfx 包 assets.json 改 .webp；champions defs 拆分
    for f in json_files:
        p = f['p']; d = json.load(open(src(f), encoding='utf-8'))
        mm = re.match(r'^(riot/vfx/[^/]+)/assets\.json$', p)
        if mm and isinstance(d.get('tex'), dict):
            for k, v in d['tex'].items():
                full = mm.group(1) + '/' + v
                if full in renamed: d['tex'][k] = os.path.relpath(renamed[full], mm.group(1))
        outs = []
        if p == 'riot/vfx/champions/defs.json':
            groups = {}
            for k, v in d['systems'].items():
                ch = k.split('/')[1] if k.startswith('Characters/') else '_shared'
                groups.setdefault(ch, {})[k] = v
            split = []
            for ch, sysd in sorted(groups.items()):
                fn = f'defs.{ch}.json'; split.append(fn)
                outs.append((f'riot/vfx/champions/{fn}', {'systems': sysd}))
            idx = {k: v for k, v in d.items() if k != 'systems'}; idx['systems'] = {}; idx['split'] = split
            outs.append((p, idx))
        else:
            outs.append((p, d))
        b0 = os.path.getsize(src(f)); first = True
        for op, obj in outs:
            s = json.dumps(obj, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode('utf-8')
            dst = os.path.join(OUTDIR, op); os.makedirs(os.path.dirname(dst), exist_ok=True); open(dst, 'wb').write(s)
            stats.append({'p': p, 'out': op, 'method': 'json-split' if len(outs) > 1 else 'json-min', 'b0': b0 if first else 0, 'b1': len(s)}); first = False
    tot0 = sum(s['b0'] for s in stats); tot1 = sum(s['b1'] for s in stats)
    by = {}
    for s in stats:
        b = by.setdefault(s['method'], {'files': 0, 'b0': 0, 'b1': 0}); b['files'] += 1; b['b0'] += s['b0']; b['b1'] += s['b1']
    json.dump({'in': {'files': len(FILES), 'bytes': tot0}, 'out': {'files': len(stats), 'bytes': tot1}, 'by_method': by, 'files': stats}, open(STATS, 'w'), ensure_ascii=False, indent=0)
    print(json.dumps({'in_files': len(FILES), 'in_bytes': tot0, 'out_files': len(stats), 'out_bytes': tot1}, ensure_ascii=False))
    for k, v in sorted(by.items()): print(' ', k, v)

if __name__ == '__main__':
    main()
