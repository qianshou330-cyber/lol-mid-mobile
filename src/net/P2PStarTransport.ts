import { MqttWssSignal, type SignalEnvelope } from './MqttWssSignal';
import type { P2PTransportKind } from './protocol';

/**
 * China-friendly + Global STUN ICE server pool for WebRTC NAT traversal.
 * Zero TURN relay servers: 100% browser-to-browser direct P2P encrypted DataChannels.
 */
const P2P_ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.miwifi.com:3478' },
  { urls: 'stun:stun.hitv.com:3478' },
  { urls: 'stun:stun.qq.com:3478' },
  { urls: 'stun:stun.cloudflare.com:3478' },
  { urls: 'stun:stun.l.google.com:19302' },
];

export interface P2PStarCallbacks {
  onStage?: (text: string) => void;
  onTransportKind?: (kind: P2PTransportKind) => void;
  onMessageFromPeer: (fromPeerId: string, payload: string, channel: 'ctrl' | 'state') => void;
  onPeerConnected?: (peerId: string) => void;
  onPeerDisconnected?: (peerId: string) => void;
}

interface PeerLink {
  peerId: string;
  epoch: string;
  pc: RTCPeerConnection;
  ctrl: RTCDataChannel | null;
  state: RTCDataChannel | null;
  pendingIce: RTCIceCandidateInit[];
  remoteDescSet: boolean;
  openedOnce: boolean;
  disconnected: boolean;
}

/**
 * Star-Topology Native WebRTC P2P Transport:
 * - Host maintains 1 RTCPeerConnection per connected Guest (max 9).
 * - Each Guest maintains ONLY 1 RTCPeerConnection directly to Host.
 * - Dual RTCDataChannel per link:
 *   * `ctrl`  (ordered: true)                   -> room state, draft, chat, guest cmds, ping
 *   * `state` (ordered: false, maxRetransmits:0)-> 20Hz WorldStatePacket snapshots (zero head-of-line lag!)
 */
export class P2PStarTransport {
  public readonly role: 'host' | 'guest';
  public readonly roomCode: string;
  public readonly myPeerId: string;

  private readonly cbs: P2PStarCallbacks;
  private signal: MqttWssSignal | null = null;
  private peers = new Map<string, PeerLink>();
  private hostPeerId: string | null = null;
  private closed = false;
  private knockTimer: number | null = null;

  constructor(role: 'host' | 'guest', roomCode: string, myPeerId: string, cbs: P2PStarCallbacks) {
    this.role = role;
    this.roomCode = roomCode;
    this.myPeerId = myPeerId;
    this.cbs = cbs;
  }

  public startHost(): void {
    this.cbs.onTransportKind?.('host_local');
    this.signal = new MqttWssSignal(
      this.roomCode,
      this.myPeerId,
      (env) => this.handleHostSignal(env),
    );
  }

  /**
   * Guest joins an existing 6-digit room by broadcasting lightweight KNOCK envelopes
   * until the Host responds with a WebRTC SDP Offer, then establishing a direct P2P DataChannel.
   */
  public joinAsGuest(nickname: string): Promise<string> {
    const myEpoch = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    this.cbs.onStage?.(`正在搜寻 ${this.roomCode.slice(0, 3)} ${this.roomCode.slice(3)} 房间...`);

    return new Promise((resolve, reject) => {
      let settled = false;
      let sawOffer = false;

      const fail = (msg: string) => {
        if (settled) return;
        settled = true;
        this.stopKnocking();
        this.close();
        reject(new Error(msg));
      };

      const succeed = (hostId: string) => {
        if (settled) return;
        settled = true;
        this.stopKnocking();
        // Zero-Relay Guarantee: close signaling channel shortly after P2P DataChannel opens!
        window.setTimeout(() => {
          if (!this.closed && this.role === 'guest') {
            this.signal?.close();
            this.signal = null;
          }
        }, 1200);
        resolve(hostId);
      };

      const searchTimer = window.setTimeout(() => {
        if (!settled && !sawOffer) {
          fail(`未找到房间 [${this.roomCode}]，请核对 6 位数字房号，或确认房主仍在房间内`);
        }
      }, 7200);

      const iceTimer = window.setTimeout(() => {
        if (!settled && sawOffer) {
          fail(
            '已发现房主，但 P2P 直连受当前网络 NAT 防火墙限制（对称 NAT）。建议双方连接同一 Wi-Fi、开启手机热点互联，或切换网络后重试！',
          );
        }
      }, 11500);

      const clearTimers = () => {
        window.clearTimeout(searchTimer);
        window.clearTimeout(iceTimer);
      };

      this.signal = new MqttWssSignal(this.roomCode, this.myPeerId, (env) => {
        if (this.closed) return;

        if (env.kind === 'room_closed') {
          clearTimers();
          fail('房主已解散该房间');
          return;
        }

        if (env.kind === 'offer' && env.sdp) {
          if (sawOffer && this.hostPeerId && env.from !== this.hostPeerId) return;
          sawOffer = true;
          this.hostPeerId = env.from;
          this.cbs.onStage?.('已找到房主，正在建立 P2P 点对点直连...');
          void this.handleGuestOffer(env.from, env.epoch ?? myEpoch, env.sdp, () => {
            clearTimers();
            succeed(env.from);
          }, (natErr) => {
            clearTimers();
            fail(natErr);
          });
          return;
        }

        if (env.kind === 'ice' && env.candidate && this.hostPeerId === env.from) {
          const link = this.peers.get(env.from);
          if (link) {
            void this.addRemoteIce(link, env.candidate);
          }
        }
      });

      // Broadcast KNOCK immediately and repeat every 850ms until Offer arrives
      const sendKnock = () => {
        if (this.closed || settled || sawOffer) return;
        this.signal?.send({
          to: '*',
          kind: 'knock',
          nickname,
          epoch: myEpoch,
        });
      };
      sendKnock();
      this.knockTimer = window.setInterval(sendKnock, 850);
    });
  }

