"""M5.3c 峡谷野怪特效：从 map11.bin 导出男爵/小龙光环，以及先锋、巢虫（虏虫）、男爵死亡的原版 VfxSystemDefinitionData。
先锋之眼持有者身上的 Buff_Ready / Constant_Buff：旧格式 troybin 在当前 DATA.wad 缺失，改从
assets_riot/raw/cdragon/shared.cdtb.bin.json（CommunityDragon 对客户端 bin 的导出，
URL raw.communitydragon.org/latest/game/data/shared.cdtb.bin.json；本机缓存
mtime 2026-11-22 21:48 北京时间，sha256 416c6079630b7f50c50d4176e5ef05d7ad8855dc19d75887c4dfd742622238cf，
8906115 字节；工程同期 Data Dragon 16.22.1）读取同名现代 VfxSystemDefinitionData。
红/蓝 buff 不在本转换器，仍走旧格式 troybin。
产物：assets_riot/public/riot/vfx/jungle/defs.json（再跑 VFX_PACK=jungle npx tsx tools/convert/vfx_assets.ts）。
贴图/网格从 Map11/Common/Global wad 补拉到 assets_riot/raw（需 ARAM3D_ALLOW_MAP11=1）。
男爵死亡系统在角色 skin0.bin（及 linked multi bin），不在 map11.bin 的 Particles 里。
不进 git。"""
import sys, os, json, io
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../fetch'))
sys.path.insert(0, os.path.dirname(__file__))
os.environ.setdefault('ARAM3D_ALLOW_MAP11', '1')
import fetch_m0_lib as L
import vfx_parse as P
from cdtb.binfile import BinFile

BIN = os.path.join(L.RAW, '_meta', '_map11_bin.json')
PUB = os.path.join(L.ROOT, 'assets_riot/public/riot/vfx/jungle')
SHARED_BIN = os.path.join(L.RAW, 'cdragon/shared.cdtb.bin.json')
os.makedirs(PUB, exist_ok=True)
WADS = [
    'Maps/Shipping/Map11.wad.client',
    'DATA/FINAL/Global.wad.client',
    'Maps/Shipping/Common.wad.client',
    'Maps/Shipping/Map12.wad.client',
]
# 上一批光环 + 本批 map11 Shared/Particles（先锋之眼引导/冲撞、巢虫对建筑 DoT）
NAMES = [
    'SRX_Buf_Baron', 'SRX_Buf_Baron_Child',
    'SRX_Drake_Buf_Infernal', 'SRX_Drake_Buf_Ocean', 'SRX_Drake_Buf_Mountain', 'SRX_Drake_Buf_Cloud',
    'SRE_Dragon_Hextech_Soul_Buff',
    'SRE_Dragon_ChemTech_Soul_Buff', 'SRE_Dragon_ChemTech_Soul_Persistent', 'SRE_Dragon_Chemtech_Soul_Persistent_Child',
    'SRX_Elder_Drake_Flames_Buff', 'SRX_Elder_Drake_Activation_Buff',
    # 峡谷先锋（map11 Default Resources 里的 VfxSystem）
    'SRT_2024_RiftHerald_Shield', 'SRT_2024_RiftHerald_SledAbsorb',
    'SRT_2024_RiftHerald_SledBeam', 'SRT_2024_RiftHerald_SledDash', 'SRT_2024_RiftHerald_SledImpact',
    'SRU_RiftHerald_Summon_Channel',
    # 虚空幼虫 / 巢虫（对防御塔 / 枢纽 / 水晶的层数 DoT + 护盾 + 施法）
    'SRT_2024_Horde_DoT_Tar_1', 'SRT_2024_Horde_DoT_Tar_2', 'SRT_2024_Horde_DoT_Tar_3',
    'SRT_2024_Horde_DoT_Tar_4', 'SRT_2024_Horde_DoT_Tar_5', 'SRT_2024_Horde_DoT_Tar_Child',
    'SRT_2024_Horde_DoT_InhibTar_1', 'SRT_2024_Horde_DoT_InhibTar_2', 'SRT_2024_Horde_DoT_InhibTar_3',
    'SRT_2024_Horde_DoT_InhibTar_4', 'SRT_2024_Horde_DoT_InhibTar_5',
    'SRT_2024_Horde_DoT_NexusTar_1', 'SRT_2024_Horde_DoT_NexusTar_2', 'SRT_2024_Horde_DoT_NexusTar_3',
    'SRT_2024_Horde_DoT_NexusTar_4', 'SRT_2024_Horde_DoT_NexusTar_5',
    'SRT_2024_Horde_Shield', 'SRT_2024_Horde_Summoner_Cas',
]
# 男爵死亡：角色 bin 里的系统（不在 map11 Particles/Default）
BARON_DEATH = [
    'Characters/SRU_Baron/Skins/Skin0/Particles/SRU_Baron_Base_Death',
    'Characters/SRU_Baron/Skins/Skin0/Particles/SRU_Baron_Base_Death_child',
]
BARON_BINS = [
    'data/characters/sru_baron/skins/skin0.bin',
    'data/characters/sru_baron/sru_baron.bin',
    'data/characters/sru_baron/sru_baron_multi_skins_skin0_skins_skin7_skins_skin9.bin',
    'data/characters/sru_baron/sru_baron_multi_skins_skin0_skins_skin9.bin',
]

