"""召唤师技能 gap B0：从 Riot 公开补丁 CDN 上的原版 wad 按需拉 7 个召唤师技能图标（HTTP Range，只下需要的 chunk）。
图标文件名取自客户端 bin 的 mImgIconName（shared.cdtb.bin.json，见 extract_summoners.py ext）。
输出（不进 git，.gap_assets 在 .git/info/exclude 里）：
  .gap_assets/summoners/raw/<wad 原路径>.dds   原版 DDS
  .gap_assets/public/riot/hud/summoners/<名>.png  PIL 解码转 PNG，不改像素
  .gap_assets/summoners/icons_report.json       来源 wad / 路径 / 字节数
用法: /workspace/aram3d/research/.venv/bin/python tools/data/fetch_summoner_icons.py"""
import os, sys, io, json
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
sys.path.insert(0, os.path.join(ROOT, 'tools/fetch'))
os.environ.setdefault('CDTB_HASHES_DIR', '/workspace/aram3d/research/riot_cdn')
from wadfetch import PatcherManifest, RemoteFile, wad_toc, wad_read, STATS
import xxhash
from PIL import Image
MANIFEST = '/workspace/aram3d/research/riot_cdn/game.manifest'
RAW = os.path.join(ROOT, '.gap_assets/summoners/raw'); PUB = os.path.join(ROOT, '.gap_assets/public/riot/hud/summoners')
os.makedirs(RAW, exist_ok=True); os.makedirs(PUB, exist_ok=True)
# 技能 → (wad 内路径, 依次尝试的 wad)。雪球 Summoner_Mark.dds 在 data/spells/icons2d/ 下
ICONS = {  # 文件名 = bin mImgIconName；同名文件在 DATA.wad 的 data/spells/icons2d/ 和 Map12.wad 的 assets/spells/icons2d/ 都可能有，按顺序取第一个
  'SummonerFlash': 'summoner_flash', 'SummonerDot': 'summonerignite', 'SummonerHeal': 'summoner_heal', 'SummonerBarrier': 'summonerbarrier',
  'SummonerBoost': 'summoner_boost', 'SummonerExhaust': 'summoner_exhaust', 'SummonerHaste': 'summoner_haste', 'SummonerSnowball': 'summoner_mark',
  # gap B3b/B5：传送升级前 / 后（德邦 12-04 批准；同样只存 .gap_assets）
  'SummonerTeleport': 'summoner_teleport_new', 'S12_SummonerTeleportUpgrade': 'unleashed_teleport_new',
}
DIRS = ['data/spells/icons2d', 'assets/spells/icons2d']
WADS = ['DATA/FINAL/Global.wad.client', 'FINAL/DATA.wad.client', 'Maps/Shipping/Map12.wad.client', 'Maps/Shipping/Common.wad.client']
man = PatcherManifest(MANIFEST); _w = {}
def wad(sfx):
    if sfx not in _w:
        pf = [f for f in man.files.values() if f.name.endswith(sfx)]
        if len(pf) != 1: _w[sfx] = None; return None
        rf = RemoteFile(pf[0]); _, ents = wad_toc(rf); _w[sfx] = (rf, {e['hash']: e for e in ents})
    return _w[sfx]
rep = {}
for sp, nm in ICONS.items():
    data = None; src = None; path = None
    for d in DIRS:
        path = f'{d}/{nm}.dds'; dst = os.path.join(RAW, path)
        if os.path.exists(dst): data = open(dst, 'rb').read(); src = 'cache'; break
        h = xxhash.xxh64_intdigest(path)
        for sfx in WADS:
            w = wad(sfx)
            if w and h in w[1]: data = wad_read(w[0], w[1][h]); src = sfx; break
        if data: os.makedirs(os.path.dirname(dst), exist_ok=True); open(dst, 'wb').write(data); break
    if not data: print('MISSING', sp, path); rep[sp] = {'path': path, 'missing': True}; continue
    png = os.path.join(PUB, os.path.basename(path)[:-4] + '.png')
    Image.open(io.BytesIO(data)).convert('RGBA').save(png)
    rep[sp] = {'path': path, 'wad': src, 'ddsBytes': len(data), 'png': '/riot/hud/summoners/' + os.path.basename(png), 'pngBytes': os.path.getsize(png)}
    print('OK', sp, src, len(data), png)
rep['_download'] = {'chunkBytes': STATS['bytes'], 'chunks': STATS['chunks'], 'manifest': MANIFEST}
json.dump(rep, open(os.path.join(ROOT, '.gap_assets/summoners/icons_report.json'), 'w'), indent=1, ensure_ascii=False)
print(json.dumps(rep['_download']))
