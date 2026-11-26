import * as THREE from 'three';
import {
  BLUE_HERO_SPAWN,
  HERO_KILL_GOLD,
  HERO_KILL_XP,
  LANE_HALF_LENGTH,
  LANE_HALF_WIDTH,
  PASSIVE_GOLD_PER_SEC,
  RED_HERO_SPAWN,
  laneToWorld,
  worldToLane,
  xpForNextLevel,
} from '../config/constants';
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
import type { HudSnapshot, ItemConfig, MapTheme, MinimapUnitDot, QualityLevel, SummonerSlot } from '../types/game';
import { BattlefieldManager, MinionEntity } from './BattlefieldManager';
import type { ActiveProjectileInfo, CombatContext, ProjectileSpec, ZedShadowInstance } from './CombatContext';
import { EnemyAI } from './EnemyAI';
import { HeroEntity, SUMMONER_META } from './HeroEntity';
import { ProjectileSystem } from './ProjectileSystem';

export interface WorldCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onAnnounce: (text: string, tone: 'gold' | 'blue' | 'red') => void;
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

export class GameWorld implements CombatContext {
  public readonly renderEngine: RenderEngine;
  public readonly scene: THREE.Scene;
  public readonly vfx: VFXManager;

  private readonly callbacks: WorldCallbacks;
  private readonly projectiles: ProjectileSystem;
  private readonly castIndicator: CastIndicator3D;
  private readonly enemyAI = new EnemyAI();

  private mapRoot: THREE.Group | null = null;
  private mapHandle: BuiltBattlefieldMap | null = null;
  private currentTheme: MapTheme = 'mid';
  private battlefield: BattlefieldManager | null = null;
  public playerHero: HeroEntity | null = null;
  public enemyHero: HeroEntity | null = null;

  private activeAimSlot: SkillSlot | null = null;
  private activeAimState: SkillAimState | null = null;
  private activeSummonerSlot: SummonerSlot | null = null;
  private activeSummonerAim: SummonerAimState | null = null;
  private holdingAutoAttack = false;

