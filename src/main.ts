import './styles/main.css';
import { getHeroSplashCandidates, getSummonerIconCandidates } from './assets/AssetManager';
import { audioManager } from './assets/AudioManager';
import { BootPreloader } from './assets/BootPreloader';
import { KEYSTONE_BY_ID, getRecommendedKeystone } from './config/keystones';
import { loadPlayerProfile, updatePlayerSettings, type PlayerSettings } from './config/playerProfile';
import { ROLE_META } from './config/riftMap';
import { resolveOwnedSkinId } from './config/skinEconomy';
import { RenderEngine } from './engine/RenderEngine';
import { GameWorld } from './gameplay/GameWorld';
import { HERO_REGISTRY, getHeroConfig } from './heroes/heroRegistry';
import { DesktopInputManager } from './input/DesktopInputManager';
import { TouchInputManager } from './input/TouchInputManager';
import { roomClient } from './net/RoomClient';
import { HeroSelectUI, type HeroSelectStartPayload } from './ui/HeroSelectUI';
import { HUDManager } from './ui/HUDManager';
import { OverheadBarsOverlay } from './ui/OverheadBarsOverlay';
import { viewportStage } from './ui/ViewportStage';
import { buildVsLoadingRouteMapHtml } from './ui/WildRiftClientModals';
import type { QualityLevel } from './types/game';

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function initOfficialUiSpriteVars(): void {
  const root = document.documentElement.style;
  const base = document.baseURI;
  const sprites: Record<string, string> = {
    '--ri-fill-self': './assets/ui/healthbars/fill_self.png',
    '--ri-fill-ally': './assets/ui/healthbars/fill_ally.png',
    '--ri-fill-enemy': './assets/ui/healthbars/fill_enemy.png',
    '--ri-fill-energy': './assets/ui/healthbars/fill_energy.png',
    '--ri-fill-flow': './assets/ui/healthbars/fill_flow.png',
    '--ri-fill-shield': './assets/ui/healthbars/fill_shield.png',
    '--ri-hud-hp': './assets/ui/healthbars/hud_hp_fill.png',
    '--ri-hud-mana': './assets/ui/healthbars/hud_mana_fill.png',
    '--ri-hud-energy': './assets/ui/healthbars/hud_energy_fill.png',
    '--ri-hud-flow': './assets/ui/healthbars/hud_flow_fill.png',
    '--ri-hud-lvlup': './assets/ui/healthbars/hud_lvlup_btn.png',
    '--ri-cursor-hand': './assets/ui/cursors/hand.png',
    '--ri-cursor-enemy': './assets/ui/cursors/enemy.png',
    '--ri-cursor-shop': './assets/ui/cursors/shop.png',
  };
  for (const [prop, rel] of Object.entries(sprites)) {
    const resolved = new URL(rel, base).href;
    if (prop.startsWith('--ri-cursor-')) {
      root.setProperty(prop, `url("${resolved}") 4 4, pointer`);
    } else {
      root.setProperty(prop, `url("${resolved}")`);
    }
  }
}

function registerAssetServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;
  const isDev = Boolean((import.meta as unknown as { env?: { DEV?: boolean } }).env?.DEV);
  if (isDev) return;
  window.addEventListener('load', () => {
    void navigator.serviceWorker.register('./sw.js').catch(() => {
      // Non-fatal if SW disabled in private browsing
    });
  });
}

function detectDefaultQuality(): QualityLevel {
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  return isTouch ? 'medium' : 'high';
}

