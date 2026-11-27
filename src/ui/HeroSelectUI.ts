import {
  bindImageWithFallback,
  getHeroAvatarCandidates,
  getHeroSplashCandidates,
  getSkillIconCandidates,
  getSummonerIconCandidates,
  prefetchChampionMeta,
} from '../assets/AssetManager';
import { audioManager } from '../assets/AudioManager';
import {
  ITEM_BY_ID,
  ITEM_CATEGORY_LABELS,
  SHOP_ITEMS,
  computeItemGoldEfficiency,
} from '../config/items';
import { AI_BOT_NAMES, ROLE_META } from '../config/riftMap';
import { getWildRiftProfile } from '../config/wildriftMeta';
import { HERO_LIST, getHeroConfig } from '../heroes/heroRegistry';
import type { HeroId, SkillSlot } from '../types/hero';
import type {
  ItemCategory,
  LaneId,
  MapTheme,
  QualityLevel,
  RoleSlotId,
  SecondarySummonerId,
  TeamRosterSlot,
} from '../types/game';

export interface HeroSelectStartPayload {
  playerHeroId: HeroId;
  enemyHeroId: HeroId;
  playerSkinId?: string;
  playerLane: LaneId;
  playerRole: RoleSlotId;
  secondarySummoner: SecondarySummonerId;
  mapTheme: MapTheme;
  quality: QualityLevel;
  roster: TeamRosterSlot[];
}

type ClientPhase = 'home' | 'room' | 'matching' | 'match_found' | 'role_select' | 'draft';
type HomeDrawer = 'none' | 'mode' | 'champions' | 'armory';

const ALL_ROLES: RoleSlotId[] = ['top', 'roam', 'mid', 'bot_adc', 'bot_sup'];

const SVG_SOUND_ON = `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 7.5h3.5l4-3.5v12l-4-3.5H3z" fill="currentColor"/><path d="M13.5 6.8a4.5 4.5 0 0 1 0 6.4M15.8 4.6a7.6 7.6 0 0 1 0 10.8" stroke-linecap="round"/></svg>`;
const SVG_SOUND_OFF = `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 7.5h3.5l4-3.5v12l-4-3.5H3z" fill="currentColor"/><path d="M13.5 7.5l4 5m0-5l-4 5" stroke-linecap="round"/></svg>`;

/** SVG polyline tactical paths in 0..100 normalized Rift minimap coordinates */
const ROLE_MAP_PATHS: Record<RoleSlotId, string> = {
  top: '8,90 10,66 10,32 14,16 32,12',
  roam: '8,90 18,74 26,56 26,47 35,36 52,71',
  mid: '8,90 24,74 39,59 50,50 64,36',
  bot_adc: '8,90 30,91 58,92 84,88 90,72',
  bot_sup: '8,90 28,91 55,91 76,88 86,80',
};

export class HeroSelectUI {
  private readonly container: HTMLElement;
  private readonly onEnterRift: (payload: HeroSelectStartPayload) => void;

  private phase: ClientPhase = 'home';
  private homeDrawer: HomeDrawer = 'none';
  private armoryCategory: 'all' | ItemCategory = 'all';
  private draftFilterRole: 'all' | RoleSlotId = 'all';

  private mapTheme: MapTheme = 'mid';
  private quality: QualityLevel;
  private showcaseHeroId: HeroId = 'yasuo';
  private playerRole: RoleSlotId = 'mid';
  private playerHeroId: HeroId = 'yasuo';
  private enemyHeroId: HeroId = 'zed';
  private playerSkinId = 'classic';
  private secondarySummoner: SecondarySummonerId = 'ignite';
  private summonerManuallyPicked = false;

  private roster: TeamRosterSlot[] = [];

  // Matchmaking / Ready-Check / Countdown timers
  private queueElapsedSec = 0;
  private queueReadySlots = 1;
  private matchFoundReadyCount = 9;
  private matchFoundCountdown = 12;
  private matchAcceptedFlash = false;
  private roleCountdownSec = 15;

  private queueInterval: number | null = null;
  private readyCheckInterval: number | null = null;
  private roleInterval: number | null = null;
  private transitionTimeout: number | null = null;

  constructor(
    container: HTMLElement,
    initialQuality: QualityLevel,
    onEnterRift: (payload: HeroSelectStartPayload) => void,
  ) {
    this.container = container;
    this.quality = initialQuality;
    this.onEnterRift = onEnterRift;
    this.rebuildRoster();
    this.render();
  }

  public show(): void {
    this.clearTimers();
    audioManager.stopBgm();
    this.phase = 'home';
    this.homeDrawer = 'none';
    this.matchAcceptedFlash = false;
    this.container.classList.remove('hidden');
    this.rebuildRoster();
    this.render();
  }

  public hide(): void {
    this.clearTimers();
    audioManager.stopBgm();
    this.container.classList.add('hidden');
  }

  private clearTimers(): void {
    if (this.queueInterval !== null) {
      window.clearInterval(this.queueInterval);
      this.queueInterval = null;
    }
    if (this.readyCheckInterval !== null) {
      window.clearInterval(this.readyCheckInterval);
      this.readyCheckInterval = null;
    }
    if (this.roleInterval !== null) {
      window.clearInterval(this.roleInterval);
      this.roleInterval = null;
    }
    if (this.transitionTimeout !== null) {
      window.clearTimeout(this.transitionTimeout);
      this.transitionTimeout = null;
    }
  }

  /**
   * Auto-fills 4 Blue AI teammates + 5 Red AI opponents with zero duplicate champions
   * across all 10 official heroes and all 5 Wild Rift roles (Top / Jungle / Mid / Bot ADC / Support)!
   */
  private rebuildRoster(): void {
    if (this.mapTheme === 'aram') {
      if (this.secondarySummoner === 'smite') {
        this.secondarySummoner = 'ignite';
      }
      const oppId: HeroId =
        this.enemyHeroId === this.playerHeroId ? (this.playerHeroId === 'zed' ? 'yasuo' : 'zed') : this.enemyHeroId;
      this.enemyHeroId = oppId;
      this.roster = [
        {
          uid: 'hero_blue_0',
          displayName: '你',
          team: 'blue',
          role: 'mid',
          lane: 'mid',
          heroId: this.playerHeroId,
          isHuman: true,
          skinId: this.playerSkinId,
          secondarySummoner: this.secondarySummoner,
        },
        {
          uid: 'hero_red_0',
          displayName: AI_BOT_NAMES[0],
          team: 'red',
          role: 'mid',
          lane: 'mid',
          heroId: oppId,
          isHuman: false,
          secondarySummoner: 'ignite',
        },
      ];
      return;
    }

    const used = new Set<HeroId>([this.playerHeroId]);
    const allHeroIds = HERO_LIST.map((h) => h.id);

    const pickUnusedForRole = (role: RoleSlotId): HeroId => {
      for (const rec of ROLE_META[role].recommendedHeroes) {
        if (!used.has(rec)) {
          used.add(rec);
          return rec;
        }
      }
      for (const hid of allHeroIds) {
        if (!used.has(hid)) {
          used.add(hid);
          return hid;
        }
      }
      return allHeroIds[0];
    };

    const nextRoster: TeamRosterSlot[] = [];
    let botNameIdx = 0;

    // Blue Team (5): Human player in chosen Wild Rift role + 4 AI teammates auto-filling the other 4 roles
    let blueSeq = 1;
    for (const role of ALL_ROLES) {
      const meta = ROLE_META[role];
      if (role === this.playerRole) {
        nextRoster.push({
          uid: 'hero_blue_0',
          displayName: '你',
          team: 'blue',
          role,
          lane: meta.lane,
          heroId: this.playerHeroId,
          isHuman: true,
          skinId: this.playerSkinId,
          secondarySummoner: this.secondarySummoner,
        });
      } else {
        nextRoster.push({
          uid: `hero_blue_${blueSeq++}`,
          displayName: AI_BOT_NAMES[botNameIdx++ % AI_BOT_NAMES.length],
          team: 'blue',
          role,
          lane: meta.lane,
          heroId: pickUnusedForRole(role),
          isHuman: false,
          secondarySummoner: meta.defaultSummoner,
        });
      }
    }

    // Red Team (5): 5 AI opponents filling all 5 roles with remaining unique champions
    let redSeq = 0;
    for (const role of ALL_ROLES) {
      const meta = ROLE_META[role];
      const hid = pickUnusedForRole(role);
      nextRoster.push({
        uid: `hero_red_${redSeq++}`,
        displayName: AI_BOT_NAMES[botNameIdx++ % AI_BOT_NAMES.length],
        team: 'red',
        role,
        lane: meta.lane,
        heroId: hid,
        isHuman: false,
        secondarySummoner: meta.defaultSummoner,
      });
    }

    this.roster = nextRoster;
    const laneOpponent =
      nextRoster.find((r) => r.team === 'red' && r.role === this.playerRole) ??
      nextRoster.find((r) => r.team === 'red' && r.lane === ROLE_META[this.playerRole].lane);
    this.enemyHeroId = laneOpponent?.heroId ?? nextRoster.find((r) => r.team === 'red')!.heroId;
  }

