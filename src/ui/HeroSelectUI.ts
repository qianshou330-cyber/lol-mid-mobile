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
import { loadPlayerProfile, updatePlayerNickname } from '../config/playerProfile';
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

  constructor(
    container: HTMLElement,
    initialQuality: QualityLevel,
    onEnterRift: (payload: HeroSelectStartPayload) => void,
  ) {
    this.container = container;
    this.quality = initialQuality;
    this.onEnterRift = onEnterRift;
    this.friendRelayInput = resolveRelayUrl();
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
    this.stage3d.unmount();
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

    // Notify player it's time to select their champion
    window.setTimeout(() => {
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
      if (secEl) secEl.textContent = `${this.draftTimerSec}s`;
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
    audioManager.playSfx('champ_lock');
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
   * 1. 1:1 OFFICIAL LOL / WILD RIFT CLIENT HOME LOBBY (Zero Hero Pre-Selection!)
   * ============================================================================ */
  private renderHomeLobby(): void {
    const playerProf = loadPlayerProfile();
    const totalGames = playerProf.history.length;
    const wins = playerProf.history.filter((h) => h.won).length;
    const winPct = totalGames > 0 ? Math.round((wins / totalGames) * 100) : 62;
    const isFullRift = this.mapTheme === 'mid';

    this.container.innerHTML = `
      <div class="wr-home-root client-home-1to1">
        <!-- 1:1 官方客户端动态海克斯背景（官方召唤师峡谷/嚎哭深渊全景原画 + 官方循环流光粒子视频） -->
        <div class="wr-home-stage">
          <img class="wr-home-splash client-home-bg" src="${isFullRift ? './assets/ui/loading/sr_bg.webp' : './assets/ui/loading/ha_bg.webp'}" alt="召唤师峡谷" />
          <video class="wr-home-magic-vid" src="./assets/video/lobby_bg_magic.mp4" autoplay loop muted playsinline></video>
          <div class="wr-home-vignette"></div>
          <div class="wr-home-glow-arc"></div>
        </div>

        <!-- 顶部官方客户端状态栏：召唤师档案/段位/改名 | 蓝色精粹 + 画质 + 声音 -->
        <header class="wr-home-topbar">
          <button id="btn-edit-nickname" type="button" class="wr-profile-pill wr-profile-btn" title="点击修改召唤师昵称">
            <div class="wr-avatar-crest">
              <img class="wr-avatar-photo" src="./assets/ui/lobby/summoner_icon.jpg" alt="召唤师" />
              <img class="wr-avatar-ring" src="./assets/ui/client/current_player_ring.png" alt="" />
              <span class="wr-avatar-lvl">${40 + Math.min(59, wins)}</span>
            </div>
            <div class="wr-profile-meta">
              <div class="wr-profile-name-row">
                <strong>${playerProf.nickname}</strong>
                <img class="wr-mastery-tag" src="./assets/ui/lobby/mastery7.png" alt="7级熟练度" title="英雄成就 7 级" />
                <span class="wr-online-dot">改名</span>
              </div>
              <div class="wr-rank-row">
                <img class="wr-rank-emblem" src="./assets/ui/lobby/emblem_emerald.png" alt="翡翠" />
                <span>璀璨翡翠 II · ${totalGames > 0 ? `${totalGames}场 胜率 ${winPct}%` : '胜率 62%'}</span>
              </div>
            </div>
          </button>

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

        <!-- 中央 1:1 官方海克斯赛季徽标主舞台（纯客户端主页氛围，绝不提前选英雄） -->
        <section class="wr-home-centerpiece" aria-label="召唤师峡谷客户端主页">
          <div class="wr-client-crest-orbit">
            <img class="wr-orbit-linework" src="./assets/ui/client/celebration_linework.png" alt="" />
            <img class="wr-orbit-ring" src="./assets/ui/client/celebration_ring.png" alt="" />
            <img class="wr-orbit-map-emblem" src="${isFullRift ? './assets/ui/lobby/map_sr.png' : './assets/ui/lobby/map_ha.png'}" alt="峡谷纹章" />
          </div>
          <div class="wr-client-brand-copy">
            <span class="wr-season-tag">LEAGUE OF LEGENDS · 1:1 移动端峡谷</span>
            <h1>${isFullRift ? '召唤师峡谷 · 5V5' : '嚎哭深渊 · 极地大乱斗'}</h1>
            <p class="wr-flow-hint">开始匹配组队 → 10人确认对局 → 分路落位 → BP 选定英雄 → 3D 推塔爆水晶</p>
          </div>
        </section>

        <!-- 底部导航栏（好友开黑 / 英雄图鉴 / 备战库 / 战绩） + 右下官方【开始 PLAY】 -->
        <footer class="wr-home-bottombar">
          <nav class="wr-home-nav">
            <button id="btn-open-friends" type="button" class="wr-nav-tile friends-cta ${this.homeDrawer === 'friends' ? 'active' : ''}">
              <span class="wr-nav-icon"><img class="wr-nav-img-ico" src="./assets/ui/lobby/map_sr.png" alt="" /></span>
              <span class="wr-nav-text"><b>好友开黑</b><small>建房/房间码联机</small></span>
            </button>
            <button id="btn-open-champions" type="button" class="wr-nav-tile ${this.homeDrawer === 'champions' ? 'active' : ''}">
              <span class="wr-nav-icon"><img class="wr-nav-img-ico" src="./assets/ui/eog/helmet_emblem.png" alt="" /></span>
              <span class="wr-nav-text"><b>英雄图鉴</b><small>3D 模型观摩</small></span>
            </button>
            <button id="btn-open-armory" type="button" class="wr-nav-tile ${this.homeDrawer === 'armory' ? 'active' : ''}">
              <span class="wr-nav-icon"><img class="wr-nav-img-ico" src="./assets/ui/hud/shop_icon.png" alt="" /></span>
              <span class="wr-nav-text"><b>备战库</b><small>装备性价比</small></span>
            </button>
            <button id="btn-open-history" type="button" class="wr-nav-tile ${this.homeDrawer === 'history' ? 'active' : ''}">
              <span class="wr-nav-icon"><img class="wr-nav-img-ico" src="./assets/ui/lobby/emblem_emerald.png" alt="" /></span>
              <span class="wr-nav-text"><b>战绩</b><small>${totalGames} 场记录</small></span>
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
        ${this.homeDrawer === 'friends' ? this.buildFriendsDrawerHtml() : ''}
        ${this.homeDrawer === 'history' ? this.buildHistoryDrawerHtml() : ''}
        ${this.homeDrawer === 'nickname' ? this.buildNicknameDrawerHtml() : ''}
      </div>
    `;

    // Unlock official Home Lobby ambient BGM on first user click anywhere in lobby
    const ensureLobbyBgm = () => {
      audioManager.unlock();
      if (this.phase === 'home') audioManager.playBgm('home_lobby');
    };
    this.container.querySelector('.wr-home-root')?.addEventListener('pointerdown', ensureLobbyBgm, { once: true });

    // Bind Home events
    this.container.querySelector('#btn-edit-nickname')?.addEventListener('click', () => {
      ensureLobbyBgm();
      audioManager.playSfx('ui_click');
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

    this.container.querySelector('#wr-home-mute')?.addEventListener('click', () => {
      audioManager.unlock();
      audioManager.toggleMute();
      this.render();
    });

    this.container.querySelector('#btn-open-mode')?.addEventListener('click', () => {
      ensureLobbyBgm();
      audioManager.playSfx('ui_click');
      this.homeDrawer = this.homeDrawer === 'mode' ? 'none' : 'mode';
      this.render();
    });
    this.container.querySelector('#btn-open-friends')?.addEventListener('click', () => {
      ensureLobbyBgm();
      audioManager.playSfx('ui_click');
      this.onlineError = '';
      this.homeDrawer = this.homeDrawer === 'friends' ? 'none' : 'friends';
      this.render();
    });
    this.container.querySelector('#btn-open-history')?.addEventListener('click', () => {
      ensureLobbyBgm();
      audioManager.playSfx('ui_click');
      this.homeDrawer = this.homeDrawer === 'history' ? 'none' : 'history';
      this.render();
    });
    this.container.querySelector('#btn-open-champions')?.addEventListener('click', () => {
      ensureLobbyBgm();
      audioManager.playSfx('ui_click');
      this.homeDrawer = this.homeDrawer === 'champions' ? 'none' : 'champions';
      this.render();
    });
    this.container.querySelector('#btn-open-armory')?.addEventListener('click', () => {
      ensureLobbyBgm();
      audioManager.playSfx('ui_click');
      this.homeDrawer = this.homeDrawer === 'armory' ? 'none' : 'armory';
      this.render();
    });

    this.container.querySelector('#btn-home-play')?.addEventListener('click', () => {
      ensureLobbyBgm();
      audioManager.playSfx('play_click');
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
      const role = ROLE_META[seat.role];
      const canSwitch = !isHuman && (st.mode !== 'coop_5v5' || seat.team === 'blue');
      const canKick = isHost && isHuman && seat.peerId !== st.hostPeerId;
      return `
        <div class="or-seat ${seat.team} ${isMe ? 'me' : ''} ${isHuman ? 'human' : 'bot'}">
          <img class="or-role-ico" src="${role?.iconPath ?? './assets/ui/lobby/pos_middle.png'}" alt="${role?.short ?? ''}" />
          <div class="or-seat-meta">
            <b>${seat.displayName}${seat.peerId === st.hostPeerId ? ' (房主)' : isMe ? ' (你)' : ''}</b>
            <small>${role?.label ?? '中路'} · ${isHuman ? (seat.ready ? '已准备' : '等待准备') : '自动补位 AI'}</small>
          </div>
          ${canSwitch ? `<button type="button" class="or-seat-btn" data-switch-seat="${seat.seatIndex}">换到此位</button>` : ''}
          ${canKick ? `<button type="button" class="or-seat-btn danger" data-kick-seat="${seat.seatIndex}">踢出</button>` : ''}
        </div>`;
    };

    this.container.innerHTML = `
      <div class="wr-room-root online-room-root">
        <div class="wr-room-bg">
          <img src="./assets/ui/lobby/queue_bg.jpg" alt="" />
          <div class="wr-room-scrim"></div>
        </div>

        <header class="wr-room-header">
          <div class="wr-room-head-left">
            <button id="btn-leave-online-room" type="button" class="wr-back-btn"><img class="wr-back-ico" src="./assets/ui/lobby/back.png" alt="" />退出房间</button>
            <div class="or-code-badge">
              <span>房间码</span>
              <strong id="or-room-code">${st.roomCode}</strong>
              <button id="btn-copy-invite" type="button" class="or-copy-btn">复制邀请链接</button>
            </div>
          </div>
          <div class="select-controls-top">
            ${
              isHost
                ? `<div class="select-pill-group">
                    <button type="button" class="select-pill ${st.mode === 'coop_5v5' ? 'active' : ''}" data-omode="coop_5v5">打人机</button>
                    <button type="button" class="select-pill ${st.mode === 'custom_5v5' ? 'active' : ''}" data-omode="custom_5v5">5V5内战</button>
                    <button type="button" class="select-pill ${st.mode === 'aram_duel' ? 'active' : ''}" data-omode="aram_duel">极地单挑</button>
                  </div>`
                : `<span class="or-mode-ro">${st.mode === 'coop_5v5' ? '好友打人机 5V5' : st.mode === 'custom_5v5' ? '好友内战 5V5' : '极地单挑'}</span>`
            }
          </div>
        </header>

        <main class="or-body">
          <section class="or-teams">
            <div class="or-team-col blue">
              <div class="or-col-head blue">蓝方队伍 (${blues.filter((s) => s.peerId).length}真人)</div>
              <div class="or-seat-list">${blues.map(renderSeat).join('')}</div>
            </div>
            <div class="or-team-col red">
              <div class="or-col-head red">红方队伍 (${reds.filter((s) => s.peerId).length}真人)</div>
              <div class="or-seat-list">${reds.map(renderSeat).join('')}</div>
            </div>
          </section>

          <aside class="or-chat-panel">
            <div class="or-chat-title">房间聊天 (${humanCount}人在线)</div>
            <div class="or-chat-log" id="or-chat-log">
              ${st.chat.map((c) => `<div class="or-chat-line"><b>${c.sender}:</b> ${c.text}</div>`).join('')}
            </div>
            <div class="or-chat-input-row">
              <input id="or-chat-input" type="text" maxlength="50" placeholder="发消息喊朋友换位..." />
              <button id="btn-or-chat-send" type="button" class="hex-btn primary">发</button>
            </div>
          </aside>
        </main>

        <footer class="wr-room-footer">
          ${this.onlineToast ? `<span class="or-toast">${this.onlineToast}</span>` : ''}
          ${
            isHost
              ? `<button id="btn-online-start-draft" type="button" class="wr-find-match-btn">
                  <span class="wr-play-cta-shine"></span>
                  <strong>进入好友选人 (${humanCount}人)</strong>
                  <small>未满席位由 AI 自动补齐</small>
                </button>`
              : `<button id="btn-online-toggle-ready" type="button" class="wr-find-match-btn">
                  <strong>${mySeat?.ready ? '已准备 · 等待房主开局' : '点击准备'}</strong>
                </button>`
          }
        </footer>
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
    const blues = st.seats.filter((s) => s.team === 'blue');
    const reds = st.seats.filter((s) => s.team === 'red');
    const backlightSrc =
      mySeat.team === 'red' ? './assets/ui/client/cs_backlight_red.png' : './assets/ui/client/cs_backlight_blue.png';

    const renderSlot = (seat: RoomStateSnapshot['seats'][number]) => {
      const role = ROLE_META[seat.role];
      const isMe = seat.peerId === myPeerId;
      const isEmpty = !seat.heroId;
      const cfg = seat.heroId ? getHeroConfig(seat.heroId) : null;
      const av = cfg ? (getHeroAvatarCandidates(cfg)[0] ?? cfg.avatarPath) : './assets/ui/client/player_empty.png';
      const isPicking = Boolean(seat.peerId && !seat.locked);
      const spinnerSrc = isMe
        ? './assets/ui/client/slot_spinner_gold.png'
        : seat.team === 'blue'
          ? './assets/ui/client/slot_spinner_blue.png'
          : './assets/ui/client/slot_spinner_red.png';
      return `
        <div class="draft-slot ${seat.team} ${isMe ? 'human' : ''} ${isEmpty ? 'empty-pick' : ''} ${isPicking ? 'picking-now' : ''}">
          <span class="draft-role-pill icon-pill" title="${role.label}"><img src="${isMe ? role.activeIconPath : role.iconPath}" alt="${role.short}" /></span>
          <div class="draft-slot-av-wrap">
            <img class="draft-slot-avatar ${isEmpty ? 'placeholder' : ''}" src="${av}" alt="${cfg?.name ?? '待选'}" />
            <img class="draft-slot-ring" src="./assets/ui/client/slot_ring.png" alt="" />
            ${isPicking ? `<img class="draft-slot-spinner" src="${spinnerSrc}" alt="" />` : ''}
          </div>
          <div class="draft-slot-meta">
            <b>${cfg ? `${cfg.name}${seat.peerId && seat.locked ? ' ✓' : ''}` : isMe ? '请选择英雄...' : '等待选人...'}</b>
            <small>${seat.displayName}${isMe ? ' (你)' : ''}</small>
          </div>
        </div>`;
    };

    this.container.innerHTML = `
      <div class="draft-backlight-layer" aria-hidden="true">
        <img src="${backlightSrc}" alt="" />
      </div>
      <header class="select-header draft-header">
        <div class="select-brand">
          <h1 class="select-title">好友同步选人 · 房间 ${st.roomCode} (${mySeat.team === 'red' ? '红方' : '蓝方'})</h1>
          <span>${hasPickedHero ? (mySeat.locked ? '已锁定 · 等待所有好友完成锁定' : `已预选 ${hero!.name} · 点击下方锁定确认`) : '从下方英雄池点击选择你的本局出战英雄'}</span>
        </div>
        <div class="select-controls-top">
          ${hero ? `<button id="btn-online-toggle-3d" type="button" class="select-pill ${this.draftShow3dModal ? 'active' : ''}">3D 展示</button>` : ''}
          ${isHost ? '<button id="btn-online-force-launch" type="button" class="hex-btn primary">立即开战</button>' : ''}
          <button id="btn-online-back-room" type="button" class="hex-btn ghost">返回房间</button>
        </div>
      </header>

      <div class="draft-body">
        <aside class="draft-team-col blue">
          <div class="draft-col-title blue">蓝队 (${blues.length})</div>
          <div class="draft-slot-list">${blues.map(renderSlot).join('')}</div>
        </aside>

        <main class="draft-center-col">
          ${
            isFullRift
              ? `
            <div class="wr-draft-filter-bar" role="tablist" aria-label="联机按分路筛选英雄">
              <button type="button" class="wr-filter-chip ${this.onlineDraftFilterRole === 'all' ? 'active' : ''}" data-ofilter="all">
                <img src="./assets/ui/lobby/pos_fill.png" alt="" />
                <span>全部 (${HERO_LIST.length})</span>
              </button>
              ${ALL_ROLES.map((r) => {
                const m = ROLE_META[r];
                const act = this.onlineDraftFilterRole === r;
                const cnt = HERO_LIST.filter((h) => getWildRiftProfile(h.id).primaryPosition === r).length;
                return `
                  <button type="button" class="wr-filter-chip ${act ? 'active' : ''}" data-ofilter="${r}">
                    <img src="${act ? m.activeIconPath : m.iconPath}" alt="" />
                    <span>${m.label} (${cnt})</span>
                  </button>`;
              }).join('')}
            </div>`
              : ''
          }
          <div class="hero-grid draft-grid" id="online-hero-grid" style="--grid-cols:5"></div>

          <div class="draft-bottom-bar">
            <div class="draft-controls-right" style="width:100%;justify-content:space-between;">
              <div class="summoner-picker">
                <button type="button" class="sum-chip ${mySeat.secondarySummoner === 'ignite' ? 'active' : ''}" data-osum="ignite"><img src="./assets/ui/skills/summoner_ignite.png" alt="引燃" /><b>引燃</b></button>
                <button type="button" class="sum-chip ${mySeat.secondarySummoner === 'heal' ? 'active' : ''}" data-osum="heal"><img src="./assets/ui/skills/summoner_heal.png" alt="治疗" /><b>治疗</b></button>
                ${isFullRift ? `<button type="button" class="sum-chip ${mySeat.secondarySummoner === 'smite' ? 'active' : ''}" data-osum="smite"><img src="./assets/ui/summoners/smite.png" alt="惩戒" /><b>惩戒</b></button>` : ''}
              </div>
              <div class="keystone-icon-picker" id="online-keystone-select" title="核心基石符文">
                ${KEYSTONE_LIST.map(
                  (k) => `
                  <button type="button" class="rune-chip ${k.id === mySeat.keystoneId ? 'active' : ''}" data-orune="${k.id}" title="${k.name}：${k.desc}">
                    <img src="${k.iconPath}" alt="${k.name}" />
                  </button>`,
                ).join('')}
              </div>
              <button id="btn-online-lock" type="button" class="official-lockin-btn ${!hasPickedHero ? 'disabled' : mySeat.locked ? 'locked' : ''}" ${!hasPickedHero ? 'disabled' : ''}>
                <img class="lockin-bg-img" src="${!hasPickedHero ? './assets/ui/client/btn_lockin_disable.png' : './assets/ui/client/btn_lockin.png'}" alt="" />
                <span>${!hasPickedHero ? '请先选英雄' : mySeat.locked ? '已锁定 · 待好友' : `锁定 ${hero!.name}`}</span>
              </button>
            </div>
          </div>
        </main>

        <aside class="draft-team-col red">
          <div class="draft-col-title red">红队 (${reds.length})</div>
          <div class="draft-slot-list">${reds.map(renderSlot).join('')}</div>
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
      }`;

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
      btn.className = `hero-card ${h.id === mySeat.heroId ? 'selected-player' : ''}`;
      btn.dataset.heroId = h.id;
      const img = document.createElement('img');
      img.className = 'hero-card-img';
      img.loading = 'lazy';
      img.alt = h.name;
      bindImageWithFallback(img, getHeroSplashCandidates(h));
      const foot = document.createElement('div');
      foot.className = 'hero-card-foot';
      foot.innerHTML = `<span class="hero-card-name">${h.name}</span><span class="hero-card-role">${h.role}</span>`;
      btn.append(img, foot);
      btn.addEventListener('click', () => {
        audioManager.unlock();
        audioManager.playChampionChooseVo(h);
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
      audioManager.playSfx('champ_lock');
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
          { order: 1, isMe: false, name: AI_BOT_NAMES[0], sub: '匹配中自动补位' },
          { order: 2, isMe: false, name: AI_BOT_NAMES[1], sub: '匹配中自动补位' },
          { order: 0, isMe: true, name: `${playerProf.nickname} (房主)`, sub: `首选 ${prefMeta.label} · 次选 ${secMeta.label}` },
          { order: 3, isMe: false, name: AI_BOT_NAMES[2], sub: '匹配中自动补位' },
          { order: 4, isMe: false, name: AI_BOT_NAMES[3], sub: '匹配中自动补位' },
        ]
      : [{ order: 0, isMe: true, name: `${playerProf.nickname} (房主)`, sub: '极地大乱斗 · 璀璨翡翠 II' }];

    const mm = String(Math.floor(this.queueElapsedSec / 60)).padStart(2, '0');
    const ss = String(this.queueElapsedSec % 60).padStart(2, '0');
    const totalPlayers = isFullRift ? 10 : 2;
    const foundSoFar = Math.min(totalPlayers - 1, this.queueReadySlots * 2);

    this.container.innerHTML = `
      <div class="wr-room-root client-party-1to1 ${isMatching ? 'is-matching' : ''}">
        <div class="wr-room-bg">
          <img src="./assets/ui/lobby/queue_bg.jpg" alt="" />
          <video class="wr-room-magic-vid" src="${isMatching ? './assets/video/queue_loop.mp4' : './assets/video/party_status_loop.mp4'}" autoplay loop muted playsinline></video>
          <div class="wr-room-scrim"></div>
        </div>

        <header class="wr-room-header">
          <div class="wr-room-head-left">
            <button id="btn-back-home" type="button" class="wr-back-btn"><img class="wr-back-ico" src="./assets/ui/client/btn_lobby_back.png" alt="" />主大厅</button>
            <div class="wr-room-mode-chip">
              <img src="${isFullRift ? './assets/ui/lobby/map_sr.png' : './assets/ui/lobby/map_ha.png'}" alt="" />
              <div>
                <strong>${isFullRift ? '5V5 经典匹配 · 召唤师峡谷' : '极地大乱斗 · 嚎哭深渊'}</strong>
                <small>${isFullRift ? '设定偏好分路后寻找对局 · 匹配成功进入 BP 选人' : '匹配成功后进入极地选人阶段'}</small>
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
                const bannerImg = s.isMe
                  ? './assets/ui/client/current_player_banner.png'
                  : isReady
                    ? './assets/ui/lobby/banner_filled.png'
                    : './assets/ui/lobby/banner_empty.png';
                return `
                  <div class="wr-pedestal ${s.isMe ? 'me' : 'ai'} ${isReady ? 'ready' : ''}" data-seat-order="${s.order}">
                    <img class="wr-pedestal-banner-bg" src="${bannerImg}" alt="" />
                    ${s.isMe ? `<img class="wr-crown" src="./assets/ui/lobby/crown.png" alt="房主" />` : ''}
                    <div class="wr-pedestal-card summoner-only">
                      ${
                        s.isMe
                          ? `<div class="wr-summoner-medallion">
                               <img class="wr-summoner-avatar-img" src="./assets/ui/lobby/summoner_icon.jpg" alt="${playerProf.nickname}" />
                               <img class="wr-summoner-frame-img" src="./assets/ui/client/current_player_ring.png" alt="" />
                               <img class="wr-summoner-rank-mini" src="./assets/ui/lobby/emblem_emerald.png" alt="翡翠" />
                             </div>
                             ${
                               isFullRift
                                 ? `<div class="wr-pref-role-strip" title="点击切换本局偏好分路">
                                      ${ALL_ROLES.map((r) => {
                                        const m = ROLE_META[r];
                                        const act = r === this.playerRole;
                                        return `<button type="button" class="wr-pref-role-btn ${act ? 'active' : ''}" data-pref-role="${r}" title="首选分路：${m.label}"><img src="${act ? m.activeIconPath : m.iconPath}" alt="${m.short}" /></button>`;
                                      }).join('')}
                                    </div>`
                                 : ''
                             }`
                          : `<div class="wr-pedestal-ai-crest">
                               <img src="${isReady ? './assets/ui/client/player_joined.png' : './assets/ui/client/player_empty.png'}" class="wr-pedestal-ring" alt="" />
                               <span class="wr-pedestal-ai-badge">${isReady ? '已就位' : '待匹配'}</span>
                             </div>`
                      }
                      <div class="wr-pedestal-check ${isReady ? 'show' : ''}">
                        <img src="./assets/ui/lobby/check_accepted.png" alt="就绪" />
                      </div>
                    </div>
                    <div class="wr-pedestal-base"></div>
                    <div class="wr-pedestal-meta">
                      <b>${s.name}</b>
                      <small>${isReady && !s.isMe ? '队友已就位' : s.sub}</small>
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
                  <button id="btn-find-match" type="button" class="official-find-match-btn">
                    <img class="fm-bg-img" src="./assets/ui/client/btn_find_match.png" alt="" />
                    <span class="fm-label-stack">
                      <strong>寻找对局</strong>
                      <small>${isFullRift ? '匹配 10 名召唤师 · 成功后进入选人' : '匹配极地对手 · 成功后选人'}</small>
                    </span>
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

    this.container.querySelectorAll<HTMLButtonElement>('[data-pref-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (isMatching) return;
        const r = btn.dataset.prefRole as RoleSlotId;
        if (r === this.playerRole) return;
        this.preferredSecondaryRole = this.playerRole;
        this.selectPlayerRole(r, false);
        audioManager.playSfx('role_primary');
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
            <img class="wr-mf-linework-spin" src="./assets/ui/client/celebration_linework.png" alt="" />
            <img class="wr-mf-outer-spin" src="./assets/ui/client/celebration_ring.png" alt="" />
            <svg class="wr-mf-svg" viewBox="0 0 200 200" aria-hidden="true">
              <circle class="wr-mf-track" cx="100" cy="100" r="92"></circle>
              <circle id="wr-mf-arc" class="wr-mf-arc" cx="100" cy="100" r="92"
                stroke-dasharray="${circ.toFixed(1)}"
                stroke-dashoffset="${offset.toFixed(1)}"></circle>
            </svg>
            <div class="wr-mf-orbit-ring">${orbitPips}</div>
            <div class="wr-mf-core">
              <img class="wr-mf-map-icon" src="${this.mapTheme === 'mid' ? './assets/ui/lobby/map_sr.png' : './assets/ui/lobby/map_ha.png'}" alt="" />
              <h2>找到对局</h2>
              <span id="wr-mf-count" class="wr-mf-count">${this.matchFoundReadyCount} / ${totalPlayers} 就绪</span>
              <strong id="wr-mf-sec" class="wr-mf-sec">${this.matchFoundCountdown}s</strong>
            </div>
          </div>

          <p class="wr-mf-sub">
            ${this.mapTheme === 'mid' ? '全员集结完毕 · 接受后进入【分路落位 → BP 选人】' : '全员集结完毕 · 接受后进入【极地大乱斗选人】'}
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
   * 4. 1:1 OFFICIAL 5V5 PROGRESSIVE CHAMPION SELECT (Empty Slots -> Lock -> 5s Finalize)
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

    const visibleHeroes =
      !isFullRift || this.draftFilterRole === 'all'
        ? HERO_LIST
        : HERO_LIST.filter((h) => getWildRiftProfile(h.id).primaryPosition === this.draftFilterRole);

    const renderTeamSlot = (slot: TeamRosterSlot) => {
      const roleInfo = ROLE_META[slot.role];
      const revealed = slot.isHuman ? this.draftPlayerPicked : this.draftRevealedUids.has(slot.uid);
      const locked = slot.isHuman ? this.draftPlayerLocked : revealed;
      const isPicking =
        !locked && (slot.uid === this.draftActiveUid || (slot.isHuman && this.draftStage === 'picking'));
      const hCfg = revealed ? getHeroConfig(slot.heroId) : null;
      const avatarSrc = hCfg
        ? (getHeroAvatarCandidates(hCfg)[0] ?? hCfg.avatarPath)
        : './assets/ui/client/player_empty.png';
      const spinnerSrc = slot.isHuman
        ? './assets/ui/client/slot_spinner_gold.png'
        : slot.team === 'blue'
          ? './assets/ui/client/slot_spinner_blue.png'
          : './assets/ui/client/slot_spinner_red.png';
      const magicSrc = slot.isHuman
        ? './assets/ui/client/slot_magic_gold.png'
        : slot.team === 'blue'
          ? './assets/ui/client/slot_magic_blue.png'
          : './assets/ui/client/slot_magic_red.png';
      return `
        <div class="draft-slot ${slot.team} ${slot.isHuman ? 'human' : ''} ${!revealed ? 'empty-pick' : ''} ${isPicking ? 'picking-now' : ''} ${locked ? 'locked-in' : ''}">
          ${isPicking ? `<img class="draft-slot-magic-bg" src="${magicSrc}" alt="" />` : ''}
          <span class="draft-role-pill icon-pill" title="${roleInfo.label}">
            <img src="${slot.isHuman ? roleInfo.activeIconPath : roleInfo.iconPath}" alt="${roleInfo.short}" />
          </span>
          <div class="draft-slot-av-wrap">
            <img class="draft-slot-avatar ${!revealed ? 'placeholder' : ''}" src="${avatarSrc}" alt="${hCfg?.name ?? '待选'}" />
            <img class="draft-slot-ring" src="./assets/ui/client/slot_ring.png" alt="" />
            ${isPicking ? `<img class="draft-slot-spinner" src="${spinnerSrc}" alt="" />` : ''}
          </div>
          <div class="draft-slot-meta">
            <b>${hCfg ? `${hCfg.name}${locked ? ' ✓' : ''}` : slot.isHuman ? '请选择英雄...' : isPicking ? '正在选人...' : '等待中...'}</b>
            <small>${slot.isHuman ? '你 · ' + roleInfo.label : slot.displayName + ' · ' + roleInfo.label}</small>
          </div>
        </div>`;
    };

    const headerTitle = isFinalizing
      ? `最终整备 · 即将进入峡谷`
      : this.draftPlayerPicked
        ? `已预选 ${hero!.name} · 请点击锁定`
        : isFullRift
          ? `英雄选择 · ${activeRoleMeta.label}`
          : '极地大乱斗 · 英雄选择';

    const headerSub = isFinalizing
      ? '全员锁定完毕！可微调基石符文、召唤师技能与皮肤，倒计时结束自动出发'
      : '10 席位逐轮选人中 · 点击英雄预览语音与 3D 官模，选好后点击官方锁定按钮';

    this.container.innerHTML = `
      <div class="draft-backlight-layer" aria-hidden="true">
        <img src="./assets/ui/client/cs_backlight_blue.png" alt="" />
      </div>
      <div class="wr-timer-track draft ${isFinalizing ? 'finalizing' : ''}">
        <div id="wr-draft-timer-fill" class="wr-timer-fill" style="width:${(this.draftTimerSec / maxSec) * 100}%"></div>
      </div>

      <header class="select-header draft-header">
        <div class="select-brand">
          <h1>${headerTitle}</h1>
          <span>${headerSub}</span>
        </div>
        <div class="select-controls-top">
          <span class="wr-countdown-pill ${isFinalizing ? 'final' : ''}">${isFinalizing ? '整备' : '选人'} <strong id="wr-draft-sec">${this.draftTimerSec}s</strong></span>
          ${hero ? `<button id="btn-draft-toggle-3d" type="button" class="select-pill ${this.draftShow3dModal ? 'active' : ''}">3D 展示</button>` : ''}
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
                const cnt = HERO_LIST.filter((h) => getWildRiftProfile(h.id).primaryPosition === r).length;
                return `
                  <button type="button" class="wr-filter-chip ${active ? 'active' : ''}" data-filter="${r}">
                    <img src="${active ? m.activeIconPath : m.iconPath}" alt="" />
                    <span>${m.label} (${cnt})</span>
                  </button>`;
              }).join('')}
            </div>`
              : ''
          }

          <div class="hero-grid draft-grid ${this.draftPlayerLocked ? 'locked-grid' : ''}" id="hero-grid"></div>

          <div class="draft-bottom-bar">
            <div class="draft-hero-brief">
              <img id="detail-avatar" class="draft-brief-avatar ${!hero ? 'placeholder' : ''}" src="${hero ? (getHeroAvatarCandidates(hero)[0] ?? hero.avatarPath) : './assets/ui/client/player_empty.png'}" alt="${hero?.name ?? '待选'}" />
              <div class="draft-brief-info">
                <div class="draft-brief-name">
                  <strong>${hero ? hero.name : '请选择英雄'}</strong>
                  <span>${hero ? `${hero.title} · ${hero.role}` : `${activeRoleMeta.label} · 点击上方头像预选`}</span>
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
              <div class="keystone-icon-picker" id="keystone-select" title="点击切换 4 大官方核心基石符文">
                ${KEYSTONE_LIST.map(
                  (k) => `
                  <button type="button" class="rune-chip ${k.id === this.playerKeystone ? 'active' : ''}" data-rune="${k.id}" title="${k.name}：${k.desc}">
                    <img src="${k.iconPath}" alt="${k.name}" />
                  </button>`,
                ).join('')}
              </div>
              ${
                hero && hero.skins && hero.skins.length > 1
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
              <button id="btn-enter-rift" type="button" class="official-lockin-btn ${!this.draftPlayerPicked ? 'disabled' : isFinalizing ? 'finalizing' : ''}" ${!this.draftPlayerPicked ? 'disabled' : ''}>
                <img class="lockin-bg-img" src="${!this.draftPlayerPicked ? './assets/ui/client/btn_lockin_disable.png' : './assets/ui/client/btn_lockin.png'}" alt="" />
                <span>${!this.draftPlayerPicked ? '请先选英雄' : isFinalizing ? `立即出发 (${this.draftTimerSec}s)` : `锁定 ${hero!.name}`}</span>
              </button>
            </div>
          </div>
        </main>

        <aside class="draft-team-col red">
          <div class="draft-col-title red">敌方红队 (${reds.length})</div>
          <div class="draft-slot-list">${reds.map(renderTeamSlot).join('')}</div>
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

    // Bind Official 4 Keystone Rune Icon Buttons
    this.container.querySelectorAll<HTMLButtonElement>('.rune-chip[data-rune]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.playerKeystone = btn.dataset.rune as KeystoneId;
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

    // Bind Hero Grid (only revealed AI picks show 队友/敌方 tags!)
    const grid = this.container.querySelector('#hero-grid')!;
    const allyHeroSet = new Set(
      blues.filter((b) => !b.isHuman && this.draftRevealedUids.has(b.uid)).map((b) => b.heroId),
    );
    const enemyHeroSet = new Set(reds.filter((r) => this.draftRevealedUids.has(r.uid)).map((r) => r.heroId));

    for (const h of visibleHeroes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hero-card';
      btn.dataset.heroId = h.id;
      const isMine = this.draftPlayerPicked && h.id === this.playerHeroId;
      if (isMine) btn.classList.add('selected-player');
      else if (allyHeroSet.has(h.id)) btn.classList.add('selected-ally');
      else if (enemyHeroSet.has(h.id)) btn.classList.add('selected-enemy');
      if (isFullRift && recommendedSet.has(h.id)) btn.classList.add('lane-rec');

      const img = document.createElement('img');
      img.className = 'hero-card-img';
      img.loading = 'lazy';
      img.alt = h.name;
      bindImageWithFallback(img, getHeroSplashCandidates(h));

      const foot = document.createElement('div');
      foot.className = 'hero-card-foot';
      foot.innerHTML = `<span class="hero-card-name">${h.name}</span><span class="hero-card-role">${h.role}</span>`;
      btn.append(img, foot);

      if (isMine) {
        const tag = document.createElement('span');
        tag.className = 'hero-pick-tag player';
        tag.textContent = this.draftPlayerLocked ? '已锁定' : '预选';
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
        if (this.draftPlayerLocked) return;
        audioManager.unlock();
        this.draftPlayerPicked = true;
        this.playerHeroId = h.id;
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

    // Bind selected hero 4 skill icons when picked
    const skillsList = this.container.querySelector('#detail-skills-list')!;
    if (hero) {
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
