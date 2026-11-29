import { loadPlayerProfile } from '../config/playerProfile';
import { KEYSTONE_BY_ID } from '../config/keystones';
import { HERO_REGISTRY } from '../heroes/heroRegistry';
import type { KeystoneId, LaneId, RoleSlotId, SecondarySummonerId, TeamRosterSlot } from '../types/game';
import type { HeroId } from '../types/hero';
import { HostRoomAuthority } from './HostRoomAuthority';
import { P2PStarTransport } from './P2PStarTransport';
import {
  formatRoomCode6,
  generateRoomCode6,
  normalizeRoomCode6,
  type ClientToServerMsg,
  type FriendRoomMode,
  type MatchLaunchPayload,
  type P2PTransportKind,
  type RemotePlayerCmd,
  type RoomPhase,
  type RoomSeat,
  type RoomStateSnapshot,
  type ServerToClientMsg,
  type WorldStatePacket,
} from './protocol';

const VALID_ROLES = new Set<RoleSlotId>(['top', 'roam', 'mid', 'bot_adc', 'bot_sup']);
const VALID_MODES = new Set<FriendRoomMode>(['coop_5v5', 'custom_5v5', 'aram_duel']);
const VALID_PHASES = new Set<RoomPhase>(['room', 'draft', 'playing']);

function hasOwnKey(obj: object, key: unknown): key is string {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);
}

function safeNonNegInt(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.floor(v)) : fallback;
}

function safeRole(v: unknown): RoleSlotId {
  return typeof v === 'string' && VALID_ROLES.has(v as RoleSlotId) ? (v as RoleSlotId) : 'mid';
}

function safeLane(v: unknown): LaneId {
  return v === 'top' || v === 'mid' || v === 'bot' ? v : 'mid';
}

function safeSecondarySummoner(v: unknown): SecondarySummonerId {
  return v === 'ignite' || v === 'heal' || v === 'smite' ? v : 'ignite';
}

export interface RoomClientCallbacks {
  onStatusChange?: (status: 'disconnected' | 'connecting' | 'connected') => void;
  onStageChange?: (stageText: string) => void;
  onTransportChange?: (kind: P2PTransportKind) => void;
  onRoomState?: (state: RoomStateSnapshot, yourPeerId: string) => void;
  onError?: (message: string) => void;
  onMatchLaunch?: (payload: MatchLaunchPayload) => void;
  onGuestCmd?: (fromPeerId: string, uid: string, cmd: RemotePlayerCmd) => void;
  onHostState?: (packet: WorldStatePacket) => void;
  onPeerPresence?: (peerId: string, uid: string, connected: boolean, nickname: string) => void;
  onPingMs?: (ms: number) => void;
}

/**
 * Clean zero-relay invite URL: only appends `?room=482916` (zero `?relay=` server parameters!).
 */
export function buildInviteLink(roomCode: string): string {
  const url = new URL(window.location.href);
  url.searchParams.delete('relay');
  url.searchParams.set('room', normalizeRoomCode6(roomCode));
  return url.toString();
}

export class RoomClient {
  private transport: P2PStarTransport | null = null;
  private authority: HostRoomAuthority | null = null;
  private status: 'disconnected' | 'connecting' | 'connected' = 'disconnected';
  private transportKind: P2PTransportKind = 'disconnected';
  private callbacks: RoomClientCallbacks = {};
  private pingTimer: number | null = null;
  private lastPingMs: number | null = null;
  private currentRoomCode: string | null = null;
  private currentState: RoomStateSnapshot | null = null;

  public setCallbacks(cbs: RoomClientCallbacks): void {
    this.callbacks = { ...this.callbacks, ...cbs };
  }

  public getStatus(): 'disconnected' | 'connecting' | 'connected' {
    return this.status;
  }

  public getTransportKind(): P2PTransportKind {
    return this.transportKind;
  }

  public getTransportBadgeText(): string {
    if (this.transportKind === 'host_local') {
      const peers = this.transport?.getConnectedPeerCount() ?? 0;
      return peers > 0 ? `房主 P2P 直连 (${peers}好友)` : '房主本机 · 等待好友';
    }
    if (this.transportKind === 'p2p_local') {
      return `同网直连 ${this.lastPingMs !== null ? `${this.lastPingMs}ms` : ''}`.trim();
    }
    if (this.transportKind === 'p2p_direct') {
      return `P2P 直连 ${this.lastPingMs !== null ? `${this.lastPingMs}ms` : ''}`.trim();
    }
    return '未连接';
  }

