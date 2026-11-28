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

export interface PlayerProfile {
  clientId: string;
  nickname: string;
  settings: PlayerSettings;
  history: MatchHistoryRecord[];
  customRelayUrl: string;
  /** Yellow Diamonds (黄钻) earned via CDK redemption, used to permanently unlock chroma & epic skins */
  yellowDiamonds: number;
  /** Permanently unlocked skins in `${heroId}:${skinId}` format (classic skins are always unlocked by default) */
  unlockedSkins: string[];
  /** Redeemed CDK records (normalized uppercase without dashes) to strictly prevent duplicate claims */
  redeemedCdks: RedeemedCdkRecord[];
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
  return {
    clientId: generateClientId(),
    nickname: randomName,
    settings: {
      joystickMode: 'dynamic',
      joystickSensitivity: 1.0,
      bgmVolume: 0.3,
      sfxVolume: 0.65,
      muted: false,
      targetPriority: 'low_hp',
      redSideMirrorCamera: true,
      lobbyBgTheme: 'coven_all',
      hudLayoutMode: 'auto',
    },
    history: [],
    customRelayUrl: '',
    yellowDiamonds: 0,
    unlockedSkins: [],
    redeemedCdks: [],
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

