/**
 * Zero-dependency dual-path WebRTC signaling channel for 6-digit numeric rooms:
 * 1) Same-device / same-origin `BroadcastChannel` (< 20ms zero-network handshake)
 * 2) Multi-broker public MQTT 3.1.1 over WSS (EMQX China/Global + HiveMQ + Mosquitto)
 *
 * Strictly carries tiny ~2KB WebRTC SDP/ICE handshake envelopes ONLY.
 * Zero gameplay packets ever touch MQTT brokers.
 */

export interface SignalEnvelope {
  /** Unique message ID for cross-broker deduplication */
  mid: string;
  /** 6-digit numeric room code */
  room: string;
  /** Sender persistent clientId */
  from: string;
  /** Target persistent clientId, or '*' for broadcast to room host */
  to: string;
  /** Handshake packet kind */
  kind: 'knock' | 'offer' | 'answer' | 'ice' | 'host_busy' | 'room_closed';
  /** Optional sender nickname */
  nickname?: string;
  /** Ephemeral connection epoch so reconnects cleanly supersede old peer connections */
  epoch?: string;
  /** SDP string or ICE candidate JSON */
  sdp?: string;
  candidate?: RTCIceCandidateInit;
}

const PUBLIC_MQTT_WSS_BROKERS = [
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
];

const BROADCAST_CHANNEL_NAME = 'lolmm_p2p_signal_v2';
const TOPIC_PREFIX = 'lolmm/v2/room/';
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function encodeVarInt(len: number): number[] {
  const out: number[] = [];
  let x = len;
  do {
    let digit = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) digit |= 0x80;
    out.push(digit);
  } while (x > 0);
  return out;
}

