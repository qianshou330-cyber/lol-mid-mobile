import * as THREE from 'three';
import {
  BLUE_FOUNTAIN_POS,
  FOUNTAIN_HEAL_RADIUS,
  MAX_LEVEL,
  RECALL_DURATION,
  RED_FOUNTAIN_POS,
  SUMMONER_SMITE_COOLDOWN,
  WARD_COOLDOWN_SEC,
  WARD_MAX_CHARGES,
  xpForNextLevel,
} from '../config/constants';
import { getItemSellRefund, ITEM_BY_ID, resolveItemPurchase } from '../config/items';
import { getAramBrushIndex, getRiftBrushIndex } from '../config/riftMap';
import { AnimationController } from '../engine/AnimationController';
import { disposeObject3D, type LoadedHeroModel } from '../assets/ModelLoader';
import { vfxTextureBank } from '../assets/VfxTextureBank';
import type { HeroConfig, HeroId, SkillSlot } from '../types/hero';
import type { CombatUnit, StatusEffect, Team } from '../types/combat';
import type { ItemConfig, KeystoneId, LaneId, RoleSlotId, SkillHudState, SummonerHudState, SummonerSlot, SummonerSpellId } from '../types/game';
import { getRecommendedKeystone } from '../config/keystones';
import { isStructureKind, type CombatContext } from './CombatContext';

export const SUMMONER_META: Record<SummonerSpellId, { name: string; cooldown: number; desc: string }> = {
  flash: { name: '闪现', cooldown: 75, desc: '朝目标方向瞬间传送一段距离，可穿越技能弹道与地形' },
  ignite: { name: '引燃', cooldown: 60, desc: '点燃敌方英雄，5秒内造成真实伤害并施加40%重伤减疗' },
  heal: { name: '治疗术', cooldown: 75, desc: '立即回复生命值并获得持续1.5秒的30%爆发移速' },
  smite: { name: '惩戒', cooldown: SUMMONER_SMITE_COOLDOWN, desc: '对野怪/小兵造成高额真实伤害并回复生命，对英雄施加减速与真伤' },
};

export interface RecastWindow {
  label: string;
  remaining: number;
  tag: string;
  targetId?: string;
}

export interface DashState {
  target: THREE.Vector3;
  speed: number;
  onArrive?: () => void;
  onStep?: (pos: THREE.Vector3) => boolean;
}

interface KnockbackState {
  dirX: number;
  dirZ: number;
  remainingDist: number;
  speed: number;
  hitCheckedIds: Set<string>;
  onCollision?: (other: CombatUnit) => void;
  onWallHit?: () => void;
}

interface PullState {
  origin: THREE.Vector3;
  stopDist: number;
  speed: number;
  onArrive?: () => void;
}

/** Authentic Wild Rift per-champion collision/gameplay hitbox radii (55 small / 65 standard / 80 heavy tank) */
function getChampionHitboxRadius(id: HeroId): number {
  if (id === 'annie' || id === 'lulu' || id === 'fizz' || id === 'amumu') return 0.62;
  if (id === 'malphite' || id === 'blitzcrank' || id === 'darius' || id === 'nasus' || id === 'leona' || id === 'garen' || id === 'thresh') return 0.84;
  return 0.72;
}

export interface RecentDamageEntry {
  sourceUid: string;
  sourceName: string;
  sourceHeroId?: HeroId;
  type: 'physical' | 'magic' | 'true';
  amount: number;
  ts: number;
}

export class HeroEntity implements CombatUnit {
  public readonly uid: string;
  public readonly kind = 'hero' as const;
  public readonly team: Team;
  public readonly radius: number;
  public readonly barHeight = 2.45;

  public config: HeroConfig;
  public name: string;
  public displayName: string;
  public isHuman = false;
  public peerId?: string;
  public isOfflineBot = false;
  public assignedLane: LaneId = 'mid';
  public role: RoleSlotId = 'mid';
  public keystoneId: KeystoneId = 'conqueror';
  public spawnPoint = new THREE.Vector3();
  public homeguardTimer = 10.0;

  public readonly root = new THREE.Group();
  public position = new THREE.Vector3();
  public facingYaw = 0;

  // Core combat stats (Wild Rift: Lv.1 starts with 1 skill point; Lv.15 cap; R unlocks at Lv.5!)
  public level = 1;
  public xp = 0;
  public skillPoints = 1;
  public gold = 500;
  public cs = 0;
  public kills = 0;
  public deaths = 0;
  public assists = 0;
  public damageDealtToHeroes = 0;
  public damageTaken = 0;
  public turretDamage = 0;
  public killStreak = 0;
  public multiKillCount = 0;
  public multiKillTimer = 0;
  /** Tracks enemy hero UIDs that recently damaged this hero -> elapsedSec timestamp (10s assist window) */
  public readonly damageContributors = new Map<string, number>();
  /** Rolling 12s damage ledger powering Wild Rift Death Recap panel */
  public readonly recentDamageLog: RecentDamageEntry[] = [];
  public lastKillerName = '';

  // Keystone runtime states (Conqueror / Electrocute / Lethal Tempo / Grasp)
  public conquerorStacks = 0;
  public conquerorTimer = 0;
  public electrocuteCd = 0;
  public electrocuteTargetUid = '';
  public electrocuteHits = 0;
  public electrocuteWindow = 0;
  public lethalStacks = 0;
  public lethalTimer = 0;
  public graspCd = 0;
  public graspBonusHp = 0;

  public maxHp = 600;
  public hp = 600;
  public shield = 0;
  public maxResource = 300;
  public resource = 300;
  public armor = 30;
  public magicResist = 30;

  public bonusAd = 0;
  public bonusAp = 0;
  public bonusHp = 0;
  public bonusArmor = 0;
  public bonusMr = 0;
  public bonusMoveSpeed = 0;
  public bonusAttackSpeed = 0;
  public bonusCritChance = 0;
  public bonusCritDamage = 0;
  public bonusArmorPen = 0;
  public bonusMagicPen = 0;
  public bonusLifesteal = 0;
  public bonusAbilityHaste = 0;
  public ownedItemIds: string[] = [];

  // Wild Rift Boot Enchantment active runtime (Stasis Gold / Quicksilver / Protobelt) & Eye of the Herald
  public enchantCooldown = 0;
  public stasisTimer = 0;
  public heraldEyeTimer = 0;
  public elderBuffTimer = 0;
  public castWindupLabel = '';
  public castWindupTimer = 0;
  public castWindupTotal = 0;
  public castLockTimer = 0;
  public backswingTimer = 0;

  public alive = true;
  public respawnTimer = 0;
  public deathAnimElapsed = 0;
  public deathClipDuration = 1.8;
  public deathHoldDuration = 1.0;
  public deathFadeDuration = 0.65;
  public deathVisibleToViewer = true;

  // Authentic Wild Rift progression: Q/W/E/R start Rank 0 with 1 point at Lv.1; R unlocks at Lv.5
  public skillRanks: Record<SkillSlot, number> = { Q: 0, W: 0, E: 0, R: 0 };
  public cooldowns: Record<SkillSlot, number> = { Q: 0, W: 0, E: 0, R: 0 };
  public recasts: Partial<Record<SkillSlot, RecastWindow>> = {};

  // Official Summoner Spells (D: Ignite or Heal, F: Flash)
  public summonerSpells: Record<SummonerSlot, SummonerSpellId> = { D: 'ignite', F: 'flash' };
  public summonerCooldowns: Record<SummonerSlot, number> = { D: 0, F: 0 };

  // Auto-attack
  public attackCooldown = 0;
  public timeSinceHeroDamage = 10;

  // Recall channel
  public recalling = false;
  public recallElapsed = 0;
  private recallRingMesh: THREE.Mesh;

  // Status & Marks
  public statuses: StatusEffect[] = [];
  public marks: Record<string, { remaining: number; sourceId: string; data?: Record<string, number> }> = {};
  public silverBoltStacks = 0;
  public silverBoltSourceId?: string;
  public bleedStacks = 0;
  public bleedTimer = 0;
  public bleedSourceId?: string;
  public igniteTimer = 0;
  public igniteTickAcc = 0;
  public igniteTickDamage = 0;
  public igniteSourceId?: string;

  // Champion-specific mechanics states (original 10)
  public yasuoQStacks = 0;
  public yasuoQTimer = 0;
  public yasuoELockout = new Map<string, number>();

  public anniePassiveStacks = 0;
  public annieReflectTimer = 0;

  public garenQBuffTimer = 0;
  public garenESpinTimer = 0;
  public garenESpinTick = 0;

  public rivenQCombo = 0;
  public rivenQComboTimer = 0;
  public rivenRTimer = 0;
  public rivenPassiveCharges = 0;

  public dariusWBuffTimer = 0;
  public dariusQWindupTimer = 0;
  public dariusQWindupMesh: THREE.Object3D | null = null;
  public dariusNoxianMightTimer = 0;

  public vayneQBuffTimer = 0;
  public vayneRTimer = 0;

  // Unified lightweight buff/counter/tag bags for the 25 expanded Wild Rift champions
  public heroBuffs: Record<string, number> = {};
  public heroCounters: Record<string, number> = {};
  public heroStrings: Record<string, string> = {};
  public tempBonusMaxHp = 0;
  private visualScaleCurrent = 1.0;

  // Phase 2: Jungle Buffs, Elemental Dragon Stacks, Brush Stealth & Warding Totem
  public redBuffTimer = 0;
  public blueBuffTimer = 0;
  public baronBuffTimer = 0;
  public dragonStacks = 0;
  public infernalDragons = 0;
  public mountainDragons = 0;
  public oceanDragons = 0;
  public iceDragons = 0;
  public shrineSpeedTimer = 0;
  public redBurnTimer = 0;
  public redBurnTickAcc = 0;
  public redBurnTickDamage = 0;
  public redBurnSourceId?: string;
  public wardCharges = 1;
  public wardCooldown = WARD_COOLDOWN_SEC;

  // Motion & Terrain
  public moveInputX = 0;
  public moveInputZ = 0;
  public inBrush = false;
  public inBrushIndex = -1;
  public brushRevealTimer = 0;
  /** True when inside a stealth brush with zero enemy vision (triggers translucent model & overhead stealth pill) */
  public brushConcealedFromEnemy = false;
  /** Controlled by GameWorld Fog of War pass for enemy heroes */
  public fogHidden = false;
  private dashState: DashState | null = null;
  private knockbackState: KnockbackState | null = null;
  private pullState: PullState | null = null;
  private airborneHeight = 0;

  // Visual model + animator + Wild Rift silhouette rim & hit-flash
  private model: LoadedHeroModel | null = null;
  public animator: AnimationController | null = null;
  private heroMats: THREE.MeshStandardMaterial[] = [];
  private stealthMaterials: THREE.Material[] = [];
  private lastVisualOpacity = 1.0;
  private animLodAccum = 0;
  private hitFlashTimer = 0;
  public static stealthTraverseCount = 0;
  private shieldBubble: THREE.Mesh;
  private statusAuraRing: THREE.Mesh;

