import * as THREE from 'three';
import { HeroEntity } from '../gameplay/HeroEntity';
import type { CombatUnit, DamagePopup } from '../types/combat';

interface UnitBarElements {
  root: HTMLElement;
  hpFill: HTMLElement;
  shieldFill?: HTMLElement;
  resFill?: HTMLElement;
  levelEl?: HTMLElement;
  statusRow?: HTMLElement;
  trackEl?: HTMLElement;
}

/**
 * Projects 3D world unit positions & floating damage numbers onto a GPU-composited
 * 2D HUD overlay using pooled DOM nodes (`translate3d`) for classic LoL overhead bars.
 */
export class OverheadBarsOverlay {
  private readonly layer: HTMLElement;
  private readonly unitBars = new Map<string, UnitBarElements>();
  private readonly popupEls = new Map<number, HTMLElement>();
  private readonly projVec = new THREE.Vector3();

  constructor(layer: HTMLElement) {
    this.layer = layer;
  }

  public update(
    camera: THREE.Camera,
    units: CombatUnit[],
    popups: readonly DamagePopup[],
    playerAd: number,
  ): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const seenUids = new Set<string>();

    for (const unit of units) {
      if (!unit.alive || (unit.team === 'red' && unit.isStealthed())) continue;
      seenUids.add(unit.uid);

      let entry = this.unitBars.get(unit.uid);
      if (!entry) {
        entry = this.createBarForUnit(unit);
        this.unitBars.set(unit.uid, entry);
        this.layer.appendChild(entry.root);
      }

      this.projVec.set(unit.position.x, unit.position.y + unit.barHeight, unit.position.z);
      this.projVec.project(camera);

      // Cull behind camera or outside viewport
      if (this.projVec.z > 1 || this.projVec.x < -1.2 || this.projVec.x > 1.2 || this.projVec.y < -1.2 || this.projVec.y > 1.2) {
        entry.root.style.display = 'none';
        continue;
      }

      const sx = (this.projVec.x * 0.5 + 0.5) * w;
      const sy = (-this.projVec.y * 0.5 + 0.5) * h;

      entry.root.style.display = 'flex';
      entry.root.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;

      const hpPct = Math.max(0, Math.min(100, (unit.hp / Math.max(1, unit.maxHp)) * 100));
      entry.hpFill.style.width = `${hpPct.toFixed(1)}%`;

      if (entry.shieldFill) {
        const shieldPct = Math.min(100 - hpPct, (unit.shield / Math.max(1, unit.maxHp)) * 100);
        if (unit.shield > 0 && shieldPct > 0.2) {
          entry.shieldFill.style.display = 'block';
          entry.shieldFill.style.left = `${hpPct.toFixed(1)}%`;
          entry.shieldFill.style.width = `${shieldPct.toFixed(1)}%`;
        } else {
          entry.shieldFill.style.display = 'none';
        }
      }

      if (unit instanceof HeroEntity) {
        if (entry.levelEl) entry.levelEl.textContent = `${unit.level}`;
        if (entry.resFill) {
          const resType = unit.config.stats.resourceType;
          entry.resFill.className = `oh-res-fill ${resType}`;
          const resPct =
            unit.maxResource > 0 ? Math.max(0, Math.min(100, (unit.resource / unit.maxResource) * 100)) : 0;
          entry.resFill.style.width = `${resPct.toFixed(1)}%`;
        }
        if (entry.statusRow) {
          entry.statusRow.innerHTML = this.renderStatusChips(unit);
        }
      } else if (unit.kind === 'minion' && entry.trackEl) {
        // Highlight low-HP enemy minions ready for last-hit!
        const executable = unit.team === 'red' && unit.hp <= playerAd * 1.15;
        entry.trackEl.classList.toggle('executable', executable);
      }
    }

    // Remove dead/despawned unit bars
    for (const [uid, entry] of this.unitBars.entries()) {
      if (!seenUids.has(uid)) {
        entry.root.remove();
        this.unitBars.delete(uid);
      }
    }

    // Update floating damage/gold/CC popups
    const seenPopups = new Set<number>();
    for (const pop of popups) {
      seenPopups.add(pop.id);
      let el = this.popupEls.get(pop.id);
      if (!el) {
        el = document.createElement('div');
        el.className = `oh-popup ${pop.type}`;
        el.textContent = pop.text;
        this.popupEls.set(pop.id, el);
        this.layer.appendChild(el);
      }
      this.projVec.copy(pop.worldPos).project(camera);
      if (this.projVec.z > 1) {
        el.style.display = 'none';
        continue;
      }
      const sx = (this.projVec.x * 0.5 + 0.5) * w;
      const sy = (-this.projVec.y * 0.5 + 0.5) * h;
      const alpha = 1 - Math.max(0, (pop.age / pop.maxAge - 0.55) / 0.45);
      el.style.display = 'block';
      el.style.opacity = alpha.toFixed(2);
      el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
    }

