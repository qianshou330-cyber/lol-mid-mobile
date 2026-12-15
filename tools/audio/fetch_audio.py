"""原版音频拉取 + 解包 + 解码（polish 音频）。只本地用，产物全部在 assets_riot/（不进 git）。
流程（每组可断点续跑，已有文件跳过）：
  1. 从 Riot 公开补丁 CDN（HTTP Range，同 wadfetch）取 Wwise 银行：*_events.bnk / *_audio.bnk / *_audio.wpk
     - 英雄音效：Champions/<英雄>.wad.client  sfx/characters/<英雄>/skins/base/
     - 英雄语音：只取 Champions/<英雄>.zh_CN.wad.client（国服中文语音包；拿不到就留空，不退回其他语言）
     - 防御塔/水晶/小兵/结算/音乐/环境：Maps/Shipping/Common.wad.client、Map12.wad.client
  2. wwiser（bnnm/wwiser，开源 .bnk 解析器）把银行转成 XML；事件名用 wwiser 自带 wwnames.db3 + 本地 bin 里出现的 Play_*/mus_*/sfx_*/vo_* 字符串（地图音乐事件名在 map12.bin 里不带 Play_ 前缀）
  3. 自己解析 XML：事件 → 动作(Play/延迟) → 随机/顺序/叠加/切换容器 → Sound(wem id、音量 dB、循环)，写 index.json
  4. 从 audio.bnk(DIDX/DATA) 或 audio.wpk(r3d2) 里取出 .wem，用 vgmstream-cli 解 Wwise Vorbis，ffmpeg 转 ogg(libvorbis)
用法: research/.venv/bin/python tools/audio/fetch_audio.py [组名...]   （不给就全部）
"""
import sys, os, io, re, json, struct, subprocess, glob, xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'fetch'))
import fetch_m0_lib as L
from wadfetch import wad_read
import xxhash

ROOT = L.ROOT
RAWA = os.path.join(ROOT, 'assets_riot/raw/audio'); PUB = os.path.join(ROOT, 'assets_riot/public/riot/audio')
TOOLS = '/workspace/tools_ext'; WWISER = f'{TOOLS}/wwiser/wwiser.py'; VGM = f'{TOOLS}/vgmstream/vgmstream-cli'
S = 'assets/sounds/wwise2016/'
CFG = json.load(open(os.path.join(ROOT, 'config/champions.json'), encoding='utf-8'))['champions']
CHAMPS = [c['id'] for c in CFG if c.get('playable')]

def bank(prefix, wad, wpk=False):
    fs = [prefix + '_events.bnk', prefix + '_audio.bnk'] + ([prefix + '_audio.wpk'] if wpk else [])
    return [(wad, f) for f in fs]

GROUPS = {}
for c in CHAMPS:
    lc = c.lower()
    GROUPS['sfx_' + lc] = bank(S + f'sfx/characters/{lc}/skins/base/{lc}_base_sfx', f'Champions/{c}.wad.client')
    # 语音：只从 zh_CN 包取（包内路径沿用 en_us 目录名，内容是中文）
    GROUPS['vo_' + lc] = bank(S + f'vo/en_us/characters/{lc}/skins/base/{lc}_base_vo', f'Champions/{c}.zh_CN.wad.client')
