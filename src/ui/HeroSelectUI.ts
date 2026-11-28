import {
  bindImageWithFallback,
  getHeroAvatarCandidates,
  getHeroSplashCandidates,
  getSkillIconCandidates,
  getSummonerIconCandidates,
  prefetchChampionMeta,
} from '../assets/AssetManager';
import { audioManager } from '../assets/AudioManager';
import {
  ITEM_BY_ID,
  ITEM_CATEGORY_LABELS,
  SHOP_ITEMS,
  computeItemGoldEfficiency,
} from '../config/items';
import { AI_BOT_NAMES, ROLE_META } from '../config/riftMap';
import { KEYSTONE_LIST, getRecommendedKeystone } from '../config/keystones';
import {
  loadPlayerProfile,
  updatePlayerNickname,
  updatePlayerSettings,
  type LobbyBgThemeId,
} from '../config/playerProfile';
import {
  CHROMA_SKIN_DIAMOND_COST,
  EPIC_3D_SKIN_DIAMOND_COST,
  getSkinDiamondCost,
  getSkinTierLabel,
  isSkinUnlocked,
  purchaseSkinWithDiamonds,
  redeemYellowDiamondCdk,
  resolveOwnedSkinId,
} from '../config/skinEconomy';
import { getWildRiftProfile } from '../config/wildriftMeta';
import { HERO_LIST, getHeroConfig } from '../heroes/heroRegistry';
import { buildInviteLink, roomClient } from '../net/RoomClient';
import {
  formatRoomCode6,
  normalizeRoomCode6,
  type FriendRoomMode,
  type MatchLaunchPayload,
  type RoomStateSnapshot,
} from '../net/protocol';
import type { HeroConfig, HeroId, SkinOption, SkillSlot } from '../types/hero';
import type {
  ItemCategory,
  KeystoneId,
  LaneId,
  MapTheme,
  QualityLevel,
  RoleSlotId,
  SecondarySummonerId,
  TeamRosterSlot,
} from '../types/game';
import { ChampionStage3D } from './ChampionStage3D';

export interface HeroSelectStartPayload {
  playerHeroId: HeroId;
  enemyHeroId: HeroId;
  playerSkinId?: string;
  playerLane: LaneId;
  playerRole: RoleSlotId;
  secondarySummoner: SecondarySummonerId;
  mapTheme: MapTheme;
  quality: QualityLevel;
  roster: TeamRosterSlot[];
  localPlayerUid?: string;
  netRole?: 'offline' | 'host' | 'guest';
  roomCode?: string;
}

type ClientPhase = 'home' | 'room' | 'matching' | 'match_found' | 'role_select' | 'draft' | 'online_room' | 'online_draft';
type HomeDrawer =
  | 'none'
  | 'mode'
  | 'champions'
  | 'armory'
  | 'friends'
  | 'history'
  | 'nickname'
  | 'settings'
  | 'events'
  | 'mail'
  | 'missions'
  | 'backpack'
  | 'chat'
  | 'store'
  | 'cdk';

const ALL_ROLES: RoleSlotId[] = ['top', 'roam', 'mid', 'bot_adc', 'bot_sup'];

const SVG_SOUND_ON = `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 7.5h3.5l4-3.5v12l-4-3.5H3z" fill="currentColor"/><path d="M13.5 6.8a4.5 4.5 0 0 1 0 6.4M15.8 4.6a7.6 7.6 0 0 1 0 10.8" stroke-linecap="round"/></svg>`;
const SVG_SOUND_OFF = `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 7.5h3.5l4-3.5v12l-4-3.5H3z" fill="currentColor"/><path d="M13.5 7.5l4 5m0-5l-4 5" stroke-linecap="round"/></svg>`;
const SVG_VIDEO_THEME = `<svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2.2" y="4.2" width="15.6" height="11.6" rx="1.6"/><polygon points="8.3,7.3 13.4,10 8.3,12.7" fill="currentColor" stroke="none"/></svg>`;

/* 1:1 Wild Rift CN Home Lobby Crisp Vector Iconography */
const SVG_CN_PROFILE_CARD = `<svg viewBox="0 0 24 24" width="17" height="17" fill="currentColor"><path d="M4.5 3.5h15a1.5 1.5 0 0 1 1.5 1.5v14a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 19V5a1.5 1.5 0 0 1 1.5-1.5zm5 4.2a2.6 2.6 0 1 0 0 5.2 2.6 2.6 0 0 0 0-5.2zm0 6.7c-2.4 0-4.3 1.2-4.6 2.9h9.2c-.3-1.7-2.2-2.9-4.6-2.9zm5.4-5.4h3.6v1.6h-3.6V9zm0 3.2h3.6v1.6h-3.6v-1.6z"/></svg>`;
const SVG_CN_GRID_4 = `<svg viewBox="0 0 22 22" width="16" height="16" fill="currentColor"><rect x="2.5" y="2.5" width="7.2" height="7.2" rx="1.2"/><rect x="12.3" y="2.5" width="7.2" height="7.2" rx="1.2"/><rect x="2.5" y="12.3" width="7.2" height="7.2" rx="1.2"/><rect x="12.3" y="12.3" width="7.2" height="7.2" rx="1.2"/></svg>`;
const SVG_CN_BLUE_MOTE = `<svg viewBox="0 0 20 26" width="15" height="20" fill="none"><defs><linearGradient id="wrBmG" x1="10" y1="1" x2="10" y2="25" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#9cf4ff"/><stop offset="45%" stop-color="#2fd4ff"/><stop offset="100%" stop-color="#0d7cc4"/></linearGradient></defs><polygon points="10,1 17.5,12.5 10,25 2.5,12.5" fill="url(#wrBmG)" stroke="#b8f8ff" stroke-width="0.9"/><polygon points="10,1 14,12.5 10,25 10,12.5" fill="rgba(255,255,255,0.28)"/></svg>`;
const SVG_CN_YELLOW_DIAMOND = `<svg viewBox="0 0 24 24" width="19" height="19" fill="none"><defs><linearGradient id="wrYdG" x1="4" y1="2" x2="20" y2="22" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#FFF5B8"/><stop offset="45%" stop-color="#FFD43B"/><stop offset="100%" stop-color="#D97706"/></linearGradient></defs><polygon points="12,2 21,9.5 12,22 3,9.5" fill="url(#wrYdG)" stroke="#FEF08A" stroke-width="1.2" stroke-linejoin="round"/><polygon points="12,2 16.5,9.5 12,22 12,9.5" fill="rgba(255,255,255,0.26)"/><polyline points="3,9.5 21,9.5" stroke="#FEF9C3" stroke-width="0.9" opacity="0.8"/><polyline points="12,2 8.2,9.5 12,22" stroke="#FDE047" stroke-width="0.8" opacity="0.7"/></svg>`;
const SVG_CN_PLUS = `<svg viewBox="0 0 18 18" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="square"><path d="M9 2.5v13M2.5 9h13"/></svg>`;
const SVG_CN_GEAR = `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M19.43 12.98c.04-.32.07-.64.07-.98s-.03-.66-.07-.98l2.11-1.65a.5.5 0 0 0 .12-.64l-2-3.46a.5.5 0 0 0-.61-.22l-2.49 1a7.3 7.3 0 0 0-1.69-.98l-.38-2.65A.49.49 0 0 0 14 2h-4a.49.49 0 0 0-.49.42l-.38 2.65c-.61.25-1.17.59-1.69.98l-2.49-1a.49.49 0 0 0-.61.22l-2 3.46a.49.49 0 0 0 .12.64l2.11 1.65c-.04.32-.07.65-.07.98s.03.66.07.98l-2.11 1.65a.5.5 0 0 0-.12.64l2 3.46a.5.5 0 0 0 .61.22l2.49-1c.52.4 1.08.73 1.69.98l.38 2.65c.04.24.25.42.49.42h4c.24 0 .45-.18.49-.42l.38-2.65c.61-.25 1.17-.58 1.69-.98l2.49 1a.5.5 0 0 0 .61-.22l2-3.46a.5.5 0 0 0-.12-.64l-2.11-1.65zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z"/></svg>`;
const SVG_CN_MAIL = `<svg viewBox="0 0 24 24" width="21" height="21" fill="currentColor"><path d="M3 5.5A1.5 1.5 0 0 1 4.5 4h15A1.5 1.5 0 0 1 21 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5v-13zm2.1.6L12 11.4l6.9-5.3H5.1zm13.9 2.1-6.4 4.9a1 1 0 0 1-1.2 0L5 8.2V18h14V8.2z"/></svg>`;
const SVG_CN_CLIPBOARD = `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M15.5 3h-7A1.5 1.5 0 0 0 7 4.5V5H5.5A1.5 1.5 0 0 0 4 6.5v13A1.5 1.5 0 0 0 5.5 21h13a1.5 1.5 0 0 0 1.5-1.5v-13A1.5 1.5 0 0 0 18.5 5H17v-.5A1.5 1.5 0 0 0 15.5 3zm-6.5 1.8h6V6H9V4.8zm6.4 6.1-4.1 4.4a.9.9 0 0 1-1.3 0l-1.9-2 1.3-1.3 1.2 1.3 3.5-3.7 1.3 1.3z"/></svg>`;
const SVG_CN_CHAT = `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M4.5 4h15A1.5 1.5 0 0 1 21 5.5v10a1.5 1.5 0 0 1-1.5 1.5H9.2L5 20.8a.6.6 0 0 1-1-.45V17h-.5A1.5 1.5 0 0 1 2 15.5v-10A1.5 1.5 0 0 1 4.5 4zm3.5 5.4a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm4 0a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6zm4 0a1.3 1.3 0 1 0 0 2.6 1.3 1.3 0 0 0 0-2.6z"/></svg>`;
const SVG_CN_FRIENDS = `<svg viewBox="0 0 24 24" width="21" height="21" fill="currentColor"><circle cx="9.2" cy="8.5" r="3.3"/><path d="M3.2 18.4c.3-3.1 2.8-5.1 6-5.1s5.7 2 6 5.1H3.2z"/><circle cx="16.4" cy="9.4" r="2.6" opacity="0.88"/><path d="M15.4 13.7c2.4.3 4.3 1.8 4.7 4.5h-3.8c-.2-1.8-.9-3.4-1.9-4.5z" opacity="0.88"/></svg>`;
const SVG_CN_WIFI = `<svg viewBox="0 0 20 15" width="16" height="12" fill="none" stroke="#45db6d" stroke-width="2" stroke-linecap="round"><path d="M2 5.4a11.5 11.5 0 0 1 16 0"/><path d="M5 8.8a7.2 7.2 0 0 1 10 0"/><circle cx="10" cy="12.2" r="1.4" fill="#45db6d" stroke="none"/></svg>`;
const SVG_CN_BATTERY = `<svg viewBox="0 0 22 12" width="18" height="10" fill="none"><rect x="1" y="1.5" width="17.5" height="9" rx="1.6" stroke="#45db6d" stroke-width="1.4"/><rect x="3" y="3.5" width="11.5" height="5" rx="0.6" fill="#45db6d"/><rect x="19.3" y="4" width="1.8" height="4" rx="0.6" fill="#45db6d"/><path d="M9.8 3.2 7.5 6.4h2.1l-.7 2.4 2.6-3.3H9.4l.4-2.3z" fill="#071911"/></svg>`;
const SVG_CN_EVENT_CHEST = `<svg viewBox="0 0 64 56" width="54" height="48" fill="none"><defs><linearGradient id="wrChG" x1="12" y1="6" x2="52" y2="50" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#fae49e"/><stop offset="50%" stop-color="#c99b44"/><stop offset="100%" stop-color="#7c5b22"/></linearGradient><linearGradient id="wrChT" x1="16" y1="14" x2="48" y2="48" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#19788f"/><stop offset="100%" stop-color="#0b2e44"/></linearGradient></defs><circle cx="10" cy="10" r="3" fill="#45e6d0" opacity="0.55"/><circle cx="54" cy="13" r="4.5" fill="#2cc2b8" opacity="0.4"/><rect x="11" y="11" width="42" height="38" rx="4" fill="url(#wrChT)" stroke="url(#wrChG)" stroke-width="2.5"/><path d="M11 19h42" stroke="url(#wrChG)" stroke-width="2.5"/><path d="M22 6h20l3 6H19l3-6z" fill="url(#wrChG)"/><circle cx="32" cy="33" r="11" fill="#0b283c" stroke="url(#wrChG)" stroke-width="2.2"/><path d="M28 27h4.2l-1.5 9.2h5.2l-.6 2.8h-8.5L28 27z" fill="#fae59f"/><circle cx="17" cy="15" r="1.6" fill="#fff2c2"/><circle cx="47" cy="15" r="1.6" fill="#fff2c2"/></svg>`;
const SVG_CN_MISSION_JAR = `<svg viewBox="0 0 36 36" width="28" height="28" fill="none"><defs><linearGradient id="wrMjG" x1="8" y1="6" x2="28" y2="30" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#7df796"/><stop offset="55%" stop-color="#22b561"/><stop offset="100%" stop-color="#0c5433"/></linearGradient></defs><rect x="8" y="9" width="20" height="21" rx="4" fill="url(#wrMjG)" stroke="#d9c07c" stroke-width="1.8"/><rect x="11" y="5" width="14" height="4.5" rx="1.5" fill="#d9c07c"/><path d="M12 18.5h12M18 13.5v10" stroke="#e4ffea" stroke-width="2.2" stroke-linecap="round"/><circle cx="24.5" cy="12.5" r="1.8" fill="#d4ffe0" opacity="0.8"/></svg>`;
const SVG_CN_COMMUNITY = `<svg viewBox="0 0 42 42" width="34" height="34" fill="none"><defs><linearGradient id="wrCmG" x1="8" y1="4" x2="34" y2="38" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#fce9ad"/><stop offset="55%" stop-color="#c9a152"/><stop offset="100%" stop-color="#745520"/></linearGradient></defs><polygon points="21,4 37,21 21,38 5,21" fill="rgba(12,24,40,0.86)" stroke="url(#wrCmG)" stroke-width="2"/><polygon points="21,8 30,21 21,34 12,21" fill="rgba(34,76,112,0.55)" stroke="#ebd392" stroke-width="1.2"/><path d="M17.5 14h7v14h-7z" fill="url(#wrCmG)"/><polygon points="21,9.5 25,14 17,14" fill="#fff3c4"/><rect x="19.7" y="17.5" width="2.6" height="7" fill="#102135"/></svg>`;
const SVG_CN_TOPUP = `<svg viewBox="0 0 42 42" width="34" height="34" fill="none"><defs><linearGradient id="wrTpY" x1="21" y1="4" x2="21" y2="38" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#FFF5B8"/><stop offset="45%" stop-color="#FACC15"/><stop offset="100%" stop-color="#D97706"/></linearGradient></defs><polygon points="21,4 35,19 21,38 7,19" fill="url(#wrTpY)" stroke="#FEF08A" stroke-width="1.8"/><polygon points="21,4 28,19 21,38 14,19" fill="rgba(255,255,255,0.28)"/><polygon points="21,11 26,19 21,28 16,19" fill="#FEF9C3" opacity="0.6"/></svg>`;
const SVG_CN_RECRUIT_FLAG = `<svg viewBox="0 0 20 20" width="15" height="15" fill="none"><path d="M4.5 2.5h11v14.8l-5.5-2.8-5.5 2.8V2.5z" stroke="#d8c79e" stroke-width="1.6" fill="rgba(216,199,158,0.12)"/><path d="M10 6v5M7.5 8.5h5" stroke="#efe2bf" stroke-width="1.6" stroke-linecap="round"/></svg>`;
const SVG_CN_ROBOT = `<svg viewBox="0 0 28 28" width="22" height="22" fill="none"><circle cx="14" cy="14" r="12" fill="rgba(16,82,102,0.55)" stroke="#55e6f5" stroke-width="1.4"/><line x1="14" y1="4.5" x2="14" y2="8" stroke="#75f4ff" stroke-width="1.6" stroke-linecap="round"/><circle cx="14" cy="4.3" r="1.4" fill="#aefaff"/><rect x="7" y="8.5" width="14" height="10.5" rx="3.2" fill="#0e3b4e" stroke="#62ecfa" stroke-width="1.5"/><circle cx="11.2" cy="13.8" r="1.7" fill="#7cf7ff"/><circle cx="16.8" cy="13.8" r="1.7" fill="#7cf7ff"/><path d="M11.3 17h5.4" stroke="#7cf7ff" stroke-width="1.3" stroke-linecap="round"/></svg>`;
const SVG_CN_STORE_COINS = `<svg viewBox="0 0 22 20" width="18" height="16" fill="currentColor"><ellipse cx="8.5" cy="5.5" rx="5.2" ry="2.2"/><path d="M3.3 8.2v2.4c0 1.2 2.3 2.2 5.2 2.2s5.2-1 5.2-2.2V8.2c-1.1.9-3.1 1.4-5.2 1.4s-4.1-.5-5.2-1.4z"/><path d="M3.3 12.6V15c0 1.2 2.3 2.2 5.2 2.2s5.2-1 5.2-2.2v-2.4c-1.1.9-3.1 1.4-5.2 1.4s-4.1-.5-5.2-1.4z"/><ellipse cx="15.2" cy="11.4" rx="4.2" ry="1.8" opacity="0.9"/><path d="M11 13.7v2c0 1 1.9 1.8 4.2 1.8s4.2-.8 4.2-1.8v-2c-.9.7-2.5 1.1-4.2 1.1s-3.3-.4-4.2-1.1z" opacity="0.9"/></svg>`;

export interface LobbyBgThemeMeta {
  id: LobbyBgThemeId;
  label: string;
  shortLabel: string;
  sub: string;
  kicker: string;
  videoPath: string | null;
  posterPath: string | null;
  objectPos: string;
}

/** Official Riot 2021 Coven animated event videos (universe.communitydragon.org/events/2021/coven/) */
const LOBBY_BG_THEMES: LobbyBgThemeMeta[] = [
  {
    id: 'coven_all',
    label: '魔女降临 · 全员',
    shortLabel: '魔女全员',
    sub: '2021 魔女全员动态主视觉',
    kicker: 'LEAGUE OF LEGENDS · COVEN 2021',
    videoPath: './assets/video/coven/coven_all.mp4',
    posterPath: './assets/video/coven/coven_all_poster.jpg',
    objectPos: 'center 28%',
  },
  {
    id: 'coven_ahri',
    label: '魔女 · 阿狸',
    shortLabel: '魔女阿狸',
    sub: '九尾妖狐 · 暗紫灵球动态',
    kicker: 'COVEN AHRI · 2021',
    videoPath: './assets/video/coven/coven_ahri.mp4',
    posterPath: './assets/video/coven/coven_ahri_poster.jpg',
    objectPos: '54% 24%',
  },
  {
    id: 'coven_ashe',
    label: '魔女 · 艾希',
    shortLabel: '魔女艾希',
    sub: '寒冰射手 · 星环魔弓动态',
    kicker: 'COVEN ASHE · 2021',
    videoPath: './assets/video/coven/coven_ashe.mp4',
    posterPath: './assets/video/coven/coven_ashe_poster.jpg',
    objectPos: '52% 24%',
  },
  {
    id: 'coven_malphite',
    label: '古神 · 墨菲特',
    shortLabel: '古神墨菲特',
    sub: '熔岩巨兽 · 月蚀古神动态',
    kicker: 'OLD GOD MALPHITE · 2021',
    videoPath: './assets/video/coven/coven_malphite.mp4',
    posterPath: './assets/video/coven/coven_malphite_poster.jpg',
    objectPos: '46% 30%',
  },
  {
    id: 'coven_evelynn',
    label: '魔女 · 伊芙琳',
    shortLabel: '魔女伊芙琳',
    sub: '痛苦之拥 · 猩红魔雾动态',
    kicker: 'COVEN EVELYNN · 2021',
    videoPath: './assets/video/coven/coven_evelynn.mp4',
    posterPath: './assets/video/coven/coven_evelynn_poster.jpg',
    objectPos: '50% 24%',
  },
  {
    id: 'coven_cassiopeia',
    label: '魔女 · 卡西奥佩娅',
    shortLabel: '魔女蛇女',
    sub: '魔蛇之拥 · 石化王冠动态',
    kicker: 'COVEN CASSIOPEIA · 2021',
    videoPath: './assets/video/coven/coven_cassiopeia.mp4',
    posterPath: './assets/video/coven/coven_cassiopeia_poster.jpg',
    objectPos: '56% 24%',
  },
  {
    id: 'coven_warwick',
    label: '古神 · 沃里克',
    shortLabel: '古神狼人',
    sub: '祖安怒兽 · 猩红林影动态',
    kicker: 'OLD GOD WARWICK · 2021',
    videoPath: './assets/video/coven/coven_warwick.mp4',
    posterPath: './assets/video/coven/coven_warwick_poster.jpg',
    objectPos: '56% 34%',
  },
  {
    id: 'classic_rift',
    label: '召唤师峡谷 · 经典',
    shortLabel: '经典峡谷',
    sub: '原版手绘峡谷全景与海克斯微光',
    kicker: 'LEAGUE OF LEGENDS · WILD RIFT',
    videoPath: null,
    posterPath: null,
    objectPos: 'center 42%',
  },
];

function getLobbyBgThemeMeta(id: LobbyBgThemeId): LobbyBgThemeMeta {
  return LOBBY_BG_THEMES.find((t) => t.id === id) ?? LOBBY_BG_THEMES[0];
}

/** SVG polyline tactical paths in 0..100 normalized Rift minimap coordinates */
/** Calibrated to official pos_map_south.png (512x288) isometric Summoner's Rift island */
const ROLE_ISO_ANCHORS: Record<RoleSlotId, [number, number]> = {
  top: [0.33, 0.27],
  roam: [0.39, 0.46],
  mid: [0.50, 0.44],
  bot_adc: [0.66, 0.58],
  bot_sup: [0.55, 0.64],
};

const ROLE_MAP_PATHS: Record<RoleSlotId, string> = {
  top: '30,62 31,44 33,27 46,28 56,28',
  roam: '30,62 36,54 39,46 47,37 54,52',
  mid: '30,62 40,53 50,44 58,36 62,30',
  bot_adc: '30,62 45,64 63,62 67,54 66,40',
  bot_sup: '30,62 44,64 55,64 64,60',
};

export class HeroSelectUI {
  private readonly container: HTMLElement;
  private readonly onEnterRift: (payload: HeroSelectStartPayload) => void;
  private readonly stage3d = new ChampionStage3D();

  private phase: ClientPhase = 'home';
  private homeDrawer: HomeDrawer = 'none';
  private armoryCategory: 'all' | ItemCategory = 'all';
  private draftFilterRole: 'all' | RoleSlotId = 'all';
  private galleryFilterRole: 'all' | RoleSlotId = 'all';
  private onlineDraftFilterRole: 'all' | RoleSlotId = 'all';

  private mapTheme: MapTheme = 'mid';
  private quality: QualityLevel;
  private galleryHeroId: HeroId = 'yasuo';
  private gallerySkinId = 'classic';
  private playerRole: RoleSlotId = 'mid';
  private preferredSecondaryRole: RoleSlotId = 'top';
  private playerHeroId: HeroId = 'yasuo';
  private enemyHeroId: HeroId = 'zed';
  private playerSkinId = 'classic';
  private secondarySummoner: SecondarySummonerId = 'ignite';
  private playerKeystone: KeystoneId = 'conqueror';
  private summonerManuallyPicked = false;

  // 1:1 Progressive Champion Select (starts from empty slots after matchmaking!)
  private draftPlayerPicked = false;
  private draftPlayerLocked = false;
  private draftStage: 'picking' | 'finalizing' = 'picking';
  private draftTimerSec = 35;
  private draftRevealedUids = new Set<string>();
  private draftActiveUid: string | null = null;
  private draftShow3dModal = false;
  private draftInspectSkill: 'P' | SkillSlot = 'P';
  private partyRoleTrayOpen = false;

  private roster: TeamRosterSlot[] = [];

