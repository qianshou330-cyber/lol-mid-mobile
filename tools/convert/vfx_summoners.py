"""gap B8：召唤师技能原版粒子（VfxSystemDefinitionData，Shared 表 = 本机已有的 shared.cdtb.bin.json）→ 数据包 summoners。
只导出 GlobalResourceResolver（{d2343ed1}）里登记、且有召唤师技能对应的系统；没有的（闪现 / 治疗 / 屏障 / 净化 / 疾跑）只报告、不替代。
产物（不进 git，.gap_assets 在 .git/info/exclude 里；不写 assets_riot）：
  .gap_assets/public/riot/vfx/summoners/defs.json、report.json
  .gap_assets/summoners/vfx_raw/<wad 原路径>   依赖贴图 / 网格原文件
贴图来源顺序：assets_riot/raw（只读，已有的直接用）→ .gap_assets/summoners/vfx_raw → 原版 wad（获取方式同 B0 图标：wadfetch 按块读，先查共享 chunk_cache）。
GAP_OFFLINE=1：禁止任何网络请求，缓存里没有就记 MISSING。
再跑 npx tsx tools/convert/vfx_assets_gap.ts 把贴图 / 网格转成运行时格式。
用法: GAP_OFFLINE=1 /workspace/aram3d/research/.venv/bin/python tools/convert/vfx_summoners.py"""
import sys, os, json
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
sys.path.insert(0, os.path.join(ROOT, 'tools/fetch')); sys.path.insert(0, os.path.dirname(__file__))
os.environ.setdefault('CDTB_HASHES_DIR', '/workspace/aram3d/research/riot_cdn')
if os.environ.get('GAP_OFFLINE') == '1':
    import urllib.request
    def _deny(*a, **k): raise RuntimeError('GAP_OFFLINE：禁止联网')
    urllib.request.urlopen = _deny
    import time; time.sleep = lambda *_: None  # 离线时 wadfetch 的重试退避不用等
import wadfetch as WF
import xxhash
import vfx_parse as P

RO_RAW = '/workspace/aram3d/assets_riot/raw'
RAW = os.path.join(ROOT, '.gap_assets/summoners/vfx_raw')
PUB = os.path.join(ROOT, '.gap_assets/public/riot/vfx/summoners')
SHARED_JSON = os.path.join(RO_RAW, 'cdragon/shared.cdtb.bin.json')
MANIFEST = '/workspace/aram3d/research/riot_cdn/game.manifest'
WADS = ['DATA/FINAL/Global.wad.client', 'Maps/Shipping/Common.wad.client', 'Maps/Shipping/Map12.wad.client', 'FINAL/DATA.wad.client']
# 技能 → 系统（GlobalResourceResolver 键名）；用途见 summonerFx.ts
SPELLS = {
    'SummonerDot': ['Global_SS_Ignite', 'Global_SS_Ignite_Tick'],
    'SummonerExhaust': ['Global_SS_Exhaust', 'Global_Slow'],
    'SummonerHaste': ['Global_Haste'],
    'SummonerSnowball': ['Summoner_Snowball_Mis', 'Summoner_Snowball_Mis_Enemy', 'Summoner_Snowball_Explosion', 'Summoner_Snowball_Tagged',
                         'Summoner_Snowball_Tag_Activation', 'Summoner_Snowball_Dash', 'Summoner_Snowball_Dash_Cast', 'Summoner_Snowball_Dash_Arrival'],
    'SummonerTeleport': ['Teleport_Charge', 'Teleport_Active', 'Teleport_VerticalBeam', 'Teleport_Arrival', 'Teleport_Travel_Unit_Ally',
                         'Teleport_Travel_Unit_Enemy', 'SummonerTeleportUpgrade_transform'],
}
NOT_FOUND = ['SummonerFlash', 'SummonerHeal', 'SummonerBarrier', 'SummonerBoost']

_man = None; _w = {}
def wad(sfx):
    global _man
    if _man is None: _man = WF.PatcherManifest(MANIFEST)
    if sfx not in _w:
        pf = [f for f in _man.files.values() if f.name.endswith(sfx)]
        if len(pf) != 1: _w[sfx] = None; return None
        try: rf = WF.RemoteFile(pf[0]); _, ents = WF.wad_toc(rf); _w[sfx] = (rf, {e['hash']: e for e in ents})
        except Exception as e: print('  wad 不可用', sfx, e); _w[sfx] = None
    return _w[sfx]

