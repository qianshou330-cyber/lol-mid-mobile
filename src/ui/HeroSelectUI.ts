import {
  bindImageWithFallback,
  getHeroAvatarCandidates,
  getHeroSplashCandidates,
  getSkillIconCandidates,
  getSummonerIconCandidates,
  prefetchChampionMeta,
} from '../assets/AssetManager';
import { audioManager } from '../assets/AudioManager';
import { AI_BOT_NAMES, LANE_LABELS, ROLE_META } from '../config/riftMap';
import { HERO_LIST, getHeroConfig } from '../heroes/heroRegistry';
import type { HeroId, SkillSlot } from '../types/hero';
import type { LaneId, MapTheme, QualityLevel, RoleSlotId, SecondarySummonerId, TeamRosterSlot } from '../types/game';

export interface HeroSelectStartPayload {
  playerHeroId: HeroId;
  enemyHeroId: HeroId;
  playerSkinId?: string;
  playerLane: LaneId;
  secondarySummoner: SecondarySummonerId;
  mapTheme: MapTheme;
  quality: QualityLevel;
  roster: TeamRosterSlot[];
}

type LobbyPhase = 'lobby' | 'matching' | 'match_found' | 'draft';

const ALL_ROLES: RoleSlotId[] = ['top', 'roam', 'mid', 'bot_adc', 'bot_sup'];

const LANE_TO_PLAYER_ROLE: Record<LaneId, RoleSlotId> = {
  top: 'top',
  mid: 'mid',
  bot: 'bot_adc',
};

export class HeroSelectUI {
  private readonly container: HTMLElement;
  private readonly onEnterRift: (payload: HeroSelectStartPayload) => void;

  private phase: LobbyPhase = 'lobby';
  private mapTheme: MapTheme = 'mid';
  private quality: QualityLevel;
  private preferredLane: LaneId = 'mid';
  private playerHeroId: HeroId = 'yasuo';
  private enemyHeroId: HeroId = 'zed';
  private playerSkinId = 'classic';
  private secondarySummoner: SecondarySummonerId = 'ignite';
  private summonerManuallyPicked = false;

  private roster: TeamRosterSlot[] = [];
  private matchFoundCount = 1;
  private queueTimer: number | null = null;
  private autoAcceptTimer: number | null = null;

  constructor(
    container: HTMLElement,
    initialQuality: QualityLevel,
    onEnterRift: (payload: HeroSelectStartPayload) => void,
  ) {
    this.container = container;
    this.quality = initialQuality;
    this.onEnterRift = onEnterRift;
    this.rebuildRoster();
    this.render();
  }

  public show(): void {
    this.clearTimers();
    this.phase = 'lobby';
    this.container.classList.remove('hidden');
    this.rebuildRoster();
    this.render();
  }

  public hide(): void {
    this.clearTimers();
    this.container.classList.add('hidden');
  }

  private clearTimers(): void {
    if (this.queueTimer !== null) {
      window.clearInterval(this.queueTimer);
      this.queueTimer = null;
    }
    if (this.autoAcceptTimer !== null) {
      window.clearTimeout(this.autoAcceptTimer);
      this.autoAcceptTimer = null;
    }
  }

