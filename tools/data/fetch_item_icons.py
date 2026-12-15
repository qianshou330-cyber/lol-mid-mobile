"""M2 简版商店：下载 Map12 可买装备的 Data Dragon 原版图标（不进 git）。
输入：assets_riot/public/riot/ddragon/<ver>/data/zh_CN/item.json
输出：assets_riot/public/riot/ddragon/<ver>/img/item/<id>.png
用法: python3 tools/data/fetch_item_icons.py [ver]"""
import os, sys, json, urllib.request
ROOT = os.path.join(os.path.dirname(__file__), '../..')
DD = os.path.join(ROOT, 'assets_riot/public/riot/ddragon')
ver = sys.argv[1] if len(sys.argv) > 1 else json.load(open(os.path.join(DD, 'current.json'))).get('version', '16.22.1') if os.path.exists(os.path.join(DD, 'current.json')) else '16.22.1'
items = json.load(open(os.path.join(DD, ver, 'data/zh_CN/item.json')))['data']
out = os.path.join(DD, ver, 'img/item'); os.makedirs(out, exist_ok=True)
n = miss = 0
for iid, it in items.items():
    if not it.get('maps', {}).get('12'): continue
    f = it['image']['full']; dst = os.path.join(out, f)
    if os.path.exists(dst): continue
    url = f'https://ddragon.leagueoflegends.com/cdn/{ver}/img/item/{f}'
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'aram3d-local-fan-project/0.1'}), timeout=30) as r: open(dst, 'wb').write(r.read()); n += 1
    except Exception as e: print('拿不到', url, e); miss += 1
print(f'下载 {n} 个，失败 {miss} 个 -> {out}')