SRC = {}
def get(path):
    path = path.lower()
    for base, tag in ((RO_RAW, 'assets_riot/raw'), (RAW, 'gap cache')):
        f = os.path.join(base, path)
        if os.path.exists(f): SRC[path] = tag; return True
    h = xxhash.xxh64_intdigest(path)
    for sfx in WADS:
        w = wad(sfx)
        if not w or h not in w[1]: continue
        try: d = WF.wad_read(w[0], w[1][h])
        except Exception as e: print('  读失败', path, sfx, e); continue
        dst = os.path.join(RAW, path); os.makedirs(os.path.dirname(dst), exist_ok=True); open(dst, 'wb').write(d)
        SRC[path] = sfx; print('  OK %8d %s [%s]' % (len(d), path, sfx)); return True
    SRC[path] = None; return False

def main():
    os.makedirs(PUB, exist_ok=True)
    shared = json.load(open(SHARED_JSON, encoding='utf-8'))
    res = shared['{d2343ed1}']['resourceMap']
    out = {'systems': {}, 'champions': {'_summoners': {'keys': {}}}, 'spells': {}}
    missing = []
    for sp, keys in SPELLS.items():
        out['spells'][sp] = {}
        for k in keys:
            path = res.get(k); v = shared.get(path) if path else None
            if not v or v.get('__type') != 'VfxSystemDefinitionData': missing.append(k); print('MISSING system', k); continue
            out['systems'][path] = P.system(path, v); out['spells'][sp][k] = path; out['champions']['_summoners']['keys'][k] = path
            print('OK', sp, path, 'emitters', len(out['systems'][path].get('emitters') or []))
    # 子粒子 effectKey 也要能解析：把子系统一并导出（同样只取 Shared 解析表里有的）
    todo = list(out['systems'].values())
    while todo:
        s = todo.pop()
        for e in s.get('emitters') or []:
            for idd in ((e.get('children') or {}).get('ids') or []):
                key = idd.get('effectKey') or idd.get('effectName')
                path = res.get(key) if isinstance(key, str) else None
                if path and path not in out['systems'] and isinstance(shared.get(path), dict):
                    out['systems'][path] = P.system(path, shared[path]); out['champions']['_summoners']['keys'][key] = path; todo.append(out['systems'][path]); print('  child', path)
    assets = {'tex': {}, 'scb': {}, 'skinned': []}
    for p in sorted(P.TEXS): assets['tex'][p] = get(p)
    for p in sorted(P.MESHES): assets['scb'][p] = get(p)
    for skn, skl, anm in sorted(P.SKINNED):
        ok = all(get(x) for x in (skn, skl, anm) if x); assets['skinned'].append({'skn': skn, 'skl': skl, 'anm': anm, 'ok': ok})
    out['assets'] = assets
    json.dump(out, open(os.path.join(PUB, 'defs.json'), 'w'), indent=1)
    rep = {'spells': out['spells'], 'notFound': {s: '原版 Shared 解析表 / bin 里没有该技能的粒子系统（未找到）' for s in NOT_FOUND},
           'missingSystems': missing, 'tex': [sum(assets['tex'].values()), len(assets['tex'])], 'scb': [sum(assets['scb'].values()), len(assets['scb'])],
           'skinned': [sum(x['ok'] for x in assets['skinned']), len(assets['skinned'])],
           'missingTex': [p for p, ok in assets['tex'].items() if not ok], 'missingScb': [p for p, ok in assets['scb'].items() if not ok],
           'source': SRC, 'download': dict(WF.STATS), 'offline': os.environ.get('GAP_OFFLINE') == '1'}
    json.dump(rep, open(os.path.join(PUB, 'report.json'), 'w'), indent=1, ensure_ascii=False)
    print(json.dumps({k: v for k, v in rep.items() if k != 'source'}, indent=1, ensure_ascii=False))

if __name__ == '__main__':
    main()