  private selectPlayerRole(role: RoleSlotId, autoHero = true): void {
    this.playerRole = role;
    const meta = ROLE_META[role];
    this.summonerManuallyPicked = false;
    this.secondarySummoner = meta.defaultSummoner;
    if (autoHero) {
      const rec = meta.recommendedHeroes[0];
      if (rec) {
        this.playerHeroId = rec;
        this.playerSkinId = getHeroConfig(rec).skins?.[0]?.id ?? 'classic';
      }
    }
    this.rebuildRoster();
  }

  private startMatchmaking(): void {
    audioManager.unlock();
    audioManager.playSfx('ui_click');
    this.clearTimers();
    this.phase = 'matching';
    this.queueElapsedSec = 0;
    this.queueReadySlots = 1;
    const targetSlots = this.mapTheme === 'aram' ? 2 : 5;
    this.render();

    let ticks = 0;
    this.queueInterval = window.setInterval(() => {
      ticks++;
      this.queueElapsedSec = Math.floor(ticks * 0.4);
      this.queueReadySlots = Math.min(targetSlots, 1 + Math.floor(ticks / 1.5));

      const timerEl = this.container.querySelector('#wr-queue-timer');
      const countEl = this.container.querySelector('#wr-queue-found-sub');
      if (timerEl) {
        const mm = String(Math.floor(this.queueElapsedSec / 60)).padStart(2, '0');
        const ss = String(this.queueElapsedSec % 60).padStart(2, '0');
        timerEl.textContent = `${mm}:${ss}`;
      }
      if (countEl) {
        const total = this.mapTheme === 'aram' ? 2 : 10;
        const found = Math.min(total - 1, this.queueReadySlots * 2);
        countEl.textContent = `预计 00:03 · 已匹配 ${found}/${total} 名召唤师`;
      }
      this.container.querySelectorAll<HTMLElement>('.wr-pedestal[data-seat-order]').forEach((el) => {
        const ord = Number(el.dataset.seatOrder);
        el.classList.toggle('ready', ord < this.queueReadySlots);
      });

      if (ticks >= (this.mapTheme === 'aram' ? 5 : 8)) {
        this.clearTimers();
        this.triggerMatchFound();
      }
    }, 400);
  }

  private triggerMatchFound(): void {
    this.phase = 'match_found';
    this.matchAcceptedFlash = false;
    this.matchFoundCountdown = 12;
    this.matchFoundReadyCount = this.mapTheme === 'aram' ? 1 : 5;
    audioManager.playSfx('match_found');
    this.rebuildRoster();
    this.render();

    const targetBeforePlayer = this.mapTheme === 'aram' ? 1 : 9;
    let subTick = 0;
    this.readyCheckInterval = window.setInterval(() => {
      subTick++;
      if (this.matchFoundReadyCount < targetBeforePlayer) {
        this.matchFoundReadyCount = Math.min(targetBeforePlayer, this.matchFoundReadyCount + 1);
      }
      if (subTick % 3 === 0) {
        this.matchFoundCountdown = Math.max(0, this.matchFoundCountdown - 1);
      }
      this.syncMatchFoundRingDom();

      if (this.matchFoundCountdown <= 0) {
        this.clearTimers();
        this.phase = 'room';
        audioManager.playSfx('ui_cancel');
        this.render();
      }
    }, 330);
  }

  private syncMatchFoundRingDom(): void {
    const total = this.mapTheme === 'aram' ? 2 : 10;
    const countEl = this.container.querySelector('#wr-mf-count');
    const secEl = this.container.querySelector('#wr-mf-sec');
    const arcEl = this.container.querySelector<SVGCircleElement>('#wr-mf-arc');
    if (countEl) countEl.textContent = `${this.matchFoundReadyCount} / ${total} 就绪`;
    if (secEl) secEl.textContent = `${this.matchFoundCountdown}s`;
    if (arcEl) {
      const circ = 2 * Math.PI * 92;
      const frac = Math.max(0, Math.min(1, this.matchFoundCountdown / 12));
      arcEl.style.strokeDashoffset = String(circ * (1 - frac));
    }
    this.container.querySelectorAll<HTMLElement>('.wr-mf-orbit-pip').forEach((pip, idx) => {
      pip.classList.toggle('accepted', idx < this.matchFoundReadyCount);
    });
  }

  private acceptMatchFound(): void {
    if (this.matchAcceptedFlash) return;
    this.clearTimers();
    this.matchAcceptedFlash = true;
    const total = this.mapTheme === 'aram' ? 2 : 10;
    this.matchFoundReadyCount = total;
    audioManager.playSfx('match_accept');
    this.syncMatchFoundRingDom();
    this.container.querySelector('.wr-match-found-overlay')?.classList.add('accepted-burst');

    this.transitionTimeout = window.setTimeout(() => {
      this.matchAcceptedFlash = false;
      if (this.mapTheme === 'aram') {
        this.enterDraftPhase();
      } else {
        this.enterRoleSelectPhase();
      }
    }, 340);
  }

  private enterRoleSelectPhase(): void {
    this.clearTimers();
    this.phase = 'role_select';
    this.roleCountdownSec = 15;
    audioManager.playSfx('role_assign');
    audioManager.playBgm('role_assign');
    this.rebuildRoster();
    this.render();

    this.roleInterval = window.setInterval(() => {
      this.roleCountdownSec = Math.max(0, this.roleCountdownSec - 1);
      const secEl = this.container.querySelector('#wr-role-sec');
      const barEl = this.container.querySelector<HTMLElement>('#wr-role-timer-fill');
      if (secEl) secEl.textContent = `${this.roleCountdownSec}s`;
      if (barEl) barEl.style.width = `${(this.roleCountdownSec / 15) * 100}%`;
      if (this.roleCountdownSec <= 0) {
        this.clearTimers();
        this.enterDraftPhase();
      }
    }, 1000);
  }

  private enterDraftPhase(): void {
    this.clearTimers();
    this.phase = 'draft';
    this.draftFilterRole = 'all';
    audioManager.playBgm('champ_select');
    this.rebuildRoster();
    this.render();
  }

  private render(): void {
    this.container.dataset.phase = this.phase;
    if (this.phase === 'home') {
      this.renderHomeLobby();
    } else if (this.phase === 'room' || this.phase === 'matching' || this.phase === 'match_found') {
      this.renderPartyRoom();
    } else if (this.phase === 'role_select') {
      this.renderRoleSelectScreen();
    } else {
      this.renderDraftScreen();
    }
  }

