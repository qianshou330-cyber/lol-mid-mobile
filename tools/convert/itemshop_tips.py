"""gap 局内商店（itemshop 第 0 批）：把原版商店提示（GeneratedTip_Item_<id>_TooltipShop）和装备名从 Global.zh_CN.wad 的 lol.stringtable 取出来，
写 .gap_assets/public/riot/itemshop/tips.zh_CN.json（Riot 文本，不进 git；前端在本地 dev server 里读）。
模板里的 @统计名@ / @数据值名@ / {{ 动态键 }} / %i:图标% 由前端第 1 批的渲染器用 wad（config/items_wad.json）的值替换；本脚本不算数值，只搬模板和动态键模板。
覆盖：config/items_wad.json 里全部装备 id（863 个）。stringtable 里找不到的 id 记在 missing。
用法: /workspace/.gapvenv/bin/python tools/convert/itemshop_tips.py"""
import json, os, re
import xxhash
from cdtb.rstfile import RstFile
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
RST = os.path.join(ROOT, '.gap_assets/inv/extracted/zh_cn/data/menu/en_us/lol.stringtable')
rst = RstFile(RST)
def kh(k): return xxhash.xxh3_64_intdigest(k.lower().encode()) & ((1 << rst.hash_bits) - 1)
def get(k): return rst.entries.get(kh(k))
W = json.load(open(os.path.join(ROOT, 'config/items_wad.json'), encoding='utf-8'))['items']
items = {}; missing = []; dyn = {}
def collect(tpl):
    for key in re.findall(r'\{\{\s*([^}]*?)\s*\}\}', tpl):
        ks = [key.replace('@ChampRange@', r) for r in ('Melee', 'Ranged')] if '@ChampRange@' in key else ([key.replace('@ItemActiveness@', a) for a in ('Active', 'Passive')] if '@ItemActiveness@' in key else [key])
        for k in ks:
            if k in dyn: continue
            v = get(k); dyn[k] = v
            if v: collect(v)
for i in sorted(W, key=lambda x: int(x) if x.isdigit() else 0):
    shop = get(f'GeneratedTip_Item_{i}_TooltipShop'); name = get(f'Item_{i}_Name')
    if shop is None and name is None: missing.append(i); continue
    items[i] = {'name': name, 'shop': shop}
    if shop: collect(shop)
out = {'_来源': 'Global.zh_CN.wad lol.stringtable（GeneratedTip_Item_<id>_TooltipShop / Item_<id>_Name / 动态键）；tools/convert/itemshop_tips.py 生成，不进 git', 'items': items, 'dyn': {k: v for k, v in dyn.items()}, 'missing': missing}
dst = os.path.join(ROOT, '.gap_assets/public/riot/itemshop/tips.zh_CN.json'); os.makedirs(os.path.dirname(dst), exist_ok=True)
json.dump(out, open(dst, 'w', encoding='utf-8'), ensure_ascii=False)
print(dst, len(items), 'items', len(dyn), 'dyn keys', 'unresolved dyn', [k for k, v in dyn.items() if v is None], 'missing ids', len(missing))
