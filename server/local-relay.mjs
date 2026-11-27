#!/usr/bin/env node
/**
 * Zero-dependency Node.js 22 WebSocket Room Relay for LoL Mid Mobile 5v5 Friends Co-op & Custom Matches.
 * Run locally or on any VPS: `node server/local-relay.mjs` (default port 8787, override via PORT=8787).
 * Supports RFC 6455 WebSocket connections, 6-char room codes, Blue/Red seat switching,
 * synced champion draft, 20Hz Host->Guest state broadcast, Guest->Host command forwarding,
 * disconnect AI takeover notifications, and seamless reconnect by persistent peerId.
 */
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.PORT || 8787);
const ALL_ROLES = [
  { role: 'top', lane: 'top', sum: 'ignite', rec: ['darius', 'garen', 'riven', 'malphite', 'fiora', 'jax', 'nasus'] },
  { role: 'roam', lane: 'mid', sum: 'smite', rec: ['lee_sin', 'master_yi', 'vi', 'amumu', 'khazix', 'xin_zhao', 'jarvan_iv'] },
  { role: 'mid', lane: 'mid', sum: 'ignite', rec: ['yasuo', 'zed', 'annie', 'ahri', 'akali', 'katarina', 'fizz'] },
  { role: 'bot_adc', lane: 'bot', sum: 'heal', rec: ['ezreal', 'vayne', 'jinx', 'ashe', 'caitlyn', 'miss_fortune', 'lucian'] },
  { role: 'bot_sup', lane: 'bot', sum: 'heal', rec: ['lux', 'blitzcrank', 'thresh', 'leona', 'nami', 'lulu', 'soraka'] },
];
const ALL_HEROES = [
  'yasuo', 'lee_sin', 'ezreal', 'garen', 'annie', 'lux', 'zed', 'riven', 'darius', 'vayne',
  'malphite', 'fiora', 'jax', 'nasus',
  'ahri', 'akali', 'katarina', 'fizz',
  'master_yi', 'vi', 'amumu', 'khazix', 'xin_zhao', 'jarvan_iv',
  'jinx', 'ashe', 'caitlyn', 'miss_fortune', 'lucian',
  'blitzcrank', 'thresh', 'leona', 'nami', 'lulu', 'soraka',
];
const BOT_NAMES = ['疾风之刃', '暗影行者', '星穹射手', '圣光守护', '峡谷先锋', '暮光猎手', '诺克萨斯之怒', '德玛西亚之力', '冰霜指挥官', '龙魂掌控者'];
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function genRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = 'WR';
  for (let i = 0; i < 4; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

const ELECTROCUTE_SET = new Set(['zed', 'annie', 'lux', 'ahri', 'akali', 'katarina', 'fizz', 'khazix', 'nami', 'lulu', 'soraka']);
const LETHAL_SET = new Set(['vayne', 'ezreal', 'jinx', 'ashe', 'caitlyn', 'miss_fortune', 'lucian', 'master_yi', 'jax']);
const GRASP_SET = new Set(['garen', 'darius', 'malphite', 'nasus', 'amumu', 'blitzcrank', 'thresh', 'leona']);

function defaultKeystone(heroId) {
  if (ELECTROCUTE_SET.has(heroId)) return 'electrocute';
  if (LETHAL_SET.has(heroId)) return 'lethal_tempo';
  if (GRASP_SET.has(heroId)) return 'grasp';
  return 'conqueror';
}

function createInitialSeats(mode) {
  const isAram = mode === 'aram_duel';
  const seats = [];
  const used = new Set();
  const pickFree = (rec) => {
    for (const h of rec) if (!used.has(h)) { used.add(h); return h; }
    for (const h of ALL_HEROES) if (!used.has(h)) { used.add(h); return h; }
    return ALL_HEROES[0];
  };

  if (isAram) {
    // 2v2 / 1v1 flexible Howling Abyss (2 Blue + 2 Red seats; empty seats can be AI or 1v1 when only 1 per team)
    const spec = [
      { uid: 'hero_blue_0', team: 'blue', role: 'mid', lane: 'mid', hero: 'yasuo' },
      { uid: 'hero_red_0', team: 'red', role: 'mid', lane: 'mid', hero: 'zed' },
      { uid: 'hero_blue_1', team: 'blue', role: 'bot_adc', lane: 'mid', hero: 'ezreal' },
      { uid: 'hero_red_1', team: 'red', role: 'bot_sup', lane: 'mid', hero: 'lux' },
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
  for (const team of ['blue', 'red']) {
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

// Lightweight RFC 6455 WebSocket wrapper over raw net.Socket
class MiniWS {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.closed = false;
    this.onMessage = null;
    this.onClose = null;

    socket.on('data', (chunk) => this.handleData(chunk));
    socket.on('end', () => this.triggerClose());
    socket.on('close', () => this.triggerClose());
    socket.on('error', () => this.triggerClose());
  }

  handleData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (this.buffer.length < 4) return;
        len = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (this.buffer.length < 10) return;
        len = Number(this.buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskBytes = masked ? 4 : 0;
      if (this.buffer.length < offset + maskBytes + len) return;

      let payload = this.buffer.subarray(offset + maskBytes, offset + maskBytes + len);
      if (masked) {
        const mask = this.buffer.subarray(offset, offset + 4);
        const decoded = Buffer.allocUnsafe(len);
        for (let i = 0; i < len; i++) decoded[i] = payload[i] ^ mask[i & 3];
        payload = decoded;
      }
      this.buffer = this.buffer.subarray(offset + maskBytes + len);

      if (opcode === 0x8) {
        this.close();
        return;
      }
      if (opcode === 0x9) {
        this.sendRaw(payload, 0x0a); // Pong
        continue;
      }
      if (opcode === 0x1 && this.onMessage) {
        this.onMessage(payload.toString('utf8'));
      }
    }
  }

  sendRaw(buf, opcode = 0x1) {
    if (this.closed || this.socket.destroyed) return;
    const len = buf.length;
    let header;
    if (len < 126) {
      header = Buffer.from([0x80 | opcode, len]);
    } else if (len < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    try {
      this.socket.write(Buffer.concat([header, buf]));
    } catch {
      this.triggerClose();
    }
  }

  sendJson(obj) {
    this.sendRaw(Buffer.from(JSON.stringify(obj), 'utf8'), 0x1);
  }

  close() {
    if (this.closed) return;
    try { this.socket.end(); } catch {}
    this.triggerClose();
  }

  triggerClose() {
    if (this.closed) return;
    this.closed = true;
    this.onClose?.();
  }
}

const rooms = new Map();

function getOrCreateRoom(code, hostPeerId, mode) {
  let room = rooms.get(code);
  if (!room) {
    room = {
      code,
      hostPeerId,
      mode,
      mapTheme: mode === 'aram_duel' ? 'aram' : 'mid',
      allowMirrorHeroes: mode !== 'coop_5v5',
      phase: 'room',
      draftCountdownSec: 35,
      seats: createInitialSeats(mode),
      chat: [],
      chatSeq: 1,
      clients: new Map(), // peerId -> { ws, peerId, nickname }
    };
    rooms.set(code, room);
  }
  return room;
}

function serializeRoom(room) {
  return {
    roomCode: room.code,
    hostPeerId: room.hostPeerId,
    mode: room.mode,
    mapTheme: room.mapTheme,
    allowMirrorHeroes: room.allowMirrorHeroes,
    phase: room.phase,
    draftCountdownSec: room.draftCountdownSec,
    seats: room.seats,
    chat: room.chat.slice(-24),
  };
}

function broadcastRoomState(room) {
  const snap = serializeRoom(room);
  for (const [peerId, client] of room.clients.entries()) {
    client.ws.sendJson({ type: 'room_state', state: snap, yourPeerId: peerId });
  }
}

function buildLaunchPayload(room) {
  // In ARAM duel, trim unused bot seats if only 1v1 human (keep 1v1 snappy if <= 2 humans and seats 2,3 empty)
  let activeSeats = room.seats;
  if (room.mode === 'aram_duel') {
    const extraHuman = room.seats.slice(2).some((s) => s.peerId !== null);
    if (!extraHuman) activeSeats = room.seats.slice(0, 2);
  }
  return {
    roomCode: room.code,
    mode: room.mode,
    mapTheme: room.mapTheme,
    hostPeerId: room.hostPeerId,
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
      secondarySummoner: room.mapTheme === 'aram' && s.secondarySummoner === 'smite' ? 'ignite' : s.secondarySummoner,
      keystoneId: s.keystoneId,
    })),
  };
}

function assignSeat(room, peerId, nickname) {
  // Reconnect existing seat first!
  const existing = room.seats.find((s) => s.peerId === peerId);
  if (existing) {
    existing.displayName = nickname;
    existing.connected = true;
    return existing;
  }
  // Prefer Blue Mid for host, or opposing team in custom/aram duel for 2nd player!
  let candidate = null;
  if (room.mode === 'custom_5v5' || room.mode === 'aram_duel') {
    const blueHumans = room.seats.filter((s) => s.team === 'blue' && s.peerId !== null).length;
    const redHumans = room.seats.filter((s) => s.team === 'red' && s.peerId !== null).length;
    const preferTeam = blueHumans > redHumans ? 'red' : 'blue';
    candidate =
      room.seats.find((s) => s.team === preferTeam && s.role === 'mid' && s.peerId === null) ||
      room.seats.find((s) => s.team === preferTeam && s.peerId === null) ||
      room.seats.find((s) => s.peerId === null);
  } else {
    candidate =
      room.seats.find((s) => s.team === 'blue' && s.role === 'mid' && s.peerId === null) ||
      room.seats.find((s) => s.team === 'blue' && s.peerId === null) ||
      room.seats.find((s) => s.peerId === null);
  }
  if (!candidate) return null;
  candidate.peerId = peerId;
  candidate.displayName = nickname;
  candidate.ready = peerId === room.hostPeerId;
  candidate.locked = false;
  candidate.connected = true;
  return candidate;
}

function resetSeatToBot(seat) {
  seat.peerId = null;
  seat.displayName = BOT_NAMES[seat.seatIndex % BOT_NAMES.length];
  seat.ready = true;
  seat.locked = true;
  seat.connected = false;
}

const server = http.createServer((req, res) => {
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(JSON.stringify({ ok: true, service: 'lol-mid-mobile-relay', rooms: rooms.size }));
});

server.on('upgrade', (req, socket) => {
  const key = req.headers['sec-websocket-key'];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );

  const ws = new MiniWS(socket);
  let joinedRoom = null;
  let myPeerId = null;
  let myNickname = '召唤师';

  ws.onMessage = (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    if (msg.type === 'ping') {
      ws.sendJson({ type: 'pong', t: msg.t });
      return;
    }

    if (msg.type === 'create_room') {
      const code = (msg.roomCode || genRoomCode()).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8) || genRoomCode();
      myPeerId = msg.peerId;
      myNickname = (msg.nickname || '房主').slice(0, 14);
      const room = getOrCreateRoom(code, myPeerId, msg.mode || 'coop_5v5');
      joinedRoom = room;
      room.clients.set(myPeerId, { ws, peerId: myPeerId, nickname: myNickname });
      assignSeat(room, myPeerId, myNickname);
      room.chat.push({ id: room.chatSeq++, sender: '系统', text: `${myNickname} 创建了开黑房间 [${code}]`, ts: Date.now() });
      broadcastRoomState(room);
      return;
    }

    if (msg.type === 'join_room') {
      const code = String(msg.roomCode || '').toUpperCase().trim();
      const room = rooms.get(code);
      if (!room) {
        ws.sendJson({ type: 'error', message: `未找到房间 [${code}]，请确认房间号或让房主重新创建` });
        return;
      }
      myPeerId = msg.peerId;
      myNickname = (msg.nickname || '好友').slice(0, 14);
      joinedRoom = room;
      room.clients.set(myPeerId, { ws, peerId: myPeerId, nickname: myNickname });
      const seat = assignSeat(room, myPeerId, myNickname);
      if (!seat) {
        ws.sendJson({ type: 'error', message: '该房间 10 个席位已满' });
        return;
      }
      if (room.phase === 'playing') {
        // Seamless Mid-Match Reconnect!
        ws.sendJson({ type: 'room_state', state: serializeRoom(room), yourPeerId: myPeerId });
        ws.sendJson({ type: 'match_launch', payload: buildLaunchPayload(room) });
        const host = room.clients.get(room.hostPeerId);
        host?.ws.sendJson({
          type: 'peer_presence',
          peerId: myPeerId,
          uid: seat.uid,
          connected: true,
          nickname: myNickname,
        });
      } else {
        room.chat.push({ id: room.chatSeq++, sender: '系统', text: `${myNickname} 加入了房间`, ts: Date.now() });
        broadcastRoomState(room);
      }
      return;
    }

    if (!joinedRoom || !myPeerId) return;
    const room = joinedRoom;
    const isHost = myPeerId === room.hostPeerId;

    if (msg.type === 'set_mode' && isHost && room.phase === 'room') {
      const prevHumans = room.seats.filter((s) => s.peerId !== null).map((s) => ({ peerId: s.peerId, displayName: s.displayName }));
      room.mode = msg.mode;
      room.mapTheme = msg.mode === 'aram_duel' ? 'aram' : 'mid';
      room.allowMirrorHeroes = msg.mode !== 'coop_5v5';
      room.seats = createInitialSeats(msg.mode);
      for (const h of prevHumans) assignSeat(room, h.peerId, h.displayName);
      broadcastRoomState(room);
      return;
    }

    if (msg.type === 'set_mirror_rule' && isHost) {
      room.allowMirrorHeroes = Boolean(msg.allow);
      broadcastRoomState(room);
      return;
    }

    if (msg.type === 'switch_seat' && room.phase === 'room') {
      const target = room.seats[msg.seatIndex];
      if (!target || target.peerId !== null) return;
      if (room.mode === 'coop_5v5' && target.team === 'red') return; // Co-op players stay on Blue team
      const cur = room.seats.find((s) => s.peerId === myPeerId);
      if (cur) resetSeatToBot(cur);
      target.peerId = myPeerId;
      target.displayName = myNickname;
      target.ready = isHost;
      target.locked = false;
      target.connected = true;
      broadcastRoomState(room);
      return;
    }

    if (msg.type === 'kick_seat' && isHost && room.phase === 'room') {
      const target = room.seats[msg.seatIndex];
      if (!target || !target.peerId || target.peerId === room.hostPeerId) return;
      const kickedClient = room.clients.get(target.peerId);
      kickedClient?.ws.sendJson({ type: 'error', message: '你已被房主移出房间' });
      room.clients.delete(target.peerId);
      resetSeatToBot(target);
      broadcastRoomState(room);
      return;
    }

    if (msg.type === 'toggle_ready' && room.phase === 'room') {
      const cur = room.seats.find((s) => s.peerId === myPeerId);
      if (cur) {
        cur.ready = !cur.ready;
        broadcastRoomState(room);
      }
      return;
    }

    if (msg.type === 'room_chat') {
      const clean = String(msg.text || '').trim().slice(0, 60);
      if (!clean) return;
      const cur = room.seats.find((s) => s.peerId === myPeerId);
      room.chat.push({ id: room.chatSeq++, sender: myNickname, text: clean, team: cur?.team, ts: Date.now() });
      if (room.chat.length > 30) room.chat.shift();
      broadcastRoomState(room);
      return;
    }

    if (msg.type === 'start_draft' && isHost && room.phase === 'room') {
      room.phase = 'draft';
      for (const s of room.seats) {
        if (s.peerId !== null) {
          s.heroId = null;
          s.locked = false;
        }
      }
      broadcastRoomState(room);
      return;
    }

    if (msg.type === 'update_pick' && room.phase === 'draft') {
      const cur = room.seats.find((s) => s.peerId === myPeerId);
      if (!cur) return;
      if (msg.heroId) {
        // Prevent same-team duplicate; if !allowMirrorHeroes also prevent cross-team duplicate
        const conflict = room.seats.find(
          (s) =>
            s.uid !== cur.uid &&
            s.peerId !== null &&
            s.heroId === msg.heroId &&
            (s.team === cur.team || !room.allowMirrorHeroes),
        );
        if (!conflict) {
          cur.heroId = msg.heroId;
          // Auto-rebalance any AI bot holding same hero on same team
          const botDup = room.seats.find((s) => s.peerId === null && s.heroId === msg.heroId);
          if (botDup) {
            const used = new Set(room.seats.map((s) => s.heroId).filter(Boolean));
            const free = ALL_HEROES.find((h) => !used.has(h));
            if (free) botDup.heroId = free;
          }
        }
      }
      if (msg.skinId) cur.skinId = msg.skinId;
      if (msg.secondarySummoner) cur.secondarySummoner = msg.secondarySummoner;
      if (msg.keystoneId) cur.keystoneId = msg.keystoneId;
      if (typeof msg.locked === 'boolean' && cur.heroId) cur.locked = msg.locked;
      broadcastRoomState(room);

      // Auto-launch if all human players picked & locked in!
      const humans = room.seats.filter((s) => s.peerId !== null);
      if (humans.length > 0 && humans.every((h) => h.locked && h.heroId)) {
        room.phase = 'playing';
        const payload = buildLaunchPayload(room);
        for (const c of room.clients.values()) {
          c.ws.sendJson({ type: 'match_launch', payload });
        }
        broadcastRoomState(room);
      }
      return;
    }

    if (msg.type === 'launch_match' && isHost) {
      room.phase = 'playing';
      const used = new Set(room.seats.map((s) => s.heroId).filter(Boolean));
      for (const s of room.seats) {
        if (!s.heroId) {
          const fallback = ALL_HEROES.find((h) => !used.has(h)) || 'yasuo';
          s.heroId = fallback;
          used.add(fallback);
        }
        if (s.peerId !== null) s.locked = true;
      }
      const payload = buildLaunchPayload(room);
      for (const c of room.clients.values()) {
        c.ws.sendJson({ type: 'match_launch', payload });
      }
      broadcastRoomState(room);
      return;
    }

    if (msg.type === 'return_to_room' && isHost) {
      room.phase = 'room';
      for (const s of room.seats) {
        if (s.peerId !== null) {
          s.locked = false;
          s.ready = s.peerId === room.hostPeerId;
        }
      }
      broadcastRoomState(room);
      return;
    }

    if (msg.type === 'guest_cmd') {
      const host = room.clients.get(room.hostPeerId);
      if (host && myPeerId !== room.hostPeerId) {
        host.ws.sendJson({ type: 'guest_cmd', fromPeerId: myPeerId, uid: msg.uid, cmd: msg.cmd });
      }
      return;
    }

    if (msg.type === 'host_state' && isHost) {
      for (const [peerId, client] of room.clients.entries()) {
        if (peerId !== room.hostPeerId) {
          client.ws.sendJson({ type: 'host_state', packet: msg.packet });
        }
      }
      return;
    }

    if (msg.type === 'leave_room') {
      ws.close();
    }
  };

  ws.onClose = () => {
    if (!joinedRoom || !myPeerId) return;
    const room = joinedRoom;
    room.clients.delete(myPeerId);
    const seat = room.seats.find((s) => s.peerId === myPeerId);

    if (room.phase === 'playing' && seat) {
      // Preserve seat for seamless reconnect and notify host to enable AI takeover!
      seat.connected = false;
      const host = room.clients.get(room.hostPeerId);
      host?.ws.sendJson({
        type: 'peer_presence',
        peerId: myPeerId,
        uid: seat.uid,
        connected: false,
        nickname: seat.displayName,
      });
    } else if (seat) {
      resetSeatToBot(seat);
      if (myPeerId === room.hostPeerId) {
        const nextPeer = Array.from(room.clients.keys())[0];
        if (nextPeer) {
          room.hostPeerId = nextPeer;
          const nextSeat = room.seats.find((s) => s.peerId === nextPeer);
          if (nextSeat) nextSeat.ready = true;
        }
      }
    }

    if (room.clients.size === 0) {
      setTimeout(() => {
        if (room.clients.size === 0) rooms.delete(room.code);
      }, 60000);
    } else {
      broadcastRoomState(room);
    }
  };
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[lol-mid-mobile-relay] WebSocket Room Relay listening on ws://0.0.0.0:${PORT}`);
});