CW, MW = 'Maps/Shipping/Common.wad.client', 'Maps/Shipping/Map12.wad.client'
GROUPS['buildings'] = bank(S + 'sfx/shared/env_global_buildings_sfx', CW)
GROUPS['minions'] = bank(S + 'sfx/shared/npc_global_minions_sfx', CW) + sum([bank(S + f'sfx/shared/npc_global_minions_{t}{k}_sfx', MW) for t in ('order', 'chaos') for k in ('melee', 'range', 'siege', 'super')], [])
GROUPS['eog'] = bank(S + 'sfx/shared/env_eog_sfx', CW)
GROUPS['gameplay'] = bank(S + 'sfx/shared/misc_gameplay_sfx', CW)
GROUPS['hud'] = bank(S + 'sfx/shared/hud_global', CW)
GROUPS['mus_global'] = bank(S + 'sfx/shared/mus_global', CW, wpk=True)
GROUPS['mus_map12'] = bank(S + 'sfx/shared/mus_map12', MW, wpk=True)
GROUPS['env_map12'] = bank(S + 'sfx/shared/env_map12_sfx', MW, wpk=True)
GROUPS['misc_map12'] = bank(S + 'sfx/shared/misc_map12_sfx', MW)
# 播报员：嚎哭深渊默认播报（Announcer_Global_Female1_VO），只从 Map12 的 zh_CN 包取（包内路径沿用 en_us 目录名）
GROUPS['announcer'] = bank(S + 'vo/en_us/shared/announcer_global_female1_vo', 'Maps/Shipping/Map12.zh_CN.wad.client', wpk=True)
# M5.3c 核对：Map11.zh_CN 包里的同名银行（announcer_sr）与 Map12.zh_CN 逐字节相同（3 个文件 cmp 一致），峡谷直接用 'announcer' 组
GROUPS['announcer_sr'] = bank(S + 'vo/en_us/shared/announcer_global_female1_vo', 'Maps/Shipping/Map11.zh_CN.wad.client', wpk=True)
# M5.3 峡谷野怪：各野怪皮肤 bin 里引用的 NPC_Map11_*_SFX 银行（Map11.wad）
M11 = 'Maps/Shipping/Map11.wad.client'
for _n in ['Baron', 'Blue_Base_Voidborn', 'Red_Base_Voidborn', 'Blue', 'Red', 'Crab', 'Gromp', 'Horde', 'Krug', 'KrugMini', 'KrugMiniMini', 'Murkwolf', 'MurkwolfMini', 'Razorbeak', 'RazorbeakMini', 'RiftHerald',
           'Dragons', 'Dragons_Chemtech', 'Dragons_Cloud', 'Dragons_Elder', 'Dragons_Hextech', 'Dragons_Infernal', 'Dragons_Mountain', 'Dragons_Ocean']:
    GROUPS['sru_' + _n.lower()] = bank(S + f'sfx/shared/npc_map11_{_n.lower()}_sfx', M11, wpk=True)
# M5.3c 峡谷公告音：龙魂到手（ENV_Map11_SRX_Elemental_Global_SFX：6 种元素 Soul_buffactivate + Soul_Far）
GROUPS['srx_global'] = bank(S + 'sfx/shared/env_map11_srx_elemental_global_sfx', M11, wpk=True)
# M5.4 第 2/3 批：饰品 / 控制守卫 / 扫描透镜。银行在 Common.wad（已核对 items_global_{events,audio}.bnk 存在）。
GROUPS['items_global'] = bank(S + 'sfx/shared/items_global', CW)
# M5.4 第 5 批：草丛移动音效。Map11 氛围银行（Brush_movement）+ Common 全局发射器（Brush_OnMovement）。
GROUPS['env_map11_ambience'] = bank(S + 'sfx/shared/env_map11_ambience_sfx', M11, wpk=True)
GROUPS['env_global_emitters'] = bank(S + 'sfx/shared/env_global_emitters_sfx', CW)
# M5.5 第 1 批：泉水激光音效。DATA.wad 里 Order/Chaos_Spawn_Turret_beam.troybin 的 SoundOnCreate / SoundPersistent 引用 Play_sfx_Env_Bloom_{Order|Chaos}_FountainLaser_{cast|hit}，
# 事件在 Map11.wad 的 env_map11_bloom2025 银行里（已核对 events.bnk 含这 4 个事件 + 2 个 Stop_ 的 FNV 哈希）。
GROUPS['env_map11_bloom'] = bank(S + 'sfx/shared/env_map11_bloom2025', M11, wpk=True)
INIT = (CW, S + 'sfx/shared/init.bnk')

def log(*a): print(*a, flush=True)