  public getRoomState(): RoomStateSnapshot | null {
    return this.currentState;
  }

  public getRoomCode(): string | null {
    return this.currentRoomCode;
  }

  public getLastPingMs(): number | null {
    return this.lastPingMs;
  }

  public isHost(): boolean {
    const prof = loadPlayerProfile();
    return Boolean(this.authority && this.currentState && this.currentState.hostPeerId === prof.clientId);
  }

  public isConnectedInRoom(): boolean {
    return this.status === 'connected' && this.currentState !== null;
  }

  /**
   * Creates a Zero-Relay P2P room directly inside this browser with a pure 6-digit numeric code.
   */
  public async createRoom(mode: FriendRoomMode, desiredCode?: string, preferredRole?: RoleSlotId): Promise<string> {
    this.disconnect(false);
    const prof = loadPlayerProfile();
    const cleaned = desiredCode ? normalizeRoomCode6(desiredCode) : '';
    const code = cleaned.length === 6 ? cleaned : generateRoomCode6();
    const prefRole: RoleSlotId | undefined = preferredRole ?? prof.rolePrefOrder?.[0];

    this.currentRoomCode = code;
    this.setStatus('connecting');
    this.callbacks.onStageChange?.(`正在创建房间 ${formatRoomCode6(code)}...`);

    const transport = new P2PStarTransport('host', code, prof.clientId, {
      onStage: (txt) => this.callbacks.onStageChange?.(txt),
      onTransportKind: (k) => this.setTransportKind(k),
      onMessageFromPeer: (fromPeerId, payload) => {
        this.handleHostInboundFromGuest(fromPeerId, payload);
      },
      onPeerDisconnected: (guestId) => {
        this.authority?.handlePeerDisconnect(guestId);
      },
    });
    this.transport = transport;
    transport.startHost();

    this.authority = new HostRoomAuthority(
      code,
      prof.clientId,
      prof.nickname,
      mode,
      (targetPeerId, msg) => {
        if (targetPeerId === prof.clientId) {
          this.handleServerToClientMessage(msg);
        } else {
          this.transport?.sendToPeer(targetPeerId, JSON.stringify(msg), 'ctrl');
        }
      },
      (kickedPeerId) => {
        this.transport?.disconnectPeer(kickedPeerId);
      },
      prefRole,
    );

    this.setStatus('connected');
    this.setTransportKind('host_local');
    this.lastPingMs = 1;
    this.callbacks.onPingMs?.(1);
    this.callbacks.onStageChange?.('');
    return code;
  }

  /**
   * Joins a friend's room by 6-digit numeric room code over direct browser-to-browser WebRTC P2P.
   */
  public async joinRoom(roomCode: string, preferredRole?: RoleSlotId): Promise<void> {
    const clean = normalizeRoomCode6(roomCode);
    if (clean.length !== 6) {
      throw new Error('请输入完整的 6 位数字房间号');
    }
    this.disconnect(false);

    const prof = loadPlayerProfile();
    const prefRole: RoleSlotId | undefined = preferredRole ?? prof.rolePrefOrder?.[0];
    this.currentRoomCode = clean;
    this.setStatus('connecting');

    const transport = new P2PStarTransport('guest', clean, prof.clientId, {
      onStage: (txt) => this.callbacks.onStageChange?.(txt),
      onTransportKind: (k) => this.setTransportKind(k),
      onMessageFromPeer: (_hostId, payload) => {
        let msg: ServerToClientMsg;
        try {
          msg = JSON.parse(payload) as ServerToClientMsg;
        } catch {
          return;
        }
        this.handleServerToClientMessage(msg);
      },
      onPeerDisconnected: () => {
        if (this.transport === transport) {
          this.stopPingLoop();
          this.setStatus('disconnected');
          this.setTransportKind('disconnected');
          this.callbacks.onError?.('与房主的 P2P 直连已断开，重新输入原 6 位房号即可重连回场');
        }
      },
    });
    this.transport = transport;

    try {
      await transport.joinAsGuest(prof.nickname);
    } catch (err) {
      if (this.transport === transport) {
        this.transport = null;
        this.setStatus('disconnected');
        this.setTransportKind('disconnected');
        this.callbacks.onStageChange?.('');
      }
      throw err;
    }

    this.setStatus('connected');
    this.callbacks.onStageChange?.('');
    this.send({
      type: 'join_room',
      roomCode: clean,
      peerId: prof.clientId,
      nickname: prof.nickname,
      preferredRole: prefRole,
    });
    this.startPingLoop();
  }