  /**
   * Auto-fills 4 Blue AI teammates + 5 Red AI opponents with zero duplicate champions
   * across all 10 official heroes and balanced Top / Roam / Mid / Bot ADC / Bot Sup lanes!
   */
  private rebuildRoster(): void {
    if (this.mapTheme === 'aram') {
      const oppId: HeroId = this.enemyHeroId === this.playerHeroId ? (this.playerHeroId === 'zed' ? 'yasuo' : 'zed') : this.enemyHeroId;
      this.enemyHeroId = oppId;
      this.roster = [
        {
          uid: 'hero_blue_0',
          displayName: '你',
          team: 'blue',
          role: 'mid',
          lane: 'mid',
          heroId: this.playerHeroId,
          isHuman: true,
          skinId: this.playerSkinId,
          secondarySummoner: this.secondarySummoner,
        },
        {
          uid: 'hero_red_0',
          displayName: AI_BOT_NAMES[0],
          team: 'red',
          role: 'mid',
          lane: 'mid',
          heroId: oppId,
          isHuman: false,
          secondarySummoner: 'ignite',
        },
      ];
      return;
    }

    const playerRole = LANE_TO_PLAYER_ROLE[this.preferredLane];
    const used = new Set<HeroId>([this.playerHeroId]);
    const allHeroIds = HERO_LIST.map((h) => h.id);

    const pickUnusedForRole = (role: RoleSlotId): HeroId => {
      for (const rec of ROLE_META[role].recommendedHeroes) {
        if (!used.has(rec)) {
          used.add(rec);
          return rec;
        }
      }
      for (const hid of allHeroIds) {
        if (!used.has(hid)) {
          used.add(hid);
          return hid;
        }
      }
      return allHeroIds[0];
    };

    const nextRoster: TeamRosterSlot[] = [];
    let botNameIdx = 0;

    // Blue Team (5): Human player in chosen lane + 4 AI teammates auto-filling the other 4 roles
    let blueSeq = 1;
    for (const role of ALL_ROLES) {
      const meta = ROLE_META[role];
      if (role === playerRole) {
        nextRoster.push({
          uid: 'hero_blue_0',
          displayName: '你',
          team: 'blue',
          role,
          lane: this.preferredLane,
          heroId: this.playerHeroId,
          isHuman: true,
          skinId: this.playerSkinId,
          secondarySummoner: this.secondarySummoner,
        });
      } else {
        nextRoster.push({
          uid: `hero_blue_${blueSeq++}`,
          displayName: AI_BOT_NAMES[botNameIdx++ % AI_BOT_NAMES.length],
          team: 'blue',
          role,
          lane: meta.lane,
          heroId: pickUnusedForRole(role),
          isHuman: false,
          secondarySummoner: meta.defaultSummoner,
        });
      }
    }

    // Red Team (5): 5 AI opponents auto-filling all 5 roles with remaining unique champions!
    let redSeq = 0;
    for (const role of ALL_ROLES) {
      const meta = ROLE_META[role];
      const hid = pickUnusedForRole(role);
      nextRoster.push({
        uid: `hero_red_${redSeq++}`,
        displayName: AI_BOT_NAMES[botNameIdx++ % AI_BOT_NAMES.length],
        team: 'red',
        role,
        lane: meta.lane,
        heroId: hid,
        isHuman: false,
        secondarySummoner: meta.defaultSummoner,
      });
    }

    this.roster = nextRoster;
    const laneOpponent = nextRoster.find((r) => r.team === 'red' && r.lane === this.preferredLane);
    this.enemyHeroId = laneOpponent?.heroId ?? nextRoster.find((r) => r.team === 'red')!.heroId;
  }

  private switchPlayerLane(lane: LaneId): void {
    this.preferredLane = lane;
    const role = LANE_TO_PLAYER_ROLE[lane];
    if (!this.summonerManuallyPicked) {
      this.secondarySummoner = ROLE_META[role].defaultSummoner;
    }
    // Auto-select a fitting recommended hero for that lane when changing lane in lobby
    if (this.phase === 'lobby') {
      const rec = ROLE_META[role].recommendedHeroes[0];
      if (rec) {
        this.playerHeroId = rec;
        this.playerSkinId = getHeroConfig(rec).skins?.[0]?.id ?? 'classic';
      }
    }
    this.rebuildRoster();
  }

