import {
  bindImageWithFallback,
  getHeroAvatarCandidates,
  getHeroSplashCandidates,
  getSkillIconCandidates,
  getSummonerIconCandidates,
  prefetchChampionMeta,
} from '../assets/AssetManager';
import { audioManager } from '../assets/AudioManager';
import { HERO_LIST, getHeroConfig } from '../heroes/heroRegistry';
import type { HeroId, SkillSlot } from '../types/hero';
import type { MapTheme, QualityLevel } from '../types/game';

export interface HeroSelectStartPayload {
  playerHeroId: HeroId;
  enemyHeroId: HeroId;
  playerSkinId?: string;
  secondarySummoner: 'ignite' | 'heal';
  mapTheme: MapTheme;
  quality: QualityLevel;
}

export class HeroSelectUI {
  private readonly container: HTMLElement;
  private readonly onEnterRift: (payload: HeroSelectStartPayload) => void;

  private playerHeroId: HeroId = 'yasuo';
  private enemyHeroId: HeroId = 'zed';
  private playerSkinId = 'classic';
  private secondarySummoner: 'ignite' | 'heal' = 'ignite';
  private summonerManuallyPicked = false;
  private mapTheme: MapTheme = 'mid';
  private quality: QualityLevel;

  constructor(
    container: HTMLElement,
    initialQuality: QualityLevel,
    onEnterRift: (payload: HeroSelectStartPayload) => void,
  ) {
    this.container = container;
    this.quality = initialQuality;
    this.onEnterRift = onEnterRift;
    this.render();
  }

  public show(): void {
    this.container.classList.remove('hidden');
    this.render();
  }

  public hide(): void {
    this.container.classList.add('hidden');
  }

