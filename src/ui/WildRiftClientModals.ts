import type { OnlineStatusId, PlayerProfile, SavedFriendRecord } from '../config/playerProfile';
import type { RoleSlotId } from '../types/game';
import type { HeroId } from '../types/hero';
import { HERO_REGISTRY, getHeroConfig } from '../heroes/heroRegistry';
import { generateQrCodeSvg } from './QrCodeGenerator';
import {
  HOLO_BARON_CREST_SVG,
  HOLO_DRAGON_CREST_SVG,
  getWildRiftRoleEmblemSvg,
} from './WildRiftRoleEmblems';

export const WR_ROLE_ICON_PATH: Record<RoleSlotId, string> = {
  top: './assets/ui/lobby/pos_top.png',
  roam: './assets/ui/lobby/pos_jungle.png',
  mid: './assets/ui/lobby/pos_middle.png',
  bot_adc: './assets/ui/lobby/pos_bottom.png',
  bot_sup: './assets/ui/lobby/pos_utility.png',
};

export const WR_ROLE_BLUE_ICON_PATH: Record<RoleSlotId, string> = {
  top: './assets/ui/lobby/pos_top_blue.png',
  roam: './assets/ui/lobby/pos_jungle_blue.png',
  mid: './assets/ui/lobby/pos_middle_blue.png',
  bot_adc: './assets/ui/lobby/pos_bottom_blue.png',
  bot_sup: './assets/ui/lobby/pos_utility_blue.png',
};

export const WR_ROLE_LABEL_CN: Record<RoleSlotId, { title: string; short: string; levelLabel: string; heroes: HeroId[] }> = {
  top: { title: '巴龙路', short: '巴龙路', levelLabel: '巴龙路等级1', heroes: ['garen', 'darius', 'malphite'] },
  mid: { title: '中路', short: '中路', levelLabel: '中路等级1', heroes: ['ahri', 'yasuo', 'zed'] },
  bot_adc: { title: '双人路', short: '双人路', levelLabel: '双人路等级1', heroes: ['jinx', 'ashe', 'caitlyn'] },
  bot_sup: { title: '辅助', short: '辅助', levelLabel: '辅助等级1', heroes: ['lux', 'blitzcrank', 'soraka'] },
  roam: { title: '打野', short: '打野', levelLabel: '打野等级1', heroes: ['lee_sin', 'amumu', 'khazix'] },
};

const SVG_AF_ADD_FRIEND = `<svg class="wr27-af-svg-add" viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="9.5" cy="7.5" r="3.6"/><path d="M3.2 19.2c.3-3.6 3.1-5.8 6.3-5.8s6 2.2 6.3 5.8H3.2z"/><path d="M18.2 10.2h-1.6v2.2h-2.2V14h2.2v2.2h1.6V14h2.2v-1.6h-2.2v-2.2z"/></svg>`;
const SVG_AF_COPY_ID = `<svg class="wr27-af-svg-copy" viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="6.5" y="2.8" width="9.8" height="11.4" rx="1.2"/><path d="M13.2 14.2v2a1.2 1.2 0 0 1-1.2 1.2H4.2A1.2 1.2 0 0 1 3 16.2V6.8a1.2 1.2 0 0 1 1.2-1.2h2.3" fill="currentColor" fill-opacity="0.16"/></svg>`;
const SVG_AF_SCOPE_GRID = `<svg class="wr27-af-svg-scope" viewBox="0 0 16 16" width="11" height="11" fill="currentColor" aria-hidden="true"><rect x="1.5" y="1.5" width="3.4" height="3.4" rx="0.6"/><rect x="6.3" y="1.5" width="3.4" height="3.4" rx="0.6"/><rect x="11.1" y="1.5" width="3.4" height="3.4" rx="0.6"/><rect x="1.5" y="6.3" width="3.4" height="3.4" rx="0.6"/><rect x="6.3" y="6.3" width="3.4" height="3.4" rx="0.6"/><rect x="11.1" y="6.3" width="3.4" height="3.4" rx="0.6"/><rect x="1.5" y="11.1" width="3.4" height="3.4" rx="0.6"/><rect x="6.3" y="11.1" width="3.4" height="3.4" rx="0.6"/><rect x="11.1" y="11.1" width="3.4" height="3.4" rx="0.6"/></svg>`;
const SVG_AF_THUMBS_UP = `<svg class="wr27-af-svg-thumb" viewBox="0 0 16 16" width="11" height="11" fill="currentColor" aria-hidden="true"><path d="M2 7.2h2.6V14H2V7.2zm12 .9c0-.8-.6-1.4-1.4-1.4H9.4l.5-2.6.1-.4c0-.3-.1-.6-.4-.8L8.8 2 5.4 5.4c-.3.3-.4.6-.4 1v6.2c0 .8.6 1.4 1.4 1.4h4.8c.6 0 1.1-.4 1.3-.9l1.4-3.4c.1-.2.1-.4.1-.6V8.1z"/></svg>`;
const SVG_AF_CHECK = `<svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 10.5l3.8 3.8L15.8 6.5"/></svg>`;