  private startMatchmaking(): void {
    audioManager.unlock();
    audioManager.playSfx('ui_click');
    this.clearTimers();
    this.phase = 'matching';
    this.matchFoundCount = 1;
    const targetPlayers = this.mapTheme === 'aram' ? 2 : 10;
    this.render();

    this.queueTimer = window.setInterval(() => {
      this.matchFoundCount = Math.min(targetPlayers, this.matchFoundCount + (this.mapTheme === 'aram' ? 1 : 2));
      const countEl = this.container.querySelector('#queue-count-text');
      const pips = this.container.querySelectorAll('.queue-pip');
      if (countEl) countEl.textContent = `${this.matchFoundCount} / ${targetPlayers}`;
      pips.forEach((pip, idx) => {
        pip.classList.toggle('filled', idx < this.matchFoundCount);
      });

      if (this.matchFoundCount >= targetPlayers) {
        this.clearTimers();
        this.phase = 'match_found';
        audioManager.playSfx('match_found');
        this.rebuildRoster();
        this.render();
      }
    }, 240);
  }

  private enterDraftPhase(): void {
    this.clearTimers();
    audioManager.playSfx('match_accept');
    this.phase = 'draft';
    this.rebuildRoster();
    this.render();
  }

  private render(): void {
    if (this.phase === 'draft') {
      this.renderDraftScreen();
    } else {
      this.renderLobbyScreen();
    }
  }

