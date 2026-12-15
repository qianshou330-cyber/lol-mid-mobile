// 录屏配音（polish 音频）：截图模式下 AudioSys 只记日志（window.__audio.log，虚拟时间）；
// 录完把日志交给 tools/audio/mix.py 离线混成 wav（原版 ogg），再用 ffmpeg 合进 mp4。
import { writeFileSync, mkdirSync } from 'node:fs';
import { basename } from 'node:path';
import { execFileSync } from 'node:child_process';
type Eval = (c: string) => Promise<any>;
/** 录第一帧之前调用：返回日志里的当前虚拟时间 */
export const audioT = (G: Eval): Promise<number> => G('window.__audio.t');
/** 混音 + 合成：video（静音 mp4）→ out（带音轨 mp4） */
export async function muxAudio(G: Eval, video: string, out: string, t0: number, frames: number, fps = 30) {
  const log = await G('JSON.stringify(window.__audio.log)'); const vol = await G('JSON.stringify(window.__audio.vol)');
  mkdirSync('/tmp/aram3d_audio', { recursive: true }); const base = '/tmp/aram3d_audio/' + basename(out).replace(/\.mp4$/, '');
  const lp = base + '.audiolog.json'; writeFileSync(lp, log);
  const wav = base + '.wav'; const dur = frames / fps;
  const r = execFileSync('python3', ['tools/audio/mix.py', lp, wav, '--t0', String(t0), '--dur', String(dur), '--vol', vol]).toString();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', video, '-i', wav, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', out]);
  return { mix: r.trim(), log: lp, wav };
}
