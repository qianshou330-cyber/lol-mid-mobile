/**
 * Cloudflare Workers + Durable Objects WebSocket Room Relay for LoL Mid Mobile.
 * One-command free-tier global deploy: `cd server && npx wrangler deploy`
 * Gives your friends a permanent `wss://<your-worker>.workers.dev` URL with 99.9% NAT traversal across 4G/5G/WiFi!
 */

const ALL_ROLES = [
  { role: 'top', lane: 'top', sum: 'ignite', rec: ['darius', 'garen', 'riven', 'malphite', 'fiora', 'jax', 'nasus'] },
  { role: 'roam', lane: 'mid', sum: 'smite', rec: ['lee_sin', 'master_yi', 'vi', 'amumu', 'khazix', 'xin_zhao', 'jarvan_iv'] },
  { role: 'mid', lane: 'mid', sum: 'ignite', rec: ['yasuo', 'zed', 'annie', 'ahri', 'akali', 'katarina', 'fizz'] },
  { role: 'bot_adc', lane: 'bot', sum: 'heal', rec: ['ezreal', 'vayne', 'jinx', 'ashe', 'caitlyn', 'miss_fortune', 'lucian'] },
  { role: 'bot_sup', lane: 'bot', sum: 'heal', rec: ['lux', 'blitzcrank', 'thresh', 'leona', 'nami', 'lulu', 'soraka'] },
] as const;
const ALL_HEROES = [
  'yasuo', 'lee_sin', 'ezreal', 'garen', 'annie', 'lux', 'zed', 'riven', 'darius', 'vayne',
  'malphite', 'fiora', 'jax', 'nasus',
  'ahri', 'akali', 'katarina', 'fizz',
  'master_yi', 'vi', 'amumu', 'khazix', 'xin_zhao', 'jarvan_iv',
  'jinx', 'ashe', 'caitlyn', 'miss_fortune', 'lucian',
  'blitzcrank', 'thresh', 'leona', 'nami', 'lulu', 'soraka',
];
const BOT_NAMES = ['疾风之刃', '暗影行者', '星穹射手', '圣光守护', '峡谷先锋', '暮光猎手', '诺克萨斯之怒', '德玛西亚之力', '冰霜指挥官', '龙魂掌控者'];

const ELECTROCUTE_SET = new Set(['zed', 'annie', 'lux', 'ahri', 'akali', 'katarina', 'fizz', 'khazix', 'nami', 'lulu', 'soraka']);
const LETHAL_SET = new Set(['vayne', 'ezreal', 'jinx', 'ashe', 'caitlyn', 'miss_fortune', 'lucian', 'master_yi', 'jax']);
const GRASP_SET = new Set(['garen', 'darius', 'malphite', 'nasus', 'amumu', 'blitzcrank', 'thresh', 'leona']);

function defaultKeystone(heroId: string): string {
  if (ELECTROCUTE_SET.has(heroId)) return 'electrocute';
  if (LETHAL_SET.has(heroId)) return 'lethal_tempo';
  if (GRASP_SET.has(heroId)) return 'grasp';
  return 'conqueror';
}

interface SeatRecord {
  seatIndex: number;
  uid: string;
  team: 'blue' | 'red';
  role: string;
  lane: string;
  peerId: string | null;
  displayName: string;
  heroId: string;
  skinId: string;
  secondarySummoner: string;
  keystoneId: string;
  ready: boolean;
  locked: boolean;
  connected: boolean;
}

