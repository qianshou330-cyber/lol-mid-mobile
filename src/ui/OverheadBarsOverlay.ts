import * as THREE from 'three';
import { HeroEntity } from '../gameplay/HeroEntity';
import type { CombatUnit, DamagePopup } from '../types/combat';
import { viewportStage } from './ViewportStage';

interface UnitBarElements {
  root: HTMLElement;
  hpFill: HTMLElement;
  shieldFill?: HTMLElement;
  resFill?: HTMLElement;
  levelEl?: HTMLElement;
  remoteCartEl?: HTMLElement;
  statusRow?: HTMLElement;
  trackEl?: HTMLElement;
  hpNumEl?: HTMLElement;
  stealthEyeEl?: HTMLElement;
  // Dirty-checking cache (zero DOM/layout thrashing!)
  lastVisible: boolean;
  lastTransform: string;
  lastHpKey: number;
  lastHpNum: number;
  lastShieldKey: string;
  lastResKey: number;
  lastResClass: string;
  lastLevel: number;
  lastInFountain: boolean;
  lastRemoteCart: boolean;
  lastStealthed: boolean;
  lastStatusHtml: string;
  lastExecutable: boolean;
}

interface PopupElCache {
  el: HTMLElement;
  lastVisible: boolean;
  lastAlpha: string;
  lastTransform: string;
}

const SVG_FOUNTAIN_CART = `<svg viewBox="0 0 20 20" width="12" height="12" fill="currentColor" aria-hidden="true"><path d="M2.5 3.5h2.2l1.8 7.6a1.4 1.4 0 0 0 1.36 1.1h6.8a1.4 1.4 0 0 0 1.34-1L17.4 6H6.1l-.35-1.5H18.4l-1.5 6.9A2.6 2.6 0 0 1 14.36 13.4H7.6a2.6 2.6 0 0 1-2.53-2L3.55 5H2.5V3.5zm5.2 11.4a1.45 1.45 0 1 1 0 2.9 1.45 1.45 0 0 1 0-2.9zm6.6 0a1.45 1.45 0 1 1 0 2.9 1.45 1.45 0 0 1 0-2.9z"/></svg>`;
const SVG_BRUSH_EYE = `<svg viewBox="0 0 24 16" width="16" height="11" fill="none" aria-hidden="true"><path d="M12 2.2C6.8 2.2 2.7 5.5 1.3 8c1.4 2.5 5.5 5.8 10.7 5.8S21.3 10.5 22.7 8C21.3 5.5 17.2 2.2 12 2.2Z" stroke="#67e8f9" stroke-width="1.8" fill="rgba(10, 48, 66, 0.72)"/><circle cx="12" cy="8" r="2.7" fill="#67e8f9"/></svg>`;
const SVG_TURRET_SHIELD = `<svg viewBox="0 0 16 18" width="11" height="12" fill="none" aria-hidden="true"><path d="M8 1.2 14 3.5v4.8c0 3.7-2.5 6.8-6 8.3-3.5-1.5-6-4.6-6-8.3V3.5L8 1.2Z" fill="#0ea5e9" stroke="#f0d998" stroke-width="1.3"/></svg>`;

/**
 * Projects 3D world unit positions & floating damage numbers onto a GPU-composited
 * 2D HUD overlay using strictly dirty-checked pooled DOM nodes (`translate3d` + `scaleX`)
 * with ZERO per-frame CSS Layout reflows and ZERO redundant `innerHTML` reparses!
 */
export class OverheadBarsOverlay {
  private readonly layer: HTMLElement;
  private readonly unitBars = new Map<string, UnitBarElements>();
  private readonly popupEls = new Map<number, PopupElCache>();
  private readonly projVec = new THREE.Vector3();
  private readonly seenUids = new Set<string>();
  private readonly seenPopups = new Set<number>();

  private viewW = 1;
  private viewH = 1;
  private readonly resizeObserver: ResizeObserver;
  private unsubViewport: (() => void) | null = null;
  private orientTimers: number[] = [];
  private remoteCartActive = false;
  private fountainCartActive = false;

  private readonly syncViewportSize = () => {
    const lw = this.layer.clientWidth;
    const lh = this.layer.clientHeight;
    const stage = viewportStage.getSize();
    this.viewW = Math.max(1, lw > 0 ? lw : stage.width);
    this.viewH = Math.max(1, lh > 0 ? lh : stage.height);
  };

  private readonly onViewportResize = () => {
    viewportStage.sync();
    this.syncViewportSize();
  };