# ---------- 1. 下载 ----------
def fetch(wad, path, opt=False):
    dst = os.path.join(RAWA, 'banks', path.replace(S, ''))
    if 'Map11.zh_CN' in wad: dst = os.path.join(RAWA, 'banks', 'map11_zh_CN', path.replace(S, ''))  # 和 Map12 包同路径同名，分开存
    if os.path.exists(dst): return dst
    if os.path.exists(dst + '.none'): return None
    rf, byh = L.wad(wad); h = xxhash.xxh64_intdigest(path.lower())
    if h not in byh:
        if not opt: log('  MISSING', wad, path)
        os.makedirs(os.path.dirname(dst), exist_ok=True); open(dst + '.none', 'w').write(wad)
        return None
    d = wad_read(rf, byh[h]); os.makedirs(os.path.dirname(dst), exist_ok=True)
    open(dst + '.part', 'wb').write(d); os.replace(dst + '.part', dst); log('  OK %9d %s' % (len(d), path)); return dst

# ---------- 2. 事件名 ----------
def harvest_names():
    out = os.path.join(RAWA, 'wwnames.txt'); names = set()
    for f in glob.glob(os.path.join(ROOT, 'assets_riot/raw/data/**/*.bin'), recursive=True):
        b = open(f, 'rb').read()
        for m in re.finditer(rb'(Play|Stop|mus|sfx|vo)_[A-Za-z0-9_]+', b):
            s = m.start(); n = struct.unpack_from('<H', b, s - 2)[0] if s >= 2 else 0
            names.add((b[s:s + n] if 0 < n <= 200 else m.group()).decode('latin1'))
    names = {n for n in names if re.fullmatch(r'[A-Za-z0-9_]+', n)}
    os.makedirs(RAWA, exist_ok=True); open(out, 'w').write('\n'.join(sorted(names)) + '\n')
    return out

def fnv1(s):
    h = 2166136261
    for ch in s.lower().encode():
        h = (h * 16777619) & 0xFFFFFFFF; h ^= ch
    return h

# ---------- 3. 解析 XML ----------
def props(o):
    r = {}
    for pb in o.iter('object'):
        if pb.get('name') != 'AkPropBundle': continue
        pid = pval = None
        for f in pb.findall('field'):
            if f.get('name') == 'pID': pid = re.sub(r'.*\[(.*)\]', r'\1', f.get('valuefmt') or '')
            if f.get('name') == 'pValue': pval = f.get('value')
        if pid and pval is not None:
            try: r.setdefault(pid, float(pval))
            except ValueError: pass
    return r

def first(o, name):
    for f in o.iter('field'):
        if f.get('name') == name: return f
    return None

