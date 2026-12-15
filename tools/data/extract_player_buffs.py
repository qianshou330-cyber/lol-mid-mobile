"""M5.3c 原版 PlayerBuffs 栏素材提取（输出不进 git）。
图标：从 Global.wad / DATA.wad 取原版 DDS，PIL 解码成 png，不改像素。
界面图集 / 定义：UI.wad 的 playerframe atlas 和 uibase.bin。
中文提示：Global.zh_CN.wad 的 lol.stringtable（cdtb RstFile，按 key 哈希查）。
用法: CDTB_HASHES_DIR=research/riot_cdn research/.venv/bin/python tools/data/extract_player_buffs.py
"""
import os, sys, json, io
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
sys.path.insert(0, os.path.join(ROOT, 'tools/fetch'))
os.environ.setdefault('CDTB_HASHES_DIR', os.path.join(ROOT, 'research/riot_cdn'))
from fetch_m0_lib import get, binjson, RAW
from PIL import Image
from cdtb.rstfile import RstFile

PUB = os.path.join(ROOT, 'assets_riot/public/riot/hud/buffs')
os.makedirs(PUB, exist_ok=True)
META = os.path.join(ROOT, 'assets_riot/public/riot/rules')
os.makedirs(META, exist_ok=True)

W_GLOBAL = ['Global.wad.client']
W_DATA = ['DATA.wad.client']
W_UI = ['UI.wad.client']
W_ZH = ['Global.zh_CN.wad.client']

# (key, dest_png_name, wad_path, wad_list)
ICONS = [
    ('red', 'crestofcinders.png', 'assets/characters/s3_lizardelder/hud/icons2d/crestofcinders.dds', W_GLOBAL),
    ('blue', 's3_crestoftheancientgolem.png', 'assets/characters/s3_ancientgolem/hud/icons2d/s3_crestoftheancientgolem.dds', W_GLOBAL),
    ('baron', 'exaltedwithbaron.png', 'assets/shared/spells/icons2d/exaltedwithbaron.dds', W_GLOBAL),
    ('baron_alt', 'exaltedwithbaronnashor.png', 'data/spells/icons2d/exaltedwithbaronnashor.dds', W_DATA),
    ('herald', 'riftheraldbuff.png', 'assets/spells/icons2d/riftheraldbuff.dds', W_GLOBAL + W_DATA),
    ('herald_item', '3513_eyeoftheherald.png', 'assets/items/icons2d/3513_eyeoftheherald.dds', W_GLOBAL),
    ('herald_data', 'riftheraldbuff_data.png', 'data/shared/spells/icons2d/riftheraldbuff.dds', W_DATA),
    ('void_hunger', 'hungerofthevoid.png', 'assets/shared/spells/icons2d/hungerofthevoid.dds', W_GLOBAL),
    ('void_touch', 'touchofthevoid.png', 'assets/shared/spells/icons2d/touchofthevoid.dds', W_GLOBAL),
    ('dragon_stack', 'dragonbuff_stack.png', 'assets/spells/icons2d/dragonbuff_stack.dds', W_GLOBAL + W_DATA),
    ('dragon_final', 'dragonbuff_final.png', 'assets/spells/icons2d/dragonbuff_final.dds', W_GLOBAL + W_DATA),
    ('dragon_fire', 'dragonbufffire.png', 'data/spells/icons2d/dragonbufffire.dds', W_DATA),
    ('dragon_water', 'dragonbuffwater.png', 'data/spells/icons2d/dragonbuffwater.dds', W_DATA),
    ('dragon_earth', 'dragonbuffearth.png', 'data/spells/icons2d/dragonbuffearth.dds', W_DATA),
    ('dragon_air', 'dragonbuffair.png', 'data/spells/icons2d/dragonbuffair.dds', W_DATA),
    ('soul_infernal', 'dragonsouliconinfernal.png', 'data/shared/spells/icons2d/dragonsouliconinfernal.dds', W_DATA),
    ('soul_ocean', 'dragonsouliconocean.png', 'data/shared/spells/icons2d/dragonsouliconocean.dds', W_DATA),
    ('soul_mountain', 'dragonsouliconmountain.png', 'data/shared/spells/icons2d/dragonsouliconmountain.dds', W_DATA),
    ('soul_cloud', 'dragonsouliconcloud.png', 'data/shared/spells/icons2d/dragonsouliconcloud.dds', W_DATA),
    ('soul_hextech', 'dragonsouliconhextech.png', 'data/shared/spells/icons2d/dragonsouliconhextech.dds', W_DATA),
    ('soul_chemtech', 'dragonsouliconchemtech.png', 'data/shared/spells/icons2d/dragonsouliconchemtech.dds', W_DATA),
    ('stage1_infernal', 'stage1infernaldrake.png', 'data/shared/spells/icons2d/stage1infernaldrake.dds', W_DATA),
    ('stage2_infernal', 'stage2infernaldrake.png', 'data/shared/spells/icons2d/stage2infernaldrake.dds', W_DATA),
    ('stage3_infernal', 'stage3infernaldrake.png', 'data/shared/spells/icons2d/stage3infernaldrake.dds', W_DATA),
    ('buffcamp_red', 'buffcampred.png', 'data/spells/icons2d/buffcampred.dds', W_DATA),
    ('buffcamp_blue', 'buffcampblue.png', 'data/spells/icons2d/buffcampblue.dds', W_DATA),
    ('elder_debuff_icon', 'elder_dragon_debuff.png', 'data/characters/sru_dragon_elder/hud/icons2d/dragon_debuff.dds', W_DATA),
]

