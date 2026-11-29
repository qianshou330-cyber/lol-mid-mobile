import type { Team } from '../types/combat';
import type {
  AttackTargetMode,
  KeystoneId,
  LaneId,
  MapTheme,
  PingKind,
  QuickChatMessage,
  RoleSlotId,
  SecondarySummonerId,
  SummonerSlot,
  SurrenderVoteState,
  TeamRosterSlot,
} from '../types/game';
import type { HeroId, SkillSlot } from '../types/hero';

export type FriendRoomMode = 'coop_5v5' | 'custom_5v5' | 'aram_duel';

export type RoomPhase = 'room' | 'draft' | 'playing';

export type P2PTransportKind = 'disconnected' | 'host_local' | 'p2p_direct' | 'p2p_local';

/** Normalizes any input down to at most 6 pure numeric digits */
export function normalizeRoomCode6(raw: string): string {
  return String(raw ?? '').replace(/\D/g, '').slice(0, 6);
}

/** Generates a random 6-digit numeric room code in [100000, 999999] */
export function generateRoomCode6(): string {
  return String(100000 + Math.floor(Math.random() * 900000));
}

/** Formats 6-digit room code for readable display: "482916" -> "482 916" */
export function formatRoomCode6(code: string): string {
  const clean = normalizeRoomCode6(code);
  return clean.length === 6 ? `${clean.slice(0, 3)} ${clean.slice(3)}` : clean;
}

export interface RoomSeat {
  seatIndex: number;
  uid: string;
  team: Team;
  role: RoleSlotId;
  lane: LaneId;
  peerId: string | null;
  displayName: string;
  heroId: HeroId | null;
  skinId: string;
  secondarySummoner: SecondarySummonerId;
  keystoneId: KeystoneId;
  ready: boolean;
  locked: boolean;
  connected: boolean;
}

export interface RoomStateSnapshot {
  roomCode: string;
  hostPeerId: string;
  mode: FriendRoomMode;
  mapTheme: MapTheme;
  allowMirrorHeroes: boolean;
  phase: RoomPhase;
  draftCountdownSec: number;
  seats: RoomSeat[];
  chat: { id: number; sender: string; text: string; team?: Team; ts: number }[];
}

export type RemotePlayerCmd =
  | { kind: 'move'; dx: number; dz: number }
  | { kind: 'move_target'; x: number; z: number }
  | { kind: 'attack'; holding: boolean; mode: AttackTargetMode }
  | { kind: 'skill'; slot: SkillSlot; dirX: number; dirZ: number; distanceRatio: number; isQuickTap: boolean }
  | { kind: 'summoner'; slot: SummonerSlot; dirX: number; dirZ: number; distanceRatio: number; isQuickTap: boolean }
  | { kind: 'enchant'; dirX?: number; dirZ?: number }
  | { kind: 'summon_herald' }
  | { kind: 'mastery' }
  | { kind: 'upgrade'; slot: SkillSlot }
  | { kind: 'buy'; itemId: string }
  | { kind: 'sell'; slotIndex: number }
  | { kind: 'recall' }
  | { kind: 'ward' }
  | { kind: 'lock_target'; uid: string | null }
  | { kind: 'ping'; pingKind: PingKind; x?: number; z?: number }
  | { kind: 'quick_chat'; text: string }
  | { kind: 'surrender_vote'; accept: boolean };

/** Compact quantized hero state sent at 20Hz from Host -> Guests */
export interface NetHeroState {
  uid: string;
  x: number;
  z: number;
  yaw: number;
  hp: number;
  maxHp: number;
  shield: number;
  res: number;
  maxRes: number;
  lvl: number;
  xpRatio: number;
  sp: number;
  gold: number;
  cs: number;
  k: number;
  d: number;
  a: number;
  dmg: number;
  taken: number;
  turretDmg: number;
  alive: boolean;
  respawn: number;
  recalling: boolean;
  recallProg: number;
  moving: boolean;
  offlineBot: boolean;
  items: string[];
  ranks: [number, number, number, number];
  cds: [number, number, number, number];
  sumCds: [number, number];
  wardCharges: number;
  wardCd: number;
  buffs: number; // bitmask: 1=red, 2=blue, 4=baron, 8=brush, 16=stealthed, 32=stasis, 64=herald_eye, 128=elder
  enchantCd?: number;
}