async function bootstrap(): Promise<void> {
  viewportStage.init();
  initOfficialUiSpriteVars();
  registerAssetServiceWorker();

  // Prevent iOS Safari pinch zoom & context menu long-press
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('contextmenu', (e) => e.preventDefault());

  // Run 4-stage boot preloader; mount client lobby early once manifest is ready so zero pop-in occurs
  const bootPreloader = new BootPreloader();
  let resolveManifestReady!: () => void;
  const manifestReadyPromise = new Promise<void>((resolve) => {
    resolveManifestReady = resolve;
  });
  const bootPromise = bootPreloader
    .run({
      onManifestReady: () => resolveManifestReady(),
    })
    .catch(() => {
      resolveManifestReady();
    });
  await manifestReadyPromise;
  void bootPromise;

  const canvasRoot = document.getElementById('canvas-root')!;
  const overheadLayer = document.getElementById('overhead-layer')!;
  const hudLayer = document.getElementById('hud-layer')!;
  const selectLayer = document.getElementById('hero-select-layer')!;
  const loadingOverlay = document.getElementById('loading-overlay')!;
  const loadingBarFill = document.getElementById('loading-bar-fill')!;
  const loadingPctLabel = document.getElementById('loading-pct-label');
  const loadingDetail = document.getElementById('loading-detail')!;
  const loadingTitle = document.getElementById('loading-title')!;
  const loadingMapIcon = document.getElementById('loading-map-icon') as HTMLImageElement | null;
  const loadingBgImg = document.getElementById('loading-bg-img') as HTMLImageElement | null;
  const loadingBlueRow = document.getElementById('loading-blue-row');
  const loadingRedRow = document.getElementById('loading-red-row');

  const profile = loadPlayerProfile();
  audioManager.setBgmVolume(profile.settings.bgmVolume);
  audioManager.setSfxVolume(profile.settings.sfxVolume);
  audioManager.setMuted(Boolean(profile.settings.muted));
  audioManager.onMuteChange((muted) => {
    updatePlayerSettings({ muted });
  });

  const initialQuality = profile.settings.preferredQuality ?? detectDefaultQuality();
  const renderEngine = new RenderEngine(canvasRoot, initialQuality);
  const overheadOverlay = new OverheadBarsOverlay(overheadLayer);

  let lastStartPayload: HeroSelectStartPayload | null = null;
  let inActiveMatch = false;
  let hudManager!: HUDManager;
  let world!: GameWorld;

  const touchInput = new TouchInputManager({
    onFirstGesture: () => audioManager.unlock(),
    onMoveVector: (dx, dz) => world.setPlayerMove(dx, dz),
    onAutoAttackStart: (mode) => world.setHoldingAutoAttack(true, mode),
    onAutoAttackEnd: () => world.setHoldingAutoAttack(false),
    onRecallTap: () => world.triggerPlayerRecall(),
    onSkillAimStart: (slot, aim) => world.handleSkillAimUpdate(slot, aim),
    onSkillAimMove: (slot, aim) => world.handleSkillAimUpdate(slot, aim),
    onSkillRelease: (slot, aim) => world.handleSkillRelease(slot, aim),
    onSummonerAimStart: (slot, aim) => world.handleSummonerAimUpdate(slot, aim),
    onSummonerAimMove: (slot, aim) => world.handleSummonerAimUpdate(slot, aim),
    onSummonerRelease: (slot, aim) => world.handleSummonerRelease(slot, aim),
  });

  const desktopInput = new DesktopInputManager(renderEngine.camera, {
    onFirstGesture: () => audioManager.unlock(),
    onMoveVector: (dx, dz) => world.setPlayerMove(dx, dz),
    onMoveTarget: (pt, showRipple) => world.setPlayerMoveTarget(pt, showRipple),
    onSkillCast: (slot, pt) => world.handleDesktopSkillCast(slot, pt),
    onSummonerCast: (slot, pt) => world.handleDesktopSummonerCast(slot, pt),
    onAutoAttack: (mode) => world.triggerPlayerAutoAttack(mode),
    onRecall: () => world.triggerPlayerRecall(),
    onPlaceWard: () => world.placePlayerWard(),
    onPing: (kind) => world.triggerPlayerPing(kind),
    onBootEnchant: () => world.triggerPlayerBootEnchant(),
    onSummonHerald: () => world.triggerPlayerSummonHerald(),
    onMasteryEmote: () => world.triggerPlayerMasteryEmote(),
  });

  const applyAllSettings = (settings: PlayerSettings) => {
    audioManager.setBgmVolume(settings.bgmVolume);
    audioManager.setSfxVolume(settings.sfxVolume);
    touchInput.setJoystickConfig(settings.joystickMode, settings.joystickSensitivity);
    world.setTargetPriority(settings.targetPriority);
    const mirror = world.localTeam === 'red' && settings.redSideMirrorCamera;
    renderEngine.setMirroredView(mirror);
    touchInput.setMirroredView(mirror);
    desktopInput.setMirroredView(mirror);
    hudManager?.setMirroredView(mirror);
  };

  world = new GameWorld(renderEngine, {
    onHudUpdate: (snap) => hudManager.update(snap),
    onAnnounce: (text, tone, iconPath) => hudManager.showAnnouncement(text, tone, iconPath),
    onHeroSwapped: (heroId) => {
      overheadOverlay.clear();
      hudManager.syncHeroIcons(heroId);
    },
    onMatchEnd: (winner, snap) => {
      inActiveMatch = false;
      canvasRoot.classList.remove('dead-spectate');
      touchInput.setEnabled(false);
      desktopInput.setEnabled(false);
      hudManager.showMatchEnd(winner, snap);
    },
    onNexusCinematicStart: () => {
      inActiveMatch = false;
      canvasRoot.classList.remove('dead-spectate');
      touchInput.setEnabled(false);
      desktopInput.setEnabled(false);
      hudManager.enterNexusCinematicMode();
    },
    onNexusScreenFlash: (color) => {
      hudManager.triggerScreenFlash(color);
    },
    onNexusRevealCrest: (winner, theme, localTeam) => {
      hudManager.showNexusAnimatedCrest(winner, theme, localTeam, () => {
        world.skipCinematicToDashboard();
      });
    },
  });

  if (new URLSearchParams(window.location.search).get('verify') === '1') {
    (window as unknown as Record<string, unknown>).__RIFT_VERIFY__ = {
      getBootState: () => bootPreloader.getState(),
      previewBootSplash: (pct: number | null = 55) => bootPreloader.previewAt(pct),
      getViewportStageState: () => viewportStage.getDiagnostics(),
      destroyInhibitor: (team: 'blue' | 'red' = 'red') => world.verifyDestroyInhibitorAndFocus(team),
      explodeNexus: (winner: 'blue' | 'red' = 'blue') => world.verifyTriggerNexusExplosion(winner),
      skipCinematic: () => world.skipCinematicToDashboard(),
      // Module 7 — Official 4.5s Nexus Explosion Cinematic & PostFX
      seekNexusCinematic: (targetSec: number) => world.seekNexusCinematic(targetSec),
      getNexusCinematicState: () => world.getNexusCinematicState(),
      canTapSkipNexusCinematic: () => world.canTapSkipNexusCinematic(),
      tryTapSkipNexusCinematic: () => world.tryTapSkipNexusCinematic(),
      notifyCrestUserInteracted: () => world.notifyCrestUserInteracted(),
      // Module 5 — 35-Hero Death Anims, .lanim Audit, Garen Q / 3-Tier A-Key, Windup Scheduler & 12 Skill Upgrades
      killHero: (which: 'player' | 'enemy' = 'enemy', respawnSec?: number) => world.verifyKillHero(which, respawnSec),
      getDeathVisualState: (which: 'player' | 'enemy' = 'enemy') => world.verifyGetDeathVisualState(which),
      auditAll35LanimMappings: () => world.verifyAuditAll35LanimMappings(),
      setupGarenPriorityTest: (opts?: Parameters<GameWorld['verifySetupGarenPriorityTest']>[0]) => {
        bootPreloader.dismissImmediately();
        return world.verifySetupGarenPriorityTest(opts);
      },
      pressAutoAttack: (mode?: import('./types/game').AttackTargetMode) => world.verifyPressAutoAttack(mode),
      setPlayerMove: (dx: number, dz: number) => world.verifySetPlayerMove(dx, dz),
      setTargetPriority: (mode: import('./config/playerProfile').TargetPriorityMode) => world.verifySetTargetPriority(mode),
      lockTarget: (uid: string | null) => world.verifyLockTarget(uid),
      getLastAutoAttackTarget: () => world.verifyGetLastAutoAttackTarget(),
      getPendingCastState: () => world.verifyGetPendingCastState(),
      applyStatusToHero: (
        which: 'player' | 'enemy',
        type: import('./types/combat').StatusEffect['type'],
        duration?: number,
        value?: number,
      ) => world.verifyApplyStatusToHero(which, type, duration, value),
      placeEnemyAllyBlocker: (dist: number) => world.verifyPlaceEnemyAllyBlocker(dist),
      getActiveTetherCount: () => world.verifyGetActiveTetherCount(),
      getUnitArmorDebug: (which: 'player' | 'enemy') => world.verifyGetUnitArmorDebug(which),
      castSkillWithAim: (slot: import('./types/hero').SkillSlot, tx: number, tz: number, isQuickTap?: boolean) =>
        world.verifyCastSkillWithAim(slot, tx, tz, isQuickTap),
      // Module 8 — 1:1 Zero-NPC Fountain, Remote Global Shop, Auto Quick-Buy & AI Parity
      getFountainAudit: () => world.getFountainAudit(),
      setPlayerPos: (x: number, z: number) => world.verifySetPlayerPos(x, z),
      setPlayerGold: (gold: number) => world.verifySetPlayerGold(gold),
      getQuickBuyState: () => {
        const hero = world.playerHero;
        const qb = hudManager.getQuickBuyDebugState();
        const overheadFountainCartActive =
          overheadOverlay.isFountainCartActive() || Boolean(document.querySelector('.oh-level-badge.fountain-cart'));
        const overheadRemoteCartActive =
          overheadOverlay.isRemoteCartActive() || Boolean(document.querySelector('.oh-remote-cart-badge:not(.hidden)'));
        return {
          gold: hero ? Math.floor(hero.gold) : 0,
          ownedItemIds: hero ? [...hero.ownedItemIds] : [],
          ad: hero ? Math.round(hero.getAttackDamage()) : 0,
          maxHp: hero ? Math.round(hero.maxHp) : 0,
          isInFountain: world.isPlayerInFountain(),
          canUseShop: world.canPlayerUseShop(),
          hasAffordableQuickBuy: world.hasAffordableQuickBuy(),
          visibleCards: qb.visibleCards,
          shopBtnGlow: qb.shopBtnGlow,
          overheadCartActive: overheadFountainCartActive || overheadRemoteCartActive,
          overheadFountainCartActive,
          overheadRemoteCartActive,
        };
      },
      getAiItemsSnapshot: () => world.getAiItemsSnapshot(),
      setupSkillDemo: (opts?: { heroId?: import('./types/hero').HeroId; injureAllies?: boolean; enemyDist?: number }) => {
        bootPreloader.dismissImmediately();
        return world.verifySetupSkillDemo(opts);
      },
      castSkill: (slot: import('./types/hero').SkillSlot, targetKind?: 'enemy' | 'ally' | 'self') =>
        world.verifyCastSkill(slot, targetKind),
      stepSim: (sec = 0.45, dt = 0.03) => {
        const steps = Math.max(1, Math.round(sec / dt));
        for (let i = 0; i < steps; i++) world.update(dt, i < steps - 1);
        if (world.playerHero) {
          overheadOverlay.update(
            renderEngine.camera,
            world.getAllUnits(),
            world.vfx.getPopups(),
            world.playerHero.getAttackDamage(),
            world.isPlayerInFountain(),
            world.hasAffordableQuickBuy(),
          );
        }
      },
      getState: () => world.verifyGetCombatState(),
      previewRecall: (progress = 0.45) => world.verifyPreviewRecall(progress),
      previewIndicator: (slot: import('./types/hero').SkillSlot | null, isCancelling = false) =>
        world.verifyPreviewIndicator(slot, isCancelling),
      peekUv: (u: number, v: number) => world.verifyPeekUv(u, v),
      clearPeek: () => world.verifyClearPeek(),
      getJungleAudit: () => world.verifyGetJungleAudit(),
      killMonster: (campId: string) => world.verifyKillMonster(campId),
      spawnAlliedHerald: () => world.verifySpawnAlliedHerald(),
      getAlliedHeraldsAudit: () => world.verifyGetAlliedHeraldsAudit(),
      getMinionFlashAudit: () => world.verifyGetMinionFlashAudit(),
      getOverheadViewport: () => overheadOverlay.getViewportSize(),
      simulateCampAggro: (campId: string) => world.verifySimulateCampAggro(campId),
      advanceJungleTime: (sec: number) => world.verifyAdvanceJungleTime(sec),
      getAudioDiagnostics: () => audioManager.getDiagnostics(),
      audioOps: {
        unlock: () => audioManager.unlock(),
        playSfx: (name: import('./assets/AudioManager').SfxName, gainScale?: number, pan?: number) =>
          audioManager.playSfx(name, undefined, gainScale, pan),
        playSfxPanned: (name: import('./assets/AudioManager').SfxName, pan: number, gainScale = 1.0) =>
          audioManager.playSfx(name, undefined, gainScale, pan),
        playMonsterSfx: (
          kind: import('./types/game').JungleCampKind,
          event: import('./assets/AudioManager').MonsterSfxEvent,
          gainScale = 1.0,
          pan = 0,
        ) => audioManager.playMonsterSfx(kind, event, gainScale, pan),
        preloadMonsterAudio: () => audioManager.preloadMonsterAudio(),
        playChooseVo: (heroId: import('./types/hero').HeroId) => audioManager.playChampionChooseVo(getHeroConfig(heroId)),
        playBanVo: (heroId: import('./types/hero').HeroId) => audioManager.playChampionBanVo(getHeroConfig(heroId)),
        playHeroSig: (heroId: import('./types/hero').HeroId) => audioManager.playHeroSignatureSfx(heroId),
        playHeroSkillSfx: (
          heroId: import('./types/hero').HeroId,
          slot: 'Q' | 'W' | 'E' | 'R',
          fallback: import('./assets/AudioManager').SfxName = 'skill_slash',
          pan = 0,
        ) => audioManager.playHeroSkillSfx(heroId, slot, fallback, 1.0, pan),
        playHeroCombatVo: (
          heroId: import('./types/hero').HeroId,
          kind: import('./assets/AudioManager').HeroCombatVoKind,
          bypassCooldown = true,
        ) => audioManager.playHeroCombatVo(heroId, kind, bypassCooldown),
        preloadHeroAudio: (heroId: import('./types/hero').HeroId) => audioManager.preloadHeroAudio(heroId),
        playAnnouncer: (key: import('./assets/AudioManager').AnnouncerKey) => audioManager.playAnnouncer(key),
        clearAnnouncerQueue: () => audioManager.clearAnnouncerQueue(),
        setMuted: (m: boolean) => audioManager.setMuted(m),
        setBgmVolume: (v: number) => audioManager.setBgmVolume(v),
        setSfxVolume: (v: number) => audioManager.setSfxVolume(v),
        playBgm: (t: import('./assets/AudioManager').BgmTrackName | null) => audioManager.playBgm(t),
      },
      verifyCombatFixes: () => world.verifyV181CombatFixes(),
      verifyMapOverhaul: () => world.verifyV190MapOverhaul(),
      v220Showcase: (mode: 'herald_pit' | 'herald_summon' | 'zhonya_crit') => world.verifyV220Showcase(mode),
      v230Showcase: (mode: 'elder_soul' | 'death_recap' | 'cast_windup' | 'recall_anim') =>
        world.verifyV230Showcase(mode),
      v240Showcase: (mode: 'mid_reference' | 'hero_run_pose' | 'outer_edge' | 'jungle_dragon') =>
        world.verifyV240Showcase(mode),
      v250Showcase: (
        mode:
          | 'brush_stealth'
          | 'top_brushes'
          | 'turret_ring_hidden'
          | 'turret_ring_dive_and_hit'
          | 'turret_attacked_hitflash'
          | 'dead_cooldowns'
          | 'jungle_no_tether'
          | 'minion_wall_stress'
          | 'siege_and_scaling'
          | 'yasuo_windwall_and_tornado'
          | 'combat_impacts',
      ) => world.verifyV250Showcase(mode),
      v260Showcase: (
        mode:
          | 'airwall_walk_audit'
          | 'ai_no_stuck_roam'
          | 'ai_turret_siege_wait'
          | 'ai_turret_siege_push'
          | 'ai_turret_siege_retreat'
          | 'perf_telemetry',
      ) => world.verifyV260Showcase(mode),
      v261Audit: (
        mode:
          | 'all4_gates_audit'
          | 'frame_gate_blue'
          | 'frame_gate_red'
          | 'full_map_walk_audit'
          | 'audit_all_35_champions_skills'
          | 'complete_match_lifecycle',
      ) => world.verifyV261FullAudit(mode),
      getTouchDiagnostics: () => touchInput.getDiagnostics(),
      getRenderTelemetry: () => renderEngine.getRenderTelemetry(),
      getHeroAnimDiagnostics: () => world.verifyGetHeroAnimDiagnostics(),
      previewPingWheel: (dir: import('./types/game').PingKind | null, cx?: number, cy?: number) =>
        hudManager.previewPingWheel(dir, cx, cy),
      getRoomClient: () => roomClient,
      triggerPing: (kind: import('./types/game').PingKind, u: number, v: number) => world.verifyTriggerPing(kind, u, v),
      triggerPlant: (plantId: string) => world.verifyTriggerPlant(plantId),
      verifyAramRelics: () => world.verifyAramRelics(),
    };
  }

  // Wire Host/Guest multiplayer network transport
  world.setNetworkHandlers({
    onHostBroadcastState: (packet) => roomClient.sendHostState(packet),
    onGuestSendCmd: (uid, cmd) => roomClient.sendGuestCmd(uid, cmd),
  });
  roomClient.setCallbacks({
    onGuestCmd: (_peerId, uid, cmd) => world.applyRemotePlayerCommand(uid, cmd),
    onHostState: (packet) => world.applyRemoteWorldSnapshot(packet),
    onPeerPresence: (_peerId, uid, connected, nickname) => {
      world.setPeerOfflineTakeover(uid, !connected, nickname);
    },
    onPingMs: (ms) => world.setNetPingMs(ms),
  });

  const loadingTipBanner = document.getElementById('loading-tip-banner');
  const loadingRouteMapHost = document.getElementById('loading-route-map-host');
  const btnLoadingRouteMap = document.getElementById('btn-loading-route-map');
  const btnLoadingFlipCards = document.getElementById('btn-loading-flip-cards');
  const btnLoadingCheer = document.getElementById('btn-loading-cheer');

  const LOADING_TIPS = [
    '装备和增幅效果提供的伤害增幅与减免同样会影响真实伤害。',
    '巴龙路英雄前期较不易被干扰，通常前往大龙坑附近的巴龙路发育。',
    '插眼点亮河道草丛与龙坑视野，能第一时间掌控元素亚龙与峡谷先锋。',
    '金币达标时左上角会自动弹出推荐装备卡，全图随时随地单指秒买！',
  ];
  let loadingRouteMapOpen = false;
  let loadingCardsFlipped = false;
  let lastLoadingPayload: HeroSelectStartPayload | null = null;

  const syncLoadingRouteMap = () => {
    if (!loadingRouteMapHost) return;
    if (!loadingRouteMapOpen || !lastLoadingPayload) {
      loadingRouteMapHost.classList.add('hidden');
      loadingRouteMapHost.innerHTML = '';
      btnLoadingRouteMap?.classList.remove('active');
      return;
    }
    const localUid = lastLoadingPayload.localPlayerUid ?? lastLoadingPayload.roster.find((r) => r.isHuman)?.uid;
    const localSlot = lastLoadingPayload.roster.find((r) => r.uid === localUid) ?? lastLoadingPayload.roster[0];
    loadingRouteMapHost.innerHTML = buildVsLoadingRouteMapHtml({
      playerRole: localSlot?.role ?? lastLoadingPayload.playerRole,
      playerHeroId: localSlot?.heroId ?? lastLoadingPayload.playerHeroId,
      team: localSlot?.team === 'red' ? 'red' : 'blue',
    });
    loadingRouteMapHost.classList.remove('hidden');
    btnLoadingRouteMap?.classList.add('active');
  };

  btnLoadingRouteMap?.addEventListener('click', () => {
    loadingRouteMapOpen = !loadingRouteMapOpen;
    audioManager.playSfx('ui_click');
    syncLoadingRouteMap();
  });
  loadingRouteMapHost?.addEventListener('click', (e) => {
    if (e.target === loadingRouteMapHost) {
      loadingRouteMapOpen = false;
      syncLoadingRouteMap();
    }
  });
  btnLoadingFlipCards?.addEventListener('click', () => {
    loadingCardsFlipped = !loadingCardsFlipped;
    audioManager.playSfx('ui_click');
    btnLoadingFlipCards.classList.toggle('active', loadingCardsFlipped);
    loadingOverlay.classList.toggle('wr27-cards-flipped', loadingCardsFlipped);
  });
  btnLoadingCheer?.addEventListener('click', () => {
    audioManager.playSfx('ui_click');
    if (loadingTipBanner) {
      loadingTipBanner.textContent = '✨ 已向全队发送开局加油问候！准备征服召唤师峡谷！';
    }
  });

  const updateCardLoadingBars = (pct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    loadingBarFill.style.width = `${clamped}%`;
    if (loadingPctLabel) {
      loadingPctLabel.textContent = `${clamped}%`;
    }
    const localPctEl = loadingOverlay.querySelector<HTMLElement>('.wr27-vs-local-pct');
    if (localPctEl) {
      localPctEl.textContent = `${clamped}%`;
    }
  };

  const renderVsLoadingCards = (payload: HeroSelectStartPayload) => {
    lastLoadingPayload = payload;
    loadingRouteMapOpen = false;
    loadingCardsFlipped = false;
    loadingOverlay.classList.remove('wr27-cards-flipped');
    btnLoadingFlipCards?.classList.remove('active');
    syncLoadingRouteMap();

    const blues = payload.roster.filter((r) => r.team === 'blue');
    const reds = payload.roster.filter((r) => r.team === 'red');
    const localUid = payload.localPlayerUid ?? payload.roster.find((r) => r.isHuman)?.uid;
    const flashIcon = getSummonerIconCandidates('flash')[0] ?? './assets/ui/skills/summoner_flash.png';
    const buildCard = (slot: HeroSelectStartPayload['roster'][number], slotIdx: number, teamOffset: number) => {
      const cfg = getHeroConfig(slot.heroId) ?? HERO_REGISTRY.garen;
      const skin = cfg.skins?.find((s) => s.id === slot.skinId);
      const hasAltSkin = Boolean(skin && skin.id !== 'classic');
      const splash =
        (hasAltSkin && skin?.cardPath) || getHeroSplashCandidates(cfg)[0] || cfg.avatarPath;
      const isMe = slot.uid === localUid;
      const ks =
        (typeof slot.keystoneId === 'string' && Object.prototype.hasOwnProperty.call(KEYSTONE_BY_ID, slot.keystoneId)
          ? KEYSTONE_BY_ID[slot.keystoneId]
          : null) ??
        KEYSTONE_BY_ID[getRecommendedKeystone(cfg.id)] ??
        KEYSTONE_BY_ID.conqueror;
      const secIcon = getSummonerIconCandidates(slot.secondarySummoner ?? 'ignite')[0] ?? './assets/ui/skills/summoner_ignite.png';
      const iconNum = (teamOffset + slotIdx) % 10;
      const profileIcon = `./assets/ui/profile/icon_0${iconNum}.webp`;
      const heroTitle = hasAltSkin && skin ? `${skin.name} ${cfg.name}` : `${cfg.title} ${cfg.name}`;
      const roleLabel = ROLE_META[slot.role]?.label ?? '中路';
      return `
        <div class="wr-vs-card wr27-vs-card ${slot.team === 'red' ? 'red' : 'blue'} ${isMe ? 'human' : ''} ${hasAltSkin ? 'has-skin' : ''}">
          ${isMe ? '<div class="wr27-vs-local-crown" aria-hidden="true"><span>✦</span></div>' : ''}
          <img class="wr-vs-card-splash" src="${splash}" alt="${cfg.name}" />
          <div class="wr-vs-card-scrim"></div>
          <div class="wr27-vs-flip-back">
            <span class="wr27-vs-flip-role">${roleLabel}</span>
            <strong>${cfg.name}</strong>
            <small>${ks.name}</small>
            <p>${cfg.role} · 胜率 54%</p>
          </div>
          <div class="wr-vs-card-info">
            <strong class="wr-vs-hero-title">${heroTitle}</strong>
            <small class="wr-vs-player-name ${isMe ? 'gold' : ''}">${escapeHtml(String(slot.displayName ?? ''))}</small>
            <div class="wr-vs-card-bottom-row">
              <div class="wr-vs-bottom-spells">
                <img class="wr-vs-sum-icon" src="${secIcon}" alt="召唤师技能" />
                <img class="wr-vs-sum-icon" src="${flashIcon}" alt="闪现" />
              </div>
              <div class="wr-vs-bottom-avatar">
                <img class="wr-vs-avatar-img" src="${profileIcon}" alt="" />
                <img class="wr-vs-avatar-ring" src="./assets/ui/client/summoner_icon_ring.png" alt="" />
                ${isMe ? '<span class="wr27-vs-local-pct">61%</span>' : ''}
              </div>
              <div class="wr-vs-bottom-rune">
                <img class="wr-vs-rune-icon" src="${ks.iconPath}" alt="${ks.name}" />
              </div>
            </div>
          </div>
        </div>`;
    };
    if (loadingBlueRow) loadingBlueRow.innerHTML = blues.map((s, i) => buildCard(s, i, 0)).join('');
    if (loadingRedRow) loadingRedRow.innerHTML = reds.map((s, i) => buildCard(s, i, 5)).join('');
    if (loadingTipBanner) {
      loadingTipBanner.textContent = LOADING_TIPS[Math.floor(Math.random() * LOADING_TIPS.length)];
    }
    if (loadingMapIcon) {
      loadingMapIcon.src = './assets/ui/client/pos_pin_me.png';
    }
    if (loadingBgImg) {
      loadingBgImg.src =
        payload.mapTheme === 'mid' ? './assets/ui/client/sr_parties_bg.jpg' : './assets/ui/client/aram_parties_bg.jpg';
    }
    loadingTitle.textContent =
      payload.mapTheme === 'mid'
        ? payload.roomCode
          ? `好友联机 · 房间 ${payload.roomCode}`
          : '召唤师峡谷 · 5V5'
        : '嚎哭深渊 · 极地大乱斗';
  };

  let verifyLoopPaused = false;

  if (new URLSearchParams(window.location.search).get('verify') === '1') {
    const v = (window as unknown as Record<string, Record<string, unknown>>).__RIFT_VERIFY__;
    if (v) {
      v.previewLoading = (pct = 61, customPayload?: HeroSelectStartPayload) => {
        bootPreloader.dismissImmediately();
        if (customPayload) {
          renderVsLoadingCards(customPayload);
        } else if (lastStartPayload) {
          renderVsLoadingCards(lastStartPayload);
        } else {
          renderVsLoadingCards({
            playerHeroId: 'garen',
            enemyHeroId: 'yasuo',
            playerSkinId: 'classic',
            playerLane: 'top',
            playerRole: 'top',
            secondarySummoner: 'ignite',
            mapTheme: 'mid',
            quality: 'high',
            localPlayerUid: 'hero_blue_0',
            roster: [
              { uid: 'hero_blue_0', team: 'blue', lane: 'top', role: 'top', heroId: 'garen', isHuman: true, displayName: '峡谷召唤师', secondarySummoner: 'ignite', keystoneId: 'conqueror' },
              { uid: 'hero_blue_2', team: 'blue', lane: 'mid', role: 'roam', heroId: 'lee_sin', isHuman: false, displayName: '盲僧控龙', secondarySummoner: 'smite', keystoneId: 'conqueror' },
              { uid: 'hero_blue_1', team: 'blue', lane: 'mid', role: 'mid', heroId: 'ahri', isHuman: false, displayName: '九尾星狐', secondarySummoner: 'ignite', keystoneId: 'electrocute' },
              { uid: 'hero_blue_3', team: 'blue', lane: 'bot', role: 'bot_adc', heroId: 'jinx', isHuman: false, displayName: '暴走萝莉', secondarySummoner: 'heal', keystoneId: 'lethal_tempo' },
              { uid: 'hero_blue_4', team: 'blue', lane: 'bot', role: 'bot_sup', heroId: 'lux', isHuman: false, displayName: '光辉星语', secondarySummoner: 'heal', keystoneId: 'electrocute' },
              { uid: 'hero_red_1', team: 'red', lane: 'top', role: 'top', heroId: 'darius', isHuman: false, displayName: '诺克萨斯', secondarySummoner: 'ignite', keystoneId: 'conqueror' },
              { uid: 'hero_red_2', team: 'red', lane: 'mid', role: 'roam', heroId: 'khazix', isHuman: false, displayName: '虚空潜行', secondarySummoner: 'smite', keystoneId: 'electrocute' },
              { uid: 'hero_red_0', team: 'red', lane: 'mid', role: 'mid', heroId: 'yasuo', skinId: 'project', isHuman: false, displayName: '疾风剑豪', secondarySummoner: 'ignite', keystoneId: 'lethal_tempo' },
              { uid: 'hero_red_3', team: 'red', lane: 'bot', role: 'bot_adc', heroId: 'ezreal', isHuman: false, displayName: '探险家', secondarySummoner: 'heal', keystoneId: 'lethal_tempo' },
              { uid: 'hero_red_4', team: 'red', lane: 'bot', role: 'bot_sup', heroId: 'blitzcrank', isHuman: false, displayName: '蒸汽铁拳', secondarySummoner: 'heal', keystoneId: 'grasp' },
            ],
          });
        }
        loadingOverlay.classList.remove('hidden');
        updateCardLoadingBars(pct);
        loadingDetail.textContent = `正在同步双方 10 名英雄 3D 官模与皮肤 (${pct}%)`;
      };
      v.toggleLoadingRouteMap = (open?: boolean) => {
        loadingRouteMapOpen = typeof open === 'boolean' ? open : !loadingRouteMapOpen;
        syncLoadingRouteMap();
        return loadingRouteMapOpen;
      };
      v.hideLoading = () => {
        loadingRouteMapOpen = false;
        syncLoadingRouteMap();
        loadingOverlay.classList.add('hidden');
      };
      v.jumpClientScreen = (screenId: string, role?: import('./types/game').RoleSlotId) => {
        bootPreloader.dismissImmediately();
        canvasRoot.classList.remove('dead-spectate');
        loadingOverlay.classList.add('hidden');
        hudManager.hide();
        return heroSelect.verifyJumpToScreen(screenId, role);
      };
      v.getClientVerifyState = () => heroSelect.getVerifyState();
      v.previewEogStage = (stage: 'crest' | 'levelup' | 'scoreboard', winner: 'blue' | 'red' = 'blue') => {
        bootPreloader.dismissImmediately();
        return hudManager.verifyPreviewEogStage(stage, winner);
      };
      v.getLobbyVideoState = () => heroSelect.getLobbyVideoState();
      v.setLobbyBgTheme = (id: import('./config/playerProfile').LobbyBgThemeId) => heroSelect.setLobbyBgTheme(id);
      v.openLobbyDrawer = (d: 'cdk' | 'store' | 'champions' | 'none') => heroSelect.openDrawer(d);
      v.setVerifyPauseLoop = (paused: boolean) => {
        verifyLoopPaused = Boolean(paused);
      };
      v.renderFrame = () => {
        viewportStage.sync();
        renderEngine.render();
        if (world.playerHero) {
          overheadOverlay.update(
            renderEngine.camera,
            world.getAllUnits(),
            world.vfx.getPopups(),
            world.playerHero.getAttackDamage(),
            world.isPlayerInFountain(),
            world.hasAffordableQuickBuy(),
          );
        }
      };
    }
  }

  const startMatchFlow = async (payload: HeroSelectStartPayload) => {
    bootPreloader.dismissImmediately();
    canvasRoot.classList.remove('dead-spectate');
    const prof = loadPlayerProfile();
    const localUid = payload.localPlayerUid ?? payload.roster.find((r) => r.isHuman)?.uid;
    const safePlayerSkin = resolveOwnedSkinId(payload.playerHeroId, payload.playerSkinId, prof);
    const safePayload: HeroSelectStartPayload = {
      ...payload,
      playerSkinId: safePlayerSkin,
      roster: payload.roster.map((slot) => ({
        ...slot,
        skinId:
          slot.uid === localUid
            ? resolveOwnedSkinId(slot.heroId, slot.skinId ?? safePlayerSkin, prof)
            : slot.isHuman
              ? slot.skinId ?? 'classic'
              : 'classic',
      })),
    };
    lastStartPayload = safePayload;
    inActiveMatch = false;
    audioManager.stopBgm();
    heroSelect.hide();
    hudManager.hide();
    touchInput.setEnabled(false);
    desktopInput.setEnabled(false);
    overheadOverlay.clear();

    renderVsLoadingCards(safePayload);
    loadingOverlay.classList.remove('hidden');
    updateCardLoadingBars(17);
    loadingDetail.textContent =
      safePayload.mapTheme === 'mid' ? '正在加载 5V5 召唤师峡谷与双方 10 名英雄...' : '正在加载嚎哭深渊与英雄模型...';

    world.setQuality(safePayload.quality);

    await world.startMatch(safePayload.playerHeroId, safePayload.enemyHeroId, safePayload.mapTheme, {
      playerSkinId: safePayload.playerSkinId,
      playerLane: safePayload.playerLane,
      playerRole: safePayload.playerRole,
      secondarySummoner: safePayload.secondarySummoner,
      roster: safePayload.roster,
      localPlayerUid: safePayload.localPlayerUid,
      netRole: safePayload.netRole ?? 'offline',
      onProgress: (pct, text) => {
        updateCardLoadingBars(pct);
        loadingDetail.textContent = text;
      },
    });

    // Apply Red-side 180-degree Wild Rift mirror perspective + settings!
    const currentSettings = loadPlayerProfile().settings;
    applyAllSettings(currentSettings);
    overheadOverlay.setLocalViewer(world.localTeam, world.playerHero?.uid ?? 'hero_blue_0');

    loadingOverlay.classList.add('hidden');
    hudManager.syncHeroIcons(payload.playerHeroId);
    hudManager.show();
    touchInput.setEnabled(true);
    desktopInput.setEnabled(true);
    inActiveMatch = true;
  };

  // Guard accidental tab close / swipe back during an active match
  window.addEventListener('beforeunload', (e) => {
    if (inActiveMatch && world.netRole !== 'offline') {
      e.preventDefault();
      e.returnValue = '';
    }
  });
  // Ensure instant AI-takeover notification on tab close / swipe-back (prevents BFCache hung sockets on iOS/Chrome)
  window.addEventListener('pagehide', () => {
    if (roomClient.isConnectedInRoom()) {
      roomClient.disconnect(false);
    }
  });

  hudManager = new HUDManager(hudLayer, touchInput, {
    onQualityCycle: (next) => world.setQuality(next),
    onUpgradeSkill: (slot) => world.upgradePlayerSkill(slot),
    onBuyItem: (item) => {
      world.buyPlayerItem(item);
    },
    onSellItem: (slotIndex) => {
      world.sellPlayerItem(slotIndex);
    },
    onToggleTargetLock: (uid) => {
      world.togglePlayerTargetLock(uid);
    },
    onPlaceWard: () => world.placePlayerWard(),
    onBootEnchant: () => world.triggerPlayerBootEnchant(),
    onSummonHerald: () => world.triggerPlayerSummonHerald(),
    onMasteryEmote: () => world.triggerPlayerMasteryEmote(),
    onPing: (kind) => world.triggerPlayerPing(kind),
    onQuickChat: (text) => world.sendQuickChat(text),
    onSurrenderVote: (accept) => world.initiateOrVoteSurrender(accept),
    onSettingsChange: (next) => applyAllSettings(next),
    onMinimapPeek: (x, z) => world.setMinimapPeek(x, z),
    onMinimapPeekEnd: () => world.clearMinimapPeek(),
    onCrestUserInteract: () => world.notifyCrestUserInteracted(),
    onTryTapSkipCinematic: () => world.tryTapSkipNexusCinematic(),
    onReturnSelect: () => {
      inActiveMatch = false;
      canvasRoot.classList.remove('dead-spectate');
      touchInput.setEnabled(false);
      desktopInput.setEnabled(false);
      world.cleanupMatch();
      overheadOverlay.clear();
      hudManager.hide();
      renderEngine.setMirroredView(false);
      touchInput.setMirroredView(false);
      desktopInput.setMirroredView(false);
      hudManager.setMirroredView(false);
      heroSelect.show(false);
    },
    onPlayAgain: () => {
      canvasRoot.classList.remove('dead-spectate');
      if (lastStartPayload?.netRole && lastStartPayload.netRole !== 'offline' && roomClient.isConnectedInRoom()) {
        // Keep ALL friends together in the exact same room for the next match!
        inActiveMatch = false;
        touchInput.setEnabled(false);
        desktopInput.setEnabled(false);
        world.cleanupMatch();
        overheadOverlay.clear();
        hudManager.hide();
        heroSelect.show(true);
        return;
      }
      if (lastStartPayload) {
        void startMatchFlow(lastStartPayload);
      }
    },
  });

  applyAllSettings(profile.settings);

  const heroSelect = new HeroSelectUI(selectLayer, initialQuality, (payload) => {
    void startMatchFlow(payload);
  });

  // Master 60fps requestAnimationFrame loop
  let prevTime = performance.now();
  const loop = (now: number) => {
    const dt = (now - prevTime) / 1000;
    prevTime = now;

    if (!verifyLoopPaused) {
      world.update(dt);
      if (world.playerHero) {
        overheadOverlay.update(
          renderEngine.camera,
          world.getAllUnits(),
          world.vfx.getPopups(),
          world.playerHero.getAttackDamage(),
          world.isPlayerInFountain(),
          world.hasAffordableQuickBuy(),
        );
      }
    }

    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

bootstrap();
