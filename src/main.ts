import './styles/main.css';
import { getHeroSplashCandidates, loadLocalAssetManifest } from './assets/AssetManager';
import { audioManager } from './assets/AudioManager';
import { dataDragonService } from './assets/DataDragonService';
import { ROLE_META } from './config/riftMap';
import { RenderEngine } from './engine/RenderEngine';
import { GameWorld } from './gameplay/GameWorld';
import { getHeroConfig } from './heroes/heroRegistry';
import { DesktopInputManager } from './input/DesktopInputManager';
import { TouchInputManager } from './input/TouchInputManager';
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

function detectDefaultQuality(): QualityLevel {
  const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  return isTouch ? 'medium' : 'high';
}

async function bootstrap(): Promise<void> {
  initOfficialUiSpriteVars();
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
  const loadingDetail = document.getElementById('loading-detail')!;
  const loadingTitle = document.getElementById('loading-title')!;
  const loadingMapIcon = document.getElementById('loading-map-icon') as HTMLImageElement | null;
  const loadingBgImg = document.getElementById('loading-bg-img') as HTMLImageElement | null;
  const loadingBlueRow = document.getElementById('loading-blue-row');
  const loadingRedRow = document.getElementById('loading-red-row');

  const initialQuality = detectDefaultQuality();
  const renderEngine = new RenderEngine(canvasRoot, initialQuality);
  const overheadOverlay = new OverheadBarsOverlay(overheadLayer);
  new OrientationGuard();

  let lastStartPayload: HeroSelectStartPayload | null = null;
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
  });

  world = new GameWorld(renderEngine, {
    onHudUpdate: (snap) => hudManager.update(snap),
    onAnnounce: (text, tone, iconPath) => hudManager.showAnnouncement(text, tone, iconPath),
    onHeroSwapped: (heroId) => {
      overheadOverlay.clear();
      hudManager.syncHeroIcons(heroId);
    },
    onMatchEnd: (winner, snap) => {
      touchInput.setEnabled(false);
      desktopInput.setEnabled(false);
      hudManager.showMatchEnd(winner, snap);
    },
  });

  const renderVsLoadingCards = (payload: HeroSelectStartPayload) => {
    const blues = payload.roster.filter((r) => r.team === 'blue');
    const reds = payload.roster.filter((r) => r.team === 'red');
    const buildCard = (slot: HeroSelectStartPayload['roster'][number]) => {
      const cfg = getHeroConfig(slot.heroId);
      const role = ROLE_META[slot.role];
      const splash = getHeroSplashCandidates(cfg)[0] ?? cfg.avatarPath;
      return `
        <div class="wr-vs-card ${slot.team} ${slot.isHuman ? 'human' : ''}">
          <img class="wr-vs-card-splash" src="${splash}" alt="${cfg.name}" />
          <div class="wr-vs-card-scrim"></div>
          <span class="wr-vs-role-chip"><img src="${role.iconPath}" alt="${role.label}" /></span>
          <div class="wr-vs-card-foot">
            <strong>${cfg.name}</strong>
            <small>${slot.isHuman ? '你 · ' + role.label : slot.displayName}</small>
          </div>
        </div>`;
    };
    if (loadingBlueRow) loadingBlueRow.innerHTML = blues.map(buildCard).join('');
    if (loadingRedRow) loadingRedRow.innerHTML = reds.map(buildCard).join('');
    if (loadingMapIcon) {
      loadingMapIcon.src = payload.mapTheme === 'mid' ? './assets/ui/lobby/map_sr.png' : './assets/ui/lobby/map_ha.png';
    }
    if (loadingBgImg) {
      loadingBgImg.src = payload.mapTheme === 'mid' ? './assets/ui/loading/sr_bg.webp' : './assets/ui/loading/ha_bg.webp';
    }
    loadingTitle.textContent = payload.mapTheme === 'mid' ? '召唤师峡谷 · 5V5 对局加载中' : '嚎哭深渊 · 极地大乱斗加载中';
  };

  const startMatchFlow = async (payload: HeroSelectStartPayload) => {
    lastStartPayload = payload;
    audioManager.stopBgm();
    heroSelect.hide();
    hudManager.hide();
    touchInput.setEnabled(false);
    desktopInput.setEnabled(false);
    overheadOverlay.clear();

    renderVsLoadingCards(payload);
    loadingOverlay.classList.remove('hidden');
    loadingBarFill.style.width = '10%';
    loadingDetail.textContent =
      payload.mapTheme === 'mid' ? '正在加载 5V5 召唤师峡谷与双方 10 名英雄...' : '正在加载嚎哭深渊与英雄模型...';

    world.setQuality(payload.quality);

    await world.startMatch(payload.playerHeroId, payload.enemyHeroId, payload.mapTheme, {
      playerSkinId: payload.playerSkinId,
      playerLane: payload.playerLane,
      playerRole: payload.playerRole,
      secondarySummoner: payload.secondarySummoner,
      roster: payload.roster,
      onProgress: (pct, text) => {
        loadingBarFill.style.width = `${pct}%`;
        loadingDetail.textContent = text;
      },
    });

    loadingOverlay.classList.add('hidden');
    hudManager.syncHeroIcons(payload.playerHeroId);
    hudManager.show();
    touchInput.setEnabled(true);
    desktopInput.setEnabled(true);
  };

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
    onPing: (kind) => world.triggerPlayerPing(kind),
    onMinimapPeek: (x, z) => world.setMinimapPeek(x, z),
    onMinimapPeekEnd: () => world.clearMinimapPeek(),
    onReturnSelect: () => {
      touchInput.setEnabled(false);
      desktopInput.setEnabled(false);
      world.cleanupMatch();
      overheadOverlay.clear();
      hudManager.hide();
      heroSelect.show();
    },
    onPlayAgain: () => {
      if (lastStartPayload) {
        void startMatchFlow(lastStartPayload);
      }
    },
  });

  const heroSelect = new HeroSelectUI(selectLayer, initialQuality, (payload) => {
    void startMatchFlow(payload);
  });

  // Master 60fps requestAnimationFrame loop
  let prevTime = performance.now();
  const loop = (now: number) => {
    const dt = (now - prevTime) / 1000;
    prevTime = now;

    world.update(dt);
    if (world.playerHero) {
      overheadOverlay.update(
        renderEngine.camera,
        world.getAllUnits(),
        world.vfx.getPopups(),
        world.playerHero.getAttackDamage(),
      );
    }

    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

bootstrap();
