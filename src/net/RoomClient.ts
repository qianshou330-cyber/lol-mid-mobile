import { loadPlayerProfile, updateCustomRelayUrl } from '../config/playerProfile';
import type {
  ClientToServerMsg,
  FriendRoomMode,
  MatchLaunchPayload,
  RemotePlayerCmd,
  RoomStateSnapshot,
  ServerToClientMsg,
  WorldStatePacket,
} from './protocol';

export interface RoomClientCallbacks {
  onStatusChange?: (status: 'disconnected' | 'connecting' | 'connected') => void;
  onRoomState?: (state: RoomStateSnapshot, yourPeerId: string) => void;
  onError?: (message: string) => void;
  onMatchLaunch?: (payload: MatchLaunchPayload) => void;
  onGuestCmd?: (fromPeerId: string, uid: string, cmd: RemotePlayerCmd) => void;
  onHostState?: (packet: WorldStatePacket) => void;
  onPeerPresence?: (peerId: string, uid: string, connected: boolean, nickname: string) => void;
  onPingMs?: (ms: number) => void;
}

/**
 * Resolves the WebSocket relay URL from URL `?relay=...` -> saved localStorage setting -> local dev default.
 */
export function resolveRelayUrl(): string {
  const params = new URLSearchParams(window.location.search);
  const queryRelay = params.get('relay')?.trim();
  if (queryRelay) {
    updateCustomRelayUrl(queryRelay);
    return queryRelay;
  }
  const saved = loadPlayerProfile().customRelayUrl;
  if (saved) return saved;
  if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
    return 'ws://127.0.0.1:8787';
  }
  return '';
}

export function buildInviteLink(roomCode: string, relayUrl?: string): string {
  const url = new URL(window.location.href);
  url.searchParams.set('room', roomCode);
  const r = (relayUrl ?? resolveRelayUrl()).trim();
  if (r) url.searchParams.set('relay', r);
  return url.toString();
}

export class RoomClient {
  private ws: WebSocket | null = null;
  private status: 'disconnected' | 'connecting' | 'connected' = 'disconnected';
  private callbacks: RoomClientCallbacks = {};
  private pingTimer: number | null = null;
  private lastPingMs: number | null = null;
  private currentRoomCode: string | null = null;
  private currentState: RoomStateSnapshot | null = null;
  private activeRelayUrl = '';

  public setCallbacks(cbs: RoomClientCallbacks): void {
    this.callbacks = { ...this.callbacks, ...cbs };
  }

  public getStatus(): 'disconnected' | 'connecting' | 'connected' {
    return this.status;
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

  public getActiveRelayUrl(): string {
    return this.activeRelayUrl;
  }

  public isHost(): boolean {
    const prof = loadPlayerProfile();
    return Boolean(this.currentState && this.currentState.hostPeerId === prof.clientId);
  }

  public isConnectedInRoom(): boolean {
    return this.status === 'connected' && this.currentState !== null;
  }

  private setStatus(next: 'disconnected' | 'connecting' | 'connected'): void {
    this.status = next;
    this.callbacks.onStatusChange?.(next);
  }

  private connectSocket(relayUrl: string, roomHint?: string): Promise<void> {
    this.disconnect(false);
    const trimmed = relayUrl.trim();
    if (!trimmed) {
      return Promise.reject(new Error('请先填写联机中继服务器地址（如 ws://127.0.0.1:8787 或你的 Cloudflare Workers wss:// 地址）'));
    }
    this.activeRelayUrl = trimmed;
    updateCustomRelayUrl(trimmed);
    this.setStatus('connecting');

    let finalUrl = trimmed;
    if (roomHint) {
      try {
        const u = new URL(trimmed);
        u.searchParams.set('room', roomHint.toUpperCase());
        finalUrl = u.toString();
      } catch {
        // Use raw url
      }
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          try { ws.close(); } catch {}
          this.setStatus('disconnected');
          reject(new Error('连接联机中继超时（请检查中继地址或网络状态）'));
        }
      }, 6500);

      let ws: WebSocket;
      try {
        ws = new WebSocket(finalUrl);
      } catch (err) {
        window.clearTimeout(timer);
        this.setStatus('disconnected');
        reject(err instanceof Error ? err : new Error('无效的 WebSocket 地址'));
        return;
      }

      this.ws = ws;

      ws.onopen = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        this.setStatus('connected');
        this.startPingLoop();
        resolve();
      };

      ws.onerror = () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          this.setStatus('disconnected');
          reject(new Error('无法连接到联机房间服务器，请确认中继服务已启动'));
        }
      };

      ws.onclose = () => {
        this.stopPingLoop();
        if (this.ws === ws) {
          this.ws = null;
          this.setStatus('disconnected');
        }
      };

      ws.onmessage = (ev) => {
        let msg: ServerToClientMsg;
        try {
          msg = JSON.parse(String(ev.data)) as ServerToClientMsg;
        } catch {
          return;
        }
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
      };
    });
  }

  public async createRoom(mode: FriendRoomMode, relayUrl?: string, desiredCode?: string): Promise<void> {
    const prof = loadPlayerProfile();
    const code =
      desiredCode?.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) ||
      'WR' + Math.random().toString(36).slice(2, 6).toUpperCase();
    await this.connectSocket(relayUrl ?? resolveRelayUrl(), code);
    this.send({
      type: 'create_room',
      peerId: prof.clientId,
      nickname: prof.nickname,
      mode,
      roomCode: code,
    });
  }

  public async joinRoom(roomCode: string, relayUrl?: string): Promise<void> {
    const prof = loadPlayerProfile();
    const clean = roomCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (!clean) throw new Error('请输入有效的房间号');
    await this.connectSocket(relayUrl ?? resolveRelayUrl(), clean);
    this.send({
      type: 'join_room',
      roomCode: clean,
      peerId: prof.clientId,
      nickname: prof.nickname,
    });
  }

  public send(msg: ClientToServerMsg): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public sendGuestCmd(uid: string, cmd: RemotePlayerCmd): void {
    this.send({ type: 'guest_cmd', uid, cmd });
  }

  public sendHostState(packet: WorldStatePacket): void {
    this.send({ type: 'host_state', packet });
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    const tick = () => this.send({ type: 'ping', t: performance.now() });
    tick();
    this.pingTimer = window.setInterval(tick, 2500);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  public disconnect(notifyLeave = true): void {
    this.stopPingLoop();
    if (notifyLeave && this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.send({ type: 'leave_room' });
    }
    if (this.ws) {
      try { this.ws.close(); } catch {}
      this.ws = null;
    }
    this.currentState = null;
    this.currentRoomCode = null;
    this.lastPingMs = null;
    this.setStatus('disconnected');
  }
}

export const roomClient = new RoomClient();