export interface NetUnitCompact {
  uid: string;
  team: Team;
  kind: 'turret' | 'inhibitor' | 'nexus' | 'minion' | 'monster' | 'ward';
  x: number;
  z: number;
  yaw?: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  subKind?: string;
  respawn?: number;
}

export type NetWorldEvent =
  | { kind: 'announce'; text: string; tone: 'gold' | 'blue' | 'red'; iconPath?: string }
  | { kind: 'sfx'; sfx: string; x?: number; z?: number }
  | { kind: 'monster_sfx'; campKind: string; event: string; x?: number; z?: number }
  | { kind: 'vo_ban'; heroId: HeroId; x?: number; z?: number }
  | { kind: 'ring'; x: number; z: number; r0: number; r1: number; color: number; dur: number }
  | { kind: 'popup'; x: number; z: number; text: string; style: 'physical' | 'magic' | 'true' | 'heal' | 'gold' | 'status' }
  | { kind: 'ping'; pingKind: PingKind; team: Team; x: number; z: number }
  | { kind: 'chat'; msg: QuickChatMessage }
  | { kind: 'nexus_explode'; winner: Team; loserTeam: Team; x: number; z: number };

export interface WorldStatePacket {
  seq: number;
  elapsedSec: number;
  blueKills: number;
  redKills: number;
  blueDragons: number;
  redDragons: number;
  winner: Team | null;
  surrenderVote: SurrenderVoteState | null;
  heroes: NetHeroState[];
  structures: NetUnitCompact[];
  minions: NetUnitCompact[];
  monsters: NetUnitCompact[];
  wards: NetUnitCompact[];
  events: NetWorldEvent[];
}

export interface MatchLaunchPayload {
  roomCode: string;
  mode: FriendRoomMode;
  mapTheme: MapTheme;
  hostPeerId: string;
  roster: TeamRosterSlot[];
}

// Client -> Relay wire messages
export type ClientToServerMsg =
  | { type: 'create_room'; peerId: string; nickname: string; mode: FriendRoomMode; roomCode?: string; preferredRole?: RoleSlotId }
  | { type: 'join_room'; roomCode: string; peerId: string; nickname: string; preferredRole?: RoleSlotId }
  | { type: 'leave_room' }
  | { type: 'set_mode'; mode: FriendRoomMode }
  | { type: 'set_mirror_rule'; allow: boolean }
  | { type: 'switch_seat'; seatIndex: number }
  | { type: 'set_seat_role'; role: RoleSlotId }
  | { type: 'kick_seat'; seatIndex: number }
  | { type: 'toggle_ready' }
  | { type: 'room_chat'; text: string }
  | { type: 'start_draft' }
  | {
      type: 'update_pick';
      heroId?: HeroId;
      skinId?: string;
      secondarySummoner?: SecondarySummonerId;
      keystoneId?: KeystoneId;
      locked?: boolean;
    }
  | { type: 'launch_match' }
  | { type: 'return_to_room' }
  | { type: 'guest_cmd'; uid: string; cmd: RemotePlayerCmd }
  | { type: 'host_state'; packet: WorldStatePacket }
  | { type: 'ping'; t: number };

// Relay -> Client wire messages
export type ServerToClientMsg =
  | { type: 'room_state'; state: RoomStateSnapshot; yourPeerId: string }
  | { type: 'error'; message: string }
  | { type: 'match_launch'; payload: MatchLaunchPayload }
  | { type: 'guest_cmd'; fromPeerId: string; uid: string; cmd: RemotePlayerCmd }
  | { type: 'host_state'; packet: WorldStatePacket }
  | { type: 'peer_presence'; peerId: string; uid: string; connected: boolean; nickname: string }
  | { type: 'pong'; t: number };