function createInitialSeats(mode: string): SeatRecord[] {
  const isAram = mode === 'aram_duel';
  const seats: SeatRecord[] = [];
  const used = new Set<string>();
  const pickFree = (rec: readonly string[]) => {
    for (const h of rec) if (!used.has(h)) { used.add(h); return h; }
    for (const h of ALL_HEROES) if (!used.has(h)) { used.add(h); return h; }
    return ALL_HEROES[0];
  };
  if (isAram) {
    const spec = [
      { uid: 'hero_blue_0', team: 'blue' as const, role: 'mid', hero: 'yasuo' },
      { uid: 'hero_red_0', team: 'red' as const, role: 'mid', hero: 'zed' },
      { uid: 'hero_blue_1', team: 'blue' as const, role: 'bot_adc', hero: 'ezreal' },
      { uid: 'hero_red_1', team: 'red' as const, role: 'bot_sup', hero: 'lux' },
    ];
    spec.forEach((s, idx) => {
      seats.push({
        seatIndex: idx,
        uid: s.uid,
        team: s.team,
        role: s.role,
        lane: 'mid',
        peerId: null,
        displayName: BOT_NAMES[idx % BOT_NAMES.length],
        heroId: s.hero,
        skinId: 'classic',
        secondarySummoner: 'ignite',
        keystoneId: defaultKeystone(s.hero),
        ready: true,
        locked: true,
        connected: false,
      });
    });
    return seats;
  }
  let botIdx = 0;
  for (const team of ['blue', 'red'] as const) {
    for (let i = 0; i < ALL_ROLES.length; i++) {
      const r = ALL_ROLES[i];
      const heroId = pickFree(r.rec);
      seats.push({
        seatIndex: seats.length,
        uid: `hero_${team}_${i}`,
        team,
        role: r.role,
        lane: r.lane,
        peerId: null,
        displayName: BOT_NAMES[botIdx++ % BOT_NAMES.length],
        heroId,
        skinId: 'classic',
        secondarySummoner: r.sum,
        keystoneId: defaultKeystone(heroId),
        ready: true,
        locked: true,
        connected: false,
      });
    }
  }
  return seats;
}

export interface Env {
  RIFT_ROOM: DurableObjectNamespace;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response(JSON.stringify({ ok: true, service: 'lol-mid-mobile-cf-relay' }), {
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
    const roomParam = (url.searchParams.get('room') || 'LOBBY').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    const id = env.RIFT_ROOM.idFromName(roomParam || 'LOBBY');
    const stub = env.RIFT_ROOM.get(id);
    return stub.fetch(request);
  },
};

export class RiftRoomDO {
  private code = 'WRROOM';
  private hostPeerId = '';
  private mode = 'coop_5v5';
  private mapTheme: 'mid' | 'aram' = 'mid';
  private allowMirrorHeroes = false;
  private phase: 'room' | 'draft' | 'playing' = 'room';
  private seats: SeatRecord[] = createInitialSeats('coop_5v5');
  private chat: { id: number; sender: string; text: string; team?: string; ts: number }[] = [];
  private chatSeq = 1;
  private clients = new Map<string, { ws: WebSocket; nickname: string }>();

