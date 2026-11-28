import { loadPlayerProfile } from '../config/playerProfile';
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
  type RoomStateSnapshot,
  type ServerToClientMsg,
  type WorldStatePacket,
} from './protocol';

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
  public async createRoom(mode: FriendRoomMode, desiredCode?: string): Promise<string> {
    this.disconnect(false);
    const prof = loadPlayerProfile();
    const cleaned = desiredCode ? normalizeRoomCode6(desiredCode) : '';
    const code = cleaned.length === 6 ? cleaned : generateRoomCode6();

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
  public async joinRoom(roomCode: string): Promise<void> {
    const clean = normalizeRoomCode6(roomCode);
    if (clean.length !== 6) {
      throw new Error('请输入完整的 6 位数字房间号');
    }
    this.disconnect(false);

    const prof = loadPlayerProfile();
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
    });
    this.startPingLoop();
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
    this.authority.handleClientMessage(fromPeerId, msg);
  }

  private handleServerToClientMessage(msg: ServerToClientMsg): void {
    if (msg.type === 'pong') {
      const rtt = Math.max(1, Math.round(performance.now() - msg.t));
      this.lastPingMs = rtt;
      this.callbacks.onPingMs?.(rtt);
      return;
    }
    if (msg.type === 'room_state') {
      this.currentState = msg.state;
      this.currentRoomCode = msg.state.roomCode;
      this.callbacks.onRoomState?.(msg.state, msg.yourPeerId);
    } else if (msg.type === 'error') {
      this.callbacks.onError?.(msg.message);
    } else if (msg.type === 'match_launch') {
      this.callbacks.onMatchLaunch?.(msg.payload);
    } else if (msg.type === 'guest_cmd') {
      this.callbacks.onGuestCmd?.(msg.fromPeerId, msg.uid, msg.cmd);
    } else if (msg.type === 'host_state') {
      this.callbacks.onHostState?.(msg.packet);
    } else if (msg.type === 'peer_presence') {
      this.callbacks.onPeerPresence?.(msg.peerId, msg.uid, msg.connected, msg.nickname);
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
