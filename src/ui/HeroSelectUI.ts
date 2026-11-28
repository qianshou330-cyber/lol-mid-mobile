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
import { KEYSTONE_LIST, getRecommendedKeystone } from '../config/keystones';
import {
  loadPlayerProfile,
  updatePlayerNickname,
  updatePlayerSettings,
  type LobbyBgThemeId,
} from '../config/playerProfile';
import { getWildRiftProfile } from '../config/wildriftMeta';
import { HERO_LIST, getHeroConfig } from '../heroes/heroRegistry';
import { buildInviteLink, resolveRelayUrl, roomClient } from '../net/RoomClient';
import type { FriendRoomMode, MatchLaunchPayload, RoomStateSnapshot } from '../net/protocol';
import type { HeroId, SkillSlot } from '../types/hero';
import type {
  ItemCategory,
  KeystoneId,
  LaneId,
  MapTheme,
  QualityLevel,
  RoleSlotId,
  SecondarySummonerId,
  TeamRosterSlot,
} from '../types/game';
import { ChampionStage3D } from './ChampionStage3D';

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
  localPlayerUid?: string;
  netRole?: 'offline' | 'host' | 'guest';
  roomCode?: string;
}

type ClientPhase = 'home' | 'room' | 'matching' | 'match_found' | 'role_select' | 'draft' | 'online_room' | 'online_draft';
type HomeDrawer = 'none' | 'mode' | 'champions' | 'armory' | 'friends' | 'history' | 'nickname';

const ALL_ROLES: RoleSlotId[] = ['top', 'roam', 'mid', 'bot_adc', 'bot_sup'];

const SVG_SOUND_ON = `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 7.5h3.5l4-3.5v12l-4-3.5H3z" fill="currentColor"/><path d="M13.5 6.8a4.5 4.5 0 0 1 0 6.4M15.8 4.6a7.6 7.6 0 0 1 0 10.8" stroke-linecap="round"/></svg>`;
const SVG_SOUND_OFF = `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 7.5h3.5l4-3.5v12l-4-3.5H3z" fill="currentColor"/><path d="M13.5 7.5l4 5m0-5l-4 5" stroke-linecap="round"/></svg>`;
const SVG_VIDEO_THEME = `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2.2" y="4.2" width="15.6" height="11.6" rx="1.6"/><polygon points="8.3,7.3 13.4,10 8.3,12.7" fill="currentColor" stroke="none"/></svg>`;

export interface LobbyBgThemeMeta {
  id: LobbyBgThemeId;
  label: string;
  shortLabel: string;
  sub: string;
  kicker: string;
  videoPath: string | null;
  posterPath: string | null;
  objectPos: string;
}

/** Official Riot 2021 Coven animated event videos (universe.communitydragon.org/events/2021/coven/) */
const LOBBY_BG_THEMES: LobbyBgThemeMeta[] = [
  {
    id: 'coven_all',
    label: '魔女降临 · 全员',
    shortLabel: '魔女全员',
    sub: '2021 魔女全员动态主视觉',
    kicker: 'LEAGUE OF LEGENDS · COVEN 2021',
    videoPath: './assets/video/coven/coven_all.mp4',
    posterPath: './assets/video/coven/coven_all_poster.jpg',
    objectPos: 'center 28%',
  },
  {
    id: 'coven_ahri',
    label: '魔女 · 阿狸',
    shortLabel: '魔女阿狸',
    sub: '九尾妖狐 · 暗紫灵球动态',
    kicker: 'COVEN AHRI · 2021',
    videoPath: './assets/video/coven/coven_ahri.mp4',
    posterPath: './assets/video/coven/coven_ahri_poster.jpg',
    objectPos: '54% 24%',
  },
  {
    id: 'coven_ashe',
    label: '魔女 · 艾希',
    shortLabel: '魔女艾希',
    sub: '寒冰射手 · 星环魔弓动态',
    kicker: 'COVEN ASHE · 2021',
    videoPath: './assets/video/coven/coven_ashe.mp4',
    posterPath: './assets/video/coven/coven_ashe_poster.jpg',
    objectPos: '52% 24%',
  },
  {
    id: 'coven_malphite',
    label: '古神 · 墨菲特',
    shortLabel: '古神墨菲特',
    sub: '熔岩巨兽 · 月蚀古神动态',
    kicker: 'OLD GOD MALPHITE · 2021',
    videoPath: './assets/video/coven/coven_malphite.mp4',
    posterPath: './assets/video/coven/coven_malphite_poster.jpg',
    objectPos: '46% 30%',
  },
  {
    id: 'coven_evelynn',
    label: '魔女 · 伊芙琳',
    shortLabel: '魔女伊芙琳',
    sub: '痛苦之拥 · 猩红魔雾动态',
    kicker: 'COVEN EVELYNN · 2021',
    videoPath: './assets/video/coven/coven_evelynn.mp4',
    posterPath: './assets/video/coven/coven_evelynn_poster.jpg',
    objectPos: '50% 24%',
  },
  {
    id: 'coven_cassiopeia',
    label: '魔女 · 卡西奥佩娅',
    shortLabel: '魔女蛇女',
    sub: '魔蛇之拥 · 石化王冠动态',
    kicker: 'COVEN CASSIOPEIA · 2021',
    videoPath: './assets/video/coven/coven_cassiopeia.mp4',
    posterPath: './assets/video/coven/coven_cassiopeia_poster.jpg',
    objectPos: '56% 24%',
  },
  {
    id: 'coven_warwick',
    label: '古神 · 沃里克',
    shortLabel: '古神狼人',
    sub: '祖安怒兽 · 猩红林影动态',
    kicker: 'OLD GOD WARWICK · 2021',
    videoPath: './assets/video/coven/coven_warwick.mp4',
    posterPath: './assets/video/coven/coven_warwick_poster.jpg',
    objectPos: '56% 34%',
  },
  {
    id: 'classic_rift',
    label: '召唤师峡谷 · 经典',
    shortLabel: '经典峡谷',
    sub: '原版手绘峡谷全景与海克斯微光',
    kicker: 'LEAGUE OF LEGENDS · WILD RIFT',
    videoPath: null,
    posterPath: null,
    objectPos: 'center 42%',
  },
];

function getLobbyBgThemeMeta(id: LobbyBgThemeId): LobbyBgThemeMeta {
  return LOBBY_BG_THEMES.find((t) => t.id === id) ?? LOBBY_BG_THEMES[0];
}

/** SVG polyline tactical paths in 0..100 normalized Rift minimap coordinates */
/** Calibrated to official pos_map_south.png (512x288) isometric Summoner's Rift island */
const ROLE_ISO_ANCHORS: Record<RoleSlotId, [number, number]> = {
  top: [0.33, 0.27],
  roam: [0.39, 0.46],
  mid: [0.50, 0.44],
  bot_adc: [0.66, 0.58],
  bot_sup: [0.55, 0.64],
};

const ROLE_MAP_PATHS: Record<RoleSlotId, string> = {
  top: '30,62 31,44 33,27 46,28 56,28',
  roam: '30,62 36,54 39,46 47,37 54,52',
  mid: '30,62 40,53 50,44 58,36 62,30',
  bot_adc: '30,62 45,64 63,62 67,54 66,40',
  bot_sup: '30,62 44,64 55,64 64,60',
};

export class HeroSelectUI {
  private readonly container: HTMLElement;
  private readonly onEnterRift: (payload: HeroSelectStartPayload) => void;
  private readonly stage3d = new ChampionStage3D();

  private phase: ClientPhase = 'home';
  private homeDrawer: HomeDrawer = 'none';
  private armoryCategory: 'all' | ItemCategory = 'all';
  private draftFilterRole: 'all' | RoleSlotId = 'all';
  private galleryFilterRole: 'all' | RoleSlotId = 'all';
  private onlineDraftFilterRole: 'all' | RoleSlotId = 'all';

  private mapTheme: MapTheme = 'mid';
  private quality: QualityLevel;
  private galleryHeroId: HeroId = 'yasuo';
  private playerRole: RoleSlotId = 'mid';
  private preferredSecondaryRole: RoleSlotId = 'top';
  private playerHeroId: HeroId = 'yasuo';
  private enemyHeroId: HeroId = 'zed';
  private playerSkinId = 'classic';
  private secondarySummoner: SecondarySummonerId = 'ignite';
  private playerKeystone: KeystoneId = 'conqueror';
  private summonerManuallyPicked = false;

  // 1:1 Progressive Champion Select (starts from empty slots after matchmaking!)
  private draftPlayerPicked = false;
  private draftPlayerLocked = false;
  private draftStage: 'picking' | 'finalizing' = 'picking';
  private draftTimerSec = 35;
  private draftRevealedUids = new Set<string>();
  private draftActiveUid: string | null = null;
  private draftShow3dModal = false;
  private draftInspectSkill: 'P' | SkillSlot = 'P';
  private partyRoleTrayOpen = false;

  private roster: TeamRosterSlot[] = [];

  // Online Friend Room state
  private onlineState: RoomStateSnapshot | null = null;
  private onlineError = '';
  private onlineToast = '';
  private friendJoinCode = '';
  private friendRelayInput = '';
  private friendCreateMode: FriendRoomMode = 'coop_5v5';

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
  private draftPickInterval: number | null = null;
  private draftClockInterval: number | null = null;
  private transitionTimeout: number | null = null;
  private draftTurnTimeout: number | null = null;

  // Official 2021 Coven animated lobby background video state
  private lobbyBgTheme: LobbyBgThemeId = 'coven_all';
  private bgPickerOpen = false;
  private activeLobbyVideo: HTMLVideoElement | null = null;

