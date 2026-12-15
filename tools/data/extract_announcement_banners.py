"""M5.3c 中部击杀公告横幅素材提取（输出不进 git）。
图标 / 图集：UI.wad assets/ux/announcements/*.tex 与 announcementbanners atlas。
界面定义：clientstates/gameplay/ux/announcementbanners/classicbase（SourceResolution 1600×1200）。
中文文案：Global.zh_CN.wad lol.stringtable（cdtb RstFile）。
贴图解码见 tools/convert/announce_png.ts（只解码 + 按 bin UV 裁切，不改像素）。
用法: CDTB_HASHES_DIR=research/riot_cdn research/.venv/bin/python tools/data/extract_announcement_banners.py
"""
import os, sys, json, io
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
sys.path.insert(0, os.path.join(ROOT, 'tools/fetch'))
os.environ.setdefault('CDTB_HASHES_DIR', os.path.join(ROOT, 'research/riot_cdn'))
from fetch_m0_lib import get, binjson, RAW
from cdtb.binfile import BinFile
from cdtb.rstfile import RstFile

W_UI = ['UI.wad.client']
W_ZH = ['Global.zh_CN.wad.client']
META = os.path.join(ROOT, 'assets_riot/raw/_meta')
os.makedirs(META, exist_ok=True)
PUB = os.path.join(ROOT, 'assets_riot/public/riot/rules')
os.makedirs(PUB, exist_ok=True)

TEX = [
    'assets/ux/announcements/baron_circle.tex',
    'assets/ux/announcements/dragon_circle.tex',
    'assets/ux/announcements/dragon_circle_fire.tex',
    'assets/ux/announcements/dragon_circle_water.tex',
    'assets/ux/announcements/dragon_circle_earth.tex',
    'assets/ux/announcements/dragon_circle_air.tex',
    'assets/ux/announcements/dragon_circle_hextech.tex',
    'assets/ux/announcements/dragon_circle_chemtech.tex',
    'assets/ux/announcements/sruriftherald_circle.tex',
    'assets/ux/announcements/sru_voidgrub_circle.tex',
    'assets/ux/announcements/announcementicons.tex',
    'uiautoatlas/clientstates/gameplay/ux/announcementbanners/atlas_0.tex',
]
for p in TEX:
    d = get(p, W_UI)
    print('tex', p, None if d is None else len(d))

# UI 定义
raw = get('clientstates/gameplay/ux/announcementbanners/classicbase', W_UI)
assert raw, 'classicbase missing'
ui = BinFile(io.BytesIO(raw)).to_serializable()
ents = ui.get('entries', ui)
layout = {}
for k, v in ents.items():
    if not isinstance(v, dict):
        continue
    short = k.replace('ClientStates/Gameplay/UX/AnnouncementBanners/ClassicBase/', '')
    pos = v.get('Position')
    r = pos.get('UIRect') if isinstance(pos, dict) else None
    t = v.get('TextureData') or {}
    rec = {
        'type': v.get('__type'),
        'pos': (r or {}).get('Position') if isinstance(r, dict) else None,
        'size': (r or {}).get('Size') if isinstance(r, dict) else None,
        'src': [(r or {}).get('SourceResolutionWidth'), (r or {}).get('SourceResolutionHeight')] if isinstance(r, dict) else None,
        'tex': t.get('mTextureName') if isinstance(t, dict) else None,
        'uv': t.get('mTextureUV') if isinstance(t, dict) else None,
        'font': v.get('FontDescription'),
        'align': v.get('TextAlignmentHorizontal'),
        'layer': v.get('Layer'),
    }
    layout[short] = {a: b for a, b in rec.items() if b is not None}
json.dump(layout, open(os.path.join(META, 'announcement_banner_layout.json'), 'w'), indent=1, ensure_ascii=False)
print('layout', len(layout))

# 文案
KEYS = []
sides = ['YourTeam', 'EnemyTeam']
for typ in ['Fire', 'Water', 'Earth', 'Air', 'Hextech', 'Chemtech', 'Elder']:
    for s in sides:
        KEYS += [f'game_announcement_OnKill{typ}Dragon_{s}', f'game_announcement_OnSteal{typ}Dragon_{s}']
for b in ['OnKillWorm', 'OnStealWorm', 'OnKillRiftHerald', 'OnStealRiftHerald', 'OnSummonRiftHerald',
          'OnKillVoidgrubs', 'OnStealVoidgrubs', 'OnAce', 'OnTurretDie', 'OnTurretFirstBlood',
          'OnDampenerDie']:
    for s in sides:
        KEYS.append(f'game_announcement_{b}_{s}')
KEYS += [
    'game_announcement_OnFirstBlood', 'game_announcement_OnAce',
    'game_announcement_OnChampionShutdownAnnouncement',
    'game_announcement_OnChampionPentaKillAnnouncement',
    'game_announcement_OnChampionQuadraKillAnnouncement',
    'game_announcement_OnChampionTripleKillAnnouncement',
    'game_announcement_OnChampionDoubleKillAnnouncement',
    'game_announcement_OnChampionKill_you_hero',
    'game_announcement_OnChampionKill_you_minion',
    'game_announcement_OnChampionKill_you_turret',
    'game_announcement_OnHordeSpawn', 'game_announcement_OnHeraldSpawn',
    'game_announcement_OnWormSpawn', 'game_announcement_OnDragonSpawn',
    'game_announcement_OnMinionsSpawn',
]
for i in range(1, 7):
    KEYS.append(f'game_announcement_OnKillingSpreeSet{i}')

# zh stringtable may already be cached from previous extract
st_path = os.path.join(RAW, 'data/menu/en_us/lol.stringtable')
# try wad
def load_rst():
    # prefer already extracted cache under /tmp or raw
    cands = [
        '/tmp/baron_vis/zh/data/menu/en_us/lol.stringtable',
        os.path.join(RAW, 'data/menu/zh_cn/lol.stringtable'),
        os.path.join(RAW, 'data/menu/en_us/lol.stringtable'),
    ]
    for p in cands:
        if os.path.exists(p):
            rawb = open(p, 'rb').read()
            rst = RstFile(); rst.parse_rst(io.BytesIO(rawb)); return rst, p
    d = get('data/menu/en_us/lol.stringtable', W_ZH)
    if d is None:
        return None, None
    rst = RstFile(); rst.parse_rst(io.BytesIO(d)); return rst, 'wad'
rst, src = load_rst()
texts = {}
if rst:
    for k in KEYS:
        v = rst.get(k)
        if v:
            texts[k] = v
print('strings', len(texts), 'from', src)
json.dump({'_note': 'M5.3c tools/data/extract_announcement_banners.py；文案来自 zh_CN lol.stringtable，按原 key；缺的不编造',
           'source': src, 'texts': texts}, open(os.path.join(PUB, 'announcement_banner_zh.json'), 'w'), indent=1, ensure_ascii=False)
print('done')