export const WR_SLEEPING_PORO_SVG = `
<svg class="wr27-poro-svg" viewBox="0 0 120 110" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <g stroke="rgba(162,178,204,0.46)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
    <path d="M72 22h16l-14 14h16" />
    <path d="M90 12h11l-10 10h11" stroke-width="2.4" />
    <path d="M26 56c-4-11 2-20 11-22 2-8 10-12 18-10 5-5 15-5 20 1 8-2 16 4 17 12 8 4 10 14 5 22 4 9 1 20-7 25-4 8-14 10-22 7-8 4-18 3-24-3-9 2-18-4-19-13-6-5-6-13 1-19Z" fill="rgba(148,163,184,0.06)"/>
    <path d="M35 38c-5-8-14-9-16-4-2 5 4 12 11 13" />
    <path d="M84 40c6-7 14-8 16-3 2 5-4 12-12 13" />
    <path d="M40 60c4 4 10 4 14 0" />
    <path d="M67 60c4 4 10 4 14 0" />
    <path d="M55 71c4 3 8 3 12 0" />
    <path d="M31 85h58" stroke-width="2.8" />
    <circle cx="43" cy="88" r="5" />
    <circle cx="77" cy="88" r="5" />
  </g>
</svg>`;

export const WR_BLUE_MOTE_SVG = `
<svg class="wr27-mote-svg" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <path d="M20 4L28 18L20 35L12 18L20 4Z" fill="url(#wrMoteG)" stroke="#7dd3fc" stroke-width="1.2"/>
  <path d="M9 17L15 28L11 33L5 21L9 17Z" fill="#0ea5e9" opacity="0.85"/>
  <path d="M31 17L25 28L29 33L35 21L31 17Z" fill="#38bdf8" opacity="0.85"/>
  <defs>
    <linearGradient id="wrMoteG" x1="20" y1="4" x2="20" y2="35" gradientUnits="userSpaceOnUse">
      <stop stop-color="#bae6fd"/>
      <stop offset="0.5" stop-color="#22d3ee"/>
      <stop offset="1" stop-color="#0284c7"/>
    </linearGradient>
  </defs>
</svg>`;

export interface RecommendedSummoner {
  id: string;
  name: string;
  tag: string;
  rank: string;
  avatarIdx: number;
  modeLabel: string;
}

