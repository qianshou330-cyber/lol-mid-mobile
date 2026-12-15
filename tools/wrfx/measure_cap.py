"""gap/vfx_ingame：本项目录屏（改前 ?wrfx=0 / 改后）逐帧量化，与官方 ref_measure.json 同口径对比。
算法（每项都写进输出的 algo 字段）：
  效果像素 = 颜色条件 ∧ 与「施放前基准帧」逐像素差 > 0.10（max 通道）∧ 不在触控 HUD 矩形内（960×540 下人工量的矩形，见 HUD）。
  比例都除以「角色屏幕身高」（trace.hp.px = 包围盒底到顶投影的像素长，和官方 46px / 70px 人工读数同口径：脚到头竖直像素）。
  等效半径 = sqrt(像素数/π)；拖尾长 / 宽 = 最大连通块主轴 1%–99% 投影差 / 次轴 2σ×2（同 measure_ref.py）；颜色 = 亮度前 50%（或 20%）像素均值。
  时序：每帧效果像素计数，起点 = 首次超过峰值 20%，峰值帧，终点 = 峰后首次低于峰值 20%；录屏 30fps（1 帧 = 33.3ms），官方 60fps。
用法：python3 tools/wrfx/measure_cap.py /tmp/vfx_ingame > metrics/cap_measure.json
"""
import json, sys, os, numpy as np
from PIL import Image
from scipy import ndimage
CAP = sys.argv[1] if len(sys.argv) > 1 else '/tmp/vfx_ingame'
REF = json.load(open('/workspace/share/aram3d/gaps/vfx_1to1/ingame/metrics/ref_measure.json'))
HUD = [(0, 0, 255, 200), (690, 0, 960, 62), (890, 40, 960, 230), (640, 235, 960, 540), (300, 430, 660, 540), (110, 300, 300, 490), (380, 0, 540, 32), (530, 200, 720, 250)]
def hudmask(h=540, w=960):
    m = np.zeros((h, w), bool)
    for x0, y0, x1, y1 in HUD: m[y0:y1, x0:x1] = True
    return m
HM = hudmask()
def load(sc, i): return np.asarray(Image.open(f'{CAP}/{sc}/{i:05d}.jpg').convert('RGB')).astype(np.float32) / 255
def hsv(a):
    r, g, b = a[..., 0], a[..., 1], a[..., 2]; mx = a.max(-1); mn = a.min(-1); d = mx - mn + 1e-6
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    return h, d / (mx + 1e-6), mx
def topmean(px, q=0.5):
    if len(px) < 5: return None
    L = px @ np.array([0.2126, 0.7152, 0.0722]); k = L >= np.quantile(L, q)
    return [round(float(x) * 255) for x in px[k].mean(0)]
def cmask(a, kind):
    h, s, v = hsv(a)
    if kind == 'white': return (v > 0.85) & (s < 0.35)
    if kind == 'cyan': return (v > 0.6) & (s > 0.25) & (h > 170) & (h < 225)
    if kind == 'gold': return (h > 30) & (h < 62) & (s > 0.3) & (v > 0.6)
    if kind == 'wc': return cmask(a, 'white') | cmask(a, 'cyan')
def emask(a, base, kind, near=None, rad=None):
    m = cmask(a, kind) & (np.abs(a - base).max(-1) > 0.10) & ~HM
    if near is not None:
        yy, xx = np.mgrid[0:a.shape[0], 0:a.shape[1]]; m &= np.hypot(xx - near[0], yy - near[1]) < rad
    return m
def timing(cnt, fps=30):
    c = np.array(cnt, float); pk = int(c.argmax()); P = c[pk]
    if P <= 0: return None
    on = next(i for i in range(len(c)) if c[i] >= 0.2 * P); off = next((i for i in range(pk, len(c)) if c[i] < 0.2 * P), len(c) - 1)
    return {'onset_f': on, 'peak_f': pk, 'end_f': off, 'rise_ms': round((pk - on) * 1000 / fps, 1), 'decay_ms': round((off - pk) * 1000 / fps, 1), 'peak_px': int(P)}
def trace(sc): return json.load(open(f'{CAP}/{sc}.json'))
def hpx(d):
    # 身高像素：包围盒高（只算地面以上，Darius 等包围盒会伸到地下）投影到屏幕的竖直像素
    if not d: return None
    return d['px'] * ((d['y0'] + d['H']) - max(d['y0'], 0)) / d['H']