  private readonly onOrientationChange = () => {
    viewportStage.sync();
    this.syncViewportSize();
    for (const t of this.orientTimers) window.clearTimeout(t);
    this.orientTimers = [
      window.setTimeout(this.onViewportResize, 120),
      window.setTimeout(this.onViewportResize, 350),
    ];
  };

  private localTeam: 'blue' | 'red' = 'blue';
  private localPlayerUid = 'hero_blue_0';

  constructor(layer: HTMLElement) {
    this.layer = layer;
    this.syncViewportSize();
    this.resizeObserver = new ResizeObserver(this.syncViewportSize);
    this.resizeObserver.observe(this.layer);
    this.unsubViewport = viewportStage.onChange(() => this.syncViewportSize());
    window.addEventListener('resize', this.onViewportResize, { passive: true });
    window.addEventListener('orientationchange', this.onOrientationChange, { passive: true });
    window.visualViewport?.addEventListener('resize', this.onViewportResize, { passive: true });
  }

  public getViewportSize(): { width: number; height: number } {
    return { width: this.viewW, height: this.viewH };
  }

  public isRemoteCartActive(): boolean {
    return this.remoteCartActive;
  }

  public isFountainCartActive(): boolean {
    return this.fountainCartActive;
  }

  public dispose(): void {
    this.resizeObserver.disconnect();
    this.unsubViewport?.();
    this.unsubViewport = null;
    window.removeEventListener('resize', this.onViewportResize);
    window.removeEventListener('orientationchange', this.onOrientationChange);
    window.visualViewport?.removeEventListener('resize', this.onViewportResize);
    for (const t of this.orientTimers) window.clearTimeout(t);
    this.orientTimers = [];
    this.clear();
  }

  public setLocalViewer(team: 'blue' | 'red', playerUid: string): void {
    if (this.localTeam !== team || this.localPlayerUid !== playerUid) {
      this.localTeam = team;
      this.localPlayerUid = playerUid;
      this.clear();
    }
  }