export const RECOMMENDED_SUMMONERS_POOL: RecommendedSummoner[] = [
  { id: 'rec_1', name: 'PAKOORA', tag: '6182', rank: '黄金 II', avatarIdx: 1, modeLabel: '随机匹配' },
  { id: 'rec_2', name: 'Keito 月影', tag: '4029', rank: '青铜 I', avatarIdx: 2, modeLabel: '随机匹配' },
  { id: 'rec_3', name: 'gracee', tag: '9914', rank: '白银 III', avatarIdx: 3, modeLabel: '随机匹配' },
  { id: 'rec_4', name: 'Leona', tag: '7741', rank: '黄金 IV', avatarIdx: 4, modeLabel: '随机匹配' },
  { id: 'rec_5', name: 'yimengai', tag: '5510', rank: '白银 II', avatarIdx: 5, modeLabel: '随机匹配' },
  { id: 'rec_6', name: '风起长歌', tag: '2048', rank: '铂金 IV', avatarIdx: 0, modeLabel: '随机匹配' },
  { id: 'rec_7', name: '星辰大海', tag: '8821', rank: '翡翠 III', avatarIdx: 6, modeLabel: '排位开黑' },
  { id: 'rec_8', name: '影流之主', tag: '3307', rank: '钻石 IV', avatarIdx: 7, modeLabel: '中路绝活' },
  { id: 'rec_9', name: '峡谷小甜心', tag: '1984', rank: '黄金 I', avatarIdx: 8, modeLabel: '辅助连麦' },
];

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** 1. IMG_9433.PNG — Welcome Gift Full-Width Banner (S1 sharpened overhang & graffiti blend) */
export function buildWelcomeGiftBannerHtml(): string {
  return `
    <div class="wr27-welcome-backdrop" id="wr27-welcome-overlay">
      <div class="wr27-welcome-band">
        <div class="wr27-welcome-bg"></div>
        <div class="wr27-welcome-hero-wrap">
          <div class="wr27-jinx-graffiti" aria-hidden="true">
            <svg viewBox="0 0 280 104" xmlns="http://www.w3.org/2000/svg">
              <g transform="skewX(-14) rotate(-8 140 52)">
                <text x="20" y="78" font-family="'Arial Black',Impact,sans-serif" font-weight="900" font-size="78" letter-spacing="-5" fill="#22d3ee" dx="4" dy="5" opacity="0.86">JINX</text>
                <text x="20" y="78" font-family="'Arial Black',Impact,sans-serif" font-weight="900" font-size="78" letter-spacing="-5" fill="#f41c86" stroke="#ff6cc0" stroke-width="1.2">JINX</text>
              </g>
            </svg>
          </div>
          <img class="wr27-welcome-jinx-art" src="./assets/ui/splash/jinx.jpg" alt="金克丝" />
        </div>
        <div class="wr27-welcome-copy">
          <h2>金克丝</h2>
          <p>漂亮！你已获得奖励。选择一个喜欢的英雄作为欢迎礼吧！</p>
        </div>
      </div>
      <div class="wr27-welcome-footer">
        <button id="btn-wr27-claim-welcome" class="wr27-gold-sharp-btn" type="button">领取英雄</button>
      </div>
    </div>`;
}

