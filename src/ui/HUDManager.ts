import {
  bindImageWithFallback,
  getAttackIconCandidates,
  getHeroAvatarCandidates,
  getItemIconCandidates,
  getPassiveIconCandidates,
  getRecallIconCandidates,
  getSkillIconCandidates,
  prefetchChampionMeta,
} from '../assets/AssetManager';
import { audioManager } from '../assets/AudioManager';
import { SHOP_ITEMS } from '../config/items';
import { HERO_LIST, getHeroConfig } from '../heroes/heroRegistry';
import type { TouchInputManager } from '../input/TouchInputManager';
import type { Team } from '../types/combat';
import type { HudSnapshot, ItemConfig, QualityLevel } from '../types/game';
import type { HeroId, SkillSlot } from '../types/hero';
import { MinimapOverlay } from './MinimapOverlay';

export interface HudCallbacks {
  onQualityCycle: (next: QualityLevel) => void;
  onDebugSwitchHero: (heroId: HeroId) => void;
  onUpgradeSkill: (slot: SkillSlot) => void;
  onBuyItem: (item: ItemConfig) => void;
  onReturnSelect: () => void;
  onPlayAgain: () => void;
}

const QUALITY_ORDER: QualityLevel[] = ['low', 'medium', 'high'];
const QUALITY_LABEL: Record<QualityLevel, string> = {
  low: '画质:低',
  medium: '画质:中',
  high: '画质:高',
};

export class HUDManager {
  private readonly container: HTMLElement;
  private readonly touchInput: TouchInputManager;
  private readonly callbacks: HudCallbacks;

  private boundHeroId: HeroId | null = null;
  private lastPassiveReady = false;
  private announceTimer: number | null = null;
  private shopOpen = false;
  private debugOpen = false;
  private minimapCollapsed = false;

  // Cached DOM references updated every HUD tick
  private elBlueKills!: HTMLElement;
  private elRedKills!: HTMLElement;
  private elTimer!: HTMLElement;
  private elCs!: HTMLElement;
  private elGold!: HTMLElement;
  private elFps!: HTMLElement;
  private elQualityBtn!: HTMLButtonElement;
  private elMuteBtn!: HTMLButtonElement;
  private elDebugSelect!: HTMLSelectElement;
  private elDebugPanel!: HTMLElement;
  private elAnnouncer!: HTMLElement;
  private elRecallWrap!: HTMLElement;
  private elRecallFill!: HTMLElement;
  private elVitalAvatar!: HTMLImageElement;
  private elVitalLvl!: HTMLElement;
  private elVitalHpFill!: HTMLElement;
  private elVitalHpText!: HTMLElement;
  private elVitalResFill!: HTMLElement;
  private elVitalResText!: HTMLElement;
  private elVitalStats!: HTMLElement;
  private elPassiveBtn!: HTMLButtonElement;
  private elPassiveImg!: HTMLImageElement;
  private elShopDrawer!: HTMLElement;
  private elShopGoldTag!: HTMLElement;
  private elRespawn!: HTMLElement;
  private elRespawnSec!: HTMLElement;
  private elMatchEnd!: HTMLElement;
  private elMinimapWrap!: HTMLElement;
  private minimap!: MinimapOverlay;

  private skillButtons: Record<SkillSlot, {
    btn: HTMLElement;
    icon: HTMLImageElement;
    cdMask: HTMLElement;
    stackBadge: HTMLElement;
    costBadge: HTMLElement;
    lvlBtn: HTMLButtonElement;
    lastIconKey: string;
  }> = {} as never;

  constructor(container: HTMLElement, touchInput: TouchInputManager, callbacks: HudCallbacks) {
    this.container = container;
    this.touchInput = touchInput;
    this.callbacks = callbacks;
    this.buildDom();
  }

  public show(): void {
    this.container.classList.remove('hidden');
  }

  public hide(): void {
    this.container.classList.add('hidden');
    this.elMatchEnd.classList.add('hidden');
  }