  constructor(
    container: HTMLElement,
    initialQuality: QualityLevel,
    onEnterRift: (payload: HeroSelectStartPayload) => void,
  ) {
    this.container = container;
    this.quality = initialQuality;
    this.onEnterRift = onEnterRift;
    this.lobbyBgTheme = loadPlayerProfile().settings.lobbyBgTheme ?? 'coven_all';
    this.friendRelayInput = resolveRelayUrl();
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        const vid = this.activeLobbyVideo;
        if (!vid) return;
        if (document.hidden) {
          vid.pause();
        } else if (this.phase === 'home' && !this.container.classList.contains('hidden')) {
          void vid.play().catch(() => {});
        }
      });
    }
    this.bindRoomClientEvents();
    this.rebuildRoster();
    this.render();
    this.checkUrlInviteAutoJoin();
  }

  private bindRoomClientEvents(): void {
    roomClient.setCallbacks({
      onRoomState: (state) => {
        this.onlineState = state;
        this.onlineError = '';
        if (!this.container.classList.contains('hidden')) {
          if (state.phase === 'draft') {
            if (this.phase !== 'online_draft') {
              audioManager.playBgm('champ_select_pick');
              audioManager.playSfx('draft_pick_intro');
            }
            this.phase = 'online_draft';
          } else if (state.phase === 'room') {
            if (this.phase === 'online_draft') audioManager.playBgm('home_lobby');
            this.phase = 'online_room';
          }
          this.homeDrawer = 'none';
          this.render();
        }
      },
      onError: (msg) => {
        this.onlineError = msg;
        if (!this.container.classList.contains('hidden')) this.render();
      },
      onMatchLaunch: (payload: MatchLaunchPayload) => {
        this.launchOnlineMatch(payload);
      },
    });
  }

  private checkUrlInviteAutoJoin(): void {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room')?.trim().toUpperCase();
    if (!roomParam) return;
    this.friendJoinCode = roomParam;
    const relay = resolveRelayUrl();
    if (relay) {
      this.friendRelayInput = relay;
      void roomClient.joinRoom(roomParam, relay).catch((err) => {
        this.onlineError = err instanceof Error ? err.message : String(err);
        this.homeDrawer = 'friends';
        this.render();
      });
    } else {
      this.homeDrawer = 'friends';
      this.render();
    }
  }

  private launchOnlineMatch(payload: MatchLaunchPayload): void {
    this.stage3d.unmount();
    const myPeerId = loadPlayerProfile().clientId;
    const mySlot = payload.roster.find((r) => r.peerId === myPeerId) ?? payload.roster[0];
    const oppSlot = payload.roster.find((r) => r.team !== mySlot.team) ?? payload.roster[1] ?? mySlot;
    const isHost = payload.hostPeerId === myPeerId;
    this.onEnterRift({
      playerHeroId: mySlot.heroId,
      enemyHeroId: oppSlot.heroId,
      playerSkinId: mySlot.skinId,
      playerLane: mySlot.lane,
      playerRole: mySlot.role,
      secondarySummoner: mySlot.secondarySummoner,
      mapTheme: payload.mapTheme,
      quality: this.quality,
      roster: payload.roster.map((r) => ({ ...r })),
      localPlayerUid: mySlot.uid,
      netRole: isHost ? 'host' : 'guest',
      roomCode: payload.roomCode,
    });
  }

  public show(keepOnlineRoom = false): void {
    this.clearTimers();
    this.stage3d.unmount();
    this.draftShow3dModal = false;
    this.matchAcceptedFlash = false;
    this.container.classList.remove('hidden');
    if (keepOnlineRoom && roomClient.isConnectedInRoom() && this.onlineState) {
      this.phase = 'online_room';
      this.homeDrawer = 'none';
      audioManager.playBgm('home_lobby');
      if (roomClient.isHost()) {
        roomClient.send({ type: 'return_to_room' });
      }
      this.render();
      return;
    }
    if (!keepOnlineRoom && roomClient.isConnectedInRoom()) {
      roomClient.disconnect(true);
      this.onlineState = null;
    }
    this.phase = 'home';
    this.homeDrawer = 'none';
    this.rebuildRoster();
    this.render();
  }

  public hide(): void {
    this.clearTimers();
    this.releaseLobbyVideo();
    this.bgPickerOpen = false;
    this.stage3d.unmount();
    audioManager.stopBgm();
    this.container.classList.add('hidden');
  }

  private releaseLobbyVideo(): void {
    const vid = this.activeLobbyVideo;
    if (!vid) return;
    this.activeLobbyVideo = null;
    try {
      vid.pause();
      vid.removeAttribute('src');
      vid.load();
    } catch {
      // ignore video teardown errors
    }
  }

  public setLobbyBgTheme(themeId: LobbyBgThemeId): void {
    const meta = getLobbyBgThemeMeta(themeId);
    this.lobbyBgTheme = meta.id;
    this.bgPickerOpen = false;
    updatePlayerSettings({ lobbyBgTheme: meta.id });
    if (this.phase === 'home' && !this.container.classList.contains('hidden')) {
      this.render();
    }
  }

  public getLobbyVideoState(): {
    themeId: LobbyBgThemeId;
    hasVideoEl: boolean;
    paused: boolean;
    readyState: number;
    currentTime: number;
    videoWidth: number;
    videoHeight: number;
    src: string;
    isPlayingClass: boolean;
  } {
    const vid = this.activeLobbyVideo;
    return {
      themeId: this.lobbyBgTheme,
      hasVideoEl: Boolean(vid),
      paused: vid ? vid.paused : true,
      readyState: vid ? vid.readyState : 0,
      currentTime: vid ? Number(vid.currentTime.toFixed(3)) : 0,
      videoWidth: vid ? vid.videoWidth : 0,
      videoHeight: vid ? vid.videoHeight : 0,
      src: vid ? vid.getAttribute('src') ?? '' : '',
      isPlayingClass: Boolean(vid && vid.classList.contains('is-playing')),
    };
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
    if (this.draftPickInterval !== null) {
      window.clearInterval(this.draftPickInterval);
      this.draftPickInterval = null;
    }
    if (this.draftClockInterval !== null) {
      window.clearInterval(this.draftClockInterval);
      this.draftClockInterval = null;
    }
    if (this.transitionTimeout !== null) {
      window.clearTimeout(this.transitionTimeout);
      this.transitionTimeout = null;
    }
    if (this.draftTurnTimeout !== null) {
      window.clearTimeout(this.draftTurnTimeout);
      this.draftTurnTimeout = null;
    }
  }

  /**
   * Auto-fills 4 Blue AI teammates + 5 Red AI opponents with zero duplicate champions
   * across all 10 official heroes and all 5 Wild Rift roles (Top / Jungle / Mid / Bot ADC / Support)!
   */
  private rebuildRoster(): void {
    const myNick = loadPlayerProfile().nickname;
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
          displayName: myNick,
          team: 'blue',
          role: 'mid',
          lane: 'mid',
          heroId: this.playerHeroId,
          isHuman: true,
          skinId: this.playerSkinId,
          secondarySummoner: this.secondarySummoner,
          keystoneId: this.playerKeystone,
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
          keystoneId: getRecommendedKeystone(oppId),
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
          displayName: myNick,
          team: 'blue',
          role,
          lane: meta.lane,
          heroId: this.playerHeroId,
          isHuman: true,
          skinId: this.playerSkinId,
          secondarySummoner: this.secondarySummoner,
          keystoneId: this.playerKeystone,
        });
      } else {
        const botHero = pickUnusedForRole(role);
        nextRoster.push({
          uid: `hero_blue_${blueSeq++}`,
          displayName: AI_BOT_NAMES[botNameIdx++ % AI_BOT_NAMES.length],
          team: 'blue',
          role,
          lane: meta.lane,
          heroId: botHero,
          isHuman: false,
          secondarySummoner: meta.defaultSummoner,
          keystoneId: getRecommendedKeystone(botHero),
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
        keystoneId: getRecommendedKeystone(hid),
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
    audioManager.playSfx('find_match_click');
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
      const prevReady = this.queueReadySlots;
      this.queueReadySlots = Math.min(targetSlots, 1 + Math.floor(ticks / 1.5));
      if (this.queueReadySlots > prevReady) {
        audioManager.playSfx('lobby_banner_flare');
      }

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

      if (ticks >= (this.mapTheme === 'aram' ? 5 : 7)) {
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
    if (countEl) countEl.textContent = `已确认：${this.matchFoundReadyCount}/${total}`;
    if (secEl) secEl.textContent = `${this.matchFoundCountdown}s`;
    if (arcEl) {
      const circ = 2 * Math.PI * 96;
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
    }, 360);
  }

  private enterRoleSelectPhase(): void {
    this.clearTimers();
    this.phase = 'role_select';
    this.roleCountdownSec = 15;
    audioManager.playSfx('role_primary');
    audioManager.playBgm('role_assign');
    this.rebuildRoster();
    this.render();

    this.roleInterval = window.setInterval(() => {
      this.roleCountdownSec = Math.max(0, this.roleCountdownSec - 1);
      const secEl = this.container.querySelector('#wr-role-sec');
      const barEl = this.container.querySelector<HTMLElement>('#wr-role-timer-fill');
      if (secEl) secEl.textContent = `${this.roleCountdownSec}`;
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
    this.draftFilterRole = this.mapTheme === 'mid' ? this.playerRole : 'all';
    this.draftPlayerPicked = false;
    this.draftPlayerLocked = false;
    this.draftStage = 'picking';
    this.draftTimerSec = 35;
    this.draftRevealedUids.clear();
    this.draftShow3dModal = false;
    audioManager.playBgm('champ_select_pick');
    audioManager.playSfx('draft_pick_intro');
    this.rebuildRoster();

    // Build alternating Blue/Red AI progressive pick queue (all 10 slots start EMPTY!)
    const blueBots = this.roster.filter((r) => r.team === 'blue' && !r.isHuman);
    const redBots = this.roster.filter((r) => r.team === 'red' && !r.isHuman);
    const aiPickQueue: TeamRosterSlot[] = [];
    const maxLen = Math.max(blueBots.length, redBots.length);
    for (let i = 0; i < maxLen; i++) {
      if (redBots[i]) aiPickQueue.push(redBots[i]);
      if (blueBots[i]) aiPickQueue.push(blueBots[i]);
    }
    this.draftActiveUid = aiPickQueue[0]?.uid ?? 'hero_blue_0';
    this.render();

    // Notify player it's time to select their champion (tracked so leaving draft cancels cleanly)
    this.draftTurnTimeout = window.setTimeout(() => {
      this.draftTurnTimeout = null;
      if (this.phase === 'draft' && !this.draftPlayerLocked) {
        audioManager.playSfx('draft_your_turn');
      }
    }, 450);

    // Progressively lock AI teammates & opponents one by one with authentic Riot audio & active spinner ring
    let aiIdx = 0;
    this.draftPickInterval = window.setInterval(() => {
      if (this.phase !== 'draft' || this.draftStage !== 'picking') return;
      if (aiIdx < aiPickQueue.length) {
        const pickedSlot = aiPickQueue[aiIdx++];
        this.draftRevealedUids.add(pickedSlot.uid);
        this.draftActiveUid = aiPickQueue[aiIdx]?.uid ?? (this.draftPlayerLocked ? null : 'hero_blue_0');
        audioManager.playSfx(pickedSlot.team === 'blue' ? 'draft_ally_pick' : 'draft_enemy_pick');
        if (!this.draftShow3dModal) this.render();
      } else if (this.draftPickInterval !== null) {
        window.clearInterval(this.draftPickInterval);
        this.draftPickInterval = null;
        this.draftActiveUid = this.draftPlayerLocked ? null : 'hero_blue_0';
        if (!this.draftShow3dModal) this.render();
      }
    }, 780);

    // Main pick phase countdown (auto-locks recommended hero if player runs out of time)
    this.draftClockInterval = window.setInterval(() => {
      if (this.phase !== 'draft') return;
      this.draftTimerSec = Math.max(0, this.draftTimerSec - 1);
      const secEl = this.container.querySelector('#wr-draft-sec');
      const barEl = this.container.querySelector<HTMLElement>('#wr-draft-timer-fill');
      const maxSec = this.draftStage === 'finalizing' ? 5 : 35;
      if (secEl) secEl.textContent = `${this.draftTimerSec}`;
      if (barEl) barEl.style.width = `${(this.draftTimerSec / maxSec) * 100}%`;

      if (this.draftTimerSec <= 0) {
        if (this.draftStage === 'picking') {
          if (!this.draftPlayerPicked) {
            this.draftPlayerPicked = true;
            const rec = ROLE_META[this.playerRole].recommendedHeroes[0] ?? 'yasuo';
            this.playerHeroId = rec;
            this.playerKeystone = getRecommendedKeystone(rec);
          }
          this.lockPlayerDraftPick();
        } else {
          this.launchOfflineMatch();
        }
      }
    }, 1000);
  }

  private lockPlayerDraftPick(): void {
    if (!this.draftPlayerPicked || this.draftPlayerLocked) return;
    this.draftPlayerLocked = true;
    this.draftStage = 'finalizing';
    this.draftTimerSec = 5;
    this.draftActiveUid = null;
    if (this.draftPickInterval !== null) {
      window.clearInterval(this.draftPickInterval);
      this.draftPickInterval = null;
    }
    // Reveal all remaining 10 picks cleanly for Finalization countdown
    for (const s of this.roster) {
      this.draftRevealedUids.add(s.uid);
    }
    audioManager.playSfx('lockin_click');
    audioManager.playBgm('champ_select_final');
    this.rebuildRoster();
    this.render();
  }

  private launchOfflineMatch(): void {
    this.clearTimers();
    this.stage3d.unmount();
    this.draftShow3dModal = false;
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
  }

  private render(): void {
    this.container.dataset.phase = this.phase;
    const needsStage3d =
      (this.phase === 'home' && this.homeDrawer === 'champions') ||
      ((this.phase === 'draft' || this.phase === 'online_draft') && this.draftShow3dModal);
    if (!needsStage3d) {
      this.stage3d.unmount();
    }
    if (this.phase !== 'home') {
      this.releaseLobbyVideo();
      this.bgPickerOpen = false;
    }
    if (this.phase === 'home') {
      this.renderHomeLobby();
    } else if (this.phase === 'online_room') {
      this.renderOnlineRoom();
    } else if (this.phase === 'online_draft') {
      this.renderOnlineDraft();
    } else if (this.phase === 'room' || this.phase === 'matching' || this.phase === 'match_found') {
      this.renderPartyRoom();
    } else if (this.phase === 'role_select') {
      this.renderRoleSelectScreen();
    } else {
      this.renderDraftScreen();
    }
  }

  /* ============================================================================
   * 1. 1:1 OFFICIAL LOL / WILD RIFT CLIENT HOME LOBBY (2021 Coven Animated Video!)
   * ============================================================================ */
  private renderHomeLobby(): void {
    this.releaseLobbyVideo();
    const playerProf = loadPlayerProfile();
    const totalGames = playerProf.history.length;
    const wins = playerProf.history.filter((h) => h.won).length;
    const winPct = totalGames > 0 ? Math.round((wins / totalGames) * 100) : 62;
    const isFullRift = this.mapTheme === 'mid';
    const bgTheme = getLobbyBgThemeMeta(this.lobbyBgTheme);
    const isLiveVideo = Boolean(bgTheme.videoPath);
    const classicBgSrc = isFullRift
      ? './assets/ui/client/sr_parties_bg.jpg'
      : './assets/ui/client/aram_parties_bg.jpg';

    this.container.innerHTML = `
      <div class="wr-home-root client-home-1to1 ${isLiveVideo ? 'has-live-video' : ''}">
        <!-- 官方动态视频主舞台（2021 魔女全系动态循环 + 秒出海报垫底零黑屏） -->
        <div class="wr-home-stage">
          <img
            class="wr-home-splash client-home-bg ${isLiveVideo ? 'live-poster' : ''}"
            src="${isLiveVideo ? bgTheme.posterPath! : classicBgSrc}"
            style="object-position:${bgTheme.objectPos}"
            alt="${isLiveVideo ? bgTheme.label : '召唤师峡谷'}"
          />
          ${
            isLiveVideo
              ? `<video
                  id="wr-home-bg-video"
                  class="wr-home-bg-video"
                  src="${bgTheme.videoPath}"
                  poster="${bgTheme.posterPath}"
                  style="object-position:${bgTheme.objectPos}"
                  autoplay
                  loop
                  muted
                  playsinline
                  webkit-playsinline
                  preload="auto"
                ></video>`
              : `<video class="wr-home-magic-vid" src="./assets/video/lobby_bg_magic.mp4" autoplay loop muted playsinline webkit-playsinline></video>`
          }
          <div class="wr-home-vignette"></div>
        </div>

        <!-- 顶部无边框悬浮信息栏（零厚重圆角卡片） -->
        <header class="wr-home-topbar">
          <button id="btn-edit-nickname" type="button" class="wr-home-profile" title="点击修改召唤师昵称">
            <div class="wr-avatar-crest">
              <img class="wr-avatar-photo" src="./assets/ui/lobby/summoner_icon.jpg" alt="召唤师" />
              <img class="wr-avatar-ring" src="./assets/ui/client/captain_icon_frame.png" alt="" />
              <span class="wr-avatar-lvl">${40 + Math.min(59, wins)}</span>
            </div>
            <div class="wr-profile-meta">
              <div class="wr-profile-name-row">
                <strong>${playerProf.nickname}</strong>
                <span class="wr-edit-tag">✎</span>
              </div>
              <div class="wr-rank-row">
                <img class="wr-rank-emblem" src="./assets/ui/lobby/emblem_emerald.png" alt="翡翠" />
                <span>璀璨翡翠 II · 胜率 ${winPct}%</span>
              </div>
            </div>
          </button>

          <div class="wr-topbar-right">
            <div class="wr-currency-strip" title="蓝色精粹">
              <img class="wr-be-ico" src="./assets/ui/lobby/be_currency.png" alt="精粹" />
              <span>5,500</span>
            </div>
            <span class="wr-top-sep"></span>
            <div class="wr-quality-tabs" id="init-quality-group" title="画质档位">
              <button type="button" class="select-pill ${this.quality === 'low' ? 'active' : ''}" data-q="low">低</button>
              <button type="button" class="select-pill ${this.quality === 'medium' ? 'active' : ''}" data-q="medium">中</button>
              <button type="button" class="select-pill ${this.quality === 'high' ? 'active' : ''}" data-q="high">高</button>
            </div>
            <button
              id="btn-toggle-bg-picker"
              type="button"
              class="wr-bg-theme-btn ${this.bgPickerOpen ? 'active' : ''}"
              title="切换大厅官方动态背景视频（魔女 2021 全系列）"
            >
              ${SVG_VIDEO_THEME}
              <span class="wr-bg-theme-btn-text">${bgTheme.shortLabel}</span>
            </button>
            <button id="wr-home-mute" type="button" class="wr-icon-flat-btn" title="开关声音与官方 BGM">
              ${audioManager.isMuted() ? SVG_SOUND_OFF : SVG_SOUND_ON}
            </button>
          </div>
        </header>

        ${
          this.bgPickerOpen
            ? `
          <aside id="wr-bg-picker-popover" class="wr-bg-picker-popover" aria-label="切换大厅动态背景">
            <div class="wr-bg-picker-head">
              <strong>官方动态背景 · COVEN 2021</strong>
              <button id="btn-close-bg-picker" type="button" class="wr-bg-picker-close" aria-label="关闭">✕</button>
            </div>
            <div class="wr-bg-picker-grid">
              ${LOBBY_BG_THEMES.map((t) => {
                const thumb = t.posterPath ?? classicBgSrc;
                const active = t.id === bgTheme.id;
                return `
                  <button type="button" class="wr-bg-option ${active ? 'active' : ''}" data-bg-theme="${t.id}">
                    <div class="wr-bg-opt-thumb">
                      <img src="${thumb}" alt="${t.label}" loading="lazy" />
                      ${t.videoPath ? '<span class="wr-bg-live-dot">动态</span>' : '<span class="wr-bg-live-dot static">经典</span>'}
                    </div>
                    <div class="wr-bg-opt-meta">
                      <b>${t.label}</b>
                      <small>${t.sub}</small>
                    </div>
                  </button>`;
              }).join('')}
            </div>
          </aside>
        `
            : ''
        }

        <!-- 主视觉标题：动态视频模式下优雅退守左下不遮挡魔女人物面部；经典手绘模式居中展示纹章 -->
        <section class="wr-home-centerpiece ${isLiveVideo ? 'live-corner' : ''}" aria-label="召唤师峡谷客户端主页">
          ${
            isLiveVideo
              ? ''
              : `
            <div class="wr-client-crest-orbit">
              <img class="wr-orbit-linework" src="./assets/ui/client/ring_splash_dashed.png" alt="" />
              <img class="wr-orbit-map-emblem" src="${isFullRift ? './assets/ui/lobby/map_sr.png' : './assets/ui/lobby/map_ha.png'}" alt="峡谷纹章" />
            </div>`
          }
          <div class="wr-client-brand-copy">
            <div class="wr-arch-title-row">
              <span class="wr-gold-wing left"></span>
              <span class="wr-season-kicker">${bgTheme.kicker}</span>
              <span class="wr-gold-wing right"></span>
            </div>
            <h1>${isFullRift ? '召唤师峡谷' : '嚎哭深渊'}</h1>
            <p class="wr-flow-caption">${isFullRift ? '5V5 经典三路推塔 · 35 位官方全英雄 · 好友跨端开黑' : '极地大乱斗 · 35 位官方全英雄 · 极速团战'}</p>
          </div>
        </section>

        <!-- 底部通透贴边功能栏（左：极简金线分隔导航；右：锐利切角模式切换 + PLAY） -->
        <footer class="wr-home-bottombar">
          <nav class="wr-home-nav">
            <button id="btn-open-friends" type="button" class="wr-nav-item friends-cta ${this.homeDrawer === 'friends' ? 'active' : ''}">
              <img class="wr-nav-img-ico" src="./assets/ui/lobby/map_sr.png" alt="" />
              <span>好友开黑</span>
            </button>
            <span class="wr-nav-divider"></span>
            <button id="btn-open-champions" type="button" class="wr-nav-item ${this.homeDrawer === 'champions' ? 'active' : ''}">
              <img class="wr-nav-img-ico" src="./assets/ui/eog/helmet_emblem.png" alt="" />
              <span>英雄图鉴<em>35</em></span>
            </button>
            <span class="wr-nav-divider"></span>
            <button id="btn-open-armory" type="button" class="wr-nav-item ${this.homeDrawer === 'armory' ? 'active' : ''}">
              <img class="wr-nav-img-ico" src="./assets/ui/hud/shop_icon.png" alt="" />
              <span>备战库</span>
            </button>
            <span class="wr-nav-divider"></span>
            <button id="btn-open-history" type="button" class="wr-nav-item ${this.homeDrawer === 'history' ? 'active' : ''}">
              <img class="wr-nav-img-ico" src="./assets/ui/lobby/emblem_emerald.png" alt="" />
              <span>战绩<em>${totalGames}</em></span>
            </button>
          </nav>

          <div class="wr-home-play-dock">
            <button id="btn-open-mode" type="button" class="wr-mode-flat-btn" title="切换对战模式">
              <img src="${isFullRift ? './assets/ui/lobby/map_sr.png' : './assets/ui/lobby/map_ha.png'}" alt="" />
              <span class="wr-mode-flat-text">
                <b>${isFullRift ? '5V5 经典匹配' : '极地大乱斗'}</b>
                <small>切换模式 ▾</small>
              </span>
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
        ${this.homeDrawer === 'friends' ? this.buildFriendsDrawerHtml() : ''}
        ${this.homeDrawer === 'history' ? this.buildHistoryDrawerHtml() : ''}
        ${this.homeDrawer === 'nickname' ? this.buildNicknameDrawerHtml() : ''}
      </div>
    `;

    // Bind & harden live background video autoplay across Desktop Chrome, Safari, iOS & WeChat
    const bgVideo = this.container.querySelector<HTMLVideoElement>('#wr-home-bg-video');
    if (bgVideo) {
      this.activeLobbyVideo = bgVideo;
      bgVideo.muted = true;
      bgVideo.defaultMuted = true;
      bgVideo.loop = true;
      bgVideo.playsInline = true;
      const markPlaying = () => {
        if (this.activeLobbyVideo === bgVideo) {
          bgVideo.classList.add('is-playing');
        }
      };
      bgVideo.addEventListener('playing', markPlaying);
      bgVideo.addEventListener('loadeddata', markPlaying, { once: true });
      if (bgVideo.readyState >= 2) markPlaying();
      void bgVideo.play().catch(() => {});
    }

    // Unlock official Home Lobby ambient BGM + retry live video play on first user touch
    const ensureLobbyBgm = () => {
      audioManager.unlock();
      if (this.phase === 'home') {
        audioManager.playBgm('home_lobby');
        if (this.activeLobbyVideo && this.activeLobbyVideo.paused) {
          void this.activeLobbyVideo.play().catch(() => {});
        }
      }
    };
    this.container.querySelector('.wr-home-root')?.addEventListener('pointerdown', ensureLobbyBgm, { once: true });

    // Bind Home events
    this.container.querySelector('#btn-edit-nickname')?.addEventListener('click', () => {
      ensureLobbyBgm();
      audioManager.playSfx('ui_click');
      this.bgPickerOpen = false;
      this.homeDrawer = this.homeDrawer === 'nickname' ? 'none' : 'nickname';
      this.render();
    });

    this.container.querySelectorAll('#init-quality-group .select-pill').forEach((el) => {
      el.addEventListener('click', () => {
        ensureLobbyBgm();
        this.quality = (el as HTMLElement).dataset.q as QualityLevel;
        audioManager.playSfx('ui_click');
        this.render();
      });
    });

    this.container.querySelector('#btn-toggle-bg-picker')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      ensureLobbyBgm();
      audioManager.playSfx('ui_click');
      this.bgPickerOpen = !this.bgPickerOpen;
      this.render();
    });

    this.container.querySelector('#btn-close-bg-picker')?.addEventListener('click', () => {
      audioManager.playSfx('ui_cancel');
      this.bgPickerOpen = false;
      this.render();
    });

    this.container.querySelectorAll<HTMLElement>('.wr-bg-option[data-bg-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ensureLobbyBgm();
        audioManager.playSfx('ui_click');
        const nextId = btn.dataset.bgTheme as LobbyBgThemeId;
        this.setLobbyBgTheme(nextId);
      });
    });

    this.container.querySelector('#wr-home-mute')?.addEventListener('click', () => {
      audioManager.unlock();
      audioManager.toggleMute();
      this.render();
    });

    this.container.querySelector('#btn-open-mode')?.addEventListener('click', () => {
      ensureLobbyBgm();
      audioManager.playSfx('ui_click');
      this.bgPickerOpen = false;
      this.homeDrawer = this.homeDrawer === 'mode' ? 'none' : 'mode';
      this.render();
    });
    this.container.querySelector('#btn-open-friends')?.addEventListener('click', () => {
      ensureLobbyBgm();
      audioManager.playSfx('ui_click');
      this.bgPickerOpen = false;
      this.onlineError = '';
      this.homeDrawer = this.homeDrawer === 'friends' ? 'none' : 'friends';
      this.render();
    });
    this.container.querySelector('#btn-open-history')?.addEventListener('click', () => {
      ensureLobbyBgm();
      audioManager.playSfx('ui_click');
      this.bgPickerOpen = false;
      this.homeDrawer = this.homeDrawer === 'history' ? 'none' : 'history';
      this.render();
    });
    this.container.querySelector('#btn-open-champions')?.addEventListener('click', () => {
      ensureLobbyBgm();
      audioManager.playSfx('ui_click');
      this.bgPickerOpen = false;
      this.homeDrawer = this.homeDrawer === 'champions' ? 'none' : 'champions';
      this.render();
    });
    this.container.querySelector('#btn-open-armory')?.addEventListener('click', () => {
      ensureLobbyBgm();
      audioManager.playSfx('ui_click');
      this.bgPickerOpen = false;
      this.homeDrawer = this.homeDrawer === 'armory' ? 'none' : 'armory';
      this.render();
    });

    this.container.querySelector('#btn-home-play')?.addEventListener('click', () => {
      ensureLobbyBgm();
      audioManager.playSfx('play_click');
      this.bgPickerOpen = false;
      this.homeDrawer = 'none';
      this.phase = 'room';
      this.rebuildRoster();
      this.render();
    });

    // Bind active drawer inner events (including live 3D gallery stage if open)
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
    const filteredGallery =
      this.galleryFilterRole === 'all'
        ? HERO_LIST
        : HERO_LIST.filter((h) => getWildRiftProfile(h.id).primaryPosition === this.galleryFilterRole);
    const active = getHeroConfig(this.galleryHeroId);
    const prof = getWildRiftProfile(this.galleryHeroId);
    const roleInfo = ROLE_META[prof.primaryPosition];
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-sheet-modal wr-gallery-modal" role="dialog" aria-label="英雄图鉴">
          <div class="wr-modal-header">
            <h2>英雄图鉴 · 官方 3D 模型观摩 (${HERO_LIST.length})</h2>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>
          <div class="wr-draft-filter-bar wr-gallery-filter-bar" role="tablist" aria-label="按分路筛选图鉴英雄">
            <button type="button" class="wr-filter-chip ${this.galleryFilterRole === 'all' ? 'active' : ''}" data-gallery-filter="all">
              <img src="./assets/ui/lobby/pos_fill.png" alt="" />
              <span>全部 (${HERO_LIST.length})</span>
            </button>
            ${ALL_ROLES.map((r) => {
              const m = ROLE_META[r];
              const isAct = this.galleryFilterRole === r;
              const cnt = HERO_LIST.filter((h) => getWildRiftProfile(h.id).primaryPosition === r).length;
              return `
                <button type="button" class="wr-filter-chip ${isAct ? 'active' : ''}" data-gallery-filter="${r}">
                  <img src="${isAct ? m.activeIconPath : m.iconPath}" alt="" />
                  <span>${m.label} (${cnt})</span>
                </button>`;
            }).join('')}
          </div>
          <div class="wr-champ-drawer-body">
            <div class="wr-champ-mini-grid">
              ${filteredGallery
                .map((h) => {
                  const p = getWildRiftProfile(h.id);
                  const av = getHeroAvatarCandidates(h)[0] ?? h.avatarPath;
                  return `
                  <button type="button" class="wr-champ-tile ${h.id === this.galleryHeroId ? 'active' : ''}" data-gallery-hero="${h.id}">
                    <img src="${av}" alt="${h.name}" loading="lazy" />
                    <span>${h.name}</span>
                    <img class="wr-champ-tile-pos" src="${ROLE_META[p.primaryPosition].iconPath}" alt="" />
                  </button>`;
                })
                .join('')}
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
                <span class="wr-gallery-3d-tip">3D 模型可拖动 360° 旋转</span>
              </div>
              <div class="wr-gallery-3d-wrap">
                <div id="gallery-stage-3d" class="wr-stage-3d-host"></div>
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
      this.stage3d.unmount();
      audioManager.playSfx('ui_cancel');
      this.render();
    };
    this.container.querySelector('#btn-close-drawer')?.addEventListener('click', close);
    this.container.querySelector('#wr-drawer-backdrop')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) close();
    });

    if (this.homeDrawer === 'champions') {
      const host = this.container.querySelector<HTMLElement>('#gallery-stage-3d');
      if (host) {
        this.stage3d.mount(host, this.galleryHeroId);
      }
    }

    this.container.querySelectorAll<HTMLButtonElement>('.wr-mode-card[data-pick-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.mapTheme = btn.dataset.pickMode as MapTheme;
        this.homeDrawer = 'none';
        audioManager.playSfx('ui_click');
        this.rebuildRoster();
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('.wr-filter-chip[data-gallery-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextFilter = btn.dataset.galleryFilter as 'all' | RoleSlotId;
        this.galleryFilterRole = nextFilter;
        const list =
          nextFilter === 'all'
            ? HERO_LIST
            : HERO_LIST.filter((h) => getWildRiftProfile(h.id).primaryPosition === nextFilter);
        if (list.length > 0 && !list.some((h) => h.id === this.galleryHeroId)) {
          this.galleryHeroId = list[0].id;
        }
        audioManager.playSfx('ui_click');
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('.wr-champ-tile[data-gallery-hero]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hid = btn.dataset.galleryHero as HeroId;
        this.galleryHeroId = hid;
        const h = getHeroConfig(hid);
        audioManager.playChampionChooseVo(h);
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('.wr-armory-tab[data-armory-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.armoryCategory = btn.dataset.armoryCat as 'all' | ItemCategory;
        audioManager.playSfx('ui_click');
        this.render();
      });
    });

    // Nickname save
    this.container.querySelector('#btn-save-nick')?.addEventListener('click', () => {
      const inp = this.container.querySelector<HTMLInputElement>('#wr-nick-input');
      if (inp && inp.value.trim()) {
        updatePlayerNickname(inp.value.trim());
        audioManager.playSfx('ui_click');
        this.homeDrawer = 'none';
        this.rebuildRoster();
        this.render();
      }
    });

    // Friends Room modal controls
    this.container.querySelectorAll<HTMLButtonElement>('[data-fmode]').forEach((b) => {
      b.addEventListener('click', () => {
        this.friendCreateMode = b.dataset.fmode as FriendRoomMode;
        audioManager.playSfx('ui_click');
        this.render();
      });
    });

    this.container.querySelector('#btn-create-friend-room')?.addEventListener('click', async () => {
      const relayInp = this.container.querySelector<HTMLInputElement>('#wr-relay-url-input');
      const relay = (relayInp?.value ?? this.friendRelayInput).trim();
      this.friendRelayInput = relay;
      this.onlineError = '';
      try {
        audioManager.playSfx('ui_click');
        await roomClient.createRoom(this.friendCreateMode, relay);
      } catch (err) {
        this.onlineError = err instanceof Error ? err.message : String(err);
        this.render();
      }
    });

    this.container.querySelector('#btn-join-friend-room')?.addEventListener('click', async () => {
      const codeInp = this.container.querySelector<HTMLInputElement>('#wr-join-code-input');
      const relayInp = this.container.querySelector<HTMLInputElement>('#wr-relay-url-input');
      const code = (codeInp?.value ?? this.friendJoinCode).trim().toUpperCase();
      const relay = (relayInp?.value ?? this.friendRelayInput).trim();
      this.friendJoinCode = code;
      this.friendRelayInput = relay;
      this.onlineError = '';
      try {
        audioManager.playSfx('ui_click');
        await roomClient.joinRoom(code, relay);
      } catch (err) {
        this.onlineError = err instanceof Error ? err.message : String(err);
        this.render();
      }
    });
  }

  private buildNicknameDrawerHtml(): string {
    const prof = loadPlayerProfile();
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-mode-modal wr-nick-modal" role="dialog" aria-label="修改召唤师昵称">
          <div class="wr-modal-header">
            <h2>自定义召唤师昵称</h2>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>
          <p class="wr-modal-desc">你的昵称会持久化保存，并在好友开黑房间、局内头顶血条与战后 MVP 榜单中实时展示。</p>
          <div class="wr-nick-row">
            <input id="wr-nick-input" type="text" maxlength="14" value="${prof.nickname}" placeholder="输入 1~14 字昵称" />
            <button id="btn-save-nick" type="button" class="hex-btn primary">保存昵称</button>
          </div>
        </div>
      </div>`;
  }

  private buildFriendsDrawerHtml(): string {
    const relayVal = this.friendRelayInput || resolveRelayUrl();
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-sheet-modal wr-friends-modal" role="dialog" aria-label="好友联机开黑">
          <div class="wr-modal-header">
            <div>
              <h2>好友联机开黑 · 房主权威实时同步</h2>
              <small style="font-size:10px;color:#93a6bd;">支持 1v1/2v2 极地单挑、2~5人组队打电脑、2v2~5v5 朋友内战（空位自动补齐 AI）</small>
            </div>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>
          <div class="wr-friends-grid">
            <div class="wr-friends-panel">
              <h3>创建开黑房间</h3>
              <div class="wr-fmode-pills">
                <button type="button" class="select-pill ${this.friendCreateMode === 'coop_5v5' ? 'active' : ''}" data-fmode="coop_5v5">组队打人机 5V5</button>
                <button type="button" class="select-pill ${this.friendCreateMode === 'custom_5v5' ? 'active' : ''}" data-fmode="custom_5v5">好友内战 5V5</button>
                <button type="button" class="select-pill ${this.friendCreateMode === 'aram_duel' ? 'active' : ''}" data-fmode="aram_duel">极地单挑 1V1/2V2</button>
              </div>
              <button id="btn-create-friend-room" type="button" class="hex-btn primary wr-full-btn">创建房间并生成邀请链接</button>
            </div>
            <div class="wr-friends-panel">
              <h3>加入好友房间</h3>
              <div class="wr-nick-row">
                <input id="wr-join-code-input" type="text" maxlength="8" value="${this.friendJoinCode}" placeholder="输入房间码 如 WR8K2P" style="text-transform:uppercase;" />
                <button id="btn-join-friend-room" type="button" class="hex-btn primary">加入</button>
              </div>
              <label class="wr-relay-label">
                <span>中继服务地址 (WSS/WS)</span>
                <input id="wr-relay-url-input" type="text" value="${relayVal}" placeholder="ws://127.0.0.1:8787 或 wss://你的worker.workers.dev" />
              </label>
              <small class="wr-relay-hint">本地联调运行 <code>node server/local-relay.mjs</code>；公网开黑可免费一键部署 <code>server/worker.ts</code> 到 Cloudflare Workers。</small>
            </div>
          </div>
          ${this.onlineError ? `<div class="wr-online-err">${this.onlineError}</div>` : ''}
        </div>
      </div>`;
  }

  private buildHistoryDrawerHtml(): string {
    const history = loadPlayerProfile().history;
    const wins = history.filter((h) => h.won).length;
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-sheet-modal" role="dialog" aria-label="历史战绩档案">
          <div class="wr-modal-header">
            <div>
              <h2>召唤师历史战绩（最近 ${history.length} 局 · ${wins} 胜 ${history.length - wins} 负）</h2>
            </div>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>
          <div class="wr-history-list">
            ${
              history.length === 0
                ? '<div class="wr-history-empty">暂无历史对局记录，快去打一局峡谷或大乱斗吧！</div>'
                : history
                    .map((r) => {
                      const cfg = getHeroConfig(r.heroId);
                      const av = getHeroAvatarCandidates(cfg)[0] ?? cfg.avatarPath;
                      const mins = Math.floor(r.durationSec / 60);
                      const secs = String(r.durationSec % 60).padStart(2, '0');
                      return `
                        <div class="wr-history-row ${r.won ? 'win' : 'lose'}">
                          <img src="${av}" alt="${cfg.name}" />
                          <div class="wr-hist-main">
                            <b>${r.won ? '胜利' : '失败'} · ${cfg.name} ${r.mvpBadge ? `<span class="eog-medal ${r.mvpBadge.toLowerCase()}">${r.mvpBadge}</span>` : ''}</b>
                            <small>${r.mapTheme === 'mid' ? '5V5 峡谷' : '极地大乱斗'}${r.isMultiplayer ? ' · 联机' : ''} · ${mins}:${secs}</small>
                          </div>
                          <span class="wr-hist-kda">${r.kills}/${r.deaths}/${r.assists}</span>
                          <span class="wr-hist-dmg">输出 ${r.damageDealt}</span>
                          <span class="wr-hist-gold">${r.gold}G</span>
                        </div>`;
                    })
                    .join('')
            }
          </div>
        </div>
      </div>`;
  }

  /* ============================================================================
   * 1B. LIVE ONLINE FRIEND ROOM & SYNCED MULTIPLAYER DRAFT
   * ============================================================================ */
  private renderOnlineRoom(): void {
    const st = this.onlineState;
    if (!st) {
      this.phase = 'home';
      this.renderHomeLobby();
      return;
    }
    const myPeerId = loadPlayerProfile().clientId;
    const isHost = st.hostPeerId === myPeerId;
    const mySeat = st.seats.find((s) => s.peerId === myPeerId);
    const blues = st.seats.filter((s) => s.team === 'blue');
    const reds = st.seats.filter((s) => s.team === 'red');
    const humanCount = st.seats.filter((s) => s.peerId !== null).length;

    const renderSeat = (seat: RoomStateSnapshot['seats'][number]) => {
      const isMe = seat.peerId === myPeerId;
      const isHuman = seat.peerId !== null;
      const isHostSeat = seat.peerId === st.hostPeerId;
      const role = ROLE_META[seat.role];
      const canSwitch = !isHuman && (st.mode !== 'coop_5v5' || seat.team === 'blue');
      const canKick = isHost && isHuman && !isHostSeat;
      return `
        <div class="or-seat wr-custom-row ${seat.team} ${isMe ? 'me' : ''} ${isHuman ? 'human' : 'bot'}">
          <div class="wr-custom-lead">
            ${isHostSeat ? '<img class="wr-custom-captain" src="./assets/ui/lobby/crown.png" alt="房主" />' : `<img class="or-role-ico" src="${role?.iconPath ?? './assets/ui/lobby/pos_middle.png'}" alt="${role?.short ?? ''}" />`}
          </div>
          <div class="wr-custom-av ${isHuman ? 'filled' : 'empty'}">
            ${
              isHuman
                ? `<img class="wr-custom-av-img" src="./assets/ui/lobby/summoner_icon.jpg" alt="${seat.displayName}" /><img class="wr-custom-av-ring" src="./assets/ui/client/captain_icon_frame.png" alt="" />`
                : `<img class="wr-custom-av-empty" src="./assets/ui/client/player_empty.png" alt="" />`
            }
          </div>
          <div class="or-seat-meta">
            <b>${isHuman ? `${seat.displayName}${isMe ? ' (你)' : ''}` : '等待好友加入...'}</b>
            <small>${isHuman ? `${role?.label ?? '中路'} · ${seat.ready || isHostSeat ? '已就绪' : '待准备'}` : `${role?.label ?? '中路'} · 自动 AI 补位`}</small>
          </div>
          <div class="wr-custom-actions">
            ${canSwitch ? `<button type="button" class="or-seat-btn" data-switch-seat="${seat.seatIndex}" title="换到此位置">换位</button>` : ''}
            ${canKick ? `<button type="button" class="or-seat-btn danger" data-kick-seat="${seat.seatIndex}">踢出</button>` : ''}
          </div>
        </div>`;
    };

    const modeTitle =
      st.mode === 'coop_5v5' ? '好友打人机' : st.mode === 'custom_5v5' ? '好友自定义' : '极地单挑';
    const modeSub =
      st.mode === 'coop_5v5' ? '5V5 召唤师峡谷 · 组队人机' : st.mode === 'custom_5v5' ? '5V5 征召内战 · 镜像视角' : '嚎哭深渊 · 极速对决';

    this.container.innerHTML = `
      <div class="wr-room-root wr-custom-room-1to1 online-room-root">
        <div class="wr-room-bg">
          <img src="${st.mapTheme === 'aram' ? './assets/ui/client/aram_parties_bg.jpg' : './assets/ui/client/sr_gameflow_bg.jpg'}" alt="" />
          <div class="wr-room-scrim light"></div>
        </div>

        <div class="wr-custom-main-pane">
          <!-- 1:1 Wild Rift 顶部悬浮弧形模式标签 -->
          <header class="wr-top-arch-wrap">
            <div class="wr-arched-header-tab">
              <button id="btn-leave-online-room" type="button" class="wr-arch-icon-btn" title="退出房间">
                <img src="./assets/ui/lobby/back.png" alt="退出" />
              </button>
              <div class="wr-arch-title-stack">
                <strong>${modeTitle} · <span id="or-room-code">${st.roomCode}</span></strong>
                <small>${modeSub}</small>
              </div>
              <button id="btn-copy-invite" type="button" class="wr-arch-copy-btn" title="复制好友邀请链接">复制链接</button>
            </div>
            ${
              isHost
                ? `<div class="wr-inline-mode-tabs">
                    <button type="button" class="wr-flat-tab ${st.mode === 'coop_5v5' ? 'active' : ''}" data-omode="coop_5v5">打人机</button>
                    <button type="button" class="wr-flat-tab ${st.mode === 'custom_5v5' ? 'active' : ''}" data-omode="custom_5v5">5V5内战</button>
                    <button type="button" class="wr-flat-tab ${st.mode === 'aram_duel' ? 'active' : ''}" data-omode="aram_duel">极地单挑</button>
                  </div>`
                : ''
            }
          </header>

          <!-- 1:1 custom-mode.png：两列无边框细线 5v5 席位列表 -->
          <section class="or-teams wr-custom-teams">
            <div class="or-team-col blue">
              <div class="wr-custom-col-label blue">蓝方队伍 · ${blues.filter((s) => s.peerId).length} 真人</div>
              <div class="or-seat-list">${blues.map(renderSeat).join('')}</div>
            </div>
            <div class="or-team-col red">
              <div class="wr-custom-col-label red">红方队伍 · ${reds.filter((s) => s.peerId).length} 真人</div>
              <div class="or-seat-list">${reds.map(renderSeat).join('')}</div>
            </div>
          </section>

          <div class="wr-custom-bottom-strip">
            <span class="wr-bottom-hint-box">${this.onlineToast || '分享邀请链接给微信/QQ 好友，点击即可加入此房间并选择分路'}</span>
          </div>
        </div>

        <!-- 1:1 custom-mode.png 右侧全高深色半透聊天侧栏 + 贴边锐利 START MATCH -->
        <aside class="or-chat-panel wr-right-social-drawer">
          <div class="wr-drawer-head">
            <span class="wr-drawer-tab active">房间频道 (${humanCount}人在线)</span>
          </div>
          <div class="or-chat-log" id="or-chat-log">
            ${
              st.chat.length > 0
                ? st.chat.map((c) => `<div class="or-chat-line"><b>${c.sender}:</b> ${c.text}</div>`).join('')
                : '<div class="or-chat-empty">房间已就绪，发条消息招呼好友换位吧！</div>'
            }
          </div>
          <div class="or-chat-input-row">
            <input id="or-chat-input" type="text" maxlength="50" placeholder="发消息喊朋友换位..." />
            <button id="btn-or-chat-send" type="button" class="wr-flat-send-btn">发</button>
          </div>
          <div class="wr-drawer-cta-foot">
            ${
              isHost
                ? `<button id="btn-online-start-draft" type="button" class="wr-flush-cta-btn">
                    <strong>开始选人 (${humanCount}人)</strong>
                    <small>START MATCH</small>
                  </button>`
                : `<button id="btn-online-toggle-ready" type="button" class="wr-flush-cta-btn ${mySeat?.ready ? 'ready' : ''}">
                    <strong>${mySeat?.ready ? '已准备 · 待房主开始' : '点击准备'}</strong>
                    <small>${mySeat?.ready ? 'READY' : 'PREPARE'}</small>
                  </button>`
            }
          </div>
        </aside>
      </div>`;

    this.container.querySelector('#btn-leave-online-room')?.addEventListener('click', () => {
      roomClient.disconnect(true);
      this.onlineState = null;
      this.phase = 'home';
      this.render();
    });

    this.container.querySelector('#btn-copy-invite')?.addEventListener('click', () => {
      const link = buildInviteLink(st.roomCode, roomClient.getActiveRelayUrl());
      void navigator.clipboard?.writeText(link).catch(() => {});
      this.onlineToast = `邀请链接已复制：?room=${st.roomCode}`;
      audioManager.playSfx('ui_click');
      this.render();
      window.setTimeout(() => {
        this.onlineToast = '';
        if (this.phase === 'online_room') this.render();
      }, 3000);
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-omode]').forEach((b) => {
      b.addEventListener('click', () => {
        roomClient.send({ type: 'set_mode', mode: b.dataset.omode as FriendRoomMode });
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-switch-seat]').forEach((b) => {
      b.addEventListener('click', () => {
        roomClient.send({ type: 'switch_seat', seatIndex: Number(b.dataset.switchSeat) });
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-kick-seat]').forEach((b) => {
      b.addEventListener('click', () => {
        roomClient.send({ type: 'kick_seat', seatIndex: Number(b.dataset.kickSeat) });
      });
    });

    const chatInp = this.container.querySelector<HTMLInputElement>('#or-chat-input');
    const sendMsg = () => {
      const txt = chatInp?.value.trim() ?? '';
      if (!txt) return;
      roomClient.send({ type: 'room_chat', text: txt });
      if (chatInp) chatInp.value = '';
    };
    this.container.querySelector('#btn-or-chat-send')?.addEventListener('click', sendMsg);
    chatInp?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') sendMsg();
    });

    this.container.querySelector('#btn-online-toggle-ready')?.addEventListener('click', () => {
      audioManager.playSfx('ui_click');
      roomClient.send({ type: 'toggle_ready' });
    });

    this.container.querySelector('#btn-online-start-draft')?.addEventListener('click', () => {
      audioManager.playSfx('match_accept');
      roomClient.send({ type: 'start_draft' });
    });
  }

  private renderOnlineDraft(): void {
    const st = this.onlineState;
    if (!st) {
      this.phase = 'home';
      this.renderHomeLobby();
      return;
    }
    const myPeerId = loadPlayerProfile().clientId;
    const isHost = st.hostPeerId === myPeerId;
    const mySeat = st.seats.find((s) => s.peerId === myPeerId) ?? st.seats[0];
    const hasPickedHero = Boolean(mySeat.heroId);
    const hero = mySeat.heroId ? getHeroConfig(mySeat.heroId) : null;
    const isFullRift = st.mapTheme === 'mid';
    const myTeamSeats = st.seats.filter((s) => s.team === mySeat.team);
    const enemyTeamSeats = st.seats.filter((s) => s.team !== mySeat.team);
    const flashIcon = getSummonerIconCandidates('flash')[0] ?? './assets/ui/skills/summoner_flash.png';

    const renderAllySlot = (seat: RoomStateSnapshot['seats'][number]) => {
      const role = ROLE_META[seat.role];
      const isMe = seat.peerId === myPeerId;
      const isEmpty = !seat.heroId;
      const cfg = seat.heroId ? getHeroConfig(seat.heroId) : null;
      const av = cfg ? (getHeroAvatarCandidates(cfg)[0] ?? cfg.avatarPath) : './assets/ui/client/player_empty.png';
      const isPicking = Boolean(seat.peerId && !seat.locked);
      const secIcon = getSummonerIconCandidates(seat.secondarySummoner ?? 'ignite')[0] ?? './assets/ui/skills/summoner_ignite.png';
      return `
        <div class="wr-cs-ally-row ${seat.team} ${isMe ? 'human active' : ''} ${isEmpty ? 'empty-pick' : ''} ${isPicking ? 'picking-now' : ''}">
          <div class="wr-cs-sum-stack">
            <img src="${secIcon}" alt="" />
            <img src="${flashIcon}" alt="闪现" />
          </div>
          <div class="wr-cs-av-circle">
            <img class="wr-cs-av-img ${isEmpty ? 'placeholder' : ''}" src="${av}" alt="${cfg?.name ?? '待选'}" />
            <img class="wr-cs-av-ring" src="./assets/ui/client/summoner_icon_ring.png" alt="" />
            ${isPicking ? `<img class="wr-cs-av-spin" src="./assets/ui/client/slot_spinner_gold.png" alt="" />` : ''}
          </div>
          <div class="wr-cs-ally-meta">
            <b>${cfg ? `${cfg.name}${seat.peerId && seat.locked ? ' ✓' : ''}` : isMe ? '正在选人...' : '等待选人...'}</b>
            <small>${seat.displayName} · ${role.short}</small>
          </div>
        </div>`;
    };

    const renderEnemyChip = (seat: RoomStateSnapshot['seats'][number]) => {
      const cfg = seat.heroId ? getHeroConfig(seat.heroId) : null;
      const av = cfg ? (getHeroAvatarCandidates(cfg)[0] ?? cfg.avatarPath) : './assets/ui/client/player_empty.png';
      return `
        <div class="wr-cs-enemy-pip ${cfg ? 'picked' : ''}" title="${cfg ? `${cfg.name} (${seat.displayName})` : '敌方待选'}">
          <img src="${av}" alt="${cfg?.name ?? '?'}" />
        </div>`;
    };

    const inspectKey = this.draftInspectSkill;
    const inspectTitle = hero
      ? inspectKey === 'P'
        ? `[被动] ${hero.passive.name}`
        : `[${inspectKey}] ${hero.skills[inspectKey].name}`
      : '请选择你的英雄';
    const inspectDesc = hero
      ? inspectKey === 'P'
        ? hero.passive.desc
        : hero.skills[inspectKey].detailDesc || hero.skills[inspectKey].shortDesc
      : '点击中间英雄头像预选出战英雄，右侧可查看完整被动与 QWER 技能详情。';

    this.container.innerHTML = `
      <div class="wr-cs-root">
        <div class="wr-cs-bg" aria-hidden="true">
          <img src="${isFullRift ? './assets/ui/client/sr_parties_bg.jpg' : './assets/ui/client/aram_parties_bg.jpg'}" alt="" />
          <div class="wr-cs-bg-scrim"></div>
        </div>

        <header class="wr-cs-header">
          <div class="wr-cs-head-left">
            <span class="wr-cs-room-tag">好友房 ${st.roomCode} · ${mySeat.team === 'red' ? '红方' : '蓝方'}</span>
          </div>
          <div class="wr-cs-title-center">
            <span class="wr-gold-elbow left"></span>
            <div class="wr-cs-title-stack">
              <h1>选择你的英雄!</h1>
              <span class="wr-cs-big-timer">${mySeat.locked ? '就绪' : 'BP'}</span>
            </div>
            <span class="wr-gold-elbow right"></span>
          </div>
          <div class="wr-cs-head-right">
            ${hero ? `<button id="btn-online-toggle-3d" type="button" class="wr-ghost-link ${this.draftShow3dModal ? 'active' : ''}">3D 展示</button>` : ''}
            ${isHost ? '<button id="btn-online-force-launch" type="button" class="wr-ghost-link gold">立即开战</button>' : ''}
            <button id="btn-online-back-room" type="button" class="wr-ghost-link">↩ 返回房间</button>
          </div>
        </header>

        <div class="wr-cs-body draft-body">
          <aside class="wr-cs-left-col draft-team-col blue">
            <div class="wr-cs-ally-list">${myTeamSeats.map(renderAllySlot).join('')}</div>
          </aside>

          <main class="wr-cs-center-col draft-center-col">
            <img class="wr-cs-compass-ring" src="./assets/ui/client/ring_splash_dashed.png" alt="" aria-hidden="true" />
            ${
              isFullRift
                ? `
              <div class="wr-draft-filter-bar wr-cs-filter-icons" role="tablist" aria-label="联机按分路筛选英雄">
                <button type="button" class="wr-filter-chip ${this.onlineDraftFilterRole === 'all' ? 'active' : ''}" data-ofilter="all" title="全部英雄 (${HERO_LIST.length})">
                  <img src="./assets/ui/lobby/pos_fill.png" alt="全部" />
                  <span>全部<em>${HERO_LIST.length}</em></span>
                </button>
                ${ALL_ROLES.map((r) => {
                  const m = ROLE_META[r];
                  const act = this.onlineDraftFilterRole === r;
                  const cnt = HERO_LIST.filter((h) => getWildRiftProfile(h.id).primaryPosition === r).length;
                  return `
                    <button type="button" class="wr-filter-chip ${act ? 'active' : ''}" data-ofilter="${r}" title="${m.label} (${cnt})">
                      <img src="${act ? m.activeIconPath : m.iconPath}" alt="${m.label}" />
                      <span>${m.short}<em>${cnt}</em></span>
                    </button>`;
                }).join('')}
              </div>`
                : ''
            }
            <div class="hero-grid draft-grid wr-cs-square-grid" id="online-hero-grid"></div>

            <div class="wr-cs-lock-dock">
              <button id="btn-online-lock" type="button" class="official-lockin-btn ${!hasPickedHero ? 'disabled' : mySeat.locked ? 'locked' : ''}" ${!hasPickedHero ? 'disabled' : ''}>
                <img class="lockin-bg-img" src="${!hasPickedHero ? './assets/ui/client/btn_lockin_disable.png' : './assets/ui/client/btn_lockin.png'}" alt="" />
                <span>${!hasPickedHero ? '请先选英雄' : mySeat.locked ? '已锁定 · 待好友' : `锁定 ${hero!.name}`}</span>
              </button>
            </div>
          </main>

          <aside class="wr-cs-right-col draft-team-col red">
            <div class="wr-cs-enemy-strip">
              <span class="wr-cs-enemy-label">敌方 (${enemyTeamSeats.length})</span>
              <div class="wr-cs-enemy-pips">${enemyTeamSeats.map(renderEnemyChip).join('')}</div>
            </div>

            <div class="wr-cs-hero-panel">
              <div class="wr-cs-hero-head">
                <img class="wr-cs-hero-role-ico" src="${ROLE_META[mySeat.role].activeIconPath}" alt="" />
                <h2>${hero ? hero.name : '待选英雄'}</h2>
                <small>${hero ? hero.title : ROLE_META[mySeat.role].label}</small>
              </div>
              <div class="wr-cs-gold-rule"></div>
              <div class="wr-cs-skill-orbs" id="online-skills-list"></div>
              <div class="wr-cs-skill-copy">
                <h3>${inspectTitle}</h3>
                <p>${inspectDesc}</p>
              </div>
            </div>

            <div class="wr-cs-loadout-bar draft-bottom-bar">
              <div class="keystone-icon-picker" id="online-keystone-select" title="核心基石符文">
                ${KEYSTONE_LIST.map(
                  (k) => `
                  <button type="button" class="rune-chip ${k.id === mySeat.keystoneId ? 'active' : ''}" data-orune="${k.id}" title="${k.name}：${k.desc}">
                    <img src="${k.iconPath}" alt="${k.name}" />
                  </button>`,
                ).join('')}
              </div>
              <div class="summoner-picker">
                <button type="button" class="sum-chip ${mySeat.secondarySummoner === 'ignite' ? 'active' : ''}" data-osum="ignite" title="引燃"><img src="./assets/ui/skills/summoner_ignite.png" alt="引燃" /></button>
                <button type="button" class="sum-chip ${mySeat.secondarySummoner === 'heal' ? 'active' : ''}" data-osum="heal" title="治疗"><img src="./assets/ui/skills/summoner_heal.png" alt="治疗" /></button>
                ${isFullRift ? `<button type="button" class="sum-chip ${mySeat.secondarySummoner === 'smite' ? 'active' : ''}" data-osum="smite" title="惩戒"><img src="./assets/ui/summoners/smite.png" alt="惩戒" /></button>` : ''}
              </div>
            </div>
          </aside>
        </div>
        ${
          this.draftShow3dModal && hero
            ? `<div class="wr-modal-backdrop" id="draft-3d-backdrop">
                <div class="draft-3d-modal">
                  <div class="wr-modal-header">
                    <h2>${hero.name} · ${hero.title}（3D 官模可拖动旋转）</h2>
                    <button type="button" class="wr-close-btn" id="btn-close-draft-3d"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
                  </div>
                  <div id="draft-stage-3d" class="wr-stage-3d-host large"></div>
                </div>
              </div>`
            : ''
        }
      </div>`;

    if (this.draftShow3dModal && hero) {
      const host = this.container.querySelector<HTMLElement>('#draft-stage-3d');
      if (host) this.stage3d.mount(host, hero.id, mySeat.skinId);
      const close3d = () => {
        this.draftShow3dModal = false;
        this.stage3d.unmount();
        this.render();
      };
      this.container.querySelector('#btn-close-draft-3d')?.addEventListener('click', close3d);
      this.container.querySelector('#draft-3d-backdrop')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) close3d();
      });
    }

    const onlineSkills = this.container.querySelector('#online-skills-list');
    if (onlineSkills && hero) {
      const slots: Array<'P' | SkillSlot> = ['P', 'Q', 'W', 'E', 'R'];
      for (const sl of slots) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `wr-cs-skill-orb ${this.draftInspectSkill === sl ? 'active' : ''}`;
        const img = document.createElement('img');
        if (sl === 'P') {
          img.src = `./assets/ui/passives/${hero.id}_passive.png`;
          img.alt = hero.passive.name;
        } else {
          bindImageWithFallback(img, getSkillIconCandidates(hero, sl));
          img.alt = hero.skills[sl].name;
        }
        const badge = document.createElement('span');
        badge.textContent = sl;
        btn.append(img, badge);
        btn.addEventListener('click', () => {
          this.draftInspectSkill = sl;
          audioManager.playSfx('ui_click');
          this.render();
        });
        onlineSkills.appendChild(btn);
      }
    }

    this.container.querySelectorAll<HTMLButtonElement>('.wr-filter-chip[data-ofilter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.onlineDraftFilterRole = btn.dataset.ofilter as 'all' | RoleSlotId;
        audioManager.playSfx('ui_click');
        this.render();
      });
    });

    const onlineVisible =
      !isFullRift || this.onlineDraftFilterRole === 'all'
        ? HERO_LIST
        : HERO_LIST.filter((h) => getWildRiftProfile(h.id).primaryPosition === this.onlineDraftFilterRole);

    const grid = this.container.querySelector('#online-hero-grid')!;
    for (const h of onlineVisible) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `hero-card wr-cs-tile ${h.id === mySeat.heroId ? 'selected-player' : ''}`;
      btn.dataset.heroId = h.id;
      const frame = document.createElement('div');
      frame.className = 'wr-cs-tile-frame';
      const img = document.createElement('img');
      img.className = 'hero-card-img';
      img.loading = 'lazy';
      img.alt = h.name;
      bindImageWithFallback(img, getHeroAvatarCandidates(h));
      frame.appendChild(img);
      const label = document.createElement('span');
      label.className = 'wr-cs-tile-name';
      label.textContent = h.name;
      btn.append(frame, label);
      btn.addEventListener('click', () => {
        audioManager.unlock();
        audioManager.playChampionChooseVo(h);
        this.draftInspectSkill = 'P';
        roomClient.send({ type: 'update_pick', heroId: h.id, keystoneId: getRecommendedKeystone(h.id), locked: false });
      });
      grid.appendChild(btn);
    }

    this.container.querySelector('#btn-online-toggle-3d')?.addEventListener('click', () => {
      this.draftShow3dModal = !this.draftShow3dModal;
      audioManager.playSfx('ui_click');
      this.render();
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-osum]').forEach((b) => {
      b.addEventListener('click', () => {
        audioManager.playSfx('ui_click');
        roomClient.send({ type: 'update_pick', secondarySummoner: b.dataset.osum as SecondarySummonerId });
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-orune]').forEach((b) => {
      b.addEventListener('click', () => {
        audioManager.playSfx('ui_click');
        roomClient.send({ type: 'update_pick', keystoneId: b.dataset.orune as KeystoneId });
      });
    });

    this.container.querySelector('#btn-online-lock')?.addEventListener('click', () => {
      if (!mySeat.heroId) return;
      audioManager.playSfx('lockin_click');
      roomClient.send({ type: 'update_pick', locked: !mySeat.locked });
    });

    this.container.querySelector('#btn-online-force-launch')?.addEventListener('click', () => {
      audioManager.playSfx('lockin_click');
      roomClient.send({ type: 'launch_match' });
    });

    this.container.querySelector('#btn-online-back-room')?.addEventListener('click', () => {
      this.draftShow3dModal = false;
      this.stage3d.unmount();
      if (isHost) roomClient.send({ type: 'return_to_room' });
      else {
        this.phase = 'online_room';
        this.render();
      }
    });
  }

  /* ============================================================================
   * 2. 1:1 OFFICIAL LOL PARTY ROOM + ANIMATED QUEUE + MATCH FOUND RING OVERLAY
   *    (Strictly NO hero pre-selection here — only Summoner Avatar + Preferred Role!)
   * ============================================================================ */
  private renderPartyRoom(): void {
    const isFullRift = this.mapTheme === 'mid';
    const isMatching = this.phase === 'matching';
    const isMatchFound = this.phase === 'match_found';
    const playerProf = loadPlayerProfile();
    const prefMeta = ROLE_META[this.playerRole];
    const secMeta = ROLE_META[this.preferredSecondaryRole];

    const seats = isFullRift
      ? [
          { order: 1, isMe: false, name: AI_BOT_NAMES[0] },
          { order: 2, isMe: false, name: AI_BOT_NAMES[1] },
          { order: 0, isMe: true, name: playerProf.nickname },
          { order: 3, isMe: false, name: AI_BOT_NAMES[2] },
          { order: 4, isMe: false, name: AI_BOT_NAMES[3] },
        ]
      : [{ order: 0, isMe: true, name: playerProf.nickname }];

    const mm = String(Math.floor(this.queueElapsedSec / 60)).padStart(2, '0');
    const ss = String(this.queueElapsedSec % 60).padStart(2, '0');
    const totalPlayers = isFullRift ? 10 : 2;
    const foundSoFar = Math.min(totalPlayers - 1, this.queueReadySlots * 2);

    this.container.innerHTML = `
      <div class="wr-room-root wr-coop-1to1 client-party-1to1 ${isMatching ? 'is-matching' : ''}">
        <div class="wr-room-bg">
          <img src="${isFullRift ? './assets/ui/client/sr_parties_bg.jpg' : './assets/ui/client/aram_parties_bg.jpg'}" alt="" />
          <video class="wr-room-magic-vid" src="${isMatching ? './assets/video/queue_loop.mp4' : './assets/video/party_status_loop.mp4'}" autoplay loop muted playsinline></video>
          <div class="wr-room-scrim light"></div>
        </div>

        <!-- 1:1 co-op-mode.png 顶部居中悬浮弧形模式栏 -->
        <header class="wr-coop-top-bar">
          <div class="wr-arched-header-tab">
            <button id="btn-back-home" type="button" class="wr-arch-icon-btn" title="返回主大厅">
              <img src="./assets/ui/lobby/back.png" alt="主大厅" />
            </button>
            <div class="wr-arch-title-stack">
              <strong>${isFullRift ? '5V5 经典匹配' : '极地大乱斗'}</strong>
              <small>${isFullRift ? '召唤师峡谷' : '嚎哭深渊'}</small>
            </div>
            <button id="btn-toggle-map-quick" type="button" class="wr-arch-icon-btn close" title="${isFullRift ? '切换至大乱斗' : '切换至 5V5 峡谷'}">
              <img src="${isFullRift ? './assets/ui/lobby/map_ha.png' : './assets/ui/lobby/map_sr.png'}" alt="切模式" />
            </button>
          </div>

          <div class="wr-coop-top-right">
            <div class="wr-inline-mode-tabs" id="map-theme-group">
              <button type="button" class="wr-flat-tab select-pill ${isFullRift ? 'active' : ''}" data-theme="mid">5V5 峡谷</button>
              <button type="button" class="wr-flat-tab select-pill ${!isFullRift ? 'active' : ''}" data-theme="aram">大乱斗</button>
            </div>
            <div class="wr-quality-tabs" id="init-quality-group">
              <button type="button" class="select-pill ${this.quality === 'low' ? 'active' : ''}" data-q="low">低</button>
              <button type="button" class="select-pill ${this.quality === 'medium' ? 'active' : ''}" data-q="medium">中</button>
              <button type="button" class="select-pill ${this.quality === 'high' ? 'active' : ''}" data-q="high">高</button>
            </div>
          </div>
        </header>

        <!-- 1:1 co-op-mode.png 五幅顶部垂挂纹章旗帜（己方实体深蓝金尾挂旗 + 4 席极细半透线框挂旗） -->
        <main class="wr-coop-stage">
          <div class="wr-hang-pennants ${isFullRift ? 'five' : 'solo'}">
            ${seats
              .map((s) => {
                const isReady = s.isMe || (isMatching && s.order < this.queueReadySlots) || isMatchFound;
                if (s.isMe) {
                  return `
                    <div class="wr-hang-banner me ready" data-seat-order="0">
                      <div class="wr-hang-ribbon-body">
                        <img class="wr-hang-captain-crest" src="./assets/ui/lobby/crown.png" alt="房主" />
                        <div class="wr-hang-avatar-wrap">
                          <img class="wr-hang-avatar-photo" src="./assets/ui/lobby/summoner_icon.jpg" alt="${s.name}" />
                          <img class="wr-hang-avatar-ring" src="./assets/ui/client/banner_ring_main.png" alt="" />
                        </div>
                        <strong class="wr-hang-name">${s.name}</strong>
                        <span class="wr-hang-sub">${isFullRift ? `${prefMeta.label} · 璀璨翡翠 II` : '极地大乱斗 · 璀璨翡翠 II'}</span>
                      </div>
                      <div class="wr-hang-vtail" aria-hidden="true"></div>
                    </div>`;
                }
                return `
                  <div class="wr-hang-banner ghost ${isReady ? 'joined' : ''}" data-seat-order="${s.order}">
                    <div class="wr-hang-ghost-inner">
                      ${
                        isReady
                          ? `<div class="wr-hang-avatar-wrap sm">
                               <img class="wr-hang-avatar-photo" src="./assets/ui/client/player_joined.png" alt="${s.name}" />
                               <img class="wr-hang-avatar-ring" src="./assets/ui/client/summoner_icon_ring.png" alt="" />
                             </div>
                             <strong class="wr-hang-name ghost-name">${s.name}</strong>
                             <span class="wr-hang-sub">已就位</span>`
                          : `<span class="wr-hang-ghost-empty-dot"></span>`
                      }
                    </div>
                  </div>`;
              })
              .join('')}
          </div>
        </main>

        <!-- 1:1 co-op-mode.png 底部极简栏：左下细线信息 | 右下圆盘分路偏好 + 贴边锐利 FIND MATCH -->
        <footer class="wr-coop-bottom-dock">
          <div class="wr-coop-bottom-left">
            <span class="wr-bottom-hint-box">
              ${isFullRift ? `偏好分路：<b>${prefMeta.label}</b> / ${secMeta.label} · 匹配成功后进入 BP 选人` : '嚎哭深渊 · 匹配成功后进入极地选人'}
            </span>
          </div>

          <div class="wr-coop-bottom-right">
            ${
              isFullRift && !isMatching
                ? `
                  <div class="wr-party-role-dock ${this.partyRoleTrayOpen ? 'open' : ''}">
                    ${
                      this.partyRoleTrayOpen
                        ? `<div class="wr-party-role-popover" title="点击切换本局首选分路">
                             ${ALL_ROLES.map((r) => {
                               const m = ROLE_META[r];
                               const act = r === this.playerRole;
                               return `<button type="button" class="wr-pref-role-btn ${act ? 'active' : ''}" data-pref-role="${r}" title="首选：${m.label}"><img src="${act ? m.activeIconPath : m.iconPath}" alt="${m.short}" /><span>${m.short}</span></button>`;
                             }).join('')}
                           </div>`
                        : ''
                    }
                    <button id="btn-toggle-party-role" type="button" class="wr-role-medallion-btn" title="点击切换偏好分路（当前：${prefMeta.label}）">
                      <img class="wr-role-med-ico" src="${prefMeta.activeIconPath}" alt="${prefMeta.label}" />
                      <span class="wr-role-med-swap">⇄</span>
                    </button>
                  </div>`
                : ''
            }
            ${
              isMatching
                ? `
                  <div class="wr-coop-queue-bar" role="status" aria-live="polite">
                    <img class="wr-queue-spinner-sm" src="./assets/ui/lobby/spinner_large.png" alt="" />
                    <div class="wr-coop-queue-txt">
                      <div class="wr-coop-queue-top">
                        <strong>寻找对局中</strong>
                        <span id="wr-queue-timer">${mm}:${ss}</span>
                      </div>
                      <small id="wr-queue-found-sub">已匹配 ${foundSoFar}/${totalPlayers} 名召唤师</small>
                    </div>
                    <button id="btn-cancel-queue" type="button" class="wr-cancel-flat-btn" title="取消匹配">✕</button>
                  </div>`
                : `
                  <button id="btn-find-match" type="button" class="wr-flush-cta-btn find-match">
                    <strong>寻找对局</strong>
                    <small>FIND MATCH</small>
                  </button>`
            }
          </div>
        </footer>

        ${isMatchFound ? this.buildMatchFoundOverlayHtml(totalPlayers) : ''}
      </div>
    `;

    this.container.querySelector('#btn-back-home')?.addEventListener('click', () => {
      this.clearTimers();
      this.partyRoleTrayOpen = false;
      this.phase = 'home';
      audioManager.playSfx('ui_cancel');
      this.render();
    });

    this.container.querySelector('#btn-toggle-map-quick')?.addEventListener('click', () => {
      if (this.phase === 'matching') this.clearTimers();
      this.mapTheme = isFullRift ? 'aram' : 'mid';
      this.phase = 'room';
      audioManager.playSfx('ui_click');
      this.rebuildRoster();
      this.render();
    });

    this.container.querySelector('#btn-toggle-party-role')?.addEventListener('click', () => {
      this.partyRoleTrayOpen = !this.partyRoleTrayOpen;
      audioManager.playSfx('ui_click');
      this.render();
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-pref-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (isMatching) return;
        const r = btn.dataset.prefRole as RoleSlotId;
        if (r !== this.playerRole) {
          this.preferredSecondaryRole = this.playerRole;
          this.selectPlayerRole(r, false);
          audioManager.playSfx('role_primary');
        }
        this.partyRoleTrayOpen = false;
        this.render();
      });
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
      this.partyRoleTrayOpen = false;
      this.startMatchmaking();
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
    const circ = 2 * Math.PI * 96;
    const offset = circ * (1 - this.matchFoundCountdown / 12);
    const isFullRift = this.mapTheme === 'mid';
    const portalArt = isFullRift
      ? './assets/ui/client/sr_ready_check_bg.png'
      : './assets/ui/client/aram_ready_check_bg.png';
    const modeIcon = isFullRift ? './assets/ui/lobby/map_sr.png' : './assets/ui/lobby/map_ha.png';

    return `
      <div class="wr-match-found-overlay" role="dialog" aria-label="匹配成功">
        <div class="wr-mf-portal-shell">
          <div class="wr-mf-portal">
            <span class="wr-mf-gold-outer" aria-hidden="true"></span>
            <img class="wr-mf-portal-art" src="${portalArt}" alt="" />
            <span class="wr-mf-cyan-mist" aria-hidden="true"></span>
            <svg class="wr-mf-svg" viewBox="0 0 200 200" aria-hidden="true">
              <circle class="wr-mf-track" cx="100" cy="100" r="96"></circle>
              <circle id="wr-mf-arc" class="wr-mf-arc" cx="100" cy="100" r="96"
                stroke-dasharray="${circ.toFixed(1)}"
                stroke-dashoffset="${offset.toFixed(1)}"></circle>
            </svg>
            <div class="wr-mf-core">
              <img class="wr-mf-map-icon" src="${modeIcon}" alt="" />
              <h2>找到对局</h2>
              <span class="wr-mf-mode-sub">${isFullRift ? '5V5 经典匹配' : '极地大乱斗'} · <b id="wr-mf-sec">${this.matchFoundCountdown}s</b></span>
              <span id="wr-mf-count" class="wr-mf-count">已确认：${this.matchFoundReadyCount}/${totalPlayers}</span>
            </div>
            <!-- 1:1 match-found.png 精准嵌入圆形底缘缺口的切角接受按钮 -->
            <button id="btn-accept-match" type="button" class="wr-mf-notch-accept">
              <img class="wr-mf-btn-bg" src="./assets/ui/client/btn_find_match.png" alt="" />
              <strong>接受</strong>
            </button>
          </div>
          <button id="btn-decline-match" type="button" class="wr-mf-decline-link">拒绝</button>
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
    const flashIcon = getSummonerIconCandidates('flash')[0] ?? './assets/ui/skills/summoner_flash.png';

    this.container.innerHTML = `
      <div class="wr-role-root wr-role-1to1">
        <div class="wr-cs-bg" aria-hidden="true">
          <img src="./assets/ui/client/sr_champ_intro.jpg" alt="" />
          <div class="wr-role-bg-scrim"></div>
        </div>
        <div class="wr-timer-track thin">
          <div id="wr-role-timer-fill" class="wr-timer-fill" style="width:${(this.roleCountdownSec / 15) * 100}%"></div>
        </div>

        <header class="wr-cs-header">
          <div class="wr-cs-head-left">
            <span class="wr-cs-room-tag">5V5 召唤师峡谷 · 分路落位</span>
          </div>
          <div class="wr-cs-title-center">
            <span class="wr-gold-elbow left"></span>
            <div class="wr-cs-title-stack">
              <h1>选择本局分路</h1>
              <span id="wr-role-sec" class="wr-cs-big-timer">${this.roleCountdownSec}</span>
            </div>
            <span class="wr-gold-elbow right"></span>
          </div>
          <div class="wr-cs-head-right">
            <button id="btn-role-back" type="button" class="wr-ghost-link">↩ 返回房间</button>
          </div>
        </header>

        <div class="wr-role-body-1to1">
          <!-- 左侧：无厚重外框的官方召唤师峡谷战术地图 + 发光进军轨迹 + 5 枚悬浮位置徽章 -->
          <section class="wr-role-map-stage">
            <div class="wr-role-map-medallion">
              <img class="wr-role-map-img" src="./assets/ui/client/pos_map_south.png" alt="召唤师峡谷分路图" />
              <svg class="wr-role-map-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <polyline class="wr-role-path-glow" points="${ROLE_MAP_PATHS[this.playerRole]}" style="stroke:${activeMeta.badgeColor}" />
                <polyline class="wr-role-path-core" points="${ROLE_MAP_PATHS[this.playerRole]}" />
              </svg>
              ${ALL_ROLES.map((r) => {
                const m = ROLE_META[r];
                const isSel = r === this.playerRole;
                const [ax, ay] = ROLE_ISO_ANCHORS[r];
                return `
                  <button
                    type="button"
                    class="wr-map-role-pin ${isSel ? 'active' : ''}"
                    data-pick-role="${r}"
                    style="left:${ax * 100}%; top:${ay * 100}%; --role-color:${m.badgeColor}"
                    title="选择【${m.label}】"
                  >
                    <img src="${isSel ? m.activeIconPath : m.iconPath}" alt="${m.label}" />
                    <span>${m.short}</span>
                  </button>`;
              }).join('')}
            </div>
            <div class="wr-role-map-footnote">
              <img src="${activeMeta.activeIconPath}" alt="${activeMeta.label}" />
              <span><b>${activeMeta.fullName}</b> · ${activeMeta.desc}</span>
            </div>
          </section>

          <!-- 右侧：无厚重卡片的 5 行极细金线分路选择列表 + 切角官方确认按钮 -->
          <aside class="wr-role-list-pane">
            <div class="wr-role-hairline-list">
              ${ALL_ROLES.map((r) => {
                const m = ROLE_META[r];
                const isSel = r === this.playerRole;
                const recAvatars = m.recommendedHeroes
                  .slice(0, 4)
                  .map((hid) => {
                    const hc = getHeroConfig(hid);
                    return `<img src="${getHeroAvatarCandidates(hc)[0] ?? hc.avatarPath}" alt="${hc.name}" title="${hc.name}" />`;
                  })
                  .join('');
                const secSumIcon =
                  getSummonerIconCandidates(m.defaultSummoner)[0] ?? './assets/ui/skills/summoner_ignite.png';
                return `
                  <button type="button" class="wr-role-row ${isSel ? 'active' : ''}" data-pick-role="${r}" style="--role-color:${m.badgeColor}">
                    <span class="wr-role-row-icon">
                      <img src="${isSel ? m.activeIconPath : m.iconPath}" alt="${m.label}" />
                    </span>
                    <div class="wr-role-row-text">
                      <div class="wr-role-row-top">
                        <strong>${m.label}</strong>
                        <span class="wr-role-sum-icons" title="推荐召唤师技能">
                          <img src="${flashIcon}" alt="闪现" />
                          <img src="${secSumIcon}" alt="" />
                        </span>
                      </div>
                      <small>${m.desc}</small>
                    </div>
                    <div class="wr-role-rec-avatars">${recAvatars}</div>
                  </button>`;
              }).join('')}
            </div>

            <div class="wr-role-ally-strip">
              <span class="wr-role-ally-lbl">我方分配</span>
              <div class="wr-role-ally-items">
                ${blues
                  .map((slot) => {
                    const m = ROLE_META[slot.role];
                    return `
                      <span class="wr-role-ally-tag ${slot.isHuman ? 'me' : ''}">
                        <img src="${slot.isHuman ? m.activeIconPath : m.iconPath}" alt="" />
                        <b>${slot.isHuman ? '你' : slot.displayName.slice(0, 4)}</b>
                      </span>`;
                  })
                  .join('')}
              </div>
            </div>

            <div class="wr-role-confirm-dock">
              <button id="btn-confirm-role" type="button" class="official-lockin-btn role-confirm">
                <img class="lockin-bg-img" src="./assets/ui/client/btn_lockin.png" alt="" />
                <span>确认 ${activeMeta.label} · 进入选人</span>
              </button>
            </div>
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
   * 4. 1:1 OFFICIAL WILD RIFT CHAMPION SELECT (select-your-champion.png)
   * ============================================================================ */
  private renderDraftScreen(): void {
    const hero = this.draftPlayerPicked ? getHeroConfig(this.playerHeroId) : null;
    if (hero) prefetchChampionMeta(hero);
    const isFullRift = this.mapTheme === 'mid';
    const blues = this.roster.filter((r) => r.team === 'blue');
    const reds = this.roster.filter((r) => r.team === 'red');
    const activeRoleMeta = ROLE_META[this.playerRole];
    const recommendedSet = new Set(activeRoleMeta.recommendedHeroes);
    const isFinalizing = this.draftStage === 'finalizing';
    const maxSec = isFinalizing ? 5 : 35;
    const flashIcon = getSummonerIconCandidates('flash')[0] ?? './assets/ui/skills/summoner_flash.png';

    const visibleHeroes =
      !isFullRift || this.draftFilterRole === 'all'
        ? HERO_LIST
        : HERO_LIST.filter((h) => getWildRiftProfile(h.id).primaryPosition === this.draftFilterRole);

    const renderAllySlot = (slot: TeamRosterSlot) => {
      const roleInfo = ROLE_META[slot.role];
      const revealed = slot.isHuman ? this.draftPlayerPicked : this.draftRevealedUids.has(slot.uid);
      const locked = slot.isHuman ? this.draftPlayerLocked : revealed;
      const isPicking =
        !locked && (slot.uid === this.draftActiveUid || (slot.isHuman && this.draftStage === 'picking'));
      const hCfg = revealed ? getHeroConfig(slot.heroId) : null;
      const avatarSrc = hCfg
        ? (getHeroAvatarCandidates(hCfg)[0] ?? hCfg.avatarPath)
        : './assets/ui/client/player_empty.png';
      const secIcon =
        getSummonerIconCandidates(slot.secondarySummoner ?? 'ignite')[0] ?? './assets/ui/skills/summoner_ignite.png';
      return `
        <div class="wr-cs-ally-row blue ${slot.isHuman ? 'human active' : ''} ${!revealed ? 'empty-pick' : ''} ${isPicking ? 'picking-now' : ''} ${locked ? 'locked-in' : ''}">
          <div class="wr-cs-sum-stack">
            <img src="${secIcon}" alt="" />
            <img src="${flashIcon}" alt="闪现" />
          </div>
          <div class="wr-cs-av-circle">
            <img class="wr-cs-av-img ${!revealed ? 'placeholder' : ''}" src="${avatarSrc}" alt="${hCfg?.name ?? '待选'}" />
            <img class="wr-cs-av-ring" src="./assets/ui/client/summoner_icon_ring.png" alt="" />
            ${isPicking ? `<img class="wr-cs-av-spin" src="./assets/ui/client/slot_spinner_gold.png" alt="" />` : ''}
          </div>
          <div class="wr-cs-ally-meta">
            <b>${hCfg ? `${hCfg.name}${locked ? ' ✓' : ''}` : slot.isHuman ? '正在选人...' : isPicking ? '正在选人...' : '等待中...'}</b>
            <small>${slot.isHuman ? `你 · ${roleInfo.label}` : `${slot.displayName} · ${roleInfo.short}`}</small>
          </div>
        </div>`;
    };

    const renderEnemyChip = (slot: TeamRosterSlot) => {
      const revealed = this.draftRevealedUids.has(slot.uid);
      const hCfg = revealed ? getHeroConfig(slot.heroId) : null;
      const av = hCfg ? (getHeroAvatarCandidates(hCfg)[0] ?? hCfg.avatarPath) : './assets/ui/client/player_empty.png';
      return `
        <div class="wr-cs-enemy-pip ${revealed ? 'picked' : ''}" title="${hCfg ? `敌方：${hCfg.name}` : '敌方待选'}">
          <img src="${av}" alt="${hCfg?.name ?? '?'}" />
        </div>`;
    };

    const inspectKey = this.draftInspectSkill;
    const inspectTitle = hero
      ? inspectKey === 'P'
        ? `[被动] ${hero.passive.name}`
        : `[${inspectKey}] ${hero.skills[inspectKey].name}`
      : `选择 ${activeRoleMeta.label} 英雄`;
    const inspectDesc = hero
      ? inspectKey === 'P'
        ? hero.passive.desc
        : hero.skills[inspectKey].detailDesc || hero.skills[inspectKey].shortDesc
      : '从中间 35 英雄方格列表点击预选英雄，即可试听国服语音、查看被动/QWER 技能与 3D 官模。';

    const headerTitle = isFinalizing ? '最终整备!' : '选择你的英雄!';

    this.container.innerHTML = `
      <div class="wr-cs-root">
        <div class="wr-cs-bg" aria-hidden="true">
          <img src="${isFullRift ? './assets/ui/client/sr_parties_bg.jpg' : './assets/ui/client/aram_parties_bg.jpg'}" alt="" />
          <div class="wr-cs-bg-scrim"></div>
        </div>
        <div class="wr-timer-track thin draft ${isFinalizing ? 'finalizing' : ''}">
          <div id="wr-draft-timer-fill" class="wr-timer-fill" style="width:${(this.draftTimerSec / maxSec) * 100}%"></div>
        </div>

        <!-- 1:1 select-your-champion.png 顶部无框金线标题与倒计时 -->
        <header class="wr-cs-header">
          <div class="wr-cs-head-left">
            <span class="wr-cs-room-tag">${isFullRift ? `${activeRoleMeta.label} · 召唤师峡谷` : '嚎哭深渊 · 极地大乱斗'}</span>
          </div>
          <div class="wr-cs-title-center">
            <span class="wr-gold-elbow left"></span>
            <div class="wr-cs-title-stack">
              <h1>${headerTitle}</h1>
              <span id="wr-draft-sec" class="wr-cs-big-timer ${isFinalizing ? 'final' : ''}">${this.draftTimerSec}</span>
            </div>
            <span class="wr-gold-elbow right"></span>
          </div>
          <div class="wr-cs-head-right">
            ${hero ? `<button id="btn-draft-toggle-3d" type="button" class="wr-ghost-link ${this.draftShow3dModal ? 'active' : ''}">3D 展示</button>` : ''}
            <button id="btn-back-lobby" type="button" class="wr-ghost-link">${isFullRift ? '↩ 重选分路' : '↩ 返回房间'}</button>
          </div>
        </header>

        <!-- 1:1 select-your-champion.png 三栏布局：左我方5人 / 中罗盘方格网格+切角锁定 / 右技能详情与符文 -->
        <div class="wr-cs-body draft-body ${isFullRift ? 'five-v-five' : 'one-v-one'}">
          <aside class="wr-cs-left-col draft-team-col blue">
            <div class="wr-cs-ally-list">${blues.map(renderAllySlot).join('')}</div>
          </aside>

          <main class="wr-cs-center-col draft-center-col">
            <img class="wr-cs-compass-ring" src="./assets/ui/client/ring_splash_dashed.png" alt="" aria-hidden="true" />
            ${
              isFullRift
                ? `
              <div class="wr-draft-filter-bar wr-cs-filter-icons" role="tablist" aria-label="按分路筛选英雄">
                <button type="button" class="wr-filter-chip ${this.draftFilterRole === 'all' ? 'active' : ''}" data-filter="all" title="全部英雄 (${HERO_LIST.length})">
                  <img src="./assets/ui/lobby/pos_fill.png" alt="全部" />
                  <span>全部<em>${HERO_LIST.length}</em></span>
                </button>
                ${ALL_ROLES.map((r) => {
                  const m = ROLE_META[r];
                  const active = this.draftFilterRole === r;
                  const cnt = HERO_LIST.filter((h) => getWildRiftProfile(h.id).primaryPosition === r).length;
                  return `
                    <button type="button" class="wr-filter-chip ${active ? 'active' : ''}" data-filter="${r}" title="${m.label} (${cnt})">
                      <img src="${active ? m.activeIconPath : m.iconPath}" alt="${m.label}" />
                      <span>${m.short}<em>${cnt}</em></span>
                    </button>`;
                }).join('')}
              </div>`
                : ''
            }

            <div class="hero-grid draft-grid wr-cs-square-grid ${this.draftPlayerLocked ? 'locked-grid' : ''}" id="hero-grid"></div>

            <div class="wr-cs-lock-dock">
              <button id="btn-enter-rift" type="button" class="official-lockin-btn ${!this.draftPlayerPicked ? 'disabled' : isFinalizing ? 'finalizing' : ''}" ${!this.draftPlayerPicked ? 'disabled' : ''}>
                <img class="lockin-bg-img" src="${!this.draftPlayerPicked ? './assets/ui/client/btn_lockin_disable.png' : './assets/ui/client/btn_lockin.png'}" alt="" />
                <span>${!this.draftPlayerPicked ? '请先选英雄' : isFinalizing ? `立即出发 (${this.draftTimerSec}s)` : `锁定 ${hero!.name}`}</span>
              </button>
            </div>
          </main>

          <aside class="wr-cs-right-col draft-team-col red">
            <div class="wr-cs-enemy-strip">
              <span class="wr-cs-enemy-label">敌方 (${reds.length})</span>
              <div class="wr-cs-enemy-pips">${reds.map(renderEnemyChip).join('')}</div>
            </div>

            <div class="wr-cs-hero-panel">
              <div class="wr-cs-hero-head">
                <img class="wr-cs-hero-role-ico" src="${activeRoleMeta.activeIconPath}" alt="" />
                <h2>${hero ? hero.name : '请选择英雄'}</h2>
                <small>${hero ? `${hero.title} · ${hero.role}` : activeRoleMeta.label}</small>
              </div>
              <div class="wr-cs-gold-rule"></div>
              <div class="wr-cs-skill-orbs" id="detail-skills-list"></div>
              <div class="wr-cs-skill-copy">
                <h3>${inspectTitle}</h3>
                <p>${inspectDesc}</p>
              </div>
            </div>

            <div class="wr-cs-loadout-bar draft-bottom-bar">
              <div class="keystone-icon-picker" id="keystone-select" title="4 大官方基石符文">
                ${KEYSTONE_LIST.map(
                  (k) => `
                  <button type="button" class="rune-chip ${k.id === this.playerKeystone ? 'active' : ''}" data-rune="${k.id}" title="${k.name}：${k.desc}">
                    <img src="${k.iconPath}" alt="${k.name}" />
                  </button>`,
                ).join('')}
              </div>
              <div class="summoner-picker" title="召唤师技能（闪现 + 引燃/治疗/惩戒）">
                <span class="sum-chip fixed" title="闪现 (F)">
                  <img id="pick-flash-img" alt="闪现" />
                </span>
                <button type="button" class="sum-chip ${this.secondarySummoner === 'ignite' ? 'active' : ''}" data-sum="ignite" title="引燃">
                  <img id="pick-ignite-img" alt="引燃" />
                </button>
                <button type="button" class="sum-chip ${this.secondarySummoner === 'heal' ? 'active' : ''}" data-sum="heal" title="治疗">
                  <img id="pick-heal-img" alt="治疗" />
                </button>
                ${
                  isFullRift
                    ? `<button type="button" class="sum-chip ${this.secondarySummoner === 'smite' ? 'active' : ''}" data-sum="smite" title="惩戒">
                        <img id="pick-smite-img" alt="惩戒" />
                      </button>`
                    : ''
                }
              </div>
              ${
                hero && hero.skins && hero.skins.length > 1
                  ? `<select id="skin-select" class="wr-cs-skin-sel" title="皮肤模型">
                      ${hero.skins
                        .map(
                          (sk) =>
                            `<option value="${sk.id}" ${sk.id === this.playerSkinId ? 'selected' : ''}>${sk.name}</option>`,
                        )
                        .join('')}
                    </select>`
                  : ''
              }
            </div>
          </aside>
        </div>
        ${
          this.draftShow3dModal && hero
            ? `<div class="wr-modal-backdrop" id="draft-3d-backdrop">
                <div class="draft-3d-modal">
                  <div class="wr-modal-header">
                    <h2>${hero.name} · ${hero.title}（官方 3D 骨骼舞台 · 拖动旋转）</h2>
                    <button type="button" class="wr-close-btn" id="btn-close-draft-3d"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
                  </div>
                  <div id="draft-stage-3d" class="wr-stage-3d-host large"></div>
                </div>
              </div>`
            : ''
        }
      </div>
    `;

    // Mount live 3D champion showcase modal when toggled
    if (this.draftShow3dModal && hero) {
      const host = this.container.querySelector<HTMLElement>('#draft-stage-3d');
      if (host) this.stage3d.mount(host, hero.id, this.playerSkinId);
      const close3d = () => {
        this.draftShow3dModal = false;
        this.stage3d.unmount();
        this.render();
      };
      this.container.querySelector('#btn-close-draft-3d')?.addEventListener('click', close3d);
      this.container.querySelector('#draft-3d-backdrop')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) close3d();
      });
    }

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

    this.container.querySelectorAll<HTMLButtonElement>('.rune-chip[data-rune]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.playerKeystone = btn.dataset.rune as KeystoneId;
        audioManager.playSfx('ui_click');
        this.rebuildRoster();
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('.wr-filter-chip[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draftFilterRole = btn.dataset.filter as 'all' | RoleSlotId;
        audioManager.playSfx('ui_click');
        this.render();
      });
    });

    // Bind 1:1 Wild Rift Square Champion Avatar Grid
    const grid = this.container.querySelector('#hero-grid')!;
    const allyHeroSet = new Set(
      blues.filter((b) => !b.isHuman && this.draftRevealedUids.has(b.uid)).map((b) => b.heroId),
    );
    const enemyHeroSet = new Set(reds.filter((r) => this.draftRevealedUids.has(r.uid)).map((r) => r.heroId));

    for (const h of visibleHeroes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hero-card wr-cs-tile';
      btn.dataset.heroId = h.id;
      const isMine = this.draftPlayerPicked && h.id === this.playerHeroId;
      if (isMine) btn.classList.add('selected-player');
      else if (allyHeroSet.has(h.id)) btn.classList.add('selected-ally');
      else if (enemyHeroSet.has(h.id)) btn.classList.add('selected-enemy');
      if (isFullRift && recommendedSet.has(h.id)) btn.classList.add('lane-rec');

      const frame = document.createElement('div');
      frame.className = 'wr-cs-tile-frame';
      const img = document.createElement('img');
      img.className = 'hero-card-img';
      img.loading = 'lazy';
      img.alt = h.name;
      bindImageWithFallback(img, getHeroAvatarCandidates(h));
      frame.appendChild(img);

      if (isMine || allyHeroSet.has(h.id) || enemyHeroSet.has(h.id)) {
        const tag = document.createElement('span');
        tag.className = `wr-cs-tile-pip ${isMine ? 'player' : allyHeroSet.has(h.id) ? 'ally' : 'enemy'}`;
        tag.textContent = isMine ? (this.draftPlayerLocked ? '锁' : '选') : allyHeroSet.has(h.id) ? '友' : '敌';
        frame.appendChild(tag);
      }

      const label = document.createElement('span');
      label.className = 'wr-cs-tile-name';
      label.textContent = h.name;
      btn.append(frame, label);

      btn.addEventListener('click', () => {
        if (this.draftPlayerLocked) return;
        audioManager.unlock();
        this.draftPlayerPicked = true;
        this.playerHeroId = h.id;
        this.draftInspectSkill = 'P';
        this.playerSkinId = h.skins?.[0]?.id ?? 'classic';
        this.playerKeystone = getRecommendedKeystone(h.id);
        if (!this.summonerManuallyPicked && this.playerRole !== 'roam') {
          this.secondarySummoner =
            h.role === '射手' || h.role === '辅助' ? 'heal' : ROLE_META[this.playerRole].defaultSummoner;
        }
        audioManager.playChampionChooseVo(h);
        this.rebuildRoster();
        this.render();
      });

      grid.appendChild(btn);
    }

    // Bind right-side circular Passive + QWER skill orbs (1:1 select-your-champion.png)
    const skillsList = this.container.querySelector('#detail-skills-list')!;
    if (hero) {
      const slots: Array<'P' | SkillSlot> = ['P', 'Q', 'W', 'E', 'R'];
      for (const sl of slots) {
        const orb = document.createElement('button');
        orb.type = 'button';
        orb.className = `wr-cs-skill-orb ${this.draftInspectSkill === sl ? 'active' : ''}`;
        const icon = document.createElement('img');
        if (sl === 'P') {
          icon.src = `./assets/ui/passives/${hero.id}_passive.png`;
          icon.alt = hero.passive.name;
          orb.title = `[被动] ${hero.passive.name}`;
        } else {
          const sk = hero.skills[sl];
          icon.alt = sk.name;
          orb.title = `[${sl}] ${sk.name}`;
          bindImageWithFallback(icon, getSkillIconCandidates(hero, sl));
        }
        const key = document.createElement('span');
        key.textContent = sl;
        orb.append(icon, key);
        orb.addEventListener('click', () => {
          this.draftInspectSkill = sl;
          audioManager.playSfx('ui_click');
          this.render();
        });
        skillsList.appendChild(orb);
      }
    }

    this.container.querySelector('#btn-draft-toggle-3d')?.addEventListener('click', () => {
      this.draftShow3dModal = !this.draftShow3dModal;
      audioManager.playSfx('ui_click');
      this.render();
    });

    this.container.querySelector('#btn-back-lobby')?.addEventListener('click', () => {
      this.clearTimers();
      this.draftShow3dModal = false;
      this.stage3d.unmount();
      audioManager.playSfx('ui_cancel');
      if (isFullRift) this.enterRoleSelectPhase();
      else {
        audioManager.playBgm('home_lobby');
        this.phase = 'room';
        this.render();
      }
    });

    this.container.querySelector('#skin-select')?.addEventListener('change', (ev) => {
      this.playerSkinId = (ev.target as HTMLSelectElement).value;
      this.rebuildRoster();
      if (this.draftShow3dModal && hero) {
        void this.stage3d.loadChampion(hero.id, this.playerSkinId);
      }
    });

    this.container.querySelector('#btn-enter-rift')?.addEventListener('click', () => {
      if (!this.draftPlayerPicked) return;
      audioManager.unlock();
      if (!this.draftPlayerLocked) {
        this.lockPlayerDraftPick();
      } else {
        this.launchOfflineMatch();
      }
    });
  }
}