  public setSeatRole(role: RoleSlotId): void {
    this.send({ type: 'set_seat_role', role });
  }

  public send(msg: ClientToServerMsg): void {
    const prof = loadPlayerProfile();
    if (this.authority) {
      this.authority.handleClientMessage(prof.clientId, msg);
      return;
    }
    if (this.transport) {
      this.transport.sendToHost(JSON.stringify(msg), 'ctrl');
    }
  }

  public sendGuestCmd(uid: string, cmd: RemotePlayerCmd): void {
    this.send({ type: 'guest_cmd', uid, cmd });
  }

  public sendHostState(packet: WorldStatePacket): void {
    if (!this.authority || !this.transport) return;
    if (this.transport.getConnectedPeerCount() === 0) return;
    // Send 20Hz battle snapshot over unordered unreliable WebRTC `state` channel -> zero TCP lag spikes!
    const payload = JSON.stringify({ type: 'host_state', packet } satisfies ServerToClientMsg);
    this.transport.broadcastToGuests(payload, 'state');
  }

  public disconnect(notifyLeave = true): void {
    this.stopPingLoop();
    if (notifyLeave && !this.authority && this.transport) {
      this.transport.sendToHost(JSON.stringify({ type: 'leave_room' } satisfies ClientToServerMsg), 'ctrl');
    }
    if (this.transport) {
      this.transport.close();
      this.transport = null;
    }
    this.authority = null;
    this.currentState = null;
    this.currentRoomCode = null;
    this.lastPingMs = null;
    this.setTransportKind('disconnected');
    this.setStatus('disconnected');
    this.callbacks.onStageChange?.('');
  }

