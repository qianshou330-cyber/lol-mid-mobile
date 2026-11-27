import {
  bindImageWithFallback,
  getAttackIconCandidates,
  getHeroAvatarCandidates,
  getItemIconCandidates,
  getPassiveIconCandidates,
  getRecallIconCandidates,
  getSkillIconCandidates,
  getSummonerIconCandidates,
  prefetchChampionMeta,
} from '../assets/AssetManager';
import { audioManager } from '../assets/AudioManager';
import { SHOP_ITEMS } from '../config/items';
import { LANE_LABELS, ROLE_META } from '../config/riftMap';
import { getHeroConfig } from '../heroes/heroRegistry';
import type { TouchInputManager } from '../input/TouchInputManager';
import type { Team } from '../types/combat';
import type { HudSnapshot, ItemConfig, QualityLevel, ScoreboardEntry, SummonerSlot } from '../types/game';
import type { HeroId, SkillSlot } from '../types/hero';
import { MinimapOverlay } from './MinimapOverlay';

export interface HudCallbacks {
  onQualityCycle: (next: QualityLevel) => void;
  onUpgradeSkill: (slot: SkillSlot) => void;
  onBuyItem: (item: ItemConfig) => void;
  onReturnSelect: () => void;
  onPlayAgain: () => void;
}

const QUALITY_ORDER: QualityLevel[] = ['low', 'medium', 'high'];
const QUALITY_LABEL: Record<QualityLevel, string> = {
  low: '低',
  medium: '中',
  high: '高',
};

const ITEM_BY_ID = new Map(SHOP_ITEMS.map((it) => [it.id, it]));
const MIN_SHOP_COST = Math.min(...SHOP_ITEMS.map((it) => it.cost));

export class HUDManager {
  private readonly container: HTMLElement;
  private readonly touchInput: TouchInputManager;
  private readonly callbacks: HudCallbacks;

  private boundHeroId: HeroId | null = null;
  private lastPassiveReady = false;
  private announceTimer: number | null = null;
  private shopOpen = false;
  private scoreboardOpen = false;
  private minimapCollapsed = false;
  private lastSnap: HudSnapshot | null = null;

  // Cached DOM references updated cleanly with strict dirty-checking
  private elBlueKills!: HTMLElement;
  private elRedKills!: HTMLElement;
  private elTimer!: HTMLElement;
  private elCs!: HTMLElement;
  private elFps!: HTMLElement;
  private elQualityBtn!: HTMLButtonElement;
  private elMuteBtn!: HTMLButtonElement;
  private elAnnouncer!: HTMLElement;
  private elLaneGuide!: HTMLElement;
  private elScoreboardModal!: HTMLElement;
  private elRecallWrap!: HTMLElement;
  private elRecallFill!: HTMLElement;
  private elVitalAvatar!: HTMLImageElement;
  private elVitalLvl!: HTMLElement;
  private elVitalHpFill!: HTMLElement;
  private elVitalHpText!: HTMLElement;
  private elVitalResFill!: HTMLElement;
  private elVitalResText!: HTMLElement;
  private elVitalXpFill!: HTMLElement;
  private elVitalStats!: HTMLElement;
  private elVitalItems!: HTMLElement;
  private elPassiveBtn!: HTMLButtonElement;
  private elPassiveImg!: HTMLImageElement;
  private elShopBtn!: HTMLButtonElement;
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

  private summonerButtons: Record<SummonerSlot, {
    btn: HTMLElement;
    icon: HTMLImageElement;
    cdMask: HTMLElement;
    lastSpellId: string;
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
    this.shopOpen = false;
    this.scoreboardOpen = false;
    this.elShopDrawer.classList.add('hidden');
    this.elScoreboardModal.classList.add('hidden');
  }

