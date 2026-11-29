import type { HeroId } from '../types/hero';
import type { MapTheme, QualityLevel, RoleSlotId } from '../types/game';

export type JoystickMode = 'dynamic' | 'fixed';
export type TargetPriorityMode = 'low_hp' | 'nearest';
export type HudLayoutMode = 'auto' | 'mobile_minimal' | 'desktop_classic';
export type LobbyBgThemeId =
  | 'coven_all'
  | 'coven_ahri'
  | 'coven_ashe'
  | 'coven_malphite'
  | 'coven_evelynn'
  | 'coven_cassiopeia'
  | 'coven_warwick'
  | 'classic_rift';

export interface PlayerSettings {
  joystickMode: JoystickMode;
  joystickSensitivity: number; // 0.7 .. 1.4
  bgmVolume: number; // 0 .. 1
  sfxVolume: number; // 0 .. 1
  muted: boolean;
  targetPriority: TargetPriorityMode;
  redSideMirrorCamera: boolean;
  preferredQuality?: QualityLevel;
  lobbyBgTheme: LobbyBgThemeId;
  hudLayoutMode: HudLayoutMode;
}

export interface MatchHistoryRecord {
  id: string;
  timestamp: number;
  mapTheme: MapTheme;
  heroId: HeroId;
  role: RoleSlotId;
  team: 'blue' | 'red';
  won: boolean;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  gold: number;
  damageDealt: number;
  durationSec: number;
  mvpBadge?: 'MVP' | 'SVP';
  isMultiplayer: boolean;
}

export interface RedeemedCdkRecord {
  code: string;
  diamonds: number;
  label: string;
  redeemedAt: number;
}

export type OnlineStatusId = 'party' | 'online' | 'away' | 'custom';

export interface SavedFriendRecord {
  id: string;
  name: string;
  tag: string;
  avatarIdx: number;
  status: 'online' | 'ingame' | 'offline';
  rank: string;
}

export interface MatchProgressionResult {
  prevLevel: number;
  newLevel: number;
  leveledUp: boolean;
  xpBefore: number;
  xpAfter: number;
  xpGained: number;
  xpPct: number;
  heroId: HeroId;
  champScoreBefore: number;
  champScoreGained: number;
  blueMotesBefore: number;
  blueMotesGained: number;
  riftPathBefore: number;
  riftPathAfter: number;
}

export interface PlayerProfile {
  clientId: string;
  nickname: string;
  riotTag: string;
  settings: PlayerSettings;
  history: MatchHistoryRecord[];
  customRelayUrl: string;
  /** Yellow Diamonds (黄钻/黄色精粹) earned via CDK redemption, used to permanently unlock chroma & epic skins */
  yellowDiamonds: number;
  /** Permanently unlocked skins in `${heroId}:${skinId}` format (classic skins are always unlocked by default) */
  unlockedSkins: string[];
  /** Redeemed CDK records (normalized uppercase without dashes) to strictly prevent duplicate claims */
  redeemedCdks: RedeemedCdkRecord[];
  /** v2.7.0 1:1 Wild Rift progression & social state */
  welcomeClaimed: boolean;
  onlineStatus: OnlineStatusId;
  customStatusText: string;
  level: number;
  xp: number; // 0..99 (100 XP per level)
  blueMotes: number;
  riftPathProgress: number; // 0..100
  champScores: Record<string, number>;
  friendsList: SavedFriendRecord[];
  /** v2.8.0 D7 persisted 5-role preference permutation & Fill ("任何位置") toggle across offline & online rooms */
  rolePrefOrder: RoleSlotId[];
  rolePrefAny: boolean;
}

export const DEFAULT_ROLE_PREF_ORDER: RoleSlotId[] = ['mid', 'top', 'roam', 'bot_adc', 'bot_sup'];

const VALID_ROLE_SLOTS = new Set<RoleSlotId>(['top', 'roam', 'mid', 'bot_adc', 'bot_sup']);

export function normalizeRolePrefOrder(raw: unknown): RoleSlotId[] {
  const out: RoleSlotId[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string' && VALID_ROLE_SLOTS.has(item as RoleSlotId) && !out.includes(item as RoleSlotId)) {
        out.push(item as RoleSlotId);
      }
    }
  }
  for (const fallbackRole of DEFAULT_ROLE_PREF_ORDER) {
    if (!out.includes(fallbackRole)) {
      out.push(fallbackRole);
    }
  }
  return out.slice(0, 5);
}

const STORAGE_KEY = 'lol_mid_mobile_profile_v2';

const DEFAULT_NICKNAMES = [
  '疾风剑客',
  '峡谷先锋',
  '星界游侠',
  '皮城猎手',
  '暗影行者',
  '符文法师',
  '德玛西亚之翼',
  '光辉守望者',
];

