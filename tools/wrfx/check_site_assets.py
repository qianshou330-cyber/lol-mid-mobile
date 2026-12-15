#!/usr/bin/env python3
"""第六轮 P1 / 第七轮 检查（文末新增 Effekseer 运行时检查）：生产包里所有写死的 /riot/... 贴图路径（.png/.webp/.jpg）逐个核对站点目录。
用法：python3 check_site_textures.py <站点目录> [源码目录=src]
规则：
  - 字面量路径对应文件存在 → OK
  - 不存在，但同包 assets.json 把同名贴图映射到别的文件（如 .webp）且该文件存在 → MAPPED（wrfx 第六轮起运行时按 assets.json 解析，能加载；仍列出）
  - 都不存在 → MISSING（404）
退出码：MISSING > 0 → 1
"""
import json, os, re, sys, glob
site = sys.argv[1]; src = sys.argv[2] if len(sys.argv) > 2 else 'src'
lits = set()
files = []
for root in [src] + [d for d in ['tools'] if os.path.isdir(d)]:
    for dp, _, fs in os.walk(root):
        for f in fs:
            if f.endswith(('.ts', '.tsx', '.mts', '.js', '.mjs')): files.append(os.path.join(dp, f))
for f in files:
    for m in re.finditer(r"['\"`](/riot/[^'\"`$]+?\.(?:png|webp|jpg))['\"`]", open(f, encoding='utf8').read()):
        lits.add((m.group(1), f))
# 生产包里也扫一遍（防止构建改写）
bundle = set()
for f in glob.glob(os.path.join(site, 'assets', '*.js')):
    for m in re.finditer(r"(/riot/[^'\"`$\s]+?\.(?:png|webp|jpg))", open(f, encoding='utf8', errors='ignore').read()):
        bundle.add(m.group(1))
packmaps = {}
def mapped(url):
    m = re.match(r'^/riot/vfx/([^/]+)/tex/([^/]+)\.(png|webp|jpg)$', url)
    if not m: return None
    pk = m.group(1)
    if pk not in packmaps:
        p = os.path.join(site, 'riot', 'vfx', pk, 'assets.json'); idx = {}
        if os.path.exists(p):
            for v in json.load(open(p)).get('tex', {}).values(): idx[os.path.basename(v).rsplit('.', 1)[0]] = v
        packmaps[pk] = idx
    v = packmaps[pk].get(m.group(2))
    return f'/riot/vfx/{pk}/{v}' if v else None
refs = {}
tmpl = set()
for u, f in lits: (tmpl if ('{' in u or '}' in u) else refs.setdefault(u, set())).add(f)
for u in bundle: (tmpl.add(u) if ('{' in u or '}' in u) else refs.setdefault(u, set()).add('<bundle>'))
if tmpl: print('跳过模板字符串（运行时才拼出文件名）：', sorted(tmpl))
ok = mp = miss = 0; rows = []
for u in sorted(refs):
    if os.path.exists(site + u): ok += 1; st = 'OK'
    else:
        mu = mapped(u)
        if mu and os.path.exists(site + mu): mp += 1; st = 'MAPPED -> ' + mu
        else: miss += 1; st = 'MISSING'
    rows.append((st, u, sorted(refs[u])))
for st, u, fs in rows:
    if not st.startswith('OK'): print(st, u, fs)
wr = [r for r in rows if any('wrfx' in f for f in r[2])]
print(f'站点 {site}：引用 {len(rows)} 个，OK {ok}，MAPPED {mp}，MISSING {miss}；其中 wrfx 引用 {len(wr)} 个：' + ', '.join(f"{os.path.basename(r[1])}={r[0].split(' ')[0]}" for r in wr))
# ---- 第七轮：Effekseer 运行时（riftVfx/efkFx.ts 运行时从 /vfx/efk/ 动态加载；vite 生产配置 publicDir=false，不会被打进包，站点必须单独拷） ----
efk_miss = 0
efk_p = os.path.join(src, 'render', 'riftVfx', 'efkFx.ts')
efk_src = open(efk_p, encoding='utf8').read() if os.path.exists(efk_p) else ''
need = ['/vfx/efk/runtime/effekseer.min.js', '/vfx/efk/runtime/effekseer.wasm'] + ['/vfx/efk/' + m.group(1) for m in re.finditer(r"file: '(fx/[^']+\.efkefc)'", efk_src)]
for u in need:
    if not os.path.exists(site + u): efk_miss += 1; print('MISSING', u, ['src/render/riftVfx/efkFx.ts'])
for d in ('/vfx/efk/fx/Parts', '/vfx/efk/fx/Texture'):
    if need and not os.path.isdir(site + d): efk_miss += 1; print('MISSING 目录', d)
print(f'Effekseer：需要 {len(need)} 个文件，缺 {efk_miss}')
sys.exit(1 if (miss or efk_miss) else 0)
