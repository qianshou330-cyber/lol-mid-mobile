"""M3 水晶爆炸特效贴图：CommunityDragon characters/nexus/skins/base/particles 下的原版 png（只放本机，不进 git）。
只拿贴图，粒子逻辑自写（src/render/nexusFx.ts），不解析 Riot VFX 系统定义。
输出：assets_riot/public/riot/vfx/nexus/<file>.png
用法: python3 tools/data/fetch_nexus_vfx.py"""
import os, re, urllib.request
ROOT = os.path.join(os.path.dirname(__file__), '../..')
OUT = os.path.join(ROOT, 'assets_riot/public/riot/vfx/nexus'); os.makedirs(OUT, exist_ok=True)
BASE = 'https://raw.communitydragon.org/latest/game/assets/characters/nexus/skins/base/particles/'
UA = {'User-Agent': 'aram3d-local-fan-project/0.1'}
get = lambda u: urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60).read()
names = sorted(set(re.findall(r'href="([^"/]+\.png)"', get(BASE).decode())))
n = 0
for f in names:
    dst = os.path.join(OUT, f)
    if os.path.exists(dst): continue
    try: open(dst, 'wb').write(get(BASE + f)); n += 1
    except Exception as e: print('拿不到', f, e)
print(f'{len(names)} 张，新下载 {n} -> {OUT}')