/** 2. IMG_9441.PNG — Right Slide-Over Friends Drawer + Directly Attached Gold Status Popover (S2) */
export function buildFriendsDrawerHtml(opts: {
  profile: PlayerProfile;
  statusMenuOpen: boolean;
  editingCustomStatus: boolean;
  filterTab: 'all' | 'recent';
}): string {
  const { profile, statusMenuOpen, editingCustomStatus, filterTab } = opts;
  const st = profile.onlineStatus;
  const dotCls = st === 'away' ? 'away' : st === 'party' ? 'party' : 'online';
  const statusPopover = statusMenuOpen
    ? `
      <div class="wr27-status-popover" id="wr27-status-popover">
        <span class="wr27-st-pointer" aria-hidden="true"></span>
        <button class="wr27-st-row ${st === 'party' ? 'active' : ''}" data-online-status="party" type="button">
          <div class="wr27-st-head"><span class="wr27-st-dot party"></span><strong class="gold">来组队吧！</strong><span class="wr27-st-q">?</span></div>
          <small>好友可直接邀请或进入房间</small>
        </button>
        <button class="wr27-st-row ${st === 'online' ? 'active' : ''}" data-online-status="online" type="button">
          <div class="wr27-st-head"><span class="wr27-st-dot online"></span><strong class="green">在线</strong></div>
          <small>接收通知</small>
        </button>
        <button class="wr27-st-row ${st === 'away' ? 'active' : ''}" data-online-status="away" type="button">
          <div class="wr27-st-head"><span class="wr27-st-dot away"></span><strong class="red">离开</strong></div>
          <small>也许会过滤掉游戏邀请</small>
        </button>
        <div class="wr27-st-row custom ${st === 'custom' ? 'active' : ''}" data-online-status="custom">
          <div class="wr27-st-head"><span class="wr27-st-dot online"></span><strong class="green">自定义状态</strong></div>
          ${
            editingCustomStatus
              ? `<div class="wr27-st-custom-edit">
                   <input id="wr27-custom-status-input" type="text" maxlength="24" value="${escapeHtml(profile.customStatusText)}" placeholder="输入自定义状态..." />
                   <button id="btn-wr27-save-custom-status" type="button">保存</button>
                 </div>`
              : `<small class="wr27-st-custom-preview">${escapeHtml(profile.customStatusText || '点击以编辑状态')}</small>`
          }
        </div>
      </div>`
    : '';

  const friends = profile.friendsList;
  const friendsBody =
    friends.length === 0
      ? `
        <div class="wr27-friends-empty">
          ${WR_SLEEPING_PORO_SVG}
          <p>点击下方按钮新增更多好友</p>
          <button id="btn-wr27-open-add-friends" class="wr27-sharp-dark-btn" type="button">新增好友</button>
        </div>`
      : `
        <div class="wr27-friends-list">
          ${friends
            .map(
              (f) => `
            <div class="wr27-friend-item">
              <div class="wr27-friend-av">
                <img src="./assets/ui/profile/icon_0${f.avatarIdx % 10}.webp" alt="" />
                <span class="wr27-f-dot ${f.status}"></span>
              </div>
              <div class="wr27-friend-meta">
                <strong>${escapeHtml(f.name)}<span>#${escapeHtml(f.tag)}</span></strong>
                <small>${f.status === 'online' ? '在线 · 可组队' : f.status === 'ingame' ? '对局中' : '离线'} · ${escapeHtml(f.rank)}</small>
              </div>
              <button class="wr27-friend-invite-btn" data-invite-friend="${escapeHtml(f.id)}" type="button" title="邀请开黑">组队</button>
            </div>`,
            )
            .join('')}
          <div class="wr27-friends-list-foot">
            <button id="btn-wr27-open-add-friends" class="wr27-sharp-dark-btn" type="button">新增好友</button>
          </div>
        </div>`;

  return `
    <div class="wr27-friends-drawer-wrap" id="wr27-friends-drawer-wrap">
      <div class="wr27-friends-scrim" id="wr27-friends-scrim"></div>
      <aside class="wr27-friends-drawer">
        ${statusPopover}
        <div class="wr27-fd-topbar">
          <button id="btn-wr27-toggle-status" class="wr27-fd-status-trigger" type="button" title="切换在线状态">
            <span class="wr27-st-dot ${dotCls}"></span>
            <span class="wr27-fd-caret">▾</span>
          </button>
          <div class="wr27-fd-top-right">
            <button id="btn-wr27-fd-add-top" class="wr27-fd-icon-btn" type="button" title="新增好友">
              <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M15 12c2.2 0 4-1.8 4-4s-1.8-4-4-4-4 1.8-4 4 1.8 4 4 4zm-9-2V7H4v3H1v2h3v3h2v-3h3v-2H6zm9 4c-2.7 0-8 1.3-8 4v2h16v-2c0-2.7-5.3-4-8-4z"/></svg>
            </button>
            <button id="btn-wr27-close-friends" class="wr27-fd-close-btn" type="button" title="关闭">✕</button>
          </div>
        </div>
        <div class="wr27-fd-tabs">
          <button class="wr27-fd-tab ${filterTab === 'all' ? 'active' : ''}" data-fd-tab="all" type="button" title="好友列表">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M16 11c1.7 0 3-1.3 3-3s-1.3-3-3-3-3 1.3-3 3 1.3 3 3 3zm-8 0c1.7 0 3-1.3 3-3S9.7 5 8 5 5 6.3 5 8s1.3 3 3 3zm0 2c-2.3 0-7 1.2-7 3.5V19h14v-2.5c0-2.3-4.7-3.5-7-3.5zm8 0c-.3 0-.6 0-1 .1 1.2.8 2 2 2 3.4V19h6v-2.5c0-2.3-4.7-3.5-7-3.5z"/></svg>
          </button>
          <button class="wr27-fd-tab ${filterTab === 'recent' ? 'active' : ''}" data-fd-tab="recent" type="button" title="开黑好友">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M18.5 3H6c-1.1 0-2 .9-2 2v5.71c0 3.83 2.95 7.18 6.78 7.29 3.96.12 7.22-3.06 7.22-7v-1h.5c1.93 0 3.5-1.57 3.5-3.5S20.43 3 18.5 3zM16 5v3H6V5h10zm2.5 3H18V5h.5c.83 0 1.5.67 1.5 1.5S19.33 8 18.5 8zM4 19h16v2H4v-2z"/></svg>
          </button>
        </div>
        <div class="wr27-fd-body">${friendsBody}</div>
      </aside>
    </div>`;
}

