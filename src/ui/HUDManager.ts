import {
  bindImageWithFallback,
  getHeroAvatarCandidates,
  getItemIconCandidates,
  getPassiveIconCandidates,
  getRecallIconCandidates,
  getSkillIconCandidates,
  getSummonerIconCandidates,
  getWardIconCandidates,
  prefetchChampionMeta,
} from '../assets/AssetManager';
import { audioManager } from '../assets/AudioManager';
import { RECALL_DURATION } from '../config/constants';
import {
  ITEM_BY_ID,
  ITEM_CATEGORY_LABELS,
  SHOP_ITEMS,
  getItemSellRefund,
  resolveItemPurchase,
} from '../config/items';
import { LANE_LABELS, ROLE_META } from '../config/riftMap';
import {
  appendMatchHistory,
  applyMatchProgression,
  loadPlayerProfile,
  updatePlayerSettings,
  type HudLayoutMode,
  type MatchProgressionResult,
  type PlayerSettings,
} from '../config/playerProfile';
import { getHeroConfig } from '../heroes/heroRegistry';
import type { TouchInputManager } from '../input/TouchInputManager';
import type { Team } from '../types/combat';
import type {
  HudSnapshot,
  ItemCategory,
  ItemConfig,
  MapTheme,
  PingKind,
  QualityLevel,
  RoleSlotId,
  ScoreboardEntry,
  SummonerSlot,
} from '../types/game';
import type { HeroId, SkillSlot } from '../types/hero';
import { MinimapOverlay } from './MinimapOverlay';
import { WR_BLUE_MOTE_SVG, WR_ROLE_ICON_PATH } from './WildRiftClientModals';

export interface HudCallbacks {
  onQualityCycle: (next: QualityLevel) => void;
  onUpgradeSkill: (slot: SkillSlot) => void;
  onBuyItem: (item: ItemConfig) => void;
  onSellItem: (slotIndex: number) => void;
  onToggleTargetLock: (uid: string | null) => void;
  onPlaceWard: () => void;
  onBootEnchant?: () => void;
  onSummonHerald?: () => void;
  onMasteryEmote?: () => void;
  onPing: (kind: PingKind) => void;
  onQuickChat: (text: string) => void;
  onSurrenderVote: (accept: boolean) => void;
  onSettingsChange: (settings: PlayerSettings) => void;
  onMinimapPeek: (worldX: number, worldZ: number) => void;
  onMinimapPeekEnd: () => void;
  onReturnSelect: () => void;
  onPlayAgain: () => void;
}

const QUALITY_ORDER: QualityLevel[] = ['low', 'medium', 'high'];
const QUALITY_LABEL: Record<QualityLevel, string> = {
  low: '低',
  medium: '中',
  high: '高',
};

const QUICK_CHAT_PRESETS = [
  '集合打大龙！',
  '来中路抱团推塔！',
  '小心草丛别浪！',
  '漂亮！666！',
  '等我大招转好！',
  '回城补装备马上去',
];

const SVG_SOUND_ON = `<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 7.5h3.5l4-3.5v12l-4-3.5H3z" fill="currentColor"/><path d="M13.5 6.8a4.5 4.5 0 0 1 0 6.4M15.8 4.6a7.6 7.6 0 0 1 0 10.8" stroke-linecap="round"/></svg>`;
const SVG_SOUND_OFF = `<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 7.5h3.5l4-3.5v12l-4-3.5H3z" fill="currentColor"/><path d="M13.5 7.5l4 5m0-5l-4 5" stroke-linecap="round"/></svg>`;
const SVG_LIST = `<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke-linecap="round"/></svg>`;
const SVG_GEAR = `<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="10" cy="10" r="2.8"/><path d="M10 2.5v2.2M10 15.3v2.2M2.5 10h2.2M15.3 10h2.2M4.7 4.7l1.6 1.6M13.7 13.7l1.6 1.6M15.3 4.7l-1.6 1.6M6.3 13.7l-1.6 1.6" stroke-linecap="round"/></svg>`;
const SVG_CHAT = `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3.5 4.5h13a1.5 1.5 0 0 1 1.5 1.5v7a1.5 1.5 0 0 1-1.5 1.5H8l-3.5 2.5v-2.5H3.5A1.5 1.5 0 0 1 2 13V6a1.5 1.5 0 0 1 1.5-1.5z" stroke-linejoin="round"/></svg>`;
const SVG_WR_SWORD = `<svg class="wr-atk-svg" viewBox="0 0 48 48" fill="none"><path d="M9 9l10 3 16 16-6 6-16-16L9 9z" fill="url(#wrAtkG)" stroke="#bff7ff" stroke-width="2" stroke-linejoin="round"/><path d="M29 36l7-7m-3 4l6 6" stroke="#7de8ff" stroke-width="3.2" stroke-linecap="round"/><defs><linearGradient id="wrAtkG" x1="9" y1="9" x2="36" y2="36" gradientUnits="userSpaceOnUse"><stop stop-color="#e0fbff"/><stop offset="1" stop-color="#38bdf8"/></linearGradient></defs></svg>`;
const SVG_WR_ARROW = `<svg class="wr-atk-svg" viewBox="0 0 48 48" fill="none"><path d="M10 10l12 4-4 4 19 19-3 3-19-19-4 4-4-12 3-3z" fill="url(#wrArrG)" stroke="#bff7ff" stroke-width="1.9" stroke-linejoin="round"/><path d="M30 33l8 2-2-8" stroke="#7de8ff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><defs><linearGradient id="wrArrG" x1="10" y1="10" x2="38" y2="38" gradientUnits="userSpaceOnUse"><stop stop-color="#e0fbff"/><stop offset="1" stop-color="#38bdf8"/></linearGradient></defs></svg>`;
const SVG_MASTERY_7 = `<svg viewBox="0 0 24 24" width="16" height="16" fill="none"><path d="M12 2.2l3.1 4.1 5.1-.6-2.4 4.6 2.8 4.4-5.1.2-3.5 6.9-3.5-6.9-5.1-.2 2.8-4.4-2.4-4.6 5.1.6L12 2.2z" fill="url(#m7G)" stroke="#fef08a" stroke-width="1.2" stroke-linejoin="round"/><path d="M12 6.8l2.2 3.2-2.2 5.4-2.2-5.4L12 6.8z" fill="#38bdf8" stroke="#e0f2fe" stroke-width="0.9"/><defs><linearGradient id="m7G" x1="4" y1="2" x2="20" y2="22" gradientUnits="userSpaceOnUse"><stop stop-color="#fde047"/><stop offset="1" stop-color="#b45309"/></linearGradient></defs></svg>`;

const DRAGON_ELEM_META: Record<
  'infernal' | 'mountain' | 'ocean' | 'ice' | 'elder',
  { name: string; short: string; soul: string }
> = {
  infernal: { name: '炼狱亚龙', short: '火', soul: '炼狱龙魂' },
  mountain: { name: '山脉亚龙', short: '土', soul: '山脉龙魂' },
  ocean: { name: '海洋亚龙', short: '水', soul: '海洋龙魂' },
  ice: { name: '冰霜亚龙', short: '冰', soul: '冰霜龙魂' },
  elder: { name: '远古巨龙', short: '远古', soul: '远古龙威' },
};

export class HUDManager {
  private readonly container: HTMLElement;
  private readonly touchInput: TouchInputManager;
  private readonly callbacks: HudCallbacks;

  private boundHeroId: HeroId | null = null;
  private lastPassiveReady = false;
  private announceTimer: number | null = null;
  private shopOpen = false;
  private shopCategory: 'all' | ItemCategory = 'all';
  private scoreboardOpen = false;
  private settingsOpen = false;
  private chatMenuOpen = false;
  private minimapCollapsed = false;
  private lastSnap: HudSnapshot | null = null;
  private lastChatSig = '';
  private lastSurrenderSig = '';

  // Cached DOM references updated cleanly with strict dirty-checking
  private elBlueKills!: HTMLElement;
  private elRedKills!: HTMLElement;
  private elTimer!: HTMLElement;
  private elCs!: HTMLElement;
  private elKdaMini!: HTMLElement;
  private elFps!: HTMLElement;
  private elPingMs!: HTMLElement;
  private elQualityBtn!: HTMLButtonElement;
  private elMuteBtn!: HTMLButtonElement;
  private elAnnouncer!: HTMLElement;
  private elLaneGuide!: HTMLElement;
  private elAllyMonitors!: HTMLElement;
  private elTargetBar!: HTMLElement;
  private elAttackMainIconWrap!: HTMLElement;
  private elScoreboardModal!: HTMLElement;
  private elSettingsModal!: HTMLElement;
  private elExitModal!: HTMLElement;
  private elChatFeed!: HTMLElement;
  private elChatMenu!: HTMLElement;
  private elSurrenderCard!: HTMLElement;
  private elBuffStrip!: HTMLElement;
  private elRecallWrap!: HTMLElement;
  private elRecallFill!: HTMLElement;
  private elRecallLabel!: HTMLElement;
  private elCastWindupWrap!: HTMLElement;
  private elCastWindupFill!: HTMLElement;
  private elCastWindupLabel!: HTMLElement;
  private elVitalAvatar!: HTMLImageElement;
  private elVitalLvl!: HTMLElement;
  private elVitalHpFill!: HTMLElement;
  private elVitalHpText!: HTMLElement;
  private elVitalResFill!: HTMLElement;
  private elVitalResText!: HTMLElement;
  private elVitalXpFill!: HTMLElement;
  private elVitalStats!: HTMLElement;
  private elVitalItems!: HTMLElement;
  private elPassiveBtn!: HTMLButtonElement;
  private elPassiveImg!: HTMLImageElement;
  private elShopBtn!: HTMLButtonElement;
  private elQuickBuyWrap!: HTMLElement;
  private elShopDrawer!: HTMLElement;
  private elShopGoldTag!: HTMLElement;
  private elPortraitLocks!: HTMLElement;
  private elWardBtn!: HTMLButtonElement;
  private elWardCharges!: HTMLElement;
  private elWardCdMask!: HTMLElement;
  private elEnchantBtn!: HTMLButtonElement;
  private elEnchantImg!: HTMLImageElement;
  private elEnchantCdMask!: HTMLElement;
  private elEnchantLabel!: HTMLElement;
  private elHeraldBtn!: HTMLButtonElement;
  private elHeraldTimer!: HTMLElement;
  private elPingBar!: HTMLElement;
  private elMasteryBtn!: HTMLButtonElement;
  private elPingWheel!: HTMLElement;
  private elRespawn!: HTMLElement;
  private elRespawnSec!: HTMLElement;
  private elDeathRecap!: HTMLElement;
  private elCinematicFlash!: HTMLElement;
  private elCinematicCrest!: HTMLElement;
  private elMatchEnd!: HTMLElement;
  private elMinimapWrap!: HTMLElement;
  private minimap!: MinimapOverlay;

  private skillButtons: Record<SkillSlot, {
    btn: HTMLElement;
    icon: HTMLImageElement;
    cdMask: HTMLElement;
    cdArc?: SVGCircleElement | null;
    stackBadge: HTMLElement;
    costBadge: HTMLElement;
    lvlBtn: HTMLButtonElement;
    rankRow: HTMLElement;
    lastIconKey: string;
    lastRank: number;
  }> = {} as never;

  private summonerButtons: Record<SummonerSlot, {
    btn: HTMLElement;
    icon: HTMLImageElement;
    cdMask: HTMLElement;
    chargePip: HTMLElement;
    dmgPill: HTMLElement;
    lastSpellId: string;
  }> = {} as never;

  // v2.6.0 Zero-GC Persistent Pooled DOM Nodes (never destroy/recreate innerHTML mid-combat!)
  private targetBarNodes: {
    avImg: HTMLImageElement;
    lvlEl: HTMLElement;
    fillEl: HTMLElement;
    shieldEl: HTMLElement;
    hpTextEl: HTMLElement;
    lastSrc: string;
  } | null = null;

  private readonly allyMonitorPool = new Map<
    string,
    {
      slotEl: HTMLElement;
      imgEl: HTMLImageElement;
      respawnEl: HTMLElement;
      ultEl: HTMLElement;
      hpFillEl: HTMLElement;
      lastSrc: string;
    }
  >();

  private readonly buffTilePool = new Map<
    string,
    {
      btnEl: HTMLButtonElement;
      imgEl: HTMLImageElement;
      veilEl: HTMLElement;
      badgeEl: HTMLElement;
      lastSrc: string;
      lastClass: string;
      title: string;
      desc: string;
      accent: string;
    }
  >();

  private readonly quickBuyPool = new Map<
    string,
    {
      btnEl: HTMLButtonElement;
      imgEl: HTMLImageElement;
      nameEl: HTMLElement;
      statsEl: HTMLElement;
      costEl: HTMLElement;
      itemRef: ItemConfig;
    }
  >();

  // v2.7.0 3-Stage EOG & Mobile HUD state
  private elSideMuteBtn: HTMLButtonElement | null = null;
  private pendingProgression: MatchProgressionResult | null = null;
  private pendingProgressionConsumed = false;
  private eogViewMode: 'items' | 'stats' = 'items';
  private eogLikes = new Map<string, number>();
  private eogLikedSet = new Set<string>();

  private readonly portraitLockPool = new Map<
    string,
    {
      btnEl: HTMLButtonElement;
      imgEl: HTMLImageElement;
      hpFillEl: HTMLElement;
      lockTagEl: HTMLElement;
      lastSrc: string;
      uid: string;
    }
  >();

  constructor(container: HTMLElement, touchInput: TouchInputManager, callbacks: HudCallbacks) {
    this.container = container;
    this.touchInput = touchInput;
    this.callbacks = callbacks;
    this.buildDom();
    this.applyHudLayoutMode();
    window.addEventListener('resize', () => this.applyHudLayoutMode(), { passive: true });
  }

  /** Option 3A: Mobile landscape defaults to 1:1 Wild Rift bottomless transparent HUD; Desktop keeps classic bottom bar */
  public applyHudLayoutMode(): void {
    const mode = loadPlayerProfile().settings.hudLayoutMode ?? 'auto';
    const isMobileViewport = window.innerWidth <= 960 || window.innerHeight <= 520;
    const useWrMinimal = mode === 'mobile_minimal' || (mode === 'auto' && isMobileViewport);
    this.container.classList.toggle('hud-wr-minimal', useWrMinimal);
    this.touchInput.refreshIdleGuide();
  }

  public setMirroredView(mirrored: boolean): void {
    this.minimap.setMirroredView(mirrored);
  }

  public previewPingWheel(activeDir: PingKind | null, cx?: number, cy?: number): void {
    if (!activeDir) {
      this.elPingWheel.classList.add('hidden');
      return;
    }
    this.elPingWheel.style.left = `${cx ?? Math.round(window.innerWidth * 0.78)}px`;
    this.elPingWheel.style.top = `${cy ?? Math.round(window.innerHeight * 0.42)}px`;
    this.elPingWheel.classList.remove('hidden');
    this.elPingWheel.querySelectorAll<HTMLElement>('.pw-petal[data-pw]').forEach((el) => {
      el.classList.toggle('active', el.dataset.pw === activeDir);
    });
  }

  public show(): void {
    document.body.classList.remove('cinematic-nexus');
    this.container.classList.remove('hidden', 'cinematic-mode');
    this.applyHudLayoutMode();
    this.elCinematicCrest.classList.add('hidden');
    this.elCinematicCrest.innerHTML = '';
    this.elCinematicFlash.classList.remove('active');
    if (this.elMuteBtn) {
      this.elMuteBtn.innerHTML = audioManager.isMuted() ? SVG_SOUND_OFF : SVG_SOUND_ON;
    }
  }

  public hide(): void {
    document.body.classList.remove('cinematic-nexus');
    this.container.classList.add('hidden');
    this.container.classList.remove('cinematic-mode');
    this.elMatchEnd.classList.add('hidden');
    this.elCinematicCrest.classList.add('hidden');
    this.elCinematicCrest.innerHTML = '';
    this.elCinematicFlash.classList.remove('active');
    this.shopOpen = false;
    this.scoreboardOpen = false;
    this.settingsOpen = false;
    this.chatMenuOpen = false;
    this.elShopDrawer.classList.add('hidden');
    this.elScoreboardModal.classList.add('hidden');
    this.elSettingsModal.classList.add('hidden');
    this.elExitModal.classList.add('hidden');
    this.elChatMenu.classList.add('hidden');
    this.elSurrenderCard.classList.add('hidden');
  }

  public enterNexusCinematicMode(): void {
    document.body.classList.add('cinematic-nexus');
    this.shopOpen = false;
    this.scoreboardOpen = false;
    this.settingsOpen = false;
    this.chatMenuOpen = false;
    this.elShopDrawer.classList.add('hidden');
    this.elScoreboardModal.classList.add('hidden');
    this.elSettingsModal.classList.add('hidden');
    this.elExitModal.classList.add('hidden');
    this.elChatMenu.classList.add('hidden');
    this.elSurrenderCard.classList.add('hidden');
    this.container.classList.add('cinematic-mode');
  }