  constructor(
    uid: string,
    team: Team,
    config: HeroConfig,
    spawnPos: THREE.Vector3,
    meta?: { isHuman?: boolean; peerId?: string; displayName?: string; lane?: LaneId; role?: RoleSlotId; keystoneId?: KeystoneId },
  ) {
    this.uid = uid;
    this.team = team;
    this.config = config;
    this.radius = getChampionHitboxRadius(config.id);
    this.name = config.name;
    this.isHuman = meta?.isHuman ?? false;
    this.peerId = meta?.peerId;
    this.displayName = meta?.displayName ?? config.name;
    this.assignedLane = meta?.lane ?? 'mid';
    this.role = meta?.role ?? 'mid';
    this.keystoneId = meta?.keystoneId ?? getRecommendedKeystone(config.id);
    this.spawnPoint.copy(spawnPos);
    this.position.copy(spawnPos);
    this.facingYaw = team === 'blue' ? Math.PI * 0.75 : -Math.PI * 0.25;
    this.root.position.copy(spawnPos);
    this.root.rotation.y = this.facingYaw;

    // Official Riot 3-layer Recall VFX (spinning recall_ring + glow halo + rising skybeam pillar)
    const recallGroup = new THREE.Group();
    const recallRingMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      map: vfxTextureBank.get('./assets/vfx/indicators/recall_ring.webp') ?? undefined,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.94,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const recallBaseRing = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 3.1), recallRingMat);
    recallBaseRing.rotation.x = -Math.PI / 2;
    recallBaseRing.position.y = 0.09;
    recallBaseRing.name = 'recallRingPlane';

    const recallGlow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.8, 3.8),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        map: vfxTextureBank.get('./assets/vfx/indicators/recall_glow.webp') ?? undefined,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    recallGlow.rotation.x = -Math.PI / 2;
    recallGlow.position.y = 0.075;
    recallGlow.name = 'recallGlowPlane';

    const recallBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.15, 1.32, 5.2, 18, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x38e8ff,
        map: vfxTextureBank.get('./assets/vfx/indicators/recall_beam.webp') ?? undefined,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    recallBeam.position.y = 2.65;
    recallBeam.name = 'recallBeamCyl';

    recallGroup.add(recallGlow, recallBaseRing, recallBeam);
    recallGroup.visible = false;
    this.recallRingMesh = recallGroup as unknown as THREE.Mesh;
    this.root.add(recallGroup);

    // Shield dome with official Riot additive aura sheen
    this.shieldBubble = new THREE.Mesh(
      new THREE.SphereGeometry(1.18, 16, 12),
      new THREE.MeshBasicMaterial({
        color: 0x93c5fd,
        map: vfxTextureBank.get('./assets/vfx/lee_sin/w_shield.webp') ?? undefined,
        transparent: true,
        opacity: 0.3,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.shieldBubble.position.y = 1.05;
    this.shieldBubble.visible = false;
    this.root.add(this.shieldBubble);

    // Status highlight ring (official Riot aoe_ring.webp)
    this.statusAuraRing = new THREE.Mesh(
      new THREE.PlaneGeometry(2.55, 2.55),
      new THREE.MeshBasicMaterial({
        color: 0xfde047,
        map: vfxTextureBank.get('./assets/vfx/indicators/aoe_ring.webp') ?? undefined,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.84,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.statusAuraRing.rotation.x = -Math.PI / 2;
    this.statusAuraRing.position.y = 0.095;
    this.statusAuraRing.visible = false;
    this.root.add(this.statusAuraRing);

    this.recomputeStats(true);
  }

  public getRootObject(): THREE.Object3D {
    return this.root;
  }

  public attachModel(loaded: LoadedHeroModel): void {
    this.detachModel();
    this.model = loaded;
    this.root.add(loaded.root);
    this.animator = new AnimationController(loaded, this.config.animationMap, this.config.id);
    this.heroMats = [];
    this.stealthMaterials = [];
    this.lastVisualOpacity = 1.0;
    const seen = new Set<THREE.Material>();
    const seenStealth = new Set<THREE.Material>();
    loaded.root.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const nextMats: THREE.Material[] = [];
      let replaced = false;
      for (const m of mats) {
        if (!m) continue;
        if (m instanceof THREE.MeshStandardMaterial) {
          // CRITICAL: LolModelLoader creates a dedicated per-hero MeshStandardMaterial with GPU skeletal
          // skinning + Fresnel rim injected via `onBeforeCompile`. Calling `m.clone()` in Three.js strips
          // `onBeforeCompile` and `customProgramCacheKey`, freezing the visible mesh in bind pose while
          // `customDepthMaterial` (shadow) keeps animating! Reuse directly for lmesh; copy hooks if cloning.
          let targetMat: THREE.MeshStandardMaterial;
          if (loaded.kind === 'lmesh' && !m.userData?.shared) {
            targetMat = m;
          } else {
            const cloned = m.clone();
            cloned.onBeforeCompile = m.onBeforeCompile;
            cloned.customProgramCacheKey = m.customProgramCacheKey;
            cloned.userData = { ...(m.userData ?? {}), shared: false };
            targetMat = cloned;
            replaced = true;
          }
          targetMat.emissive.setHex(0x162230);
          targetMat.emissiveIntensity = 0.14;
          if (!seen.has(targetMat)) {
            seen.add(targetMat);
            this.heroMats.push(targetMat);
          }
          if (!seenStealth.has(targetMat)) {
            seenStealth.add(targetMat);
            this.stealthMaterials.push(targetMat);
          }
          nextMats.push(targetMat);
        } else {
          if (!seenStealth.has(m)) {
            seenStealth.add(m);
            this.stealthMaterials.push(m);
          }
          nextMats.push(m);
        }
      }
      if (replaced && nextMats.length > 0) {
        mesh.material = Array.isArray(mesh.material) ? nextMats : nextMats[0];
      }
    });
  }

  public triggerHitFlash(): void {
    this.hitFlashTimer = 0.09;
    for (let i = 0; i < this.heroMats.length; i++) {
      this.heroMats[i].emissive.setHex(0xfff2cc);
      this.heroMats[i].emissiveIntensity = 0.55;
    }
  }

  public getHitFlashTimer(): number {
    return this.hitFlashTimer;
  }

  private tickHitFlash(dt: number): void {
    if (this.stasisTimer > 0) {
      for (let i = 0; i < this.heroMats.length; i++) {
        this.heroMats[i].emissive.setHex(0xfacc15);
        this.heroMats[i].emissiveIntensity = 0.82;
        this.heroMats[i].metalness = 0.85;
        this.heroMats[i].roughness = 0.18;
      }
      return;
    }
    if (this.hitFlashTimer <= 0) return;
    this.hitFlashTimer = Math.max(0, this.hitFlashTimer - dt);
    const t = this.hitFlashTimer / 0.09;
    for (let i = 0; i < this.heroMats.length; i++) {
      if (t <= 0.01) {
        this.heroMats[i].emissive.setHex(0x162230);
        this.heroMats[i].emissiveIntensity = 0.14;
      } else {
        this.heroMats[i].emissiveIntensity = 0.14 + t * 0.41;
      }
    }
  }

  public clearStasisVisual(): void {
    for (let i = 0; i < this.heroMats.length; i++) {
      this.heroMats[i].emissive.setHex(0x162230);
      this.heroMats[i].emissiveIntensity = 0.14;
      this.heroMats[i].metalness = 0.18;
      this.heroMats[i].roughness = 0.72;
    }
  }

  public detachModel(): void {
    this.heroMats = [];
    this.stealthMaterials = [];
    this.lastVisualOpacity = 1.0;
    this.hitFlashTimer = 0;
    if (this.animator) {
      this.animator.dispose();
      this.animator = null;
    }
    if (this.model) {
      this.root.remove(this.model.root);
      disposeObject3D(this.model.root);
      this.model = null;
    }
  }

  public swapHeroConfig(nextConfig: HeroConfig): void {
    this.config = nextConfig;
    this.name = nextConfig.name;
    this.skillRanks = { Q: 1, W: 1, E: 1, R: 1 };
    this.cooldowns = { Q: 0, W: 0, E: 0, R: 0 };
    this.recasts = {};
    this.clearChampionStates();
    this.recomputeStats(true);
  }

  public getBuff(key: string): number {
    return this.heroBuffs[key] ?? 0;
  }

  public setBuff(key: string, sec: number): void {
    if (sec <= 0) delete this.heroBuffs[key];
    else this.heroBuffs[key] = sec;
  }

  public getCounter(key: string): number {
    return this.heroCounters[key] ?? 0;
  }

  public setCounter(key: string, val: number): void {
    this.heroCounters[key] = val;
  }

  private clearChampionStates(): void {
    this.yasuoQStacks = 0;
    this.yasuoQTimer = 0;
    this.yasuoELockout.clear();
    this.anniePassiveStacks = 0;
    this.annieReflectTimer = 0;
    this.garenQBuffTimer = 0;
    this.garenESpinTimer = 0;
    this.rivenQCombo = 0;
    this.rivenQComboTimer = 0;
    this.rivenRTimer = 0;
    this.rivenPassiveCharges = 0;
    this.dariusWBuffTimer = 0;
    this.dariusQWindupTimer = 0;
    this.dariusNoxianMightTimer = 0;
    this.vayneQBuffTimer = 0;
    this.vayneRTimer = 0;
    // Preserve permanent scaling stacks (Nasus Q stacks & Thresh souls) across deaths
    const keepNasus = this.heroCounters.nasus_q_stacks ?? 0;
    const keepSouls = this.heroCounters.thresh_souls ?? 0;
    this.heroBuffs = {};
    this.heroCounters = {};
    if (keepNasus > 0) this.heroCounters.nasus_q_stacks = keepNasus;
    if (keepSouls > 0) this.heroCounters.thresh_souls = keepSouls;
    this.heroStrings = {};
    this.tempBonusMaxHp = 0;
    this.visualScaleCurrent = 1.0;
    this.root.scale.setScalar(1.0);
    this.dashState = null;
    this.knockbackState = null;
    this.pullState = null;
    this.recalling = false;
    this.recallElapsed = 0;
  }

  public recomputeStats(refill = false): void {
    this.recomputeItemBonuses();
    const s = this.config.stats;
    const prevMaxHp = this.maxHp;
    this.maxHp = Math.round(
      s.maxHp + (this.level - 1) * s.hpPerLevel + this.bonusHp + this.graspBonusHp + this.tempBonusMaxHp,
    );
    if (refill) {
      this.hp = this.maxHp;
    } else if (this.maxHp > prevMaxHp) {
      this.hp = Math.min(this.maxHp, this.hp + (this.maxHp - prevMaxHp));
    } else if (this.hp > this.maxHp) {
      this.hp = this.maxHp;
    }

    this.maxResource = s.maxResource;
    if (refill) {
      this.resource = s.resourceType === 'flow' ? 0 : s.maxResource;
    } else {
      this.resource = Math.min(this.resource, this.maxResource);
    }

    const threshArmor = this.config.id === 'thresh' ? this.getCounter('thresh_souls') * 2 : 0;
    const malphArmorBonus = this.getBuff('malphite_w') > 0 ? 28 : 0;
    const jaxRBonus = this.getBuff('jax_r') > 0 ? 35 + this.level * 2 : 0;
    const nasusRBonus = this.getBuff('nasus_r') > 0 ? 32 : 0;
    const mtnMult = 1 + this.mountainDragons * 0.06;
    this.armor = Math.round(
      (s.armor + (this.level - 1) * 3.1 + this.bonusArmor + threshArmor + malphArmorBonus + jaxRBonus + nasusRBonus) * mtnMult,
    );
    this.magicResist = Math.round(
      (s.magicResist + (this.level - 1) * 1.4 + this.bonusMr + jaxRBonus * 0.7 + nasusRBonus) * mtnMult,
    );
  }

  private recomputeItemBonuses(): void {
    this.bonusAd = 0;
    this.bonusAp = 0;
    this.bonusHp = 0;
    this.bonusArmor = 0;
    this.bonusMr = 0;
    this.bonusMoveSpeed = 0;
    this.bonusAttackSpeed = 0;
    this.bonusCritChance = 0;
    this.bonusCritDamage = 0;
    this.bonusArmorPen = 0;
    this.bonusMagicPen = 0;
    this.bonusLifesteal = 0;
    this.bonusAbilityHaste = 0;
    for (const id of this.ownedItemIds) {
      const it = ITEM_BY_ID.get(id);
      if (!it) continue;
      this.bonusAd += it.bonusAd ?? 0;
      this.bonusAp += it.bonusAp ?? 0;
      this.bonusHp += it.bonusHp ?? 0;
      this.bonusArmor += it.bonusArmor ?? 0;
      this.bonusMr += it.bonusMr ?? 0;
      this.bonusMoveSpeed += it.bonusMoveSpeed ?? 0;
      this.bonusAttackSpeed += it.bonusAttackSpeed ?? 0;
      this.bonusCritChance += it.bonusCritChance ?? 0;
      this.bonusCritDamage = Math.max(this.bonusCritDamage, it.bonusCritDamage ?? 0);
      this.bonusArmorPen += it.bonusArmorPen ?? 0;
      this.bonusMagicPen += it.bonusMagicPen ?? 0;
      this.bonusLifesteal += it.bonusLifesteal ?? 0;
      this.bonusAbilityHaste += it.bonusAbilityHaste ?? 0;
    }
  }

  /** Authentic Wild Rift Crit Chance (Yasuo passive Way of the Wanderer doubles Crit Chance!) */
  public getCritChance(): number {
    const mult = this.config.id === 'yasuo' ? 2.0 : 1.0;
    return Math.min(1.0, this.bonusCritChance * mult);
  }

  /** Wild Rift base Crit Damage 175% (+30% = 205% with Infinity Edge; Yasuo passive -10% crit dmg) */
  public getCritDamageMultiplier(): number {
    const base = this.config.id === 'yasuo' ? 1.65 : 1.75;
    return base + this.bonusCritDamage;
  }

  public getArmorPen(): number {
    return this.bonusArmorPen;
  }

  public getMagicPen(): number {
    return this.bonusMagicPen;
  }

  public getLifesteal(): number {
    return Math.min(0.45, this.bonusLifesteal + this.oceanDragons * 0.04);
  }

  public getAbilityHaste(): number {
    return this.bonusAbilityHaste + (this.blueBuffTimer > 0 ? 20 : 0) + this.iceDragons * 10;
  }

  public getActiveEnchantItem(): ItemConfig | null {
    for (let i = this.ownedItemIds.length - 1; i >= 0; i--) {
      const it = ITEM_BY_ID.get(this.ownedItemIds[i]);
      if (it?.enchantId) return it;
    }
    return null;
  }

  public getAttackDamage(): number {
    const s = this.config.stats;
    let ad = s.attackDamage + (this.level - 1) * s.adPerLevel + this.bonusAd;
    if (this.keystoneId === 'conqueror' && this.conquerorStacks > 0 && this.bonusAp <= this.bonusAd) {
      ad += this.conquerorStacks * (2.5 + this.level * 0.45);
    }
    if (this.baronBuffTimer > 0) ad += 35;
    const dragonOffense = this.infernalDragons > 0 ? this.infernalDragons * 0.06 + this.dragonStacks * 0.03 : this.dragonStacks * 0.07;
    if (dragonOffense > 0) ad *= 1 + dragonOffense;
    if (this.rivenRTimer > 0) ad *= 1.22;
    if (this.vayneRTimer > 0) ad += 28 + this.level * 2;
    if (this.dariusNoxianMightTimer > 0) ad += 35 + this.level * 4;
    return Math.round(ad);
  }

  public getAbilityPower(): number {
    let ap = this.config.stats.abilityPower + (this.level - 1) * 4 + this.bonusAp;
    if (this.config.id === 'thresh') ap += this.getCounter('thresh_souls') * 2;
    if (this.keystoneId === 'conqueror' && this.conquerorStacks > 0 && this.bonusAp > this.bonusAd) {
      ap += this.conquerorStacks * (4 + this.level * 0.8);
    }
    if (this.baronBuffTimer > 0) ap += 50;
    const dragonOffense = this.infernalDragons > 0 ? this.infernalDragons * 0.06 + this.dragonStacks * 0.03 : this.dragonStacks * 0.07;
    if (dragonOffense > 0) ap *= 1 + dragonOffense;
    return Math.round(ap);
  }

  public getAttackSpeed(): number {
    const lethalBonus = this.keystoneId === 'lethal_tempo' ? this.lethalStacks * 0.09 : 0;
    let extra = 0;
    if (this.getBuff('jax_passive_timer') > 0) extra += this.getCounter('jax_passive') * 0.08;
    if (this.getBuff('yi_r') > 0) extra += 0.45;
    if (this.getBuff('vi_w_as') > 0) extra += 0.35;
    if (this.getBuff('xin_e_as') > 0) extra += 0.45;
    if (this.getBuff('j4_e_as') > 0) extra += 0.28;
    if (this.getBuff('jinx_passive') > 0) extra += 0.5;
    if (this.getBuff('ashe_q') > 0) extra += 0.4;
    if (this.getBuff('mf_w') > 0) extra += 0.55;
    if (this.getBuff('blitz_w') > 0) extra += 0.35;
    if (this.getBuff('lulu_w_buff') > 0) extra += 0.35;
    if (this.getBuff('fiora_e_charges') > 0) extra += 0.35;
    return this.config.stats.attackSpeed * (1 + (this.level - 1) * 0.03 + this.bonusAttackSpeed + lethalBonus + extra);
  }

  public getMoveSpeed(): number {
    const homeguardMult = this.homeguardTimer > 0 ? 1.45 : 1.0;
    const dragonMult = 1 + this.dragonStacks * 0.04;
    const shrineMult = this.shrineSpeedTimer > 0 ? 1.22 : 1.0;
    return (
      (this.config.stats.moveSpeed + this.bonusMoveSpeed) *
      this.getMoveSpeedMultiplier() *
      homeguardMult *
      dragonMult *
      shrineMult
    );
  }

  public getRecallDuration(): number {
    return this.baronBuffTimer > 0 || this.heraldEyeTimer > 0 ? 2.6 : RECALL_DURATION;
  }

  public getEffectiveAttackRange(): number {
    let r = this.config.stats.attackRange;
    if (this.rivenRTimer > 0) r += 0.65;
    if (this.garenQBuffTimer > 0) r += 1.75;
    if (this.getBuff('jinx_rocket') > 0) r += 2.1;
    if (this.getBuff('akali_passive') > 0) r += 1.2;
    if (this.getBuff('cait_headshot') > 0) r += 1.6;
    if (this.getBuff('nasus_r') > 0) r += 0.5;
    return r;
  }

  public getSkillCooldown(slot: SkillSlot): number {
    const base = this.config.skills[slot].cooldown;
    const rank = Math.max(1, this.skillRanks[slot]);
    const haste = Math.max(0, this.getAbilityHaste());
    let cd = Math.max(0.5, (base * (1 - (rank - 1) * 0.09)) / (1 + haste / 100));
    if (this.config.id === 'nasus' && slot === 'Q' && this.getBuff('nasus_r') > 0) {
      cd *= 0.5;
    }
    return cd;
  }

  /** Buys an item with automatic Wild Rift component consumption & cost discounting! */
  public buyItem(item: ItemConfig): { ok: boolean; spent: number; synthesized: boolean } {
    const plan = resolveItemPurchase(item, this.ownedItemIds);
    if (plan.finalSlotCount > 6 || this.gold < plan.effectiveCost) {
      return { ok: false, spent: 0, synthesized: false };
    }
    this.gold -= plan.effectiveCost;
    if (plan.consumedIndices.length > 0) {
      const dropSet = new Set(plan.consumedIndices);
      this.ownedItemIds = this.ownedItemIds.filter((_, idx) => !dropSet.has(idx));
    }
    this.ownedItemIds.push(item.id);
    this.recomputeItemBonuses();
    this.recomputeStats(false);
    return { ok: true, spent: plan.effectiveCost, synthesized: plan.consumedIndices.length > 0 };
  }

  /** Sells owned item at slotIndex for 70% gold refund */
  public sellItem(slotIndex: number): { ok: boolean; item?: ItemConfig; refund: number } {
    if (slotIndex < 0 || slotIndex >= this.ownedItemIds.length) return { ok: false, refund: 0 };
    const id = this.ownedItemIds[slotIndex];
    const item = ITEM_BY_ID.get(id);
    if (!item) return { ok: false, refund: 0 };
    this.ownedItemIds.splice(slotIndex, 1);
    const refund = getItemSellRefund(item);
    this.gold += refund;
    this.recomputeItemBonuses();
    this.recomputeStats(false);
    return { ok: true, item, refund };
  }

  public recordDamagedBy(attackerUid: string, nowSec: number): void {
    this.damageContributors.set(attackerUid, nowSec);
  }

  public gainXp(amount: number): boolean {
    if (this.level >= MAX_LEVEL) return false;
    this.xp += amount;
    let leveled = false;
    while (this.level < MAX_LEVEL && this.xp >= xpForNextLevel(this.level)) {
      this.xp -= xpForNextLevel(this.level);
      this.level += 1;
      this.skillPoints += 1;
      this.recomputeStats(false);
      this.heal(this.config.stats.hpPerLevel * 0.8);
      leveled = true;
    }
    return leveled;
  }

  /** Authentic Wild Rift skill gating: Q/W/E max 4 (step-gated by level), R unlocks at Lv.5 / Lv.9 / Lv.13 (max 3) */
  public canUpgradeSkill(slot: SkillSlot): boolean {
    if (this.skillPoints <= 0) return false;
    if (slot === 'R') {
      const maxUlt = this.level >= 13 ? 3 : this.level >= 9 ? 2 : this.level >= 5 ? 1 : 0;
      return this.skillRanks.R < maxUlt;
    }
    const maxBasic = Math.min(4, Math.ceil(this.level / 2));
    return this.skillRanks[slot] < maxBasic;
  }

  public upgradeSkill(slot: SkillSlot): boolean {
    if (!this.canUpgradeSkill(slot)) return false;
    this.skillRanks[slot] += 1;
    this.skillPoints -= 1;
    return true;
  }

  public addStatus(effect: Omit<StatusEffect, 'remaining'>): void {
    // Master Yi R Highlander is immune to slows!
    if (effect.type === 'slow' && this.getBuff('yi_r') > 0) return;
    // Fiora W Riposte blocks CC & records parry!
    if (
      this.isParrying() &&
      (effect.type === 'stun' ||
        effect.type === 'knockup' ||
        effect.type === 'root' ||
        effect.type === 'silence' ||
        effect.type === 'polymorph' ||
        effect.type === 'charm')
    ) {
      this.setBuff('fiora_parried', 2.0);
      return;
    }
    const idx = this.statuses.findIndex((s) => s.id === effect.id);
    const full: StatusEffect = { ...effect, remaining: effect.duration };
    if (idx >= 0) this.statuses[idx] = full;
    else this.statuses.push(full);
    this.recomputeShield();
  }

  public removeStatusesByType(type: StatusEffect['type']): void {
    this.statuses = this.statuses.filter((s) => s.type !== type);
    this.recomputeShield();
  }

  public addShield(amount: number, duration: number, id = 'shield'): void {
    this.addStatus({ id, type: 'shield', duration, value: amount });
  }

  public absorbShield(damage: number): number {
    let rem = damage;
    for (const st of this.statuses) {
      if (st.type !== 'shield' || st.value <= 0) continue;
      const take = Math.min(st.value, rem);
      st.value -= take;
      rem -= take;
      if (rem <= 0) break;
    }
    this.statuses = this.statuses.filter((s) => s.type !== 'shield' || s.value > 0.5);
    this.recomputeShield();
    return rem;
  }

  private recomputeShield(): void {
    let sum = 0;
    for (const st of this.statuses) {
      if (st.type === 'shield') sum += st.value;
    }
    this.shield = Math.round(sum);
  }

  public heal(amount: number): void {
    if (!this.alive || amount <= 0) return;
    const hasGrievous = this.statuses.some((s) => s.type === 'grievous_wounds');
    const eff = hasGrievous ? amount * 0.6 : amount;
    this.hp = Math.min(this.maxHp, this.hp + eff);
  }

  public cancelDash(): void {
    this.dashState = null;
  }

  public isInStasis(): boolean {
    return this.stasisTimer > 0;
  }

  public isStealthed(): boolean {
    return this.statuses.some((s) => s.type === 'stealth');
  }

  public isUntargetable(): boolean {
    return this.stasisTimer > 0 || this.statuses.some((s) => s.type === 'untargetable');
  }

  public isAirborne(): boolean {
    return this.statuses.some((s) => s.type === 'knockup');
  }

  public isStunned(): boolean {
    return this.stasisTimer > 0 || this.statuses.some((s) => s.type === 'stun' || s.type === 'knockup');
  }

  public isRooted(): boolean {
    return this.stasisTimer > 0 || this.statuses.some((s) => s.type === 'root');
  }

  /** Wild Rift Quicksilver Enchant: immediately purges CC (stun/root/slow/silence/charm/polymorph) */
  public cleanseControlEffects(): number {
    const before = this.statuses.length;
    this.statuses = this.statuses.filter(
      (s) =>
        s.type !== 'stun' &&
        s.type !== 'root' &&
        s.type !== 'slow' &&
        s.type !== 'silence' &&
        s.type !== 'charm' &&
        s.type !== 'polymorph',
    );
    this.pullState = null;
    return before - this.statuses.length;
  }

  public recordIncomingDamage(
    sourceUid: string,
    sourceName: string,
    sourceHeroId: HeroId | undefined,
    type: 'physical' | 'magic' | 'true',
    amount: number,
    nowSec: number,
  ): void {
    this.recentDamageLog.push({ sourceUid, sourceName, sourceHeroId, type, amount, ts: nowSec });
    // Keep only last 12s window for Death Recap
    while (this.recentDamageLog.length > 48 || (this.recentDamageLog.length > 0 && nowSec - this.recentDamageLog[0].ts > 12.5)) {
      this.recentDamageLog.shift();
    }
  }

  public isPolymorphed(): boolean {
    return this.statuses.some((s) => s.type === 'polymorph');
  }

  public isDodging(): boolean {
    return this.statuses.some((s) => s.type === 'dodge');
  }

  public isParrying(): boolean {
    return this.statuses.some((s) => s.type === 'parry');
  }

  public isCharmed(): boolean {
    return this.statuses.some((s) => s.type === 'charm');
  }

  public isSilenced(): boolean {
    return this.statuses.some((s) => s.type === 'silence' || s.type === 'polymorph' || s.type === 'charm');
  }

  public getMoveSpeedMultiplier(): number {
    let haste = 0;
    let maxSlow = 0;
    for (const s of this.statuses) {
      if (s.type === 'haste') haste += s.value;
      if (s.type === 'slow') maxSlow = Math.max(maxSlow, s.value);
      if (s.type === 'polymorph') maxSlow = Math.max(maxSlow, 0.35);
      if (s.type === 'charm') maxSlow = Math.max(maxSlow, 0.45);
    }
    if (this.getBuff('yi_r') > 0) maxSlow = 0;
    return Math.max(0.25, (1 + haste) * (1 - maxSlow));
  }

  public getDamageReduction(): number {
    let dr = 0;
    for (const s of this.statuses) {
      if (s.type === 'damageReduction') dr = Math.max(dr, s.value);
    }
    return dr;
  }

  public isDashing(): boolean {
    return this.dashState !== null;
  }

  public isCastLocked(): boolean {
    return this.castLockTimer > 1e-4;
  }

  public startDash(
    dest: THREE.Vector3,
    speed: number,
    onArrive?: () => void,
    onStep?: (pos: THREE.Vector3) => boolean,
  ): void {
    this.cancelRecall();
    this.pullState = null;
    this.dashState = { target: dest.clone(), speed, onArrive, onStep };
    const dx = dest.x - this.position.x;
    const dz = dest.z - this.position.z;
    if (Math.hypot(dx, dz) > 0.05) {
      this.facingYaw = Math.atan2(dx, dz);
    }
  }

  public applyPullToward(origin: THREE.Vector3, stopDist = 1.65, speed = 28, onArrive?: () => void): void {
    if (this.isParrying()) {
      this.setBuff('fiora_parried', 2.0);
      return;
    }
    this.cancelRecall();
    this.dashState = null;
    this.knockbackState = null;
    this.pullState = { origin: origin.clone(), stopDist, speed, onArrive };
  }

  public applyKnockback(
    dirX: number,
    dirZ: number,
    distance: number,
    speed: number,
    opts?: { onCollision?: (other: CombatUnit) => void; onWallHit?: () => void },
  ): void {
    if (this.isUntargetable()) return;
    if (this.isParrying()) {
      this.setBuff('fiora_parried', 2.0);
      return;
    }
    this.cancelRecall();
    this.dashState = null;
    this.pullState = null;
    this.knockbackState = {
      dirX,
      dirZ,
      remainingDist: distance,
      speed,
      hitCheckedIds: new Set(),
      onCollision: opts?.onCollision,
      onWallHit: opts?.onWallHit,
    };
  }

  public startRecall(): void {
    if (
      !this.alive ||
      this.recalling ||
      this.isStunned() ||
      this.isSilenced() ||
      this.isRooted() ||
      this.isCharmed() ||
      this.isPolymorphed() ||
      this.dashState
    ) {
      return;
    }
    this.recalling = true;
    this.recallElapsed = 0;
    this.animator?.playLoop('recall');
  }

  public cancelRecall(): void {
    if (!this.recalling) return;
    this.recalling = false;
    this.recallElapsed = 0;
  }

  public triggerDeath(respawnSec = 8.0, wasVisible = true): void {
    this.alive = false;
    this.hp = 0;
    this.deaths += 1;
    this.killStreak = 0;
    this.multiKillCount = 0;
    this.multiKillTimer = 0;
    this.damageContributors.clear();
    this.respawnTimer = respawnSec;
    this.cancelRecall();
    this.clearChampionStates();
    this.statuses = [];
    this.shield = 0;
    this.igniteTimer = 0;
    this.igniteTickAcc = 0;
    this.redBuffTimer = 0;
    this.blueBuffTimer = 0;
    this.baronBuffTimer = 0;
    this.redBurnTimer = 0;
    this.brushRevealTimer = 0;
    this.castWindupTimer = 0;
    this.castWindupLabel = '';
    this.castLockTimer = 0;
    this.backswingTimer = 0;
    this.startDeathVisualOnly(wasVisible);
  }

  /** Starts pure visual death collapse + hold + sink/fade (used both by triggerDeath and Guest multiplayer snapshots) */
  public startDeathVisualOnly(wasVisible: boolean): void {
    this.deathVisibleToViewer = wasVisible;
    this.deathAnimElapsed = 0;
    this.airborneHeight = 0;
    this.shieldBubble.visible = false;
    this.statusAuraRing.visible = false;
    this.recallRingMesh.visible = false;
    if (this.dariusQWindupMesh) this.dariusQWindupMesh.visible = false;
    this.root.position.set(this.position.x, 0, this.position.z);
    this.applyVisualOpacity(1.0);
    const rawDur = this.animator?.getClipDuration('death') || 1.8;
    const playSpeed = rawDur > 3.6 ? Math.min(2.2, rawDur / 3.0) : 1.0;
    this.deathClipDuration = Math.max(0.6, rawDur / playSpeed);
    this.animator?.setSpinning(false);
    this.animator?.setLoopClipOverride('run', null);
    this.animator?.setLoopClipOverride('idle', null);
    this.animator?.setDead(true, playSpeed);
  }

  /** Resets visual corpse state cleanly on respawn (used by respawnAtFountain and Guest multiplayer snapshots) */
  public resetDeathVisualOnly(): void {
    this.deathAnimElapsed = 0;
    this.deathVisibleToViewer = true;
    this.airborneHeight = 0;
    this.castLockTimer = 0;
    this.backswingTimer = 0;
    this.root.position.set(this.position.x, 0, this.position.z);
    this.root.visible = !this.fogHidden;
    this.applyVisualOpacity(1.0);
    this.animator?.setSpinning(false);
    this.animator?.setLoopClipOverride('run', null);
    this.animator?.setLoopClipOverride('idle', null);
    this.animator?.setDead(false);
  }

  public tickDeathVisual(dt: number): void {
    this.deathAnimElapsed += dt;
    const holdEnd = this.deathClipDuration + this.deathHoldDuration;
    if (this.deathAnimElapsed <= holdEnd) {
      this.applyVisualOpacity(1.0);
      return;
    }
    const fadeT = Math.min(1, (this.deathAnimElapsed - holdEnd) / Math.max(0.05, this.deathFadeDuration));
    const alpha = Math.max(0, 1 - fadeT * fadeT);
    this.applyVisualOpacity(alpha);
  }

  public isShowingDeathCorpse(): boolean {
    return (
      !this.alive &&
      this.deathAnimElapsed < this.deathClipDuration + this.deathHoldDuration + this.deathFadeDuration
    );
  }

  public getDeathSinkY(): number {
    const holdEnd = this.deathClipDuration + this.deathHoldDuration;
    if (this.deathAnimElapsed <= holdEnd) return 0;
    const fadeT = Math.min(1, (this.deathAnimElapsed - holdEnd) / Math.max(0.05, this.deathFadeDuration));
    return -0.78 * fadeT * fadeT;
  }

  public applyVisualOpacity(alpha: number): void {
    if (!this.model) return;
    const clamped = Math.max(0, Math.min(1, alpha));
    if (Math.abs(clamped - this.lastVisualOpacity) < 0.004) return;
    this.lastVisualOpacity = clamped;
    const mats = this.stealthMaterials;
    for (let i = 0; i < mats.length; i++) {
      const m = mats[i];
      if (clamped < 0.995) {
        if (!m.transparent) {
          m.transparent = true;
          m.needsUpdate = true;
        }
        m.opacity = clamped;
      } else {
        m.opacity = 1;
        if (m.transparent) {
          m.transparent = false;
          m.needsUpdate = true;
        }
      }
    }
  }

  public respawnAtFountain(fountainOverride?: THREE.Vector3): void {
    const fountain = fountainOverride ?? (this.spawnPoint.lengthSq() > 0.1 ? this.spawnPoint : this.team === 'blue' ? BLUE_FOUNTAIN_POS : RED_FOUNTAIN_POS);
    this.position.copy(fountain);
    this.root.position.copy(fountain);
    this.alive = true;
    this.respawnTimer = 0;
    this.homeguardTimer = 10.0;
    this.statuses = [];
    this.marks = {};
    this.bleedStacks = 0;
    this.silverBoltStacks = 0;
    this.igniteTimer = 0;
    this.igniteTickAcc = 0;
    this.recomputeStats(true);
    this.resetDeathVisualOnly();
  }

  public canCastSkill(slot: SkillSlot, ctx: CombatContext): boolean {
    if (!this.alive) return false;
    if (this.skillRanks[slot] <= 0) return false;
    const cfg = this.config.skills[slot];
    if (cfg.isPassive) return false;
    if (this.isStunned() || this.isSilenced()) return false;

    const recast = this.recasts[slot];
    if (recast) {
      return true;
    }

    if (this.cooldowns[slot] > 0.05) return false;
    if (cfg.cost > 0 && this.resource < cfg.cost) return false;

    // Yasuo R requires a nearby airborne enemy!
    if (this.config.id === 'yasuo' && slot === 'R') {
      const enemies = ctx.getEnemyUnits(this.team);
      return enemies.some(
        (u) =>
          u.alive &&
          !isStructureKind(u.kind) &&
          u.isAirborne() &&
          u.position.distanceTo(this.position) <= cfg.range,
      );
    }

    return true;
  }

  public buildSkillHudState(slot: SkillSlot, ctx: CombatContext): SkillHudState {
    const cfg = this.config.skills[slot];
    const recast = this.recasts[slot];
    const canCast = this.canCastSkill(slot, ctx);
    let badgeText: string | undefined;
    let dynamicIconPath: string | undefined;

    if (this.config.id === 'yasuo') {
      if (slot === 'Q') {
        if (this.yasuoQStacks >= 2) {
          badgeText = '旋风';
          dynamicIconPath = './assets/ui/skills/yasuo_q3.png';
        } else if (this.yasuoQStacks === 1) {
          badgeText = '1';
          dynamicIconPath = './assets/ui/skills/yasuo_q2.png';
        }
      } else if (slot === 'R' && !canCast && this.cooldowns.R <= 0) {
        dynamicIconPath = './assets/ui/skills/yasuo_r_grey.png';
      }
    } else if (this.config.id === 'annie' && this.anniePassiveStacks > 0 && slot !== 'E') {
      badgeText = this.anniePassiveStacks >= 4 ? '晕' : `${this.anniePassiveStacks}`;
    } else if (this.config.id === 'riven') {
      if (slot === 'Q' && this.rivenQCombo > 0) {
        badgeText = `Q${this.rivenQCombo + 1}`;
      } else if (slot === 'R' && recast) {
        dynamicIconPath = './assets/ui/skills/riven_r2.png';
      }
    } else if (this.config.id === 'lee_sin' && slot === 'Q' && recast) {
      dynamicIconPath = './assets/ui/skills/lee_sin_q2.png';
    } else if (this.config.id === 'garen' && slot === 'E' && recast) {
      dynamicIconPath = './assets/ui/skills/garen_e2.png';
    } else if (this.config.id === 'zed') {
      if (slot === 'W' && recast) dynamicIconPath = './assets/ui/skills/zed_w2.png';
      else if (slot === 'R' && recast) dynamicIconPath = './assets/ui/skills/zed_r2.png';
    }

    return {
      slot,
      name: recast ? recast.label : cfg.name,
      rank: this.skillRanks[slot],
      cooldownRemaining: recast ? 0 : this.cooldowns[slot],
      cooldownTotal: this.getSkillCooldown(slot),
      cost: recast ? 0 : cfg.cost,
      canCast,
      canLevelUp: this.canUpgradeSkill(slot),
      recastActive: Boolean(recast),
      recastLabel: recast?.label,
      badgeText,
      isPassive: cfg.isPassive,
      dynamicIconPath,
    };
  }

  public buildSummonerHudState(slot: SummonerSlot): SummonerHudState {
    const id = this.summonerSpells[slot];
    const meta = SUMMONER_META[id];
    const cd = this.summonerCooldowns[slot];
    const ccBlocked = id === 'flash' ? this.isStunned() || this.isRooted() : false;
    return {
      slot,
      id,
      name: meta.name,
      cooldownRemaining: cd,
      cooldownTotal: meta.cooldown,
      canCast: this.alive && cd <= 0.05 && !ccBlocked,
    };
  }

  public update(dt: number, ctx: CombatContext): void {
    // Summoner Spell cooldowns, Warding Totem recharge & multi-kill window always tick even during respawn
    if (this.summonerCooldowns.D > 0) this.summonerCooldowns.D = Math.max(0, this.summonerCooldowns.D - dt);
    if (this.summonerCooldowns.F > 0) this.summonerCooldowns.F = Math.max(0, this.summonerCooldowns.F - dt);
    if (this.wardCharges < WARD_MAX_CHARGES) {
      this.wardCooldown -= dt;
      if (this.wardCooldown <= 0) {
        this.wardCharges = Math.min(WARD_MAX_CHARGES, this.wardCharges + 1);
        this.wardCooldown = WARD_COOLDOWN_SEC;
      }
    }
    if (this.multiKillTimer > 0) {
      this.multiKillTimer = Math.max(0, this.multiKillTimer - dt);
      if (this.multiKillTimer <= 0) this.multiKillCount = 0;
    }

    const ownFountain = ctx.getFountainPosition(this.team);

    // v2.5.0: Skill cooldowns, recasts, active enchant & keystone rune cooldowns ALWAYS tick while dead!
    if (this.enchantCooldown > 0) this.enchantCooldown = Math.max(0, this.enchantCooldown - dt);
    if (this.electrocuteCd > 0) this.electrocuteCd = Math.max(0, this.electrocuteCd - dt);
    if (this.graspCd > 0) this.graspCd = Math.max(0, this.graspCd - dt);
    const cdrStep = this.alive && this.blueBuffTimer > 0 ? dt * 1.18 : dt;
    for (const slot of ['Q', 'W', 'E', 'R'] as SkillSlot[]) {
      if (this.cooldowns[slot] > 0) {
        this.cooldowns[slot] = Math.max(0, this.cooldowns[slot] - cdrStep);
      }
      const rc = this.recasts[slot];
      if (rc) {
        rc.remaining -= dt;
        if (rc.remaining <= 0) {
          delete this.recasts[slot];
          if (this.config.id === 'riven' && slot === 'Q') {
            this.rivenQCombo = 0;
            this.cooldowns.Q = this.getSkillCooldown('Q');
          } else if (this.config.id === 'lee_sin' && slot === 'Q') {
            this.cooldowns.Q = this.getSkillCooldown('Q') * 0.6;
          } else if (this.config.id === 'riven' && slot === 'R') {
            this.cooldowns.R = this.getSkillCooldown('R');
          }
        }
      }
    }

    if (!this.alive) {
      this.inBrush = false;
      this.inBrushIndex = -1;
      this.brushConcealedFromEnemy = false;
      this.shieldBubble.visible = false;
      this.statusAuraRing.visible = false;
      this.recallRingMesh.visible = false;
      if (this.dariusQWindupMesh) this.dariusQWindupMesh.visible = false;
      this.tickDeathVisual(dt);
      const showCorpse =
        this.isShowingDeathCorpse() &&
        !this.fogHidden &&
        (this.isHuman || ctx.isNearCamera(this.position, 30));
      this.root.visible = showCorpse;
      this.root.position.set(this.position.x, this.getDeathSinkY(), this.position.z);
      if (showCorpse) this.animator?.update(dt);
      this.respawnTimer -= dt;
      if (this.respawnTimer <= 0) {
        this.respawnAtFountain(this.spawnPoint);
        if (ctx.isNearCamera(this.position)) {
          ctx.vfx.spawnRing(this.position, 0.5, 3.2, 0x38bdf8, 0.5);
        }
      }
      return;
    }

    const nearCam = !this.fogHidden && (this.isHuman || ctx.isNearCamera(this.position, 30));
    this.root.visible = nearCam;

    if (this.homeguardTimer > 0) this.homeguardTimer = Math.max(0, this.homeguardTimer - dt);
    if (this.redBuffTimer > 0) this.redBuffTimer = Math.max(0, this.redBuffTimer - dt);
    if (this.blueBuffTimer > 0) this.blueBuffTimer = Math.max(0, this.blueBuffTimer - dt);
    if (this.baronBuffTimer > 0) this.baronBuffTimer = Math.max(0, this.baronBuffTimer - dt);
    if (this.heraldEyeTimer > 0) this.heraldEyeTimer = Math.max(0, this.heraldEyeTimer - dt);
    if (this.elderBuffTimer > 0) this.elderBuffTimer = Math.max(0, this.elderBuffTimer - dt);
    if (this.castWindupTimer > 0) {
      this.castWindupTimer = Math.max(0, this.castWindupTimer - dt);
      if (this.castWindupTimer <= 0) this.castWindupLabel = '';
    }
    const wasCastLocked = this.isCastLocked();
    if (this.castLockTimer > 0) this.castLockTimer = Math.max(0, this.castLockTimer - dt);
    if (this.backswingTimer > 0) this.backswingTimer = Math.max(0, this.backswingTimer - dt);
    if (this.stasisTimer > 0) {
      this.stasisTimer = Math.max(0, this.stasisTimer - dt);
      if (this.stasisTimer <= 0) {
        this.clearStasisVisual();
      }
    }
    if (this.shrineSpeedTimer > 0) this.shrineSpeedTimer = Math.max(0, this.shrineSpeedTimer - dt);
    if (this.brushRevealTimer > 0) this.brushRevealTimer = Math.max(0, this.brushRevealTimer - dt);
    if (this.conquerorTimer > 0) {
      this.conquerorTimer = Math.max(0, this.conquerorTimer - dt);
      if (this.conquerorTimer <= 0) this.conquerorStacks = 0;
    }
    if (this.electrocuteWindow > 0) {
      this.electrocuteWindow = Math.max(0, this.electrocuteWindow - dt);
      if (this.electrocuteWindow <= 0) {
        this.electrocuteHits = 0;
        this.electrocuteTargetUid = '';
      }
    }
    if (this.lethalTimer > 0) {
      this.lethalTimer = Math.max(0, this.lethalTimer - dt);
      if (this.lethalTimer <= 0) this.lethalStacks = 0;
    }

    // Update O(1) stealth brush index on Summoner's Rift (37 official patches) & Howling Abyss (4 bridge patches)
    if (ctx.getTheme() === 'mid') {
      this.inBrushIndex = getRiftBrushIndex(this.position);
      this.inBrush = this.inBrushIndex >= 0;
    } else {
      this.inBrushIndex = getAramBrushIndex(this.position);
      this.inBrush = this.inBrushIndex >= 0;
    }

    this.timeSinceHeroDamage += dt;
    this.attackCooldown = Math.max(0, this.attackCooldown - dt);

    // Resource regen (+12/s from Blue Buff), Garen passive regen, & Red Buff out-of-combat regen
    const st = this.config.stats;
    if (st.resourceType === 'mana' || st.resourceType === 'energy') {
      const blueBonus = this.blueBuffTimer > 0 ? 12 : 0;
      this.resource = Math.min(this.maxResource, this.resource + (st.resourceRegen + blueBonus) * dt);
    }
    if (this.config.id === 'garen' && this.timeSinceHeroDamage >= 5.0) {
      this.heal(this.maxHp * 0.022 * dt);
    }
    if (this.redBuffTimer > 0 && this.timeSinceHeroDamage >= 4.0) {
      this.heal(this.maxHp * 0.025 * dt);
    }

    // Red Buff burn DoT ticks
    if (this.redBurnTimer > 0) {
      this.redBurnTimer -= dt;
      this.redBurnTickAcc += dt;
      if (this.redBurnTickAcc >= 0.9) {
        this.redBurnTickAcc -= 0.9;
        const src = ctx.getAllUnits().find((u) => u.uid === this.redBurnSourceId) ?? this;
        ctx.dealDamage(src, this, this.redBurnTickDamage, 'true', { suppressPopup: true, skillTag: 'red_buff' });
      }
      if (this.redBurnTimer <= 0) {
        this.redBurnTimer = 0;
        this.redBurnTickAcc = 0;
      }
    }

    // Fountain fast heal & Homeguard speed refresh
    if (this.position.distanceTo(ownFountain) <= FOUNTAIN_HEAL_RADIUS + 2.2) {
      this.heal(this.maxHp * 0.28 * dt);
      if (st.resourceType === 'mana') {
        this.resource = Math.min(this.maxResource, this.resource + this.maxResource * 0.32 * dt);
      }
      if (ctx.getTheme() === 'mid') {
        this.homeguardTimer = Math.max(this.homeguardTimer, 8.5);
      }
    }

    // Update statuses
    for (let i = this.statuses.length - 1; i >= 0; i--) {
      this.statuses[i].remaining -= dt;
      if (this.statuses[i].remaining <= 0) {
        this.statuses.splice(i, 1);
      }
    }
    this.recomputeShield();

    // Update marks (including Zed R Death Mark detonation!)
    for (const [markKey, mk] of Object.entries(this.marks)) {
      mk.remaining -= dt;
      if (mk.remaining <= 0) {
        if (markKey === 'zed_r') {
          const zed = ctx.getAllUnits().find((u) => u.uid === mk.sourceId);
          const accum = mk.data?.accum ?? 0;
          const popDmg = 110 + accum * 0.42;
          if (zed) {
            ctx.dealDamage(zed, this, popDmg, 'physical', { skillTag: 'zed_r_pop' });
            if (nearCam) {
              ctx.vfx.spawnBurst(this.position, 0xef4444, 18, 7.5, './assets/vfx/zed/ult_swirls.webp');
              ctx.vfx.spawnGroundDecal(this.position, 3.2, 0xef4444, 0.45, './assets/vfx/zed/r_marker.webp', { spinSpeed: 4 });
              ctx.playSfx('skill_ult');
            }
          }
        }
        delete this.marks[markKey];
      }
    }

    // Summoner Ignite true-damage burn ticks
    if (this.igniteTimer > 0) {
      this.igniteTimer -= dt;
      this.igniteTickAcc += dt;
      if (this.igniteTickAcc >= 1.0) {
        this.igniteTickAcc -= 1.0;
        const caster = ctx.getAllUnits().find((u) => u.uid === this.igniteSourceId) ?? this;
        ctx.dealDamage(caster, this, this.igniteTickDamage, 'true', { skillTag: 'summoner_ignite' });
        if (nearCam) {
          ctx.vfx.spawnBurst(this.position, 0xf97316, 6, 3.6, './assets/vfx/common/spark.webp');
        }
      }
      if (this.igniteTimer <= 0) {
        this.igniteTimer = 0;
        this.igniteTickAcc = 0;
      }
    }

    // Darius bleed ticks
    if (this.bleedStacks > 0) {
      this.bleedTimer -= dt;
      const darius = ctx.getAllUnits().find((u) => u.uid === this.bleedSourceId);
      if (darius && Math.floor((this.bleedTimer + dt) * 1.2) !== Math.floor(this.bleedTimer * 1.2)) {
        ctx.dealDamage(darius, this, this.bleedStacks * 9, 'physical', { suppressPopup: true });
      }
      if (this.bleedTimer <= 0) {
        this.bleedStacks = 0;
      }
    }

    // Champion-specific timers
    if (this.yasuoQTimer > 0) {
      this.yasuoQTimer -= dt;
      if (this.yasuoQTimer <= 0) this.yasuoQStacks = 0;
    }
    for (const [tid, rem] of this.yasuoELockout.entries()) {
      if (rem - dt <= 0) this.yasuoELockout.delete(tid);
      else this.yasuoELockout.set(tid, rem - dt);
    }
    if (this.annieReflectTimer > 0) this.annieReflectTimer -= dt;
    if (this.garenQBuffTimer > 0) this.garenQBuffTimer -= dt;
    if (this.dariusWBuffTimer > 0) this.dariusWBuffTimer -= dt;
    if (this.dariusNoxianMightTimer > 0) this.dariusNoxianMightTimer -= dt;
    if (this.vayneQBuffTimer > 0) this.vayneQBuffTimer -= dt;
    if (this.vayneRTimer > 0) this.vayneRTimer -= dt;
    if (this.rivenRTimer > 0) this.rivenRTimer -= dt;
    if (this.rivenQComboTimer > 0) {
      this.rivenQComboTimer -= dt;
      if (this.rivenQComboTimer <= 0) this.rivenQCombo = 0;
    }

    // Unified 25-champion buff countdown & expiry hooks
    for (const key of Object.keys(this.heroBuffs)) {
      const prev = this.heroBuffs[key];
      const next = prev - dt;
      if (next <= 0) {
        delete this.heroBuffs[key];
        this.onHeroBuffExpired(key, ctx);
      } else {
        this.heroBuffs[key] = next;
      }
    }

    // Malphite Passive: Granite Shield out of combat (6s)
    if (
      this.config.id === 'malphite' &&
      this.timeSinceHeroDamage >= 6.0 &&
      this.getBuff('malphite_shield_cd') <= 0
    ) {
      this.setBuff('malphite_shield_cd', 8.0);
      this.addShield(Math.round(this.maxHp * 0.11), 6.5, 'malphite_passive_shield');
      if (nearCam) ctx.vfx.spawnRing(this.position, 0.3, 2.2, 0xd97706, 0.35);
    }

    // Master Yi W Meditate & Soraka Q Rejuvenation periodic heals
    if (this.getBuff('yi_w_channel') > 0) {
      this.heal((45 + this.level * 12 + this.getAbilityPower() * 0.35) * dt);
    }
    if (this.getBuff('soraka_q_regen') > 0) {
      this.heal((32 + this.level * 6 + this.getAbilityPower() * 0.25) * dt);
    }

    // Garen E spin damage ticks with official Riot e_spin vortex & 4-spin 25% Armor Shred!
    if (this.garenESpinTimer > 0) {
      this.garenESpinTimer -= dt;
      this.garenESpinTick -= dt;
      this.animator?.setSpinning(true);
      if (this.garenESpinTick <= 0) {
        this.garenESpinTick = 0.34;
        const spinDmg = 28 + this.getAttackDamage() * 0.42 + (this.skillRanks.E - 1) * 12;
        if (nearCam) {
          ctx.vfx.spawnGroundDecal(this.position, 4.0, 0xfde047, 0.34, './assets/vfx/garen/e_spin.webp', { spinSpeed: 9 });
        }
        for (const enemy of ctx.getEnemyUnits(this.team)) {
          if (enemy.alive && !isStructureKind(enemy.kind) && enemy.position.distanceTo(this.position) <= 4.2) {
            ctx.dealDamage(this, enemy, spinDmg, 'physical', { skillTag: 'garen_e' });
            const prevHits =
              enemy.marks.garen_e_hits?.sourceId === this.uid
                ? (enemy.marks.garen_e_hits.data?.stacks ?? 0)
                : 0;
            const nextHits = prevHits + 1;
            enemy.marks.garen_e_hits = { remaining: 3.5, sourceId: this.uid, data: { stacks: nextHits } };
            if (nextHits === 4 || (nextHits > 4 && !enemy.marks.garen_e_shred)) {
              enemy.marks.garen_e_shred = { remaining: 6.0, sourceId: this.uid, data: { ratio: 0.25 } };
              if (nearCam) {
                ctx.vfx.spawnPopup(enemy.position, '破甲 -25%!', 'status');
                ctx.vfx.spawnRing(enemy.position, 0.35, 2.2, 0xfbbf24, 0.35, './assets/vfx/garen/e_spin.webp');
              }
            } else if (nextHits > 4 && enemy.marks.garen_e_shred) {
              enemy.marks.garen_e_shred.remaining = 6.0;
            }
          }
        }
      }
      if (this.garenESpinTimer <= 0) {
        this.animator?.setSpinning(false);
        delete this.recasts.E;
      }
    }

    // Darius Q moving 0.65s windup -> outer/inner ring cleave!
    if (this.dariusQWindupTimer > 0) {
      this.dariusQWindupTimer -= dt;
      if (this.dariusQWindupMesh) {
        this.dariusQWindupMesh.position.set(this.position.x, 0.1, this.position.z);
      }
      if (this.dariusQWindupTimer <= 0) {
        if (this.dariusQWindupMesh) {
          ctx.scene.remove(this.dariusQWindupMesh);
          disposeObject3D(this.dariusQWindupMesh);
          this.dariusQWindupMesh = null;
        }
        this.executeDariusQSwing(ctx);
      }
    }

    // Dynamically bind authentic Riot multi-state run/idle loop overrides per champion!
    if (this.animator) {
      let runOverride: string | null = null;
      let idleOverride: string | null = null;
      const cid = this.config.id;
      if (cid === 'garen') {
        if (this.garenESpinTimer > 0) {
          runOverride = 'spell3_0';
          idleOverride = 'spell3_0';
        } else if (this.garenQBuffTimer > 0) {
          runOverride = 'run_spell1';
        }
      } else if (cid === 'darius') {
        if (this.dariusQWindupTimer > 0) {
          runOverride = 'spell1windup';
          idleOverride = 'spell1windup';
        } else if (this.dariusWBuffTimer > 0) {
          runOverride = 'spell2_run';
        }
      } else if (cid === 'riven' && this.rivenRTimer > 0) {
        runOverride = 'run_ult';
        idleOverride = 'idle1_ult';
      } else if (cid === 'master_yi' && this.getBuff('yi_r') > 0) {
        runOverride = 'run_haste';
      } else if (cid === 'jinx' && this.getBuff('jinx_rocket') > 0) {
        runOverride = 'r_run';
        idleOverride = 'r_idle1';
      } else if (cid === 'leona' && this.getBuff('leona_w_active') > 0) {
        runOverride = 'spell2_run';
        idleOverride = 'spell2_idle';
      } else if (cid === 'vi' && this.getBuff('vi_r_dash') > 0) {
        runOverride = 'spell4_run';
        idleOverride = 'spell4_run';
      } else if (cid === 'katarina' && this.getBuff('kata_r_spin') > 0) {
        runOverride = 'spell4';
        idleOverride = 'spell4';
      } else if (cid === 'lucian' && this.getBuff('lucian_r_cull') > 0) {
        runOverride = 'spell4_0';
        idleOverride = 'spell4_idle_0';
      } else if (cid === 'nasus' && this.getBuff('nasus_r') > 0) {
        runOverride = 'run_ult';
      } else if (cid === 'vayne' && this.vayneRTimer > 0) {
        runOverride = 'run_ult';
        idleOverride = 'idle_ult';
      } else if (cid === 'jax' && this.getBuff('jax_e_active') > 0) {
        runOverride = 'spell3';
        idleOverride = 'spell3';
      }
      this.animator.setLoopClipOverride('run', runOverride);
      this.animator.setLoopClipOverride('idle', idleOverride);
    }

    // Movement / Pull / Dash / Knockback / Charm / Recall
    const moving = Math.hypot(this.moveInputX, this.moveInputZ) > 0.08;
    if (moving && this.recalling) {
      this.cancelRecall();
    }

    if (this.recalling) {
      this.recallElapsed += dt;
      this.recallRingMesh.visible = true;
      this.recallRingMesh.rotation.y += dt * 2.1;
      // Lazy-bind official Riot recall textures if loaded asynchronously
      this.recallRingMesh.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        const m = child.material as THREE.MeshBasicMaterial;
        if (m.map) return;
        const path =
          child.name === 'recallRingPlane'
            ? './assets/vfx/indicators/recall_ring.webp'
            : child.name === 'recallGlowPlane'
              ? './assets/vfx/indicators/recall_glow.webp'
              : child.name === 'recallBeamCyl'
                ? './assets/vfx/indicators/recall_beam.webp'
                : null;
        if (path) {
          const tex = vfxTextureBank.get(path);
          if (tex) {
            m.map = tex;
            m.needsUpdate = true;
          }
        }
      });
      if (this.recallElapsed >= this.getRecallDuration()) {
        this.recalling = false;
        this.recallElapsed = 0;
        this.position.copy(this.spawnPoint.lengthSq() > 0.1 ? this.spawnPoint : ownFountain);
        this.root.position.copy(this.position);
        this.homeguardTimer = 9.0;
        if (ctx.isNearCamera(this.position)) {
          ctx.vfx.spawnRing(this.position, 0.6, 3.8, 0x38bdf8, 0.55, './assets/vfx/indicators/recall_ring.webp');
          ctx.playSfx('recall_complete', undefined, this.position);
        }
      }
    } else {
      this.recallRingMesh.visible = false;
    }

    const charmStatus = this.statuses.find((s) => s.type === 'charm');

    if (this.pullState) {
      const ps = this.pullState;
      const dx = ps.origin.x - this.position.x;
      const dz = ps.origin.z - this.position.z;
      const dist = Math.hypot(dx, dz);
      const step = ps.speed * dt;
      if (dist <= ps.stopDist + step) {
        if (dist > 0.05) {
          const finalDist = Math.min(dist, Math.max(0, dist - ps.stopDist));
          this.position.x += (dx / dist) * finalDist;
          this.position.z += (dz / dist) * finalDist;
        }
        ctx.clampToArena(this.position, this.radius, this.team);
        const cb = ps.onArrive;
        this.pullState = null;
        cb?.();
      } else {
        this.position.x += (dx / dist) * step;
        this.position.z += (dz / dist) * step;
        ctx.clampToArena(this.position, this.radius, this.team);
      }
    } else if (this.knockbackState) {
      const kb = this.knockbackState;
      const step = Math.min(kb.remainingDist, kb.speed * dt);
      this.position.x += kb.dirX * step;
      this.position.z += kb.dirZ * step;
      kb.remainingDist -= step;

      const clamp = ctx.clampToArena(this.position, this.radius, this.team);
      const hitTower = ctx.hitsSolidObstacle(this.position, this.radius);

      if (kb.onCollision) {
        for (const unit of ctx.getAllUnits()) {
          if (
            unit.alive &&
            unit.uid !== this.uid &&
            unit.team === this.team &&
            !isStructureKind(unit.kind) &&
            !kb.hitCheckedIds.has(unit.uid) &&
            unit.position.distanceTo(this.position) <= this.radius + unit.radius + 0.65
          ) {
            kb.hitCheckedIds.add(unit.uid);
            kb.onCollision(unit);
          }
        }
      }

      if (clamp.hitWall || hitTower) {
        kb.onWallHit?.();
        this.knockbackState = null;
      } else if (kb.remainingDist <= 0.01) {
        this.knockbackState = null;
      }
    } else if (this.dashState) {
      const ds = this.dashState;
      const dx = ds.target.x - this.position.x;
      const dz = ds.target.z - this.position.z;
      const dist = Math.hypot(dx, dz);
      const step = ds.speed * dt;
      if (dist <= step + 0.05) {
        const landed = ctx.resolveBlinkDestination(this.position, ds.target, this.radius, this.team);
        this.position.copy(landed);
        const stoppedByStep = ds.onStep ? ds.onStep(this.position) : false;
        const cb = ds.onArrive;
        this.dashState = null;
        if (!stoppedByStep) {
          cb?.();
        }
      } else {
        // Glide cleanly across thin pit/jungle walls mid-dash; landing position resolves cleanly on arrival!
        this.position.x += (dx / dist) * step;
        this.position.z += (dz / dist) * step;
        if (ds.onStep && ds.onStep(this.position)) {
          const landed = ctx.resolveBlinkDestination(this.position, this.position, this.radius, this.team);
          this.position.copy(landed);
          this.dashState = null;
        }
      }
    } else if (charmStatus && !this.isStunned() && !this.isRooted()) {
      // Ahri E Charm: victim walks helplessly toward the charmer!
      const charmer = charmStatus.sourceId
        ? ctx.getAllUnits().find((u) => u.uid === charmStatus.sourceId)
        : null;
      if (charmer && charmer.alive) {
        const dx = charmer.position.x - this.position.x;
        const dz = charmer.position.z - this.position.z;
        const dist = Math.hypot(dx, dz);
        if (dist > 1.4) {
          const stepDist = this.getMoveSpeed() * 0.72 * dt;
          this.position.x += (dx / dist) * stepDist;
          this.position.z += (dz / dist) * stepDist;
          ctx.clampToArena(this.position, this.radius, this.team);
          this.facingYaw = lerpAngle(this.facingYaw, Math.atan2(dx, dz), Math.min(1, dt * 12));
          if (nearCam) this.animator?.playLoop('run');
        }
      }
    } else if (moving && !this.isStunned() && !this.isRooted() && !wasCastLocked && !this.isCastLocked()) {
      if (this.backswingTimer > 0) {
        this.backswingTimer = 0;
        this.animator?.cancelOneShotToLoop('run');
      }
      let speed = this.getMoveSpeed();
      if (this.config.id === 'vayne') {
        const enemyHero = ctx.getEnemyHero(this.team, this.position);
        if (enemyHero && enemyHero.alive) {
          const toX = enemyHero.position.x - this.position.x;
          const toZ = enemyHero.position.z - this.position.z;
          const dot = toX * this.moveInputX + toZ * this.moveInputZ;
          if (dot > 0) speed *= this.vayneRTimer > 0 ? 1.24 : 1.1;
        }
      } else if (this.config.id === 'soraka') {
        // Soraka Passive Salvation: +40% speed moving toward wounded allied hero (<45% HP)
        const lowAlly = ctx
          .getAlliedHeroes(this.team)
          .find((a) => a.uid !== this.uid && a.alive && a.hp / Math.max(1, a.maxHp) < 0.45 && a.position.distanceTo(this.position) <= 28);
        if (lowAlly) {
          const toX = lowAlly.position.x - this.position.x;
          const toZ = lowAlly.position.z - this.position.z;
          if (toX * this.moveInputX + toZ * this.moveInputZ > 0) speed *= 1.4;
        }
      }

      const stepDist = speed * dt;
      this.position.x += this.moveInputX * stepDist;
      this.position.z += this.moveInputZ * stepDist;
      ctx.resolveHeroObstacles(this.position, this.radius, this.moveInputX, this.moveInputZ, stepDist, this.team);
      ctx.clampToArena(this.position, this.radius, this.team);

      if (this.config.id === 'yasuo') {
        this.resource = Math.min(this.maxResource, this.resource + speed * dt * 3.5);
      }

      const targetYaw = Math.atan2(this.moveInputX, this.moveInputZ);
      this.facingYaw = lerpAngle(this.facingYaw, targetYaw, Math.min(1, dt * 14));
      if (nearCam) this.animator?.playLoop('run');
    } else if (!this.recalling && !wasCastLocked && !this.isCastLocked() && nearCam) {
      this.animator?.playLoop('idle');
    }

    // Smooth visual growth for Nasus R (Fury of the Sands) & Lulu R (Wild Growth)
    const desiredScale = this.getBuff('nasus_r') > 0 || this.getBuff('lulu_r_grow') > 0 ? 1.28 : 1.0;
    if (Math.abs(desiredScale - this.visualScaleCurrent) > 0.004) {
      this.visualScaleCurrent += (desiredScale - this.visualScaleCurrent) * Math.min(1, dt * 6);
      this.root.scale.setScalar(this.visualScaleCurrent);
    }

    const targetAirY = this.isAirborne() || this.getBuff('fizz_e_air') > 0 ? 1.65 : 0;
    this.airborneHeight += (targetAirY - this.airborneHeight) * Math.min(1, dt * 12);

    this.root.position.set(this.position.x, this.airborneHeight, this.position.z);
    this.root.rotation.y = this.facingYaw;

    // Skip visual ring/stealth/skeletal GPU matrix updates for distant off-screen heroes (5v5 60fps+ LOD!)
    this.tickHitFlash(dt);
    if (nearCam) {
      this.shieldBubble.visible = this.shield > 0;
      this.updateAuraRing();
      this.updateStealthVisual();
      if (this.isHuman || ctx.isNearCamera(this.position, 24)) {
        this.animLodAccum = 0;
        this.animator?.update(dt);
      } else {
        this.animLodAccum += dt;
        if (this.animLodAccum >= 0.032) {
          this.animator?.update(this.animLodAccum);
          this.animLodAccum = 0;
        }
      }
    }
  }

  private onHeroBuffExpired(key: string, ctx: CombatContext): void {
    const near = ctx.isNearCamera(this.position, 42);
    if (key === 'nasus_r' || key === 'lulu_r_grow') {
      if (this.getBuff('nasus_r') <= 0 && this.getBuff('lulu_r_grow') <= 0) {
        this.tempBonusMaxHp = 0;
        this.recomputeStats(false);
      }
    } else if (key === 'malphite_w' || key === 'jax_r') {
      this.recomputeStats(false);
    } else if (key === 'jax_e_active') {
      this.removeStatusesByType('dodge');
      delete this.recasts.E;
      this.animator?.playClipOnce('spell3b', 0.45, 1.2);
      const dmg = 65 + this.getAttackDamage() * 0.75 + (this.skillRanks.E - 1) * 32;
      if (near) {
        ctx.playSfx('skill_impact');
        ctx.vfx.spawnRing(this.position, 0.4, 4.6, 0x818cf8, 0.38, './assets/vfx/common/shockwave.webp');
        ctx.vfx.spawnBurst(this.position, 0xc084fc, 14, 6);
        ctx.triggerCameraShake?.(0.16, 0.12);
      }
      for (const e of ctx.getEnemyUnits(this.team)) {
        if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(this.position) <= 4.6 + e.radius) {
          ctx.dealDamage(this, e, dmg, 'physical', { skillTag: 'jax_e' });
          e.addStatus({ id: 'jax_e_stun', type: 'stun', duration: 1.25, value: 1, sourceId: this.uid });
          if (near) ctx.vfx.spawnPopup(e.position, '反击晕眩!', 'status');
        }
      }
    } else if (key === 'leona_w_active') {
      const dmg = 75 + this.getAbilityPower() * 0.55 + this.armor * 0.45 + (this.skillRanks.W - 1) * 32;
      if (near) {
        ctx.playSfx('skill_fire');
        ctx.vfx.spawnRing(this.position, 0.5, 4.8, 0xf59e0b, 0.42, './assets/vfx/common/shockwave.webp');
        ctx.vfx.spawnBurst(this.position, 0xfde047, 16, 6.5);
      }
      for (const e of ctx.getEnemyUnits(this.team)) {
        if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(this.position) <= 4.7 + e.radius) {
          ctx.dealDamage(this, e, dmg, 'magic', { skillTag: 'leona_w' });
          e.marks.leona_sunlight = { remaining: 3.5, sourceId: this.uid };
        }
      }
    } else if (key === 'fiora_w_active') {
      const parried = this.getBuff('fiora_parried') > 0;
      this.setBuff('fiora_parried', 0);
      this.animator?.playClipOnce('spell2', 0.42, 1.2);
      const savedDx = this.getCounter('fiora_w_dx');
      const savedDz = this.getCounter('fiora_w_dz');
      const savedLen = Math.hypot(savedDx, savedDz);
      const dx = savedLen > 0.01 ? savedDx / savedLen : Math.sin(this.facingYaw);
      const dz = savedLen > 0.01 ? savedDz / savedLen : Math.cos(this.facingYaw);
      this.facingYaw = Math.atan2(dx, dz);
      const dmg = 90 + this.getAttackDamage() * 0.65 + this.getAbilityPower() * 0.8 + (this.skillRanks.W - 1) * 35;
      if (near) {
        ctx.playSfx('skill_slash');
        ctx.vfx.spawnBeam(this.position, dx, dz, 7.4, 1.35, parried ? 0xfacc15 : 0x38bdf8, 0.34);
      }
      for (const e of ctx.getEnemyUnits(this.team)) {
        if (!e.alive || isStructureKind(e.kind)) continue;
        const rx = e.position.x - this.position.x;
        const rz = e.position.z - this.position.z;
        const proj = rx * dx + rz * dz;
        const perp = Math.abs(rx * -dz + rz * dx);
        if (proj >= -0.4 && proj <= 7.5 + e.radius && perp <= 1.25 + e.radius) {
          ctx.dealDamage(this, e, dmg, 'magic', { skillTag: 'fiora_w' });
          if (parried) {
            e.addStatus({ id: 'fiora_w_stun', type: 'stun', duration: 1.5, value: 1, sourceId: this.uid });
            if (near) ctx.vfx.spawnPopup(e.position, '反手强晕!', 'status');
          } else {
            e.addStatus({ id: 'fiora_w_slow', type: 'slow', duration: 1.6, value: 0.45, sourceId: this.uid });
          }
          break;
        }
      }
    } else if (key === 'kata_w_dagger') {
      const dmg = 65 + this.getAbilityPower() * 0.72 + this.getAttackDamage() * 0.6 + (this.skillRanks.W - 1) * 28;
      if (near) {
        ctx.playSfx('skill_slash');
        ctx.vfx.spawnRing(this.position, 0.4, 4.2, 0xf43f5e, 0.35, './assets/vfx/common/shockwave.webp');
        ctx.vfx.spawnBurst(this.position, 0xfb7185, 12, 6);
      }
      for (const e of ctx.getEnemyUnits(this.team)) {
        if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(this.position) <= 4.2 + e.radius) {
          ctx.dealDamage(this, e, dmg, 'magic', { skillTag: 'katarina_w' });
        }
      }
    } else if (key === 'fizz_e_air') {
      this.removeStatusesByType('untargetable');
      this.animator?.playClipOnce('spell3c', 0.42, 1.2);
      const dmg = 90 + this.getAbilityPower() * 0.85 + (this.skillRanks.E - 1) * 42;
      if (near) {
        ctx.playSfx('skill_impact');
        ctx.vfx.spawnRing(this.position, 0.5, 4.2, 0x0ea5e9, 0.42, './assets/vfx/common/shockwave.webp');
        ctx.vfx.spawnBurst(this.position, 0x38bdf8, 16, 6.5);
        ctx.triggerCameraShake?.(0.16, 0.12);
      }
      for (const e of ctx.getEnemyUnits(this.team)) {
        if (e.alive && !isStructureKind(e.kind) && e.position.distanceTo(this.position) <= 4.1 + e.radius) {
          ctx.dealDamage(this, e, dmg, 'magic', { skillTag: 'fizz_e' });
          e.addStatus({ id: 'fizz_e_slow', type: 'slow', duration: 1.8, value: 0.45, sourceId: this.uid });
        }
      }
    } else if (key === 'jax_passive_timer') {
      this.setCounter('jax_passive', 0);
    }
  }

  private executeDariusQSwing(ctx: CombatContext): void {
    this.animator?.playClipOnce('spell1', 0.45, 1.25);
    const outerR = 5.2;
    const innerR = 2.5;
    const ad = this.getAttackDamage();
    const outerDmg = 65 + ad * 1.15 + (this.skillRanks.Q - 1) * 30;
    const innerDmg = outerDmg * 0.35;

    if (ctx.isNearCamera(this.position)) {
      ctx.playSfx('skill_slash');
      ctx.vfx.spawnGroundDecal(this.position, outerR, 0xdc2626, 0.36, './assets/vfx/darius/q_spin.webp', { spinSpeed: 12 });
      ctx.vfx.spawnRing(this.position, innerR, outerR, 0xdc2626, 0.34, './assets/vfx/darius/q_outer.webp');
      ctx.vfx.spawnBurst(this.position, 0xef4444, 14, 6.5, './assets/vfx/darius/blood_splat.webp');
    }

    let hitEnemyHeroOuter = false;
    for (const enemy of ctx.getEnemyUnits(this.team)) {
      if (!enemy.alive || isStructureKind(enemy.kind)) continue;
      const dist = enemy.position.distanceTo(this.position);
      if (dist <= outerR + enemy.radius) {
        if (dist >= innerR - enemy.radius * 0.4) {
          ctx.dealDamage(this, enemy, outerDmg, 'physical', { skillTag: 'darius_q_outer' });
          this.applyDariusBleed(enemy);
          if (enemy.kind === 'hero') hitEnemyHeroOuter = true;
        } else {
          ctx.dealDamage(this, enemy, innerDmg, 'physical', { skillTag: 'darius_q_inner' });
        }
      }
    }

    if (hitEnemyHeroOuter) {
      const healAmt = Math.round((this.maxHp - this.hp) * 0.16 + 45);
      this.heal(healAmt);
      if (ctx.isNearCamera(this.position)) {
        ctx.vfx.spawnPopup(this.position, `+${healAmt}`, 'heal');
      }
    }
  }

  public applyDariusBleed(target: CombatUnit): void {
    if (isStructureKind(target.kind)) return;
    target.bleedStacks = Math.min(5, (target.bleedStacks ?? 0) + 1);
    target.bleedTimer = 5.0;
    target.bleedSourceId = this.uid;
    if (target.kind === 'hero' && target.bleedStacks >= 5) {
      this.dariusNoxianMightTimer = 5.0;
    }
  }

  private updateAuraRing(): void {
    const mat = this.statusAuraRing.material as THREE.MeshBasicMaterial;
    if (this.isPolymorphed()) {
      this.statusAuraRing.visible = true;
      mat.color.setHex(0xe879f9);
    } else if (this.isCharmed()) {
      this.statusAuraRing.visible = true;
      mat.color.setHex(0xf472b6);
    } else if (this.getBuff('jax_e_active') > 0 || this.isParrying()) {
      this.statusAuraRing.visible = true;
      mat.color.setHex(0x818cf8);
    } else if (this.getBuff('nasus_r') > 0 || this.getBuff('yi_r') > 0 || this.getBuff('leona_w_active') > 0) {
      this.statusAuraRing.visible = true;
      mat.color.setHex(0xfacc15);
    } else if (this.getBuff('lulu_r_grow') > 0) {
      this.statusAuraRing.visible = true;
      mat.color.setHex(0xc084fc);
    } else if (this.getBuff('jinx_rocket') > 0 || this.getBuff('jinx_passive') > 0) {
      this.statusAuraRing.visible = true;
      mat.color.setHex(0xec4899);
    } else if (this.config.id === 'yasuo' && this.yasuoQStacks >= 2) {
      this.statusAuraRing.visible = true;
      mat.color.setHex(0x38bdf8);
    } else if (this.config.id === 'annie' && this.anniePassiveStacks >= 4) {
      this.statusAuraRing.visible = true;
      mat.color.setHex(0xfb7185);
    } else if (this.rivenRTimer > 0) {
      this.statusAuraRing.visible = true;
      mat.color.setHex(0x34d399);
    } else if (this.vayneRTimer > 0) {
      this.statusAuraRing.visible = true;
      mat.color.setHex(0xc084fc);
    } else if (this.dariusNoxianMightTimer > 0) {
      this.statusAuraRing.visible = true;
      mat.color.setHex(0xdc2626);
    } else if (this.garenQBuffTimer > 0 || this.getBuff('blitz_e') > 0 || this.getBuff('leona_q') > 0) {
      this.statusAuraRing.visible = true;
      mat.color.setHex(0xfde047);
    } else if (this.baronBuffTimer > 0) {
      this.statusAuraRing.visible = true;
      mat.color.setHex(0xa855f7);
    } else if (this.redBuffTimer > 0) {
      this.statusAuraRing.visible = true;
      mat.color.setHex(0xf97316);
    } else if (this.blueBuffTimer > 0) {
      this.statusAuraRing.visible = true;
      mat.color.setHex(0x38bdf8);
    } else {
      this.statusAuraRing.visible = false;
    }
  }

  private updateStealthVisual(): void {
    if (!this.model) return;
    const stealthed = this.isStealthed();
    const untarget = this.isUntargetable() && !this.isInStasis();
    const desiredOpacity = untarget ? 0.15 : stealthed ? 0.35 : this.brushConcealedFromEnemy ? 0.46 : this.inBrush ? 0.72 : 1.0;
    if (Math.abs(desiredOpacity - this.lastVisualOpacity) < 0.005) return;
    HeroEntity.stealthTraverseCount++;
    this.applyVisualOpacity(desiredOpacity);
  }

  public dispose(): void {
    this.detachModel();
    disposeObject3D(this.root);
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}