/** 3. IMG_9440.PNG — Add Friends 2-Pane Modal (S3 strict 3-column cards + monochrome gold SVGs) */
export function buildAddFriendsModalHtml(opts: {
  profile: PlayerProfile;
  tab: 'recommend' | 'invite';
  recommended: RecommendedSummoner[];
  searchQuery: string;
  feedbackText?: string;
}): string {
  const { profile, tab, recommended, searchQuery, feedbackText } = opts;
  const addedIds = new Set(profile.friendsList.map((f) => f.id));
  const myRiotId = `${profile.nickname}#${profile.riotTag}`;

  const rightBody =
    tab === 'recommend'
      ? `
        <div class="wr27-af-subbar">
          <span class="wr27-af-found-lbl">已找到玩家</span>
          <div class="wr27-af-sub-line"></div>
          <button id="btn-wr27-af-tags" class="wr27-sharp-dark-btn sm" type="button">我的标签</button>
          <button id="btn-wr27-af-refresh" class="wr27-sharp-dark-btn sm" type="button">↻ 重新整理</button>
        </div>
        <div class="wr27-af-grid">
          ${recommended
            .map((p) => {
              const isAdded = addedIds.has(p.id);
              return `
                <div class="wr27-af-card">
                  <div class="wr27-af-col-profile">
                    <div class="wr27-af-av">
                      <img src="./assets/ui/profile/icon_0${p.avatarIdx % 10}.webp" alt="" />
                    </div>
                    <div class="wr27-af-info">
                      <strong>${escapeHtml(p.name)}</strong>
                      <div class="wr27-af-meta-row">
                        <span class="wr27-af-rank">✦ ${escapeHtml(p.rank)}</span>
                      </div>
                      <div class="wr27-af-tag-row">${SVG_AF_THUMBS_UP}<span>${escapeHtml(p.modeLabel)}</span></div>
                    </div>
                  </div>
                  <div class="wr27-af-col-scope" title="所有模式">
                    ${SVG_AF_SCOPE_GRID}
                    <span>全部</span>
                  </div>
                  <button class="wr27-af-add-btn ${isAdded ? 'added' : ''}" data-add-rec-id="${escapeHtml(p.id)}" type="button" aria-label="添加好友" ${isAdded ? 'disabled' : ''}>
                    ${isAdded ? SVG_AF_CHECK : SVG_AF_ADD_FRIEND}
                  </button>
                </div>`;
            })
            .join('')}
        </div>`
      : `
        <div class="wr27-af-invite-pane">
          <h4>零中继 WebRTC P2P 好友开黑</h4>
          <p>无需服务器中转，创建 6 位数字房间代码或复制直连链接，手机与电脑好友扫码/输房号即可秒进同一房间 5V5 组队或内战！</p>
          <div class="wr27-af-invite-actions">
            <button id="btn-wr27-af-create-p2p" class="wr27-gold-sharp-btn" type="button">创建 6 位房号开黑房</button>
            <button id="btn-wr27-af-enter-code" class="wr27-sharp-dark-btn" type="button">输入好友 6 位房间代码</button>
          </div>
        </div>`;

  return `
    <div class="wr27-modal-backdrop" id="wr27-add-friends-modal">
      <div class="wr27-sharp-modal wr27-af-modal">
        <div class="wr27-af-topbar">
          <div class="wr27-af-search-box">
            <input id="wr27-af-riot-input" type="text" value="${escapeHtml(searchQuery)}" placeholder="Riot ID：名字#标签" maxlength="24" />
            <button id="btn-wr27-af-add-by-id" type="button" title="按 Riot ID 添加" aria-label="按 Riot ID 添加">${SVG_AF_ADD_FRIEND}</button>
          </div>
          <div class="wr27-af-myid">
            <span>我的ID：${escapeHtml(myRiotId)}</span>
            <button id="btn-wr27-af-copy-id" type="button" title="复制我的 Riot ID" aria-label="复制我的 Riot ID">${SVG_AF_COPY_ID}</button>
          </div>
          <button id="btn-wr27-af-close" class="wr27-modal-x" type="button" aria-label="关闭">✕</button>
        </div>
        ${feedbackText ? `<div class="wr27-af-feedback">${escapeHtml(feedbackText)}</div>` : ''}
        <div class="wr27-af-shell">
          <div class="wr27-af-rail">
            <button class="wr27-af-rail-btn ${tab === 'recommend' ? 'active' : ''}" data-af-tab="recommend" type="button">推荐</button>
            <button class="wr27-af-rail-btn ${tab === 'invite' ? 'active' : ''}" data-af-tab="invite" type="button">邀请好友</button>
          </div>
          <div class="wr27-af-main">${rightBody}</div>
        </div>
      </div>
    </div>`;
}