function generateClientId(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return 'p_' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function defaultProfile(): PlayerProfile {
  const randomName =
    DEFAULT_NICKNAMES[Math.floor(Math.random() * DEFAULT_NICKNAMES.length)] +
    String(Math.floor(10 + Math.random() * 89));
  const tagNum = String(Math.floor(1000 + Math.random() * 8999));
  return {
    clientId: generateClientId(),
    nickname: randomName,
    riotTag: tagNum,
    settings: {
      joystickMode: 'dynamic',
      joystickSensitivity: 1.0,
      bgmVolume: 0.3,
      sfxVolume: 0.65,
      muted: false,
      targetPriority: 'nearest',
      redSideMirrorCamera: true,
      lobbyBgTheme: 'coven_all',
      hudLayoutMode: 'auto',
    },
    history: [],
    customRelayUrl: '',
    yellowDiamonds: 0,
    unlockedSkins: [],
    redeemedCdks: [],
    welcomeClaimed: false,
    onlineStatus: 'online',
    customStatusText: '开黑缺一，秒拉上车',
    level: 1,
    xp: 18,
    blueMotes: 546,
    riftPathProgress: 28,
    champScores: {},
    friendsList: [],
    rolePrefOrder: [...DEFAULT_ROLE_PREF_ORDER],
    rolePrefAny: false,
  };
}

const TAB_ID_SESSION_KEY = 'lolmm_tab_client_id_v2';
const ACTIVE_PRIMARY_KEY = 'lolmm_primary_tab_hb_v2';

let primaryHeartbeatStarted = false;
let persistedBaseClientId: string | null = null;

function startPrimaryTabHeartbeat(): void {
  if (primaryHeartbeatStarted) return;
  primaryHeartbeatStarted = true;
  try {
    window.localStorage.setItem(ACTIVE_PRIMARY_KEY, String(Date.now()));
    window.setInterval(() => {
      try {
        window.localStorage.setItem(ACTIVE_PRIMARY_KEY, String(Date.now()));
      } catch {}
    }, 2500);
    window.addEventListener('pagehide', () => {
      try {
        window.localStorage.removeItem(ACTIVE_PRIMARY_KEY);
      } catch {}
    });
  } catch {
    // ignore private storage restrictions
  }
}

function resolveTabClientId(persistedId: string): string {
  persistedBaseClientId = persistedId;
  try {
    const existing = window.sessionStorage.getItem(TAB_ID_SESSION_KEY);
    const rawHb = window.localStorage.getItem(ACTIVE_PRIMARY_KEY);
    const hb = rawHb ? Number(rawHb) : 0;
    const anotherTabActive = Number.isFinite(hb) && Date.now() - hb < 8000;

    if (existing && existing.length >= 6) {
      // BUG-7 FIX: When the primary tab refreshes (F5 / Page.reload) or clears localStorage,
      // pagehide/clear removes ACTIVE_PRIMARY_KEY while sessionStorage preserves `existing`.
      // Re-arm the heartbeat whenever no other tab holds it so any second tab reliably gets its own peerId.
      if (!anotherTabActive) {
        startPrimaryTabHeartbeat();
      } else if (existing === persistedId && !primaryHeartbeatStarted) {
        // Another live tab already owns `persistedId` (e.g. Chrome "Duplicate Tab" cloned sessionStorage)
        // -> mint a fresh peerId for this tab to prevent WebRTC signaling self-drop!
        const fresh = generateClientId();
        window.sessionStorage.setItem(TAB_ID_SESSION_KEY, fresh);
        return fresh;
      }
      return existing;
    }

    const chosen = anotherTabActive ? generateClientId() : persistedId;
    window.sessionStorage.setItem(TAB_ID_SESSION_KEY, chosen);
    if (!anotherTabActive) {
      startPrimaryTabHeartbeat();
    }
    return chosen;
  } catch {
    return persistedId;
  }
}

let cachedProfile: PlayerProfile | null = null;

export function loadPlayerProfile(): PlayerProfile {
  if (cachedProfile) return cachedProfile;
  const fallback = defaultProfile();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      fallback.clientId = resolveTabClientId(fallback.clientId);
      cachedProfile = fallback;
      savePlayerProfile(fallback);
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<PlayerProfile>;
    const baseId = typeof parsed.clientId === 'string' && parsed.clientId.length >= 6 ? parsed.clientId : fallback.clientId;
    const merged: PlayerProfile = {
      clientId: resolveTabClientId(baseId),
      nickname:
        typeof parsed.nickname === 'string' && parsed.nickname.trim().length > 0
          ? parsed.nickname.trim().slice(0, 14)
          : fallback.nickname,
      riotTag:
        typeof parsed.riotTag === 'string' && /^\d{3,5}$/.test(parsed.riotTag.trim())
          ? parsed.riotTag.trim()
          : fallback.riotTag,
      settings: {
        ...fallback.settings,
        ...(parsed.settings ?? {}),
      },
      history: Array.isArray(parsed.history) ? parsed.history.slice(0, 20) : [],
      customRelayUrl: typeof parsed.customRelayUrl === 'string' ? parsed.customRelayUrl.trim() : '',
      yellowDiamonds:
        typeof parsed.yellowDiamonds === 'number' && Number.isFinite(parsed.yellowDiamonds) && parsed.yellowDiamonds >= 0
          ? Math.floor(parsed.yellowDiamonds)
          : 0,
      unlockedSkins: Array.isArray(parsed.unlockedSkins)
        ? Array.from(new Set(parsed.unlockedSkins.filter((s): s is string => typeof s === 'string' && s.includes(':'))))
        : [],
      redeemedCdks: Array.isArray(parsed.redeemedCdks)
        ? parsed.redeemedCdks.filter(
            (r): r is RedeemedCdkRecord =>
              Boolean(r) &&
              typeof r.code === 'string' &&
              typeof r.diamonds === 'number' &&
              typeof r.redeemedAt === 'number',
          )
        : [],
      welcomeClaimed: Boolean(parsed.welcomeClaimed),
      onlineStatus:
        parsed.onlineStatus === 'party' ||
        parsed.onlineStatus === 'online' ||
        parsed.onlineStatus === 'away' ||
        parsed.onlineStatus === 'custom'
          ? parsed.onlineStatus
          : 'online',
      customStatusText:
        typeof parsed.customStatusText === 'string' && parsed.customStatusText.trim().length > 0
          ? parsed.customStatusText.trim().slice(0, 24)
          : fallback.customStatusText,
      level:
        typeof parsed.level === 'number' && Number.isFinite(parsed.level) && parsed.level >= 1
          ? Math.floor(parsed.level)
          : 1,
      xp:
        typeof parsed.xp === 'number' && Number.isFinite(parsed.xp) && parsed.xp >= 0
          ? Math.floor(parsed.xp) % 100
          : 18,
      blueMotes:
        typeof parsed.blueMotes === 'number' && Number.isFinite(parsed.blueMotes) && parsed.blueMotes >= 0
          ? Math.floor(parsed.blueMotes)
          : 546,
      riftPathProgress:
        typeof parsed.riftPathProgress === 'number' && Number.isFinite(parsed.riftPathProgress)
          ? Math.max(0, Math.min(100, Math.floor(parsed.riftPathProgress)))
          : 28,
      champScores:
        parsed.champScores && typeof parsed.champScores === 'object'
          ? { ...(parsed.champScores as Record<string, number>) }
          : {},
      friendsList: Array.isArray(parsed.friendsList)
        ? parsed.friendsList.filter(
            (f): f is SavedFriendRecord =>
              Boolean(f) && typeof f.id === 'string' && typeof f.name === 'string' && typeof f.tag === 'string',
          )
        : [],
      rolePrefOrder: normalizeRolePrefOrder(parsed.rolePrefOrder),
      rolePrefAny: Boolean(parsed.rolePrefAny),
    };
    cachedProfile = merged;
    return merged;
  } catch {
    cachedProfile = fallback;
    return fallback;
  }
}