  public sendToPeer(peerId: string, payload: string, channel: 'ctrl' | 'state' = 'ctrl'): boolean {
    const link = this.peers.get(peerId);
    if (!link) return false;
    const dc = channel === 'state' && link.state?.readyState === 'open' ? link.state : link.ctrl;
    if (!dc || dc.readyState !== 'open') return false;
    // Skip state frame if unreliable channel buffer is saturated (> 64KB) so latency never piles up!
    if (channel === 'state' && dc.bufferedAmount > 65536) return false;
    try {
      dc.send(payload);
      return true;
    } catch {
      return false;
    }
  }

  public broadcastToGuests(payload: string, channel: 'ctrl' | 'state' = 'ctrl'): void {
    for (const peerId of this.peers.keys()) {
      this.sendToPeer(peerId, payload, channel);
    }
  }

  public sendToHost(payload: string, channel: 'ctrl' | 'state' = 'ctrl'): boolean {
    if (!this.hostPeerId) return false;
    return this.sendToPeer(this.hostPeerId, payload, channel);
  }

  public disconnectPeer(peerId: string): void {
    const link = this.peers.get(peerId);
    if (!link) return;
    this.teardownLink(link, false);
  }

  public getConnectedPeerCount(): number {
    let n = 0;
    for (const l of this.peers.values()) {
      if (l.ctrl?.readyState === 'open') n++;
    }
    return n;
  }

  public close(): void {
    if (this.closed) return;
    this.closed = true;
    this.stopKnocking();
    if (this.role === 'host') {
      try {
        this.signal?.send({ to: '*', kind: 'room_closed' });
      } catch {
        // ignore
      }
    }
    this.signal?.close();
    this.signal = null;
    for (const link of Array.from(this.peers.values())) {
      this.teardownLink(link, false);
    }
    this.peers.clear();
  }

  private stopKnocking(): void {
    if (this.knockTimer !== null) {
      window.clearInterval(this.knockTimer);
      this.knockTimer = null;
    }
  }

  private handleHostSignal(env: SignalEnvelope): void {
    if (this.closed) return;

    if (env.kind === 'knock') {
      const guestId = env.from;
      const epoch = env.epoch ?? String(Date.now());
      const existing = this.peers.get(guestId);
      // Ignore duplicate periodic knocks for an already-handshaking or live epoch
      if (existing && existing.epoch === epoch && existing.pc.connectionState !== 'failed') {
        return;
      }
      if (existing) {
        this.teardownLink(existing, false);
      }
      void this.createHostOfferForGuest(guestId, epoch);
      return;
    }

    if (env.kind === 'answer' && env.sdp) {
      const link = this.peers.get(env.from);
      if (!link || link.remoteDescSet) return;
      void (async () => {
        try {
          await link.pc.setRemoteDescription({ type: 'answer', sdp: env.sdp! });
          link.remoteDescSet = true;
          for (const c of link.pendingIce) {
            try { await link.pc.addIceCandidate(c); } catch {}
          }
          link.pendingIce = [];
        } catch {
          // ignore race
        }
      })();
      return;
    }

    if (env.kind === 'ice' && env.candidate) {
      const link = this.peers.get(env.from);
      if (link) {
        void this.addRemoteIce(link, env.candidate);
      }
    }
  }