/** 4. IMG_9443.PNG — 3-Tier Role Preference Modal (S5 large 3D-shaded bronze-gold Wild Rift vector emblems) */
export function buildRolePreferenceModalHtml(opts: {
  order: RoleSlotId[];
  anyRole: boolean;
  selectedIdx: number | null;
}): string {
  const { order, anyRole, selectedIdx } = opts;
  const primary = order[0] ?? 'top';
  const secondary = order[1] ?? 'mid';
  const fills = order.slice(2, 5);

  const renderCard = (role: RoleSlotId, idx: number, tier: 'primary' | 'secondary' | 'fill') => {
    const meta = WR_ROLE_LABEL_CN[role];
    const heroesHtml = meta.heroes
      .map((hid) => `<img src="${getHeroConfig(hid).avatarPath}" alt="${hid}" draggable="false" />`)
      .join('');
    const selCls = selectedIdx === idx ? 'swap-picked' : '';
    return `
      <button class="wr27-rp-card ${tier} ${selCls}" data-rp-idx="${idx}" data-rp-role="${role}" type="button" title="${idx === 0 ? '当前首选分路（可拖拽排序）' : `单击立即设为首选 ${meta.title}，或拖拽调整优先级`}">
        <div class="wr27-rp-diamond">
          <span class="wr27-rp-emblem">${getWildRiftRoleEmblemSvg(role, 'bronze')}</span>
        </div>
        <div class="wr27-rp-label">${meta.levelLabel}</div>
        <div class="wr27-rp-avatars">${heroesHtml}</div>
      </button>`;
  };

  return `
    <div class="wr27-modal-backdrop" id="wr27-role-pref-modal">
      <div class="wr27-sharp-modal wr27-rp-modal">
        <div class="wr27-modal-header">
          <h3>设定你的位置偏好 <span class="wr27-q-badge">?</span></h3>
          <button id="btn-wr27-rp-close" class="wr27-modal-x" type="button">✕</button>
        </div>
        <div class="wr27-rp-columns">
          <div class="wr27-rp-col primary">
            <div class="wr27-rp-col-head"><strong>偏好位置</strong><small>最高几率</small></div>
            ${renderCard(primary, 0, 'primary')}
          </div>
          <div class="wr27-rp-col secondary">
            <div class="wr27-rp-col-head"><strong>次要位置</strong><small>高几率</small></div>
            ${renderCard(secondary, 1, 'secondary')}
          </div>
          <div class="wr27-rp-col fill">
            <div class="wr27-rp-col-head"><strong>填补位置</strong><small>单击设为首选 · 拖拽调整顺序</small></div>
            <div class="wr27-rp-fill-row">
              ${fills.map((r, i) => renderCard(r, i + 2, 'fill')).join('')}
            </div>
          </div>
        </div>
        <div class="wr27-rp-footer">
          <label class="wr27-rp-any-check">
            <input id="wr27-rp-any-input" type="checkbox" ${anyRole ? 'checked' : ''} />
            <span>任何位置</span>
          </label>
          <button id="btn-wr27-rp-save" class="wr27-gold-sharp-btn" type="button">储存</button>
          <button id="btn-wr27-rp-info" class="wr27-rp-info-btn" type="button" title="分路权重说明">i</button>
        </div>
      </div>
    </div>`;
}