# extra candidate elder icons — try common names
for name in (
    'data/spells/icons2d/elderdragonbuff.dds',
    'data/shared/spells/icons2d/elderdragonbuff.dds',
    'assets/spells/icons2d/elderdragonbuff.dds',
    'data/spells/icons2d/elder_dragon_buff.dds',
    'data/shared/spells/icons2d/dragonsouliconelder.dds',
    'assets/spells/icons2d/dragonbuff_elder.dds',
    'data/spells/icons2d/sru_dragon_elder.dds',
):
    ICONS.append(('elder_try', os.path.basename(name).replace('.dds', '.png'), name, W_DATA + W_GLOBAL))

UI_FILES = [
    'clientstates/gameplay/ux/lol/playerframe/uibase',
    'gameplay/playerframe.uibase.bin',
    'gameplay.playerframe.bin',
    'uiautoatlas/clientstates/gameplay/ux/lol/playerframe/atlas_0.dds',
    'uiautoatlas/clientstates/gameplay/ux/lol/playerframe/atlas_0.tex',
]

TOOLTIP_KEYS = [
    'game_buff_tooltip_ExaltedWithBaronNashor',
    'game_buff_tooltip_HandOfBaron',
    'game_buff_tooltip_BlessingoftheLizardElder',
    'game_buff_tooltip_CrestoftheAncientGolem',
    'game_buff_tooltip_ElderDragonBuff',
    'game_buff_tooltip_RiftHeraldBuff',
    'game_buff_display_name_ExaltedWithBaronNashor',
    'game_buff_display_name_HandOfBaron',
    'game_buff_display_name_BlessingoftheLizardElder',
    'game_buff_display_name_CrestoftheAncientGolem',
    'game_buff_display_name_ElderDragonBuff',
    'game_buff_display_name_RiftHeraldBuff',
    'game_spell_display_name_3513',
    'game_item_displayname_3513',
    'game_item_description_3513',
    'game_buff_tooltip_HungerOfTheVoid',
    'game_buff_tooltip_TouchOfTheVoid',
    'game_buff_display_name_HungerOfTheVoid',
    'game_buff_display_name_TouchOfTheVoid',
    'game_buff_tooltip_DragonBuff',
    'game_buff_tooltip_DragonSoul',
    'game_buff_display_name_AspectOfTheDragon',
]

out = {'_note': 'M5.3c tools/data/extract_player_buffs.py；图标是 wad 里原版 DDS 转 png（不改像素）；缺的标 missing', 'icons': {}, 'ui': {}, 'tooltips': {}, 'missing': []}

def to_png(src_bytes, dst):
    im = Image.open(io.BytesIO(src_bytes)).convert('RGBA')
    im.save(dst)
    return im.size

for key, png, path, wads in ICONS:
    data = get(path, wads)
    if not data:
        out['missing'].append(path)
        continue
    dst = os.path.join(PUB, png)
    try:
        size = to_png(data, dst)
    except Exception as e:
        print('decode fail', path, e)
        out['missing'].append(path + f' (decode {e})')
        continue
    rec = {'png': f'/riot/hud/buffs/{png}', 'source': path, 'size': list(size), 'key': key}
    out['icons'].setdefault(key, rec) if key != 'elder_try' else out['icons'].setdefault(png.replace('.png',''), rec)
    print('icon', key, png, size)