  private buildDom(): void {
    this.container.innerHTML = `
      <!-- 左上角：英雄联盟手游布局官方三路小地图 + 快捷出装商店 -->
      <div class="hud-topleft-cluster">
        <div id="hud-minimap-wrap" class="hud-minimap-wrap hud-interactive" title="点击收起/展开小地图">
          <canvas id="hud-minimap-canvas" width="144" height="144"></canvas>
          <span class="minimap-tag">小地图</span>
        </div>
        <button id="btn-shop-toggle" class="shop-trigger-btn hud-interactive" type="button" title="打开出装商店">
          <span class="shop-coin">⚔</span>
          <span id="shop-gold-tag">500G</span>
        </button>
      </div>
      <div id="shop-drawer" class="shop-drawer hud-interactive hidden"></div>

      <!-- 右上角：手游风格 5v5 战绩计时条（点击可展开 5v5 全员战绩） -->
      <div class="hud-topright-cluster">
        <button id="btn-scoreboard" class="hud-score-cluster hud-interactive" type="button" title="点击查看 5v5 全员战绩面板">
          <div class="score-kda">
            <span class="score-blue" id="hud-blue-kills">0</span>
            <span class="score-sep">:</span>
            <span class="score-red" id="hud-red-kills">0</span>
          </div>
          <span class="score-divider"></span>
          <span class="score-cs" id="hud-cs">⚔ 0</span>
          <span class="score-divider"></span>
          <span class="score-time" id="hud-timer">00:00</span>
          <span class="score-tab-hint">≡</span>
        </button>

        <div class="hud-tools-cluster hud-interactive">
          <span class="hud-mini-chip fps-pill"><span id="hud-fps" class="fps-badge">60</span>FPS</span>
          <button id="btn-quality" class="hud-mini-chip" type="button" title="切换画质档位">高</button>
          <button id="btn-mute" class="hud-mini-chip icon-only" type="button" title="开关声音">🔊</button>
          <button id="btn-back-select" class="hud-mini-chip icon-only" type="button" title="返回匹配大厅">↩</button>
        </div>
      </div>

      <!-- 5v5 实时战绩面板浮层 -->
      <div id="hud-scoreboard-modal" class="scoreboard-modal hud-interactive hidden"></div>

      <!-- 右上方取消施法区 -->
      <div id="cancel-cast-zone" class="cancel-cast-zone">✕ 取消施法</div>

      <!-- 顶部中央无遮挡事件播报横幅 & 分路前往指引条 -->
      <div id="hud-announcer" class="hud-announcer"></div>
      <div id="hud-lane-guide" class="hud-lane-guide hidden"></div>

      <!-- 底部中央：手游紧凑状态栏 -->
      <div class="hud-bottom-status">
        <div id="recall-progress-wrap" class="recall-progress-wrap hidden">
          <div id="recall-progress-fill" class="recall-progress-fill" style="width:0%"></div>
          <span class="recall-progress-label">回城引导中...</span>
        </div>
        <div class="hero-vital-panel">
          <div class="vital-avatar-wrap">
            <img id="vital-avatar" class="vital-avatar-img" alt="hero" />
            <img class="vital-portrait-ring" src="./assets/ui/healthbars/hud_portrait_ring.png" alt="" draggable="false" />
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
            <div class="vital-track xp">
              <div id="vital-xp-fill" class="vital-fill-xp" style="width:0%"></div>
            </div>
          </div>
          <div class="vital-right-col">
            <div id="vital-stats" class="vital-stats-mini">AD 65 · AP 0 · 甲 32</div>
            <div id="vital-items" class="vital-items-row"></div>
          </div>
        </div>
      </div>

      <!-- 右下角：英雄联盟手游双弧技能轮盘 -->
      <div class="skill-wheel">
        <button id="btn-recall" class="btn-recall hud-interactive" type="button" title="回城 (B)">
          <img id="recall-icon-img" alt="回城" />
          <span class="recall-key-badge">B</span>
        </button>

        ${(['D', 'F'] as SummonerSlot[])
          .map(
            (slot) => `
          <div id="btn-summoner-${slot}" class="summoner-btn hud-interactive" role="button" tabindex="0" data-summoner="${slot}">
            <div class="skill-icon-wrap">
              <img data-summoner-icon="${slot}" alt="${slot}" />
              <div class="skill-cd-mask hidden" data-summoner-cd="${slot}"></div>
            </div>
            <span class="summoner-key-badge">${slot}</span>
          </div>`,
          )
          .join('')}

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
    this.elFps = this.container.querySelector('#hud-fps')!;
    this.elQualityBtn = this.container.querySelector('#btn-quality') as HTMLButtonElement;
    this.elMuteBtn = this.container.querySelector('#btn-mute') as HTMLButtonElement;
    this.elAnnouncer = this.container.querySelector('#hud-announcer')!;
    this.elLaneGuide = this.container.querySelector('#hud-lane-guide')!;
    this.elScoreboardModal = this.container.querySelector('#hud-scoreboard-modal')!;
    this.elRecallWrap = this.container.querySelector('#recall-progress-wrap')!;
    this.elRecallFill = this.container.querySelector('#recall-progress-fill')!;
    this.elVitalAvatar = this.container.querySelector('#vital-avatar') as HTMLImageElement;
    this.elVitalLvl = this.container.querySelector('#vital-lvl')!;
    this.elVitalHpFill = this.container.querySelector('#vital-hp-fill')!;
    this.elVitalHpText = this.container.querySelector('#vital-hp-text')!;
    this.elVitalResFill = this.container.querySelector('#vital-res-fill')!;
    this.elVitalResText = this.container.querySelector('#vital-res-text')!;
    this.elVitalXpFill = this.container.querySelector('#vital-xp-fill')!;
    this.elVitalStats = this.container.querySelector('#vital-stats')!;
    this.elVitalItems = this.container.querySelector('#vital-items')!;
    this.elPassiveBtn = this.container.querySelector('#vital-passive-btn') as HTMLButtonElement;
    this.elPassiveImg = this.container.querySelector('#vital-passive-img') as HTMLImageElement;
    this.elShopBtn = this.container.querySelector('#btn-shop-toggle') as HTMLButtonElement;
    this.elShopDrawer = this.container.querySelector('#shop-drawer')!;
    this.elShopGoldTag = this.container.querySelector('#shop-gold-tag')!;
    this.elRespawn = this.container.querySelector('#respawn-banner')!;
    this.elRespawnSec = this.container.querySelector('#respawn-sec')!;
    this.elMatchEnd = this.container.querySelector('#match-end-overlay')!;
    this.elMinimapWrap = this.container.querySelector('#hud-minimap-wrap')!;
    this.minimap = new MinimapOverlay(this.container.querySelector('#hud-minimap-canvas') as HTMLCanvasElement);

    this.container.querySelector('#btn-scoreboard')!.addEventListener('click', () => {
      this.scoreboardOpen = !this.scoreboardOpen;
      this.elScoreboardModal.classList.toggle('hidden', !this.scoreboardOpen);
      if (this.scoreboardOpen && this.lastSnap) {
        this.renderScoreboardModal(this.lastSnap);
      }
      audioManager.playSfx('ui_click');
    });

    // Pre-build 6 tiny Wild Rift owned-item slots
    this.elVitalItems.innerHTML = Array.from({ length: 6 }, () => `<span class="vital-item-slot"></span>`).join('');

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

    for (const slot of ['D', 'F'] as SummonerSlot[]) {
      const btn = this.container.querySelector(`#btn-summoner-${slot}`) as HTMLElement;
      const icon = btn.querySelector(`[data-summoner-icon='${slot}']`) as HTMLImageElement;
      const cdMask = btn.querySelector(`[data-summoner-cd='${slot}']`) as HTMLElement;
      this.summonerButtons[slot] = { btn, icon, cdMask, lastSpellId: '' };
      this.touchInput.bindSummonerButton(btn, slot);
    }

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

