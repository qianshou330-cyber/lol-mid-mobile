#!/usr/bin/env python3
"""部署第 ① 步：检查生产输出目录。用法：python3 tools/deploy/check_site.py <站点目录> <统计 json>
硬指标：单文件（存放体积）≤ 25 MiB；任一单文件 gzip 后 ≤ 25 MiB（Pages 单文件上限）；文件总数（含 JS）≤ 19000。
另查：每个 html 有 noindex、robots.txt、可见文字不含 League/LoL/Riot、
JS 里不含调试入口、JS 里含这些词的字符串全部列出（路径等内部字符串，不显示）、gzip 素材能解开。
峡谷：RIFT 只看环境变量 ARAM3D_RIFT=='1'（不用站点里有没有 map11 来推断，以免漏收时把硬门槛废掉）。
  不设且有峡谷素材 → 不合格；设了但缺 riot/map/map11/ 或缺 riot_m512/index.json → 不合格；
  设了还要在产物 JS 里看到按 ?map= 选图的痕迹（不能只靠环境变量，证明 __SITE_RIFT__ 已编进包）。
不合格退出码 1。"""
import gzip, json, os, re, sys
from collections import Counter
SITE, OUT = sys.argv[1], sys.argv[2]
LIMIT = 25 * 1024 * 1024
RIFT = os.environ.get('ARAM3D_RIFT') == '1'
files = []
for r, _, fs in os.walk(SITE):
    for f in fs:
        p = os.path.join(r, f); files.append((os.path.relpath(p, SITE), os.path.getsize(p)))
files.sort(key=lambda x: -x[1])
bad = []
total = sum(b for _, b in files)
if any(b > LIMIT for _, b in files): bad.append('有文件超过 25 MiB')
if len(files) > 19000: bad.append('文件数超过 19000')
# 任一单文件 gzip 后 ≤ 25 MiB（已是 gzip 的按存放体积；其余现场压一遍）
def gz_len(abs_p, stored):
    b = open(abs_p, 'rb').read()
    if b[:3] == b'\x1f\x8b\x08': return stored
    return len(gzip.compress(b, 9, mtime=0))
gz_sizes = [(p, gz_len(os.path.join(SITE, p), b)) for p, b in files]
gz_over = [(p, g) for p, g in gz_sizes if g > LIMIT]
if gz_over: bad.append('有文件 gzip 后超过 25 MiB（%d 个，最大 %s %d）' % (len(gz_over), gz_over[0][0], gz_over[0][1]))
max_gz = max(gz_sizes, key=lambda x: x[1]) if gz_sizes else ('', 0)
BRAND = re.compile(r'league|\blol\b|riot', re.I)
html = {}
for p, _ in files:
    if p.endswith('.html'):
        t = open(os.path.join(SITE, p), encoding='utf-8').read()
        ok_meta = '<meta name="robots" content="noindex,nofollow"' in t
        title = re.search(r'<title>(.*?)</title>', t, re.S).group(1)
        vis = re.sub(r'<script.*?</script>|<style.*?</style>|<[^>]+>', ' ', t, flags=re.S)
        hits = BRAND.findall(vis) + BRAND.findall(title)
        html[p] = {'noindex_meta': ok_meta, 'title': title, 'brand_hits': hits}
        if not ok_meta: bad.append(p + ' 缺 noindex')
        if hits: bad.append(p + ' 可见文字含 ' + ','.join(hits))
robots = open(os.path.join(SITE, 'robots.txt')).read()
if robots.strip() != 'User-agent: *\nDisallow: /': bad.append('robots.txt 不对')
js = {}; js_all = []
for p, _ in files:
    if p.startswith('assets/') and p.endswith('.js'):
        t = open(os.path.join(SITE, p), encoding='utf-8').read()
        strs = Counter(m.group(0)[:160] for m in re.finditer(r"""(['"`])(?:(?!\1).){0,400}?\1""", t) if BRAND.search(m.group(0)))
        js[p] = {'bytes': len(t), 'debug_hooks': [k for k in ('__game', '__gap7') if k in t], 'brand_strings': strs.most_common()}
        if js[p]['debug_hooks']: bad.append(p + ' 含调试入口 ' + ','.join(js[p]['debug_hooks']))
        js_all.append(t)
js_text = ''.join(js_all)
rift = [p for p, _ in files if re.search(r'^riot/(map/map11|tex/map11__|units/sru_|audio/sru_|frontend/rift/)', p)]
has_map11 = any(p.startswith('riot/map/map11/') for p, _ in files)
has_m512 = any(p == 'riot_m512/index.json' for p, _ in files)
site_rift_js = bool(re.search(r'\.get\(\s*["\']map["\']\s*\)', js_text))
if not RIFT:
    if rift: bad.append('有峡谷素材 %d 个' % len(rift))
else:
    if not has_map11: bad.append('ARAM3D_RIFT=1 但站点缺 riot/map/map11/')
    if not has_m512: bad.append('SITE_RIFT 时 riot_m512/index.json 必须在站点里')
    # 不能只靠环境变量：NO_RIFT 被编成 true 时会折叠成固定 map12，产物里不会再读 ?map=
    if not site_rift_js: bad.append('ARAM3D_RIFT=1 但产物 JS 未见按 ?map= 选图（SITE_RIFT 可能没编进包）')
    if '召唤师峡谷' not in js_text: bad.append('ARAM3D_RIFT=1 但产物 JS 未见峡谷模式文案')
gzbad = []
for p, _ in files:
    if (p.startswith('riot/') or p.startswith('riot_m512/')) and p.endswith(('.bin', '.aclip', '.ctex', '.pmesh')):
        b = open(os.path.join(SITE, p), 'rb').read()
        if b[:3] == b'\x1f\x8b\x08':
            try: gzip.decompress(b)
            except Exception: gzbad.append(p)
if gzbad: bad.append('gzip 坏 %d 个' % len(gzbad))
by_dir = Counter(); by_dir_n = Counter()
for p, b in files:
    k = '/'.join(p.split('/')[:2]) if p.startswith('riot/') else p.split('/')[0]; by_dir[k] += b; by_dir_n[k] += 1
m512 = [(p, b) for p, b in files if p.startswith('riot_m512/')]
res = {'site': SITE, 'files': len(files), 'bytes': total, 'max_file': files[0] if files else None, 'limit_bytes': LIMIT, 'top10': files[:10],
       'max_gzip': max_gz, 'gzip_over_limit': len(gz_over),
       'by_dir': {k: {'files': by_dir_n[k], 'bytes': v} for k, v in by_dir.most_common()},
       'riot_m512': {'files': len(m512), 'bytes': sum(b for _, b in m512)},
       'rift_files': len(rift), 'site_rift': RIFT, 'site_rift_js': site_rift_js, 'has_map11': has_map11, 'has_m512_index': has_m512,
       'html': html, 'robots_txt': robots, 'js': js, 'problems': bad}
json.dump(res, open(OUT, 'w'), ensure_ascii=False, indent=1)
print(json.dumps({'files': len(files), 'bytes': total, 'max': files[0] if files else None, 'max_gzip': list(max_gz),
                  'limit_bytes': LIMIT, 'file_limit': 19000, 'site_rift': RIFT, 'rift_files': len(rift),
                  'riot_m512': res['riot_m512'], 'site_rift_js': site_rift_js, 'problems': bad}, ensure_ascii=False))
for p, b in files[:10]: print(f'  {b:>12,d}  {p}')
sys.exit(1 if bad else 0)