export function savePlayerProfile(profile: PlayerProfile): void {
  cachedProfile = profile;
  try {
    // Keep the persisted primary clientId stable in localStorage so secondary tabs never clobber it
    const toPersist: PlayerProfile =
      persistedBaseClientId && profile.clientId !== persistedBaseClientId
        ? { ...profile, clientId: persistedBaseClientId }
        : profile;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(toPersist));
  } catch {
    // Ignore private mode quota errors
  }
}

export function updatePlayerNickname(name: string): PlayerProfile {
  const prof = loadPlayerProfile();
  const clean = name.trim().replace(/[<>]/g, '').slice(0, 14);
  if (clean.length > 0) {
    prof.nickname = clean;
    savePlayerProfile(prof);
  }
  return prof;
}

export function updatePlayerSettings(patch: Partial<PlayerSettings>): PlayerProfile {
  const prof = loadPlayerProfile();
  prof.settings = { ...prof.settings, ...patch };
  savePlayerProfile(prof);
  return prof;
}

export function updateCustomRelayUrl(url: string): PlayerProfile {
  const prof = loadPlayerProfile();
  prof.customRelayUrl = url.trim();
  savePlayerProfile(prof);
  return prof;
}

export function appendMatchHistory(record: MatchHistoryRecord): PlayerProfile {
  const prof = loadPlayerProfile();
  prof.history = [record, ...prof.history.filter((r) => r.id !== record.id)].slice(0, 20);
  savePlayerProfile(prof);
  return prof;
}