def rel(v, ref): return None if v is None or ref in (None, 0) else round((v - ref) / ref * 100, 1)
out = {'algo': __doc__.strip()}
# ---------------- 艾希 R ----------------
def ashe(mode):
    sc = 'asheR_' + mode
    if not os.path.exists(f'{CAP}/{sc}.json'): return None
    T = trace(sc); n = T['frames']; base = load(sc, 2); tr = T['trace']
    Hp = hpx(tr[0]['hp']); P = (tr[0]['p']['x'], tr[0]['p']['y'] - Hp * 0.5); F = (tr[0]['foe']['x'], tr[0]['foe']['y'] - hpx(tr[0]['hfoe']) * 0.5)
    mz, imp, cy = [], [], []
    for i in range(n):
        a = load(sc, i)
        mz.append(int(emask(a, base, 'white', P, 2.5 * Hp).sum())); imp.append(int(emask(a, base, 'wc', F, 3.0 * Hp).sum())); cy.append(int(emask(a, base, 'cyan').sum()))
    mzt = timing(mz[:20]); r = {'champ_h_px': Hp, 'muzzle_timing': mzt}
    if mzt:
        pk = mzt['peak_f']; a = load(sc, pk); m = emask(a, base, 'white', P, 2.5 * Hp)
        r['muzzle_eq_r_over_h'] = round(float(np.sqrt(m.sum() / np.pi)) / Hp, 3); r['muzzle_rgb'] = topmean(a[m])
        r['muzzle_peak_after_cast_ms'] = round((pk - 3) * 1000 / 30, 1)
    # 拖尾：命中前、青色最大连通块最长的那一帧（第三轮：上限收到命中起点之前，原先会取到命中后爆光/冰雾混进来的帧）
    it0 = timing(imp[8:]); i_end = (it0['onset_f'] + 8) if it0 else 40
    best = None
    for i in range(4, min(n, 40, max(6, i_end))):
        a = load(sc, i); m = emask(a, base, 'cyan')
        if m.sum() < 30: continue
        lab, nl = ndimage.label(ndimage.binary_closing(m, iterations=3)); sz = ndimage.sum(np.ones_like(lab), lab, range(1, nl + 1)); mm = (lab == 1 + int(np.argmax(sz))) & m
        ys, xs = np.nonzero(mm); Pm = np.stack([xs, ys], 1).astype(float); Pm -= Pm.mean(0)
        if len(Pm) < 30: continue
        ev, evec = np.linalg.eigh(np.cov(Pm.T)); pr = Pm @ evec[:, -1]; L = float(np.quantile(pr, 0.99) - np.quantile(pr, 0.01)); Wd = float(4 * np.sqrt(max(ev[0], 0)))
        if best is None or L > best[1]: best = (i, L, Wd, topmean(a[mm]))
    if best: r.update({'trail_frame': best[0], 'trail_len_over_h': round(best[1] / Hp, 2), 'trail_w_over_h': round(best[2] / Hp, 2), 'trail_rgb': best[3]})
    # 第七轮：去掉白色热芯的影响——同一帧用「青色 ∪ 白色」掩膜重算拖尾宽（白芯不再把青色切成两条边；r6/r7 对比时与官方的白芯口径一致）
    if best:
        a_ = load(sc, best[0]); mw = emask(a_, base, 'wc')
        lab, nl = ndimage.label(ndimage.binary_closing(mw, iterations=3)); sz = ndimage.sum(np.ones_like(lab), lab, range(1, nl + 1))
        if nl:
            mm = (lab == 1 + int(np.argmax(sz))) & mw; ys, xs = np.nonzero(mm); Pm = np.stack([xs, ys], 1).astype(float); Pm -= Pm.mean(0)
            if len(Pm) >= 30:
                ev, evec = np.linalg.eigh(np.cov(Pm.T)); pr = Pm @ evec[:, -1]
                r['trail_len_over_h_wc'] = round(float(np.quantile(pr, 0.99) - np.quantile(pr, 0.01)) / Hp, 2); r['trail_w_over_h_wc'] = round(float(4 * np.sqrt(max(ev[0], 0))) / Hp, 2)
    it = timing(imp[8:]); 
    if it:
        for k in ('onset_f', 'peak_f', 'end_f'): it[k] += 8
        r['impact_timing'] = it; a = load(sc, it['peak_f']); m = emask(a, base, 'wc', F, 3.0 * Hp)
        r['impact_eq_r_over_h'] = round(float(np.sqrt(m.sum() / np.pi)) / Hp, 2); r['impact_rgb'] = topmean(a[m])
    r['series'] = {'muzzle_white': mz, 'impact_near_foe': imp, 'cyan_all': cy}
    return r