  public triggerScreenFlash(color: string): void {
    this.elCinematicFlash.style.background = `radial-gradient(circle at 50% 48%, ${color}, rgba(255,255,255,0) 74%)`;
    this.elCinematicFlash.classList.remove('active');
    void this.elCinematicFlash.offsetWidth;
    this.elCinematicFlash.classList.add('active');
  }

  public showNexusAnimatedCrest(
    winner: Team,
    _theme: MapTheme,
    localTeam: Team,
    onContinue: () => void,
    forcedProgression?: MatchProgressionResult,
  ): void {
    const isWin = winner === localTeam;
    const snap = this.lastSnap;
    const heroId: HeroId = snap?.playerHeroId ?? 'garen';
    const prog =
      forcedProgression ??
      this.pendingProgression ??
      applyMatchProgression(isWin, heroId, snap?.playerKills ?? 3, snap?.playerAssists ?? 5);
    this.pendingProgression = prog;
    this.pendingProgressionConsumed = false;

    const heroCfg = getHeroConfig(prog.heroId);
    const heroAv = getHeroAvatarCandidates(heroCfg)[0] ?? heroCfg.avatarPath;
    const xpBarPct = Math.max(12, Math.min(100, Math.round(prog.xpPct)));
    const riftPct = Math.max(12, Math.min(100, prog.riftPathAfter));

    this.elCinematicCrest.classList.remove('hidden');
    this.elCinematicCrest.innerHTML = `
      <div class="wr27-eog1-stage ${isWin ? 'victory' : 'defeat'} hud-interactive" id="btn-crest-continue" role="button" tabindex="0">
        <div class="wr27-eog1-beam" aria-hidden="true"></div>

        <!-- 中央金边暗铜「胜利 / 失败」羽翼大纹章 (IMG_9467.PNG) -->
        <div class="wr27-eog1-crest-wrap">
          <svg class="wr27-eog1-wings" viewBox="0 0 640 220" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
            <path d="M220 96 L82 40 M210 112 L56 68 M204 128 L76 112 M214 144 L112 152" stroke="url(#wrWingL)" stroke-width="1.6" stroke-linecap="round"/>
            <path d="M420 96 L558 40 M430 112 L584 68 M436 128 L564 112 M426 144 L528 152" stroke="url(#wrWingR)" stroke-width="1.6" stroke-linecap="round"/>
            <path d="M180 62 C140 82 140 144 196 168 M460 62 C500 82 500 144 444 168" stroke="rgba(56,189,248,0.45)" stroke-width="1.4"/>
            <defs>
              <linearGradient id="wrWingL" x1="220" y1="90" x2="60" y2="50" gradientUnits="userSpaceOnUse"><stop stop-color="#f3d692"/><stop offset="1" stop-color="#38bdf8" stop-opacity="0.1"/></linearGradient>
              <linearGradient id="wrWingR" x1="420" y1="90" x2="580" y2="50" gradientUnits="userSpaceOnUse"><stop stop-color="#f3d692"/><stop offset="1" stop-color="#38bdf8" stop-opacity="0.1"/></linearGradient>
            </defs>
          </svg>
          <div class="wr27-eog1-plaque">
            <span class="wr27-eog1-top-crown"></span>
            <h1 class="wr27-eog1-title">${isWin ? '胜 利' : '失 败'}</h1>
            <span class="wr27-eog1-bot-crown"></span>
          </div>
        </div>

        <!-- 双金细线夹住的「点击任意一处继续」 -->
        <div class="wr27-eog1-tap-hint">
          <i></i>
          <span>点击任意一处继续</span>
          <i></i>
        </div>

        <!-- 屏幕底端 4 列竖线分隔成长条（经验值 / 英雄分数 / 蓝色晶石 / 峡谷之路） -->
        <div class="wr27-eog1-progress-strip">
          <div class="wr27-eog1-col">
            <div class="wr27-eog1-av-ring">
              <img src="./assets/ui/lobby/summoner_icon.jpg" alt="召唤师" />
              <span class="wr27-eog1-lvl">${prog.newLevel}</span>
            </div>
            <div class="wr27-eog1-meta">
              <small>经验值</small>
              <strong>+${prog.xpGained}</strong>
              <div class="wr27-eog1-bar"><i class="green" style="width:${xpBarPct}%"></i></div>
            </div>
          </div>

          <div class="wr27-eog1-col">
            <div class="wr27-eog1-av-ring">
              <img src="${heroAv}" alt="${heroCfg.name}" />
              <span class="wr27-eog1-mastery">✦</span>
            </div>
            <div class="wr27-eog1-meta">
              <small>英雄分数 <em class="wr27-q-mini">?</em></small>
              <strong>+${prog.champScoreGained}</strong>
            </div>
          </div>

          <div class="wr27-eog1-col">
            <div class="wr27-eog1-mote-circle">${WR_BLUE_MOTE_SVG}</div>
            <div class="wr27-eog1-meta">
              <small>蓝色晶石</small>
              <strong>${prog.blueMotesBefore} <em>+${prog.blueMotesGained}</em></strong>
            </div>
          </div>

          <div class="wr27-eog1-col">
            <div class="wr27-eog1-path-sq">
              <img src="./assets/ui/champions/lux.png" alt="峡谷之路" />
            </div>
            <div class="wr27-eog1-meta">
              <small>峡谷之路</small>
              <strong>🏆 ${prog.riftPathAfter}% 进度达成</strong>
              <div class="wr27-eog1-bar"><i class="blue" style="width:${riftPct}%"></i></div>
            </div>
          </div>
        </div>
      </div>
    `;

    const advance = () => {
      audioManager.playSfx('ui_click');
      if (prog.leveledUp) {
        this.showLevelUpCelebration(prog.newLevel, onContinue);
      } else {
        onContinue();
      }
    };
    this.elCinematicCrest.querySelector('#btn-crest-continue')?.addEventListener('click', advance, { once: true });
  }

  /** Stage 2 Post-Match Level Up Celebration (IMG_9471.PNG) */
  public showLevelUpCelebration(newLevel: number, onSkip: () => void): void {
    this.elCinematicCrest.classList.remove('hidden');
    this.elCinematicCrest.innerHTML = `
      <div class="wr27-lvlup-stage hud-interactive" id="btn-lvlup-skip" role="button" tabindex="0">
        <div class="wr27-lvlup-banner">
          <div class="wr27-lvlup-banner-inner"></div>
          <div class="wr27-lvlup-banner-tail"></div>
        </div>

        <div class="wr27-lvlup-medallion-wrap">
          <div class="wr27-lvlup-wing left" aria-hidden="true"></div>
          <div class="wr27-lvlup-wing right" aria-hidden="true"></div>
          <div class="wr27-lvlup-ring-outer">
            <span class="wr27-lvlup-star" aria-hidden="true">✦</span>
            <span class="wr27-lvlup-vnotch" aria-hidden="true"></span>
            <div class="wr27-lvlup-energy-core">
              <span class="wr27-lvlup-swirl" aria-hidden="true"></span>
              <span class="wr27-lvlup-label">升级！</span>
              <strong class="wr27-lvlup-num">${newLevel}</strong>
            </div>
          </div>
        </div>

        <div class="wr27-lvlup-skip-hint">点按以跳过</div>
      </div>
    `;
    audioManager.playSfx('lockin_click');
    this.elCinematicCrest.querySelector('#btn-lvlup-skip')?.addEventListener(
      'click',
      () => {
        audioManager.playSfx('ui_click');
        onSkip();
      },
      { once: true },
    );
  }