export function addYellowDiamonds(amount: number): PlayerProfile {
  const prof = loadPlayerProfile();
  if (amount > 0 && Number.isFinite(amount)) {
    prof.yellowDiamonds = Math.max(0, Math.floor(prof.yellowDiamonds + amount));
    savePlayerProfile(prof);
  }
  return prof;
}

export function recordRedeemedCdk(record: RedeemedCdkRecord): PlayerProfile {
  const prof = loadPlayerProfile();
  prof.yellowDiamonds = Math.max(0, Math.floor(prof.yellowDiamonds + record.diamonds));
  prof.redeemedCdks = [record, ...prof.redeemedCdks.filter((r) => r.code !== record.code)].slice(0, 80);
  savePlayerProfile(prof);
  return prof;
}

export function spendYellowDiamondsAndUnlockSkin(
  skinKey: string,
  cost: number,
): { ok: boolean; reason?: string; profile: PlayerProfile } {
  const prof = loadPlayerProfile();
  if (prof.unlockedSkins.includes(skinKey)) {
    return { ok: true, profile: prof };
  }
  if (prof.yellowDiamonds < cost) {
    return { ok: false, reason: 'insufficient_diamonds', profile: prof };
  }
  prof.yellowDiamonds = Math.max(0, Math.floor(prof.yellowDiamonds - cost));
  prof.unlockedSkins = [...prof.unlockedSkins, skinKey];
  savePlayerProfile(prof);
  return { ok: true, profile: prof };
}

export function claimWelcomeGift(): PlayerProfile {
  const prof = loadPlayerProfile();
  if (!prof.welcomeClaimed) {
    prof.welcomeClaimed = true;
    prof.blueMotes += 150;
    savePlayerProfile(prof);
  }
  return prof;
}

export function updateOnlineStatus(status: OnlineStatusId, customText?: string): PlayerProfile {
  const prof = loadPlayerProfile();
  prof.onlineStatus = status;
  if (typeof customText === 'string' && customText.trim().length > 0) {
    prof.customStatusText = customText.trim().replace(/[<>]/g, '').slice(0, 24);
  }
  savePlayerProfile(prof);
  return prof;
}

export function addFriendToProfile(friend: SavedFriendRecord): { added: boolean; profile: PlayerProfile } {
  const prof = loadPlayerProfile();
  if (prof.friendsList.some((f) => f.id === friend.id || (f.name === friend.name && f.tag === friend.tag))) {
    return { added: false, profile: prof };
  }
  prof.friendsList = [friend, ...prof.friendsList].slice(0, 40);
  savePlayerProfile(prof);
  return { added: true, profile: prof };
}

export function updateRolePreference(order: RoleSlotId[], anyRole: boolean): PlayerProfile {
  const prof = loadPlayerProfile();
  prof.rolePrefOrder = normalizeRolePrefOrder(order);
  prof.rolePrefAny = Boolean(anyRole);
  savePlayerProfile(prof);
  return prof;
}

export function applyMatchProgression(
  won: boolean,
  heroId: HeroId,
  kills: number,
  assists: number,
): MatchProgressionResult {
  const prof = loadPlayerProfile();
  const prevLevel = prof.level;
  const xpBefore = prof.xp;
  // Tuned so first victory (e.g. Lv.1 18 XP + 93 XP = 111 -> Lv.2) reliably triggers the authentic IMG_9471 Level Up screen!
  const xpGained = (won ? 88 : 48) + Math.min(25, kills * 2 + assists);
  const totalXp = xpBefore + xpGained;
  const levelsGained = Math.floor(totalXp / 100);
  const newLevel = prevLevel + levelsGained;
  const xpAfter = totalXp % 100;
  const leveledUp = newLevel > prevLevel;

  const champScoreBefore = prof.champScores[heroId] ?? 120;
  const champScoreGained = (won ? 28 : 14) + Math.min(22, kills * 2 + assists);
  const blueMotesBefore = prof.blueMotes;
  const blueMotesGained = (won ? 26 : 16) + (leveledUp ? 50 : 0);
  const riftPathBefore = prof.riftPathProgress;
  const riftPathAfter = Math.min(100, riftPathBefore + (won ? 18 : 10));

  prof.level = newLevel;
  prof.xp = xpAfter;
  prof.blueMotes = blueMotesBefore + blueMotesGained;
  prof.riftPathProgress = riftPathAfter;
  prof.champScores[heroId] = champScoreBefore + champScoreGained;
  savePlayerProfile(prof);

  return {
    prevLevel,
    newLevel,
    leveledUp,
    xpBefore,
    xpAfter,
    xpGained,
    xpPct: Number((xpAfter + 0.08).toFixed(2)),
    heroId,
    champScoreBefore,
    champScoreGained,
    blueMotesBefore,
    blueMotesGained,
    riftPathBefore,
    riftPathAfter,
  };
}


