import {
  bindImageWithFallback,
  getAttackIconCandidates,
  getHeroAvatarCandidates,
  getItemIconCandidates,
  getPassiveIconCandidates,
  getRecallIconCandidates,
  getSkillIconCandidates,
  getSummonerIconCandidates,
  getWardIconCandidates,
  prefetchChampionMeta,
} from '../assets/AssetManager';
import { audioManager } from '../assets/AudioManager';
import {
  ITEM_BY_ID,
  ITEM_CATEGORY_LABELS,
  SHOP_ITEMS,
  getItemSellRefund,
  resolveItemPurchase,
} from '../config/items';
import { LANE_LABELS, ROLE_META } from '../config/riftMap';
import { getHeroConfig } from '../heroes/heroRegistry';
import type { TouchInputManager } from '../input/TouchInputManager';
import type { Team } from '../types/combat';
import type {
  HudSnapshot,
  ItemCategory,
  ItemConfig,
  PingKind,
  QualityLevel,
  ScoreboardEntry,
  SummonerSlot,
} from '../types/game';
import type { HeroId, SkillSlot } from '../types/hero';
import { MinimapOverlay } from './MinimapOverlay';

export interface HudCallbacks {
  onQualityCycle: (next: QualityLevel) => void;
  onUpgradeSkill: (slot: SkillSlot) => void;
  onBuyItem: (item: ItemConfig) => void;
  onSellItem: (slotIndex: number) => void;
  onToggleTargetLock: (uid: string | null) => void;
  onPlaceWard: () => void;
  onPing: (kind: PingKind) => void;
  onMinimapPeek: (worldX: number, worldZ: number) => void;
  onMinimapPeekEnd: () => void;
  onReturnSelect: () => void;
  onPlayAgain: () => void;
}

const QUALITY_ORDER: QualityLevel[] = ['low', 'medium', 'high'];
const QUALITY_LABEL: Record<QualityLevel, string> = {
  low: '低',
  medium: '中',
  high: '高',
};

const SVG_SOUND_ON = `<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 7.5h3.5l4-3.5v12l-4-3.5H3z" fill="currentColor"/><path d="M13.5 6.8a4.5 4.5 0 0 1 0 6.4M15.8 4.6a7.6 7.6 0 0 1 0 10.8" stroke-linecap="round"/></svg>`;
const SVG_SOUND_OFF = `<svg viewBox="0 0 20 20" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 7.5h3.5l4-3.5v12l-4-3.5H3z" fill="currentColor"/><path d="M13.5 7.5l4 5m0-5l-4 5" stroke-linecap="round"/></svg>`;
const SVG_LIST = `<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke-linecap="round"/></svg>`;

export class HUDManager {
  private readonly container: HTMLElement;
  private readonly touchInput: TouchInputManager;
  private readonly callbacks: HudCallbacks;

  private boundHeroId: HeroId | null = null;
  private lastPassiveReady = false;
  private announceTimer: number | null = null;
  private shopOpen = false;
  private shopCategory: 'all' | ItemCategory = 'all';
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
  private elBuffStrip!: HTMLElement;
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
  private elQuickBuyWrap!: HTMLElement;
  private elShopDrawer!: HTMLElement;
  private elShopGoldTag!: HTMLElement;
  private elPortraitLocks!: HTMLElement;
  private elWardBtn!: HTMLButtonElement;
  private elWardCharges!: HTMLElement;
  private elWardCdMask!: HTMLElement;
  private elPingBar!: HTMLElement;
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
    rankRow: HTMLElement;
    lastIconKey: string;
    lastRank: number;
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
      <!-- 左上角：英雄联盟手游布局官方三路小地图（支持按住拖动侦查视野）+ 泉水金币商店 + 一键快捷推荐出装 -->
      <div class="hud-topleft-cluster">
        <div id="hud-minimap-wrap" class="hud-minimap-wrap hud-interactive" title="按住小地图拖动可侦查全图视野与大小龙">
          <canvas id="hud-minimap-canvas" width="144" height="144"></canvas>
          <span class="minimap-tag">小地图</span>
          <button id="btn-minimap-collapse" class="minimap-collapse-btn" type="button" title="收起/展开小地图">−</button>
        </div>
        <button id="btn-shop-toggle" class="shop-trigger-btn hud-interactive" type="button" title="打开出装商店（仅泉水内/阵亡时可购买）">
          <img class="shop-hud-ico" src="./assets/ui/hud/shop_icon.png" alt="" />
          <img class="shop-coin-img" src="./assets/ui/hud/gold.png" alt="G" />
          <span id="shop-gold-tag">500G</span>
        </button>
        <div id="hud-quick-buy" class="hud-quick-buy hud-interactive"></div>
      </div>
      <div id="shop-drawer" class="shop-drawer hud-interactive hidden"></div>