A = REF['asheR']; ref_a = {'muzzle_eq_r_over_h': A['muzzle_over_champ_h'], 'trail_len_over_h': A['trail_over_champ_h'], 'trail_w_over_h': round(A['trail_width_px@196'] / 46, 2), 'impact_eq_r_over_h': A['impact_over_champ_h'], 'muzzle_ms': 117, 'impact_rise_ms': 100, 'impact_decay_ms': 383, 'trail_fade_ms': 217, 'muzzle_rgb': A['muzzle_rgb'], 'trail_rgb': A['trail_rgb'], 'impact_rgb': A['impact_rgb']}
out['asheR'] = {'official': ref_a, 'before': ashe('before'), 'after': ashe('after')}
# ---------------- 拉克丝 W 护盾（目标 = 队友 德莱厄斯）----------------
def shield(mode):
    sc = 'shield_' + mode
    if not os.path.exists(f'{CAP}/{sc}.json'): return None
    T = trace(sc); n = T['frames']; base = load(sc, 2); tr = T['trace']
    hA = tr[0].get('hally') or {}; Hp = hpx(hA) if hA else None
    if not Hp: return {'note': 'trace 缺 hally（旧录屏），用改后录屏的同场景读数', 'champ_h_px': None}
    C = (tr[0]['ally']['x'], tr[0]['ally']['y'] - Hp * 0.643)
    cnt = []
    for i in range(n): cnt.append(int(emask(load(sc, i), base, 'gold', C, 1.6 * Hp).sum()))
    t = timing(cnt); r = {'champ_h_px': Hp, 'timing': t, 'series': cnt}
    if t:
        # 稳定段（峰后 1s）量外缘半径：与官方同算法（3px 环计数 ≥ 峰值一半的最外一圈）
        f = min(n - 1, t['peak_f'] + 30); a = load(sc, f); m = emask(a, base, 'gold', C, 1.6 * Hp)
        yy, xx = np.mgrid[0:540, 0:960]; rr = np.hypot(xx - C[0], yy - C[1])
        rad = [(r0, int((m & (rr >= r0) & (rr < r0 + 3)).sum())) for r0 in range(6, int(1.5 * Hp), 3)]
        mx = max(c for _, c in rad) if rad else 0
        if mx > 0:
            rim = max(r0 for r0, c in rad if c >= 0.5 * mx) + 1.5; r['rim_r_over_h'] = round(rim / Hp, 3); r['rim_rgb'] = topmean(a[m & (np.abs(rr - rim) < 4)], 0.8)
        r['stable_frame'] = f
        # 消散：最后一段从稳定值降到 20% 以下的帧数
        st = cnt[f]; tail = [i for i in range(f, n) if cnt[i] < 0.2 * st] if st > 0 else []
        r['dissolve_end_f'] = tail[0] if tail else None
    # 第三轮：不依赖色相——固定第 40 帧（弹出已完成、护盾稳定），差分像素在球心附近的最外圈半径 + 亮度前 50% 平均色
    try:
        fa = min(n - 1, 40); aa = load(sc, fa); m2 = (np.abs(aa - base).max(-1) > 0.10) & ~HM
        yy, xx = np.mgrid[0:540, 0:960]; r2_ = np.hypot(xx - C[0], yy - C[1]); m2 &= r2_ < 1.6 * Hp
        rad2 = [(r0, int((m2 & (r2_ >= r0) & (r2_ < r0 + 3)).sum())) for r0 in range(6, int(1.5 * Hp), 3)]; mx2 = max(c for _, c in rad2) if rad2 else 0
        if mx2 > 0:
            rim2 = max(r0 for r0, c in rad2 if c >= 0.5 * mx2) + 1.5; r['anyhue_frame'] = fa; r['anyhue_rim_r_over_h'] = round(rim2 / Hp, 3); r['anyhue_rim_rgb'] = topmean(aa[m2 & (np.abs(r2_ - rim2) < 4)], 0.5); r['anyhue_px'] = int(m2.sum())
    except Exception as e: r['anyhue_err'] = str(e)
    # 第四轮：1.49 的口径差来源——场景里拉克丝自己也套了 W 护盾（左上），落在以队友为圆心、1.6H 的搜索圆里；「计数 ≥ 峰值一半的最外一圈」于是取到了她那只盾的外缘。
    # 排除以队友为圆心的左上象限（x < Cx 且 y < Cy）后再算一次。
    try:
        fa = min(n - 1, 40); aa = load(sc, fa); m3 = (np.abs(aa - base).max(-1) > 0.10) & ~HM
        yy, xx = np.mgrid[0:540, 0:960]; r3_ = np.hypot(xx - C[0], yy - C[1]); m3 &= (r3_ < 1.6 * Hp) & ~((xx < C[0]) & (yy < C[1]))
        rad3 = [(r0, int((m3 & (r3_ >= r0) & (r3_ < r0 + 3)).sum())) for r0 in range(6, int(1.5 * Hp), 3)]; mx3 = max(c for _, c in rad3) if rad3 else 0
        if mx3 > 0:
            rim3 = max(r0 for r0, c in rad3 if c >= 0.5 * mx3) + 1.5; r['ally_only_rim_r_over_h'] = round(rim3 / Hp, 3); r['ally_only_rim_rgb'] = topmean(aa[m3 & (np.abs(r3_ - rim3) < 4)], 0.5)
    except Exception as e: r['ally_only_err'] = str(e)
    return r
