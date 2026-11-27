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
  WARD_COOLDOWN_SEC,
  WARD_PLACE_RANGE,
  getRespawnDuration,
  getSmiteHeroDamage,
  getSmiteMonsterDamage,
  laneToWorld,
  worldToLane,
  xpForNextLevel,
} from '../config/constants';
import { getRecommendedNextItems } from '../config/items';
import {
  LANE_LABELS,
  ROLE_META,
  RIFT_BRUSH_SPOTS,
  RIFT_FOUNTAINS,
  RIFT_JUNGLE_CAMPS,
  RIFT_JUNGLE_CLIFFS,
  RIFT_LANE_CLASH_CENTER,
  clampToRiftArena,
  getBlueRoleGuidancePath,
  getRiftBrushIndex,
  getRiftHeroSpawn,
  hitsRiftCliff,
} from '../config/riftMap';
import { getHeroConfig } from '../heroes/heroRegistry';
import { executeAutoAttack, executeHeroSkill } from '../heroes/skillExecutors';
import { audioManager, type SfxName } from '../assets/AudioManager';
import type { BuiltBattlefieldMap } from '../assets/BattlefieldMapBuilder';
import {
  disposeObject3D,
  loadBattlefieldMap,
  loadHeroModelOnDemand,
} from '../assets/ModelLoader';
import { vfxTextureBank } from '../assets/VfxTextureBank';
import { worldModelBank } from '../assets/WorldModelBank';
import type { RenderEngine } from '../engine/RenderEngine';
import { VFXManager } from '../engine/VFXManager';
import { CastIndicator3D } from '../input/CastIndicator3D';
import type { SkillAimState, SummonerAimState } from '../input/TouchInputManager';
import type { CombatUnit, DamageType, Team, WindWallSegment } from '../types/combat';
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
  RoleSlotId,
  ScoreboardEntry,
  SecondarySummonerId,
  SummonerSlot,
  TeamRosterSlot,
} from '../types/game';
import { BattlefieldManager, CoreStructureEntity, MinionEntity, TurretEntity } from './BattlefieldManager';
import {
  isStructureKind,
  type ActivePingOrder,
  type ActiveProjectileInfo,
  type CombatContext,
  type ProjectileSpec,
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

  private running = false;
  private elapsedSec = 0;
  private winner: Team | null = null;
  private passiveGoldCarry = 0;
  private firstBloodClaimed = false;
  private fountainLaserTick = 0;
  private blueDragons = 0;
  private redDragons = 0;
  private pingRipples: MinimapPingRipple[] = [];
  private pingSeq = 1;
  private activeBluePing: ActivePingOrder | null = null;
  private cachedVisionCircles: MinimapVisionCircle[] = [];

  private fpsSmoothed = 60;
  private hudSyncTimer = 0;
  private switchingHero = false;

  constructor(renderEngine: RenderEngine, callbacks: WorldCallbacks) {
    this.renderEngine = renderEngine;
    this.scene = renderEngine.scene;
    this.callbacks = callbacks;
    this.vfx = new VFXManager(this.scene);
    this.vfx.setParticleBudget(renderEngine.getParticleBudget());
    this.projectiles = new ProjectileSystem(this.scene);
    this.castIndicator = new CastIndicator3D(this.scene);
    this.jungle = new JungleManager(this.scene);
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
    this.pingRipples.length = 0;
    this.activeBluePing = null;
    this.cachedVisionCircles.length = 0;
    this.lockedTargetUid = null;
    this.playerMoveTarget = null;
    this.holdingAttackMode = 'hero';
    this.currentTheme = theme;
    const humanRosterRole = opts?.roster?.find((r) => r.isHuman)?.role;
    this.playerRole =
      opts?.playerRole ??
      humanRosterRole ??
      (opts?.playerLane === 'top' ? 'top' : opts?.playerLane === 'bot' ? 'bot_adc' : 'mid');
    this.playerLane = opts?.playerLane ?? ROLE_META[this.playerRole].lane;
    this.renderEngine.clearCameraPeek();
    this.renderEngine.setThemeAtmosphere(theme);

    // Build effective roster (10 heroes for 3-lane Rift 5v5, or 2 heroes for ARAM 1v1)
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

    // Instantiate all heroes (5 Blue + 5 Red in 3-lane Rift, or 1v1 in ARAM)
    let blueIdx = 0;
    let redIdx = 0;
    for (const slot of roster) {
      const cfg = getHeroConfig(slot.heroId);
      let spawnPos: THREE.Vector3;
      if (theme === 'aram') {
        spawnPos = slot.team === 'blue' ? BLUE_HERO_SPAWN.clone() : RED_HERO_SPAWN.clone();
      } else {
        const teamSlotIdx = slot.team === 'blue' ? blueIdx++ : redIdx++;
        spawnPos = getRiftHeroSpawn(slot.team, teamSlotIdx);
      }
      const entity = new HeroEntity(slot.uid, slot.team, cfg, spawnPos, {
        isHuman: slot.isHuman,
        displayName: slot.displayName,
        lane: slot.lane,
        role: slot.role,
      });
      entity.summonerSpells = { D: slot.secondarySummoner, F: 'flash' };
      entity.homeguardTimer = theme === 'mid' ? 12.0 : 8.0;
      this.scene.add(entity.root);
      this.heroes.push(entity);

      if (slot.isHuman) {
        this.playerHero = entity;
        this.playerLane = slot.lane;
      } else {
        this.aiControllers.set(entity.uid, new RiftAIController(slot.lane));
        if (slot.team === 'red' && (!this.enemyHero || slot.lane === this.playerLane)) {
          this.enemyHero = entity;
        }
      }
    }

    if (!this.playerHero) this.playerHero = this.heroes[0];
    if (!this.enemyHero) this.enemyHero = this.heroes.find((h) => h.team === 'red') ?? this.heroes[1];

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

    // Build animated glowing 3D lane/jungle guidance path from Blue Fountain -> Player's chosen role!
    if (theme === 'mid') {
      this.buildLaneGuidanceVisual(this.playerRole);
    }

    opts?.onProgress?.(100, '欢迎来到召唤师峡谷！');
    this.vfx.setCullCenter(this.playerHero.position, 38);
    this.renderEngine.followTarget(this.playerHero.position, 1, true);
    this.running = true;
    this.pushHudSnapshot();

    if (theme === 'mid') {
      const roleLabel = ROLE_META[this.playerRole]?.label ?? LANE_LABELS[this.playerLane].name;
      this.callbacks.onAnnounce(
        this.playerRole === 'roam'
          ? '全军出击！沿金色指引前往野区刷 Buff 控龙'
          : `全军出击！沿金色指引前往【${roleLabel}】对线推塔`,
        'gold',
      );
    } else {
      this.callbacks.onAnnounce('全军出击！摧毁敌方守护塔即可获胜', 'gold');
    }
  }

  private buildLaneGuidanceVisual(role: RoleSlotId): void {
    this.disposeLaneGuidanceVisual();
    const pathPts = getBlueRoleGuidancePath(role);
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

    // Pulsing destination beacon ring at the lane arrival point
    const dest = pathPts[pathPts.length - 1];
    const beacon = new THREE.Mesh(
      new THREE.RingGeometry(1.8, 2.5, 32),
      new THREE.MeshBasicMaterial({
        color: 0x0ac8b9,
        transparent: true,
        opacity: 0.8,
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

  public setPlayerMove(dx: number, dz: number): void {
    if (!this.playerHero) return;
    if (Math.hypot(dx, dz) > 0.05) {
      this.playerMoveTarget = null;
    }
    this.playerHero.moveInputX = dx;
    this.playerHero.moveInputZ = dz;
  }

  public setPlayerMoveTarget(worldPoint: THREE.Vector3, showRipple = true): void {
    if (!this.playerHero || !this.playerHero.alive || this.winner) return;
    const target = worldPoint.clone();
    target.y = 0;
    this.clampToArena(target, this.playerHero.radius);
    this.playerMoveTarget = target;
    this.playerHero.cancelRecall();
    if (showRipple) {
      this.vfx.spawnRing(target, 0.14, 0.9, 0x22d3ee, 0.28, './assets/vfx/common/ring.webp');
    }
  }

  public setHoldingAutoAttack(holding: boolean, mode: AttackTargetMode = 'hero'): void {
    this.holdingAutoAttack = holding;
    if (holding) {
      this.holdingAttackMode = mode;
      this.triggerPlayerAutoAttack(mode);
    }
  }

  public togglePlayerTargetLock(uid: string | null): void {
    if (!uid || this.lockedTargetUid === uid) {
      this.lockedTargetUid = null;
    } else {
      const unit = this.heroes.find((h) => h.uid === uid && h.alive && h.team === 'red' && !h.isStealthed());
      this.lockedTargetUid = unit ? unit.uid : null;
    }
    this.playSfx('ui_click');
    this.pushHudSnapshot();
  }

  public triggerPlayerAutoAttack(mode: AttackTargetMode = 'hero'): void {
    const hero = this.playerHero;
    if (!hero || !hero.alive || hero.isStunned()) return;
    const target = this.findSmartTarget(hero, hero.getEffectiveAttackRange() + 3.4, mode);
    if (!target) return;

    const dist = target.position.distanceTo(hero.position) - target.radius;
    if (dist <= hero.getEffectiveAttackRange() + 0.3) {
      if (hero.attackCooldown <= 0) {
        executeAutoAttack(hero, target, this);
      }
    } else if (Math.hypot(hero.moveInputX, hero.moveInputZ) < 0.08) {
      const dx = target.position.x - hero.position.x;
      const dz = target.position.z - hero.position.z;
      const len = Math.max(0.01, Math.hypot(dx, dz));
      hero.facingYaw = Math.atan2(dx, dz);
      hero.position.x += (dx / len) * 0.35;
      hero.position.z += (dz / len) * 0.35;
      this.clampToArena(hero.position, hero.radius);
    }
  }

  public triggerPlayerRecall(): void {
    if (!this.playerHero || !this.playerHero.alive) return;
    this.playerMoveTarget = null;
    this.playerHero.moveInputX = 0;
    this.playerHero.moveInputZ = 0;
    this.playerHero.startRecall();
    this.playSfx('recall');
  }

  public upgradePlayerSkill(slot: SkillSlot): void {
    if (!this.playerHero) return;
    if (this.playerHero.upgradeSkill(slot)) {
      this.playSfx('level_up');
      this.pushHudSnapshot();
    }
  }

  /** Authentic Wild Rift rule: shop purchase/sale ONLY allowed inside own Fountain or while respawning! */
  public canPlayerUseShop(): boolean {
    if (!this.playerHero) return false;
    if (!this.playerHero.alive) return true;
    const ownFountain = this.getFountainPosition(this.playerHero.team);
    return this.playerHero.position.distanceTo(ownFountain) <= FOUNTAIN_HEAL_RADIUS + 2.8;
  }

  public buyPlayerItem(item: ItemConfig): boolean {
    if (!this.playerHero) return false;
    if (!this.canPlayerUseShop()) {
      this.playSfx('ui_cancel');
      this.callbacks.onAnnounce('请回城至泉水（或阵亡复活期间）再购买装备！', 'gold');
      return false;
    }
    const res = this.playerHero.buyItem(item);
    if (res.ok) {
      this.playSfx('gold');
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
    if (!this.canPlayerUseShop()) {
      this.playSfx('ui_cancel');
      this.callbacks.onAnnounce('仅在泉水内或复活期间可出售装备！', 'gold');
      return false;
    }
    const res = this.playerHero.sellItem(slotIndex);
    if (res.ok && res.item) {
      this.playSfx('gold');
      this.vfx.spawnPopup(this.playerHero.position, `出售 ${res.item.name} (+${res.refund}G)`, 'gold');
      this.pushHudSnapshot();
      return true;
    }
    return false;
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
      if (slot === 'R') audioManager.playHeroSignatureSfx(hero.config.id);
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

    if (worldPoint) {
      const dx = worldPoint.x - hero.position.x;
      const dz = worldPoint.z - hero.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.1) {
        dirX = dx / dist;
        dirZ = dz / dist;
      }
      const clampedDist = Math.min(dist, skill.range);
      targetX = hero.position.x + dirX * clampedDist;
      targetZ = hero.position.z + dirZ * clampedDist;
    }

    const smartTarget = this.findSmartTarget(hero, skill.range + 1.5);
    const ok = executeHeroSkill(
      hero,
      {
        slot,
        dirX,
        dirZ,
        targetX,
        targetZ,
        targetUnit: smartTarget,
        isSmartCast: !worldPoint,
      },
      this,
    );
    if (ok) {
      if (slot === 'R') audioManager.playHeroSignatureSfx(hero.config.id);
      this.pushHudSnapshot();
    }
  }

  private resolveAimTarget(
    hero: HeroEntity,
    slot: SkillSlot,
    aim: SkillAimState,
  ): { dirX: number; dirZ: number; targetX: number; targetZ: number; targetUnit: CombatUnit | null } {
    const skill = hero.config.skills[slot];
    const smartTarget = this.findSmartTarget(hero, Math.max(skill.range + 1.5, 8));

    if (aim.isQuickTap) {
      const isMobility =
        (hero.config.id === 'ezreal' && slot === 'E') ||
        (hero.config.id === 'vayne' && slot === 'Q') ||
        (hero.config.id === 'riven' && slot === 'E');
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
        const dx = smartTarget.position.x - hero.position.x;
        const dz = smartTarget.position.z - hero.position.z;
        const dist = Math.max(0.01, Math.hypot(dx, dz));
        return {
          dirX: dx / dist,
          dirZ: dz / dist,
          targetX: smartTarget.position.x,
          targetZ: smartTarget.position.z,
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
    return {
      dirX: aim.dirX,
      dirZ: aim.dirZ,
      targetX: hero.position.x + aim.dirX * castDist,
      targetZ: hero.position.z + aim.dirZ * castDist,
      targetUnit: smartTarget,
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
      const blinkDist = FLASH_INDICATOR_CFG.range * Math.max(0.35, Math.min(1, distRatio));
      if (hero === this.playerHero) {
        this.playerMoveTarget = null;
      }
      hero.cancelRecall();
      hero.cancelDash();
      hero.facingYaw = Math.atan2(dirX, dirZ);

      this.vfx.spawnRing(fromPos, 0.35, 2.6, 0xfde047, 0.34, './assets/vfx/common/ring.webp');
      this.vfx.spawnBurst(fromPos, 0xfacc15, 14, 5.4, './assets/vfx/common/spark.webp');

      hero.position.x += dirX * blinkDist;
      hero.position.z += dirZ * blinkDist;
      this.clampToArena(hero.position, hero.radius);

      if (this.battlefield) {
        for (const s of this.battlefield.getAllStructures()) {
          if (!s.alive) continue;
          const dx = hero.position.x - s.position.x;
          const dz = hero.position.z - s.position.z;
          const d = Math.hypot(dx, dz);
          const minDist = s.radius + hero.radius + 0.35;
          if (d < minDist) {
            const nx = d > 0.01 ? dx / d : dirX;
            const nz = d > 0.01 ? dz / d : dirZ;
            hero.position.x = s.position.x + nx * minDist;
            hero.position.z = s.position.z + nz * minDist;
            this.clampToArena(hero.position, hero.radius);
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
      !(hero.team === 'blue' && enemyHero.fogHidden) &&
      enemyHero.position.distanceTo(hero.position) <= SUMMONER_SMITE_RANGE + enemyHero.radius
    ) {
      return enemyHero;
    }

    // Priority 3: Nearby enemy lane Siege/Super/Melee minion
    if (this.battlefield) {
      let bestMinion: MinionEntity | null = null;
      let bestDist = Infinity;
      for (const m of this.battlefield.minions) {
        if (!m.alive || m.team === hero.team || (hero.team === 'blue' && m.fogHidden)) continue;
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
    if (this.currentTheme !== 'mid') {
      this.vfx.spawnPopup(p.position, '大乱斗模式无需插眼', 'status');
      this.playSfx('ui_cancel');
      return;
    }
    if (p.wardCharges <= 0) {
      this.vfx.spawnPopup(p.position, `饰品眼充能中 (${Math.ceil(p.wardCooldown)}s)`, 'status');
      this.playSfx('ui_cancel');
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
    this.vfx.spawnRing(targetPos, 0.3, 4.2, 0x38bdf8, 0.45, './assets/vfx/common/ring.webp');
    this.vfx.spawnPopup(targetPos, '放置侦查守卫 (90s)', 'status');
    this.playSfx('ward_place');
    this.pushHudSnapshot();
  }

  /** Broadcasts a Wild Rift tactical ping (minimap ripple + 3D beacon + AI teammate rally response!) */
  public triggerPlayerPing(kind: PingKind, worldX?: number, worldZ?: number): void {
    const p = this.playerHero;
    if (!p) return;

    let tx = worldX ?? p.position.x;
    let tz = worldZ ?? p.position.z;

    if (kind === 'assist' && this.currentTheme === 'mid') {
      // Smart Objective Ping: prioritize live Dragon or Baron pit!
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
    } else if (worldX === undefined && worldZ === undefined) {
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
    this.vfx.spawnRing(pingPos, 0.5, 4.8, colorByKind[kind], 0.85, './assets/vfx/common/ring.webp');
    this.pingRipples.push({ id: this.pingSeq++, kind, x: tx, z: tz, age: 0, duration: 3.2 });
    if (this.pingRipples.length > 8) this.pingRipples.shift();

    this.activeBluePing = {
      kind,
      x: tx,
      z: tz,
      remaining: kind === 'retreat' ? 6.5 : 15.0,
    };

    this.playSfx('ping_alert');
    this.callbacks.onAnnounce(labelByKind[kind], kind === 'attack' ? 'red' : kind === 'retreat' ? 'gold' : 'blue');
    this.pushHudSnapshot();
  }

  public setMinimapPeek(worldX: number, worldZ: number): void {
    this.renderEngine.setCameraPeekTarget(worldX, worldZ);
  }

  public clearMinimapPeek(): void {
    this.renderEngine.clearCameraPeek();
  }

  public findSmartTarget(
    hero: HeroEntity,
    maxRange: number,
    mode: AttackTargetMode = 'hero',
  ): CombatUnit | null {
    const enemies = this.getEnemyUnits(hero.team);

    // 1. Honor explicit Wild Rift Portrait Lock on 'hero' mode when player has locked a visible enemy champion!
    if (hero === this.playerHero && mode === 'hero' && this.lockedTargetUid) {
      const locked = enemies.find(
        (u) =>
          u.uid === this.lockedTargetUid &&
          u.alive &&
          !u.isStealthed() &&
          !u.isUntargetable() &&
          !(u instanceof HeroEntity && u.fogHidden) &&
          u.position.distanceTo(hero.position) <= maxRange + u.radius,
      );
      if (locked) return locked;
    }

    let best: CombatUnit | null = null;
    let bestScore = Infinity;

    for (let i = 0; i < enemies.length; i++) {
      const u = enemies[i];
      if (!u.alive || u.isStealthed() || u.isUntargetable()) continue;
      if (hero.team === 'blue' && ((u instanceof HeroEntity && u.fogHidden) || (u instanceof MinionEntity && u.fogHidden))) {
        continue;
      }
      if (isStructureKind(u.kind) && this.isStructureInvulnerable(u)) continue;
      const d = u.position.distanceTo(hero.position);
      if (d > maxRange + u.radius) continue;

      const hpRatio = u.hp / Math.max(1, u.maxHp);
      let score: number;

      if (mode === 'minion') {
        // Last-hit button (X): strictly prioritize minions, jungle monsters & summons!
        if (u.kind === 'minion') score = d - 16 + hpRatio * 4.5 - (u.hp <= hero.getAttackDamage() * 1.15 ? 8 : 0);
        else if (u.kind === 'monster') score = d - 15 + hpRatio * 4.0;
        else if (u.kind === 'summon') score = d - 10 + hpRatio * 3;
        else if (u.kind === 'hero') score = d + 12;
        else score = d + 16;
      } else if (mode === 'turret') {
        // Push-turret button (C): strictly prioritize attackable Turrets / Inhibitors / Nexus!
        if (isStructureKind(u.kind)) score = d - 24;
        else if (u.kind === 'minion') score = d + 6;
        else score = d + 14;
      } else {
        // Default main attack (A): Wild Rift low-HP champion priority, also targets nearby monsters/minions cleanly
        if (u.kind === 'hero') score = d - 10 + hpRatio * 3.5;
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
          // Direct fountain execution bypassing invulnerability shields
          u.hp = Math.max(0, u.hp - dmg);
          if (this.isNearCamera(u.position, 35)) {
            this.vfx.spawnPopup(u.position, `${dmg}`, 'true');
          }
          if (u.hp <= 0) {
            this.handleUnitDeath(u, u);
          }
          break; // Fountain laser focuses one invader per tick
        }
      }
    }
  }

  /** Computes Wild Rift Fog of War, Brush Stealth hiding, Scuttle Shrine speed, & Baron minion empower */
  private updateFogAndVision(): void {
    const vc = this.cachedVisionCircles;
    vc.length = 0;

    if (this.currentTheme !== 'mid') {
      for (const h of this.heroes) h.fogHidden = false;
      if (this.battlefield) {
        for (const m of this.battlefield.minions) {
          m.fogHidden = false;
          m.baronEmpowered = false;
        }
      }
      return;
    }

    const blueBrushSet = new Set<number>();
    const baronHeroesBlue: HeroEntity[] = [];
    const baronHeroesRed: HeroEntity[] = [];

    for (let i = 0; i < this.heroes.length; i++) {
      const h = this.heroes[i];
      if (!h.alive) continue;
      if (h.baronBuffTimer > 0) {
        if (h.team === 'blue') baronHeroesBlue.push(h);
        else baronHeroesRed.push(h);
      }
      if (this.jungle.isPointInAlliedShrine(h.team, h.position)) {
        h.shrineSpeedTimer = Math.max(h.shrineSpeedTimer, 1.5);
      }
      if (h.team === 'blue') {
        vc.push({ x: h.position.x, z: h.position.z, radius: HERO_VISION_RADIUS });
        if (h.inBrushIndex >= 0) blueBrushSet.add(h.inBrushIndex);
      }
    }

    if (this.battlefield) {
      for (const s of this.battlefield.getAllStructures()) {
        if (s.alive && s.team === 'blue') {
          vc.push({ x: s.position.x, z: s.position.z, radius: STRUCTURE_VISION_RADIUS });
        }
      }
      for (const m of this.battlefield.minions) {
        if (!m.alive) continue;
        if (m.team === 'blue') {
          vc.push({ x: m.position.x, z: m.position.z, radius: MINION_VISION_RADIUS });
        }
        // Baron Hand empower for nearby allied lane minions!
        const baronList = m.team === 'blue' ? baronHeroesBlue : baronHeroesRed;
        let emp = false;
        for (let k = 0; k < baronList.length; k++) {
          if (baronList[k].position.distanceTo(m.position) <= 13.5) {
            emp = true;
            break;
          }
        }
        m.baronEmpowered = emp;
      }
    }

    // Add placed Blue Stealth Wards & Scuttle Shrines (+ detect warded brushes!)
    this.jungle.collectTeamVisionCircles('blue', vc);
    for (const w of this.jungle.wards) {
      if (w.team !== 'blue') continue;
      const bIdx = getRiftBrushIndex(w.position);
      if (bIdx >= 0) blueBrushSet.add(bIdx);
    }

    const inBlueVision = (x: number, z: number): boolean => {
      for (let i = 0; i < vc.length; i++) {
        const c = vc[i];
        const dx = x - c.x;
        const dz = z - c.z;
        if (dx * dx + dz * dz <= c.radius * c.radius) return true;
      }
      return false;
    };

    // Hide enemy heroes outside Blue vision OR hidden inside an unwarded stealth brush!
    for (let i = 0; i < this.heroes.length; i++) {
      const h = this.heroes[i];
      if (h.team === 'blue') {
        h.fogHidden = false;
        continue;
      }
      if (!h.alive) {
        h.fogHidden = true;
        continue;
      }
      if (h.brushRevealTimer > 0) {
        h.fogHidden = false;
        continue;
      }
      const spottedByCircle = inBlueVision(h.position.x, h.position.z);
      if (!spottedByCircle) {
        h.fogHidden = true;
      } else if (h.inBrushIndex >= 0 && !blueBrushSet.has(h.inBrushIndex)) {
        // Enemy is concealed in an unwarded stealth brush unless a Blue hero/ward enters the same brush!
        h.fogHidden = true;
      } else {
        h.fogHidden = false;
      }
    }

    if (this.battlefield) {
      for (const m of this.battlefield.minions) {
        if (m.team === 'blue') {
          m.fogHidden = false;
        } else {
          m.fogHidden = !inBlueVision(m.position.x, m.position.z);
        }
      }
    }
  }

  public update(rawDt: number): void {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.fpsSmoothed += (1 / Math.max(rawDt, 0.001) - this.fpsSmoothed) * 0.08;

    if (!this.running || !this.playerHero || !this.battlefield) {
      this.renderEngine.render();
      return;
    }

    const camFocus = this.renderEngine.getCameraFocus();
    this.vfx.setCullCenter(new THREE.Vector3(camFocus.x, 0, camFocus.z), 34);

    if (!this.winner) {
      this.elapsedSec += dt;
      this.rebuildUnitCache();

      // Tick Ping ripples & active AI Ping rally order
      for (let i = this.pingRipples.length - 1; i >= 0; i--) {
        this.pingRipples[i].age += dt;
        if (this.pingRipples[i].age >= this.pingRipples[i].duration) {
          this.pingRipples.splice(i, 1);
        }
      }
      if (this.activeBluePing) {
        this.activeBluePing.remaining -= dt;
        if (this.activeBluePing.remaining <= 0) this.activeBluePing = null;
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
        this.triggerPlayerAutoAttack(this.holdingAttackMode);
      }

      // Update Fog of War & Vision before heroes/minions refresh visibility!
      this.updateFogAndVision();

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
        const ai = this.aiControllers.get(h.uid);
        if (ai) ai.update(dt, h, this);
        h.update(dt, this);
        if (h.alive) heroPosList.push(h.position);
      }

      this.jungle.update(dt, this.elapsedSec, this);
      this.battlefield.update(dt, this);
      this.updateFountainLasers(dt);

      // Broadcast any respawned lane Inhibitors (180s respawn!)
      const respawnedInhibs = this.battlefield.consumeRespawnedInhibitors();
      for (const inh of respawnedInhibs) {
        this.callbacks.onAnnounce(`${inh.name} 已重生！敌方该路超级兵已停止刷新`, inh.team);
      }

      this.projectiles.update(dt, this);
      this.updateLaneGuidance(dt);

      const locked = this.findSmartTarget(
        this.playerHero,
        Math.max(this.playerHero.getEffectiveAttackRange() + 3.5, 9),
        this.holdingAutoAttack ? this.holdingAttackMode : 'hero',
      );
      this.vfx.setTargetLockRing(locked ? locked.position : null, locked?.radius ?? 0.8);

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
    }

    this.vfx.update(dt);
    this.renderEngine.followTarget(this.playerHero.position, dt);
    this.renderEngine.tickDynamicGovernor(rawDt);
    this.renderEngine.render();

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

  private finishMatch(winner: Team): void {
    if (this.winner) return;
    this.winner = winner;
    this.activeAimSlot = null;
    this.castIndicator.hide();
    this.holdingAutoAttack = false;
    this.playSfx('kill');
    const snap = this.buildHudSnapshot();
    this.callbacks.onMatchEnd(winner, snap);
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
    return team === 'blue' ? this.activeBluePing : null;
  }

  public isStructureInvulnerable(unit: CombatUnit): boolean {
    if (!this.battlefield || !isStructureKind(unit.kind)) return false;
    return this.battlefield.isStructureInvulnerable(unit);
  }

  public clampToArena(pos: THREE.Vector3, radius = 0.6): { hitWall: boolean } {
    if (this.currentTheme === 'mid') {
      return clampToRiftArena(pos, radius);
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

  /**
   * Solid hero-vs-structure & jungle-cliff collision with smooth tangent gliding!
   * Prevents heroes from clipping inside Nexus/Inhibitor/Turret 3D meshes while guaranteeing
   * holding a straight diagonal out of Blue Fountain glides effortlessly around Blue Nexus.
   */
  public resolveHeroObstacles(
    pos: THREE.Vector3,
    radius: number,
    moveX: number,
    moveZ: number,
    stepDist: number,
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

      // Smooth tangential slip when pushing nearly dead-center against a circular structure/cliff
      const moveLen = Math.hypot(moveX, moveZ);
      if (moveLen > 0.1 && stepDist > 0) {
        const mx = moveX / moveLen;
        const mz = moveZ / moveLen;
        const dot = mx * nx + mz * nz;
        if (dot < -0.78) {
          // Tangent +T = (nz, -nx); sign follows the component of moveDir along +T (default +1 if dead-center)
          const tDot = mx * nz - mz * nx;
          const sign = tDot >= 0 ? 1 : -1;
          const tx = nz * sign;
          const tz = -nx * sign;
          const glide = stepDist * 0.82;
          pos.x += tx * glide;
          pos.z += tz * glide;
          // Re-project cleanly onto the obstacle boundary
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
      for (let i = 0; i < RIFT_JUNGLE_CLIFFS.length; i++) {
        const c = RIFT_JUNGLE_CLIFFS[i];
        pushCircle(c.x, c.z, c.radius + radius);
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
    if (team === 'blue' && this.playerHero) return this.playerHero;
    return this.heroes.find((h) => h.team === team) ?? null;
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
    opts?: { isAutoAttack?: boolean; skillTag?: string; suppressPopup?: boolean },
  ): { dealt: number; killed: boolean } {
    if (!target.alive || target.isUntargetable() || rawAmount <= 0) {
      return { dealt: 0, killed: false };
    }

    if (isStructureKind(target.kind) && this.isStructureInvulnerable(target)) {
      if (attacker === this.playerHero && !opts?.suppressPopup) {
        this.vfx.spawnPopup(target.position, '受外塔保护', 'status');
      }
      return { dealt: 0, killed: false };
    }

    let mult = 1;
    if (type === 'physical') mult = 100 / (100 + Math.max(0, target.armor));
    else if (type === 'magic') mult = 100 / (100 + Math.max(0, target.magicResist));

    if (type !== 'true') {
      mult *= 1 - target.getDamageReduction();
    }

    // Wild Rift Backdoor Protection: 66% damage reduction when attacking structure without nearby minions!
    if (isStructureKind(target.kind) && this.battlefield?.hasBackdoorProtection(target)) {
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

    // Attacking from a stealth brush briefly reveals the attacker (1.5s Wild Rift rule!)
    if (attacker instanceof HeroEntity && attacker.inBrush) {
      attacker.brushRevealTimer = BRUSH_REVEAL_ON_ATTACK_SEC;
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

    if (target instanceof HeroEntity) {
      target.cancelRecall();
      if (attacker instanceof HeroEntity && attacker.team !== target.team) {
        target.recordDamagedBy(attacker.uid, this.elapsedSec);
      }
      if (attacker.kind === 'hero' || attacker.kind === 'turret') {
        target.timeSinceHeroDamage = 0;
      }
      if (target.annieReflectTimer > 0 && attacker.alive && !isStructureKind(attacker.kind) && opts?.skillTag !== 'annie_reflect') {
        this.dealDamage(target, attacker, 28 + target.getAbilityPower() * 0.2, 'magic', {
          skillTag: 'annie_reflect',
        });
      }
      finalDmg = target.absorbShield(finalDmg);
    } else if (target instanceof MinionEntity) {
      target.triggerHitFlash();
    } else if (target instanceof JungleMonsterEntity) {
      target.notifyAttackedBy(attacker.uid);
    }

    target.hp = Math.max(0, target.hp - finalDmg);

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

    if (!opts?.suppressPopup && finalDmg > 0) {
      const isHeavyCrit =
        finalDmg >= 150 || (type === 'true' && finalDmg >= 85) || opts?.skillTag === 'R' || opts?.skillTag === 'Q';
      this.vfx.spawnPopup(target.position, `${finalDmg}`, type, isHeavyCrit && finalDmg >= 90);
    }

    let killed = false;
    if (target.hp <= 0) {
      killed = true;
      this.handleUnitDeath(attacker, target);
    }

    return { dealt: finalDmg, killed };
  }

  private handleUnitDeath(killer: CombatUnit, victim: CombatUnit): void {
    const killerHero = killer instanceof HeroEntity && killer !== victim ? killer : null;

    if (victim instanceof HeroEntity) {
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

      const respawnSec = getRespawnDuration(victim.level, this.elapsedSec);
      victim.triggerDeath(respawnSec);
      this.vfx.spawnBurst(victim.position, 0xef4444, 22, 8);
      if (this.isNearCamera(victim.position, 44) || creditedKiller === this.playerHero || victim === this.playerHero) {
        this.playSfx('kill');
        audioManager.playChampionBanVo(victim.config);
      }

      if (creditedKiller) {
        creditedKiller.kills += 1;
        creditedKiller.killStreak += 1;
        creditedKiller.multiKillCount = creditedKiller.multiKillTimer > 0 ? creditedKiller.multiKillCount + 1 : 1;
        creditedKiller.multiKillTimer = MULTIKILL_WINDOW_SEC;

        let bounty = HERO_KILL_GOLD;
        const tags: string[] = [];

        if (!this.firstBloodClaimed) {
          this.firstBloodClaimed = true;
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

        const sidePrefix = creditedKiller.team === 'blue' ? '我方' : '敌方';
        const tagPrefix = tags.length > 0 ? `【${tags.join(' · ')}】` : '';
        this.callbacks.onAnnounce(
          `${tagPrefix}${sidePrefix} ${creditedKiller.name} 击杀了 ${victim.name}！`,
          creditedKiller.team,
          creditedKiller.config.avatarPath,
        );
      } else {
        this.callbacks.onAnnounce(
          killer === victim ? `${victim.name} 被泉水激光秒杀！` : `${victim.name} 被防御塔/小兵击杀！`,
          victim.team === 'blue' ? 'red' : 'blue',
          victim.config.avatarPath,
        );
      }
    } else if (victim instanceof JungleMonsterEntity) {
      victim.markKilled();
      if (this.isNearCamera(victim.position, 42)) {
        this.vfx.spawnBurst(victim.position, victim.campKind === 'baron' ? 0xa855f7 : 0xfacc15, 20, 7.5);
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

        const sidePrefix = killerHero.team === 'blue' ? '我方' : '敌方';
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
          if (this.isNearCamera(victim.position, 42) || killerHero === this.playerHero) {
            this.callbacks.onAnnounce(`${sidePrefix} ${killerHero.name} 击杀迅捷蟹，激活河道视野与加速祭坛！`, killerHero.team);
          }
        } else if (victim.campKind === 'dragon') {
          if (killerHero.team === 'blue') this.blueDragons += 1;
          else this.redDragons += 1;
          for (const ally of this.heroes) {
            if (ally.team === killerHero.team) {
              ally.dragonStacks += 1;
              if (ally !== killerHero) ally.gold += 100;
            }
          }
          this.playSfx('kill');
          this.callbacks.onAnnounce(
            `【炼狱亚龙】${sidePrefix} ${killerHero.name} 斩获元素亚龙！全队永久 +8% 双攻与移速`,
            killerHero.team,
            './assets/ui/buffs/dragon.png',
          );
        } else if (victim.campKind === 'baron') {
          for (const ally of this.heroes) {
            if (ally.team === killerHero.team) {
              if (ally.alive) ally.baronBuffTimer = BARON_BUFF_DURATION_SEC;
              if (ally !== killerHero) ally.gold += 200;
            }
          }
          this.playSfx('kill');
          this.callbacks.onAnnounce(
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
      this.playSfx('kill');

      // Reward conquering team heroes with global +150G tower/inhibitor bounty!
      const winnerTeam: Team = victim.team === 'red' ? 'blue' : 'red';
      for (let i = 0; i < this.heroes.length; i++) {
        if (this.heroes[i].team === winnerTeam) {
          this.heroes[i].gold += 150;
        }
      }
      if (victim.kind === 'inhibitor') {
        this.callbacks.onAnnounce(
          `${victim.name} 已被摧毁！进攻方该路将派出超级兵！`,
          winnerTeam,
        );
      } else if (victim.kind === 'nexus') {
        this.callbacks.onAnnounce(`${victim.name} 已被彻底摧毁！`, winnerTeam);
      } else {
        this.callbacks.onAnnounce(`${victim.name} 已被摧毁！(+150全队金币)`, winnerTeam);
      }
    } else {
      victim.alive = false;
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

  public playSfx(sfx: SfxName, customKey?: string): void {
    audioManager.playSfx(sfx, customKey);
  }

  public announce(text: string, tone: 'gold' | 'blue' | 'red' = 'gold'): void {
    this.callbacks.onAnnounce(text, tone);
  }

  private buildHudSnapshot(): HudSnapshot {
    const p = this.playerHero!;
    const e = this.enemyHero ?? this.heroes.find((h) => h.team === 'red') ?? p;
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

      scoreboard.push({
        uid: h.uid,
        displayName: h.displayName,
        heroId: h.config.id,
        team: h.team,
        lane: h.assignedLane,
        role: h.role,
        isPlayer: h.isHuman,
        level: h.level,
        kills: h.kills,
        deaths: h.deaths,
        assists: h.assists,
        cs: h.cs,
        gold: Math.floor(h.gold),
        alive: h.alive,
        ownedItemIds: [...h.ownedItemIds],
      });

      if (h.alive) {
        const visibleToBlue = h.team === 'blue' || !h.fogHidden;
        if (visibleToBlue) {
          minimapUnits.push({
            x: h.position.x,
            z: h.position.z,
            team: h.team,
            kind: 'hero',
            isPlayer: h.isHuman,
            heroId: h.config.id,
          });
        }

        // Wild Rift Portrait Lock wheel: show up to 4 visible enemy champions within 14.5 units
        if (
          h.team === 'red' &&
          visibleToBlue &&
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
          isPlayer: h.isHuman,
          heroId: h.config.id,
          dead: true,
        });
      }
    }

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
        if (m.alive && (m.team === 'blue' || !m.fogHidden)) {
          minimapUnits.push({ x: m.position.x, z: m.position.z, team: m.team, kind: 'minion' });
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

    return {
      elapsedSec: this.elapsedSec,
      blueKills,
      redKills,
      blueDragons: this.blueDragons,
      redDragons: this.redDragons,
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
      canUseShop: canShop,
      hasRedBuff: p.redBuffTimer > 0,
      hasBlueBuff: p.blueBuffTimer > 0,
      hasBaronBuff: p.baronBuffTimer > 0,
      inStealthBrush: p.inBrush,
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
    };
  }

  public pushHudSnapshot(): void {
    if (!this.playerHero) return;
    this.callbacks.onHudUpdate(this.buildHudSnapshot());
  }

  public cleanupMatch(): void {
    this.running = false;
    this.activeAimSlot = null;
    this.activeAimState = null;
    this.activeSummonerSlot = null;
    this.activeSummonerAim = null;
    this.holdingAutoAttack = false;
    this.lockedTargetUid = null;
    this.pingRipples.length = 0;
    this.activeBluePing = null;
    this.cachedVisionCircles.length = 0;
    this.renderEngine.clearCameraPeek();
    this.castIndicator.hide();
    this.disposeLaneGuidanceVisual();
    this.jungle.clear();
    this.vfx.clearAll();
    this.projectiles.clearAll();
    this.cachedAllUnits.length = 0;
    this.cachedBlueEnemies.length = 0;
    this.cachedRedEnemies.length = 0;
    this.aiControllers.clear();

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