      <!-- 右上角：手游风格 5v5 战绩计时条 + 快捷战术信号条（AI 队友实时响应） -->
      <div class="hud-topright-cluster">
        <button id="btn-scoreboard" class="hud-score-cluster hud-interactive" type="button" title="点击查看 5v5 全员 K/D/A 战绩面板">
          <div class="score-kda">
            <span class="score-blue" id="hud-blue-kills">0</span>
            <span class="score-sep">:</span>
            <span class="score-red" id="hud-red-kills">0</span>
          </div>
          <span class="score-divider"></span>
          <span class="score-cs" id="hud-cs">0兵</span>
          <span class="score-divider"></span>
          <span class="score-time" id="hud-timer">00:00</span>
          <span class="score-tab-hint">${SVG_LIST}</span>
        </button>

        <div class="hud-tools-cluster hud-interactive">
          <span class="hud-mini-chip fps-pill"><span id="hud-fps" class="fps-badge">60</span>FPS</span>
          <button id="btn-quality" class="hud-mini-chip" type="button" title="切换画质档位">画质:高</button>
          <button id="btn-mute" class="hud-mini-chip icon-only" type="button" title="开关声音">${SVG_SOUND_ON}</button>
          <button id="btn-back-select" class="hud-mini-chip icon-only" type="button" title="返回匹配大厅"><img class="hud-tool-ico" src="./assets/ui/lobby/back.png" alt="返回" /></button>
        </div>
      </div>

      <!-- 手游官方 4 键战术信号栏（进攻 G / 撤退 V / 路上 / 集合打龙 T，联动 AI 支援！） -->
      <div id="hud-ping-bar" class="hud-ping-bar hud-interactive">
        <button type="button" class="ping-btn" data-ping="attack" title="进攻信号 (G) · 附近AI集火">
          <img src="./assets/ui/pings/attack.png" alt="进攻" />
        </button>
        <button type="button" class="ping-btn" data-ping="retreat" title="撤退信号 (V) · 附近AI回撤">
          <img src="./assets/ui/pings/retreat.png" alt="撤退" />
        </button>
        <button type="button" class="ping-btn" data-ping="omw" title="正在路上信号">
          <img src="./assets/ui/pings/omw.png" alt="路上" />
        </button>
        <button type="button" class="ping-btn" data-ping="assist" title="集合打龙/协助 (T) · 打野与队友靠拢">
          <img src="./assets/ui/pings/assist.png" alt="打龙" />
        </button>
      </div>

      <!-- 5v5 实时 K/D/A 战绩面板浮层 -->
      <div id="hud-scoreboard-modal" class="scoreboard-modal hud-interactive hidden"></div>

      <!-- 右上方取消施法区 -->
      <div id="cancel-cast-zone" class="cancel-cast-zone">取消施法</div>

      <!-- 顶部中央无遮挡事件播报横幅 & 分路前往指引条 -->
      <div id="hud-announcer" class="hud-announcer"></div>
      <div id="hud-lane-guide" class="hud-lane-guide hidden"></div>

      <!-- 底部中央：手游紧凑状态栏 + 活跃野区增益/草丛状态条 -->
      <div class="hud-bottom-status">
        <div id="hud-buff-strip" class="hud-buff-strip"></div>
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

      <!-- 英雄联盟手游：敌方英雄头像锁敌栏（视野内14.5米显示） -->
      <div id="hud-portrait-locks" class="hud-portrait-locks hud-interactive"></div>

