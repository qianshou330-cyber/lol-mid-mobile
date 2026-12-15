"""M5.5 第 1 批：泉水激光（峡谷出生点防御塔 SRUAP_Turret_Order5 / SRUAP_MageCrystal）。

数据来源（wad，map11 / shared 的 CharacterRecord 与 SpellData）：
  targetLaserEffects.beamEffectDefinition  蓝 DATA/Particles/Order_Spawn_Turret_beam.troy · 红 Chaos_Spawn_Turret_beam，骨骼 joint2（塔有目标时挂着的光束）
  法术 OrderTurretShrineBasicAttack  mHitEffectName OrderTurretFire_tar.troy · mAfterEffectName Order_Turret_Beam_tar.troy · mHitBoneName C_BUFFBONE_GLB_CENTER_LOC
  法术 ChaosTurretShrineBasicAttack  mHitEffectName / mAfterEffectName 都是 Chaos_Turret_Beam_tar.troy
这些粒子在 DATA.wad（旧格式 .troybin，用户已批准使用）。本脚本复用 vfx_troybin.py 的解析与映射，写到独立的 vfx/fountain 包
（assets_riot/public/riot/vfx/fountain/defs.json；再跑 VFX_PACK=fountain npx tsx tools/convert/vfx_assets.ts 转贴图）。贴图拉到 assets_riot/raw，不进 git。
p-type=6（光束）：vfx_troybin.py 原来没有这一档，这里按 VfxPrimitiveBeam 映射（推断；e-tilesize 的 y 当作沿长度的贴图平铺长度），
缺素材只报告，不替代。
"""
from __future__ import annotations
import sys, os, json
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '../fetch'))
sys.path.insert(0, os.path.dirname(__file__))
os.environ.setdefault('ARAM3D_ALLOW_MAP11', '1')
import fetch_m0_lib as L
import vfx_parse as P
import vfx_troybin as T

PUB = os.path.join(L.ROOT, 'assets_riot/public/riot/vfx/fountain')
os.makedirs(PUB, exist_ok=True)
T.PTYPE[6] = ('beam', 'VfxPrimitiveBeam')

# stem → wad 路径。声音事件名在 troybin 的 SoundOnCreate / SoundPersistent 里（读出来原样写进 defs，不另起名）
TROYBINS = {
    'order_spawn_turret_beam': 'data/particles/order_spawn_turret_beam.troybin',
    'chaos_spawn_turret_beam': 'data/particles/chaos_spawn_turret_beam.troybin',
    'orderturretfire_tar': 'data/particles/orderturretfire_tar.troybin',
    'order_turret_beam_tar': 'data/particles/order_turret_beam_tar.troybin',
    'chaos_turret_beam_tar': 'data/particles/chaos_turret_beam_tar.troybin',
}

def main():
    P.TEXS.clear(); P.MESHES.clear(); P.SKINNED.clear()
    out = {'systems': {}, 'assets': {}, 'champions': {'_fountain': {'keys': {}}}}
    report = {'format': 'DATA.wad troybin（旧格式，用户已批准）', 'systems': {}, 'unmapped': {}, 'notes': [], 'missingTroybin': [], 'missingTex': [], 'missingScb': []}
    for stem, wadpath in TROYBINS.items():
        blob = L.get(wadpath, T.WADS)
        if not blob:
            report['missingTroybin'].append(wadpath); print('MISSING troybin', wadpath); continue
        raw = T.read_troybin(blob)
        vals, unks = T.resolve_sections(raw)
        notes = []
        sysd, unmapped = T.map_system(stem, vals, unks, notes)
        # 光束发射器：e-tilesize → mBeam.mBirthTilingSize（推断）
        for em in sysd['emitters']:
            if (em.get('primitive') or {}).get('type') == 'VfxPrimitiveBeam':
                ts = (vals.get(em['name']) or {}).get('e-tilesize')
                if ts is not None:
                    em['primitive']['mBeam'] = {'mBirthTilingSize': {'c': T.as_vec(ts, 3, 0.0), 'type': 'ValueVector3'}}
                    notes.append(f'{em["name"]}.e-tilesize={list(T.as_vec(ts, 3, 0.0))} → mBeam.mBirthTilingSize（推断，沿长度平铺）')
                    unmapped = [u for u in unmapped if not (u['emitter'] == em['name'] and u['key'] == 'e-tilesize')]
        # e-life = -1：troy 里表示发射器永久存在（光束持续到塔失去目标）。运行时按「没写 lifetime = 一直发射到 stop()」处理（推断），所以删掉 lifetime
        for em in sysd['emitters']:
            if (em.get('lifetime') or 0) < 0:
                notes.append(f'{stem}.{em["name"]}.e-life={em["lifetime"]}（永久）→ 不写 lifetime，一直发射到 stop()（推断）'); del em['lifetime']
        # 贴图名是 doesnotexist.dds（原版数据里就没有这张图）：该发射器不发射，不拿别的图替代
        for em in list(sysd['emitters']):
            if em.get('tex') == 'doesnotexist.dds':
                sysd['emitters'].remove(em); notes.append(f'{stem}.{em["name"]}：贴图 doesnotexist.dds 原版就不存在，跳过该发射器（不替代）'); P.TEXS.discard('doesnotexist.dds')
        path = sysd['path']
        out['systems'][path] = sysd
        out['champions']['_fountain']['keys'][stem] = path
        report['systems'][stem] = {'path': path, 'emitters': [e['name'] for e in sysd['emitters']], 'soundPersistent': sysd.get('soundPersistent'), 'soundOnCreate': sysd.get('soundOnCreate')}
        report['unmapped'][stem] = unmapped; report['notes'].extend(notes)
        print('OK', path, 'emitters', len(sysd['emitters']), 'unmapped', len(unmapped))
    for p in sorted(P.TEXS):
        used, ok = T.fetch_res(p, 'tex')
        if ok and used and used != p:
            report['notes'].append(f'贴图 {p} 实际取到 {used}')
            for s in out['systems'].values():
                for e in s.get('emitters') or []:
                    if e.get('tex') == p: e['tex'] = used
                    if e.get('colorTex') == p: e['colorTex'] = used
            P.TEXS.add(used)
        if not ok: report['missingTex'].append(p); print('MISSING tex', p)
    out['assets'] = {'tex': {p: os.path.exists(os.path.join(L.RAW, p.lower())) for p in sorted(P.TEXS)}, 'scb': {}, 'skinned': []}
    json.dump(out, open(os.path.join(PUB, 'defs.json'), 'w'), indent=1, ensure_ascii=False)
    json.dump(report, open(os.path.join(PUB, 'troybin_report.json'), 'w'), indent=1, ensure_ascii=False)
    print(json.dumps({k: report[k] for k in ('systems', 'missingTroybin', 'missingTex')}, indent=1, ensure_ascii=False))

if __name__ == '__main__':
    main()