    // Wire clean top-right utility buttons
    this.container.querySelector('#btn-back-select')!.addEventListener('click', () => {
      audioManager.playSfx('ui_click');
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

    this.elShopBtn.addEventListener('click', () => {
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
    canBuy: false,
    fps: -1,
    quality: '',
    level: -1,
    hpWidth: '',
    hpText: '',
    resClass: '',
    resWidth: '',
    resText: '',
    xpWidth: '',
    statsKey: '',
    itemsKey: '',
    recalling: false,
    recallWidth: '',
    respawn: -1,
    minimapTick: 0,
  };

  public update(snap: HudSnapshot): void {
    this.lastSnap = snap;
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
        this.minimap.render(snap.theme, snap.minimapUnits, snap.laneGuideWaypoints);
      }
    }

    // Lane guidance HUD pill while marching from Fountain to assigned lane
    const guideText = snap.laneGuideActive
      ? `➤ 前往【${LANE_LABELS[snap.playerLane].name}】对线 · 跟随地面金色箭头指引（泉水加速中）`
      : '';
    if (this.elLaneGuide.textContent !== guideText) {
      this.elLaneGuide.textContent = guideText;
      this.elLaneGuide.classList.toggle('hidden', !snap.laneGuideActive);
    }

    // Live 5v5 Scoreboard Modal (only updated when opened)
    if (this.scoreboardOpen) {
      this.renderScoreboardModal(snap);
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
      this.elCs.textContent = `⚔ ${snap.cs}`;
    }
    if (snap.gold !== c.gold) {
      c.gold = snap.gold;
      this.elShopGoldTag.textContent = `${snap.gold}G`;
    }
    const canBuy = snap.gold >= MIN_SHOP_COST && snap.ownedItemIds.length < 6;
    if (canBuy !== c.canBuy) {
      c.canBuy = canBuy;
      this.elShopBtn.classList.toggle('can-buy', canBuy);
    }
    if (snap.fps !== c.fps) {
      c.fps = snap.fps;
      this.elFps.textContent = String(snap.fps);
    }
    if (snap.quality !== c.quality) {
      c.quality = snap.quality;
      this.elQualityBtn.dataset.quality = snap.quality;
      this.elQualityBtn.textContent = `画质:${QUALITY_LABEL[snap.quality]}`;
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

    const xpWidth = `${Math.max(0, Math.min(100, snap.xpRatio * 100)).toFixed(0)}%`;
    if (xpWidth !== c.xpWidth) {
      c.xpWidth = xpWidth;
      this.elVitalXpFill.style.width = xpWidth;
    }

    const statsKey = `${snap.ad}|${snap.ap}|${snap.armor}`;
    if (statsKey !== c.statsKey) {
      c.statsKey = statsKey;
      this.elVitalStats.textContent = `AD ${snap.ad} · AP ${snap.ap} · 甲 ${snap.armor}`;
    }

    const itemsKey = snap.ownedItemIds.join(',');
    if (itemsKey !== c.itemsKey) {
      c.itemsKey = itemsKey;
      const slots = this.elVitalItems.children;
      for (let i = 0; i < slots.length; i++) {
        const slotEl = slots[i] as HTMLElement;
        const itemId = snap.ownedItemIds[i];
        slotEl.innerHTML = '';
        if (itemId) {
          const item = ITEM_BY_ID.get(itemId);
          if (item) {
            const img = document.createElement('img');
            img.alt = item.name;
            bindImageWithFallback(img, getItemIconCandidates(item));
            slotEl.appendChild(img);
          }
        }
      }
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

    // Official Summoner Spells (D: Ignite/Heal, F: Flash)
    for (const slot of ['D', 'F'] as SummonerSlot[]) {
      const st = snap.summoners[slot];
      const ui = this.summonerButtons[slot];
      if (ui.lastSpellId !== st.id) {
        ui.lastSpellId = st.id;
        ui.btn.dataset.spell = st.id;
        ui.btn.title = `${st.name} (${slot})`;
        bindImageWithFallback(ui.icon, getSummonerIconCandidates(st.id));
      }
      ui.btn.classList.toggle('disabled', !st.canCast);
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

  private renderScoreboardModal(snap: HudSnapshot): void {
    const blues = snap.scoreboard.filter((e) => e.team === 'blue');
    const reds = snap.scoreboard.filter((e) => e.team === 'red');
    const renderRow = (entry: ScoreboardEntry) => {
      const cfg = getHeroConfig(entry.heroId);
      const role = ROLE_META[entry.role];
      const avatarSrc = getHeroAvatarCandidates(cfg)[0] ?? cfg.avatarPath;
      return `
        <div class="sb-row ${entry.team} ${entry.isPlayer ? 'self' : ''} ${entry.alive ? '' : 'dead'}">
          <span class="sb-role">${role?.short ?? '中'}</span>
          <img class="sb-avatar" src="${avatarSrc}" alt="${cfg.name}" />
          <div class="sb-names">
            <b>${cfg.name}${entry.isPlayer ? ' (你)' : ''}</b>
            <small>Lv.${entry.level} · ${entry.displayName}</small>
          </div>
          <span class="sb-kda">${entry.kills}/${entry.deaths}</span>
          <span class="sb-cs">${entry.cs}兵</span>
          <span class="sb-gold">${entry.gold}G</span>
        </div>`;
    };

    this.elScoreboardModal.innerHTML = `
      <div class="sb-header">
        <span class="sb-team-title blue">蓝方我队 (${snap.blueKills})</span>
        <span class="sb-vs">5V5 实时战绩</span>
        <span class="sb-team-title red">红方敌队 (${snap.redKills})</span>
        <button id="btn-close-sb" class="sb-close" type="button">✕</button>
      </div>
      <div class="sb-cols">
        <div class="sb-col">${blues.map(renderRow).join('')}</div>
        <div class="sb-col">${reds.map(renderRow).join('')}</div>
      </div>
    `;
    this.elScoreboardModal.querySelector('#btn-close-sb')?.addEventListener('click', () => {
      this.scoreboardOpen = false;
      this.elScoreboardModal.classList.add('hidden');
    });
  }

  public showAnnouncement(text: string, tone: 'gold' | 'blue' | 'red' = 'gold'): void {
    this.elAnnouncer.textContent = text;
    this.elAnnouncer.className = `hud-announcer show ${tone}`;
    if (this.announceTimer !== null) window.clearTimeout(this.announceTimer);
    this.announceTimer = window.setTimeout(() => {
      this.elAnnouncer.classList.remove('show');
    }, 3400);
  }

  public showMatchEnd(winner: Team, snap: HudSnapshot): void {
    const isWin = winner === 'blue';
    const isFullRift = snap.theme === 'mid';
    this.elMatchEnd.classList.remove('hidden');
    this.elMatchEnd.innerHTML = `
      <div class="match-end-card ${isWin ? 'victory' : 'defeat'} hud-interactive">
        <h2>${isWin ? 'VICTORY · 胜利' : 'DEFEAT · 失败'}</h2>
        <p style="margin:0;font-size:12px;color:#93a4bc;">
          ${
            isFullRift
              ? isWin
                ? '三路推进成功，彻底摧毁敌方主水晶枢纽！'
                : '我方主水晶枢纽已被敌军摧毁。'
              : isWin
                ? '成功摧毁敌方守护塔！'
                : '我方守护塔已被摧毁。'
          }
        </p>
        <div class="match-end-stats">
          <div>团队击杀<strong>${snap.blueKills} : ${snap.redKills}</strong></div>
          <div>个人战绩<strong>${snap.playerKills} / ${snap.playerDeaths}</strong></div>
          <div>补刀数<strong>${snap.cs}</strong></div>
          <div>总经济<strong>${snap.gold}G</strong></div>
        </div>
        <div class="match-end-actions">
          <button id="btn-end-again" type="button" class="hex-btn primary">再来一局</button>
          <button id="btn-end-select" type="button" class="hex-btn ghost">返回大厅</button>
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