    for (const [id, el] of this.popupEls.entries()) {
      if (!seenPopups.has(id)) {
        el.remove();
        this.popupEls.delete(id);
      }
    }
  }

  private renderStatusChips(hero: HeroEntity): string {
    const chips: string[] = [];
    if (hero.isAirborne()) chips.push('<span class="oh-status-chip">击飞</span>');
    else if (hero.isStunned()) chips.push('<span class="oh-status-chip">晕眩</span>');
    else if (hero.isRooted()) chips.push('<span class="oh-status-chip">禁锢</span>');
    else if (hero.isSilenced()) chips.push('<span class="oh-status-chip">沉默</span>');

    if ((hero.bleedStacks ?? 0) > 0) {
      chips.push(`<span class="oh-status-chip">流血×${hero.bleedStacks}</span>`);
    }
    if ((hero.silverBoltStacks ?? 0) > 0) {
      chips.push(`<span class="oh-status-chip buff">银环${'●'.repeat(hero.silverBoltStacks!)}</span>`);
    }
    if (hero.marks.zed_r) chips.push('<span class="oh-status-chip">死亡印记</span>');
    if (hero.marks.ezreal_w) chips.push('<span class="oh-status-chip buff">精华</span>');
    if (hero.marks.lee_q) chips.push('<span class="oh-status-chip buff">天音波</span>');

    if (hero.config.id === 'yasuo' && hero.yasuoQStacks > 0) {
      chips.push(
        `<span class="oh-status-chip buff">${hero.yasuoQStacks >= 2 ? '旋风就绪' : '旋风×1'}</span>`,
      );
    }
    if (hero.config.id === 'annie' && hero.anniePassiveStacks > 0) {
      chips.push(
        `<span class="oh-status-chip buff">${hero.anniePassiveStacks >= 4 ? '嗜火晕眩!' : `嗜火${hero.anniePassiveStacks}/4`}</span>`,
      );
    }
    return chips.join('');
  }

  private createBarForUnit(unit: CombatUnit): UnitBarElements {
    const root = document.createElement('div');
    root.className = 'overhead-bar';
    const isEnemy = unit.team === 'red';

    if (unit instanceof HeroEntity) {
      const statusRow = document.createElement('div');
      statusRow.className = 'oh-status-row';

      const nameTag = document.createElement('div');
      nameTag.className = 'oh-name-tag';
      nameTag.textContent = unit.name;

      const wrap = document.createElement('div');
      wrap.className = 'oh-hero-wrap';

      const levelEl = document.createElement('div');
      levelEl.className = 'oh-level-badge';
      levelEl.textContent = `${unit.level}`;

      const col = document.createElement('div');
      col.className = 'oh-bars-col';

      const hpTrack = document.createElement('div');
      hpTrack.className = 'oh-hp-track';
      const hpFill = document.createElement('div');
      hpFill.className = `oh-hp-fill ${isEnemy ? 'enemy' : ''}`;
      const shieldFill = document.createElement('div');
      shieldFill.className = 'oh-hp-shield';
      shieldFill.style.display = 'none';
      const ticks = document.createElement('div');
      ticks.className = 'oh-hp-ticks';
      hpTrack.append(hpFill, shieldFill, ticks);

      const resTrack = document.createElement('div');
      resTrack.className = 'oh-res-track';
      const resFill = document.createElement('div');
      resFill.className = `oh-res-fill ${unit.config.stats.resourceType}`;
      resTrack.appendChild(resFill);

      col.append(hpTrack, resTrack);
      wrap.append(levelEl, col);
      root.append(statusRow, nameTag, wrap);

      return { root, hpFill, shieldFill, resFill, levelEl, statusRow };
    }

    if (unit.kind === 'turret') {
      const nameTag = document.createElement('div');
      nameTag.className = 'oh-name-tag';
      nameTag.textContent = unit.name;
      const track = document.createElement('div');
      track.className = 'oh-turret-track';
      const hpFill = document.createElement('div');
      hpFill.className = `oh-hp-fill ${isEnemy ? 'enemy' : ''}`;
      hpFill.style.position = 'static';
      hpFill.style.height = '100%';
      track.appendChild(hpFill);
      root.append(nameTag, track);
      return { root, hpFill, trackEl: track };
    }

    // Minion or Summon (Tibbers)
    const track = document.createElement('div');
    track.className = unit.kind === 'summon' ? 'oh-turret-track' : 'oh-minion-track';
    if (unit.kind === 'summon') track.style.width = '68px';
    const hpFill = document.createElement('div');
    hpFill.className = `oh-hp-fill ${isEnemy ? 'enemy' : ''}`;
    hpFill.style.position = 'static';
    hpFill.style.height = '100%';
    track.appendChild(hpFill);
    root.appendChild(track);
    return { root, hpFill, trackEl: track };
  }

  public clear(): void {
    this.layer.innerHTML = '';
    this.unitBars.clear();
    this.popupEls.clear();
  }
}
