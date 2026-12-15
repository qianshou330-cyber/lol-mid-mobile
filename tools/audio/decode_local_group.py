"""gameplay1 A5b：把本机已有的 Wwise 银行（只读主仓 assets_riot/raw/audio/banks，不下载、不写主仓）解码成 index.json + ogg，
输出到本 worktree 的 assets_ref/public/ref/gameplay1/audio/<组>/（gitignore，不进 git；运行时走 vite 的 /ref/ 中间件）。
复用 tools/audio/fetch_audio.py 的解析 / 解码函数；网络相关模块（wadfetch / fetch_m0_lib / xxhash）用空壳顶替，fetch() 改成只找本地文件。
用法：python3 tools/audio/decode_local_group.py mus_map11
"""
import sys, os, types, json, re
HERE = os.path.dirname(os.path.abspath(__file__)); WT = os.path.abspath(os.path.join(HERE, '..', '..'))
BANKS = '/workspace/aram3d/assets_riot/raw/audio/banks'  # 只读
NAMES = '/workspace/aram3d/assets_riot/raw/audio/wwnames.txt'  # 只读
BIN = os.path.join(WT, 'assets_riot/raw/_meta/_map11_bin.json')  # 只读（软链到主仓）
OUTRAW = os.path.join(WT, 'assets_ref/raw_audio'); OUTPUB = os.path.join(WT, 'assets_ref/public/ref/gameplay1/audio')
m = types.ModuleType('fetch_m0_lib'); m.ROOT = WT
def _nonet(*a): raise RuntimeError('no network')
m.wad = _nonet; sys.modules['fetch_m0_lib'] = m
w = types.ModuleType('wadfetch'); w.wad_read = _nonet; sys.modules['wadfetch'] = w
x = types.ModuleType('xxhash'); x.xxh64_intdigest = lambda s: 0; sys.modules['xxhash'] = x
sys.path.insert(0, HERE)
import fetch_audio as FA
FA.RAWA = OUTRAW; FA.PUB = OUTPUB
S = FA.S
FA.GROUPS['mus_map11'] = FA.bank(S + 'sfx/shared/mus_map11', FA.M11, wpk=True)
def local_fetch(wad, path, opt=False):
    p = os.path.join(BANKS, path.replace(S, ''))
    return p if os.path.exists(p) else None
FA.fetch = local_fetch
if __name__ == '__main__':
    os.makedirs(OUTRAW, exist_ok=True)
    names = set(open(NAMES).read().split())
    b = open(BIN, encoding='utf-8').read()
    names |= set(re.findall(r'(?:Play|Stop|Set_State|Set_state)_[A-Za-z0-9_]+|mus_[A-Za-z0-9_]+', b))
    nf = os.path.join(OUTRAW, 'wwnames.txt'); open(nf, 'w').write('\n'.join(sorted(names)) + '\n')
    hn = {FA.fnv1(n): n for n in names}
    for g in sys.argv[1:]:
        r = FA.run_group(g, nf, hn)
        print(g, r.get('status'), 'events', len(r.get('events', {})), 'decoded', r.get('decoded'), 'missingMedia', len(r.get('missingMedia', [])), 'fails', r.get('fails', [])[:3], r.get('log', ''))
        for k, v in sorted(r.get('events', {}).items()): print('  ', k, json.dumps(v)[:400])