  public update(
    camera: THREE.Camera,
    units: readonly CombatUnit[],
    popups: readonly DamagePopup[],
    playerAd: number,
    localPlayerInFountain = false,
    hasAffordableRemoteItem = false,
  ): void {
    // O(1) mobile iOS Safari portrait->landscape guard: if camera aspect ever diverges from cached overlay size, re-sync immediately!
    if (camera instanceof THREE.PerspectiveCamera) {
      const overlayAspect = this.viewW / Math.max(1, this.viewH);
      if (Math.abs(camera.aspect - overlayAspect) > 0.025) {
        this.syncViewportSize();
      }
    }
    const w = this.viewW;
    const h = this.viewH;
    const seenUids = this.seenUids;
    seenUids.clear();

    let nextRemoteCartActive = false;
    let nextFountainCartActive = false;
    const placedHeroBars: { x: number; y: number }[] = [];

    for (let i = 0; i < units.length; i++) {
      const unit = units[i];
      if (!unit.alive || !unit.getRootObject().visible || (unit.team !== this.localTeam && unit.isStealthed())) continue;
      seenUids.add(unit.uid);

      let entry = this.unitBars.get(unit.uid);
      if (!entry) {
        entry = this.createBarForUnit(unit);
        this.unitBars.set(unit.uid, entry);
        this.layer.appendChild(entry.root);
      }

      this.projVec.set(unit.position.x, unit.position.y + unit.barHeight, unit.position.z);
      this.projVec.project(camera);

      const visible =
        this.projVec.z <= 1 &&
        this.projVec.x >= -1.2 &&
        this.projVec.x <= 1.2 &&
        this.projVec.y >= -1.2 &&
        this.projVec.y <= 1.2;

      if (!visible) {
        if (entry.lastVisible) {
          entry.lastVisible = false;
          entry.root.style.display = 'none';
        }
        continue;
      }

      if (!entry.lastVisible) {
        entry.lastVisible = true;
        entry.root.style.display = 'flex';
      }

      // Snap screen projection to 0.5px + Wild Rift anti-stack vertical separation for overlapping champions
      const sx = Math.round((this.projVec.x * 0.5 + 0.5) * w * 2) * 0.5;
      let sy = Math.round((-this.projVec.y * 0.5 + 0.5) * h * 2) * 0.5;
      if (unit instanceof HeroEntity) {
        for (let p = 0; p < placedHeroBars.length; p++) {
          const prev = placedHeroBars[p];
          if (Math.abs(sx - prev.x) < 76 && Math.abs(sy - prev.y) < 22) {
            sy = prev.y - 23;
          }
        }
        placedHeroBars.push({ x: sx, y: sy });
      }
      const tf = `translate3d(${sx}px,${sy}px,0) translate(-50%,-100%)`;
      if (tf !== entry.lastTransform) {
        entry.lastTransform = tf;
        entry.root.style.transform = tf;
      }

      // GPU-composited scaleX (zero CSS Layout reflow!)
      const hpRatio = Math.max(0, Math.min(1, unit.hp / Math.max(1, unit.maxHp)));
      const hpKey = Math.round(hpRatio * 200);
      if (hpKey !== entry.lastHpKey) {
        entry.lastHpKey = hpKey;
        entry.hpFill.style.transform = `scaleX(${(hpKey / 200).toFixed(3)})`;
      }

      if (entry.shieldFill) {
        const hpPct = hpRatio * 100;
        const shieldPct = unit.shield > 0 ? Math.min(100 - hpPct, (unit.shield / Math.max(1, unit.maxHp)) * 100) : 0;
        const shieldKey = shieldPct > 0.2 ? `${hpPct.toFixed(0)}:${shieldPct.toFixed(0)}` : 'none';
        if (shieldKey !== entry.lastShieldKey) {
          entry.lastShieldKey = shieldKey;
          if (shieldKey === 'none') {
            entry.shieldFill.style.display = 'none';
          } else {
            entry.shieldFill.style.display = 'block';
            entry.shieldFill.style.left = `${hpPct.toFixed(1)}%`;
            entry.shieldFill.style.width = `${shieldPct.toFixed(1)}%`;
          }
        }
      }

      if (unit instanceof HeroEntity) {
        const isSelf = unit.uid === this.localPlayerUid;
        const showFountainCart = isSelf && localPlayerInFountain;
        const showRemoteCart = isSelf && !localPlayerInFountain && hasAffordableRemoteItem;
        if (showFountainCart) nextFountainCartActive = true;
        if (showRemoteCart) nextRemoteCartActive = true;
        if (entry.levelEl && (unit.level !== entry.lastLevel || showFountainCart !== entry.lastInFountain)) {
          entry.lastLevel = unit.level;
          entry.lastInFountain = showFountainCart;
          if (showFountainCart) {
            entry.levelEl.innerHTML = SVG_FOUNTAIN_CART;
            entry.levelEl.classList.add('fountain-cart');
          } else {
            entry.levelEl.textContent = String(unit.level);
            entry.levelEl.classList.remove('fountain-cart');
          }
        }
        if (entry.remoteCartEl && showRemoteCart !== entry.lastRemoteCart) {
          entry.lastRemoteCart = showRemoteCart;
          entry.remoteCartEl.classList.toggle('hidden', !showRemoteCart);
        }
        if (entry.stealthEyeEl) {
          const isStealthVis = Boolean(unit.brushConcealedFromEnemy && unit.team === this.localTeam);
          if (isStealthVis !== entry.lastStealthed) {
            entry.lastStealthed = isStealthVis;
            entry.stealthEyeEl.style.display = isStealthVis ? 'flex' : 'none';
          }
        }
        if (entry.resFill) {
          const resCls = `oh-res-fill ${unit.config.stats.resourceType}`;
          if (resCls !== entry.lastResClass) {
            entry.lastResClass = resCls;
            entry.resFill.className = resCls;
          }
          const resRatio =
            unit.maxResource > 0 ? Math.max(0, Math.min(1, unit.resource / unit.maxResource)) : 0;
          const resKey = Math.round(resRatio * 200);
          if (resKey !== entry.lastResKey) {
            entry.lastResKey = resKey;
            entry.resFill.style.transform = `scaleX(${(resKey / 200).toFixed(3)})`;
          }
        }
        if (entry.statusRow) {
          const html = this.renderStatusChips(unit);
          if (html !== entry.lastStatusHtml) {
            entry.lastStatusHtml = html;
            entry.statusRow.innerHTML = html;
          }
        }
      } else if (unit.kind === 'turret' || unit.kind === 'inhibitor' || unit.kind === 'nexus') {
        if (entry.hpNumEl) {
          const hpInt = Math.max(0, Math.ceil(unit.hp));
          if (hpInt !== entry.lastHpNum) {
            entry.lastHpNum = hpInt;
            entry.hpNumEl.textContent = String(hpInt);
          }
        }
      } else if (unit.kind === 'minion' && entry.trackEl) {
        const executable = unit.team !== this.localTeam && unit.hp <= playerAd * 1.15;
        if (executable !== entry.lastExecutable) {
          entry.lastExecutable = executable;
          entry.trackEl.classList.toggle('executable', executable);
        }
      }
    }

    this.remoteCartActive = nextRemoteCartActive;
    this.fountainCartActive = nextFountainCartActive;

    // Remove dead/despawned unit bars
    for (const [uid, entry] of this.unitBars.entries()) {
      if (!seenUids.has(uid)) {
        entry.root.remove();
        this.unitBars.delete(uid);
      }
    }

    // Update floating damage/gold/CC popups
    const seenPopups = this.seenPopups;
    seenPopups.clear();
    for (let i = 0; i < popups.length; i++) {
      const pop = popups[i];
      seenPopups.add(pop.id);
      let cache = this.popupEls.get(pop.id);
      if (!cache) {
        const el = document.createElement('div');
        const safePopType =
          pop.type === 'physical' ||
          pop.type === 'magic' ||
          pop.type === 'true' ||
          pop.type === 'heal' ||
          pop.type === 'gold'
            ? pop.type
            : 'status';
        el.className = `oh-popup ${safePopType}${pop.isCrit ? ' crit' : ''}`;
        if (pop.isCrit) {
          const critSrc =
            pop.type === 'magic'
              ? './assets/ui/floating/crit_magic.png'
              : pop.type === 'true'
                ? './assets/ui/floating/crit_true.png'
                : './assets/ui/floating/crit_phys.png';
          const img = document.createElement('img');
          img.className = 'oh-crit-ico';
          img.src = critSrc;
          img.alt = '';
          const span = document.createElement('span');
          span.textContent = `${String(pop.text ?? '')}!`;
          el.replaceChildren(img, span);
        } else if (pop.type === 'gold') {
          const img = document.createElement('img');
          img.className = 'oh-gold-ico';
          img.src = './assets/ui/floating/gold_icon.png';
          img.alt = '';
          const span = document.createElement('span');
          span.textContent = String(pop.text ?? '');
          el.replaceChildren(img, span);
        } else {
          el.textContent = String(pop.text ?? '');
        }
        this.layer.appendChild(el);
        cache = { el, lastVisible: true, lastAlpha: '', lastTransform: '' };
        this.popupEls.set(pop.id, cache);
      }
      this.projVec.copy(pop.worldPos).project(camera);
      if (this.projVec.z > 1) {
        if (cache.lastVisible) {
          cache.lastVisible = false;
          cache.el.style.display = 'none';
        }
        continue;
      }
      if (!cache.lastVisible) {
        cache.lastVisible = true;
        cache.el.style.display = 'block';
      }
      const sx = Math.round((this.projVec.x * 0.5 + 0.5) * w);
      const sy = Math.round((-this.projVec.y * 0.5 + 0.5) * h);
      const alpha = (1 - Math.max(0, (pop.age / pop.maxAge - 0.55) / 0.45)).toFixed(2);
      if (alpha !== cache.lastAlpha) {
        cache.lastAlpha = alpha;
        cache.el.style.opacity = alpha;
      }
      const tf = `translate3d(${sx}px,${sy}px,0) translate(-50%,-50%)`;
      if (tf !== cache.lastTransform) {
        cache.lastTransform = tf;
        cache.el.style.transform = tf;
      }
    }

    for (const [id, cache] of this.popupEls.entries()) {
      if (!seenPopups.has(id)) {
        cache.el.remove();
        this.popupEls.delete(id);
      }
    }
  }