  /* ============================================================================
   * 1. AUTHENTIC WILD RIFT HOME LOBBY (Main Menu + Showcase + Drawers)
   * ============================================================================ */
  private renderHomeLobby(): void {
    const hero = getHeroConfig(this.showcaseHeroId);
    const profile = getWildRiftProfile(this.showcaseHeroId);
    const isFullRift = this.mapTheme === 'mid';
    const splashSrc = `./assets/ui/home_splash/${hero.id}.jpg`;

    this.container.innerHTML = `
      <div class="wr-home-root">
        <!-- 全屏看板英雄原画背景 + 海克斯渐晕 -->
        <div class="wr-home-stage">
          <img id="wr-showcase-splash" class="wr-home-splash" src="${splashSrc}" alt="${hero.name}" />
          <div class="wr-home-vignette"></div>
          <div class="wr-home-glow-arc"></div>
        </div>

        <!-- 顶部手游状态栏：左（官方召唤师头像金环 + 7级熟练度 + 翡翠段位） / 右（官方蓝色精粹 + 画质 + 声音） -->
        <header class="wr-home-topbar">
          <div class="wr-profile-pill">
            <div class="wr-avatar-crest">
              <img class="wr-avatar-photo" src="./assets/ui/lobby/summoner_icon.jpg" alt="召唤师" />
              <img class="wr-avatar-ring" src="./assets/ui/lobby/ring_player.png" alt="" />
              <span class="wr-avatar-lvl">40</span>
            </div>
            <div class="wr-profile-meta">
              <div class="wr-profile-name-row">
                <strong>峡谷召唤师</strong>
                <img class="wr-mastery-tag" src="./assets/ui/lobby/mastery7.png" alt="7级熟练度" title="英雄成就 7 级" />
                <span class="wr-online-dot">在线</span>
              </div>
              <div class="wr-rank-row">
                <img class="wr-rank-emblem" src="./assets/ui/lobby/emblem_emerald.png" alt="翡翠" />
                <span>璀璨翡翠 II · 胜率 62%</span>
              </div>
            </div>
          </div>

          <div class="wr-topbar-right">
            <div class="wr-currency-pill" title="蓝色精粹 · 英雄商城官方货币">
              <img class="wr-be-ico" src="./assets/ui/lobby/be_currency.png" alt="精粹" />
              <span>5,500</span>
            </div>
            <div class="select-pill-group" id="init-quality-group" title="画质档位">
              <img class="wr-settings-ico" src="./assets/ui/lobby/settings.png" alt="" />
              <button type="button" class="select-pill ${this.quality === 'low' ? 'active' : ''}" data-q="low">低画质</button>
              <button type="button" class="select-pill ${this.quality === 'medium' ? 'active' : ''}" data-q="medium">中画质</button>
              <button type="button" class="select-pill ${this.quality === 'high' ? 'active' : ''}" data-q="high">高画质</button>
            </div>
            <button id="wr-home-mute" type="button" class="wr-icon-circle-btn" title="开关声音与官方 BGM">
              ${audioManager.isMuted() ? SVG_SOUND_OFF : SVG_SOUND_ON}
            </button>
          </div>
        </header>

        <!-- 中央看板英雄档案卡片（对接 Wild Rift 英雄元数据 + 左右切换看板） -->
        <section class="wr-showcase-card">
          <div class="wr-showcase-role-row">
            <img class="wr-showcase-pos-icon" src="${ROLE_META[profile.primaryPosition].activeIconPath}" alt="${ROLE_META[profile.primaryPosition].label}" />
            <span class="wr-showcase-tags">${profile.wrRoles.join(' / ')} · 推荐${ROLE_META[profile.primaryPosition].label}</span>
            <span class="wr-diff-bars" title="手游操作难度 ${profile.difficulty}/3">
              ${[1, 2, 3].map((n) => `<i class="${n <= profile.difficulty ? 'on' : ''}"></i>`).join('')}
            </span>
          </div>
          <h1 class="wr-showcase-name">${hero.name} <span>${hero.title}</span></h1>
          <p class="wr-showcase-quote">“${profile.quote}”</p>
          <p class="wr-showcase-tip">${profile.playstyleTip}</p>
          <div class="wr-showcase-switcher">
            <button id="wr-prev-hero" type="button" class="wr-mini-ghost-btn" title="上一位看板英雄">‹ 切换看板</button>
            <button id="wr-next-hero" type="button" class="wr-mini-ghost-btn" title="下一位看板英雄">下一位 ›</button>
          </div>
        </section>

        <!-- 底部手游导航栏（左下：英雄图鉴 / 装备性价比） + 右下超大【开始】按钮与模式浮标 -->
        <footer class="wr-home-bottombar">
          <nav class="wr-home-nav">
            <button id="btn-open-champions" type="button" class="wr-nav-tile ${this.homeDrawer === 'champions' ? 'active' : ''}">
              <span class="wr-nav-icon"><img class="wr-nav-img-ico" src="./assets/ui/eog/helmet_emblem.png" alt="" /></span>
              <span class="wr-nav-text"><b>英雄图鉴</b><small>10 位官方 3D 英雄</small></span>
            </button>
            <button id="btn-open-armory" type="button" class="wr-nav-tile ${this.homeDrawer === 'armory' ? 'active' : ''}">
              <span class="wr-nav-icon"><img class="wr-nav-img-ico" src="./assets/ui/hud/shop_icon.png" alt="" /></span>
              <span class="wr-nav-text"><b>备战 · 装备库</b><small>手游装备性价比</small></span>
            </button>
          </nav>

          <div class="wr-home-play-dock">
            <button id="btn-open-mode" type="button" class="wr-mode-pill" title="切换对战模式">
              <img src="${isFullRift ? './assets/ui/lobby/map_sr.png' : './assets/ui/lobby/map_ha.png'}" alt="" />
              <div class="wr-mode-pill-text">
                <b>${isFullRift ? '5V5 匹配模式' : '极地大乱斗'}</b>
                <small>${isFullRift ? '召唤师峡谷 · 完整三路' : '嚎哭深渊 · 单路极速'}</small>
              </div>
              <span class="wr-mode-caret">切换 ▾</span>
            </button>
            <button id="btn-home-play" type="button" class="wr-play-cta">
              <span class="wr-play-cta-shine"></span>
              <strong>开始</strong>
              <small>PLAY</small>
            </button>
          </div>
        </footer>

        ${this.homeDrawer === 'mode' ? this.buildModeModalHtml() : ''}
        ${this.homeDrawer === 'champions' ? this.buildChampionsDrawerHtml() : ''}
        ${this.homeDrawer === 'armory' ? this.buildArmoryDrawerHtml() : ''}
      </div>
    `;

    // Bind Home events
    this.container.querySelectorAll('#init-quality-group .select-pill').forEach((el) => {
      el.addEventListener('click', () => {
        this.quality = (el as HTMLElement).dataset.q as QualityLevel;
        audioManager.playSfx('ui_click');
        this.render();
      });
    });

    this.container.querySelector('#wr-home-mute')?.addEventListener('click', () => {
      audioManager.unlock();
      audioManager.toggleMute();
      this.render();
    });

    const cycleShowcase = (delta: number) => {
      audioManager.unlock();
      const idx = HERO_LIST.findIndex((h) => h.id === this.showcaseHeroId);
      const next = HERO_LIST[(idx + delta + HERO_LIST.length) % HERO_LIST.length];
      this.showcaseHeroId = next.id;
      this.playerHeroId = next.id;
      this.playerSkinId = next.skins?.[0]?.id ?? 'classic';
      audioManager.playChampionChooseVo(next);
      this.rebuildRoster();
      this.render();
    };
    this.container.querySelector('#wr-prev-hero')?.addEventListener('click', () => cycleShowcase(-1));
    this.container.querySelector('#wr-next-hero')?.addEventListener('click', () => cycleShowcase(1));

    this.container.querySelector('#btn-open-mode')?.addEventListener('click', () => {
      audioManager.unlock();
      audioManager.playSfx('ui_click');
      this.homeDrawer = this.homeDrawer === 'mode' ? 'none' : 'mode';
      this.render();
    });
    this.container.querySelector('#btn-open-champions')?.addEventListener('click', () => {
      audioManager.unlock();
      audioManager.playSfx('ui_click');
      this.homeDrawer = this.homeDrawer === 'champions' ? 'none' : 'champions';
      this.render();
    });
    this.container.querySelector('#btn-open-armory')?.addEventListener('click', () => {
      audioManager.unlock();
      audioManager.playSfx('ui_click');
      this.homeDrawer = this.homeDrawer === 'armory' ? 'none' : 'armory';
      this.render();
    });

    this.container.querySelector('#btn-home-play')?.addEventListener('click', () => {
      audioManager.unlock();
      audioManager.playSfx('ui_click');
      this.homeDrawer = 'none';
      this.phase = 'room';
      this.rebuildRoster();
      this.render();
    });

    // Bind active drawer inner events
    this.bindHomeDrawerEvents();
  }