  private running = false;
  private elapsedSec = 0;
  private winner: Team | null = null;
  private passiveGoldCarry = 0;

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
  }

  public async startMatch(
    playerHeroId: HeroId,
    enemyHeroId: HeroId,
    theme: MapTheme,
    opts?: {
      playerSkinId?: string;
      secondarySummoner?: 'ignite' | 'heal';
      onProgress?: (pct: number, text: string) => void;
    },
  ): Promise<void> {
    this.cleanupMatch();
    this.winner = null;
    this.elapsedSec = 0;
    this.currentTheme = theme;
    this.renderEngine.setThemeAtmosphere(theme);

    opts?.onProgress?.(10, '加载官方小兵、防御塔模型与技能特效贴图...');
    await Promise.all([
      worldModelBank.preload(theme, (txt) => opts?.onProgress?.(18, txt)),
      vfxTextureBank.preloadCommon(),
      vfxTextureBank.preloadHero(playerHeroId),
      vfxTextureBank.preloadHero(enemyHeroId),
    ]);
    vfxTextureBank.pruneUnusedHeroes([playerHeroId, enemyHeroId]);

    opts?.onProgress?.(26, '加载官方中路战场地形...');
    const mapRes = await loadBattlefieldMap(theme);
    this.mapHandle = mapRes;
    this.mapRoot = mapRes.root;
    this.scene.add(this.mapRoot);

    this.battlefield = new BattlefieldManager(this.scene, theme);

    const playerCfg = getHeroConfig(playerHeroId);
    const enemyCfg = getHeroConfig(enemyHeroId);

    this.playerHero = new HeroEntity('hero_blue', 'blue', playerCfg, BLUE_HERO_SPAWN);
    this.playerHero.summonerSpells = { D: opts?.secondarySummoner ?? 'ignite', F: 'flash' };
    this.enemyHero = new HeroEntity('hero_red', 'red', enemyCfg, RED_HERO_SPAWN);
    this.enemyHero.summonerSpells = { D: 'ignite', F: 'flash' };
    this.scene.add(this.playerHero.root, this.enemyHero.root);

    // Strictly on-demand loading: ONLY the 2 active champions enter GPU memory!
    opts?.onProgress?.(44, `按需加载己方英雄 ${playerCfg.name}...`);
    const playerModel = await loadHeroModelOnDemand(playerCfg, {
      skinId: opts?.playerSkinId,
      onProgress: (txt) => opts?.onProgress?.(54, `${playerCfg.name}: ${txt}`),
    });
    this.playerHero.attachModel(playerModel);

    opts?.onProgress?.(74, `按需加载敌方对手 ${enemyCfg.name}...`);
    const enemyModel = await loadHeroModelOnDemand(enemyCfg, {
      onProgress: (txt) => opts?.onProgress?.(88, `${enemyCfg.name}: ${txt}`),
    });
    this.enemyHero.attachModel(enemyModel);

    opts?.onProgress?.(100, '欢迎来到召唤师峡谷！');
    this.renderEngine.followTarget(this.playerHero.position, 1, true);
    this.running = true;
    this.pushHudSnapshot();
    this.callbacks.onAnnounce('全军出击！摧毁敌方中路一塔即可获胜', 'gold');
  }

  /**
   * Hot-swaps the player's champion mid-match from the collapsible debug dropdown,
   * disposing old GPU geometry/textures before loading the next champion on demand.
   */
  public async debugSwitchPlayerHero(newHeroId: HeroId): Promise<void> {
    if (!this.playerHero || this.switchingHero) return;
    if (this.playerHero.config.id === newHeroId) return;
    this.switchingHero = true;

    try {
      const nextCfg = getHeroConfig(newHeroId);
      this.activeAimSlot = null;
      this.activeAimState = null;
      this.castIndicator.hide();

      // Dispose previous hero GPU buffers first to keep mobile VRAM flat
      this.playerHero.detachModel();
      this.playerHero.swapHeroConfig(nextCfg);

      const [loaded] = await Promise.all([
        loadHeroModelOnDemand(nextCfg),
        vfxTextureBank.preloadHero(newHeroId),
      ]);
      if (this.enemyHero) {
        vfxTextureBank.pruneUnusedHeroes([newHeroId, this.enemyHero.config.id]);
      }
      this.playerHero.attachModel(loaded);
      this.vfx.spawnRing(this.playerHero.position, 0.4, 3.2, 0x0ac8b9, 0.45);
      this.playSfx('level_up');
      this.callbacks.onHeroSwapped(newHeroId);
      this.callbacks.onAnnounce(`已热切换英雄：${nextCfg.name}（旧显存已释放）`, 'blue');
      this.pushHudSnapshot();
    } finally {
      this.switchingHero = false;
    }
  }

  public setQuality(level: QualityLevel): void {
    this.renderEngine.applyQuality(level);
    this.vfx.setParticleBudget(this.renderEngine.getParticleBudget());
    this.pushHudSnapshot();
  }

  public setPlayerMove(dx: number, dz: number): void {
    if (!this.playerHero) return;
    this.playerHero.moveInputX = dx;
    this.playerHero.moveInputZ = dz;
  }

  public setHoldingAutoAttack(holding: boolean): void {
    this.holdingAutoAttack = holding;
    if (holding) this.triggerPlayerAutoAttack();
  }

  public triggerPlayerAutoAttack(): void {
    const hero = this.playerHero;
    if (!hero || !hero.alive || hero.isStunned()) return;
    const target = this.findSmartTarget(hero, hero.getEffectiveAttackRange() + 3.2);
    if (!target) return;

    const dist = target.position.distanceTo(hero.position) - target.radius;
    if (dist <= hero.getEffectiveAttackRange() + 0.3) {
      if (hero.attackCooldown <= 0) {
        executeAutoAttack(hero, target, this);
      }
    } else if (Math.hypot(hero.moveInputX, hero.moveInputZ) < 0.08) {
      // Gentle micro-step toward enemy when tapping A slightly out of reach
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
    this.playerHero.startRecall();
    this.playSfx('recall');
  }

  public upgradePlayerSkill(slot: SkillSlot): void {
    if (!this.playerHero) return;
    if (this.playerHero.upgradeSkill(slot)) {
      this.playSfx('ui_click');
      this.pushHudSnapshot();
    }
  }

  public buyPlayerItem(item: ItemConfig): boolean {
    if (!this.playerHero) return false;
    const ok = this.playerHero.buyItem(item);
    if (ok) {
      this.playSfx('gold');
      this.vfx.spawnRing(this.playerHero.position, 0.3, 2.2, 0xc8aa6e, 0.35);
      this.vfx.spawnPopup(this.playerHero.position, `购买 ${item.name}`, 'gold');
      this.pushHudSnapshot();
    }
    return ok;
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
      // Smart cast: for mobility skills (Ezreal E / Vayne Q / Riven E) respect movement joystick if moving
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

    // Manual dragged aim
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
        const enemy = this.enemyHero;
        const tx = enemy && enemy.alive ? enemy.position.x : hero.position.x + Math.sin(hero.facingYaw) * 5;
        const tz = enemy && enemy.alive ? enemy.position.z : hero.position.z + Math.cos(hero.facingYaw) * 5;
        this.castIndicator.show(hero.position, IGNITE_INDICATOR_CFG, 0, 1, tx, tz, aim.isCancelling);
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
      hero.cancelRecall();
      hero.cancelDash();
      hero.facingYaw = Math.atan2(dirX, dirZ);

      // Departure golden VFX
      this.vfx.spawnRing(fromPos, 0.35, 2.6, 0xfde047, 0.34, './assets/vfx/common/ring.webp');
      this.vfx.spawnBurst(fromPos, 0xfacc15, 14, 5.4, './assets/vfx/common/spark.webp');

      hero.position.x += dirX * blinkDist;
      hero.position.z += dirZ * blinkDist;
      this.clampToArena(hero.position, hero.radius);

      // Nudge clear if landing directly inside a turret pillar
      if (this.battlefield) {
        for (const t of [this.battlefield.blueTurret, this.battlefield.redTurret]) {
          if (!t.alive) continue;
          const dx = hero.position.x - t.position.x;
          const dz = hero.position.z - t.position.z;
          const d = Math.hypot(dx, dz);
          const minDist = t.radius + hero.radius + 0.35;
          if (d < minDist) {
            const nx = d > 0.01 ? dx / d : dirX;
            const nz = d > 0.01 ? dz / d : dirZ;
            hero.position.x = t.position.x + nx * minDist;
            hero.position.z = t.position.z + nz * minDist;
            this.clampToArena(hero.position, hero.radius);
          }
        }
      }
      hero.root.position.set(hero.position.x, 0, hero.position.z);
      hero.root.rotation.y = hero.facingYaw;

      // Arrival golden VFX
      this.vfx.spawnRing(hero.position, 0.4, 3.0, 0xfef08a, 0.38, './assets/vfx/common/shockwave.webp');
      this.vfx.spawnBurst(hero.position, 0xfde047, 16, 6.2, './assets/vfx/common/glow.webp');
      this.vfx.spawnPopup(hero.position, '闪现!', 'gold');
      this.playSfx('summoner_flash');
      hero.summonerCooldowns[slot] = SUMMONER_META.flash.cooldown;
      this.pushHudSnapshot();
      return;
    }

    if (spellId === 'ignite') {
      const target = this.enemyHero;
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

      // Immediate 1st true-damage tick + 4 ticks over 4s + 5s Grievous Wounds (40% heal cut)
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

      this.vfx.spawnRing(hero.position, 0.4, 3.3, 0x4ade80, 0.48, './assets/vfx/common/ring.webp');
      this.vfx.spawnBurst(hero.position, 0x86efac, 18, 4.8, './assets/vfx/common/glow.webp');
      this.vfx.spawnPopup(hero.position, actualHeal > 0 ? `+${actualHeal} 治疗` : '治疗 · 加速!', 'heal');
      this.playSfx('summoner_heal');
      hero.summonerCooldowns[slot] = SUMMONER_META.heal.cooldown;
      this.pushHudSnapshot();
    }
  }

  public findSmartTarget(hero: HeroEntity, maxRange: number): CombatUnit | null {
    const candidates = this.getEnemyUnits(hero.team).filter(
      (u) =>
        u.alive &&
        !u.isStealthed() &&
        !u.isUntargetable() &&
        u.position.distanceTo(hero.position) <= maxRange + u.radius,
    );
    if (candidates.length === 0) return null;

    // Prioritize Enemy Hero > Low-HP Minion > Summon > Turret
    candidates.sort((a, b) => {
      const score = (u: CombatUnit) => {
        const d = u.position.distanceTo(hero.position);
        if (u.kind === 'hero') return d - 8;
        if (u.kind === 'minion') return d + (u.hp / u.maxHp) * 3;
        if (u.kind === 'summon') return d + 1;
        return d + 5;
      };
      return score(a) - score(b);
    });
    return candidates[0];
  }

  public update(rawDt: number): void {
    const dt = Math.min(0.05, Math.max(0.001, rawDt));
    this.fpsSmoothed += (1 / Math.max(rawDt, 0.001) - this.fpsSmoothed) * 0.08;

    if (!this.running || !this.playerHero || !this.enemyHero || !this.battlefield) {
      this.renderEngine.render();
      return;
    }

    if (!this.winner) {
      this.elapsedSec += dt;
      this.rebuildUnitCache();

      // Passive gold drip
      this.passiveGoldCarry += PASSIVE_GOLD_PER_SEC * dt;
      if (this.passiveGoldCarry >= 1) {
        const whole = Math.floor(this.passiveGoldCarry);
        this.passiveGoldCarry -= whole;
        this.playerHero.gold += whole;
        this.enemyHero.gold += whole;
      }

      // Continuous auto-attack while holding A button
      if (this.holdingAutoAttack && this.playerHero.alive && this.playerHero.attackCooldown <= 0) {
        this.triggerPlayerAutoAttack();
      }

      // Update Heroes, AI, Battlefield & Projectiles
      this.enemyAI.update(dt, this.enemyHero, this);
      this.playerHero.inBrush = this.mapHandle?.isInsideBrush?.(this.playerHero.position) ?? false;
      this.enemyHero.inBrush = this.mapHandle?.isInsideBrush?.(this.enemyHero.position) ?? false;
      this.playerHero.update(dt, this);
      this.enemyHero.update(dt, this);
      this.battlefield.update(dt, this);
      this.projectiles.update(dt, this);

      // Update active smart-target reticle under nearest enemy
      const locked = this.findSmartTarget(this.playerHero, Math.max(this.playerHero.getEffectiveAttackRange() + 3.5, 9));
      this.vfx.setTargetLockRing(locked ? locked.position : null, locked?.radius ?? 0.8);

      // Update active 3D ground cast indicator following player movement
      if (this.activeAimSlot || this.activeSummonerSlot) {
        this.updateCastIndicatorVisual();
      }

      // Check Victory / Defeat condition (destroy Mid Tier-1 Turret)
      if (!this.battlefield.redTurret.alive) {
        this.finishMatch('blue');
      } else if (!this.battlefield.blueTurret.alive) {
        this.finishMatch('red');
      }
    }

    this.mapHandle?.update?.(dt, [this.playerHero.position, this.enemyHero.position]);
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

    if (this.playerHero) {
      all.push(this.playerHero);
      if (this.playerHero.alive) redE.push(this.playerHero);
    }
    if (this.enemyHero) {
      all.push(this.enemyHero);
      if (this.enemyHero.alive) blueE.push(this.enemyHero);
    }
    if (this.battlefield) {
      const bf = this.battlefield;
      if (bf.blueTurret.alive) {
        all.push(bf.blueTurret);
        redE.push(bf.blueTurret);
      }
      if (bf.redTurret.alive) {
        all.push(bf.redTurret);
        blueE.push(bf.redTurret);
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

  public clampToArena(pos: THREE.Vector3, radius = 0.6): { hitWall: boolean } {
    const lane = worldToLane(pos.x, pos.z);
    let hitWall = false;

    const maxS = LANE_HALF_LENGTH - radius;
    const maxT = LANE_HALF_WIDTH - radius;

    let s = lane.s;
    let t = lane.t;

    if (s < -maxS) {
      s = -maxS;
      hitWall = true;
    } else if (s > maxS) {
      s = maxS;
      hitWall = true;
    }

    if (t < -maxT) {
      t = -maxT;
      hitWall = true;
    } else if (t > maxT) {
      t = maxT;
      hitWall = true;
    }

    if (hitWall) {
      const clamped = laneToWorld(s, t);
      pos.x = clamped.x;
      pos.z = clamped.z;
    }
    return { hitWall };
  }

  public hitsSolidObstacle(pos: THREE.Vector3, radius = 0.6): boolean {
    if (!this.battlefield) return false;
    for (const turret of [this.battlefield.blueTurret, this.battlefield.redTurret]) {
      if (turret.alive && pos.distanceTo(turret.position) <= turret.radius + radius + 0.3) {
        return true;
      }
    }
    return false;
  }

  public getAllUnits(): CombatUnit[] {
    if (this.cachedAllUnits.length === 0 && (this.playerHero || this.enemyHero)) {
      this.rebuildUnitCache();
    }
    return this.cachedAllUnits;
  }

  public getEnemyUnits(team: Team): CombatUnit[] {
    if (this.cachedAllUnits.length === 0 && (this.playerHero || this.enemyHero)) {
      this.rebuildUnitCache();
    }
    return team === 'blue' ? this.cachedBlueEnemies : this.cachedRedEnemies;
  }

  public getEnemyHero(team: Team): CombatUnit | null {
    return team === 'blue' ? this.enemyHero : this.playerHero;
  }

  public getAlliedHero(team: Team): CombatUnit | null {
    return team === 'blue' ? this.playerHero : this.enemyHero;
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

    // Armor / Magic Resist mitigation formula (authentic LoL: 100 / (100 + resist))
    let mult = 1;
    if (type === 'physical') mult = 100 / (100 + Math.max(0, target.armor));
    else if (type === 'magic') mult = 100 / (100 + Math.max(0, target.magicResist));

    // Damage reduction (e.g., Garen W)
    if (type !== 'true') {
      mult *= 1 - target.getDamageReduction();
    }

    let finalDmg = Math.max(1, Math.round(rawAmount * mult));

    // Turret aggro switch when an enemy hero damages an allied hero inside turret range!
    if (attacker.kind === 'hero' && target.kind === 'hero' && this.battlefield) {
      const victimTurret = target.team === 'blue' ? this.battlefield.blueTurret : this.battlefield.redTurret;
      victimTurret.forceHeroAggro(attacker, this);
    }

    // Track damage into Zed Death Mark!
    if (
      target.marks.zed_r &&
      attacker.uid === target.marks.zed_r.sourceId &&
      opts?.skillTag !== 'zed_r_pop'
    ) {
      target.marks.zed_r.data = target.marks.zed_r.data ?? { accum: 0 };
      target.marks.zed_r.data.accum += finalDmg;
    }

    // Cancel target recall on taking damage
    if (target instanceof HeroEntity) {
      target.cancelRecall();
      if (attacker.kind === 'hero' || attacker.kind === 'turret') {
        target.timeSinceHeroDamage = 0;
      }
      // Annie E Molten Shield reflect
      if (target.annieReflectTimer > 0 && attacker.alive && attacker.kind !== 'turret' && opts?.skillTag !== 'annie_reflect') {
        this.dealDamage(target, attacker, 28 + target.getAbilityPower() * 0.2, 'magic', {
          skillTag: 'annie_reflect',
        });
      }
      // Shield absorption
      finalDmg = target.absorbShield(finalDmg);
    } else if (target instanceof MinionEntity) {
      target.triggerHitFlash();
    }

    target.hp = Math.max(0, target.hp - finalDmg);

    if (!opts?.suppressPopup && finalDmg > 0) {
      this.vfx.spawnPopup(target.position, `${finalDmg}`, type);
    }

    let killed = false;
    if (target.hp <= 0) {
      killed = true;
      this.handleUnitDeath(attacker, target);
    }

    return { dealt: finalDmg, killed };
  }

  private handleUnitDeath(killer: CombatUnit, victim: CombatUnit): void {
    const killerHero =
      killer instanceof HeroEntity
        ? killer
        : killer.team === 'blue' && victim.kind === 'hero'
          ? this.playerHero
          : killer.team === 'red' && victim.kind === 'hero'
            ? this.enemyHero
            : null;

    if (victim instanceof HeroEntity) {
      victim.triggerDeath();
      this.vfx.spawnBurst(victim.position, 0xef4444, 22, 8);
      this.playSfx('kill');
      audioManager.playChampionBanVo(victim.config);

      if (killerHero) {
        killerHero.kills += 1;
        killerHero.gold += HERO_KILL_GOLD;
        const leveled = killerHero.gainXp(HERO_KILL_XP);
        if (killerHero === this.playerHero) {
          this.vfx.spawnPopup(victim.position, `+${HERO_KILL_GOLD}G`, 'gold');
          if (leveled) this.playSfx('level_up');
        }
        this.callbacks.onAnnounce(
          `${killerHero.name} 击杀了 ${victim.name}！(+${HERO_KILL_GOLD}金币)`,
          killerHero.team,
        );
      } else {
        this.callbacks.onAnnounce(`${victim.name} 被防御塔/小兵击杀！`, victim.team === 'blue' ? 'red' : 'blue');
      }
    } else if (victim instanceof MinionEntity) {
      victim.alive = false;
      this.vfx.spawnBurst(victim.position, victim.team === 'blue' ? 0x60a5fa : 0xf87171, 8, 4.5);

      // Grant last-hit gold to killer hero + proximity XP to opposing hero
      if (killer instanceof HeroEntity) {
        killer.cs += 1;
        killer.gold += victim.goldReward;
        if (killer === this.playerHero) {
          this.playSfx('gold');
          this.vfx.spawnPopup(victim.position, `+${victim.goldReward}G`, 'gold');
        }
      }
      const opposingHero = victim.team === 'blue' ? this.enemyHero : this.playerHero;
      if (opposingHero && opposingHero.alive && opposingHero.position.distanceTo(victim.position) <= 16) {
        const leveled = opposingHero.gainXp(victim.xpReward);
        if (leveled && opposingHero === this.playerHero) {
          this.playSfx('level_up');
          this.vfx.spawnRing(opposingHero.position, 0.5, 3.0, 0xfde047, 0.5);
          this.vfx.spawnPopup(opposingHero.position, `升级 Lv.${opposingHero.level}!`, 'gold');
        }
      }
    } else if (victim.kind === 'turret') {
      victim.alive = false;
      this.battlefield?.blueTurret.syncDamageVisual(this);
      this.battlefield?.redTurret.syncDamageVisual(this);
      this.vfx.spawnBurst(victim.position, 0xfbbf24, 32, 10);
      this.vfx.spawnRing(victim.position, 0.8, 6.5, 0xf97316, 0.65);
      this.callbacks.onAnnounce(`${victim.name} 已被摧毁！`, victim.team === 'red' ? 'blue' : 'red');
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
    const e = this.enemyHero!;
    const reqXp = xpForNextLevel(p.level);

    const minimapUnits: MinimapUnitDot[] = [];
    if (p.alive) minimapUnits.push({ x: p.position.x, z: p.position.z, team: 'blue', kind: 'hero' });
    if (e.alive) minimapUnits.push({ x: e.position.x, z: e.position.z, team: 'red', kind: 'hero' });
    if (this.battlefield) {
      if (this.battlefield.blueTurret.alive) {
        minimapUnits.push({
          x: this.battlefield.blueTurret.position.x,
          z: this.battlefield.blueTurret.position.z,
          team: 'blue',
          kind: 'turret',
        });
      }
      if (this.battlefield.redTurret.alive) {
        minimapUnits.push({
          x: this.battlefield.redTurret.position.x,
          z: this.battlefield.redTurret.position.z,
          team: 'red',
          kind: 'turret',
        });
      }
      for (const m of this.battlefield.minions) {
        if (m.alive) {
          minimapUnits.push({ x: m.position.x, z: m.position.z, team: m.team, kind: 'minion' });
        }
      }
    }

    const passiveReady =
      (p.config.id === 'annie' && p.anniePassiveStacks >= 4) ||
      (p.config.id === 'darius' && p.dariusNoxianMightTimer > 0) ||
      (p.config.id === 'yasuo' && p.yasuoQStacks >= 2);

    return {
      elapsedSec: this.elapsedSec,
      blueKills: p.kills,
      redKills: e.kills,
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
      recalling: p.recalling,
      recallProgress: p.recalling ? Math.min(1, p.recallElapsed / 4.0) : 0,
      respawnRemaining: p.alive ? 0 : Math.ceil(p.respawnTimer),
      playerHeroId: p.config.id,
      enemyHeroId: e.config.id,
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
      minimapUnits,
      fps: Math.round(this.fpsSmoothed),
      quality: this.renderEngine.getQuality(),
      winner: this.winner,
    };
  }

  public pushHudSnapshot(): void {
    if (!this.playerHero || !this.enemyHero) return;
    this.callbacks.onHudUpdate(this.buildHudSnapshot());
  }

  public cleanupMatch(): void {
    this.running = false;
    this.activeAimSlot = null;
    this.activeAimState = null;
    this.activeSummonerSlot = null;
    this.activeSummonerAim = null;
    this.holdingAutoAttack = false;
    this.castIndicator.hide();
    this.vfx.clearAll();
    this.projectiles.clearAll();
    this.cachedAllUnits.length = 0;
    this.cachedBlueEnemies.length = 0;
    this.cachedRedEnemies.length = 0;

    if (this.playerHero) {
      this.scene.remove(this.playerHero.root);
      this.playerHero.dispose();
      this.playerHero = null;
    }
    if (this.enemyHero) {
      this.scene.remove(this.enemyHero.root);
      this.enemyHero.dispose();
      this.enemyHero = null;
    }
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
