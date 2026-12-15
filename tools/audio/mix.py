#!/usr/bin/env python3
"""
录屏离线混音（polish 音频）：截图模式逐帧步进，浏览器不真正出声；AudioSys 在 ?capture 下把每次 play/stop 按虚拟时间记进 log。
这里按 log 把原版 ogg（assets_riot/public）重新混成 wav，再由调用方用 ffmpeg 合进 mp4。

用法：python3 tools/audio/mix.py log.json out.wav --t0 <视频第一帧对应的 log 时间> --dur <秒> [--vol '{"master":0.8,...}']
混音规则和浏览器里的 AudioSys 一致：gain（已含 dB 和 3D 衰减）、StereoPanner 声像、fadeIn、loop、stop 淡出、四路音量。
"""
import argparse, json, os, subprocess, sys
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PUB = os.path.join(ROOT, 'assets_riot', 'public')
SR = 48000
_cache = {}

def load(url):
    if url in _cache: return _cache[url]
    path = os.path.join(ROOT, 'assets_ref', 'public', url.lstrip('/')) if url.startswith('/ref/') else os.path.join(PUB, url.lstrip('/'))  # gameplay1 A5b：/ref/… 在 assets_ref/public
    if not os.path.exists(path): _cache[url] = None; print('missing', url, file=sys.stderr); return None
    ch = int(subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=channels', '-of', 'csv=p=0', path], capture_output=True, text=True).stdout.strip() or 1)
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ar', str(SR), '-ac', str(min(ch, 2)), '-'], capture_output=True).stdout
    a = np.frombuffer(raw, dtype=np.float32).reshape(-1, min(ch, 2)).copy()
    _cache[url] = a; return a

def pan_stereo(a, p):
    """Web Audio StereoPannerNode（等功率）"""
    if a.shape[1] == 1:
        x = (p + 1) / 2; m = a[:, 0]
        return np.stack([m * np.cos(x * np.pi / 2), m * np.sin(x * np.pi / 2)], 1)
    l, r = a[:, 0], a[:, 1]
    if p <= 0:
        x = p + 1; return np.stack([l + r * np.cos(x * np.pi / 2), r * np.sin(x * np.pi / 2)], 1)
    x = p; return np.stack([l * np.cos(x * np.pi / 2), r + l * np.sin(x * np.pi / 2)], 1)

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('log'); ap.add_argument('out')
    ap.add_argument('--t0', type=float, default=0); ap.add_argument('--dur', type=float, required=True)
    ap.add_argument('--vol', default='{"master":0.8,"sfx":0.8,"music":0.55,"voice":0.9}')
    a = ap.parse_args(); vol = json.loads(a.vol)
    log = json.load(open(a.log)); n = int(a.dur * SR); out = np.zeros((n, 2), np.float32)
    stops = {e['id']: e for e in log if e['k'] == 'stop'}
    busv = lambda b: vol['music'] if b == 'music' else vol['voice'] if b == 'voice' else vol['sfx']
    used = 0
    for e in log:
        if e['k'] != 'play': continue
        s = load(e['url'])
        if s is None or not len(s): continue
        if e.get('rate'):
            r = e['rate']; idx = np.arange(0, len(s) - 1, r); s = np.stack([np.interp(idx, np.arange(len(s)), s[:, c]) for c in range(s.shape[1])], 1).astype(np.float32)
        if e.get('off') and not e.get('loop'): s = s[int(e['off'] * SR):]  # AudioSys play({offset})：从第 off 秒开始
        if not len(s): continue
        st = int(round((e['t'] - a.t0) * SR)); end = n
        stp = stops.get(e['id'])
        if stp: end = min(n, int(round((stp['t'] - a.t0) * SR)) + int((stp.get('fade') or 0) * SR))
        if e.get('loop'):
            length = max(0, end - st); reps = int(np.ceil((length + max(0, -st)) / len(s))) + 1
            s = np.tile(s, (reps, 1))
        seg = pan_stereo(s, e.get('pan', 0)) * e.get('gain', 1) * busv(e.get('bus', 'sfx'))
        # 淡入
        if e.get('fade'):
            k = int(e['fade'] * SR); ramp = np.ones(len(seg), np.float32); ramp[:k] = np.linspace(0, 1, min(k, len(seg)))[:len(ramp[:k])]; seg = seg * ramp[:, None]
        # 停止淡出
        if stp:
            sp = int(round((stp['t'] - a.t0) * SR)) - st; f = int((stp.get('fade') or 0) * SR)
            if sp < len(seg):
                sp = max(0, sp); env = np.ones(len(seg), np.float32); env[sp:sp + f] = np.linspace(1, 0, len(env[sp:sp + f])); env[sp + f:] = 0; seg = seg * env[:, None]
        # 放进时间线
        if st < 0: seg = seg[-st:]; st = 0
        if st >= n or not len(seg): continue
        m = min(len(seg), n - st, max(0, end - st)); out[st:st + m] += seg[:m]; used += 1
    out *= vol['master']
    pk = float(np.abs(out).max() or 1)
    th = 0.5  # 约 -6 dBFS 以上软限幅（对应浏览器里 master 后的 DynamicsCompressor）
    ab = np.abs(out); over = ab > th; out[over] = np.sign(out[over]) * (th + (1 - th) * np.tanh((ab[over] - th) / (1 - th)))
    pcm = (np.clip(out, -1, 1) * 32767).astype('<i2').tobytes()
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 's16le', '-ar', str(SR), '-ac', '2', '-i', '-', a.out], input=pcm, check=True)
    print(json.dumps({'plays': used, 'peak_before_limit': round(pk, 3), 'out': a.out}))

if __name__ == '__main__': main()