  private renderStatusChips(hero: HeroEntity): string {
    const chips: string[] = [];
    const stunIco = '<img class="oh-cc-ico" src="./assets/ui/hud/stun.png" alt="" />';
    if (hero.isInStasis()) chips.push('<span class="oh-status-chip buff">金身凝滞</span>');
    else if (hero.isAirborne()) chips.push(`<span class="oh-status-chip cc">${stunIco}击飞</span>`);
    else if (hero.isCharmed()) chips.push(`<span class="oh-status-chip cc">${stunIco}魅惑</span>`);
    else if (hero.isPolymorphed()) chips.push(`<span class="oh-status-chip cc">${stunIco}变羊</span>`);
    else if (hero.isStunned()) chips.push(`<span class="oh-status-chip cc">${stunIco}晕眩</span>`);
    else if (hero.isRooted()) chips.push(`<span class="oh-status-chip cc">${stunIco}禁锢</span>`);
    else if (hero.isSilenced()) chips.push(`<span class="oh-status-chip cc">${stunIco}沉默</span>`);

    if (hero.isParrying()) chips.push('<span class="oh-status-chip buff">无敌招架</span>');
    else if (hero.isDodging()) chips.push('<span class="oh-status-chip buff">反击闪避</span>');
    if (hero.getBuff('lulu_r_grow') > 0) chips.push('<span class="oh-status-chip buff">狂野巨大化</span>');
    if (hero.getBuff('jinx_rocket') > 0) chips.push('<span class="oh-status-chip buff">火箭炮</span>');
    if (hero.config.id === 'nasus' && hero.getCounter('nasus_q_stacks') > 0) {
      chips.push(`<span class="oh-status-chip buff">汲魂+${hero.getCounter('nasus_q_stacks')}</span>`);
    }
    if (hero.config.id === 'thresh' && hero.getCounter('thresh_souls') > 0) {
      chips.push(`<span class="oh-status-chip buff">灵魂×${hero.getCounter('thresh_souls')}</span>`);
    }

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
    const isEnemy = unit.team !== this.localTeam;
    const baseCache = {
      lastVisible: true,
      lastTransform: '',
      lastHpKey: -1,
      lastHpNum: -1,
      lastShieldKey: 'none',
      lastResKey: -1,
      lastResClass: '',
      lastLevel: -1,
      lastInFountain: false,
      lastRemoteCart: false,
      lastStealthed: false,
      lastStatusHtml: '',
      lastExecutable: false,
    };

    if (unit instanceof HeroEntity) {
      const statusRow = document.createElement('div');
      statusRow.className = 'oh-status-row';

      const isSelf = unit.uid === this.localPlayerUid;
      const barTone = isSelf ? 'self' : isEnemy ? 'enemy' : 'ally';
      const nameTag = document.createElement('div');
      nameTag.className = `oh-name-tag ${barTone}`;
      nameTag.textContent = unit.isHuman && unit.displayName ? unit.displayName : unit.name;

      const wrap = document.createElement('div');
      wrap.className = `oh-hero-wrap ${isSelf ? 'self' : 'enemy'}`;

      const frameBg = document.createElement('img');
      frameBg.className = 'oh-frame-img';
      frameBg.src = isSelf
        ? './assets/ui/healthbars/champ_self_frame.png'
        : './assets/ui/healthbars/champ_enemy_frame.png';
      frameBg.alt = '';
      frameBg.draggable = false;

      const levelBg = document.createElement('div');
      levelBg.className = `oh-level-bg ${barTone}`;

      const levelEl = document.createElement('div');
      levelEl.className = `oh-level-badge ${barTone}`;
      levelEl.textContent = `${unit.level}`;

      let remoteCartEl: HTMLElement | undefined;
      if (isSelf) {
        remoteCartEl = document.createElement('div');
        remoteCartEl.className = 'oh-remote-cart-badge hidden';
        remoteCartEl.innerHTML = SVG_FOUNTAIN_CART;
      }

      const hpTrack = document.createElement('div');
      hpTrack.className = 'oh-hp-track';
      const hpFill = document.createElement('div');
      hpFill.className = `oh-hp-fill ${barTone}`;
      const shieldFill = document.createElement('div');
      shieldFill.className = 'oh-hp-shield';
      shieldFill.style.display = 'none';
      const ticks = document.createElement('div');
      ticks.className = 'oh-hp-ticks';
      const tickPct = Math.max(8, Math.min(25, (100 / Math.max(400, unit.maxHp)) * 100));
      ticks.style.backgroundSize = `${tickPct.toFixed(2)}% 100%`;
      hpTrack.append(hpFill, shieldFill, ticks);

      const resTrack = document.createElement('div');
      resTrack.className = 'oh-res-track';
      const resFill = document.createElement('div');
      resFill.className = `oh-res-fill ${unit.config.stats.resourceType}`;
      resTrack.appendChild(resFill);

      const stealthEyeEl = document.createElement('div');
      stealthEyeEl.className = 'oh-brush-eye';
      stealthEyeEl.innerHTML = SVG_BRUSH_EYE;
      stealthEyeEl.style.display = 'none';

      if (remoteCartEl) {
        wrap.append(remoteCartEl, levelBg, frameBg, levelEl, hpTrack, resTrack);
      } else {
        wrap.append(levelBg, frameBg, levelEl, hpTrack, resTrack);
      }
      root.append(statusRow, nameTag, wrap, stealthEyeEl);

      return { ...baseCache, root, hpFill, shieldFill, resFill, levelEl, remoteCartEl, statusRow, stealthEyeEl };
    }

    if (unit.kind === 'turret' || unit.kind === 'inhibitor' || unit.kind === 'nexus') {
      const hpNumEl = document.createElement('div');
      hpNumEl.className = `oh-turret-hpnum ${isEnemy ? 'enemy' : 'ally'}`;
      hpNumEl.textContent = String(Math.ceil(unit.hp));

      const wrap = document.createElement('div');
      wrap.className = unit.kind === 'nexus' ? 'oh-turret-wrap nexus' : 'oh-turret-wrap';

      if (unit.kind === 'turret') {
        const shieldBadge = document.createElement('span');
        shieldBadge.className = 'oh-turret-shield-ico';
        shieldBadge.innerHTML = SVG_TURRET_SHIELD;
        wrap.append(shieldBadge);
      }

      const frameBg = document.createElement('img');
      frameBg.className = 'oh-frame-img';
      frameBg.src = './assets/ui/healthbars/turret_frame.png';
      frameBg.alt = '';
      frameBg.draggable = false;

      const track = document.createElement('div');
      track.className = 'oh-turret-track';
      const hpFill = document.createElement('div');
      hpFill.className = `oh-hp-fill ${isEnemy ? 'enemy' : 'ally'}`;
      track.append(hpFill);
      if (unit.kind === 'turret') {
        const plates = document.createElement('div');
        plates.className = 'oh-turret-plates';
        track.append(plates);
      }

      wrap.append(frameBg, track);
      root.append(hpNumEl, wrap);
      return { ...baseCache, root, hpFill, trackEl: track, hpNumEl };
    }

    if (unit.kind === 'monster') {
      const isEpicBoss = unit.maxHp >= 2500;
      const nameTag = document.createElement('div');
      nameTag.className = isEpicBoss ? 'oh-name-tag monster boss' : 'oh-name-tag monster';
      nameTag.textContent = unit.name;

      const wrap = document.createElement('div');
      wrap.className = isEpicBoss ? 'oh-turret-wrap nexus monster-epic' : 'oh-turret-wrap monster';

      const emblemPath = unit.uid.includes('baron')
        ? './assets/ui/buffs/baron.png'
        : unit.uid.includes('dragon')
          ? './assets/ui/buffs/dragon.png'
          : unit.uid.endsWith('_blue')
            ? './assets/ui/buffs/blue.png'
            : unit.uid.endsWith('_red')
              ? './assets/ui/buffs/red.png'
              : null;

      if (emblemPath) {
        const emblem = document.createElement('img');
        emblem.className = 'oh-monster-emblem';
        emblem.src = emblemPath;
        emblem.alt = '';
        emblem.draggable = false;
        wrap.append(emblem);
      }

      const frameBg = document.createElement('img');
      frameBg.className = 'oh-frame-img';
      frameBg.src = './assets/ui/healthbars/turret_frame.png';
      frameBg.alt = '';
      frameBg.draggable = false;

      const track = document.createElement('div');
      track.className = 'oh-turret-track';
      const hpFill = document.createElement('div');
      hpFill.className = isEpicBoss ? 'oh-hp-fill boss' : 'oh-hp-fill monster';
      track.append(hpFill);

      wrap.append(frameBg, track);
      root.append(nameTag, wrap);
      return { ...baseCache, root, hpFill, trackEl: track };
    }

    const isBig = unit.kind === 'summon' || unit.maxHp >= 750;
    const wrap = document.createElement('div');
    wrap.className = isBig ? 'oh-minion-wrap big' : 'oh-minion-wrap';

    const frameBg = document.createElement('img');
    frameBg.className = 'oh-frame-img';
    frameBg.src = './assets/ui/healthbars/minion_frame.png';
    frameBg.alt = '';
    frameBg.draggable = false;

    const track = document.createElement('div');
    track.className = 'oh-minion-track';
    const hpFill = document.createElement('div');
    hpFill.className = `oh-hp-fill ${isEnemy ? 'enemy' : 'ally'}`;
    track.appendChild(hpFill);

    wrap.append(frameBg, track);
    root.appendChild(wrap);
    return { ...baseCache, root, hpFill, trackEl: wrap };
  }

  public clear(): void {
    this.layer.innerHTML = '';
    this.unitBars.clear();
    this.popupEls.clear();
    this.remoteCartActive = false;
    this.fountainCartActive = false;
  }
}
