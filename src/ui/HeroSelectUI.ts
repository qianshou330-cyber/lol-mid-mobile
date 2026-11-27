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
  private playerKeystone: KeystoneId = 'conqueror';
  private summonerManuallyPicked = false;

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
              audioManager.playBgm('champ_select');
            }
            this.phase = 'online_draft';
          } else if (state.phase === 'room') {
            if (this.phase === 'online_draft') audioManager.stopBgm();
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
    audioManager.stopBgm();
    this.matchAcceptedFlash = false;
    this.container.classList.remove('hidden');
    if (keepOnlineRoom && roomClient.isConnectedInRoom() && this.onlineState) {
      this.phase = 'online_room';
      this.homeDrawer = 'none';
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
   * 1. AUTHENTIC WILD RIFT HOME LOBBY (Main Menu + Showcase + Drawers)
   * ============================================================================ */
  private renderHomeLobby(): void {
    const hero = getHeroConfig(this.showcaseHeroId);
    const profile = getWildRiftProfile(this.showcaseHeroId);
    const playerProf = loadPlayerProfile();
    const totalGames = playerProf.history.length;
    const wins = playerProf.history.filter((h) => h.won).length;
    const winPct = totalGames > 0 ? Math.round((wins / totalGames) * 100) : 62;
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

        <!-- 顶部手游状态栏：左（可点击改昵称的召唤师档案 + 战绩胜率） / 右（蓝色精粹 + 画质 + 声音） -->
        <header class="wr-home-topbar">
          <button id="btn-edit-nickname" type="button" class="wr-profile-pill wr-profile-btn" title="点击修改召唤师昵称">
            <div class="wr-avatar-crest">
              <img class="wr-avatar-photo" src="./assets/ui/lobby/summoner_icon.jpg" alt="召唤师" />
              <img class="wr-avatar-ring" src="./assets/ui/lobby/ring_player.png" alt="" />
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

        <!-- 底部手游导航栏（左下：好友开黑 / 英雄图鉴 / 装备库 / 战绩） + 右下超大【开始】按钮 -->
        <footer class="wr-home-bottombar">
          <nav class="wr-home-nav">
            <button id="btn-open-friends" type="button" class="wr-nav-tile friends-cta ${this.homeDrawer === 'friends' ? 'active' : ''}">
              <span class="wr-nav-icon"><img class="wr-nav-img-ico" src="./assets/ui/lobby/map_sr.png" alt="" /></span>
              <span class="wr-nav-text"><b>好友开黑</b><small>建房/房间码联机</small></span>
            </button>
            <button id="btn-open-champions" type="button" class="wr-nav-tile ${this.homeDrawer === 'champions' ? 'active' : ''}">
              <span class="wr-nav-icon"><img class="wr-nav-img-ico" src="./assets/ui/eog/helmet_emblem.png" alt="" /></span>
              <span class="wr-nav-text"><b>英雄图鉴</b><small>10 位官方 3D</small></span>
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

    // Bind Home events
    this.container.querySelector('#btn-edit-nickname')?.addEventListener('click', () => {
      audioManager.unlock();
      audioManager.playSfx('ui_click');
      this.homeDrawer = this.homeDrawer === 'nickname' ? 'none' : 'nickname';
      this.render();
    });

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
      this.playerKeystone = getRecommendedKeystone(next.id);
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
    this.container.querySelector('#btn-open-friends')?.addEventListener('click', () => {
      audioManager.unlock();
      audioManager.playSfx('ui_click');
      this.onlineError = '';
      this.homeDrawer = this.homeDrawer === 'friends' ? 'none' : 'friends';
      this.render();
    });
    this.container.querySelector('#btn-open-history')?.addEventListener('click', () => {
      audioManager.unlock();
      audioManager.playSfx('ui_click');
      this.homeDrawer = this.homeDrawer === 'history' ? 'none' : 'history';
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
    const hero = getHeroConfig(mySeat.heroId);
    const isFullRift = st.mapTheme === 'mid';
    const blues = st.seats.filter((s) => s.team === 'blue');
    const reds = st.seats.filter((s) => s.team === 'red');

    const renderSlot = (seat: RoomStateSnapshot['seats'][number]) => {
      const cfg = getHeroConfig(seat.heroId);
      const role = ROLE_META[seat.role];
      const av = getHeroAvatarCandidates(cfg)[0] ?? cfg.avatarPath;
      const isMe = seat.peerId === myPeerId;
      return `
        <div class="draft-slot ${seat.team} ${isMe ? 'human' : ''}">
          <span class="draft-role-pill icon-pill" title="${role.label}"><img src="${isMe ? role.activeIconPath : role.iconPath}" alt="${role.short}" /></span>
          <img class="draft-slot-avatar" src="${av}" alt="${cfg.name}" />
          <div class="draft-slot-meta">
            <b>${cfg.name}${seat.peerId && seat.locked ? ' ✓' : ''}</b>
            <small>${seat.displayName}${isMe ? ' (你)' : ''}</small>
          </div>
        </div>`;
    };

    this.container.innerHTML = `
      <header class="select-header draft-header">
        <div class="select-brand">
          <h1 class="select-title">好友同步选人 · 房间 ${st.roomCode} (${mySeat.team === 'red' ? '红方' : '蓝方'})</h1>
        </div>
        <div class="select-controls-top">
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
          <div class="hero-grid draft-grid" id="online-hero-grid" style="--grid-cols:5"></div>

          <div class="draft-bottom-bar">
            <div class="draft-controls-right" style="width:100%;justify-content:space-between;">
              <div class="summoner-picker">
                <button type="button" class="sum-chip ${mySeat.secondarySummoner === 'ignite' ? 'active' : ''}" data-osum="ignite"><img src="./assets/ui/skills/summoner_ignite.png" alt="引燃" /><b>引燃</b></button>
                <button type="button" class="sum-chip ${mySeat.secondarySummoner === 'heal' ? 'active' : ''}" data-osum="heal"><img src="./assets/ui/skills/summoner_heal.png" alt="治疗" /><b>治疗</b></button>
                ${isFullRift ? `<button type="button" class="sum-chip ${mySeat.secondarySummoner === 'smite' ? 'active' : ''}" data-osum="smite"><img src="./assets/ui/summoners/smite.png" alt="惩戒" /><b>惩戒</b></button>` : ''}
              </div>
              <select id="online-keystone-select" title="核心基石符文">
                ${KEYSTONE_LIST.map((k) => `<option value="${k.id}" ${k.id === mySeat.keystoneId ? 'selected' : ''}>${k.name}</option>`).join('')}
              </select>
              <button id="btn-online-lock" type="button" class="hex-btn primary draft-lock-btn">
                ${mySeat.locked ? '已锁定 · 等待好友' : `锁定 ${hero.name}`}
              </button>
            </div>
          </div>
        </main>

        <aside class="draft-team-col red">
          <div class="draft-col-title red">红队 (${reds.length})</div>
          <div class="draft-slot-list">${reds.map(renderSlot).join('')}</div>
        </aside>
      </div>`;

    const grid = this.container.querySelector('#online-hero-grid')!;
    for (const h of HERO_LIST) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `hero-card ${h.id === mySeat.heroId ? 'selected-player' : ''}`;
      const img = document.createElement('img');
      img.className = 'hero-card-img';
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

    this.container.querySelectorAll<HTMLButtonElement>('[data-osum]').forEach((b) => {
      b.addEventListener('click', () => {
        audioManager.playSfx('ui_click');
        roomClient.send({ type: 'update_pick', secondarySummoner: b.dataset.osum as SecondarySummonerId });
      });
    });

    this.container.querySelector('#online-keystone-select')?.addEventListener('change', (ev) => {
      roomClient.send({ type: 'update_pick', keystoneId: (ev.target as HTMLSelectElement).value as KeystoneId });
    });

    this.container.querySelector('#btn-online-lock')?.addEventListener('click', () => {
      audioManager.playSfx('champ_lock');
      roomClient.send({ type: 'update_pick', locked: !mySeat.locked });
    });

    this.container.querySelector('#btn-online-force-launch')?.addEventListener('click', () => {
      audioManager.playSfx('champ_lock');
      roomClient.send({ type: 'launch_match' });
    });

    this.container.querySelector('#btn-online-back-room')?.addEventListener('click', () => {
      if (isHost) roomClient.send({ type: 'return_to_room' });
      else {
        this.phase = 'online_room';
        this.render();
      }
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
              <select id="keystone-select" title="核心基石符文（征服者/电刑/致命节奏/不灭之握）">
                ${KEYSTONE_LIST.map((k) => `<option value="${k.id}" ${k.id === this.playerKeystone ? 'selected' : ''}>${k.name}</option>`).join('')}
              </select>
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
        this.playerKeystone = getRecommendedKeystone(h.id);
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

    this.container.querySelector('#keystone-select')?.addEventListener('change', (ev) => {
      this.playerKeystone = (ev.target as HTMLSelectElement).value as KeystoneId;
      this.rebuildRoster();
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