      <!-- 右下角：英雄联盟手游双弧技能轮盘 + 侦查守卫饰品眼 + 补兵/推塔三键 -->
      <div class="skill-wheel">
        <button id="btn-ward" class="btn-ward hud-interactive" type="button" title="放置侦查守卫 / 饰品眼 (4) · 照亮迷雾与草丛90秒">
          <div class="skill-icon-wrap">
            <img id="ward-icon-img" alt="饰品眼" />
            <div id="ward-cd-mask" class="skill-cd-mask hidden"></div>
          </div>
          <span id="ward-charge-badge" class="ward-charge-badge">1</span>
        </button>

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
            <div class="skill-rank-dots" data-skill-ranks="${slot}"></div>
            <span class="skill-key-badge">${slot}</span>
            <span class="skill-stack-badge hidden" data-skill-stack="${slot}"></span>
            <button class="skill-lvl-btn hidden" data-skill-lvl="${slot}" type="button" title="升级 ${slot}">+</button>
          </div>`,
          )
          .join('')}

        <!-- 手游三键普攻弧：主普攻 (A) + 补兵键 (X) + 推塔键 (C) -->
        <button id="btn-attack-minion" class="btn-attack-sub btn-attack-minion hud-interactive" type="button" title="精准补兵 (X)">
          <img src="./assets/ui/skills/attack_minion.png" alt="补兵" />
          <span>补兵</span>
        </button>
        <button id="btn-attack-turret" class="btn-attack-sub btn-attack-turret hud-interactive" type="button" title="优先推塔 (C)">
          <img src="./assets/ui/skills/attack_turret.png" alt="推塔" />
          <span>推塔</span>
        </button>
        <button id="btn-attack-main" class="btn-attack-main hud-interactive" type="button" title="普攻英雄 (A / 空格)">
          <img id="attack-icon-img" class="attack-icon-img" alt="普攻" />
          <small>普攻</small>
          <span class="attack-key-badge">A</span>
        </button>
      </div>

      <!-- 阵亡复活倒计时 -->
      <div id="respawn-banner" class="respawn-banner hidden">
        <div class="respawn-card">
          <span>正在泉水复活（此时可打开商店买装）</span>
          <strong id="respawn-sec">8s</strong>
        </div>
      </div>

      <!-- 胜利 / 失败结算浮层 -->
      <div id="match-end-overlay" class="match-end-overlay hidden"></div>
    `;

    // Cache DOM handles
    this.elBlueKills = this.container.querySelector('#hud-blue-kills')!;
    this.elRedKills = this.container.querySelector('#hud-red-kills')!;
    this.elTimer = this.container.querySelector('#hud-timer')!;
    this.elCs = this.container.querySelector('#hud-cs')!;
    this.elFps = this.container.querySelector('#hud-fps')!;
    this.elQualityBtn = this.container.querySelector('#btn-quality')!;
    this.elMuteBtn = this.container.querySelector('#btn-mute')!;
    this.elAnnouncer = this.container.querySelector('#hud-announcer')!;
    this.elLaneGuide = this.container.querySelector('#hud-lane-guide')!;
    this.elScoreboardModal = this.container.querySelector('#hud-scoreboard-modal')!;
    this.elBuffStrip = this.container.querySelector('#hud-buff-strip')!;
    this.elRecallWrap = this.container.querySelector('#recall-progress-wrap')!;
    this.elRecallFill = this.container.querySelector('#recall-progress-fill')!;
    this.elVitalAvatar = this.container.querySelector('#vital-avatar')!;
    this.elVitalLvl = this.container.querySelector('#vital-lvl')!;
    this.elVitalHpFill = this.container.querySelector('#vital-hp-fill')!;
    this.elVitalHpText = this.container.querySelector('#vital-hp-text')!;
    this.elVitalResFill = this.container.querySelector('#vital-res-fill')!;
    this.elVitalResText = this.container.querySelector('#vital-res-text')!;
    this.elVitalXpFill = this.container.querySelector('#vital-xp-fill')!;
    this.elVitalStats = this.container.querySelector('#vital-stats')!;
    this.elVitalItems = this.container.querySelector('#vital-items')!;
    this.elPassiveBtn = this.container.querySelector('#vital-passive-btn')!;
    this.elPassiveImg = this.container.querySelector('#vital-passive-img')!;
    this.elShopBtn = this.container.querySelector('#btn-shop-toggle')!;
    this.elQuickBuyWrap = this.container.querySelector('#hud-quick-buy')!;
    this.elShopDrawer = this.container.querySelector('#shop-drawer')!;
    this.elShopGoldTag = this.container.querySelector('#shop-gold-tag')!;
    this.elPortraitLocks = this.container.querySelector('#hud-portrait-locks')!;
    this.elWardBtn = this.container.querySelector('#btn-ward')!;
    this.elWardCharges = this.container.querySelector('#ward-charge-badge')!;
    this.elWardCdMask = this.container.querySelector('#ward-cd-mask')!;
    this.elPingBar = this.container.querySelector('#hud-ping-bar')!;
    this.elRespawn = this.container.querySelector('#respawn-banner')!;
    this.elRespawnSec = this.container.querySelector('#respawn-sec')!;
    this.elMatchEnd = this.container.querySelector('#match-end-overlay')!;
    this.elMinimapWrap = this.container.querySelector('#hud-minimap-wrap')!;
    this.minimap = new MinimapOverlay(
      this.container.querySelector('#hud-minimap-canvas') as HTMLCanvasElement,
      {
        onPeekWorld: (x, z) => this.callbacks.onMinimapPeek(x, z),
        onPeekEnd: () => this.callbacks.onMinimapPeekEnd(),
      },
    );