  private async createHostOfferForGuest(guestId: string, epoch: string): Promise<void> {
    const pc = new RTCPeerConnection({ iceServers: P2P_ICE_SERVERS });
    const ctrl = pc.createDataChannel('ctrl', { ordered: true });
    const state = pc.createDataChannel('state', { ordered: false, maxRetransmits: 0 });

    const link: PeerLink = {
      peerId: guestId,
      epoch,
      pc,
      ctrl,
      state,
      pendingIce: [],
      remoteDescSet: false,
      openedOnce: false,
      disconnected: false,
    };
    this.peers.set(guestId, link);

    this.bindDataChannel(link, ctrl, 'ctrl');
    this.bindDataChannel(link, state, 'state');

    pc.onicecandidate = (ev) => {
      if (ev.candidate && !this.closed) {
        this.signal?.send({
          to: guestId,
          kind: 'ice',
          epoch,
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.teardownLink(link, true);
      } else if (pc.connectionState === 'connected') {
        void this.detectTransportKind(pc);
      }
    };

    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      this.signal?.send({
        to: guestId,
        kind: 'offer',
        epoch,
        sdp: offer.sdp,
      });
    } catch {
      this.teardownLink(link, false);
    }
  }

  private async handleGuestOffer(
    hostId: string,
    epoch: string,
    offerSdp: string,
    onOpened: () => void,
    onFailed: (errMsg: string) => void,
  ): Promise<void> {
    const existing = this.peers.get(hostId);
    if (existing) this.teardownLink(existing, false);

    const pc = new RTCPeerConnection({ iceServers: P2P_ICE_SERVERS });
    const link: PeerLink = {
      peerId: hostId,
      epoch,
      pc,
      ctrl: null,
      state: null,
      pendingIce: [],
      remoteDescSet: false,
      openedOnce: false,
      disconnected: false,
    };
    this.peers.set(hostId, link);

    pc.ondatachannel = (ev) => {
      const ch = ev.channel;
      if (ch.label === 'ctrl') {
        link.ctrl = ch;
        this.bindDataChannel(link, ch, 'ctrl', () => {
          void this.detectTransportKind(pc);
          onOpened();
        });
      } else if (ch.label === 'state') {
        link.state = ch;
        this.bindDataChannel(link, ch, 'state');
      }
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate && !this.closed) {
        this.signal?.send({
          to: hostId,
          kind: 'ice',
          epoch,
          candidate: ev.candidate.toJSON(),
        });
      }
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') {
        if (!link.openedOnce) {
          onFailed(
            'P2P 点对点打洞失败（当前网络存在严格对称 NAT / 防火墙）。建议双方连接同一 Wi-Fi 或切换手机网络后重试！',
          );
        } else {
          this.teardownLink(link, true);
        }
      } else if (pc.connectionState === 'closed') {
        this.teardownLink(link, true);
      } else if (pc.connectionState === 'connected') {
        void this.detectTransportKind(pc);
      }
    };

    try {
      await pc.setRemoteDescription({ type: 'offer', sdp: offerSdp });
      link.remoteDescSet = true;
      for (const c of link.pendingIce) {
        try { await pc.addIceCandidate(c); } catch {}
      }
      link.pendingIce = [];
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      this.signal?.send({
        to: hostId,
        kind: 'answer',
        epoch,
        sdp: answer.sdp,
      });
    } catch {
      onFailed('建立 P2P 会话协商失败，请重试');
    }
  }

  private bindDataChannel(
    link: PeerLink,
    dc: RTCDataChannel,
    kind: 'ctrl' | 'state',
    onOpenExtra?: () => void,
  ): void {
    dc.onopen = () => {
      if (this.closed) return;
      if (kind === 'ctrl') {
        link.openedOnce = true;
        this.cbs.onPeerConnected?.(link.peerId);
        onOpenExtra?.();
      }
    };

    dc.onmessage = (ev) => {
      if (this.closed) return;
      if (typeof ev.data === 'string') {
        this.cbs.onMessageFromPeer(link.peerId, ev.data, kind);
      }
    };

    dc.onclose = () => {
      if (kind === 'ctrl') {
        this.teardownLink(link, true);
      }
    };
  }

  private async addRemoteIce(link: PeerLink, candidate: RTCIceCandidateInit): Promise<void> {
    if (!link.remoteDescSet) {
      link.pendingIce.push(candidate);
      return;
    }
    try {
      await link.pc.addIceCandidate(candidate);
    } catch {
      // ignore late/stale candidates
    }
  }

  private async detectTransportKind(pc: RTCPeerConnection): Promise<void> {
    if (this.role === 'host') return;
    try {
      const stats = await pc.getStats();
      let localType = '';
      stats.forEach((report) => {
        if (report.type === 'candidate-pair' && report.state === 'succeeded' && report.selected) {
          const lc = stats.get(report.localCandidateId);
          if (lc?.candidateType) localType = String(lc.candidateType);
        }
      });
      this.cbs.onTransportKind?.(localType === 'host' ? 'p2p_local' : 'p2p_direct');
    } catch {
      this.cbs.onTransportKind?.('p2p_direct');
    }
  }

  private teardownLink(link: PeerLink, notify: boolean): void {
    if (link.disconnected) return;
    link.disconnected = true;
    if (this.peers.get(link.peerId) === link) {
      this.peers.delete(link.peerId);
    }
    try { link.ctrl?.close(); } catch {}
    try { link.state?.close(); } catch {}
    try { link.pc.close(); } catch {}
    if (notify && link.openedOnce) {
      this.cbs.onPeerDisconnected?.(link.peerId);
    }
  }
}