def parse_xml(path):
    txt = re.sub(r'<\?xml[^>]*\?>', '', open(path, encoding='utf-8').read())  # 多个银行 = 多个根元素
    root = ET.fromstring('<all>' + txt + '</all>'); objs = {}; events = {}
    for o in root.iter('object'):
        t = o.get('name') or ''
        if not t.startswith('CAk'): continue
        idf = None
        for f in o.findall('field'):
            if f.get('name') == 'ulID': idf = f
        if idf is None: continue
        oid = int(idf.get('value')); rec = {'type': t, 'props': props(o)}
        if t == 'CAkEvent':
            rec['actions'] = [int(f.get('value')) for f in o.iter('field') if f.get('name') == 'ulActionID']
            rec['name'] = idf.get('hashname'); events[oid] = rec
        elif t.startswith('CAkAction'):
            at = first(o, 'ulActionType'); ext = first(o, 'idExt')
            rec['act'] = re.sub(r'.*\[(.*)\]', r'\1', at.get('valuefmt') or '') if at is not None else ''
            rec['target'] = int(ext.get('value')) if ext is not None else 0
        elif t == 'CAkSound':
            sid = first(o, 'sourceID'); rec['src'] = int(sid.get('value')) if sid is not None else 0
        elif t in ('CAkRanSeqCntr', 'CAkLayerCntr', 'CAkSwitchCntr', 'CAkActorMixer'):
            rec['children'] = [int(f.get('value')) for f in o.iter('field') if f.get('name') == 'ulChildID']
            if t == 'CAkRanSeqCntr':
                m = first(o, 'eMode'); rec['mode'] = 'seq' if m is not None and 'Sequence' in (m.get('valuefmt') or '') else 'rnd'
                c = first(o, 'bIsContinuous'); rec['cont'] = c is not None and c.get('value') == '1'
            if t == 'CAkSwitchCntr':
                d = first(o, 'ulDefaultSwitch'); rec['default'] = int(d.get('value')) if d is not None else 0
                groups = []
                for g in o.iter('object'):
                    if g.get('name') == 'CAkSwitchPackage':
                        sw = first(g, 'ulSwitchID'); nodes = [int(f.get('value')) for f in g.iter('field') if f.get('name') == 'NodeID']
                        if sw is not None: groups.append((int(sw.get('value')), nodes))
                rec['groups'] = groups
        if t.startswith('CAkMusic'):
            rec['children'] = [int(f.get('value')) for f in o.iter('field') if f.get('name') == 'ulChildID']
            rec['srcs'] = [int(f.get('value')) for f in o.iter('field') if f.get('name') == 'sourceID']
            if t == 'CAkMusicSegment':
                d = [f for f in o.findall('./*/field') + o.findall('field') if f.get('name') == 'fDuration']
                rec['dur'] = float(d[0].get('value')) / 1000.0 if d else 0
            if t == 'CAkMusicRanSeqCntr':  # 播放列表：按顺序的 (段, 循环次数；0 = 无限)
                items = []
                for it in o.iter('object'):
                    if it.get('name') != 'AkMusicRanSeqPlaylistItem': continue
                    sg = first(it, 'SegmentID'); lp = first(it, 'Loop')
                    if sg is not None and int(sg.get('value')): items.append((int(sg.get('value')), int(lp.get('value')) if lp is not None else 1))
                rec['playlist'] = items
        par = first(o, 'DirectParentID'); rec['parent'] = int(par.get('value')) if par is not None else 0
        objs[oid] = rec
    return objs, events

def vol(p): return p.get('Volume', 0) + p.get('MakeUpGain', 0)

def collect_music(objs, oid, depth=0):
    o = objs.get(oid)
    if o is None or depth > 20: return []
    out = list(o.get('srcs', []))
    for k in o.get('children', []): out += collect_music(objs, k, depth + 1)
    return out

def resolve(objs, oid, depth=0):
    o = objs.get(oid)
    if o is None or depth > 20: return None
    t = o['type']; p = o['props']; v = vol(p); node = None
    if t == 'CAkSound':
        node = {'w': o['src']}
        if 'Loop' in p: node['loop'] = 1
    elif t in ('CAkRanSeqCntr', 'CAkLayerCntr', 'CAkSwitchCntr'):
        kids = o.get('children', [])
        if t == 'CAkSwitchCntr':
            g = dict(o.get('groups', []))
            if g.get(o.get('default')): kids = g[o['default']]
        cs = [c for c in (resolve(objs, k, depth + 1) for k in kids) if c]
        if not cs: return None
        kind = 'l' if t == 'CAkLayerCntr' else ('q' if o.get('mode') == 'seq' else 'r')
        if t == 'CAkRanSeqCntr' and o.get('cont'): kind = 'c'
        node = cs[0] if len(cs) == 1 and kind != 'c' else {kind: cs}
        if 'Loop' in p: node = {**node, 'loop': 1}
    elif t == 'CAkMusicSwitchCntr':  # 互动音乐切换容器：状态不明，列出全部播放列表，运行时任选一个
        cs = [c for c in (resolve(objs, k, depth + 1) for k in o.get('children', [])) if c and 'mq' in c]
        node = {'ms': cs} if cs else {'music': sorted(set(collect_music(objs, oid)))}
    elif t == 'CAkMusicRanSeqCntr' and o.get('playlist'):
        segs = []
        for sid, lp in o['playlist']:
            sg = objs.get(sid)
            if not sg: continue
            segs.append({'seg': sorted(set(collect_music(objs, sid))), 'dur': round(sg.get('dur', 0), 3), 'loop': lp})
        node = {'mq': segs}
    elif t.startswith('CAkMusic'):
        node = {'music': sorted(set(collect_music(objs, oid)))}
    if node is None: return None
    if v: node = {**node, 'v': round(node.get('v', 0) + v, 2)}
    return node

