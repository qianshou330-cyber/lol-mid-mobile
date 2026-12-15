import { audio, type PlayOpts } from './audio';
import type { UiLayer, Button } from '../ui/ui';
/**
 * 前端（登录 / 大厅 / 匹配 / 选英雄）声音：客户端原版 ogg（tools/audio/fetch_fe_audio.py 拉到 /riot/audio/fe/）。
 * 登录页不放任何登录开场音乐 / 音效（硬规则）；点「游客」后才开始放大厅音乐。
 */
const FE = (k: string) => `/riot/audio/fe/${k}.ogg`;
const HAS = new Set(['click', 'hover', 'gold_click', 'gold_hover', 'find_click', 'find_hover', 'quit_click', 'confirm_click', 'confirm_hover', 'reroll_click', 'reroll_hover',
  'trade_click', 'lock_click', 'lock_hover', 'grid_click', 'grid_hover', 'swap_click', 'eog_click', 'slide']);
export function ui(key: string, o: PlayOpts = {}) { return audio.play(FE(key), { bus: 'ui', ...o }); }
let musicId = 0, musicKey = '', ambId = 0;
/** 切换前端音乐（淡入淡出）；null = 静音 */
export function music(key: string | null, o: { db?: number; fade?: number } = {}) {
  if (key === musicKey) return; if (musicId) audio.stop(musicId, o.fade ?? 1.2); musicId = 0; musicKey = key ?? '';
  if (key) musicId = audio.play(FE(key), { bus: 'music', loop: true, db: o.db ?? 0, fadeIn: o.fade ?? 1.2, tag: 'fe-music' });
}
export function ambience(key: string | null, db = -8) { if (ambId) audio.stop(ambId, 1); ambId = key ? audio.play(FE(key), { bus: 'sfx', loop: true, db, fadeIn: 1.5, tag: 'fe-amb' }) : 0; }
export function stopFront(fade = 1.5) { music(null, { fade }); ambience(null); }
/** 英雄选择台词（只有 zh_cn 包） */
let chooseId = 0;
export function chooseVo(champ: string) { if (chooseId) audio.stop(chooseId, 0.2); chooseId = audio.play(FE('choose_' + champ.toLowerCase()), { bus: 'voice' }); }
/** 挂到 UI 层：第一次按下时解锁音频；按钮点击 / 悬停按 opts.snd 播原版 UI 音效 */
export function attachUi(layer: UiLayer) {
  layer.onPointer = () => audio.unlock();
  layer.onSound = (b: Button, kind) => {
    const s = b.opts.snd; if (s === null) return;
    if (kind === 'click') ui(s && HAS.has(s + '_click') ? s + '_click' : 'click', { db: -2 });
    else if (s && HAS.has(s + '_hover')) ui(s + '_hover', { db: -6 });
  };
}
