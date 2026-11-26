import { CDRAGON_ZH_VO_BASE } from '../config/constants';
import type { HeroConfig } from '../types/hero';

export type SfxName =
  | 'attack_melee'
  | 'attack_ranged'
  | 'skill_slash'
  | 'skill_wind'
  | 'skill_fire'
  | 'skill_laser'
  | 'skill_dash'
  | 'skill_shield'
  | 'skill_impact'
  | 'skill_ult'
  | 'turret_lock'
  | 'turret_shot'
  | 'gold'
  | 'level_up'
  | 'recall'
  | 'kill'
  | 'ui_click'
  | 'ui_cancel';

class AudioManagerImpl {
  private ctx: AudioContext | null = null;
  private muted = false;
  private bufferCache = new Map<string, AudioBuffer | null>();
  private loadingKeys = new Set<string>();
  private activeVo: HTMLAudioElement | null = null;

  public unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(m: boolean): void {
    this.muted = m;
    if (m && this.activeVo) {
      this.activeVo.pause();
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /**
   * Plays a sound effect: checks local ./assets/audio/sfx/<key>.mp3/.ogg first (cached lazily),
   * and immediately synthesizes a crisp Web Audio procedural SFX as zero-error fallback.
   */
  public playSfx(name: SfxName, customKey?: string): void {
    if (this.muted) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;

    const lookupKey = customKey ?? name;
    const cached = this.bufferCache.get(lookupKey);
    if (cached) {
      this.playAudioBuffer(ctx, cached, 0.55);
      return;
    }

    // Lazily probe local audio drop-in once without blocking immediate synthesized playback
    if (!this.bufferCache.has(lookupKey) && !this.loadingKeys.has(lookupKey)) {
      this.loadingKeys.add(lookupKey);
      void this.tryLoadLocalBuffer(ctx, lookupKey);
    }

    this.synthSfx(ctx, name);
  }

  /**
   * Plays the champion's Chinese selection voice line:
   * Local ./assets/audio/vo/<id>_choose.ogg -> CommunityDragon zh_CN choose-VO -> Web Audio chime.
   */
  public playChampionChooseVo(hero: HeroConfig): void {
    if (this.muted) return;
    this.unlock();

    if (this.activeVo) {
      this.activeVo.pause();
      this.activeVo = null;
    }

    const inlineVo = (
      window as unknown as { __INLINE_ASSETS__?: { vo?: Record<string, string> } }
    ).__INLINE_ASSETS__?.vo?.[hero.id];
    const candidates = inlineVo
      ? [inlineVo]
      : [
          `./assets/audio/vo/${hero.id}_choose.ogg`,
          `./assets/audio/vo/${hero.id}_choose.mp3`,
          `${CDRAGON_ZH_VO_BASE}/${hero.championKey}.ogg`,
        ];

    let idx = 0;
    const tryPlay = () => {
      if (idx >= candidates.length || this.muted) {
        this.playSfx('ui_click');
        return;
      }
      const audio = new Audio();
      audio.volume = 0.65;
      audio.src = candidates[idx++];
      this.activeVo = audio;
      audio.onerror = () => tryPlay();
      void audio.play().catch(() => {
        // Ignore autoplay block silently or try next
      });
    };
    tryPlay();
  }

  private async tryLoadLocalBuffer(ctx: AudioContext, key: string): Promise<void> {
    if ((window as unknown as { __INLINE_ASSETS__?: unknown }).__INLINE_ASSETS__) {
      this.bufferCache.set(key, null);
      this.loadingKeys.delete(key);
      return;
    }
    for (const ext of ['ogg', 'mp3', 'wav']) {
      try {
        const res = await fetch(`./assets/audio/sfx/${key}.${ext}`);
        if (!res.ok) continue;
        const ct = res.headers.get('content-type') ?? '';
        if (ct.includes('text/html')) continue;
        const ab = await res.arrayBuffer();
        const decoded = await ctx.decodeAudioData(ab);
        this.bufferCache.set(key, decoded);
        this.loadingKeys.delete(key);
        return;
      } catch {
        // Continue trying next extension
      }
    }
    this.bufferCache.set(key, null);
    this.loadingKeys.delete(key);
  }

  private playAudioBuffer(ctx: AudioContext, buf: AudioBuffer, gainVal: number): void {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const gain = ctx.createGain();
    gain.gain.value = gainVal;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }

  private synthSfx(ctx: AudioContext, name: SfxName): void {
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.connect(ctx.destination);

    switch (name) {
      case 'attack_melee':
      case 'skill_slash': {
        this.noiseBurst(ctx, master, now, 0.14, 900, 2600, name === 'skill_slash' ? 0.24 : 0.16);
        this.tone(ctx, master, 'sawtooth', now, 0.12, 340, 120, 0.14);
        break;
      }
      case 'attack_ranged': {
        this.tone(ctx, master, 'triangle', now, 0.11, 780, 320, 0.14);
        break;
      }
      case 'skill_wind': {
        this.noiseBurst(ctx, master, now, 0.36, 420, 1800, 0.24);
        this.tone(ctx, master, 'sine', now, 0.32, 260, 620, 0.12);
        break;
      }
      case 'skill_fire': {
        this.noiseBurst(ctx, master, now, 0.28, 180, 950, 0.26);
        this.tone(ctx, master, 'sawtooth', now, 0.22, 180, 65, 0.18);
        break;
      }
      case 'skill_laser': {
        this.tone(ctx, master, 'sawtooth', now, 0.38, 1100, 220, 0.2);
        this.tone(ctx, master, 'sine', now, 0.38, 550, 110, 0.16);
        break;
      }
      case 'skill_dash': {
        this.noiseBurst(ctx, master, now, 0.18, 600, 3200, 0.18);
        this.tone(ctx, master, 'sine', now, 0.14, 240, 680, 0.12);
        break;
      }
      case 'skill_shield': {
        this.tone(ctx, master, 'sine', now, 0.24, 520, 880, 0.14);
        this.tone(ctx, master, 'triangle', now + 0.05, 0.2, 780, 1140, 0.1);
        break;
      }
      case 'skill_impact': {
        this.tone(ctx, master, 'sine', now, 0.18, 160, 48, 0.25);
        this.noiseBurst(ctx, master, now, 0.14, 140, 750, 0.18);
        break;
      }
      case 'skill_ult': {
        this.tone(ctx, master, 'sawtooth', now, 0.45, 220, 580, 0.18);
        this.tone(ctx, master, 'sine', now + 0.06, 0.42, 110, 52, 0.25);
        this.noiseBurst(ctx, master, now, 0.32, 300, 2000, 0.2);
        break;
      }
      case 'turret_lock': {
        this.tone(ctx, master, 'square', now, 0.09, 980, 980, 0.11);
        this.tone(ctx, master, 'square', now + 0.11, 0.09, 1280, 1280, 0.11);
        break;
      }
      case 'turret_shot': {
        this.tone(ctx, master, 'sawtooth', now, 0.2, 420, 110, 0.18);
        break;
      }
      case 'gold': {
        this.tone(ctx, master, 'sine', now, 0.09, 1320, 1320, 0.12);
        this.tone(ctx, master, 'sine', now + 0.07, 0.14, 1760, 1760, 0.12);
        break;
      }
      case 'level_up': {
        this.tone(ctx, master, 'triangle', now, 0.14, 523, 523, 0.16);
        this.tone(ctx, master, 'triangle', now + 0.1, 0.14, 659, 659, 0.16);
        this.tone(ctx, master, 'triangle', now + 0.2, 0.28, 784, 1046, 0.18);
        break;
      }
      case 'recall': {
        this.tone(ctx, master, 'sine', now, 0.45, 360, 540, 0.11);
        break;
      }
      case 'kill': {
        this.tone(ctx, master, 'sawtooth', now, 0.18, 440, 440, 0.18);
        this.tone(ctx, master, 'sawtooth', now + 0.15, 0.35, 660, 880, 0.2);
        break;
      }
      case 'ui_click': {
        this.tone(ctx, master, 'triangle', now, 0.06, 720, 960, 0.09);
        break;
      }
      case 'ui_cancel': {
        this.tone(ctx, master, 'sine', now, 0.08, 420, 240, 0.1);
        break;
      }
    }
  }

  private tone(
    ctx: AudioContext,
    dest: AudioNode,
    type: OscillatorType,
    start: number,
    dur: number,
    f0: number,
    f1: number,
    vol: number,
  ): void {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, start);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), start + dur);
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.001, start + dur);
    osc.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(start + dur + 0.01);
  }

  private noiseBurst(
    ctx: AudioContext,
    dest: AudioNode,
    start: number,
    dur: number,
    lowHz: number,
    highHz: number,
    vol: number,
  ): void {
    const samples = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, samples, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < samples; i++) data[i] = Math.random() * 2 - 1;

    const src = ctx.createBufferSource();
    src.buffer = buf;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(highHz, start);
    filter.frequency.exponentialRampToValueAtTime(Math.max(60, lowHz), start + dur);
    filter.Q.value = 1.2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, start);
    g.gain.exponentialRampToValueAtTime(0.001, start + dur);

    src.connect(filter);
    filter.connect(g);
    g.connect(dest);
    src.start(start);
  }
}

export const audioManager = new AudioManagerImpl();
