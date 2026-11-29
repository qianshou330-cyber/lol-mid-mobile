import * as THREE from 'three';
import {
  ASSIST_GOLD_POOL,
  ASSIST_WINDOW_SEC,
  BARON_BUFF_DURATION_SEC,
  BLUE_FOUNTAIN_POS,
  BLUE_HERO_SPAWN,
  BRUSH_REVEAL_ON_ATTACK_SEC,
  FIRST_BLOOD_BONUS,
  FOUNTAIN_HEAL_RADIUS,
  FOUNTAIN_LASER_DPS,
  FOUNTAIN_LASER_RADIUS,
  HERO_KILL_GOLD,
  HERO_KILL_XP,
  HERO_VISION_RADIUS,
  JUNGLE_BUFF_DURATION_SEC,
  LANE_HALF_LENGTH,
  LANE_HALF_WIDTH,
  MINION_VISION_RADIUS,
  MULTIKILL_WINDOW_SEC,
  PASSIVE_GOLD_PER_SEC,
  RED_FOUNTAIN_POS,
  RED_HERO_SPAWN,
  STRUCTURE_VISION_RADIUS,
  SUMMONER_SMITE_RANGE,
  TURRET_BACKDOOR_DR,
  TURRET_PLATE_GOLD,
  TURRET_STATS,
  WARD_COOLDOWN_SEC,
  WARD_PLACE_RANGE,
  getMinionScaledStats,
  getRespawnDuration,
  getSmiteHeroDamage,
  getSmiteMonsterDamage,
  laneToWorld,
  shouldWaveSpawnSiege,
  worldToLane,
  xpForNextLevel,
} from '../config/constants';
import { getRecommendedNextItems, ITEM_BY_ID, resolveItemPurchase } from '../config/items';
import { KEYSTONE_BY_ID } from '../config/keystones';
import { getPassiveIconCandidates } from '../assets/AssetManager';
import {
  LANE_LABELS,
  ROLE_META,
  RIFT_BASE_GATE_SPOTS,
  RIFT_BRUSH_SPOTS,
  RIFT_FOUNTAINS,
  RIFT_JUNGLE_CAMPS,
  RIFT_LANE_CLASH_CENTER,
  RIFT_PLANT_SPOTS,
  clampToRiftArena,
  findRiftPath,
  getAramBrushIndex,
  getDistanceToSpecificLane,
  getMinDistanceToMinionLanes,
  getRiftBrushIndex,
  getRiftHeroSpawn,
  getTeamRoleGuidancePath,
  hitsRiftCliff,
  resolveRiftBlink,
  sampleRiftSdf,
  sampleRiftSdfGradient,
  uvToRiftWorld,
} from '../config/riftMap';
import type { TargetPriorityMode } from '../config/playerProfile';
import type {
  NetHeroState,
  NetUnitCompact,
  NetWorldEvent,
  RemotePlayerCmd,
  WorldStatePacket,
} from '../net/protocol';
import { getHeroConfig, HERO_LIST } from '../heroes/heroRegistry';
import {
  executeAutoAttack,
  executeHeroSkill,
  getSkillWindupProfile,
  prevalidateSkillTarget,
} from '../heroes/skillExecutors';
import { audioManager, type AnnouncerKey, type HeroCombatVoKind, type SfxName } from '../assets/AudioManager';
import type { BuiltBattlefieldMap } from '../assets/BattlefieldMapBuilder';
import { loadLolModelFromSources } from '../assets/LolModelLoader';
import {
  disposeObject3D,
  loadBattlefieldMap,
  loadHeroModelOnDemand,
} from '../assets/ModelLoader';
import { vfxTextureBank } from '../assets/VfxTextureBank';
import { worldModelBank } from '../assets/WorldModelBank';
import { AnimationController, MIN_CLIP_MOTION } from '../engine/AnimationController';
import type { NexusPostFXDiagnostics } from '../engine/NexusPostFXPass';
import type { RenderEngine } from '../engine/RenderEngine';
import { VFXManager } from '../engine/VFXManager';
import { CastIndicator3D } from '../input/CastIndicator3D';
import type { SkillAimState, SummonerAimState } from '../input/TouchInputManager';
import { viewportStage } from '../ui/ViewportStage';
import type { CastPayload, CombatUnit, DamageType, StatusEffect, Team, WindWallSegment } from '../types/combat';
import type { HeroId, SkillConfig, SkillSlot } from '../types/hero';
import type {
  AttackTargetMode,
  HudSnapshot,
  ItemConfig,
  LaneId,
  LockedTargetPortrait,
  MapTheme,
  MinimapPingRipple,
  MinimapUnitDot,
  MinimapVisionCircle,
  PingKind,
  QualityLevel,
  QuickChatMessage,
  RoleSlotId,
  ScoreboardEntry,
  SecondarySummonerId,
  SummonerSlot,
  SurrenderVoteState,
  TeamRosterSlot,
} from '../types/game';
import { NexusExplosionCinematic, type NexusCinematicPhase } from '../engine/NexusExplosionCinematic';
import { BattlefieldManager, CoreStructureEntity, MinionEntity, TurretEntity } from './BattlefieldManager';
import {
  isStructureKind,
  type ActiveChannelSpec,
  type ActivePingOrder,
  type ActiveProjectileInfo,
  type CombatContext,
  type PersistentZoneInstance,
  type PersistentZoneSpec,
  type ProjectileSpec,
  type SkillWindupProfile,
  type ZedShadowInstance,
} from './CombatContext';
import { HeroEntity, SUMMONER_META } from './HeroEntity';
import { JungleManager, JungleMonsterEntity } from './JungleManager';
import { ProjectileSystem } from './ProjectileSystem';
import { RiftAIController } from './RiftAI';

export interface WorldCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onAnnounce: (text: string, tone: 'gold' | 'blue' | 'red', iconPath?: string) => void;
  onMatchEnd: (winner: Team, snapshot: HudSnapshot) => void;
  onHeroSwapped: (heroId: HeroId) => void;
  onNexusCinematicStart?: (winner: Team, loserTeam: Team) => void;
  onNexusScreenFlash?: (color: string) => void;
  onNexusRevealCrest?: (winner: Team, theme: MapTheme, localTeam: Team) => void;
  onNexusTapSkipReady?: () => void;
}

export interface LastAutoAttackTargetInfo {
  uid: string;
  kind: CombatUnit['kind'];
  name: string;
  dist: number;
  timestamp: number;
}

interface PendingSkillCast {
  id: number;
  hero: HeroEntity;
  payload: CastPayload;
  profile: SkillWindupProfile;
  remaining: number;
  total: number;
  reservedCost: number;
  dirX: number;
  dirZ: number;
  telegraphObj: THREE.Object3D | null;
}

const FLASH_INDICATOR_CFG: SkillConfig = {
  slot: 'E',
  name: '闪现',
  shortDesc: '瞬间闪烁',
  detailDesc: '朝目标方向瞬间传送一段距离',
  cooldown: 75,
  cost: 0,
  range: 5.6,
  indicatorType: 'line',
  indicatorWidth: 1.4,
  localIconPath: './assets/ui/skills/summoner_flash.png',
  ddragonSpellImg: 'SummonerFlash.png',
  vfxColor: 0xfde047,
};

const IGNITE_INDICATOR_CFG: SkillConfig = {
  slot: 'E',
  name: '引燃',
  shortDesc: '点燃目标',
  detailDesc: '点燃敌方英雄造成真实伤害并施加重伤',
  cooldown: 60,
  cost: 0,
  range: 7.8,
  indicatorType: 'circle',
  indicatorRadius: 1.25,
  localIconPath: './assets/ui/skills/summoner_ignite.png',
  ddragonSpellImg: 'SummonerDot.png',
  vfxColor: 0xf97316,
};

const SMITE_INDICATOR_CFG: SkillConfig = {
  slot: 'E',
  name: '惩戒',
  shortDesc: '重击野怪',
  detailDesc: '对野怪造成高额真实伤害并回复生命',
  cooldown: 22,
  cost: 0,
  range: SUMMONER_SMITE_RANGE,
  indicatorType: 'circle',
  indicatorRadius: 1.5,
  localIconPath: './assets/ui/summoners/smite.png',
  ddragonSpellImg: 'SummonerSmite.png',
  vfxColor: 0xfacc15,
};

interface LaneGuideMarker {
  x: number;
  z: number;
  yaw: number;
  basePhase: number;
}

export class GameWorld implements CombatContext {
  public readonly renderEngine: RenderEngine;
  public readonly scene: THREE.Scene;
  public readonly vfx: VFXManager;

  private readonly callbacks: WorldCallbacks;
  private readonly projectiles: ProjectileSystem;
  private readonly castIndicator: CastIndicator3D;
  private readonly jungle: JungleManager;
  private readonly nexusCinematic: NexusExplosionCinematic;

  private mapRoot: THREE.Group | null = null;
  private mapHandle: BuiltBattlefieldMap | null = null;
  private currentTheme: MapTheme = 'mid';
  private playerLane: LaneId = 'mid';
  private playerRole: RoleSlotId = 'mid';
  private battlefield: BattlefieldManager | null = null;

  public heroes: HeroEntity[] = [];
  public playerHero: HeroEntity | null = null;
  public enemyHero: HeroEntity | null = null;
  private aiControllers = new Map<string, RiftAIController>();

  // 3D glowing ground chevron guidance path (1 single InstancedMesh draw call!)
  private laneGuideGroup: THREE.Group | null = null;
  private laneGuideInst: THREE.InstancedMesh | null = null;
  private laneGuideMarkers: LaneGuideMarker[] = [];
  private laneGuidePath: THREE.Vector3[] = [];
  private laneGuideActive = false;
  private laneGuideElapsed = 0;
  private readonly guideDummy = new THREE.Object3D();
  private readonly guideColor = new THREE.Color();

  private activeAimSlot: SkillSlot | null = null;
  private activeAimState: SkillAimState | null = null;
  private activeSummonerSlot: SummonerSlot | null = null;
  private activeSummonerAim: SummonerAimState | null = null;
  private holdingAutoAttack = false;
  private holdingAttackMode: AttackTargetMode = 'hero';
  private lockedTargetUid: string | null = null;
  private playerMoveTarget: THREE.Vector3 | null = null;
  private activeAudioOrigin: THREE.Vector3 | null = null;
  private activeSkillCastAudio: { heroId: string; slot: 'Q' | 'W' | 'E' | 'R'; consumed: boolean } | null = null;
  private readonly stereoCamRight = new THREE.Vector3();
  private readonly tmpCamFocusVec = new THREE.Vector3();
  private readonly tmpVisionPosVec = new THREE.Vector3();
  private visionSyncAccum = 0;
  private visionDirty = true;
  private spatialFilteredCount = 0;

  private running = false;
  private elapsedSec = 0;
  private winner: Team | null = null;
  private passiveGoldCarry = 0;
  private firstBloodClaimed = false;
  private fountainLaserTick = 0;
  private blueDragons = 0;
  private redDragons = 0;
  private dragonRotation: ('infernal' | 'mountain' | 'ocean' | 'ice')[] = ['infernal', 'mountain', 'ocean', 'ice'];
  private dragonRotationIdx = 0;
  private currentDragonElement: 'infernal' | 'mountain' | 'ocean' | 'ice' | 'elder' = 'infernal';
  private blueDragonElements: ('infernal' | 'mountain' | 'ocean' | 'ice')[] = [];
  private redDragonElements: ('infernal' | 'mountain' | 'ocean' | 'ice')[] = [];
  private blueSoul: 'infernal' | 'mountain' | 'ocean' | 'ice' | null = null;
  private redSoul: 'infernal' | 'mountain' | 'ocean' | 'ice' | null = null;
  private aramRelicCooldowns: [number, number] = [0, 0];
  private pingRipples: MinimapPingRipple[] = [];
  private pingSeq = 1;
  private activeTeamPing: Record<Team, ActivePingOrder | null> = { blue: null, red: null };
  private cachedVisionCircles: MinimapVisionCircle[] = [];
  private readonly teamVisionCircles: Record<Team, MinimapVisionCircle[]> = { blue: [], red: [] };
  private readonly teamVisionBrushes: Record<Team, Set<number>> = { blue: new Set(), red: new Set() };
  private readonly lastImpactVfxAt = new Map<string, number>();

  // Dual-perspective & Multiplayer (Offline / Host / Guest) state
  public netRole: 'offline' | 'host' | 'guest' = 'offline';
  public localTeam: Team = 'blue';
  private localPlayerUid = 'hero_blue_0';
  private targetPriority: TargetPriorityMode = 'nearest';
  private lastAutoAttackTarget: LastAutoAttackTargetInfo | null = null;
  private netPingMs: number | null = null;
  private quickChats: QuickChatMessage[] = [];
  private quickChatSeq = 1;
  private surrenderVote: SurrenderVoteState | null = null;
  private surrenderVoters = new Set<string>();

  // Host networking state
  private remoteHoldAttack = new Map<string, AttackTargetMode>();
  private remoteMoveTargets = new Map<string, THREE.Vector3>();
  private remoteLockTargets = new Map<string, string | null>();
  private hostSyncTimer = 0;
  private netSeq = 0;
  private pendingNetEvents: NetWorldEvent[] = [];
  private onHostBroadcastState?: (packet: WorldStatePacket) => void;
  private onGuestSendCmd?: (uid: string, cmd: RemotePlayerCmd) => void;

  // Guest interpolation targets
  private guestHeroTargets = new Map<string, { x: number; z: number; yaw: number; moving: boolean }>();
  private guestMinionPool = new Map<
    string,
    { group: THREE.Group; tx: number; tz: number; team: Team; hp: number; maxHp: number }
  >();
  private guestWardPool = new Map<string, THREE.Mesh>();
  private guestMinionGroup: THREE.Group | null = null;

  private fpsSmoothed = 60;
  private hudSyncTimer = 0;
  private switchingHero = false;

  // Expanded 25-champion combat primitives: persistent zones, multi-wave channels, vision reveals & windup queue
  private persistentZones: PersistentZoneInstance[] = [];
  private activeChannels: Array<{
    spec: ActiveChannelSpec;
    elapsed: number;
    tickAcc: number;
  }> = [];
  private pendingSkillCasts: PendingSkillCast[] = [];
  private pendingCastSeq = 1;
  private tempVisionReveals: Array<{ team: Team; x: number; z: number; radius: number; remaining: number }> = [];
  private zoneSeq = 1;

  constructor(renderEngine: RenderEngine, callbacks: WorldCallbacks) {
    this.renderEngine = renderEngine;
    this.scene = renderEngine.scene;
    this.callbacks = callbacks;
    this.vfx = new VFXManager(this.scene);
    this.vfx.setParticleBudget(renderEngine.getParticleBudget());
    this.projectiles = new ProjectileSystem(this.scene);
    this.castIndicator = new CastIndicator3D(this.scene);
    this.jungle = new JungleManager(this.scene);
    this.nexusCinematic = new NexusExplosionCinematic(this.scene);
    this.nexusCinematic.attachRenderEngine(this.renderEngine);
  }

  public setTargetPriority(mode: TargetPriorityMode): void {
    this.targetPriority = mode;
  }

  public setNetPingMs(ms: number | null): void {
    this.netPingMs = ms;
  }

  public setNetworkHandlers(handlers: {
    onHostBroadcastState?: (packet: WorldStatePacket) => void;
    onGuestSendCmd?: (uid: string, cmd: RemotePlayerCmd) => void;
  }): void {
    this.onHostBroadcastState = handlers.onHostBroadcastState;
    this.onGuestSendCmd = handlers.onGuestSendCmd;
  }

  public async startMatch(
    playerHeroId: HeroId,
    enemyHeroId: HeroId,
    theme: MapTheme,
    opts?: {
      playerSkinId?: string;
      playerLane?: LaneId;
      playerRole?: RoleSlotId;
      secondarySummoner?: SecondarySummonerId;
      roster?: TeamRosterSlot[];
      localPlayerUid?: string;
      netRole?: 'offline' | 'host' | 'guest';
      onProgress?: (pct: number, text: string) => void;
    },
  ): Promise<void> {
    this.cleanupMatch();
    this.winner = null;
    this.elapsedSec = 0;
    this.firstBloodClaimed = false;
    this.fountainLaserTick = 0;
    this.blueDragons = 0;
    this.redDragons = 0;
    this.dragonRotation = ['infernal', 'mountain', 'ocean', 'ice'];
    this.dragonRotationIdx = 0;
    this.currentDragonElement = 'infernal';
    this.blueDragonElements = [];
    this.redDragonElements = [];
    this.blueSoul = null;
    this.redSoul = null;
    this.pingRipples.length = 0;
    this.activeTeamPing = { blue: null, red: null };
    this.cachedVisionCircles.length = 0;
    this.lockedTargetUid = null;
    this.playerMoveTarget = null;
    this.holdingAttackMode = 'hero';
    this.quickChats = [];
    this.surrenderVote = null;
    this.surrenderVoters.clear();
    this.pendingNetEvents = [];
    this.netSeq = 0;
    this.hostSyncTimer = 0;
    this.netRole = opts?.netRole ?? 'offline';
    this.currentTheme = theme;

    const targetLocalUid =
      opts?.localPlayerUid ?? opts?.roster?.find((r) => r.isHuman)?.uid ?? 'hero_blue_0';
    this.localPlayerUid = targetLocalUid;
    const localSlot = opts?.roster?.find((r) => r.uid === targetLocalUid) ?? opts?.roster?.find((r) => r.isHuman);
    this.playerRole =
      opts?.playerRole ??
      localSlot?.role ??
      (opts?.playerLane === 'top' ? 'top' : opts?.playerLane === 'bot' ? 'bot_adc' : 'mid');
    this.playerLane = opts?.playerLane ?? localSlot?.lane ?? ROLE_META[this.playerRole].lane;
    this.renderEngine.clearCameraPeek();
    this.renderEngine.setThemeAtmosphere(theme);

    // Build effective roster (10 heroes for 3-lane Rift 5v5, or 2-4 heroes for ARAM)
    const roster: TeamRosterSlot[] =
      opts?.roster && opts.roster.length >= 2
        ? opts.roster
        : [
            {
              uid: 'hero_blue_0',
              displayName: '你',
              team: 'blue',
              role: this.playerRole,
              lane: this.playerLane,
              heroId: playerHeroId,
              isHuman: true,
              skinId: opts?.playerSkinId,
              secondarySummoner: opts?.secondarySummoner ?? 'ignite',
            },
            {
              uid: 'hero_red_0',
              displayName: '敌方对手',
              team: 'red',
              role: 'mid',
              lane: 'mid',
              heroId: enemyHeroId,
              isHuman: false,
              secondarySummoner: 'ignite',
            },
          ];

    const uniqueHeroIds = [...new Set(roster.map((r) => r.heroId))];

    opts?.onProgress?.(8, '加载官方三路防御塔、野怪大小龙、水晶枢纽与技能特效...');
    await Promise.all([
      worldModelBank.preload(theme, (txt) => opts?.onProgress?.(16, txt)),
      vfxTextureBank.preloadCommon(),
      ...uniqueHeroIds.map((hid) => vfxTextureBank.preloadHero(hid)),
    ]);
    vfxTextureBank.pruneUnusedHeroes(uniqueHeroIds);

    opts?.onProgress?.(28, theme === 'aram' ? '构建嚎哭深渊桥面战场...' : '构建召唤师峡谷完整三路与野区...');
    const mapRes = await loadBattlefieldMap(theme);
    this.mapHandle = mapRes;
    this.mapRoot = mapRes.root;
    this.scene.add(this.mapRoot);

    this.battlefield = new BattlefieldManager(this.scene, theme);
    this.jungle.initForTheme(theme === 'mid');
    const initDragon = this.jungle.monsters.find((m) => m.campKind === 'dragon');
    initDragon?.setDragonElement(this.currentDragonElement);

    if (this.netRole === 'guest') {
      this.guestMinionGroup = new THREE.Group();
      this.scene.add(this.guestMinionGroup);
    }

    // Instantiate all heroes (5 Blue + 5 Red in 3-lane Rift, or 1v1/2v2 in ARAM)
    let blueIdx = 0;
    let redIdx = 0;
    for (const slot of roster) {
      const cfg = getHeroConfig(slot.heroId);
      let spawnPos: THREE.Vector3;
      if (theme === 'aram') {
        const base = slot.team === 'blue' ? BLUE_HERO_SPAWN.clone() : RED_HERO_SPAWN.clone();
        const offsetIdx = slot.team === 'blue' ? blueIdx++ : redIdx++;
        base.x += (offsetIdx % 2 === 0 ? -1 : 1) * offsetIdx * 1.1;
        base.z += (offsetIdx % 2 === 0 ? 1 : -1) * offsetIdx * 1.1;
        spawnPos = base;
      } else {
        const teamSlotIdx = slot.team === 'blue' ? blueIdx++ : redIdx++;
        spawnPos = getRiftHeroSpawn(slot.team, teamSlotIdx);
      }
      const entity = new HeroEntity(slot.uid, slot.team, cfg, spawnPos, {
        isHuman: slot.isHuman,
        peerId: slot.peerId,
        displayName: slot.displayName,
        lane: slot.lane,
        role: slot.role,
        keystoneId: slot.keystoneId,
      });
      entity.summonerSpells = { D: slot.secondarySummoner, F: 'flash' };
      entity.homeguardTimer = theme === 'mid' ? 12.0 : 8.0;
      this.scene.add(entity.root);
      this.heroes.push(entity);

      if (slot.uid === this.localPlayerUid) {
        this.playerHero = entity;
        this.localTeam = slot.team;
        this.playerLane = slot.lane;
        this.playerRole = slot.role;
      }

      if (this.netRole !== 'guest' && !slot.isHuman) {
        this.aiControllers.set(entity.uid, new RiftAIController(slot.lane));
      }
    }

    if (!this.playerHero) {
      this.playerHero = this.heroes.find((h) => h.isHuman) ?? this.heroes[0];
      this.localTeam = this.playerHero.team;
      this.localPlayerUid = this.playerHero.uid;
      this.playerLane = this.playerHero.assignedLane;
      this.playerRole = this.playerHero.role;
    }
    this.enemyHero =
      this.heroes.find((h) => h.team !== this.localTeam && h.assignedLane === this.playerLane) ??
      this.heroes.find((h) => h.team !== this.localTeam) ??
      this.heroes[1];

    // Load all active champion 3D models in parallel with live progress updates
    let loadedCount = 0;
    const totalHeroes = this.heroes.length;
    await Promise.all(
      this.heroes.map(async (h, idx) => {
        const slot = roster[idx];
        const model = await loadHeroModelOnDemand(h.config, {
          skinId: slot?.skinId,
        });
        h.attachModel(model);
        loadedCount++;
        const pct = Math.round(36 + (loadedCount / totalHeroes) * 60);
        opts?.onProgress?.(pct, `正在召唤英雄进入峡谷 (${loadedCount}/${totalHeroes}): ${h.config.name}`);
      }),
    );

    // Build animated glowing 3D lane/jungle guidance path from player's OWN (Blue or Red) Fountain!
    if (theme === 'mid') {
      this.buildLaneGuidanceVisual(this.localTeam, this.playerRole);
    }

    opts?.onProgress?.(100, '欢迎来到召唤师峡谷！');
    this.vfx.setCullCenter(this.playerHero.position, 38);
    this.renderEngine.followTarget(this.playerHero.position, 1, true);
    this.visionDirty = true;
    this.visionSyncAccum = 0;
    this.updateFogAndVision();
    this.renderEngine.prewarmShaders();
    this.running = true;
    this.pushHudSnapshot();

    // v2.1.0: Launch official Riot in-game BGM + preload active player's Q/W/E/R SFX & zh_CN combat VO + Welcome Announcer!
    audioManager.clearAnnouncerQueue();
    audioManager.preloadHeroAudio(this.playerHero.config.id);
    if (theme === 'mid') {
      audioManager.preloadMonsterAudio();
    }
    audioManager.playBgm(theme === 'aram' ? 'ingame_aram' : 'ingame_sr');
    if (theme === 'mid') {
      audioManager.playAnnouncer('welcome_sr');
    }

    if (theme === 'mid') {
      const roleLabel = ROLE_META[this.playerRole]?.label ?? LANE_LABELS[this.playerLane].name;
      const sideLabel = this.localTeam === 'red' ? '红方' : '蓝方';
      this.callbacks.onAnnounce(
        this.playerRole === 'roam'
          ? `全军出击（${sideLabel}）！沿金色指引前往野区刷 Buff 控龙`
          : `全军出击（${sideLabel}）！沿金色指引前往【${roleLabel}】对线推塔`,
        'gold',
      );
    } else {
      this.callbacks.onAnnounce('全军出击！摧毁敌方守护塔即可获胜', 'gold');
    }
  }

  private buildLaneGuidanceVisual(team: Team, role: RoleSlotId): void {
    this.disposeLaneGuidanceVisual();
    const pathPts = getTeamRoleGuidancePath(team, role);
    this.laneGuidePath = pathPts;
    this.laneGuideActive = true;
    this.laneGuideElapsed = 0;

    const grp = new THREE.Group();
    // Tip at -Y in 2D shape -> after rotateX(-PI/2), tip points straight along +Z (matching atan2(dx, dz))!
    const chevronShape = new THREE.Shape();
    chevronShape.moveTo(0, -0.95);
    chevronShape.lineTo(0.85, 0.35);
    chevronShape.lineTo(0.42, 0.35);
    chevronShape.lineTo(0, -0.35);
    chevronShape.lineTo(-0.42, 0.35);
    chevronShape.lineTo(-0.85, 0.35);
    chevronShape.closePath();

    const chevronGeo = new THREE.ShapeGeometry(chevronShape);
    chevronGeo.rotateX(-Math.PI / 2);

    const markers: LaneGuideMarker[] = [];
    let seq = 0;
    for (let s = 0; s < pathPts.length - 1; s++) {
      const a = pathPts[s];
      const b = pathPts[s + 1];
      const segLen = a.distanceTo(b);
      const yaw = Math.atan2(b.x - a.x, b.z - a.z);
      const steps = Math.max(2, Math.floor(segLen / 4.2));
      for (let k = 0; k < steps; k++) {
        const t = (k + 0.5) / steps;
        markers.push({
          x: a.x + (b.x - a.x) * t,
          z: a.z + (b.z - a.z) * t,
          yaw,
          basePhase: seq * 0.45,
        });
        seq++;
      }
    }
    this.laneGuideMarkers = markers;

    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const inst = new THREE.InstancedMesh(chevronGeo, mat, Math.max(1, markers.length));
    inst.frustumCulled = false;
    for (let i = 0; i < markers.length; i++) {
      const mk = markers[i];
      this.guideDummy.position.set(mk.x, 0.14, mk.z);
      this.guideDummy.rotation.set(0, mk.yaw, 0);
      this.guideDummy.scale.set(1.05, 1, 1.05);
      this.guideDummy.updateMatrix();
      inst.setMatrixAt(i, this.guideDummy.matrix);
      this.guideColor.setRGB(0.98, 0.8, 0.08);
      inst.setColorAt(i, this.guideColor);
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    grp.add(inst);
    this.laneGuideInst = inst;

    // Pulsing destination beacon ring at the lane arrival point (Official Riot aoe_ring)
    const dest = pathPts[pathPts.length - 1];
    const beacon = new THREE.Mesh(
      new THREE.PlaneGeometry(5.2, 5.2),
      new THREE.MeshBasicMaterial({
        color: 0x0ac8b9,
        map: vfxTextureBank.get('./assets/vfx/indicators/aoe_ring.webp') ?? undefined,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    beacon.rotation.x = -Math.PI / 2;
    beacon.position.set(dest.x, 0.15, dest.z);
    grp.add(beacon);

    this.scene.add(grp);
    this.laneGuideGroup = grp;
  }

  private updateLaneGuidance(dt: number): void {
    if (!this.laneGuideActive || !this.laneGuideGroup || !this.laneGuideInst || !this.playerHero) return;
    this.laneGuideElapsed += dt;

    for (let i = 0; i < this.laneGuideMarkers.length; i++) {
      const mk = this.laneGuideMarkers[i];
      const wave = 0.5 + 0.5 * Math.sin(this.laneGuideElapsed * 5.2 - mk.basePhase);
      const sc = 0.92 + wave * 0.28;
      this.guideDummy.position.set(mk.x, 0.14, mk.z);
      this.guideDummy.rotation.set(0, mk.yaw, 0);
      this.guideDummy.scale.set(sc, 1, sc);
      this.guideDummy.updateMatrix();
      this.laneGuideInst.setMatrixAt(i, this.guideDummy.matrix);
      const lum = 0.35 + wave * 0.65;
      this.guideColor.setRGB(0.98 * lum, 0.8 * lum, 0.1 * lum);
      this.laneGuideInst.setColorAt(i, this.guideColor);
    }
    this.laneGuideInst.instanceMatrix.needsUpdate = true;
    if (this.laneGuideInst.instanceColor) this.laneGuideInst.instanceColor.needsUpdate = true;

    const arrivalTarget = this.laneGuidePath[this.laneGuidePath.length - 1] ?? RIFT_LANE_CLASH_CENTER[this.playerLane];
    const arrived =
      this.playerHero.position.distanceTo(arrivalTarget) <= 16.5 || this.laneGuideElapsed >= 36;
    if (arrived) {
      this.disposeLaneGuidanceVisual();
      if (this.laneGuideElapsed < 35) {
        this.callbacks.onAnnounce(`已抵达【${LANE_LABELS[this.playerLane].name}】！清理兵线并推进敌方防御塔`, 'blue');
      }
    }
  }

  private disposeLaneGuidanceVisual(): void {
    this.laneGuideActive = false;
    this.laneGuideMarkers.length = 0;
    this.laneGuidePath = [];
    this.laneGuideInst = null;
    if (this.laneGuideGroup) {
      this.scene.remove(this.laneGuideGroup);
      disposeObject3D(this.laneGuideGroup);
      this.laneGuideGroup = null;
    }
  }

  public async debugSwitchPlayerHero(newHeroId: HeroId): Promise<void> {
    if (!this.playerHero || this.switchingHero) return;
    if (this.playerHero.config.id === newHeroId) return;
    this.switchingHero = true;

    try {
      const nextCfg = getHeroConfig(newHeroId);
      this.activeAimSlot = null;
      this.activeAimState = null;
      this.castIndicator.hide();

      this.playerHero.detachModel();
      this.playerHero.swapHeroConfig(nextCfg);

      const [loaded] = await Promise.all([
        loadHeroModelOnDemand(nextCfg),
        vfxTextureBank.preloadHero(newHeroId),
      ]);
      this.playerHero.attachModel(loaded);
      audioManager.preloadHeroAudio(newHeroId);
      this.vfx.spawnRing(this.playerHero.position, 0.4, 3.2, 0x0ac8b9, 0.45);
      this.playSfx('level_up');
      this.callbacks.onHeroSwapped(newHeroId);
      this.callbacks.onAnnounce(`已切换英雄：${nextCfg.name}`, 'blue');
      this.pushHudSnapshot();
    } finally {
      this.switchingHero = false;
    }
  }

  public setQuality(level: QualityLevel): void {
    this.renderEngine.applyQuality(level);
    this.vfx.setParticleBudget(renderEngineBudget(this.renderEngine));
    this.pushHudSnapshot();
  }

  private forwardGuestCmd(cmd: RemotePlayerCmd): boolean {
    if (this.netRole !== 'guest' || !this.playerHero) return false;
    this.onGuestSendCmd?.(this.playerHero.uid, cmd);
    return true;
  }

  public setPlayerMove(dx: number, dz: number): void {
    if (!this.playerHero) return;
    const mag = Math.hypot(dx, dz);
    if (mag > 0.05) {
      this.playerMoveTarget = null;
      if (mag > 0.35 && this.playerHero.alive && !this.winner) {
        audioManager.playHeroCombatVo(this.playerHero.config.id, 'move');
      }
    }
    this.playerHero.moveInputX = dx;
    this.playerHero.moveInputZ = dz;
    if (this.netRole === 'guest') {
      this.onGuestSendCmd?.(this.playerHero.uid, { kind: 'move', dx: Number(dx.toFixed(2)), dz: Number(dz.toFixed(2)) });
    }
  }

  public setPlayerMoveTarget(worldPoint: THREE.Vector3, showRipple = true): void {
    if (!this.playerHero || !this.playerHero.alive || this.winner) return;
    const target = worldPoint.clone();
    target.y = 0;
    this.clampToArena(target, this.playerHero.radius, this.playerHero.team);
    if (showRipple) {
      this.vfx.spawnRing(target, 0.14, 0.9, 0x22d3ee, 0.28, './assets/vfx/common/ring.webp');
    }
    audioManager.playHeroCombatVo(this.playerHero.config.id, 'move');
    if (this.forwardGuestCmd({ kind: 'move_target', x: Number(target.x.toFixed(2)), z: Number(target.z.toFixed(2)) })) {
      return;
    }
    this.playerMoveTarget = target;
    this.playerHero.cancelRecall();
  }

  public setHoldingAutoAttack(holding: boolean, mode: AttackTargetMode = 'hero'): void {
    this.holdingAutoAttack = holding;
    if (holding) this.holdingAttackMode = mode;
    if (this.forwardGuestCmd({ kind: 'attack', holding, mode })) return;
    if (holding) {
      this.triggerPlayerAutoAttack(mode);
    }
  }

  public togglePlayerTargetLock(uid: string | null): void {
    if (!uid || this.lockedTargetUid === uid) {
      this.lockedTargetUid = null;
    } else {
      const unit = this.heroes.find((h) => h.uid === uid && h.alive && h.team !== this.localTeam && !h.isStealthed());
      this.lockedTargetUid = unit ? unit.uid : null;
    }
    this.playSfx('ui_click');
    if (this.forwardGuestCmd({ kind: 'lock_target', uid: this.lockedTargetUid })) {
      this.pushHudSnapshot();
      return;
    }
    this.pushHudSnapshot();
  }

  public triggerPlayerAutoAttack(mode: AttackTargetMode = 'hero'): void {
    const hero = this.playerHero;
    if (!hero || !hero.alive || hero.isStunned() || hero.isAirborne() || hero.isInStasis()) return;
    if (this.forwardGuestCmd({ kind: 'attack', holding: true, mode })) {
      window.setTimeout(() => {
        if (!this.holdingAutoAttack) this.forwardGuestCmd({ kind: 'attack', holding: false, mode });
      }, 120);
      return;
    }
    this.executeHeroAutoAttack(hero, mode);
  }

  private executeHeroAutoAttack(hero: HeroEntity, mode: AttackTargetMode): void {
    if (!hero.alive || hero.isStunned() || hero.isAirborne() || hero.isInStasis()) return;
    const effectiveRange = hero.getEffectiveAttackRange();
    const inRangeMax = effectiveRange + 0.25;
    const enemies = this.getEnemyUnits(hero.team);

    const tryAttack = (target: CombatUnit, edgeDist: number): void => {
      if (hero.attackCooldown <= 0) {
        executeAutoAttack(hero, target, this);
        if (hero === this.playerHero) {
          this.lastAutoAttackTarget = {
            uid: target.uid,
            kind: target.kind,
            name: target.name,
            dist: Number(Math.max(0, edgeDist).toFixed(3)),
            timestamp: Number(this.elapsedSec.toFixed(3)),
          };
        }
      }
    };

    const lockUid = hero === this.playerHero ? this.lockedTargetUid : this.remoteLockTargets.get(hero.uid) ?? null;
    const preferLowHp = hero === this.playerHero && this.targetPriority === 'low_hp';

    let lockedInRange: CombatUnit | null = null;
    let lockedEdgeDist = Infinity;

    let bestHero: CombatUnit | null = null;
    let bestHeroEdgeDist = Infinity;
    let bestHeroHp = Infinity;

    let bestNonHero: CombatUnit | null = null;
    let bestNonHeroEdgeDist = Infinity;
    let bestNonHeroHp = Infinity;

    let bestMinionOrMonster: CombatUnit | null = null;
    let bestMinionScore = Infinity;
    let bestMinionEdgeDist = Infinity;

    let bestStructure: CombatUnit | null = null;
    let bestStructureEdgeDist = Infinity;

    for (let i = 0; i < enemies.length; i++) {
      const u = enemies[i];
      if (!u.alive || u.isStealthed() || u.isUntargetable()) continue;
      if (!this.isUnitVisibleToTeam(u, hero.team)) continue;
      if (isStructureKind(u.kind) && this.isStructureInvulnerable(u)) continue;

      const edgeDist = u.position.distanceTo(hero.position) - u.radius;
      if (edgeDist > inRangeMax) continue;

      if (u.kind === 'hero') {
        if (lockUid && u.uid === lockUid) {
          lockedInRange = u;
          lockedEdgeDist = edgeDist;
        }
        const betterHero = preferLowHp
          ? u.hp < bestHeroHp - 0.5 || (Math.abs(u.hp - bestHeroHp) <= 0.5 && edgeDist < bestHeroEdgeDist)
          : edgeDist < bestHeroEdgeDist - 0.05 || (Math.abs(edgeDist - bestHeroEdgeDist) <= 0.05 && u.hp < bestHeroHp);
        if (betterHero) {
          bestHero = u;
          bestHeroEdgeDist = edgeDist;
          bestHeroHp = u.hp;
        }
      } else {
        if (
          edgeDist < bestNonHeroEdgeDist - 0.05 ||
          (Math.abs(edgeDist - bestNonHeroEdgeDist) <= 0.05 && u.hp < bestNonHeroHp)
        ) {
          bestNonHero = u;
          bestNonHeroEdgeDist = edgeDist;
          bestNonHeroHp = u.hp;
        }
        if (u.kind === 'minion' || u.kind === 'monster' || u.kind === 'summon') {
          const lastHitBonus = u.kind === 'minion' && u.hp <= hero.getAttackDamage() * 1.15 ? -2.0 : 0;
          const sc = edgeDist + (u.hp / Math.max(1, u.maxHp)) * 0.6 + lastHitBonus;
          if (sc < bestMinionScore) {
            bestMinionScore = sc;
            bestMinionOrMonster = u;
            bestMinionEdgeDist = edgeDist;
          }
        } else if (isStructureKind(u.kind) && edgeDist < bestStructureEdgeDist) {
          bestStructure = u;
          bestStructureEdgeDist = edgeDist;
        }
      }
    }

    if (mode === 'hero') {
      // Tier 1: Portrait-locked enemy hero in TRUE effective attack/Q-lunge range -> else nearest (or low_hp) in-range enemy hero
      if (lockedInRange) {
        tryAttack(lockedInRange, lockedEdgeDist);
        return;
      }
      if (bestHero) {
        tryAttack(bestHero, bestHeroEdgeDist);
        return;
      }
      // Tier 2: NO enemy hero in TRUE effective range -> IMMEDIATELY attack nearest in-range minion/monster/summon/structure REGARDLESS of joystick!
      if (bestNonHero) {
        tryAttack(bestNonHero, bestNonHeroEdgeDist);
        return;
      }
    } else if (mode === 'minion') {
      if (bestMinionOrMonster) {
        tryAttack(bestMinionOrMonster, bestMinionEdgeDist);
        return;
      }
      if (bestNonHero) {
        tryAttack(bestNonHero, bestNonHeroEdgeDist);
        return;
      }
      if (bestHero) {
        tryAttack(bestHero, bestHeroEdgeDist);
        return;
      }
    } else if (mode === 'turret') {
      if (bestStructure) {
        tryAttack(bestStructure, bestStructureEdgeDist);
        return;
      }
      if (bestNonHero) {
        tryAttack(bestNonHero, bestNonHeroEdgeDist);
        return;
      }
      if (bestHero) {
        tryAttack(bestHero, bestHeroEdgeDist);
        return;
      }
    }

    // Tier 3: ONLY when Tier 1 & Tier 2 are completely empty AND joystick is idle (< 0.08) -> step-chase smart target within range + 3.6
    if (Math.hypot(hero.moveInputX, hero.moveInputZ) < 0.08 && !hero.isCastLocked() && !hero.isRooted()) {
      const chaseTarget = this.findSmartTarget(hero, effectiveRange + 3.6, mode);
      if (!chaseTarget) return;
      const dx = chaseTarget.position.x - hero.position.x;
      const dz = chaseTarget.position.z - hero.position.z;
      const len = Math.max(0.01, Math.hypot(dx, dz));
      hero.facingYaw = Math.atan2(dx, dz);
      hero.position.x += (dx / len) * 0.35;
      hero.position.z += (dz / len) * 0.35;
      this.clampToArena(hero.position, hero.radius, hero.team);
    }
  }

  public triggerPlayerRecall(): void {
    if (!this.playerHero || !this.playerHero.alive) return;
    if (this.forwardGuestCmd({ kind: 'recall' })) {
      this.playSfx('recall');
      return;
    }
    this.playerMoveTarget = null;
    this.playerHero.moveInputX = 0;
    this.playerHero.moveInputZ = 0;
    this.playerHero.startRecall();
    this.playSfx('recall');
  }

  public upgradePlayerSkill(slot: SkillSlot): void {
    if (!this.playerHero) return;
    if (this.forwardGuestCmd({ kind: 'upgrade', slot })) {
      this.playSfx('level_up');
      return;
    }
    if (this.playerHero.upgradeSkill(slot)) {
      this.playSfx('level_up');
      this.pushHudSnapshot();
    }
  }

  /** v2.8.0 D2: Remote global shop enabled anywhere on the map (alive or dead, Host & P2P Guest)! */
  public canHeroUseShop(_hero: HeroEntity): boolean {
    return true;
  }

  public canPlayerUseShop(): boolean {
    return Boolean(this.playerHero);
  }

  /** Physical Fountain occupancy ONLY (fountain heal/homeguard/cart badge — strictly decoupled from remote shop!) */
  public isPlayerInFountain(): boolean {
    if (!this.playerHero || !this.playerHero.alive) return false;
    const ownFountain = this.getFountainPosition(this.playerHero.team);
    return this.playerHero.position.distanceTo(ownFountain) <= FOUNTAIN_HEAL_RADIUS + 2.8;
  }

  /** Returns true when the local player can immediately afford at least 1 recommended quick-buy item within 6 slots */
  public hasAffordableQuickBuy(): boolean {
    const p = this.playerHero;
    if (!p) return false;
    const gold = Math.floor(p.gold);
    const recIds = getRecommendedNextItems(p.config.id, p.ownedItemIds, gold);
    for (let i = 0; i < recIds.length; i++) {
      const item = ITEM_BY_ID.get(recIds[i]);
      if (!item) continue;
      const plan = resolveItemPurchase(item, p.ownedItemIds);
      if (gold >= plan.effectiveCost && plan.finalSlotCount <= 6) {
        return true;
      }
    }
    return false;
  }

  public buyPlayerItem(item: ItemConfig): boolean {
    if (!this.playerHero) return false;
    if (this.forwardGuestCmd({ kind: 'buy', itemId: item.id })) {
      this.playSfx('shop_buy');
      return true;
    }
    const res = this.playerHero.buyItem(item);
    if (res.ok) {
      this.playSfx('shop_buy');
      this.vfx.spawnRing(this.playerHero.position, 0.3, 2.2, 0xc8aa6e, 0.35);
      this.vfx.spawnPopup(
        this.playerHero.position,
        `${res.synthesized ? '合成' : '购买'} ${item.name} (-${res.spent}G)`,
        'gold',
      );
      this.pushHudSnapshot();
      return true;
    }
    this.playSfx('ui_cancel');
    return false;
  }

  public sellPlayerItem(slotIndex: number): boolean {
    if (!this.playerHero) return false;
    if (this.forwardGuestCmd({ kind: 'sell', slotIndex })) {
      this.playSfx('shop_sell');
      return true;
    }
    const res = this.playerHero.sellItem(slotIndex);
    if (res.ok && res.item) {
      this.playSfx('shop_sell');
      this.vfx.spawnPopup(this.playerHero.position, `出售 ${res.item.name} (+${res.refund}G)`, 'gold');
      this.pushHudSnapshot();
      return true;
    }
    return false;
  }

  /** Triggers equipped Wild Rift Boot Enchantment active (Zhonya Stasis / Quicksilver / Protobelt) */
  public triggerPlayerBootEnchant(): boolean {
    if (!this.playerHero || !this.playerHero.alive || this.winner) return false;
    const dirX = Math.sin(this.playerHero.facingYaw);
    const dirZ = Math.cos(this.playerHero.facingYaw);
    if (this.forwardGuestCmd({ kind: 'enchant', dirX, dirZ })) {
      return true;
    }
    return this.executeHeroBootEnchant(this.playerHero, dirX, dirZ);
  }

  public executeHeroBootEnchant(hero: HeroEntity, dirX: number, dirZ: number): boolean {
    if (!hero.alive || hero.enchantCooldown > 0.05) return false;
    const item = hero.getActiveEnchantItem();
    if (!item || !item.enchantId) return false;
    // Only Quicksilver can be cast while hard-CC'd; Stasis/Protobelt cannot cast during Stasis
    if (hero.isInStasis()) return false;
    if (item.enchantId !== 'quicksilver' && hero.isStunned()) return false;

    const cd = item.enchantCooldownSec ?? 45;
    hero.enchantCooldown = cd;
    hero.cancelRecall();
    const near = this.isNearCamera(hero.position, 42);

    if (item.enchantId === 'stasis') {
      hero.stasisTimer = 2.5;
      hero.cancelDash();
      hero.moveInputX = 0;
      hero.moveInputZ = 0;
      if (near) {
        this.vfx.spawnRing(hero.position, 0.4, 3.2, 0xfacc15, 0.55, './assets/vfx/garen/r_decal.webp');
        this.vfx.spawnBurst(hero.position, 0xfde047, 18, 5.5, './assets/vfx/common/spark.webp');
        this.vfx.spawnPopup(hero.position, '中娅金身 · 无敌凝滞!', 'gold', true);
        this.playSfx('stasis_zhonya', undefined, hero.position);
      }
      if (this.netRole === 'host') {
        this.pendingNetEvents.push({ kind: 'sfx', sfx: 'stasis_zhonya', x: hero.position.x, z: hero.position.z });
      }
      return true;
    }

    if (item.enchantId === 'quicksilver') {
      const purged = hero.cleanseControlEffects();
      hero.addStatus({ id: 'qss_haste', type: 'haste', duration: 1.5, value: 0.5 });
      if (near) {
        this.vfx.spawnRing(hero.position, 0.4, 3.0, 0x38bdf8, 0.45, './assets/vfx/indicators/scuttle_shrine_sigil.webp');
        this.vfx.spawnBurst(hero.position, 0x7dd3fc, 16, 6.2, './assets/vfx/common/glow.webp');
        this.vfx.spawnPopup(hero.position, purged > 0 ? '水银解控!' : '水银爆发加速!', 'status');
        this.playSfx('quicksilver_cleanse', undefined, hero.position);
      }
      if (this.netRole === 'host') {
        this.pendingNetEvents.push({ kind: 'sfx', sfx: 'quicksilver_cleanse', x: hero.position.x, z: hero.position.z });
      }
      return true;
    }

    // Protobelt (Hextech Rocketbelt): forward rocket dash + 5 fiery magic bolts fan!
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX / len;
    const nz = dirZ / len;
    const dest = new THREE.Vector3(hero.position.x + nx * 4.8, 0, hero.position.z + nz * 4.8);
    this.clampToArena(dest, hero.radius, hero.team);
    hero.startDash(dest, 24);
    const dmg = Math.round(95 + hero.level * 10 + hero.getAbilityPower() * 0.25);
    const baseYaw = Math.atan2(nx, nz);
    for (let i = -2; i <= 2; i++) {
      const ang = baseYaw + i * 0.16;
      this.spawnProjectile({
        team: hero.team,
        owner: hero,
        origin: hero.position.clone().add(new THREE.Vector3(0, 0.9, 0)),
        dirX: Math.sin(ang),
        dirZ: Math.cos(ang),
        speed: 22,
        maxRange: 7.6,
        radius: 0.6,
        color: 0xf97316,
        vfxTex: './assets/vfx/annie/q_flames.webp',
        kind: 'linear',
        shape: 'bolt',
        scale: 0.85,
        onHit: (victim) => {
          this.dealDamage(hero, victim, dmg, 'magic', { skillTag: 'protobelt' });
        },
      });
    }
    if (near) {
      this.vfx.spawnBurst(hero.position, 0xfb923c, 16, 7.2, './assets/vfx/annie/flames.webp');
      this.vfx.spawnPopup(hero.position, '海克斯火箭腰带!', 'magic');
      this.playSfx('protobelt_dash', undefined, hero.position);
    }
    if (this.netRole === 'host') {
      this.pendingNetEvents.push({ kind: 'sfx', sfx: 'protobelt_dash', x: hero.position.x, z: hero.position.z });
    }
    return true;
  }

  /** Unleashes Eye of the Herald (sru_herald.glb) to charge & smash enemy turrets! */
  public triggerPlayerSummonHerald(): boolean {
    if (!this.playerHero || !this.playerHero.alive || this.winner) return false;
    if (this.forwardGuestCmd({ kind: 'summon_herald' })) return true;
    return this.executeHeroSummonHerald(this.playerHero);
  }

  public executeHeroSummonHerald(hero: HeroEntity): boolean {
    if (!hero.alive || hero.heraldEyeTimer <= 0 || this.currentTheme !== 'mid') return false;
    hero.heraldEyeTimer = 0;
    const spawned = this.jungle.summonAlliedHerald(hero, this);
    if (spawned) {
      this.rebuildUnitCache();
      this.pushHudSnapshot();
      return true;
    }
    return false;
  }

  /** Wild Rift Champion Mastery 7 overhead badge flare (also usable in v2.2 & v2.3) */
  public triggerPlayerMasteryEmote(): boolean {
    if (!this.playerHero || this.winner) return false;
    if (this.forwardGuestCmd({ kind: 'mastery' })) {
      this.playSfx('mastery_emote');
      return true;
    }
    return this.executeHeroMasteryEmote(this.playerHero);
  }

  public executeHeroMasteryEmote(hero: HeroEntity): boolean {
    if (hero.getBuff('mastery_cd') > 0) return false;
    hero.setBuff('mastery_cd', 4.0);
    if (this.isNearCamera(hero.position, 44)) {
      this.vfx.spawnRing(hero.position, 0.5, 3.0, 0x38bdf8, 0.65, './assets/vfx/indicators/aoe_ring.webp');
      this.vfx.spawnBurst(hero.position.clone().add(new THREE.Vector3(0, 1.8, 0)), 0xfacc15, 14, 4.2, './assets/vfx/common/spark.webp');
      this.vfx.spawnPopup(hero.position.clone().add(new THREE.Vector3(0, 0.9, 0)), '★ 7级成就 ★', 'gold', true);
      this.playSfx('mastery_emote', undefined, hero.position);
    }
    if (this.netRole === 'host') {
      this.pendingNetEvents.push({ kind: 'sfx', sfx: 'mastery_emote', x: hero.position.x, z: hero.position.z });
    }
    return true;
  }

  public sendQuickChat(text: string): void {
    if (!this.playerHero) return;
    const clean = text.trim().slice(0, 36);
    if (!clean) return;
    if (this.forwardGuestCmd({ kind: 'quick_chat', text: clean })) {
      this.playSfx('ping_alert');
      return;
    }
    this.pushQuickChatMessage(this.playerHero.displayName, this.playerHero.team, clean);
  }

  private pushQuickChatMessage(senderName: string, team: Team, text: string): void {
    const msg: QuickChatMessage = {
      id: this.quickChatSeq++,
      senderName,
      team,
      text,
      timestamp: Date.now(),
    };
    this.quickChats.push(msg);
    if (this.quickChats.length > 5) this.quickChats.shift();
    if (this.netRole === 'host') {
      this.pendingNetEvents.push({ kind: 'chat', msg });
    }
    this.playSfx('ping_alert');
    this.pushHudSnapshot();
  }

  public initiateOrVoteSurrender(accept: boolean): void {
    if (!this.playerHero || this.winner) return;
    if (this.forwardGuestCmd({ kind: 'surrender_vote', accept })) {
      return;
    }
    this.processSurrenderVote(this.playerHero, accept);
  }

  private processSurrenderVote(voter: HeroEntity, accept: boolean): void {
    if (this.winner) return;
    const teamHumans = this.heroes.filter((h) => h.team === voter.team && h.isHuman && !h.isOfflineBot);
    const needed = Math.max(1, Math.ceil(teamHumans.length * 0.6));
    if (!this.surrenderVote || !this.surrenderVote.active) {
      if (this.elapsedSec < 180) {
        if (voter === this.playerHero) {
          this.callbacks.onAnnounce(`开局 3 分钟后方可发起投降投票（剩余 ${Math.ceil(180 - this.elapsedSec)}s）`, 'gold');
        }
        return;
      }
      this.surrenderVoters.clear();
      this.surrenderVote = {
        active: true,
        team: voter.team,
        yesCount: 0,
        noCount: 0,
        needed,
        remainingSec: 25,
        localVoted: false,
      };
    }
    if (this.surrenderVote.team !== voter.team || this.surrenderVoters.has(voter.uid)) return;
    this.surrenderVoters.add(voter.uid);
    if (accept) this.surrenderVote.yesCount += 1;
    else this.surrenderVote.noCount += 1;
    if (voter === this.playerHero) this.surrenderVote.localVoted = true;

    if (this.surrenderVote.yesCount >= this.surrenderVote.needed) {
      const winnerTeam: Team = voter.team === 'blue' ? 'red' : 'blue';
      this.surrenderVote.active = false;
      this.announce(`${voter.team === 'blue' ? '蓝方' : '红方'}已同意投降，对局结束！`, 'gold');
      this.finishMatch(winnerTeam);
    } else if (this.surrenderVote.noCount > teamHumans.length - this.surrenderVote.needed) {
      this.surrenderVote = null;
      this.surrenderVoters.clear();
      this.announce('投降投票未通过，继续战斗！', 'gold');
    }
    this.pushHudSnapshot();
  }

  public handleSkillAimUpdate(slot: SkillSlot, aim: SkillAimState): void {
    this.activeAimSlot = slot;
    this.activeAimState = aim;
    this.updateCastIndicatorVisual();
  }

  public handleSkillRelease(slot: SkillSlot, aim: SkillAimState): void {
    this.activeAimSlot = null;
    this.activeAimState = null;
    this.castIndicator.hide();

    const hero = this.playerHero;
    if (!hero || !hero.alive) return;

    if (aim.isCancelling) {
      this.playSfx('ui_cancel');
      return;
    }

    if (
      this.forwardGuestCmd({
        kind: 'skill',
        slot,
        dirX: Number(aim.dirX.toFixed(3)),
        dirZ: Number(aim.dirZ.toFixed(3)),
        distanceRatio: Number(aim.distanceRatio.toFixed(2)),
        isQuickTap: aim.isQuickTap,
      })
    ) {
      audioManager.playHeroSkillSfx(hero.config.id, slot, slot === 'R' ? 'skill_ult' : 'skill_slash');
      if (slot === 'R') audioManager.playHeroCombatVo(hero.config.id, 'ult');
      return;
    }

    const resolved = this.resolveAimTarget(hero, slot, aim);
    const ok = executeHeroSkill(
      hero,
      {
        slot,
        dirX: resolved.dirX,
        dirZ: resolved.dirZ,
        targetX: resolved.targetX,
        targetZ: resolved.targetZ,
        targetUnit: resolved.targetUnit,
        isSmartCast: aim.isQuickTap,
      },
      this,
    );
    if (ok) {
      this.pushHudSnapshot();
    }
  }

  public handleDesktopSkillCast(slot: SkillSlot, worldPoint: THREE.Vector3 | null): void {
    const hero = this.playerHero;
    if (!hero || !hero.alive) return;
    const skill = hero.config.skills[slot];
    let dirX = Math.sin(hero.facingYaw);
    let dirZ = Math.cos(hero.facingYaw);
    let targetX = hero.position.x + dirX * Math.min(skill.range, 6);
    let targetZ = hero.position.z + dirZ * Math.min(skill.range, 6);
    let ratio = 0.7;
    let chosenTarget: CombatUnit | null = null;

    if (worldPoint) {
      const dx = worldPoint.x - hero.position.x;
      const dz = worldPoint.z - hero.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.1) {
        dirX = dx / dist;
        dirZ = dz / dist;
      }
      const clampedDist = Math.min(dist, skill.range);
      ratio = Math.min(1, clampedDist / Math.max(1, skill.range));
      targetX = hero.position.x + dirX * clampedDist;
      targetZ = hero.position.z + dirZ * clampedDist;
      chosenTarget =
        this.findUnitNearPoint(hero, worldPoint.x, worldPoint.z, skill.range + 1.8, 2.8) ??
        this.findSmartTarget(hero, skill.range + 1.5);
    } else {
      // Keyboard quick-cast without ground cursor: auto-aim directly at smartTarget!
      const resolved = this.resolveAimTarget(hero, slot, {
        slot,
        dirX,
        dirZ,
        distanceRatio: 0.7,
        isQuickTap: true,
        isCancelling: false,
      });
      dirX = resolved.dirX;
      dirZ = resolved.dirZ;
      targetX = resolved.targetX;
      targetZ = resolved.targetZ;
      chosenTarget = resolved.targetUnit;
    }

    if (
      this.forwardGuestCmd({
        kind: 'skill',
        slot,
        dirX: Number(dirX.toFixed(3)),
        dirZ: Number(dirZ.toFixed(3)),
        distanceRatio: Number(ratio.toFixed(2)),
        isQuickTap: !worldPoint,
      })
    ) {
      audioManager.playHeroSkillSfx(hero.config.id, slot, slot === 'R' ? 'skill_ult' : 'skill_slash');
      if (slot === 'R') audioManager.playHeroCombatVo(hero.config.id, 'ult');
      return;
    }

    const ok = executeHeroSkill(
      hero,
      {
        slot,
        dirX,
        dirZ,
        targetX,
        targetZ,
        targetUnit: chosenTarget,
        isSmartCast: !worldPoint,
      },
      this,
    );
    if (ok) {
      this.pushHudSnapshot();
    }
  }

  /** Picks the closest valid enemy unit near an explicit manual aim point (cursor / mobile drag reticle) */
  private findUnitNearPoint(
    hero: HeroEntity,
    aimX: number,
    aimZ: number,
    maxCastRange: number,
    pickRadius = 2.8,
  ): CombatUnit | null {
    const enemies = this.getEnemyUnits(hero.team);
    let best: CombatUnit | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < enemies.length; i++) {
      const u = enemies[i];
      if (!u.alive || u.isStealthed() || u.isUntargetable()) continue;
      if (!this.isUnitVisibleToTeam(u, hero.team)) continue;
      if (isStructureKind(u.kind) && this.isStructureInvulnerable(u)) continue;
      const distFromHero = u.position.distanceTo(hero.position);
      if (distFromHero > maxCastRange + u.radius) continue;
      const distToAim = Math.hypot(u.position.x - aimX, u.position.z - aimZ);
      if (distToAim > pickRadius + u.radius) continue;
      const score = distToAim - (u.kind === 'hero' ? 1.0 : 0);
      if (score < bestScore) {
        bestScore = score;
        best = u;
      }
    }
    return best;
  }

  private resolveAimTarget(
    hero: HeroEntity,
    slot: SkillSlot,
    aim: SkillAimState,
  ): { dirX: number; dirZ: number; targetX: number; targetZ: number; targetUnit: CombatUnit | null } {
    const skill = hero.config.skills[slot];
    const smartTarget = this.findSmartTarget(hero, Math.max(skill.range + 1.5, 8));

    if (aim.isQuickTap) {
      const hid = hero.config.id;
      const isMobility =
        (hid === 'ezreal' && slot === 'E') ||
        (hid === 'vayne' && slot === 'Q') ||
        (hid === 'riven' && slot === 'E') ||
        (hid === 'fiora' && slot === 'Q') ||
        (hid === 'ahri' && slot === 'R') ||
        (hid === 'akali' && slot === 'R') ||
        (hid === 'fizz' && slot === 'E') ||
        (hid === 'khazix' && slot === 'E') ||
        (hid === 'lucian' && slot === 'E');
      if (isMobility && Math.hypot(hero.moveInputX, hero.moveInputZ) > 0.15) {
        const len = Math.hypot(hero.moveInputX, hero.moveInputZ);
        const dx = hero.moveInputX / len;
        const dz = hero.moveInputZ / len;
        return {
          dirX: dx,
          dirZ: dz,
          targetX: hero.position.x + dx * skill.range,
          targetZ: hero.position.z + dz * skill.range,
          targetUnit: smartTarget,
        };
      }

      if (smartTarget) {
        let aimX = smartTarget.position.x;
        let aimZ = smartTarget.position.z;
        if (skill.indicatorType === 'line' && smartTarget instanceof HeroEntity) {
          const mvLen = Math.hypot(smartTarget.moveInputX, smartTarget.moveInputZ);
          if (mvLen > 0.12 && !smartTarget.isStunned() && !smartTarget.isRooted() && !smartTarget.isCastLocked()) {
            const rawDist = smartTarget.position.distanceTo(hero.position);
            const estSpeed = Math.max(16, Math.min(34, skill.range * 2.1));
            const windup =
              getSkillWindupProfile(hero, {
                slot,
                dirX: 0,
                dirZ: 0,
                targetX: aimX,
                targetZ: aimZ,
                isSmartCast: true,
              })?.windupSec ?? 0;
            const tLead = Math.min(0.42, rawDist / estSpeed + windup * 0.5) * 0.62;
            const tgtSpeed = smartTarget.getMoveSpeed();
            aimX += (smartTarget.moveInputX / mvLen) * tgtSpeed * tLead;
            aimZ += (smartTarget.moveInputZ / mvLen) * tgtSpeed * tLead;
          }
        }
        const dx = aimX - hero.position.x;
        const dz = aimZ - hero.position.z;
        const dist = Math.max(0.01, Math.hypot(dx, dz));
        return {
          dirX: dx / dist,
          dirZ: dz / dist,
          targetX: aimX,
          targetZ: aimZ,
          targetUnit: smartTarget,
        };
      }

      const fx = Math.sin(hero.facingYaw);
      const fz = Math.cos(hero.facingYaw);
      return {
        dirX: fx,
        dirZ: fz,
        targetX: hero.position.x + fx * (skill.range * 0.7),
        targetZ: hero.position.z + fz * (skill.range * 0.7),
        targetUnit: null,
      };
    }

    const castDist = Math.max(1.2, skill.range * aim.distanceRatio);
    const tx = hero.position.x + aim.dirX * castDist;
    const tz = hero.position.z + aim.dirZ * castDist;
    const aimedUnit = this.findUnitNearPoint(hero, tx, tz, Math.max(skill.range + 1.8, 8), 3.0);
    return {
      dirX: aim.dirX,
      dirZ: aim.dirZ,
      targetX: tx,
      targetZ: tz,
      targetUnit: aimedUnit ?? smartTarget,
    };
  }

  private updateCastIndicatorVisual(): void {
    const hero = this.playerHero;
    if (!hero || !hero.alive) {
      this.castIndicator.hide();
      return;
    }
    if (this.activeAimSlot && this.activeAimState) {
      const skill = hero.config.skills[this.activeAimSlot];
      const resolved = this.resolveAimTarget(hero, this.activeAimSlot, this.activeAimState);
      this.castIndicator.show(
        hero.position,
        skill,
        resolved.dirX,
        resolved.dirZ,
        resolved.targetX,
        resolved.targetZ,
        this.activeAimState.isCancelling,
      );
      return;
    }
    if (this.activeSummonerSlot && this.activeSummonerAim) {
      const spellId = hero.summonerSpells[this.activeSummonerSlot];
      const aim = this.activeSummonerAim;
      if (spellId === 'flash') {
        let dirX = aim.dirX;
        let dirZ = aim.dirZ;
        if (aim.isQuickTap || Math.hypot(dirX, dirZ) < 0.05) {
          const mLen = Math.hypot(hero.moveInputX, hero.moveInputZ);
          if (mLen > 0.12) {
            dirX = hero.moveInputX / mLen;
            dirZ = hero.moveInputZ / mLen;
          } else {
            dirX = Math.sin(hero.facingYaw);
            dirZ = Math.cos(hero.facingYaw);
          }
        }
        const dist = FLASH_INDICATOR_CFG.range * (aim.isQuickTap ? 1 : Math.max(0.45, aim.distanceRatio));
        this.castIndicator.show(
          hero.position,
          FLASH_INDICATOR_CFG,
          dirX,
          dirZ,
          hero.position.x + dirX * dist,
          hero.position.z + dirZ * dist,
          aim.isCancelling,
        );
      } else if (spellId === 'ignite') {
        const enemy = this.getEnemyHero(hero.team, hero.position);
        const tx = enemy && enemy.alive ? enemy.position.x : hero.position.x + Math.sin(hero.facingYaw) * 5;
        const tz = enemy && enemy.alive ? enemy.position.z : hero.position.z + Math.cos(hero.facingYaw) * 5;
        this.castIndicator.show(hero.position, IGNITE_INDICATOR_CFG, 0, 1, tx, tz, aim.isCancelling);
      } else if (spellId === 'smite') {
        const mon = this.findBestSmiteTarget(hero);
        const tx = mon ? mon.position.x : hero.position.x + Math.sin(hero.facingYaw) * 5;
        const tz = mon ? mon.position.z : hero.position.z + Math.cos(hero.facingYaw) * 5;
        this.castIndicator.show(hero.position, SMITE_INDICATOR_CFG, 0, 1, tx, tz, aim.isCancelling);
      } else {
        this.castIndicator.hide();
      }
      return;
    }
    this.castIndicator.hide();
  }

  public handleSummonerAimUpdate(slot: SummonerSlot, aim: SummonerAimState): void {
    this.activeAimSlot = null;
    this.activeAimState = null;
    this.activeSummonerSlot = slot;
    this.activeSummonerAim = aim;
    this.updateCastIndicatorVisual();
  }

  public handleSummonerRelease(slot: SummonerSlot, aim: SummonerAimState): void {
    this.activeSummonerSlot = null;
    this.activeSummonerAim = null;
    this.castIndicator.hide();

    const hero = this.playerHero;
    if (!hero || !hero.alive) return;
    if (aim.isCancelling) {
      this.playSfx('ui_cancel');
      return;
    }

    let dirX = aim.dirX;
    let dirZ = aim.dirZ;
    let ratio = aim.isQuickTap ? 1 : Math.max(0.45, aim.distanceRatio);
    if (aim.isQuickTap || Math.hypot(dirX, dirZ) < 0.05) {
      const mLen = Math.hypot(hero.moveInputX, hero.moveInputZ);
      if (mLen > 0.12) {
        dirX = hero.moveInputX / mLen;
        dirZ = hero.moveInputZ / mLen;
      } else {
        dirX = Math.sin(hero.facingYaw);
        dirZ = Math.cos(hero.facingYaw);
      }
      ratio = 1;
    }
    if (
      this.forwardGuestCmd({
        kind: 'summoner',
        slot,
        dirX: Number(dirX.toFixed(3)),
        dirZ: Number(dirZ.toFixed(3)),
        distanceRatio: Number(ratio.toFixed(2)),
        isQuickTap: aim.isQuickTap,
      })
    ) {
      return;
    }
    this.executeSummonerSpell(hero, slot, dirX, dirZ, ratio);
  }

  public handleDesktopSummonerCast(slot: SummonerSlot, worldPoint: THREE.Vector3 | null): void {
    const hero = this.playerHero;
    if (!hero || !hero.alive) return;

    let dirX = Math.sin(hero.facingYaw);
    let dirZ = Math.cos(hero.facingYaw);
    let ratio = 1;
    if (worldPoint) {
      const dx = worldPoint.x - hero.position.x;
      const dz = worldPoint.z - hero.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.1) {
        dirX = dx / dist;
        dirZ = dz / dist;
        ratio = Math.min(1, Math.max(0.35, dist / FLASH_INDICATOR_CFG.range));
      }
    }
    if (
      this.forwardGuestCmd({
        kind: 'summoner',
        slot,
        dirX: Number(dirX.toFixed(3)),
        dirZ: Number(dirZ.toFixed(3)),
        distanceRatio: Number(ratio.toFixed(2)),
        isQuickTap: !worldPoint,
      })
    ) {
      return;
    }
    this.executeSummonerSpell(hero, slot, dirX, dirZ, ratio);
  }

  private executeSummonerSpell(
    hero: HeroEntity,
    slot: SummonerSlot,
    dirX: number,
    dirZ: number,
    distRatio: number,
  ): void {
    const spellId = hero.summonerSpells[slot];
    if (hero.summonerCooldowns[slot] > 0.05) return;

    if (spellId === 'flash') {
      if (hero.isStunned() || hero.isRooted()) {
        this.vfx.spawnPopup(hero.position, '受控无法闪现', 'status');
        this.playSfx('ui_cancel');
        return;
      }
      const fromPos = hero.position.clone();
      const safeDistRatio = typeof distRatio === 'number' && Number.isFinite(distRatio) ? distRatio : 1;
      const blinkDist = FLASH_INDICATOR_CFG.range * Math.max(0.35, Math.min(1, safeDistRatio));
      const rawDx = typeof dirX === 'number' && Number.isFinite(dirX) ? dirX : 0;
      const rawDz = typeof dirZ === 'number' && Number.isFinite(dirZ) ? dirZ : 0;
      const maxAbs = Math.max(Math.abs(rawDx), Math.abs(rawDz));
      let ndx = Math.sin(hero.facingYaw);
      let ndz = Math.cos(hero.facingYaw);
      if (maxAbs > 1e-6) {
        const sx = rawDx / maxAbs;
        const sz = rawDz / maxAbs;
        const sLen = Math.hypot(sx, sz);
        if (sLen > 1e-6 && Number.isFinite(sLen)) {
          ndx = sx / sLen;
          ndz = sz / sLen;
        }
      }
      if (hero === this.playerHero) {
        this.playerMoveTarget = null;
      }
      hero.cancelRecall();
      hero.cancelDash();
      hero.facingYaw = Math.atan2(ndx, ndz);

      this.vfx.spawnRing(fromPos, 0.35, 2.6, 0xfde047, 0.34, './assets/vfx/common/ring.webp');
      this.vfx.spawnBurst(fromPos, 0xfacc15, 14, 5.4, './assets/vfx/common/spark.webp');

      const desiredEnd = new THREE.Vector3(
        hero.position.x + ndx * blinkDist,
        0,
        hero.position.z + ndz * blinkDist,
      );
      const landed = this.resolveBlinkDestination(fromPos, desiredEnd, hero.radius, hero.team);
      hero.position.copy(landed);

      if (this.battlefield) {
        for (const s of this.battlefield.getAllStructures()) {
          if (!s.alive) continue;
          const dx = hero.position.x - s.position.x;
          const dz = hero.position.z - s.position.z;
          const d = Math.hypot(dx, dz);
          const minDist = s.radius + hero.radius + 0.35;
          if (d < minDist) {
            const nx = d > 0.01 ? dx / d : ndx;
            const nz = d > 0.01 ? dz / d : ndz;
            hero.position.x = s.position.x + nx * minDist;
            hero.position.z = s.position.z + nz * minDist;
            this.clampToArena(hero.position, hero.radius, hero.team);
          }
        }
      }
      hero.root.position.set(hero.position.x, 0, hero.position.z);
      hero.root.rotation.y = hero.facingYaw;

      this.vfx.spawnRing(hero.position, 0.4, 3.0, 0xfef08a, 0.38, './assets/vfx/common/shockwave.webp');
      this.vfx.spawnBurst(hero.position, 0xfde047, 16, 6.2, './assets/vfx/common/glow.webp');
      this.vfx.spawnPopup(hero.position, '闪现!', 'gold');
      this.playSfx('summoner_flash');
      hero.summonerCooldowns[slot] = SUMMONER_META.flash.cooldown;
      this.pushHudSnapshot();
      return;
    }

    if (spellId === 'ignite') {
      const target = this.getEnemyHero(hero.team, hero.position) as HeroEntity | null;
      if (
        !target ||
        !target.alive ||
        target.isUntargetable() ||
        target.isStealthed() ||
        target.position.distanceTo(hero.position) > IGNITE_INDICATOR_CFG.range + target.radius
      ) {
        this.vfx.spawnPopup(hero.position, '引燃范围内无敌方英雄', 'status');
        this.playSfx('ui_cancel');
        return;
      }

      hero.cancelRecall();
      const totalDmg = 70 + hero.level * 20;
      const tickDmg = Math.round(totalDmg / 5);

      this.dealDamage(hero, target, tickDmg, 'true', { skillTag: 'summoner_ignite' });
      target.igniteTimer = 4.05;
      target.igniteTickAcc = 0;
      target.igniteTickDamage = tickDmg;
      target.igniteSourceId = hero.uid;
      target.addStatus({ id: 'summoner_ignite_gw', type: 'grievous_wounds', duration: 5.0, value: 0.4, sourceId: hero.uid });

      this.vfx.spawnGroundDecal(target.position, 2.8, 0xf97316, 0.65, './assets/vfx/annie/e_circle.webp', { spinSpeed: 3.2 });
      this.vfx.spawnRing(target.position, 0.4, 2.4, 0xfb923c, 0.4);
      this.vfx.spawnBurst(target.position, 0xf97316, 16, 5.5, './assets/vfx/common/spark.webp');
      this.vfx.spawnPopup(target.position, '引燃·重伤!', 'status');
      this.playSfx('summoner_ignite');
      hero.summonerCooldowns[slot] = SUMMONER_META.ignite.cooldown;
      this.pushHudSnapshot();
      return;
    }

    if (spellId === 'heal') {
      hero.cancelRecall();
      const beforeHp = hero.hp;
      const healAmount = 95 + hero.level * 22;
      hero.heal(healAmount);
      const actualHeal = Math.round(hero.hp - beforeHp);
      hero.addStatus({ id: 'summoner_heal_haste', type: 'haste', duration: 1.5, value: 0.3, sourceId: hero.uid });

      // Authentic LoL Heal: also heals the nearest wounded allied hero within 9 units!
      const ally = this.heroes
        .filter((h) => h.alive && h.team === hero.team && h.uid !== hero.uid && h.position.distanceTo(hero.position) <= 9.5)
        .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
      if (ally) {
        ally.heal(healAmount);
        ally.addStatus({ id: 'summoner_heal_haste', type: 'haste', duration: 1.5, value: 0.3, sourceId: hero.uid });
        this.vfx.spawnRing(ally.position, 0.4, 2.8, 0x4ade80, 0.45);
      }

      this.vfx.spawnRing(hero.position, 0.4, 3.3, 0x4ade80, 0.48, './assets/vfx/common/ring.webp');
      this.vfx.spawnBurst(hero.position, 0x86efac, 18, 4.8, './assets/vfx/common/glow.webp');
      this.vfx.spawnPopup(hero.position, actualHeal > 0 ? `+${actualHeal} 治疗` : '治疗 · 加速!', 'heal');
      this.playSfx('summoner_heal');
      hero.summonerCooldowns[slot] = SUMMONER_META.heal.cooldown;
      this.pushHudSnapshot();
      return;
    }

    if (spellId === 'smite') {
      const target = this.findBestSmiteTarget(hero);
      if (!target) {
        if (hero === this.playerHero) {
          this.vfx.spawnPopup(hero.position, '惩戒范围内无野怪或目标', 'status');
          this.playSfx('ui_cancel');
        }
        return;
      }

      hero.cancelRecall();
      const isHero = target.kind === 'hero';
      const smiteDmg = isHero ? getSmiteHeroDamage(hero.level) : getSmiteMonsterDamage(hero.level);

      // Dramatic golden thunderbolt from sky
      if (this.isNearCamera(target.position, 36)) {
        this.vfx.spawnRing(target.position, 0.4, 3.2, 0xfacc15, 0.42, './assets/vfx/common/shockwave.webp');
        this.vfx.spawnBurst(target.position.clone().add(new THREE.Vector3(0, 1.4, 0)), 0xfde047, 18, 6.5, './assets/vfx/common/spark.webp');
        this.playSfx('summoner_smite');
      }

      if (isHero) {
        target.addStatus({ id: 'chilling_smite_slow', type: 'slow', duration: 2.0, value: 0.25, sourceId: hero.uid });
        this.vfx.spawnPopup(target.position, '深寒惩戒·减速!', 'status');
      } else {
        const healAmt = Math.round(hero.maxHp * 0.12);
        hero.heal(healAmt);
        if (hero === this.playerHero) {
          this.vfx.spawnPopup(hero.position, `+${healAmt} 惩戒回血`, 'heal');
        }
      }

      this.dealDamage(hero, target, smiteDmg, 'true', { skillTag: 'summoner_smite' });
      hero.summonerCooldowns[slot] = SUMMONER_META.smite.cooldown;
      this.pushHudSnapshot();
    }
  }

  private findBestSmiteTarget(hero: HeroEntity): CombatUnit | null {
    // Priority 1: Epic Dragon/Baron or Jungle Monster within Smite range
    let bestMonster: JungleMonsterEntity | null = null;
    let bestMonsterScore = Infinity;
    for (const m of this.jungle.getAliveMonsters()) {
      const d = m.position.distanceTo(hero.position);
      if (d > SUMMONER_SMITE_RANGE + m.radius) continue;
      const bossBonus = m.campKind === 'baron' || m.campKind === 'dragon' ? -20 : 0;
      const score = d + (m.hp / Math.max(1, m.maxHp)) * 5 + bossBonus;
      if (score < bestMonsterScore) {
        bestMonsterScore = score;
        bestMonster = m;
      }
    }
    if (bestMonster) return bestMonster;

    // Priority 2: Nearby enemy Hero (Wild Rift Chilling Smite!)
    const enemyHero = this.getEnemyHero(hero.team, hero.position) as HeroEntity | null;
    if (
      enemyHero &&
      enemyHero.alive &&
      !enemyHero.isStealthed() &&
      !(hero.team === this.localTeam && enemyHero.fogHidden) &&
      enemyHero.position.distanceTo(hero.position) <= SUMMONER_SMITE_RANGE + enemyHero.radius
    ) {
      return enemyHero;
    }

    // Priority 3: Nearby enemy lane Siege/Super/Melee minion
    if (this.battlefield) {
      let bestMinion: MinionEntity | null = null;
      let bestDist = Infinity;
      for (const m of this.battlefield.minions) {
        if (!m.alive || m.team === hero.team || (hero.team === this.localTeam && m.fogHidden)) continue;
        const d = m.position.distanceTo(hero.position);
        if (d <= SUMMONER_SMITE_RANGE + m.radius && d < bestDist) {
          bestDist = d;
          bestMinion = m;
        }
      }
      if (bestMinion) return bestMinion;
    }
    return null;
  }

  /** Places an official Riot 3D Stealth Ward (sightward.glb) to clear Fog of War & Stealth Brushes for 90s */
  public placePlayerWard(): void {
    const p = this.playerHero;
    if (!p || !p.alive) return;
    if (this.forwardGuestCmd({ kind: 'ward' })) {
      this.playSfx('ward_place');
      return;
    }
    this.placeHeroWard(p);
  }

  private placeHeroWard(p: HeroEntity): void {
    if (!p.alive) return;
    if (this.currentTheme !== 'mid') {
      if (p === this.playerHero) {
        this.vfx.spawnPopup(p.position, '大乱斗模式无需插眼', 'status');
        this.playSfx('ui_cancel');
      }
      return;
    }
    if (p.wardCharges <= 0) {
      if (p === this.playerHero) {
        this.vfx.spawnPopup(p.position, `饰品眼充能中 (${Math.ceil(p.wardCooldown)}s)`, 'status');
        this.playSfx('ui_cancel');
      }
      return;
    }

    // Smart ward placement: if a stealth brush is within WARD_PLACE_RANGE, snap cleanly into that brush!
    let targetPos = new THREE.Vector3(
      p.position.x + Math.sin(p.facingYaw) * (WARD_PLACE_RANGE * 0.62),
      0,
      p.position.z + Math.cos(p.facingYaw) * (WARD_PLACE_RANGE * 0.62),
    );
    let bestBrushDist = WARD_PLACE_RANGE + 1.4;
    for (const b of RIFT_BRUSH_SPOTS) {
      const d = b.pos.distanceTo(p.position);
      if (d < bestBrushDist) {
        bestBrushDist = d;
        targetPos = b.pos.clone();
      }
    }
    this.clampToArena(targetPos, 0.5);

    p.wardCharges -= 1;
    if (p.wardCharges === 0 && p.wardCooldown <= 0.1) {
      p.wardCooldown = WARD_COOLDOWN_SEC;
    }
    this.jungle.placeWard(p.uid, p.team, targetPos);
    this.visionDirty = true;
    const wardColor = p.team === 'blue' ? 0x38bdf8 : 0xf43f5e;
    this.vfx.spawnRing(targetPos, 0.3, 4.2, wardColor, 0.45, './assets/vfx/common/ring.webp');
    if (this.netRole === 'host') {
      this.pendingNetEvents.push({ kind: 'ring', x: targetPos.x, z: targetPos.z, r0: 0.3, r1: 4.2, color: wardColor, dur: 0.45 });
    }
    if (p === this.playerHero) {
      this.vfx.spawnPopup(targetPos, '放置侦查守卫 (90s)', 'status');
      this.playSfx('ward_place');
      this.pushHudSnapshot();
    }
  }

  /** Broadcasts a Wild Rift tactical ping (minimap ripple + 3D beacon + AI teammate rally response!) */
  public triggerPlayerPing(kind: PingKind, worldX?: number, worldZ?: number): void {
    const p = this.playerHero;
    if (!p) return;
    if (this.forwardGuestCmd({ kind: 'ping', pingKind: kind, x: worldX, z: worldZ })) {
      this.playSfx(this.pingKindToSfx(kind));
      return;
    }
    this.triggerHeroPing(p, kind, worldX, worldZ);
  }

  private triggerHeroPing(p: HeroEntity, kind: PingKind, worldX?: number, worldZ?: number): void {
    let tx = worldX ?? p.position.x;
    let tz = worldZ ?? p.position.z;

    if (kind === 'assist' && this.currentTheme === 'mid') {
      const liveBoss =
        this.jungle.getAliveMonsters().find((m) => m.campKind === 'dragon') ??
        this.jungle.getAliveMonsters().find((m) => m.campKind === 'baron');
      if (liveBoss) {
        tx = liveBoss.position.x;
        tz = liveBoss.position.z;
      } else {
        const dragonSpec = RIFT_JUNGLE_CAMPS.find((c) => c.id === 'dragon');
        if (dragonSpec) {
          tx = dragonSpec.pos.x;
          tz = dragonSpec.pos.z;
        }
      }
    } else if (worldX === undefined && worldZ === undefined && p === this.playerHero) {
      const focus = this.renderEngine.getCameraFocus();
      tx = focus.x;
      tz = focus.z;
    }

    const colorByKind: Record<PingKind, number> = {
      attack: 0xef4444,
      retreat: 0xfacc15,
      omw: 0x38bdf8,
      assist: 0x22c55e,
    };
    const labelByKind: Record<PingKind, string> = {
      attack: '【进攻】信号 · 附近队友集火',
      retreat: '【撤退】信号 · 附近队友回撤',
      omw: '【正在路上】信号 · 前往支援',
      assist: '【集合打龙】信号 · 队友靠拢',
    };

    const pingPos = new THREE.Vector3(tx, 0, tz);
    this.activeTeamPing[p.team] = {
      kind,
      x: tx,
      z: tz,
      remaining: kind === 'retreat' ? 6.5 : 15.0,
    };

    if (this.netRole === 'host') {
      this.pendingNetEvents.push({ kind: 'ping', pingKind: kind, team: p.team, x: tx, z: tz });
    }

    if (p.team === this.localTeam) {
      this.vfx.spawnRing(pingPos, 0.5, 4.8, colorByKind[kind], 0.85, './assets/vfx/common/ring.webp');
      this.pingRipples.push({ id: this.pingSeq++, kind, x: tx, z: tz, age: 0, duration: 3.2 });
      if (this.pingRipples.length > 8) this.pingRipples.shift();
      this.playSfx(this.pingKindToSfx(kind), undefined, pingPos);
      this.callbacks.onAnnounce(`${p.displayName} ${labelByKind[kind]}`, kind === 'attack' ? 'red' : kind === 'retreat' ? 'gold' : 'blue');
      this.pushHudSnapshot();
    }
  }

  public setMinimapPeek(worldX: number, worldZ: number): void {
    this.renderEngine.setCameraPeekTarget(worldX, worldZ);
  }

  public clearMinimapPeek(): void {
    // v2.8.0 D5: While dead, releasing finger from minimap keeps camera spectating that lane/ally until respawn!
    if (this.playerHero && !this.playerHero.alive) return;
    this.renderEngine.clearCameraPeek();
  }

  public findSmartTarget(
    hero: HeroEntity,
    maxRange: number,
    mode: AttackTargetMode = 'hero',
  ): CombatUnit | null {
    const enemies = this.getEnemyUnits(hero.team);

    // 1. Honor explicit Wild Rift Portrait Lock on 'hero' mode when a human player locked an enemy!
    const lockUid = hero === this.playerHero ? this.lockedTargetUid : this.remoteLockTargets.get(hero.uid) ?? null;
    if (mode === 'hero' && lockUid) {
      const locked = enemies.find(
        (u) =>
          u.uid === lockUid &&
          u.alive &&
          !u.isStealthed() &&
          !u.isUntargetable() &&
          this.isUnitVisibleToTeam(u, hero.team) &&
          u.position.distanceTo(hero.position) <= maxRange + u.radius,
      );
      if (locked) return locked;
    }

    let best: CombatUnit | null = null;
    let bestScore = Infinity;
    const hpWeight = hero === this.playerHero && this.targetPriority === 'nearest' ? 0 : 3.5;

    for (let i = 0; i < enemies.length; i++) {
      const u = enemies[i];
      if (!u.alive || u.isStealthed() || u.isUntargetable()) continue;
      if (!this.isUnitVisibleToTeam(u, hero.team)) {
        continue;
      }
      if (isStructureKind(u.kind) && this.isStructureInvulnerable(u)) continue;
      const d = u.position.distanceTo(hero.position);
      if (d > maxRange + u.radius) continue;

      const hpRatio = u.hp / Math.max(1, u.maxHp);
      let score: number;

      if (mode === 'minion') {
        if (u.kind === 'minion') score = d - 16 + hpRatio * 4.5 - (u.hp <= hero.getAttackDamage() * 1.15 ? 8 : 0);
        else if (u.kind === 'monster') score = d - 15 + hpRatio * 4.0;
        else if (u.kind === 'summon') score = d - 10 + hpRatio * 3;
        else if (u.kind === 'hero') score = d + 12;
        else score = d + 16;
      } else if (mode === 'turret') {
        if (isStructureKind(u.kind)) score = d - 24;
        else if (u.kind === 'minion') score = d + 6;
        else score = d + 14;
      } else {
        if (u.kind === 'hero') score = d - 10 + hpRatio * hpWeight;
        else if (u.kind === 'monster') score = d - 2 + hpRatio * 2.5;
        else if (u.kind === 'minion') score = d + hpRatio * 3;
        else if (u.kind === 'summon') score = d + 1;
        else score = d + 4.5;
      }

      if (score < bestScore) {
        bestScore = score;
        best = u;
      }
    }
    return best;
  }

  /** Authentic Wild Rift Fountain Lethal Laser: zaps any diving enemy inside Fountain for 1000 true DPS! */
  private updateFountainLasers(dt: number): void {
    this.fountainLaserTick += dt;
    if (this.fountainLaserTick < 0.25) return;
    const step = this.fountainLaserTick;
    this.fountainLaserTick = 0;

    for (const team of ['blue', 'red'] as Team[]) {
      const fountain = this.getFountainPosition(team);
      const enemies = this.getEnemyUnits(team);
      for (let i = 0; i < enemies.length; i++) {
        const u = enemies[i];
        if (!u.alive || isStructureKind(u.kind) || u.kind === 'monster' || u.isUntargetable()) continue;
        if (u.position.distanceTo(fountain) <= FOUNTAIN_LASER_RADIUS) {
          const dmg = Math.round(FOUNTAIN_LASER_DPS * step);
          const dx = u.position.x - fountain.x;
          const dz = u.position.z - fountain.z;
          const dist = Math.max(0.5, Math.hypot(dx, dz));
          if (this.isNearCamera(u.position, 35)) {
            this.vfx.spawnBeam(
              fountain,
              dx / dist,
              dz / dist,
              dist,
              0.75,
              team === 'blue' ? 0x38bdf8 : 0xf43f5e,
              0.24,
            );
            this.playSfx('turret_shot');
          }
          u.hp = Math.max(0, u.hp - dmg);
          if (this.isNearCamera(u.position, 35)) {
            this.vfx.spawnPopup(u.position, `${dmg}`, 'true');
          }
          if (u.hp <= 0) {
            this.handleUnitDeath(u, u);
          }
          break;
        }
      }
    }
  }

  /** Computes symmetric Blue & Red Fog of War, Brush Stealth concealment (Rift 37 patches + ARAM 4), & Baron empower */
  private updateFogAndVision(): void {
    const blueVc = this.teamVisionCircles.blue;
    const redVc = this.teamVisionCircles.red;
    blueVc.length = 0;
    redVc.length = 0;
    const blueBrushes = this.teamVisionBrushes.blue;
    const redBrushes = this.teamVisionBrushes.red;
    blueBrushes.clear();
    redBrushes.clear();

    const isRift = this.currentTheme === 'mid';
    const baronHeroesBlue: HeroEntity[] = [];
    const baronHeroesRed: HeroEntity[] = [];

    for (let i = 0; i < this.heroes.length; i++) {
      const h = this.heroes[i];
      if (!h.alive) continue;
      if (isRift && h.baronBuffTimer > 0) {
        if (h.team === 'blue') baronHeroesBlue.push(h);
        else baronHeroesRed.push(h);
      }
      if (isRift && this.jungle.isPointInAlliedShrine(h.team, h.position)) {
        h.shrineSpeedTimer = Math.max(h.shrineSpeedTimer, 1.5);
      }
      const vc = h.team === 'blue' ? blueVc : redVc;
      const bSet = h.team === 'blue' ? blueBrushes : redBrushes;
      vc.push({ x: h.position.x, z: h.position.z, radius: HERO_VISION_RADIUS });
      const bIdx = isRift ? getRiftBrushIndex(h.position) : getAramBrushIndex(h.position);
      h.inBrushIndex = bIdx;
      h.inBrush = bIdx >= 0;
      if (bIdx >= 0) bSet.add(bIdx);
    }

    if (this.battlefield) {
      for (const s of this.battlefield.getAllStructures()) {
        if (!s.alive) continue;
        const vc = s.team === 'blue' ? blueVc : redVc;
        vc.push({ x: s.position.x, z: s.position.z, radius: STRUCTURE_VISION_RADIUS });
      }
      for (const m of this.battlefield.minions) {
        if (!m.alive) continue;
        const vc = m.team === 'blue' ? blueVc : redVc;
        const bSet = m.team === 'blue' ? blueBrushes : redBrushes;
        vc.push({ x: m.position.x, z: m.position.z, radius: MINION_VISION_RADIUS });
        const bIdx = isRift ? getRiftBrushIndex(m.position) : getAramBrushIndex(m.position);
        if (bIdx >= 0) bSet.add(bIdx);

        if (isRift) {
          const baronList = m.team === 'blue' ? baronHeroesBlue : baronHeroesRed;
          let emp = false;
          for (let k = 0; k < baronList.length; k++) {
            if (baronList[k].position.distanceTo(m.position) <= 13.5) {
              emp = true;
              break;
            }
          }
          m.baronEmpowered = emp;
        } else {
          m.baronEmpowered = false;
        }
      }
      for (const sm of this.battlefield.summons) {
        if (!sm.alive) continue;
        const vc = sm.team === 'blue' ? blueVc : redVc;
        const bSet = sm.team === 'blue' ? blueBrushes : redBrushes;
        vc.push({ x: sm.position.x, z: sm.position.z, radius: MINION_VISION_RADIUS });
        const bIdx = isRift ? getRiftBrushIndex(sm.position) : getAramBrushIndex(sm.position);
        if (bIdx >= 0) bSet.add(bIdx);
      }
    }

    if (isRift) {
      this.jungle.collectTeamVisionCircles('blue', blueVc);
      this.jungle.collectTeamVisionCircles('red', redVc);
      for (const w of this.jungle.wards) {
        const bIdx = getRiftBrushIndex(w.position);
        if (bIdx >= 0) {
          (w.team === 'blue' ? blueBrushes : redBrushes).add(bIdx);
        }
      }
    }

    for (let i = 0; i < this.tempVisionReveals.length; i++) {
      const vr = this.tempVisionReveals[i];
      const vc = vr.team === 'blue' ? blueVc : redVc;
      const bSet = vr.team === 'blue' ? blueBrushes : redBrushes;
      vc.push({ x: vr.x, z: vr.z, radius: vr.radius });
      this.tmpVisionPosVec.set(vr.x, 0, vr.z);
      const bIdx = isRift ? getRiftBrushIndex(this.tmpVisionPosVec) : getAramBrushIndex(this.tmpVisionPosVec);
      if (bIdx >= 0) bSet.add(bIdx);
    }

    // Mirror localTeam vision circles into cachedVisionCircles for minimap Fog of War rendering
    const viewerTeam = this.localTeam;
    const localSrc = this.teamVisionCircles[viewerTeam];
    this.cachedVisionCircles.length = 0;
    if (isRift) {
      for (let i = 0; i < localSrc.length; i++) {
        this.cachedVisionCircles.push(localSrc[i]);
      }
    }

    // Update symmetric brush concealment flags & local viewer Fog-of-War hiding
    for (let i = 0; i < this.heroes.length; i++) {
      const h = this.heroes[i];
      const enemyTeam: Team = h.team === 'blue' ? 'red' : 'blue';
      h.brushConcealedFromEnemy = h.alive && h.inBrushIndex >= 0 && !this.isUnitVisibleToTeam(h, enemyTeam);

      if (h.team === viewerTeam) {
        h.fogHidden = false;
      } else if (!h.alive) {
        h.fogHidden = !(h.isShowingDeathCorpse() && h.deathVisibleToViewer);
      } else {
        h.fogHidden = !this.isUnitVisibleToTeam(h, viewerTeam);
      }
    }

    if (this.battlefield) {
      for (const m of this.battlefield.minions) {
        if (m.team === viewerTeam || !isRift) {
          m.fogHidden = false;
        } else {
          m.fogHidden = !this.isUnitVisibleToTeam(m, viewerTeam);
        }
      }
    }
  }

  /** Symmetric Blue/Red visibility query (Vision Circles + Brush Stealth + Turret True Sight + 1.5s Attack Reveal) */
  public isUnitVisibleToTeam(unit: CombatUnit, observerTeam: Team): boolean {
    if (!unit.alive) return false;
    if (unit.team === observerTeam || unit.isNeutral) return true;

    const inTurretTrueSight = (): boolean => {
      if (!this.battlefield) return false;
      for (let i = 0; i < this.battlefield.turrets.length; i++) {
        const t = this.battlefield.turrets[i];
        if (!t.alive || t.team !== observerTeam) continue;
        if (unit.position.distanceTo(t.position) <= TURRET_STATS.attackRange + unit.radius) {
          return true;
        }
      }
      return false;
    };

    const inVisionCircle = (): boolean => {
      const vc = this.teamVisionCircles[observerTeam];
      for (let i = 0; i < vc.length; i++) {
        const c = vc[i];
        const dx = unit.position.x - c.x;
        const dz = unit.position.z - c.z;
        if (dx * dx + dz * dz <= c.radius * c.radius) return true;
      }
      return false;
    };

    if (unit instanceof HeroEntity) {
      if (unit.isStealthed()) {
        return inTurretTrueSight();
      }
      if (unit.brushRevealTimer > 0) return true;
      if (inTurretTrueSight()) return true;
      if (this.currentTheme === 'mid' && !inVisionCircle()) return false;
      if (unit.inBrushIndex >= 0 && !this.teamVisionBrushes[observerTeam].has(unit.inBrushIndex)) {
        return false;
      }
      return true;
    }

    if (this.currentTheme !== 'mid') return true;
    return inVisionCircle();
  }

  public update(rawDt: number, skipRender = false): void {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.fpsSmoothed += (1 / Math.max(rawDt, 0.001) - this.fpsSmoothed) * 0.08;

    if (!this.running || !this.playerHero || !this.battlefield) {
      if (!skipRender) this.renderEngine.render();
      return;
    }

    const camFocus = this.renderEngine.getCameraFocus();
    this.tmpCamFocusVec.set(camFocus.x, 0, camFocus.z);
    this.vfx.setCullCenter(this.tmpCamFocusVec, 34);
    this.vfx.setParticleBudget(this.renderEngine.getParticleBudget());

    // Guest multiplayer client: smoothly interpolate authoritative Host snapshots at 60fps
    if (this.netRole === 'guest') {
      for (let i = this.pingRipples.length - 1; i >= 0; i--) {
        this.pingRipples[i].age += dt;
        if (this.pingRipples[i].age >= this.pingRipples[i].duration) this.pingRipples.splice(i, 1);
      }
      const alpha = 1 - Math.exp(-15 * dt);
      const heroPosList: THREE.Vector3[] = [];
      for (let i = 0; i < this.heroes.length; i++) {
        const h = this.heroes[i];
        const tgt = this.guestHeroTargets.get(h.uid);
        if (tgt && h.alive) {
          h.position.x += (tgt.x - h.position.x) * alpha;
          h.position.z += (tgt.z - h.position.z) * alpha;
          const dyaw = Math.atan2(Math.sin(tgt.yaw - h.facingYaw), Math.cos(tgt.yaw - h.facingYaw));
          h.facingYaw += dyaw * alpha;
          h.root.rotation.y = h.facingYaw;
          h.animator?.playLoop(tgt.moving ? 'run' : 'idle');
        }
        if (!h.alive) {
          h.tickDeathVisual(dt);
        }
        const sinkY = h.alive ? 0 : h.getDeathSinkY();
        h.root.position.set(h.position.x, sinkY, h.position.z);
        h.root.visible = (h.alive || h.isShowingDeathCorpse()) && !h.fogHidden;
        if (h.root.visible && this.isNearCamera(h.position, 32)) h.animator?.update(dt);
        if (h.alive) heroPosList.push(h.position);
      }
      for (const mp of this.guestMinionPool.values()) {
        const dx = mp.tx - mp.group.position.x;
        const dz = mp.tz - mp.group.position.z;
        if (dx * dx + dz * dz > 0.0004) {
          mp.group.rotation.y = Math.atan2(dx, dz);
        }
        mp.group.position.x += dx * alpha;
        mp.group.position.z += dz * alpha;
      }
      this.visionSyncAccum += dt;
      if (this.visionDirty || this.visionSyncAccum >= 0.066) {
        this.visionSyncAccum = 0;
        this.visionDirty = false;
        this.updateFogAndVision();
      }
      this.updateLaneGuidance(dt);
      if (this.activeAimSlot || this.activeSummonerSlot) {
        this.updateCastIndicatorVisual();
      }
      this.mapHandle?.update?.(dt, heroPosList);
      const cinDt = Math.min(0.22, Math.max(0.001, rawDt));
      if (this.battlefield && this.nexusCinematic.isActive()) {
        for (const c of this.battlefield.coreStructures) c.update(cinDt, this);
      }
      this.nexusCinematic.update(cinDt, this.renderEngine.camera);
      this.vfx.update(dt);
      this.renderEngine.followTarget(this.playerHero.position, this.nexusCinematic.isActive() ? cinDt : dt);
      this.renderEngine.tickDynamicGovernor(rawDt);
      this.renderEngine.render();

      this.hudSyncTimer += dt;
      if (this.hudSyncTimer >= 0.08) {
        this.hudSyncTimer = 0;
        this.pushHudSnapshot();
      }
      return;
    }

    if (!this.winner) {
      this.elapsedSec += dt;
      this.rebuildUnitCache();

      // Tick Ping ripples & active Blue/Red AI Ping rally orders
      for (let i = this.pingRipples.length - 1; i >= 0; i--) {
        this.pingRipples[i].age += dt;
        if (this.pingRipples[i].age >= this.pingRipples[i].duration) {
          this.pingRipples.splice(i, 1);
        }
      }
      for (const team of ['blue', 'red'] as Team[]) {
        const ord = this.activeTeamPing[team];
        if (ord) {
          ord.remaining -= dt;
          if (ord.remaining <= 0) this.activeTeamPing[team] = null;
        }
      }

      // Tick Surrender vote countdown
      if (this.surrenderVote && this.surrenderVote.active) {
        this.surrenderVote.remainingSec -= dt;
        if (this.surrenderVote.remainingSec <= 0) {
          this.surrenderVote = null;
          this.surrenderVoters.clear();
          this.announce('投降投票超时未通过，继续战斗！', 'gold');
        }
      }

      // Auto-clear Portrait Lock if target died, stealthed, entered Fog/Brush, or left 16.5-unit lock range
      if (this.lockedTargetUid) {
        const lt = this.heroes.find((h) => h.uid === this.lockedTargetUid);
        if (
          !lt ||
          !lt.alive ||
          lt.isStealthed() ||
          lt.fogHidden ||
          lt.position.distanceTo(this.playerHero.position) > 16.5
        ) {
          this.lockedTargetUid = null;
        }
      }

      // Passive gold drip to all 10 heroes
      this.passiveGoldCarry += PASSIVE_GOLD_PER_SEC * dt;
      if (this.passiveGoldCarry >= 1) {
        const whole = Math.floor(this.passiveGoldCarry);
        this.passiveGoldCarry -= whole;
        for (let i = 0; i < this.heroes.length; i++) {
          this.heroes[i].gold += whole;
        }
      }

      if (this.holdingAutoAttack && this.playerHero.alive && this.playerHero.attackCooldown <= 0) {
        this.executeHeroAutoAttack(this.playerHero, this.holdingAttackMode);
      }

      // Execute held auto-attacks & click-move steering for remote human friends (Host mode)
      for (const [uid, mode] of this.remoteHoldAttack.entries()) {
        const h = this.heroes.find((x) => x.uid === uid);
        if (h && h.alive && h.attackCooldown <= 0) {
          this.executeHeroAutoAttack(h, mode);
        }
      }
      for (const [uid, tgt] of this.remoteMoveTargets.entries()) {
        const h = this.heroes.find((x) => x.uid === uid);
        if (!h || !h.alive || h.recalling) {
          this.remoteMoveTargets.delete(uid);
          if (h) {
            h.moveInputX = 0;
            h.moveInputZ = 0;
          }
          continue;
        }
        const mdx = tgt.x - h.position.x;
        const mdz = tgt.z - h.position.z;
        const mDist = Math.hypot(mdx, mdz);
        if (mDist <= 0.45) {
          this.remoteMoveTargets.delete(uid);
          h.moveInputX = 0;
          h.moveInputZ = 0;
        } else {
          h.moveInputX = mdx / mDist;
          h.moveInputZ = mdz / mDist;
        }
      }

      // Update Fog of War & Vision at 15Hz (66ms) or immediately when marked dirty (ward placed/unit death)!
      this.visionSyncAccum += dt;
      if (this.visionDirty || this.visionSyncAccum >= 0.066) {
        this.visionSyncAccum = 0;
        this.visionDirty = false;
        this.updateFogAndVision();
      }

      // Desktop MOBA Right-Click-to-Move steering (auto-stops on arrival, death, or manual directional override)
      if (this.playerMoveTarget) {
        if (!this.playerHero.alive || this.playerHero.recalling) {
          this.playerMoveTarget = null;
          this.playerHero.moveInputX = 0;
          this.playerHero.moveInputZ = 0;
        } else {
          const mdx = this.playerMoveTarget.x - this.playerHero.position.x;
          const mdz = this.playerMoveTarget.z - this.playerHero.position.z;
          const mDist = Math.hypot(mdx, mdz);
          if (mDist <= 0.45) {
            this.playerMoveTarget = null;
            this.playerHero.moveInputX = 0;
            this.playerHero.moveInputZ = 0;
          } else {
            this.playerHero.moveInputX = mdx / mDist;
            this.playerHero.moveInputZ = mdz / mDist;
          }
        }
      }

      // Update all 10 heroes + AI controllers
      const heroPosList: THREE.Vector3[] = [];
      for (let i = 0; i < this.heroes.length; i++) {
        const h = this.heroes[i];
        const wasAlive = h.alive;
        const ai = this.aiControllers.get(h.uid);
        if (ai) ai.update(dt, h, this);
        h.update(dt, this);
        if (h === this.playerHero && !wasAlive && h.alive) {
          this.renderEngine.clearCameraPeek();
          this.visionDirty = true;
          this.pushHudSnapshot();
        }
        // Mountain Dragon Soul: out-of-combat regenerating stone shield (180 + 12% maxHp)
        const teamSoul = h.team === 'blue' ? this.blueSoul : this.redSoul;
        if (h.alive && teamSoul === 'mountain' && h.timeSinceHeroDamage >= 4.0 && h.getBuff('mountain_soul_cd') <= 0) {
          h.setBuff('mountain_soul_cd', 8.0);
          h.addShield(Math.round(180 + h.maxHp * 0.12), 8.0, 'mountain_soul_shield');
        }
        if (h.alive) heroPosList.push(h.position);
      }

      this.jungle.update(dt, this.elapsedSec, this);
      this.battlefield.update(dt, this, this.elapsedSec);
      this.updateFountainLasers(dt);
      if (this.currentTheme === 'aram') {
        this.updateAramHealthRelics(dt);
      }

      // Broadcast any respawned lane Inhibitors (180s respawn!)
      const respawnedInhibs = this.battlefield.consumeRespawnedInhibitors();
      if (respawnedInhibs.length > 0) {
        this.playAnnouncer('inhibitor_respawning');
      }
      for (const inh of respawnedInhibs) {
        this.announce(`${inh.name} 已重生！敌方该路超级兵已停止刷新`, inh.team);
      }

      this.projectiles.update(dt, this);
      this.updatePersistentZonesAndChannels(dt);
      this.updateLaneGuidance(dt);

      const explicitHeroLock = this.lockedTargetUid
        ? this.heroes.find((h) => h.uid === this.lockedTargetUid && h.alive && !h.fogHidden && !h.isStealthed()) ?? null
        : null;
      const locked =
        explicitHeroLock ??
        this.findSmartTarget(
          this.playerHero,
          Math.max(this.playerHero.getEffectiveAttackRange() + 3.5, 9),
          this.holdingAutoAttack ? this.holdingAttackMode : 'hero',
        );
      // v2.5.0 Item #8: NEVER draw an unsolicited tether line when passing neutral jungle monsters or lane minions!
      // Only show the orange aim tether line when the player has explicitly portrait-locked an enemy champion.
      const showTetherLine = Boolean(explicitHeroLock && locked === explicitHeroLock && this.playerHero.alive);
      this.vfx.setTargetLockRing(
        locked ? locked.position : null,
        locked?.radius ?? 0.8,
        showTetherLine ? this.playerHero.position : null,
      );

      if (this.activeAimSlot || this.activeSummonerSlot) {
        this.updateCastIndicatorVisual();
      }

      // Check Victory / Defeat (Enemy Nexus destroyed in 3-lane Rift, or Enemy Turret in ARAM)
      if (this.battlefield.isEnemyNexusDestroyed('red')) {
        this.finishMatch('blue');
      } else if (this.battlefield.isEnemyNexusDestroyed('blue')) {
        this.finishMatch('red');
      }

      this.mapHandle?.update?.(dt, heroPosList);
    } else if (this.battlefield) {
      for (const c of this.battlefield.coreStructures) {
        c.update(dt, this);
      }
    }

    // Host broadcasts compressed authoritative state snapshot at 20Hz
    if (this.netRole === 'host' && this.onHostBroadcastState) {
      this.hostSyncTimer += dt;
      if (this.hostSyncTimer >= 0.05) {
        this.hostSyncTimer = 0;
        this.onHostBroadcastState(this.packWorldStatePacket());
      }
    }

    const cinDt = Math.min(0.22, Math.max(0.001, rawDt));
    if (this.battlefield && this.nexusCinematic.isActive()) {
      for (const c of this.battlefield.coreStructures) c.update(cinDt, this);
    }
    this.nexusCinematic.update(cinDt, this.renderEngine.camera);
    this.vfx.update(dt);
    this.renderEngine.followTarget(this.playerHero.position, this.nexusCinematic.isActive() ? cinDt : dt);
    this.renderEngine.tickDynamicGovernor(rawDt);
    if (!skipRender) this.renderEngine.render();

    this.hudSyncTimer += dt;
    if (this.hudSyncTimer >= 0.08) {
      this.hudSyncTimer = 0;
      this.pushHudSnapshot();
    }
  }

  private cachedAllUnits: CombatUnit[] = [];
  private cachedBlueEnemies: CombatUnit[] = [];
  private cachedRedEnemies: CombatUnit[] = [];

  private rebuildUnitCache(): void {
    const all = this.cachedAllUnits;
    const blueE = this.cachedBlueEnemies;
    const redE = this.cachedRedEnemies;
    all.length = 0;
    blueE.length = 0;
    redE.length = 0;

    for (let i = 0; i < this.heroes.length; i++) {
      const h = this.heroes[i];
      all.push(h);
      if (!h.alive) continue;
      if (h.team === 'blue') redE.push(h);
      else blueE.push(h);
    }

    // Neutral Jungle Monsters are attackable by BOTH Blue and Red heroes/skills/projectiles!
    for (let i = 0; i < this.jungle.monsters.length; i++) {
      const m = this.jungle.monsters[i];
      if (!m.alive) continue;
      all.push(m);
      blueE.push(m);
      redE.push(m);
    }

    // Summoned Allied Rift Heralds march down lane and are targetable by enemy team units & turrets!
    for (let i = 0; i < this.jungle.alliedHeralds.length; i++) {
      const ah = this.jungle.alliedHeralds[i];
      if (!ah.alive) continue;
      all.push(ah);
      if (ah.team === 'blue') redE.push(ah);
      else blueE.push(ah);
    }

    if (this.battlefield) {
      const bf = this.battlefield;
      for (let i = 0; i < bf.turrets.length; i++) {
        const t = bf.turrets[i];
        if (!t.alive) continue;
        all.push(t);
        if (t.team === 'blue') redE.push(t);
        else blueE.push(t);
      }
      for (let i = 0; i < bf.coreStructures.length; i++) {
        const c = bf.coreStructures[i];
        if (!c.alive) continue;
        all.push(c);
        if (c.team === 'blue') redE.push(c);
        else blueE.push(c);
      }
      for (let i = 0; i < bf.minions.length; i++) {
        const m = bf.minions[i];
        if (!m.alive) continue;
        all.push(m);
        if (m.team === 'blue') redE.push(m);
        else blueE.push(m);
      }
      for (let i = 0; i < bf.summons.length; i++) {
        const s = bf.summons[i];
        if (!s.alive) continue;
        all.push(s);
        if (s.team === 'blue') redE.push(s);
        else blueE.push(s);
      }
    }
  }

  private pendingWinnerSnap: { winner: Team; snap: HudSnapshot } | null = null;

  private startNexusExplosionSequence(winner: Team, overridePos?: THREE.Vector3): void {
    const loserTeam: Team = winner === 'blue' ? 'red' : 'blue';
    const loserNexus =
      this.battlefield?.coreStructures.find((c) => c.team === loserTeam && c.kind === 'nexus') ?? null;
    const fallbackTarget =
      loserNexus?.position ??
      this.battlefield?.turrets.find((t) => t.team === loserTeam)?.position ??
      this.playerHero?.position ??
      new THREE.Vector3();
    const targetPos = overridePos ? overridePos.clone() : fallbackTarget.clone();

    if (loserNexus) {
      loserNexus.alive = false;
      loserNexus.hp = 0;
      loserNexus.beginNexusPreDetonate();
    }

    this.activeAimSlot = null;
    this.castIndicator.hide();
    this.holdingAutoAttack = false;
    this.vfx.setTargetLockRing(null, 0.8);
    audioManager.stopBgm();

    const finalSnap = this.buildHudSnapshot();
    this.pendingWinnerSnap = { winner, snap: finalSnap };

    // Pan & zoom cinematic camera onto the dying Nexus + hide gameplay HUD
    this.renderEngine.startCinematicFocus({ x: targetPos.x, y: 2.2, z: targetPos.z }, 0.72);
    this.callbacks.onNexusCinematicStart?.(winner, loserTeam);

    this.nexusCinematic.start(targetPos, loserTeam, {
      onDetonate: () => {
        if (loserNexus) {
          loserNexus.shatterIntoRuins();
        }
      },
      onRevealCrest: () => {
        audioManager.playAnnouncer(winner === this.localTeam ? 'victory' : 'defeat');
        this.callbacks.onNexusRevealCrest?.(winner, this.currentTheme, this.localTeam);
      },
      onShowDashboard: () => {
        this.nexusCinematic.dispose();
        this.renderEngine.disposeNexusPostFX();
        if (this.pendingWinnerSnap) {
          const { winner: w, snap } = this.pendingWinnerSnap;
          this.pendingWinnerSnap = null;
          this.callbacks.onMatchEnd(w, snap);
        }
      },
      onCameraShake: (intensity, durationSec) => {
        this.renderEngine.triggerCameraShake(intensity, durationSec);
      },
      onScreenFlash: (color) => {
        this.callbacks.onNexusScreenFlash?.(color);
      },
      onPlaySfx: (sfx) => {
        this.playSfx(sfx);
      },
      onTapSkipReady: () => {
        this.callbacks.onNexusTapSkipReady?.();
      },
    });
  }

  /** Prevents the 4.50s cinematic auto-advance from clobbering LevelUp celebration after user taps Crest */
  public notifyCrestUserInteracted(): void {
    this.nexusCinematic.cancelAutoDashboard();
    this.renderEngine.disposeNexusPostFX();
  }

  public canTapSkipNexusCinematic(): boolean {
    return this.nexusCinematic.canTapSkip();
  }

  public tryTapSkipNexusCinematic(): boolean {
    if (!this.nexusCinematic.canTapSkip()) return false;
    this.skipCinematicToDashboard();
    return true;
  }

  public skipCinematicToDashboard(): void {
    this.nexusCinematic.dispose();
    this.renderEngine.disposeNexusPostFX();
    if (this.pendingWinnerSnap) {
      const { winner, snap } = this.pendingWinnerSnap;
      this.pendingWinnerSnap = null;
      this.callbacks.onMatchEnd(winner, snap);
    }
  }

  public seekNexusCinematic(targetSec: number): {
    active: boolean;
    elapsed: number;
    phase: NexusCinematicPhase;
    detonated: boolean;
    crestShown: boolean;
    dashboardShown: boolean;
    canTapSkip: boolean;
    airflowRibbonCount: number;
    vortexDustCount: number;
    shardCount: number;
    cameraFov: number;
    postFx: NexusPostFXDiagnostics;
  } {
    const focusPos = this.playerHero?.position ?? new THREE.Vector3();
    this.nexusCinematic.seekTo(targetSec, this.renderEngine.camera, (dt) => {
      if (this.battlefield) {
        for (const c of this.battlefield.coreStructures) c.update(dt, this);
      }
      this.renderEngine.followTarget(focusPos, dt);
    });
    this.renderEngine.followTarget(focusPos, 0.016, false);
    this.renderEngine.render();
    return this.getNexusCinematicState();
  }

  public getNexusCinematicState(): {
    active: boolean;
    elapsed: number;
    phase: NexusCinematicPhase;
    detonated: boolean;
    crestShown: boolean;
    dashboardShown: boolean;
    canTapSkip: boolean;
    airflowRibbonCount: number;
    vortexDustCount: number;
    shardCount: number;
    cameraFov: number;
    postFx: NexusPostFXDiagnostics;
  } {
    return {
      ...this.nexusCinematic.getDiagnostics(),
      cameraFov: Number(this.renderEngine.getCameraFov().toFixed(2)),
      postFx: this.renderEngine.getNexusPostFXDiagnostics(),
    };
  }

  /** Used strictly by automated visual verification (?verify=1) to inspect official destroyed Inhibitor & Nexus explosion */
  public verifyDestroyInhibitorAndFocus(team: Team = 'red'): void {
    const inh = this.battlefield?.coreStructures.find((c) => c.team === team && c.kind === 'inhibitor');
    if (!inh) return;
    inh.markDestroyed();
    this.renderEngine.setCameraPeekTarget(inh.position.x, inh.position.z);
    this.renderEngine.followTarget(inh.position, 0.016, true);
    this.vfx.spawnRing(inh.position, 0.8, 5.5, team === 'blue' ? 0x38bdf8 : 0xf43f5e, 0.75);
  }

  public verifyTriggerNexusExplosion(winner: Team = 'blue'): void {
    this.winner = null;
    this.nexusCinematic.dispose();
    this.renderEngine.disposeNexusPostFX();
    const loserTeam: Team = winner === 'blue' ? 'red' : 'blue';
    const loserNexus =
      this.battlefield?.coreStructures.find((c) => c.team === loserTeam && c.kind === 'nexus') ?? null;
    if (loserNexus) {
      loserNexus.alive = true;
      loserNexus.hp = loserNexus.maxHp;
      loserNexus.syncVisualStateFromAlive();
    }
    this.renderEngine.clearCameraPeek();
    this.finishMatch(winner);
  }

  /** Used strictly by automated E2E verification (?verify=1) to test new champion skills in mid lane */
  public async verifySetupSkillDemo(opts?: {
    heroId?: HeroId;
    injureAllies?: boolean;
    enemyDist?: number;
  }): Promise<void> {
    if (!this.playerHero) return;
    if (opts?.heroId && this.playerHero.config.id !== opts.heroId) {
      await this.debugSwitchPlayerHero(opts.heroId);
    }
    const player = this.playerHero;
    if (!player) return;

    this.disposeLaneGuidanceVisual();
    this.renderEngine.clearCameraPeek();
    while (player.level < 6) {
      player.gainXp(600);
    }
    player.skillRanks = { Q: 2, W: 1, E: 1, R: 1 };
    player.cooldowns = { Q: 0, W: 0, E: 0, R: 0 };
    player.hp = player.maxHp;
    player.resource = player.maxResource;
    player.alive = true;
    player.statuses.length = 0;
    player.position.set(15.5, 0, 14.5);
    player.root.position.set(15.5, 0, 14.5);
    player.facingYaw = Math.atan2(1, -1);

    const enemyDist = opts?.enemyDist ?? 7.4;
    const dirX = Math.SQRT1_2;
    const dirZ = -Math.SQRT1_2;
    const enemies = this.heroes.filter((h) => h.team !== player.team);
    const primaryEnemy =
      enemies.find((h) => h.config.id !== 'yasuo' && h.config.id !== 'fiora' && h.assignedLane === 'mid') ??
      enemies.find((h) => h.config.id !== 'yasuo' && h.config.id !== 'fiora') ??
      enemies[0];
    const secondaryEnemy = enemies.find((h) => h !== primaryEnemy);
    if (primaryEnemy) {
      primaryEnemy.alive = true;
      primaryEnemy.hp = primaryEnemy.maxHp;
      primaryEnemy.statuses.length = 0;
      primaryEnemy.position.set(player.position.x + dirX * enemyDist, 0, player.position.z + dirZ * enemyDist);
      primaryEnemy.root.position.copy(primaryEnemy.position);
      primaryEnemy.facingYaw = Math.atan2(-dirX, -dirZ);
      this.enemyHero = primaryEnemy;
    }
    if (secondaryEnemy) {
      secondaryEnemy.alive = true;
      secondaryEnemy.hp = secondaryEnemy.maxHp;
      secondaryEnemy.position.set(
        player.position.x + dirX * (enemyDist + 2.4) - 2.2,
        0,
        player.position.z + dirZ * (enemyDist + 2.4) - 2.0,
      );
      secondaryEnemy.root.position.copy(secondaryEnemy.position);
    }

    const allies = this.heroes.filter((h) => h.team === player.team && h.uid !== player.uid);
    allies.forEach((a, idx) => {
      a.alive = true;
      a.hp = opts?.injureAllies ? Math.round(a.maxHp * 0.35) : a.maxHp;
      if (idx === 0) {
        a.position.set(player.position.x - 3.6, 0, player.position.z - 1.4);
        a.root.position.copy(a.position);
      } else if (idx === 1) {
        a.position.set(player.position.x + 1.8, 0, player.position.z + 4.2);
        a.root.position.copy(a.position);
      }
    });

    this.renderEngine.followTarget(player.position, 0.016, true);
    this.pushHudSnapshot();
  }

  public verifyCastSkill(slot: SkillSlot, targetKind: 'enemy' | 'ally' | 'self' = 'enemy'): boolean {
    if (!this.playerHero) return false;
    let pt: THREE.Vector3 | null = null;
    if (targetKind === 'self') {
      pt = this.playerHero.position.clone();
    } else if (targetKind === 'ally') {
      const ally = this.heroes.find((h) => h.team === this.playerHero!.team && h.uid !== this.playerHero!.uid && h.alive);
      pt = ally ? ally.position.clone() : this.playerHero.position.clone();
    } else {
      const enemy = this.enemyHero ?? this.heroes.find((h) => h.team !== this.playerHero!.team && h.alive) ?? null;
      pt = enemy ? enemy.position.clone() : new THREE.Vector3(4, 0, -4);
    }
    this.handleDesktopSkillCast(slot, pt);
    this.pushHudSnapshot();
    return true;
  }

  public verifyGetCombatState(): {
    heroId: HeroId | null;
    playerPos: { x: number; z: number } | null;
    enemyPos: { x: number; z: number } | null;
    enemyHp: number;
    enemyDist: number;
    enemyStatuses: string[];
    allyHps: number[];
    playerBuffs: Record<string, number>;
    cooldowns: Record<SkillSlot, number> | null;
  } {
    const p = this.playerHero;
    const e = this.enemyHero;
    const allies = p ? this.heroes.filter((h) => h.team === p.team && h.uid !== p.uid) : [];
    return {
      heroId: p?.config.id ?? null,
      playerPos: p ? { x: Number(p.position.x.toFixed(2)), z: Number(p.position.z.toFixed(2)) } : null,
      enemyPos: e ? { x: Number(e.position.x.toFixed(2)), z: Number(e.position.z.toFixed(2)) } : null,
      enemyHp: e ? Math.round(e.hp) : 0,
      enemyDist: p && e ? Number(p.position.distanceTo(e.position).toFixed(2)) : -1,
      enemyStatuses: e ? e.statuses.map((s) => s.type) : [],
      allyHps: allies.map((a) => Math.round(a.hp)),
      playerBuffs: p ? { ...p.heroBuffs } : {},
      cooldowns: p ? { ...p.cooldowns } : null,
    };
  }

  private finishMatch(winner: Team): void {
    if (this.winner) return;
    this.winner = winner;
    const loserTeam: Team = winner === 'blue' ? 'red' : 'blue';
    const loserNexus =
      this.battlefield?.coreStructures.find((c) => c.team === loserTeam && c.kind === 'nexus') ?? null;
    const pos =
      loserNexus?.position ??
      this.battlefield?.turrets.find((t) => t.team === loserTeam)?.position ??
      this.playerHero?.position ??
      new THREE.Vector3();

    if (this.netRole === 'host') {
      this.pendingNetEvents.push({ kind: 'nexus_explode', winner, loserTeam, x: pos.x, z: pos.z });
      if (this.onHostBroadcastState) {
        this.onHostBroadcastState(this.packWorldStatePacket());
      }
    }
    this.startNexusExplosionSequence(winner, pos);
  }

  // ===== CombatContext implementation =====

  public getTheme(): MapTheme {
    return this.currentTheme;
  }

  public getFountainPosition(team: Team): THREE.Vector3 {
    if (this.currentTheme === 'aram') {
      return team === 'blue' ? BLUE_FOUNTAIN_POS : RED_FOUNTAIN_POS;
    }
    return RIFT_FOUNTAINS[team];
  }

  public isNearCamera(pos: THREE.Vector3, radius = 30): boolean {
    const focus = this.renderEngine.getCameraFocus();
    const dx = pos.x - focus.x;
    const dz = pos.z - focus.z;
    return dx * dx + dz * dz <= radius * radius;
  }

  public getJungleMonsters(): CombatUnit[] {
    return this.jungle.getAliveMonsters();
  }

  public getActivePingOrder(team: Team): ActivePingOrder | null {
    return this.activeTeamPing[team];
  }

  public isStructureInvulnerable(unit: CombatUnit): boolean {
    if (!this.battlefield || !isStructureKind(unit.kind)) return false;
    return this.battlefield.isStructureInvulnerable(unit);
  }

  public getTurretCurrentTarget(turretUid: string): CombatUnit | null {
    if (!this.battlefield) return null;
    for (let i = 0; i < this.battlefield.turrets.length; i++) {
      const t = this.battlefield.turrets[i];
      if (t.uid === turretUid) {
        return t.alive ? t.currentTarget : null;
      }
    }
    return null;
  }

  private updateAramHealthRelics(dt: number): void {
    const relicSpots: [number, THREE.Vector3][] = [
      [0, laneToWorld(-10.5, 0)],
      [1, laneToWorld(10.5, 0)],
    ];
    for (const [idx, pos] of relicSpots) {
      if (this.aramRelicCooldowns[idx] > 0) {
        this.aramRelicCooldowns[idx] = Math.max(0, this.aramRelicCooldowns[idx] - dt);
        if (this.aramRelicCooldowns[idx] <= 0) {
          this.mapHandle?.setAramRelicActive?.(idx, true);
          if (this.isNearCamera(pos, 32)) {
            this.vfx.spawnRing(pos, 0.4, 3.2, 0x34d399, 0.55, './assets/vfx/indicators/scuttle_shrine_sigil.webp');
          }
        }
        continue;
      }

      // Check if any alive wounded hero steps onto the bridge Health Relic altar!
      let triggerHero: HeroEntity | null = null;
      for (let i = 0; i < this.heroes.length; i++) {
        const h = this.heroes[i];
        if (!h.alive || h.hp >= h.maxHp * 0.96) continue;
        if (h.position.distanceTo(pos) <= 2.35) {
          triggerHero = h;
          break;
        }
      }
      if (!triggerHero) continue;

      this.aramRelicCooldowns[idx] = 40;
      this.mapHandle?.setAramRelicActive?.(idx, false);

      // Authentic Howling Abyss AoE restoration pulse healing all champions within 5.5u!
      for (let i = 0; i < this.heroes.length; i++) {
        const h = this.heroes[i];
        if (!h.alive || h.position.distanceTo(pos) > 5.5) continue;
        const healAmt = Math.round(h.maxHp * 0.18 + 65);
        h.heal(healAmt);
        if (h.config.stats.resourceType === 'mana') {
          h.resource = Math.min(h.maxResource, h.resource + h.maxResource * 0.22);
        }
        if (this.isNearCamera(h.position, 32)) {
          this.vfx.spawnPopup(h.position, `+${healAmt} 治疗遗物`, 'heal');
        }
      }
      if (this.isNearCamera(pos, 32)) {
        this.vfx.spawnRing(pos, 0.6, 5.5, 0x4ade80, 0.6, './assets/vfx/indicators/scuttle_shrine_sigil.webp');
        this.vfx.spawnBurst(pos, 0x34d399, 18, 6.2, './assets/vfx/common/glow.webp');
        this.playSfx('summoner_heal', undefined, pos);
      }
    }
  }

  public clampToArena(pos: THREE.Vector3, radius = 0.6, team?: Team): { hitWall: boolean } {
    if (this.currentTheme === 'mid') {
      return clampToRiftArena(pos, radius, team);
    }

    const lane = worldToLane(pos.x, pos.z);
    let hitWall = false;
    const maxS = LANE_HALF_LENGTH - radius;
    const maxT = LANE_HALF_WIDTH - radius;
    let s = lane.s;
    let t = lane.t;

    if (s < -maxS) { s = -maxS; hitWall = true; }
    else if (s > maxS) { s = maxS; hitWall = true; }
    if (t < -maxT) { t = -maxT; hitWall = true; }
    else if (t > maxT) { t = maxT; hitWall = true; }

    if (hitWall) {
      const clamped = laneToWorld(s, t);
      pos.x = clamped.x;
      pos.z = clamped.z;
    }
    return { hitWall };
  }

  public resolveBlinkDestination(
    start: THREE.Vector3,
    desiredEnd: THREE.Vector3,
    radius = 0.6,
    team?: Team,
  ): THREE.Vector3 {
    if (this.currentTheme === 'mid') {
      return resolveRiftBlink(start, desiredEnd, radius, team);
    }
    const out = desiredEnd.clone();
    this.clampToArena(out, radius, team);
    return out;
  }

  /**
   * Solid hero-vs-structure & 1:1 Summoner's Rift SDF wall collision with silky-smooth tangent gliding!
   * Prevents heroes from clipping inside structures, jungle walls, pit cliffs, or enemy Base Energy Gates,
   * while gliding smoothly along curved canyon corridors and around Blue/Red Nexus crystals.
   */
  public resolveHeroObstacles(
    pos: THREE.Vector3,
    radius: number,
    moveX: number,
    moveZ: number,
    stepDist: number,
    team?: Team,
  ): void {
    const pushCircle = (cx: number, cz: number, minDist: number): void => {
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const distSq = dx * dx + dz * dz;
      if (distSq >= minDist * minDist) return;
      const dist = Math.sqrt(distSq);
      const nx = dist > 0.001 ? dx / dist : 1;
      const nz = dist > 0.001 ? dz / dist : 0;
      pos.x = cx + nx * minDist;
      pos.z = cz + nz * minDist;

      // Smooth tangential slip when pushing nearly dead-center against a circular structure
      const moveLen = Math.hypot(moveX, moveZ);
      if (moveLen > 0.1 && stepDist > 0) {
        const mx = moveX / moveLen;
        const mz = moveZ / moveLen;
        const dot = mx * nx + mz * nz;
        if (dot < -0.78) {
          const tDot = mx * nz - mz * nx;
          const sign = tDot >= 0 ? 1 : -1;
          const tx = nz * sign;
          const tz = -nx * sign;
          const glide = stepDist * 0.82;
          pos.x += tx * glide;
          pos.z += tz * glide;
          const rdx = pos.x - cx;
          const rdz = pos.z - cz;
          const rDist = Math.hypot(rdx, rdz);
          if (rDist > 0.001 && rDist < minDist) {
            pos.x = cx + (rdx / rDist) * minDist;
            pos.z = cz + (rdz / rDist) * minDist;
          }
        }
      }
    };

    if (this.battlefield) {
      const structs = this.battlefield.getAllStructures();
      for (let i = 0; i < structs.length; i++) {
        const s = structs[i];
        if (!s.alive) continue;
        pushCircle(s.position.x, s.position.z, s.radius + radius + 0.12);
      }
    }

    if (this.currentTheme === 'mid') {
      const res = clampToRiftArena(pos, radius, team);
      const moveLen = Math.hypot(moveX, moveZ);
      if (res.hitWall && !res.blockedByGate && moveLen > 0.1 && stepDist > 0) {
        const grad = { x: 0, z: 0 };
        sampleRiftSdfGradient(pos.x, pos.z, grad);
        const mx = moveX / moveLen;
        const mz = moveZ / moveLen;
        const dot = mx * grad.x + mz * grad.z;
        if (dot < -0.15) {
          // Project residual movement onto the SDF wall contour tangent for butter-smooth corridor sliding
          const tx = mx - grad.x * dot;
          const tz = mz - grad.z * dot;
          const tLen = Math.hypot(tx, tz);
          if (tLen > 0.08) {
            pos.x += (tx / tLen) * stepDist * 0.45;
            pos.z += (tz / tLen) * stepDist * 0.45;
            clampToRiftArena(pos, radius, team);
          }
        }
      }
    }
  }

  public hitsSolidObstacle(pos: THREE.Vector3, radius = 0.6): boolean {
    if (this.currentTheme === 'mid' && hitsRiftCliff(pos, radius)) {
      return true;
    }
    if (!this.battlefield) return false;
    for (const struct of this.battlefield.getAllStructures()) {
      if (struct.alive && pos.distanceTo(struct.position) <= struct.radius + radius + 0.3) {
        return true;
      }
    }
    return false;
  }

  public getAllUnits(): CombatUnit[] {
    if (this.cachedAllUnits.length === 0 && this.heroes.length > 0) {
      this.rebuildUnitCache();
    }
    return this.cachedAllUnits;
  }

  public getEnemyUnits(team: Team): CombatUnit[] {
    if (this.cachedAllUnits.length === 0 && this.heroes.length > 0) {
      this.rebuildUnitCache();
    }
    return team === 'blue' ? this.cachedBlueEnemies : this.cachedRedEnemies;
  }

  public getTeamHeroes(team: Team): CombatUnit[] {
    return this.heroes.filter((h) => h.team === team);
  }

  public getAlliedHeroes(team: Team): HeroEntity[] {
    return this.heroes.filter((h) => h.team === team && h.alive);
  }

  public getEnemyHero(team: Team, near?: THREE.Vector3): CombatUnit | null {
    const enemyTeam: Team = team === 'blue' ? 'red' : 'blue';
    let best: HeroEntity | null = null;
    let bestDist = Infinity;
    for (let i = 0; i < this.heroes.length; i++) {
      const h = this.heroes[i];
      if (h.team !== enemyTeam) continue;
      if (!near) {
        if (h.alive) return h;
        best = best ?? h;
        continue;
      }
      if (!h.alive) continue;
      const d = h.position.distanceTo(near);
      if (d < bestDist) {
        bestDist = d;
        best = h;
      }
    }
    return best;
  }

  public getAlliedHero(team: Team): CombatUnit | null {
    if (team === this.localTeam && this.playerHero) return this.playerHero;
    return this.heroes.find((h) => h.team === team) ?? null;
  }

  public getLocalPlayerHero(): CombatUnit | null {
    return this.playerHero;
  }

  public getAliveTurrets(team: Team): CombatUnit[] {
    if (!this.battlefield) return [];
    return this.battlefield.turrets.filter((t) => t.alive && t.team === team);
  }

  public getAliveStructures(team: Team): CombatUnit[] {
    if (!this.battlefield) return [];
    return this.battlefield.getAllStructures().filter((s) => s.alive && s.team === team);
  }

  public dealDamage(
    attacker: CombatUnit,
    target: CombatUnit,
    rawAmount: number,
    type: DamageType,
    opts?: {
      isAutoAttack?: boolean;
      isCrit?: boolean;
      isTurretShot?: boolean;
      hasCustomImpactVfx?: boolean;
      skillTag?: string;
      suppressPopup?: boolean;
    },
  ): { dealt: number; killed: boolean } {
    if (!target.alive || target.isUntargetable() || !Number.isFinite(rawAmount) || rawAmount <= 0) {
      return { dealt: 0, killed: false };
    }

    // Fiora W Riposte: completely blocks incoming damage & primes counter-stun!
    if (target instanceof HeroEntity && target.isParrying()) {
      target.setBuff('fiora_parried', 2.0);
      if (!opts?.suppressPopup) this.vfx.spawnPopup(target.position, '无敌格挡!', 'status');
      return { dealt: 0, killed: false };
    }

    // Jax E Counter Strike: completely dodges incoming auto-attacks!
    if (opts?.isAutoAttack && target instanceof HeroEntity && target.isDodging()) {
      if (!opts?.suppressPopup) this.vfx.spawnPopup(target.position, '闪避!', 'status');
      return { dealt: 0, killed: false };
    }

    if (isStructureKind(target.kind) && this.isStructureInvulnerable(target)) {
      if (attacker === this.playerHero && !opts?.suppressPopup) {
        this.vfx.spawnPopup(target.position, '受外塔保护', 'status');
      }
      return { dealt: 0, killed: false };
    }

    const isTurretDmg = Boolean(opts?.isTurretShot || attacker.kind === 'turret');
    let mult = 1;
    const armorPen = attacker instanceof HeroEntity ? attacker.getArmorPen() : 0;
    const magicPen = attacker instanceof HeroEntity ? attacker.getMagicPen() : 0;
    if (type === 'physical') {
      const shredRatio = target.marks.garen_e_shred
        ? Math.min(0.6, Math.max(0, target.marks.garen_e_shred.data?.ratio ?? 0.25))
        : 0;
      const shreddedArmor = target.armor * (1 - shredRatio);
      const effArmor = isTurretDmg
        ? Math.max(0, shreddedArmor * (1 - TURRET_STATS.armorPenRatio))
        : Math.max(0, shreddedArmor - armorPen);
      mult = 100 / (100 + effArmor);
    } else if (type === 'magic') {
      mult = 100 / (100 + Math.max(0, target.magicResist - magicPen));
    }

    // Wild Rift Critical Strike roll on hero auto-attacks against non-structures!
    let isAutoCrit = Boolean(opts?.isCrit);
    if (opts?.isAutoAttack && attacker instanceof HeroEntity && !isStructureKind(target.kind)) {
      const critChance = attacker.getCritChance();
      if (!isAutoCrit && critChance > 0 && Math.random() < critChance) {
        isAutoCrit = true;
        rawAmount *= attacker.getCritDamageMultiplier();
        if (attacker === this.playerHero || this.isNearCamera(target.position, 32)) {
          this.playSfx('attack_crit', undefined, target.position);
        }
      }
    }

    if (type !== 'true') {
      mult *= 1 - target.getDamageReduction();
    }

    // Wild Rift Backdoor Protection: 66% damage reduction when attacking structure without nearby minions!
    const hasBackdoorDr = isStructureKind(target.kind) && Boolean(this.battlefield?.hasBackdoorProtection(target));
    if (hasBackdoorDr) {
      mult *= 1 - TURRET_BACKDOOR_DR;
      if (
        (target instanceof TurretEntity || target instanceof CoreStructureEntity) &&
        target.backdoorPopupCooldown <= 0 &&
        attacker === this.playerHero
      ) {
        target.backdoorPopupCooldown = 1.6;
        this.vfx.spawnPopup(target.position, '防偷塔护甲(-66%)', 'status');
      }
    }

    let finalDmg = Math.max(1, Math.round(rawAmount * mult));

    // Fizz Passive Nimble Fighter: flat mitigation vs auto-attacks
    if (opts?.isAutoAttack && target instanceof HeroEntity && target.config.id === 'fizz') {
      finalDmg = Math.max(1, finalDmg - (5 + target.level));
    }

    // Attacking from a stealth brush briefly reveals the attacker (1.5s Wild Rift rule!)
    if (attacker instanceof HeroEntity && attacker.inBrush) {
      attacker.brushRevealTimer = BRUSH_REVEAL_ON_ATTACK_SEC;
    }

    // Nasus Passive Soul Eater: 16% physical lifesteal
    if (attacker instanceof HeroEntity && attacker.config.id === 'nasus' && type === 'physical' && !isStructureKind(target.kind)) {
      attacker.heal(Math.max(2, Math.round(finalDmg * 0.16)));
    }

    // Wild Rift Item Lifesteal / Omnivamp (Bloodthirster / BotRK / Rabadon / etc.)
    if (attacker instanceof HeroEntity && !isStructureKind(target.kind) && finalDmg > 0) {
      const ls = attacker.getLifesteal();
      if (ls > 0) {
        attacker.heal(Math.max(1, Math.round(finalDmg * ls)));
      }
    }

    // Rift Herald Dorsal Eye Weakspot: hitting Herald from behind pops its Void Eye for 12% max HP True Damage (4s CD)!
    if (
      target instanceof JungleMonsterEntity &&
      target.campKind === 'herald' &&
      opts?.isAutoAttack &&
      attacker instanceof HeroEntity &&
      opts?.skillTag !== 'herald_eye_pop' &&
      !target.marks.herald_eye_cd
    ) {
      const toAttackerX = attacker.position.x - target.position.x;
      const toAttackerZ = attacker.position.z - target.position.z;
      const len = Math.hypot(toAttackerX, toAttackerZ);
      if (len > 0.1) {
        const fwdX = Math.sin(target.facingYaw);
        const fwdZ = Math.cos(target.facingYaw);
        const dot = (toAttackerX * fwdX + toAttackerZ * fwdZ) / len;
        if (dot < -0.15) {
          target.marks.herald_eye_cd = { remaining: 4.5, sourceId: attacker.uid };
          const eyeBonus = Math.round(target.maxHp * 0.12);
          finalDmg += eyeBonus;
          if (this.isNearCamera(target.position, 42)) {
            this.vfx.spawnRing(target.position, 0.4, 3.0, 0xc084fc, 0.45, './assets/vfx/common/ring.webp');
            this.vfx.spawnPopup(target.position, `弱点之眼 -${eyeBonus}!`, 'true', true);
          }
        }
      }
    }

    // Red Buff on-hit cinder burn + 20% slow!
    if (
      attacker instanceof HeroEntity &&
      attacker.redBuffTimer > 0 &&
      opts?.isAutoAttack &&
      !isStructureKind(target.kind)
    ) {
      target.addStatus({ id: 'red_buff_slow', type: 'slow', duration: 2.0, value: 0.2, sourceId: attacker.uid });
      if (target instanceof HeroEntity) {
        target.redBurnTimer = 2.0;
        target.redBurnTickAcc = 0;
        target.redBurnTickDamage = 9 + attacker.level;
        target.redBurnSourceId = attacker.uid;
      }
    }

    // Turret & Lane Minion hero-protection aggro when an enemy hero damages an allied hero!
    if (attacker.kind === 'hero' && target.kind === 'hero' && this.battlefield) {
      this.battlefield.forceTurretHeroAggro(attacker, target.team, this);
      if (opts?.isAutoAttack) {
        this.battlefield.forceMinionHeroAggro(attacker, target.position, target.team);
      }
    }

    if (
      target.marks.zed_r &&
      attacker.uid === target.marks.zed_r.sourceId &&
      opts?.skillTag !== 'zed_r_pop'
    ) {
      target.marks.zed_r.data = target.marks.zed_r.data ?? { accum: 0 };
      target.marks.zed_r.data.accum += finalDmg;
    }

    let absorbedByShield = 0;
    if (target instanceof HeroEntity) {
      target.cancelRecall();
      if (attacker instanceof HeroEntity && attacker.team !== target.team) {
        target.recordDamagedBy(attacker.uid, this.elapsedSec);
      }
      if (attacker.kind === 'hero' || attacker.kind === 'turret') {
        target.timeSinceHeroDamage = 0;
      }
      // Amumu E Tantrum: taking auto-attacks reduces E cooldown by 0.5s
      if (target.config.id === 'amumu' && opts?.isAutoAttack && target.cooldowns.E > 0) {
        target.cooldowns.E = Math.max(0, target.cooldowns.E - 0.5);
      }
      if (target.annieReflectTimer > 0 && attacker.alive && !isStructureKind(attacker.kind) && opts?.skillTag !== 'annie_reflect') {
        this.dealDamage(target, attacker, 28 + target.getAbilityPower() * 0.2, 'magic', {
          skillTag: 'annie_reflect',
        });
      }
      // Blitzcrank Passive Mana Barrier: auto shield when dropping below 35% HP (25s CD)
      if (
        target.config.id === 'blitzcrank' &&
        (target.hp - finalDmg) / Math.max(1, target.maxHp) < 0.35 &&
        target.getBuff('blitz_barrier_cd') <= 0
      ) {
        target.setBuff('blitz_barrier_cd', 25.0);
        const barrier = Math.round(210 + target.level * 26);
        target.addShield(barrier, 6.0, 'blitz_mana_barrier');
        if (this.isNearCamera(target.position, 40)) {
          this.vfx.spawnRing(target.position, 0.4, 2.5, 0x38bdf8, 0.42);
          this.vfx.spawnPopup(target.position, `法力屏障 +${barrier}`, 'status');
        }
      }
      const preShield = finalDmg;
      finalDmg = target.absorbShield(finalDmg);
      absorbedByShield = Math.max(0, preShield - finalDmg);
    } else if (target instanceof TurretEntity || target instanceof CoreStructureEntity) {
      target.triggerHitFlash();
    } else if (target instanceof MinionEntity) {
      target.triggerHitFlash();
    } else if (target instanceof JungleMonsterEntity) {
      target.notifyAttackedBy(attacker.uid);
    }

    // Amumu Passive Curse bonus true damage on magic hits
    if (
      type === 'magic' &&
      target.marks.amumu_curse &&
      opts?.skillTag !== 'amumu_curse_proc' &&
      finalDmg > 0
    ) {
      const bonusTrue = Math.max(4, Math.round(finalDmg * 0.12));
      this.dealDamage(attacker, target, bonusTrue, 'true', { skillTag: 'amumu_curse_proc', suppressPopup: true });
    }

    // Leona Passive Sunlight detonated by an allied champion!
    if (
      attacker instanceof HeroEntity &&
      target.marks.leona_sunlight &&
      target.marks.leona_sunlight.sourceId !== attacker.uid &&
      opts?.skillTag !== 'leona_sunlight'
    ) {
      delete target.marks.leona_sunlight;
      const sunDmg = 36 + attacker.level * 9;
      this.dealDamage(attacker, target, sunDmg, 'magic', { skillTag: 'leona_sunlight' });
      if (this.isNearCamera(target.position, 38)) {
        this.vfx.spawnRing(target.position, 0.3, 2.0, 0xfacc15, 0.3);
      }
    }

    // Record accurate post-match 10-player damage/tank/turret telemetry & Death Recap incoming log!
    if (finalDmg > 0) {
      if (target instanceof HeroEntity) {
        target.damageTaken += finalDmg;
        target.recordIncomingDamage(
          attacker.uid,
          attacker instanceof HeroEntity ? attacker.displayName : attacker.name,
          attacker instanceof HeroEntity ? attacker.config.id : undefined,
          type,
          finalDmg,
          this.elapsedSec,
        );
        if (attacker instanceof HeroEntity && attacker.team !== target.team) {
          attacker.damageDealtToHeroes += finalDmg;
        }
      } else if (isStructureKind(target.kind) && attacker instanceof HeroEntity) {
        attacker.turretDamage += finalDmg;
      }
    }

    // Execute 4 Wild Rift Keystones on Hero-vs-Hero combat (guarded against recursive procs!)
    if (
      finalDmg > 0 &&
      attacker instanceof HeroEntity &&
      target instanceof HeroEntity &&
      attacker.team !== target.team &&
      opts?.skillTag !== 'keystone_proc'
    ) {
      if (attacker.keystoneId === 'conqueror') {
        attacker.conquerorStacks = Math.min(5, attacker.conquerorStacks + 1);
        attacker.conquerorTimer = 6.0;
        if (attacker.conquerorStacks >= 5) {
          attacker.heal(Math.max(4, Math.round(finalDmg * 0.08)));
        }
      } else if (attacker.keystoneId === 'lethal_tempo' && opts?.isAutoAttack) {
        attacker.lethalStacks = Math.min(5, attacker.lethalStacks + 1);
        attacker.lethalTimer = 6.0;
      } else if (attacker.keystoneId === 'electrocute' && attacker.electrocuteCd <= 0) {
        if (attacker.electrocuteTargetUid !== target.uid) {
          attacker.electrocuteTargetUid = target.uid;
          attacker.electrocuteHits = 1;
          attacker.electrocuteWindow = 3.0;
        } else {
          attacker.electrocuteHits += 1;
          attacker.electrocuteWindow = 3.0;
        }
        if (attacker.electrocuteHits >= 3) {
          attacker.electrocuteCd = 16.0;
          attacker.electrocuteHits = 0;
          attacker.electrocuteTargetUid = '';
          const burst = Math.round(40 + attacker.level * 11 + attacker.getAttackDamage() * 0.35 + attacker.getAbilityPower() * 0.25);
          this.vfx.spawnRing(target.position, 0.3, 2.4, 0xef4444, 0.35, './assets/vfx/common/shockwave.webp');
          this.vfx.spawnPopup(target.position, `电刑 ${burst}!`, 'magic', true);
          if (this.netRole === 'host') {
            this.pendingNetEvents.push({ kind: 'ring', x: target.position.x, z: target.position.z, r0: 0.3, r1: 2.4, color: 0xef4444, dur: 0.35 });
            this.pendingNetEvents.push({ kind: 'popup', x: target.position.x, z: target.position.z, text: `电刑 ${burst}!`, style: 'magic' });
          }
          this.dealDamage(attacker, target, burst, attacker.bonusAp > attacker.bonusAd ? 'magic' : 'physical', {
            skillTag: 'keystone_proc',
            suppressPopup: true,
          });
        }
      } else if (attacker.keystoneId === 'grasp' && opts?.isAutoAttack && attacker.graspCd <= 0) {
        attacker.graspCd = 4.0;
        const graspDmg = Math.round(attacker.maxHp * 0.04);
        const graspHeal = Math.round(attacker.maxHp * 0.025);
        attacker.graspBonusHp += 8;
        attacker.recomputeStats(false);
        attacker.heal(graspHeal);
        this.vfx.spawnRing(attacker.position, 0.3, 1.9, 0x22c55e, 0.32);
        this.vfx.spawnPopup(attacker.position, `+${graspHeal} 不灭`, 'heal');
        this.dealDamage(attacker, target, graspDmg, 'magic', { skillTag: 'keystone_proc', suppressPopup: true });
      }
    }

    // Elemental Dragon Soul Combat Procs (Infernal AoE / Ocean Heal / Ice Shatter, 3s CD)
    if (
      finalDmg > 0 &&
      attacker instanceof HeroEntity &&
      target instanceof HeroEntity &&
      attacker.team !== target.team &&
      opts?.skillTag !== 'dragon_soul_proc' &&
      opts?.skillTag !== 'elder_execute'
    ) {
      const soul = attacker.team === 'blue' ? this.blueSoul : this.redSoul;
      if (soul && soul !== 'mountain' && attacker.getBuff('dragon_soul_cd') <= 0) {
        attacker.setBuff('dragon_soul_cd', 3.0);
        if (soul === 'infernal') {
          const blast = Math.round(75 + attacker.getAttackDamage() * 0.18 + attacker.getAbilityPower() * 0.15);
          if (this.isNearCamera(target.position, 42)) {
            this.vfx.spawnRing(target.position, 0.4, 3.1, 0xf97316, 0.36, './assets/vfx/annie/r_ring.webp');
            this.vfx.spawnPopup(target.position, `炼狱龙魂 ${blast}!`, 'magic');
          }
          this.dealDamage(attacker, target, blast, 'magic', { skillTag: 'dragon_soul_proc', suppressPopup: true });
        } else if (soul === 'ocean') {
          const healAmt = Math.round(75 + attacker.maxHp * 0.05);
          attacker.heal(healAmt);
          if (this.isNearCamera(attacker.position, 42)) {
            this.vfx.spawnRing(attacker.position, 0.3, 2.1, 0x10b981, 0.34, './assets/vfx/common/ring.webp');
            this.vfx.spawnPopup(attacker.position, `+${healAmt} 海洋龙魂`, 'heal');
          }
        } else if (soul === 'ice') {
          const frost = 55 + attacker.level * 5;
          target.addStatus({ id: 'ice_soul_slow', type: 'slow', duration: 1.5, value: 0.3, sourceId: attacker.uid });
          if (this.isNearCamera(target.position, 42)) {
            this.vfx.spawnRing(target.position, 0.3, 2.4, 0x38bdf8, 0.34, './assets/vfx/common/ring.webp');
            this.vfx.spawnPopup(target.position, `冰霜龙魂 ${frost}!`, 'magic');
          }
          this.dealDamage(attacker, target, frost, 'magic', { skillTag: 'dragon_soul_proc', suppressPopup: true });
        }
      }
    }

    // Guard against double-death if a recursive passive/keystone/soul proc already killed the target!
    if (!target.alive) {
      return { dealt: finalDmg, killed: true };
    }

    target.hp = Math.max(0, target.hp - finalDmg);
    if ((finalDmg > 0 || absorbedByShield > 0) && target instanceof HeroEntity && this.isNearCamera(target.position, 42)) {
      target.triggerHitFlash();
    }

    // v2.5.0 Item #10: Unified Combat Impact Feedback Bus (Heroes / Turrets / Structures / All 35 Hero Skills)
    if ((finalDmg > 0 || absorbedByShield > 0) && this.isNearCamera(target.position, 42)) {
      const nowMs = performance.now();
      const lastMs = this.lastImpactVfxAt.get(target.uid) ?? 0;
      if (isTurretDmg) {
        this.lastImpactVfxAt.set(target.uid, nowMs);
        this.vfx.spawnCombatImpact(target.position, 'turret_hit', {
          color: attacker.team === 'blue' ? 0x38bdf8 : 0xff453a,
          targetRadius: target.radius,
        });
        this.playSfx('skill_impact', undefined, target.position);
      } else if (isStructureKind(target.kind)) {
        if (nowMs - lastMs >= 75 || attacker.kind === 'hero') {
          this.lastImpactVfxAt.set(target.uid, nowMs);
          this.vfx.spawnCombatImpact(target.position, hasBackdoorDr ? 'structure_shielded' : 'structure_hit', {
            targetRadius: target.radius,
          });
          if (attacker.kind === 'hero') {
            this.playSfx('skill_impact', undefined, target.position);
          }
        }
      } else if (opts?.isAutoAttack) {
        if (isAutoCrit) {
          this.lastImpactVfxAt.set(target.uid, nowMs);
          this.vfx.spawnCombatImpact(target.position, 'crit', { targetRadius: target.radius });
          const sDx = target.position.x - attacker.position.x;
          const sDz = target.position.z - attacker.position.z;
          this.vfx.spawnDirectionalHitSparks(target.position, sDx, sDz, 0xfacc15, finalDmg >= 180);
          if ((attacker === this.playerHero || target === this.playerHero) && finalDmg >= 160) {
            this.triggerCameraShake(0.11, 0.09);
          }
        } else if (attacker instanceof HeroEntity && nowMs - lastMs >= 75) {
          this.lastImpactVfxAt.set(target.uid, nowMs);
          this.vfx.spawnCombatImpact(
            target.position,
            attacker.config.stats.isRanged ? 'aa_ranged' : 'aa_melee',
            {
              color: attacker.config.stats.projectileColor ?? (attacker.config.stats.isRanged ? 0xbae6fd : 0xfde68a),
              targetRadius: target.radius,
            },
          );
        }
      } else if (!opts?.hasCustomImpactVfx && attacker.kind === 'hero' && nowMs - lastMs >= 90) {
        this.lastImpactVfxAt.set(target.uid, nowMs);
        const impactKind = type === 'true' ? 'skill_true' : type === 'magic' ? 'skill_magic' : 'skill_phys';
        this.vfx.spawnCombatImpact(target.position, impactKind, { targetRadius: target.radius });
        const sDx = target.position.x - attacker.position.x;
        const sDz = target.position.z - attacker.position.z;
        const isUltHit = opts?.skillTag === 'R' || Boolean(opts?.skillTag?.endsWith('_r'));
        const isHeavyHit = isUltHit || finalDmg >= 180 || type === 'true';
        const sparkCol = type === 'true' ? 0xfef08a : type === 'magic' ? 0x38bdf8 : 0xfb923c;
        this.vfx.spawnDirectionalHitSparks(target.position, sDx, sDz, sparkCol, isHeavyHit);
        if ((attacker === this.playerHero || target === this.playerHero) && (isUltHit || finalDmg >= 220)) {
          this.triggerCameraShake(isUltHit ? 0.2 : 0.12, isUltHit ? 0.15 : 0.1);
        }
        if (!opts?.suppressPopup) {
          this.playSfx('skill_impact', undefined, target.position);
        }
      }
    }

    // Elder Dragon Aspect of the Dragon: Golden Burn + 15% HP Threshold Execute Beam!
    if (
      target.alive &&
      target.hp > 0 &&
      target instanceof HeroEntity &&
      attacker instanceof HeroEntity &&
      attacker.team !== target.team &&
      attacker.elderBuffTimer > 0 &&
      opts?.skillTag !== 'elder_execute'
    ) {
      if (target.hp / Math.max(1, target.maxHp) <= 0.15) {
        const execDmg = Math.ceil(target.hp + 999);
        target.hp = 0;
        if (this.isNearCamera(target.position, 46)) {
          this.vfx.spawnRing(target.position, 0.5, 4.2, 0xfacc15, 0.55, './assets/vfx/garen/r_decal.webp');
          this.vfx.spawnBurst(target.position, 0xfde047, 24, 9.0, './assets/vfx/common/spark.webp');
          this.vfx.spawnPopup(target.position, '远古巨龙 · 斩杀!!', 'gold', true);
          this.playSfx('dragon_roar', undefined, target.position);
        }
        target.recordIncomingDamage(attacker.uid, `${attacker.displayName} (远古龙斩杀)`, attacker.config.id, 'true', execDmg, this.elapsedSec);
        this.handleUnitDeath(attacker, target);
        return { dealt: finalDmg + execDmg, killed: true };
      }
    }

    // Wild Rift Tier-1 Outer Turret Plating Shatter Bounty (+125G split among nearby attacking heroes!)
    if (target instanceof TurretEntity && target.hp > 0 && this.battlefield) {
      const brokenPlates = this.battlefield.consumeTurretPlates(target, this.elapsedSec);
      if (brokenPlates > 0) {
        const oppTeam: Team = target.team === 'blue' ? 'red' : 'blue';
        const earners = this.heroes.filter(
          (h) => h.alive && h.team === oppTeam && h.position.distanceTo(target.position) <= 16.5,
        );
        const totalGold = brokenPlates * TURRET_PLATE_GOLD;
        const share = earners.length > 0 ? Math.round(totalGold / earners.length) : totalGold;
        this.playSfx('turret_plate_break', undefined, target.position);
        for (const h of earners) {
          h.gold += share;
          if (h === this.playerHero) {
            this.playSfx('gold');
            this.vfx.spawnPopup(target.position, `+${share}G 镀层`, 'gold');
          }
        }
        if (this.isNearCamera(target.position, 36)) {
          this.vfx.spawnBurst(target.position.clone().add(new THREE.Vector3(0, 2.5, 0)), 0xfacc15, 14, 6);
        }
      }
    }

    if (!opts?.suppressPopup) {
      if (finalDmg > 0) {
        const isHeavyCrit =
          isAutoCrit || finalDmg >= 150 || (type === 'true' && finalDmg >= 85) || opts?.skillTag === 'R' || opts?.skillTag === 'Q';
        const label = isAutoCrit ? `暴击 ${finalDmg}!` : `${finalDmg}`;
        this.vfx.spawnPopup(target.position, label, isAutoCrit ? 'gold' : type, isAutoCrit || (isHeavyCrit && finalDmg >= 90));
      } else if (absorbedByShield > 0 && this.isNearCamera(target.position, 40)) {
        this.vfx.spawnPopup(target.position, `护盾 -${absorbedByShield}`, 'status');
      }
    }

    let killed = false;
    if (target.hp <= 0 && target.alive) {
      killed = true;
      this.handleUnitDeath(attacker, target);
    }

    return { dealt: finalDmg, killed };
  }

  private handleUnitDeath(killer: CombatUnit, victim: CombatUnit): void {
    if (!victim.alive) return;
    const killerHero = killer instanceof HeroEntity && killer !== victim ? killer : null;

    if (victim instanceof HeroEntity) {
      // Cancel any pending windup cast owned by the dying champion before resetting state
      this.clearPendingSkillCasts(victim.uid);

      // Snapshot assist contributors & shutdown streak BEFORE triggerDeath clears them
      const prevStreak = victim.killStreak;
      const assistHeroes: HeroEntity[] = [];
      for (const [uid, hitSec] of victim.damageContributors.entries()) {
        if (this.elapsedSec - hitSec > ASSIST_WINDOW_SEC) continue;
        if (killerHero && uid === killerHero.uid) continue;
        const helper = this.heroes.find((h) => h.uid === uid && h.team !== victim.team);
        if (helper) assistHeroes.push(helper);
      }

      // If executed by turret/minion/fountain, credit the most recent enemy hero attacker within 10s!
      let creditedKiller = killerHero;
      if (!creditedKiller && assistHeroes.length > 0) {
        creditedKiller = assistHeroes.shift()!;
      }

      victim.lastKillerName = creditedKiller?.displayName ?? (killer !== victim ? killer.name : '泉水激光');
      const viewerTeam = this.localTeam;
      const wasVisible = victim.team === viewerTeam || this.isUnitVisibleToTeam(victim, viewerTeam);
      const respawnSec = getRespawnDuration(victim.level, this.elapsedSec);
      victim.triggerDeath(respawnSec, wasVisible);
      this.visionDirty = true;
      this.vfx.spawnBurst(victim.position, 0xef4444, 22, 8);
      this.playSfx('kill', undefined, victim.position);
      if (
        victim === this.playerHero ||
        creditedKiller === this.playerHero ||
        this.isNearCamera(victim.position, 28)
      ) {
        audioManager.playHeroCombatVo(victim.config.id, 'death');
      }
      if (this.netRole === 'host') {
        this.pendingNetEvents.push({ kind: 'sfx', sfx: 'kill', x: victim.position.x, z: victim.position.z });
        this.pendingNetEvents.push({ kind: 'vo_ban', heroId: victim.config.id });
      }

      if (creditedKiller) {
        creditedKiller.kills += 1;
        creditedKiller.killStreak += 1;
        creditedKiller.multiKillCount = creditedKiller.multiKillTimer > 0 ? creditedKiller.multiKillCount + 1 : 1;
        creditedKiller.multiKillTimer = MULTIKILL_WINDOW_SEC;

        let bounty = HERO_KILL_GOLD;
        const tags: string[] = [];
        let isFirstBlood = false;

        if (!this.firstBloodClaimed) {
          this.firstBloodClaimed = true;
          isFirstBlood = true;
          bounty += FIRST_BLOOD_BONUS;
          tags.push('第一滴血!');
        }
        if (prevStreak >= 3) {
          const shutdown = Math.min(600, (prevStreak - 2) * 150);
          bounty += shutdown;
          tags.push(`终结(+${shutdown}G)`);
        }

        const multiLabels: Record<number, string> = {
          2: '双杀!',
          3: '三杀!',
          4: '四杀!',
          5: '五杀!!',
        };
        if (multiLabels[creditedKiller.multiKillCount]) {
          tags.push(multiLabels[creditedKiller.multiKillCount]);
        } else if (creditedKiller.killStreak >= 3) {
          const streakLabels = ['', '', '', '大杀特杀', '暴走', '无人能挡', '主宰比赛', '接近神了', '超神!'];
          tags.push(streakLabels[Math.min(8, creditedKiller.killStreak)]);
        }

        // Queue official Mandarin zh_CN Announcer VO in Riot broadcast priority order
        if (isFirstBlood) {
          this.playAnnouncer('first_blood');
        } else if (creditedKiller.multiKillCount >= 5) {
          this.playAnnouncer('penta_kill');
        } else if (creditedKiller.multiKillCount === 4) {
          this.playAnnouncer('quadra_kill');
        } else if (creditedKiller.multiKillCount === 3) {
          this.playAnnouncer('triple_kill');
        } else if (creditedKiller.multiKillCount === 2) {
          this.playAnnouncer('double_kill');
        } else if (prevStreak >= 3) {
          this.playAnnouncer('shutdown');
        } else if (creditedKiller.killStreak >= 7) {
          this.playAnnouncer('legendary');
        } else if (creditedKiller.killStreak === 6) {
          this.playAnnouncer('godlike');
        } else if (creditedKiller.killStreak === 5) {
          this.playAnnouncer('unstoppable');
        } else if (creditedKiller.killStreak === 4) {
          this.playAnnouncer('rampage');
        } else if (creditedKiller.killStreak === 3) {
          this.playAnnouncer('killing_spree');
        } else {
          this.playAnnouncer(creditedKiller.team === this.localTeam ? 'enemy_slain' : 'ally_slain');
        }

        // Check Team Ace (all heroes on victim's team are simultaneously dead, team size >= 2)
        const victimTeamHeroes = this.heroes.filter((h) => h.team === victim.team);
        if (victimTeamHeroes.length >= 2 && victimTeamHeroes.every((h) => !h.alive)) {
          this.playAnnouncer('ace');
          this.announce(
            `【团灭 ACE】${creditedKiller.team === this.localTeam ? '我方' : '敌方'}团灭了对手全员！`,
            creditedKiller.team,
          );
        }

        creditedKiller.gold += bounty;
        const leveled = creditedKiller.gainXp(HERO_KILL_XP);
        if (creditedKiller === this.playerHero) {
          this.vfx.spawnPopup(victim.position, `+${bounty}G`, 'gold');
          if (leveled) this.playSfx('level_up');
        }

        // Distribute K/D/A Assists & Assist Gold Pool (+150G split)
        if (assistHeroes.length > 0) {
          const assistGold = Math.round(ASSIST_GOLD_POOL / assistHeroes.length);
          for (const ah of assistHeroes) {
            ah.assists += 1;
            ah.gold += assistGold;
            const ahLvl = ah.gainXp(Math.round(HERO_KILL_XP * 0.45));
            if (ah === this.playerHero) {
              this.vfx.spawnPopup(victim.position, `助攻 +${assistGold}G`, 'gold');
              if (ahLvl) this.playSfx('level_up');
            }
          }
        }

        // Trigger takedown passives for killer + all assisters (Katarina Voracity, Jinx Get Excited!, Yi R, KhaZix E, Ahri heal, Thresh souls)
        this.applyTakedownPassives(creditedKiller);
        for (const ah of assistHeroes) {
          this.applyTakedownPassives(ah);
        }

        const sidePrefix =
          this.netRole !== 'offline'
            ? creditedKiller.team === 'blue'
              ? '蓝方'
              : '红方'
            : creditedKiller.team === this.localTeam
              ? '我方'
              : '敌方';
        const tagPrefix = tags.length > 0 ? `【${tags.join(' · ')}】` : '';
        this.announce(
          `${tagPrefix}${sidePrefix} ${creditedKiller.name} 击杀了 ${victim.name}！`,
          creditedKiller.team,
          creditedKiller.config.avatarPath,
        );
      } else {
        this.playAnnouncer(victim.team === this.localTeam ? 'ally_slain' : 'enemy_slain');
        this.announce(
          killer === victim ? `${victim.name} 被泉水激光秒杀！` : `${victim.name} 被防御塔/小兵击杀！`,
          victim.team === 'blue' ? 'red' : 'blue',
          victim.config.avatarPath,
        );
      }
    } else if (victim instanceof JungleMonsterEntity) {
      victim.markKilled(this);
      if (this.isNearCamera(victim.position, 42)) {
        this.vfx.spawnBurst(victim.position, victim.campKind === 'baron' || victim.campKind === 'herald' ? 0xa855f7 : 0xfacc15, 20, 7.5);
      }
      if (killerHero) {
        killerHero.cs += 1;
        killerHero.gold += victim.spec.goldReward;
        const leveled = killerHero.gainXp(victim.spec.xpReward);
        if (killerHero === this.playerHero) {
          this.playSfx('gold');
          this.vfx.spawnPopup(victim.position, `+${victim.spec.goldReward}G`, 'gold');
          if (leveled) this.playSfx('level_up');
        }

        const sidePrefix =
          this.netRole !== 'offline'
            ? killerHero.team === 'blue'
              ? '蓝方'
              : '红方'
            : killerHero.team === this.localTeam
              ? '我方'
              : '敌方';
        if (victim.campKind === 'red') {
          killerHero.redBuffTimer = JUNGLE_BUFF_DURATION_SEC;
          if (killerHero === this.playerHero) {
            this.vfx.spawnPopup(killerHero.position, '获得红 Buff (灼烧+减速)', 'gold');
            this.callbacks.onAnnounce('获得【绯红印记 · 红 Buff】：普攻灼烧并减速敌方！', 'gold', './assets/ui/buffs/red.png');
          }
        } else if (victim.campKind === 'blue') {
          killerHero.blueBuffTimer = JUNGLE_BUFF_DURATION_SEC;
          if (killerHero === this.playerHero) {
            this.vfx.spawnPopup(killerHero.position, '获得蓝 Buff (急速+回蓝)', 'gold');
            this.callbacks.onAnnounce('获得【苍蓝雕纹 · 蓝 Buff】：技能急速 +20% 且持续回蓝！', 'blue', './assets/ui/buffs/blue.png');
          }
        } else if (victim.campKind === 'crab') {
          this.jungle.spawnScuttleShrine(killerHero.team, victim.position);
          if (this.isNearCamera(victim.position, 42) || killerHero === this.playerHero || this.netRole === 'host') {
            this.announce(`${sidePrefix} ${killerHero.name} 击杀迅捷蟹，激活河道视野与加速祭坛！`, killerHero.team);
          }
        } else if (victim.campKind === 'herald') {
          killerHero.heraldEyeTimer = 95;
          for (const ally of this.heroes) {
            if (ally.team === killerHero.team && ally !== killerHero) ally.gold += 100;
          }
          this.playAnnouncer('herald_slain');
          if (killerHero === this.playerHero) {
            this.vfx.spawnPopup(killerHero.position, '拾取先锋之眼 (按 H 召唤撞塔!)', 'gold', true);
          }
          this.announce(
            `【峡谷先锋】${sidePrefix} ${killerHero.name} 击杀峡谷先锋并拾取先锋之眼！可召唤冲锋撞击敌方防御塔`,
            killerHero.team,
            './assets/ui/buffs/baron.png',
          );
        } else if (victim.campKind === 'dragon') {
          const slainEl = victim.dragonElement;
          const elMeta: Record<typeof slainEl, { cn: string; bonus: string }> = {
            infernal: { cn: '炼狱亚龙', bonus: '永久 +6% 双攻' },
            mountain: { cn: '山脉亚龙', bonus: '永久 +6% 双抗' },
            ocean: { cn: '海洋亚龙', bonus: '永久 +4% 全能吸血' },
            ice: { cn: '冰霜亚龙', bonus: '永久 +10 技能急速' },
            elder: { cn: '远古巨龙', bonus: '90 秒远古龙威 · 低于 15% 生命直接斩杀！' },
          };

          if (slainEl === 'elder') {
            for (const ally of this.heroes) {
              if (ally.team === killerHero.team) {
                if (ally.alive) ally.elderBuffTimer = 90;
                if (ally !== killerHero) ally.gold += 200;
              }
            }
            this.playAnnouncer('dragon_slain');
            this.announce(
              `【远古巨龙】${sidePrefix} ${killerHero.name} 斩杀远古巨龙！全队获得 ${elMeta.elder.bonus}`,
              killerHero.team,
              './assets/ui/buffs/dragon.png',
            );
          } else {
            if (killerHero.team === 'blue') {
              this.blueDragons += 1;
              this.blueDragonElements.push(slainEl);
            } else {
              this.redDragons += 1;
              this.redDragonElements.push(slainEl);
            }
            for (const ally of this.heroes) {
              if (ally.team === killerHero.team) {
                ally.dragonStacks += 1;
                if (slainEl === 'infernal') ally.infernalDragons += 1;
                else if (slainEl === 'mountain') ally.mountainDragons += 1;
                else if (slainEl === 'ocean') ally.oceanDragons += 1;
                else if (slainEl === 'ice') ally.iceDragons += 1;
                ally.recomputeStats(false);
                if (ally !== killerHero) ally.gold += 100;
              }
            }

            // Check Permanent Dragon Soul claim at 3 Elemental Dragons!
            const teamTotal = killerHero.team === 'blue' ? this.blueDragons : this.redDragons;
            let soulMsg = '';
            if (teamTotal >= 3 && !this.blueSoul && !this.redSoul) {
              if (killerHero.team === 'blue') this.blueSoul = slainEl;
              else this.redSoul = slainEl;
              const soulCn: Record<typeof slainEl, string> = {
                infernal: '炼狱龙魂（攻击触发炽焰爆裂）',
                mountain: '山脉龙魂（脱战自动生成护盾）',
                ocean: '海洋龙魂（战斗持续回复生命）',
                ice: '冰霜龙魂（攻击减速并附加寒霜碎裂）',
              };
              soulMsg = ` · 已觉醒永久【${soulCn[slainEl]}】！下条刷新远古巨龙`;
              this.currentDragonElement = 'elder';
            } else if (!this.blueSoul && !this.redSoul) {
              this.dragonRotationIdx = (this.dragonRotationIdx + 1) % this.dragonRotation.length;
              this.currentDragonElement = this.dragonRotation[this.dragonRotationIdx];
            }
            victim.setDragonElement(this.currentDragonElement);

            this.playAnnouncer('dragon_slain');
            this.announce(
              `【${elMeta[slainEl].cn}】${sidePrefix} ${killerHero.name} 斩获元素亚龙！全队${elMeta[slainEl].bonus}${soulMsg}`,
              killerHero.team,
              './assets/ui/buffs/dragon.png',
            );
          }
        } else if (victim.campKind === 'baron') {
          for (const ally of this.heroes) {
            if (ally.team === killerHero.team) {
              if (ally.alive) ally.baronBuffTimer = BARON_BUFF_DURATION_SEC;
              if (ally !== killerHero) ally.gold += 200;
            }
          }
          this.playAnnouncer('baron_slain');
          this.announce(
            `【纳什男爵】${sidePrefix} ${killerHero.name} 击杀大龙！全队获得男爵之手与强化兵线`,
            killerHero.team,
            './assets/ui/buffs/baron.png',
          );
        }
      }
    } else if (victim instanceof MinionEntity) {
      victim.alive = false;
      this.vfx.spawnBurst(victim.position, victim.team === 'blue' ? 0x60a5fa : 0xf87171, 8, 4.5);

      if (killer instanceof HeroEntity) {
        killer.cs += 1;
        killer.gold += victim.goldReward;
        if (killer === this.playerHero) {
          this.playSfx('gold');
          this.vfx.spawnPopup(victim.position, `+${victim.goldReward}G`, 'gold');
        }
      }
      // Proximity XP sharing across all opposing heroes near the dying minion
      const oppTeam: Team = victim.team === 'blue' ? 'red' : 'blue';
      for (let i = 0; i < this.heroes.length; i++) {
        const h = this.heroes[i];
        if (h.alive && h.team === oppTeam && h.position.distanceTo(victim.position) <= 17) {
          const leveled = h.gainXp(victim.xpReward);
          if (leveled && h === this.playerHero) {
            this.playSfx('level_up');
            this.vfx.spawnRing(h.position, 0.5, 3.0, 0xfde047, 0.5);
            this.vfx.spawnPopup(h.position, `升级 Lv.${h.level}!`, 'gold');
          }
        }
      }
    } else if (isStructureKind(victim.kind)) {
      this.battlefield?.markStructureDestroyed(victim);
      this.battlefield?.syncAllTurretVisuals(this);
      this.vfx.spawnBurst(victim.position, 0xfbbf24, 30, 10);
      this.vfx.spawnRing(victim.position, 0.8, 6.5, 0xf97316, 0.65);
      this.playSfx('turret_destroy', undefined, victim.position);
      if (this.netRole === 'host') {
        this.pendingNetEvents.push({ kind: 'sfx', sfx: 'turret_destroy', x: victim.position.x, z: victim.position.z });
      }

      // Reward conquering team heroes with global +150G tower/inhibitor bounty!
      const winnerTeam: Team = victim.team === 'red' ? 'blue' : 'red';
      for (let i = 0; i < this.heroes.length; i++) {
        const h = this.heroes[i];
        if (h.team === winnerTeam) {
          h.gold += 150;
          if (h.alive && h.config.id === 'jinx' && h.position.distanceTo(victim.position) <= 18) {
            h.setBuff('jinx_passive', 5.0);
            h.addStatus({ id: 'jinx_excited', type: 'haste', duration: 5.0, value: 0.55 });
            if (this.isNearCamera(h.position, 40)) {
              this.vfx.spawnPopup(h.position, '罪恶快感!', 'status');
            }
          }
        }
      }
      if (victim.kind === 'inhibitor') {
        this.playAnnouncer('inhibitor_destroyed');
        this.announce(`${victim.name} 已被摧毁！进攻方该路将派出超级兵！`, winnerTeam);
      } else if (victim.kind === 'nexus') {
        this.announce(`${victim.name} 已被彻底摧毁！`, winnerTeam);
      } else {
        this.playAnnouncer('turret_destroyed');
        this.announce(`${victim.name} 已被摧毁！(+150全队金币)`, winnerTeam);
      }
    } else {
      victim.alive = false;
    }
  }

  private applyTakedownPassives(hero: HeroEntity): void {
    if (!hero.alive) return;
    const id = hero.config.id;
    const near = this.isNearCamera(hero.position, 42);
    if (id === 'katarina') {
      for (const s of ['Q', 'W', 'E', 'R'] as SkillSlot[]) {
        hero.cooldowns[s] = Math.max(0, hero.cooldowns[s] - 15);
      }
      if (near) {
        this.vfx.spawnRing(hero.position, 0.3, 2.8, 0xf43f5e, 0.38);
        this.vfx.spawnPopup(hero.position, '贪婪刷新!', 'status');
      }
    } else if (id === 'jinx') {
      hero.setBuff('jinx_passive', 5.0);
      hero.addStatus({ id: 'jinx_excited', type: 'haste', duration: 5.0, value: 0.55 });
      if (near) {
        this.vfx.spawnRing(hero.position, 0.4, 3.0, 0xec4899, 0.4);
        this.vfx.spawnPopup(hero.position, '罪恶快感!', 'status');
      }
    } else if (id === 'master_yi') {
      if (hero.getBuff('yi_r') > 0) {
        hero.setBuff('yi_r', hero.getBuff('yi_r') + 4.0);
        hero.addStatus({ id: 'yi_r_haste', type: 'haste', duration: hero.getBuff('yi_r'), value: 0.38 });
      }
      hero.cooldowns.Q *= 0.3;
      hero.cooldowns.W *= 0.3;
      hero.cooldowns.E *= 0.3;
      if (near) this.vfx.spawnPopup(hero.position, '高原刷新!', 'status');
    } else if (id === 'khazix') {
      hero.cooldowns.E = 0;
      if (near) this.vfx.spawnPopup(hero.position, '跃击刷新!', 'status');
    } else if (id === 'ahri') {
      const healAmt = 65 + hero.level * 14 + Math.round(hero.getAbilityPower() * 0.25);
      hero.heal(healAmt);
      if (near) this.vfx.spawnPopup(hero.position, `+${healAmt} 摄魂`, 'heal');
    } else if (id === 'thresh') {
      hero.setCounter('thresh_souls', hero.getCounter('thresh_souls') + 2);
      hero.recomputeStats(false);
    }
  }

  public spawnPersistentZone(spec: PersistentZoneSpec): PersistentZoneInstance {
    const group = new THREE.Group();
    group.position.set(spec.position.x, 0.08, spec.position.z);

    // 1. Official Riot ground outer indicator ring (aoe_ring.webp)
    const aoeTex = vfxTextureBank.get('./assets/vfx/indicators/aoe_ring.webp');
    const decalTex = spec.vfxTex ? vfxTextureBank.get(spec.vfxTex) : null;
    const diam = spec.radius * 2.08;

    const ring = new THREE.Mesh(
      new THREE.PlaneGeometry(diam, diam),
      new THREE.MeshBasicMaterial({
        color: spec.color,
        map: aoeTex ?? undefined,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: spec.style === 'smoke' ? 0.65 : 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    group.add(ring);

    // 2. Official Riot inner zone decal (e.g. Nasus E rune, Akali W smoke, Fiora R healzone, Soraka E rune, MF E zone, Traps)
    const innerTex =
      decalTex
      ?? (spec.style === 'smoke'
        ? vfxTextureBank.get('./assets/vfx/akali/w_smoke.webp')
        : spec.style === 'heal_ring'
          ? vfxTextureBank.get('./assets/vfx/fiora/r_healzone.webp')
          : vfxTextureBank.get('./assets/vfx/indicators/aoe_reticle.webp'));

    const disc = new THREE.Mesh(
      new THREE.PlaneGeometry(diam * 0.96, diam * 0.96),
      new THREE.MeshBasicMaterial({
        color: decalTex ? 0xffffff : spec.color,
        map: innerTex ?? undefined,
        alphaMap: vfxTextureBank.getRadialAlphaMap() ?? undefined,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: spec.style === 'smoke' ? 0.68 : spec.style === 'trap' ? 0.88 : 0.62,
        blending: spec.style === 'smoke' ? THREE.NormalBlending : THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = -0.008;
    group.add(disc);

    if (spec.style === 'stone_ring') {
      // Jarvan IV R Cataclysm: Official Riot crater cracks + sculpted textured rock spires!
      const wallTex = vfxTextureBank.get('./assets/vfx/jarvan_iv/r_wall.webp');
      const crackTex = vfxTextureBank.get('./assets/vfx/jarvan_iv/r_cracks.webp');
      if (crackTex) {
        const crackDecal = new THREE.Mesh(
          new THREE.PlaneGeometry(diam * 1.12, diam * 1.12),
          new THREE.MeshBasicMaterial({
            color: 0xf59e0b,
            map: crackTex,
            alphaMap: vfxTextureBank.getRadialAlphaMap() ?? undefined,
            transparent: true,
            opacity: 0.72,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            depthWrite: false,
          }),
        );
        crackDecal.rotation.x = -Math.PI / 2;
        crackDecal.position.y = 0.01;
        group.add(crackDecal);
      }
      const count = 16;
      const pGeo = new THREE.CylinderGeometry(0.46, 0.96, 2.15, 6);
      const pMat = new THREE.MeshStandardMaterial({
        color: wallTex ? 0xecd4a8 : 0xb45309,
        map: wallTex ?? undefined,
        roughness: 0.84,
        metalness: 0.14,
      });
      for (let i = 0; i < count; i++) {
        const ang = (i / count) * Math.PI * 2;
        const pillar = new THREE.Mesh(pGeo, pMat);
        const hScale = 0.78 + ((i * 37) % 5) * 0.13;
        pillar.scale.set(1.0 + (i % 2) * 0.14, hScale, 0.9 + ((i + 1) % 2) * 0.14);
        pillar.position.set(Math.cos(ang) * spec.radius, 0.85 * hScale, Math.sin(ang) * spec.radius);
        pillar.rotation.set((i % 2 ? 0.12 : -0.12), -ang * 1.4, (i % 3 - 1) * 0.1);
        group.add(pillar);
      }
    } else if (spec.style === 'banner') {
      // Jarvan IV E Demacian Standard: Golden lance + Official Riot Demacian Flag banner texture!
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.07, 0.11, 3.1, 8),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.65, roughness: 0.25, emissive: 0x78350f, emissiveIntensity: 0.3 }),
      );
      pole.position.y = 1.55;
      const flagTex = vfxTextureBank.get('./assets/vfx/jarvan_iv/e_flag.webp');
      const flag = new THREE.Mesh(
        new THREE.PlaneGeometry(1.35, 1.45),
        new THREE.MeshBasicMaterial({
          color: 0xffffff,
          map: flagTex ?? undefined,
          transparent: true,
          opacity: 0.95,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      flag.position.set(0.55, 2.25, 0);
      group.add(pole, flag);
    } else if (spec.style === 'trap') {
      // Caitlyn W Yordle Snap Trap / Jinx E Flame Chompers official Riot trap crest
      const trapTex = decalTex ?? vfxTextureBank.get('./assets/vfx/caitlyn/w_trap.webp');
      const emblem = new THREE.Mesh(
        new THREE.PlaneGeometry(Math.max(1.4, spec.radius * 1.45), Math.max(1.4, spec.radius * 1.45)),
        new THREE.MeshBasicMaterial({
          color: trapTex ? 0xffffff : spec.color,
          map: trapTex ?? undefined,
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
      );
      emblem.rotation.x = -Math.PI / 2;
      emblem.position.y = 0.05;
      group.add(emblem);
    }

    this.scene.add(group);
    const zone: PersistentZoneInstance = {
      id: `pz_${this.zoneSeq++}`,
      ownerId: spec.owner.uid,
      team: spec.owner.team,
      tag: spec.tag,
      position: spec.position.clone(),
      radius: spec.radius,
      remaining: spec.duration,
      duration: spec.duration,
      tickInterval: spec.tickInterval ?? 0.45,
      tickAcc: 0,
      color: spec.color,
      blocksEnemies: spec.blocksEnemies,
      trapRadius: spec.trapRadius,
      trapArmedDelay: spec.trapArmedDelay ?? 0.35,
      age: 0,
      mesh: group,
      onTick: spec.onTick,
      onTrapTrigger: spec.onTrapTrigger,
      onExpire: spec.onExpire,
    };
    this.persistentZones.push(zone);
    return zone;
  }

  public getPersistentZones(ownerId?: string, tag?: string): PersistentZoneInstance[] {
    return this.persistentZones.filter(
      (z) => (!ownerId || z.ownerId === ownerId) && (!tag || z.tag === tag),
    );
  }

  public startChannel(spec: ActiveChannelSpec): void {
    // Replace any existing channel with the same owner + tag
    this.activeChannels = this.activeChannels.filter(
      (c) => !(c.spec.owner.uid === spec.owner.uid && c.spec.tag === spec.tag),
    );
    this.activeChannels.push({ spec, elapsed: 0, tickAcc: spec.tickInterval });
  }

  public revealVisionArea(team: Team, pos: THREE.Vector3, radius: number, duration: number): void {
    this.tempVisionReveals.push({ team, x: pos.x, z: pos.z, radius, remaining: duration });
  }

  public triggerCameraShake(intensity: number, durationSec: number): void {
    if (this.nexusCinematic.isActive()) return;
    this.renderEngine.triggerCameraShake(intensity, durationSec);
  }

  /**
   * Deterministic zero-setTimeout PendingSkillCast windup scheduler (v2.8.0 D4):
   * - Prevalidates target & checks mana/CD; reserves mana and starts CD once (executeHeroSkillBody skips re-deduction on skipWindup=true)
   * - Locks movement via hero.castLockTimer unless profile.allowMove === true (preserves held joystick input!)
   * - Plays authentic windup clip & spawns windup telegraphs (Caitlyn R red laser + reticle, Jinx W cyan laser, AoE/line telegraphs)
   * - Refunds mana & resets cooldown if interrupted by hard CC while !profile.uninterruptible
   */
  public scheduleSkillWindup(heroUnit: CombatUnit, payload: CastPayload, profile: SkillWindupProfile): boolean {
    if (!(heroUnit instanceof HeroEntity) || !heroUnit.alive) return false;
    const hero = heroUnit;
    if (this.pendingSkillCasts.some((pc) => pc.hero.uid === hero.uid)) return false;

    const check = prevalidateSkillTarget(hero, payload, profile, this);
    if (!check.valid) return false;
    if (!hero.canCastSkill(payload.slot, this)) return false;

    const slot = payload.slot;
    const cfg = hero.config.skills[slot];
    const isRecast = Boolean(hero.recasts[slot]);
    const targetUnit = check.targetUnit ?? payload.targetUnit ?? null;

    let dirX = payload.dirX;
    let dirZ = payload.dirZ;
    if (targetUnit && targetUnit.alive) {
      const tdx = targetUnit.position.x - hero.position.x;
      const tdz = targetUnit.position.z - hero.position.z;
      const tLen = Math.hypot(tdx, tdz);
      if (tLen > 0.05) {
        dirX = tdx / tLen;
        dirZ = tdz / tLen;
      }
    }
    const dLen = Math.hypot(dirX, dirZ);
    if (dLen > 0.001) {
      dirX /= dLen;
      dirZ /= dLen;
    } else {
      dirX = Math.sin(hero.facingYaw);
      dirZ = Math.cos(hero.facingYaw);
    }
    if (cfg.indicatorType !== 'self') {
      hero.facingYaw = Math.atan2(dirX, dirZ);
    }

    const reservedCost = !isRecast && cfg.cost > 0 ? cfg.cost : 0;
    if (reservedCost > 0) {
      hero.resource = Math.max(0, hero.resource - reservedCost);
    }
    if (!isRecast) {
      hero.cooldowns[slot] = hero.getSkillCooldown(slot);
    }
    hero.cancelRecall();

    hero.castLockTimer = profile.allowMove ? 0 : profile.windupSec;
    hero.castWindupTotal = profile.windupSec;
    hero.castWindupTimer = profile.windupSec;
    hero.castWindupLabel = profile.label ?? cfg.name;

    const animDur = Math.max(profile.windupSec + (profile.backswingSec ?? 0.14), 0.28);
    const playedSpecific = profile.clipName ? hero.animator?.playClipOnce(profile.clipName, animDur, 1.0) : false;
    if (!playedSpecific) {
      const animKey = slot === 'Q' ? 'spellQ' : slot === 'W' ? 'spellW' : slot === 'E' ? 'spellE' : 'spellR';
      hero.animator?.playOnce(animKey, animDur, 1.05);
    }

    const enrichedPayload: CastPayload = {
      ...payload,
      dirX,
      dirZ,
      targetUnit,
    };

    const telegraphObj = this.createWindupTelegraph(hero, enrichedPayload, profile, dirX, dirZ);
    this.pendingSkillCasts.push({
      id: this.pendingCastSeq++,
      hero,
      payload: enrichedPayload,
      profile,
      remaining: profile.windupSec,
      total: profile.windupSec,
      reservedCost,
      dirX,
      dirZ,
      telegraphObj,
    });

    if (hero === this.playerHero) {
      this.pushHudSnapshot();
    }
    return true;
  }

  private createWindupTelegraph(
    hero: HeroEntity,
    payload: CastPayload,
    profile: SkillWindupProfile,
    dirX: number,
    dirZ: number,
  ): THREE.Object3D | null {
    const kind = profile.telegraphKind;
    if (!kind || kind === 'none') return null;
    if (!this.isNearCamera(hero.position, 42) && (!payload.targetUnit || !this.isNearCamera(payload.targetUnit.position, 42))) {
      // For Caitlyn R we still spawn the dynamic tether even if camera is focused near target
      if (kind !== 'caitlyn_r') return null;
    }

    const cfg = hero.config.skills[payload.slot];
    const color = profile.telegraphColor ?? cfg.vfxColor;
    const range = profile.telegraphRange ?? cfg.range;

    if (kind === 'caitlyn_r' && payload.targetUnit && payload.targetUnit.alive) {
      this.vfx.spawnDynamicTether(
        hero,
        payload.targetUnit,
        0xef4444,
        0.24,
        profile.windupSec + 0.08,
        './assets/vfx/caitlyn/q_shot.webp',
      );
      const lockTex = vfxTextureBank.get('./assets/vfx/caitlyn/r_lock.webp') ?? vfxTextureBank.get('./assets/vfx/common/ring.webp');
      const reticle = new THREE.Mesh(
        new THREE.PlaneGeometry(2.9, 2.9),
        new THREE.MeshBasicMaterial({
          color: 0xef4444,
          map: lockTex ?? undefined,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      reticle.rotation.x = -Math.PI / 2;
      reticle.position.set(payload.targetUnit.position.x, 0.14, payload.targetUnit.position.z);
      reticle.userData.telegraphKind = 'caitlyn_r';
      this.scene.add(reticle);
      return reticle;
    }

    if (kind === 'jinx_w' || kind === 'line') {
      const group = new THREE.Group();
      const width = kind === 'jinx_w' ? 0.42 : Math.max(0.58, cfg.indicatorWidth ?? 0.9);
      const beamTex =
        kind === 'jinx_w'
          ? vfxTextureBank.get('./assets/vfx/jinx/w_zap.webp')
          : vfxTextureBank.get('./assets/vfx/common/glow.webp');
      const edgeAlpha = vfxTextureBank.getEdgeFeatherAlphaMap() ?? undefined;

      const outerMat = new THREE.MeshBasicMaterial({
        color,
        map: beamTex ?? undefined,
        alphaMap: edgeAlpha,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: kind === 'jinx_w' ? 0.72 : 0.44,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const outer = new THREE.Mesh(new THREE.PlaneGeometry(width, range), outerMat);
      outer.rotation.x = -Math.PI / 2;
      outer.position.set(0, kind === 'jinx_w' ? 0.88 : 0.11, range * 0.5);
      group.add(outer);

      if (kind === 'jinx_w') {
        const core = new THREE.Mesh(
          new THREE.PlaneGeometry(0.14, range),
          new THREE.MeshBasicMaterial({
            color: 0xe0f2fe,
            alphaMap: edgeAlpha,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.9,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
          }),
        );
        core.rotation.x = -Math.PI / 2;
        core.position.set(0, 0.9, range * 0.5);
        group.add(core);
      }

      group.position.set(hero.position.x, 0, hero.position.z);
      group.rotation.y = Math.atan2(dirX, dirZ);
      group.userData.telegraphKind = kind;
      this.scene.add(group);
      return group;
    }

    if (kind === 'ring') {
      const rad = cfg.indicatorRadius ?? 2.6;
      const ringTex = vfxTextureBank.get('./assets/vfx/common/ring.webp');
      const ring = new THREE.Mesh(
        new THREE.PlaneGeometry(rad * 2.1, rad * 2.1),
        new THREE.MeshBasicMaterial({
          color,
          map: ringTex ?? undefined,
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.68,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(payload.targetX, 0.12, payload.targetZ);
      ring.userData.telegraphKind = 'ring';
      this.scene.add(ring);
      return ring;
    }

    return null;
  }

  private disposePendingCastVisual(pc: PendingSkillCast): void {
    if (pc.telegraphObj) {
      this.scene.remove(pc.telegraphObj);
      disposeObject3D(pc.telegraphObj);
      pc.telegraphObj = null;
    }
  }

  private clearPendingSkillCasts(heroUid?: string): void {
    for (let i = this.pendingSkillCasts.length - 1; i >= 0; i--) {
      const pc = this.pendingSkillCasts[i];
      if (heroUid && pc.hero.uid !== heroUid) continue;
      this.disposePendingCastVisual(pc);
      pc.hero.castLockTimer = 0;
      pc.hero.castWindupTimer = 0;
      pc.hero.castWindupLabel = '';
      this.pendingSkillCasts.splice(i, 1);
    }
  }

  private updatePendingSkillCasts(dt: number): void {
    for (let i = this.pendingSkillCasts.length - 1; i >= 0; i--) {
      const pc = this.pendingSkillCasts[i];
      const hero = pc.hero;

      // 1. Caster died mid-windup -> cancel cleanly
      if (!hero.alive) {
        this.disposePendingCastVisual(pc);
        hero.castLockTimer = 0;
        hero.castWindupTimer = 0;
        hero.castWindupLabel = '';
        this.pendingSkillCasts.splice(i, 1);
        continue;
      }

      // 2. Hard CC interruption check (stun/knockup/silence/polymorph/charm/stasis)
      const hasHardCc =
        hero.isStunned() ||
        hero.isAirborne() ||
        hero.isSilenced() ||
        hero.isPolymorphed() ||
        hero.isCharmed() ||
        hero.isInStasis();
      if (hasHardCc && !pc.profile.uninterruptible) {
        this.disposePendingCastVisual(pc);
        hero.castLockTimer = 0;
        hero.castWindupTimer = 0;
        hero.castWindupLabel = '';
        hero.animator?.cancelOneShotToLoop('idle');
        if (pc.reservedCost > 0) {
          hero.resource = Math.min(hero.maxResource, hero.resource + pc.reservedCost);
        }
        hero.cooldowns[pc.payload.slot] = 0;
        if (this.isNearCamera(hero.position, 36)) {
          this.vfx.spawnPopup(hero.position, '施法被打断!', 'status');
        }
        this.pendingSkillCasts.splice(i, 1);
        if (hero === this.playerHero) this.pushHudSnapshot();
        continue;
      }

      // 3. Advance deterministic windup timer & animate telegraph visual
      pc.remaining -= dt;
      const progress = Math.max(0, Math.min(1, 1 - pc.remaining / Math.max(0.01, pc.total)));
      if (pc.telegraphObj) {
        const tKind = pc.telegraphObj.userData?.telegraphKind;
        if (tKind === 'caitlyn_r' && pc.payload.targetUnit && pc.payload.targetUnit.alive) {
          pc.telegraphObj.position.set(pc.payload.targetUnit.position.x, 0.14, pc.payload.targetUnit.position.z);
          pc.telegraphObj.rotation.z += dt * 3.2;
          const sc = 1.12 - progress * 0.22;
          pc.telegraphObj.scale.setScalar(sc);
        } else if (tKind === 'jinx_w' || tKind === 'line') {
          pc.telegraphObj.position.set(hero.position.x, 0, hero.position.z);
          pc.telegraphObj.rotation.y = Math.atan2(pc.dirX, pc.dirZ);
          pc.telegraphObj.scale.set(0.85 + progress * 0.3, 1, 1);
        } else if (tKind === 'ring') {
          pc.telegraphObj.rotation.z += dt * 2.2;
          pc.telegraphObj.scale.setScalar(0.88 + progress * 0.16);
        }
      }

      if (pc.remaining > 1e-4) {
        hero.castWindupTimer = pc.remaining;
        hero.castWindupTotal = pc.total;
        if (!pc.profile.allowMove) {
          hero.castLockTimer = Math.max(hero.castLockTimer, pc.remaining);
        }
        continue;
      }

      // 4. Windup complete -> remove from queue, release lock, execute skill body (skipWindup: true)
      this.pendingSkillCasts.splice(i, 1);
      this.disposePendingCastVisual(pc);
      hero.castLockTimer = 0;
      hero.castWindupTimer = 0;
      hero.castWindupLabel = '';

      let fireDirX = pc.dirX;
      let fireDirZ = pc.dirZ;
      let fireTargetX = pc.payload.targetX;
      let fireTargetZ = pc.payload.targetZ;
      if (pc.payload.targetUnit && pc.payload.targetUnit.alive && pc.profile.requiresTarget) {
        const tdx = pc.payload.targetUnit.position.x - hero.position.x;
        const tdz = pc.payload.targetUnit.position.z - hero.position.z;
        const tLen = Math.hypot(tdx, tdz);
        if (tLen > 0.05) {
          fireDirX = tdx / tLen;
          fireDirZ = tdz / tLen;
        }
        fireTargetX = pc.payload.targetUnit.position.x;
        fireTargetZ = pc.payload.targetUnit.position.z;
      }

      const ok = executeHeroSkill(
        hero,
        {
          ...pc.payload,
          dirX: fireDirX,
          dirZ: fireDirZ,
          targetX: fireTargetX,
          targetZ: fireTargetZ,
          skipWindup: true,
        },
        this,
      );

      if (ok) {
        if (pc.profile.backswingSec && !hero.isDashing()) {
          hero.backswingTimer = Math.max(hero.backswingTimer, pc.profile.backswingSec);
        }
      } else {
        if (pc.reservedCost > 0) {
          hero.resource = Math.min(hero.maxResource, hero.resource + pc.reservedCost);
        }
        hero.cooldowns[pc.payload.slot] = 0;
      }

      if (hero === this.playerHero) {
        this.pushHudSnapshot();
      }
    }
  }

  private updatePersistentZonesAndChannels(dt: number): void {
    // 0. Advance deterministic PendingSkillCast windups (runs identically in live update() & verifyV261FullAudit!)
    this.updatePendingSkillCasts(dt);

    // 1. Update temporary vision reveals (Ashe E Hawkshot)
    for (let i = this.tempVisionReveals.length - 1; i >= 0; i--) {
      this.tempVisionReveals[i].remaining -= dt;
      if (this.tempVisionReveals[i].remaining <= 0) {
        this.tempVisionReveals.splice(i, 1);
      }
    }

    // 2. Update Persistent Ground Zones (traps, smoke, burn zones, stone rings, banners)
    for (let i = this.persistentZones.length - 1; i >= 0; i--) {
      const z = this.persistentZones[i];
      z.age += dt;
      z.remaining -= dt;
      z.tickAcc += dt;

      // Jarvan R / Thresh R enemy wall containment
      if (z.blocksEnemies) {
        const enemyTeam: Team = z.team === 'blue' ? 'red' : 'blue';
        for (const h of this.heroes) {
          if (!h.alive || h.team !== enemyTeam) continue;
          const dx = h.position.x - z.position.x;
          const dz = h.position.z - z.position.z;
          const d = Math.hypot(dx, dz);
          const maxInner = z.radius - h.radius - 0.15;
          if (d > maxInner && d < z.radius + 1.45) {
            const scale = maxInner / Math.max(0.01, d);
            h.position.x = z.position.x + dx * scale;
            h.position.z = z.position.z + dz * scale;
            h.root.position.set(h.position.x, h.root.position.y, h.position.z);
          }
        }
      }

      // Trap trigger check (Caitlyn W / Jinx E)
      let triggered = false;
      if (z.trapRadius && z.age >= (z.trapArmedDelay ?? 0.35)) {
        const enemyTeam: Team = z.team === 'blue' ? 'red' : 'blue';
        for (const h of this.heroes) {
          if (!h.alive || h.team !== enemyTeam || h.isUntargetable()) continue;
          if (h.position.distanceTo(z.position) <= z.trapRadius + h.radius) {
            z.onTrapTrigger?.(z, h, this);
            triggered = true;
            break;
          }
        }
      }

      if (!triggered && z.tickAcc >= z.tickInterval) {
        z.tickAcc -= z.tickInterval;
        z.onTick?.(z, this);
      }

      if (triggered || z.remaining <= 0) {
        if (!triggered) z.onExpire?.(z, this);
        this.scene.remove(z.mesh);
        disposeObject3D(z.mesh);
        this.persistentZones.splice(i, 1);
      }
    }

    // 3. Update Multi-Wave Channels (Katarina R, MF R, Lucian R, Amumu W, Nasus R, Yi Q)
    for (let i = this.activeChannels.length - 1; i >= 0; i--) {
      const ch = this.activeChannels[i];
      const owner = ch.spec.owner;
      const interrupted =
        !owner.alive || (!ch.spec.uninterruptible && (owner.isStunned() || owner.isSilenced()));
      if (interrupted) {
        if (!ch.spec.allowMove && owner instanceof HeroEntity) {
          owner.castLockTimer = 0;
        }
        ch.spec.onEnd?.(false, this);
        this.activeChannels.splice(i, 1);
        continue;
      }
      if (!ch.spec.allowMove && owner instanceof HeroEntity) {
        // Gate movement via castLockTimer instead of zeroing moveInputX/Z so held joystick cancels backswing on release!
        owner.castLockTimer = Math.max(owner.castLockTimer, Math.max(dt * 1.5, 0.06));
      }
      ch.elapsed += dt;
      ch.tickAcc += dt;
      while (ch.tickAcc >= ch.spec.tickInterval && ch.elapsed <= ch.spec.duration + 0.01) {
        ch.tickAcc -= ch.spec.tickInterval;
        ch.spec.onTick(ch.elapsed, Math.min(1, ch.elapsed / Math.max(0.01, ch.spec.duration)), this);
      }
      if (ch.elapsed >= ch.spec.duration) {
        if (!ch.spec.allowMove && owner instanceof HeroEntity) {
          owner.castLockTimer = 0;
        }
        ch.spec.onEnd?.(true, this);
        this.activeChannels.splice(i, 1);
      }
    }
  }

  public spawnProjectile(spec: ProjectileSpec): void {
    this.projectiles.spawn(spec);
  }

  public getActiveProjectiles(): ActiveProjectileInfo[] {
    return this.projectiles.getActiveProjectileInfo();
  }

  public spawnWindWall(
    team: Team,
    origin: THREE.Vector3,
    dirX: number,
    dirZ: number,
    width: number,
    duration: number,
  ): void {
    this.projectiles.spawnWindWall(team, origin, dirX, dirZ, width, duration);
  }

  public getWindWalls(): readonly WindWallSegment[] {
    return this.projectiles.getWindWalls();
  }

  public spawnZedShadow(
    owner: CombatUnit,
    pos: THREE.Vector3,
    tag: 'W' | 'R',
    duration: number,
  ): ZedShadowInstance {
    return this.battlefield!.spawnZedShadow(owner, pos, tag, duration);
  }

  public getZedShadows(ownerId: string): ZedShadowInstance[] {
    return this.battlefield?.zedShadows.filter((s) => s.ownerId === ownerId) ?? [];
  }

  public removeZedShadow(ownerId: string, tag: 'W' | 'R'): void {
    this.battlefield?.removeZedShadow(ownerId, tag);
  }

  public spawnLuxZone(
    owner: CombatUnit,
    pos: THREE.Vector3,
    radius: number,
    damage: number,
    duration: number,
  ): void {
    this.battlefield?.spawnLuxZone(owner, pos, radius, damage, duration);
  }

  public detonateLuxZone(ownerId: string): boolean {
    return this.battlefield ? this.battlefield.detonateLuxZone(ownerId, this) : false;
  }

  public spawnTibbers(owner: CombatUnit, pos: THREE.Vector3, duration: number): void {
    this.battlefield?.spawnTibbers(owner, pos, duration);
  }

  public setAudioOrigin(pos: THREE.Vector3 | null): void {
    this.activeAudioOrigin = pos;
  }

  public setActiveSkillCastAudio(
    info: { heroId: string; slot: 'Q' | 'W' | 'E' | 'R'; consumed: boolean } | null,
  ): void {
    this.activeSkillCastAudio = info;
  }

  private pingKindToSfx(kind: PingKind): SfxName {
    switch (kind) {
      case 'attack':
        return 'ping_attack';
      case 'retreat':
        return 'ping_retreat';
      case 'omw':
        return 'ping_omw';
      case 'assist':
        return 'ping_assist';
      default:
        return 'ping_alert';
    }
  }

  private computeSpatialAudio(
    srcPos: THREE.Vector3 | null | undefined,
    isGlobal: boolean,
  ): { audible: boolean; gainScale: number; pan: number } {
    if (!srcPos) return { audible: true, gainScale: 1.0, pan: 0 };
    const cam = this.renderEngine.getCameraFocus();
    const dx = srcPos.x - cam.x;
    const dz = srcPos.z - cam.z;
    const dist = Math.hypot(dx, dz);

    // Project (srcPos - camFocus) onto the active camera's horizontal right axis (works identically in normal & 180° mirrored Red views!)
    this.stereoCamRight.set(1, 0, 0).applyQuaternion(this.renderEngine.camera.quaternion);
    const rightLen = Math.hypot(this.stereoCamRight.x, this.stereoCamRight.z) || 1;
    const screenHoriz = (dx * this.stereoCamRight.x + dz * this.stereoCamRight.z) / rightLen;
    const pan = Math.max(-0.85, Math.min(0.85, screenHoriz / 22));

    if (isGlobal) {
      return { audible: true, gainScale: 1.0, pan: dist <= 40 ? pan * 0.45 : 0 };
    }
    if (dist >= 34) {
      this.spatialFilteredCount++;
      return { audible: false, gainScale: 0, pan: 0 };
    }
    const gainScale = dist > 16 ? Math.max(0.12, 1 - (dist - 16) / 18) : 1.0;
    return { audible: true, gainScale, pan };
  }

  public playSfx(sfx: SfxName, customKey?: string, worldPos?: THREE.Vector3): void {
    // Automatically upgrade any champion's primary cast ctx.playSfx('skill_*') to its genuine Riot Wwise Q/W/E/R clip!
    if (
      this.activeSkillCastAudio &&
      !this.activeSkillCastAudio.consumed &&
      !customKey &&
      sfx.startsWith('skill_')
    ) {
      this.activeSkillCastAudio.consumed = true;
      this.playHeroSkillSfx(
        this.activeSkillCastAudio.heroId,
        this.activeSkillCastAudio.slot,
        sfx,
        worldPos ?? this.activeAudioOrigin ?? undefined,
      );
      return;
    }

    const isGlobal =
      sfx === 'kill' ||
      sfx === 'level_up' ||
      sfx === 'gold' ||
      sfx === 'turret_destroy' ||
      sfx === 'dragon_roar' ||
      sfx === 'baron_roar' ||
      sfx.startsWith('ping_') ||
      sfx === 'ui_click' ||
      sfx === 'ui_cancel' ||
      sfx.startsWith('eog_') ||
      sfx.startsWith('draft_') ||
      sfx.startsWith('match_');

    const srcPos = worldPos ?? this.activeAudioOrigin;
    const sp = this.computeSpatialAudio(srcPos, isGlobal);
    if (!sp.audible) return;
    audioManager.playSfx(sfx, customKey, sp.gainScale, sp.pan);
  }

  public playMonsterSfx(
    campKind: import('../types/game').JungleCampKind,
    event: import('../assets/AudioManager').MonsterSfxEvent,
    worldPos?: THREE.Vector3,
  ): boolean {
    if (this.netRole === 'host') {
      this.pendingNetEvents.push({
        kind: 'monster_sfx',
        campKind,
        event,
        x: worldPos ? Number(worldPos.x.toFixed(1)) : undefined,
        z: worldPos ? Number(worldPos.z.toFixed(1)) : undefined,
      });
    }
    const isGlobal =
      (campKind === 'dragon' || campKind === 'baron' || campKind === 'herald') &&
      (event === 'spawn' || event === 'death');
    const srcPos = worldPos ?? this.activeAudioOrigin;
    const sp = this.computeSpatialAudio(srcPos, isGlobal);
    if (!sp.audible) return false;
    return audioManager.playMonsterSfx(campKind, event, sp.gainScale, sp.pan);
  }

  public playHeroSkillSfx(
    heroId: string,
    slot: 'Q' | 'W' | 'E' | 'R',
    fallbackSfx: SfxName,
    worldPos?: THREE.Vector3,
  ): boolean {
    const srcPos = worldPos ?? this.activeAudioOrigin;
    const sp = this.computeSpatialAudio(srcPos, false);
    if (!sp.audible) return false;
    return audioManager.playHeroSkillSfx(heroId, slot, fallbackSfx, sp.gainScale, sp.pan);
  }

  public playHeroCombatVo(heroId: string, kind: HeroCombatVoKind): void {
    audioManager.playHeroCombatVo(heroId, kind);
  }

  public playAnnouncer(key: AnnouncerKey): void {
    audioManager.playAnnouncer(key);
  }

  public announce(text: string, tone: 'gold' | 'blue' | 'red' = 'gold', iconPath?: string): void {
    if (this.netRole === 'host') {
      this.pendingNetEvents.push({ kind: 'announce', text, tone, iconPath });
    }
    this.callbacks.onAnnounce(text, tone, iconPath);
  }

  /** Host executes an authoritative remote player command from a connected friend */
  public applyRemotePlayerCommand(uid: string, cmd: RemotePlayerCmd): void {
    if (this.netRole !== 'host' || this.winner) return;
    if (!cmd || typeof cmd !== 'object') return;
    const hero = this.heroes.find((h) => h.uid === uid);
    if (!hero) return;

    const safeNum = (v: unknown, fb = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
    const normalizeWireDir = (rx: unknown, rz: unknown, fallbackYaw: number): { x: number; z: number } => {
      const x = safeNum(rx, 0);
      const z = safeNum(rz, 0);
      const maxAbs = Math.max(Math.abs(x), Math.abs(z));
      if (maxAbs > 1e-6) {
        const sx = x / maxAbs;
        const sz = z / maxAbs;
        const len = Math.hypot(sx, sz);
        if (len > 1e-6 && Number.isFinite(len)) {
          return { x: sx / len, z: sz / len };
        }
      }
      return { x: Math.sin(fallbackYaw), z: Math.cos(fallbackYaw) };
    };

    switch (cmd.kind) {
      case 'move': {
        let dx = Math.max(-1, Math.min(1, safeNum(cmd.dx, 0)));
        let dz = Math.max(-1, Math.min(1, safeNum(cmd.dz, 0)));
        const mLen = Math.hypot(dx, dz);
        if (mLen > 1) {
          dx /= mLen;
          dz /= mLen;
        }
        if (mLen > 0.05) this.remoteMoveTargets.delete(uid);
        hero.moveInputX = dx;
        hero.moveInputZ = dz;
        break;
      }
      case 'move_target': {
        if (typeof cmd.x !== 'number' || !Number.isFinite(cmd.x) || typeof cmd.z !== 'number' || !Number.isFinite(cmd.z)) {
          return;
        }
        const cx = Math.max(-120, Math.min(120, cmd.x));
        const cz = Math.max(-120, Math.min(120, cmd.z));
        const pt = new THREE.Vector3(cx, 0, cz);
        this.clampToArena(pt, hero.radius, hero.team);
        this.remoteMoveTargets.set(uid, pt);
        hero.cancelRecall();
        break;
      }
      case 'attack': {
        const mode: 'hero' | 'minion' | 'turret' =
          cmd.mode === 'hero' || cmd.mode === 'minion' || cmd.mode === 'turret' ? cmd.mode : 'hero';
        if (Boolean(cmd.holding)) {
          this.remoteHoldAttack.set(uid, mode);
          this.executeHeroAutoAttack(hero, mode);
        } else {
          this.remoteHoldAttack.delete(uid);
        }
        break;
      }
      case 'skill': {
        if (!hero.alive) return;
        if (cmd.slot !== 'Q' && cmd.slot !== 'W' && cmd.slot !== 'E' && cmd.slot !== 'R') return;
        const dir = normalizeWireDir(cmd.dirX, cmd.dirZ, hero.facingYaw);
        const distanceRatio = Math.max(0, Math.min(1, safeNum(cmd.distanceRatio, 1)));
        const isQuickTap = Boolean(cmd.isQuickTap);
        const aim: SkillAimState = {
          slot: cmd.slot,
          dirX: dir.x,
          dirZ: dir.z,
          distanceRatio,
          isQuickTap,
          isCancelling: false,
        };
        const resolved = this.resolveAimTarget(hero, cmd.slot, aim);
        const ok = executeHeroSkill(
          hero,
          {
            slot: cmd.slot,
            dirX: resolved.dirX,
            dirZ: resolved.dirZ,
            targetX: resolved.targetX,
            targetZ: resolved.targetZ,
            targetUnit: resolved.targetUnit,
            isSmartCast: isQuickTap,
          },
          this,
        );
        if (ok) {
          this.pendingNetEvents.push({
            kind: 'ring',
            x: hero.position.x,
            z: hero.position.z,
            r0: 0.35,
            r1: 2.3,
            color: hero.config.skills[cmd.slot].vfxColor,
            dur: 0.32,
          });
        }
        break;
      }
      case 'summoner': {
        if (!hero.alive) return;
        if (cmd.slot !== 'D' && cmd.slot !== 'F') return;
        const dir = normalizeWireDir(cmd.dirX, cmd.dirZ, hero.facingYaw);
        const distanceRatio = Math.max(0, Math.min(1, safeNum(cmd.distanceRatio, 1)));
        this.executeSummonerSpell(hero, cmd.slot, dir.x, dir.z, distanceRatio);
        break;
      }
      case 'upgrade':
        if (cmd.slot !== 'Q' && cmd.slot !== 'W' && cmd.slot !== 'E' && cmd.slot !== 'R') return;
        hero.upgradeSkill(cmd.slot);
        break;
      case 'buy': {
        if (!this.canHeroUseShop(hero)) return;
        if (typeof cmd.itemId !== 'string') return;
        const item = ITEM_BY_ID.get(cmd.itemId);
        if (item) {
          const res = hero.buyItem(item);
          if (res.ok) {
            this.pendingNetEvents.push({
              kind: 'popup',
              x: hero.position.x,
              z: hero.position.z,
              text: `${res.synthesized ? '合成' : '购买'} ${item.name}`,
              style: 'gold',
            });
          }
        }
        break;
      }
      case 'sell':
        if (!Number.isInteger(cmd.slotIndex) || cmd.slotIndex < 0 || cmd.slotIndex >= 6) return;
        if (this.canHeroUseShop(hero)) hero.sellItem(cmd.slotIndex);
        break;
      case 'recall':
        if (hero.alive) {
          this.remoteMoveTargets.delete(uid);
          hero.moveInputX = 0;
          hero.moveInputZ = 0;
          hero.startRecall();
        }
        break;
      case 'ward':
        this.placeHeroWard(hero);
        break;
      case 'lock_target':
        if (cmd.uid !== null && typeof cmd.uid !== 'string') return;
        this.remoteLockTargets.set(uid, cmd.uid);
        break;
      case 'ping': {
        if (cmd.pingKind !== 'attack' && cmd.pingKind !== 'retreat' && cmd.pingKind !== 'omw' && cmd.pingKind !== 'assist') {
          return;
        }
        const px = typeof cmd.x === 'number' && Number.isFinite(cmd.x) ? Math.max(-120, Math.min(120, cmd.x)) : undefined;
        const pz = typeof cmd.z === 'number' && Number.isFinite(cmd.z) ? Math.max(-120, Math.min(120, cmd.z)) : undefined;
        this.triggerHeroPing(hero, cmd.pingKind, px, pz);
        break;
      }
      case 'quick_chat': {
        const clean = String(cmd.text ?? '').trim().slice(0, 36);
        if (clean) this.pushQuickChatMessage(hero.displayName, hero.team, clean);
        break;
      }
      case 'surrender_vote':
        this.processSurrenderVote(hero, Boolean(cmd.accept));
        break;
      case 'enchant': {
        const dir = normalizeWireDir(cmd.dirX, cmd.dirZ, hero.facingYaw);
        this.executeHeroBootEnchant(hero, dir.x, dir.z);
        break;
      }
      case 'summon_herald':
        this.executeHeroSummonHerald(hero);
        break;
      case 'mastery':
        this.executeHeroMasteryEmote(hero);
        break;
    }
  }

  /** Seamlessly mounts or unmounts RiftAIController when a connected friend drops offline / reconnects */
  public setPeerOfflineTakeover(uid: string, offline: boolean, nickname?: string): void {
    if (this.netRole !== 'host') return;
    const hero = this.heroes.find((h) => h.uid === uid);
    if (!hero) return;
    hero.isOfflineBot = offline;
    const label = nickname ?? hero.displayName;
    if (offline) {
      this.remoteHoldAttack.delete(uid);
      this.remoteMoveTargets.delete(uid);
      if (!this.aiControllers.has(uid)) {
        this.aiControllers.set(uid, new RiftAIController(hero.assignedLane));
      }
      this.announce(`${label}（${hero.name}）暂时离线，AI 已自动托管守线`, 'gold');
    } else {
      this.aiControllers.delete(uid);
      hero.moveInputX = 0;
      hero.moveInputZ = 0;
      this.announce(`${label}（${hero.name}）已重新连入战场！`, hero.team);
      if (this.onHostBroadcastState) {
        this.onHostBroadcastState(this.packWorldStatePacket());
      }
    }
  }

  /** Packs compact 20Hz authoritative snapshot for Guest clients */
  public packWorldStatePacket(): WorldStatePacket {
    const q1 = (n: number) => Math.round(n * 10) / 10;
    const q2 = (n: number) => Math.round(n * 100) / 100;

    let blueKills = 0;
    let redKills = 0;
    const heroes: NetHeroState[] = this.heroes.map((h) => {
      if (h.team === 'blue') blueKills += h.kills;
      else redKills += h.kills;
      let buffs = 0;
      if (h.redBuffTimer > 0) buffs |= 1;
      if (h.blueBuffTimer > 0) buffs |= 2;
      if (h.baronBuffTimer > 0) buffs |= 4;
      if (h.inBrush) buffs |= 8;
      if (h.isStealthed()) buffs |= 16;
      if (h.isInStasis()) buffs |= 32;
      if (h.heraldEyeTimer > 0) buffs |= 64;
      if (h.elderBuffTimer > 0) buffs |= 128;
      const reqXp = xpForNextLevel(h.level);
      return {
        uid: h.uid,
        x: q1(h.position.x),
        z: q1(h.position.z),
        yaw: q2(h.facingYaw),
        hp: Math.ceil(h.hp),
        maxHp: h.maxHp,
        shield: h.shield,
        res: Math.floor(h.resource),
        maxRes: h.maxResource,
        lvl: h.level,
        xpRatio: q2(Math.min(1, h.xp / Math.max(1, reqXp))),
        sp: h.skillPoints,
        gold: Math.floor(h.gold),
        cs: h.cs,
        k: h.kills,
        d: h.deaths,
        a: h.assists,
        dmg: h.damageDealtToHeroes,
        taken: h.damageTaken,
        turretDmg: h.turretDamage,
        alive: h.alive,
        respawn: h.alive ? 0 : Math.ceil(h.respawnTimer),
        recalling: h.recalling,
        recallProg: h.recalling ? q2(Math.min(1, h.recallElapsed / h.getRecallDuration())) : 0,
        moving: Math.hypot(h.moveInputX, h.moveInputZ) > 0.08,
        offlineBot: h.isOfflineBot,
        items: [...h.ownedItemIds],
        ranks: [h.skillRanks.Q, h.skillRanks.W, h.skillRanks.E, h.skillRanks.R],
        cds: [q1(h.cooldowns.Q), q1(h.cooldowns.W), q1(h.cooldowns.E), q1(h.cooldowns.R)],
        sumCds: [q1(h.summonerCooldowns.D), q1(h.summonerCooldowns.F)],
        wardCharges: h.wardCharges,
        wardCd: q1(h.wardCooldown),
        enchantCd: q1(h.enchantCooldown),
        buffs,
      };
    });

    const structures: NetUnitCompact[] = [];
    const minions: NetUnitCompact[] = [];
    if (this.battlefield) {
      for (const s of this.battlefield.getAllStructures()) {
        structures.push({
          uid: s.uid,
          team: s.team,
          kind: s.kind === 'nexus' ? 'nexus' : s.kind === 'inhibitor' ? 'inhibitor' : 'turret',
          x: q1(s.position.x),
          z: q1(s.position.z),
          hp: Math.ceil(s.hp),
          maxHp: s.maxHp,
          alive: s.alive,
        });
      }
      for (const m of this.battlefield.minions) {
        if (!m.alive) continue;
        minions.push({
          uid: m.uid,
          team: m.team,
          kind: 'minion',
          x: q1(m.position.x),
          z: q1(m.position.z),
          hp: Math.ceil(m.hp),
          maxHp: m.maxHp,
          alive: true,
        });
      }
    }

    const monsters: NetUnitCompact[] = this.jungle.monsters.map((m) => ({
      uid: m.uid,
      team: 'red',
      kind: 'monster',
      x: q1(m.position.x),
      z: q1(m.position.z),
      hp: Math.ceil(m.hp),
      maxHp: m.maxHp,
      alive: m.alive,
      subKind: m.campKind,
      respawn: m.alive ? 0 : Math.ceil(m.respawnTimer),
    }));

    const wards: NetUnitCompact[] = this.jungle.wards.map((w) => ({
      uid: w.id,
      team: w.team,
      kind: 'ward',
      x: q1(w.position.x),
      z: q1(w.position.z),
      hp: 3,
      maxHp: 3,
      alive: true,
    }));

    const events = this.pendingNetEvents.splice(0, 40);

    return {
      seq: ++this.netSeq,
      elapsedSec: q1(this.elapsedSec),
      blueKills,
      redKills,
      blueDragons: this.blueDragons,
      redDragons: this.redDragons,
      winner: this.winner,
      surrenderVote: this.surrenderVote ? { ...this.surrenderVote } : null,
      heroes,
      structures,
      minions,
      monsters,
      wards,
      events,
    };
  }

  /** Guest applies incoming authoritative Host snapshot and replays VFX/SFX/Chat events */
  public applyRemoteWorldSnapshot(packet: WorldStatePacket): void {
    if (this.netRole !== 'guest' || !this.running) return;
    if (!packet || typeof packet !== 'object') return;
    const safeNum = (v: unknown, fb = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
    const safeInt = (v: unknown, fb = 0, min = 0): number => Math.max(min, Math.trunc(safeNum(v, fb)));
    const safeTeam = (v: unknown): Team => (v === 'red' ? 'red' : 'blue');

    this.elapsedSec = Math.max(0, safeNum(packet.elapsedSec, this.elapsedSec));
    this.blueDragons = safeInt(packet.blueDragons, 0, 0);
    this.redDragons = safeInt(packet.redDragons, 0, 0);
    const rawSv = packet.surrenderVote;
    this.surrenderVote =
      rawSv && typeof rawSv === 'object' && Boolean(rawSv.active)
        ? {
            active: true,
            team: safeTeam(rawSv.team),
            yesCount: safeInt(rawSv.yesCount, 0, 0),
            noCount: safeInt(rawSv.noCount, 0, 0),
            needed: safeInt(rawSv.needed, 1, 1),
            remainingSec: Math.max(0, safeNum(rawSv.remainingSec, 0)),
            localVoted: Boolean(rawSv.localVoted),
          }
        : null;

    // 1. Sync all heroes
    if (Array.isArray(packet.heroes)) {
      for (const nh of packet.heroes) {
        if (!nh || typeof nh !== 'object') continue;
        const h = this.heroes.find((x) => x.uid === nh.uid);
        if (!h) continue;
        const wasAlive = h.alive;
        h.alive = Boolean(nh.alive);
        const nhMaxHp = Math.max(1, safeNum(nh.maxHp, h.maxHp));
        h.hp = Math.max(0, Math.min(nhMaxHp, safeNum(nh.hp, h.hp)));
        h.maxHp = nhMaxHp;
        h.shield = Math.max(0, safeNum(nh.shield, 0));
        const nhMaxRes = Math.max(0, safeNum(nh.maxRes, h.maxResource));
        h.resource = Math.max(0, safeNum(nh.res, h.resource));
        h.maxResource = nhMaxRes;
        const nhLvl = Math.min(18, safeInt(nh.lvl, h.level, 1));
        h.level = nhLvl;
        const xpRatio = Math.max(0, Math.min(1, safeNum(nh.xpRatio, 0)));
        h.xp = xpRatio * xpForNextLevel(nhLvl);
        h.skillPoints = safeInt(nh.sp, 0, 0);
        h.gold = safeInt(nh.gold, 0, 0);
        h.cs = safeInt(nh.cs, 0, 0);
        h.kills = safeInt(nh.k, 0, 0);
        h.deaths = safeInt(nh.d, 0, 0);
        h.assists = safeInt(nh.a, 0, 0);
        h.damageDealtToHeroes = safeInt(nh.dmg, 0, 0);
        h.damageTaken = safeInt(nh.taken, 0, 0);
        h.turretDamage = safeInt(nh.turretDmg, 0, 0);
        h.respawnTimer = Math.max(0, safeNum(nh.respawn, 0));
        h.recalling = Boolean(nh.recalling);
        const recallProg = Math.max(0, Math.min(1, safeNum(nh.recallProg, 0)));
        h.recallElapsed = recallProg * h.getRecallDuration();
        h.isOfflineBot = Boolean(nh.offlineBot);
        const safeItems = Array.isArray(nh.items)
          ? nh.items.filter((id): id is string => typeof id === 'string' && ITEM_BY_ID.has(id)).slice(0, 6)
          : h.ownedItemIds;
        const itemsChanged =
          h.ownedItemIds.length !== safeItems.length || safeItems.some((id, idx) => h.ownedItemIds[idx] !== id);
        if (itemsChanged) {
          h.ownedItemIds = [...safeItems];
          h.recomputeStats(false);
        }
        const ranks = Array.isArray(nh.ranks) ? nh.ranks : [];
        h.skillRanks = {
          Q: safeInt(ranks[0], h.skillRanks.Q, 0),
          W: safeInt(ranks[1], h.skillRanks.W, 0),
          E: safeInt(ranks[2], h.skillRanks.E, 0),
          R: safeInt(ranks[3], h.skillRanks.R, 0),
        };
        const cds = Array.isArray(nh.cds) ? nh.cds : [];
        h.cooldowns = {
          Q: Math.max(0, safeNum(cds[0], 0)),
          W: Math.max(0, safeNum(cds[1], 0)),
          E: Math.max(0, safeNum(cds[2], 0)),
          R: Math.max(0, safeNum(cds[3], 0)),
        };
        const sumCds = Array.isArray(nh.sumCds) ? nh.sumCds : [];
        h.summonerCooldowns = {
          D: Math.max(0, safeNum(sumCds[0], 0)),
          F: Math.max(0, safeNum(sumCds[1], 0)),
        };
        h.wardCharges = safeInt(nh.wardCharges, 0, 0);
        h.wardCooldown = Math.max(0, safeNum(nh.wardCd, 0));
        h.enchantCooldown = Math.max(0, safeNum(nh.enchantCd, 0));
        const buffs = safeInt(nh.buffs, 0, 0);
        h.redBuffTimer = buffs & 1 ? 10 : 0;
        h.blueBuffTimer = buffs & 2 ? 10 : 0;
        h.baronBuffTimer = buffs & 4 ? 10 : 0;
        h.inBrush = Boolean(buffs & 8);
        h.heraldEyeTimer = buffs & 64 ? Math.max(10, h.heraldEyeTimer) : 0;
        h.elderBuffTimer = buffs & 128 ? Math.max(10, h.elderBuffTimer) : 0;
        if (buffs & 32) {
          h.stasisTimer = Math.max(h.stasisTimer, 0.45);
        } else if (h.stasisTimer > 0) {
          h.stasisTimer = 0;
          h.clearStasisVisual();
        }
        if (this.currentTheme === 'mid') {
          h.inBrushIndex = getRiftBrushIndex(h.position);
        }
        const nhX = safeNum(nh.x, h.position.x);
        const nhZ = safeNum(nh.z, h.position.z);
        const nhYaw = safeNum(nh.yaw, h.root.rotation.y);
        if (wasAlive && !h.alive) {
          const wasVisible = h.team === this.localTeam || !h.fogHidden;
          h.startDeathVisualOnly(wasVisible);
          this.visionDirty = true;
        } else if (!wasAlive && h.alive) {
          h.resetDeathVisualOnly();
          h.position.set(nhX, 0, nhZ);
          h.root.position.set(nhX, 0, nhZ);
          if (h === this.playerHero) {
            this.renderEngine.clearCameraPeek();
          }
        }
        this.guestHeroTargets.set(h.uid, { x: nhX, z: nhZ, yaw: nhYaw, moving: Boolean(nh.moving) });
      }
    }

    // 2. Sync structures (turrets/inhibitors/nexuses) including official destroyed crater ruins
    if (this.battlefield && Array.isArray(packet.structures)) {
      const structs = this.battlefield.getAllStructures();
      for (const ns of packet.structures) {
        if (!ns || typeof ns !== 'object') continue;
        const s = structs.find((x) => x.uid === ns.uid);
        if (!s) continue;
        s.maxHp = Math.max(1, safeNum(ns.maxHp, s.maxHp));
        s.hp = Math.max(0, Math.min(s.maxHp, safeNum(ns.hp, s.hp)));
        const nsAlive = Boolean(ns.alive);
        if (s.alive !== nsAlive) {
          s.alive = nsAlive;
          if (s instanceof CoreStructureEntity) {
            s.syncVisualStateFromAlive();
          } else {
            s.root.visible = nsAlive;
          }
        }
      }
    }

    // 3. Sync Jungle Monsters (including live respawn countdowns for Guest minimap timers!)
    if (Array.isArray(packet.monsters)) {
      for (const nm of packet.monsters) {
        if (!nm || typeof nm !== 'object') continue;
        const m = this.jungle.monsters.find((x) => x.uid === nm.uid);
        if (!m) continue;
        const nmX = safeNum(nm.x, m.position.x);
        const nmZ = safeNum(nm.z, m.position.z);
        m.position.set(nmX, 0, nmZ);
        const mRoot = m.getRootObject();
        mRoot.position.set(nmX, 0, nmZ);
        m.maxHp = Math.max(1, safeNum(nm.maxHp, m.maxHp));
        m.hp = Math.max(0, Math.min(m.maxHp, safeNum(nm.hp, m.hp)));
        const nmAlive = Boolean(nm.alive);
        m.alive = nmAlive;
        if (typeof nm.respawn === 'number' && Number.isFinite(nm.respawn)) {
          m.respawnTimer = nmAlive ? 0 : Math.max(0, nm.respawn);
        }
        mRoot.visible = nmAlive;
      }
    }

    // 4. Sync official Riot 3D GLB Guest minions + minimap cache
    if (this.guestMinionGroup && Array.isArray(packet.minions)) {
      const seenMinions = new Set<string>();
      for (const nm of packet.minions) {
        if (!nm || typeof nm !== 'object' || typeof nm.uid !== 'string' || !nm.uid) continue;
        const nmTeam = safeTeam(nm.team);
        const nmX = safeNum(nm.x, 0);
        const nmZ = safeNum(nm.z, 0);
        const nmMaxHp = Math.max(1, safeNum(nm.maxHp, 400));
        const nmHp = Math.max(0, Math.min(nmMaxHp, safeNum(nm.hp, nmMaxHp)));
        seenMinions.add(nm.uid);
        let entry = this.guestMinionPool.get(nm.uid);
        if (!entry) {
          const mKind = nmMaxHp >= 650 ? 'siege' : nmMaxHp < 380 ? 'caster' : 'melee';
          const vis = worldModelBank.createMinionVisual(nmTeam, mKind);
          const g = vis.root;
          g.position.set(nmX, 0, nmZ);
          this.guestMinionGroup.add(g);
          entry = { group: g, tx: nmX, tz: nmZ, team: nmTeam, hp: nmHp, maxHp: nmMaxHp };
          this.guestMinionPool.set(nm.uid, entry);
        } else {
          entry.tx = nmX;
          entry.tz = nmZ;
          entry.hp = nmHp;
          entry.maxHp = nmMaxHp;
        }
        entry.group.visible = true;
      }
      for (const [uid, entry] of this.guestMinionPool.entries()) {
        if (!seenMinions.has(uid)) {
          this.guestMinionGroup.remove(entry.group);
          disposeObject3D(entry.group);
          this.guestMinionPool.delete(uid);
        }
      }
    }

    // 5. Replay reliable gameplay events (rings, popups, announcements, SFX, ban VO, pings, quick chats)
    if (Array.isArray(packet.events)) {
      for (const ev of packet.events) {
        if (!ev || typeof ev !== 'object') continue;
        if (ev.kind === 'announce') {
          const safeTone: 'gold' | 'blue' | 'red' = ev.tone === 'blue' || ev.tone === 'red' ? ev.tone : 'gold';
          this.callbacks.onAnnounce(
            String(ev.text ?? ''),
            safeTone,
            typeof ev.iconPath === 'string' ? ev.iconPath : undefined,
          );
        } else if (ev.kind === 'sfx') {
          const pos =
            typeof ev.x === 'number' && Number.isFinite(ev.x) && typeof ev.z === 'number' && Number.isFinite(ev.z)
              ? new THREE.Vector3(ev.x, 0, ev.z)
              : undefined;
          if (typeof ev.sfx === 'string') {
            this.playSfx(ev.sfx as SfxName, undefined, pos);
          }
        } else if (ev.kind === 'monster_sfx') {
          const pos =
            typeof ev.x === 'number' && Number.isFinite(ev.x) && typeof ev.z === 'number' && Number.isFinite(ev.z)
              ? new THREE.Vector3(ev.x, 0, ev.z)
              : undefined;
          if (typeof ev.campKind === 'string' && typeof ev.event === 'string') {
            this.playMonsterSfx(
              ev.campKind as import('../types/game').JungleCampKind,
              ev.event as import('../assets/AudioManager').MonsterSfxEvent,
              pos,
            );
          }
        } else if (ev.kind === 'vo_ban') {
          if (getHeroConfig(ev.heroId)) {
            audioManager.playHeroCombatVo(ev.heroId, 'death');
          }
        } else if (ev.kind === 'ring') {
          this.vfx.spawnRing(
            new THREE.Vector3(safeNum(ev.x, 0), 0, safeNum(ev.z, 0)),
            Math.max(0.05, safeNum(ev.r0, 0.5)),
            Math.max(0.1, safeNum(ev.r1, 2)),
            safeInt(ev.color, 0xffffff, 0),
            Math.max(0.05, Math.min(10, safeNum(ev.dur, 0.5))),
          );
        } else if (ev.kind === 'popup') {
          const isCritStyle = (ev.style as string) === 'crit';
          const safeStyle: 'physical' | 'magic' | 'true' | 'heal' | 'gold' | 'status' =
            ev.style === 'physical' ||
            ev.style === 'magic' ||
            ev.style === 'true' ||
            ev.style === 'heal' ||
            ev.style === 'gold' ||
            ev.style === 'status'
              ? ev.style
              : isCritStyle
                ? 'physical'
                : 'status';
          this.vfx.spawnPopup(
            new THREE.Vector3(safeNum(ev.x, 0), 0, safeNum(ev.z, 0)),
            String(ev.text ?? ''),
            safeStyle,
            isCritStyle,
          );
        } else if (ev.kind === 'ping' && ev.team === this.localTeam) {
          const safePingKind: PingKind =
            ev.pingKind === 'attack' || ev.pingKind === 'retreat' || ev.pingKind === 'omw' || ev.pingKind === 'assist'
              ? ev.pingKind
              : 'attack';
          const px = safeNum(ev.x, 0);
          const pz = safeNum(ev.z, 0);
          const colorByKind: Record<PingKind, number> = { attack: 0xef4444, retreat: 0xfacc15, omw: 0x38bdf8, assist: 0x22c55e };
          this.vfx.spawnRing(new THREE.Vector3(px, 0, pz), 0.5, 4.8, colorByKind[safePingKind], 0.85, './assets/vfx/common/ring.webp');
          this.pingRipples.push({ id: this.pingSeq++, kind: safePingKind, x: px, z: pz, age: 0, duration: 3.2 });
          this.playSfx(this.pingKindToSfx(safePingKind), undefined, new THREE.Vector3(px, 0, pz));
        } else if (ev.kind === 'chat' && ev.msg && typeof ev.msg === 'object') {
          const chatId = safeInt(ev.msg.id, 0, 0);
          if (!this.quickChats.some((c) => c.id === chatId)) {
            this.quickChats.push({
              id: chatId,
              senderName: String(ev.msg.senderName ?? ''),
              team: safeTeam(ev.msg.team),
              text: String(ev.msg.text ?? ''),
              timestamp: safeNum(ev.msg.timestamp, Date.now()),
            });
            if (this.quickChats.length > 5) this.quickChats.shift();
            this.playSfx('ping_alert');
          }
        } else if (ev.kind === 'nexus_explode' && !this.winner) {
          const safeWin: Team | null = ev.winner === 'blue' || ev.winner === 'red' ? ev.winner : null;
          if (safeWin) {
            this.winner = safeWin;
            this.startNexusExplosionSequence(safeWin, new THREE.Vector3(safeNum(ev.x, 0), 0, safeNum(ev.z, 0)));
          }
        }
      }
    }

    // 6. Trigger 4.2s Nexus Explosion Cinematic if Host announced winner without prior event
    const safePacketWinner: Team | null = packet.winner === 'blue' || packet.winner === 'red' ? packet.winner : null;
    if (safePacketWinner && !this.winner) {
      this.winner = safePacketWinner;
      this.startNexusExplosionSequence(safePacketWinner);
    }
  }

  private buildHudSnapshot(): HudSnapshot {
    const p = this.playerHero!;
    const viewerTeam = this.localTeam;
    const e = this.enemyHero ?? this.heroes.find((h) => h.team !== viewerTeam) ?? p;
    const reqXp = xpForNextLevel(p.level);

    let blueKills = 0;
    let redKills = 0;
    const scoreboard: ScoreboardEntry[] = [];
    const minimapUnits: MinimapUnitDot[] = [];
    const nearbyEnemyPortraits: LockedTargetPortrait[] = [];

    for (let i = 0; i < this.heroes.length; i++) {
      const h = this.heroes[i];
      if (h.team === 'blue') blueKills += h.kills;
      else redKills += h.kills;

      const kdaScore = (h.kills * 3 + h.assists * 1.8) / Math.max(1, h.deaths + 1);
      const scoreRating = Number(
        Math.min(16, Math.max(3.5, 5.2 + kdaScore * 1.15 + h.damageDealtToHeroes / 4500 + h.turretDamage / 2500 + h.cs * 0.025)).toFixed(1),
      );

      scoreboard.push({
        uid: h.uid,
        displayName: h.displayName,
        heroId: h.config.id,
        team: h.team,
        lane: h.assignedLane,
        role: h.role,
        isPlayer: h.uid === p.uid,
        isHuman: h.isHuman,
        isOfflineBot: h.isOfflineBot,
        level: h.level,
        kills: h.kills,
        deaths: h.deaths,
        assists: h.assists,
        cs: h.cs,
        gold: Math.floor(h.gold),
        damageDealt: h.damageDealtToHeroes,
        damageTaken: h.damageTaken,
        turretDamage: h.turretDamage,
        alive: h.alive,
        ownedItemIds: [...h.ownedItemIds],
        secondarySummoner: h.summonerSpells.D,
        scoreRating,
      });

      if (h.alive) {
        const visibleToViewer = h.team === viewerTeam || !h.fogHidden;
        if (visibleToViewer) {
          minimapUnits.push({
            x: h.position.x,
            z: h.position.z,
            team: h.team,
            kind: 'hero',
            isPlayer: h.uid === p.uid,
            heroId: h.config.id,
          });
        }

        // Wild Rift Portrait Lock wheel: show up to 4 visible enemy champions within 14.5 units
        if (
          h.team !== viewerTeam &&
          visibleToViewer &&
          !h.isStealthed() &&
          h.position.distanceTo(p.position) <= 14.5
        ) {
          nearbyEnemyPortraits.push({
            uid: h.uid,
            heroId: h.config.id,
            name: h.name,
            hpRatio: Math.max(0, Math.min(1, h.hp / Math.max(1, h.maxHp))),
            locked: this.lockedTargetUid === h.uid,
          });
        }
      } else {
        minimapUnits.push({
          x: h.position.x,
          z: h.position.z,
          team: h.team,
          kind: 'hero',
          isPlayer: h.uid === p.uid,
          heroId: h.config.id,
          dead: true,
        });
      }
    }

    // Assign Wild Rift MVP (highest rating on winning team) & SVP (highest rating on losing team)
    const winTeam: Team = this.winner ?? (blueKills >= redKills ? 'blue' : 'red');
    const loseTeam: Team = winTeam === 'blue' ? 'red' : 'blue';
    const topWin = scoreboard
      .filter((s) => s.team === winTeam)
      .sort((a, b) => (b.scoreRating ?? 0) - (a.scoreRating ?? 0))[0];
    const topLose = scoreboard
      .filter((s) => s.team === loseTeam)
      .sort((a, b) => (b.scoreRating ?? 0) - (a.scoreRating ?? 0))[0];
    if (topWin) topWin.mvpBadge = 'MVP';
    if (topLose) topLose.mvpBadge = 'SVP';

    nearbyEnemyPortraits.sort((a, b) => a.hpRatio - b.hpRatio);
    if (nearbyEnemyPortraits.length > 4) nearbyEnemyPortraits.length = 4;

    if (this.battlefield) {
      for (const t of this.battlefield.turrets) {
        if (t.alive) {
          minimapUnits.push({ x: t.position.x, z: t.position.z, team: t.team, kind: 'turret' });
        }
      }
      for (const c of this.battlefield.coreStructures) {
        if (c.alive) {
          minimapUnits.push({
            x: c.position.x,
            z: c.position.z,
            team: c.team,
            kind: c.kind === 'nexus' ? 'nexus' : 'inhibitor',
          });
        }
      }
      for (const m of this.battlefield.minions) {
        if (m.alive && (m.team === viewerTeam || !m.fogHidden)) {
          minimapUnits.push({ x: m.position.x, z: m.position.z, team: m.team, kind: 'minion' });
        }
      }
      if (this.netRole === 'guest') {
        for (const mp of this.guestMinionPool.values()) {
          minimapUnits.push({ x: mp.group.position.x, z: mp.group.position.z, team: mp.team, kind: 'minion' });
        }
      }
    }

    this.jungle.collectMinimapDots(minimapUnits);

    const passiveReady =
      (p.config.id === 'annie' && p.anniePassiveStacks >= 4) ||
      (p.config.id === 'darius' && p.dariusNoxianMightTimer > 0) ||
      (p.config.id === 'yasuo' && p.yasuoQStacks >= 2);
    const canShop = this.canPlayerUseShop();
    const camFocus = this.renderEngine.getCameraFocus();

    const allyMonitors = this.heroes
      .filter((h) => h.team === viewerTeam && h.uid !== p.uid)
      .slice(0, 4)
      .map((h) => ({
        uid: h.uid,
        heroId: h.config.id,
        hpRatio: Math.max(0, Math.min(1, h.hp / Math.max(1, h.maxHp))),
        ultReady: h.skillRanks.R > 0 && h.cooldowns.R <= 0.15,
        alive: h.alive,
        respawnSec: h.alive ? 0 : Math.ceil(h.respawnTimer),
      }));

    let focusEnemy: HeroEntity | null = null;
    if (this.lockedTargetUid) {
      const explicit = this.heroes.find((h) => h.uid === this.lockedTargetUid && h.alive && !h.fogHidden && !h.isStealthed());
      if (explicit) focusEnemy = explicit;
    }
    if (!focusEnemy) {
      let bestDist = 16.0;
      for (const h of this.heroes) {
        if (h.team === viewerTeam || !h.alive || h.fogHidden || h.isStealthed()) continue;
        const d = h.position.distanceTo(p.position);
        if (d < bestDist) {
          bestDist = d;
          focusEnemy = h;
        }
      }
    }
    const lockedTargetInfo = focusEnemy
      ? {
          uid: focusEnemy.uid,
          name: focusEnemy.name,
          heroId: focusEnemy.config.id,
          level: focusEnemy.level,
          hp: Math.ceil(focusEnemy.hp),
          maxHp: Math.ceil(focusEnemy.maxHp),
          shield: Math.ceil(focusEnemy.shield),
        }
      : null;

    const activeEnchant = p.getActiveEnchantItem();
    const enchantHud = activeEnchant?.enchantId
      ? {
          id: activeEnchant.enchantId,
          name: activeEnchant.enchantName ?? activeEnchant.name,
          iconPath: activeEnchant.localIconPath,
          cooldownRemaining: p.enchantCooldown,
          cooldownTotal: activeEnchant.enchantCooldownSec ?? 45,
          canCast: p.alive && !p.isInStasis() && p.enchantCooldown <= 0.05 && (activeEnchant.enchantId === 'quicksilver' || !p.isStunned()),
        }
      : null;

    let deathRecap: HudSnapshot['deathRecap'] = null;
    if (!p.alive && p.recentDamageLog.length > 0) {
      const bySource = new Map<
        string,
        { name: string; heroId?: HeroId; physical: number; magic: number; trueDmg: number; total: number }
      >();
      let physTotal = 0;
      let magTotal = 0;
      let trueTotal = 0;
      for (const entry of p.recentDamageLog) {
        let agg = bySource.get(entry.sourceUid);
        if (!agg) {
          agg = { name: entry.sourceName, heroId: entry.sourceHeroId, physical: 0, magic: 0, trueDmg: 0, total: 0 };
          bySource.set(entry.sourceUid, agg);
        }
        if (entry.type === 'physical') {
          agg.physical += entry.amount;
          physTotal += entry.amount;
        } else if (entry.type === 'magic') {
          agg.magic += entry.amount;
          magTotal += entry.amount;
        } else {
          agg.trueDmg += entry.amount;
          trueTotal += entry.amount;
        }
        agg.total += entry.amount;
      }
      const totalDamage = Math.max(1, physTotal + magTotal + trueTotal);
      const sources = Array.from(bySource.values())
        .sort((a, b) => b.total - a.total)
        .slice(0, 4);
      deathRecap = {
        totalDamage,
        physicalPct: Math.round((physTotal / totalDamage) * 100),
        magicPct: Math.round((magTotal / totalDamage) * 100),
        truePct: Math.max(0, 100 - Math.round((physTotal / totalDamage) * 100) - Math.round((magTotal / totalDamage) * 100)),
        killerName: p.lastKillerName || sources[0]?.name || '敌方英雄',
        sources,
      };
    }

    const castWindup =
      p.castWindupTimer > 0 && p.castWindupTotal > 0.05
        ? {
            label: p.castWindupLabel || '施法中',
            progress: Math.max(0, Math.min(1, 1 - p.castWindupTimer / p.castWindupTotal)),
          }
        : null;

    // Wild Rift 1:1 Official Square Status Icon Tray (Passive + Keystone Rune + Core Items + Active Jungle/Epic/Brush Buffs)
    const statusIcons: NonNullable<HudSnapshot['statusIcons']> = [];
    // 1. Champion Passive icon (with live stack counter for stack-based passives)
    let passiveBadge: string | undefined;
    if (p.config.id === 'yasuo' && p.yasuoQStacks > 0) passiveBadge = `${p.yasuoQStacks}`;
    else if (p.config.id === 'annie' && p.anniePassiveStacks > 0) passiveBadge = p.anniePassiveStacks >= 4 ? '晕' : `${p.anniePassiveStacks}`;
    else if (p.config.id === 'darius' && p.dariusNoxianMightTimer > 0) passiveBadge = `${Math.ceil(p.dariusNoxianMightTimer)}`;
    statusIcons.push({
      id: `passive_${p.config.id}`,
      kind: 'passive',
      iconPath: getPassiveIconCandidates(p.config, passiveReady)[0] ?? `./assets/ui/passives/${p.config.id}_passive.png`,
      badgeText: passiveBadge,
      accent: passiveReady ? 'gold' : undefined,
      title: `被动 · ${p.config.passive.name}`,
      desc: p.config.passive.desc,
    });

    // 2. Keystone Rune square icon (Conqueror / Electrocute / Lethal Tempo / Grasp with live stacks or CD)
    const ksCfg = KEYSTONE_BY_ID[p.keystoneId];
    if (ksCfg) {
      let ksBadge: string | undefined;
      let ksCdRatio = 0;
      if (p.keystoneId === 'conqueror' && p.conquerorStacks > 0) {
        ksBadge = `${p.conquerorStacks}`;
      } else if (p.keystoneId === 'lethal_tempo' && p.lethalStacks > 0) {
        ksBadge = `${p.lethalStacks}`;
      } else if (p.keystoneId === 'electrocute') {
        if (p.electrocuteCd > 0.1) {
          ksBadge = `${Math.ceil(p.electrocuteCd)}`;
          ksCdRatio = Math.min(1, p.electrocuteCd / 16);
        } else if (p.electrocuteHits > 0) {
          ksBadge = `${p.electrocuteHits}`;
        }
      } else if (p.keystoneId === 'grasp') {
        if (p.graspCd > 0.1) {
          ksBadge = `${Math.ceil(p.graspCd)}`;
          ksCdRatio = Math.min(1, p.graspCd / 4);
        } else if (p.graspBonusHp > 0) {
          ksBadge = `${Math.round(p.graspBonusHp)}`;
        }
      }
      statusIcons.push({
        id: `keystone_${ksCfg.id}`,
        kind: 'keystone',
        iconPath: ksCfg.iconPath,
        badgeText: ksBadge,
        cooldownRatio: ksCdRatio > 0 ? ksCdRatio : undefined,
        accent: 'rune',
        title: `基石符文 · ${ksCfg.name}`,
        desc: ksCfg.desc,
      });
    }

    // 3. Up to 2 highest-tier Owned Core Item / Active Enchantment effect square icons
    if (p.ownedItemIds.length > 0) {
      const seenItem = new Set<string>();
      const rankedItems = p.ownedItemIds
        .map((id) => ITEM_BY_ID.get(id))
        .filter((it): it is NonNullable<typeof it> => Boolean(it))
        .sort((a, b) => (b.enchantId ? 1 : 0) - (a.enchantId ? 1 : 0) || b.tier - a.tier || b.cost - a.cost);
      let shownItems = 0;
      for (const it of rankedItems) {
        if (seenItem.has(it.id)) continue;
        seenItem.add(it.id);
        const isEnc = Boolean(it.enchantId);
        const encCd = isEnc && p.enchantCooldown > 0.1 ? Math.ceil(p.enchantCooldown) : 0;
        statusIcons.push({
          id: `item_${it.id}`,
          kind: 'item',
          iconPath: it.localIconPath,
          badgeText: encCd > 0 ? `${encCd}` : undefined,
          cooldownRatio: isEnc && encCd > 0 ? Math.min(1, p.enchantCooldown / (it.enchantCooldownSec ?? 45)) : undefined,
          accent: isEnc ? 'gold' : undefined,
          title: `装备效果 · ${it.name}`,
          desc: it.shortStats,
        });
        shownItems++;
        if (shownItems >= 2) break;
      }
    }

    // 4. Active Jungle / Dragon / Elder / Baron / Brush Buff square icons
    if (p.elderBuffTimer > 0) {
      statusIcons.push({
        id: 'buff_elder',
        kind: 'buff',
        iconPath: './assets/ui/buffs/dragon_elder.png',
        badgeText: `${Math.ceil(p.elderBuffTimer)}`,
        accent: 'elder',
        title: '远古龙威',
        desc: '攻击附带真伤灼烧，敌方生命值低于 15% 时直接处决。',
      });
    }
    const ownSoul = viewerTeam === 'red' ? this.redSoul : this.blueSoul;
    const ownElems = viewerTeam === 'red' ? this.redDragonElements : this.blueDragonElements;
    if (ownSoul) {
      statusIcons.push({
        id: `buff_soul_${ownSoul}`,
        kind: 'buff',
        iconPath: `./assets/ui/buffs/dragon_${ownSoul}.png`,
        badgeText: '魂',
        accent: 'dragon',
        title: ownSoul === 'infernal' ? '炼狱龙魂' : ownSoul === 'mountain' ? '山脉龙魂' : ownSoul === 'ocean' ? '海洋龙魂' : '冰霜龙魂',
        desc: '全队已获得永久元素龙魂强化效果。',
      });
    } else if (ownElems.length > 0) {
      const latest = ownElems[ownElems.length - 1];
      statusIcons.push({
        id: `buff_dragon_${latest}`,
        kind: 'buff',
        iconPath: `./assets/ui/buffs/dragon_${latest}.png`,
        badgeText: `${ownElems.length}`,
        accent: 'dragon',
        title: `元素亚龙 ×${ownElems.length}`,
        desc: '累计击杀 3 条元素亚龙即可觉醒全队永久龙魂！',
      });
    }
    if (p.baronBuffTimer > 0) {
      statusIcons.push({
        id: 'buff_baron',
        kind: 'buff',
        iconPath: './assets/ui/buffs/baron.png',
        badgeText: `${Math.ceil(p.baronBuffTimer)}`,
        accent: 'baron',
        title: '男爵之手',
        desc: '大幅提升攻击力、法强、快速回城并强化周围己方小兵。',
      });
    }
    if (p.redBuffTimer > 0) {
      statusIcons.push({
        id: 'buff_red',
        kind: 'buff',
        iconPath: './assets/ui/buffs/red.png',
        badgeText: `${Math.ceil(p.redBuffTimer)}`,
        accent: 'red',
        title: '绯红印记 (红Buff)',
        desc: '普攻附带持续真伤灼烧与减速，脱战持续回复生命。',
      });
    }
    if (p.blueBuffTimer > 0) {
      statusIcons.push({
        id: 'buff_blue',
        kind: 'buff',
        iconPath: './assets/ui/buffs/blue.png',
        badgeText: `${Math.ceil(p.blueBuffTimer)}`,
        accent: 'blue',
        title: '苍蓝雕纹 (蓝Buff)',
        desc: '大幅加速法力回复并额外提供 20 技能急速。',
      });
    }
    if (p.inBrush) {
      statusIcons.push({
        id: 'buff_brush',
        kind: 'buff',
        iconPath: './assets/world/map/sr_brush_tuft.webp',
        badgeText: '隐',
        accent: 'brush',
        title: '草丛隐匿',
        desc: '敌方未插眼或未进入草丛时无法发现你的位置。',
      });
    }

    return {
      elapsedSec: this.elapsedSec,
      blueKills,
      redKills,
      blueDragons: this.blueDragons,
      redDragons: this.redDragons,
      localTeam: viewerTeam,
      playerKills: p.kills,
      playerDeaths: p.deaths,
      playerAssists: p.assists,
      cs: p.cs,
      gold: Math.floor(p.gold),
      level: p.level,
      xpRatio: Math.min(1, p.xp / Math.max(1, reqXp)),
      skillPoints: p.skillPoints,
      hp: Math.ceil(p.hp),
      maxHp: p.maxHp,
      shield: p.shield,
      resource: Math.floor(p.resource),
      maxResource: p.maxResource,
      resourceType: p.config.stats.resourceType,
      ad: p.getAttackDamage(),
      ap: p.getAbilityPower(),
      moveSpeed: Math.round(p.getMoveSpeed() * 62),
      armor: p.armor,
      critChance: p.getCritChance(),
      abilityHaste: p.getAbilityHaste(),
      lifesteal: p.getLifesteal(),
      canUseShop: canShop,
      hasRedBuff: p.redBuffTimer > 0,
      hasBlueBuff: p.blueBuffTimer > 0,
      hasBaronBuff: p.baronBuffTimer > 0,
      hasElderBuff: p.elderBuffTimer > 0,
      hasHeraldEye: p.heraldEyeTimer > 0,
      heraldEyeRemaining: Math.ceil(p.heraldEyeTimer),
      inStealthBrush: p.inBrush,
      enchant: enchantHud,
      castWindup,
      nextDragonElement: this.currentDragonElement,
      blueDragonElements: [...this.blueDragonElements],
      redDragonElements: [...this.redDragonElements],
      blueSoul: this.blueSoul,
      redSoul: this.redSoul,
      deathRecap,
      wardCharges: p.wardCharges,
      wardCooldownRemaining: p.wardCooldown,
      wardCooldownTotal: WARD_COOLDOWN_SEC,
      recalling: p.recalling,
      recallProgress: p.recalling ? Math.min(1, p.recallElapsed / p.getRecallDuration()) : 0,
      respawnRemaining: p.alive ? 0 : Math.ceil(p.respawnTimer),
      playerHeroId: p.config.id,
      enemyHeroId: e.config.id,
      playerLane: this.playerLane,
      playerRole: this.playerRole,
      laneGuideActive: this.laneGuideActive,
      laneGuideWaypoints: this.laneGuideActive ? this.laneGuidePath.map((v) => ({ x: v.x, z: v.z })) : [],
      theme: this.currentTheme,
      passiveReady,
      skills: {
        Q: p.buildSkillHudState('Q', this),
        W: p.buildSkillHudState('W', this),
        E: p.buildSkillHudState('E', this),
        R: p.buildSkillHudState('R', this),
      },
      summoners: {
        D: p.buildSummonerHudState('D'),
        F: p.buildSummonerHudState('F'),
      },
      ownedItemIds: [...p.ownedItemIds],
      recommendedItemIds: getRecommendedNextItems(p.config.id, p.ownedItemIds, p.gold),
      lockedTargetUid: this.lockedTargetUid,
      nearbyEnemyPortraits,
      minimapUnits,
      visionSources: this.cachedVisionCircles,
      minimapPings: this.pingRipples,
      cameraFocus: camFocus,
      scoreboard,
      fps: Math.round(this.fpsSmoothed),
      quality: this.renderEngine.getQuality(),
      winner: this.winner,
      isMultiplayer: this.netRole !== 'offline',
      netPingMs: this.netPingMs,
      quickChats: [...this.quickChats],
      surrenderVote: this.surrenderVote ? { ...this.surrenderVote } : null,
      allyMonitors,
      lockedTargetInfo,
      keystoneId: p.keystoneId,
      smiteDamage: getSmiteMonsterDamage(p.level),
      statusIcons,
    };
  }

  public verifyV220Showcase(mode: 'herald_pit' | 'herald_summon' | 'zhonya_crit'): Record<string, unknown> {
    if (!this.playerHero) return { ok: false };
    const p = this.playerHero;
    if (mode === 'herald_pit') {
      if (this.elapsedSec < 34) this.elapsedSec = 34;
      const herald = this.jungle.monsters.find((m) => m.campKind === 'herald');
      const pos = herald ? herald.position.clone() : uvToRiftWorld(0.326, 0.282);
      this.renderEngine.clearCameraPeek();
      this.renderEngine.followTarget(pos, 0.016, true);
      if (herald && !herald.alive) herald.spawn(this.elapsedSec, this);
      this.jungle.update(0.05, this.elapsedSec, this);
      p.position.set(pos.x + 2.4, 0, pos.z + 2.4);
      p.root.position.copy(p.position);
      p.heraldEyeTimer = 85;
      p.gold = Math.max(p.gold, 3500);
      if (!p.ownedItemIds.includes('zhonyas_hourglass')) {
        p.ownedItemIds.push('zhonyas_hourglass');
        p.recomputeStats(false);
      }
      this.pushHudSnapshot();
      this.renderEngine.render();
      return {
        ok: true,
        heraldAlive: Boolean(herald?.alive),
        heraldVisible: Boolean(herald?.getRootObject().visible),
        heraldHp: Math.round(herald?.hp ?? 0),
        hasHeraldEye: p.heraldEyeTimer > 0,
      };
    }
    if (mode === 'herald_summon') {
      const midPos = new THREE.Vector3(4, 0, -4);
      p.position.copy(midPos);
      p.root.position.copy(midPos);
      p.heraldEyeTimer = 85;
      this.executeHeroSummonHerald(p);
      for (let i = 0; i < 18; i++) {
        this.jungle.update(0.08, this.elapsedSec + i * 0.08, this);
        this.vfx.update(0.08);
      }
      const ah = this.jungle.alliedHeralds[0];
      const focus = ah ? ah.position.clone() : midPos;
      this.renderEngine.clearCameraPeek();
      this.renderEngine.followTarget(focus, 0.016, true);
      this.pushHudSnapshot();
      this.renderEngine.render();
      return {
        ok: true,
        alliedHeraldCount: this.jungle.alliedHeralds.length,
        heraldPos: ah ? { x: Number(ah.position.x.toFixed(1)), z: Number(ah.position.z.toFixed(1)) } : null,
      };
    }
    // zhonya_crit
    const mid = new THREE.Vector3(0, 0, 0);
    p.position.copy(mid);
    p.root.position.copy(mid);
    p.ownedItemIds = ['infinity_edge', 'phantom_dancer', 'mortal_reminder', 'zhonyas_hourglass'];
    p.recomputeStats(false);
    p.enchantCooldown = 0;
    p.heraldEyeTimer = 60;
    const enemy = this.heroes.find((h) => h.team !== p.team && h.alive);
    if (enemy) {
      enemy.position.set(2.8, 0, -2.2);
      enemy.root.position.copy(enemy.position);
      this.dealDamage(p, enemy, p.getAttackDamage(), 'physical', { isAutoAttack: true });
    }
    this.executeHeroBootEnchant(p, Math.sin(p.facingYaw), Math.cos(p.facingYaw));
    p.update(0.016, this);
    this.vfx.update(0.05);
    this.renderEngine.clearCameraPeek();
    this.renderEngine.followTarget(p.position, 0.016, true);
    this.pushHudSnapshot();
    this.renderEngine.render();
    return {
      ok: true,
      inStasis: p.isInStasis(),
      critChance: Number(p.getCritChance().toFixed(2)),
      armorPen: p.getArmorPen(),
      abilityHaste: p.getAbilityHaste(),
      enchantCd: Number(p.enchantCooldown.toFixed(1)),
    };
  }

  public verifyV230Showcase(
    mode: 'elder_soul' | 'death_recap' | 'cast_windup' | 'recall_anim',
  ): Record<string, unknown> {
    if (!this.playerHero) return { ok: false };
    const p = this.playerHero;
    if (mode === 'elder_soul') {
      this.elapsedSec = Math.max(this.elapsedSec, 240);
      this.laneGuideActive = false;
      this.disposeLaneGuidanceVisual();
      this.blueDragonElements = ['infernal', 'mountain', 'ocean'];
      this.blueDragons = 3;
      this.blueSoul = 'infernal';
      this.currentDragonElement = 'elder';
      const dragon = this.jungle.monsters.find((m) => m.campKind === 'dragon');
      const pos = dragon ? dragon.position.clone() : uvToRiftWorld(0.675, 0.72);
      if (dragon) {
        dragon.setDragonElement('elder');
        if (!dragon.alive) dragon.spawn(this.elapsedSec, this);
      }
      p.alive = true;
      p.hp = p.maxHp;
      p.cancelRecall();
      p.elderBuffTimer = 90;
      p.castWindupLabel = p.config.id === 'zed' ? '瞬狱影杀阵 · 聚能' : '狂风绝息斩 · 聚能';
      p.castWindupTotal = 0.75;
      p.castWindupTimer = 0.34;
      p.position.set(pos.x - 2.6, 0, pos.z + 2.2);
      p.root.position.copy(p.position);
      const enemy = this.heroes.find((h) => h.team !== p.team);
      let executed = false;
      if (enemy) {
        enemy.alive = true;
        enemy.hp = Math.max(25, Math.floor(enemy.maxHp * 0.12));
        enemy.position.set(pos.x + 2.4, 0, pos.z + 1.8);
        enemy.root.position.copy(enemy.position);
        this.dealDamage(p, enemy, 65, 'physical', { skillTag: 'Q' });
        executed = !enemy.alive;
      }
      this.jungle.update(0.05, this.elapsedSec, this);
      this.vfx.update(0.05);
      this.renderEngine.clearCameraPeek();
      this.renderEngine.followTarget(pos, 0.016, true);
      this.pushHudSnapshot();
      this.renderEngine.render();
      return {
        ok: true,
        dragonName: dragon?.name ?? '',
        dragonElement: this.currentDragonElement,
        blueSoul: this.blueSoul,
        hasElderBuff: p.elderBuffTimer > 0,
        executedByElder: executed,
      };
    }
    if (mode === 'death_recap') {
      const enemies = this.heroes.filter((h) => h.team !== p.team);
      const e0 = enemies[0];
      const e1 = enemies[1] ?? e0;
      const e2 = enemies[2] ?? e0;
      p.alive = true;
      p.hp = p.maxHp;
      p.shield = 0;
      p.recentDamageLog.length = 0;
      if (e0) this.dealDamage(e0, p, 310, 'physical', { skillTag: 'Q' });
      if (e1) this.dealDamage(e1, p, 245, 'magic', { skillTag: 'R' });
      if (e2) this.dealDamage(e2, p, 190, 'true', { skillTag: 'R' });
      if (e0 && p.alive) this.dealDamage(e0, p, p.hp * 2.8 + 400, 'physical', { isAutoAttack: true });
      const snap = this.buildHudSnapshot();
      this.callbacks.onHudUpdate(snap);
      this.renderEngine.render();
      return {
        ok: true,
        alive: p.alive,
        hasRecap: Boolean(snap.deathRecap),
        totalDamage: snap.deathRecap?.totalDamage ?? 0,
        sourcesCount: snap.deathRecap?.sources.length ?? 0,
      };
    }
    if (mode === 'cast_windup') {
      p.alive = true;
      p.hp = p.maxHp;
      p.position.set(0, 0, 0);
      p.root.position.copy(p.position);
      p.castWindupLabel = '终极闪光 · 聚能';
      p.castWindupTotal = 0.75;
      p.castWindupTimer = 0.34;
      this.triggerPlayerMasteryEmote();
      this.vfx.update(0.05);
      this.renderEngine.clearCameraPeek();
      this.renderEngine.followTarget(p.position, 0.016, true);
      this.pushHudSnapshot();
      this.renderEngine.render();
      return { ok: true, castWindupLabel: p.castWindupLabel, masteryEmote: true };
    }
    // recall_anim
    p.alive = true;
    p.hp = p.maxHp;
    p.position.set(-2.5, 0, 2.5);
    p.root.position.copy(p.position);
    p.facingYaw = -Math.PI * 0.25;
    p.root.rotation.y = p.facingYaw;
    this.verifyPreviewRecall(0.48);
    this.triggerPlayerMasteryEmote();
    p.update(0.032, this);
    this.vfx.update(0.05);
    this.renderEngine.clearCameraPeek();
    this.renderEngine.followTarget(p.position, 0.016, true);
    this.pushHudSnapshot();
    this.renderEngine.render();
    return {
      ok: true,
      heroId: p.config.id,
      recalling: p.recalling,
      recallClip: p.animator?.getResolvedClipName('recall') ?? 'none',
    };
  }

  public verifyPreviewRecall(progress = 0.45): boolean {
    if (!this.playerHero) return false;
    this.playerHero.moveInputX = 0;
    this.playerHero.moveInputZ = 0;
    if (progress <= 0) {
      this.playerHero.recalling = false;
      this.playerHero.recallElapsed = 0;
    } else {
      this.playerHero.recalling = true;
      this.playerHero.recallElapsed = this.playerHero.getRecallDuration() * Math.max(0.05, Math.min(0.95, progress));
    }
    this.playerHero.update(0.016, this);
    this.pushHudSnapshot();
    this.renderEngine.render();
    return true;
  }

  public verifyPreviewIndicator(slot: SkillSlot | null, isCancelling = false): boolean {
    if (!this.playerHero) return false;
    if (!slot) {
      this.castIndicator.hide();
      this.renderEngine.render();
      return true;
    }
    const skill = this.playerHero.config.skills[slot];
    const dirX = Math.SQRT1_2;
    const dirZ = -Math.SQRT1_2;
    const targetDist = Math.min(skill.range * 0.72, 6.2);
    const tx = this.playerHero.position.x + dirX * targetDist;
    const tz = this.playerHero.position.z + dirZ * targetDist;
    this.castIndicator.show(this.playerHero.position, skill, dirX, dirZ, tx, tz, isCancelling);
    this.renderEngine.render();
    return true;
  }

  public verifyPeekUv(u: number, v: number): { x: number; z: number } {
    const p = uvToRiftWorld(u, v);
    this.renderEngine.setCameraPeekTarget(p.x, p.z);
    // Force immediate camera snap & entity visibility refresh at peek point!
    this.renderEngine.followTarget(p, 0.016, true);
    if (this.battlefield) {
      for (const t of this.battlefield.turrets) {
        const near = this.isNearCamera(t.position, 36);
        t.root.visible = near;
        t.syncRangeRingVisibility(this.playerHero, this, near);
      }
      for (const c of this.battlefield.coreStructures) {
        c.root.visible = this.isNearCamera(c.position, 36);
      }
    }
    this.jungle.update(0.016, this.elapsedSec, this);
    this.pushHudSnapshot();
    this.renderEngine.render();
    return { x: p.x, z: p.z };
  }

  public verifyClearPeek(): void {
    this.renderEngine.clearCameraPeek();
    if (this.playerHero) {
      this.renderEngine.followTarget(this.playerHero.position, 0.016, true);
    }
    this.renderEngine.render();
  }

  public verifyGetJungleAudit(): Array<{
    id: string;
    kind: string;
    side: string;
    alive: boolean;
    visible: boolean;
    dying: boolean;
    hasDriver: boolean;
    boneCount: number;
    clipName: string;
    clipNames: string[];
    boneChecksum: number;
    respawnTimer: number;
    x: number;
    z: number;
    distToLane: number;
    hp: number;
  }> {
    return this.jungle.monsters.map((m) => ({
      id: m.spec.id,
      kind: m.campKind,
      side: m.side,
      alive: m.alive,
      visible: m.getRootObject().visible,
      dying: m.isDying(),
      hasDriver: Boolean(m.driver),
      boneCount: m.driver?.getBoneCount() ?? 0,
      clipName: m.driver?.getCurrentClipName() ?? '',
      clipNames: m.driver?.clipNames ?? [],
      boneChecksum: Number((m.driver?.getBoneMatrixChecksum() ?? 0).toFixed(4)),
      respawnTimer: Number(m.respawnTimer.toFixed(2)),
      x: Number(m.position.x.toFixed(2)),
      z: Number(m.position.z.toFixed(2)),
      distToLane: Number(getMinDistanceToMinionLanes(m.position.x, m.position.z).toFixed(2)),
      hp: Math.round(m.hp),
    }));
  }

  public verifyKillMonster(campId: string): { found: boolean; dying: boolean; clipName: string } {
    const m = this.jungle.monsters.find((x) => x.spec.id === campId);
    if (!m || !this.playerHero) return { found: false, dying: false, clipName: '' };
    if (!m.alive) m.spawn(this.elapsedSec, this);
    this.dealDamage(this.playerHero, m, m.maxHp * 3 + 999, 'true');
    return {
      found: true,
      dying: m.isDying(),
      clipName: m.driver?.getCurrentClipName() ?? '',
    };
  }

  public verifySpawnAlliedHerald(): { ok: boolean; hasDriver: boolean; boneCount: number; clipName: string; boneChecksum: number } {
    if (!this.playerHero) return { ok: false, hasDriver: false, boneCount: 0, clipName: '', boneChecksum: 0 };
    const h = this.jungle.summonAlliedHerald(this.playerHero, this);
    if (!h) return { ok: false, hasDriver: false, boneCount: 0, clipName: '', boneChecksum: 0 };
    return {
      ok: true,
      hasDriver: Boolean(h.driver),
      boneCount: h.driver?.getBoneCount() ?? 0,
      clipName: h.driver?.getCurrentClipName() ?? '',
      boneChecksum: Number((h.driver?.getBoneMatrixChecksum() ?? 0).toFixed(4)),
    };
  }

  public verifyGetAlliedHeraldsAudit(): Array<{
    uid: string;
    alive: boolean;
    hasDriver: boolean;
    boneCount: number;
    clipName: string;
    boneChecksum: number;
  }> {
    return this.jungle.getAliveAlliedHeralds().map((h) => ({
      uid: h.uid,
      alive: h.alive,
      hasDriver: Boolean(h.driver),
      boneCount: h.driver?.getBoneCount() ?? 0,
      clipName: h.driver?.getCurrentClipName() ?? '',
      boneChecksum: Number((h.driver?.getBoneMatrixChecksum() ?? 0).toFixed(4)),
    }));
  }

  public verifyGetMinionFlashAudit(): { total: number; stuckWhiteCount: number; maxEmissive: number } {
    const minions = this.battlefield?.minions ?? [];
    let stuckWhiteCount = 0;
    let maxEmissive = 0;
    for (const m of minions) {
      if (!m.alive) continue;
      let minionStuck = false;
      m.getRootObject().traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mat = (obj as THREE.Mesh).material;
          const mats = Array.isArray(mat) ? mat : [mat];
          for (const mm of mats) {
            if (mm instanceof THREE.MeshStandardMaterial) {
              const eff = Math.max(mm.emissive.r, mm.emissive.g, mm.emissive.b) * mm.emissiveIntensity;
              if (eff > maxEmissive) maxEmissive = eff;
              if ((m.getHitFlash() <= 0.001 && eff > 0.02) || eff > 0.55) {
                minionStuck = true;
              }
            }
          }
        }
      });
      if (minionStuck) stuckWhiteCount++;
    }
    return { total: minions.filter((m) => m.alive).length, stuckWhiteCount, maxEmissive: Number(maxEmissive.toFixed(4)) };
  }

  public verifySimulateCampAggro(campId: string): { found: boolean; minDistToLane: number; finalDistToHome: number } {
    const m = this.jungle.monsters.find((x) => x.spec.id === campId);
    if (!m || !this.playerHero) return { found: false, minDistToLane: 0, finalDistToHome: 0 };
    if (!m.alive) m.spawn(this.elapsedSec, this);
    // Place player hero directly on the nearest lane next to the camp and provoke aggro, stepping 4.5s!
    const pullTarget = m.homePos.clone();
    if (campId.includes('raptor')) {
      pullTarget.set(0, 0, 0); // Mid lane center
    } else if (campId === 'blue_krug') {
      pullTarget.copy(uvToRiftWorld(0.56, 0.925)); // Bot lane
    } else if (campId === 'red_krug') {
      pullTarget.copy(uvToRiftWorld(0.44, 0.072)); // Top lane
    } else if (campId === 'blue_gromp') {
      pullTarget.copy(uvToRiftWorld(0.075, 0.52)); // Top lane
    } else {
      pullTarget.copy(uvToRiftWorld(0.5, 0.5));
    }
    const saved = this.playerHero.position.clone();
    this.playerHero.position.copy(pullTarget);
    m.notifyAttackedBy(this.playerHero.uid);
    let minLane = getMinDistanceToMinionLanes(m.position.x, m.position.z);
    for (let i = 0; i < 90; i++) {
      m.update(0.05, this.elapsedSec + i * 0.05, this);
      const d = getMinDistanceToMinionLanes(m.position.x, m.position.z);
      if (d < minLane) minLane = d;
    }
    this.playerHero.position.copy(saved);
    return {
      found: true,
      minDistToLane: Number(minLane.toFixed(2)),
      finalDistToHome: Number(m.position.distanceTo(m.homePos).toFixed(2)),
    };
  }

  public verifyAdvanceJungleTime(sec: number): number {
    const dt = 0.25;
    const steps = Math.max(1, Math.round(sec / dt));
    for (let i = 0; i < steps; i++) {
      this.elapsedSec += dt;
      this.jungle.update(dt, this.elapsedSec, this);
      this.vfx.update(dt);
    }
    this.pushHudSnapshot();
    this.renderEngine.render();
    return Number(this.elapsedSec.toFixed(2));
  }

  public async verifyV181CombatFixes(): Promise<{
    doubleKillPrevented: boolean;
    killsDelta: number;
    deathsDelta: number;
    manaRollbackOk: boolean;
    recallKeptOnFailedCast: boolean;
    parryBlockedKnockback: boolean;
    silenceBlockedRecall: boolean;
    spatialFilteredDelta: number;
  }> {
    if (!this.playerHero) {
      throw new Error('No playerHero active');
    }

    // 1. Test BUG-B2: Transactional resource rollback on failed targeted cast (Malphite Q with NO enemy in range!)
    await this.verifySetupSkillDemo({ heroId: 'malphite', enemyDist: 55 });
    const p = this.playerHero!;
    // Move all enemy units far out of Malphite Q range
    for (const u of this.getEnemyUnits(p.team)) {
      if (u.kind === 'hero') {
        u.position.set(-70, 0, -70);
        u.getRootObject().position.set(-70, 0, -70);
      }
    }
    p.position.set(0, 0, 0);
    p.root.position.set(0, 0, 0);
    p.recalling = true;
    p.recallElapsed = 1.2;
    const resBefore = p.resource;
    const castOk = executeHeroSkill(
      p,
      { slot: 'Q', dirX: 1, dirZ: 0, targetX: 5, targetZ: 0, targetUnit: null, isSmartCast: false },
      this,
    );
    const manaRollbackOk = !castOk && p.resource === resBefore;
    const recallKeptOnFailedCast = p.recalling === true;
    p.cancelRecall();

    // 2. Test BUG-B3: Fiora W Parry blocks applyKnockback & Silence blocks startRecall
    p.statuses = [];
    p.addStatus({ id: 'test_parry', type: 'parry', duration: 2.0, value: 1 });
    p.setBuff('fiora_parried', 0);
    const posBeforeKb = p.position.clone();
    p.applyKnockback(1, 0, 8, 20);
    p.update(0.1, this);
    const parryBlockedKnockback = p.position.distanceTo(posBeforeKb) < 0.05 && p.getBuff('fiora_parried') > 0;

    p.statuses = [];
    p.cancelRecall();
    p.addStatus({ id: 'test_silence', type: 'silence', duration: 2.0, value: 1 });
    p.startRecall();
    const silenceBlockedRecall = !Boolean(p.recalling);
    p.statuses = [];

    // 3. Test BUG-B1: Recursive Electrocute lethal damage MUST NOT double-count kills or deaths!
    const victim = this.heroes.find((h) => h.team !== p.team)!;
    victim.alive = true;
    victim.statuses = [];
    victim.hp = 12;
    victim.position.set(2, 0, 0);
    victim.root.position.set(2, 0, 0);
    p.keystoneId = 'electrocute';
    p.electrocuteCd = 0;
    p.electrocuteTargetUid = victim.uid;
    p.electrocuteHits = 2; // Next hit triggers Electrocute (>100 dmg, lethal!) inside dealDamage!
    p.electrocuteWindow = 3.0;
    const killsBefore = p.kills;
    const deathsBefore = victim.deaths;
    this.dealDamage(p, victim, 50, 'magic', { skillTag: 'test_lethal' });
    const killsDelta = p.kills - killsBefore;
    const deathsDelta = victim.deaths - deathsBefore;
    const doubleKillPrevented = killsDelta === 1 && deathsDelta === 1;

    // 4. Test BUG-A4: Spatial SFX distance culling (>34u from camera filtered out!)
    this.renderEngine.followTarget(p.position, 0.016, true);
    const filteredBefore = this.spatialFilteredCount;
    this.playSfx('attack_melee', undefined, new THREE.Vector3(p.position.x + 65, 0, p.position.z + 65));
    const spatialFilteredDelta = this.spatialFilteredCount - filteredBefore;

    return {
      doubleKillPrevented,
      killsDelta,
      deathsDelta,
      manaRollbackOk,
      recallKeptOnFailedCast,
      parryBlockedKnockback,
      silenceBlockedRecall,
      spatialFilteredDelta,
    };
  }

  public verifyTriggerPing(kind: PingKind, u: number, v: number): void {
    const p = uvToRiftWorld(u, v);
    this.pingRipples.push({
      id: this.pingSeq++,
      kind,
      x: p.x,
      z: p.z,
      age: 0.12,
      duration: 5.0,
    });
    this.pushHudSnapshot();
  }

  public verifyTriggerPlant(plantId: string): { triggered: boolean; launchedCount?: number; revealCount?: number } {
    const pl = this.jungle.plants.find((x) => x.id === plantId);
    if (!pl || !this.playerHero) return { triggered: false };
    pl.active = true;
    pl.respawnTimer = 0;
    const res = this.jungle.triggerPlant(pl, this.playerHero, this.heroes, this);
    this.updateFogAndVision();
    this.pushHudSnapshot();
    this.renderEngine.render();
    return res;
  }

  public verifyAramRelics(): { healed: boolean; hpDelta: number; cooldownAfter: number } {
    if (this.currentTheme !== 'aram' || !this.playerHero) {
      return { healed: false, hpDelta: 0, cooldownAfter: 0 };
    }
    const p = this.playerHero;
    const savedPos = p.position.clone();
    const relicPos = laneToWorld(-10.5, 0);
    this.aramRelicCooldowns[0] = 0;
    p.hp = Math.max(100, Math.round(p.maxHp * 0.55));
    const beforeHp = p.hp;
    p.position.copy(relicPos);
    p.root.position.set(relicPos.x, 0, relicPos.z);
    this.updateAramHealthRelics(0.05);
    const hpDelta = Math.round(p.hp - beforeHp);
    const cooldownAfter = this.aramRelicCooldowns[0];
    p.position.copy(savedPos);
    p.root.position.set(savedPos.x, 0, savedPos.z);
    this.pushHudSnapshot();
    this.renderEngine.render();
    return { healed: hpDelta > 50 && cooldownAfter >= 39, hpDelta, cooldownAfter };
  }

  public verifyV190MapOverhaul(): {
    structureCount: number;
    turretCount: number;
    t3Count: number;
    inhibitorCount: number;
    nexusCount: number;
    campCount: number;
    minCampSdf: number;
    minNonRiverCampLaneDist: number;
    brushCount: number;
    plantCount: number;
    baseGateCount: number;
    wallBlocked: boolean;
    wallClampSdf: number;
    flashWallHopOk: boolean;
    flashWallHopDist: number;
    flashLandSdf: number;
    blueGateAllowsAlly: boolean;
    blueGateBlocksEnemy: boolean;
    blastConeHopOk: boolean;
    blastConeHopDist: number;
    scryerRevealAdded: number;
    t1PlatingPopped: boolean;
    sim10sAliveHeroes: number;
    sim10sMinHeroSdf: number;
    sim10sActiveMinions: number;
    sim10sHeroesMoved: number;
  } {
    if (!this.battlefield || !this.playerHero) {
      throw new Error('Battlefield or playerHero not initialized');
    }
    const structs = this.battlefield.getAllStructures();
    const t3Count = this.battlefield.turrets.filter((t) => t.tier === 3).length;

    let minCampSdf = Infinity;
    let minNonRiverCampLaneDist = Infinity;
    for (const c of RIFT_JUNGLE_CAMPS) {
      const s = sampleRiftSdf(c.pos.x, c.pos.z);
      if (s < minCampSdf) minCampSdf = s;
      if (c.side !== 'river') {
        const ld = getMinDistanceToMinionLanes(c.pos.x, c.pos.z);
        if (ld < minNonRiverCampLaneDist) minNonRiverCampLaneDist = ld;
      }
    }

    // 1. Solid wall blocking check (Dragon Pit back wall center at u=0.712, v=0.742 is solid cliff!)
    const wallTest = uvToRiftWorld(0.712, 0.742);
    const wallClamp = clampToRiftArena(wallTest, 0.65, 'blue');
    const wallClampSdf = Number(sampleRiftSdf(wallTest.x, wallTest.z).toFixed(2));

    // 2. Over-the-wall Flash check: stand outside Dragon Pit back wall (0.742, 0.778) -> Flash NW into Dragon Pit (0.674, 0.708)
    const flashStart = uvToRiftWorld(0.742, 0.778);
    clampToRiftArena(flashStart, 0.65, 'blue');
    const flashDesired = uvToRiftWorld(0.674, 0.708);
    const flashLand = this.resolveBlinkDestination(flashStart, flashDesired, 0.65, 'blue');
    const flashWallHopDist = Number(flashLand.distanceTo(flashStart).toFixed(2));
    const flashLandSdf = Number(sampleRiftSdf(flashLand.x, flashLand.z).toFixed(2));
    const flashWallHopOk = flashWallHopDist > 7.5 && flashLandSdf >= 0.45 && flashLand.distanceTo(flashDesired) < 3.5;

    // 3. Base Energy Gate team filter check (Blue Top Base Gate)
    const blueGate = RIFT_BASE_GATE_SPOTS.find((g) => g.team === 'blue')!;
    const allyProbe = blueGate.pos.clone();
    const allyRes = clampToRiftArena(allyProbe, 0.65, 'blue');
    const enemyProbe = blueGate.pos.clone();
    const enemyRes = clampToRiftArena(enemyProbe, 0.65, 'red');
    const blueGateAllowsAlly = !allyRes.blockedByGate;
    const blueGateBlocksEnemy = Boolean(enemyRes.blockedByGate);

    // 4. Blast Cone over-the-wall launch check (blast_dragon -> launches NW straight OVER Dragon Pit back wall!)
    const savedPlayerPos = this.playerHero.position.clone();
    const blastPlant = this.jungle.plants.find((pl) => pl.id === 'blast_dragon')!;
    blastPlant.active = true;
    const startBlast = blastPlant.position.clone().add(new THREE.Vector3(-1.1, 0, -1.1));
    clampToRiftArena(startBlast, this.playerHero.radius, 'blue');
    this.playerHero.position.copy(startBlast);
    this.playerHero.root.position.set(startBlast.x, 0, startBlast.z);
    const blastRes = this.jungle.triggerPlant(blastPlant, this.playerHero, this.heroes, this);
    const blastConeHopDist = Number(this.playerHero.position.distanceTo(startBlast).toFixed(2));
    const blastConeHopOk = Boolean(blastRes.triggered && (blastRes.launchedCount ?? 0) >= 1 && blastConeHopDist >= 7.5);
    // Restore plant active for screenshots
    blastPlant.active = true;
    blastPlant.respawnTimer = 0;

    // 5. Scryer's Bloom vision reveal check
    const revealsBefore = this.tempVisionReveals.length;
    const scryPlant = this.jungle.plants.find((pl) => pl.kind === 'scryer')!;
    scryPlant.active = true;
    this.playerHero.position.copy(scryPlant.position.clone().add(new THREE.Vector3(-1.0, 0, 1.0)));
    this.jungle.triggerPlant(scryPlant, this.playerHero, this.heroes, this);
    const scryerRevealAdded = this.tempVisionReveals.length - revealsBefore;
    scryPlant.active = true;
    scryPlant.respawnTimer = 0;
    this.playerHero.position.copy(savedPlayerPos);
    this.playerHero.root.position.set(savedPlayerPos.x, 0, savedPlayerPos.z);

    // 6. T1 Outer Turret Plating check
    const redMidT1 = this.battlefield.turrets.find((t) => t.uid === 'red_mid_t1')!;
    const savedHp = redMidT1.hp;
    const savedPlates = redMidT1.platesRemaining;
    const savedGold = this.playerHero.gold;
    redMidT1.hp = Math.round(redMidT1.maxHp * 0.74);
    const brokenPlates = this.battlefield.consumeTurretPlates(redMidT1, Math.min(this.elapsedSec, 120));
    const t1PlatingPopped = brokenPlates >= 1 && redMidT1.platesRemaining === savedPlates - brokenPlates;
    redMidT1.hp = savedHp;
    redMidT1.platesRemaining = savedPlates;
    this.playerHero.gold = savedGold;

    // 7. 10-second live 5v5 AI + Minion simulation verifying smooth pathing & zero wall-clipping!
    // Step full gameplay simulation 200x @ 0.05s without flooding the GPU command queue with 200 synchronous renders.
    const initialHeroPos = this.heroes.map((h) => h.position.clone());
    let sim10sMinHeroSdf = Infinity;
    const simDt = 0.05;
    for (let step = 0; step < 200; step++) {
      this.elapsedSec += simDt;
      this.rebuildUnitCache();
      for (let i = 0; i < this.heroes.length; i++) {
        const h = this.heroes[i];
        const ai = this.aiControllers.get(h.uid);
        if (ai) ai.update(simDt, h, this);
        h.update(simDt, this);
        if (h.alive) {
          const s = sampleRiftSdf(h.position.x, h.position.z);
          if (s < sim10sMinHeroSdf) sim10sMinHeroSdf = s;
        }
      }
      this.jungle.update(simDt, this.elapsedSec, this);
      this.battlefield.update(simDt, this);
      this.projectiles.update(simDt, this);
      this.updatePersistentZonesAndChannels(simDt);
    }
    this.updateFogAndVision();
    this.pushHudSnapshot();
    this.renderEngine.render();

    let sim10sHeroesMoved = 0;
    for (let i = 0; i < this.heroes.length; i++) {
      if (this.heroes[i].position.distanceTo(initialHeroPos[i]) > 4.0) sim10sHeroesMoved++;
    }

    return {
      structureCount: structs.length,
      turretCount: this.battlefield.turrets.length,
      t3Count,
      inhibitorCount: this.battlefield.coreStructures.filter((c) => c.kind === 'inhibitor').length,
      nexusCount: this.battlefield.coreStructures.filter((c) => c.kind === 'nexus').length,
      campCount: RIFT_JUNGLE_CAMPS.length,
      minCampSdf: Number(minCampSdf.toFixed(2)),
      minNonRiverCampLaneDist: Number(minNonRiverCampLaneDist.toFixed(2)),
      brushCount: RIFT_BRUSH_SPOTS.length,
      plantCount: RIFT_PLANT_SPOTS.length,
      baseGateCount: RIFT_BASE_GATE_SPOTS.length,
      wallBlocked: wallClamp.hitWall,
      wallClampSdf,
      flashWallHopOk,
      flashWallHopDist,
      flashLandSdf,
      blueGateAllowsAlly,
      blueGateBlocksEnemy,
      blastConeHopOk,
      blastConeHopDist,
      scryerRevealAdded,
      t1PlatingPopped,
      sim10sAliveHeroes: this.heroes.filter((h) => h.alive).length,
      sim10sMinHeroSdf: Number(sim10sMinHeroSdf.toFixed(2)),
      sim10sActiveMinions: this.battlefield.minions.length,
      sim10sHeroesMoved,
    };
  }

  public verifyGetHeroAnimDiagnostics(): Record<string, unknown> {
    const p = this.playerHero;
    if (!p) return { ok: false };
    const meshKeys: string[] = [];
    let hasSkinCompile = false;
    let hasDepthMat = false;
    p.root.traverse((obj) => {
      const m = obj as THREE.Mesh;
      if (!m.isMesh) return;
      if (m.customDepthMaterial) hasDepthMat = true;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (!mat) continue;
        const key = typeof mat.customProgramCacheKey === 'function' ? mat.customProgramCacheKey() : '';
        meshKeys.push(key);
        if (key.includes('lol_gpu_skinning')) hasSkinCompile = true;
      }
    });
    const stage = viewportStage.getSize();
    const ndc = p.position.clone().add(new THREE.Vector3(0, 1.1, 0)).project(this.renderEngine.camera);
    const screenX = Math.round(((ndc.x + 1) * 0.5) * stage.width);
    const screenY = Math.round(((1 - ndc.y) * 0.5) * stage.height);
    return {
      ok: true,
      heroId: p.config.id,
      meshKeys,
      hasSkinCompile,
      hasDepthMat,
      pos: { x: Number(p.position.x.toFixed(2)), z: Number(p.position.z.toFixed(2)) },
      screen: { x: screenX, y: screenY },
      officialMapgeoMounted: Boolean(this.mapRoot?.getObjectByName('SR_Map11_Official_3D')),
    };
  }

  public verifyV240Showcase(
    mode: 'mid_reference' | 'hero_run_pose' | 'outer_edge' | 'jungle_dragon',
  ): Record<string, unknown> {
    const p = this.playerHero;
    if (!p) return { ok: false };
    if (mode === 'mid_reference') {
      // Stage a mid-lane clash with Smite, Red Buff, Elemental Dragon, Core Item & Keystone active (matching 下载_(37).jpg!)
      p.summonerSpells.D = 'smite';
      p.summonerSpells.F = 'flash';
      p.summonerCooldowns.D = 0;
      p.summonerCooldowns.F = 0;
      p.redBuffTimer = 48;
      p.blueBuffTimer = 62;
      if (!this.blueDragonElements.includes('infernal')) this.blueDragonElements.push('infernal');
      if (p.ownedItemIds.length === 0) p.ownedItemIds.push('amp_tome', 'zhonyas_hourglass');
      p.recomputeStats(true);
      p.gold = 506;
      this.setPlayerMove(0, 0);
      p.position.set(-2.4, 0, 2.6);
      p.root.position.copy(p.position);
      p.root.rotation.y = Math.PI * 0.75;
      const foe = this.heroes.find((h) => h.team !== p.team && h.alive);
      if (foe) {
        foe.position.set(2.4, 0, -2.4);
        foe.root.position.copy(foe.position);
        foe.hp = Math.round(foe.maxHp * 0.92);
        this.lockedTargetUid = foe.uid;
      }
      this.laneGuideActive = false;
      this.disposeLaneGuidanceVisual();
      this.renderEngine.clearCameraPeek();
      this.renderEngine.followTarget(p.position, 0.016, true);
      this.pushHudSnapshot();
      this.renderEngine.render();
      return { ok: true, mode, statusCount: this.buildHudSnapshot().statusIcons?.length ?? 0 };
    }
    if (mode === 'hero_run_pose') {
      // Position player clearly on sunlit mid stone path and drive continuous running input for unmistakable body+shadow motion!
      p.position.set(-2.0, 0, 2.0);
      p.root.position.copy(p.position);
      p.root.rotation.y = Math.PI * 0.75;
      this.setPlayerMove(0.85, -0.52);
      p.animator?.playLoop('run');
      this.laneGuideActive = false;
      this.disposeLaneGuidanceVisual();
      this.renderEngine.clearCameraPeek();
      this.renderEngine.followTarget(p.position, 0.016, true);
      this.pushHudSnapshot();
      this.renderEngine.render();
      return this.verifyGetHeroAnimDiagnostics();
    }
    if (mode === 'outer_edge') {
      // Peek Top-Left outer canyon precipice & waterfalls edge
      return { ok: true, mode, ...this.verifyPeekUv(0.08, 0.14) };
    }
    // jungle_dragon: Peek Dragon Pit + South Jungle sculpted 3D rock islands
    return { ok: true, mode, ...this.verifyPeekUv(0.64, 0.67) };
  }

  public verifyV250Showcase(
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
  ): Record<string, unknown> {
    const p = this.playerHero;
    if (!p || !this.battlefield) return { ok: false, reason: 'no_world' };
    this.laneGuideActive = false;
    this.disposeLaneGuidanceVisual();
    this.setPlayerMove(0, 0);
    this.lockedTargetUid = null;
    this.holdingAutoAttack = false;

    if (mode === 'brush_stealth') {
      // Cluster 13: Mid-North River Banana Brush (-13.56, -11.61)
      p.alive = true;
      p.hp = p.maxHp;
      p.brushRevealTimer = 0;
      p.position.set(-13.56, 0, -11.61);
      p.root.position.copy(p.position);
      // Keep all red heroes / minions outside this brush so player is genuinely concealed!
      for (const h of this.heroes) {
        if (h.team !== p.team) {
          h.position.set(16.0, 0, -16.0);
          h.root.position.copy(h.position);
        }
      }
      const nearRed = this.heroes.find((h) => h.team !== p.team && h.alive);
      if (nearRed) {
        // Place red champion right outside the banana brush (within vision circle but outside brush!)
        nearRed.position.set(-7.5, 0, -5.5);
        nearRed.root.position.copy(nearRed.position);
        nearRed.addStatus({ id: 'verify_hold', type: 'root', duration: 2.0, value: 1 });
      }
      for (const m of this.battlefield.minions) {
        if (m.team !== p.team && m.position.distanceTo(p.position) < 12) {
          m.position.set(25, 0, -25);
        }
      }
      this.renderEngine.clearCameraPeek();
      this.renderEngine.followTarget(p.position, 0.016, true);
      this.update(0.016);
      this.update(0.016);
      let modelOpacity = 1;
      p.root.traverse((c) => {
        const m = (c as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (m && typeof m.opacity === 'number' && m.opacity < modelOpacity) {
          modelOpacity = m.opacity;
        }
      });
      // Also test enemy hero hiding inside unwarded brush & ward revealing them
      let enemyHiddenInBrush = false;
      let enemyRevealedByWard = false;
      if (nearRed) {
        const savedPos = nearRed.position.clone();
        nearRed.position.set(14.03, 0, 9.91); // South Mid Banana Brush (cluster 23)
        nearRed.root.position.copy(nearRed.position);
        nearRed.brushRevealTimer = 0;
        this.update(0.016);
        enemyHiddenInBrush = !this.isUnitVisibleToTeam(nearRed, p.team) && nearRed.fogHidden;
        this.jungle.placeWard(p.uid, p.team, nearRed.position.clone());
        this.update(0.016);
        enemyRevealedByWard = this.isUnitVisibleToTeam(nearRed, p.team) && !nearRed.fogHidden;
        // Restore nearRed outside player's brush for clean screenshot
        nearRed.position.copy(savedPos);
        nearRed.root.position.copy(savedPos);
        this.update(0.016);
      }
      this.renderEngine.followTarget(p.position, 0.016, true);
      this.pushHudSnapshot();
      this.renderEngine.render();
      return {
        ok: true,
        mode,
        clusterCount: RIFT_BRUSH_SPOTS.length,
        inBrush: p.inBrush,
        inBrushIndex: p.inBrushIndex,
        brushConcealedFromEnemy: p.brushConcealedFromEnemy,
        visibleToRed: this.isUnitVisibleToTeam(p, 'red'),
        modelOpacity: Number(modelOpacity.toFixed(2)),
        enemyHiddenInBrush,
        enemyRevealedByWard,
        animDiag: this.verifyGetHeroAnimDiagnostics(),
      };
    }

    if (mode === 'top_brushes') {
      // Peek Top-Lane 3-Bush outer wall strip (-65.4, -64.4)
      const pt = this.verifyPeekUv(0.09, 0.10);
      return { ok: true, mode, ...pt, clusterCount: RIFT_BRUSH_SPOTS.length };
    }

    if (mode === 'turret_ring_hidden') {
      // Place player right under own Blue Mid T1 turret -> ALL rings MUST be hidden (0 visible)!
      const blueT1 = this.battlefield.turrets.find((t) => t.uid === 'blue_mid_t1') ?? this.battlefield.turrets[0];
      p.alive = true;
      p.hp = p.maxHp;
      p.position.set(blueT1.position.x + 2.5, 0, blueT1.position.z - 2.5);
      p.root.position.copy(p.position);
      this.renderEngine.clearCameraPeek();
      this.renderEngine.followTarget(p.position, 0.016, true);
      this.update(0.016);
      const blueRingsAtOwn = this.battlefield.turrets.filter((t) => t.team === p.team && t.rangeRing.visible).length;
      const redRingsAtOwn = this.battlefield.turrets.filter((t) => t.team !== p.team && t.rangeRing.visible).length;

      // Also check middle of midlane (outside enemy turret range) -> still 0 visible!
      p.position.set(0, 0, 0);
      p.root.position.copy(p.position);
      this.renderEngine.followTarget(p.position, 0.016, true);
      this.update(0.016);
      const totalRingsAtMid = this.battlefield.turrets.filter((t) => t.rangeRing.visible).length;
      this.pushHudSnapshot();
      this.renderEngine.render();
      return {
        ok: true,
        mode,
        blueRingsAtOwn,
        redRingsAtOwn,
        totalRingsAtMid,
      };
    }

    if (mode === 'turret_ring_dive_and_hit') {
      const redT1 =
        this.battlefield.turrets.find((t) => t.uid === 'red_mid_t1' && t.alive) ??
        this.battlefield.turrets.find((t) => t.team !== p.team && t.alive);
      if (!redT1) return { ok: false, reason: 'no_enemy_turret' };
      // Clear allied minions near redT1 so redT1 locks straight onto player!
      for (const m of this.battlefield.minions) {
        if (m.team === p.team && m.position.distanceTo(redT1.position) < 18) {
          m.alive = false;
        }
      }
      // Clear any enemy heroes near redT1 so damage comes purely from turret
      for (const h of this.heroes) {
        if (h.team !== p.team) {
          h.position.set(60, 0, -60);
          h.root.position.copy(h.position);
        }
      }
      p.alive = true;
      p.hp = p.maxHp;
      p.shield = 0;
      p.statuses = [];
      redT1.currentTarget = null;
      redT1.attackCooldown = 0.9;
      // Place player inside redT1 attack range (dist ~ 6.4u <= 8.8 + 0.72) AND even test stealth + Wind Wall!
      p.position.set(redT1.position.x - 4.5, 0, redT1.position.z + 4.5);
      p.root.position.copy(p.position);
      p.addStatus({ id: 'test_stealth', type: 'stealth', duration: 0.6, value: 1 });
      // Spawn a friendly Yasuo Wind Wall right between player and redT1 -> turret MUST pierce Wind Wall!
      const toTurretX = redT1.position.x - p.position.x;
      const toTurretZ = redT1.position.z - p.position.z;
      const toLen = Math.hypot(toTurretX, toTurretZ) || 1;
      this.spawnWindWall(p.team, p.position, toTurretX / toLen, toTurretZ / toLen, 5.2, 3.0);

      this.renderEngine.clearCameraPeek();
      this.renderEngine.followTarget(redT1.position, 0.016, true);
      const hpBefore = p.hp;
      this.update(0.016);
      const ringVisibleInside = redT1.rangeRing.visible;
      const lockedThroughStealth = redT1.currentTarget === p;
      const shortenedWindup = redT1.attackCooldown <= 0.25;

      // Step 0.75s so cannonball fires, dives y: 5.15 -> 1.15, pierces Wind Wall, and hits player!
      let maxHitFlashObserved = 0;
      for (let i = 0; i < 25; i++) {
        this.update(0.03);
        maxHitFlashObserved = Math.max(maxHitFlashObserved, p.getHitFlashTimer());
      }
      const hpAfter = p.hp;
      const dmgDealt = Math.round(hpBefore - hpAfter);

      // Verify leaving turret range immediately hides ring!
      const divePos = p.position.clone();
      p.position.set(redT1.position.x - 14.0, 0, redT1.position.z + 14.0);
      p.root.position.copy(p.position);
      this.update(0.016);
      const ringVisibleAfterLeaving = redT1.rangeRing.visible;

      // Restore dive pose with a fresh turret shot in flight + crimson ring glowing for crisp screenshot!
      p.position.copy(divePos);
      p.root.position.copy(divePos);
      p.statuses = [];
      redT1.attackCooldown = 0.05;
      this.projectiles.clearAll();
      this.renderEngine.followTarget(
        new THREE.Vector3((p.position.x + redT1.position.x) * 0.5, 0, (p.position.z + redT1.position.z) * 0.5),
        0.016,
        true,
      );
      this.update(0.04);
      this.update(0.04);
      this.pushHudSnapshot();
      this.renderEngine.render();

      return {
        ok: true,
        mode,
        ringVisibleInside,
        lockedThroughStealth,
        shortenedWindup,
        hpBefore: Math.round(hpBefore),
        hpAfter: Math.round(hpAfter),
        dmgDealt,
        maxHitFlashObserved: Number(maxHitFlashObserved.toFixed(3)),
        ringVisibleAfterLeaving,
      };
    }

    if (mode === 'turret_attacked_hitflash') {
      const redT1 =
        this.battlefield.turrets.find((t) => t.uid === 'red_mid_t1' && t.alive) ??
        this.battlefield.turrets.find((t) => t.team !== p.team && t.alive);
      if (!redT1) return { ok: false, reason: 'no_enemy_turret' };
      p.alive = true;
      p.hp = p.maxHp;
      p.position.set(redT1.position.x - 3.6, 0, redT1.position.z + 3.6);
      p.root.position.copy(p.position);
      this.renderEngine.clearCameraPeek();
      this.renderEngine.followTarget(redT1.position, 0.016, true);
      const hpBefore = redT1.hp;
      this.dealDamage(p, redT1, 140, 'physical', { isAutoAttack: true });
      const hitFlash = redT1.getHitFlash();
      const hpAfter = redT1.hp;
      this.update(0.016);
      this.pushHudSnapshot();
      this.renderEngine.render();
      return {
        ok: true,
        mode,
        turretHitFlash: Number(hitFlash.toFixed(2)),
        turretDmgDealt: Math.round(hpBefore - hpAfter),
      };
    }

    if (mode === 'dead_cooldowns') {
      p.alive = true;
      p.hp = p.maxHp;
      p.cooldowns.Q = 12;
      p.cooldowns.W = 14;
      p.cooldowns.E = 10;
      p.cooldowns.R = 45;
      p.enchantCooldown = 30;
      p.electrocuteCd = 16;
      p.graspCd = 4;
      const before = {
        Q: p.cooldowns.Q,
        W: p.cooldowns.W,
        E: p.cooldowns.E,
        R: p.cooldowns.R,
        enchant: p.enchantCooldown,
        electrocute: p.electrocuteCd,
        grasp: p.graspCd,
      };
      // Kill player cleanly and advance 3.0s while dead
      p.triggerDeath(12);
      for (let i = 0; i < 60; i++) {
        this.update(0.05);
      }
      const after = {
        Q: Number(p.cooldowns.Q.toFixed(2)),
        W: Number(p.cooldowns.W.toFixed(2)),
        E: Number(p.cooldowns.E.toFixed(2)),
        R: Number(p.cooldowns.R.toFixed(2)),
        enchant: Number(p.enchantCooldown.toFixed(2)),
        electrocute: Number(p.electrocuteCd.toFixed(2)),
        grasp: Number(p.graspCd.toFixed(2)),
      };
      const stillDead = !p.alive;
      // Respawn player cleanly for subsequent checks
      p.respawnAtFountain(p.spawnPoint);
      this.update(0.016);
      return {
        ok: true,
        mode,
        stillDead,
        before,
        after,
        deltas: {
          Q: Number((before.Q - after.Q).toFixed(2)),
          W: Number((before.W - after.W).toFixed(2)),
          E: Number((before.E - after.E).toFixed(2)),
          R: Number((before.R - after.R).toFixed(2)),
          enchant: Number((before.enchant - after.enchant).toFixed(2)),
          electrocute: Number((before.electrocute - after.electrocute).toFixed(2)),
          grasp: Number((before.grasp - after.grasp).toFixed(2)),
        },
      };
    }

    if (mode === 'jungle_no_tether') {
      // Place player 4.0u away from Blue Buff without manual hero portrait-lock!
      const blueBuff = this.jungle.monsters.find((m) => m.spec.id === 'blue_blue') ?? this.jungle.monsters[0];
      p.alive = true;
      p.hp = p.maxHp;
      this.lockedTargetUid = null;
      this.holdingAutoAttack = false;
      if (blueBuff) {
        blueBuff.alive = true;
        blueBuff.hp = blueBuff.maxHp;
        p.position.set(blueBuff.position.x + 3.2, 0, blueBuff.position.z + 2.4);
        clampToRiftArena(p.position, p.radius, p.team);
        p.root.position.copy(p.position);
      }
      this.renderEngine.clearCameraPeek();
      this.renderEngine.followTarget(p.position, 0.016, true);
      this.update(0.016);
      const aimLineNearMonster = this.vfx.isTargetAimLineVisible();

      // Now explicitly portrait-lock an enemy hero nearby -> tether line MUST turn ON!
      const foe = this.heroes.find((h) => h.team !== p.team && h.alive);
      let aimLineHeroLocked = false;
      if (foe) {
        const saved = foe.position.clone();
        foe.position.set(p.position.x + 4.5, 0, p.position.z);
        clampToRiftArena(foe.position, foe.radius, foe.team);
        foe.root.position.copy(foe.position);
        foe.fogHidden = false;
        this.lockedTargetUid = foe.uid;
        this.update(0.016);
        aimLineHeroLocked = this.vfx.isTargetAimLineVisible();
        this.lockedTargetUid = null;
        foe.position.copy(saved);
        foe.root.position.copy(saved);
        this.update(0.016);
      }
      this.pushHudSnapshot();
      this.renderEngine.render();
      return { ok: true, mode, aimLineNearMonster, aimLineHeroLocked };
    }

    if (mode === 'minion_wall_stress') {
      // Place enemy provocation heroes behind jungle walls near lanes, force multiple waves, simulate 8.0s!
      const redHeroes = this.heroes.filter((h) => h.team === 'red');
      if (redHeroes[0]) redHeroes[0].position.set(-22, 0, 5); // Behind blue mid-raptor wall
      if (redHeroes[1]) redHeroes[1].position.set(-48, 0, -28); // Behind top-blue jungle wall
      if (redHeroes[2]) redHeroes[2].position.set(22, 0, 48); // Behind bot-dragon jungle wall
      for (const h of redHeroes) {
        h.root.position.copy(h.position);
        h.addStatus({ id: 'wall_bait_root', type: 'root', duration: 9.0, value: 1 });
      }

      let minSdf = Infinity;
      let maxOffLane = 0;
      let wallViolations = 0;
      let peakMinions = 0;
      for (let step = 0; step < 160; step++) {
        this.update(0.05);
        peakMinions = Math.max(peakMinions, this.battlefield.minions.length);
        for (const m of this.battlefield.minions) {
          if (!m.alive) continue;
          const sdf = sampleRiftSdf(m.position.x, m.position.z);
          const off = getDistanceToSpecificLane(m.lane, m.position.x, m.position.z);
          if (sdf < minSdf) minSdf = sdf;
          if (off > maxOffLane) maxOffLane = off;
          if (sdf < 0.25 || off > 8.4) wallViolations++;
        }
      }
      // Frame a live mid-lane minion wave for screenshot
      const midM = this.battlefield.minions.find((m) => m.alive && m.lane === 'mid') ?? this.battlefield.minions[0];
      if (midM) {
        this.renderEngine.clearCameraPeek();
        this.renderEngine.followTarget(midM.position, 0.016, true);
        this.renderEngine.render();
      }
      return {
        ok: true,
        mode,
        peakMinions,
        aliveMinions: this.battlefield.minions.filter((m) => m.alive).length,
        minSdf: Number((Number.isFinite(minSdf) ? minSdf : 1).toFixed(2)),
        maxOffLane: Number(maxOffLane.toFixed(2)),
        wallViolations,
      };
    }

    if (mode === 'siege_and_scaling') {
      return {
        ok: true,
        mode,
        siegeSchedule: {
          w1_30s: shouldWaveSpawnSiege(1, 30),
          w2_60s: shouldWaveSpawnSiege(2, 60),
          w3_90s: shouldWaveSpawnSiege(3, 90),
          w4_120s: shouldWaveSpawnSiege(4, 120),
          w6_180s: shouldWaveSpawnSiege(6, 180),
          w15_450s: shouldWaveSpawnSiege(15, 450),
          w16_480s: shouldWaveSpawnSiege(16, 480),
          w25_750s: shouldWaveSpawnSiege(25, 750),
          w26_780s: shouldWaveSpawnSiege(26, 780),
        },
        scalingCurve: {
          melee_30s: getMinionScaledStats('melee', 30),
          melee_120s: getMinionScaledStats('melee', 120),
          melee_300s: getMinionScaledStats('melee', 300),
          melee_720s: getMinionScaledStats('melee', 720),
          caster_30s: getMinionScaledStats('caster', 30),
          caster_720s: getMinionScaledStats('caster', 720),
          siege_90s: getMinionScaledStats('siege', 90),
          siege_720s: getMinionScaledStats('siege', 720),
        },
      };
    }

    if (mode === 'yasuo_windwall_and_tornado') {
      this.projectiles.clearAll();
      p.alive = true;
      p.hp = p.maxHp;
      p.shield = 0;
      p.position.set(-2.2, 0, 2.2);
      p.root.position.copy(p.position);
      const dirX = Math.SQRT1_2;
      const dirZ = -Math.SQRT1_2;
      p.facingYaw = Math.atan2(dirX, dirZ);
      p.root.rotation.y = p.facingYaw;

      const foe = this.heroes.find((h) => h.team !== p.team && h.alive);
      if (foe) {
        foe.position.set(6.4, 0, -6.4);
        foe.root.position.copy(foe.position);
        foe.addStatus({ id: 'ww_test_stun', type: 'stun', duration: 3.0, value: 1 });
      }
      // Clear minions near mid so they don't interfere with HP measurement
      for (const m of this.battlefield.minions) {
        if (m.position.distanceTo(p.position) < 16) m.alive = false;
      }

      // Cast Yasuo W Wind Wall
      this.spawnWindWall(p.team, p.position, dirX, dirZ, 5.4, 3.75);
      const walls = this.projectiles.getWindWalls();
      const distAtCast = walls.length > 0 ? walls[walls.length - 1].center.distanceTo(p.position) : 0;

      // Advance 0.30s so Wind Wall pushes forward (0.6u -> 3.4u)
      for (let i = 0; i < 10; i++) this.update(0.03);
      const distAfterSweep = walls.length > 0 ? walls[walls.length - 1].center.distanceTo(p.position) : 0;

      // Fire 3 enemy linear skillshots straight at Yasuo across the Wind Wall!
      const hpBefore = p.hp;
      let hitsThroughWall = 0;
      const shooter = foe ?? p;
      const enemyTeam: Team = p.team === 'blue' ? 'red' : 'blue';
      for (let k = -1; k <= 1; k++) {
        this.spawnProjectile({
          team: enemyTeam,
          owner: shooter,
          origin: new THREE.Vector3(5.6 + k * 0.5, 1.0, -5.6 + k * 0.5),
          dirX: -dirX,
          dirZ: -dirZ,
          speed: 22,
          maxRange: 18,
          radius: 0.55,
          color: 0xf43f5e,
          kind: 'linear',
          shape: 'bolt',
          scale: 1.1,
          vfxTex: './assets/vfx/lux/q_trail.webp',
          onHit: (victim) => {
            if (victim === p) {
              hitsThroughWall++;
              this.dealDamage(shooter, victim, 180, 'magic', { skillTag: 'test_proj' });
            }
          },
        });
      }
      for (let i = 0; i < 16; i++) this.update(0.03);
      const hpAfter = p.hp;

      // Now spawn Yasuo 3D Q3 Tornado & fresh mid-air block burst right in view for the showcase screenshot!
      this.spawnProjectile({
        team: p.team,
        owner: p,
        origin: p.position.clone().add(new THREE.Vector3(dirX * 1.1, 0.05, dirZ * 1.1)),
        dirX,
        dirZ,
        speed: 14,
        maxRange: 13.5,
        radius: 1.45,
        color: 0x7dd3fc,
        kind: 'linear',
        maxHits: 12,
        shape: 'tornado',
        scale: 1.35,
        vfxTex: './assets/vfx/yasuo/wind_swirl.webp',
        onHit: () => {},
      });
      this.renderEngine.clearCameraPeek();
      this.renderEngine.followTarget(new THREE.Vector3(0.5, 0, -0.5), 0.016, true);
      this.update(0.05);
      this.update(0.05);
      this.pushHudSnapshot();
      this.renderEngine.render();

      return {
        ok: true,
        mode,
        windWallCount: this.projectiles.getWindWalls().length,
        distAtCast: Number(distAtCast.toFixed(2)),
        distAfterSweep: Number(distAfterSweep.toFixed(2)),
        hitsThroughWall,
        hpBefore: Math.round(hpBefore),
        hpAfter: Math.round(hpAfter),
        zeroDamageBlocked: hitsThroughWall === 0 && hpAfter === hpBefore,
      };
    }

    // combat_impacts: stage crit AA + physical/magic/true skill impact + hero hitFlash verification!
    const foe = this.heroes.find((h) => h.team !== p.team && h.alive);
    p.alive = true;
    p.hp = p.maxHp;
    p.position.set(-2.0, 0, 2.0);
    p.root.position.copy(p.position);
    let enemyHitFlash = 0;
    if (foe) {
      foe.alive = true;
      foe.hp = foe.maxHp;
      foe.position.set(1.6, 0, -1.6);
      foe.root.position.copy(foe.position);
      this.renderEngine.clearCameraPeek();
      this.renderEngine.followTarget(new THREE.Vector3(0, 0, 0), 0.016, true);
      this.dealDamage(p, foe, 165, 'physical', { isAutoAttack: true, isCrit: true });
      enemyHitFlash = foe.getHitFlashTimer();
      this.vfx.spawnCombatImpact(foe.position, 'skill_magic', { targetRadius: foe.radius });
      this.vfx.spawnCombatImpact(foe.position, 'skill_true', { targetRadius: foe.radius });
      this.update(0.016);
      this.pushHudSnapshot();
      this.renderEngine.render();
    }
    return {
      ok: true,
      mode,
      enemyHitFlash: Number(enemyHitFlash.toFixed(3)),
    };
  }

  /**
   * v2.6.0 Verification Harness:
   * - airwall_walk_audit: walks previously-sealed Red Blue-Buff/Gromp/Wolves, Mid Banana & Base Gate paths
   * - ai_no_stuck_roam: steps 15s of full 10-hero 5v5 Rift sim and asserts zero stuck AI bots
   * - ai_turret_siege_wait: asserts BOTH Blue Allied AI & Red Enemy AI hold calmly outside enemy turret without minions
   * - ai_turret_siege_push: spawns allied minions into turret range and asserts BOTH Blue & Red AI enter and damage turret
   * - ai_turret_siege_retreat: clears tanking minions and asserts BOTH Blue & Red AI withdraw outside turret within 1.2s
   * - perf_telemetry: verifies mapgeo castShadow=false, zero stealth traverse over 30 walking frames, and render info
   */
  public verifyV260Showcase(
    mode:
      | 'airwall_walk_audit'
      | 'ai_no_stuck_roam'
      | 'ai_turret_siege_wait'
      | 'ai_turret_siege_push'
      | 'ai_turret_siege_retreat'
      | 'perf_telemetry',
  ): Record<string, unknown> {
    if (!this.playerHero || !this.battlefield) return { ok: false, reason: 'not_started' };
    const p = this.playerHero;
    const bf = this.battlefield;

    if (mode === 'airwall_walk_audit') {
      const legs: Array<{
        name: string;
        fromUv: [number, number];
        toUv: [number, number];
        team: Team;
        expectReach: boolean;
      }> = [
        { name: 'red_bluebuff_to_mid', fromUv: [0.75, 0.56], toUv: [0.50, 0.50], team: 'blue', expectReach: true },
        { name: 'red_gromp_to_wolves', fromUv: [0.84, 0.54], toUv: [0.76, 0.44], team: 'blue', expectReach: true },
        { name: 'mid_banana_to_river', fromUv: [0.45, 0.41], toUv: [0.42, 0.34], team: 'blue', expectReach: true },
        { name: 'blue_gate_ally_pass', fromUv: [0.1641, 0.642], toUv: [0.1641, 0.705], team: 'blue', expectReach: true },
        { name: 'blue_gate_enemy_block', fromUv: [0.1641, 0.642], toUv: [0.1641, 0.705], team: 'red', expectReach: false },
      ];

      const results: Array<{ name: string; reached: boolean; endDist: number; pathWaypoints: number; ok: boolean }> = [];
      for (const leg of legs) {
        const start = uvToRiftWorld(leg.fromUv[0], leg.fromUv[1]);
        const goal = uvToRiftWorld(leg.toUv[0], leg.toUv[1]);
        const isGateDirectCheck = leg.name.startsWith('blue_gate_');
        const path = isGateDirectCheck ? [goal] : findRiftPath(start, goal, leg.team);
        const cur = start.clone();
        const targets = path && path.length > 0 ? path : [goal];
        let wpIdx = 0;
        for (let step = 0; step < 180; step++) {
          if (wpIdx >= targets.length) break;
          const wp = targets[wpIdx];
          const dx = wp.x - cur.x;
          const dz = wp.z - cur.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.75) {
            wpIdx++;
            continue;
          }
          cur.x += (dx / dist) * 0.42;
          cur.z += (dz / dist) * 0.42;
          clampToRiftArena(cur, 0.72, leg.team);
        }
        const endDist = cur.distanceTo(goal);
        const reached = endDist <= 2.2;
        results.push({
          name: leg.name,
          reached,
          endDist: Number(endDist.toFixed(2)),
          pathWaypoints: path ? path.length : 0,
          ok: reached === leg.expectReach,
        });
      }

      // Position player in the newly opened Red Blue-Buff jungle camp center for visual verification!
      const redBlueSpot = uvToRiftWorld(0.755, 0.545);
      p.alive = true;
      p.hp = p.maxHp;
      p.position.copy(redBlueSpot);
      p.root.position.copy(p.position);
      this.visionDirty = true;
      this.updateFogAndVision();
      this.renderEngine.clearCameraPeek();
      this.renderEngine.followTarget(p.position, 0.016, true);
      this.pushHudSnapshot();
      this.renderEngine.render();

      return {
        ok: results.every((r) => r.ok),
        mode,
        results,
      };
    }

    if (mode === 'ai_no_stuck_roam') {
      const aiHeroes = this.heroes.filter((h) => !h.isHuman);
      const startPos = new Map<string, THREE.Vector3>();
      for (const h of aiHeroes) {
        startPos.set(h.uid, h.position.clone());
      }
      // Step 14s of live 10-hero Rift simulation
      for (let i = 0; i < 280; i++) {
        this.update(0.05, true);
      }
      const report = aiHeroes.map((h) => {
        const sp = startPos.get(h.uid)!;
        const netMove = h.position.distanceTo(sp);
        return {
          uid: h.uid,
          team: h.team,
          role: h.role,
          heroId: h.config.id,
          netMove: Number(netMove.toFixed(2)),
          sdf: Number(sampleRiftSdf(h.position.x, h.position.z).toFixed(2)),
        };
      });
      const stuckBots = report.filter((r) => r.netMove < 4.5);
      return {
        ok: stuckBots.length === 0,
        mode,
        botCount: report.length,
        stuckCount: stuckBots.length,
        stuckBots,
        report,
      };
    }

    // Shared dual-team Mid T1 setup for ai_turret_siege_wait / push / retreat
    const redT1 = bf.turrets.find((t) => t.team === 'red' && t.lane === 'mid' && t.tier === 1) ?? bf.turrets.find((t) => t.team === 'red');
    const blueT1 = bf.turrets.find((t) => t.team === 'blue' && t.lane === 'mid' && t.tier === 1) ?? bf.turrets.find((t) => t.team === 'blue');
    const blueBot = this.heroes.find((h) => h.team === 'blue' && !h.isHuman && h.role !== 'roam') ?? this.heroes.find((h) => h.team === 'blue' && !h.isHuman);
    const redBot = this.heroes.find((h) => h.team === 'red' && !h.isHuman && h.role === 'mid') ?? this.heroes.find((h) => h.team === 'red' && !h.isHuman);
    if (!redT1 || !blueT1 || !blueBot || !redBot) {
      return { ok: false, mode, reason: 'missing_turrets_or_bots' };
    }

    if (mode === 'ai_turret_siege_wait') {
      // Clear minions & push other heroes back to fountain so Blue Bot -> Red T1 and Red Bot -> Blue T1 are isolated
      for (const m of bf.minions) {
        m.alive = false;
        m.hp = 0;
      }
      for (const h of this.heroes) {
        h.alive = true;
        h.hp = h.maxHp;
        h.respawnTimer = 0;
        if (h === blueBot) {
          // Reassign blueBot to mid lane temporarily so it marches down mid toward Red T1
          h.assignedLane = 'mid';
          h.role = 'mid';
          // Approach direction from Blue side toward Red T1 (-x, +z)
          h.position.set(redT1.position.x - 10.6, 0, redT1.position.z + 10.6);
          clampToRiftArena(h.position, h.radius, h.team);
          h.root.position.copy(h.position);
        } else if (h === redBot) {
          h.assignedLane = 'mid';
          h.role = 'mid';
          // Approach direction from Red side toward Blue T1 (+x, -z)
          h.position.set(blueT1.position.x + 10.6, 0, blueT1.position.z - 10.6);
          clampToRiftArena(h.position, h.radius, h.team);
          h.root.position.copy(h.position);
        } else {
          const f = this.getFountainPosition(h.team);
          h.position.copy(f);
          h.root.position.copy(f);
          if (h === p) {
            p.moveInputX = 0;
            p.moveInputZ = 0;
          }
        }
      }
      redT1.alive = true;
      redT1.hp = redT1.maxHp;
      redT1.currentTarget = null;
      blueT1.alive = true;
      blueT1.hp = blueT1.maxHp;
      blueT1.currentTarget = null;

      let blueMinDist = Infinity;
      let redMinDist = Infinity;
      const blueHpBefore = blueBot.hp;
      const redHpBefore = redBot.hp;
      for (let i = 0; i < 60; i++) {
        // Keep minions cleared during wait test so wave spawn doesn't enter mid
        for (const m of bf.minions) {
          if (m.lane === 'mid') {
            m.alive = false;
            m.hp = 0;
          }
        }
        this.update(0.05, true);
        blueMinDist = Math.min(blueMinDist, blueBot.position.distanceTo(redT1.position));
        redMinDist = Math.min(redMinDist, redBot.position.distanceTo(blueT1.position));
      }

      const blueEndDist = blueBot.position.distanceTo(redT1.position);
      const redEndDist = redBot.position.distanceTo(blueT1.position);
      // Frame camera cleanly between Blue Allied AI waiting outside turret and Red Mid T1, then refresh nearCam visibility!
      const focusMid = new THREE.Vector3(
        blueBot.position.x * 0.54 + redT1.position.x * 0.46,
        0,
        blueBot.position.z * 0.54 + redT1.position.z * 0.46,
      );
      this.renderEngine.setCameraPeekTarget(focusMid.x, focusMid.z);
      this.renderEngine.followTarget(focusMid, 0.016, true);
      this.visionDirty = true;
      this.updateFogAndVision();
      this.update(0.016, true);
      this.pushHudSnapshot();
      this.renderEngine.render();

      const safeThreshold = TURRET_STATS.attackRange + 0.5;
      return {
        ok: blueMinDist >= safeThreshold && redMinDist >= safeThreshold && blueBot.hp >= blueHpBefore && redBot.hp >= redHpBefore,
        mode,
        turretAttackRange: TURRET_STATS.attackRange,
        blueBot: {
          uid: blueBot.uid,
          hero: blueBot.config.id,
          minDist: Number(blueMinDist.toFixed(2)),
          endDist: Number(blueEndDist.toFixed(2)),
          tookTurretHit: blueBot.hp < blueHpBefore,
        },
        redBot: {
          uid: redBot.uid,
          hero: redBot.config.id,
          minDist: Number(redMinDist.toFixed(2)),
          endDist: Number(redEndDist.toFixed(2)),
          tookTurretHit: redBot.hp < redHpBefore,
        },
      };
    }

    if (mode === 'ai_turret_siege_push') {
      // Spawn 3 healthy Blue minions inside Red T1 range + 3 healthy Red minions inside Blue T1 range!
      const redHpStart = redT1.hp;
      const blueHpStart = blueT1.hp;
      for (let k = 0; k < 3; k++) {
        const bPos = new THREE.Vector3(redT1.position.x - 3.2 - k * 0.9, 0, redT1.position.z + 3.2 + (k - 1) * 0.9);
        clampToRiftArena(bPos, 0.6, 'blue');
        const bm = bf.spawnTestMinion('blue', 'mid', bPos, k === 0 ? 'siege' : 'melee');
        bm.hp = bm.maxHp;

        const rPos = new THREE.Vector3(blueT1.position.x + 3.2 + k * 0.9, 0, blueT1.position.z - 3.2 - (k - 1) * 0.9);
        clampToRiftArena(rPos, 0.6, 'red');
        const rm = bf.spawnTestMinion('red', 'mid', rPos, k === 0 ? 'siege' : 'melee');
        rm.hp = rm.maxHp;
      }

      let blueMinDist = Infinity;
      let redMinDist = Infinity;
      for (let i = 0; i < 80; i++) {
        this.update(0.05, true);
        blueMinDist = Math.min(blueMinDist, blueBot.position.distanceTo(redT1.position));
        redMinDist = Math.min(redMinDist, redBot.position.distanceTo(blueT1.position));
      }

      const redT1Dmg = Math.round(redHpStart - redT1.hp);
      const blueT1Dmg = Math.round(blueHpStart - blueT1.hp);
      const focusMid = new THREE.Vector3(
        (blueBot.position.x + redT1.position.x) * 0.5,
        0,
        (blueBot.position.z + redT1.position.z) * 0.5,
      );
      this.visionDirty = true;
      this.updateFogAndVision();
      this.renderEngine.setCameraPeekTarget(focusMid.x, focusMid.z);
      this.renderEngine.followTarget(focusMid, 0.016, true);
      this.pushHudSnapshot();
      this.renderEngine.render();

      return {
        ok:
          blueMinDist <= TURRET_STATS.attackRange + 0.5 &&
          redMinDist <= TURRET_STATS.attackRange + 0.5 &&
          redT1Dmg > 150 &&
          blueT1Dmg > 150,
        mode,
        blueBotEnteredDist: Number(blueMinDist.toFixed(2)),
        redBotEnteredDist: Number(redMinDist.toFixed(2)),
        redT1DamageDealt: redT1Dmg,
        blueT1DamageDealt: blueT1Dmg,
      };
    }

    if (mode === 'ai_turret_siege_retreat') {
      // Kill all tanking minions around both mid turrets so turrets switch aggro / no tanking minions remain!
      for (const m of bf.minions) {
        if (m.lane === 'mid') {
          m.alive = false;
          m.hp = 0;
        }
      }
      // Step 1.2s (24 ticks @ 0.05s) and verify BOTH Blue Allied AI & Red Enemy AI immediately withdraw outside turret range!
      for (let i = 0; i < 24; i++) {
        for (const m of bf.minions) {
          if (m.lane === 'mid') {
            m.alive = false;
            m.hp = 0;
          }
        }
        this.update(0.05, true);
      }
      const blueEndDist = blueBot.position.distanceTo(redT1.position);
      const redEndDist = redBot.position.distanceTo(blueT1.position);
      this.renderEngine.clearCameraPeek();
      this.renderEngine.followTarget(p.position, 0.016, true);
      this.pushHudSnapshot();
      this.renderEngine.render();
      return {
        ok: blueEndDist >= TURRET_STATS.attackRange + 0.4 && redEndDist >= TURRET_STATS.attackRange + 0.4,
        mode,
        turretAttackRange: TURRET_STATS.attackRange,
        blueBotRetreatDist: Number(blueEndDist.toFixed(2)),
        redBotRetreatDist: Number(redEndDist.toFixed(2)),
      };
    }

    // perf_telemetry: audit mapgeo castShadow=false, zero stealth material writes during 30 steady walking frames, and render info!
    let mapgeoMeshCount = 0;
    let mapgeoCastShadowCount = 0;
    if (this.mapRoot) {
      this.mapRoot.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        const isMapgeo =
          mesh.name.includes('SR_') ||
          mesh.name.includes('MapGeo') ||
          Boolean(mesh.parent?.name.includes('SR_')) ||
          (mesh.geometry?.attributes?.position?.count ?? 0) > 1500;
        if (isMapgeo) {
          mapgeoMeshCount++;
          if (mesh.castShadow) mapgeoCastShadowCount++;
        }
      });
    }

    // Place player cleanly on mid lane outside brush, step 1 settle frame, then measure 30 steady walking frames!
    p.alive = true;
    p.hp = p.maxHp;
    p.position.set(-4.0, 0, 4.0);
    p.root.position.copy(p.position);
    p.moveInputX = 0.65;
    p.moveInputZ = -0.65;
    this.visionDirty = true;
    this.updateFogAndVision();
    this.update(0.016, true);
    const stealthBefore = HeroEntity.stealthTraverseCount;
    for (let i = 0; i < 30; i++) {
      this.update(0.016, true);
    }
    const stealthDelta = HeroEntity.stealthTraverseCount - stealthBefore;
    p.moveInputX = 0;
    p.moveInputZ = 0;
    this.pushHudSnapshot();
    this.renderEngine.render();

    return {
      ok: mapgeoCastShadowCount === 0 && stealthDelta === 0,
      mode,
      mapgeoMeshCount,
      mapgeoCastShadowCount,
      stealthTraverseDelta30Frames: stealthDelta,
      renderTelemetry: this.renderEngine.getRenderTelemetry(),
    };
  }

  /**
   * v2.6.1 Comprehensive End-to-End Game Audit Harness:
   * - all4_gates_audit: tests ALL 4 Base Energy Gates (ally pass-through, enemy outside block, enemy inside two-way block) = 12 assertions!
   * - frame_gate_blue / frame_gate_red: frames 3D camera directly on Blue Top Gate & Red Bot Gate with hero standing right in front!
   * - full_map_walk_audit: walks 16 long-distance A* legs spanning EVERY jungle camp, pit, river, lane, and base!
   * - audit_all_35_champions_skills: live-tests ALL 35 champions x (Auto-Attack + Q/W/E/R) = 175 casts against real targets!
   * - complete_match_lifecycle: tests jungle smite, fountain shop buy/sell, turret & inhibitor siege, and full Nexus destruction!
   */
  public verifyV261FullAudit(
    mode:
      | 'all4_gates_audit'
      | 'frame_gate_blue'
      | 'frame_gate_red'
      | 'full_map_walk_audit'
      | 'audit_all_35_champions_skills'
      | 'complete_match_lifecycle',
  ): Record<string, unknown> {
    if (!this.playerHero || !this.battlefield) return { ok: false, reason: 'not_started' };
    const p = this.playerHero;
    const bf = this.battlefield;

    if (mode === 'all4_gates_audit') {
      const checks: Array<{
        gate: string;
        test: string;
        reached: boolean;
        endDist: number;
        ok: boolean;
      }> = [];

      for (const gate of RIFT_BASE_GATE_SPOTS) {
        const enemyTeam: Team = gate.team === 'blue' ? 'red' : 'blue';
        // Outward normal in Three.js under rotation.y = yaw is (sin(yaw), cos(yaw))
        const nx = Math.sin(gate.yaw);
        const nz = Math.cos(gate.yaw);
        const outsidePt = new THREE.Vector3(gate.pos.x + nx * 4.5, 0, gate.pos.z + nz * 4.5);
        const insidePt = new THREE.Vector3(gate.pos.x - nx * 4.5, 0, gate.pos.z - nz * 4.5);

        const walkStraight = (from: THREE.Vector3, to: THREE.Vector3, team: Team) => {
          const cur = from.clone();
          for (let s = 0; s < 48; s++) {
            const dx = to.x - cur.x;
            const dz = to.z - cur.z;
            const dist = Math.hypot(dx, dz);
            if (dist < 0.45) break;
            cur.x += (dx / dist) * 0.35;
            cur.z += (dz / dist) * 0.35;
            clampToRiftArena(cur, 0.72, team);
          }
          const endDist = cur.distanceTo(to);
          return { reached: endDist <= 1.5, endDist: Number(endDist.toFixed(2)) };
        };

        // 1. Ally walks straight from outside -> inside (MUST PASS)
        const allyRes = walkStraight(outsidePt, insidePt, gate.team);
        checks.push({ gate: gate.id, test: 'ally_outside_to_inside', ...allyRes, ok: allyRes.reached === true });

        // 2. Enemy walks straight from outside -> inside (MUST BE BLOCKED)
        const enemyIn = walkStraight(outsidePt, insidePt, enemyTeam);
        checks.push({ gate: gate.id, test: 'enemy_outside_blocked', ...enemyIn, ok: enemyIn.reached === false });

        // 3. Enemy walks straight from inside -> outside (MUST BE BLOCKED TWO-WAY — no teleport-out exploit!)
        const enemyOut = walkStraight(insidePt, outsidePt, enemyTeam);
        checks.push({ gate: gate.id, test: 'enemy_inside_blocked', ...enemyOut, ok: enemyOut.reached === false });
      }

      return {
        ok: checks.every((c) => c.ok),
        mode,
        totalChecks: checks.length,
        failedChecks: checks.filter((c) => !c.ok),
        checks,
      };
    }

    if (mode === 'frame_gate_blue' || mode === 'frame_gate_red') {
      const gate =
        mode === 'frame_gate_blue'
          ? RIFT_BASE_GATE_SPOTS.find((g) => g.id === 'blue_gate_top')!
          : RIFT_BASE_GATE_SPOTS.find((g) => g.id === 'red_gate_bot')!;
      const nx = Math.sin(gate.yaw);
      const nz = Math.cos(gate.yaw);
      p.alive = true;
      p.hp = p.maxHp;
      p.position.set(gate.pos.x + nx * 3.2, 0, gate.pos.z + nz * 3.2);
      clampToRiftArena(p.position, p.radius, p.team);
      p.root.position.copy(p.position);
      p.facingYaw = Math.atan2(-nx, -nz);
      this.renderEngine.setCameraPeekTarget(gate.pos.x, gate.pos.z);
      this.renderEngine.followTarget(gate.pos, 0.016, true);
      this.visionDirty = true;
      this.updateFogAndVision();
      this.update(0.016, true);
      this.pushHudSnapshot();
      this.renderEngine.render();
      return { ok: true, mode, gateId: gate.id, gatePos: { x: gate.pos.x, z: gate.pos.z }, span: gate.span };
    }

    if (mode === 'full_map_walk_audit') {
      const legs: Array<{ name: string; from: [number, number]; to: [number, number]; team: Team }> = [
        { name: 'blue_fountain_to_blue_buff', from: [0.08, 0.91], to: [0.26, 0.48], team: 'blue' },
        { name: 'blue_buff_to_gromp', from: [0.26, 0.48], to: [0.16, 0.46], team: 'blue' },
        { name: 'blue_gromp_to_wolves', from: [0.16, 0.46], to: [0.26, 0.56], team: 'blue' },
        { name: 'blue_wolves_to_raptors', from: [0.26, 0.56], to: [0.48, 0.65], team: 'blue' },
        { name: 'blue_raptors_to_red_buff', from: [0.48, 0.65], to: [0.53, 0.73], team: 'blue' },
        { name: 'blue_red_buff_to_krugs', from: [0.53, 0.73], to: [0.57, 0.82], team: 'blue' },
        { name: 'blue_krugs_to_bot_lane', from: [0.57, 0.82], to: [0.86, 0.86], team: 'blue' },
        { name: 'bot_lane_to_dragon_pit', from: [0.86, 0.86], to: [0.66, 0.71], team: 'blue' },
        { name: 'dragon_pit_to_mid_center', from: [0.66, 0.71], to: [0.50, 0.50], team: 'blue' },
        { name: 'mid_center_to_baron_pit', from: [0.50, 0.50], to: [0.34, 0.29], team: 'blue' },
        { name: 'baron_pit_to_top_lane', from: [0.34, 0.29], to: [0.14, 0.14], team: 'blue' },
        { name: 'top_lane_to_red_krugs', from: [0.14, 0.14], to: [0.43, 0.18], team: 'red' },
        { name: 'red_krugs_to_red_buff', from: [0.43, 0.18], to: [0.48, 0.27], team: 'red' },
        { name: 'red_buff_to_red_raptors', from: [0.48, 0.27], to: [0.53, 0.35], team: 'red' },
        { name: 'red_raptors_to_red_bluebuff', from: [0.53, 0.35], to: [0.75, 0.54], team: 'red' },
        { name: 'red_bluebuff_to_red_fountain', from: [0.75, 0.54], to: [0.91, 0.09], team: 'red' },
      ];
      const results: Array<{ name: string; ok: boolean; endDist: number; waypoints: number }> = [];
      for (const leg of legs) {
        const start = uvToRiftWorld(leg.from[0], leg.from[1]);
        const goal = uvToRiftWorld(leg.to[0], leg.to[1]);
        const path = findRiftPath(start, goal, leg.team);
        const targets = path && path.length > 0 ? path : [goal];
        const cur = start.clone();
        let wpIdx = 0;
        for (let step = 0; step < 340; step++) {
          if (wpIdx >= targets.length) break;
          const wp = targets[wpIdx];
          const dx = wp.x - cur.x;
          const dz = wp.z - cur.z;
          const d = Math.hypot(dx, dz);
          if (d < 0.75) {
            wpIdx++;
            continue;
          }
          cur.x += (dx / d) * 0.45;
          cur.z += (dz / d) * 0.45;
          clampToRiftArena(cur, 0.72, leg.team);
        }
        const endDist = Number(cur.distanceTo(goal).toFixed(2));
        results.push({ name: leg.name, ok: endDist <= 2.4, endDist, waypoints: path ? path.length : 0 });
      }
      return {
        ok: results.every((r) => r.ok),
        mode,
        passed: results.filter((r) => r.ok).length,
        total: results.length,
        failed: results.filter((r) => !r.ok),
        results,
      };
    }

    if (mode === 'audit_all_35_champions_skills') {
      // Clear minions & pause bots at fountains so our 35-champion x 4-skill + AA combat audit runs in a pure, deterministic arena!
      for (const m of bf.minions) {
        m.alive = false;
        m.hp = 0;
      }
      const enemyDummy = this.heroes.find((h) => h.team === 'red')!;
      const allyDummy = this.heroes.find((h) => h.team === 'blue' && h !== p)!;
      const savedPos = this.heroes.map((h) => ({ h, pos: h.position.clone(), hp: h.hp }));
      for (const h of this.heroes) {
        if (h !== enemyDummy && h !== allyDummy) {
          const f = this.getFountainPosition(h.team);
          h.position.copy(f);
          h.root.position.copy(f);
        }
      }

      const failures: Array<{ hero: string; slot: string; reason: string }> = [];
      const zeroDmgAttackSkills: string[] = [];
      const summary: Array<{ hero: string; aaOk: boolean; qOk: boolean; wOk: boolean; eOk: boolean; rOk: boolean }> = [];
      const prevConfig = p.config;
      const prevLevel = p.level;
      const prevSkillRanks = { ...p.skillRanks };

      // Helper to test a single hero's AA + Q/W/E/R using live executeAutoAttack & executeHeroSkill!
      for (const cfg of HERO_LIST) {
        p.config = cfg;
        p.name = cfg.name;
        p.level = 9;
        p.maxHp = 2200;
        p.hp = 1600; // slightly wounded so self-heal/shield skills register cleanly!
        p.maxResource = 1200;
        p.resource = 1200;
        p.skillRanks = { Q: 3, W: 3, E: 3, R: 2 };
        p.cooldowns = { Q: 0, W: 0, E: 0, R: 0 };
        p.recasts = {};
        p.statuses = [];
        p.heroBuffs = {};
        p.shield = 0;
        p.attackCooldown = 0;

        // Place caster at open mid center (0, 0), ally wounded nearby (-2.6, 2.6), enemy dummy in front along (+1, -1)
        const dirX = Math.SQRT1_2;
        const dirZ = -Math.SQRT1_2;

        const resetArena = (enemyDist: number) => {
          this.clearPendingSkillCasts();
          this.projectiles.clearAll();
          for (const z of this.persistentZones) {
            this.scene.remove(z.mesh);
            disposeObject3D(z.mesh);
          }
          this.persistentZones.length = 0;
          this.activeChannels.length = 0;
          for (const sm of bf.summons) {
            sm.alive = false;
            sm.hp = 0;
          }

          p.alive = true;
          p.hp = 1600;
          p.maxHp = 2200;
          p.resource = 1200;
          p.shield = 0;
          p.statuses = [];
          p.heroBuffs = {};
          p.cooldowns = { Q: 0, W: 0, E: 0, R: 0 };
          p.recasts = {};
          p.attackCooldown = 0;
          p.castLockTimer = 0;
          p.castWindupTimer = 0;
          p.castWindupLabel = '';
          p.backswingTimer = 0;
          p.rivenRTimer = 0;
          p.vayneQBuffTimer = 0;
          p.vayneRTimer = 0;
          p.garenQBuffTimer = 0;
          p.dariusWBuffTimer = 0;
          this.tempVisionReveals.length = 0;
          this.playerMoveTarget = null;
          p.moveInputX = 0;
          p.moveInputZ = 0;
          p.position.set(0, 0, 0);
          p.root.position.set(0, 0, 0);
          p.facingYaw = Math.atan2(dirX, dirZ);

          enemyDummy.alive = true;
          enemyDummy.maxHp = 4000;
          enemyDummy.hp = 4000;
          enemyDummy.shield = 0;
          enemyDummy.statuses = [];
          enemyDummy.heroBuffs = {};
          enemyDummy.marks = {};
          enemyDummy.moveInputX = 0;
          enemyDummy.moveInputZ = 0;
          enemyDummy.position.set(dirX * enemyDist, 0, dirZ * enemyDist);
          enemyDummy.root.position.copy(enemyDummy.position);

          allyDummy.alive = true;
          allyDummy.maxHp = 2000;
          allyDummy.hp = 1000;
          allyDummy.shield = 0;
          allyDummy.statuses = [];
          allyDummy.position.set(-2.2, 0, 2.2);
          allyDummy.root.position.copy(allyDummy.position);

          this.visionDirty = true;
          this.updateFogAndVision();
        };

        // Test Auto-Attack
        let aaOk = false;
        try {
          resetArena(Math.max(1.8, Math.min(cfg.stats.attackRange - 0.5, 5.5)));
          const hp0 = enemyDummy.hp;
          executeAutoAttack(p, enemyDummy, this);
          for (let t = 0; t < 16; t++) {
            this.projectiles.update(0.04, this);
          }
          aaOk = enemyDummy.hp < hp0 && Number.isFinite(enemyDummy.hp);
          if (!aaOk) failures.push({ hero: cfg.id, slot: 'AA', reason: `no_damage (hp ${hp0} -> ${enemyDummy.hp})` });
        } catch (err) {
          failures.push({ hero: cfg.id, slot: 'AA', reason: `exception: ${String(err)}` });
        }

        const slotOk: Record<SkillSlot, boolean> = { Q: false, W: false, E: false, R: false };
        for (const slot of ['Q', 'W', 'E', 'R'] as SkillSlot[]) {
          try {
            const sk = cfg.skills[slot];
            // Position enemy well inside skill range (clamp [2.0, 6.2] so melee, dash, cone, AoE, and linear skillshots all connect!)
            const dist = Math.max(2.0, Math.min(Math.max(2.2, sk.range * 0.65), 6.2));
            resetArena(dist);

            // Special realistic prerequisite setups for combo-gated ultimates / skills:
            // - Yasuo R requires an airborne/knockup enemy!
            if (cfg.id === 'yasuo' && slot === 'R') {
              enemyDummy.addStatus({ id: 'audit_knockup', type: 'knockup', duration: 1.0, value: 1 });
            }
            const hpBefore = enemyDummy.hp;
            const allyHpBefore = allyDummy.hp;
            const selfHpBefore = p.hp;
            const selfShieldBefore = p.shield;
            const allyShieldBefore = allyDummy.shield;
            const posBefore = p.position.clone();
            const enemyPosBefore = enemyDummy.position.clone();
            const zonesBefore = this.persistentZones.length;
            const luxZonesBefore = bf.luxZones.length;
            const zedShadowsBefore = bf.zedShadows.length;
            const revealsBefore = this.tempVisionReveals.length;
            const wallsBefore = this.projectiles.getWindWalls().length;
            const summonsBefore = bf.summons.filter((s) => s.alive).length;

            const castPayload = {
              slot,
              dirX,
              dirZ,
              targetX: enemyDummy.position.x,
              targetZ: enemyDummy.position.z,
              targetUnit: enemyDummy,
              isSmartCast: true,
            };
            const ok = executeHeroSkill(p, castPayload, this);

            // Advance projectiles, dashes, channels (Lux R 0.65s), persistent zones (Fizz R 1.15s) & delayed bursts for 1.7s
            let recastFired = false;
            for (let t = 0; t < 34; t++) {
              const dt = 0.05;
              // For two-part damaging recasts (Lux E detonation, Riven R2 Wind Slash), also verify 2nd recast hits!
              if (!recastFired && t === 6 && p.recasts[slot] && ((cfg.id === 'lux' && slot === 'E') || (cfg.id === 'riven' && slot === 'R'))) {
                recastFired = true;
                executeHeroSkill(p, castPayload, this);
              }
              p.update(dt, this);
              enemyDummy.update(dt, this);
              allyDummy.update(dt, this);
              this.projectiles.update(dt, this);
              this.updatePersistentZonesAndChannels(dt);
              for (const sm of bf.summons) {
                if (sm.alive) sm.update(dt, this);
              }
            }

            const dmg = hpBefore - enemyDummy.hp;
            const enemyCC = enemyDummy.statuses.length > 0 || enemyDummy.position.distanceTo(enemyPosBefore) > 0.6;
            const marked = Object.keys(enemyDummy.marks).length > 0;
            const healed = p.hp > selfHpBefore + 2 || allyDummy.hp > allyHpBefore + 2;
            const shielded = p.shield > selfShieldBefore + 2 || allyDummy.shield > allyShieldBefore + 2;
            const moved = p.position.distanceTo(posBefore) > 0.7;
            const buffed =
              Object.keys(p.heroBuffs).length > 0 ||
              p.statuses.length > 0 ||
              Object.keys(p.recasts).length > 0 ||
              p.rivenRTimer > 0 ||
              p.vayneQBuffTimer > 0 ||
              p.vayneRTimer > 0 ||
              p.garenQBuffTimer > 0 ||
              p.dariusWBuffTimer > 0;
            const spawned =
              this.persistentZones.length > zonesBefore ||
              bf.luxZones.length > luxZonesBefore ||
              bf.zedShadows.length > zedShadowsBefore ||
              this.tempVisionReveals.length > revealsBefore ||
              this.projectiles.getWindWalls().length > wallsBefore ||
              bf.summons.filter((s) => s.alive).length > summonsBefore;
            const hasNaN =
              !Number.isFinite(enemyDummy.hp) ||
              !Number.isFinite(p.hp) ||
              !Number.isFinite(p.position.x) ||
              !Number.isFinite(p.position.z);

            const isPassiveSlot = cfg.id === 'vayne' && slot === 'W';
            const passed =
              !hasNaN &&
              (isPassiveSlot || (ok && (dmg > 0 || enemyCC || marked || healed || shielded || moved || buffed || spawned)));
            slotOk[slot] = passed;
            if (passed && !isPassiveSlot && dmg <= 0 && (sk.indicatorType === 'line' || sk.indicatorType === 'cone' || sk.indicatorType === 'circle' || sk.indicatorType === 'target')) {
              zeroDmgAttackSkills.push(`${cfg.id}.${slot}(${sk.indicatorType},range=${sk.range},dist=${dist.toFixed(1)},marked=${marked},moved=${moved},buffed=${buffed},spawned=${spawned})`);
            }
            if (!passed) {
              failures.push({
                hero: cfg.id,
                slot,
                reason: hasNaN
                  ? 'NaN_state'
                  : !ok
                    ? 'cast_returned_false'
                    : `zero_observable_effect (dmg=${Math.round(dmg)}, range=${sk.range}, dist=${dist.toFixed(1)})`,
              });
            }
          } catch (err) {
            failures.push({ hero: cfg.id, slot, reason: `exception: ${String(err)}` });
          }
        }

        summary.push({ hero: cfg.id, aaOk, qOk: slotOk.Q, wOk: slotOk.W, eOk: slotOk.E, rOk: slotOk.R });
      }

      // Restore hero state cleanly
      p.config = prevConfig;
      p.name = prevConfig.name;
      p.level = prevLevel;
      p.skillRanks = prevSkillRanks;
      p.maxHp = prevConfig.stats.maxHp;
      p.hp = p.maxHp;
      this.clearPendingSkillCasts();
      this.projectiles.clearAll();
      for (const s of savedPos) {
        s.h.alive = true;
        s.h.hp = Math.min(s.h.maxHp, Math.max(100, s.hp));
        s.h.position.copy(s.pos);
        s.h.root.position.copy(s.pos);
      }

      return {
        ok: failures.length === 0,
        mode,
        championsAudited: HERO_LIST.length,
        totalCastsAudited: HERO_LIST.length * 5,
        failureCount: failures.length,
        failures,
        zeroDmgAttackSkills,
        summary,
      };
    }

    // complete_match_lifecycle: test BUG-4/BUG-5 combat rules + Fountain Shop buy/sell + full T1->T2->T3->Inhib->TwinNexus->Nexus Victory!
    p.alive = true;
    p.hp = p.maxHp;
    p.gold = 3500;
    const fountain = this.getFountainPosition(p.team);
    p.position.copy(fountain);
    p.root.position.copy(fountain);
    const sword = ITEM_BY_ID.get('long_sword')!;
    const buyOk = this.buyPlayerItem(sword);
    const sellOk = buyOk && this.sellPlayerItem(0);

    // BUG-4 Regression: Manual drag-aim picks enemy near cursor/reticle (enemyB) instead of blindly choosing closer smartTarget (enemyA)
    const redHeroes = this.heroes.filter((h) => h.team === 'red');
    const enemyA = redHeroes[0];
    const enemyB = redHeroes[1];
    p.position.set(0, 0, 0);
    p.root.position.set(0, 0, 0);
    enemyA.alive = true;
    enemyA.hp = 800;
    enemyA.position.set(2.5, 0, 0);
    enemyA.root.position.copy(enemyA.position);
    enemyB.alive = true;
    enemyB.hp = 1800;
    enemyB.position.set(-4.2, 0, 0);
    enemyB.root.position.copy(enemyB.position);
    this.visionDirty = true;
    this.updateFogAndVision();
    const aimedPick = this.findUnitNearPoint(p, -4.0, 0, 10, 2.5);
    const bug4ManualAimOk = aimedPick?.uid === enemyB.uid;

    // BUG-5a Regression: Airborne (knockup) & Zhonya's Stasis block auto-attacks!
    p.statuses = [];
    p.stasisTimer = 0;
    p.attackCooldown = 0;
    const hpBeforeAirborne = enemyA.hp;
    p.addStatus({ id: 'test_ku', type: 'knockup', duration: 0.8, value: 1 });
    this.executeHeroAutoAttack(p, 'hero');
    const airborneBlockedOk = enemyA.hp === hpBeforeAirborne;
    p.statuses = [];
    p.attackCooldown = 0;
    p.stasisTimer = 0.8;
    this.executeHeroAutoAttack(p, 'hero');
    const stasisBlockedOk = enemyA.hp === hpBeforeAirborne;
    p.stasisTimer = 0;
    p.statuses = [];

    // BUG-5b Regression: Red-side hero CANNOT target Blue player hidden inside Cluster 13 Mid Banana Brush (symmetric vision check!)
    const redFountain = this.getFountainPosition('red');
    for (const h of redHeroes) {
      if (h !== enemyA) {
        h.position.copy(redFountain);
        h.root.position.copy(redFountain);
      }
    }
    p.brushRevealTimer = 0;
    p.position.set(-13.56, 0, -11.61); // dead-center inside official Cluster 13 Mid Top-Left River Banana Brush
    p.root.position.copy(p.position);
    enemyA.position.set(-5.0, 0, -4.5); // outside brush, well within 12u target range
    enemyA.root.position.copy(enemyA.position);
    this.visionDirty = true;
    this.updateFogAndVision();
    const redSmartTarget = this.findSmartTarget(enemyA, 12);
    const bug5SymmetricBrushOk = p.inBrushIndex >= 0 && redSmartTarget?.uid !== p.uid;

    // Destroy Mid Red T1 -> T2 -> T3 -> Inhibitor -> Twin Nexus Turrets (tier 4) -> Nexus in authentic LoL order!
    const redMidT1 = bf.turrets.find((t) => t.team === 'red' && t.lane === 'mid' && t.tier === 1)!;
    const redMidT2 = bf.turrets.find((t) => t.team === 'red' && t.lane === 'mid' && t.tier === 2)!;
    const redMidT3 = bf.turrets.find((t) => t.team === 'red' && t.lane === 'mid' && t.tier === 3)!;
    const redMidInhib = bf.coreStructures.find((c) => c.team === 'red' && c.lane === 'mid' && c.kind === 'inhibitor')!;
    const redNexusTwins = bf.turrets.filter((t) => t.team === 'red' && t.tier === 4);
    const redNexus = bf.coreStructures.find((c) => c.team === 'red' && c.kind === 'nexus')!;

    const t2InvulnInitially = this.isStructureInvulnerable(redMidT2);
    const nexusInvulnInitially = this.isStructureInvulnerable(redNexus);
    // Knock down Mid lane T1 -> T2 -> T3 -> Inhibitor
    for (const st of [redMidT1, redMidT2, redMidT3, redMidInhib]) {
      this.dealDamage(p, st, st.maxHp * 3, 'true');
    }
    const twinsVulnAfterInhib = redNexusTwins.length === 2 && redNexusTwins.every((t) => !this.isStructureInvulnerable(t));
    const nexusInvulnBeforeTwins = this.isStructureInvulnerable(redNexus);
    // Knock down BOTH Twin Nexus Turrets (门牙塔)
    for (const tw of redNexusTwins) {
      this.dealDamage(p, tw, tw.maxHp * 3, 'true');
    }
    const nexusVulnerableNow = !this.isStructureInvulnerable(redNexus);
    this.dealDamage(p, redNexus, redNexus.maxHp * 3, 'true');
    // Step nexus explosion sequence to trigger match-end screen cleanly!
    for (let i = 0; i < 65; i++) {
      this.update(0.08, true);
    }
    this.pushHudSnapshot();
    this.renderEngine.render();

    return {
      ok:
        buyOk &&
        sellOk &&
        bug4ManualAimOk &&
        airborneBlockedOk &&
        stasisBlockedOk &&
        bug5SymmetricBrushOk &&
        t2InvulnInitially &&
        nexusInvulnInitially &&
        twinsVulnAfterInhib &&
        nexusInvulnBeforeTwins &&
        nexusVulnerableNow &&
        this.winner === 'blue',
      mode,
      buyOk,
      sellOk,
      bug4ManualAimOk,
      airborneBlockedOk,
      stasisBlockedOk,
      bug5SymmetricBrushOk,
      t2InvulnInitially,
      nexusInvulnInitially,
      twinsVulnAfterInhib,
      nexusInvulnBeforeTwins,
      nexusVulnerableNow,
      winner: this.winner,
    };
  }

  // ===== v2.8.0 Wave 3 Verification Public Methods (Modules 5 & 8) =====

  private resolveVerifyHero(which: 'player' | 'enemy'): HeroEntity | null {
    if (which === 'player') return this.playerHero;
    return (
      this.enemyHero ??
      this.heroes.find((h) => h.team !== this.localTeam && h.alive) ??
      this.heroes.find((h) => h.team !== this.localTeam) ??
      null
    );
  }

  public verifyKillHero(which: 'player' | 'enemy', respawnSec?: number): Record<string, unknown> {
    const victim = this.resolveVerifyHero(which);
    if (!victim) return { ok: false, reason: 'hero_not_found' };
    if (!victim.alive) {
      victim.alive = true;
      victim.hp = victim.maxHp;
      victim.resetDeathVisualOnly();
    }
    this.visionDirty = true;
    this.updateFogAndVision();
    const killer =
      which === 'player'
        ? (this.enemyHero ?? this.heroes.find((h) => h.team !== victim.team) ?? victim)
        : (this.playerHero ?? victim);
    if (which === 'player' && victim.recentDamageLog.length === 0 && killer !== victim) {
      victim.recordIncomingDamage(killer.uid, killer.displayName, killer.config.id, 'physical', Math.round(victim.maxHp), this.elapsedSec);
    }
    this.handleUnitDeath(killer, victim);
    if (typeof respawnSec === 'number' && Number.isFinite(respawnSec)) {
      victim.respawnTimer = Math.max(0.5, respawnSec);
    }
    if (victim === this.playerHero) {
      this.playerMoveTarget = null;
      this.holdingAutoAttack = false;
    }
    this.updateFogAndVision();
    this.pushHudSnapshot();
    return {
      ok: true,
      which,
      uid: victim.uid,
      heroId: victim.config.id,
      alive: victim.alive,
      fogHidden: victim.fogHidden,
      rootVisible: victim.root.visible,
      deathVisibleToViewer: victim.deathVisibleToViewer,
      isShowingDeathCorpse: victim.isShowingDeathCorpse(),
      respawnTimer: Number(victim.respawnTimer.toFixed(2)),
      currentClip: victim.animator?.getCurrentClipName() ?? null,
    };
  }

  public verifyGetDeathVisualState(which: 'player' | 'enemy'): Record<string, unknown> {
    const h = this.resolveVerifyHero(which);
    if (!h) return { ok: false, reason: 'hero_not_found' };

    let opacity = 1.0;
    let foundSkinnedMat = false;
    h.root.traverse((obj) => {
      if (foundSkinnedMat) return;
      const m = obj as THREE.Mesh;
      if (!m.isMesh || !m.material) return;
      const isSkinned = Boolean(m.customDepthMaterial);
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (!mat || typeof mat.opacity !== 'number') continue;
        if (isSkinned) {
          opacity = mat.opacity;
          foundSkinnedMat = true;
          return;
        }
      }
    });

    const driver = (
      h.animator as unknown as {
        lolDriver?: { getBoneMatrixChecksum?: () => number; getAnimTime?: () => number };
      } | null
    )?.lolDriver;

    return {
      ok: true,
      which,
      uid: h.uid,
      heroId: h.config.id,
      alive: h.alive,
      rootVisible: h.root.visible,
      fogHidden: h.fogHidden,
      deathVisibleToViewer: h.deathVisibleToViewer,
      isShowingDeathCorpse: h.isShowingDeathCorpse(),
      deathAnimElapsed: Number(h.deathAnimElapsed.toFixed(3)),
      deathClipDuration: Number(h.deathClipDuration.toFixed(3)),
      deathHoldDuration: Number(h.deathHoldDuration.toFixed(3)),
      deathFadeDuration: Number(h.deathFadeDuration.toFixed(3)),
      sinkY: Number(h.getDeathSinkY().toFixed(4)),
      rootY: Number(h.root.position.y.toFixed(4)),
      opacity: Number(opacity.toFixed(3)),
      currentClip: h.animator?.getCurrentClipName() ?? null,
      isClipFinished: h.animator?.isClipFinished() ?? false,
      animTime: Number((driver?.getAnimTime?.() ?? 0).toFixed(4)),
      boneChecksum: Number((driver?.getBoneMatrixChecksum?.() ?? 0).toFixed(4)),
      respawnTimer: Number(h.respawnTimer.toFixed(2)),
    };
  }

  public async verifyAuditAll35LanimMappings(): Promise<Record<string, unknown>> {
    const keys: Array<import('../types/hero').AnimationKey> = [
      'idle',
      'run',
      'attack',
      'spellQ',
      'spellW',
      'spellE',
      'spellR',
      'recall',
      'death',
    ];
    const staticFailures: Array<{ heroId: HeroId; key: string; clip: string; motion: number }> = [];
    const missingDeathHeroes: HeroId[] = [];
    const loadFailures: HeroId[] = [];
    const deathClampChecks: Array<{
      heroId: HeroId;
      clip: string;
      dur: number;
      startChecksum: number;
      endChecksum: number;
      holdChecksum: number;
      finished: boolean;
      passed: boolean;
    }> = [];
    const clampSampleSet = new Set<HeroId>(['garen', 'darius', 'khazix', 'thresh']);
    const heroes: Record<string, Record<string, { clip: string; motion: number; dur: number }>> = {};
    let totalKeysChecked = 0;
    let nonStaticKeysCount = 0;

    const batchSize = 6;
    for (let start = 0; start < HERO_LIST.length; start += batchSize) {
      const batch = HERO_LIST.slice(start, start + batchSize);
      const results = await Promise.all(
        batch.map(async (cfg) => {
          const loaded = await loadLolModelFromSources(cfg.championKey, 0, cfg.targetHeight, cfg.modelYawOffset);
          return { cfg, loaded };
        }),
      );

      for (const { cfg, loaded } of results) {
        if (!loaded) {
          loadFailures.push(cfg.id);
          continue;
        }
        const ctrl = new AnimationController(
          {
            kind: 'lmesh',
            root: loaded.root,
            lolDriver: loaded.driver,
            sourcePath: `./assets/lol_models/models/${cfg.championKey}_0.lmesh`,
          },
          cfg.animationMap,
          cfg.id,
        );
        const summary = ctrl.getResolvedSummary();
        heroes[cfg.id] = summary;

        for (const k of keys) {
          totalKeysChecked++;
          const entry = summary[k];
          if (entry && entry.clip && entry.motion >= MIN_CLIP_MOTION) {
            nonStaticKeysCount++;
          } else {
            staticFailures.push({
              heroId: cfg.id,
              key: k,
              clip: entry?.clip ?? '',
              motion: entry?.motion ?? 0,
            });
          }
        }
        if (!summary.death?.clip || !summary.death.clip.toLowerCase().includes('death')) {
          missingDeathHeroes.push(cfg.id);
        }

        if (clampSampleSet.has(cfg.id) && summary.death?.clip) {
          const drv = loaded.driver;
          drv.playClip(summary.death.clip, false, 1.0);
          const startChecksum = drv.getBoneMatrixChecksum();
          const dur = drv.getClipDuration(summary.death.clip);
          const steps = Math.ceil((dur + 0.1) / 0.05);
          for (let s = 0; s < steps; s++) drv.update(0.05);
          const endChecksum = drv.getBoneMatrixChecksum();
          const finished = drv.isFinished();
          for (let s = 0; s < 30; s++) drv.update(0.05);
          const holdChecksum = drv.getBoneMatrixChecksum();
          deathClampChecks.push({
            heroId: cfg.id,
            clip: summary.death.clip,
            dur: Number(dur.toFixed(3)),
            startChecksum,
            endChecksum,
            holdChecksum,
            finished,
            passed: finished && endChecksum === holdChecksum && endChecksum !== startChecksum,
          });
        }

        ctrl.dispose();
        disposeObject3D(loaded.root);
      }
    }

    const activeHeroes = this.heroes.map((h) => ({
      uid: h.uid,
      heroId: h.config.id,
      currentClip: h.animator?.getCurrentClipName() ?? null,
      resolved: h.animator?.getResolvedSummary() ?? null,
    }));

    return {
      ok:
        loadFailures.length === 0 &&
        staticFailures.length === 0 &&
        missingDeathHeroes.length === 0 &&
        deathClampChecks.every((c) => c.passed),
      totalHeroes: HERO_LIST.length,
      totalKeysChecked,
      nonStaticKeysCount,
      loadFailures,
      staticFailures,
      missingDeathHeroes,
      deathClampChecks,
      heroes,
      activeHeroes,
    };
  }

  public async verifySetupGarenPriorityTest(opts?: {
    heroId?: HeroId;
    enemyDist?: number;
    enemy2Dist?: number;
    enemy2HpRatio?: number;
    minionDist?: number;
    enemyHpRatio?: number;
  }): Promise<Record<string, unknown>> {
    if (!this.playerHero || !this.battlefield) return { ok: false, reason: 'no_world' };
    const wantHero = opts?.heroId ?? 'garen';
    if (this.playerHero.config.id !== wantHero) {
      await this.debugSwitchPlayerHero(wantHero);
    }
    const p = this.playerHero;
    if (!p) return { ok: false, reason: 'no_player' };

    this.clearPendingSkillCasts();
    this.projectiles.clearAll();
    this.disposeLaneGuidanceVisual();
    this.renderEngine.clearCameraPeek();
    this.lockedTargetUid = null;
    this.lastAutoAttackTarget = null;
    this.holdingAutoAttack = false;
    this.playerMoveTarget = null;

    while (p.level < 6) p.gainXp(600);
    p.alive = true;
    p.resetDeathVisualOnly();
    p.skillRanks = { Q: 2, W: 1, E: 1, R: 1 };
    p.cooldowns = { Q: 0, W: 0, E: 0, R: 0 };
    p.recasts = {};
    p.statuses = [];
    p.heroBuffs = {};
    p.garenQBuffTimer = 0;
    p.garenESpinTimer = 0;
    p.attackCooldown = 0;
    p.castLockTimer = 0;
    p.castWindupTimer = 0;
    p.backswingTimer = 0;
    p.hp = p.maxHp;
    p.resource = p.maxResource;
    p.moveInputX = 0;
    p.moveInputZ = 0;
    p.position.set(0, 0, 0);
    p.root.position.set(0, 0, 0);
    p.facingYaw = Math.PI * 0.5;

    // Move all other heroes safely back to their fountains so only explicit test targets are nearby
    for (const h of this.heroes) {
      if (h === p) continue;
      const f = this.getFountainPosition(h.team);
      h.position.copy(f);
      h.root.position.copy(f);
      h.moveInputX = 0;
      h.moveInputZ = 0;
    }

    // Clear nearby lane minions around mid center so only explicitly spawned minion is in range
    for (const m of this.battlefield.minions) {
      if (m.alive && m.position.distanceTo(p.position) <= 16) {
        m.alive = false;
        m.hp = 0;
        m.root.visible = false;
      }
    }

    const enemies = this.heroes.filter((h) => h.team !== p.team);
    const enemy1 = enemies[0] ?? null;
    const enemy2 = enemies[1] ?? null;

    if (enemy1) {
      enemy1.alive = true;
      enemy1.resetDeathVisualOnly();
      enemy1.statuses = [];
      enemy1.marks = {};
      enemy1.hp = Math.max(50, Math.round(enemy1.maxHp * (opts?.enemyHpRatio ?? 1.0)));
      enemy1.position.set(opts?.enemyDist ?? 3.6, 0, 0);
      enemy1.root.position.copy(enemy1.position);
      enemy1.facingYaw = -Math.PI * 0.5;
      this.enemyHero = enemy1;
    }

    if (enemy2 && typeof opts?.enemy2Dist === 'number') {
      enemy2.alive = true;
      enemy2.resetDeathVisualOnly();
      enemy2.statuses = [];
      enemy2.marks = {};
      enemy2.hp = Math.max(50, Math.round(enemy2.maxHp * (opts?.enemy2HpRatio ?? 0.25)));
      enemy2.position.set(opts.enemy2Dist, 0, 0.35);
      enemy2.root.position.copy(enemy2.position);
      enemy2.facingYaw = -Math.PI * 0.5;
    }

    let spawnedMinion: MinionEntity | null = null;
    if (typeof opts?.minionDist === 'number') {
      const enemyTeam: Team = p.team === 'blue' ? 'red' : 'blue';
      spawnedMinion = this.battlefield.spawnTestMinion(
        enemyTeam,
        'mid',
        new THREE.Vector3(opts.minionDist, 0, -0.35),
        'melee',
      );
    }

    this.rebuildUnitCache();
    this.visionDirty = true;
    this.updateFogAndVision();
    this.renderEngine.followTarget(p.position, 0.016, true);
    this.pushHudSnapshot();
    this.renderEngine.render();

    return {
      ok: true,
      playerUid: p.uid,
      heroId: p.config.id,
      effectiveRange: Number(p.getEffectiveAttackRange().toFixed(2)),
      targetPriority: this.targetPriority,
      enemy1: enemy1
        ? { uid: enemy1.uid, heroId: enemy1.config.id, hp: Math.round(enemy1.hp), dist: Number(enemy1.position.distanceTo(p.position).toFixed(2)) }
        : null,
      enemy2:
        enemy2 && typeof opts?.enemy2Dist === 'number'
          ? { uid: enemy2.uid, heroId: enemy2.config.id, hp: Math.round(enemy2.hp), dist: Number(enemy2.position.distanceTo(p.position).toFixed(2)) }
          : null,
      minion: spawnedMinion
        ? { uid: spawnedMinion.uid, hp: Math.round(spawnedMinion.hp), dist: Number(spawnedMinion.position.distanceTo(p.position).toFixed(2)) }
        : null,
    };
  }

  public verifyPressAutoAttack(mode: AttackTargetMode = 'hero'): Record<string, unknown> {
    const p = this.playerHero;
    if (!p) return { ok: false, reason: 'no_player' };
    this.rebuildUnitCache();
    this.visionDirty = true;
    this.updateFogAndVision();
    this.lastAutoAttackTarget = null;
    this.executeHeroAutoAttack(p, mode);
    this.pushHudSnapshot();
    const hit = this.verifyGetLastAutoAttackTarget();
    return {
      ok: Boolean(hit),
      target: hit,
      playerPos: { x: Number(p.position.x.toFixed(2)), z: Number(p.position.z.toFixed(2)) },
      garenQBuffTimer: Number(p.garenQBuffTimer.toFixed(3)),
      attackCooldown: Number(p.attackCooldown.toFixed(3)),
      isDashing: p.isDashing(),
      currentClip: p.animator?.getCurrentClipName() ?? null,
    };
  }

  public verifySetPlayerMove(dx: number, dz: number): { ok: boolean; dx: number; dz: number } {
    this.setPlayerMove(dx, dz);
    return { ok: Boolean(this.playerHero), dx, dz };
  }

  public verifySetTargetPriority(mode: TargetPriorityMode): { ok: boolean; targetPriority: TargetPriorityMode } {
    this.setTargetPriority(mode);
    return { ok: true, targetPriority: this.targetPriority };
  }

  public verifyLockTarget(uid: string | null): { ok: boolean; lockedTargetUid: string | null } {
    if (!uid) {
      this.lockedTargetUid = null;
    } else {
      const unit = this.heroes.find((h) => h.uid === uid && h.alive && h.team !== this.localTeam && !h.isStealthed());
      this.lockedTargetUid = unit ? unit.uid : null;
    }
    this.pushHudSnapshot();
    return { ok: true, lockedTargetUid: this.lockedTargetUid };
  }

  public verifyGetLastAutoAttackTarget(): LastAutoAttackTargetInfo | null {
    return this.lastAutoAttackTarget ? { ...this.lastAutoAttackTarget } : null;
  }

  public verifyGetPendingCastState(): Record<string, unknown> {
    const casts = this.pendingSkillCasts.map((pc) => ({
      id: pc.id,
      heroUid: pc.hero.uid,
      heroId: pc.hero.config.id,
      slot: pc.payload.slot,
      remaining: Number(pc.remaining.toFixed(4)),
      total: Number(pc.total.toFixed(4)),
      uninterruptible: Boolean(pc.profile.uninterruptible),
      allowMove: Boolean(pc.profile.allowMove),
      reservedCost: pc.reservedCost,
      hasTelegraph: Boolean(pc.telegraphObj),
    }));
    const player = this.playerHero ? casts.find((c) => c.heroUid === this.playerHero!.uid) ?? null : null;
    return {
      count: casts.length,
      active: Boolean(player),
      player,
      casts,
      playerResource: this.playerHero ? Math.round(this.playerHero.resource) : 0,
      playerCooldowns: this.playerHero ? { ...this.playerHero.cooldowns } : null,
      playerCastLockTimer: this.playerHero ? Number(this.playerHero.castLockTimer.toFixed(4)) : 0,
      playerBackswingTimer: this.playerHero ? Number(this.playerHero.backswingTimer.toFixed(4)) : 0,
    };
  }

  public verifyApplyStatusToHero(
    which: 'player' | 'enemy',
    type: StatusEffect['type'],
    duration = 1.0,
    value = 1,
  ): Record<string, unknown> {
    const h = this.resolveVerifyHero(which);
    if (!h) return { ok: false, reason: 'hero_not_found' };
    h.addStatus({
      id: `verify_${type}_${Math.round(this.elapsedSec * 1000)}`,
      type,
      duration,
      value,
    });
    return {
      ok: true,
      which,
      uid: h.uid,
      statuses: h.statuses.map((s) => s.type),
    };
  }

  public verifyPlaceEnemyAllyBlocker(dist: number): Record<string, unknown> {
    const p = this.playerHero;
    const primary = this.resolveVerifyHero('enemy');
    if (!p || !primary) return { ok: false, reason: 'missing_heroes' };
    const blocker = this.heroes.find((h) => h.team !== p.team && h.uid !== primary.uid) ?? null;
    if (!blocker) return { ok: false, reason: 'no_blocker_hero' };

    const dx = primary.position.x - p.position.x;
    const dz = primary.position.z - p.position.z;
    const len = Math.max(0.01, Math.hypot(dx, dz));
    const nx = dx / len;
    const nz = dz / len;

    blocker.alive = true;
    blocker.resetDeathVisualOnly();
    blocker.statuses = [];
    blocker.hp = blocker.maxHp;
    blocker.moveInputX = 0;
    blocker.moveInputZ = 0;
    blocker.position.set(p.position.x + nx * dist, 0, p.position.z + nz * dist);
    this.clampToArena(blocker.position, blocker.radius, blocker.team);
    blocker.root.position.copy(blocker.position);
    blocker.facingYaw = Math.atan2(-nx, -nz);

    this.rebuildUnitCache();
    this.visionDirty = true;
    this.updateFogAndVision();
    return {
      ok: true,
      blockerUid: blocker.uid,
      blockerHeroId: blocker.config.id,
      blockerPos: { x: Number(blocker.position.x.toFixed(2)), z: Number(blocker.position.z.toFixed(2)) },
      blockerHp: Math.round(blocker.hp),
      blockerMaxHp: Math.round(blocker.maxHp),
      targetUid: primary.uid,
      targetHp: Math.round(primary.hp),
    };
  }

  public verifyGetActiveTetherCount(): number {
    return this.projectiles.getActiveTetherCount() + this.vfx.getActiveTetherCount();
  }

  public verifyGetUnitArmorDebug(which: 'player' | 'enemy'): Record<string, unknown> {
    const h = this.resolveVerifyHero(which);
    if (!h) return { ok: false, reason: 'hero_not_found' };
    const shredMark = h.marks.garen_e_shred;
    const shredRatio = shredMark ? Math.min(0.6, Math.max(0, shredMark.data?.ratio ?? 0.25)) : 0;
    const baseArmor = h.armor;
    const effectiveArmor = Number((baseArmor * (1 - shredRatio)).toFixed(2));
    return {
      ok: true,
      which,
      uid: h.uid,
      heroId: h.config.id,
      baseArmor,
      effectiveArmor,
      hasGarenEShred: Boolean(shredMark),
      shredRatio,
      shredRemaining: shredMark ? Number(shredMark.remaining.toFixed(2)) : 0,
      garenEHits: h.marks.garen_e_hits?.data?.stacks ?? h.marks.garen_e_hits?.data?.hits ?? 0,
    };
  }

  public verifyCastSkillWithAim(
    slot: SkillSlot,
    tx: number,
    tz: number,
    isQuickTap = false,
  ): Record<string, unknown> {
    const p = this.playerHero;
    if (!p || !p.alive) return { ok: false, reason: 'no_player' };
    this.rebuildUnitCache();
    this.visionDirty = true;
    this.updateFogAndVision();

    const skill = p.config.skills[slot];
    const dx = tx - p.position.x;
    const dz = tz - p.position.z;
    const dist = Math.hypot(dx, dz);
    const dirX = dist > 0.01 ? dx / dist : Math.sin(p.facingYaw);
    const dirZ = dist > 0.01 ? dz / dist : Math.cos(p.facingYaw);
    const distanceRatio = Math.max(0.1, Math.min(1, dist / Math.max(1, skill.range)));
    const aim: SkillAimState = {
      slot,
      dirX,
      dirZ,
      distanceRatio,
      isQuickTap,
      isCancelling: false,
    };
    const resolved = this.resolveAimTarget(p, slot, aim);
    const ok = executeHeroSkill(
      p,
      {
        slot,
        dirX: resolved.dirX,
        dirZ: resolved.dirZ,
        targetX: resolved.targetX,
        targetZ: resolved.targetZ,
        targetUnit: resolved.targetUnit,
        isSmartCast: isQuickTap,
      },
      this,
    );
    this.pushHudSnapshot();
    return {
      ok,
      slot,
      isQuickTap,
      resolved: {
        dirX: Number(resolved.dirX.toFixed(4)),
        dirZ: Number(resolved.dirZ.toFixed(4)),
        targetX: Number(resolved.targetX.toFixed(2)),
        targetZ: Number(resolved.targetZ.toFixed(2)),
        targetUid: resolved.targetUnit?.uid ?? null,
      },
      pending: (this.verifyGetPendingCastState() as { player?: unknown }).player ?? null,
    };
  }

  public getFountainAudit(): Record<string, unknown> {
    let shopkeeperCount = 0;
    let obeliskCount = 0;
    let hasWaterCausticShader = false;

    this.scene.traverse((obj) => {
      const low = (obj.name || '').toLowerCase();
      if (low.includes('shopkeeper')) shopkeeperCount++;
      if (low.includes('fountain_obelisk') || /^fountain_(blue|red)(\.glb)?$/.test(low)) obeliskCount++;
      if (obj.userData?.hasWaterCausticShader === true || low === 'fountain_water_pool_mesh') {
        hasWaterCausticShader = true;
      }
    });

    const collectShrineParts = (root: THREE.Object3D | null): string[] => {
      if (!root) return [];
      const set = new Set<string>();
      root.traverse((child) => {
        if (child !== root && child.name && child.name.startsWith('fountain_')) {
          set.add(child.name);
        }
      });
      return Array.from(set);
    };

    const blueShrine =
      this.mapRoot?.getObjectByName('fountain_shrine_blue') ??
      this.scene.getObjectByName('fountain_shrine_blue') ??
      null;
    const redShrine =
      this.mapRoot?.getObjectByName('fountain_shrine_red') ??
      this.scene.getObjectByName('fountain_shrine_red') ??
      null;

    const blueFountainPos = this.getFountainPosition('blue');
    const redFountainPos = this.getFountainPosition('red');
    const p = this.playerHero;
    const distToBlueFountain = p ? Number(p.position.distanceTo(blueFountainPos).toFixed(3)) : -1;

    return {
      shopkeeperCount,
      obeliskCount,
      hasBlueShrine: Boolean(blueShrine),
      hasRedShrine: Boolean(redShrine),
      blueShrineParts: collectShrineParts(blueShrine),
      redShrineParts: collectShrineParts(redShrine),
      hasWaterCausticShader,
      playerPos: p ? { x: Number(p.position.x.toFixed(2)), z: Number(p.position.z.toFixed(2)) } : null,
      blueFountainPos: { x: Number(blueFountainPos.x.toFixed(2)), z: Number(blueFountainPos.z.toFixed(2)) },
      redFountainPos: { x: Number(redFountainPos.x.toFixed(2)), z: Number(redFountainPos.z.toFixed(2)) },
      distToBlueFountain,
      isPlayerInFountain: this.isPlayerInFountain(),
      canPlayerUseShop: this.canPlayerUseShop(),
      hasAffordableQuickBuy: this.hasAffordableQuickBuy(),
    };
  }

  public verifySetPlayerPos(x: number, z: number): Record<string, unknown> {
    const p = this.playerHero;
    if (!p) return { ok: false, reason: 'no_player' };
    this.playerMoveTarget = null;
    p.moveInputX = 0;
    p.moveInputZ = 0;
    p.position.set(x, 0, z);
    this.clampToArena(p.position, p.radius, p.team);
    p.root.position.set(p.position.x, 0, p.position.z);
    this.renderEngine.clearCameraPeek();
    this.visionDirty = true;
    this.updateFogAndVision();
    this.renderEngine.followTarget(p.position, 0.016, true);
    this.pushHudSnapshot();
    this.renderEngine.render();
    const blueFountain = this.getFountainPosition('blue');
    return {
      ok: true,
      pos: { x: Number(p.position.x.toFixed(2)), z: Number(p.position.z.toFixed(2)) },
      distToBlueFountain: Number(p.position.distanceTo(blueFountain).toFixed(2)),
      isPlayerInFountain: this.isPlayerInFountain(),
      canPlayerUseShop: this.canPlayerUseShop(),
    };
  }

  public verifySetPlayerGold(gold: number): Record<string, unknown> {
    const p = this.playerHero;
    if (!p) return { ok: false, reason: 'no_player' };
    p.gold = Math.max(0, Math.floor(gold));
    this.pushHudSnapshot();
    const g = Math.floor(p.gold);
    return {
      ok: true,
      gold: g,
      hasAffordableQuickBuy: this.hasAffordableQuickBuy(),
      recommendedItemIds: getRecommendedNextItems(p.config.id, p.ownedItemIds, g),
    };
  }

  public getAiItemsSnapshot(): Array<{
    uid: string;
    heroId: HeroId;
    team: Team;
    alive: boolean;
    gold: number;
    distToFountain: number;
    ownedItemIds: string[];
    itemCount: number;
  }> {
    return this.heroes
      .filter((h) => h !== this.playerHero)
      .map((h) => ({
        uid: h.uid,
        heroId: h.config.id,
        team: h.team,
        alive: h.alive,
        gold: Math.floor(h.gold),
        distToFountain: Number(h.position.distanceTo(this.getFountainPosition(h.team)).toFixed(2)),
        ownedItemIds: [...h.ownedItemIds],
        itemCount: h.ownedItemIds.length,
      }));
  }

  public pushHudSnapshot(): void {
    if (!this.playerHero) return;
    this.callbacks.onHudUpdate(this.buildHudSnapshot());
  }

  public cleanupMatch(): void {
    this.running = false;
    this.activeSkillCastAudio = null;
    audioManager.clearAnnouncerQueue();
    const activeBgm = audioManager.getDiagnostics().bgmTrack;
    if (activeBgm === 'ingame_sr' || activeBgm === 'ingame_aram') {
      audioManager.stopBgm();
    }
    this.aramRelicCooldowns = [0, 0];
    this.activeAimSlot = null;
    this.activeAimState = null;
    this.activeSummonerSlot = null;
    this.activeSummonerAim = null;
    this.holdingAutoAttack = false;
    this.lockedTargetUid = null;
    this.lastAutoAttackTarget = null;
    this.clearPendingSkillCasts();
    this.pingRipples.length = 0;
    this.activeTeamPing = { blue: null, red: null };
    this.cachedVisionCircles.length = 0;
    this.teamVisionCircles.blue.length = 0;
    this.teamVisionCircles.red.length = 0;
    this.teamVisionBrushes.blue.clear();
    this.teamVisionBrushes.red.clear();
    this.lastImpactVfxAt.clear();
    this.remoteHoldAttack.clear();
    this.remoteMoveTargets.clear();
    this.remoteLockTargets.clear();
    this.guestHeroTargets.clear();
    this.pendingNetEvents = [];
    this.quickChats = [];
    this.surrenderVote = null;
    this.surrenderVoters.clear();
    this.pendingWinnerSnap = null;
    this.nexusCinematic.dispose();
    this.renderEngine.disposeNexusPostFX();
    this.renderEngine.clearCameraPeek();
    this.renderEngine.clearCinematicFocus();
    this.castIndicator.hide();
    this.disposeLaneGuidanceVisual();
    this.jungle.clear();
    this.vfx.clearAll();
    this.projectiles.clearAll();
    for (const z of this.persistentZones) {
      this.scene.remove(z.mesh);
      disposeObject3D(z.mesh);
    }
    this.persistentZones.length = 0;
    this.activeChannels.length = 0;
    this.tempVisionReveals.length = 0;
    this.cachedAllUnits.length = 0;
    this.cachedBlueEnemies.length = 0;
    this.cachedRedEnemies.length = 0;
    this.aiControllers.clear();

    if (this.guestMinionGroup) {
      this.scene.remove(this.guestMinionGroup);
      disposeObject3D(this.guestMinionGroup);
      this.guestMinionGroup = null;
      this.guestMinionPool.clear();
      this.guestWardPool.clear();
    }

    for (const h of this.heroes) {
      this.scene.remove(h.root);
      h.dispose();
    }
    this.heroes.length = 0;
    this.playerHero = null;
    this.enemyHero = null;

    if (this.battlefield) {
      this.battlefield.dispose();
      this.battlefield = null;
    }
    if (this.mapRoot) {
      this.scene.remove(this.mapRoot);
      disposeObject3D(this.mapRoot);
      this.mapRoot = null;
      this.mapHandle = null;
    }
  }
}

function renderEngineBudget(engine: RenderEngine): number {
  return engine.getParticleBudget();
}