  async fetch(request: Request): Promise<Response> {
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();

    let myPeerId = '';
    let myNickname = '召唤师';

    const sendJson = (ws: WebSocket, obj: unknown) => {
      try {
        ws.send(JSON.stringify(obj));
      } catch {
        // Ignore closed socket
      }
    };

    const broadcastState = () => {
      const snap = {
        roomCode: this.code,
        hostPeerId: this.hostPeerId,
        mode: this.mode,
        mapTheme: this.mapTheme,
        allowMirrorHeroes: this.allowMirrorHeroes,
        phase: this.phase,
        draftCountdownSec: 35,
        seats: this.seats,
        chat: this.chat.slice(-24),
      };
      for (const [pid, c] of this.clients.entries()) {
        sendJson(c.ws, { type: 'room_state', state: snap, yourPeerId: pid });
      }
    };

    const assignSeat = (peerId: string, nickname: string): SeatRecord | null => {
      const existing = this.seats.find((s) => s.peerId === peerId);
      if (existing) {
        existing.displayName = nickname;
        existing.connected = true;
        return existing;
      }
      const blueHumans = this.seats.filter((s) => s.team === 'blue' && s.peerId !== null).length;
      const redHumans = this.seats.filter((s) => s.team === 'red' && s.peerId !== null).length;
      const preferTeam = (this.mode === 'custom_5v5' || this.mode === 'aram_duel') && blueHumans > redHumans ? 'red' : 'blue';
      const cand =
        this.seats.find((s) => s.team === preferTeam && s.role === 'mid' && s.peerId === null) ||
        this.seats.find((s) => s.team === preferTeam && s.peerId === null) ||
        this.seats.find((s) => s.peerId === null);
      if (!cand) return null;
      cand.peerId = peerId;
      cand.displayName = nickname;
      cand.ready = peerId === this.hostPeerId;
      cand.locked = false;
      cand.connected = true;
      return cand;
    };

    const buildLaunch = () => {
      let activeSeats = this.seats;
      if (this.mode === 'aram_duel' && !this.seats.slice(2).some((s) => s.peerId !== null)) {
        activeSeats = this.seats.slice(0, 2);
      }
      return {
        roomCode: this.code,
        mode: this.mode,
        mapTheme: this.mapTheme,
        hostPeerId: this.hostPeerId,
        roster: activeSeats.map((s) => ({
          uid: s.uid,
          displayName: s.displayName,
          team: s.team,
          role: s.role,
          lane: s.lane,
          heroId: s.heroId,
          isHuman: s.peerId !== null,
          peerId: s.peerId ?? undefined,
          skinId: s.skinId,
          secondarySummoner: this.mapTheme === 'aram' && s.secondarySummoner === 'smite' ? 'ignite' : s.secondarySummoner,
          keystoneId: s.keystoneId,
        })),
      };
    };

    server.addEventListener('message', (ev) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(String(ev.data)) as Record<string, unknown>;
      } catch {
        return;
      }

      if (msg.type === 'ping') {
        sendJson(server, { type: 'pong', t: msg.t });
        return;
      }

      if (msg.type === 'create_room') {
        this.code = String(msg.roomCode || 'WR8888').toUpperCase().slice(0, 8);
        myPeerId = String(msg.peerId || 'host');
        myNickname = String(msg.nickname || '房主').slice(0, 14);
        if (!this.hostPeerId || this.clients.size === 0) {
          this.hostPeerId = myPeerId;
          this.mode = String(msg.mode || 'coop_5v5');
          this.mapTheme = this.mode === 'aram_duel' ? 'aram' : 'mid';
          this.allowMirrorHeroes = this.mode !== 'coop_5v5';
          this.phase = 'room';
          this.seats = createInitialSeats(this.mode);
        }
        this.clients.set(myPeerId, { ws: server, nickname: myNickname });
        assignSeat(myPeerId, myNickname);
        broadcastState();
        return;
      }

      if (msg.type === 'join_room') {
        myPeerId = String(msg.peerId || 'guest');
        myNickname = String(msg.nickname || '好友').slice(0, 14);
        if (!this.hostPeerId) {
          sendJson(server, { type: 'error', message: `房间 [${String(msg.roomCode || '')}] 尚未创建或已解散` });
          return;
        }
        this.clients.set(myPeerId, { ws: server, nickname: myNickname });
        const seat = assignSeat(myPeerId, myNickname);
        if (!seat) {
          sendJson(server, { type: 'error', message: '该房间席位已满' });
          return;
        }
        if (this.phase === 'playing') {
          broadcastState();
          sendJson(server, { type: 'match_launch', payload: buildLaunch() });
          const host = this.clients.get(this.hostPeerId);
          if (host) sendJson(host.ws, { type: 'peer_presence', peerId: myPeerId, uid: seat.uid, connected: true, nickname: myNickname });
        } else {
          this.chat.push({ id: this.chatSeq++, sender: '系统', text: `${myNickname} 加入了房间`, ts: Date.now() });
          broadcastState();
        }
        return;
      }

      if (!myPeerId) return;
      const isHost = myPeerId === this.hostPeerId;

      if (msg.type === 'set_mode' && isHost && this.phase === 'room') {
        const humans = this.seats.filter((s) => s.peerId !== null).map((s) => ({ peerId: s.peerId!, name: s.displayName }));
        this.mode = String(msg.mode || 'coop_5v5');
        this.mapTheme = this.mode === 'aram_duel' ? 'aram' : 'mid';
        this.allowMirrorHeroes = this.mode !== 'coop_5v5';
        this.seats = createInitialSeats(this.mode);
        for (const h of humans) assignSeat(h.peerId, h.name);
        broadcastState();
      } else if (msg.type === 'switch_seat' && this.phase === 'room') {
        const target = this.seats[Number(msg.seatIndex)];
        if (!target || target.peerId !== null) return;
        if (this.mode === 'coop_5v5' && target.team === 'red') return;
        const cur = this.seats.find((s) => s.peerId === myPeerId);
        if (cur) {
          cur.peerId = null;
          cur.displayName = BOT_NAMES[cur.seatIndex % BOT_NAMES.length];
          cur.ready = true;
          cur.locked = true;
          cur.connected = false;
        }
        target.peerId = myPeerId;
        target.displayName = myNickname;
        target.ready = isHost;
        target.locked = false;
        target.connected = true;
        broadcastState();
      } else if (msg.type === 'toggle_ready' && this.phase === 'room') {
        const cur = this.seats.find((s) => s.peerId === myPeerId);
        if (cur) { cur.ready = !cur.ready; broadcastState(); }
      } else if (msg.type === 'room_chat') {
        const text = String(msg.text || '').trim().slice(0, 60);
        if (!text) return;
        const cur = this.seats.find((s) => s.peerId === myPeerId);
        this.chat.push({ id: this.chatSeq++, sender: myNickname, text, team: cur?.team, ts: Date.now() });
        broadcastState();
      } else if (msg.type === 'start_draft' && isHost && this.phase === 'room') {
        this.phase = 'draft';
        for (const s of this.seats) {
          if (s.peerId !== null) {
            (s as unknown as { heroId: string | null }).heroId = null;
            s.locked = false;
          }
        }
        broadcastState();
      } else if (msg.type === 'update_pick' && this.phase === 'draft') {
        const cur = this.seats.find((s) => s.peerId === myPeerId);
        if (!cur) return;
        if (msg.heroId) cur.heroId = String(msg.heroId);
        if (msg.skinId) cur.skinId = String(msg.skinId);
        if (msg.secondarySummoner) cur.secondarySummoner = String(msg.secondarySummoner);
        if (msg.keystoneId) cur.keystoneId = String(msg.keystoneId);
        if (typeof msg.locked === 'boolean' && cur.heroId) cur.locked = msg.locked;
        broadcastState();
        const humans = this.seats.filter((s) => s.peerId !== null);
        if (humans.length > 0 && humans.every((h) => h.locked && h.heroId)) {
          this.phase = 'playing';
          const payload = buildLaunch();
          for (const c of this.clients.values()) sendJson(c.ws, { type: 'match_launch', payload });
          broadcastState();
        }
      } else if (msg.type === 'launch_match' && isHost) {
        this.phase = 'playing';
        for (const s of this.seats) {
          if (!s.heroId) s.heroId = 'yasuo';
          if (s.peerId !== null) s.locked = true;
        }
        const payload = buildLaunch();
        for (const c of this.clients.values()) sendJson(c.ws, { type: 'match_launch', payload });
        broadcastState();
      } else if (msg.type === 'return_to_room' && isHost) {
        this.phase = 'room';
        for (const s of this.seats) if (s.peerId !== null) { s.locked = false; s.ready = s.peerId === this.hostPeerId; }
        broadcastState();
      } else if (msg.type === 'guest_cmd') {
        const host = this.clients.get(this.hostPeerId);
        if (host && myPeerId !== this.hostPeerId) {
          sendJson(host.ws, { type: 'guest_cmd', fromPeerId: myPeerId, uid: msg.uid, cmd: msg.cmd });
        }
      } else if (msg.type === 'host_state' && isHost) {
        for (const [pid, c] of this.clients.entries()) {
          if (pid !== this.hostPeerId) sendJson(c.ws, { type: 'host_state', packet: msg.packet });
        }
      }
    });

    server.addEventListener('close', () => {
      if (!myPeerId) return;
      this.clients.delete(myPeerId);
      const seat = this.seats.find((s) => s.peerId === myPeerId);
      if (this.phase === 'playing' && seat) {
        seat.connected = false;
        const host = this.clients.get(this.hostPeerId);
        if (host) sendJson(host.ws, { type: 'peer_presence', peerId: myPeerId, uid: seat.uid, connected: false, nickname: seat.displayName });
      } else if (seat) {
        seat.peerId = null;
        seat.displayName = BOT_NAMES[seat.seatIndex % BOT_NAMES.length];
        seat.ready = true;
        seat.locked = true;
        seat.connected = false;
        if (myPeerId === this.hostPeerId) {
          const next = Array.from(this.clients.keys())[0];
          if (next) this.hostPeerId = next;
        }
      }
      broadcastState();
    });

    return new Response(null, { status: 101, webSocket: client });
  }
}
