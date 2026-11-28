import './styles/main.css';
import { getHeroSplashCandidates, getSummonerIconCandidates, loadLocalAssetManifest } from './assets/AssetManager';
import { audioManager } from './assets/AudioManager';
import { dataDragonService } from './assets/DataDragonService';
import { KEYSTONE_BY_ID, getRecommendedKeystone } from './config/keystones';
import { loadPlayerProfile, updatePlayerSettings, type PlayerSettings } from './config/playerProfile';
import { ROLE_META } from './config/riftMap';
import { resolveOwnedSkinId } from './config/skinEconomy';
import { RenderEngine } from './engine/RenderEngine';
import { GameWorld } from './gameplay/GameWorld';
import { getHeroConfig } from './heroes/heroRegistry';
import { DesktopInputManager } from './input/DesktopInputManager';
import { TouchInputManager } from './input/TouchInputManager';
import { roomClient } from './net/RoomClient';
import { HeroSelectUI, type HeroSelectStartPayload } from './ui/HeroSelectUI';
import { HUDManager } from './ui/HUDManager';
import { OrientationGuard } from './ui/OrientationGuard';
import { OverheadBarsOverlay } from './ui/OverheadBarsOverlay';
import type { QualityLevel } from './types/game';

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
  initOfficialUiSpriteVars();
  registerAssetServiceWorker();

  // Prevent iOS Safari pinch zoom & context menu long-press
  document.addEventListener('gesturestart', (e) => e.preventDefault());
  document.addEventListener('contextmenu', (e) => e.preventDefault());

  // Load local asset manifest & latest Riot Data Dragon patch version
  await loadLocalAssetManifest();
  void dataDragonService.ensureVersion();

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
  new OrientationGuard();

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
      touchInput.setEnabled(false);
      desktopInput.setEnabled(false);
      hudManager.showMatchEnd(winner, snap);
    },
    onNexusCinematicStart: () => {
      inActiveMatch = false;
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
      destroyInhibitor: (team: 'blue' | 'red' = 'red') => world.verifyDestroyInhibitorAndFocus(team),
      explodeNexus: (winner: 'blue' | 'red' = 'blue') => world.verifyTriggerNexusExplosion(winner),
      skipCinematic: () => world.skipCinematicToDashboard(),
      setupSkillDemo: (opts?: { heroId?: import('./types/hero').HeroId; injureAllies?: boolean; enemyDist?: number }) =>
        world.verifySetupSkillDemo(opts),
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
      simulateCampAggro: (campId: string) => world.verifySimulateCampAggro(campId),
      advanceJungleTime: (sec: number) => world.verifyAdvanceJungleTime(sec),
      getAudioDiagnostics: () => audioManager.getDiagnostics(),
      audioOps: {
        unlock: () => audioManager.unlock(),
        playSfx: (name: import('./assets/AudioManager').SfxName, gainScale?: number, pan?: number) =>
          audioManager.playSfx(name, undefined, gainScale, pan),
        playSfxPanned: (name: import('./assets/AudioManager').SfxName, pan: number, gainScale = 1.0) =>
          audioManager.playSfx(name, undefined, gainScale, pan),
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

  const updateCardLoadingBars = (pct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    loadingBarFill.style.width = `${clamped}%`;
    if (loadingPctLabel) {
      loadingPctLabel.textContent = `${clamped}%`;
    }
  };

  const renderVsLoadingCards = (payload: HeroSelectStartPayload) => {
    const blues = payload.roster.filter((r) => r.team === 'blue');
    const reds = payload.roster.filter((r) => r.team === 'red');
    const localUid = payload.localPlayerUid ?? payload.roster.find((r) => r.isHuman)?.uid;
    const flashIcon = getSummonerIconCandidates('flash')[0] ?? './assets/ui/skills/summoner_flash.png';
    const buildCard = (slot: HeroSelectStartPayload['roster'][number], slotIdx: number, teamOffset: number) => {
      const cfg = getHeroConfig(slot.heroId);
      const skin = cfg.skins?.find((s) => s.id === slot.skinId);
      const hasAltSkin = Boolean(skin && skin.id !== 'classic');
      const splash =
        (hasAltSkin && skin?.cardPath) || getHeroSplashCandidates(cfg)[0] || cfg.avatarPath;
      const isMe = slot.uid === localUid;
      const ks = KEYSTONE_BY_ID[slot.keystoneId ?? getRecommendedKeystone(slot.heroId)];
      const secIcon = getSummonerIconCandidates(slot.secondarySummoner ?? 'ignite')[0] ?? './assets/ui/skills/summoner_ignite.png';
      const iconNum = (teamOffset + slotIdx) % 10;
      const profileIcon = `./assets/ui/profile/icon_0${iconNum}.webp`;
      const heroTitle = hasAltSkin && skin ? `${skin.name} ${cfg.name}` : cfg.name;
      return `
        <div class="wr-vs-card ${slot.team} ${isMe ? 'human' : ''} ${hasAltSkin ? 'has-skin' : ''}">
          <img class="wr-vs-card-splash" src="${splash}" alt="${cfg.name}" />
          <div class="wr-vs-card-scrim"></div>
          <div class="wr-vs-card-info">
            <strong class="wr-vs-hero-title">${heroTitle}</strong>
            <small class="wr-vs-player-name">${slot.displayName}</small>
            <div class="wr-vs-card-bottom-row">
              <div class="wr-vs-bottom-spells">
                <img class="wr-vs-sum-icon" src="${flashIcon}" alt="闪现" />
                <img class="wr-vs-sum-icon" src="${secIcon}" alt="召唤师技能" />
              </div>
              <div class="wr-vs-bottom-avatar">
                <img class="wr-vs-avatar-img" src="${profileIcon}" alt="" />
                <img class="wr-vs-avatar-ring" src="./assets/ui/client/summoner_icon_ring.png" alt="" />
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
      v.previewLoading = (pct = 17, customPayload?: HeroSelectStartPayload) => {
        if (customPayload) {
          renderVsLoadingCards(customPayload);
        } else if (lastStartPayload) {
          renderVsLoadingCards(lastStartPayload);
        } else {
          renderVsLoadingCards({
            playerHeroId: 'zed',
            enemyHeroId: 'yasuo',
            playerSkinId: 'zed_shockblade',
            playerLane: 'mid',
            playerRole: 'mid',
            secondarySummoner: 'ignite',
            mapTheme: 'mid',
            quality: 'high',
            localPlayerUid: 'hero_blue_0',
            roster: [
              { uid: 'hero_blue_1', team: 'blue', lane: 'top', role: 'top', heroId: 'malphite', skinId: 'malphite_shamrock', isHuman: false, displayName: '上路石像', secondarySummoner: 'ignite', keystoneId: 'grasp' },
              { uid: 'hero_blue_2', team: 'blue', lane: 'mid', role: 'roam', heroId: 'lee_sin', isHuman: false, displayName: '盲僧控龙', secondarySummoner: 'smite', keystoneId: 'conqueror' },
              { uid: 'hero_blue_0', team: 'blue', lane: 'mid', role: 'mid', heroId: 'zed', skinId: 'zed_shockblade', isHuman: true, displayName: '峡谷召唤师', secondarySummoner: 'ignite', keystoneId: 'electrocute' },
              { uid: 'hero_blue_3', team: 'blue', lane: 'bot', role: 'bot_adc', heroId: 'vayne', skinId: 'vayne_vindicator', isHuman: false, displayName: '暗夜圣银', secondarySummoner: 'heal', keystoneId: 'lethal_tempo' },
              { uid: 'hero_blue_4', team: 'blue', lane: 'bot', role: 'bot_sup', heroId: 'blitzcrank', skinId: 'blitz_molten', isHuman: false, displayName: '蒸汽神钩', secondarySummoner: 'heal', keystoneId: 'grasp' },
              { uid: 'hero_red_1', team: 'red', lane: 'top', role: 'top', heroId: 'garen', skinId: 'garen_noble', isHuman: false, displayName: '皇家近卫', secondarySummoner: 'ignite', keystoneId: 'conqueror' },
              { uid: 'hero_red_2', team: 'red', lane: 'mid', role: 'roam', heroId: 'khazix', isHuman: false, displayName: '虚空潜行', secondarySummoner: 'smite', keystoneId: 'electrocute' },
              { uid: 'hero_red_0', team: 'red', lane: 'mid', role: 'mid', heroId: 'yasuo', skinId: 'project', isHuman: false, displayName: '疾风剑豪', secondarySummoner: 'ignite', keystoneId: 'lethal_tempo' },
              { uid: 'hero_red_3', team: 'red', lane: 'bot', role: 'bot_adc', heroId: 'ashe', skinId: 'ashe_freljord', isHuman: false, displayName: '寒冰女王', secondarySummoner: 'heal', keystoneId: 'lethal_tempo' },
              { uid: 'hero_red_4', team: 'red', lane: 'bot', role: 'bot_sup', heroId: 'lux', skinId: 'lux_spellthief', isHuman: false, displayName: '光辉制裁', secondarySummoner: 'heal', keystoneId: 'electrocute' },
            ],
          });
        }
        loadingOverlay.classList.remove('hidden');
        updateCardLoadingBars(pct);
        loadingDetail.textContent = `正在同步双方 10 名英雄 3D 官模与皮肤 (${pct}%)`;
      };
      v.hideLoading = () => {
        loadingOverlay.classList.add('hidden');
      };
      v.getLobbyVideoState = () => heroSelect.getLobbyVideoState();
      v.setLobbyBgTheme = (id: import('./config/playerProfile').LobbyBgThemeId) => heroSelect.setLobbyBgTheme(id);
      v.openLobbyDrawer = (d: 'cdk' | 'store' | 'champions' | 'none') => heroSelect.openDrawer(d);
      v.setVerifyPauseLoop = (paused: boolean) => {
        verifyLoopPaused = Boolean(paused);
      };
      v.renderFrame = () => {
        renderEngine.render();
        if (world.playerHero) {
          overheadOverlay.update(
            renderEngine.camera,
            world.getAllUnits(),
            world.vfx.getPopups(),
            world.playerHero.getAttackDamage(),
          );
        }
      };
    }
  }

  const startMatchFlow = async (payload: HeroSelectStartPayload) => {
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
    onReturnSelect: () => {
      inActiveMatch = false;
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
        );
      }
    }

    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

bootstrap();