for path in UI_FILES:
    data = get(path, W_UI)
    if not data:
        out['missing'].append(path)
        continue
    rec = {'raw': path, 'bytes': len(data)}
    if path.endswith('.dds'):
        png = 'playerframe_atlas_0.png'
        try:
            size = to_png(data, os.path.join(PUB, png))
            rec['png'] = f'/riot/hud/buffs/{png}'
            rec['size'] = list(size)
        except Exception as e:
            rec['decode'] = str(e)
    elif path.endswith('.bin') or path.endswith('uibase'):
        # 试着当 bin 解析，失败就只留 raw
        try:
            j = binjson(path, W_UI)
            jpath = os.path.join(RAW, '_meta', os.path.basename(path).replace('/', '_') + '.json')
            os.makedirs(os.path.dirname(jpath), exist_ok=True)
            json.dump(j, open(jpath, 'w'), ensure_ascii=False, indent=1)
            rec['json'] = jpath
            # 抽出名字里带 Buff 的节点，方便对照
            names = []
            def walk(o):
                if isinstance(o, dict):
                    for k, v in o.items():
                        if isinstance(v, str) and 'buff' in v.lower(): names.append(v)
                        if k.lower().endswith('name') and isinstance(v, str): names.append(f'{k}={v}')
                        walk(v)
                elif isinstance(o, list):
                    for v in o: walk(v)
            walk(j)
            rec['buffish'] = sorted(set(names))[:80]
        except Exception as e:
            rec['parse'] = str(e)
    out['ui'][path] = rec
    print('ui', path, rec.keys())

# 中文 stringtable
st_path = 'data/menu/en_us/lol.stringtable'
# 已有的审计副本优先
local_st = '/tmp/baron_vis/zh/data/menu/en_us/lol.stringtable'
st_data = open(local_st, 'rb').read() if os.path.exists(local_st) else get(st_path, W_ZH)
if st_data:
    if not os.path.exists(os.path.join(RAW, st_path)):
        os.makedirs(os.path.join(RAW, os.path.dirname(st_path)), exist_ok=True)
        open(os.path.join(RAW, st_path), 'wb').write(st_data)
    rst = RstFile()
    # try common APIs
    loaded = False
    for meth in ('read', 'load', 'from_bytes', 'decode'):
        if hasattr(rst, meth):
            try:
                getattr(rst, meth)(io.BytesIO(st_data) if meth != 'from_bytes' else st_data)
                loaded = True
                break
            except TypeError:
                try:
                    getattr(rst, meth)(st_data)
                    loaded = True
                    break
                except Exception:
                    pass
            except Exception as e:
                print('rst', meth, e)
    if not loaded:
        try:
            rst = RstFile(io.BytesIO(st_data))
            loaded = True
        except Exception as e:
            try:
                rst = RstFile(st_data)
                loaded = True
            except Exception as e2:
                print('RstFile construct fail', e, e2)
                out['tooltips']['_error'] = f'{e} / {e2}'
    if loaded:
        # inspect API
        keys_attr = [a for a in dir(rst) if not a.startswith('_')]
        print('RstFile attrs', keys_attr)
        out['tooltips']['_api'] = keys_attr
        def lookup(k):
            for fn in ('get', 'find', '__getitem__'):
                if hasattr(rst, fn):
                    try:
                        v = getattr(rst, fn)(k)
                        if v: return v
                    except Exception:
                        pass
            # hash dict
            for attr in ('entries', 'strings', 'data', 'keys'):
                d = getattr(rst, attr, None)
                if isinstance(d, dict):
                    if k in d: return d[k]
            return None
        for k in TOOLTIP_KEYS:
            v = lookup(k)
            out['tooltips'][k] = v
            print('tip', k, (v[:80] + '…') if isinstance(v, str) and len(v) > 80 else v)
else:
    out['missing'].append(st_path)

dst = os.path.join(META, 'player_buffs.json')
json.dump(out, open(dst, 'w'), ensure_ascii=False, indent=1)
print('->', dst)
print('icons', list(out['icons']))
print('missing', out['missing'])