  // Online Friend Room state (Zero-Relay 6-digit P2P)
  private onlineState: RoomStateSnapshot | null = null;
  private onlineError = '';
  private onlineStageText = '';
  private onlineConnecting = false;
  private onlineToast = '';
  private friendJoinCode = '';
  private friendCreateMode: FriendRoomMode = 'coop_5v5';

  // Matchmaking / Ready-Check / Countdown timers
  private queueElapsedSec = 0;
  private queueReadySlots = 1;
  private matchFoundReadyCount = 9;
  private matchFoundCountdown = 12;
  private matchAcceptedFlash = false;
  private roleCountdownSec = 15;

  private queueInterval: number | null = null;
  private readyCheckInterval: number | null = null;
  private roleInterval: number | null = null;
  private draftPickInterval: number | null = null;
  private draftClockInterval: number | null = null;
  private transitionTimeout: number | null = null;
  private draftTurnTimeout: number | null = null;

  // Official 2021 Coven animated lobby background video state
  private lobbyBgTheme: LobbyBgThemeId = 'coven_all';
  private bgPickerOpen = false;
  private activeLobbyVideo: HTMLVideoElement | null = null;
  private lobbyChatLines: { tag: string; sender?: string; text: string }[] = [
    { tag: '系统', text: '已加入综合频道' },
  ];

  // v2.6.0 Yellow Diamond CDK Redemption & Skin Store state
  private cdkInput = '';
  private cdkFeedback = '';
  private cdkFeedbackOk = false;
  private storeFilter: 'all' | 'epic' | 'chroma' | 'owned' = 'all';
  private storeFeedback = '';
  private storeFeedbackOk = false;
  private skinDraftNotice = '';
  private skinDraftNoticeOk = false;
  private onlinePreviewSkinId: string | null = null;