function encodeUtf8String(str: string): Uint8Array {
  const bytes = textEncoder.encode(str);
  const out = new Uint8Array(2 + bytes.length);
  out[0] = (bytes.length >> 8) & 0xff;
  out[1] = bytes.length & 0xff;
  out.set(bytes, 2);
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function buildMqttConnect(clientId: string): Uint8Array {
  const proto = encodeUtf8String('MQTT');
  const flags = new Uint8Array([0x04, 0x02, 0x00, 0x28]); // v3.1.1, clean session, 40s keepAlive
  const cid = encodeUtf8String(clientId);
  const body = concatBytes([proto, flags, cid]);
  const hdr = new Uint8Array([0x10, ...encodeVarInt(body.length)]);
  return concatBytes([hdr, body]);
}

function buildMqttSubscribe(packetId: number, topic: string): Uint8Array {
  const pid = new Uint8Array([(packetId >> 8) & 0xff, packetId & 0xff]);
  const t = encodeUtf8String(topic);
  const qos = new Uint8Array([0x00]);
  const body = concatBytes([pid, t, qos]);
  const hdr = new Uint8Array([0x82, ...encodeVarInt(body.length)]);
  return concatBytes([hdr, body]);
}

function buildMqttPublish(topic: string, payloadStr: string): Uint8Array {
  const t = encodeUtf8String(topic);
  const p = textEncoder.encode(payloadStr);
  const body = concatBytes([t, p]);
  const hdr = new Uint8Array([0x30, ...encodeVarInt(body.length)]);
  return concatBytes([hdr, body]);
}

const MQTT_PINGREQ = new Uint8Array([0xc0, 0x00]);

interface BrokerConn {
  url: string;
  ws: WebSocket | null;
  ready: boolean;
  buf: Uint8Array;
  pingTimer: number | null;
}

export class MqttWssSignal {
  private readonly roomCode: string;
  private readonly myPeerId: string;
  private readonly topic: string;
  private readonly onMessage: (env: SignalEnvelope) => void;
  private readonly onBrokerCountChange?: (connectedCount: number) => void;

  private bc: BroadcastChannel | null = null;
  private brokers: BrokerConn[] = [];
  private seenMids = new Set<string>();
  private outboundQueue: string[] = [];
  private closed = false;
  private packetSeq = 1;
  private msgSeq = 1;

  constructor(
    roomCode: string,
    myPeerId: string,
    onMessage: (env: SignalEnvelope) => void,
    onBrokerCountChange?: (connectedCount: number) => void,
  ) {
    this.roomCode = roomCode;
    this.myPeerId = myPeerId;
    this.topic = `${TOPIC_PREFIX}${roomCode}`;
    this.onMessage = onMessage;
    this.onBrokerCountChange = onBrokerCountChange;

    this.initBroadcastChannel();
    this.initMqttBrokers();
  }

  public getConnectedBrokerCount(): number {
    let n = 0;
    for (const b of this.brokers) if (b.ready) n++;
    return n;
  }

  public send(partial: Omit<SignalEnvelope, 'mid' | 'room' | 'from'>): void {
    if (this.closed) return;
    const env: SignalEnvelope = {
      ...partial,
      mid: `${this.myPeerId}_${Date.now().toString(36)}_${this.msgSeq++}`,
      room: this.roomCode,
      from: this.myPeerId,
    };
    this.rememberMid(env.mid);
    const json = JSON.stringify(env);

    // 1. Instant local same-origin channel (< 20ms)
    try {
      this.bc?.postMessage(env);
    } catch {
      // ignore closed BC
    }

    // 2. Public MQTT-WSS brokers for cross-device internet discovery
    let sentAnyBroker = false;
    const packet = buildMqttPublish(this.topic, json);
    for (const b of this.brokers) {
      if (b.ready && b.ws && b.ws.readyState === WebSocket.OPEN) {
        try {
          b.ws.send(packet);
          sentAnyBroker = true;
        } catch {
          // ignore transient send error
        }
      }
    }

    if (!sentAnyBroker) {
      this.outboundQueue.push(json);
      if (this.outboundQueue.length > 24) this.outboundQueue.shift();
    }
  }

  public close(): void {
    if (this.closed) return;
    this.closed = true;
    this.outboundQueue = [];
    if (this.bc) {
      try {
        this.bc.close();
      } catch {
        // ignore
      }
      this.bc = null;
    }
    for (const b of this.brokers) {
      if (b.pingTimer !== null) {
        window.clearInterval(b.pingTimer);
        b.pingTimer = null;
      }
      if (b.ws) {
        b.ws.onopen = null;
        b.ws.onmessage = null;
        b.ws.onerror = null;
        b.ws.onclose = null;
        try {
          b.ws.close();
        } catch {
          // ignore
        }
        b.ws = null;
      }
      b.ready = false;
    }
    this.brokers = [];
  }

  private rememberMid(mid: string): void {
    this.seenMids.add(mid);
    if (this.seenMids.size > 480) {
      const first = this.seenMids.values().next().value;
      if (first) this.seenMids.delete(first);
    }
  }

  private handleIncomingEnvelope(env: SignalEnvelope): void {
    if (this.closed) return;
    if (!env || env.room !== this.roomCode || !env.mid) return;
    if (env.from === this.myPeerId) return;
    if (env.to !== '*' && env.to !== this.myPeerId) return;
    if (this.seenMids.has(env.mid)) return;
    this.rememberMid(env.mid);
    this.onMessage(env);
  }

  private initBroadcastChannel(): void {
    if (typeof BroadcastChannel === 'undefined') return;
    try {
      const bc = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
      bc.onmessage = (ev) => {
        const data = ev.data as SignalEnvelope;
        if (data && typeof data === 'object') {
          this.handleIncomingEnvelope(data);
        }
      };
      this.bc = bc;
    } catch {
      this.bc = null;
    }
  }

  private initMqttBrokers(): void {
    for (const url of PUBLIC_MQTT_WSS_BROKERS) {
      const conn: BrokerConn = {
        url,
        ws: null,
        ready: false,
        buf: new Uint8Array(0),
        pingTimer: null,
      };
      this.brokers.push(conn);
      this.connectBroker(conn);
    }
  }

  private connectBroker(conn: BrokerConn): void {
    if (this.closed) return;
    let ws: WebSocket;
    try {
      ws = new WebSocket(conn.url, 'mqtt');
      ws.binaryType = 'arraybuffer';
    } catch {
      return;
    }
    conn.ws = ws;

    ws.onopen = () => {
      if (this.closed || conn.ws !== ws) {
        try { ws.close(); } catch {}
        return;
      }
      const cid = `lm_${this.myPeerId.slice(-8)}_${Math.random().toString(36).slice(2, 7)}`;
      try {
        ws.send(buildMqttConnect(cid));
      } catch {
        // ignore
      }
    };

    ws.onmessage = (ev) => {
      if (this.closed || conn.ws !== ws) return;
      if (ev.data instanceof ArrayBuffer) {
        this.feedMqttBytes(conn, new Uint8Array(ev.data));
      } else if (ev.data instanceof Blob) {
        void ev.data.arrayBuffer().then((ab) => {
          if (!this.closed && conn.ws === ws) this.feedMqttBytes(conn, new Uint8Array(ab));
        });
      }
    };

    ws.onerror = () => {
      // Quietly tolerate individual public broker failures; other brokers & BroadcastChannel continue
    };

    ws.onclose = () => {
      const wasReady = conn.ready;
      conn.ready = false;
      if (conn.pingTimer !== null) {
        window.clearInterval(conn.pingTimer);
        conn.pingTimer = null;
      }
      if (wasReady) {
        this.onBrokerCountChange?.(this.getConnectedBrokerCount());
      }
    };
  }

  private feedMqttBytes(conn: BrokerConn, chunk: Uint8Array): void {
    conn.buf = conn.buf.length === 0 ? chunk : concatBytes([conn.buf, chunk]);

    while (conn.buf.length >= 2) {
      const header = conn.buf[0];
      const pktType = header >> 4;

      // Decode MQTT variable-length remaining length
      let mult = 1;
      let remLen = 0;
      let idx = 1;
      let complete = false;
      while (idx < conn.buf.length && idx <= 4) {
        const b = conn.buf[idx++];
        remLen += (b & 0x7f) * mult;
        if ((b & 0x80) === 0) {
          complete = true;
          break;
        }
        mult *= 128;
      }
      if (!complete || conn.buf.length < idx + remLen) return;

      const payload = conn.buf.subarray(idx, idx + remLen);
      conn.buf = conn.buf.subarray(idx + remLen);

      if (pktType === 2) {
        // CONNACK: return code in payload[1] === 0 -> accepted
        if (payload.length >= 2 && payload[1] === 0 && conn.ws?.readyState === WebSocket.OPEN) {
          conn.ready = true;
          try {
            conn.ws.send(buildMqttSubscribe(this.packetSeq++, this.topic));
            // Flush queued handshake packets immediately upon first broker connect
            for (const q of this.outboundQueue) {
              conn.ws.send(buildMqttPublish(this.topic, q));
            }
          } catch {
            // ignore
          }
          conn.pingTimer = window.setInterval(() => {
            if (!this.closed && conn.ws?.readyState === WebSocket.OPEN) {
              try { conn.ws.send(MQTT_PINGREQ); } catch {}
            }
          }, 22000);
          this.onBrokerCountChange?.(this.getConnectedBrokerCount());
        }
      } else if (pktType === 3) {
        // PUBLISH
        if (payload.length < 2) continue;
        const topicLen = (payload[0] << 8) | payload[1];
        const qos = (header >> 1) & 0x03;
        const msgOffset = 2 + topicLen + (qos > 0 ? 2 : 0);
        if (msgOffset > payload.length) continue;
        const bodyStr = textDecoder.decode(payload.subarray(msgOffset));
        try {
          const parsed = JSON.parse(bodyStr) as SignalEnvelope;
          this.handleIncomingEnvelope(parsed);
        } catch {
          // ignore malformed payload
        }
      }
    }
  }
}