    // Toggle 5v5 K/D/A Scoreboard modal with 0ms latency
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

    // Bind official Recall, Auto-Attack & Warding Totem icons
    const recallImg = this.container.querySelector('#recall-icon-img') as HTMLImageElement;
    bindImageWithFallback(recallImg, getRecallIconCandidates());
    const attackImg = this.container.querySelector('#attack-icon-img') as HTMLImageElement;
    bindImageWithFallback(attackImg, getAttackIconCandidates());
    const wardImg = this.container.querySelector('#ward-icon-img') as HTMLImageElement;
    bindImageWithFallback(wardImg, getWardIconCandidates());

    // Dedicated minimap collapse button so dragging on the minimap smoothly pans camera!
    const collapseBtn = this.container.querySelector('#btn-minimap-collapse') as HTMLButtonElement;
    collapseBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    collapseBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.minimapCollapsed = !this.minimapCollapsed;
      this.elMinimapWrap.classList.toggle('collapsed', this.minimapCollapsed);
      collapseBtn.textContent = this.minimapCollapsed ? '+' : '−';
      if (this.minimapCollapsed) this.callbacks.onMinimapPeekEnd();
      audioManager.playSfx('ui_click');
    });

    // Wire Warding Totem (饰品眼) & Quick Ping buttons
    this.elWardBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.callbacks.onPlaceWard();
    });
    this.container.querySelectorAll<HTMLButtonElement>('#hud-ping-bar .ping-btn[data-ping]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onPing(btn.dataset.ping as PingKind);
      });
    });

    // Show hero passive tooltip on tap
    this.elPassiveBtn.addEventListener('click', () => {
      if (!this.boundHeroId) return;
      const hero = getHeroConfig(this.boundHeroId);
      audioManager.playSfx('ui_click');
      this.showAnnouncement(`被动 · ${hero.passive.name}：${hero.passive.desc}`, 'gold');
    });

    // Wire TouchInputManager controls (including 3-button Wild Rift attack arc!)
    const cancelZone = this.container.querySelector('#cancel-cast-zone') as HTMLElement;
    this.touchInput.setCancelZoneElement(cancelZone);
    this.touchInput.bindAttackButton(this.container.querySelector('#btn-attack-main')!, 'hero');
    this.touchInput.bindAttackButton(this.container.querySelector('#btn-attack-minion')!, 'minion');
    this.touchInput.bindAttackButton(this.container.querySelector('#btn-attack-turret')!, 'turret');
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
      const rankRow = btn.querySelector(`[data-skill-ranks='${slot}']`) as HTMLElement;

      this.skillButtons[slot] = {
        btn,
        icon,
        cdMask,
        stackBadge,
        costBadge,
        lvlBtn,
        rankRow,
        lastIconKey: '',
        lastRank: -1,
      };
      this.touchInput.bindSkillButton(btn, slot);

      lvlBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.callbacks.onUpgradeSkill(slot);
      });
    }

    // Wire top-right utility buttons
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
      this.elMuteBtn.innerHTML = muted ? SVG_SOUND_OFF : SVG_SOUND_ON;
    });

    this.elShopBtn.addEventListener('click', () => {
      this.shopOpen = !this.shopOpen;
      this.elShopDrawer.classList.toggle('hidden', !this.shopOpen);
      if (this.shopOpen && this.lastSnap) {
        this.renderShopDrawer(this.lastSnap);
      }
      audioManager.playSfx('ui_click');
    });
  }

  private renderShopDrawer(snap: HudSnapshot): void {
    const cats: ('all' | ItemCategory)[] = ['all', 'physical', 'magic', 'defense', 'boots'];
    const filtered =
      this.shopCategory === 'all'
        ? SHOP_ITEMS
        : SHOP_ITEMS.filter((it) => it.category === this.shopCategory);

    // Order recommended items first on 'all' tab
    const recSet = new Set(snap.recommendedItemIds);
    const itemsSorted = [...filtered].sort((a, b) => {
      const ra = recSet.has(a.id) ? 0 : 1;
      const rb = recSet.has(b.id) ? 0 : 1;
      if (this.shopCategory === 'all' && ra !== rb) return ra - rb;
      return a.tier === b.tier ? a.cost - b.cost : a.tier - b.tier;
    });

    const ownedHtml =
      snap.ownedItemIds.length > 0
        ? `<div class="shop-owned-bar">
            <span class="shop-owned-label">已购(点卖70%)</span>
            <div class="shop-owned-list">
              ${snap.ownedItemIds
                .map((id, idx) => {
                  const it = ITEM_BY_ID.get(id);
                  if (!it) return '';
                  const refund = getItemSellRefund(it);
                  return `<button type="button" class="shop-owned-slot" data-sell-idx="${idx}" title="点击出售 ${it.name} (+${refund}G)">
                    <img src="${it.localIconPath}" alt="${it.name}" />
                    <span>+${refund}</span>
                  </button>`;
                })
                .join('')}
            </div>
          </div>`
        : '';

    this.elShopDrawer.innerHTML = `
      <div class="shop-drawer-top">
        <div class="shop-fountain-notice ${snap.canUseShop ? 'ok' : 'locked'}">
          ${snap.canUseShop ? '泉水商店已开启 · 支持小件抵扣合成与 70% 卖装' : '需回城至己方泉水（或阵亡期间）购买/出售装备'}
        </div>
        <button type="button" class="shop-close-btn" id="btn-close-shop">✕</button>
      </div>
      <div class="shop-tabs">
        ${cats
          .map(
            (cat) =>
              `<button type="button" class="shop-tab ${this.shopCategory === cat ? 'active' : ''}" data-cat="${cat}">${ITEM_CATEGORY_LABELS[cat]}</button>`,
          )
          .join('')}
      </div>
      ${ownedHtml}
      <div class="shop-items-scroll">
        ${itemsSorted
          .map((item) => {
            const plan = resolveItemPurchase(item, snap.ownedItemIds);
            const canAfford = snap.canUseShop && snap.gold >= plan.effectiveCost && plan.finalSlotCount <= 6;
            const isSynth = plan.consumedIndices.length > 0;
            const isRec = recSet.has(item.id);
            return `
              <button type="button" class="shop-item-row ${canAfford ? '' : 'unaffordable'} ${isRec ? 'recommended' : ''}" data-buy-id="${item.id}">
                <img src="${item.localIconPath}" alt="${item.name}" />
                <div class="shop-item-info">
                  <div class="shop-item-name">
                    <span>${item.name}${isSynth ? '<em class="shop-synth-tag">合成</em>' : isRec ? '<em class="shop-rec-tag">推荐</em>' : ''}</span>
                    <span class="shop-item-cost">${plan.effectiveCost}G</span>
                  </div>
                  <div class="shop-item-stats">${item.shortStats}</div>
                </div>
              </button>`;
          })
          .join('')}
      </div>
    `;

    this.elShopDrawer.querySelector('#btn-close-shop')?.addEventListener('click', () => {
      this.shopOpen = false;
      this.elShopDrawer.classList.add('hidden');
      audioManager.playSfx('ui_click');
    });

    this.elShopDrawer.querySelectorAll<HTMLButtonElement>('.shop-tab[data-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.shopCategory = btn.dataset.cat as 'all' | ItemCategory;
        audioManager.playSfx('ui_click');
        if (this.lastSnap) this.renderShopDrawer(this.lastSnap);
      });
    });

    this.elShopDrawer.querySelectorAll<HTMLButtonElement>('.shop-owned-slot[data-sell-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.callbacks.onSellItem(Number(btn.dataset.sellIdx));
      });
    });

    this.elShopDrawer.querySelectorAll<HTMLButtonElement>('.shop-item-row[data-buy-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const it = ITEM_BY_ID.get(btn.dataset.buyId!);
        if (it) this.callbacks.onBuyItem(it);
      });
    });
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
    canShop: false,
    quickBuyKey: '',
    shopKey: '',
    portraitKey: '',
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

    // Passive empowered state icon
    if (snap.passiveReady !== this.lastPassiveReady) {
      this.lastPassiveReady = snap.passiveReady;
      this.elPassiveBtn.classList.toggle('ready', snap.passiveReady);
      bindImageWithFallback(this.elPassiveImg, getPassiveIconCandidates(hero, snap.passiveReady));
    }

    // Minimap update throttled cleanly with Fog of War, Jungle/Dragon/Baron icons, Pings & Camera box!
    if (!this.minimapCollapsed) {
      c.minimapTick = (c.minimapTick + 1) % 2;
      if (c.minimapTick === 1) {
        this.minimap.render(
          snap.theme,
          snap.minimapUnits,
          snap.laneGuideWaypoints,
          snap.visionSources,
          snap.minimapPings,
          snap.cameraFocus,
        );
      }
    }

    // Warding Totem (饰品眼) & 5v5 Team Tactical Ping Bar (both Summoner's Rift only; hidden in 1v1 ARAM)
    const showWard = snap.theme === 'mid';
    this.elWardBtn.classList.toggle('hidden', !showWard);
    this.elPingBar.classList.toggle('hidden', !showWard);
    if (showWard) {
      this.elWardBtn.classList.toggle('disabled', snap.wardCharges <= 0);
      const chStr = String(snap.wardCharges);
      if (this.elWardCharges.textContent !== chStr) this.elWardCharges.textContent = chStr;
      if (snap.wardCharges <= 0 && snap.wardCooldownRemaining > 0.1) {
        this.elWardCdMask.classList.remove('hidden');
        const cdStr = String(Math.ceil(snap.wardCooldownRemaining));
        if (this.elWardCdMask.textContent !== cdStr) this.elWardCdMask.textContent = cdStr;
      } else if (!this.elWardCdMask.classList.contains('hidden')) {
        this.elWardCdMask.classList.add('hidden');
      }
    }

    // Compact Active Jungle Buff / Stealth Brush / Dragon Stack Strip (with Riot official circular icons!)
    const buffKey = `${snap.inStealthBrush ? 1 : 0}|${snap.hasRedBuff ? 1 : 0}|${snap.hasBlueBuff ? 1 : 0}|${snap.hasBaronBuff ? 1 : 0}|${snap.blueDragons}`;
    if (buffKey !== (c as unknown as { buffKey?: string }).buffKey) {
      (c as unknown as { buffKey?: string }).buffKey = buffKey;
      const pills: string[] = [];
      if (snap.inStealthBrush) {
        pills.push('<span class="buff-pill brush"><img src="./assets/world/map/sr_brush_tuft.webp" alt="" />草丛隐匿</span>');
      }
      if (snap.hasRedBuff) {
        pills.push('<span class="buff-pill red"><img src="./assets/ui/buffs/red.png" alt="" />红Buff</span>');
      }
      if (snap.hasBlueBuff) {
        pills.push('<span class="buff-pill blue"><img src="./assets/ui/buffs/blue.png" alt="" />蓝Buff</span>');
      }
      if (snap.hasBaronBuff) {
        pills.push('<span class="buff-pill baron"><img src="./assets/ui/buffs/baron.png" alt="" />男爵之手</span>');
      }
      if (snap.blueDragons > 0) {
        pills.push(`<span class="buff-pill dragon"><img src="./assets/ui/buffs/dragon.png" alt="" />亚龙×${snap.blueDragons}</span>`);
      }
      this.elBuffStrip.innerHTML = pills.join('');
    }

    // Lane guidance HUD pill while marching from Fountain to assigned lane or Jungle
    const guideText = snap.laneGuideActive
      ? snap.playerRole === 'roam'
        ? '➤ 前往【野区】刷蓝/红 Buff 控龙 · 已为你装备惩戒（泉水加速中）'
        : `➤ 前往【${ROLE_META[snap.playerRole]?.label ?? LANE_LABELS[snap.playerLane].name}】对线 · 跟随地面金色箭头指引（泉水加速中）`
      : '';
    if (this.elLaneGuide.textContent !== guideText) {
      this.elLaneGuide.textContent = guideText;
      this.elLaneGuide.classList.toggle('hidden', !snap.laneGuideActive);
    }

    // Live 5v5 K/D/A Scoreboard Modal (only updated when opened)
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
      this.elCs.textContent = `${snap.cs}兵`;
    }
    if (snap.gold !== c.gold) {
      c.gold = snap.gold;
      this.elShopGoldTag.textContent = `${snap.gold}G`;
    }

    // Shop button fountain glow + Wild Rift top-left 1-tap Quick-Buy Recommended Items!
    const affordableQuickIds = snap.canUseShop
      ? snap.recommendedItemIds.filter((id) => {
          const it = ITEM_BY_ID.get(id);
          if (!it) return false;
          const plan = resolveItemPurchase(it, snap.ownedItemIds);
          return snap.gold >= plan.effectiveCost && plan.finalSlotCount <= 6;
        })
      : [];

    const canBuyGlow = snap.canUseShop && affordableQuickIds.length > 0;
    if (canBuyGlow !== c.canShop) {
      c.canShop = canBuyGlow;
      this.elShopBtn.classList.toggle('can-buy', canBuyGlow);
    }
    this.elShopBtn.classList.toggle('outside-fountain', !snap.canUseShop);

    const qbKey = `${snap.canUseShop}|${affordableQuickIds.join(',')}|${snap.ownedItemIds.join(',')}`;
    if (qbKey !== c.quickBuyKey) {
      c.quickBuyKey = qbKey;
      this.elQuickBuyWrap.innerHTML = '';
      for (const id of affordableQuickIds) {
        const it = ITEM_BY_ID.get(id);
        if (!it) continue;
        const plan = resolveItemPurchase(it, snap.ownedItemIds);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'quick-buy-pill';
        btn.title = `一键${plan.consumedIndices.length > 0 ? '合成' : '购买'} ${it.name} (${plan.effectiveCost}G)`;
        btn.innerHTML = `
          <img src="${it.localIconPath}" alt="${it.name}" />
          <div class="qb-meta">
            <b>${it.name}</b>
            <small>${plan.effectiveCost}G</small>
          </div>
        `;
        btn.addEventListener('click', () => this.callbacks.onBuyItem(it));
        this.elQuickBuyWrap.appendChild(btn);
      }
    }

    // Refresh open Shop Drawer whenever gold, fountain state, or owned items change
    if (this.shopOpen) {
      const sKey = `${snap.canUseShop}|${Math.floor(snap.gold / 25)}|${snap.ownedItemIds.join(',')}|${this.shopCategory}`;
      if (sKey !== c.shopKey) {
        c.shopKey = sKey;
        this.renderShopDrawer(snap);
      }
    }

    // Wild Rift Enemy Champion Portrait Lock Column
    const pKey = snap.nearbyEnemyPortraits
      .map((p) => `${p.uid}:${Math.round(p.hpRatio * 20)}:${p.locked ? 1 : 0}`)
      .join('|');
    if (pKey !== c.portraitKey) {
      c.portraitKey = pKey;
      this.elPortraitLocks.innerHTML = '';
      for (const ep of snap.nearbyEnemyPortraits) {
        const cfg = getHeroConfig(ep.heroId);
        const avatarSrc = getHeroAvatarCandidates(cfg)[0] ?? cfg.avatarPath;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `portrait-lock-btn ${ep.locked ? 'locked' : ''}`;
        btn.title = `${ep.locked ? '取消锁定' : '锁定攻击'} ${ep.name}`;
        btn.innerHTML = `
          <img src="${avatarSrc}" alt="${ep.name}" />
          <span class="portrait-hp-track"><i style="width:${(ep.hpRatio * 100).toFixed(0)}%"></i></span>
          ${ep.locked ? '<em class="portrait-lock-tag">锁定</em>' : ''}
        `;
        btn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          this.callbacks.onToggleTargetLock(ep.uid);
        });
        this.elPortraitLocks.appendChild(btn);
      }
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
      this.elVitalStats.innerHTML = `
        <span class="vital-stat-chip" title="攻击力"><img src="./assets/ui/stats/ad.png" alt="AD" />${snap.ad}</span>
        <span class="vital-stat-chip" title="法术强度"><img src="./assets/ui/stats/ap.png" alt="AP" />${snap.ap}</span>
        <span class="vital-stat-chip" title="护甲"><img src="./assets/ui/stats/armor.png" alt="甲" />${snap.armor}</span>
      `;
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

    // Skills (authentic Wild Rift Rank-0 locked state, rank pips, & pulsing official Riot upgrade button!)
    for (const slot of ['Q', 'W', 'E', 'R'] as SkillSlot[]) {
      const st = snap.skills[slot];
      const ui = this.skillButtons[slot];
      const unlearned = st.rank <= 0;
      ui.btn.classList.toggle('unlearned', unlearned);
      ui.btn.classList.toggle('recast', st.recastActive);
      ui.btn.classList.toggle('disabled', unlearned || (!st.canCast && !st.isPassive));

      if (ui.lastRank !== st.rank) {
        ui.lastRank = st.rank;
        const maxDots = slot === 'R' ? 3 : 4;
        ui.rankRow.innerHTML = Array.from(
          { length: maxDots },
          (_, i) => `<i class="skill-rank-dot ${i < st.rank ? 'filled' : ''}"></i>`,
        ).join('');
      }

      const desiredIconKey = st.dynamicIconPath ?? 'base';
      if (ui.lastIconKey !== desiredIconKey) {
        ui.lastIconKey = desiredIconKey;
        if (st.dynamicIconPath) {
          bindImageWithFallback(ui.icon, [st.dynamicIconPath, ...getSkillIconCandidates(hero, slot)]);
        } else {
          bindImageWithFallback(ui.icon, getSkillIconCandidates(hero, slot));
        }
      }

      if (unlearned) {
        ui.cdMask.classList.remove('hidden');
        const lockLabel = slot === 'R' ? 'Lv.5' : '未学';
        if (ui.cdMask.textContent !== lockLabel) ui.cdMask.textContent = lockLabel;
      } else if (st.cooldownRemaining > 0.05) {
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
      if (tag && !unlearned) {
        ui.stackBadge.classList.remove('hidden');
        if (ui.stackBadge.textContent !== tag) ui.stackBadge.textContent = tag;
      } else if (!ui.stackBadge.classList.contains('hidden')) {
        ui.stackBadge.classList.add('hidden');
      }

      const costStr = !unlearned && st.cost > 0 ? String(st.cost) : st.isPassive ? '被动' : '';
      if (ui.costBadge.textContent !== costStr) ui.costBadge.textContent = costStr;
      ui.lvlBtn.classList.toggle('hidden', !st.canLevelUp);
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
          <span class="sb-role" title="${role?.label ?? '中路'}"><img src="${role?.iconPath ?? './assets/ui/lobby/pos_middle.png'}" alt="${role?.short ?? '中'}" /></span>
          <img class="sb-avatar" src="${avatarSrc}" alt="${cfg.name}" />
          <div class="sb-names">
            <b>${cfg.name}${entry.isPlayer ? ' (你)' : ''}</b>
            <small>Lv.${entry.level} · ${entry.displayName}</small>
          </div>
          <span class="sb-kda" title="击杀/阵亡/助攻">${entry.kills}/${entry.deaths}/${entry.assists}</span>
          <span class="sb-cs">${entry.cs}兵</span>
          <span class="sb-gold">${entry.gold}G</span>
        </div>`;
    };

    this.elScoreboardModal.innerHTML = `
      <div class="sb-header">
        <span class="sb-team-title blue">蓝方我队 (${snap.blueKills})</span>
        <span class="sb-vs">5V5 实时战绩 (K/D/A)</span>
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

  public showAnnouncement(text: string, tone: 'gold' | 'blue' | 'red' = 'gold', iconPath?: string): void {
    if (iconPath) {
      this.elAnnouncer.innerHTML = `<img class="hud-announcer-icon" src="${iconPath}" alt="" /><span>${text}</span>`;
    } else {
      this.elAnnouncer.textContent = text;
    }
    this.elAnnouncer.className = `hud-announcer show ${tone}`;
    if (this.announceTimer !== null) window.clearTimeout(this.announceTimer);
    this.announceTimer = window.setTimeout(() => {
      this.elAnnouncer.classList.remove('show');
    }, 3400);
  }

  public showMatchEnd(winner: Team, snap: HudSnapshot): void {
    const isWin = winner === 'blue';
    const isFullRift = snap.theme === 'mid';
    const bannerSrc = isWin ? './assets/ui/eog/victory_banner.png' : './assets/ui/eog/defeat_banner.png';
    this.elMatchEnd.classList.remove('hidden');
    this.elMatchEnd.innerHTML = `
      <div class="match-end-card ${isWin ? 'victory' : 'defeat'} hud-interactive">
        <div class="eog-banner-wrap">
          <img class="eog-helmet-crest" src="./assets/ui/eog/helmet_emblem.png" alt="" />
          <img class="eog-banner-img" src="${bannerSrc}" alt="${isWin ? 'VICTORY' : 'DEFEAT'}" />
          <h2 class="eog-banner-title">${isWin ? 'VICTORY · 胜利' : 'DEFEAT · 失败'}</h2>
        </div>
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
          <div>个人 KDA<strong>${snap.playerKills}/${snap.playerDeaths}/${snap.playerAssists}</strong></div>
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