  private renderLobbyScreen(): void {
    const isFullRift = this.mapTheme === 'mid';
    const targetPlayers = isFullRift ? 10 : 2;
    const blueSlots = isFullRift
      ? ALL_ROLES.map((role) => {
          const isMe = role === LANE_TO_PLAYER_ROLE[this.preferredLane];
          return {
            roleLabel: ROLE_META[role].label,
            short: ROLE_META[role].short,
            name: isMe ? '你 (房主)' : 'AI 队友 · 匹配自动补齐',
            isMe,
          };
        })
      : [{ roleLabel: '单挑', short: '中', name: '你 (房主)', isMe: true }];

    this.container.innerHTML = `
      <header class="select-header">
        <div class="select-brand">
          <h1>${isFullRift ? '召唤师峡谷 · 5V5 三路推塔' : '嚎哭深渊 · 极地大乱斗'}</h1>
          <span>匹配大厅 · 自动补齐 AI 队友与对手 · 全官方 3D 英雄与原版血条</span>
        </div>
        <div class="select-controls-top">
          <div class="select-pill-group" id="map-theme-group" title="切换对战模式">
            <button type="button" class="select-pill ${isFullRift ? 'active' : ''}" data-theme="mid">5V5 三路峡谷</button>
            <button type="button" class="select-pill ${!isFullRift ? 'active' : ''}" data-theme="aram">极地大乱斗</button>
          </div>
          <div class="select-pill-group" id="init-quality-group" title="画质档位">
            <button type="button" class="select-pill ${this.quality === 'low' ? 'active' : ''}" data-q="low">低画质</button>
            <button type="button" class="select-pill ${this.quality === 'medium' ? 'active' : ''}" data-q="medium">中画质</button>
            <button type="button" class="select-pill ${this.quality === 'high' ? 'active' : ''}" data-q="high">高画质</button>
          </div>
        </div>
      </header>

      <div class="lobby-body">
        <section class="lobby-room-card">
          <div class="lobby-section-title">
            <span>${isFullRift ? '5V5 匹配房间 · 自动补齐 4 名 AI 队友 + 5 名 AI 对手' : '1V1 匹配房间 · 自动匹配 AI 对手'}</span>
            <span class="lobby-mode-tag">${isFullRift ? '上 / 中 / 下 三路推水晶' : '单路对决'}</span>
          </div>
          <div class="lobby-map-preview">
            <img src="${isFullRift ? './assets/world/map/sr_minimap.webp' : './assets/world/map/aram_minimap.webp'}" alt="map" />
            <div class="lobby-party-list">
              ${blueSlots
                .map(
                  (s) => `
                <div class="lobby-party-slot ${s.isMe ? 'me' : 'ai'}">
                  <span class="lobby-role-badge">${s.short}</span>
                  <div class="lobby-slot-info">
                    <b>${s.name}</b>
                    <small>${s.roleLabel} · ${s.isMe ? '已准备' : '开局自动补位'}</small>
                  </div>
                  <span class="lobby-slot-status">${s.isMe ? '✔ 房主' : 'AI'}</span>
                </div>`,
                )
                .join('')}
            </div>
          </div>
        </section>

        <aside class="lobby-action-panel">
          ${
            isFullRift
              ? `
            <div class="lobby-section-title">
              <span>选择首选分路（进入选人后仍可随时切换）</span>
            </div>
            <div class="lane-picker-grid">
              ${(['top', 'mid', 'bot'] as LaneId[])
                .map((lane) => {
                  const info = LANE_LABELS[lane];
                  const active = this.preferredLane === lane;
                  return `
                    <button type="button" class="lane-pick-card ${active ? 'active' : ''}" data-lane="${lane}">
                      <span class="lane-dot" style="background:${info.badgeColor}"></span>
                      <div class="lane-pick-text">
                        <strong>${info.name}</strong>
                        <small>${info.desc}</small>
                      </div>
                      <span class="lane-check">${active ? '✓' : ''}</span>
                    </button>`;
                })
                .join('')}
            </div>`
              : `<div class="lobby-aram-note">嚎哭深渊单路极速对抗，匹配成功后自由选择英雄出战。</div>`
          }

          <div class="lobby-cta-wrap">
            <button id="btn-find-match" type="button" class="hex-btn primary lobby-find-btn">
              <img class="lobby-cta-icon" src="./assets/ui/skills/attack.png" alt="" />
              <span>开始匹配对局</span>
            </button>
            <button id="btn-direct-draft" type="button" class="hex-btn ghost lobby-skip-btn">
              快速选人
            </button>
          </div>
        </aside>
      </div>

      ${
        this.phase === 'matching' || this.phase === 'match_found'
          ? `
        <div class="match-queue-overlay">
          <div class="match-queue-card ${this.phase === 'match_found' ? 'found' : ''}">
            <div class="match-queue-emblem">
              <img class="match-emblem-icon" src="${this.phase === 'match_found' ? './assets/ui/skills/attack.png' : './assets/ui/minimap/nexus.png'}" alt="" />
            </div>
            <h2>${this.phase === 'match_found' ? '匹配成功！全员已就位' : '正在匹配队友与对手...'}</h2>
            <p class="queue-sub">
              ${
                this.phase === 'match_found'
                  ? isFullRift
                    ? `已为你锁定【${LANE_LABELS[this.preferredLane].name}】，自动补齐 4 名 AI 队友与 5 名 AI 对手`
                    : '已为你匹配强力 AI 对手，点击接受进入选人'
                  : '自动补齐各分路 AI 召唤师，正在进入选人房间'
              }
            </p>
            <div class="queue-pips">
              ${Array.from(
                { length: targetPlayers },
                (_, i) => `<span class="queue-pip ${i < this.matchFoundCount ? 'filled' : ''}"></span>`,
              ).join('')}
            </div>
            <div id="queue-count-text" class="queue-count-text">${this.matchFoundCount} / ${targetPlayers}</div>
            <div class="queue-actions">
              ${
                this.phase === 'match_found'
                  ? `<button id="btn-accept-match" type="button" class="hex-btn primary accept-btn">接受对局 · 进入选人</button>`
                  : `<button id="btn-cancel-queue" type="button" class="hex-btn ghost">取消匹配</button>`
              }
            </div>
          </div>
        </div>`
          : ''
      }
    `;

    // Bind Lobby events
    this.container.querySelectorAll('#map-theme-group .select-pill').forEach((el) => {
      el.addEventListener('click', () => {
        this.mapTheme = (el as HTMLElement).dataset.theme as MapTheme;
        audioManager.playSfx('ui_click');
        this.rebuildRoster();
        this.render();
      });
    });

    this.container.querySelectorAll('#init-quality-group .select-pill').forEach((el) => {
      el.addEventListener('click', () => {
        this.quality = (el as HTMLElement).dataset.q as QualityLevel;
        audioManager.playSfx('ui_click');
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('.lane-pick-card[data-lane]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioManager.playSfx('ui_click');
        this.switchPlayerLane(btn.dataset.lane as LaneId);
        this.render();
      });
    });

    this.container.querySelector('#btn-find-match')?.addEventListener('click', () => {
      this.startMatchmaking();
    });
    this.container.querySelector('#btn-direct-draft')?.addEventListener('click', () => {
      audioManager.unlock();
      this.enterDraftPhase();
    });
    this.container.querySelector('#btn-accept-match')?.addEventListener('click', () => {
      this.enterDraftPhase();
    });
    this.container.querySelector('#btn-cancel-queue')?.addEventListener('click', () => {
      this.clearTimers();
      this.phase = 'lobby';
      audioManager.playSfx('ui_cancel');
      this.render();
    });
  }

  private renderDraftScreen(): void {
    const hero = getHeroConfig(this.playerHeroId);
    prefetchChampionMeta(hero);
    const isFullRift = this.mapTheme === 'mid';
    const blues = this.roster.filter((r) => r.team === 'blue');
    const reds = this.roster.filter((r) => r.team === 'red');
    const playerRole = LANE_TO_PLAYER_ROLE[this.preferredLane];
    const recommendedSet = new Set(ROLE_META[playerRole].recommendedHeroes);

    const renderTeamSlot = (slot: TeamRosterSlot) => {
      const hCfg = getHeroConfig(slot.heroId);
      const roleInfo = ROLE_META[slot.role];
      const avatarSrc = getHeroAvatarCandidates(hCfg)[0] ?? hCfg.avatarPath;
      return `
        <div class="draft-slot ${slot.team} ${slot.isHuman ? 'human' : ''}">
          <span class="draft-role-pill">${roleInfo.short}</span>
          <img class="draft-slot-avatar" src="${avatarSrc}" alt="${hCfg.name}" />
          <div class="draft-slot-meta">
            <b>${hCfg.name}</b>
            <small>${slot.isHuman ? '你 · ' + roleInfo.label : slot.displayName + ' · ' + roleInfo.label}</small>
          </div>
        </div>`;
    };

    this.container.innerHTML = `
      <header class="select-header draft-header">
        <div class="select-brand">
          <h1>${isFullRift ? `选人阶段 · 5V5 三路对抗（当前分路：${LANE_LABELS[this.preferredLane].name}）` : '选人阶段 · 嚎哭深渊'}</h1>
          <span>点击切换分路与英雄 · 双方 10 英雄自动补齐不重复</span>
        </div>
        <div class="select-controls-top">
          ${
            isFullRift
              ? `
            <div class="select-pill-group" id="draft-lane-group" title="切换你的分路">
              ${(['top', 'mid', 'bot'] as LaneId[])
                .map(
                  (l) =>
                    `<button type="button" class="select-pill ${this.preferredLane === l ? 'active' : ''}" data-lane="${l}">${LANE_LABELS[l].name}</button>`,
                )
                .join('')}
            </div>`
              : ''
          }
          <button id="btn-back-lobby" type="button" class="select-pill">↩ 返回大厅</button>
        </div>
      </header>

      <div class="draft-body ${isFullRift ? 'five-v-five' : 'one-v-one'}">
        <aside class="draft-team-col blue">
          <div class="draft-col-title blue">我方蓝队 (${blues.length})</div>
          <div class="draft-slot-list">${blues.map(renderTeamSlot).join('')}</div>
        </aside>

        <main class="draft-center-col">
          <div class="hero-grid draft-grid" id="hero-grid"></div>

          <div class="draft-bottom-bar">
            <div class="draft-hero-brief">
              <img id="detail-avatar" class="draft-brief-avatar" alt="${hero.name}" />
              <div class="draft-brief-info">
                <div class="draft-brief-name">
                  <strong>${hero.name}</strong>
                  <span>${hero.title} · ${hero.role}</span>
                </div>
                <div class="draft-skill-strip" id="detail-skills-list"></div>
              </div>
            </div>

            <div class="draft-controls-right">
              <div class="summoner-picker" title="召唤师技能（闪现 + 引燃/治疗/惩戒）">
                <span class="sum-chip fixed" title="闪现 (F)">
                  <img id="pick-flash-img" alt="闪现" />
                  <b>闪现</b>
                </span>
                <button type="button" class="sum-chip ${this.secondarySummoner === 'ignite' ? 'active' : ''}" data-sum="ignite">
                  <img id="pick-ignite-img" alt="引燃" />
                  <b>引燃</b>
                </button>
                <button type="button" class="sum-chip ${this.secondarySummoner === 'heal' ? 'active' : ''}" data-sum="heal">
                  <img id="pick-heal-img" alt="治疗" />
                  <b>治疗</b>
                </button>
                <button type="button" class="sum-chip ${this.secondarySummoner === 'smite' ? 'active' : ''}" data-sum="smite" title="惩戒：打野/控龙核心技能">
                  <img id="pick-smite-img" alt="惩戒" />
                  <b>惩戒</b>
                </button>
              </div>
              ${
                hero.skins && hero.skins.length > 1
                  ? `<select id="skin-select" title="皮肤模型">
                      ${hero.skins
                        .map(
                          (sk) =>
                            `<option value="${sk.id}" ${sk.id === this.playerSkinId ? 'selected' : ''}>${sk.name}</option>`,
                        )
                        .join('')}
                    </select>`
                  : ''
              }
              <button id="btn-enter-rift" type="button" class="hex-btn primary draft-lock-btn">
                锁定英雄 · 进入峡谷
              </button>
            </div>
          </div>
        </main>

        <aside class="draft-team-col red">
          <div class="draft-col-title red">敌方红队 (${reds.length})</div>
          <div class="draft-slot-list">${reds.map(renderTeamSlot).join('')}</div>
        </aside>
      </div>
    `;

    // Bind Summoner Spell icons
    bindImageWithFallback(this.container.querySelector('#pick-flash-img') as HTMLImageElement, getSummonerIconCandidates('flash'));
    bindImageWithFallback(this.container.querySelector('#pick-ignite-img') as HTMLImageElement, getSummonerIconCandidates('ignite'));
    bindImageWithFallback(this.container.querySelector('#pick-heal-img') as HTMLImageElement, getSummonerIconCandidates('heal'));
    bindImageWithFallback(this.container.querySelector('#pick-smite-img') as HTMLImageElement, getSummonerIconCandidates('smite'));

    this.container.querySelectorAll<HTMLButtonElement>('.sum-chip[data-sum]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.secondarySummoner = btn.dataset.sum as SecondarySummonerId;
        this.summonerManuallyPicked = true;
        audioManager.playSfx('ui_click');
        this.rebuildRoster();
        this.render();
      });
    });

    // Bind Hero Grid
    const grid = this.container.querySelector('#hero-grid')!;
    const allyHeroSet = new Set(blues.filter((b) => !b.isHuman).map((b) => b.heroId));
    const enemyHeroSet = new Set(reds.map((r) => r.heroId));

    for (const h of HERO_LIST) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hero-card';
      if (h.id === this.playerHeroId) btn.classList.add('selected-player');
      else if (allyHeroSet.has(h.id)) btn.classList.add('selected-ally');
      else if (enemyHeroSet.has(h.id)) btn.classList.add('selected-enemy');
      if (isFullRift && recommendedSet.has(h.id)) btn.classList.add('lane-rec');

      const img = document.createElement('img');
      img.className = 'hero-card-img';
      img.alt = h.name;
      bindImageWithFallback(img, getHeroSplashCandidates(h));

      const foot = document.createElement('div');
      foot.className = 'hero-card-foot';
      foot.innerHTML = `<span class="hero-card-name">${h.name}</span><span class="hero-card-role">${h.role}</span>`;

      btn.append(img, foot);

      if (h.id === this.playerHeroId) {
        const tag = document.createElement('span');
        tag.className = 'hero-pick-tag player';
        tag.textContent = '已选';
        btn.appendChild(tag);
      } else if (allyHeroSet.has(h.id)) {
        const tag = document.createElement('span');
        tag.className = 'hero-pick-tag ally';
        tag.textContent = '队友';
        btn.appendChild(tag);
      } else if (enemyHeroSet.has(h.id)) {
        const tag = document.createElement('span');
        tag.className = 'hero-pick-tag enemy';
        tag.textContent = '敌方';
        btn.appendChild(tag);
      }

      btn.addEventListener('click', () => {
        audioManager.unlock();
        this.playerHeroId = h.id;
        this.playerSkinId = h.skins?.[0]?.id ?? 'classic';
        if (!this.summonerManuallyPicked) {
          this.secondarySummoner = h.id === 'ezreal' || h.id === 'vayne' ? 'heal' : 'ignite';
        }
        audioManager.playChampionChooseVo(h);
        this.rebuildRoster();
        this.render();
      });

      grid.appendChild(btn);
    }

    // Bind selected hero avatar & 4 skill icons
    const detailAvatar = this.container.querySelector('#detail-avatar') as HTMLImageElement;
    bindImageWithFallback(detailAvatar, getHeroAvatarCandidates(hero));

    const skillsList = this.container.querySelector('#detail-skills-list')!;
    for (const slot of ['Q', 'W', 'E', 'R'] as SkillSlot[]) {
      const sk = hero.skills[slot];
      const chip = document.createElement('div');
      chip.className = 'draft-skill-chip';
      chip.title = `[${slot}] ${sk.name}：${sk.shortDesc}`;
      const icon = document.createElement('img');
      icon.alt = sk.name;
      bindImageWithFallback(icon, getSkillIconCandidates(hero, slot));
      const key = document.createElement('span');
      key.textContent = slot;
      chip.append(icon, key);
      skillsList.appendChild(chip);
    }

    // Bind Lane switch pills in draft
    this.container.querySelectorAll('#draft-lane-group .select-pill').forEach((el) => {
      el.addEventListener('click', () => {
        const lane = (el as HTMLElement).dataset.lane as LaneId;
        audioManager.playSfx('ui_click');
        this.switchPlayerLane(lane);
        this.render();
      });
    });

    this.container.querySelector('#btn-back-lobby')?.addEventListener('click', () => {
      audioManager.playSfx('ui_click');
      this.phase = 'lobby';
      this.render();
    });

    const skinSel = this.container.querySelector('#skin-select') as HTMLSelectElement | null;
    skinSel?.addEventListener('change', () => {
      this.playerSkinId = skinSel.value;
      this.rebuildRoster();
      audioManager.playSfx('ui_click');
    });

    this.container.querySelector('#btn-enter-rift')?.addEventListener('click', () => {
      audioManager.unlock();
      audioManager.playSfx('skill_ult');
      this.rebuildRoster();
      this.onEnterRift({
        playerHeroId: this.playerHeroId,
        enemyHeroId: this.enemyHeroId,
        playerSkinId: this.playerSkinId,
        playerLane: this.preferredLane,
        secondarySummoner: this.secondarySummoner,
        mapTheme: this.mapTheme,
        quality: this.quality,
        roster: this.roster.map((r) => ({ ...r })),
      });
    });
  }
}