  private buildModeModalHtml(): string {
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-mode-modal" role="dialog" aria-label="选择对战模式">
          <div class="wr-modal-header">
            <h2>选择对战模式</h2>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>
          <div class="wr-mode-cards">
            <button type="button" class="wr-mode-card ${this.mapTheme === 'mid' ? 'active' : ''}" data-pick-mode="mid">
              <img class="wr-mode-card-emblem" src="./assets/ui/lobby/map_sr.png" alt="召唤师峡谷" />
              <h3>5V5 经典匹配 · 召唤师峡谷</h3>
              <p>完整上/野/中/下/辅三路推塔、红蓝 Buff 与元素亚龙/纳什男爵、战争迷雾插眼、自动补齐 9 名 AI 队友与对手。</p>
              <span class="wr-mode-card-tag">${this.mapTheme === 'mid' ? '当前已选' : '点击切换'}</span>
            </button>
            <button type="button" class="wr-mode-card ${this.mapTheme === 'aram' ? 'active' : ''}" data-pick-mode="aram">
              <img class="wr-mode-card-emblem" src="./assets/ui/lobby/map_ha.png" alt="极地大乱斗" />
              <h3>极地大乱斗 · 嚎哭深渊</h3>
              <p>单路冰桥极速团战对抗，出门高节奏技能连招对拼，推倒敌方基地水晶即刻取胜。</p>
              <span class="wr-mode-card-tag">${this.mapTheme === 'aram' ? '当前已选' : '点击切换'}</span>
            </button>
          </div>
        </div>
      </div>
    `;
  }

  private buildChampionsDrawerHtml(): string {
    const active = getHeroConfig(this.showcaseHeroId);
    const prof = getWildRiftProfile(this.showcaseHeroId);
    const roleInfo = ROLE_META[prof.primaryPosition];
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-sheet-modal" role="dialog" aria-label="英雄图鉴">
          <div class="wr-modal-header">
            <h2>英雄图鉴 · Wild Rift 官方档案 (10)</h2>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>
          <div class="wr-champ-drawer-body">
            <div class="wr-champ-mini-grid">
              ${HERO_LIST.map((h) => {
                const p = getWildRiftProfile(h.id);
                const av = getHeroAvatarCandidates(h)[0] ?? h.avatarPath;
                return `
                  <button type="button" class="wr-champ-tile ${h.id === this.showcaseHeroId ? 'active' : ''}" data-gallery-hero="${h.id}">
                    <img src="${av}" alt="${h.name}" />
                    <span>${h.name}</span>
                    <img class="wr-champ-tile-pos" src="${ROLE_META[p.primaryPosition].iconPath}" alt="" />
                  </button>`;
              }).join('')}
            </div>
            <div class="wr-champ-inspector">
              <div class="wr-champ-insp-top">
                <img class="wr-champ-insp-av" src="${getHeroAvatarCandidates(active)[0] ?? active.avatarPath}" alt="${active.name}" />
                <div class="wr-champ-insp-title">
                  <h3>${active.name} <span>${active.title}</span></h3>
                  <div class="wr-champ-insp-sub">
                    <img src="${roleInfo.activeIconPath}" alt="" />
                    <span>${roleInfo.label} · ${prof.wrRoles.join('/')} · 难度 ${'★'.repeat(prof.difficulty)}${'☆'.repeat(3 - prof.difficulty)}</span>
                  </div>
                </div>
                <button id="btn-set-showcase" type="button" class="hex-btn primary wr-compact-btn">出战此英雄</button>
              </div>
              <p class="wr-champ-insp-quote">“${prof.quote}” — ${prof.playstyleTip}</p>
              <div class="wr-champ-skill-grid">
                ${(['Q', 'W', 'E', 'R'] as SkillSlot[])
                  .map((slot) => {
                    const sk = active.skills[slot];
                    const icon = getSkillIconCandidates(active, slot)[0] ?? '';
                    return `
                      <div class="wr-champ-skill-box">
                        <img src="${icon}" alt="${sk.name}" />
                        <div>
                          <b>[${slot}] ${sk.name}</b>
                          <small>${sk.shortDesc}</small>
                        </div>
                      </div>`;
                  })
                  .join('')}
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private buildArmoryDrawerHtml(): string {
    const items = SHOP_ITEMS.filter((it) => this.armoryCategory === 'all' || it.category === this.armoryCategory)
      .map((it) => ({ item: it, eff: computeItemGoldEfficiency(it) }))
      .sort((a, b) => b.eff.efficiencyPct - a.eff.efficiencyPct);

    const tabs: ('all' | ItemCategory)[] = ['all', 'physical', 'magic', 'defense', 'boots'];
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-sheet-modal" role="dialog" aria-label="备战装备性价比库">
          <div class="wr-modal-header">
            <div>
              <h2>备战 · 手游装备性价比图鉴 (Gold Efficiency)</h2>
              <small style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:10px;color:#93a6bd;margin-top:3px;">
                <span>局内基础散件 = 100.0% 基准 ·</span>
                <span style="display:inline-flex;align-items:center;gap:2px;"><img src="./assets/ui/stats/ad.png" width="12" height="12" alt="" />AD</span>
                <span style="display:inline-flex;align-items:center;gap:2px;"><img src="./assets/ui/stats/ap.png" width="12" height="12" alt="" />AP</span>
                <span style="display:inline-flex;align-items:center;gap:2px;"><img src="./assets/ui/stats/hp.png" width="12" height="12" alt="" />生命</span>
                <span style="display:inline-flex;align-items:center;gap:2px;"><img src="./assets/ui/stats/armor.png" width="12" height="12" alt="" />护甲</span>
                <span style="display:inline-flex;align-items:center;gap:2px;"><img src="./assets/ui/stats/mr.png" width="12" height="12" alt="" />魔抗</span>
                <span style="display:inline-flex;align-items:center;gap:2px;"><img src="./assets/ui/stats/as.png" width="12" height="12" alt="" />攻速</span>
                <span style="display:inline-flex;align-items:center;gap:2px;"><img src="./assets/ui/stats/ms.png" width="12" height="12" alt="" />移速</span>
              </small>
            </div>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>
          <div class="wr-armory-tabs">
            ${tabs
              .map(
                (cat) => `
              <button type="button" class="wr-armory-tab ${this.armoryCategory === cat ? 'active' : ''}" data-armory-cat="${cat}">
                ${ITEM_CATEGORY_LABELS[cat]}
              </button>`,
              )
              .join('')}
          </div>
          <div class="wr-armory-list">
            ${items
              .map(({ item, eff }) => {
                const comps = (item.buildsFrom ?? [])
                  .map((cid) => ITEM_BY_ID.get(cid)?.name)
                  .filter(Boolean)
                  .join(' + ');
                const gradeLabel = eff.grade === 'B' && item.tier === 1 ? '基础基准' : `性价比 ${eff.grade}`;
                return `
                  <div class="wr-armory-row">
                    <img class="wr-armory-icon" src="${item.localIconPath}" alt="${item.name}" />
                    <div class="wr-armory-info">
                      <div class="wr-armory-title">
                        <b>${item.name}</b>
                        <span class="wr-armory-cost">${item.cost}G</span>
                        ${comps ? `<em class="wr-armory-recipe">合成：${comps}</em>` : '<em class="wr-armory-recipe">基础散件</em>'}
                      </div>
                      <div class="wr-armory-stats">${eff.breakdown.join(' · ') || item.shortStats}</div>
                    </div>
                    <div class="wr-eff-badge grade-${eff.grade}" title="属性折合金币 ${eff.statValueGold}G / 售价 ${item.cost}G">
                      <strong>${eff.efficiencyPct.toFixed(1)}%</strong>
                      <small>${gradeLabel}</small>
                    </div>
                  </div>`;
              })
              .join('')}
          </div>
        </div>
      </div>
    `;
  }