/** 5. IMG_9445.PNG — Party Room QR Code Dropdown */
export function buildRoomCodeQrDropdownHtml(opts: {
  roomCode: string;
  isPublic: boolean;
  inviteUrl: string;
  copiedHint?: boolean;
}): string {
  const cleanCode = String(opts.roomCode ?? '').replace(/\D/g, '').slice(0, 6);
  const spacedCode = escapeHtml((cleanCode || String(opts.roomCode ?? '')).split('').join(' '));
  const qrSvg = generateQrCodeSvg(opts.inviteUrl, { className: 'wr27-qr-svg', quietZone: 2 });
  return `
    <div class="wr27-qr-dropdown" id="wr27-qr-dropdown">
      <div class="wr27-qr-pointer"></div>
      <div class="wr27-qr-head">
        <button id="btn-wr27-qr-public-toggle" class="wr27-qr-toggle ${opts.isPublic ? 'on' : ''}" type="button" aria-label="公开房间开关">
          <span class="wr27-qr-knob"></span>
        </button>
        <span class="wr27-qr-title">房间代码</span>
        <button id="btn-wr27-qr-close" class="wr27-qr-x" type="button" aria-label="关闭">✕</button>
      </div>
      <div class="wr27-qr-code-digits">${spacedCode}</div>
      <div class="wr27-qr-box">${qrSvg}</div>
      <div class="wr27-qr-actions">
        <button id="btn-wr27-open-numpad" class="wr27-qr-act-btn" type="button" title="输入好友 6 位房间代码">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M20 5H4c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm-9 3h2v2h-2V8zm0 3h2v2h-2v-2zM8 8h2v2H8V8zm0 3h2v2H8v-2zm-1 2H5v-2h2v2zm0-3H5V8h2v2zm9 7H8v-2h8v2zm0-4h-2v-2h2v2zm0-3h-2V8h2v2zm3 3h-2v-2h2v2zm0-3h-2V8h2v2z"/></svg>
        </button>
        <button id="btn-wr27-copy-qr-link" class="wr27-qr-act-btn ${opts.copiedHint ? 'copied' : ''}" type="button" title="复制邀请直连链接">
          ${opts.copiedHint ? '✓' : '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><path d="M3 5v4h2V5h4V3H5c-1.1 0-2 .9-2 2zm2 10H3v4c0 1.1.9 2 2 2h4v-2H5v-4zm14 4h-4v2h4c1.1 0 2-.9 2-2v-4h-2v4zm0-16h-4v2h4v4h2V5c0-1.1-.9-2-2-2zm-7 5c-2.2 0-4 1.8-4 4s1.8 4 4 4 4-1.8 4-4-1.8-4-4-4z"/></svg>'}
        </button>
      </div>
    </div>`;
}

/** 6. IMG_9446.PNG — 3x4 Custom Touch Numeric Keypad Modal (S7) */
export function buildRoomCodeNumpadModalHtml(digits: string, statusText?: string): string {
  const clean = digits.replace(/\D/g, '').slice(0, 6);
  const spaced = clean.length > 0 ? clean.split('').join('   ') : '';
  return `
    <div class="wr27-modal-backdrop" id="wr27-numpad-modal">
      <div class="wr27-sharp-modal wr27-numpad-shell">
        <div class="wr27-modal-header">
          <h3>请输入房间代码</h3>
          <button id="btn-wr27-numpad-close" class="wr27-modal-x" type="button" aria-label="关闭">✕</button>
        </div>
        <div class="wr27-numpad-display ${clean.length === 6 ? 'ready' : ''}" id="wr27-numpad-display">
          ${spaced || '<span class="placeholder">6 位数字房间代码</span>'}
        </div>
        ${statusText ? `<div class="wr27-numpad-status">${escapeHtml(statusText)}</div>` : ''}
        <div class="wr27-numpad-grid">
          ${['1', '2', '3', '4', '5', '6', '7', '8', '9']
            .map((d) => `<button class="wr27-np-key" data-np-digit="${d}" type="button">${d}</button>`)
            .join('')}
          <button class="wr27-np-key action-back" id="btn-wr27-np-back" type="button" aria-label="退格">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M21 5H9l-7 7 7 7h12V5z"/><path d="M12 9l6 6M18 9l-6 6"/></svg>
          </button>
          <button class="wr27-np-key" data-np-digit="0" type="button">0</button>
          <button class="wr27-np-key action-ok ${clean.length === 6 ? 'ready' : ''}" id="btn-wr27-np-confirm" type="button" aria-label="确认加入">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M5 13l4 4L19 7"/></svg>
          </button>
        </div>
      </div>
    </div>`;
}