  constructor(
    container: HTMLElement,
    initialQuality: QualityLevel,
    onEnterRift: (payload: HeroSelectStartPayload) => void,
  ) {
    this.container = container;
    this.quality = initialQuality;
    this.onEnterRift = onEnterRift;
    this.lobbyBgTheme = loadPlayerProfile().settings.lobbyBgTheme ?? 'coven_all';
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        const vid = this.activeLobbyVideo;
        if (!vid) return;
        if (document.hidden) {
          vid.pause();
        } else if (this.phase === 'home' && !this.container.classList.contains('hidden')) {
          void vid.play().catch(() => {});
        }
      });
    }
    this.bindRoomClientEvents();
    this.rebuildRoster();
    this.render();
    this.checkUrlInviteAutoJoin();
  }

  private bindRoomClientEvents(): void {
    roomClient.setCallbacks({
      onStageChange: (stageText) => {
        this.onlineStageText = stageText;
        const stageEl = this.container.querySelector<HTMLElement>('#wr-online-stage');
        if (stageEl) {
          stageEl.textContent = stageText;
          stageEl.style.display = stageText ? 'flex' : 'none';
        }
      },
      onPingMs: () => {
        const badge = this.container.querySelector<HTMLElement>('#or-p2p-badge');
        if (badge) badge.textContent = roomClient.getTransportBadgeText();
      },
      onTransportChange: () => {
        const badge = this.container.querySelector<HTMLElement>('#or-p2p-badge');
        if (badge) badge.textContent = roomClient.getTransportBadgeText();
      },
      onRoomState: (state) => {
        this.onlineState = state;
        this.onlineError = '';
        this.onlineStageText = '';
        this.onlineConnecting = false;
        if (!this.container.classList.contains('hidden')) {
          if (state.phase === 'draft') {
            if (this.phase !== 'online_draft') {
              audioManager.playBgm('champ_select_pick');
              audioManager.playSfx('draft_pick_intro');
            }
            this.phase = 'online_draft';
          } else if (state.phase === 'room') {
            if (this.phase === 'online_draft') audioManager.playBgm('home_lobby');
            this.phase = 'online_room';
          }
          this.homeDrawer = 'none';
          this.render();
        }
      },
      onError: (msg) => {
        this.onlineError = msg;
        this.onlineConnecting = false;
        this.onlineStageText = '';
        if (!this.container.classList.contains('hidden')) this.render();
      },
      onMatchLaunch: (payload: MatchLaunchPayload) => {
        this.launchOnlineMatch(payload);
      },
    });
  }

  private checkUrlInviteAutoJoin(): void {
    const params = new URLSearchParams(window.location.search);
    const roomParam = normalizeRoomCode6(params.get('room') ?? '');
    if (roomParam.length !== 6) return;
    this.friendJoinCode = roomParam;
    this.homeDrawer = 'friends';
    this.onlineError = '';
    this.onlineConnecting = true;
    this.onlineStageText = `正在加入邀请房间 ${formatRoomCode6(roomParam)}...`;
    this.render();
    void roomClient.joinRoom(roomParam).catch((err) => {
      this.onlineConnecting = false;
      this.onlineStageText = '';
      this.onlineError = err instanceof Error ? err.message : String(err);
      this.homeDrawer = 'friends';
      this.render();
    });
  }

  private launchOnlineMatch(payload: MatchLaunchPayload): void {
    this.stage3d.unmount();
    const prof = loadPlayerProfile();
    const myPeerId = prof.clientId;
    const mySlot = payload.roster.find((r) => r.peerId === myPeerId) ?? payload.roster[0];
    const oppSlot = payload.roster.find((r) => r.team !== mySlot.team) ?? payload.roster[1] ?? mySlot;
    const isHost = payload.hostPeerId === myPeerId;
    const safeMySkin = resolveOwnedSkinId(mySlot.heroId, mySlot.skinId, prof);
    this.onEnterRift({
      playerHeroId: mySlot.heroId,
      enemyHeroId: oppSlot.heroId,
      playerSkinId: safeMySkin,
      playerLane: mySlot.lane,
      playerRole: mySlot.role,
      secondarySummoner: mySlot.secondarySummoner,
      mapTheme: payload.mapTheme,
      quality: this.quality,
      roster: payload.roster.map((r) => ({
        ...r,
        skinId: r.peerId === myPeerId ? safeMySkin : r.isHuman ? r.skinId ?? 'classic' : 'classic',
      })),
      localPlayerUid: mySlot.uid,
      netRole: isHost ? 'host' : 'guest',
      roomCode: payload.roomCode,
    });
  }

  public openDrawer(drawer: HomeDrawer): void {
    this.phase = 'home';
    this.bgPickerOpen = false;
    this.homeDrawer = drawer;
    this.render();
  }

  public show(keepOnlineRoom = false): void {
    this.clearTimers();
    this.stage3d.unmount();
    this.draftShow3dModal = false;
    this.matchAcceptedFlash = false;
    this.container.classList.remove('hidden');
    if (keepOnlineRoom && roomClient.isConnectedInRoom() && this.onlineState) {
      this.phase = 'online_room';
      this.homeDrawer = 'none';
      audioManager.playBgm('home_lobby');
      if (roomClient.isHost()) {
        roomClient.send({ type: 'return_to_room' });
      }
      this.render();
      return;
    }
    if (!keepOnlineRoom && roomClient.isConnectedInRoom()) {
      roomClient.disconnect(true);
      this.onlineState = null;
    }
    this.phase = 'home';
    this.homeDrawer = 'none';
    this.rebuildRoster();
    this.render();
  }

  public hide(): void {
    this.clearTimers();
    this.releaseLobbyVideo();
    this.bgPickerOpen = false;
    this.stage3d.unmount();
    audioManager.stopBgm();
    this.container.classList.add('hidden');
  }

  private releaseLobbyVideo(): void {
    const vid = this.activeLobbyVideo;
    if (!vid) return;
    this.activeLobbyVideo = null;
    try {
      vid.pause();
      vid.removeAttribute('src');
      vid.load();
    } catch {
      // ignore video teardown errors
    }
  }

  public setLobbyBgTheme(themeId: LobbyBgThemeId): void {
    const meta = getLobbyBgThemeMeta(themeId);
    this.lobbyBgTheme = meta.id;
    this.bgPickerOpen = false;
    updatePlayerSettings({ lobbyBgTheme: meta.id });
    if (this.phase === 'home' && !this.container.classList.contains('hidden')) {
      this.render();
    }
  }

  public getLobbyVideoState(): {
    themeId: LobbyBgThemeId;
    hasVideoEl: boolean;
    paused: boolean;
    readyState: number;
    currentTime: number;
    videoWidth: number;
    videoHeight: number;
    src: string;
    isPlayingClass: boolean;
  } {
    const vid = this.activeLobbyVideo;
    return {
      themeId: this.lobbyBgTheme,
      hasVideoEl: Boolean(vid),
      paused: vid ? vid.paused : true,
      readyState: vid ? vid.readyState : 0,
      currentTime: vid ? Number(vid.currentTime.toFixed(3)) : 0,
      videoWidth: vid ? vid.videoWidth : 0,
      videoHeight: vid ? vid.videoHeight : 0,
      src: vid ? vid.getAttribute('src') ?? '' : '',
      isPlayingClass: Boolean(vid && vid.classList.contains('is-playing')),
    };
  }

  private clearTimers(): void {
    if (this.queueInterval !== null) {
      window.clearInterval(this.queueInterval);
      this.queueInterval = null;
    }
    if (this.readyCheckInterval !== null) {
      window.clearInterval(this.readyCheckInterval);
      this.readyCheckInterval = null;
    }
    if (this.roleInterval !== null) {
      window.clearInterval(this.roleInterval);
      this.roleInterval = null;
    }
    if (this.draftPickInterval !== null) {
      window.clearInterval(this.draftPickInterval);
      this.draftPickInterval = null;
    }
    if (this.draftClockInterval !== null) {
      window.clearInterval(this.draftClockInterval);
      this.draftClockInterval = null;
    }
    if (this.transitionTimeout !== null) {
      window.clearTimeout(this.transitionTimeout);
      this.transitionTimeout = null;
    }
    if (this.draftTurnTimeout !== null) {
      window.clearTimeout(this.draftTurnTimeout);
      this.draftTurnTimeout = null;
    }
  }

  /**
   * Auto-fills 4 Blue AI teammates + 5 Red AI opponents with zero duplicate champions
   * across all 10 official heroes and all 5 Wild Rift roles (Top / Jungle / Mid / Bot ADC / Support)!
   */
  private rebuildRoster(): void {
    const prof = loadPlayerProfile();
    const myNick = prof.nickname;
    const safePlayerSkin = resolveOwnedSkinId(this.playerHeroId, this.playerSkinId, prof);
    if (this.mapTheme === 'aram') {
      if (this.secondarySummoner === 'smite') {
        this.secondarySummoner = 'ignite';
      }
      const oppId: HeroId =
        this.enemyHeroId === this.playerHeroId ? (this.playerHeroId === 'zed' ? 'yasuo' : 'zed') : this.enemyHeroId;
      this.enemyHeroId = oppId;
      this.roster = [
        {
          uid: 'hero_blue_0',
          displayName: myNick,
          team: 'blue',
          role: 'mid',
          lane: 'mid',
          heroId: this.playerHeroId,
          isHuman: true,
          skinId: safePlayerSkin,
          secondarySummoner: this.secondarySummoner,
          keystoneId: this.playerKeystone,
        },
        {
          uid: 'hero_red_0',
          displayName: AI_BOT_NAMES[0],
          team: 'red',
          role: 'mid',
          lane: 'mid',
          heroId: oppId,
          isHuman: false,
          skinId: 'classic',
          secondarySummoner: 'ignite',
          keystoneId: getRecommendedKeystone(oppId),
        },
      ];
      return;
    }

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

    // Blue Team (5): Human player in chosen Wild Rift role + 4 AI teammates auto-filling the other 4 roles
    let blueSeq = 1;
    for (const role of ALL_ROLES) {
      const meta = ROLE_META[role];
      if (role === this.playerRole) {
        nextRoster.push({
          uid: 'hero_blue_0',
          displayName: myNick,
          team: 'blue',
          role,
          lane: meta.lane,
          heroId: this.playerHeroId,
          isHuman: true,
          skinId: safePlayerSkin,
          secondarySummoner: this.secondarySummoner,
          keystoneId: this.playerKeystone,
        });
      } else {
        const botHero = pickUnusedForRole(role);
        nextRoster.push({
          uid: `hero_blue_${blueSeq++}`,
          displayName: AI_BOT_NAMES[botNameIdx++ % AI_BOT_NAMES.length],
          team: 'blue',
          role,
          lane: meta.lane,
          heroId: botHero,
          isHuman: false,
          skinId: 'classic',
          secondarySummoner: meta.defaultSummoner,
          keystoneId: getRecommendedKeystone(botHero),
        });
      }
    }

    // Red Team (5): 5 AI opponents filling all 5 roles with remaining unique champions (all classic default skins)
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
        skinId: 'classic',
        secondarySummoner: meta.defaultSummoner,
        keystoneId: getRecommendedKeystone(hid),
      });
    }

    this.roster = nextRoster;
    const laneOpponent =
      nextRoster.find((r) => r.team === 'red' && r.role === this.playerRole) ??
      nextRoster.find((r) => r.team === 'red' && r.lane === ROLE_META[this.playerRole].lane);
    this.enemyHeroId = laneOpponent?.heroId ?? nextRoster.find((r) => r.team === 'red')!.heroId;
  }

  private selectPlayerRole(role: RoleSlotId, autoHero = true): void {
    this.playerRole = role;
    const meta = ROLE_META[role];
    this.summonerManuallyPicked = false;
    this.secondarySummoner = meta.defaultSummoner;
    if (autoHero) {
      const rec = meta.recommendedHeroes[0];
      if (rec) {
        this.playerHeroId = rec;
        this.playerSkinId = getHeroConfig(rec).skins?.[0]?.id ?? 'classic';
      }
    }
    this.rebuildRoster();
  }

  private startMatchmaking(): void {
    audioManager.unlock();
    audioManager.playSfx('find_match_click');
    this.clearTimers();
    this.phase = 'matching';
    this.queueElapsedSec = 0;
    this.queueReadySlots = 1;
    const targetSlots = this.mapTheme === 'aram' ? 2 : 5;
    this.render();

    let ticks = 0;
    this.queueInterval = window.setInterval(() => {
      ticks++;
      this.queueElapsedSec = Math.floor(ticks * 0.4);
      const prevReady = this.queueReadySlots;
      this.queueReadySlots = Math.min(targetSlots, 1 + Math.floor(ticks / 1.5));
      if (this.queueReadySlots > prevReady) {
        audioManager.playSfx('lobby_banner_flare');
      }

      const timerEl = this.container.querySelector('#wr-queue-timer');
      const countEl = this.container.querySelector('#wr-queue-found-sub');
      if (timerEl) {
        const mm = String(Math.floor(this.queueElapsedSec / 60)).padStart(2, '0');
        const ss = String(this.queueElapsedSec % 60).padStart(2, '0');
        timerEl.textContent = `${mm}:${ss}`;
      }
      if (countEl) {
        const total = this.mapTheme === 'aram' ? 2 : 10;
        const found = Math.min(total - 1, this.queueReadySlots * 2);
        countEl.textContent = `预计 00:03 · 已匹配 ${found}/${total} 名召唤师`;
      }
      this.container.querySelectorAll<HTMLElement>('.wr-pedestal[data-seat-order]').forEach((el) => {
        const ord = Number(el.dataset.seatOrder);
        el.classList.toggle('ready', ord < this.queueReadySlots);
      });

      if (ticks >= (this.mapTheme === 'aram' ? 5 : 7)) {
        this.clearTimers();
        this.triggerMatchFound();
      }
    }, 400);
  }

  private triggerMatchFound(): void {
    this.phase = 'match_found';
    this.matchAcceptedFlash = false;
    this.matchFoundCountdown = 12;
    this.matchFoundReadyCount = this.mapTheme === 'aram' ? 1 : 5;
    audioManager.playSfx('match_found');
    this.rebuildRoster();
    this.render();

    const targetBeforePlayer = this.mapTheme === 'aram' ? 1 : 9;
    let subTick = 0;
    this.readyCheckInterval = window.setInterval(() => {
      subTick++;
      if (this.matchFoundReadyCount < targetBeforePlayer) {
        this.matchFoundReadyCount = Math.min(targetBeforePlayer, this.matchFoundReadyCount + 1);
      }
      if (subTick % 3 === 0) {
        this.matchFoundCountdown = Math.max(0, this.matchFoundCountdown - 1);
      }
      this.syncMatchFoundRingDom();

      if (this.matchFoundCountdown <= 0) {
        this.clearTimers();
        this.phase = 'room';
        audioManager.playSfx('ui_cancel');
        this.render();
      }
    }, 330);
  }

  private syncMatchFoundRingDom(): void {
    const total = this.mapTheme === 'aram' ? 2 : 10;
    const countEl = this.container.querySelector('#wr-mf-count');
    const secEl = this.container.querySelector('#wr-mf-sec');
    const arcEl = this.container.querySelector<SVGCircleElement>('#wr-mf-arc');
    if (countEl) countEl.textContent = `已确认：${this.matchFoundReadyCount}/${total}`;
    if (secEl) secEl.textContent = `${this.matchFoundCountdown}s`;
    if (arcEl) {
      const circ = 2 * Math.PI * 96;
      const frac = Math.max(0, Math.min(1, this.matchFoundCountdown / 12));
      arcEl.style.strokeDashoffset = String(circ * (1 - frac));
    }
    this.container.querySelectorAll<HTMLElement>('.wr-mf-orbit-pip').forEach((pip, idx) => {
      pip.classList.toggle('accepted', idx < this.matchFoundReadyCount);
    });
  }

  private acceptMatchFound(): void {
    if (this.matchAcceptedFlash) return;
    this.clearTimers();
    this.matchAcceptedFlash = true;
    const total = this.mapTheme === 'aram' ? 2 : 10;
    this.matchFoundReadyCount = total;
    audioManager.playSfx('match_accept');
    this.syncMatchFoundRingDom();
    this.container.querySelector('.wr-match-found-overlay')?.classList.add('accepted-burst');

    this.transitionTimeout = window.setTimeout(() => {
      this.matchAcceptedFlash = false;
      if (this.mapTheme === 'aram') {
        this.enterDraftPhase();
      } else {
        this.enterRoleSelectPhase();
      }
    }, 360);
  }

  private enterRoleSelectPhase(): void {
    this.clearTimers();
    this.phase = 'role_select';
    this.roleCountdownSec = 15;
    audioManager.playSfx('role_primary');
    audioManager.playBgm('role_assign');
    this.rebuildRoster();
    this.render();

    this.roleInterval = window.setInterval(() => {
      this.roleCountdownSec = Math.max(0, this.roleCountdownSec - 1);
      const secEl = this.container.querySelector('#wr-role-sec');
      const barEl = this.container.querySelector<HTMLElement>('#wr-role-timer-fill');
      if (secEl) secEl.textContent = `${this.roleCountdownSec}`;
      if (barEl) barEl.style.width = `${(this.roleCountdownSec / 15) * 100}%`;
      if (this.roleCountdownSec <= 0) {
        this.clearTimers();
        this.enterDraftPhase();
      }
    }, 1000);
  }

  private enterDraftPhase(): void {
    this.clearTimers();
    this.phase = 'draft';
    this.draftFilterRole = this.mapTheme === 'mid' ? this.playerRole : 'all';
    this.draftPlayerPicked = false;
    this.draftPlayerLocked = false;
    this.draftStage = 'picking';
    this.draftTimerSec = 35;
    this.draftRevealedUids.clear();
    this.draftShow3dModal = false;
    audioManager.playBgm('champ_select_pick');
    audioManager.playSfx('draft_pick_intro');
    this.rebuildRoster();

    // Build alternating Blue/Red AI progressive pick queue (all 10 slots start EMPTY!)
    const blueBots = this.roster.filter((r) => r.team === 'blue' && !r.isHuman);
    const redBots = this.roster.filter((r) => r.team === 'red' && !r.isHuman);
    const aiPickQueue: TeamRosterSlot[] = [];
    const maxLen = Math.max(blueBots.length, redBots.length);
    for (let i = 0; i < maxLen; i++) {
      if (redBots[i]) aiPickQueue.push(redBots[i]);
      if (blueBots[i]) aiPickQueue.push(blueBots[i]);
    }
    this.draftActiveUid = aiPickQueue[0]?.uid ?? 'hero_blue_0';
    this.render();

    // Notify player it's time to select their champion (tracked so leaving draft cancels cleanly)
    this.draftTurnTimeout = window.setTimeout(() => {
      this.draftTurnTimeout = null;
      if (this.phase === 'draft' && !this.draftPlayerLocked) {
        audioManager.playSfx('draft_your_turn');
      }
    }, 450);

    // Progressively lock AI teammates & opponents one by one with authentic Riot audio & active spinner ring
    let aiIdx = 0;
    this.draftPickInterval = window.setInterval(() => {
      if (this.phase !== 'draft' || this.draftStage !== 'picking') return;
      if (aiIdx < aiPickQueue.length) {
        const pickedSlot = aiPickQueue[aiIdx++];
        this.draftRevealedUids.add(pickedSlot.uid);
        this.draftActiveUid = aiPickQueue[aiIdx]?.uid ?? (this.draftPlayerLocked ? null : 'hero_blue_0');
        audioManager.playSfx(pickedSlot.team === 'blue' ? 'draft_ally_pick' : 'draft_enemy_pick');
        if (!this.draftShow3dModal) this.render();
      } else if (this.draftPickInterval !== null) {
        window.clearInterval(this.draftPickInterval);
        this.draftPickInterval = null;
        this.draftActiveUid = this.draftPlayerLocked ? null : 'hero_blue_0';
        if (!this.draftShow3dModal) this.render();
      }
    }, 780);

    // Main pick phase countdown (auto-locks recommended hero if player runs out of time)
    this.draftClockInterval = window.setInterval(() => {
      if (this.phase !== 'draft') return;
      this.draftTimerSec = Math.max(0, this.draftTimerSec - 1);
      const secEl = this.container.querySelector('#wr-draft-sec');
      const barEl = this.container.querySelector<HTMLElement>('#wr-draft-timer-fill');
      const maxSec = this.draftStage === 'finalizing' ? 5 : 35;
      if (secEl) secEl.textContent = `${this.draftTimerSec}`;
      if (barEl) barEl.style.width = `${(this.draftTimerSec / maxSec) * 100}%`;

      if (this.draftTimerSec <= 0) {
        if (this.draftStage === 'picking') {
          if (!this.draftPlayerPicked) {
            this.draftPlayerPicked = true;
            const rec = ROLE_META[this.playerRole].recommendedHeroes[0] ?? 'yasuo';
            this.playerHeroId = rec;
            this.playerSkinId = 'classic';
            this.playerKeystone = getRecommendedKeystone(rec);
          }
          this.lockPlayerDraftPick(true);
        } else {
          this.launchOfflineMatch(true);
        }
      }
    }, 1000);
  }

  private lockPlayerDraftPick(fromAutoTimer = false): void {
    if (!this.draftPlayerPicked || this.draftPlayerLocked) return;
    if (!isSkinUnlocked(this.playerHeroId, this.playerSkinId)) {
      if (fromAutoTimer) {
        this.playerSkinId = 'classic';
        this.skinDraftNotice = '';
      } else {
        const hero = getHeroConfig(this.playerHeroId);
        const sk = hero.skins?.find((s) => s.id === this.playerSkinId);
        const cost = sk ? getSkinDiamondCost(sk) : CHROMA_SKIN_DIAMOND_COST;
        audioManager.playSfx('ui_cancel');
        this.skinDraftNoticeOk = false;
        this.skinDraftNotice = `【${sk?.name ?? '该皮肤'}】尚未解锁（需 ${cost} 黄钻），请点击下方黄钻解锁或切回「经典」原始皮肤再锁定！`;
        this.render();
        return;
      }
    }
    this.skinDraftNotice = '';
    this.draftPlayerLocked = true;
    this.draftStage = 'finalizing';
    this.draftTimerSec = 5;
    this.draftActiveUid = null;
    if (this.draftPickInterval !== null) {
      window.clearInterval(this.draftPickInterval);
      this.draftPickInterval = null;
    }
    // Reveal all remaining 10 picks cleanly for Finalization countdown
    for (const s of this.roster) {
      this.draftRevealedUids.add(s.uid);
    }
    audioManager.playSfx('lockin_click');
    audioManager.playBgm('champ_select_final');
    this.rebuildRoster();
    this.render();
  }

  private launchOfflineMatch(fromAutoTimer = false): void {
    if (!isSkinUnlocked(this.playerHeroId, this.playerSkinId)) {
      if (fromAutoTimer) {
        this.playerSkinId = 'classic';
      } else {
        const hero = getHeroConfig(this.playerHeroId);
        const sk = hero.skins?.find((s) => s.id === this.playerSkinId);
        const cost = sk ? getSkinDiamondCost(sk) : CHROMA_SKIN_DIAMOND_COST;
        audioManager.playSfx('ui_cancel');
        this.skinDraftNoticeOk = false;
        this.skinDraftNotice = `【${sk?.name ?? '该皮肤'}】尚未解锁（需 ${cost} 黄钻），请解锁或切换回「经典」原始皮肤后再进入峡谷！`;
        this.render();
        return;
      }
    }
    const safeSkin = resolveOwnedSkinId(this.playerHeroId, this.playerSkinId);
    this.playerSkinId = safeSkin;
    this.clearTimers();
    this.stage3d.unmount();
    this.draftShow3dModal = false;
    this.rebuildRoster();
    this.onEnterRift({
      playerHeroId: this.playerHeroId,
      enemyHeroId: this.enemyHeroId,
      playerSkinId: safeSkin,
      playerLane: ROLE_META[this.playerRole].lane,
      playerRole: this.playerRole,
      secondarySummoner: this.secondarySummoner,
      mapTheme: this.mapTheme,
      quality: this.quality,
      roster: this.roster.map((r) => ({ ...r })),
    });
  }

  private render(): void {
    this.container.dataset.phase = this.phase;
    const needsStage3d =
      (this.phase === 'home' && this.homeDrawer === 'champions') ||
      ((this.phase === 'draft' || this.phase === 'online_draft') && this.draftShow3dModal);
    if (!needsStage3d) {
      this.stage3d.unmount();
    }
    if (this.phase !== 'home') {
      this.releaseLobbyVideo();
      this.bgPickerOpen = false;
    }
    if (this.phase === 'home') {
      this.renderHomeLobby();
    } else if (this.phase === 'online_room') {
      this.renderOnlineRoom();
    } else if (this.phase === 'online_draft') {
      this.renderOnlineDraft();
    } else if (this.phase === 'room' || this.phase === 'matching' || this.phase === 'match_found') {
      this.renderPartyRoom();
    } else if (this.phase === 'role_select') {
      this.renderRoleSelectScreen();
    } else {
      this.renderDraftScreen();
    }
  }

  /* ============================================================================
   * 1. 1:1 OFFICIAL WILD RIFT CN HOME LOBBY + 2021 COVEN ANIMATED VIDEO STAGE
   * ============================================================================ */
  private renderHomeLobby(): void {
    this.releaseLobbyVideo();
    const playerProf = loadPlayerProfile();
    const totalGames = playerProf.history.length;
    const wins = playerProf.history.filter((h) => h.won).length;
    const playerLevel = 4 + Math.min(95, wins);
    const blueMotes = 468 + wins * 120;
    const xpPct = Math.min(100, 34 + (totalGames % 5) * 15);
    const missionPct = Math.min(100, 42 + Math.min(58, totalGames * 19));
    const isFullRift = this.mapTheme === 'mid';
    const bgTheme = getLobbyBgThemeMeta(this.lobbyBgTheme);
    const isLiveVideo = Boolean(bgTheme.videoPath);
    const classicBgSrc = isFullRift
      ? './assets/ui/client/sr_parties_bg.jpg'
      : './assets/ui/client/aram_parties_bg.jpg';
    const lastChat = this.lobbyChatLines[this.lobbyChatLines.length - 1] ?? {
      tag: '系统',
      text: '已加入综合频道',
    };

    const quickFriends: { id: HeroId; avatar: string; name: string; status: 'online' | 'ingame' }[] = [
      { id: 'yasuo', avatar: './assets/ui/champions/yasuo.png', name: '疾风剑豪', status: 'online' },
      { id: 'ahri', avatar: './assets/ui/champions/ahri.png', name: '九尾妖狐', status: 'online' },
      { id: 'jinx', avatar: './assets/ui/champions/jinx.png', name: '暴走萝莉', status: 'ingame' },
      { id: 'lux', avatar: './assets/ui/champions/lux.png', name: '光辉女郎', status: 'ingame' },
    ];

    this.container.innerHTML = `
      <div class="wr-home-root client-home-1to1 wr-cn-lobby ${isLiveVideo ? 'has-live-video' : ''}">
        <!-- 官方 2021 魔女动态视频全屏背景舞台（海报秒出垫底，零黑屏） -->
        <div class="wr-home-stage">
          <img
            class="wr-home-splash client-home-bg ${isLiveVideo ? 'live-poster' : ''}"
            src="${isLiveVideo ? bgTheme.posterPath! : classicBgSrc}"
            style="object-position:${bgTheme.objectPos}"
            alt="${isLiveVideo ? bgTheme.label : '召唤师峡谷'}"
          />
          ${
            isLiveVideo
              ? `<video
                  id="wr-home-bg-video"
                  class="wr-home-bg-video"
                  src="${bgTheme.videoPath}"
                  poster="${bgTheme.posterPath}"
                  style="object-position:${bgTheme.objectPos}"
                  autoplay
                  loop
                  muted
                  playsinline
                  webkit-playsinline
                  preload="auto"
                ></video>`
              : `<video class="wr-home-magic-vid" src="./assets/video/lobby_bg_magic.mp4" autoplay loop muted playsinline webkit-playsinline></video>`
          }
          <div class="wr-home-vignette wr-cn-vignette"></div>
        </div>

        <!-- 1:1 顶部导航栏：左上头像等级经验 + 中央晶石点券 + 右上五图标与信号电量 -->
        <header class="wr-cn-topbar">
          <div class="wr-cn-topbar-hairline" aria-hidden="true"></div>

          <div class="wr-cn-profile-cluster">
            <button id="btn-edit-nickname" type="button" class="wr-cn-avatar-btn" title="点击修改召唤师昵称">
              <span class="wr-cn-avatar-ring-outer">
                <span class="wr-cn-avatar-ring-inner">
                  <img class="wr-cn-avatar-img" src="./assets/ui/lobby/summoner_icon.jpg" alt="召唤师头像" />
                </span>
              </span>
              <span class="wr-cn-lvl-badge">${playerLevel}</span>
            </button>

            <div class="wr-cn-profile-right">
              <div class="wr-cn-profile-top-row">
                <button id="btn-edit-nickname-text" type="button" class="wr-cn-nick-btn" title="点击修改召唤师昵称">${playerProf.nickname}</button>
                <div class="wr-cn-xp-bar" title="召唤师经验进度">
                  <span class="wr-cn-xp-fill" style="width:${xpPct}%"></span>
                </div>
              </div>
              <div class="wr-cn-sub-icons">
                <button id="btn-open-profile-card" type="button" class="wr-cn-mini-icon-btn ${this.homeDrawer === 'history' ? 'active' : ''}" title="个人档案与历史战绩" aria-label="个人档案">
                  ${SVG_CN_PROFILE_CARD}
                </button>
                <button id="btn-toggle-bg-picker" type="button" class="wr-cn-mini-icon-btn ${this.bgPickerOpen ? 'active' : ''}" title="切换大厅官方动态背景（魔女2021）" aria-label="切换动态背景">
                  ${SVG_CN_GRID_4}
                </button>
              </div>
            </div>
          </div>

          <div class="wr-cn-currency-center">
            <div class="wr-cn-currency-item" title="蓝色晶石">
              ${SVG_CN_BLUE_MOTE}
              <span>${blueMotes}</span>
            </div>
            <div class="wr-cn-currency-item wr-yellow-diamond-item" title="黄钻（点击 + 通过 CDK 兑换获取，用于解锁炫彩与 3D 皮肤）">
              ${SVG_CN_YELLOW_DIAMOND}
              <span id="wr-yellow-diamond-count">${playerProf.yellowDiamonds}</span>
              <button id="btn-top-plus" type="button" class="wr-cn-plus-btn" title="CDK 兑换黄钻" aria-label="CDK 兑换黄钻">
                ${SVG_CN_PLUS}
              </button>
            </div>
          </div>

          <div class="wr-cn-top-right">
            <button id="btn-open-settings" type="button" class="wr-cn-top-icon ${this.homeDrawer === 'settings' ? 'active' : ''}" title="设置（画质 / 声音 / 模式）" aria-label="设置">
              ${SVG_CN_GEAR}
            </button>
            <button id="btn-open-mail" type="button" class="wr-cn-top-icon has-dot ${this.homeDrawer === 'mail' ? 'active' : ''}" title="邮箱与版本通知" aria-label="邮箱">
              ${SVG_CN_MAIL}
              <i class="wr-cn-gold-dot"></i>
            </button>
            <button id="btn-open-notices" type="button" class="wr-cn-top-icon ${this.homeDrawer === 'events' ? 'active' : ''}" title="活动公告" aria-label="活动公告">
              ${SVG_CN_CLIPBOARD}
            </button>
            <button id="btn-open-chat" type="button" class="wr-cn-top-icon ${this.homeDrawer === 'chat' ? 'active' : ''}" title="综合频道聊天" aria-label="聊天">
              ${SVG_CN_CHAT}
            </button>
            <button id="btn-open-friends" type="button" class="wr-cn-top-icon ${this.homeDrawer === 'friends' ? 'active' : ''}" title="好友联机开黑" aria-label="好友">
              ${SVG_CN_FRIENDS}
            </button>
            <span class="wr-cn-top-divider" aria-hidden="true"></span>
            <div class="wr-cn-sys-status" title="网络通畅 · 电量充足" aria-hidden="true">
              ${SVG_CN_WIFI}
              ${SVG_CN_BATTERY}
            </div>
          </div>
        </header>

        ${
          this.bgPickerOpen
            ? `
          <aside id="wr-bg-picker-popover" class="wr-bg-picker-popover wr-cn-bg-popover" aria-label="切换大厅动态背景">
            <div class="wr-bg-picker-head">
              <strong>官方动态背景 · COVEN 2021</strong>
              <button id="btn-close-bg-picker" type="button" class="wr-bg-picker-close" aria-label="关闭">✕</button>
            </div>
            <div class="wr-bg-picker-grid">
              ${LOBBY_BG_THEMES.map((t) => {
                const thumb = t.posterPath ?? classicBgSrc;
                const active = t.id === bgTheme.id;
                return `
                  <button type="button" class="wr-bg-option ${active ? 'active' : ''}" data-bg-theme="${t.id}">
                    <div class="wr-bg-opt-thumb">
                      <img src="${thumb}" alt="${t.label}" loading="lazy" />
                      ${t.videoPath ? '<span class="wr-bg-live-dot">动态</span>' : '<span class="wr-bg-live-dot static">经典</span>'}
                    </div>
                    <div class="wr-bg-opt-meta">
                      <b>${t.label}</b>
                      <small>${t.sub}</small>
                    </div>
                  </button>`;
              }).join('')}
            </div>
          </aside>
        `
            : ''
        }

        <!-- 1:1 左侧三联活动/奖励/任务卡组 -->
        <aside class="wr-cn-left-stack" aria-label="活动与任务快捷入口">
          <button id="btn-left-events" type="button" class="wr-cn-event-card" title="查看进行中的活动">
            <span class="wr-cn-event-crest">${SVG_CN_EVENT_CHEST}</span>
            <span class="wr-cn-event-row">
              <strong class="wr-cn-event-num">8</strong>
              <span class="wr-cn-event-sep"></span>
              <span class="wr-cn-event-label">活动进行中</span>
            </span>
          </button>
          <button id="btn-left-rewards" type="button" class="wr-cn-reward-row" title="查看等级奖励">
            <span class="wr-cn-reward-av">
              <img src="./assets/ui/champions/ashe.png" alt="艾希" />
            </span>
            <span class="wr-cn-reward-txt">
              <em>奖励</em>
              <b>等级5</b>
            </span>
          </button>
          <button id="btn-left-missions" type="button" class="wr-cn-mission-row" title="查看每日任务进度">
            <span class="wr-cn-mission-ico">${SVG_CN_MISSION_JAR}</span>
            <span class="wr-cn-mission-txt">
              <b>任务</b>
              <span class="wr-cn-mission-bar"><i style="width:${missionPct}%"></i></span>
            </span>
          </button>
        </aside>

        <!-- 1:1 右侧微社区/首充 + 纵向好友头像快捷栏 -->
        <aside class="wr-cn-right-stack" aria-label="社区福利与好友快捷列">
          <div class="wr-cn-promo-row">
            <button id="btn-right-community" type="button" class="wr-cn-promo-btn" title="微社区与活动">
              <span class="wr-cn-promo-ico">${SVG_CN_COMMUNITY}</span>
              <span>微社区</span>
            </button>
            <button id="btn-right-topup" type="button" class="wr-cn-promo-btn" title="通过 CDK 兑换黄钻">
              <span class="wr-cn-promo-ico">${SVG_CN_TOPUP}</span>
              <span>黄钻CDK</span>
            </button>
          </div>

          <button id="btn-right-friends-rail" type="button" class="wr-cn-friends-rail" title="点击打开好友联机开黑">
            <span class="wr-cn-rail-arrow" aria-hidden="true"></span>
            ${quickFriends
              .map(
                (f) => `
                <span class="wr-cn-rail-av" title="${f.name}">
                  <img src="${f.avatar}" alt="${f.name}" />
                  <i class="wr-cn-rail-dot ${f.status}"></i>
                </span>`,
              )
              .join('')}
          </button>
        </aside>

        <!-- 1:1 左下角招募图标 + 综合频道聊天条 -->
        <div class="wr-cn-chat-strip">
          <button id="btn-chat-recruit" type="button" class="wr-cn-recruit-btn" title="招募好友开黑" aria-label="招募好友">
            ${SVG_CN_RECRUIT_FLAG}
          </button>
          <button id="btn-bottom-chat" type="button" class="wr-cn-chat-bar" title="点击打开综合频道聊天">
            <span class="wr-cn-chat-tag">${lastChat.tag}</span>
            <span class="wr-cn-chat-msg">${lastChat.sender ? `${lastChat.sender}: ${lastChat.text}` : lastChat.text}</span>
          </button>
        </div>

        <!-- 1:1 右下角快速开始(人机入门)胶囊 + 标志性超大圆环「开始」球 -->
        <div class="wr-cn-play-cluster">
          <button id="btn-quick-start-ai" type="button" class="wr-cn-quick-pill" title="一键快速开始人机(入门)对战">
            <span class="wr-cn-robot-badge">${SVG_CN_ROBOT}</span>
            <strong>快速开始</strong>
            <small>人机(入门)</small>
          </button>
          <button id="btn-home-play" type="button" class="wr-cn-start-orb" title="进入房间选择模式或组队开始">
            <span class="wr-cn-start-outer-ring" aria-hidden="true"></span>
            <span class="wr-cn-start-inner-sphere">
              <span class="wr-cn-start-sheen" aria-hidden="true"></span>
              <strong>开始</strong>
            </span>
          </button>
        </div>

        <!-- 1:1 底部 6 项导航栏（顺序严格一致：商城 | 藏品 | 备战 | 排行 | 背包 | 任务） -->
        <footer class="wr-cn-bottombar">
          <nav class="wr-cn-bottom-nav" aria-label="大厅底部导航">
            <button id="btn-open-store" type="button" class="wr-cn-nav-tab ${this.homeDrawer === 'store' ? 'active' : ''}">
              <span class="wr-cn-store-ico">${SVG_CN_STORE_COINS}</span>
              <span>商城</span>
            </button>
            <span class="wr-cn-nav-sep" aria-hidden="true"></span>
            <button id="btn-open-champions" type="button" class="wr-cn-nav-tab has-dot ${this.homeDrawer === 'champions' ? 'active' : ''}">
              <span class="wr-cn-tab-text">藏品<i class="wr-cn-gold-dot"></i></span>
            </button>
            <span class="wr-cn-nav-sep" aria-hidden="true"></span>
            <button id="btn-open-armory" type="button" class="wr-cn-nav-tab ${this.homeDrawer === 'armory' ? 'active' : ''}">
              <span class="wr-cn-tab-text">备战</span>
            </button>
            <span class="wr-cn-nav-sep" aria-hidden="true"></span>
            <button id="btn-open-history" type="button" class="wr-cn-nav-tab ${this.homeDrawer === 'history' ? 'active' : ''}">
              <span class="wr-cn-tab-text">排行</span>
            </button>
            <span class="wr-cn-nav-sep" aria-hidden="true"></span>
            <button id="btn-open-backpack" type="button" class="wr-cn-nav-tab ${this.homeDrawer === 'backpack' ? 'active' : ''}">
              <span class="wr-cn-tab-text">背包</span>
            </button>
            <span class="wr-cn-nav-sep" aria-hidden="true"></span>
            <button id="btn-open-missions" type="button" class="wr-cn-nav-tab ${this.homeDrawer === 'missions' ? 'active' : ''}">
              <span class="wr-cn-tab-text">任务</span>
            </button>
          </nav>
        </footer>

        ${this.homeDrawer === 'mode' ? this.buildModeModalHtml() : ''}
        ${this.homeDrawer === 'champions' ? this.buildChampionsDrawerHtml() : ''}
        ${this.homeDrawer === 'armory' ? this.buildArmoryDrawerHtml() : ''}
        ${this.homeDrawer === 'friends' ? this.buildFriendsDrawerHtml() : ''}
        ${this.homeDrawer === 'history' ? this.buildHistoryDrawerHtml() : ''}
        ${this.homeDrawer === 'nickname' ? this.buildNicknameDrawerHtml() : ''}
        ${this.homeDrawer === 'settings' ? this.buildSettingsDrawerHtml() : ''}
        ${this.homeDrawer === 'events' ? this.buildEventsDrawerHtml() : ''}
        ${this.homeDrawer === 'mail' ? this.buildMailDrawerHtml() : ''}
        ${this.homeDrawer === 'missions' ? this.buildMissionsDrawerHtml() : ''}
        ${this.homeDrawer === 'backpack' ? this.buildBackpackDrawerHtml() : ''}
        ${this.homeDrawer === 'store' ? this.buildStoreDrawerHtml() : ''}
        ${this.homeDrawer === 'cdk' ? this.buildCdkDrawerHtml() : ''}
        ${this.homeDrawer === 'chat' ? this.buildChatDrawerHtml() : ''}
      </div>
    `;

    // Bind & harden live background video autoplay across Desktop Chrome, Safari, iOS & WeChat
    const bgVideo = this.container.querySelector<HTMLVideoElement>('#wr-home-bg-video');
    if (bgVideo) {
      this.activeLobbyVideo = bgVideo;
      bgVideo.muted = true;
      bgVideo.defaultMuted = true;
      bgVideo.loop = true;
      bgVideo.playsInline = true;
      const markPlaying = () => {
        if (this.activeLobbyVideo === bgVideo) {
          bgVideo.classList.add('is-playing');
        }
      };
      bgVideo.addEventListener('playing', markPlaying);
      bgVideo.addEventListener('loadeddata', markPlaying, { once: true });
      if (bgVideo.readyState >= 2) markPlaying();
      void bgVideo.play().catch(() => {});
    }

    // Unlock official Home Lobby ambient BGM + retry live video play on first user touch
    const ensureLobbyBgm = () => {
      audioManager.unlock();
      if (this.phase === 'home') {
        audioManager.playBgm('home_lobby');
        if (this.activeLobbyVideo && this.activeLobbyVideo.paused) {
          void this.activeLobbyVideo.play().catch(() => {});
        }
      }
    };
    this.container.querySelector('.wr-home-root')?.addEventListener('pointerdown', ensureLobbyBgm, { once: true });

    const toggleDrawer = (drawer: HomeDrawer) => {
      ensureLobbyBgm();
      audioManager.playSfx('ui_click');
      this.bgPickerOpen = false;
      if (drawer === 'friends') this.onlineError = '';
      if (drawer === 'store') this.storeFeedback = '';
      if (drawer === 'cdk') this.cdkFeedback = '';
      this.homeDrawer = this.homeDrawer === drawer ? 'none' : drawer;
      this.render();
    };

    // Top-left Profile & Background Theme Picker
    this.container.querySelector('#btn-edit-nickname')?.addEventListener('click', () => toggleDrawer('nickname'));
    this.container.querySelector('#btn-edit-nickname-text')?.addEventListener('click', () => toggleDrawer('nickname'));
    this.container.querySelector('#btn-open-profile-card')?.addEventListener('click', () => toggleDrawer('history'));
    this.container.querySelector('#btn-toggle-bg-picker')?.addEventListener('click', (ev) => {
      ev.stopPropagation();
      ensureLobbyBgm();
      audioManager.playSfx('ui_click');
      this.homeDrawer = 'none';
      this.bgPickerOpen = !this.bgPickerOpen;
      this.render();
    });
    this.container.querySelector('#btn-close-bg-picker')?.addEventListener('click', () => {
      audioManager.playSfx('ui_cancel');
      this.bgPickerOpen = false;
      this.render();
    });
    this.container.querySelectorAll<HTMLElement>('.wr-bg-option[data-bg-theme]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ensureLobbyBgm();
        audioManager.playSfx('ui_click');
        const nextId = btn.dataset.bgTheme as LobbyBgThemeId;
        this.setLobbyBgTheme(nextId);
      });
    });

    // Top-center & Top-right 5 Icons
    this.container.querySelector('#btn-top-plus')?.addEventListener('click', () => toggleDrawer('cdk'));
    this.container.querySelector('.wr-yellow-diamond-item')?.addEventListener('click', (ev) => {
      if ((ev.target as HTMLElement).closest('#btn-top-plus')) return;
      toggleDrawer('cdk');
    });
    this.container.querySelector('#btn-open-settings')?.addEventListener('click', () => toggleDrawer('settings'));
    this.container.querySelector('#btn-open-mail')?.addEventListener('click', () => toggleDrawer('mail'));
    this.container.querySelector('#btn-open-notices')?.addEventListener('click', () => toggleDrawer('events'));
    this.container.querySelector('#btn-open-chat')?.addEventListener('click', () => toggleDrawer('chat'));
    this.container.querySelector('#btn-open-friends')?.addEventListener('click', () => toggleDrawer('friends'));

    // Left 3-tier Stack
    this.container.querySelector('#btn-left-events')?.addEventListener('click', () => toggleDrawer('events'));
    this.container.querySelector('#btn-left-rewards')?.addEventListener('click', () => toggleDrawer('events'));
    this.container.querySelector('#btn-left-missions')?.addEventListener('click', () => toggleDrawer('missions'));

    // Right Promo + Friends Quick Rail
    this.container.querySelector('#btn-right-community')?.addEventListener('click', () => toggleDrawer('events'));
    this.container.querySelector('#btn-right-topup')?.addEventListener('click', () => toggleDrawer('cdk'));
    this.container.querySelector('#btn-right-friends-rail')?.addEventListener('click', () => toggleDrawer('friends'));

    // Bottom-Left Recruit + Chat Strip
    this.container.querySelector('#btn-chat-recruit')?.addEventListener('click', () => toggleDrawer('friends'));
    this.container.querySelector('#btn-bottom-chat')?.addEventListener('click', () => toggleDrawer('chat'));

    // Bottom 6 Navigation Tabs
    this.container.querySelector('#btn-open-store')?.addEventListener('click', () => toggleDrawer('store'));
    this.container.querySelector('#btn-open-champions')?.addEventListener('click', () => toggleDrawer('champions'));
    this.container.querySelector('#btn-open-armory')?.addEventListener('click', () => toggleDrawer('armory'));
    this.container.querySelector('#btn-open-history')?.addEventListener('click', () => toggleDrawer('history'));
    this.container.querySelector('#btn-open-backpack')?.addEventListener('click', () => toggleDrawer('backpack'));
    this.container.querySelector('#btn-open-missions')?.addEventListener('click', () => toggleDrawer('missions'));

    // Bottom-Right Quick Start AI & Primary Circular Play Orb
    this.container.querySelector('#btn-quick-start-ai')?.addEventListener('click', () => {
      ensureLobbyBgm();
      this.bgPickerOpen = false;
      this.homeDrawer = 'none';
      this.mapTheme = 'mid';
      this.rebuildRoster();
      this.startMatchmaking();
    });

    this.container.querySelector('#btn-home-play')?.addEventListener('click', () => {
      ensureLobbyBgm();
      audioManager.playSfx('play_click');
      this.bgPickerOpen = false;
      this.homeDrawer = 'none';
      this.phase = 'room';
      this.rebuildRoster();
      this.render();
    });

    // Bind active drawer inner events (including live 3D gallery stage, settings, chat & backpack)
    this.bindHomeDrawerEvents();
  }

  private buildModeModalHtml(): string {
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-mode-modal" role="dialog" aria-label="选择对战模式">
          <div class="wr-modal-header">
            <h2>选择对战模式</h2>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>
          <div class="wr-mode-cards">
            <button type="button" class="wr-mode-card ${this.mapTheme === 'mid' ? 'active' : ''}" data-pick-mode="mid">
              <img class="wr-mode-card-emblem" src="./assets/ui/lobby/map_sr.png" alt="召唤师峡谷" />
              <h3>5V5 经典匹配 · 召唤师峡谷</h3>
              <p>完整上/野/中/下/辅三路推塔、红蓝 Buff 与元素亚龙/纳什男爵、战争迷雾插眼、自动补齐 9 名 AI 队友与对手。</p>
              <span class="wr-mode-card-tag">${this.mapTheme === 'mid' ? '当前已选' : '点击切换'}</span>
            </button>
            <button type="button" class="wr-mode-card ${this.mapTheme === 'aram' ? 'active' : ''}" data-pick-mode="aram">
              <img class="wr-mode-card-emblem" src="./assets/ui/lobby/map_ha.png" alt="极地大乱斗" />
              <h3>极地大乱斗 · 嚎哭深渊</h3>
              <p>单路冰桥极速团战对抗，出门高节奏技能连招对拼，推倒敌方基地水晶即刻取胜。</p>
              <span class="wr-mode-card-tag">${this.mapTheme === 'aram' ? '当前已选' : '点击切换'}</span>
            </button>
          </div>
        </div>
      </div>
    `;
  }

  private buildSkinStripHtml(
    hero: HeroConfig,
    selectedSkinId: string,
    attrName: string,
    isStageOverlay = false,
  ): string {
    const skins = hero.skins;
    if (!skins || skins.length <= 1) return '';
    const prof = loadPlayerProfile();
    return `
      <div class="wr-skin-strip ${isStageOverlay ? 'stage-overlay' : ''}" role="radiogroup" aria-label="${hero.name} 皮肤选择">
        <span class="wr-skin-strip-label">皮肤</span>
        <div class="wr-skin-pills">
          ${skins
            .map((sk) => {
              const active = sk.id === selectedSkinId;
              const isFullMesh = (sk.lolSkinIndex ?? 0) > 0;
              const unlocked = isSkinUnlocked(hero.id, sk.id, prof);
              const cost = getSkinDiamondCost(sk);
              const dotColor = sk.badgeColor ?? (sk.id === 'classic' ? '#C8AA6E' : '#38BDF8');
              const titleText = unlocked
                ? `${sk.name}（已拥有）`
                : `${sk.name}（未解锁 · 需 ${cost} 黄钻，点击可试穿预览）`;
              return `
                <button
                  type="button"
                  class="wr-skin-pill ${active ? 'active' : ''} ${isFullMesh ? 'epic' : ''} ${unlocked ? 'owned' : 'locked'}"
                  data-${attrName}="${sk.id}"
                  data-skin-locked="${unlocked ? '0' : '1'}"
                  title="${titleText}"
                >
                  <i class="wr-skin-dot" style="background:${dotColor}"></i>
                  <span>${sk.id === 'classic' ? '经典' : sk.name}</span>
                  ${
                    !unlocked
                      ? `<em class="wr-skin-lock-tag">🔒${cost}◆</em>`
                      : isFullMesh
                        ? '<em>3D</em>'
                        : ''
                  }
                </button>`;
            })
            .join('')}
        </div>
      </div>`;
  }

  private buildSkinUnlockBarHtml(
    hero: HeroConfig,
    selectedSkinId: string,
    context: 'gallery' | 'draft' | 'online_draft',
  ): string {
    const prof = loadPlayerProfile();
    const sk = hero.skins?.find((s) => s.id === selectedSkinId);
    const showNotice = context !== 'gallery' && Boolean(this.skinDraftNotice);
    const isLocked = Boolean(sk && sk.id !== 'classic' && !isSkinUnlocked(hero.id, sk.id, prof));
    if (!isLocked && !showNotice) return '';
    if (!isLocked && showNotice) {
      return `
        <div class="wr-skin-unlock-bar ${this.skinDraftNoticeOk ? 'ok' : 'warn'}" id="wr-skin-unlock-bar">
          <span class="wr-skin-unlock-msg">${this.skinDraftNotice}</span>
        </div>`;
    }
    const cost = getSkinDiamondCost(sk!);
    const tierLabel = getSkinTierLabel(sk!);
    const enough = prof.yellowDiamonds >= cost;
    const msg =
      showNotice && this.skinDraftNotice
        ? this.skinDraftNotice
        : `🔒 试穿中：<b>${sk!.name}</b>（${tierLabel} · 需 <b>${cost}</b> 黄钻，当前 <b>${prof.yellowDiamonds}</b> ◆）`;
    return `
      <div class="wr-skin-unlock-bar ${enough ? 'can-buy' : 'locked'}" id="wr-skin-unlock-bar">
        <span class="wr-skin-unlock-msg">${msg}</span>
        <div class="wr-skin-unlock-actions">
          <button
            type="button"
            class="wr-skin-buy-btn ${enough ? 'ready' : 'short'}"
            data-inline-unlock-hero="${hero.id}"
            data-inline-unlock-skin="${sk!.id}"
          >
            ◆ ${cost} 解锁
          </button>
          ${
            context === 'gallery'
              ? `<button type="button" class="wr-skin-cdk-link" data-jump-drawer="cdk">CDK 兑黄钻</button>`
              : `<button type="button" class="wr-skin-classic-btn" data-revert-classic="${context}">切回经典</button>`
          }
        </div>
      </div>`;
  }

  private buildChampionsDrawerHtml(): string {
    const filteredGallery =
      this.galleryFilterRole === 'all'
        ? HERO_LIST
        : HERO_LIST.filter((h) => getWildRiftProfile(h.id).primaryPosition === this.galleryFilterRole);
    const active = getHeroConfig(this.galleryHeroId);
    const prof = getWildRiftProfile(this.galleryHeroId);
    const roleInfo = ROLE_META[prof.primaryPosition];
    const playerProf = loadPlayerProfile();
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-sheet-modal wr-gallery-modal" role="dialog" aria-label="英雄图鉴">
          <div class="wr-modal-header">
            <h2>英雄图鉴 · 官方 3D 模型观摩 (${HERO_LIST.length})</h2>
            <div class="wr-modal-header-right">
              <button type="button" class="wr-diamond-pill" data-jump-drawer="cdk" title="点击通过 CDK 兑换黄钻">
                ${SVG_CN_YELLOW_DIAMOND}
                <span>${playerProf.yellowDiamonds}</span>
                <em>+ CDK</em>
              </button>
              <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
            </div>
          </div>
          <div class="wr-draft-filter-bar wr-gallery-filter-bar" role="tablist" aria-label="按分路筛选图鉴英雄">
            <button type="button" class="wr-filter-chip ${this.galleryFilterRole === 'all' ? 'active' : ''}" data-gallery-filter="all">
              <img src="./assets/ui/lobby/pos_fill.png" alt="" />
              <span>全部 (${HERO_LIST.length})</span>
            </button>
            ${ALL_ROLES.map((r) => {
              const m = ROLE_META[r];
              const isAct = this.galleryFilterRole === r;
              const cnt = HERO_LIST.filter((h) => getWildRiftProfile(h.id).primaryPosition === r).length;
              return `
                <button type="button" class="wr-filter-chip ${isAct ? 'active' : ''}" data-gallery-filter="${r}">
                  <img src="${isAct ? m.activeIconPath : m.iconPath}" alt="" />
                  <span>${m.label} (${cnt})</span>
                </button>`;
            }).join('')}
          </div>
          <div class="wr-champ-drawer-body">
            <div class="wr-champ-mini-grid">
              ${filteredGallery
                .map((h) => {
                  const p = getWildRiftProfile(h.id);
                  const av = getHeroAvatarCandidates(h)[0] ?? h.avatarPath;
                  return `
                  <button type="button" class="wr-champ-tile ${h.id === this.galleryHeroId ? 'active' : ''}" data-gallery-hero="${h.id}">
                    <img src="${av}" alt="${h.name}" loading="lazy" />
                    <span>${h.name}</span>
                    ${h.skins && h.skins.length > 1 ? `<em class="wr-skin-count-pip">${h.skins.length - 1}皮</em>` : ''}
                    <img class="wr-champ-tile-pos" src="${ROLE_META[p.primaryPosition].iconPath}" alt="" />
                  </button>`;
                })
                .join('')}
            </div>
            <div class="wr-champ-inspector">
              <div class="wr-champ-insp-top">
                <img class="wr-champ-insp-av" src="${getHeroAvatarCandidates(active)[0] ?? active.avatarPath}" alt="${active.name}" />
                <div class="wr-champ-insp-title">
                  <h3>${active.name} <span>${active.title}</span></h3>
                  <div class="wr-champ-insp-sub">
                    <img src="${roleInfo.activeIconPath}" alt="" />
                    <span>${roleInfo.label} · ${prof.wrRoles.join('/')} · 难度 ${'★'.repeat(prof.difficulty)}${'☆'.repeat(3 - prof.difficulty)}</span>
                  </div>
                </div>
                <span class="wr-gallery-3d-tip">3D 模型可拖动 360° 旋转</span>
              </div>
              <div class="wr-gallery-3d-wrap">
                <div id="gallery-stage-3d" class="wr-stage-3d-host"></div>
                ${this.buildSkinStripHtml(active, this.gallerySkinId, 'gallery-skin', true)}
              </div>
              <div id="gallery-skin-unlock-slot">
                ${this.buildSkinUnlockBarHtml(active, this.gallerySkinId, 'gallery')}
              </div>
              <p class="wr-champ-insp-quote">“${prof.quote}” — ${prof.playstyleTip}</p>
              <div class="wr-champ-skill-grid">
                ${(['Q', 'W', 'E', 'R'] as SkillSlot[])
                  .map((slot) => {
                    const sk = active.skills[slot];
                    const icon = getSkillIconCandidates(active, slot)[0] ?? '';
                    return `
                      <div class="wr-champ-skill-box">
                        <img src="${icon}" alt="${sk.name}" />
                        <div>
                          <b>[${slot}] ${sk.name}</b>
                          <small>${sk.shortDesc}</small>
                        </div>
                      </div>`;
                  })
                  .join('')}
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private buildArmoryDrawerHtml(): string {
    const items = SHOP_ITEMS.filter((it) => this.armoryCategory === 'all' || it.category === this.armoryCategory)
      .map((it) => ({ item: it, eff: computeItemGoldEfficiency(it) }))
      .sort((a, b) => b.eff.efficiencyPct - a.eff.efficiencyPct);

    const tabs: ('all' | ItemCategory)[] = ['all', 'physical', 'magic', 'defense', 'boots'];
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-sheet-modal" role="dialog" aria-label="备战装备性价比库">
          <div class="wr-modal-header">
            <div>
              <h2>备战 · 手游装备性价比图鉴 (Gold Efficiency)</h2>
              <small style="display:flex;align-items:center;flex-wrap:wrap;gap:6px;font-size:10px;color:#93a6bd;margin-top:3px;">
                <span>局内基础散件 = 100.0% 基准 ·</span>
                <span style="display:inline-flex;align-items:center;gap:2px;"><img src="./assets/ui/stats/ad.png" width="12" height="12" alt="" />AD</span>
                <span style="display:inline-flex;align-items:center;gap:2px;"><img src="./assets/ui/stats/ap.png" width="12" height="12" alt="" />AP</span>
                <span style="display:inline-flex;align-items:center;gap:2px;"><img src="./assets/ui/stats/hp.png" width="12" height="12" alt="" />生命</span>
                <span style="display:inline-flex;align-items:center;gap:2px;"><img src="./assets/ui/stats/armor.png" width="12" height="12" alt="" />护甲</span>
                <span style="display:inline-flex;align-items:center;gap:2px;"><img src="./assets/ui/stats/mr.png" width="12" height="12" alt="" />魔抗</span>
                <span style="display:inline-flex;align-items:center;gap:2px;"><img src="./assets/ui/stats/as.png" width="12" height="12" alt="" />攻速</span>
                <span style="display:inline-flex;align-items:center;gap:2px;"><img src="./assets/ui/stats/ms.png" width="12" height="12" alt="" />移速</span>
              </small>
            </div>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>
          <div class="wr-armory-tabs">
            ${tabs
              .map(
                (cat) => `
              <button type="button" class="wr-armory-tab ${this.armoryCategory === cat ? 'active' : ''}" data-armory-cat="${cat}">
                ${ITEM_CATEGORY_LABELS[cat]}
              </button>`,
              )
              .join('')}
          </div>
          <div class="wr-armory-list">
            ${items
              .map(({ item, eff }) => {
                const comps = (item.buildsFrom ?? [])
                  .map((cid) => ITEM_BY_ID.get(cid)?.name)
                  .filter(Boolean)
                  .join(' + ');
                const gradeLabel = eff.grade === 'B' && item.tier === 1 ? '基础基准' : `性价比 ${eff.grade}`;
                return `
                  <div class="wr-armory-row">
                    <img class="wr-armory-icon" src="${item.localIconPath}" alt="${item.name}" />
                    <div class="wr-armory-info">
                      <div class="wr-armory-title">
                        <b>${item.name}</b>
                        <span class="wr-armory-cost">${item.cost}G</span>
                        ${comps ? `<em class="wr-armory-recipe">合成：${comps}</em>` : '<em class="wr-armory-recipe">基础散件</em>'}
                      </div>
                      <div class="wr-armory-stats">${eff.breakdown.join(' · ') || item.shortStats}</div>
                    </div>
                    <div class="wr-eff-badge grade-${eff.grade}" title="属性折合金币 ${eff.statValueGold}G / 售价 ${item.cost}G">
                      <strong>${eff.efficiencyPct.toFixed(1)}%</strong>
                      <small>${gradeLabel}</small>
                    </div>
                  </div>`;
              })
              .join('')}
          </div>
        </div>
      </div>
    `;
  }

  private bindInlineSkinUnlockInGallery(): void {
    const slot = this.container.querySelector<HTMLElement>('#gallery-skin-unlock-slot');
    if (!slot) return;
    slot.querySelector<HTMLButtonElement>('[data-inline-unlock-skin]')?.addEventListener('click', (ev) => {
      const btn = ev.currentTarget as HTMLButtonElement;
      const hid = btn.dataset.inlineUnlockHero as HeroId;
      const sid = btn.dataset.inlineUnlockSkin ?? 'classic';
      const hero = getHeroConfig(hid);
      const res = purchaseSkinWithDiamonds(hero, sid);
      if (res.ok) {
        audioManager.playSfx('lockin_click');
        this.gallerySkinId = sid;
        this.render();
      } else {
        audioManager.playSfx('ui_cancel');
        this.cdkFeedback = res.message;
        this.cdkFeedbackOk = false;
        this.homeDrawer = 'cdk';
        this.stage3d.unmount();
        this.render();
      }
    });
    slot.querySelector<HTMLButtonElement>('[data-jump-drawer]')?.addEventListener('click', (ev) => {
      const btn = ev.currentTarget as HTMLButtonElement;
      audioManager.playSfx('ui_click');
      this.stage3d.unmount();
      this.homeDrawer = btn.dataset.jumpDrawer as HomeDrawer;
      this.render();
    });
  }

  private bindHomeDrawerEvents(): void {
    const close = () => {
      this.homeDrawer = 'none';
      this.stage3d.unmount();
      audioManager.playSfx('ui_cancel');
      this.render();
    };
    this.container.querySelector('#btn-close-drawer')?.addEventListener('click', close);
    this.container.querySelector('#wr-drawer-backdrop')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) close();
    });

    if (this.homeDrawer === 'champions') {
      const host = this.container.querySelector<HTMLElement>('#gallery-stage-3d');
      if (host) {
        this.stage3d.mount(host, this.galleryHeroId, this.gallerySkinId);
      }
      this.bindInlineSkinUnlockInGallery();
      this.container.querySelectorAll<HTMLButtonElement>('[data-gallery-skin]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const sid = btn.dataset.gallerySkin ?? 'classic';
          this.gallerySkinId = sid;
          audioManager.playSfx('ui_click');
          this.container.querySelectorAll<HTMLButtonElement>('[data-gallery-skin]').forEach((el) => {
            el.classList.toggle('active', el.dataset.gallerySkin === sid);
          });
          const active = getHeroConfig(this.galleryHeroId);
          const slot = this.container.querySelector<HTMLElement>('#gallery-skin-unlock-slot');
          if (slot) {
            slot.innerHTML = this.buildSkinUnlockBarHtml(active, sid, 'gallery');
            this.bindInlineSkinUnlockInGallery();
          }
          void this.stage3d.loadChampion(this.galleryHeroId, sid);
        });
      });
    }

    if (this.homeDrawer === 'store') {
      this.container.querySelectorAll<HTMLButtonElement>('[data-store-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.storeFilter = btn.dataset.storeFilter as 'all' | 'epic' | 'chroma' | 'owned';
          audioManager.playSfx('ui_click');
          this.render();
        });
      });
      this.container.querySelectorAll<HTMLButtonElement>('[data-buy-skin]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const [hid, sid] = (btn.dataset.buySkin ?? '').split(':');
          if (!hid || !sid) return;
          const hero = getHeroConfig(hid as HeroId);
          const res = purchaseSkinWithDiamonds(hero, sid);
          this.storeFeedback = res.message;
          this.storeFeedbackOk = res.ok;
          audioManager.playSfx(res.ok ? 'lockin_click' : 'ui_cancel');
          this.render();
        });
      });
      this.container.querySelectorAll<HTMLButtonElement>('[data-try-skin]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const [hid, sid] = (btn.dataset.trySkin ?? '').split(':');
          if (!hid || !sid) return;
          this.galleryHeroId = hid as HeroId;
          this.gallerySkinId = sid;
          this.galleryFilterRole = 'all';
          this.homeDrawer = 'champions';
          audioManager.playSfx('ui_click');
          this.render();
        });
      });
    }

    if (this.homeDrawer === 'cdk') {
      const inp = this.container.querySelector<HTMLInputElement>('#wr-cdk-input');
      const doRedeem = () => {
        const raw = inp?.value ?? this.cdkInput;
        this.cdkInput = raw;
        const res = redeemYellowDiamondCdk(raw);
        this.cdkFeedback = res.message;
        this.cdkFeedbackOk = res.ok;
        if (res.ok) {
          this.cdkInput = '';
          audioManager.playSfx('lockin_click');
        } else {
          audioManager.playSfx('ui_cancel');
        }
        this.render();
      };
      inp?.addEventListener('input', () => {
        this.cdkInput = inp.value.toUpperCase();
        inp.value = this.cdkInput;
      });
      inp?.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') doRedeem();
      });
      this.container.querySelector('#btn-redeem-cdk')?.addEventListener('click', doRedeem);
    }

    this.container.querySelectorAll<HTMLButtonElement>('.wr-mode-card[data-pick-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.mapTheme = btn.dataset.pickMode as MapTheme;
        this.homeDrawer = 'none';
        audioManager.playSfx('ui_click');
        this.rebuildRoster();
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('.wr-filter-chip[data-gallery-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextFilter = btn.dataset.galleryFilter as 'all' | RoleSlotId;
        this.galleryFilterRole = nextFilter;
        const list =
          nextFilter === 'all'
            ? HERO_LIST
            : HERO_LIST.filter((h) => getWildRiftProfile(h.id).primaryPosition === nextFilter);
        if (list.length > 0 && !list.some((h) => h.id === this.galleryHeroId)) {
          this.galleryHeroId = list[0].id;
          this.gallerySkinId = getHeroConfig(this.galleryHeroId).skins?.[0]?.id ?? 'classic';
        }
        audioManager.playSfx('ui_click');
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('.wr-champ-tile[data-gallery-hero]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hid = btn.dataset.galleryHero as HeroId;
        this.galleryHeroId = hid;
        const h = getHeroConfig(hid);
        this.gallerySkinId = h.skins?.[0]?.id ?? 'classic';
        audioManager.playChampionChooseVo(h);
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('.wr-armory-tab[data-armory-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.armoryCategory = btn.dataset.armoryCat as 'all' | ItemCategory;
        audioManager.playSfx('ui_click');
        this.render();
      });
    });

    // Nickname save
    this.container.querySelector('#btn-save-nick')?.addEventListener('click', () => {
      const inp = this.container.querySelector<HTMLInputElement>('#wr-nick-input');
      if (inp && inp.value.trim()) {
        updatePlayerNickname(inp.value.trim());
        audioManager.playSfx('ui_click');
        this.homeDrawer = 'none';
        this.rebuildRoster();
        this.render();
      }
    });

    // Friends Room modal controls
    this.container.querySelectorAll<HTMLButtonElement>('[data-fmode]').forEach((b) => {
      b.addEventListener('click', () => {
        this.friendCreateMode = b.dataset.fmode as FriendRoomMode;
        audioManager.playSfx('ui_click');
        this.render();
      });
    });

    this.container.querySelector('#btn-create-friend-room')?.addEventListener('click', async () => {
      if (this.onlineConnecting) return;
      this.onlineError = '';
      this.onlineConnecting = true;
      this.onlineStageText = '正在创建零中继 6 位数字房号...';
      this.render();
      try {
        audioManager.playSfx('ui_click');
        await roomClient.createRoom(this.friendCreateMode);
      } catch (err) {
        this.onlineConnecting = false;
        this.onlineStageText = '';
        this.onlineError = err instanceof Error ? err.message : String(err);
        this.render();
      }
    });

    const triggerJoinRoom = async (rawCode?: string) => {
      if (this.onlineConnecting) return;
      const code = normalizeRoomCode6(rawCode ?? this.friendJoinCode);
      this.friendJoinCode = code;
      if (code.length !== 6) {
        this.onlineError = '请输入完整的 6 位数字房间号';
        this.render();
        return;
      }
      this.onlineError = '';
      this.onlineConnecting = true;
      this.onlineStageText = `正在搜寻 ${formatRoomCode6(code)} 房间...`;
      this.render();
      try {
        audioManager.playSfx('ui_click');
        await roomClient.joinRoom(code);
      } catch (err) {
        this.onlineConnecting = false;
        this.onlineStageText = '';
        this.onlineError = err instanceof Error ? err.message : String(err);
        this.render();
      }
    };

    const digitInputs = Array.from(this.container.querySelectorAll<HTMLInputElement>('.wr-code-digit'));
    const syncDigitsToState = () => {
      this.friendJoinCode = normalizeRoomCode6(digitInputs.map((d) => d.value).join(''));
      const joinBtn = this.container.querySelector<HTMLButtonElement>('#btn-join-friend-room');
      if (joinBtn) joinBtn.disabled = this.friendJoinCode.length !== 6 || this.onlineConnecting;
    };

    digitInputs.forEach((inp, idx) => {
      inp.addEventListener('input', () => {
        const digits = normalizeRoomCode6(inp.value);
        if (digits.length > 1) {
          // Handle pasting or fast multi-digit entry into any box
          const chars = digits.split('');
          for (let i = 0; i < digitInputs.length; i++) {
            digitInputs[i].value = chars[i] ?? '';
          }
          syncDigitsToState();
          const focusIdx = Math.min(5, chars.length);
          digitInputs[focusIdx]?.focus();
          return;
        }
        inp.value = digits;
        syncDigitsToState();
        if (digits.length === 1 && idx < digitInputs.length - 1) {
          digitInputs[idx + 1].focus();
        }
      });

      inp.addEventListener('keydown', (ev) => {
        if (ev.key === 'Backspace' && !inp.value && idx > 0) {
          digitInputs[idx - 1].value = '';
          digitInputs[idx - 1].focus();
          syncDigitsToState();
        } else if (ev.key === 'ArrowLeft' && idx > 0) {
          digitInputs[idx - 1].focus();
        } else if (ev.key === 'ArrowRight' && idx < digitInputs.length - 1) {
          digitInputs[idx + 1].focus();
        } else if (ev.key === 'Enter' && this.friendJoinCode.length === 6) {
          void triggerJoinRoom(this.friendJoinCode);
        }
      });

      inp.addEventListener('paste', (ev) => {
        const text = ev.clipboardData?.getData('text') ?? '';
        const digits = normalizeRoomCode6(text);
        if (digits.length > 0) {
          ev.preventDefault();
          for (let i = 0; i < digitInputs.length; i++) {
            digitInputs[i].value = digits[i] ?? '';
          }
          syncDigitsToState();
          digitInputs[Math.min(5, digits.length - 1)]?.focus();
        }
      });
    });

    this.container.querySelector('#btn-join-friend-room')?.addEventListener('click', () => {
      void triggerJoinRoom(this.friendJoinCode);
    });

    // Settings drawer controls (Quality, Sound Mute, Default Mode, Open Coven Video Picker)
    this.container.querySelectorAll('#init-quality-group .select-pill').forEach((el) => {
      el.addEventListener('click', () => {
        this.quality = (el as HTMLElement).dataset.q as QualityLevel;
        updatePlayerSettings({ preferredQuality: this.quality });
        audioManager.playSfx('ui_click');
        this.render();
      });
    });

    this.container.querySelector('#wr-home-mute')?.addEventListener('click', () => {
      audioManager.unlock();
      audioManager.toggleMute();
      this.render();
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-settings-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.mapTheme = btn.dataset.settingsMode as MapTheme;
        audioManager.playSfx('ui_click');
        this.rebuildRoster();
        this.render();
      });
    });

    this.container.querySelector('#btn-settings-open-bg')?.addEventListener('click', () => {
      audioManager.playSfx('ui_click');
      this.homeDrawer = 'none';
      this.bgPickerOpen = true;
      this.render();
    });

    // Backpack live wallpaper switcher
    this.container.querySelectorAll<HTMLButtonElement>('[data-backpack-bg]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioManager.playSfx('ui_click');
        const nextId = btn.dataset.backpackBg as LobbyBgThemeId;
        this.homeDrawer = 'none';
        this.setLobbyBgTheme(nextId);
      });
    });

    // Quick jump between drawers (e.g. Store -> Champions / Armory / Friends)
    this.container.querySelectorAll<HTMLButtonElement>('[data-jump-drawer]').forEach((btn) => {
      btn.addEventListener('click', () => {
        audioManager.playSfx('ui_click');
        this.homeDrawer = btn.dataset.jumpDrawer as HomeDrawer;
        this.render();
      });
    });

    // Lobby global chat send
    const sendLobbyChat = () => {
      const inp = this.container.querySelector<HTMLInputElement>('#wr-lobby-chat-input');
      const raw = (inp?.value ?? '').trim().replace(/[<>]/g, '').slice(0, 48);
      if (!raw) return;
      const nick = loadPlayerProfile().nickname;
      this.lobbyChatLines = [...this.lobbyChatLines.slice(-18), { tag: '综合', sender: nick, text: raw }];
      audioManager.playSfx('ui_click');
      this.render();
    };
    this.container.querySelector('#btn-lobby-chat-send')?.addEventListener('click', sendLobbyChat);
    this.container.querySelector<HTMLInputElement>('#wr-lobby-chat-input')?.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') sendLobbyChat();
    });
  }

  private buildNicknameDrawerHtml(): string {
    const prof = loadPlayerProfile();
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-mode-modal wr-nick-modal" role="dialog" aria-label="修改召唤师昵称">
          <div class="wr-modal-header">
            <h2>自定义召唤师昵称</h2>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>
          <p class="wr-modal-desc">你的昵称会持久化保存，并在好友开黑房间、局内头顶血条与战后 MVP 榜单中实时展示。</p>
          <div class="wr-nick-row">
            <input id="wr-nick-input" type="text" maxlength="14" value="${prof.nickname}" placeholder="输入 1~14 字昵称" />
            <button id="btn-save-nick" type="button" class="hex-btn primary">保存昵称</button>
          </div>
        </div>
      </div>`;
  }

  private buildFriendsDrawerHtml(): string {
    const clean = normalizeRoomCode6(this.friendJoinCode);
    const digits = Array.from({ length: 6 }, (_, i) => clean[i] ?? '');
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-sheet-modal wr-friends-modal" role="dialog" aria-label="好友开黑联机">
          <div class="wr-modal-header">
            <div>
              <h2>好友开黑房间 · 点对点直连</h2>
              <small style="font-size:10px;color:#93a6bd;">输入 6 位数字房号即可直连好友开黑，空余席位开局自动补齐智能 AI 队友与对手</small>
            </div>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>
          <div class="wr-friends-grid">
            <div class="wr-friends-panel">
              <h3>创建开黑房间</h3>
              <div class="wr-fmode-pills">
                <button type="button" class="select-pill ${this.friendCreateMode === 'coop_5v5' ? 'active' : ''}" data-fmode="coop_5v5">组队人机 5V5</button>
                <button type="button" class="select-pill ${this.friendCreateMode === 'custom_5v5' ? 'active' : ''}" data-fmode="custom_5v5">好友内战 5V5</button>
                <button type="button" class="select-pill ${this.friendCreateMode === 'aram_duel' ? 'active' : ''}" data-fmode="aram_duel">极地大乱斗</button>
              </div>
              <p class="wr-p2p-tip">创建后自动生成 <strong>6 位纯数字房间号</strong>，把房号告诉好友即可秒进房，缺人自动补齐 AI。</p>
              <button id="btn-create-friend-room" type="button" class="hex-btn primary wr-full-btn" ${this.onlineConnecting ? 'disabled' : ''}>
                ${this.onlineConnecting ? '正在建立房间...' : '创建房间 · 生成 6 位房号'}
              </button>
            </div>
            <div class="wr-friends-panel">
              <h3>输入 6 位数字房号加入</h3>
              <div class="wr-code6-grid" role="group" aria-label="6位数字房间号">
                ${digits
                  .map(
                    (d, idx) =>
                      `<input id="wr-code-digit-${idx}" class="wr-code-digit" type="text" inputmode="numeric" pattern="[0-9]*" maxlength="6" autocomplete="one-time-code" value="${d}" placeholder="•" aria-label="第${idx + 1}位房号" />`,
                  )
                  .join('')}
              </div>
              <button id="btn-join-friend-room" type="button" class="hex-btn primary wr-full-btn" ${clean.length !== 6 || this.onlineConnecting ? 'disabled' : ''}>
                ${this.onlineConnecting ? '正在直连房间...' : '立即加入好友房间'}
              </button>
              <small class="wr-p2p-foot">支持直接粘贴 6 位数字 · 无需中继服务器，点对点直连同步</small>
            </div>
          </div>
          <div id="wr-online-stage" class="wr-online-stage" style="display:${this.onlineStageText ? 'flex' : 'none'}">${this.onlineStageText}</div>
          ${this.onlineError ? `<div class="wr-online-err">${this.onlineError}</div>` : ''}
        </div>
      </div>`;
  }

  private buildHistoryDrawerHtml(): string {
    const history = loadPlayerProfile().history;
    const wins = history.filter((h) => h.won).length;
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-sheet-modal" role="dialog" aria-label="历史战绩档案">
          <div class="wr-modal-header">
            <div>
              <h2>召唤师历史战绩（最近 ${history.length} 局 · ${wins} 胜 ${history.length - wins} 负）</h2>
            </div>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>
          <div class="wr-history-list">
            ${
              history.length === 0
                ? '<div class="wr-history-empty">暂无历史对局记录，快去打一局峡谷或大乱斗吧！</div>'
                : history
                    .map((r) => {
                      const cfg = getHeroConfig(r.heroId);
                      const av = getHeroAvatarCandidates(cfg)[0] ?? cfg.avatarPath;
                      const mins = Math.floor(r.durationSec / 60);
                      const secs = String(r.durationSec % 60).padStart(2, '0');
                      return `
                        <div class="wr-history-row ${r.won ? 'win' : 'lose'}">
                          <img src="${av}" alt="${cfg.name}" />
                          <div class="wr-hist-main">
                            <b>${r.won ? '胜利' : '失败'} · ${cfg.name} ${r.mvpBadge ? `<span class="eog-medal ${r.mvpBadge.toLowerCase()}">${r.mvpBadge}</span>` : ''}</b>
                            <small>${r.mapTheme === 'mid' ? '5V5 峡谷' : '极地大乱斗'}${r.isMultiplayer ? ' · 联机' : ''} · ${mins}:${secs}</small>
                          </div>
                          <span class="wr-hist-kda">${r.kills}/${r.deaths}/${r.assists}</span>
                          <span class="wr-hist-dmg">输出 ${r.damageDealt}</span>
                          <span class="wr-hist-gold">${r.gold}G</span>
                        </div>`;
                    })
                    .join('')
            }
          </div>
        </div>
      </div>`;
  }

  private buildSettingsDrawerHtml(): string {
    const bgMeta = getLobbyBgThemeMeta(this.lobbyBgTheme);
    const muted = audioManager.isMuted();
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-mode-modal wr-cn-modal" role="dialog" aria-label="系统设置">
          <div class="wr-modal-header">
            <h2>系统设置</h2>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>
          <div class="wr-cn-settings-list">
            <div class="wr-cn-setting-row">
              <div class="wr-cn-setting-info">
                <strong>画面质量</strong>
                <small>切换 3D 峡谷渲染分辨率与特效档位</small>
              </div>
              <div class="wr-quality-tabs" id="init-quality-group">
                <button type="button" class="select-pill ${this.quality === 'low' ? 'active' : ''}" data-q="low">低</button>
                <button type="button" class="select-pill ${this.quality === 'medium' ? 'active' : ''}" data-q="medium">中</button>
                <button type="button" class="select-pill ${this.quality === 'high' ? 'active' : ''}" data-q="high">高</button>
              </div>
            </div>

            <div class="wr-cn-setting-row">
              <div class="wr-cn-setting-info">
                <strong>游戏声音与 BGM</strong>
                <small>控制大厅音乐、技能音效与英雄语音</small>
              </div>
              <button id="wr-home-mute" type="button" class="wr-cn-setting-toggle ${muted ? 'muted' : ''}">
                ${muted ? SVG_SOUND_OFF : SVG_SOUND_ON}
                <span>${muted ? '已静音' : '已开启'}</span>
              </button>
            </div>

            <div class="wr-cn-setting-row">
              <div class="wr-cn-setting-info">
                <strong>默认对战地图</strong>
                <small>点击「开始」进入房间时的默认模式</small>
              </div>
              <div class="wr-quality-tabs">
                <button type="button" class="select-pill ${this.mapTheme === 'mid' ? 'active' : ''}" data-settings-mode="mid">5V5 峡谷</button>
                <button type="button" class="select-pill ${this.mapTheme === 'aram' ? 'active' : ''}" data-settings-mode="aram">大乱斗</button>
              </div>
            </div>

            <div class="wr-cn-setting-row">
              <div class="wr-cn-setting-info">
                <strong>大厅动态视频壁纸</strong>
                <small>当前：${bgMeta.label}</small>
              </div>
              <button id="btn-settings-open-bg" type="button" class="wr-cn-setting-toggle">
                ${SVG_VIDEO_THEME}
                <span>切换主题</span>
              </button>
            </div>
          </div>
        </div>
      </div>`;
  }

  private buildEventsDrawerHtml(): string {
    const events = [
      { badge: '热门', title: '2021 魔女降临 · 动态大厅全系免费解锁', desc: '全员 / 阿狸 / 艾希 / 墨菲特 / 伊芙琳 / 蛇女 / 沃里克 7 套官方动态视频随时切换' },
      { badge: '福利', title: '35 位英雄五路均分全员免费畅玩', desc: '上单 / 中路 / 打野 / 射手 / 辅助各 7 位官方 3D 英雄全部开放试玩' },
      { badge: '等级', title: '等级 5 专属里程碑 · 寒冰射手艾希', desc: '累计完成对局升级即可领取专属头像框与蓝色晶石奖励' },
      { badge: '地图', title: '召唤师峡谷 1:1 地形全景开放', desc: '完整三路外/内/高地塔、基地门禁、双河道迅捷蟹与大小龙巢穴' },
    ];
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-sheet-modal wr-cn-modal" role="dialog" aria-label="活动中心">
          <div class="wr-modal-header">
            <h2>活动中心（8 项活动进行中）</h2>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>
          <div class="wr-cn-card-list">
            ${events
              .map(
                (ev) => `
              <div class="wr-cn-list-item">
                <span class="wr-cn-pill-tag">${ev.badge}</span>
                <div class="wr-cn-item-body">
                  <b>${ev.title}</b>
                  <small>${ev.desc}</small>
                </div>
              </div>`,
              )
              .join('')}
          </div>
        </div>
      </div>`;
  }

  private buildMailDrawerHtml(): string {
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-sheet-modal wr-cn-modal" role="dialog" aria-label="峡谷邮箱">
          <div class="wr-modal-header">
            <h2>召唤师邮箱</h2>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>
          <div class="wr-cn-card-list">
            <div class="wr-cn-list-item">
              <span class="wr-cn-pill-tag">系统</span>
              <div class="wr-cn-item-body">
                <b>欢迎来到召唤师峡谷手游端 · 新大厅上线</b>
                <small>保留 2021 魔女全系动态背景视频，全新国服原版大厅按钮与快捷入口已就绪，点击「快速开始」可直接开局人机对战。</small>
              </div>
            </div>
            <div class="wr-cn-list-item">
              <span class="wr-cn-pill-tag">奖励</span>
              <div class="wr-cn-item-body">
                <b>全英雄 35 位已自动发放至藏品</b>
                <small>所有官方 3D 英雄、国服选人语音及 2021 魔女动态主题均已免解锁开放。</small>
              </div>
            </div>
          </div>
        </div>
      </div>`;
  }

  private buildMissionsDrawerHtml(): string {
    const history = loadPlayerProfile().history;
    const total = history.length;
    const wins = history.filter((h) => h.won).length;
    const missions = [
      { title: '初入峡谷：完成 1 场 5V5 匹配或人机对局', cur: Math.min(1, total), max: 1, reward: '+150 晶石' },
      { title: '胜利号角：累计获得 3 场对局胜利', cur: Math.min(3, wins), max: 3, reward: '+300 晶石' },
      { title: '全能英雄：前往「藏品」观摩任意 3D 英雄', cur: 1, max: 1, reward: '已达成' },
    ];
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-sheet-modal wr-cn-modal" role="dialog" aria-label="每日任务">
          <div class="wr-modal-header">
            <h2>任务中心</h2>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>
          <div class="wr-cn-card-list">
            ${missions
              .map((m) => {
                const pct = Math.round((m.cur / m.max) * 100);
                return `
                  <div class="wr-cn-list-item">
                    <div class="wr-cn-item-body">
                      <b>${m.title}</b>
                      <div class="wr-cn-prog-track"><i style="width:${pct}%"></i></div>
                    </div>
                    <span class="wr-cn-reward-chip">${m.cur}/${m.max} · ${m.reward}</span>
                  </div>`;
              })
              .join('')}
          </div>
        </div>
      </div>`;
  }

  private buildBackpackDrawerHtml(): string {
    const classicBgSrc = this.mapTheme === 'mid' ? './assets/ui/client/sr_parties_bg.jpg' : './assets/ui/client/aram_parties_bg.jpg';
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-sheet-modal wr-cn-modal" role="dialog" aria-label="召唤师背包">
          <div class="wr-modal-header">
            <h2>召唤师背包 · 已解锁大厅动态背景 (${LOBBY_BG_THEMES.length})</h2>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>
          <div class="wr-bg-picker-grid wr-cn-backpack-grid">
            ${LOBBY_BG_THEMES.map((t) => {
              const thumb = t.posterPath ?? classicBgSrc;
              const active = t.id === this.lobbyBgTheme;
              return `
                <button type="button" class="wr-bg-option ${active ? 'active' : ''}" data-backpack-bg="${t.id}">
                  <div class="wr-bg-opt-thumb">
                    <img src="${thumb}" alt="${t.label}" loading="lazy" />
                    ${t.videoPath ? '<span class="wr-bg-live-dot">动态</span>' : '<span class="wr-bg-live-dot static">经典</span>'}
                  </div>
                  <div class="wr-bg-opt-meta">
                    <b>${t.label}</b>
                    <small>${active ? '当前使用中' : '点击一键应用'}</small>
                  </div>
                </button>`;
            }).join('')}
          </div>
        </div>
      </div>`;
  }

  private buildStoreDrawerHtml(): string {
    const prof = loadPlayerProfile();
    const allSkins: Array<{ hero: HeroConfig; skin: SkinOption; isEpic: boolean; cost: number; owned: boolean }> = [];
    for (const hero of HERO_LIST) {
      for (const skin of hero.skins ?? []) {
        if (skin.id === 'classic') continue;
        const isEpic = (skin.lolSkinIndex ?? 0) > 0;
        allSkins.push({
          hero,
          skin,
          isEpic,
          cost: getSkinDiamondCost(skin),
          owned: isSkinUnlocked(hero.id, skin.id, prof),
        });
      }
    }
    // Sort 3D Epic skins first, then Official Chromas
    allSkins.sort((a, b) => Number(b.isEpic) - Number(a.isEpic));
    const ownedCount = allSkins.filter((s) => s.owned).length;
    const epicCount = allSkins.filter((s) => s.isEpic).length;
    const chromaCount = allSkins.length - epicCount;

    const visibleSkins = allSkins.filter((item) => {
      if (this.storeFilter === 'epic') return item.isEpic;
      if (this.storeFilter === 'chroma') return !item.isEpic;
      if (this.storeFilter === 'owned') return item.owned;
      return true;
    });

    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-sheet-modal wr-cn-modal wr-store-modal" role="dialog" aria-label="黄钻皮肤商城">
          <div class="wr-modal-header">
            <div>
              <h2>峡谷黄钻皮肤商城 · 炫彩与 3D 史诗皮肤 (${ownedCount}/${allSkins.length})</h2>
              <small style="font-size:11px;color:#93a6bd;">全部 35 英雄默认配备原始皮肤；炫彩 (${CHROMA_SKIN_DIAMOND_COST}◆) 与 3D 史诗皮肤 (${EPIC_3D_SKIN_DIAMOND_COST}◆) 需使用黄钻永久解锁</small>
            </div>
            <div class="wr-modal-header-right">
              <button type="button" class="wr-diamond-pill" id="btn-store-open-cdk" data-jump-drawer="cdk" title="前往 CDK 兑换黄钻">
                ${SVG_CN_YELLOW_DIAMOND}
                <span id="wr-store-diamond-count">${prof.yellowDiamonds}</span>
                <em>CDK 获取</em>
              </button>
              <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
            </div>
          </div>

          <div class="wr-armory-tabs wr-store-tabs">
            <button type="button" class="wr-armory-tab ${this.storeFilter === 'all' ? 'active' : ''}" data-store-filter="all">全部皮肤 (${allSkins.length})</button>
            <button type="button" class="wr-armory-tab ${this.storeFilter === 'epic' ? 'active' : ''}" data-store-filter="epic">3D 史诗 (${epicCount}) · ${EPIC_3D_SKIN_DIAMOND_COST}◆</button>
            <button type="button" class="wr-armory-tab ${this.storeFilter === 'chroma' ? 'active' : ''}" data-store-filter="chroma">官方炫彩 (${chromaCount}) · ${CHROMA_SKIN_DIAMOND_COST}◆</button>
            <button type="button" class="wr-armory-tab ${this.storeFilter === 'owned' ? 'active' : ''}" data-store-filter="owned">已解锁 (${ownedCount})</button>
          </div>

          ${
            this.storeFeedback
              ? `<div class="wr-cdk-feedback ${this.storeFeedbackOk ? 'ok' : 'err'}" id="wr-store-feedback">
                  <span>${this.storeFeedback}</span>
                  ${!this.storeFeedbackOk ? `<button type="button" class="wr-skin-cdk-link" data-jump-drawer="cdk">立即 CDK 兑黄钻</button>` : ''}
                </div>`
              : ''
          }

          <div class="wr-store-skin-grid">
            ${
              visibleSkins.length === 0
                ? `<div class="wr-store-empty">当前分类暂无皮肤，请切换其他分页或前往 CDK 兑换黄钻解锁心仪皮肤！</div>`
                : visibleSkins
                    .map(({ hero, skin, isEpic, cost, owned }) => {
                      const imgSrc = skin.cardPath || getHeroAvatarCandidates(hero)[0] || hero.avatarPath;
                      const dotColor = skin.badgeColor ?? (isEpic ? '#F59E0B' : '#38BDF8');
                      const canAfford = prof.yellowDiamonds >= cost;
                      return `
                        <div class="wr-store-skin-card ${owned ? 'owned' : 'locked'} ${isEpic ? 'epic' : 'chroma'}" data-skin-card="${hero.id}:${skin.id}">
                          <div class="wr-store-skin-media">
                            <img src="${imgSrc}" alt="${hero.name} ${skin.name}" loading="lazy" />
                            <span class="wr-store-tier-badge ${isEpic ? 'epic' : 'chroma'}">${isEpic ? '3D 史诗' : '官方炫彩'}</span>
                            <span class="wr-store-lock-badge ${owned ? 'owned' : 'locked'}">${owned ? '✓ 已解锁' : `🔒 ${cost} 黄钻`}</span>
                          </div>
                          <div class="wr-store-skin-meta">
                            <div class="wr-store-skin-name">
                              <i class="wr-skin-dot" style="background:${dotColor}"></i>
                              <strong>${hero.name} · ${skin.name}</strong>
                            </div>
                            <div class="wr-store-skin-actions">
                              <button type="button" class="wr-store-try-btn" data-try-skin="${hero.id}:${skin.id}">3D 试穿</button>
                              ${
                                owned
                                  ? `<span class="wr-store-owned-chip">已永久拥有</span>`
                                  : `<button type="button" class="wr-store-buy-btn ${canAfford ? 'ready' : 'short'}" data-buy-skin="${hero.id}:${skin.id}">◆ ${cost} 解锁</button>`
                              }
                            </div>
                          </div>
                        </div>`;
                    })
                    .join('')
            }
          </div>
        </div>
      </div>`;
  }

  private buildCdkDrawerHtml(): string {
    const prof = loadPlayerProfile();
    const recent = [...prof.redeemedCdks].reverse().slice(0, 8);
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-mode-modal wr-cn-modal wr-cdk-modal" role="dialog" aria-label="黄钻 CDK 兑换中心">
          <div class="wr-modal-header">
            <h2>黄钻 CDK 兑换中心</h2>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>

          <div class="wr-cdk-balance-card">
            <div class="wr-cdk-balance-left">
              ${SVG_CN_YELLOW_DIAMOND}
              <div>
                <small>当前账号黄钻余额</small>
                <strong id="wr-cdk-diamond-balance">${prof.yellowDiamonds} <em>黄钻</em></strong>
              </div>
            </div>
            <button type="button" class="hex-btn primary" data-jump-drawer="store">前往皮肤商城</button>
          </div>

          <p class="wr-modal-desc">
            全部 35 位英雄默认免费使用<b>原始经典皮肤</b>；15 款官方炫彩皮肤（<b>${CHROMA_SKIN_DIAMOND_COST} 黄钻</b>）与 4 款 3D 史诗皮肤（<b>${EPIC_3D_SKIN_DIAMOND_COST} 黄钻</b>）需使用黄钻解锁。<br/>
            黄钻<b>仅支持通过 CDK 兑换获取</b>，支持官方新手礼包 CDK 与房主签发专属 CDK（每枚 CDK 单账号限领 1 次，离线加密验签即时到账）。
          </p>

          <div class="wr-cdk-input-row">
            <input
              id="wr-cdk-input"
              type="text"
              maxlength="24"
              autocomplete="off"
              spellcheck="false"
              value="${this.cdkInput}"
              placeholder="输入黄钻 CDK（如 WR26-XXXX-XXXX-XXXX）"
            />
            <button id="btn-redeem-cdk" type="button" class="hex-btn primary">立即兑换</button>
          </div>

          ${
            this.cdkFeedback
              ? `<div id="wr-cdk-feedback" class="wr-cdk-feedback ${this.cdkFeedbackOk ? 'ok' : 'err'}">${this.cdkFeedback}</div>`
              : `<div id="wr-cdk-feedback" class="wr-cdk-feedback idle">请输入有效 CDK 兑换码（不区分大小写，自动忽略连字符）</div>`
          }

          <div class="wr-cdk-history">
            <div class="wr-cdk-history-head">
              <b>已兑换记录 (${prof.redeemedCdks.length})</b>
              <small>已解锁皮肤：${prof.unlockedSkins.length} / 19</small>
            </div>
            ${
              recent.length === 0
                ? `<div class="wr-cdk-history-empty">暂无 CDK 兑换记录</div>`
                : `<div class="wr-cdk-history-list">
                    ${recent
                      .map((r) => {
                        const dt = new Date(r.redeemedAt);
                        const timeStr = `${dt.getMonth() + 1}/${dt.getDate()} ${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
                        return `
                          <div class="wr-cdk-history-row">
                            <span class="wr-cdk-code">${r.code}</span>
                            <span class="wr-cdk-label">${r.label}</span>
                            <strong class="wr-cdk-amt">+${r.diamonds}◆</strong>
                            <small>${timeStr}</small>
                          </div>`;
                      })
                      .join('')}
                  </div>`
            }
          </div>
        </div>
      </div>`;
  }

  private buildChatDrawerHtml(): string {
    return `
      <div class="wr-modal-backdrop" id="wr-drawer-backdrop">
        <div class="wr-mode-modal wr-cn-modal" role="dialog" aria-label="综合频道聊天">
          <div class="wr-modal-header">
            <h2>综合频道</h2>
            <button type="button" class="wr-close-btn" id="btn-close-drawer" title="关闭"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
          </div>
          <div class="wr-cn-chat-log">
            ${this.lobbyChatLines
              .map(
                (line) => `
              <div class="wr-cn-chat-row">
                <span class="wr-cn-chat-tag">${line.tag}</span>
                <span>${line.sender ? `<b>${line.sender}:</b> ` : ''}${line.text}</span>
              </div>`,
              )
              .join('')}
          </div>
          <div class="wr-nick-row">
            <input id="wr-lobby-chat-input" type="text" maxlength="48" placeholder="在综合频道发言..." />
            <button id="btn-lobby-chat-send" type="button" class="hex-btn primary">发送</button>
          </div>
        </div>
      </div>`;
  }

  /* ============================================================================
   * 1B. LIVE ONLINE FRIEND ROOM & SYNCED MULTIPLAYER DRAFT
   * ============================================================================ */
  private renderOnlineRoom(): void {
    const st = this.onlineState;
    if (!st) {
      this.phase = 'home';
      this.renderHomeLobby();
      return;
    }
    const myPeerId = loadPlayerProfile().clientId;
    const isHost = st.hostPeerId === myPeerId;
    const mySeat = st.seats.find((s) => s.peerId === myPeerId);
    const blues = st.seats.filter((s) => s.team === 'blue');
    const reds = st.seats.filter((s) => s.team === 'red');
    const humanCount = st.seats.filter((s) => s.peerId !== null).length;
    const aiCount = Math.max(0, st.seats.length - humanCount);
    const formattedCode = formatRoomCode6(st.roomCode);

    const renderSeat = (seat: RoomStateSnapshot['seats'][number]) => {
      const isMe = seat.peerId === myPeerId;
      const isHuman = seat.peerId !== null;
      const isHostSeat = seat.peerId === st.hostPeerId;
      const role = ROLE_META[seat.role];
      const canSwitch = !isHuman && (st.mode !== 'coop_5v5' || seat.team === 'blue');
      const canKick = isHost && isHuman && !isHostSeat;
      return `
        <div class="or-seat wr-custom-row ${seat.team} ${isMe ? 'me' : ''} ${isHuman ? 'human' : 'bot'}">
          <div class="wr-custom-lead">
            ${isHostSeat ? '<img class="wr-custom-captain" src="./assets/ui/lobby/crown.png" alt="房主" />' : `<img class="or-role-ico" src="${role?.iconPath ?? './assets/ui/lobby/pos_middle.png'}" alt="${role?.short ?? ''}" />`}
          </div>
          <div class="wr-custom-av ${isHuman ? 'filled' : 'empty'}">
            ${
              isHuman
                ? `<img class="wr-custom-av-img" src="./assets/ui/lobby/summoner_icon.jpg" alt="${seat.displayName}" /><img class="wr-custom-av-ring" src="./assets/ui/client/captain_icon_frame.png" alt="" />`
                : `<img class="wr-custom-av-empty" src="./assets/ui/client/player_empty.png" alt="" />`
            }
          </div>
          <div class="or-seat-meta">
            <b>${isHuman ? `${seat.displayName}${isMe ? ' (你)' : ''}` : `AI 智能${seat.team === 'blue' ? '队友' : '对手'}`}</b>
            <small>${isHuman ? `${role?.label ?? '中路'} · ${seat.ready || isHostSeat ? '已就绪' : '待准备'}` : `${role?.label ?? '中路'} · 缺人自动补齐 AI`}</small>
          </div>
          <div class="wr-custom-actions">
            ${canSwitch ? `<button type="button" class="or-seat-btn" data-switch-seat="${seat.seatIndex}" title="换到此位置">换位</button>` : ''}
            ${canKick ? `<button type="button" class="or-seat-btn danger" data-kick-seat="${seat.seatIndex}">踢出</button>` : ''}
          </div>
        </div>`;
    };

    const modeTitle =
      st.mode === 'coop_5v5' ? '好友打人机' : st.mode === 'custom_5v5' ? '好友自定义' : '极地大乱斗';
    const modeSub =
      st.mode === 'coop_5v5' ? '5V5 召唤师峡谷 · 组队人机' : st.mode === 'custom_5v5' ? '5V5 征召内战 · 镜像视角' : '嚎哭深渊 · 极速对决';

    this.container.innerHTML = `
      <div class="wr-room-root wr-custom-room-1to1 online-room-root">
        <div class="wr-room-bg">
          <img src="${st.mapTheme === 'aram' ? './assets/ui/client/aram_parties_bg.jpg' : './assets/ui/client/sr_gameflow_bg.jpg'}" alt="" />
          <div class="wr-room-scrim light"></div>
        </div>

        <div class="wr-custom-main-pane">
          <!-- 1:1 Wild Rift 顶部悬浮弧形模式标签 + 6位纯数字房号 + P2P直连标 -->
          <header class="wr-top-arch-wrap">
            <div class="wr-arched-header-tab">
              <button id="btn-leave-online-room" type="button" class="wr-arch-icon-btn" title="退出房间">
                <img src="./assets/ui/lobby/back.png" alt="退出" />
              </button>
              <div class="wr-arch-title-stack">
                <strong>${modeTitle} · 房号 <span id="or-room-code" data-raw-code="${st.roomCode}">${formattedCode}</span></strong>
                <small>${modeSub} · <span id="or-p2p-badge" class="or-p2p-badge">${roomClient.getTransportBadgeText()}</span></small>
              </div>
              <button id="btn-copy-code" type="button" class="wr-arch-copy-btn" title="复制 6 位数字房号">复制房号</button>
              <button id="btn-copy-invite" type="button" class="wr-arch-copy-btn secondary" title="复制一键直连邀请链接">复制链接</button>
            </div>
            ${
              isHost
                ? `<div class="wr-inline-mode-tabs">
                    <button type="button" class="wr-flat-tab ${st.mode === 'coop_5v5' ? 'active' : ''}" data-omode="coop_5v5">打人机</button>
                    <button type="button" class="wr-flat-tab ${st.mode === 'custom_5v5' ? 'active' : ''}" data-omode="custom_5v5">5V5内战</button>
                    <button type="button" class="wr-flat-tab ${st.mode === 'aram_duel' ? 'active' : ''}" data-omode="aram_duel">大乱斗</button>
                  </div>`
                : ''
            }
          </header>

          <!-- 1:1 custom-mode.png：两列无边框细线 5v5 席位列表 -->
          <section class="or-teams wr-custom-teams">
            <div class="or-team-col blue">
              <div class="wr-custom-col-label blue">蓝方队伍 · ${blues.filter((s) => s.peerId).length} 真人 / ${blues.filter((s) => !s.peerId).length} AI补位</div>
              <div class="or-seat-list">${blues.map(renderSeat).join('')}</div>
            </div>
            <div class="or-team-col red">
              <div class="wr-custom-col-label red">红方队伍 · ${reds.filter((s) => s.peerId).length} 真人 / ${reds.filter((s) => !s.peerId).length} AI补位</div>
              <div class="or-seat-list">${reds.map(renderSeat).join('')}</div>
            </div>
          </section>

          <div class="wr-custom-bottom-strip">
            <span class="wr-bottom-hint-box">${this.onlineToast || `把 6 位数字房号【${formattedCode}】告诉好友即可秒进房 · 缺人开局自动补齐智能 AI`}</span>
          </div>
        </div>

        <!-- 1:1 custom-mode.png 右侧全高深色半透聊天侧栏 + 贴边锐利 START MATCH -->
        <aside class="or-chat-panel wr-right-social-drawer">
          <div class="wr-drawer-head">
            <span class="wr-drawer-tab active">房间频道 (${humanCount}真人 · ${aiCount}AI)</span>
          </div>
          <div class="or-chat-log" id="or-chat-log">
            ${
              st.chat.length > 0
                ? st.chat.map((c) => `<div class="or-chat-line"><b>${c.sender}:</b> ${c.text}</div>`).join('')
                : '<div class="or-chat-empty">房间已就绪，输入 6 位房号即可加入，空位自动补齐 AI！</div>'
            }
          </div>
          <div class="or-chat-input-row">
            <input id="or-chat-input" type="text" maxlength="50" placeholder="发消息喊朋友换位..." />
            <button id="btn-or-chat-send" type="button" class="wr-flat-send-btn">发</button>
          </div>
          <div class="wr-drawer-cta-foot">
            ${
              isHost
                ? `<button id="btn-online-start-draft" type="button" class="wr-flush-cta-btn">
                    <strong>开始选人 (${humanCount}真人+${aiCount}AI)</strong>
                    <small>START MATCH</small>
                  </button>`
                : `<button id="btn-online-toggle-ready" type="button" class="wr-flush-cta-btn ${mySeat?.ready ? 'ready' : ''}">
                    <strong>${mySeat?.ready ? '已准备 · 待房主开始' : '点击准备'}</strong>
                    <small>${mySeat?.ready ? 'READY' : 'PREPARE'}</small>
                  </button>`
            }
          </div>
        </aside>
      </div>`;

    this.container.querySelector('#btn-leave-online-room')?.addEventListener('click', () => {
      roomClient.disconnect(true);
      this.onlineState = null;
      this.phase = 'home';
      this.render();
    });

    this.container.querySelector('#btn-copy-code')?.addEventListener('click', () => {
      void navigator.clipboard?.writeText(st.roomCode).catch(() => {});
      this.onlineToast = `6 位房间号已复制：${formattedCode}`;
      audioManager.playSfx('ui_click');
      this.render();
      window.setTimeout(() => {
        this.onlineToast = '';
        if (this.phase === 'online_room') this.render();
      }, 3000);
    });

    this.container.querySelector('#btn-copy-invite')?.addEventListener('click', () => {
      const link = buildInviteLink(st.roomCode);
      void navigator.clipboard?.writeText(link).catch(() => {});
      this.onlineToast = `直连邀请链接已复制（房号 ${formattedCode}）`;
      audioManager.playSfx('ui_click');
      this.render();
      window.setTimeout(() => {
        this.onlineToast = '';
        if (this.phase === 'online_room') this.render();
      }, 3000);
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-omode]').forEach((b) => {
      b.addEventListener('click', () => {
        roomClient.send({ type: 'set_mode', mode: b.dataset.omode as FriendRoomMode });
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-switch-seat]').forEach((b) => {
      b.addEventListener('click', () => {
        roomClient.send({ type: 'switch_seat', seatIndex: Number(b.dataset.switchSeat) });
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-kick-seat]').forEach((b) => {
      b.addEventListener('click', () => {
        roomClient.send({ type: 'kick_seat', seatIndex: Number(b.dataset.kickSeat) });
      });
    });

    const chatInp = this.container.querySelector<HTMLInputElement>('#or-chat-input');
    const sendMsg = () => {
      const txt = chatInp?.value.trim() ?? '';
      if (!txt) return;
      roomClient.send({ type: 'room_chat', text: txt });
      if (chatInp) chatInp.value = '';
    };
    this.container.querySelector('#btn-or-chat-send')?.addEventListener('click', sendMsg);
    chatInp?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') sendMsg();
    });

    this.container.querySelector('#btn-online-toggle-ready')?.addEventListener('click', () => {
      audioManager.playSfx('ui_click');
      roomClient.send({ type: 'toggle_ready' });
    });

    this.container.querySelector('#btn-online-start-draft')?.addEventListener('click', () => {
      audioManager.playSfx('match_accept');
      roomClient.send({ type: 'start_draft' });
    });
  }

  private renderOnlineDraft(): void {
    const st = this.onlineState;
    if (!st) {
      this.phase = 'home';
      this.renderHomeLobby();
      return;
    }
    const myPeerId = loadPlayerProfile().clientId;
    const isHost = st.hostPeerId === myPeerId;
    const mySeat = st.seats.find((s) => s.peerId === myPeerId) ?? st.seats[0];
    const hasPickedHero = Boolean(mySeat.heroId);
    const hero = mySeat.heroId ? getHeroConfig(mySeat.heroId) : null;
    const isFullRift = st.mapTheme === 'mid';
    const myTeamSeats = st.seats.filter((s) => s.team === mySeat.team);
    const enemyTeamSeats = st.seats.filter((s) => s.team !== mySeat.team);
    const flashIcon = getSummonerIconCandidates('flash')[0] ?? './assets/ui/skills/summoner_flash.png';

    const renderAllySlot = (seat: RoomStateSnapshot['seats'][number]) => {
      const role = ROLE_META[seat.role];
      const isMe = seat.peerId === myPeerId;
      const isEmpty = !seat.heroId;
      const cfg = seat.heroId ? getHeroConfig(seat.heroId) : null;
      const av = cfg ? (getHeroAvatarCandidates(cfg)[0] ?? cfg.avatarPath) : './assets/ui/client/player_empty.png';
      const isPicking = Boolean(seat.peerId && !seat.locked);
      const secIcon = getSummonerIconCandidates(seat.secondarySummoner ?? 'ignite')[0] ?? './assets/ui/skills/summoner_ignite.png';
      return `
        <div class="wr-cs-ally-row ${seat.team} ${isMe ? 'human active' : ''} ${isEmpty ? 'empty-pick' : ''} ${isPicking ? 'picking-now' : ''}">
          <div class="wr-cs-sum-stack">
            <img src="${secIcon}" alt="" />
            <img src="${flashIcon}" alt="闪现" />
          </div>
          <div class="wr-cs-av-circle">
            <img class="wr-cs-av-img ${isEmpty ? 'placeholder' : ''}" src="${av}" alt="${cfg?.name ?? '待选'}" />
            <img class="wr-cs-av-ring" src="./assets/ui/client/summoner_icon_ring.png" alt="" />
            ${isPicking ? `<img class="wr-cs-av-spin" src="./assets/ui/client/slot_spinner_gold.png" alt="" />` : ''}
          </div>
          <div class="wr-cs-ally-meta">
            <b>${cfg ? `${cfg.name}${seat.peerId && seat.locked ? ' ✓' : ''}` : isMe ? '正在选人...' : '等待选人...'}</b>
            <small>${seat.displayName} · ${role.short}</small>
          </div>
        </div>`;
    };

    const renderEnemyChip = (seat: RoomStateSnapshot['seats'][number]) => {
      const cfg = seat.heroId ? getHeroConfig(seat.heroId) : null;
      const av = cfg ? (getHeroAvatarCandidates(cfg)[0] ?? cfg.avatarPath) : './assets/ui/client/player_empty.png';
      return `
        <div class="wr-cs-enemy-pip ${cfg ? 'picked' : ''}" title="${cfg ? `${cfg.name} (${seat.displayName})` : '敌方待选'}">
          <img src="${av}" alt="${cfg?.name ?? '?'}" />
        </div>`;
    };

    const inspectKey = this.draftInspectSkill;
    const inspectTitle = hero
      ? inspectKey === 'P'
        ? `[被动] ${hero.passive.name}`
        : `[${inspectKey}] ${hero.skills[inspectKey].name}`
      : '请选择你的英雄';
    const inspectDesc = hero
      ? inspectKey === 'P'
        ? hero.passive.desc
        : hero.skills[inspectKey].detailDesc || hero.skills[inspectKey].shortDesc
      : '点击中间英雄头像预选出战英雄，右侧可查看完整被动与 QWER 技能详情。';

    this.container.innerHTML = `
      <div class="wr-cs-root">
        <div class="wr-cs-bg" aria-hidden="true">
          <img src="${isFullRift ? './assets/ui/client/sr_parties_bg.jpg' : './assets/ui/client/aram_parties_bg.jpg'}" alt="" />
          <div class="wr-cs-bg-scrim"></div>
        </div>

        <header class="wr-cs-header">
          <div class="wr-cs-head-left">
            <span class="wr-cs-room-tag">好友房 ${st.roomCode} · ${mySeat.team === 'red' ? '红方' : '蓝方'}</span>
          </div>
          <div class="wr-cs-title-center">
            <span class="wr-gold-elbow left"></span>
            <div class="wr-cs-title-stack">
              <h1>选择你的英雄!</h1>
              <span class="wr-cs-big-timer">${mySeat.locked ? '就绪' : 'BP'}</span>
            </div>
            <span class="wr-gold-elbow right"></span>
          </div>
          <div class="wr-cs-head-right">
            ${hero ? `<button id="btn-online-toggle-3d" type="button" class="wr-ghost-link ${this.draftShow3dModal ? 'active' : ''}">3D 展示</button>` : ''}
            ${isHost ? '<button id="btn-online-force-launch" type="button" class="wr-ghost-link gold">立即开战</button>' : ''}
            <button id="btn-online-back-room" type="button" class="wr-ghost-link">↩ 返回房间</button>
          </div>
        </header>

        <div class="wr-cs-body draft-body">
          <aside class="wr-cs-left-col draft-team-col blue">
            <div class="wr-cs-ally-list">${myTeamSeats.map(renderAllySlot).join('')}</div>
          </aside>

          <main class="wr-cs-center-col draft-center-col">
            <img class="wr-cs-compass-ring" src="./assets/ui/client/ring_splash_dashed.png" alt="" aria-hidden="true" />
            ${
              isFullRift
                ? `
              <div class="wr-draft-filter-bar wr-cs-filter-icons" role="tablist" aria-label="联机按分路筛选英雄">
                <button type="button" class="wr-filter-chip ${this.onlineDraftFilterRole === 'all' ? 'active' : ''}" data-ofilter="all" title="全部英雄 (${HERO_LIST.length})">
                  <img src="./assets/ui/lobby/pos_fill.png" alt="全部" />
                  <span>全部<em>${HERO_LIST.length}</em></span>
                </button>
                ${ALL_ROLES.map((r) => {
                  const m = ROLE_META[r];
                  const act = this.onlineDraftFilterRole === r;
                  const cnt = HERO_LIST.filter((h) => getWildRiftProfile(h.id).primaryPosition === r).length;
                  return `
                    <button type="button" class="wr-filter-chip ${act ? 'active' : ''}" data-ofilter="${r}" title="${m.label} (${cnt})">
                      <img src="${act ? m.activeIconPath : m.iconPath}" alt="${m.label}" />
                      <span>${m.short}<em>${cnt}</em></span>
                    </button>`;
                }).join('')}
              </div>`
                : ''
            }
            <div class="hero-grid draft-grid wr-cs-square-grid" id="online-hero-grid"></div>

            <div class="wr-cs-lock-dock">
              <button id="btn-online-lock" type="button" class="official-lockin-btn ${!hasPickedHero ? 'disabled' : mySeat.locked ? 'locked' : ''}" ${!hasPickedHero ? 'disabled' : ''}>
                <img class="lockin-bg-img" src="${!hasPickedHero ? './assets/ui/client/btn_lockin_disable.png' : './assets/ui/client/btn_lockin.png'}" alt="" />
                <span>${!hasPickedHero ? '请先选英雄' : mySeat.locked ? '已锁定 · 待好友' : `锁定 ${hero!.name}`}</span>
              </button>
            </div>
          </main>

          <aside class="wr-cs-right-col draft-team-col red">
            <div class="wr-cs-enemy-strip">
              <span class="wr-cs-enemy-label">敌方 (${enemyTeamSeats.length})</span>
              <div class="wr-cs-enemy-pips">${enemyTeamSeats.map(renderEnemyChip).join('')}</div>
            </div>

            <div class="wr-cs-hero-panel">
              <div class="wr-cs-hero-head">
                <img class="wr-cs-hero-role-ico" src="${ROLE_META[mySeat.role].activeIconPath}" alt="" />
                <h2>${hero ? hero.name : '待选英雄'}</h2>
                <small>${hero ? hero.title : ROLE_META[mySeat.role].label}</small>
              </div>
              <div class="wr-cs-gold-rule"></div>
              <div class="wr-cs-skill-orbs" id="online-skills-list"></div>
              <div class="wr-cs-skill-copy">
                <h3>${inspectTitle}</h3>
                <p>${inspectDesc}</p>
              </div>
              ${hero ? this.buildSkinStripHtml(hero, this.onlinePreviewSkinId ?? mySeat.skinId ?? 'classic', 'odraft-skin') : ''}
              ${hero ? this.buildSkinUnlockBarHtml(hero, this.onlinePreviewSkinId ?? mySeat.skinId ?? 'classic', 'online_draft') : ''}
            </div>

            <div class="wr-cs-loadout-bar draft-bottom-bar">
              <div class="keystone-icon-picker" id="online-keystone-select" title="核心基石符文">
                ${KEYSTONE_LIST.map(
                  (k) => `
                  <button type="button" class="rune-chip ${k.id === mySeat.keystoneId ? 'active' : ''}" data-orune="${k.id}" title="${k.name}：${k.desc}">
                    <img src="${k.iconPath}" alt="${k.name}" />
                  </button>`,
                ).join('')}
              </div>
              <div class="summoner-picker">
                <button type="button" class="sum-chip ${mySeat.secondarySummoner === 'ignite' ? 'active' : ''}" data-osum="ignite" title="引燃"><img src="./assets/ui/skills/summoner_ignite.png" alt="引燃" /></button>
                <button type="button" class="sum-chip ${mySeat.secondarySummoner === 'heal' ? 'active' : ''}" data-osum="heal" title="治疗"><img src="./assets/ui/skills/summoner_heal.png" alt="治疗" /></button>
                ${isFullRift ? `<button type="button" class="sum-chip ${mySeat.secondarySummoner === 'smite' ? 'active' : ''}" data-osum="smite" title="惩戒"><img src="./assets/ui/summoners/smite.png" alt="惩戒" /></button>` : ''}
              </div>
            </div>
          </aside>
        </div>
        ${
          this.draftShow3dModal && hero
            ? `<div class="wr-modal-backdrop" id="draft-3d-backdrop">
                <div class="draft-3d-modal">
                  <div class="wr-modal-header">
                    <h2>${hero.name} · ${hero.title}（3D 官模可拖动旋转）</h2>
                    <button type="button" class="wr-close-btn" id="btn-close-draft-3d"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
                  </div>
                  <div id="draft-stage-3d" class="wr-stage-3d-host large"></div>
                  ${this.buildSkinStripHtml(hero, this.onlinePreviewSkinId ?? mySeat.skinId ?? 'classic', 'odraft-skin', true)}
                  ${this.buildSkinUnlockBarHtml(hero, this.onlinePreviewSkinId ?? mySeat.skinId ?? 'classic', 'online_draft')}
                </div>
              </div>`
            : ''
        }
      </div>`;

    if (this.draftShow3dModal && hero) {
      const host = this.container.querySelector<HTMLElement>('#draft-stage-3d');
      if (host) this.stage3d.mount(host, hero.id, this.onlinePreviewSkinId ?? mySeat.skinId ?? 'classic');
      const close3d = () => {
        this.draftShow3dModal = false;
        this.stage3d.unmount();
        this.render();
      };
      this.container.querySelector('#btn-close-draft-3d')?.addEventListener('click', close3d);
      this.container.querySelector('#draft-3d-backdrop')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) close3d();
      });
    }

    const onlineSkills = this.container.querySelector('#online-skills-list');
    if (onlineSkills && hero) {
      const slots: Array<'P' | SkillSlot> = ['P', 'Q', 'W', 'E', 'R'];
      for (const sl of slots) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `wr-cs-skill-orb ${this.draftInspectSkill === sl ? 'active' : ''}`;
        const img = document.createElement('img');
        if (sl === 'P') {
          img.src = `./assets/ui/passives/${hero.id}_passive.png`;
          img.alt = hero.passive.name;
        } else {
          bindImageWithFallback(img, getSkillIconCandidates(hero, sl));
          img.alt = hero.skills[sl].name;
        }
        const badge = document.createElement('span');
        badge.textContent = sl;
        btn.append(img, badge);
        btn.addEventListener('click', () => {
          this.draftInspectSkill = sl;
          audioManager.playSfx('ui_click');
          this.render();
        });
        onlineSkills.appendChild(btn);
      }
    }

    this.container.querySelectorAll<HTMLButtonElement>('.wr-filter-chip[data-ofilter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.onlineDraftFilterRole = btn.dataset.ofilter as 'all' | RoleSlotId;
        audioManager.playSfx('ui_click');
        this.render();
      });
    });

    const onlineVisible =
      !isFullRift || this.onlineDraftFilterRole === 'all'
        ? HERO_LIST
        : HERO_LIST.filter((h) => getWildRiftProfile(h.id).primaryPosition === this.onlineDraftFilterRole);

    const grid = this.container.querySelector('#online-hero-grid')!;
    for (const h of onlineVisible) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `hero-card wr-cs-tile ${h.id === mySeat.heroId ? 'selected-player' : ''}`;
      btn.dataset.heroId = h.id;
      const frame = document.createElement('div');
      frame.className = 'wr-cs-tile-frame';
      const img = document.createElement('img');
      img.className = 'hero-card-img';
      img.loading = 'lazy';
      img.alt = h.name;
      bindImageWithFallback(img, getHeroAvatarCandidates(h));
      frame.appendChild(img);
      if (h.skins && h.skins.length > 1) {
        const sp = document.createElement('em');
        sp.className = 'wr-skin-count-pip';
        sp.textContent = `${h.skins.length - 1}皮`;
        frame.appendChild(sp);
      }
      const label = document.createElement('span');
      label.className = 'wr-cs-tile-name';
      label.textContent = h.name;
      btn.append(frame, label);
      btn.addEventListener('click', () => {
        audioManager.unlock();
        audioManager.playChampionChooseVo(h);
        this.draftInspectSkill = 'P';
        this.onlinePreviewSkinId = null;
        this.skinDraftNotice = '';
        const defSkin = 'classic';
        roomClient.send({ type: 'update_pick', heroId: h.id, skinId: defSkin, keystoneId: getRecommendedKeystone(h.id), locked: false });
      });
      grid.appendChild(btn);
    }

    this.container.querySelectorAll<HTMLButtonElement>('[data-odraft-skin]').forEach((b) => {
      b.addEventListener('click', () => {
        if (!hero) return;
        const sid = b.dataset.odraftSkin ?? 'classic';
        audioManager.playSfx('ui_click');
        if (isSkinUnlocked(hero.id, sid)) {
          this.onlinePreviewSkinId = null;
          this.skinDraftNotice = '';
          roomClient.send({ type: 'update_pick', skinId: sid });
          this.container.querySelectorAll<HTMLButtonElement>('[data-odraft-skin]').forEach((el) => {
            el.classList.toggle('active', el.dataset.odraftSkin === sid);
          });
          if (this.draftShow3dModal) {
            void this.stage3d.loadChampion(hero.id, sid);
          } else {
            this.render();
          }
        } else {
          // Locked skin: local try-on preview only (never broadcast unowned skin to room)
          this.onlinePreviewSkinId = sid;
          this.skinDraftNotice = '';
          this.render();
        }
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-inline-unlock-skin]').forEach((b) => {
      b.addEventListener('click', () => {
        const hid = b.dataset.inlineUnlockHero as HeroId;
        const sid = b.dataset.inlineUnlockSkin ?? 'classic';
        const res = purchaseSkinWithDiamonds(getHeroConfig(hid), sid);
        this.skinDraftNotice = res.message;
        this.skinDraftNoticeOk = res.ok;
        audioManager.playSfx(res.ok ? 'lockin_click' : 'ui_cancel');
        if (res.ok) {
          this.onlinePreviewSkinId = null;
          roomClient.send({ type: 'update_pick', skinId: sid });
        }
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-revert-classic="online_draft"]').forEach((b) => {
      b.addEventListener('click', () => {
        this.onlinePreviewSkinId = null;
        this.skinDraftNotice = '';
        audioManager.playSfx('ui_click');
        roomClient.send({ type: 'update_pick', skinId: 'classic' });
        this.render();
      });
    });

    this.container.querySelector('#btn-online-toggle-3d')?.addEventListener('click', () => {
      this.draftShow3dModal = !this.draftShow3dModal;
      audioManager.playSfx('ui_click');
      this.render();
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-osum]').forEach((b) => {
      b.addEventListener('click', () => {
        audioManager.playSfx('ui_click');
        roomClient.send({ type: 'update_pick', secondarySummoner: b.dataset.osum as SecondarySummonerId });
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-orune]').forEach((b) => {
      b.addEventListener('click', () => {
        audioManager.playSfx('ui_click');
        roomClient.send({ type: 'update_pick', keystoneId: b.dataset.orune as KeystoneId });
      });
    });

    this.container.querySelector('#btn-online-lock')?.addEventListener('click', () => {
      if (!mySeat.heroId) return;
      if (this.onlinePreviewSkinId && hero && !isSkinUnlocked(hero.id, this.onlinePreviewSkinId)) {
        audioManager.playSfx('ui_cancel');
        this.skinDraftNoticeOk = false;
        this.skinDraftNotice = '当前试穿皮肤尚未解锁，请使用黄钻解锁或点击「切回经典」后再锁定！';
        this.render();
        return;
      }
      audioManager.playSfx('lockin_click');
      roomClient.send({ type: 'update_pick', locked: !mySeat.locked });
    });

    this.container.querySelector('#btn-online-force-launch')?.addEventListener('click', () => {
      audioManager.playSfx('lockin_click');
      roomClient.send({ type: 'launch_match' });
    });

    this.container.querySelector('#btn-online-back-room')?.addEventListener('click', () => {
      this.draftShow3dModal = false;
      this.stage3d.unmount();
      if (isHost) roomClient.send({ type: 'return_to_room' });
      else {
        this.phase = 'online_room';
        this.render();
      }
    });
  }

  /* ============================================================================
   * 2. 1:1 OFFICIAL LOL PARTY ROOM + ANIMATED QUEUE + MATCH FOUND RING OVERLAY
   *    (Strictly NO hero pre-selection here — only Summoner Avatar + Preferred Role!)
   * ============================================================================ */
  private renderPartyRoom(): void {
    const isFullRift = this.mapTheme === 'mid';
    const isMatching = this.phase === 'matching';
    const isMatchFound = this.phase === 'match_found';
    const playerProf = loadPlayerProfile();
    const prefMeta = ROLE_META[this.playerRole];
    const secMeta = ROLE_META[this.preferredSecondaryRole];

    const seats = isFullRift
      ? [
          { order: 1, isMe: false, name: AI_BOT_NAMES[0] },
          { order: 2, isMe: false, name: AI_BOT_NAMES[1] },
          { order: 0, isMe: true, name: playerProf.nickname },
          { order: 3, isMe: false, name: AI_BOT_NAMES[2] },
          { order: 4, isMe: false, name: AI_BOT_NAMES[3] },
        ]
      : [{ order: 0, isMe: true, name: playerProf.nickname }];

    const mm = String(Math.floor(this.queueElapsedSec / 60)).padStart(2, '0');
    const ss = String(this.queueElapsedSec % 60).padStart(2, '0');
    const totalPlayers = isFullRift ? 10 : 2;
    const foundSoFar = Math.min(totalPlayers - 1, this.queueReadySlots * 2);

    this.container.innerHTML = `
      <div class="wr-room-root wr-coop-1to1 client-party-1to1 ${isMatching ? 'is-matching' : ''}">
        <div class="wr-room-bg">
          <img src="${isFullRift ? './assets/ui/client/sr_parties_bg.jpg' : './assets/ui/client/aram_parties_bg.jpg'}" alt="" />
          <video class="wr-room-magic-vid" src="${isMatching ? './assets/video/queue_loop.mp4' : './assets/video/party_status_loop.mp4'}" autoplay loop muted playsinline></video>
          <div class="wr-room-scrim light"></div>
        </div>

        <!-- 1:1 co-op-mode.png 顶部居中悬浮弧形模式栏 -->
        <header class="wr-coop-top-bar">
          <div class="wr-arched-header-tab">
            <button id="btn-back-home" type="button" class="wr-arch-icon-btn" title="返回主大厅">
              <img src="./assets/ui/lobby/back.png" alt="主大厅" />
            </button>
            <div class="wr-arch-title-stack">
              <strong>${isFullRift ? '5V5 经典匹配' : '极地大乱斗'}</strong>
              <small>${isFullRift ? '召唤师峡谷' : '嚎哭深渊'}</small>
            </div>
            <button id="btn-toggle-map-quick" type="button" class="wr-arch-icon-btn close" title="${isFullRift ? '切换至大乱斗' : '切换至 5V5 峡谷'}">
              <img src="${isFullRift ? './assets/ui/lobby/map_ha.png' : './assets/ui/lobby/map_sr.png'}" alt="切模式" />
            </button>
          </div>

          <div class="wr-coop-top-right">
            <div class="wr-inline-mode-tabs" id="map-theme-group">
              <button type="button" class="wr-flat-tab select-pill ${isFullRift ? 'active' : ''}" data-theme="mid">5V5 峡谷</button>
              <button type="button" class="wr-flat-tab select-pill ${!isFullRift ? 'active' : ''}" data-theme="aram">大乱斗</button>
            </div>
            <div class="wr-quality-tabs" id="init-quality-group">
              <button type="button" class="select-pill ${this.quality === 'low' ? 'active' : ''}" data-q="low">低</button>
              <button type="button" class="select-pill ${this.quality === 'medium' ? 'active' : ''}" data-q="medium">中</button>
              <button type="button" class="select-pill ${this.quality === 'high' ? 'active' : ''}" data-q="high">高</button>
            </div>
          </div>
        </header>

        <!-- 1:1 co-op-mode.png 五幅顶部垂挂纹章旗帜（己方实体深蓝金尾挂旗 + 4 席极细半透线框挂旗） -->
        <main class="wr-coop-stage">
          <div class="wr-hang-pennants ${isFullRift ? 'five' : 'solo'}">
            ${seats
              .map((s) => {
                const isReady = s.isMe || (isMatching && s.order < this.queueReadySlots) || isMatchFound;
                if (s.isMe) {
                  return `
                    <div class="wr-hang-banner me ready" data-seat-order="0">
                      <div class="wr-hang-ribbon-body">
                        <img class="wr-hang-captain-crest" src="./assets/ui/lobby/crown.png" alt="房主" />
                        <div class="wr-hang-avatar-wrap">
                          <img class="wr-hang-avatar-photo" src="./assets/ui/lobby/summoner_icon.jpg" alt="${s.name}" />
                          <img class="wr-hang-avatar-ring" src="./assets/ui/client/banner_ring_main.png" alt="" />
                        </div>
                        <strong class="wr-hang-name">${s.name}</strong>
                        <span class="wr-hang-sub">${isFullRift ? `${prefMeta.label} · 璀璨翡翠 II` : '极地大乱斗 · 璀璨翡翠 II'}</span>
                      </div>
                      <div class="wr-hang-vtail" aria-hidden="true"></div>
                    </div>`;
                }
                return `
                  <div class="wr-hang-banner ghost ${isReady ? 'joined' : ''}" data-seat-order="${s.order}">
                    <div class="wr-hang-ghost-inner">
                      ${
                        isReady
                          ? `<div class="wr-hang-avatar-wrap sm">
                               <img class="wr-hang-avatar-photo" src="./assets/ui/client/player_joined.png" alt="${s.name}" />
                               <img class="wr-hang-avatar-ring" src="./assets/ui/client/summoner_icon_ring.png" alt="" />
                             </div>
                             <strong class="wr-hang-name ghost-name">${s.name}</strong>
                             <span class="wr-hang-sub">已就位</span>`
                          : `<span class="wr-hang-ghost-empty-dot"></span>`
                      }
                    </div>
                  </div>`;
              })
              .join('')}
          </div>
        </main>

        <!-- 1:1 co-op-mode.png 底部极简栏：左下细线信息 | 右下圆盘分路偏好 + 贴边锐利 FIND MATCH -->
        <footer class="wr-coop-bottom-dock">
          <div class="wr-coop-bottom-left">
            <span class="wr-bottom-hint-box">
              ${isFullRift ? `偏好分路：<b>${prefMeta.label}</b> / ${secMeta.label} · 匹配成功后进入 BP 选人` : '嚎哭深渊 · 匹配成功后进入极地选人'}
            </span>
          </div>

          <div class="wr-coop-bottom-right">
            ${
              isFullRift && !isMatching
                ? `
                  <div class="wr-party-role-dock ${this.partyRoleTrayOpen ? 'open' : ''}">
                    ${
                      this.partyRoleTrayOpen
                        ? `<div class="wr-party-role-popover" title="点击切换本局首选分路">
                             ${ALL_ROLES.map((r) => {
                               const m = ROLE_META[r];
                               const act = r === this.playerRole;
                               return `<button type="button" class="wr-pref-role-btn ${act ? 'active' : ''}" data-pref-role="${r}" title="首选：${m.label}"><img src="${act ? m.activeIconPath : m.iconPath}" alt="${m.short}" /><span>${m.short}</span></button>`;
                             }).join('')}
                           </div>`
                        : ''
                    }
                    <button id="btn-toggle-party-role" type="button" class="wr-role-medallion-btn" title="点击切换偏好分路（当前：${prefMeta.label}）">
                      <img class="wr-role-med-ico" src="${prefMeta.activeIconPath}" alt="${prefMeta.label}" />
                      <span class="wr-role-med-swap">⇄</span>
                    </button>
                  </div>`
                : ''
            }
            ${
              isMatching
                ? `
                  <div class="wr-coop-queue-bar" role="status" aria-live="polite">
                    <img class="wr-queue-spinner-sm" src="./assets/ui/lobby/spinner_large.png" alt="" />
                    <div class="wr-coop-queue-txt">
                      <div class="wr-coop-queue-top">
                        <strong>寻找对局中</strong>
                        <span id="wr-queue-timer">${mm}:${ss}</span>
                      </div>
                      <small id="wr-queue-found-sub">已匹配 ${foundSoFar}/${totalPlayers} 名召唤师</small>
                    </div>
                    <button id="btn-cancel-queue" type="button" class="wr-cancel-flat-btn" title="取消匹配">✕</button>
                  </div>`
                : `
                  <button id="btn-find-match" type="button" class="wr-flush-cta-btn find-match">
                    <strong>寻找对局</strong>
                    <small>FIND MATCH</small>
                  </button>`
            }
          </div>
        </footer>

        ${isMatchFound ? this.buildMatchFoundOverlayHtml(totalPlayers) : ''}
      </div>
    `;

    this.container.querySelector('#btn-back-home')?.addEventListener('click', () => {
      this.clearTimers();
      this.partyRoleTrayOpen = false;
      this.phase = 'home';
      audioManager.playSfx('ui_cancel');
      this.render();
    });

    this.container.querySelector('#btn-toggle-map-quick')?.addEventListener('click', () => {
      if (this.phase === 'matching') this.clearTimers();
      this.mapTheme = isFullRift ? 'aram' : 'mid';
      this.phase = 'room';
      audioManager.playSfx('ui_click');
      this.rebuildRoster();
      this.render();
    });

    this.container.querySelector('#btn-toggle-party-role')?.addEventListener('click', () => {
      this.partyRoleTrayOpen = !this.partyRoleTrayOpen;
      audioManager.playSfx('ui_click');
      this.render();
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-pref-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (isMatching) return;
        const r = btn.dataset.prefRole as RoleSlotId;
        if (r !== this.playerRole) {
          this.preferredSecondaryRole = this.playerRole;
          this.selectPlayerRole(r, false);
          audioManager.playSfx('role_primary');
        }
        this.partyRoleTrayOpen = false;
        this.render();
      });
    });

    this.container.querySelectorAll('#map-theme-group .select-pill').forEach((el) => {
      el.addEventListener('click', () => {
        if (this.phase === 'matching') this.clearTimers();
        this.mapTheme = (el as HTMLElement).dataset.theme as MapTheme;
        this.phase = 'room';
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

    this.container.querySelector('#btn-find-match')?.addEventListener('click', () => {
      this.partyRoleTrayOpen = false;
      this.startMatchmaking();
    });

    this.container.querySelector('#btn-cancel-queue')?.addEventListener('click', () => {
      this.clearTimers();
      this.phase = 'room';
      audioManager.playSfx('ui_cancel');
      this.render();
    });

    this.container.querySelector('#btn-accept-match')?.addEventListener('click', () => {
      this.acceptMatchFound();
    });

    this.container.querySelector('#btn-decline-match')?.addEventListener('click', () => {
      this.clearTimers();
      this.phase = 'room';
      audioManager.playSfx('ui_cancel');
      this.render();
    });
  }

  private buildMatchFoundOverlayHtml(totalPlayers: number): string {
    const circ = 2 * Math.PI * 96;
    const offset = circ * (1 - this.matchFoundCountdown / 12);
    const isFullRift = this.mapTheme === 'mid';
    const portalArt = isFullRift
      ? './assets/ui/client/sr_ready_check_bg.png'
      : './assets/ui/client/aram_ready_check_bg.png';
    const modeIcon = isFullRift ? './assets/ui/lobby/map_sr.png' : './assets/ui/lobby/map_ha.png';

    return `
      <div class="wr-match-found-overlay" role="dialog" aria-label="匹配成功">
        <div class="wr-mf-portal-shell">
          <div class="wr-mf-portal">
            <span class="wr-mf-gold-outer" aria-hidden="true"></span>
            <img class="wr-mf-portal-art" src="${portalArt}" alt="" />
            <span class="wr-mf-cyan-mist" aria-hidden="true"></span>
            <svg class="wr-mf-svg" viewBox="0 0 200 200" aria-hidden="true">
              <circle class="wr-mf-track" cx="100" cy="100" r="96"></circle>
              <circle id="wr-mf-arc" class="wr-mf-arc" cx="100" cy="100" r="96"
                stroke-dasharray="${circ.toFixed(1)}"
                stroke-dashoffset="${offset.toFixed(1)}"></circle>
            </svg>
            <div class="wr-mf-core">
              <img class="wr-mf-map-icon" src="${modeIcon}" alt="" />
              <h2>找到对局</h2>
              <span class="wr-mf-mode-sub">${isFullRift ? '5V5 经典匹配' : '极地大乱斗'} · <b id="wr-mf-sec">${this.matchFoundCountdown}s</b></span>
              <span id="wr-mf-count" class="wr-mf-count">已确认：${this.matchFoundReadyCount}/${totalPlayers}</span>
            </div>
            <!-- 1:1 match-found.png 精准嵌入圆形底缘缺口的切角接受按钮 -->
            <button id="btn-accept-match" type="button" class="wr-mf-notch-accept">
              <img class="wr-mf-btn-bg" src="./assets/ui/client/btn_find_match.png" alt="" />
              <strong>接受</strong>
            </button>
          </div>
          <button id="btn-decline-match" type="button" class="wr-mf-decline-link">拒绝</button>
        </div>
      </div>
    `;
  }

  /* ============================================================================
   * 3. POST-MATCH-FOUND 5-POSITION ROLE SELECTION (Interactive Official Rift Map!)
   * ============================================================================ */
  private renderRoleSelectScreen(): void {
    const activeMeta = ROLE_META[this.playerRole];
    const blues = this.roster.filter((r) => r.team === 'blue');
    const flashIcon = getSummonerIconCandidates('flash')[0] ?? './assets/ui/skills/summoner_flash.png';
    const activeRecAvatars = activeMeta.recommendedHeroes
      .slice(0, 4)
      .map((hid) => {
        const hc = getHeroConfig(hid);
        return `<img src="${getHeroAvatarCandidates(hc)[0] ?? hc.avatarPath}" alt="${hc.name}" title="${hc.name}" />`;
      })
      .join('');

    this.container.innerHTML = `
      <div class="wr-role-root wr-role-1to1">
        <div class="wr-role-ambient-bg" aria-hidden="true"></div>
        <div class="wr-timer-track thin">
          <div id="wr-role-timer-fill" class="wr-timer-fill" style="width:${(this.roleCountdownSec / 15) * 100}%"></div>
        </div>

        <header class="wr-cs-header">
          <div class="wr-cs-head-left">
            <span class="wr-cs-room-tag">5V5 召唤师峡谷 · 分路落位</span>
          </div>
          <div class="wr-cs-title-center">
            <span class="wr-gold-elbow left"></span>
            <div class="wr-cs-title-stack">
              <h1>选择本局分路</h1>
              <span id="wr-role-sec" class="wr-cs-big-timer">${this.roleCountdownSec}</span>
            </div>
            <span class="wr-gold-elbow right"></span>
          </div>
          <div class="wr-cs-head-right" aria-hidden="true"></div>
        </header>

        <div class="wr-role-body-1to1 wr-role-centered">
          <!-- 正中央：唯一居中融合的官方召唤师峡谷战术地图 + 发光进军轨迹 + 5 枚悬浮位置徽章 -->
          <section class="wr-role-map-stage">
            <div class="wr-role-map-medallion">
              <img class="wr-role-map-img" src="./assets/ui/client/pos_map_south.png" alt="召唤师峡谷分路图" />
              <svg class="wr-role-map-svg" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                <polyline class="wr-role-path-glow" points="${ROLE_MAP_PATHS[this.playerRole]}" style="stroke:${activeMeta.badgeColor}" />
                <polyline class="wr-role-path-core" points="${ROLE_MAP_PATHS[this.playerRole]}" />
              </svg>
              ${ALL_ROLES.map((r) => {
                const m = ROLE_META[r];
                const isSel = r === this.playerRole;
                const [ax, ay] = ROLE_ISO_ANCHORS[r];
                return `
                  <button
                    type="button"
                    class="wr-map-role-pin ${isSel ? 'active' : ''}"
                    data-pick-role="${r}"
                    style="left:${ax * 100}%; top:${ay * 100}%; --role-color:${m.badgeColor}"
                    title="选择【${m.label}】"
                  >
                    <img src="${isSel ? m.activeIconPath : m.iconPath}" alt="${m.label}" />
                    <span>${m.short}</span>
                  </button>`;
              }).join('')}
            </div>
          </section>

          <!-- 底部居中：1:1 紧凑 5 路横向切换条 + 推荐英雄与我方分配 + 官方切角确认按钮 -->
          <section class="wr-role-bottom-dock">
            <div class="wr-role-strip-5" role="radiogroup" aria-label="分路选择">
              ${ALL_ROLES.map((r) => {
                const m = ROLE_META[r];
                const isSel = r === this.playerRole;
                const secSumIcon =
                  getSummonerIconCandidates(m.defaultSummoner)[0] ?? './assets/ui/skills/summoner_ignite.png';
                return `
                  <button type="button" class="wr-role-tab ${isSel ? 'active' : ''}" data-pick-role="${r}" style="--role-color:${m.badgeColor}">
                    <span class="wr-role-row-icon">
                      <img src="${isSel ? m.activeIconPath : m.iconPath}" alt="${m.label}" />
                    </span>
                    <strong class="wr-role-tab-name">${m.label}</strong>
                    <span class="wr-role-sum-icons" title="推荐召唤师技能">
                      <img src="${flashIcon}" alt="闪现" />
                      <img src="${secSumIcon}" alt="" />
                    </span>
                  </button>`;
              }).join('')}
            </div>

            <div class="wr-role-meta-confirm-bar">
              <div class="wr-role-active-meta">
                <img class="wr-role-active-ico" src="${activeMeta.activeIconPath}" alt="${activeMeta.label}" />
                <div class="wr-role-active-copy">
                  <b>${activeMeta.fullName}</b>
                  <small>${activeMeta.desc}</small>
                </div>
                <div class="wr-role-rec-avatars" title="推荐英雄">${activeRecAvatars}</div>
              </div>

              <div class="wr-role-ally-strip">
                <span class="wr-role-ally-lbl">我方分配</span>
                <div class="wr-role-ally-items">
                  ${blues
                    .map((slot) => {
                      const m = ROLE_META[slot.role];
                      return `
                        <span class="wr-role-ally-tag ${slot.isHuman ? 'me' : ''}">
                          <img src="${slot.isHuman ? m.activeIconPath : m.iconPath}" alt="" />
                          <b>${slot.isHuman ? '你' : slot.displayName.slice(0, 4)}</b>
                        </span>`;
                    })
                    .join('')}
                </div>
              </div>

              <div class="wr-role-confirm-dock">
                <button id="btn-confirm-role" type="button" class="official-lockin-btn role-confirm">
                  <img class="lockin-bg-img" src="./assets/ui/client/btn_lockin.png" alt="" />
                  <span>确认 ${activeMeta.label} · 进入选人</span>
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    `;

    this.container.querySelectorAll<HTMLButtonElement>('[data-pick-role]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextRole = btn.dataset.pickRole as RoleSlotId;
        audioManager.playSfx('ui_click');
        this.selectPlayerRole(nextRole, true);
        this.render();
      });
    });

    this.container.querySelector('#btn-confirm-role')?.addEventListener('click', () => {
      audioManager.playSfx('ui_click');
      this.enterDraftPhase();
    });
  }

  /* ============================================================================
   * 4. 1:1 OFFICIAL WILD RIFT CHAMPION SELECT (select-your-champion.png)
   * ============================================================================ */
  private renderDraftScreen(): void {
    const hero = this.draftPlayerPicked ? getHeroConfig(this.playerHeroId) : null;
    if (hero) prefetchChampionMeta(hero);
    const isFullRift = this.mapTheme === 'mid';
    const blues = this.roster.filter((r) => r.team === 'blue');
    const reds = this.roster.filter((r) => r.team === 'red');
    const activeRoleMeta = ROLE_META[this.playerRole];
    const recommendedSet = new Set(activeRoleMeta.recommendedHeroes);
    const isFinalizing = this.draftStage === 'finalizing';
    const maxSec = isFinalizing ? 5 : 35;
    const flashIcon = getSummonerIconCandidates('flash')[0] ?? './assets/ui/skills/summoner_flash.png';

    const visibleHeroes =
      !isFullRift || this.draftFilterRole === 'all'
        ? HERO_LIST
        : HERO_LIST.filter((h) => getWildRiftProfile(h.id).primaryPosition === this.draftFilterRole);

    const renderAllySlot = (slot: TeamRosterSlot) => {
      const roleInfo = ROLE_META[slot.role];
      const revealed = slot.isHuman ? this.draftPlayerPicked : this.draftRevealedUids.has(slot.uid);
      const locked = slot.isHuman ? this.draftPlayerLocked : revealed;
      const isPicking =
        !locked && (slot.uid === this.draftActiveUid || (slot.isHuman && this.draftStage === 'picking'));
      const hCfg = revealed ? getHeroConfig(slot.heroId) : null;
      const avatarSrc = hCfg
        ? (getHeroAvatarCandidates(hCfg)[0] ?? hCfg.avatarPath)
        : './assets/ui/client/player_empty.png';
      const secIcon =
        getSummonerIconCandidates(slot.secondarySummoner ?? 'ignite')[0] ?? './assets/ui/skills/summoner_ignite.png';
      return `
        <div class="wr-cs-ally-row blue ${slot.isHuman ? 'human active' : ''} ${!revealed ? 'empty-pick' : ''} ${isPicking ? 'picking-now' : ''} ${locked ? 'locked-in' : ''}">
          <div class="wr-cs-sum-stack">
            <img src="${secIcon}" alt="" />
            <img src="${flashIcon}" alt="闪现" />
          </div>
          <div class="wr-cs-av-circle">
            <img class="wr-cs-av-img ${!revealed ? 'placeholder' : ''}" src="${avatarSrc}" alt="${hCfg?.name ?? '待选'}" />
            <img class="wr-cs-av-ring" src="./assets/ui/client/summoner_icon_ring.png" alt="" />
            ${isPicking ? `<img class="wr-cs-av-spin" src="./assets/ui/client/slot_spinner_gold.png" alt="" />` : ''}
          </div>
          <div class="wr-cs-ally-meta">
            <b>${hCfg ? `${hCfg.name}${locked ? ' ✓' : ''}` : slot.isHuman ? '正在选人...' : isPicking ? '正在选人...' : '等待中...'}</b>
            <small>${slot.isHuman ? `你 · ${roleInfo.label}` : `${slot.displayName} · ${roleInfo.short}`}</small>
          </div>
        </div>`;
    };

    const renderEnemyChip = (slot: TeamRosterSlot) => {
      const revealed = this.draftRevealedUids.has(slot.uid);
      const hCfg = revealed ? getHeroConfig(slot.heroId) : null;
      const av = hCfg ? (getHeroAvatarCandidates(hCfg)[0] ?? hCfg.avatarPath) : './assets/ui/client/player_empty.png';
      return `
        <div class="wr-cs-enemy-pip ${revealed ? 'picked' : ''}" title="${hCfg ? `敌方：${hCfg.name}` : '敌方待选'}">
          <img src="${av}" alt="${hCfg?.name ?? '?'}" />
        </div>`;
    };

    const inspectKey = this.draftInspectSkill;
    const inspectTitle = hero
      ? inspectKey === 'P'
        ? `[被动] ${hero.passive.name}`
        : `[${inspectKey}] ${hero.skills[inspectKey].name}`
      : `选择 ${activeRoleMeta.label} 英雄`;
    const inspectDesc = hero
      ? inspectKey === 'P'
        ? hero.passive.desc
        : hero.skills[inspectKey].detailDesc || hero.skills[inspectKey].shortDesc
      : '从中间 35 英雄方格列表点击预选英雄，即可试听国服语音、查看被动/QWER 技能与 3D 官模。';

    const headerTitle = isFinalizing ? '最终整备!' : '选择你的英雄!';

    this.container.innerHTML = `
      <div class="wr-cs-root">
        <div class="wr-cs-bg" aria-hidden="true">
          <img src="${isFullRift ? './assets/ui/client/sr_parties_bg.jpg' : './assets/ui/client/aram_parties_bg.jpg'}" alt="" />
          <div class="wr-cs-bg-scrim"></div>
        </div>
        <div class="wr-timer-track thin draft ${isFinalizing ? 'finalizing' : ''}">
          <div id="wr-draft-timer-fill" class="wr-timer-fill" style="width:${(this.draftTimerSec / maxSec) * 100}%"></div>
        </div>

        <!-- 1:1 select-your-champion.png 顶部无框金线标题与倒计时 -->
        <header class="wr-cs-header">
          <div class="wr-cs-head-left">
            <span class="wr-cs-room-tag">${isFullRift ? `${activeRoleMeta.label} · 召唤师峡谷` : '嚎哭深渊 · 极地大乱斗'}</span>
          </div>
          <div class="wr-cs-title-center">
            <span class="wr-gold-elbow left"></span>
            <div class="wr-cs-title-stack">
              <h1>${headerTitle}</h1>
              <span id="wr-draft-sec" class="wr-cs-big-timer ${isFinalizing ? 'final' : ''}">${this.draftTimerSec}</span>
            </div>
            <span class="wr-gold-elbow right"></span>
          </div>
          <div class="wr-cs-head-right">
            ${hero ? `<button id="btn-draft-toggle-3d" type="button" class="wr-ghost-link ${this.draftShow3dModal ? 'active' : ''}">3D 展示</button>` : ''}
            <button id="btn-back-lobby" type="button" class="wr-ghost-link">${isFullRift ? '↩ 重选分路' : '↩ 返回房间'}</button>
          </div>
        </header>

        <!-- 1:1 select-your-champion.png 三栏布局：左我方5人 / 中罗盘方格网格+切角锁定 / 右技能详情与符文 -->
        <div class="wr-cs-body draft-body ${isFullRift ? 'five-v-five' : 'one-v-one'}">
          <aside class="wr-cs-left-col draft-team-col blue">
            <div class="wr-cs-ally-list">${blues.map(renderAllySlot).join('')}</div>
          </aside>

          <main class="wr-cs-center-col draft-center-col">
            <img class="wr-cs-compass-ring" src="./assets/ui/client/ring_splash_dashed.png" alt="" aria-hidden="true" />
            ${
              isFullRift
                ? `
              <div class="wr-draft-filter-bar wr-cs-filter-icons" role="tablist" aria-label="按分路筛选英雄">
                <button type="button" class="wr-filter-chip ${this.draftFilterRole === 'all' ? 'active' : ''}" data-filter="all" title="全部英雄 (${HERO_LIST.length})">
                  <img src="./assets/ui/lobby/pos_fill.png" alt="全部" />
                  <span>全部<em>${HERO_LIST.length}</em></span>
                </button>
                ${ALL_ROLES.map((r) => {
                  const m = ROLE_META[r];
                  const active = this.draftFilterRole === r;
                  const cnt = HERO_LIST.filter((h) => getWildRiftProfile(h.id).primaryPosition === r).length;
                  return `
                    <button type="button" class="wr-filter-chip ${active ? 'active' : ''}" data-filter="${r}" title="${m.label} (${cnt})">
                      <img src="${active ? m.activeIconPath : m.iconPath}" alt="${m.label}" />
                      <span>${m.short}<em>${cnt}</em></span>
                    </button>`;
                }).join('')}
              </div>`
                : ''
            }

            <div class="hero-grid draft-grid wr-cs-square-grid ${this.draftPlayerLocked ? 'locked-grid' : ''}" id="hero-grid"></div>

            <div class="wr-cs-lock-dock">
              <button id="btn-enter-rift" type="button" class="official-lockin-btn ${!this.draftPlayerPicked ? 'disabled' : isFinalizing ? 'finalizing' : ''}" ${!this.draftPlayerPicked ? 'disabled' : ''}>
                <img class="lockin-bg-img" src="${!this.draftPlayerPicked ? './assets/ui/client/btn_lockin_disable.png' : './assets/ui/client/btn_lockin.png'}" alt="" />
                <span>${!this.draftPlayerPicked ? '请先选英雄' : isFinalizing ? `立即出发 (${this.draftTimerSec}s)` : `锁定 ${hero!.name}`}</span>
              </button>
            </div>
          </main>

          <aside class="wr-cs-right-col draft-team-col red">
            <div class="wr-cs-enemy-strip">
              <span class="wr-cs-enemy-label">敌方 (${reds.length})</span>
              <div class="wr-cs-enemy-pips">${reds.map(renderEnemyChip).join('')}</div>
            </div>

            <div class="wr-cs-hero-panel">
              <div class="wr-cs-hero-head">
                <img class="wr-cs-hero-role-ico" src="${activeRoleMeta.activeIconPath}" alt="" />
                <h2>${hero ? hero.name : '请选择英雄'}</h2>
                <small>${hero ? `${hero.title} · ${hero.role}` : activeRoleMeta.label}</small>
              </div>
              <div class="wr-cs-gold-rule"></div>
              <div class="wr-cs-skill-orbs" id="detail-skills-list"></div>
              <div class="wr-cs-skill-copy">
                <h3>${inspectTitle}</h3>
                <p>${inspectDesc}</p>
              </div>
              ${hero ? this.buildSkinStripHtml(hero, this.playerSkinId, 'draft-skin') : ''}
              ${hero ? this.buildSkinUnlockBarHtml(hero, this.playerSkinId, 'draft') : ''}
            </div>

            <div class="wr-cs-loadout-bar draft-bottom-bar">
              <div class="keystone-icon-picker" id="keystone-select" title="4 大官方基石符文">
                ${KEYSTONE_LIST.map(
                  (k) => `
                  <button type="button" class="rune-chip ${k.id === this.playerKeystone ? 'active' : ''}" data-rune="${k.id}" title="${k.name}：${k.desc}">
                    <img src="${k.iconPath}" alt="${k.name}" />
                  </button>`,
                ).join('')}
              </div>
              <div class="summoner-picker" title="召唤师技能（闪现 + 引燃/治疗/惩戒）">
                <span class="sum-chip fixed" title="闪现 (F)">
                  <img id="pick-flash-img" alt="闪现" />
                </span>
                <button type="button" class="sum-chip ${this.secondarySummoner === 'ignite' ? 'active' : ''}" data-sum="ignite" title="引燃">
                  <img id="pick-ignite-img" alt="引燃" />
                </button>
                <button type="button" class="sum-chip ${this.secondarySummoner === 'heal' ? 'active' : ''}" data-sum="heal" title="治疗">
                  <img id="pick-heal-img" alt="治疗" />
                </button>
                ${
                  isFullRift
                    ? `<button type="button" class="sum-chip ${this.secondarySummoner === 'smite' ? 'active' : ''}" data-sum="smite" title="惩戒">
                        <img id="pick-smite-img" alt="惩戒" />
                      </button>`
                    : ''
                }
              </div>
            </div>
          </aside>
        </div>
        ${
          this.draftShow3dModal && hero
            ? `<div class="wr-modal-backdrop" id="draft-3d-backdrop">
                <div class="draft-3d-modal">
                  <div class="wr-modal-header">
                    <h2>${hero.name} · ${hero.title}（官方 3D 骨骼舞台 · 拖动旋转）</h2>
                    <button type="button" class="wr-close-btn" id="btn-close-draft-3d"><img class="wr-close-ico" src="./assets/ui/lobby/close.png" alt="关闭" /></button>
                  </div>
                  <div id="draft-stage-3d" class="wr-stage-3d-host large"></div>
                  ${this.buildSkinStripHtml(hero, this.playerSkinId, 'draft-skin', true)}
                  ${this.buildSkinUnlockBarHtml(hero, this.playerSkinId, 'draft')}
                </div>
              </div>`
            : ''
        }
      </div>
    `;

    // Mount live 3D champion showcase modal when toggled
    if (this.draftShow3dModal && hero) {
      const host = this.container.querySelector<HTMLElement>('#draft-stage-3d');
      if (host) this.stage3d.mount(host, hero.id, this.playerSkinId);
      const close3d = () => {
        this.draftShow3dModal = false;
        this.stage3d.unmount();
        this.render();
      };
      this.container.querySelector('#btn-close-draft-3d')?.addEventListener('click', close3d);
      this.container.querySelector('#draft-3d-backdrop')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) close3d();
      });
    }

    // Bind Summoner Spell icons
    bindImageWithFallback(this.container.querySelector('#pick-flash-img') as HTMLImageElement, getSummonerIconCandidates('flash'));
    bindImageWithFallback(this.container.querySelector('#pick-ignite-img') as HTMLImageElement, getSummonerIconCandidates('ignite'));
    bindImageWithFallback(this.container.querySelector('#pick-heal-img') as HTMLImageElement, getSummonerIconCandidates('heal'));
    const smiteImg = this.container.querySelector<HTMLImageElement>('#pick-smite-img');
    if (smiteImg) bindImageWithFallback(smiteImg, getSummonerIconCandidates('smite'));

    this.container.querySelectorAll<HTMLButtonElement>('.sum-chip[data-sum]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.secondarySummoner = btn.dataset.sum as SecondarySummonerId;
        this.summonerManuallyPicked = true;
        audioManager.playSfx('ui_click');
        this.rebuildRoster();
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('.rune-chip[data-rune]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.playerKeystone = btn.dataset.rune as KeystoneId;
        audioManager.playSfx('ui_click');
        this.rebuildRoster();
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('.wr-filter-chip[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.draftFilterRole = btn.dataset.filter as 'all' | RoleSlotId;
        audioManager.playSfx('ui_click');
        this.render();
      });
    });

    // Bind 1:1 Wild Rift Square Champion Avatar Grid
    const grid = this.container.querySelector('#hero-grid')!;
    const allyHeroSet = new Set(
      blues.filter((b) => !b.isHuman && this.draftRevealedUids.has(b.uid)).map((b) => b.heroId),
    );
    const enemyHeroSet = new Set(reds.filter((r) => this.draftRevealedUids.has(r.uid)).map((r) => r.heroId));

    for (const h of visibleHeroes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'hero-card wr-cs-tile';
      btn.dataset.heroId = h.id;
      const isMine = this.draftPlayerPicked && h.id === this.playerHeroId;
      if (isMine) btn.classList.add('selected-player');
      else if (allyHeroSet.has(h.id)) btn.classList.add('selected-ally');
      else if (enemyHeroSet.has(h.id)) btn.classList.add('selected-enemy');
      if (isFullRift && recommendedSet.has(h.id)) btn.classList.add('lane-rec');

      const frame = document.createElement('div');
      frame.className = 'wr-cs-tile-frame';
      const img = document.createElement('img');
      img.className = 'hero-card-img';
      img.loading = 'lazy';
      img.alt = h.name;
      bindImageWithFallback(img, getHeroAvatarCandidates(h));
      frame.appendChild(img);

      if (h.skins && h.skins.length > 1) {
        const sp = document.createElement('em');
        sp.className = 'wr-skin-count-pip';
        sp.textContent = `${h.skins.length - 1}皮`;
        frame.appendChild(sp);
      }

      if (isMine || allyHeroSet.has(h.id) || enemyHeroSet.has(h.id)) {
        const tag = document.createElement('span');
        tag.className = `wr-cs-tile-pip ${isMine ? 'player' : allyHeroSet.has(h.id) ? 'ally' : 'enemy'}`;
        tag.textContent = isMine ? (this.draftPlayerLocked ? '锁' : '选') : allyHeroSet.has(h.id) ? '友' : '敌';
        frame.appendChild(tag);
      }

      const label = document.createElement('span');
      label.className = 'wr-cs-tile-name';
      label.textContent = h.name;
      btn.append(frame, label);

      btn.addEventListener('click', () => {
        if (this.draftPlayerLocked) return;
        audioManager.unlock();
        this.draftPlayerPicked = true;
        this.playerHeroId = h.id;
        this.draftInspectSkill = 'P';
        this.playerSkinId = 'classic';
        this.skinDraftNotice = '';
        this.playerKeystone = getRecommendedKeystone(h.id);
        if (!this.summonerManuallyPicked && this.playerRole !== 'roam') {
          this.secondarySummoner =
            h.role === '射手' || h.role === '辅助' ? 'heal' : ROLE_META[this.playerRole].defaultSummoner;
        }
        audioManager.playChampionChooseVo(h);
        this.rebuildRoster();
        this.render();
      });

      grid.appendChild(btn);
    }

    // Bind right-side circular Passive + QWER skill orbs (1:1 select-your-champion.png)
    const skillsList = this.container.querySelector('#detail-skills-list')!;
    if (hero) {
      const slots: Array<'P' | SkillSlot> = ['P', 'Q', 'W', 'E', 'R'];
      for (const sl of slots) {
        const orb = document.createElement('button');
        orb.type = 'button';
        orb.className = `wr-cs-skill-orb ${this.draftInspectSkill === sl ? 'active' : ''}`;
        const icon = document.createElement('img');
        if (sl === 'P') {
          icon.src = `./assets/ui/passives/${hero.id}_passive.png`;
          icon.alt = hero.passive.name;
          orb.title = `[被动] ${hero.passive.name}`;
        } else {
          const sk = hero.skills[sl];
          icon.alt = sk.name;
          orb.title = `[${sl}] ${sk.name}`;
          bindImageWithFallback(icon, getSkillIconCandidates(hero, sl));
        }
        const key = document.createElement('span');
        key.textContent = sl;
        orb.append(icon, key);
        orb.addEventListener('click', () => {
          this.draftInspectSkill = sl;
          audioManager.playSfx('ui_click');
          this.render();
        });
        skillsList.appendChild(orb);
      }
    }

    this.container.querySelector('#btn-draft-toggle-3d')?.addEventListener('click', () => {
      this.draftShow3dModal = !this.draftShow3dModal;
      audioManager.playSfx('ui_click');
      this.render();
    });

    this.container.querySelector('#btn-back-lobby')?.addEventListener('click', () => {
      this.clearTimers();
      this.draftShow3dModal = false;
      this.skinDraftNotice = '';
      this.stage3d.unmount();
      audioManager.playSfx('ui_cancel');
      if (isFullRift) this.enterRoleSelectPhase();
      else {
        audioManager.playBgm('home_lobby');
        this.phase = 'room';
        this.render();
      }
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-draft-skin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sid = btn.dataset.draftSkin ?? 'classic';
        this.playerSkinId = sid;
        this.skinDraftNotice = '';
        audioManager.playSfx('ui_click');
        this.rebuildRoster();
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-inline-unlock-skin]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const hid = btn.dataset.inlineUnlockHero as HeroId;
        const sid = btn.dataset.inlineUnlockSkin ?? 'classic';
        const res = purchaseSkinWithDiamonds(getHeroConfig(hid), sid);
        this.skinDraftNotice = res.message;
        this.skinDraftNoticeOk = res.ok;
        audioManager.playSfx(res.ok ? 'lockin_click' : 'ui_cancel');
        if (res.ok) {
          this.playerSkinId = sid;
          this.rebuildRoster();
        }
        this.render();
      });
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-revert-classic="draft"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.playerSkinId = 'classic';
        this.skinDraftNotice = '';
        audioManager.playSfx('ui_click');
        this.rebuildRoster();
        this.render();
      });
    });

    this.container.querySelector('#btn-enter-rift')?.addEventListener('click', () => {
      if (!this.draftPlayerPicked) return;
      audioManager.unlock();
      if (!this.draftPlayerLocked) {
        this.lockPlayerDraftPick();
      } else {
        this.launchOfflineMatch();
      }
    });
  }
}