def mixer_gain(objs, oid):
    g = 0.0; o = objs.get(oid); n = 0
    while o and o.get('parent') and n < 20:
        o = objs.get(o['parent']); n += 1
        if o: g += vol(o['props'])
    return g

def build_index(objs, events, names):
    ev = {}
    for eid, e in events.items():
        nm = e.get('name') or names.get(eid) or ('#%d' % eid)
        acts = []
        for aid in e['actions']:
            a = objs.get(aid)
            if not a or a.get('act') not in ('Play', 'PlayAndContinue'): continue
            n = resolve(objs, a['target'])
            if not n: continue
            n = dict(n); d = a['props'].get('DelayTime', 0); g = mixer_gain(objs, a['target'])
            if g: n['v'] = round(n.get('v', 0) + g, 2)
            if d: n['d'] = d / 1000.0
            acts.append(n)
        if acts: ev[nm] = acts if len(acts) > 1 else acts[0]
    return ev

def wems_of(n, out):
    if isinstance(n, list):
        for x in n: wems_of(x, out)
    elif isinstance(n, dict):
        if 'w' in n: out.add(n['w'])
        for k in ('r', 'q', 'l', 'c'):
            if k in n: wems_of(n[k], out)
        if 'music' in n: out.update(n['music'])
        for x in n.get('ms', []): wems_of(x, out)
        for x in n.get('mq', []): out.update(x['seg'])