  private render(): void {
    const hero = getHeroConfig(this.playerHeroId);
    prefetchChampionMeta(hero);

    this.container.innerHTML = `
      <header class="select-header">
        <div class="select-brand">
          <h1>峡谷中路单挑</h1>
          <span>10 英雄 3D 移动端原型 · 按需加载保护显存</span>
        </div>
        <div class="select-controls-top">
          <div class="select-pill-group" id="map-theme-group" title="切换地图主题（支持 .glb 替换）">
            <button type="button" class="select-pill ${this.mapTheme === 'mid' ? 'active' : ''}" data-theme="mid">中路峡谷</button>
            <button type="button" class="select-pill ${this.mapTheme === 'aram' ? 'active' : ''}" data-theme="aram">大乱斗</button>
          </div>
          <div class="select-pill-group" id="init-quality-group" title="初始画质档位">
            <button type="button" class="select-pill ${this.quality === 'low' ? 'active' : ''}" data-q="low">低画质</button>
            <button type="button" class="select-pill ${this.quality === 'medium' ? 'active' : ''}" data-q="medium">中画质</button>
            <button type="button" class="select-pill ${this.quality === 'high' ? 'active' : ''}" data-q="high">高画质</button>
          </div>
        </div>
      </header>

      <div class="select-body">
        <div class="hero-grid" id="hero-grid"></div>
        <aside class="hero-detail-panel">
          <div class="detail-top">
            <img id="detail-avatar" class="detail-avatar" alt="${hero.name}" />
            <div class="detail-title-col">
              <h2>${hero.name} <span>${hero.title} · ${hero.role}</span></h2>
              <p class="detail-passive"><strong>被动·${hero.passive.name}：</strong>${hero.passive.desc}</p>
            </div>
          </div>

          <div class="detail-skills-list" id="detail-skills-list"></div>

          <div class="detail-footer">
            <div class="detail-matchup-select">
              <div class="summoner-picker" title="选择召唤师技能（闪现 + 引燃/治疗）">
                <span class="sum-chip fixed" title="闪现 (F)">
                  <img id="pick-flash-img" alt="闪现" />
                  <b>闪现</b>
                </span>
                <button type="button" class="sum-chip ${this.secondarySummoner === 'ignite' ? 'active' : ''}" data-sum="ignite" title="引燃 (D) · 真实伤害+重伤">
                  <img id="pick-ignite-img" alt="引燃" />
                  <b>引燃</b>
                </button>
                <button type="button" class="sum-chip ${this.secondarySummoner === 'heal' ? 'active' : ''}" data-sum="heal" title="治疗术 (D) · 回血+爆发移速">
                  <img id="pick-heal-img" alt="治疗" />
                  <b>治疗</b>
                </button>
              </div>
              <select id="enemy-select" title="敌方AI对手">
                ${HERO_LIST.map(
                  (h) =>
                    `<option value="${h.id}" ${h.id === this.enemyHeroId ? 'selected' : ''}>对手: ${h.name}</option>`,
                ).join('')}
              </select>
              ${
                hero.skins && hero.skins.length > 1
                  ? `<select id="skin-select" title="皮肤模型插槽">
                      ${hero.skins
                        .map(
                          (sk) =>
                            `<option value="${sk.id}" ${sk.id === this.playerSkinId ? 'selected' : ''}>${sk.name}</option>`,
                        )
                        .join('')}
                    </select>`
                  : ''
              }
            </div>
            <button id="btn-enter-rift" type="button" class="hex-btn primary">进入峡谷</button>
          </div>
        </aside>
      </div>
    `;

    // Bind official Summoner Spell icons
    bindImageWithFallback(this.container.querySelector('#pick-flash-img') as HTMLImageElement, getSummonerIconCandidates('flash'));
    bindImageWithFallback(this.container.querySelector('#pick-ignite-img') as HTMLImageElement, getSummonerIconCandidates('ignite'));
    bindImageWithFallback(this.container.querySelector('#pick-heal-img') as HTMLImageElement, getSummonerIconCandidates('heal'));

    this.container.querySelectorAll<HTMLButtonElement>('.sum-chip[data-sum]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.secondarySummoner = btn.dataset.sum as 'ignite' | 'heal';
        this.summonerManuallyPicked = true;
        audioManager.playSfx('ui_click');
        this.render();
      });
    });

    // Bind hero grid
    const grid = this.container.querySelector('#hero-grid')!;
    for (const h of HERO_LIST) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hero-card';
      if (h.id === this.playerHeroId) btn.classList.add('selected-player');
      if (h.id === this.enemyHeroId) btn.classList.add('selected-enemy');

      const img = document.createElement('img');
      img.className = 'hero-card-img';
      img.alt = h.name;
      bindImageWithFallback(img, getHeroSplashCandidates(h));

      const foot = document.createElement('div');
      foot.className = 'hero-card-foot';
      foot.innerHTML = `<span class="hero-card-name">${h.name}</span><span class="hero-card-role">${h.role}</span>`;

      btn.appendChild(img);
      btn.appendChild(foot);

      if (h.id === this.playerHeroId) {
        const tag = document.createElement('span');
        tag.className = 'hero-pick-tag player';
        tag.textContent = '我方';
        btn.appendChild(tag);
      }
      if (h.id === this.enemyHeroId) {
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
        if (this.enemyHeroId === h.id) {
          this.enemyHeroId = h.id === 'zed' ? 'yasuo' : 'zed';
        }
        audioManager.playChampionChooseVo(h);
        this.render();
      });

      grid.appendChild(btn);
    }

    // Bind detail avatar & 4 skills
    const detailAvatar = this.container.querySelector('#detail-avatar') as HTMLImageElement;
    bindImageWithFallback(detailAvatar, getHeroAvatarCandidates(hero));

    const skillsList = this.container.querySelector('#detail-skills-list')!;
    for (const slot of ['Q', 'W', 'E', 'R'] as SkillSlot[]) {
      const sk = hero.skills[slot];
      const card = document.createElement('div');
      card.className = 'detail-skill-card';
      const icon = document.createElement('img');
      icon.alt = sk.name;
      bindImageWithFallback(icon, getSkillIconCandidates(hero, slot));
      const text = document.createElement('div');
      text.className = 'detail-skill-text';
      text.innerHTML = `<h4>[${slot}] ${sk.name}</h4><p>${sk.shortDesc}</p>`;
      card.appendChild(icon);
      card.appendChild(text);
      skillsList.appendChild(card);
    }

    // Bind top toggles
    this.container.querySelectorAll('#map-theme-group .select-pill').forEach((el) => {
      el.addEventListener('click', () => {
        this.mapTheme = (el as HTMLElement).dataset.theme as MapTheme;
        audioManager.playSfx('ui_click');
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

    const enemySel = this.container.querySelector('#enemy-select') as HTMLSelectElement | null;
    enemySel?.addEventListener('change', () => {
      this.enemyHeroId = enemySel.value as HeroId;
      audioManager.playSfx('ui_click');
      this.render();
    });

    const skinSel = this.container.querySelector('#skin-select') as HTMLSelectElement | null;
    skinSel?.addEventListener('change', () => {
      this.playerSkinId = skinSel.value;
      audioManager.playSfx('ui_click');
    });

    const enterBtn = this.container.querySelector('#btn-enter-rift');
    enterBtn?.addEventListener('click', () => {
      audioManager.unlock();
      audioManager.playSfx('skill_ult');
      this.onEnterRift({
        playerHeroId: this.playerHeroId,
        enemyHeroId: this.enemyHeroId,
        playerSkinId: this.playerSkinId,
        secondarySummoner: this.secondarySummoner,
        mapTheme: this.mapTheme,
        quality: this.quality,
      });
    });
  }
}