def load_bin_systems(path):
    d = L.get(path, WADS)
    if not d:
        print('MISSING bin', path); return {}
    j = BinFile(io.BytesIO(d)).to_serializable()
    return {k: v for k, v in j.items() if isinstance(v, dict) and v.get('__type') == 'VfxSystemDefinitionData'}

def stitch_children(sysd, by, keys):
    """原版 child 标识常用 effect=完整路径，运行时只认 effectKey + champions.keys"""
    for em in sysd.get('emitters') or []:
        for ident in (em.get('children') or {}).get('ids') or []:
            eff = ident.get('effect') or ident.get('effectKey')
            if not eff: continue
            if '/' in str(eff):
                ident['effect'] = eff
                ident.setdefault('effectKey', str(eff).split('/')[-1])
                keys[ident['effectKey']] = eff
            else:
                ident.setdefault('effectKey', eff)
                ek = ident['effectKey']
                if ek in by:
                    keys[ek] = by[ek][0] if isinstance(by[ek], tuple) else ek if ek.startswith('Characters/') or ek.startswith('Shared/') or ek.startswith('Maps/') else by[ek][0] if ek in by else None
                    if ek in by:
                        keys[ek] = by[ek][0] if isinstance(by[ek], (list, tuple)) else (by[ek] if isinstance(by[ek], str) else by[ek][0])
                # hashed key: look up later from resource maps / path list