# ---------- 4. wem 提取和解码 ----------
def bnk_media(path):
    b = open(path, 'rb').read(); i = 0; didx = []; data_off = None
    while i + 8 <= len(b):
        tag = b[i:i + 4]; n = struct.unpack_from('<I', b, i + 4)[0]
        if tag == b'DIDX': didx = [struct.unpack_from('<III', b, i + 8 + k * 12) for k in range(n // 12)]
        if tag == b'DATA': data_off = i + 8
        i += 8 + n
    return {w: (path, data_off + o, s) for w, o, s in didx} if data_off is not None else {}

def wpk_media(path):
    b = open(path, 'rb').read(); assert b[:4] == b'r3d2', path
    n = struct.unpack_from('<I', b, 8)[0]; offs = struct.unpack_from('<%dI' % n, b, 12); out = {}
    for o in offs:
        if not o: continue
        do, ds, nl = struct.unpack_from('<III', b, o); nm = b[o + 12:o + 12 + nl * 2].decode('utf-16le')
        try: out[int(nm.split('.')[0])] = (path, do, ds)
        except ValueError: pass
    return out

def decode(job):
    wid, (src, off, size), outp = job
    if os.path.exists(outp): return 'skip'
    tmp = outp + '.wem'; os.makedirs(os.path.dirname(outp), exist_ok=True)
    with open(src, 'rb') as f: f.seek(off); open(tmp, 'wb').write(f.read(size))
    wav = outp + '.wav'
    r = subprocess.run([VGM, '-o', wav, tmp], capture_output=True, text=True)
    if r.returncode or not os.path.exists(wav):
        os.remove(tmp); return 'FAIL vgmstream %d: %s' % (wid, ' '.join((r.stdout + r.stderr).strip().splitlines()[-2:]))
    r = subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', wav, '-c:a', 'libvorbis', '-q:a', '4', outp + '.part.ogg'], capture_output=True, text=True)
    os.remove(tmp); os.remove(wav)
    if r.returncode: return 'FAIL ffmpeg %d: %s' % (wid, r.stderr.strip()[-200:])
    os.replace(outp + '.part.ogg', outp); return 'ok'

def run_group(g, names_file, hnames):
    got = []
    for wad, p in GROUPS[g]:
        d = fetch(wad, p, opt=p.endswith('.wpk'))
        if d: got.append(d)
        elif p.endswith('_events.bnk'):
            return {'group': g, 'status': 'missing', 'note': '%s 里没有 %s' % (wad, p)}
    for wad, p in GROUPS[g]:  # 英雄银行可能另有 wpk（流式音频）
        if p.endswith('_audio.bnk'):
            d = fetch(wad, p[:-4] + '.wpk', opt=True)
            if d and d not in got: got.append(d)
    bnks = [x for x in got if x.endswith('.bnk')]
    xdir = os.path.join(RAWA, 'xml'); os.makedirs(xdir, exist_ok=True); xp = os.path.join(xdir, g + '.xml')
    if not os.path.exists(xp):
        wd = os.path.join(RAWA, 'work', g); os.makedirs(wd, exist_ok=True)
        for f in bnks:
            dst = os.path.join(wd, os.path.basename(f))
            if not os.path.lexists(dst): os.symlink(f, dst)
        nl = os.path.join(wd, 'wwnames.txt')
        if not os.path.lexists(nl): os.symlink(names_file, nl)
        r = subprocess.run(['python3', WWISER, '-d', 'xml'] + [os.path.basename(f) for f in bnks], cwd=wd, capture_output=True, text=True)
        xs = glob.glob(os.path.join(wd, '*.xml'))
        if xs: os.replace(xs[0], xp)
        else: return {'group': g, 'status': 'FAIL wwiser', 'log': (r.stdout + r.stderr)[-500:]}
    objs, events = parse_xml(xp)
    ev = build_index(objs, events, hnames)
    media = {}
    for f in got: media.update(wpk_media(f) if f.endswith('.wpk') else bnk_media(f))
    need = set(); [wems_of(n, need) for n in ev.values()]
    jobs = [(w, media[w], os.path.join(PUB, g, '%d.ogg' % w)) for w in sorted(need) if w in media]
    missing = sorted(w for w in need if w not in media)
    with ThreadPoolExecutor(4) as ex: res = list(ex.map(decode, jobs))
    fails = [r for r in res if r.startswith('FAIL')]
    ok = {w for (w, _, _), r in zip(jobs, res) if r in ('ok', 'skip')}
    out = {'group': g, 'status': 'ok', 'sources': [os.path.relpath(f, RAWA) for f in got], 'events': ev, 'have': sorted(ok),
           'decoded': len(ok), 'missingMedia': missing, 'fails': fails}
    if g.startswith('announcer'):  # 播报要排队（不重叠），截图模式不解码，所以把每条时长写进 index
        out['durs'] = {str(w): round(float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', os.path.join(PUB, g, '%d.ogg' % w)], capture_output=True, text=True).stdout.strip() or 0), 3) for w in sorted(ok)}
    os.makedirs(os.path.join(PUB, g), exist_ok=True)
    json.dump(out, open(os.path.join(PUB, g, 'index.json'), 'w', encoding='utf-8'), ensure_ascii=False)
    return out

if __name__ == '__main__':
    want = sys.argv[1:] or list(GROUPS)
    nf = os.path.join(RAWA, 'wwnames.txt')
    if not os.path.exists(nf): nf = harvest_names()
    hnames = {fnv1(n): n for n in open(nf).read().split()}
    fetch(*INIT)
    sp = os.path.join(RAWA, 'summary.json'); summary = json.load(open(sp)) if os.path.exists(sp) else {}
    for g in want:
        log('==', g)
        try: r = run_group(g, nf, hnames)
        except Exception as e:
            import traceback; traceback.print_exc(); r = {'group': g, 'status': 'FAIL %r' % e}
        summary[g] = {k: v for k, v in r.items() if k not in ('events', 'have')} | {'events': len(r.get('events', {}))}
        log('  ->', summary[g].get('status'), 'events', summary[g]['events'], 'decoded', summary[g].get('decoded'), 'missingMedia', len(summary[g].get('missingMedia', [])), 'fails', len(summary[g].get('fails', [])))
        json.dump(summary, open(sp, 'w'), ensure_ascii=False, indent=1)