/** 7. IMG_9462.PNG — VS Loading Interactive Route Map Overlay (S9 pure-white vector role emblems + Baron/Dragon crests) */
export function buildVsLoadingRouteMapHtml(opts: {
  playerRole: RoleSlotId;
  playerHeroId: HeroId;
  team: 'blue' | 'red';
}): string {
  const hero = getHeroConfig(opts.playerHeroId) ?? HERO_REGISTRY.garen;
  const safeTeam = opts.team === 'red' ? 'red' : 'blue';
  const pins: Array<{ role: RoleSlotId; left: number; top: number }> = [
    { role: 'top', left: 19, top: 22 },
    { role: 'mid', left: 53, top: 47 },
    { role: 'roam', left: 43, top: 72 },
    { role: 'bot_adc', left: 73, top: 83 },
    { role: 'bot_sup', left: 84, top: 73 },
  ];
  return `
    <div class="wr27-route-map-panel" id="wr27-route-map-panel">
      <div class="wr27-rm-header">路线地图</div>
      <div class="wr27-rm-canvas">
        <svg class="wr27-rm-svg" viewBox="0 0 220 220" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <path d="M22 198 L22 22 L198 22 L198 198 Z" stroke="rgba(148,163,184,0.22)" stroke-width="1.5"/>
          <path d="M22 162 L22 22 L162 22" stroke="rgba(148,163,184,0.28)" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" opacity="0.22"/>
          <path d="M58 198 L198 198 L198 58" stroke="rgba(148,163,184,0.28)" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" opacity="0.22"/>
          <path d="M40 180 L180 40" stroke="rgba(148,163,184,0.24)" stroke-width="12" stroke-linecap="round" opacity="0.2"/>
          <path d="M48 48 L172 172" stroke="rgba(56,189,248,0.16)" stroke-width="16" stroke-linecap="round"/>
          <path d="M22 170 A28 28 0 0 1 50 198" stroke="rgba(56,189,248,0.45)" stroke-width="1.5"/>
          <path d="M198 50 A28 28 0 0 1 170 22" stroke="rgba(248,113,113,0.45)" stroke-width="1.5"/>
        </svg>
        <span class="wr27-rm-epic baron" aria-label="纳什男爵">${HOLO_BARON_CREST_SVG}</span>
        <span class="wr27-rm-epic dragon" aria-label="元素亚龙">${HOLO_DRAGON_CREST_SVG}</span>
        <span class="wr27-rm-base-pin ${safeTeam}"></span>
        ${pins
          .map((p) => {
            const isMe = p.role === opts.playerRole;
            if (isMe) {
              return `
                <div class="wr27-rm-node me" style="left:${p.left}%;top:${p.top}%">
                  <img class="wr27-rm-hero-av" src="${hero.avatarPath}" alt="${hero.name}" />
                  <span class="wr27-rm-role-sub">${getWildRiftRoleEmblemSvg(p.role, 'white')}</span>
                </div>`;
            }
            return `
              <div class="wr27-rm-node" style="left:${p.left}%;top:${p.top}%">
                ${getWildRiftRoleEmblemSvg(p.role, 'white')}
              </div>`;
          })
          .join('')}
      </div>
    </div>`;
}