  private handleHostInboundFromGuest(fromPeerId: string, raw: string): void {
    if (!this.authority) return;
    let msg: ClientToServerMsg;
    try {
      msg = JSON.parse(raw) as ClientToServerMsg;
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;
    this.authority.handleClientMessage(fromPeerId, msg);
  }

  private handleServerToClientMessage(msg: ServerToClientMsg): void {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'pong') {
      const sentT = typeof msg.t === 'number' && Number.isFinite(msg.t) ? msg.t : performance.now();
      const rtt = Math.max(1, Math.round(performance.now() - sentT));
      this.lastPingMs = rtt;
      this.callbacks.onPingMs?.(rtt);
      return;
    }
    if (msg.type === 'room_state') {
      if (!msg.state || typeof msg.state !== 'object') return;
      const safeCode = normalizeRoomCode6(String(msg.state.roomCode ?? ''));
      const rawSeats = Array.isArray(msg.state.seats) ? msg.state.seats : [];
      const safeSeats: RoomSeat[] = rawSeats.map((rawSeat, idx) => {
        const s = rawSeat && typeof rawSeat === 'object' ? rawSeat : ({} as Partial<RoomSeat>);
        return {
          seatIndex:
            Number.isInteger(s.seatIndex) && (s.seatIndex as number) >= 0 && (s.seatIndex as number) < 10
              ? (s.seatIndex as number)
              : idx,
          uid: typeof s.uid === 'string' && s.uid ? s.uid : `seat_${idx}`,
          team: s.team === 'red' ? 'red' : 'blue',
          role: safeRole(s.role),
          lane: safeLane(s.lane),
          peerId: typeof s.peerId === 'string' ? s.peerId : null,
          displayName: String(s.displayName ?? ''),
          heroId: hasOwnKey(HERO_REGISTRY, s.heroId) ? (s.heroId as HeroId) : null,
          skinId: typeof s.skinId === 'string' && s.skinId ? s.skinId : 'classic',
          secondarySummoner: safeSecondarySummoner(s.secondarySummoner),
          keystoneId: hasOwnKey(KEYSTONE_BY_ID, s.keystoneId) ? (s.keystoneId as KeystoneId) : 'conqueror',
          ready: Boolean(s.ready),
          locked: Boolean(s.locked),
          connected: Boolean(s.connected),
        };
      });
      const safeChat = Array.isArray(msg.state.chat)
        ? msg.state.chat
            .filter((c): c is RoomStateSnapshot['chat'][number] => Boolean(c && typeof c === 'object'))
            .map((c, idx) => ({
              id: safeNonNegInt(c.id, idx),
              sender: String(c.sender ?? ''),
              text: String(c.text ?? ''),
              team: c.team === 'blue' || c.team === 'red' ? c.team : undefined,
              ts: safeNonNegInt(c.ts, 0),
            }))
        : [];
      const safeState: RoomStateSnapshot = {
        roomCode: safeCode,
        hostPeerId: typeof msg.state.hostPeerId === 'string' ? msg.state.hostPeerId : '',
        mode: VALID_MODES.has(msg.state.mode) ? msg.state.mode : 'coop_5v5',
        mapTheme: msg.state.mapTheme === 'aram' ? 'aram' : 'mid',
        allowMirrorHeroes: Boolean(msg.state.allowMirrorHeroes),
        phase: VALID_PHASES.has(msg.state.phase) ? msg.state.phase : 'room',
        draftCountdownSec: safeNonNegInt(msg.state.draftCountdownSec, 0),
        seats: safeSeats,
        chat: safeChat,
      };
      this.currentState = safeState;
      this.currentRoomCode = safeCode;
      this.callbacks.onRoomState?.(safeState, String(msg.yourPeerId ?? ''));
    } else if (msg.type === 'error') {
      this.callbacks.onError?.(String(msg.message ?? ''));
    } else if (msg.type === 'match_launch') {
      if (!msg.payload || typeof msg.payload !== 'object') return;
      const rawRoster = Array.isArray(msg.payload.roster) ? msg.payload.roster : [];
      const safeRoster: TeamRosterSlot[] = rawRoster
        .filter((r): r is TeamRosterSlot => Boolean(r && typeof r === 'object'))
        .map((r, idx): TeamRosterSlot => {
          const team = r.team === 'red' ? 'red' : 'blue';
          return {
            uid: typeof r.uid === 'string' && r.uid ? r.uid : `hero_${team}_${idx}`,
            displayName: String(r.displayName ?? ''),
            team,
            role: safeRole(r.role),
            lane: safeLane(r.lane),
            heroId: hasOwnKey(HERO_REGISTRY, r.heroId) ? (r.heroId as HeroId) : 'garen',
            isHuman: Boolean(r.isHuman),
            peerId: typeof r.peerId === 'string' ? r.peerId : undefined,
            skinId: typeof r.skinId === 'string' && r.skinId ? r.skinId : 'classic',
            secondarySummoner: safeSecondarySummoner(r.secondarySummoner),
            keystoneId: hasOwnKey(KEYSTONE_BY_ID, r.keystoneId) ? (r.keystoneId as KeystoneId) : undefined,
          };
        });
      if (safeRoster.length === 0) return;
      this.callbacks.onMatchLaunch?.({
        roomCode: normalizeRoomCode6(String(msg.payload.roomCode ?? '')),
        mode: VALID_MODES.has(msg.payload.mode) ? msg.payload.mode : 'coop_5v5',
        mapTheme: msg.payload.mapTheme === 'aram' ? 'aram' : 'mid',
        hostPeerId: typeof msg.payload.hostPeerId === 'string' ? msg.payload.hostPeerId : '',
        roster: safeRoster,
      });
    } else if (msg.type === 'guest_cmd') {
      if (this.authority && msg.cmd && typeof msg.cmd === 'object') {
        this.callbacks.onGuestCmd?.(String(msg.fromPeerId ?? ''), String(msg.uid ?? ''), msg.cmd);
      }
    } else if (msg.type === 'host_state') {
      if (msg.packet && typeof msg.packet === 'object') {
        this.callbacks.onHostState?.(msg.packet);
      }
    } else if (msg.type === 'peer_presence') {
      this.callbacks.onPeerPresence?.(
        String(msg.peerId ?? ''),
        String(msg.uid ?? ''),
        Boolean(msg.connected),
        String(msg.nickname ?? ''),
      );
    }
  }

  private setStatus(next: 'disconnected' | 'connecting' | 'connected'): void {
    this.status = next;
    this.callbacks.onStatusChange?.(next);
  }

  private setTransportKind(kind: P2PTransportKind): void {
    this.transportKind = kind;
    this.callbacks.onTransportChange?.(kind);
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    const tick = () => this.send({ type: 'ping', t: performance.now() });
    tick();
    this.pingTimer = window.setInterval(tick, 2200);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }
}

export const roomClient = new RoomClient();