def main():
    j = json.load(open(BIN))
    by = {k.split('/')[-1]: (k, v) for k, v in j.items() if isinstance(v, dict)}
    out = {'systems': {}, 'assets': {}}
    keys = {}
    missing = []
    for name in NAMES:
        hit = by.get(name)
        if not hit:
            hit = next(((k, v) for k, v in j.items() if k.split('/')[-1].lower() == name.lower() and isinstance(v, dict)), None)
        if not hit:
            missing.append(name); print('MISSING system', name); continue
        path, v = hit
        sysd = P.system(path, v)
        stitch_children(sysd, by, keys)
        out['systems'][path] = sysd
        print('OK', path, 'emitters', len(sysd.get('emitters') or []))

    # 先锋之眼持有者身上：旧 troybin 缺失，改用 cdragon/shared 的现代 VfxSystemDefinitionData
    # Shared/Particles/SRU_RiftHerald_Buff_Ready（拿到时一次性）
    # Shared/Particles/SRU_RiftHerald_Constant_Buff（持有期间持续）
    EYE = [
        'Shared/Particles/SRU_RiftHerald_Buff_Ready',
        'Shared/Particles/SRU_RiftHerald_Constant_Buff',
    ]
    shared = json.load(open(SHARED_BIN)) if os.path.exists(SHARED_BIN) else {}
    for path in EYE:
        v = shared.get(path)
        if not isinstance(v, dict) or v.get('__type') != 'VfxSystemDefinitionData':
            missing.append(path); print('MISSING system (shared)', path); continue
        sysd = P.system(path, v)
        shared_by = {k.split('/')[-1]: (k, vv) for k, vv in shared.items() if isinstance(vv, dict)}
        stitch_children(sysd, {**by, **shared_by}, keys)
        out['systems'][path] = sysd
        print('OK', path, 'emitters', len(sysd.get('emitters') or []), 'source=cdragon/shared.cdtb.bin.json')

    # 男爵死亡：从角色 bin 取
    baron_sys = {}
    for bp in BARON_BINS:
        baron_sys.update(load_bin_systems(bp))
    # 也解析 skin0 的 ResourceResolver，把哈希键补进 keys
    skin = os.path.join(L.RAW, 'data/characters/sru_baron/skins/skin0.bin')
    if os.path.exists(skin):
        sj = BinFile(io.BytesIO(open(skin, 'rb').read())).to_serializable()
        for v in sj.values():
            if isinstance(v, dict) and v.get('__type') == 'ResourceResolver':
                for rk, rv in (v.get('resourceMap') or {}).items():
                    keys[rk] = rv
                    if isinstance(rk, str) and rk.startswith('{') and isinstance(rv, str):
                        keys[str(rv).split('/')[-1]] = rv
    baron_by = {k.split('/')[-1]: (k, v) for k, v in baron_sys.items()}
    for path in BARON_DEATH:
        v = baron_sys.get(path)
        if not v:
            name = path.split('/')[-1]
            hit = baron_by.get(name) or next(((k, vv) for k, vv in baron_sys.items() if k.split('/')[-1].lower() == name.lower()), None)
            if hit: path, v = hit
        if not v:
            missing.append(path); print('MISSING system', path); continue
        sysd = P.system(path, v)
        stitch_children(sysd, {**by, **{k.split('/')[-1]: (k, vv) for k, vv in baron_sys.items()}}, keys)
        # 把哈希 effectKey 解成完整路径
        for em in sysd.get('emitters') or []:
            for ident in (em.get('children') or {}).get('ids') or []:
                ek = ident.get('effectKey') or ident.get('effect')
                if ek and ek in keys:
                    ident.setdefault('effect', keys[ek])
                    ident['effectKey'] = str(keys[ek]).split('/')[-1] if '/' in str(keys[ek]) else ident.get('effectKey', ek)
                    keys[ident['effectKey']] = keys[ek] if '/' in str(keys[ek]) else keys.get(ek, keys[ek])
        out['systems'][path] = sysd
        print('OK', path, 'emitters', len(sysd.get('emitters') or []))

    out['champions'] = {'_jungle': {'keys': keys}}
    assets = {'tex': {}, 'scb': {}, 'skinned': []}
    for p in sorted(P.TEXS):
        d = L.get(p, WADS); assets['tex'][p] = bool(d)
    for p in sorted(P.MESHES):
        d = L.get(p, WADS); assets['scb'][p] = bool(d)
    for skn, skl, anm in sorted(P.SKINNED):
        ok = True
        for x in (skn, skl, anm):
            if x:
                if not L.get(x, WADS): ok = False
        assets['skinned'].append({'skn': skn, 'skl': skl, 'anm': anm, 'ok': ok})
    out['assets'] = assets
    json.dump(out, open(os.path.join(PUB, 'defs.json'), 'w'), indent=1)
    nem = sum(len(s['emitters']) for s in out['systems'].values())
    rep = {
        'systems': {p.split('/')[-1]: len(s['emitters']) for p, s in out['systems'].items()},
        'emitters': nem, 'keys': keys,
        'tex': [sum(assets['tex'].values()), len(assets['tex'])],
        'scb': [sum(assets['scb'].values()), len(assets['scb'])],
        'skinned': [sum(x['ok'] for x in assets['skinned']), len(assets['skinned'])],
        'missingTex': [p for p, ok in assets['tex'].items() if not ok],
        'missingScb': [p for p, ok in assets['scb'].items() if not ok],
        'missingSkinned': [x for x in assets['skinned'] if not x['ok']],
        'missingSystems': missing,
    }
    json.dump(rep, open(os.path.join(PUB, 'report.json'), 'w'), indent=1)
    print(json.dumps(rep, indent=1, ensure_ascii=False))

if __name__ == '__main__':
    main()