  private buildDom(): void {
    this.container.innerHTML = `
      <!-- 左上角：1:1 手游小地图 + 右侧紧凑双键 [⚙/🔇] + 队友状态 + 泉水金币与双态快捷出装卡 (IMG_9464/9465/9466) -->
      <div class="hud-topleft-cluster">
        <div id="hud-minimap-wrap" class="hud-minimap-wrap hud-interactive" title="按住小地图拖动可侦查全图视野与大小龙">
          <canvas id="hud-minimap-canvas" width="144" height="144"></canvas>
          <span class="minimap-tag">小地图</span>
          <button id="btn-minimap-collapse" class="minimap-collapse-btn" type="button" title="收起/展开小地图">−</button>
        </div>
        <div class="wr27-minimap-side-tools hud-interactive">
          <button id="btn-side-settings" class="wr27-side-tool-btn" type="button" title="局内设置">${SVG_GEAR}</button>
          <button id="btn-side-mute" class="wr27-side-tool-btn" type="button" title="开关语音/声音">${SVG_SOUND_ON}</button>
        </div>
        <div id="hud-ally-monitors" class="hud-ally-monitors"></div>
        <div class="wr27-shop-quickbuy-row">
          <button id="btn-shop-toggle" class="shop-trigger-btn hud-interactive" type="button" title="打开出装商店（仅泉水内/阵亡时可购买）">
            <img class="shop-hud-ico" src="./assets/ui/hud/shop_icon.png" alt="" />
            <img class="shop-coin-img" src="./assets/ui/hud/gold.png" alt="G" />
            <span id="shop-gold-tag">500</span>
          </button>
          <div id="hud-quick-buy" class="hud-quick-buy"></div>
        </div>
      </div>
      <div id="shop-drawer" class="shop-drawer hud-interactive hidden"></div>

      <!-- 顶部中央：1:1 IMG_9466 极简贴顶敌方目标血条（圆形头像 + 纤细血条内嵌数值） -->
      <div id="hud-target-bar" class="hud-target-bar hidden"></div>

      <!-- 右上角：1:1 IMG_9465 极简比分计时 + 0/0/0 + ms/FPS + 聊天图标 -->
      <div class="hud-topright-cluster">
        <button id="btn-scoreboard" class="hud-score-cluster hud-interactive" type="button" title="点击查看 5v5 全员 K/D/A 战绩面板">
          <div class="score-kda">
            <span class="score-blue" id="hud-blue-kills">0</span>
            <span class="score-sep">:</span>
            <span class="score-vs-tag">VS</span>
            <span class="score-red" id="hud-red-kills">0</span>
          </div>
          <span class="score-divider"></span>
          <span class="score-cs" id="hud-cs">0兵</span>
          <span class="score-divider"></span>
          <span class="score-time" id="hud-timer">00:00</span>
          <span class="score-tab-hint">${SVG_LIST}</span>
        </button>

        <div class="hud-tools-cluster hud-interactive">
          <span id="hud-ping-ms" class="hud-mini-chip ping-pill hidden">24ms</span>
          <div class="wr-stat-stack">
            <span id="hud-kda-mini" class="hud-kda-mini">0/0/0</span>
            <span class="hud-mini-chip fps-pill"><span class="fps-dot"></span><span class="fps-prefix">FPS:</span><span id="hud-fps" class="fps-badge">60</span><span class="fps-suffix">FPS</span></span>
          </div>
          <button id="btn-quality" class="hud-mini-chip" type="button" title="切换画质档位">画质:高</button>
          <button id="btn-settings" class="hud-mini-chip icon-only" type="button" title="局内操控与音频设置">${SVG_GEAR}</button>
          <button id="btn-mute" class="hud-mini-chip icon-only" type="button" title="开关声音">${SVG_SOUND_ON}</button>
          <button id="btn-back-select" class="hud-mini-chip icon-only" type="button" title="返回大厅">${`<img class="hud-tool-ico" src="./assets/ui/lobby/back.png" alt="返回" />`}</button>
        </div>
      </div>

      <!-- 1:1 IMG_9464 / 9465 右上悬浮魄罗亮标/表情圆钮 -->
      <button id="btn-poro-emote" class="wr27-poro-emote-btn hud-interactive" type="button" title="魄罗亮标 / 英雄成就表情">
        <svg viewBox="0 0 36 36" width="24" height="24" fill="none" aria-hidden="true">
          <circle cx="18" cy="19" r="10.5" fill="#f1f5f9" stroke="#38bdf8" stroke-width="1.5"/>
          <path d="M10 13c-2-3 1-6 4-4M26 13c2-3-1-6-4-4" stroke="#94a3b8" stroke-width="2" stroke-linecap="round"/>
          <circle cx="14.5" cy="18" r="1.5" fill="#0f172a"/>
          <circle cx="21.5" cy="18" r="1.5" fill="#0f172a"/>
          <path d="M16 22.2c1.2 1.8 2.8 1.8 4 0" stroke="#f43f5e" stroke-width="2" stroke-linecap="round"/>
        </svg>
      </button>

      <!-- 手游官方战术信号栏（手机极简模式显示3枚无框信号，按住拖拽唤出4向轮盘） -->
      <div id="hud-ping-bar" class="hud-ping-bar hud-interactive">
        <button type="button" class="ping-btn" data-ping="attack" title="进攻信号 (G) · 附近AI集火">
          <img src="./assets/ui/pings/attack.png" alt="进攻" />
        </button>
        <button type="button" class="ping-btn" data-ping="retreat" title="撤退信号 (V) · 附近AI回撤">
          <img src="./assets/ui/pings/retreat.png" alt="撤退" />
        </button>
        <button type="button" class="ping-btn" data-ping="omw" title="正在路上信号">
          <img src="./assets/ui/pings/omw.png" alt="路上" />
        </button>
        <button type="button" class="ping-btn ping-extra-desktop" data-ping="assist" title="集合打龙/协助 (T) · 打野与队友靠拢">
          <img src="./assets/ui/pings/assist.png" alt="打龙" />
        </button>
        <button id="btn-quick-chat" type="button" class="ping-btn chat-toggle" title="快捷语音短语与队伍聊天">
          ${SVG_CHAT}
        </button>
        <button id="btn-mastery" type="button" class="ping-btn mastery-btn ping-extra-desktop" title="亮出 7 级英雄成就徽章 (快捷键 6)">
          ${SVG_MASTERY_7}
        </button>
      </div>

      <!-- 快捷聊天气泡流 & 预设战术短语菜单 -->
      <div id="hud-chat-feed" class="hud-chat-feed"></div>
      <div id="hud-chat-menu" class="hud-chat-menu hud-interactive hidden">
        <div class="hud-chat-presets">
          ${QUICK_CHAT_PRESETS.map((txt) => `<button type="button" class="hud-chat-chip" data-chat="${txt}">${txt}</button>`).join('')}
        </div>
        <div class="hud-chat-input-row">
          <input id="hud-chat-input" type="text" maxlength="32" placeholder="输入快捷消息..." />
          <button id="btn-hud-chat-send" type="button" class="hex-btn primary">发送</button>
        </div>
      </div>

      <!-- 投降投票浮窗 -->
      <div id="hud-surrender-card" class="hud-surrender-card hud-interactive hidden"></div>

      <!-- 5v5 实时 K/D/A 战绩面板浮层 -->
      <div id="hud-scoreboard-modal" class="scoreboard-modal hud-interactive hidden"></div>

      <!-- 局内操控、音量与联机设置弹窗 -->
      <div id="hud-settings-modal" class="hud-settings-modal hud-interactive hidden"></div>

      <!-- 防误触退出对局确认弹窗 -->
      <div id="hud-exit-modal" class="hud-exit-modal hud-interactive hidden">
        <div class="hud-exit-card">
          <h3>确认离开当前对局？</h3>
          <p>若你在好友联机局中离开，AI 将临时接管你的英雄；你也可以稍后通过同一房间链接重连回来。</p>
          <div class="hud-exit-actions">
            <button id="btn-cancel-exit" type="button" class="hex-btn ghost">继续战斗</button>
            <button id="btn-confirm-exit" type="button" class="hex-btn primary">确认返回大厅</button>
          </div>
        </div>
      </div>

      <!-- 右上方取消施法区 -->
      <div id="cancel-cast-zone" class="cancel-cast-zone">取消施法</div>

      <!-- 顶部中央无遮挡事件播报横幅 & 分路前往指引条 -->
      <div id="hud-announcer" class="hud-announcer"></div>
      <div id="hud-lane-guide" class="hud-lane-guide hidden"></div>

      <!-- 底部中央技能前摇/引导进度条（大招聚能 / 钩爪甩钩 / 扫射引导） -->
      <div id="cast-windup-wrap" class="cast-windup-wrap hidden">
        <div class="cast-windup-track">
          <div id="cast-windup-fill" class="cast-windup-fill" style="width:0%"></div>
          <span id="cast-windup-label" class="cast-windup-label">施法中</span>
        </div>
      </div>

      <!-- 底部中央独立回城引导条（与左下角虚拟摇杆区域彻底隔离） -->
      <div id="recall-progress-wrap" class="recall-progress-wrap hidden">
        <img class="recall-bar-icon" src="./assets/ui/skills/recall.png" alt="回城" />
        <div class="recall-bar-track">
          <div id="recall-progress-fill" class="recall-progress-fill" style="width:0%"></div>
          <span id="recall-progress-label" class="recall-progress-label">回城中 4.0s</span>
        </div>
      </div>

      <!-- 底部中央：手游紧凑状态栏 + 活跃野区增益/草丛状态条 -->
      <div class="hud-bottom-status">
        <div id="hud-buff-strip" class="hud-buff-strip"></div>
        <div class="hero-vital-panel">
          <div class="vital-avatar-wrap">
            <img id="vital-avatar" class="vital-avatar-img" alt="hero" />
            <img class="vital-portrait-ring" src="./assets/ui/healthbars/hud_portrait_ring.png" alt="" draggable="false" />
            <span id="vital-lvl" class="vital-lvl">1</span>
          </div>
          <button id="vital-passive-btn" class="vital-passive-btn hud-interactive" type="button" title="查看被动技能">
            <img id="vital-passive-img" alt="被动" />
            <span class="passive-badge">P</span>
          </button>
          <div class="vital-bars">
            <div class="vital-track">
              <div id="vital-hp-fill" class="vital-fill-hp" style="width:100%"></div>
              <span id="vital-hp-text" class="vital-text">600 / 600</span>
            </div>
            <div class="vital-track res">
              <div id="vital-res-fill" class="vital-fill-res" style="width:100%"></div>
              <span id="vital-res-text" class="vital-text"></span>
            </div>
            <div class="vital-track xp">
              <div id="vital-xp-fill" class="vital-fill-xp" style="width:0%"></div>
            </div>
          </div>
          <div class="vital-right-col">
            <div id="vital-stats" class="vital-stats-mini">AD 65 · AP 0 · 甲 32</div>
            <div id="vital-items" class="vital-items-row"></div>
          </div>
        </div>
      </div>

      <!-- 英雄联盟手游：敌方英雄头像锁敌栏（视野内14.5米显示） -->
      <div id="hud-portrait-locks" class="hud-portrait-locks hud-interactive"></div>

      <!-- 侦查守卫饰品眼（手机极简模式悬停右缘信号栏下方，端游保持技能轮盘外侧） -->
      <button id="btn-ward" class="btn-ward hud-interactive" type="button" title="放置侦查守卫 / 饰品眼 (4) · 照亮迷雾与草丛90秒">
        <div class="skill-icon-wrap">
          <img id="ward-icon-img" src="./assets/ui/skills/ward.png" alt="饰品眼" />
          <div id="ward-cd-mask" class="skill-cd-mask hidden"></div>
        </div>
        <span id="ward-charge-badge" class="ward-charge-badge">1</span>
      </button>

      <!-- 回城键（手机极简模式独立置于底栏中左，端游保持右下外侧） -->
      <button id="btn-recall" class="btn-recall hud-interactive" type="button" title="回城 (B)">
        <img id="recall-icon-img" src="./assets/ui/skills/recall.png" alt="回城" />
        <span class="recall-key-badge">B</span>
      </button>

      <!-- 右下角：1:1 手游技能轮盘 + 外置圆形升级球 ^ + 推塔/补兵/普攻三键 (IMG_9464/9465/9466) -->
      <div class="skill-wheel">
        <button id="btn-herald" class="btn-herald hud-interactive hidden" type="button" title="召唤峡谷先锋推塔 (H)">
          <div class="skill-icon-wrap">
            <img src="./assets/ui/buffs/baron.png" alt="先锋之眼" />
          </div>
          <span class="herald-key-badge" id="herald-timer-badge">先锋</span>
        </button>

        <button id="btn-enchant" class="btn-enchant hud-interactive hidden" type="button" title="鞋子/装备主动技 (1)">
          <div class="skill-icon-wrap">
            <img id="enchant-icon-img" alt="主动技" />
            <div id="enchant-cd-mask" class="skill-cd-mask hidden"></div>
          </div>
          <span id="enchant-key-badge" class="enchant-key-badge">1</span>
        </button>

        ${(['D', 'F'] as SummonerSlot[])
          .map(
            (slot) => `
          <div id="btn-summoner-${slot}" class="summoner-btn hud-interactive" role="button" tabindex="0" data-summoner="${slot}">
            <div class="skill-icon-wrap">
              <img data-summoner-icon="${slot}" alt="${slot}" />
              <div class="skill-cd-mask hidden" data-summoner-cd="${slot}"></div>
            </div>
            <span class="summoner-charge-pip hidden" data-summoner-charge="${slot}">1</span>
            <span class="summoner-dmg-pill hidden" data-summoner-dmg="${slot}">600</span>
            <span class="summoner-key-badge">${slot}</span>
          </div>`,
          )
          .join('')}

        ${(['Q', 'W', 'E', 'R'] as SkillSlot[])
          .map(
            (slot) => `
          <div class="skill-btn hud-interactive" role="button" tabindex="0" data-slot="${slot}">
            <div class="skill-icon-wrap">
              <img data-skill-icon="${slot}" alt="${slot}" />
              <div class="skill-cd-mask hidden" data-skill-cd="${slot}"></div>
              <span class="skill-cost-badge" data-skill-cost="${slot}"></span>
            </div>
            <svg class="skill-cd-arc hidden" viewBox="0 0 44 44" aria-hidden="true">
              <circle class="cd-arc-ring" cx="22" cy="22" r="20" data-skill-arc="${slot}" />
            </svg>
            <div class="skill-rank-dots" data-skill-ranks="${slot}"></div>
            <span class="skill-key-badge">${slot}</span>
            <span class="skill-stack-badge hidden" data-skill-stack="${slot}"></span>
            <button class="skill-lvl-btn wr27-lvl-orb ${slot === 'R' ? 'ult' : ''} hidden" data-skill-lvl="${slot}" type="button" title="升级 ${slot}" aria-label="升级 ${slot}">
              <svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 10.2L8 5.6l4.5 4.6"/></svg>
            </button>
          </div>`,
          )
          .join('')}

        <!-- 手游三键普攻弧：主普攻 (A) + 补兵键 (X) + 推塔键 (C) -->
        <button id="btn-attack-minion" class="btn-attack-sub btn-attack-minion hud-interactive" type="button" title="精准补兵 (X)">
          <img src="./assets/ui/skills/attack_minion.png" alt="补兵" />
          <span>补兵</span>
        </button>
        <button id="btn-attack-turret" class="btn-attack-sub btn-attack-turret hud-interactive" type="button" title="优先推塔 (C)">
          <img src="./assets/ui/skills/attack_turret.png" alt="推塔" />
          <span>推塔</span>
        </button>
        <button id="btn-attack-main" class="btn-attack-main hud-interactive" type="button" title="普攻英雄 (A / 空格)">
          <span id="attack-main-icon-wrap" class="attack-main-icon-wrap">${SVG_WR_SWORD}</span>
          <small>普攻</small>
          <span class="attack-key-badge">A</span>
        </button>
      </div>

      <!-- 阵亡复活倒计时 + 死亡回放（Death Recap） -->
      <div id="respawn-banner" class="respawn-banner hidden">
        <div class="respawn-card">
          <span>正在泉水复活（此时可打开商店买装）</span>
          <strong id="respawn-sec">8s</strong>
        </div>
        <div id="death-recap-panel" class="death-recap-panel hidden"></div>
      </div>

      <!-- 手游按住拖动 4 向智能信号轮盘（上进攻 / 下撤退 / 右正在路上 / 左请求协助） -->
      <div id="ping-wheel-overlay" class="ping-wheel-overlay hidden" aria-hidden="true">
        <div class="pw-ring">
          <div class="pw-center">信号</div>
          <div class="pw-petal top" data-pw="attack">
            <img src="./assets/ui/pings/attack.png" alt="进攻" />
            <span>进攻</span>
          </div>
          <div class="pw-petal right" data-pw="omw">
            <img src="./assets/ui/pings/omw.png" alt="正在路上" />
            <span>路上</span>
          </div>
          <div class="pw-petal bottom" data-pw="retreat">
            <img src="./assets/ui/pings/retreat.png" alt="撤退" />
            <span>撤退</span>
          </div>
          <div class="pw-petal left" data-pw="assist">
            <img src="./assets/ui/pings/assist.png" alt="协助" />
            <span>协助</span>
          </div>
        </div>
      </div>

      <!-- 水晶引爆高光闪屏 + 官方动态胜利/失败徽章过场 -->
      <div id="hud-cinematic-flash" class="hud-cinematic-flash" aria-hidden="true"></div>
      <div id="hud-cinematic-crest" class="hud-cinematic-crest hidden"></div>

      <!-- 胜利 / 失败结算浮层 -->
      <div id="match-end-overlay" class="match-end-overlay hidden"></div>
    `;

    // Cache DOM handles
    this.elBlueKills = this.container.querySelector('#hud-blue-kills')!;
    this.elRedKills = this.container.querySelector('#hud-red-kills')!;
    this.elTimer = this.container.querySelector('#hud-timer')!;
    this.elCs = this.container.querySelector('#hud-cs')!;
    this.elKdaMini = this.container.querySelector('#hud-kda-mini')!;
    this.elFps = this.container.querySelector('#hud-fps')!;
    this.elPingMs = this.container.querySelector('#hud-ping-ms')!;
    this.elQualityBtn = this.container.querySelector('#btn-quality')!;
    this.elMuteBtn = this.container.querySelector('#btn-mute')!;
    this.elAnnouncer = this.container.querySelector('#hud-announcer')!;
    this.elLaneGuide = this.container.querySelector('#hud-lane-guide')!;
    this.elAllyMonitors = this.container.querySelector('#hud-ally-monitors')!;
    this.elTargetBar = this.container.querySelector('#hud-target-bar')!;
    this.elAttackMainIconWrap = this.container.querySelector('#attack-main-icon-wrap')!;
    this.elScoreboardModal = this.container.querySelector('#hud-scoreboard-modal')!;
    this.elSettingsModal = this.container.querySelector('#hud-settings-modal')!;
    this.elExitModal = this.container.querySelector('#hud-exit-modal')!;
    this.elChatFeed = this.container.querySelector('#hud-chat-feed')!;
    this.elChatMenu = this.container.querySelector('#hud-chat-menu')!;
    this.elSurrenderCard = this.container.querySelector('#hud-surrender-card')!;
    this.elBuffStrip = this.container.querySelector('#hud-buff-strip')!;
    this.elRecallWrap = this.container.querySelector('#recall-progress-wrap')!;
    this.elRecallFill = this.container.querySelector('#recall-progress-fill')!;
    this.elRecallLabel = this.container.querySelector('#recall-progress-label')!;
    this.elCastWindupWrap = this.container.querySelector('#cast-windup-wrap')!;
    this.elCastWindupFill = this.container.querySelector('#cast-windup-fill')!;
    this.elCastWindupLabel = this.container.querySelector('#cast-windup-label')!;
    this.elVitalAvatar = this.container.querySelector('#vital-avatar')!;
    this.elVitalLvl = this.container.querySelector('#vital-lvl')!;
    this.elVitalHpFill = this.container.querySelector('#vital-hp-fill')!;
    this.elVitalHpText = this.container.querySelector('#vital-hp-text')!;
    this.elVitalResFill = this.container.querySelector('#vital-res-fill')!;
    this.elVitalResText = this.container.querySelector('#vital-res-text')!;
    this.elVitalXpFill = this.container.querySelector('#vital-xp-fill')!;
    this.elVitalStats = this.container.querySelector('#vital-stats')!;
    this.elVitalItems = this.container.querySelector('#vital-items')!;
    this.elPassiveBtn = this.container.querySelector('#vital-passive-btn')!;
    this.elPassiveImg = this.container.querySelector('#vital-passive-img')!;
    this.elShopBtn = this.container.querySelector('#btn-shop-toggle')!;
    this.elQuickBuyWrap = this.container.querySelector('#hud-quick-buy')!;
    this.elShopDrawer = this.container.querySelector('#shop-drawer')!;
    this.elShopGoldTag = this.container.querySelector('#shop-gold-tag')!;
    this.elPortraitLocks = this.container.querySelector('#hud-portrait-locks')!;
    this.elWardBtn = this.container.querySelector('#btn-ward')!;
    this.elWardCharges = this.container.querySelector('#ward-charge-badge')!;
    this.elWardCdMask = this.container.querySelector('#ward-cd-mask')!;
    this.elEnchantBtn = this.container.querySelector('#btn-enchant')!;
    this.elEnchantImg = this.container.querySelector('#enchant-icon-img')!;
    this.elEnchantCdMask = this.container.querySelector('#enchant-cd-mask')!;
    this.elEnchantLabel = this.container.querySelector('#enchant-key-badge')!;
    this.elHeraldBtn = this.container.querySelector('#btn-herald')!;
    this.elHeraldTimer = this.container.querySelector('#herald-timer-badge')!;
    this.elPingBar = this.container.querySelector('#hud-ping-bar')!;
    this.elMasteryBtn = this.container.querySelector('#btn-mastery')!;
    this.elPingWheel = this.container.querySelector('#ping-wheel-overlay')!;
    this.elRespawn = this.container.querySelector('#respawn-banner')!;
    this.elRespawnSec = this.container.querySelector('#respawn-sec')!;
    this.elDeathRecap = this.container.querySelector('#death-recap-panel')!;
    this.elCinematicFlash = this.container.querySelector('#hud-cinematic-flash')!;
    this.elCinematicCrest = this.container.querySelector('#hud-cinematic-crest')!;
    this.elMatchEnd = this.container.querySelector('#match-end-overlay')!;
    this.elMinimapWrap = this.container.querySelector('#hud-minimap-wrap')!;
    this.minimap = new MinimapOverlay(
      this.container.querySelector('#hud-minimap-canvas') as HTMLCanvasElement,
      {
        onPeekWorld: (x, z) => this.callbacks.onMinimapPeek(x, z),
        onPeekEnd: () => this.callbacks.onMinimapPeekEnd(),
      },
    );

    // Toggle 5v5 K/D/A Scoreboard modal with 0ms latency
    this.container.querySelector('#btn-scoreboard')!.addEventListener('click', () => {
      this.scoreboardOpen = !this.scoreboardOpen;
      this.elScoreboardModal.classList.toggle('hidden', !this.scoreboardOpen);
      if (this.scoreboardOpen && this.lastSnap) {
        this.renderScoreboardModal(this.lastSnap);
      }
      audioManager.playSfx('ui_click');
    });

    // Pre-build 6 tiny Wild Rift owned-item slots
    this.elVitalItems.innerHTML = Array.from({ length: 6 }, () => `<span class="vital-item-slot"></span>`).join('');

    // Bind official Recall & Warding Totem icons
    const recallImg = this.container.querySelector('#recall-icon-img') as HTMLImageElement;
    bindImageWithFallback(recallImg, getRecallIconCandidates());
    const wardImg = this.container.querySelector('#ward-icon-img') as HTMLImageElement;
    bindImageWithFallback(wardImg, getWardIconCandidates());

    // Dedicated minimap collapse button so dragging on the minimap smoothly pans camera!
    const collapseBtn = this.container.querySelector('#btn-minimap-collapse') as HTMLButtonElement;
    collapseBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    collapseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.minimapCollapsed = !this.minimapCollapsed;
      this.elMinimapWrap.classList.toggle('collapsed', this.minimapCollapsed);
      collapseBtn.textContent = this.minimapCollapsed ? '+' : '−';
      if (this.minimapCollapsed) this.callbacks.onMinimapPeekEnd();
      audioManager.playSfx('ui_click');
    });

    // Wire Warding Totem (饰品眼), Boot Enchant Active (附魔主动技), Summon Rift Herald (先锋之眼) & Quick Ping buttons
    // Multi-touch safe: fire on pointerdown with preventDefault() so tapping while moving NEVER cancels the left joystick!
    const bindInstantTouchAction = (btn: HTMLButtonElement, fn: () => void) => {
      btn.addEventListener(
        'pointerdown',
        (e: PointerEvent) => {
          e.preventDefault();
          e.stopPropagation();
          fn();
        },
        { passive: false },
      );
      btn.addEventListener('click', (e) => {
        if (e.detail === 0) {
          e.stopPropagation();
          fn();
        }
      });
    };
    bindInstantTouchAction(this.elWardBtn, () => this.callbacks.onPlaceWard());
    bindInstantTouchAction(this.elEnchantBtn, () => this.callbacks.onBootEnchant?.());
    bindInstantTouchAction(this.elHeraldBtn, () => this.callbacks.onSummonHerald?.());
    bindInstantTouchAction(this.elMasteryBtn, () => this.callbacks.onMasteryEmote?.());

    // Wild Rift Smart Ping: single tap sends button ping immediately; press & drag >18px opens 4-Way Ping Wheel!
    let wheelActive = false;
    let wheelStartX = 0;
    let wheelStartY = 0;
    let wheelSelected: PingKind | null = null;
    let wheelPointerId: number | null = null;
    let wheelFallbackKind: PingKind = 'attack';
    const setWheelHighlight = (dir: PingKind | null) => {
      wheelSelected = dir;
      this.elPingWheel.querySelectorAll<HTMLElement>('.pw-petal[data-pw]').forEach((el) => {
        el.classList.toggle('active', el.dataset.pw === dir);
      });
    };
    const openWheelAt = (cx: number, cy: number, initDir: PingKind | null) => {
      const clampedX = Math.max(96, Math.min(window.innerWidth - 96, cx));
      const clampedY = Math.max(96, Math.min(window.innerHeight - 96, cy));
      this.elPingWheel.style.left = `${clampedX}px`;
      this.elPingWheel.style.top = `${clampedY}px`;
      this.elPingWheel.classList.remove('hidden');
      setWheelHighlight(initDir);
    };
    const closeWheel = () => {
      wheelActive = false;
      wheelPointerId = null;
      this.elPingWheel.classList.add('hidden');
      setWheelHighlight(null);
    };

    this.container.querySelectorAll<HTMLButtonElement>('#hud-ping-bar .ping-btn[data-ping]').forEach((btn) => {
      btn.addEventListener(
        'pointerdown',
        (e) => {
          e.preventDefault();
          e.stopPropagation();
          wheelPointerId = e.pointerId;
          wheelStartX = e.clientX;
          wheelStartY = e.clientY;
          wheelFallbackKind = btn.dataset.ping as PingKind;
          wheelActive = false;
          wheelSelected = null;
          try {
            btn.setPointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
        },
        { passive: false },
      );
      btn.addEventListener('pointermove', (e) => {
        if (wheelPointerId !== e.pointerId) return;
        const dx = e.clientX - wheelStartX;
        const dy = e.clientY - wheelStartY;
        const dist = Math.hypot(dx, dy);
        if (!wheelActive && dist > 18) {
          wheelActive = true;
          openWheelAt(wheelStartX, wheelStartY, null);
        }
        if (wheelActive) {
          if (dist < 14) {
            setWheelHighlight(null);
          } else if (Math.abs(dy) >= Math.abs(dx)) {
            setWheelHighlight(dy < 0 ? 'attack' : 'retreat');
          } else {
            setWheelHighlight(dx > 0 ? 'omw' : 'assist');
          }
        }
      });
      const finishPing = (e: PointerEvent) => {
        if (wheelPointerId !== e.pointerId) return;
        const wasWheel = wheelActive;
        const chosen = wheelSelected;
        closeWheel();
        if (wasWheel) {
          if (chosen) this.callbacks.onPing(chosen);
        } else {
          this.callbacks.onPing(wheelFallbackKind);
        }
      };
      btn.addEventListener('pointerup', finishPing);
      btn.addEventListener('pointercancel', () => closeWheel());
      // Keep synthetic .click() working seamlessly for keyboard/accessibility/tests
      btn.addEventListener('click', (e) => {
        if (e.detail === 0) {
          e.stopPropagation();
          this.callbacks.onPing(btn.dataset.ping as PingKind);
        }
      });
    });

    // Show hero passive tooltip on tap
    this.elPassiveBtn.addEventListener('click', () => {
      if (!this.boundHeroId) return;
      const hero = getHeroConfig(this.boundHeroId);
      audioManager.playSfx('ui_click');
      this.showAnnouncement(`被动 · ${hero.passive.name}：${hero.passive.desc}`, 'gold');
    });

    // Wire TouchInputManager controls (including 3-button Wild Rift attack arc!)
    const cancelZone = this.container.querySelector('#cancel-cast-zone') as HTMLElement;
    this.touchInput.setCancelZoneElement(cancelZone);
    this.touchInput.bindAttackButton(this.container.querySelector('#btn-attack-main')!, 'hero');
    this.touchInput.bindAttackButton(this.container.querySelector('#btn-attack-minion')!, 'minion');
    this.touchInput.bindAttackButton(this.container.querySelector('#btn-attack-turret')!, 'turret');
    this.touchInput.bindRecallButton(this.container.querySelector('#btn-recall')!);

    for (const slot of ['D', 'F'] as SummonerSlot[]) {
      const btn = this.container.querySelector(`#btn-summoner-${slot}`) as HTMLElement;
      const icon = btn.querySelector(`[data-summoner-icon='${slot}']`) as HTMLImageElement;
      const cdMask = btn.querySelector(`[data-summoner-cd='${slot}']`) as HTMLElement;
      const chargePip = btn.querySelector(`[data-summoner-charge='${slot}']`) as HTMLElement;
      const dmgPill = btn.querySelector(`[data-summoner-dmg='${slot}']`) as HTMLElement;
      this.summonerButtons[slot] = { btn, icon, cdMask, chargePip, dmgPill, lastSpellId: '' };
      this.touchInput.bindSummonerButton(btn, slot);
    }

    for (const slot of ['Q', 'W', 'E', 'R'] as SkillSlot[]) {
      const btn = this.container.querySelector(`.skill-btn[data-slot='${slot}']`) as HTMLElement;
      const icon = btn.querySelector(`[data-skill-icon='${slot}']`) as HTMLImageElement;
      const cdMask = btn.querySelector(`[data-skill-cd='${slot}']`) as HTMLElement;
      const cdArc = btn.querySelector(`[data-skill-arc='${slot}']`) as SVGCircleElement | null;
      const stackBadge = btn.querySelector(`[data-skill-stack='${slot}']`) as HTMLElement;
      const costBadge = btn.querySelector(`[data-skill-cost='${slot}']`) as HTMLElement;
      const lvlBtn = btn.querySelector(`[data-skill-lvl='${slot}']`) as HTMLButtonElement;
      const rankRow = btn.querySelector(`[data-skill-ranks='${slot}']`) as HTMLElement;

      this.skillButtons[slot] = {
        btn,
        icon,
        cdMask,
        cdArc,
        stackBadge,
        costBadge,
        lvlBtn,
        rankRow,
        lastIconKey: '',
        lastRank: -1,
      };
      this.touchInput.bindSkillButton(btn, slot);

      lvlBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onUpgradeSkill(slot);
      });
    }

    // Wire top-right utility buttons (Safe Exit Confirmation prevents accidental mobile taps!)
    this.container.querySelector('#btn-back-select')!.addEventListener('click', () => {
      audioManager.playSfx('ui_click');
      this.elExitModal.classList.remove('hidden');
    });
    this.container.querySelector('#btn-cancel-exit')?.addEventListener('click', () => {
      audioManager.playSfx('ui_click');
      this.elExitModal.classList.add('hidden');
    });
    this.container.querySelector('#btn-confirm-exit')?.addEventListener('click', () => {
      audioManager.playSfx('ui_click');
      this.elExitModal.classList.add('hidden');
      this.callbacks.onReturnSelect();
    });

    // Wire Settings gear buttons (desktop top-right & mobile minimap-right IMG_9464/9465)
    const toggleSettings = (e: Event) => {
      e.stopPropagation();
      this.settingsOpen = !this.settingsOpen;
      this.elSettingsModal.classList.toggle('hidden', !this.settingsOpen);
      if (this.settingsOpen) this.renderSettingsModal();
      audioManager.playSfx('ui_click');
    };
    this.container.querySelector('#btn-settings')?.addEventListener('click', toggleSettings);
    this.container.querySelector('#btn-side-settings')?.addEventListener('click', toggleSettings);

    // Wire Poro Emote / Mastery bubble (IMG_9464/9465)
    const poroBtn = this.container.querySelector<HTMLButtonElement>('#btn-poro-emote');
    if (poroBtn) {
      bindInstantTouchAction(poroBtn, () => {
        poroBtn.classList.remove('pop');
        void poroBtn.offsetWidth;
        poroBtn.classList.add('pop');
        this.callbacks.onMasteryEmote?.();
        audioManager.playSfx('ui_click');
      });
    }

    // Wire Quick Tactical Chat popover
    this.container.querySelector('#btn-quick-chat')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.chatMenuOpen = !this.chatMenuOpen;
      this.elChatMenu.classList.toggle('hidden', !this.chatMenuOpen);
      audioManager.playSfx('ui_click');
    });
    this.elChatMenu.querySelectorAll<HTMLButtonElement>('.hud-chat-chip[data-chat]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const text = btn.dataset.chat ?? '';
        if (text) this.callbacks.onQuickChat(text);
        this.chatMenuOpen = false;
        this.elChatMenu.classList.add('hidden');
      });
    });
    const chatInput = this.elChatMenu.querySelector('#hud-chat-input') as HTMLInputElement | null;
    const sendChat = () => {
      const txt = chatInput?.value.trim() ?? '';
      if (!txt) return;
      this.callbacks.onQuickChat(txt);
      if (chatInput) chatInput.value = '';
      this.chatMenuOpen = false;
      this.elChatMenu.classList.add('hidden');
    };
    this.elChatMenu.querySelector('#btn-hud-chat-send')?.addEventListener('click', sendChat);
    chatInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') sendChat();
    });

    this.elQualityBtn.addEventListener('click', () => {
      const cur = (this.elQualityBtn.dataset.quality as QualityLevel) || 'medium';
      const next = QUALITY_ORDER[(QUALITY_ORDER.indexOf(cur) + 1) % QUALITY_ORDER.length];
      audioManager.playSfx('ui_click');
      this.callbacks.onQualityCycle(next);
    });

    this.elSideMuteBtn = this.container.querySelector<HTMLButtonElement>('#btn-side-mute');
    const syncMuteIcons = (muted: boolean) => {
      const svg = muted ? SVG_SOUND_OFF : SVG_SOUND_ON;
      this.elMuteBtn.innerHTML = svg;
      if (this.elSideMuteBtn) this.elSideMuteBtn.innerHTML = svg;
    };
    syncMuteIcons(audioManager.isMuted());
    audioManager.onMuteChange(syncMuteIcons);
    this.elMuteBtn.addEventListener('click', () => audioManager.toggleMute());
    this.elSideMuteBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      audioManager.toggleMute();
    });

    this.elShopBtn.addEventListener('click', () => {
      this.shopOpen = !this.shopOpen;
      this.elShopDrawer.classList.toggle('hidden', !this.shopOpen);
      if (this.shopOpen && this.lastSnap) {
        this.renderShopDrawer(this.lastSnap);
      }
      audioManager.playSfx('ui_click');
    });
  }

  private renderSettingsModal(): void {
    const s = loadPlayerProfile().settings;
    const canSurrender = (this.lastSnap?.elapsedSec ?? 0) >= 180;
    this.elSettingsModal.innerHTML = `
      <div class="hud-settings-card">
        <div class="sb-header">
          <span class="sb-vs">局内操控、音效与视角设置</span>
          <button id="btn-close-settings" class="sb-close" type="button">✕</button>
        </div>
        <div class="settings-grid">
          <div class="settings-row">
            <span>左手摇杆模式</span>
            <div class="select-pill-group">
              <button type="button" class="select-pill ${s.joystickMode === 'dynamic' ? 'active' : ''}" data-set-joy="dynamic">动态跟随</button>
              <button type="button" class="select-pill ${s.joystickMode === 'fixed' ? 'active' : ''}" data-set-joy="fixed">固定位置</button>
            </div>
          </div>
          <div class="settings-row">
            <span>摇杆灵敏度 <b>${Math.round(s.joystickSensitivity * 100)}%</b></span>
            <input id="set-joy-sens" type="range" min="70" max="140" value="${Math.round(s.joystickSensitivity * 100)}" />
          </div>
          <div class="settings-row">
            <span>背景音乐 (BGM) <b>${Math.round(s.bgmVolume * 100)}%</b></span>
            <input id="set-bgm-vol" type="range" min="0" max="100" value="${Math.round(s.bgmVolume * 100)}" />
          </div>
          <div class="settings-row">
            <span>局内音效与语音 <b>${Math.round(s.sfxVolume * 100)}%</b></span>
            <input id="set-sfx-vol" type="range" min="0" max="100" value="${Math.round(s.sfxVolume * 100)}" />
          </div>
          <div class="settings-row">
            <span>普攻锁敌优先</span>
            <div class="select-pill-group">
              <button type="button" class="select-pill ${s.targetPriority === 'low_hp' ? 'active' : ''}" data-set-prio="low_hp">绝对血量最少</button>
              <button type="button" class="select-pill ${s.targetPriority === 'nearest' ? 'active' : ''}" data-set-prio="nearest">距离最近</button>
            </div>
          </div>
          <div class="settings-row">
            <span>红方 180° 手游镜像视角</span>
            <div class="select-pill-group">
              <button type="button" class="select-pill ${s.redSideMirrorCamera ? 'active' : ''}" data-set-mirror="1">开启 (推荐)</button>
              <button type="button" class="select-pill ${!s.redSideMirrorCamera ? 'active' : ''}" data-set-mirror="0">经典原向</button>
            </div>
          </div>
          <div class="settings-row">
            <span>画面画质档位</span>
            <div class="select-pill-group">
              ${QUALITY_ORDER.map((q) => `<button type="button" class="select-pill ${(this.lastSnap?.quality ?? 'high') === q ? 'active' : ''}" data-set-qual="${q}">${QUALITY_LABEL[q]}</button>`).join('')}
            </div>
          </div>
          <div class="settings-row">
            <span>全局声音开关</span>
            <div class="select-pill-group">
              <button type="button" class="select-pill ${!audioManager.isMuted() ? 'active' : ''}" data-set-mute="0">开启声音</button>
              <button type="button" class="select-pill ${audioManager.isMuted() ? 'active' : ''}" data-set-mute="1">全部静音</button>
            </div>
          </div>
          <div class="settings-row">
            <span>局内 HUD 界面布局</span>
            <div class="select-pill-group">
              <button type="button" class="select-pill ${(s.hudLayoutMode ?? 'auto') === 'auto' ? 'active' : ''}" data-set-hud="auto">自动(推荐)</button>
              <button type="button" class="select-pill ${s.hudLayoutMode === 'mobile_minimal' ? 'active' : ''}" data-set-hud="mobile_minimal">手游极简</button>
              <button type="button" class="select-pill ${s.hudLayoutMode === 'desktop_classic' ? 'active' : ''}" data-set-hud="desktop_classic">端游经典</button>
            </div>
          </div>
        </div>
        <div class="settings-footer">
          <button id="btn-trigger-surrender" type="button" class="hex-btn ghost" ${canSurrender ? '' : 'title="开局 3 分钟后可用"'}>
            ${canSurrender ? '发起投降投票' : `发起投降 (${Math.max(0, Math.ceil(180 - (this.lastSnap?.elapsedSec ?? 0)))}s 后)`}
          </button>
          <button id="btn-done-settings" type="button" class="hex-btn primary">完成</button>
        </div>
      </div>
    `;

    const close = () => {
      this.settingsOpen = false;
      this.elSettingsModal.classList.add('hidden');
    };
    this.elSettingsModal.querySelector('#btn-close-settings')?.addEventListener('click', close);
    this.elSettingsModal.querySelector('#btn-done-settings')?.addEventListener('click', close);

    this.elSettingsModal.querySelectorAll<HTMLButtonElement>('[data-set-qual]').forEach((b) => {
      b.addEventListener('click', () => {
        const q = b.dataset.setQual as QualityLevel;
        audioManager.playSfx('ui_click');
        this.callbacks.onQualityCycle(q);
        this.renderSettingsModal();
      });
    });
    this.elSettingsModal.querySelectorAll<HTMLButtonElement>('[data-set-mute]').forEach((b) => {
      b.addEventListener('click', () => {
        audioManager.setMuted(b.dataset.setMute === '1');
        this.renderSettingsModal();
      });
    });

    this.elSettingsModal.querySelectorAll<HTMLButtonElement>('[data-set-joy]').forEach((b) => {
      b.addEventListener('click', () => {
        const next = updatePlayerSettings({ joystickMode: b.dataset.setJoy as 'dynamic' | 'fixed' }).settings;
        this.callbacks.onSettingsChange(next);
        this.renderSettingsModal();
      });
    });
    this.elSettingsModal.querySelectorAll<HTMLButtonElement>('[data-set-prio]').forEach((b) => {
      b.addEventListener('click', () => {
        const next = updatePlayerSettings({ targetPriority: b.dataset.setPrio as 'low_hp' | 'nearest' }).settings;
        this.callbacks.onSettingsChange(next);
        this.renderSettingsModal();
      });
    });
    this.elSettingsModal.querySelectorAll<HTMLButtonElement>('[data-set-mirror]').forEach((b) => {
      b.addEventListener('click', () => {
        const next = updatePlayerSettings({ redSideMirrorCamera: b.dataset.setMirror === '1' }).settings;
        this.callbacks.onSettingsChange(next);
        this.renderSettingsModal();
      });
    });
    this.elSettingsModal.querySelectorAll<HTMLButtonElement>('[data-set-hud]').forEach((b) => {
      b.addEventListener('click', () => {
        const next = updatePlayerSettings({ hudLayoutMode: b.dataset.setHud as HudLayoutMode }).settings;
        this.applyHudLayoutMode();
        this.callbacks.onSettingsChange(next);
        this.renderSettingsModal();
      });
    });
    this.elSettingsModal.querySelector('#set-joy-sens')?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value) / 100;
      const next = updatePlayerSettings({ joystickSensitivity: val }).settings;
      this.callbacks.onSettingsChange(next);
    });
    this.elSettingsModal.querySelector('#set-bgm-vol')?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value) / 100;
      const next = updatePlayerSettings({ bgmVolume: val }).settings;
      this.callbacks.onSettingsChange(next);
    });
    this.elSettingsModal.querySelector('#set-sfx-vol')?.addEventListener('input', (e) => {
      const val = Number((e.target as HTMLInputElement).value) / 100;
      const next = updatePlayerSettings({ sfxVolume: val }).settings;
      this.callbacks.onSettingsChange(next);
    });
    this.elSettingsModal.querySelector('#btn-trigger-surrender')?.addEventListener('click', () => {
      this.callbacks.onSurrenderVote(true);
      close();
    });
  }

  private renderShopDrawer(snap: HudSnapshot): void {
    const cats: ('all' | ItemCategory)[] = ['all', 'physical', 'magic', 'defense', 'boots'];
    const filtered =
      this.shopCategory === 'all'
        ? SHOP_ITEMS
        : SHOP_ITEMS.filter((it) => it.category === this.shopCategory);

    // Order recommended items first on 'all' tab
    const recSet = new Set(snap.recommendedItemIds);
    const itemsSorted = [...filtered].sort((a, b) => {
      const ra = recSet.has(a.id) ? 0 : 1;
      const rb = recSet.has(b.id) ? 0 : 1;
      if (this.shopCategory === 'all' && ra !== rb) return ra - rb;
      return a.tier === b.tier ? a.cost - b.cost : a.tier - b.tier;
    });

    const ownedHtml =
      snap.ownedItemIds.length > 0
        ? `<div class="shop-owned-bar">
            <span class="shop-owned-label">已购(点卖70%)</span>
            <div class="shop-owned-list">
              ${snap.ownedItemIds
                .map((id, idx) => {
                  const it = ITEM_BY_ID.get(id);
                  if (!it) return '';
                  const refund = getItemSellRefund(it);
                  return `<button type="button" class="shop-owned-slot" data-sell-idx="${idx}" title="点击出售 ${it.name} (+${refund}G)">
                    <img src="${it.localIconPath}" alt="${it.name}" />
                    <span>+${refund}</span>
                  </button>`;
                })
                .join('')}
            </div>
          </div>`
        : '';

    this.elShopDrawer.innerHTML = `
      <div class="shop-drawer-top">
        <div class="shop-fountain-notice ${snap.canUseShop ? 'ok' : 'locked'}">
          ${snap.canUseShop ? '泉水商店已开启 · 支持小件抵扣合成与 70% 卖装' : '需回城至己方泉水（或阵亡期间）购买/出售装备'}
        </div>
        <button type="button" class="shop-close-btn" id="btn-close-shop">✕</button>
      </div>
      <div class="shop-tabs">
        ${cats
          .map(
            (cat) =>
              `<button type="button" class="shop-tab ${this.shopCategory === cat ? 'active' : ''}" data-cat="${cat}">${ITEM_CATEGORY_LABELS[cat]}</button>`,
          )
          .join('')}
      </div>
      ${ownedHtml}
      <div class="shop-items-scroll">
        ${itemsSorted
          .map((item) => {
            const plan = resolveItemPurchase(item, snap.ownedItemIds);
            const canAfford = snap.canUseShop && snap.gold >= plan.effectiveCost && plan.finalSlotCount <= 6;
            const isSynth = plan.consumedIndices.length > 0;
            const isRec = recSet.has(item.id);
            return `
              <button type="button" class="shop-item-row ${canAfford ? '' : 'unaffordable'} ${isRec ? 'recommended' : ''}" data-buy-id="${item.id}">
                <img src="${item.localIconPath}" alt="${item.name}" />
                <div class="shop-item-info">
                  <div class="shop-item-name">
                    <span>${item.name}${isSynth ? '<em class="shop-synth-tag">合成</em>' : isRec ? '<em class="shop-rec-tag">推荐</em>' : ''}</span>
                    <span class="shop-item-cost">${plan.effectiveCost}G</span>
                  </div>
                  <div class="shop-item-stats">${item.shortStats}</div>
                </div>
              </button>`;
          })
          .join('')}
      </div>
    `;

    this.elShopDrawer.querySelector('#btn-close-shop')?.addEventListener('click', () => {
      this.shopOpen = false;
      this.elShopDrawer.classList.add('hidden');
      audioManager.playSfx('ui_click');
    });

    this.elShopDrawer.querySelectorAll<HTMLButtonElement>('.shop-tab[data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.shopCategory = btn.dataset.cat as 'all' | ItemCategory;
        audioManager.playSfx('ui_click');
        if (this.lastSnap) this.renderShopDrawer(this.lastSnap);
      });
    });

    this.elShopDrawer.querySelectorAll<HTMLButtonElement>('.shop-owned-slot[data-sell-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onSellItem(Number(btn.dataset.sellIdx));
      });
    });

    this.elShopDrawer.querySelectorAll<HTMLButtonElement>('.shop-item-row[data-buy-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const it = ITEM_BY_ID.get(btn.dataset.buyId!);
        if (it) this.callbacks.onBuyItem(it);
      });
    });
  }

  public syncHeroIcons(heroId: HeroId): void {
    if (this.boundHeroId === heroId) return;
    this.boundHeroId = heroId;
    this.lastPassiveReady = false;
    const hero = getHeroConfig(heroId);
    prefetchChampionMeta(hero);

    bindImageWithFallback(this.elVitalAvatar, getHeroAvatarCandidates(hero));
    bindImageWithFallback(this.elPassiveImg, getPassiveIconCandidates(hero, false));
    if (this.elAttackMainIconWrap) {
      this.elAttackMainIconWrap.innerHTML = hero.stats.isRanged ? SVG_WR_ARROW : SVG_WR_SWORD;
    }

    for (const slot of ['Q', 'W', 'E', 'R'] as SkillSlot[]) {
      this.skillButtons[slot].lastIconKey = '';
      bindImageWithFallback(this.skillButtons[slot].icon, getSkillIconCandidates(hero, slot));
    }
  }

  private hudCache = {
    blueKills: -1,
    redKills: -1,
    timer: '',
    cs: -1,
    gold: -1,
    canShop: false,
    quickBuyKey: '',
    shopKey: '',
    portraitKey: '',
    allyKey: '',
    targetKey: '',
    fps: -1,
    quality: '',
    level: -1,
    hpWidth: '',
    hpText: '',
    resClass: '',
    resWidth: '',
    resText: '',
    xpWidth: '',
    statsKey: '',
    itemsKey: '',
    recalling: false,
    recallWidth: '',
    buffKey: '',
    windupKey: '',
    recapKey: '',
    respawn: -1,
    minimapTick: 0,
  };

  public update(snap: HudSnapshot): void {
    this.lastSnap = snap;
    this.syncHeroIcons(snap.playerHeroId);
    const hero = getHeroConfig(snap.playerHeroId);
    const c = this.hudCache;

    // Wild Rift 1:1 Top-Left Ally Status Portraits beside Minimap (Persistent Pooled DOM — ZERO innerHTML!)
    const allies = snap.theme === 'mid' ? (snap.allyMonitors ?? []) : [];
    const allyKey = allies
      .map((a) => `${a.uid}:${Math.round(a.hpRatio * 20)}:${a.ultReady ? 1 : 0}:${a.alive ? 1 : 0}:${a.respawnSec}`)
      .join('|');
    if (allyKey !== c.allyKey) {
      c.allyKey = allyKey;
      if (allies.length === 0) {
        this.elAllyMonitors.classList.add('hidden');
        for (const node of this.allyMonitorPool.values()) node.slotEl.classList.add('hidden');
      } else {
        this.elAllyMonitors.classList.remove('hidden');
        const activeUids = new Set<string>();
        for (let i = 0; i < allies.length; i++) {
          const a = allies[i];
          activeUids.add(a.uid);
          const cfg = getHeroConfig(a.heroId);
          const av = getHeroAvatarCandidates(cfg)[0] ?? cfg.avatarPath;
          const pct = Math.max(0, Math.min(100, Math.round(a.hpRatio * 100)));
          let node = this.allyMonitorPool.get(a.uid);
          if (!node) {
            const slotEl = document.createElement('div');
            slotEl.className = 'ally-mon-slot';
            const avWrap = document.createElement('div');
            avWrap.className = 'ally-mon-av-wrap';
            const imgEl = document.createElement('img');
            imgEl.alt = cfg.name;
            imgEl.draggable = false;
            const respawnEl = document.createElement('span');
            respawnEl.className = 'ally-mon-respawn hidden';
            const ultEl = document.createElement('i');
            ultEl.className = 'ally-mon-ult';
            avWrap.append(imgEl, respawnEl, ultEl);
            const hpTrack = document.createElement('span');
            hpTrack.className = 'ally-mon-hp';
            const hpFillEl = document.createElement('i');
            hpTrack.appendChild(hpFillEl);
            slotEl.append(avWrap, hpTrack);
            this.elAllyMonitors.appendChild(slotEl);
            node = { slotEl, imgEl, respawnEl, ultEl, hpFillEl, lastSrc: '' };
            this.allyMonitorPool.set(a.uid, node);
          }
          node.slotEl.classList.remove('hidden');
          node.slotEl.classList.toggle('dead', !a.alive);
          node.slotEl.title = `${cfg.name}${a.ultReady ? ' · 大招就绪' : ''}`;
          if (node.lastSrc !== av) {
            node.lastSrc = av;
            node.imgEl.src = av;
          }
          const showRespawn = !a.alive && a.respawnSec > 0;
          node.respawnEl.classList.toggle('hidden', !showRespawn);
          if (showRespawn) {
            const rs = String(a.respawnSec);
            if (node.respawnEl.textContent !== rs) node.respawnEl.textContent = rs;
          }
          node.ultEl.classList.toggle('ready', a.ultReady && a.alive);
          node.hpFillEl.style.width = `${pct}%`;
        }
        for (const [uid, node] of this.allyMonitorPool.entries()) {
          if (!activeUids.has(uid)) node.slotEl.classList.add('hidden');
        }
      }
    }

    // Wild Rift 1:1 Top-Center Locked/Active Enemy Target Status Bar (Persistent Pooled DOM — ZERO innerHTML!)
    const tgt = snap.lockedTargetInfo ?? null;
    const tgtKey = tgt ? `${tgt.uid}:${tgt.hp}:${tgt.maxHp}:${tgt.shield}:${tgt.level}` : '';
    if (tgtKey !== c.targetKey) {
      c.targetKey = tgtKey;
      if (!tgt) {
        this.elTargetBar.classList.add('hidden');
      } else {
        if (!this.targetBarNodes) {
          this.elTargetBar.innerHTML = '';
          const avWrap = document.createElement('div');
          avWrap.className = 'wr-tgt-av-wrap';
          const avImg = document.createElement('img');
          avImg.draggable = false;
          const lvlEl = document.createElement('span');
          lvlEl.className = 'wr-tgt-lvl';
          avWrap.append(avImg, lvlEl);
          const barCol = document.createElement('div');
          barCol.className = 'wr-tgt-bar-col';
          const track = document.createElement('div');
          track.className = 'wr-tgt-track';
          const fillEl = document.createElement('div');
          fillEl.className = 'wr-tgt-fill';
          const shieldEl = document.createElement('div');
          shieldEl.className = 'wr-tgt-shield hidden';
          const hpTextEl = document.createElement('span');
          hpTextEl.className = 'wr-tgt-hp-text';
          track.append(fillEl, shieldEl, hpTextEl);
          barCol.appendChild(track);
          this.elTargetBar.append(avWrap, barCol);
          this.targetBarNodes = { avImg, lvlEl, fillEl, shieldEl, hpTextEl, lastSrc: '' };
        }
        this.elTargetBar.classList.remove('hidden');
        const tCfg = getHeroConfig(tgt.heroId);
        const tAv = getHeroAvatarCandidates(tCfg)[0] ?? tCfg.avatarPath;
        const hpPct = Math.max(0, Math.min(100, (tgt.hp / Math.max(1, tgt.maxHp)) * 100));
        const shieldPct = Math.max(0, Math.min(100 - hpPct, (tgt.shield / Math.max(1, tgt.maxHp)) * 100));
        const tn = this.targetBarNodes;
        if (tn.lastSrc !== tAv) {
          tn.lastSrc = tAv;
          tn.avImg.src = tAv;
          tn.avImg.alt = tgt.name;
        }
        const lvlStr = String(tgt.level);
        if (tn.lvlEl.textContent !== lvlStr) tn.lvlEl.textContent = lvlStr;
        tn.fillEl.style.width = `${hpPct.toFixed(1)}%`;
        if (shieldPct > 0.5) {
          tn.shieldEl.classList.remove('hidden');
          tn.shieldEl.style.left = `${hpPct.toFixed(1)}%`;
          tn.shieldEl.style.width = `${shieldPct.toFixed(1)}%`;
        } else {
          tn.shieldEl.classList.add('hidden');
        }
        const hpText = `${tgt.hp}/${tgt.maxHp}`;
        if (tn.hpTextEl.textContent !== hpText) tn.hpTextEl.textContent = hpText;
      }
    }

    // Passive empowered state icon
    if (snap.passiveReady !== this.lastPassiveReady) {
      this.lastPassiveReady = snap.passiveReady;
      this.elPassiveBtn.classList.toggle('ready', snap.passiveReady);
      bindImageWithFallback(this.elPassiveImg, getPassiveIconCandidates(hero, snap.passiveReady));
    }

    // Minimap update throttled cleanly at 10Hz inside MinimapOverlay with pre-baked feather vision stamp!
    if (!this.minimapCollapsed) {
      c.minimapTick = (c.minimapTick + 1) % 2;
      if (c.minimapTick === 1) {
        this.minimap.render(
          snap.theme,
          snap.minimapUnits,
          snap.laneGuideWaypoints,
          snap.visionSources,
          snap.minimapPings,
          snap.cameraFocus,
        );
      }
    }

    // Warding Totem (饰品眼) & 5v5 Team Tactical Ping Bar (both Summoner's Rift only; hidden in 1v1 ARAM)
    const showWard = snap.theme === 'mid';
    this.elWardBtn.classList.toggle('hidden', !showWard);
    this.elPingBar.classList.toggle('hidden', !showWard);
    if (showWard) {
      this.elWardBtn.classList.toggle('disabled', snap.wardCharges <= 0);
      const chStr = String(snap.wardCharges);
      if (this.elWardCharges.textContent !== chStr) this.elWardCharges.textContent = chStr;
      if (snap.wardCharges <= 0 && snap.wardCooldownRemaining > 0.1) {
        this.elWardCdMask.classList.remove('hidden');
        const cdStr = String(Math.ceil(snap.wardCooldownRemaining));
        if (this.elWardCdMask.textContent !== cdStr) this.elWardCdMask.textContent = cdStr;
      } else if (!this.elWardCdMask.classList.contains('hidden')) {
        this.elWardCdMask.classList.add('hidden');
      }
    }

    // Boot / Item Active Enchantment Button (中娅金身 / 水银饰带 / 火箭腰带)
    const enc = snap.enchant ?? null;
    this.elEnchantBtn.classList.toggle('hidden', !enc);
    if (enc) {
      if (this.elEnchantBtn.dataset.enchantId !== enc.id) {
        this.elEnchantBtn.dataset.enchantId = enc.id;
        this.elEnchantBtn.title = `${enc.name} (快捷键 1)`;
        this.elEnchantImg.src = enc.iconPath;
        this.elEnchantLabel.textContent = enc.id === 'stasis' ? '金身' : enc.id === 'quicksilver' ? '水银' : '腰带';
      }
      this.elEnchantBtn.classList.toggle('disabled', !enc.canCast);
      if (enc.cooldownRemaining > 0.05) {
        this.elEnchantCdMask.classList.remove('hidden');
        const cdStr = enc.cooldownRemaining >= 10 ? String(Math.ceil(enc.cooldownRemaining)) : enc.cooldownRemaining.toFixed(1);
        if (this.elEnchantCdMask.textContent !== cdStr) this.elEnchantCdMask.textContent = cdStr;
      } else if (!this.elEnchantCdMask.classList.contains('hidden')) {
        this.elEnchantCdMask.classList.add('hidden');
      }
    }

    // Eye of the Herald Summon Button (击杀峡谷先锋后出现，按 H 或点击召唤撞塔!)
    const showHerald = Boolean(snap.hasHeraldEye);
    this.elHeraldBtn.classList.toggle('hidden', !showHerald);
    if (showHerald) {
      const ht = `${snap.heraldEyeRemaining ?? 0}s`;
      if (this.elHeraldTimer.textContent !== ht) this.elHeraldTimer.textContent = ht;
    }

    // Wild Rift 1:1 Official Square Status Icon Tray (Persistent Pooled DOM — ZERO innerHTML mid-combat!)
    const statusList = snap.statusIcons ?? [];
    const buffKey = statusList
      .map((it) => `${it.id}:${it.iconPath}:${it.badgeText ?? ''}:${Math.round((it.cooldownRatio ?? 0) * 20)}:${it.accent ?? ''}`)
      .join('|');
    if (buffKey !== c.buffKey) {
      c.buffKey = buffKey;
      const activeIds = new Set<string>();
      for (let i = 0; i < statusList.length; i++) {
        const item = statusList[i];
        activeIds.add(item.id);
        let node = this.buffTilePool.get(item.id);
        if (!node) {
          const btnEl = document.createElement('button');
          btnEl.type = 'button';
          btnEl.dataset.statusId = item.id;
          const imgEl = document.createElement('img');
          imgEl.draggable = false;
          const veilEl = document.createElement('span');
          veilEl.className = 'status-cd-veil hidden';
          const badgeEl = document.createElement('span');
          badgeEl.className = 'status-badge hidden';
          btnEl.append(imgEl, veilEl, badgeEl);
          const created = {
            btnEl,
            imgEl,
            veilEl,
            badgeEl,
            lastSrc: '',
            lastClass: '',
            title: item.title,
            desc: item.desc,
            accent: item.accent ?? '',
          };
          const showTip = () => {
            audioManager.playSfx('ui_click');
            this.showAnnouncement(
              `${created.title}：${created.desc}`,
              created.accent === 'elder' || created.accent === 'baron' ? 'gold' : 'blue',
            );
          };
          btnEl.addEventListener(
            'pointerdown',
            (ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              showTip();
            },
            { passive: false },
          );
          btnEl.addEventListener('click', (ev) => {
            if (ev.detail === 0) {
              ev.stopPropagation();
              showTip();
            }
          });
          this.elBuffStrip.appendChild(btnEl);
          node = created;
          this.buffTilePool.set(item.id, node);
        }
        node.title = item.title;
        node.desc = item.desc;
        node.accent = item.accent ?? '';
        const cls = `status-icon-tile kind-${item.kind} hud-interactive${item.accent ? ` accent-${item.accent}` : ''}`;
        if (node.lastClass !== cls) {
          node.lastClass = cls;
          node.btnEl.className = cls;
        } else {
          node.btnEl.classList.remove('hidden');
        }
        node.btnEl.title = `${item.title}：${item.desc}`;
        if (node.lastSrc !== item.iconPath) {
          node.lastSrc = item.iconPath;
          node.imgEl.src = item.iconPath;
          node.imgEl.alt = item.title;
        }
        const cdPct = item.cooldownRatio ? Math.max(0, Math.min(100, Math.round(item.cooldownRatio * 100))) : 0;
        if (cdPct > 0) {
          node.veilEl.classList.remove('hidden');
          node.veilEl.style.height = `${cdPct}%`;
        } else {
          node.veilEl.classList.add('hidden');
        }
        if (item.badgeText) {
          node.badgeEl.classList.remove('hidden');
          if (node.badgeEl.textContent !== item.badgeText) node.badgeEl.textContent = item.badgeText;
        } else {
          node.badgeEl.classList.add('hidden');
        }
      }
      for (const [id, node] of this.buffTilePool.entries()) {
        if (!activeIds.has(id)) node.btnEl.classList.add('hidden');
      }
    }

    // Lane guidance HUD pill while marching from Fountain to assigned lane or Jungle
    const guideText = snap.laneGuideActive
      ? snap.playerRole === 'roam'
        ? '➤ 前往【野区】刷蓝/红 Buff 控龙 · 已为你装备惩戒（泉水加速中）'
        : `➤ 前往【${ROLE_META[snap.playerRole]?.label ?? LANE_LABELS[snap.playerLane].name}】对线 · 跟随地面金色箭头指引（泉水加速中）`
      : '';
    if (this.elLaneGuide.textContent !== guideText) {
      this.elLaneGuide.textContent = guideText;
      this.elLaneGuide.classList.toggle('hidden', !snap.laneGuideActive);
    }

    // Live 5v5 K/D/A Scoreboard Modal (only updated when opened)
    if (this.scoreboardOpen) {
      this.renderScoreboardModal(snap);
    }

    if (snap.blueKills !== c.blueKills) {
      c.blueKills = snap.blueKills;
      this.elBlueKills.textContent = String(snap.blueKills);
    }
    if (snap.redKills !== c.redKills) {
      c.redKills = snap.redKills;
      this.elRedKills.textContent = String(snap.redKills);
    }
    const m = Math.floor(snap.elapsedSec / 60);
    const s = Math.floor(snap.elapsedSec % 60);
    const timerStr = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    if (timerStr !== c.timer) {
      c.timer = timerStr;
      this.elTimer.textContent = timerStr;
    }
    const kdaMiniStr = `${snap.playerKills}/${snap.playerDeaths}/${snap.playerAssists}`;
    if (this.elKdaMini.textContent !== kdaMiniStr) {
      this.elKdaMini.textContent = kdaMiniStr;
    }
    if (snap.cs !== c.cs) {
      c.cs = snap.cs;
      this.elCs.textContent = `${snap.cs}兵`;
    }
    if (snap.gold !== c.gold) {
      c.gold = snap.gold;
      this.elShopGoldTag.textContent = String(snap.gold);
    }

    // 1:1 IMG_9464 / 9465 / 9466 Dual-State Quick-Buy Card:
    // - Inside Fountain (canUseShop): expanded card with icon + price badge + item name + green stats (+150 生命) + gold glow if affordable
    // - Outside Fountain (in lane): collapsed 40x40 compact icon preview only (0 viewport clutter!)
    const displayQuickIds = snap.recommendedItemIds.filter((id) => ITEM_BY_ID.has(id)).slice(0, snap.canUseShop ? 2 : 1);
    const affordableQuickIds = snap.canUseShop
      ? displayQuickIds.filter((id) => {
          const it = ITEM_BY_ID.get(id);
          if (!it) return false;
          const plan = resolveItemPurchase(it, snap.ownedItemIds);
          return snap.gold >= plan.effectiveCost && plan.finalSlotCount <= 6;
        })
      : [];

    const canBuyGlow = snap.canUseShop && affordableQuickIds.length > 0;
    if (canBuyGlow !== c.canShop) {
      c.canShop = canBuyGlow;
      this.elShopBtn.classList.toggle('can-buy', canBuyGlow);
    }
    this.elShopBtn.classList.toggle('outside-fountain', !snap.canUseShop);
    this.elQuickBuyWrap.classList.toggle('in-fountain', snap.canUseShop);
    this.elQuickBuyWrap.classList.toggle('in-lane', !snap.canUseShop);

    const qbKey = `${snap.canUseShop}|${Math.floor(snap.gold / 10)}|${displayQuickIds.join(',')}|${snap.ownedItemIds.join(',')}`;
    if (qbKey !== c.quickBuyKey) {
      c.quickBuyKey = qbKey;
      const activeQuick = new Set<string>();
      for (const id of displayQuickIds) {
        const it = ITEM_BY_ID.get(id);
        if (!it) continue;
        activeQuick.add(id);
        const plan = resolveItemPurchase(it, snap.ownedItemIds);
        const affordable = snap.canUseShop && snap.gold >= plan.effectiveCost && plan.finalSlotCount <= 6;
        let node = this.quickBuyPool.get(id);
        if (!node) {
          const btnEl = document.createElement('button');
          btnEl.type = 'button';
          btnEl.className = 'quick-buy-pill wr27-qb-card';
          const iconBox = document.createElement('div');
          iconBox.className = 'wr27-qb-ico-box';
          const imgEl = document.createElement('img');
          imgEl.src = it.localIconPath;
          imgEl.alt = it.name;
          imgEl.draggable = false;
          const costEl = document.createElement('small');
          costEl.className = 'wr27-qb-price-pip';
          iconBox.append(imgEl, costEl);
          const metaEl = document.createElement('div');
          metaEl.className = 'qb-meta wr27-qb-meta';
          const nameEl = document.createElement('b');
          nameEl.textContent = it.name;
          const statsEl = document.createElement('span');
          statsEl.className = 'wr27-qb-stats';
          statsEl.textContent = it.shortStats.split('·')[0]?.trim() || it.shortStats;
          metaEl.append(nameEl, statsEl);
          btnEl.append(iconBox, metaEl);
          const created = { btnEl, imgEl, nameEl, statsEl, costEl, itemRef: it };
          const onQuickTap = () => {
            if (this.lastSnap?.canUseShop) {
              this.callbacks.onBuyItem(created.itemRef);
            } else {
              this.shopOpen = !this.shopOpen;
              this.elShopDrawer.classList.toggle('hidden', !this.shopOpen);
              if (this.shopOpen && this.lastSnap) this.renderShopDrawer(this.lastSnap);
              audioManager.playSfx('ui_click');
            }
          };
          btnEl.addEventListener(
            'pointerdown',
            (ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              onQuickTap();
            },
            { passive: false },
          );
          btnEl.addEventListener('click', (ev) => {
            if (ev.detail === 0) {
              ev.stopPropagation();
              onQuickTap();
            }
          });
          this.elQuickBuyWrap.appendChild(btnEl);
          node = created;
          this.quickBuyPool.set(id, node);
        }
        node.itemRef = it;
        node.btnEl.classList.remove('hidden');
        node.btnEl.classList.toggle('expanded', snap.canUseShop);
        node.btnEl.classList.toggle('compact', !snap.canUseShop);
        node.btnEl.classList.toggle('affordable', affordable);
        node.btnEl.title = snap.canUseShop
          ? `一键${plan.consumedIndices.length > 0 ? '合成' : '购买'} ${it.name} (${plan.effectiveCost}G)`
          : `推荐下件出装：${it.name} (${plan.effectiveCost}G) · 回城泉水后可秒买`;
        const costTxt = `${plan.effectiveCost}`;
        if (node.costEl.textContent !== costTxt) node.costEl.textContent = costTxt;
      }
      for (const [id, node] of this.quickBuyPool.entries()) {
        if (!activeQuick.has(id)) node.btnEl.classList.add('hidden');
      }
    }

    // Refresh open Shop Drawer whenever gold, fountain state, or owned items change
    if (this.shopOpen) {
      const sKey = `${snap.canUseShop}|${Math.floor(snap.gold / 25)}|${snap.ownedItemIds.join(',')}|${this.shopCategory}`;
      if (sKey !== c.shopKey) {
        c.shopKey = sKey;
        this.renderShopDrawer(snap);
      }
    }

    // Wild Rift Enemy Champion Portrait Lock Column (Persistent Pooled DOM — never breaks touch target!)
    const pKey = snap.nearbyEnemyPortraits
      .map((p) => `${p.uid}:${Math.round(p.hpRatio * 20)}:${p.locked ? 1 : 0}`)
      .join('|');
    if (pKey !== c.portraitKey) {
      c.portraitKey = pKey;
      const activePortraits = new Set<string>();
      for (const ep of snap.nearbyEnemyPortraits) {
        activePortraits.add(ep.uid);
        const cfg = getHeroConfig(ep.heroId);
        const avatarSrc = getHeroAvatarCandidates(cfg)[0] ?? cfg.avatarPath;
        let node = this.portraitLockPool.get(ep.uid);
        if (!node) {
          const btnEl = document.createElement('button');
          btnEl.type = 'button';
          btnEl.className = 'portrait-lock-btn';
          const imgEl = document.createElement('img');
          imgEl.alt = ep.name;
          imgEl.draggable = false;
          const track = document.createElement('span');
          track.className = 'portrait-hp-track';
          const hpFillEl = document.createElement('i');
          track.appendChild(hpFillEl);
          const lockTagEl = document.createElement('em');
          lockTagEl.className = 'portrait-lock-tag hidden';
          lockTagEl.textContent = '锁定';
          btnEl.append(imgEl, track, lockTagEl);
          const created = { btnEl, imgEl, hpFillEl, lockTagEl, lastSrc: '', uid: ep.uid };
          btnEl.addEventListener(
            'pointerdown',
            (ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              this.callbacks.onToggleTargetLock(created.uid);
            },
            { passive: false },
          );
          btnEl.addEventListener('click', (ev) => {
            if (ev.detail === 0) {
              ev.stopPropagation();
              this.callbacks.onToggleTargetLock(created.uid);
            }
          });
          this.elPortraitLocks.appendChild(btnEl);
          node = created;
          this.portraitLockPool.set(ep.uid, node);
        }
        node.btnEl.classList.remove('hidden');
        node.btnEl.classList.toggle('locked', ep.locked);
        node.btnEl.title = `${ep.locked ? '取消锁定' : '锁定攻击'} ${ep.name}`;
        if (node.lastSrc !== avatarSrc) {
          node.lastSrc = avatarSrc;
          node.imgEl.src = avatarSrc;
        }
        node.hpFillEl.style.width = `${(ep.hpRatio * 100).toFixed(0)}%`;
        node.lockTagEl.classList.toggle('hidden', !ep.locked);
      }
      for (const [uid, node] of this.portraitLockPool.entries()) {
        if (!activePortraits.has(uid)) node.btnEl.classList.add('hidden');
      }
    }

    if (snap.fps !== c.fps) {
      c.fps = snap.fps;
      this.elFps.textContent = String(snap.fps);
    }
    if (snap.quality !== c.quality) {
      c.quality = snap.quality;
      this.elQualityBtn.dataset.quality = snap.quality;
      this.elQualityBtn.textContent = `画质:${QUALITY_LABEL[snap.quality]}`;
    }

    // Vitals (strictly dirty-checked)
    if (snap.level !== c.level) {
      c.level = snap.level;
      this.elVitalLvl.textContent = String(snap.level);
    }
    const hpPct = Math.max(0, Math.min(100, (snap.hp / Math.max(1, snap.maxHp)) * 100));
    const hpWidth = `${hpPct.toFixed(1)}%`;
    if (hpWidth !== c.hpWidth) {
      c.hpWidth = hpWidth;
      this.elVitalHpFill.style.width = hpWidth;
    }
    const hpText =
      snap.shield > 0 ? `${snap.hp} (+${snap.shield}) / ${snap.maxHp}` : `${snap.hp} / ${snap.maxHp}`;
    if (hpText !== c.hpText) {
      c.hpText = hpText;
      this.elVitalHpText.textContent = hpText;
    }

    const resCls = `vital-fill-res ${snap.resourceType}`;
    if (resCls !== c.resClass) {
      c.resClass = resCls;
      this.elVitalResFill.className = resCls;
    }
    const resPct =
      snap.maxResource > 0 ? Math.max(0, Math.min(100, (snap.resource / snap.maxResource) * 100)) : 0;
    const resWidth = `${resPct.toFixed(1)}%`;
    if (resWidth !== c.resWidth) {
      c.resWidth = resWidth;
      this.elVitalResFill.style.width = resWidth;
    }
    const resText = snap.maxResource > 0 ? `${snap.resource}/${snap.maxResource}` : '';
    if (resText !== c.resText) {
      c.resText = resText;
      this.elVitalResText.textContent = resText;
    }

    const xpWidth = `${Math.max(0, Math.min(100, snap.xpRatio * 100)).toFixed(0)}%`;
    if (xpWidth !== c.xpWidth) {
      c.xpWidth = xpWidth;
      this.elVitalXpFill.style.width = xpWidth;
    }

    const critPct = Math.round((snap.critChance ?? 0) * 100);
    const hasteVal = Math.round(snap.abilityHaste ?? 0);
    const statsKey = `${snap.ad}|${snap.ap}|${snap.armor}|${critPct}|${hasteVal}`;
    if (statsKey !== c.statsKey) {
      c.statsKey = statsKey;
      const extraChip =
        critPct > 0
          ? `<span class="vital-stat-chip crit" title="暴击率">暴${critPct}%</span>`
          : hasteVal > 0
            ? `<span class="vital-stat-chip haste" title="技能急速">急${hasteVal}</span>`
            : '';
      this.elVitalStats.innerHTML = `
        <span class="vital-stat-chip" title="攻击力"><img src="./assets/ui/stats/ad.png" alt="AD" />${snap.ad}</span>
        <span class="vital-stat-chip" title="法术强度"><img src="./assets/ui/stats/ap.png" alt="AP" />${snap.ap}</span>
        <span class="vital-stat-chip" title="护甲"><img src="./assets/ui/stats/armor.png" alt="甲" />${snap.armor}</span>
        ${extraChip}
      `;
    }

    const itemsKey = snap.ownedItemIds.join(',');
    if (itemsKey !== c.itemsKey) {
      c.itemsKey = itemsKey;
      const slots = this.elVitalItems.children;
      for (let i = 0; i < slots.length; i++) {
        const slotEl = slots[i] as HTMLElement;
        const itemId = snap.ownedItemIds[i];
        slotEl.innerHTML = '';
        if (itemId) {
          const item = ITEM_BY_ID.get(itemId);
          if (item) {
            const img = document.createElement('img');
            img.alt = item.name;
            bindImageWithFallback(img, getItemIconCandidates(item));
            slotEl.appendChild(img);
          }
        }
      }
    }

    // Recall bar (bottom-center independent channel indicator)
    if (snap.recalling !== c.recalling) {
      c.recalling = snap.recalling;
      this.elRecallWrap.classList.toggle('hidden', !snap.recalling);
    }
    if (snap.recalling) {
      const rw = `${(snap.recallProgress * 100).toFixed(0)}%`;
      const remSec = Math.max(0.1, (1 - snap.recallProgress) * RECALL_DURATION).toFixed(1);
      const rKey = `${rw}_${remSec}`;
      if (rKey !== c.recallWidth) {
        c.recallWidth = rKey;
        this.elRecallFill.style.width = rw;
        this.elRecallLabel.textContent = `回城中 ${remSec}s`;
      }
    }

    // Cast Windup / Channel Progress Bar (Wild Rift iconic ultimate/hook windup bar!)
    const cw = snap.castWindup ?? null;
    const cwKey = cw ? `${cw.label}|${Math.round(cw.progress * 100)}` : '';
    if (cwKey !== c.windupKey) {
      c.windupKey = cwKey;
      this.elCastWindupWrap.classList.toggle('hidden', !cw);
      if (cw) {
        this.elCastWindupFill.style.width = `${Math.round(cw.progress * 100)}%`;
        this.elCastWindupLabel.textContent = cw.label;
      }
    }

    // Official Summoner Spells (D: Smite/Ignite/Heal, F: Flash)
    for (const slot of ['D', 'F'] as SummonerSlot[]) {
      const st = snap.summoners[slot];
      const ui = this.summonerButtons[slot];
      if (ui.lastSpellId !== st.id) {
        ui.lastSpellId = st.id;
        ui.btn.dataset.spell = st.id;
        ui.btn.title = `${st.name} (${slot})`;
        bindImageWithFallback(ui.icon, getSummonerIconCandidates(st.id));
      }
      const isSmite = st.id === 'smite';
      ui.chargePip.classList.toggle('hidden', !isSmite);
      ui.dmgPill.classList.toggle('hidden', !isSmite);
      if (isSmite) {
        const ch = st.cooldownRemaining > 0.05 ? '0' : '1';
        if (ui.chargePip.textContent !== ch) ui.chargePip.textContent = ch;
        const dmgStr = String(snap.smiteDamage ?? 600);
        if (ui.dmgPill.textContent !== dmgStr) ui.dmgPill.textContent = dmgStr;
      }
      ui.btn.classList.toggle('disabled', !st.canCast);
      if (st.cooldownRemaining > 0.05) {
        ui.cdMask.classList.remove('hidden');
        const cdStr =
          st.cooldownRemaining >= 10
            ? String(Math.ceil(st.cooldownRemaining))
            : st.cooldownRemaining.toFixed(1);
        if (ui.cdMask.textContent !== cdStr) ui.cdMask.textContent = cdStr;
      } else if (!ui.cdMask.classList.contains('hidden')) {
        ui.cdMask.classList.add('hidden');
      }
    }

    // Skills (authentic Wild Rift Rank-0 locked state, rank pips, & pulsing official Riot upgrade button!)
    for (const slot of ['Q', 'W', 'E', 'R'] as SkillSlot[]) {
      const st = snap.skills[slot];
      const ui = this.skillButtons[slot];
      const unlearned = st.rank <= 0;
      ui.btn.classList.toggle('unlearned', unlearned);
      ui.btn.classList.toggle('recast', st.recastActive);
      ui.btn.classList.toggle('disabled', unlearned || (!st.canCast && !st.isPassive));

      if (ui.lastRank !== st.rank) {
        ui.lastRank = st.rank;
        const maxDots = slot === 'R' ? 3 : 4;
        ui.rankRow.innerHTML = Array.from(
          { length: maxDots },
          (_, i) => `<i class="skill-rank-dot ${i < st.rank ? 'filled' : ''}"></i>`,
        ).join('');
      }

      const desiredIconKey = st.dynamicIconPath ?? 'base';
      if (ui.lastIconKey !== desiredIconKey) {
        ui.lastIconKey = desiredIconKey;
        if (st.dynamicIconPath) {
          bindImageWithFallback(ui.icon, [st.dynamicIconPath, ...getSkillIconCandidates(hero, slot)]);
        } else {
          bindImageWithFallback(ui.icon, getSkillIconCandidates(hero, slot));
        }
      }

      if (unlearned) {
        ui.cdMask.classList.remove('hidden');
        const lockLabel = slot === 'R' ? 'Lv.5' : '未学';
        if (ui.cdMask.textContent !== lockLabel) ui.cdMask.textContent = lockLabel;
        ui.cdArc?.parentElement?.classList.add('hidden');
      } else if (st.cooldownRemaining > 0.05) {
        ui.cdMask.classList.remove('hidden');
        const cdStr =
          st.cooldownRemaining >= 10
            ? String(Math.ceil(st.cooldownRemaining))
            : st.cooldownRemaining.toFixed(1);
        if (ui.cdMask.textContent !== cdStr) ui.cdMask.textContent = cdStr;
        if (ui.cdArc) {
          const ratio = Math.max(0, Math.min(1, st.cooldownRemaining / Math.max(0.1, st.cooldownTotal)));
          ui.cdArc.parentElement?.classList.remove('hidden');
          ui.cdArc.style.strokeDashoffset = (125.66 * (1 - ratio)).toFixed(1);
        }
      } else {
        if (!ui.cdMask.classList.contains('hidden')) {
          ui.cdMask.classList.add('hidden');
        }
        ui.cdArc?.parentElement?.classList.add('hidden');
      }

      const tag = st.recastActive ? st.recastLabel : st.badgeText;
      if (tag && !unlearned) {
        ui.stackBadge.classList.remove('hidden');
        if (ui.stackBadge.textContent !== tag) ui.stackBadge.textContent = tag;
      } else if (!ui.stackBadge.classList.contains('hidden')) {
        ui.stackBadge.classList.add('hidden');
      }

      const costStr = !unlearned && st.cost > 0 ? String(st.cost) : st.isPassive ? '被动' : '';
      if (ui.costBadge.textContent !== costStr) ui.costBadge.textContent = costStr;
      ui.lvlBtn.classList.toggle('hidden', !st.canLevelUp);
    }

    // Live Ping Latency pill in multiplayer matches
    if (snap.isMultiplayer && typeof snap.netPingMs === 'number') {
      this.elPingMs.classList.remove('hidden');
      const ms = Math.round(snap.netPingMs);
      const pingTxt = `${ms}ms`;
      if (this.elPingMs.textContent !== pingTxt) this.elPingMs.textContent = pingTxt;
      this.elPingMs.classList.toggle('good', ms < 65);
      this.elPingMs.classList.toggle('warn', ms >= 65 && ms < 130);
      this.elPingMs.classList.toggle('bad', ms >= 130);
    } else if (!this.elPingMs.classList.contains('hidden')) {
      this.elPingMs.classList.add('hidden');
    }

    // Live Quick Tactical Chat bubbles (auto-fade after 7s)
    const nowMs = Date.now();
    const recentChats = (snap.quickChats ?? []).filter((m) => nowMs - m.timestamp < 7500);
    const chatSig = recentChats.map((m) => m.id).join(',');
    if (chatSig !== this.lastChatSig) {
      this.lastChatSig = chatSig;
      this.elChatFeed.innerHTML = recentChats
        .map(
          (m) => `
          <div class="hud-chat-bubble ${m.team === snap.localTeam ? 'ally' : 'enemy'}">
            <b>${m.senderName}:</b> ${m.text}
          </div>`,
        )
        .join('');
    }

    // Surrender vote card (only shown to voting team)
    const sv = snap.surrenderVote;
    const showSv = Boolean(sv && sv.active && sv.team === snap.localTeam);
    const svSig = showSv && sv ? `${sv.yesCount}:${sv.noCount}:${Math.ceil(sv.remainingSec)}:${sv.localVoted}` : '';
    if (svSig !== this.lastSurrenderSig) {
      this.lastSurrenderSig = svSig;
      this.elSurrenderCard.classList.toggle('hidden', !showSv);
      if (showSv && sv) {
        this.elSurrenderCard.innerHTML = `
          <div class="sv-head"><strong>投降投票 (${sv.yesCount}/${sv.needed})</strong><span>${Math.ceil(sv.remainingSec)}s</span></div>
          <div class="sv-actions">
            ${
              sv.localVoted
                ? '<span class="sv-voted">你已投票，等待队友回应...</span>'
                : '<button id="btn-sv-yes" type="button" class="hex-btn primary">同意</button><button id="btn-sv-no" type="button" class="hex-btn ghost">拒绝</button>'
            }
          </div>`;
        this.elSurrenderCard.querySelector('#btn-sv-yes')?.addEventListener('click', () => this.callbacks.onSurrenderVote(true));
        this.elSurrenderCard.querySelector('#btn-sv-no')?.addEventListener('click', () => this.callbacks.onSurrenderVote(false));
      }
    }

    // Respawn countdown + Wild Rift Death Recap Breakdown Panel
    const dr = snap.respawnRemaining > 0 ? (snap.deathRecap ?? null) : null;
    const recapKey = dr
      ? `${dr.totalDamage}|${dr.killerName}|${dr.sources.map((x) => `${x.name}:${x.total}`).join(',')}`
      : '';
    if (snap.respawnRemaining !== c.respawn || recapKey !== c.recapKey) {
      c.respawn = snap.respawnRemaining;
      c.recapKey = recapKey;
      this.elRespawn.classList.toggle('hidden', snap.respawnRemaining <= 0);
      if (snap.respawnRemaining > 0) {
        this.elRespawnSec.textContent = `${snap.respawnRemaining}s`;
        if (dr && dr.totalDamage > 0) {
          this.elDeathRecap.classList.remove('hidden');
          const rowsHtml = dr.sources
            .slice(0, 4)
            .map((src) => {
              const av = src.heroId
                ? (getHeroAvatarCandidates(getHeroConfig(src.heroId))[0] ?? getHeroConfig(src.heroId).avatarPath)
                : './assets/ui/buffs/baron.png';
              const parts: string[] = [];
              if (src.physical > 0) parts.push(`<em class="dr-t-phys">物 ${src.physical}</em>`);
              if (src.magic > 0) parts.push(`<em class="dr-t-magic">法 ${src.magic}</em>`);
              if (src.trueDmg > 0) parts.push(`<em class="dr-t-true">真 ${src.trueDmg}</em>`);
              return `
                <div class="dr-source-row">
                  <img class="dr-source-av" src="${av}" alt="${src.name}" />
                  <div class="dr-source-meta">
                    <div class="dr-source-top">
                      <b>${src.name}</b>
                      <span>${src.total}</span>
                    </div>
                    <div class="dr-source-chips">${parts.join('')}</div>
                  </div>
                </div>`;
            })
            .join('');
          this.elDeathRecap.innerHTML = `
            <div class="dr-head">
              <strong>死亡回放</strong>
              <span>击杀者：<b>${dr.killerName}</b> · 总承伤 <em>${dr.totalDamage}</em></span>
            </div>
            <div class="dr-bar" title="物理 ${dr.physicalPct}% / 魔法 ${dr.magicPct}% / 真实 ${dr.truePct}%">
              <i class="dr-seg phys" style="width:${dr.physicalPct}%"></i>
              <i class="dr-seg magic" style="width:${dr.magicPct}%"></i>
              <i class="dr-seg true" style="width:${dr.truePct}%"></i>
            </div>
            <div class="dr-legend">
              <span class="dr-t-phys">物理 ${dr.physicalPct}%</span>
              <span class="dr-t-magic">魔法 ${dr.magicPct}%</span>
              <span class="dr-t-true">真实 ${dr.truePct}%</span>
            </div>
            <div class="dr-sources">${rowsHtml}</div>
          `;
        } else {
          this.elDeathRecap.classList.add('hidden');
        }
      } else {
        this.elDeathRecap.classList.add('hidden');
      }
    }
  }

  private renderScoreboardModal(snap: HudSnapshot): void {
    const blues = snap.scoreboard.filter((e) => e.team === 'blue');
    const reds = snap.scoreboard.filter((e) => e.team === 'red');
    const renderRow = (entry: ScoreboardEntry) => {
      const cfg = getHeroConfig(entry.heroId);
      const role = ROLE_META[entry.role];
      const avatarSrc = getHeroAvatarCandidates(cfg)[0] ?? cfg.avatarPath;
      const botTag = entry.isOfflineBot ? ' · AI托管' : '';
      return `
        <div class="sb-row ${entry.team} ${entry.isPlayer ? 'self' : ''} ${entry.alive ? '' : 'dead'}">
          <span class="sb-role" title="${role?.label ?? '中路'}"><img src="${role?.iconPath ?? './assets/ui/lobby/pos_middle.png'}" alt="${role?.short ?? '中'}" /></span>
          <img class="sb-avatar" src="${avatarSrc}" alt="${cfg.name}" />
          <div class="sb-names">
            <b>${cfg.name}${entry.isPlayer ? ' (你)' : ''}</b>
            <small>Lv.${entry.level} · ${entry.displayName}${botTag}</small>
          </div>
          <span class="sb-kda" title="击杀/阵亡/助攻">${entry.kills}/${entry.deaths}/${entry.assists}</span>
          <span class="sb-cs">${entry.cs}兵</span>
          <span class="sb-gold">${entry.gold}G</span>
        </div>`;
    };

    const blueLabel = snap.localTeam === 'blue' ? `蓝方我队 (${snap.blueKills})` : `蓝方敌队 (${snap.blueKills})`;
    const redLabel = snap.localTeam === 'red' ? `红方我队 (${snap.redKills})` : `红方敌队 (${snap.redKills})`;
    const renderDragons = (elems: ('infernal' | 'mountain' | 'ocean' | 'ice')[] | undefined, soul: 'infernal' | 'mountain' | 'ocean' | 'ice' | null | undefined) => {
      if (!elems || elems.length === 0) return '<span class="sb-drake-empty">无亚龙</span>';
      const pips = elems
        .map((el) => `<span class="sb-drake-pip el-${el}" title="${DRAGON_ELEM_META[el].name}">${DRAGON_ELEM_META[el].short}</span>`)
        .join('');
      const soulHtml = soul ? `<span class="sb-soul-tag el-${soul}">${DRAGON_ELEM_META[soul].soul}</span>` : '';
      return `${pips}${soulHtml}`;
    };
    const nextEl = snap.nextDragonElement ?? 'infernal';

    this.elScoreboardModal.innerHTML = `
      <div class="sb-header">
        <span class="sb-team-title blue">${blueLabel}</span>
        <span class="sb-vs">实时战绩 · 下一条：${DRAGON_ELEM_META[nextEl].name}</span>
        <span class="sb-team-title red">${redLabel}</span>
        <button id="btn-close-sb" class="sb-close" type="button">✕</button>
      </div>
      ${
        snap.theme === 'mid'
          ? `<div class="sb-drake-strip">
              <div class="sb-drake-side blue">${renderDragons(snap.blueDragonElements, snap.blueSoul)}</div>
              <div class="sb-drake-side red">${renderDragons(snap.redDragonElements, snap.redSoul)}</div>
            </div>`
          : ''
      }
      <div class="sb-cols">
        <div class="sb-col">${blues.map(renderRow).join('')}</div>
        <div class="sb-col">${reds.map(renderRow).join('')}</div>
      </div>
    `;
    this.elScoreboardModal.querySelector('#btn-close-sb')?.addEventListener('click', () => {
      this.scoreboardOpen = false;
      this.elScoreboardModal.classList.add('hidden');
    });
  }

  public showAnnouncement(text: string, tone: 'gold' | 'blue' | 'red' = 'gold', iconPath?: string): void {
    if (iconPath) {
      this.elAnnouncer.innerHTML = `<img class="hud-announcer-icon" src="${iconPath}" alt="" /><span>${text}</span>`;
    } else {
      this.elAnnouncer.textContent = text;
    }
    this.elAnnouncer.className = `hud-announcer show ${tone}`;
    if (this.announceTimer !== null) window.clearTimeout(this.announceTimer);
    this.announceTimer = window.setTimeout(() => {
      this.elAnnouncer.classList.remove('show');
    }, 3400);
  }

  public verifyPreviewEogStage(stage: 'crest' | 'levelup' | 'scoreboard', winner: Team = 'blue'): boolean {
    const snap = this.lastSnap;
    const sampleProg: MatchProgressionResult = {
      prevLevel: 1,
      newLevel: 2,
      leveledUp: true,
      xpBefore: 18,
      xpAfter: 11,
      xpGained: 93,
      xpPct: 68.08,
      heroId: snap?.playerHeroId ?? 'garen',
      champScoreBefore: 0,
      champScoreGained: 30,
      blueMotesBefore: 546,
      blueMotesGained: 26,
      riftPathBefore: 28,
      riftPathAfter: 46,
    };
    this.container.classList.remove('hidden');
    this.elMatchEnd.classList.add('hidden');
    this.elCinematicCrest.classList.add('hidden');
    if (stage === 'crest') {
      this.showNexusAnimatedCrest(winner, snap?.theme ?? 'mid', snap?.localTeam ?? 'blue', () => {}, sampleProg);
      return true;
    }
    if (stage === 'levelup') {
      this.showLevelUpCelebration(2, () => {});
      return true;
    }
    this.pendingProgression = sampleProg;
    this.pendingProgressionConsumed = false;
    if (snap) {
      this.showMatchEnd(winner, snap, true);
      return true;
    }
    return false;
  }

  public showMatchEnd(winner: Team, snap: HudSnapshot, isVerifyPreview = false): void {
    const isWin = winner === snap.localTeam;
    const isFullRift = snap.theme === 'mid';
    const me = snap.scoreboard.find((e) => e.isPlayer);

    // Ensure progression is calculated once per match
    const prog =
      !this.pendingProgressionConsumed && this.pendingProgression
        ? this.pendingProgression
        : applyMatchProgression(isWin, snap.playerHeroId, snap.playerKills, snap.playerAssists);
    this.pendingProgression = prog;
    this.pendingProgressionConsumed = true;

    if (me && !isVerifyPreview) {
      appendMatchHistory({
        id: `${Date.now()}_${snap.playerHeroId}`,
        timestamp: Date.now(),
        mapTheme: snap.theme,
        heroId: snap.playerHeroId,
        role: snap.playerRole,
        team: snap.localTeam,
        won: isWin,
        kills: snap.playerKills,
        deaths: snap.playerDeaths,
        assists: snap.playerAssists,
        cs: snap.cs,
        gold: snap.gold,
        damageDealt: me.damageDealt,
        durationSec: Math.round(snap.elapsedSec),
        mvpBadge: me.mvpBadge,
        isMultiplayer: Boolean(snap.isMultiplayer),
      });
    }

    this.eogViewMode = 'items';
    this.eogLikes.clear();
    this.eogLikedSet.clear();
    for (const e of snap.scoreboard) {
      this.eogLikes.set(e.uid, e.isPlayer ? 0 : e.mvpBadge ? 2 : 1);
    }

    const ROLE_ORDER: RoleSlotId[] = ['top', 'roam', 'mid', 'bot_adc', 'bot_sup'];
    const sortByRole = (arr: ScoreboardEntry[]) =>
      [...arr].sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
    const blues = sortByRole(snap.scoreboard.filter((e) => e.team === 'blue'));
    const reds = sortByRole(snap.scoreboard.filter((e) => e.team === 'red'));
    const maxDmg = Math.max(100, ...snap.scoreboard.map((e) => e.damageDealt));
    const flashIcon = getSummonerIconCandidates('flash')[0] ?? './assets/ui/skills/summoner_flash.png';
    const durM = String(Math.floor(snap.elapsedSec / 60)).padStart(2, '0');
    const durS = String(Math.floor(snap.elapsedSec % 60)).padStart(2, '0');
    let showLevelToast = prog.leveledUp;

    const buildRowHtml = (entry: ScoreboardEntry | undefined, side: 'blue' | 'red') => {
      if (!entry) return `<div class="wr27-eog-row empty ${side}"></div>`;
      const cfg = getHeroConfig(entry.heroId);
      const av = getHeroAvatarCandidates(cfg)[0] ?? cfg.avatarPath;
      const secSum = getSummonerIconCandidates(entry.secondarySummoner ?? 'ignite')[0] ?? './assets/ui/skills/summoner_ignite.png';
      const rating = entry.scoreRating ?? 7.2;
      const grade = rating >= 10.5 ? 'S' : rating >= 8.2 ? 'A' : 'B';
      const likeCount = this.eogLikes.get(entry.uid) ?? 0;
      const liked = this.eogLikedSet.has(entry.uid);
      const dmgPct = Math.min(100, Math.round((entry.damageDealt / maxDmg) * 100));

      const itemsHtml = Array.from({ length: 6 }, (_, idx) => {
        const iid = entry.ownedItemIds[idx];
        const item = iid ? ITEM_BY_ID.get(iid) : undefined;
        return item
          ? `<span class="wr27-eog-item"><img src="${item.localIconPath}" alt="${item.name}" title="${item.name}" /></span>`
          : `<span class="wr27-eog-item empty"></span>`;
      }).join('');

      const medalHtml = entry.mvpBadge
        ? `<span class="wr27-eog-medal ${entry.mvpBadge.toLowerCase()}">${entry.mvpBadge}</span>`
        : '';

      const likeHtml =
        side === 'blue' && !entry.isPlayer
          ? `<button type="button" class="wr27-eog-like-btn ${liked ? 'liked' : ''}" data-eog-like="${entry.uid}" title="给队友点赞">👍${likeCount > 0 ? `<em>${likeCount}</em>` : ''}</button>`
          : `<span class="wr27-eog-like-spacer"></span>`;

      const detailBlock =
        this.eogViewMode === 'items'
          ? `<div class="wr27-eog-items-row">
               <img class="wr27-eog-sum" src="${flashIcon}" alt="闪现" />
               ${itemsHtml}
             </div>`
          : `<div class="wr27-eog-stats-bars">
               <div class="wr27-eog-bar-track"><i class="${side}" style="width:${dmgPct}%"></i></div>
               <small>伤害 ${entry.damageDealt} · 承伤 ${entry.damageTaken} · 推塔 ${entry.turretDamage}</small>
             </div>`;

      return `
        <div class="wr27-eog-row ${side} ${entry.isPlayer ? 'self' : ''}">
          ${side === 'blue' ? likeHtml : ''}
          <div class="wr27-eog-av-wrap">
            <img class="wr27-eog-av" src="${av}" alt="${cfg.name}" />
            ${entry.mvpBadge ? `<i class="wr27-eog-av-crown"></i>` : ''}
          </div>
          <div class="wr27-eog-name-col">
            <b class="${entry.isPlayer ? 'self' : side}">${entry.displayName}</b>
            <div class="wr27-eog-badges">
              <span class="wr27-grade-pip g-${grade.toLowerCase()}">${grade}</span>
              ${entry.kills >= 5 ? '<span class="wr27-mini-ach" title="输出担当">⚔</span>' : ''}
              ${entry.assists >= 6 ? '<span class="wr27-mini-ach" title="团战先锋">🛡</span>' : ''}
              ${entry.turretDamage >= 800 ? '<span class="wr27-mini-ach" title="推塔专家">🏰</span>' : ''}
            </div>
          </div>
          <div class="wr27-eog-combat-col">
            <div class="wr27-eog-kda-top">
              <img class="wr27-eog-sum" src="${secSum}" alt="" />
              <span class="wr27-eog-kda">${entry.kills} / ${entry.deaths} / ${entry.assists}</span>
              <span class="wr27-eog-gold ${side}">${entry.gold.toLocaleString()}</span>
            </div>
            ${detailBlock}
          </div>
          <div class="wr27-eog-medal-col">${medalHtml}</div>
        </div>`;
    };

    const renderFullEog = () => {
      const rowCount = Math.max(blues.length, reds.length, 1);
      const rowsHtml = Array.from({ length: rowCount }, (_, i) => {
        const b = blues[i];
        const r = reds[i];
        const role: RoleSlotId = b?.role ?? r?.role ?? ROLE_ORDER[i % ROLE_ORDER.length];
        return `
          <div class="wr27-eog-pair-row">
            ${buildRowHtml(b, 'blue')}
            <div class="wr27-eog-spine-cell" title="${ROLE_META[role]?.label ?? ''}">
              <img src="${WR_ROLE_ICON_PATH[role]}" alt="${role}" />
            </div>
            ${buildRowHtml(r, 'red')}
          </div>`;
      }).join('');

      this.elMatchEnd.innerHTML = `
        <div class="wr27-eog3-root ${isWin ? 'victory' : 'defeat'} hud-interactive">
          <!-- 顶部全屏通栏：模式+时长 | 蓝方总击杀 · 胜利/失败 · 红方总击杀 | 4 功能图标 -->
          <header class="wr27-eog3-topbar">
            <div class="wr27-eog3-mode-meta">
              <strong>${isFullRift ? '玩家 VS 玩家' : '极地大乱斗'}</strong>
              <small>${isFullRift ? '召唤师峡谷' : '嚎哭深渊'} · ${durM}:${durS}</small>
            </div>
            <div class="wr27-eog3-score-center">
              <span class="wr27-eog3-kills blue">${snap.blueKills}</span>
              <div class="wr27-eog3-verdict ${isWin ? 'victory' : 'defeat'}">
                <i class="wr27-eog3-slash" aria-hidden="true"></i>
                <h1>${isWin ? '胜 利' : '失 败'}</h1>
              </div>
              <span class="wr27-eog3-kills red">${snap.redKills}</span>
            </div>
            <div class="wr27-eog3-top-actions">
              <button id="btn-export-eog-png" type="button" class="wr27-eog3-ico-btn" title="保存高清战绩图 PNG">⬆</button>
              <button id="btn-eog-report-tip" type="button" class="wr27-eog3-ico-btn" title="对局反馈">⚠</button>
              <button id="btn-eog-add-all" type="button" class="wr27-eog3-ico-btn" title="添加队友好友">👤+</button>
              <button id="btn-eog-like-all" type="button" class="wr27-eog3-ico-btn" title="一键全队点赞">👍</button>
            </div>
          </header>

          <!-- 列头图标栏 -->
          <div class="wr27-eog3-colheads">
            <div class="wr27-eog3-ch blue">
              <span class="wr27-ch-bar blue"></span>
              <span>⚔</span><span>☠</span><span>✊</span><span class="gold-ic">🪙</span>
            </div>
            <div class="wr27-eog3-ch-gap"></div>
            <div class="wr27-eog3-ch red">
              <span class="wr27-ch-bar red"></span>
              <span>⚔</span><span>☠</span><span>✊</span><span class="gold-ic">🪙</span>
            </div>
          </div>

          <!-- 10 人 5V5 双栏对位战绩表 + 中轴 5 分路图标 -->
          <section class="wr27-eog3-table">${rowsHtml}</section>

          ${
            showLevelToast
              ? `<div class="wr27-eog3-lvl-toast" id="wr27-eog3-lvl-toast">
                   <div class="wr27-eog3-toast-ico">${WR_BLUE_MOTE_SVG}</div>
                   <div class="wr27-eog3-toast-txt">
                     <strong>恭喜升至等级 ${prog.newLevel}！</strong>
                     <small>获得了新物品蓝色晶石 +${prog.blueMotesGained}！</small>
                   </div>
                 </div>`
              : ''
          }

          <!-- 底栏：左下 [切换出装/伤害数据] [导出战绩卡] [英雄分数] | 右下 [返回大厅] [再来一场] -->
          <footer class="wr27-eog3-bottombar">
            <div class="wr27-eog3-bot-left">
              <button id="btn-eog-toggle-view" type="button" class="wr27-eog3-tool-btn ${this.eogViewMode === 'stats' ? 'active' : ''}" title="切换 6 格成装 / 伤害承伤数据视图">📊</button>
              <button id="btn-eog-save-card" type="button" class="wr27-eog3-tool-btn" title="导出高清 PNG 战绩卡">🎬</button>
              <div class="wr27-eog3-score-pill">
                <span class="wr27-eog3-sp-ico">🛡</span>
                <div>
                  <small>英雄分数</small>
                  <b>${prog.champScoreBefore + prog.champScoreGained} <em>(+${prog.champScoreGained})</em></b>
                </div>
              </div>
            </div>

            <div class="wr27-eog3-bot-right">
              <button id="btn-end-select" type="button" class="wr27-eog3-home-btn" title="返回大厅">
                <svg viewBox="0 0 22 22" width="18" height="18" fill="currentColor"><path d="M11 3L3 10h2.5v8h4.2v-5h2.6v5h4.2v-8H19L11 3z"/></svg>
              </button>
              <button id="btn-end-again" type="button" class="wr27-eog3-again-btn">${snap.isMultiplayer ? '回房再来' : '再来一场'}</button>
            </div>
          </footer>
        </div>
      `;

      // Bind interactive row likes
      this.elMatchEnd.querySelectorAll<HTMLButtonElement>('[data-eog-like]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const uid = btn.dataset.eogLike;
          if (!uid || this.eogLikedSet.has(uid)) return;
          this.eogLikedSet.add(uid);
          this.eogLikes.set(uid, (this.eogLikes.get(uid) ?? 0) + 1);
          audioManager.playSfx('lockin_click');
          renderFullEog();
        });
      });

      this.elMatchEnd.querySelector('#btn-eog-like-all')?.addEventListener('click', () => {
        for (const e of blues) {
          if (!e.isPlayer && !this.eogLikedSet.has(e.uid)) {
            this.eogLikedSet.add(e.uid);
            this.eogLikes.set(e.uid, (this.eogLikes.get(e.uid) ?? 0) + 1);
          }
        }
        audioManager.playSfx('lockin_click');
        renderFullEog();
      });

      this.elMatchEnd.querySelector('#btn-eog-toggle-view')?.addEventListener('click', () => {
        this.eogViewMode = this.eogViewMode === 'items' ? 'stats' : 'items';
        audioManager.playSfx('ui_click');
        renderFullEog();
      });

      this.elMatchEnd.querySelector('#wr27-eog3-lvl-toast')?.addEventListener('click', () => {
        showLevelToast = false;
        renderFullEog();
      });

      const doExport = () => this.exportMatchCardPng(winner, snap);
      this.elMatchEnd.querySelector('#btn-export-eog-png')?.addEventListener('click', doExport);
      this.elMatchEnd.querySelector('#btn-eog-save-card')?.addEventListener('click', doExport);

      this.elMatchEnd.querySelector('#btn-end-again')?.addEventListener('click', () => {
        this.elMatchEnd.classList.add('hidden');
        this.callbacks.onPlayAgain();
      });
      this.elMatchEnd.querySelector('#btn-end-select')?.addEventListener('click', () => {
        this.elMatchEnd.classList.add('hidden');
        this.callbacks.onReturnSelect();
      });
    };

    this.elCinematicCrest.classList.add('hidden');
    this.elCinematicCrest.innerHTML = '';
    this.elMatchEnd.classList.remove('hidden');
    renderFullEog();
  }

  /** Renders a crisp 960x540 PNG Match Summary Card to download/share in friend group chats */
  private exportMatchCardPng(winner: Team, snap: HudSnapshot): void {
    const c = document.createElement('canvas');
    c.width = 960;
    c.height = 540;
    const ctx = c.getContext('2d');
    if (!ctx) return;

    const isWin = winner === snap.localTeam;
    const grad = ctx.createLinearGradient(0, 0, 960, 540);
    grad.addColorStop(0, '#091428');
    grad.addColorStop(0.5, isWin ? '#0d2638' : '#2a1019');
    grad.addColorStop(1, '#050c18');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 960, 540);

    ctx.strokeStyle = isWin ? '#0ac8b9' : '#f43f5e';
    ctx.lineWidth = 4;
    ctx.strokeRect(18, 18, 924, 504);

    ctx.fillStyle = isWin ? '#0ac8b9' : '#fb7185';
    ctx.font = 'bold 40px system-ui, sans-serif';
    ctx.fillText(isWin ? 'VICTORY · 召唤师峡谷胜利' : 'DEFEAT · 召唤师峡谷战报', 42, 74);

    ctx.fillStyle = '#c8aa6e';
    ctx.font = 'bold 24px system-ui, sans-serif';
    ctx.fillText(`比分 ${snap.blueKills} : ${snap.redKills}   |   用时 ${Math.floor(snap.elapsedSec / 60)}分${Math.floor(snap.elapsedSec % 60)}秒`, 42, 112);

    const drawCol = (rows: ScoreboardEntry[], x0: number, title: string, accent: string) => {
      ctx.fillStyle = accent;
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.fillText(title, x0, 152);
      rows.forEach((r, idx) => {
        const y = 172 + idx * 62;
        ctx.fillStyle = r.isPlayer ? 'rgba(200, 170, 110, 0.22)' : 'rgba(255,255,255,0.05)';
        ctx.fillRect(x0, y, 424, 52);
        ctx.fillStyle = '#f0e6d2';
        ctx.font = 'bold 16px system-ui, sans-serif';
        const tag = r.mvpBadge ? ` [${r.mvpBadge}]` : '';
        ctx.fillText(`${r.displayName} (${getHeroConfig(r.heroId).name})${tag}`, x0 + 12, y + 22);
        ctx.fillStyle = '#93a8bf';
        ctx.font = '14px system-ui, sans-serif';
        ctx.fillText(`KDA ${r.kills}/${r.deaths}/${r.assists}  ·  输出 ${r.damageDealt}  ·  经济 ${r.gold}G`, x0 + 12, y + 42);
      });
    };

    drawCol(snap.scoreboard.filter((e) => e.team === 'blue'), 42, `蓝方 (${snap.blueKills})`, '#38bdf8');
    drawCol(snap.scoreboard.filter((e) => e.team === 'red'), 494, `红方 (${snap.redKills})`, '#fb7185');

    ctx.fillStyle = '#64748b';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText('召唤师峡谷 · 5V5 好友开黑 3D MOBA', 42, 504);

    const a = document.createElement('a');
    a.download = `rift_match_${Date.now()}.png`;
    a.href = c.toDataURL('image/png');
    a.click();
    this.showAnnouncement('战绩卡片 PNG 已保存，快发群里炫耀吧！', 'gold');
  }
}