S = REF['shield']; out['shield'] = {'official': {'rim_r_over_h': S['rim_radius_over_champ_h'], 'rim_rgb': S['rim_rgb'], 'popin_ms': 150, 'dissolve_ms': 317}, 'before': shield('before'), 'after': shield('after')}
# ---------------- 回城 ----------------
def recall(mode):
    sc = 'recall_' + mode
    if not os.path.exists(f'{CAP}/{sc}.json'): return None
    T = trace(sc); n = T['frames']; base = load(sc, 3); tr = T['trace']; P = (tr[10]['p']['x'], tr[10]['p']['y'])
    hp = tr[0].get('hp') or {}; Hp = hpx(hp) if hp else None
    cnt = []; 
    for i in range(0, n, 3): cnt.append(int(emask(load(sc, i), base, 'cyan', P, 160).sum()))
    r = {'champ_h_px': Hp, 'cyan_count_every3f': cnt}
    # 引导 0.8s（回城键在第 6 帧，起手 0.5s → 引导从第 21 帧起；0.8s = 第 45 帧）的环：外径 / 血条宽
    f = 45
    if f < n:
        a = load(sc, f); m = emask(a, base, 'cyan', P, 160)
        if m.sum() > 20:
            ys, xs = np.nonzero(m); d = float(np.quantile(xs, 0.995) - np.quantile(xs, 0.005)); r['ring_d_px@0.8s'] = round(d, 1); r['ring_d_over_hpbar'] = round(d / 67.8, 3); r['rim_rgb'] = topmean(a[m], 0.8)
    return r
out['recall'] = {'official': {'ring_d_over_hpbar': REF['recall']['ring_d_over_hpbar'], 'rim_rgb': REF['recall']['ring_rim_rgb']}, 'before': recall('before'), 'after': recall('after')}
# ---------------- 塔核心 ----------------
def turret(mode):
    # 第三轮修：核心是常驻特效，施放前基准帧里就有它，所以不能和自己的基准帧比；改用「同一帧的 ?wrfx=0 改前录屏」当基准，
    # 并取塔被摧毁（第 45 帧）之前的第 30 帧（原先取第 60 帧 = 爆炸后，核心已溶解）。
    sc = 'turret_' + mode
    if not os.path.exists(f'{CAP}/{sc}.json') or not os.path.exists(f'{CAP}/turret_before'): return None
    T = trace(sc); tr = T['trace']; F = 30; a = load(sc, F); base = load('turret_before', F); t0, tt = tr[0]['turret'], tr[0]['turretTop']
    x0 = int(max(0, t0['x'] - 120)); x1 = int(min(960, t0['x'] + 120)); y0 = int(max(0, tt['y'])); y1 = int(min(540, t0['y']))
    sub = a[y0:y1, x0:x1]; h, s, v = hsv(sub); d = np.abs(a - base).max(-1)[y0:y1, x0:x1] > 0.08
    m = (h > 170) & (h < 230) & (s > 0.2) & (v > 0.6) & d & ~HM[y0:y1, x0:x1]
    return {'region': [x0, y0, x1, y1], 'frame': F, 'core_px': int(m.sum()), 'core_rgb': topmean(sub[m], 0.5), 'core_eq_r_px': round(float(np.sqrt(m.sum() / np.pi)), 1)}