  private bindHomeDrawerEvents(): void {
    const close = () => {
      this.homeDrawer = 'none';
      audioManager.playSfx('ui_cancel');
      this.render();
    };
    this.container.querySelector('#btn-close-drawer')?.addEventListener('click', close);
    this.container.querySelector('#wr-drawer-backdrop')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) close();
    });

    this.container.querySelectorAll<HTMLButtonElement>('.wr-mode-card[data-pick-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.mapTheme = btn.dataset.pickMode as MapTheme;
        this.homeDrawer = 'none';
        audioManager.playSfx('ui_click');
        this.rebuildRoster();
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('.wr-champ-tile[data-gallery-hero]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hid = btn.dataset.galleryHero as HeroId;
        this.showcaseHeroId = hid;
        const h = getHeroConfig(hid);
        audioManager.playChampionChooseVo(h);
        this.render();
      });
    });

    this.container.querySelector('#btn-set-showcase')?.addEventListener('click', () => {
      const h = getHeroConfig(this.showcaseHeroId);
      const prof = getWildRiftProfile(h.id);
      this.playerHeroId = h.id;
      this.playerSkinId = h.skins?.[0]?.id ?? 'classic';
      this.playerRole = prof.primaryPosition;
      this.secondarySummoner = ROLE_META[prof.primaryPosition].defaultSummoner;
      this.homeDrawer = 'none';
      this.phase = 'room';
      audioManager.playSfx('ui_click');
      this.rebuildRoster();
      this.render();
    });

    this.container.querySelectorAll<HTMLButtonElement>('.wr-armory-tab[data-armory-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.armoryCategory = btn.dataset.armoryCat as 'all' | ItemCategory;
        audioManager.playSfx('ui_click');
        this.render();
      });
    });
  }

  /* ============================================================================
   * 2. WILD RIFT 5-SEAT PARTY ROOM + QUEUEING VFX + MATCH FOUND RING OVERLAY
   * ============================================================================ */
  private renderPartyRoom(): void {
    const isFullRift = this.mapTheme === 'mid';
    const isMatching = this.phase === 'matching';
    const isMatchFound = this.phase === 'match_found';
    const hero = getHeroConfig(this.playerHeroId);
    const splash = getHeroSplashCandidates(hero)[0] ?? hero.avatarPath;

    // 5 pedestals arranged symmetrically around center captain (index 2 = player!)
    const seats = isFullRift
      ? [
          { order: 1, isMe: false, name: AI_BOT_NAMES[0], sub: '自动补位 AI' },
          { order: 2, isMe: false, name: AI_BOT_NAMES[1], sub: '自动补位 AI' },
          { order: 0, isMe: true, name: '你 (房主)', sub: `${hero.name} · 翡翠 II` },
          { order: 3, isMe: false, name: AI_BOT_NAMES[2], sub: '自动补位 AI' },
          { order: 4, isMe: false, name: AI_BOT_NAMES[3], sub: '自动补位 AI' },
        ]
      : [{ order: 0, isMe: true, name: '你 (房主)', sub: `${hero.name} · 极地大乱斗` }];

    const mm = String(Math.floor(this.queueElapsedSec / 60)).padStart(2, '0');
    const ss = String(this.queueElapsedSec % 60).padStart(2, '0');
    const totalPlayers = isFullRift ? 10 : 2;
    const foundSoFar = Math.min(totalPlayers - 1, this.queueReadySlots * 2);

    this.container.innerHTML = `
      <div class="wr-room-root ${isMatching ? 'is-matching' : ''}">
        <div class="wr-room-bg">
          <img src="./assets/ui/lobby/queue_bg.jpg" alt="" />
          <div class="wr-room-scrim"></div>
        </div>

        <header class="wr-room-header">
          <div class="wr-room-head-left">
            <button id="btn-back-home" type="button" class="wr-back-btn"><img class="wr-back-ico" src="./assets/ui/lobby/back.png" alt="" />主大厅</button>
            <div class="wr-room-mode-chip">
              <img src="${isFullRift ? './assets/ui/lobby/map_sr.png' : './assets/ui/lobby/map_ha.png'}" alt="" />
              <div>
                <strong>${isFullRift ? '5V5 经典匹配 · 召唤师峡谷' : '极地大乱斗 · 嚎哭深渊'}</strong>
                <small>${isFullRift ? '匹配成功后自由选择上/野/中/下/辅五大分路' : '单路 1V1 极速团战对决'}</small>
              </div>
            </div>
          </div>

          <div class="select-controls-top">
            <div class="select-pill-group" id="map-theme-group">
              <button type="button" class="select-pill ${isFullRift ? 'active' : ''}" data-theme="mid">5V5 峡谷</button>
              <button type="button" class="select-pill ${!isFullRift ? 'active' : ''}" data-theme="aram">大乱斗</button>
            </div>
            <div class="select-pill-group" id="init-quality-group">
              <button type="button" class="select-pill ${this.quality === 'low' ? 'active' : ''}" data-q="low">低</button>
              <button type="button" class="select-pill ${this.quality === 'medium' ? 'active' : ''}" data-q="medium">中</button>
              <button type="button" class="select-pill ${this.quality === 'high' ? 'active' : ''}" data-q="high">高</button>
            </div>
          </div>
        </header>

        <main class="wr-room-stage">
          <div class="wr-room-pedestals ${isFullRift ? 'five' : 'solo'}">
            ${seats
              .map((s) => {
                const isReady = s.isMe || (isMatching && s.order < this.queueReadySlots) || isMatchFound;
                return `
                  <div class="wr-pedestal ${s.isMe ? 'me' : 'ai'} ${isReady ? 'ready' : ''}" data-seat-order="${s.order}">
                    <img class="wr-pedestal-banner-bg" src="${isReady ? './assets/ui/lobby/banner_filled.png' : './assets/ui/lobby/banner_empty.png'}" alt="" />
                    ${s.isMe ? `<img class="wr-crown" src="./assets/ui/lobby/crown.png" alt="房主" />` : ''}
                    <div class="wr-pedestal-card">
                      ${
                        s.isMe
                          ? `<img class="wr-pedestal-splash" src="${splash}" alt="${hero.name}" />`
                          : `<div class="wr-pedestal-ai-crest">
                               <img src="./assets/ui/lobby/ring_banner.png" class="wr-pedestal-ring" alt="" />
                               <span class="wr-pedestal-ai-badge">${isReady ? 'AI' : '+'}</span>
                             </div>`
                      }
                      <div class="wr-pedestal-check ${isReady ? 'show' : ''}">
                        <img src="./assets/ui/lobby/check_accepted.png" alt="就绪" />
                      </div>
                    </div>
                    <div class="wr-pedestal-base"></div>
                    <div class="wr-pedestal-meta">
                      <b>${s.name}</b>
                      <small>${isReady && !s.isMe ? 'AI 队友已就位' : s.sub}</small>
                    </div>
                  </div>`;
              })
              .join('')}
          </div>
        </main>

        <footer class="wr-room-footer">
          ${
            isMatching
              ? `
                <div class="wr-queue-capsule" role="status" aria-live="polite">
                  <div class="wr-queue-radar">
                    <span class="wr-radar-pulse p1"></span>
                    <span class="wr-radar-pulse p2"></span>
                    <img class="wr-queue-spinner" src="./assets/ui/lobby/spinner_large.png" alt="" />
                  </div>
                  <div class="wr-queue-info">
                    <div class="wr-queue-top-row">
                      <strong>正在寻找对局</strong>
                      <span id="wr-queue-timer" class="wr-queue-timer">${mm}:${ss}</span>
                    </div>
                    <small id="wr-queue-found-sub">预计 00:03 · 已匹配 ${foundSoFar}/${totalPlayers} 名召唤师</small>
                  </div>
                  <button id="btn-cancel-queue" type="button" class="wr-cancel-queue-btn" title="取消匹配">✕</button>
                </div>`
              : `
                <div class="wr-room-cta-row">
                  <button id="btn-find-match" type="button" class="wr-find-match-btn">
                    <span class="wr-play-cta-shine"></span>
                    <strong>寻找对局</strong>
                    <small>${isFullRift ? '自动补齐 9 名 AI · 匹配后选分路' : '自动匹配 AI 对手'}</small>
                  </button>
                  <button id="btn-direct-draft" type="button" class="hex-btn ghost wr-quick-skip-btn">
                    ${isFullRift ? '跳过等待 · 选分路' : '快速选人'}
                  </button>
                </div>`
          }
        </footer>

        ${isMatchFound ? this.buildMatchFoundOverlayHtml(totalPlayers) : ''}
      </div>
    `;

    this.container.querySelector('#btn-back-home')?.addEventListener('click', () => {
      this.clearTimers();
      this.phase = 'home';
      audioManager.playSfx('ui_cancel');
      this.render();
    });

    this.container.querySelectorAll('#map-theme-group .select-pill').forEach((el) => {
      el.addEventListener('click', () => {
        if (this.phase === 'matching') this.clearTimers();
        this.mapTheme = (el as HTMLElement).dataset.theme as MapTheme;
        this.phase = 'room';
        audioManager.playSfx('ui_click');
        this.rebuildRoster();
        this.render();
      });
    });

    this.container.querySelectorAll('#init-quality-group .select-pill').forEach((el) => {
      el.addEventListener('click', () => {
        this.quality = (el as HTMLElement).dataset.q as QualityLevel;
        audioManager.playSfx('ui_click');
        this.render();
      });
    });

    this.container.querySelector('#btn-find-match')?.addEventListener('click', () => {
      this.startMatchmaking();
    });

    this.container.querySelector('#btn-direct-draft')?.addEventListener('click', () => {
      audioManager.unlock();
      if (this.mapTheme === 'mid') this.enterRoleSelectPhase();
      else this.enterDraftPhase();
    });

    this.container.querySelector('#btn-cancel-queue')?.addEventListener('click', () => {
      this.clearTimers();
      this.phase = 'room';
      audioManager.playSfx('ui_cancel');
      this.render();
    });

    this.container.querySelector('#btn-accept-match')?.addEventListener('click', () => {
      this.acceptMatchFound();
    });

    this.container.querySelector('#btn-decline-match')?.addEventListener('click', () => {
      this.clearTimers();
      this.phase = 'room';
      audioManager.playSfx('ui_cancel');
      this.render();
    });
  }

  private buildMatchFoundOverlayHtml(totalPlayers: number): string {
    const circ = 2 * Math.PI * 92;
    const offset = circ * (1 - this.matchFoundCountdown / 12);
    const orbitPips = Array.from({ length: totalPlayers }, (_, i) => {
      const deg = (i / totalPlayers) * 360 - 90;
      const accepted = i < this.matchFoundReadyCount;
      const side = i < totalPlayers / 2 ? 'blue' : 'red';
      return `<span class="wr-mf-orbit-pip ${side} ${accepted ? 'accepted' : ''}" style="--angle:${deg}deg"></span>`;
    }).join('');

    return `
      <div class="wr-match-found-overlay" role="dialog" aria-label="匹配成功">
        <div class="wr-mf-card">
          <div class="wr-mf-ring-wrap">
            <img class="wr-mf-outer-spin" src="./assets/ui/lobby/spinner_large.png" alt="" />
            <svg class="wr-mf-svg" viewBox="0 0 200 200" aria-hidden="true">
              <circle class="wr-mf-track" cx="100" cy="100" r="92"></circle>
              <circle id="wr-mf-arc" class="wr-mf-arc" cx="100" cy="100" r="92"
                stroke-dasharray="${circ.toFixed(1)}"
                stroke-dashoffset="${offset.toFixed(1)}"></circle>
            </svg>
            <div class="wr-mf-orbit-ring">${orbitPips}</div>
            <div class="wr-mf-core">
              <img class="wr-mf-map-icon" src="${this.mapTheme === 'mid' ? './assets/ui/lobby/map_sr.png' : './assets/ui/lobby/map_ha.png'}" alt="" />
              <h2>匹配成功</h2>
              <span id="wr-mf-count" class="wr-mf-count">${this.matchFoundReadyCount} / ${totalPlayers} 就绪</span>
              <strong id="wr-mf-sec" class="wr-mf-sec">${this.matchFoundCountdown}s</strong>
            </div>
          </div>

          <p class="wr-mf-sub">
            ${this.mapTheme === 'mid' ? '全员集结完毕 · 接受后进入【选择分路】阶段' : '全员集结完毕 · 接受后进入极地大乱斗选人'}
          </p>

          <div class="wr-mf-actions">
            <button id="btn-decline-match" type="button" class="hex-btn ghost wr-mf-decline">拒绝</button>
            <button id="btn-accept-match" type="button" class="wr-mf-accept">
              <span class="wr-play-cta-shine"></span>
              <strong>接受对局</strong>
            </button>
          </div>
        </div>
      </div>
    `;
  }

  /* ============================================================================
   * 3. POST-MATCH-FOUND 5-POSITION ROLE SELECTION (Interactive Official Rift Map!)
   * ============================================================================ */
  private renderRoleSelectScreen(): void {
    const activeMeta = ROLE_META[this.playerRole];
    const blues = this.roster.filter((r) => r.team === 'blue');

    this.container.innerHTML = `
      <div class="wr-role-root">
        <div class="wr-timer-track">
          <div id="wr-role-timer-fill" class="wr-timer-fill" style="width:${(this.roleCountdownSec / 15) * 100}%"></div>
        </div>

        <header class="select-header wr-role-header">
          <div class="select-brand">
            <h1>匹配成功 · 选择本局分路</h1>
            <span>点击峡谷地图光点或右侧卡片选择分路 · 4 名 AI 队友实时自动补位</span>
          </div>
          <div class="select-controls-top">
            <span class="wr-countdown-pill">分路倒计时 <strong id="wr-role-sec">${this.roleCountdownSec}s</strong></span>
            <button id="btn-role-back" type="button" class="select-pill">↩ 返回房间</button>
          </div>
        </header>

        <div class="wr-role-body">
          <!-- 左侧：高清官方召唤师峡谷分路战术图 + 5 枚悬浮官方位置图标 + 发光进军路线 -->
          <section class="wr-role-map-panel">
            <div class="wr-role-map-box">
              <img class="wr-role-map-img" src="./assets/world/map/sr_minimap.webp" alt="召唤师峡谷" />
              <svg class="wr-role-map-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <polyline class="wr-role-path-glow" points="${ROLE_MAP_PATHS[this.playerRole]}" style="stroke:${activeMeta.badgeColor}" />
                <polyline class="wr-role-path-core" points="${ROLE_MAP_PATHS[this.playerRole]}" />
              </svg>
              ${ALL_ROLES.map((r) => {
                const m = ROLE_META[r];
                const isSel = r === this.playerRole;
                return `
                  <button
                    type="button"
                    class="wr-map-role-pin ${isSel ? 'active' : ''}"
                    data-pick-role="${r}"
                    style="left:${m.mapAnchor[0] * 100}%; top:${m.mapAnchor[1] * 100}%; --role-color:${m.badgeColor}"
                    title="选择【${m.label}】"
                  >
                    <img src="${isSel ? m.activeIconPath : m.iconPath}" alt="${m.label}" />
                    <span>${m.label}</span>
                  </button>`;
              }).join('')}
            </div>
            <div class="wr-role-map-caption">
              <img src="${activeMeta.activeIconPath}" alt="${activeMeta.label}" />
              <div>
                <b>已选：${activeMeta.fullName}</b>
                <small>${activeMeta.desc}</small>
              </div>
            </div>
          </section>

          <!-- 右侧：5 大官方位置卡片 + 实时 AI 队友补位预览 + 确认进入选人 -->
          <aside class="wr-role-pick-panel">
            <div class="wr-role-cards-list">
              ${ALL_ROLES.map((r) => {
                const m = ROLE_META[r];
                const isSel = r === this.playerRole;
                const recAvatars = m.recommendedHeroes
                  .slice(0, 3)
                  .map((hid) => {
                    const hc = getHeroConfig(hid);
                    return `<img src="${getHeroAvatarCandidates(hc)[0] ?? hc.avatarPath}" alt="${hc.name}" title="${hc.name}" />`;
                  })
                  .join('');
                const sumLabel = m.defaultSummoner === 'smite' ? '惩戒' : m.defaultSummoner === 'heal' ? '治疗' : '引燃';
                return `
                  <button type="button" class="wr-role-card ${isSel ? 'active' : ''}" data-pick-role="${r}" style="--role-color:${m.badgeColor}">
                    <span class="wr-role-card-icon">
                      <img src="${isSel ? m.activeIconPath : m.iconPath}" alt="${m.label}" />
                    </span>
                    <div class="wr-role-card-text">
                      <div class="wr-role-card-title">
                        <strong>${m.label}</strong>
                        <em class="wr-role-sum-tag ${m.defaultSummoner}">默认：闪现 + ${sumLabel}</em>
                      </div>
                      <small>${m.desc}</small>
                    </div>
                    <div class="wr-role-rec-avatars">${recAvatars}</div>
                  </button>`;
              }).join('')}
            </div>

            <div class="wr-role-team-preview">
              <span class="wr-preview-label">我方补位：</span>
              <div class="wr-preview-chips">
                ${blues
                  .map((slot) => {
                    const m = ROLE_META[slot.role];
                    return `
                      <span class="wr-preview-chip ${slot.isHuman ? 'me' : ''}">
                        <img src="${slot.isHuman ? m.activeIconPath : m.iconPath}" alt="" />
                        <b>${slot.isHuman ? '你' : slot.displayName.slice(0, 4)}</b>
                      </span>`;
                  })
                  .join('')}
              </div>
            </div>

            <button id="btn-confirm-role" type="button" class="wr-confirm-role-btn">
              <span class="wr-play-cta-shine"></span>
              <strong>确认分路（${activeMeta.label}）· 进入选人</strong>
            </button>
          </aside>
        </div>
      </div>
    `;

    this.container.querySelector('#btn-role-back')?.addEventListener('click', () => {
      this.clearTimers();
      audioManager.stopBgm();
      this.phase = 'room';
      audioManager.playSfx('ui_cancel');
      this.render();
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-pick-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextRole = btn.dataset.pickRole as RoleSlotId;
        audioManager.playSfx('ui_click');
        this.selectPlayerRole(nextRole, true);
        this.render();
      });
    });

    this.container.querySelector('#btn-confirm-role')?.addEventListener('click', () => {
      audioManager.playSfx('ui_click');
      this.enterDraftPhase();
    });
  }

  /* ============================================================================
   * 4. WILD RIFT 5V5 CHAMPION SELECT (Official Position Icons + Filter Tabs)
   * ============================================================================ */
  private renderDraftScreen(): void {
    const hero = getHeroConfig(this.playerHeroId);
    prefetchChampionMeta(hero);
    const isFullRift = this.mapTheme === 'mid';
    const blues = this.roster.filter((r) => r.team === 'blue');
    const reds = this.roster.filter((r) => r.team === 'red');
    const activeRoleMeta = ROLE_META[this.playerRole];
    const recommendedSet = new Set(activeRoleMeta.recommendedHeroes);

    const visibleHeroes =
      !isFullRift || this.draftFilterRole === 'all'
        ? HERO_LIST
        : HERO_LIST.filter((h) => {
            const prof = getWildRiftProfile(h.id);
            const recList = ROLE_META[this.draftFilterRole as RoleSlotId].recommendedHeroes;
            return (
              prof.primaryPosition === this.draftFilterRole ||
              prof.secondaryPosition === this.draftFilterRole ||
              recList.includes(h.id)
            );
          });

    const renderTeamSlot = (slot: TeamRosterSlot) => {
      const hCfg = getHeroConfig(slot.heroId);
      const roleInfo = ROLE_META[slot.role];
      const avatarSrc = getHeroAvatarCandidates(hCfg)[0] ?? hCfg.avatarPath;
      return `
        <div class="draft-slot ${slot.team} ${slot.isHuman ? 'human' : ''}">
          <span class="draft-role-pill icon-pill" title="${roleInfo.label}">
            <img src="${slot.isHuman ? roleInfo.activeIconPath : roleInfo.iconPath}" alt="${roleInfo.short}" />
          </span>
          <img class="draft-slot-avatar" src="${avatarSrc}" alt="${hCfg.name}" />
          <div class="draft-slot-meta">
            <b>${hCfg.name}</b>
            <small>${slot.isHuman ? '你 · ' + roleInfo.label : slot.displayName + ' · ' + roleInfo.label}</small>
          </div>
        </div>`;
    };

    this.container.innerHTML = `
      <div class="wr-timer-track draft">
        <div class="wr-timer-fill draft-anim"></div>
      </div>

      <header class="select-header draft-header">
        <div class="select-brand">
          <h1>${isFullRift ? `选人阶段 · ${activeRoleMeta.label}` : '选人阶段 · 嚎哭深渊'}</h1>
          <span>${isFullRift ? '双方 10 英雄自动补齐不重复 · 点击右侧切换分路' : '嚎哭深渊 1V1 极速单路对决 · 自由选择出战英雄与召唤师技能'}</span>
        </div>
        <div class="select-controls-top">
          ${
            isFullRift
              ? `
            <div class="select-pill-group wr-draft-role-switch" id="draft-lane-group" title="切换你的分路">
              ${ALL_ROLES.map((r) => {
                const m = ROLE_META[r];
                const isSel = this.playerRole === r;
                return `
                  <button type="button" class="select-pill wr-role-pill-btn ${isSel ? 'active' : ''}" data-role="${r}" title="切换到${m.label}">
                    <img src="${isSel ? m.activeIconPath : m.iconPath}" alt="" />
                    <span>${m.label}</span>
                  </button>`;
              }).join('')}
            </div>`
              : ''
          }
          <button id="btn-back-lobby" type="button" class="select-pill">${isFullRift ? '↩ 重选分路' : '↩ 返回房间'}</button>
        </div>
      </header>

      <div class="draft-body ${isFullRift ? 'five-v-five' : 'one-v-one'}">
        <aside class="draft-team-col blue">
          <div class="draft-col-title blue">我方蓝队 (${blues.length})</div>
          <div class="draft-slot-list">${blues.map(renderTeamSlot).join('')}</div>
        </aside>

        <main class="draft-center-col">
          ${
            isFullRift
              ? `
            <div class="wr-draft-filter-bar" role="tablist" aria-label="按分路筛选英雄">
              <button type="button" class="wr-filter-chip ${this.draftFilterRole === 'all' ? 'active' : ''}" data-filter="all">
                <img src="./assets/ui/lobby/pos_fill.png" alt="" />
                <span>全部 (${HERO_LIST.length})</span>
              </button>
              ${ALL_ROLES.map((r) => {
                const m = ROLE_META[r];
                const active = this.draftFilterRole === r;
                return `
                  <button type="button" class="wr-filter-chip ${active ? 'active' : ''}" data-filter="${r}">
                    <img src="${active ? m.activeIconPath : m.iconPath}" alt="" />
                    <span>${m.label}</span>
                  </button>`;
              }).join('')}
            </div>`
              : ''
          }

          <div class="hero-grid draft-grid ${visibleHeroes.length <= 5 ? 'single-row' : ''}" id="hero-grid" style="--grid-cols:${Math.min(5, Math.max(3, visibleHeroes.length))}"></div>

          <div class="draft-bottom-bar">
            <div class="draft-hero-brief">
              <img id="detail-avatar" class="draft-brief-avatar" alt="${hero.name}" />
              <div class="draft-brief-info">
                <div class="draft-brief-name">
                  <strong>${hero.name}</strong>
                  <span>${hero.title} · ${hero.role}</span>
                </div>
                <div class="draft-skill-strip" id="detail-skills-list"></div>
              </div>
            </div>

            <div class="draft-controls-right">
              <div class="summoner-picker" title="${isFullRift ? '召唤师技能（闪现 + 引燃/治疗/惩戒）' : '召唤师技能（闪现 + 引燃/治疗）'}">
                <span class="sum-chip fixed" title="闪现 (F)">
                  <img id="pick-flash-img" alt="闪现" />
                  <b>闪现</b>
                </span>
                <button type="button" class="sum-chip ${this.secondarySummoner === 'ignite' ? 'active' : ''}" data-sum="ignite">
                  <img id="pick-ignite-img" alt="引燃" />
                  <b>引燃</b>
                </button>
                <button type="button" class="sum-chip ${this.secondarySummoner === 'heal' ? 'active' : ''}" data-sum="heal">
                  <img id="pick-heal-img" alt="治疗" />
                  <b>治疗</b>
                </button>
                ${
                  isFullRift
                    ? `<button type="button" class="sum-chip ${this.secondarySummoner === 'smite' ? 'active' : ''}" data-sum="smite" title="惩戒：打野/控龙核心技能">
                        <img id="pick-smite-img" alt="惩戒" />
                        <b>惩戒</b>
                      </button>`
                    : ''
                }
              </div>
              ${
                hero.skins && hero.skins.length > 1
                  ? `<select id="skin-select" title="皮肤模型">
                      ${hero.skins
                        .map(
                          (sk) =>
                            `<option value="${sk.id}" ${sk.id === this.playerSkinId ? 'selected' : ''}>${sk.name}</option>`,
                        )
                        .join('')}
                    </select>`
                  : ''
              }
              <button id="btn-enter-rift" type="button" class="hex-btn primary draft-lock-btn">
                锁定英雄 · 进入峡谷
              </button>
            </div>
          </div>
        </main>

        <aside class="draft-team-col red">
          <div class="draft-col-title red">敌方红队 (${reds.length})</div>
          <div class="draft-slot-list">${reds.map(renderTeamSlot).join('')}</div>
        </aside>
      </div>
    `;

    // Bind Summoner Spell icons
    bindImageWithFallback(this.container.querySelector('#pick-flash-img') as HTMLImageElement, getSummonerIconCandidates('flash'));
    bindImageWithFallback(this.container.querySelector('#pick-ignite-img') as HTMLImageElement, getSummonerIconCandidates('ignite'));
    bindImageWithFallback(this.container.querySelector('#pick-heal-img') as HTMLImageElement, getSummonerIconCandidates('heal'));
    const smiteImg = this.container.querySelector<HTMLImageElement>('#pick-smite-img');
    if (smiteImg) bindImageWithFallback(smiteImg, getSummonerIconCandidates('smite'));

    this.container.querySelectorAll<HTMLButtonElement>('.sum-chip[data-sum]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.secondarySummoner = btn.dataset.sum as SecondarySummonerId;
        this.summonerManuallyPicked = true;
        audioManager.playSfx('ui_click');
        this.rebuildRoster();
        this.render();
      });
    });

    // Bind Position filter tabs
    this.container.querySelectorAll<HTMLButtonElement>('.wr-filter-chip[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draftFilterRole = btn.dataset.filter as 'all' | RoleSlotId;
        audioManager.playSfx('ui_click');
        this.render();
      });
    });

    // Bind Hero Grid
    const grid = this.container.querySelector('#hero-grid')!;
    const allyHeroSet = new Set(blues.filter((b) => !b.isHuman).map((b) => b.heroId));
    const enemyHeroSet = new Set(reds.map((r) => r.heroId));

    for (const h of visibleHeroes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hero-card';
      if (h.id === this.playerHeroId) btn.classList.add('selected-player');
      else if (allyHeroSet.has(h.id)) btn.classList.add('selected-ally');
      else if (enemyHeroSet.has(h.id)) btn.classList.add('selected-enemy');
      if (isFullRift && recommendedSet.has(h.id)) btn.classList.add('lane-rec');

      const img = document.createElement('img');
      img.className = 'hero-card-img';
      img.alt = h.name;
      bindImageWithFallback(img, getHeroSplashCandidates(h));

      const foot = document.createElement('div');
      foot.className = 'hero-card-foot';
      foot.innerHTML = `<span class="hero-card-name">${h.name}</span><span class="hero-card-role">${h.role}</span>`;

      btn.append(img, foot);

      if (h.id === this.playerHeroId) {
        const tag = document.createElement('span');
        tag.className = 'hero-pick-tag player';
        tag.textContent = '已选';
        btn.appendChild(tag);
      } else if (allyHeroSet.has(h.id)) {
        const tag = document.createElement('span');
        tag.className = 'hero-pick-tag ally';
        tag.textContent = '队友';
        btn.appendChild(tag);
      } else if (enemyHeroSet.has(h.id)) {
        const tag = document.createElement('span');
        tag.className = 'hero-pick-tag enemy';
        tag.textContent = '敌方';
        btn.appendChild(tag);
      }

      btn.addEventListener('click', () => {
        audioManager.unlock();
        this.playerHeroId = h.id;
        this.showcaseHeroId = h.id;
        this.playerSkinId = h.skins?.[0]?.id ?? 'classic';
        if (!this.summonerManuallyPicked && this.playerRole !== 'roam') {
          this.secondarySummoner = h.id === 'ezreal' || h.id === 'vayne' ? 'heal' : ROLE_META[this.playerRole].defaultSummoner;
        }
        audioManager.playChampionChooseVo(h);
        this.rebuildRoster();
        this.render();
      });

      grid.appendChild(btn);
    }

    // Bind selected hero avatar & 4 skill icons
    const detailAvatar = this.container.querySelector('#detail-avatar') as HTMLImageElement;
    bindImageWithFallback(detailAvatar, getHeroAvatarCandidates(hero));

    const skillsList = this.container.querySelector('#detail-skills-list')!;
    for (const slot of ['Q', 'W', 'E', 'R'] as SkillSlot[]) {
      const sk = hero.skills[slot];
      const chip = document.createElement('div');
      chip.className = 'draft-skill-chip';
      chip.title = `[${slot}] ${sk.name}：${sk.shortDesc}`;
      const icon = document.createElement('img');
      icon.alt = sk.name;
      bindImageWithFallback(icon, getSkillIconCandidates(hero, slot));
      const key = document.createElement('span');
      key.textContent = slot;
      chip.append(icon, key);
      skillsList.appendChild(chip);
    }

    // Bind Role switch pills in draft header
    this.container.querySelectorAll('#draft-lane-group .select-pill').forEach((el) => {
      el.addEventListener('click', () => {
        const nextRole = (el as HTMLElement).dataset.role as RoleSlotId;
        audioManager.playSfx('ui_click');
        this.selectPlayerRole(nextRole, false);
        this.render();
      });
    });

    this.container.querySelector('#btn-back-lobby')?.addEventListener('click', () => {
      audioManager.playSfx('ui_cancel');
      if (isFullRift) this.enterRoleSelectPhase();
      else {
        audioManager.stopBgm();
        this.phase = 'room';
        this.render();
      }
    });

    this.container.querySelector('#skin-select')?.addEventListener('change', (ev) => {
      this.playerSkinId = (ev.target as HTMLSelectElement).value;
      this.rebuildRoster();
    });

    this.container.querySelector('#btn-enter-rift')?.addEventListener('click', () => {
      audioManager.unlock();
      audioManager.playSfx('champ_lock');
      this.rebuildRoster();
      this.onEnterRift({
        playerHeroId: this.playerHeroId,
        enemyHeroId: this.enemyHeroId,
        playerSkinId: this.playerSkinId,
        playerLane: ROLE_META[this.playerRole].lane,
        playerRole: this.playerRole,
        secondarySummoner: this.secondarySummoner,
        mapTheme: this.mapTheme,
        quality: this.quality,
        roster: this.roster.map((r) => ({ ...r })),
      });
    });
  }
}
