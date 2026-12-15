#!/usr/bin/env python3
"""M5.5 第 3 批：把 /tmp/m55b3/take{1..N}.mp4（m55_b3_recall.ts LIVE 模式产出）加字幕后顺序拼接成 <输出目录>/bot_recall.mp4。
字幕全部来自各段 take<k>.json 里的事件日志（谁、原因、开始时的生命 / 法力 / 金币、到达时间、买了什么）。用法：python3 tools/shots/m55_b3_compose.py [输出目录]"""
import json, subprocess, sys, glob, os
OUT = sys.argv[1] if len(sys.argv) > 1 else '/workspace/share/aram3d/M5/M5.5/batch3'
TMP = os.environ.get('TAKES', '/tmp/m55b3'); NAMEOUT = os.environ.get('OUTNAME', 'bot_recall.mp4')
FONT = '/workspace/aram3d/assets_riot/public/riot/fonts/notosanscjk-regular.ttf'
WHY = {'hp': '低血', 'mana': '低蓝', 'gold': '金币够买装备'}
def esc(s): return s.replace('\\', '\\\\').replace(':', '\\:').replace("'", '’').replace('%', '％')
def dt(text, y, a, b): return f"drawtext=fontfile={FONT}:text='{esc(text)}':x=20:y={y}:fontsize=26:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=8:enable='between(t,{a:.2f},{b:.2f})'"
takes = sorted(glob.glob(TMP + '/take[0-9].json')); parts = []
for jf in takes:
    n = os.path.basename(jf)[:-5]; d = json.load(open(jf)); log = d['log']; t0 = d['start']; dur = d['frames'] / 30
    st = next(e for e in log if e['ev'] == 'start'); ar = next((e for e in log if e['ev'] == 'arrive'), None); by = next((e for e in log if e['ev'] == 'buy'), None)
    tarr = (ar['t'] - t0) if ar else dur
    f = [dt(f"{st['who']}（电脑）开始回城 · 原因：{WHY.get(st['why'], st['why'])}", 20, 0, dur),
         dt(f"生命 {int(st['hp']*100)}% · 法力 {'-' if st['mp'] < 0 else str(int(st['mp']*100)) + '%'} · 金币 {st['gold']} · 已有 {len(st['items'])} 件装备", 66, 0, tarr),
         dt('引导中（起手 0.5 秒 + 引导 8 秒）', 112, 0.5, tarr), dt('到达泉水', 112, tarr, min(dur, tarr + 1.2))]
    if by: f.append(dt(f"泉水商店自动购买：{'、'.join(by['last'])}（花 {by['spent']} 金币）", 112, max(0, by['t'] - t0), dur))
    o = f'{TMP}/{n}_cap.mp4'
    subprocess.check_call(['ffmpeg', '-y', '-loglevel', 'error', '-i', f'{TMP}/{n}.mp4', '-vf', ','.join(f), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '21', '-c:a', 'aac', '-b:a', '160k', o]); parts.append(o)
lst = TMP + '/concat.txt'; open(lst, 'w').write(''.join(f"file '{p}'\n" for p in parts))
os.makedirs(OUT, exist_ok=True)
subprocess.check_call(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', f'{OUT}/{NAMEOUT}'])
print('->', f'{OUT}/{NAMEOUT}', len(parts), '段')