out['turret'] = {'official': {'core_rgb_ally': [115, 222, 243]}, 'before': turret('before'), 'after': turret('after')}
def colerr(c, r): return None if c is None or r is None else round(float(np.linalg.norm(np.array(c) - np.array(r))), 1)
# 汇总表
rows = []
def row(eff, name, off, bef, aft, unit=''):
    rows.append({'effect': eff, 'metric': name, 'official': off, 'before': bef, 'after': aft, 'err_before_%': rel(bef, off) if isinstance(off, (int, float)) and isinstance(bef, (int, float)) else None, 'err_after_%': rel(aft, off) if isinstance(off, (int, float)) and isinstance(aft, (int, float)) else None, 'unit': unit})
g = lambda d, *k: (lambda x: x)(d if d is None else (d.get(k[0]) if len(k) == 1 else (d.get(k[0]) or {}).get(k[1])))
a = out['asheR']; b, f = a['before'] or {}, a['after'] or {}
row('艾希R', '枪口闪光 等效半径/身高', ref_a['muzzle_eq_r_over_h'], b.get('muzzle_eq_r_over_h'), f.get('muzzle_eq_r_over_h'))
row('艾希R', '拖尾长/身高', ref_a['trail_len_over_h'], b.get('trail_len_over_h'), f.get('trail_len_over_h'))
row('艾希R', '拖尾宽/身高', ref_a['trail_w_over_h'], b.get('trail_w_over_h'), f.get('trail_w_over_h'))
row('艾希R', '拖尾宽/身高（青+白掩膜，第七轮）', ref_a['trail_w_over_h'], b.get('trail_w_over_h_wc'), f.get('trail_w_over_h_wc'))
row('艾希R', '命中爆裂 等效半径/身高', ref_a['impact_eq_r_over_h'], b.get('impact_eq_r_over_h'), f.get('impact_eq_r_over_h'))
row('艾希R', '命中 起爆→峰值', 100, g(b, 'impact_timing', 'rise_ms'), g(f, 'impact_timing', 'rise_ms'), 'ms')
row('艾希R', '命中 峰值→消散', 383, g(b, 'impact_timing', 'decay_ms'), g(f, 'impact_timing', 'decay_ms'), 'ms')
rows.append({'effect': '艾希R', 'metric': '拖尾颜色 ΔRGB', 'official': ref_a['trail_rgb'], 'before': colerr(b.get('trail_rgb'), ref_a['trail_rgb']), 'after': colerr(f.get('trail_rgb'), ref_a['trail_rgb']), 'unit': '欧氏距离(0–441)'})
rows.append({'effect': '艾希R', 'metric': '命中颜色 ΔRGB', 'official': ref_a['impact_rgb'], 'before': colerr(b.get('impact_rgb'), ref_a['impact_rgb']), 'after': colerr(f.get('impact_rgb'), ref_a['impact_rgb']), 'unit': '欧氏距离'})
s = out['shield']; b, f = s['before'] or {}, s['after'] or {}
row('护盾', '外缘半径/身高', S['rim_radius_over_champ_h'], b.get('rim_r_over_h'), f.get('rim_r_over_h'))
row('护盾', '弹出 起点→峰值', 150, g(b, 'timing', 'rise_ms'), g(f, 'timing', 'rise_ms'), 'ms')
rows.append({'effect': '护盾', 'metric': '外缘颜色 ΔRGB', 'official': S['rim_rgb'], 'before': colerr(b.get('rim_rgb'), S['rim_rgb']), 'after': colerr(f.get('rim_rgb'), S['rim_rgb']), 'unit': '欧氏距离'})
r_ = out['recall']; b, f = r_['before'] or {}, r_['after'] or {}
row('回城', '环外径/血条宽（引导 0.8s）', REF['recall']['ring_d_over_hpbar'], b.get('ring_d_over_hpbar'), f.get('ring_d_over_hpbar'))
rows.append({'effect': '回城', 'metric': '环颜色 ΔRGB', 'official': REF['recall']['ring_rim_rgb'], 'before': colerr(b.get('rim_rgb'), REF['recall']['ring_rim_rgb']), 'after': colerr(f.get('rim_rgb'), REF['recall']['ring_rim_rgb']), 'unit': '欧氏距离'})
t_ = out['turret']; b, f = t_['before'] or {}, t_['after'] or {}
rows.append({'effect': '塔核心', 'metric': '核心颜色 ΔRGB（无核心记 null）', 'official': [115, 222, 243], 'before': colerr(b.get('core_rgb'), [115, 222, 243]), 'after': colerr(f.get('core_rgb'), [115, 222, 243]), 'unit': '欧氏距离'})
out['table'] = rows
json.dump(out, sys.stdout, ensure_ascii=False, indent=1)