  private buildDom(): void {
    this.container.innerHTML = `
      <div class="hud-topbar">
        <div class="hud-score-cluster hud-interactive">
          <div class="score-kda">
            <span class="score-blue" id="hud-blue-kills">0</span>
            <span class="score-sep">VS</span>
            <span class="score-red" id="hud-red-kills">0</span>
          </div>
          <span class="score-time" id="hud-timer">00:00</span>
          <span class="score-cs" id="hud-cs">补刀 0</span>
          <span class="score-gold" id="hud-gold">500G</span>
        </div>

        <div class="hud-tools-cluster hud-interactive">
          <div class="debug-switcher">
            <button id="btn-debug-toggle" class="hud-chip-btn" type="button">调试换人 ▾</button>
            <div id="debug-dropdown-panel" class="debug-dropdown-panel hidden">
              <label for="debug-hero-select">随时热切换 10 英雄测试手感</label>
              <select id="debug-hero-select" class="debug-hero-select">
                ${HERO_LIST.map((h) => `<option value="${h.id}">${h.name} · ${h.title}</option>`).join('')}
              </select>
              <button id="btn-back-select" class="hud-chip-btn" type="button" style="justify-content:center;">返回选人界面</button>
            </div>
          </div>
          <button id="btn-quality" class="hud-chip-btn" type="button">画质:中</button>
          <button id="btn-mute" class="hud-chip-btn" type="button">🔊</button>
          <span class="hud-chip-btn"><span id="hud-fps" class="fps-badge">60</span> FPS</span>
        </div>
      </div>

      <!-- 官方召唤师峡谷小地图（点击可收起/展开） -->
      <div id="hud-minimap-wrap" class="hud-minimap-wrap hud-interactive" title="点击收起/展开小地图">
        <canvas id="hud-minimap-canvas" width="128" height="128"></canvas>
        <span class="minimap-tag">小地图</span>
      </div>

      <!-- 左上角取消施法区 -->
      <div id="cancel-cast-zone" class="cancel-cast-zone">✕ 拖至此取消施法</div>

      <!-- 事件播报横幅 -->
      <div id="hud-announcer" class="hud-announcer"></div>

      <!-- 左侧快捷出装按钮与抽屉 -->
      <button id="btn-shop-toggle" class="shop-trigger-btn hud-interactive" type="button">
        ⚔ 商店 <span id="shop-gold-tag">500G</span>
      </button>
      <div id="shop-drawer" class="shop-drawer hud-interactive hidden"></div>

      <!-- 底部中央状态与回城进度 -->
      <div class="hud-bottom-status">
        <div id="recall-progress-wrap" class="recall-progress-wrap hidden">
          <div id="recall-progress-fill" class="recall-progress-fill" style="width:0%"></div>
          <span class="recall-progress-label">回城引导中...</span>
        </div>
        <div class="hero-vital-panel">
          <div class="vital-avatar-wrap">
            <img id="vital-avatar" alt="hero" />
            <span id="vital-lvl" class="vital-lvl">1</span>
          </div>
          <button id="vital-passive-btn" class="vital-passive-btn hud-interactive" type="button" title="查看被动技能">
            <img id="vital-passive-img" alt="被动" />
            <span class="passive-badge">P</span>
          </button>
          <div class="vital-bars">
            <div class="vital-track">
              <div id="vital-hp-fill" class="vital-fill-hp" style="width:100%"></div>
              <span id="vital-hp-text" class="vital-text">600 / 600</span>
            </div>
            <div class="vital-track res">
              <div id="vital-res-fill" class="vital-fill-res" style="width:100%"></div>
              <span id="vital-res-text" class="vital-text"></span>
            </div>
          </div>
          <div id="vital-stats" class="vital-stats-mini">AD 65<br/>AP 0<br/>护甲 32</div>
        </div>
      </div>

      <!-- 右下角手游 MOBA 技能轮盘（普攻 A + Q/W/E/R + 官方图标回城 B） -->
      <div class="skill-wheel">
        <button id="btn-recall" class="btn-recall hud-interactive" type="button" title="回城 (B)">
          <img id="recall-icon-img" alt="回城" />
          <span class="recall-key-badge">B</span>
        </button>
        ${(['Q', 'W', 'E', 'R'] as SkillSlot[])
          .map(
            (slot) => `
          <div class="skill-btn hud-interactive" role="button" tabindex="0" data-slot="${slot}">
            <div class="skill-icon-wrap">
              <img data-skill-icon="${slot}" alt="${slot}" />
              <div class="skill-cd-mask hidden" data-skill-cd="${slot}"></div>
              <span class="skill-cost-badge" data-skill-cost="${slot}"></span>
            </div>
            <span class="skill-key-badge">${slot}</span>
            <span class="skill-stack-badge hidden" data-skill-stack="${slot}"></span>
            <button class="skill-lvl-btn hidden" data-skill-lvl="${slot}" type="button">+</button>
          </div>`,
          )
          .join('')}
        <button id="btn-attack-main" class="btn-attack-main hud-interactive" type="button" title="普攻 (A / 空格)">
          <img id="attack-icon-img" class="attack-icon-img" alt="普攻" />
          <small>普攻</small>
          <span class="attack-key-badge">A</span>
        </button>
      </div>

      <!-- 阵亡复活倒计时 -->
      <div id="respawn-banner" class="respawn-banner hidden">
        <div class="respawn-card">
          <span>英雄已阵亡，复活倒计时</span>
          <strong id="respawn-sec">8s</strong>
        </div>
      </div>

      <!-- 胜负结算弹窗 -->
      <div id="match-end-overlay" class="match-end-overlay hidden"></div>
    `;

    // Bind DOM refs
    this.elBlueKills = this.container.querySelector('#hud-blue-kills')!;
    this.elRedKills = this.container.querySelector('#hud-red-kills')!;
    this.elTimer = this.container.querySelector('#hud-timer')!;
    this.elCs = this.container.querySelector('#hud-cs')!;
    this.elGold = this.container.querySelector('#hud-gold')!;
    this.elFps = this.container.querySelector('#hud-fps')!;
    this.elQualityBtn = this.container.querySelector('#btn-quality') as HTMLButtonElement;
    this.elMuteBtn = this.container.querySelector('#btn-mute') as HTMLButtonElement;
    this.elDebugSelect = this.container.querySelector('#debug-hero-select') as HTMLSelectElement;
    this.elDebugPanel = this.container.querySelector('#debug-dropdown-panel')!;
    this.elAnnouncer = this.container.querySelector('#hud-announcer')!;
    this.elRecallWrap = this.container.querySelector('#recall-progress-wrap')!;
    this.elRecallFill = this.container.querySelector('#recall-progress-fill')!;
    this.elVitalAvatar = this.container.querySelector('#vital-avatar') as HTMLImageElement;
    this.elVitalLvl = this.container.querySelector('#vital-lvl')!;
    this.elVitalHpFill = this.container.querySelector('#vital-hp-fill')!;
    this.elVitalHpText = this.container.querySelector('#vital-hp-text')!;
    this.elVitalResFill = this.container.querySelector('#vital-res-fill')!;
    this.elVitalResText = this.container.querySelector('#vital-res-text')!;
    this.elVitalStats = this.container.querySelector('#vital-stats')!;
    this.elPassiveBtn = this.container.querySelector('#vital-passive-btn') as HTMLButtonElement;
    this.elPassiveImg = this.container.querySelector('#vital-passive-img') as HTMLImageElement;
    this.elShopDrawer = this.container.querySelector('#shop-drawer')!;
    this.elShopGoldTag = this.container.querySelector('#shop-gold-tag')!;
    this.elRespawn = this.container.querySelector('#respawn-banner')!;
    this.elRespawnSec = this.container.querySelector('#respawn-sec')!;
    this.elMatchEnd = this.container.querySelector('#match-end-overlay')!;
    this.elMinimapWrap = this.container.querySelector('#hud-minimap-wrap')!;
    this.minimap = new MinimapOverlay(this.container.querySelector('#hud-minimap-canvas') as HTMLCanvasElement);

    // Bind official Recall & Auto-Attack icons
    const recallImg = this.container.querySelector('#recall-icon-img') as HTMLImageElement;
    bindImageWithFallback(recallImg, getRecallIconCandidates());
    const attackImg = this.container.querySelector('#attack-icon-img') as HTMLImageElement;
    bindImageWithFallback(attackImg, getAttackIconCandidates());

    // Toggle minimap compact state on tap
    this.elMinimapWrap.addEventListener('click', () => {
      this.minimapCollapsed = !this.minimapCollapsed;
      this.elMinimapWrap.classList.toggle('collapsed', this.minimapCollapsed);
      audioManager.playSfx('ui_click');
    });

    // Show hero passive tooltip on tap
    this.elPassiveBtn.addEventListener('click', () => {
      if (!this.boundHeroId) return;
      const hero = getHeroConfig(this.boundHeroId);
      audioManager.playSfx('ui_click');
      this.showAnnouncement(`被动 · ${hero.passive.name}：${hero.passive.desc}`, 'gold');
    });

    // Wire TouchInputManager controls
    const cancelZone = this.container.querySelector('#cancel-cast-zone') as HTMLElement;
    this.touchInput.setCancelZoneElement(cancelZone);
    this.touchInput.bindAttackButton(this.container.querySelector('#btn-attack-main')!);
    this.touchInput.bindRecallButton(this.container.querySelector('#btn-recall')!);

    for (const slot of ['Q', 'W', 'E', 'R'] as SkillSlot[]) {
      const btn = this.container.querySelector(`.skill-btn[data-slot='${slot}']`) as HTMLElement;
      const icon = btn.querySelector(`[data-skill-icon='${slot}']`) as HTMLImageElement;
      const cdMask = btn.querySelector(`[data-skill-cd='${slot}']`) as HTMLElement;
      const stackBadge = btn.querySelector(`[data-skill-stack='${slot}']`) as HTMLElement;
      const costBadge = btn.querySelector(`[data-skill-cost='${slot}']`) as HTMLElement;
      const lvlBtn = btn.querySelector(`[data-skill-lvl='${slot}']`) as HTMLButtonElement;

      this.skillButtons[slot] = { btn, icon, cdMask, stackBadge, costBadge, lvlBtn, lastIconKey: '' };
      this.touchInput.bindSkillButton(btn, slot);

      lvlBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onUpgradeSkill(slot);
      });
    }

    // Wire top buttons
    const debugToggle = this.container.querySelector('#btn-debug-toggle')!;
    debugToggle.addEventListener('click', () => {
      this.debugOpen = !this.debugOpen;
      this.elDebugPanel.classList.toggle('hidden', !this.debugOpen);
      audioManager.playSfx('ui_click');
    });

    this.elDebugSelect.addEventListener('change', () => {
      const id = this.elDebugSelect.value as HeroId;
      this.debugOpen = false;
      this.elDebugPanel.classList.add('hidden');
      this.callbacks.onDebugSwitchHero(id);
    });

    this.container.querySelector('#btn-back-select')!.addEventListener('click', () => {
      this.debugOpen = false;
      this.elDebugPanel.classList.add('hidden');
      this.callbacks.onReturnSelect();
    });

    this.elQualityBtn.addEventListener('click', () => {
      const cur = (this.elQualityBtn.dataset.quality as QualityLevel) || 'medium';
      const next = QUALITY_ORDER[(QUALITY_ORDER.indexOf(cur) + 1) % QUALITY_ORDER.length];
      audioManager.playSfx('ui_click');
      this.callbacks.onQualityCycle(next);
    });

    this.elMuteBtn.addEventListener('click', () => {
      const muted = audioManager.toggleMute();
      this.elMuteBtn.textContent = muted ? '🔇' : '🔊';
    });

    this.container.querySelector('#btn-shop-toggle')!.addEventListener('click', () => {
      this.shopOpen = !this.shopOpen;
      this.elShopDrawer.classList.toggle('hidden', !this.shopOpen);
      audioManager.playSfx('ui_click');
    });

    this.buildShopItems();
  }

  private buildShopItems(): void {
    this.elShopDrawer.innerHTML = '';
    for (const item of SHOP_ITEMS) {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'shop-item-row';
      row.dataset.itemId = item.id;
      row.dataset.cost = String(item.cost);

      const img = document.createElement('img');
      img.alt = item.name;
      bindImageWithFallback(img, getItemIconCandidates(item));

      const info = document.createElement('div');
      info.className = 'shop-item-info';
      info.innerHTML = `
        <div class="shop-item-name">
          <span>${item.name}</span>
          <span class="shop-item-cost">${item.cost}G</span>
        </div>
        <div class="shop-item-stats">${item.shortStats}</div>
      `;

      row.append(img, info);
      row.addEventListener('click', () => {
        this.callbacks.onBuyItem(item);
      });
      this.elShopDrawer.appendChild(row);
    }
  }

  public syncHeroIcons(heroId: HeroId): void {
    if (this.boundHeroId === heroId) return;
    this.boundHeroId = heroId;
    this.lastPassiveReady = false;
    const hero = getHeroConfig(heroId);
    prefetchChampionMeta(hero);

    this.elDebugSelect.value = heroId;
    bindImageWithFallback(this.elVitalAvatar, getHeroAvatarCandidates(hero));
    bindImageWithFallback(this.elPassiveImg, getPassiveIconCandidates(hero, false));

    for (const slot of ['Q', 'W', 'E', 'R'] as SkillSlot[]) {
      this.skillButtons[slot].lastIconKey = '';
      bindImageWithFallback(this.skillButtons[slot].icon, getSkillIconCandidates(hero, slot));
    }
  }

  private hudCache = {
    blueKills: -1,
    redKills: -1,
    timer: '',
    cs: -1,
    gold: -1,
    fps: -1,
    quality: '',
    level: -1,
    hpWidth: '',
    hpText: '',
    resClass: '',
    resWidth: '',
    resText: '',
    statsKey: '',
    recalling: false,
    recallWidth: '',
    respawn: -1,
    minimapTick: 0,
  };

  public update(snap: HudSnapshot): void {
    this.syncHeroIcons(snap.playerHeroId);
    const hero = getHeroConfig(snap.playerHeroId);
    const c = this.hudCache;

    // Passive empowered state icon (e.g. Annie 4-stack Pyromania, Darius Noxian Might)
    if (snap.passiveReady !== this.lastPassiveReady) {
      this.lastPassiveReady = snap.passiveReady;
      this.elPassiveBtn.classList.toggle('ready', snap.passiveReady);
      bindImageWithFallback(this.elPassiveImg, getPassiveIconCandidates(hero, snap.passiveReady));
    }

    // Minimap update throttled to ~6-10Hz with cached offscreen backdrop blit
    if (!this.minimapCollapsed) {
      c.minimapTick = (c.minimapTick + 1) % 2;
      if (c.minimapTick === 1) {
        this.minimap.render(snap.theme, snap.minimapUnits);
      }
    }

    if (snap.blueKills !== c.blueKills) {
      c.blueKills = snap.blueKills;
      this.elBlueKills.textContent = String(snap.blueKills);
    }
    if (snap.redKills !== c.redKills) {
      c.redKills = snap.redKills;
      this.elRedKills.textContent = String(snap.redKills);
    }
    const m = Math.floor(snap.elapsedSec / 60);
    const s = Math.floor(snap.elapsedSec % 60);
    const timerStr = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    if (timerStr !== c.timer) {
      c.timer = timerStr;
      this.elTimer.textContent = timerStr;
    }
    if (snap.cs !== c.cs) {
      c.cs = snap.cs;
      this.elCs.textContent = `补刀 ${snap.cs}`;
    }
    if (snap.gold !== c.gold) {
      c.gold = snap.gold;
      const gStr = `${snap.gold}G`;
      this.elGold.textContent = gStr;
      this.elShopGoldTag.textContent = gStr;
    }
    if (snap.fps !== c.fps) {
      c.fps = snap.fps;
      this.elFps.textContent = String(snap.fps);
    }
    if (snap.quality !== c.quality) {
      c.quality = snap.quality;
      this.elQualityBtn.dataset.quality = snap.quality;
      this.elQualityBtn.textContent = QUALITY_LABEL[snap.quality];
    }

    // Vitals (strictly dirty-checked)
    if (snap.level !== c.level) {
      c.level = snap.level;
      this.elVitalLvl.textContent = String(snap.level);
    }
    const hpPct = Math.max(0, Math.min(100, (snap.hp / Math.max(1, snap.maxHp)) * 100));
    const hpWidth = `${hpPct.toFixed(1)}%`;
    if (hpWidth !== c.hpWidth) {
      c.hpWidth = hpWidth;
      this.elVitalHpFill.style.width = hpWidth;
    }
    const hpText =
      snap.shield > 0 ? `${snap.hp} (+${snap.shield}) / ${snap.maxHp}` : `${snap.hp} / ${snap.maxHp}`;
    if (hpText !== c.hpText) {
      c.hpText = hpText;
      this.elVitalHpText.textContent = hpText;
    }

    const resCls = `vital-fill-res ${snap.resourceType}`;
    if (resCls !== c.resClass) {
      c.resClass = resCls;
      this.elVitalResFill.className = resCls;
    }
    const resPct =
      snap.maxResource > 0 ? Math.max(0, Math.min(100, (snap.resource / snap.maxResource) * 100)) : 0;
    const resWidth = `${resPct.toFixed(1)}%`;
    if (resWidth !== c.resWidth) {
      c.resWidth = resWidth;
      this.elVitalResFill.style.width = resWidth;
    }
    const resText = snap.maxResource > 0 ? `${snap.resource}/${snap.maxResource}` : '';
    if (resText !== c.resText) {
      c.resText = resText;
      this.elVitalResText.textContent = resText;
    }

    const statsKey = `${snap.ad}|${snap.ap}|${snap.armor}`;
    if (statsKey !== c.statsKey) {
      c.statsKey = statsKey;
      this.elVitalStats.innerHTML = `AD ${snap.ad}<br/>AP ${snap.ap}<br/>甲 ${snap.armor}`;
    }

    // Recall bar
    if (snap.recalling !== c.recalling) {
      c.recalling = snap.recalling;
      this.elRecallWrap.classList.toggle('hidden', !snap.recalling);
    }
    if (snap.recalling) {
      const rw = `${(snap.recallProgress * 100).toFixed(0)}%`;
      if (rw !== c.recallWidth) {
        c.recallWidth = rw;
        this.elRecallFill.style.width = rw;
      }
    }

    // Skills (including dynamic official recast / state icons!)
    for (const slot of ['Q', 'W', 'E', 'R'] as SkillSlot[]) {
      const st = snap.skills[slot];
      const ui = this.skillButtons[slot];
      ui.btn.classList.toggle('recast', st.recastActive);
      ui.btn.classList.toggle('disabled', !st.canCast && !st.isPassive);

      const desiredIconKey = st.dynamicIconPath ?? 'base';
      if (ui.lastIconKey !== desiredIconKey) {
        ui.lastIconKey = desiredIconKey;
        if (st.dynamicIconPath) {
          bindImageWithFallback(ui.icon, [st.dynamicIconPath, ...getSkillIconCandidates(hero, slot)]);
        } else {
          bindImageWithFallback(ui.icon, getSkillIconCandidates(hero, slot));
        }
      }

      if (st.cooldownRemaining > 0.05) {
        ui.cdMask.classList.remove('hidden');
        const cdStr =
          st.cooldownRemaining >= 10
            ? String(Math.ceil(st.cooldownRemaining))
            : st.cooldownRemaining.toFixed(1);
        if (ui.cdMask.textContent !== cdStr) ui.cdMask.textContent = cdStr;
      } else if (!ui.cdMask.classList.contains('hidden')) {
        ui.cdMask.classList.add('hidden');
      }

      const tag = st.recastActive ? st.recastLabel : st.badgeText;
      if (tag) {
        ui.stackBadge.classList.remove('hidden');
        if (ui.stackBadge.textContent !== tag) ui.stackBadge.textContent = tag;
      } else if (!ui.stackBadge.classList.contains('hidden')) {
        ui.stackBadge.classList.add('hidden');
      }

      const costStr = st.cost > 0 ? String(st.cost) : st.isPassive ? '被动' : '';
      if (ui.costBadge.textContent !== costStr) ui.costBadge.textContent = costStr;
      ui.lvlBtn.classList.toggle('hidden', !st.canLevelUp);
    }

    // Shop affordability
    if (this.shopOpen) {
      this.elShopDrawer.querySelectorAll<HTMLElement>('.shop-item-row').forEach((row) => {
        const cost = Number(row.dataset.cost || 0);
        row.classList.toggle('unaffordable', snap.gold < cost || snap.ownedItemIds.length >= 6);
      });
    }

    // Respawn countdown
    if (snap.respawnRemaining !== c.respawn) {
      c.respawn = snap.respawnRemaining;
      this.elRespawn.classList.toggle('hidden', snap.respawnRemaining <= 0);
      if (snap.respawnRemaining > 0) {
        this.elRespawnSec.textContent = `${snap.respawnRemaining}s`;
      }
    }
  }

  public showAnnouncement(text: string, tone: 'gold' | 'blue' | 'red' = 'gold'): void {
    this.elAnnouncer.textContent = text;
    this.elAnnouncer.className = `hud-announcer show ${tone}`;
    if (this.announceTimer !== null) window.clearTimeout(this.announceTimer);
    this.announceTimer = window.setTimeout(() => {
      this.elAnnouncer.classList.remove('show');
    }, 3200);
  }

  public showMatchEnd(winner: Team, snap: HudSnapshot): void {
    const isWin = winner === 'blue';
    this.elMatchEnd.classList.remove('hidden');
    this.elMatchEnd.innerHTML = `
      <div class="match-end-card ${isWin ? 'victory' : 'defeat'} hud-interactive">
        <h2>${isWin ? 'VICTORY · 胜利' : 'DEFEAT · 失败'}</h2>
        <p style="margin:0;font-size:12px;color:#93a4bc;">
          ${isWin ? '成功摧毁敌方中路防御塔！' : '我方中路防御塔已被摧毁。'}
        </p>
        <div class="match-end-stats">
          <div>击杀比<strong>${snap.blueKills} : ${snap.redKills}</strong></div>
          <div>补刀数<strong>${snap.cs}</strong></div>
          <div>总经济<strong>${snap.gold}G</strong></div>
          <div>英雄等级<strong>Lv.${snap.level}</strong></div>
        </div>
        <div class="match-end-actions">
          <button id="btn-end-again" type="button" class="hex-btn primary">再来一局</button>
          <button id="btn-end-select" type="button" class="hex-btn ghost">切换英雄</button>
        </div>
      </div>
    `;

    this.elMatchEnd.querySelector('#btn-end-again')?.addEventListener('click', () => {
      this.elMatchEnd.classList.add('hidden');
      this.callbacks.onPlayAgain();
    });
    this.elMatchEnd.querySelector('#btn-end-select')?.addEventListener('click', () => {
      this.elMatchEnd.classList.add('hidden');
      this.callbacks.onReturnSelect();
    });
  }
}
