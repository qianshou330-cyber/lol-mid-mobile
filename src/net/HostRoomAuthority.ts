import type {
  ClientToServerMsg,
  FriendRoomMode,
  MatchLaunchPayload,
  RoomPhase,
  RoomSeat,
  RoomStateSnapshot,
  ServerToClientMsg,
} from './protocol';
import type { HeroId } from '../types/hero';
import type { KeystoneId, LaneId, MapTheme, RoleSlotId, SecondarySummonerId } from '../types/game';
import { KEYSTONE_BY_ID } from '../config/keystones';
import { HERO_REGISTRY } from '../heroes/heroRegistry';

interface RoleSpec {
  role: RoleSlotId;
  lane: LaneId;
  sum: SecondarySummonerId;
  rec: HeroId[];
}

const ALL_ROLES: RoleSpec[] = [
  { role: 'top', lane: 'top', sum: 'ignite', rec: ['darius', 'garen', 'riven', 'malphite', 'fiora', 'jax', 'nasus'] },
  { role: 'roam', lane: 'mid', sum: 'smite', rec: ['lee_sin', 'master_yi', 'vi', 'amumu', 'khazix', 'xin_zhao', 'jarvan_iv'] },
  { role: 'mid', lane: 'mid', sum: 'ignite', rec: ['yasuo', 'zed', 'annie', 'ahri', 'akali', 'katarina', 'fizz'] },
  { role: 'bot_adc', lane: 'bot', sum: 'heal', rec: ['ezreal', 'vayne', 'jinx', 'ashe', 'caitlyn', 'miss_fortune', 'lucian'] },
  { role: 'bot_sup', lane: 'bot', sum: 'heal', rec: ['lux', 'blitzcrank', 'thresh', 'leona', 'nami', 'lulu', 'soraka'] },
];

const VALID_ROLE_SET = new Set<RoleSlotId>(ALL_ROLES.map((r) => r.role));

const ALL_HEROES: HeroId[] = [
  'yasuo', 'lee_sin', 'ezreal', 'garen', 'annie', 'lux', 'zed', 'riven', 'darius', 'vayne',
  'malphite', 'fiora', 'jax', 'nasus',
  'ahri', 'akali', 'katarina', 'fizz',
  'master_yi', 'vi', 'amumu', 'khazix', 'xin_zhao', 'jarvan_iv',
  'jinx', 'ashe', 'caitlyn', 'miss_fortune', 'lucian',
  'blitzcrank', 'thresh', 'leona', 'nami', 'lulu', 'soraka',
];

const BOT_NAMES = [
  '疾风之刃', '暗影行者', '星穹射手', '圣光守护', '峡谷先锋',
  '暮光猎手', '诺克萨斯之怒', '德玛西亚之力', '冰霜指挥官', '龙魂掌控者',
];

const ELECTROCUTE_SET = new Set<HeroId>(['zed', 'annie', 'lux', 'ahri', 'akali', 'katarina', 'fizz', 'khazix', 'nami', 'lulu', 'soraka']);
const LETHAL_SET = new Set<HeroId>(['vayne', 'ezreal', 'jinx', 'ashe', 'caitlyn', 'miss_fortune', 'lucian', 'master_yi', 'jax']);
const GRASP_SET = new Set<HeroId>(['garen', 'darius', 'malphite', 'nasus', 'amumu', 'blitzcrank', 'thresh', 'leona']);

function defaultKeystone(heroId: HeroId): KeystoneId {
  if (ELECTROCUTE_SET.has(heroId)) return 'electrocute';
  if (LETHAL_SET.has(heroId)) return 'lethal_tempo';
  if (GRASP_SET.has(heroId)) return 'grasp';
  return 'conqueror';
}

function createInitialSeats(mode: FriendRoomMode): RoomSeat[] {
  const seats: RoomSeat[] = [];
  const used = new Set<HeroId>();
  const pickFree = (rec: HeroId[]): HeroId => {
    for (const h of rec) {
      if (!used.has(h)) {
        used.add(h);
        return h;
      }
    }
    for (const h of ALL_HEROES) {
      if (!used.has(h)) {
        used.add(h);
        return h;
      }
    }
    return ALL_HEROES[0];
  };

  if (mode === 'aram_duel') {
    const spec: { uid: string; team: 'blue' | 'red'; role: RoleSlotId; hero: HeroId }[] = [
      { uid: 'hero_blue_0', team: 'blue', role: 'mid', hero: 'yasuo' },
      { uid: 'hero_red_0', team: 'red', role: 'mid', hero: 'zed' },
      { uid: 'hero_blue_1', team: 'blue', role: 'bot_adc', hero: 'ezreal' },
      { uid: 'hero_red_1', team: 'red', role: 'bot_sup', hero: 'lux' },
    ];
    spec.forEach((s, idx) => {
      seats.push({
        seatIndex: idx,
        uid: s.uid,
        team: s.team,
        role: s.role,
        lane: 'mid',
        peerId: null,
        displayName: `AI·${BOT_NAMES[idx % BOT_NAMES.length]}`,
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
        displayName: `AI·${BOT_NAMES[botIdx++ % BOT_NAMES.length]}`,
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

/**
 * Browser-resident Authoritative Room State Machine running inside the Host's browser.
 * Replaces server/local-relay.mjs completely: manages 6-digit room state, seat switching,
 * draft synchronization, automatic role-balanced AI backfill for empty seats, and
 * seamless persistent clientId seat reclaim on reconnect!
 */
export class HostRoomAuthority {
  public readonly roomCode: string;
  public readonly hostPeerId: string;
  private mode: FriendRoomMode;
  private mapTheme: MapTheme;
  private allowMirrorHeroes: boolean;
  private phase: RoomPhase = 'room';
  private draftCountdownSec = 35;
  private seats: RoomSeat[];
  private chat: RoomStateSnapshot['chat'] = [];
  private chatSeq = 1;
  private connectedPeers = new Map<string, { peerId: string; nickname: string }>();
  private preferredRoles = new Map<string, RoleSlotId>();

  private readonly sendToPeer: (peerId: string, msg: ServerToClientMsg) => void;
  private readonly kickPeerConnection?: (peerId: string) => void;

  constructor(
    roomCode: string,
    hostPeerId: string,
    hostNickname: string,
    mode: FriendRoomMode,
    sendToPeer: (peerId: string, msg: ServerToClientMsg) => void,
    kickPeerConnection?: (peerId: string) => void,
    hostPreferredRole?: RoleSlotId,
  ) {
    this.roomCode = roomCode;
    this.hostPeerId = hostPeerId;
    this.mode = mode;
    this.mapTheme = mode === 'aram_duel' ? 'aram' : 'mid';
    this.allowMirrorHeroes = mode !== 'coop_5v5';
    this.seats = createInitialSeats(mode);
    this.sendToPeer = sendToPeer;
    this.kickPeerConnection = kickPeerConnection;

    const cleanNick = (String(hostNickname ?? '').replace(/[<>"']/g, '').trim() || '房主').slice(0, 14);
    const validHostRole = hostPreferredRole && VALID_ROLE_SET.has(hostPreferredRole) ? hostPreferredRole : undefined;
    this.connectedPeers.set(hostPeerId, { peerId: hostPeerId, nickname: cleanNick });
    if (validHostRole) {
      this.preferredRoles.set(hostPeerId, validHostRole);
    }
    this.assignSeat(hostPeerId, cleanNick, validHostRole);
    this.pushSystemChat(`${cleanNick} 创建了零中继 P2P 房间 [${roomCode}]（空位自动 AI 补齐）`);
    this.broadcastRoomState();
  }

  public getPhase(): RoomPhase {
    return this.phase;
  }

  public getSnapshot(): RoomStateSnapshot {
    return {
      roomCode: this.roomCode,
      hostPeerId: this.hostPeerId,
      mode: this.mode,
      mapTheme: this.mapTheme,
      allowMirrorHeroes: this.allowMirrorHeroes,
      phase: this.phase,
      draftCountdownSec: this.draftCountdownSec,
      seats: this.seats.map((s) => ({ ...s })),
      chat: this.chat.slice(-24),
    };
  }

  public handlePeerDisconnect(peerId: string): void {
    if (peerId === this.hostPeerId) return;
    this.connectedPeers.delete(peerId);
    const seat = this.seats.find((s) => s.peerId === peerId);
    if (!seat) return;

    if (this.phase === 'playing') {
      // Keep seat reserved for persistent clientId reclaim; notify Host GameWorld to activate RiftAI takeover!
      seat.connected = false;
      this.sendToPeer(this.hostPeerId, {
        type: 'peer_presence',
        peerId,
        uid: seat.uid,
        connected: false,
        nickname: seat.displayName,
      });
      this.broadcastRoomState();
    } else {
      const nick = seat.displayName;
      this.resetSeatToBot(seat);
      this.pushSystemChat(`${nick} 离开了房间，该席位已恢复为 AI 自动补齐`);
      this.broadcastRoomState();
    }
  }

  public handleClientMessage(fromPeerId: string, msg: ClientToServerMsg): void {
    if (!msg || typeof msg !== 'object') return;
    const isHost = fromPeerId === this.hostPeerId;

    if (msg.type === 'ping') {
      this.sendToPeer(fromPeerId, {
        type: 'pong',
        t: typeof msg.t === 'number' && Number.isFinite(msg.t) ? msg.t : 0,
      });
      return;
    }

    if (msg.type === 'join_room') {
      const nick = (String(msg.nickname ?? '').replace(/[<>"']/g, '').trim() || '召唤师').slice(0, 14);
      const validPrefRole = msg.preferredRole && VALID_ROLE_SET.has(msg.preferredRole) ? msg.preferredRole : undefined;
      this.connectedPeers.set(fromPeerId, { peerId: fromPeerId, nickname: nick });
      if (validPrefRole) {
        this.preferredRoles.set(fromPeerId, validPrefRole);
      }
      const existing = this.seats.find((s) => s.peerId === fromPeerId);
      const seat = this.assignSeat(fromPeerId, nick, validPrefRole);
      if (!seat) {
        this.sendToPeer(fromPeerId, { type: 'error', message: '该房间所有席位已满' });
        return;
      }
      if (this.phase === 'playing') {
        // Seamless mid-match reconnect (or late reclaim by persistent clientId)
        this.broadcastRoomState();
        this.sendToPeer(fromPeerId, { type: 'match_launch', payload: this.buildLaunchPayload() });
        this.sendToPeer(this.hostPeerId, {
          type: 'peer_presence',
          peerId: fromPeerId,
          uid: seat.uid,
          connected: true,
          nickname: nick,
        });
      } else {
        if (!existing) {
          this.pushSystemChat(`${nick} 通过房号加入了房间`);
        }
        this.broadcastRoomState();
      }
      return;
    }

    if (msg.type === 'leave_room') {
      this.handlePeerDisconnect(fromPeerId);
      return;
    }

    if (msg.type === 'set_mode' && isHost && this.phase === 'room') {
      const prevHumans = this.seats
        .filter((s) => s.peerId !== null)
        .map((s) => ({ peerId: s.peerId!, displayName: s.displayName, role: s.role }));
      this.mode = msg.mode;
      this.mapTheme = msg.mode === 'aram_duel' ? 'aram' : 'mid';
      this.allowMirrorHeroes = msg.mode !== 'coop_5v5';
      this.seats = createInitialSeats(msg.mode);
      for (const h of prevHumans) this.assignSeat(h.peerId, h.displayName, h.role);
      this.broadcastRoomState();
      return;
    }

    if (msg.type === 'set_mirror_rule' && isHost) {
      this.allowMirrorHeroes = Boolean(msg.allow);
      this.broadcastRoomState();
      return;
    }

    if (msg.type === 'switch_seat' && this.phase === 'room') {
      const target = Number.isInteger(msg.seatIndex) ? this.seats[msg.seatIndex] : undefined;
      if (!target || target.peerId !== null) return;
      if (this.mode === 'coop_5v5' && target.team === 'red') return;
      const cur = this.seats.find((s) => s.peerId === fromPeerId);
      const nick = this.connectedPeers.get(fromPeerId)?.nickname ?? cur?.displayName ?? '召唤师';
      const prevReady = cur?.ready ?? false;
      if (cur) this.resetSeatToBot(cur);
      target.peerId = fromPeerId;
      target.displayName = nick;
      target.ready = isHost || prevReady;
      target.locked = false;
      target.connected = true;
      this.preferredRoles.set(fromPeerId, target.role);
      this.broadcastRoomState();
      return;
    }

    if (msg.type === 'set_seat_role' && this.phase === 'room') {
      const cur = this.seats.find((s) => s.peerId === fromPeerId);
      if (!cur) return;
      if (!VALID_ROLE_SET.has(msg.role)) {
        this.sendToPeer(fromPeerId, { type: 'error', message: '无效的分路参数' });
        return;
      }
      if (cur.role === msg.role) {
        this.preferredRoles.set(fromPeerId, msg.role);
        this.broadcastRoomState();
        return;
      }
      const target = this.seats.find((s) => s.team === cur.team && s.role === msg.role);
      if (!target) {
        this.sendToPeer(fromPeerId, { type: 'error', message: '当前模式暂不支持切换到该分路' });
        return;
      }
      if (target.peerId !== null) {
        this.sendToPeer(fromPeerId, {
          type: 'error',
          message: `该分路已被 ${target.displayName} 占用，请先换到其他空闲分路`,
        });
        return;
      }
      const nick = this.connectedPeers.get(fromPeerId)?.nickname ?? cur.displayName;
      const prevReady = cur.ready;
      this.preferredRoles.set(fromPeerId, msg.role);
      this.resetSeatToBot(cur);
      target.peerId = fromPeerId;
      target.displayName = nick;
      target.ready = isHost || prevReady;
      target.locked = false;
      target.connected = true;
      this.broadcastRoomState();
      return;
    }

    if (msg.type === 'kick_seat' && isHost && this.phase === 'room') {
      const target = Number.isInteger(msg.seatIndex) ? this.seats[msg.seatIndex] : undefined;
      if (!target || !target.peerId || target.peerId === this.hostPeerId) return;
      const kickedId = target.peerId;
      const kickedName = target.displayName;
      this.sendToPeer(kickedId, { type: 'error', message: '你已被房主移出房间' });
      this.connectedPeers.delete(kickedId);
      this.resetSeatToBot(target);
      this.pushSystemChat(`${kickedName} 已被移出房间`);
      this.broadcastRoomState();
      window.setTimeout(() => this.kickPeerConnection?.(kickedId), 120);
      return;
    }

    if (msg.type === 'toggle_ready' && this.phase === 'room') {
      const cur = this.seats.find((s) => s.peerId === fromPeerId);
      if (cur) {
        cur.ready = !cur.ready;
        this.broadcastRoomState();
      }
      return;
    }

    if (msg.type === 'room_chat') {
      const clean = String(msg.text ?? '').trim().slice(0, 60);
      if (!clean) return;
      const cur = this.seats.find((s) => s.peerId === fromPeerId);
      const sender = this.connectedPeers.get(fromPeerId)?.nickname ?? cur?.displayName ?? '召唤师';
      this.chat.push({ id: this.chatSeq++, sender, text: clean, team: cur?.team, ts: Date.now() });
      if (this.chat.length > 30) this.chat.shift();
      this.broadcastRoomState();
      return;
    }

    if (msg.type === 'start_draft' && isHost && this.phase === 'room') {
      this.phase = 'draft';
      for (const s of this.seats) {
        if (s.peerId !== null) {
          s.heroId = null;
          s.locked = false;
        }
      }
      this.broadcastRoomState();
      return;
    }

    if (msg.type === 'update_pick' && this.phase === 'draft') {
      const cur = this.seats.find((s) => s.peerId === fromPeerId);
      if (!cur) return;
      const validHeroId =
        typeof msg.heroId === 'string' && Object.prototype.hasOwnProperty.call(HERO_REGISTRY, msg.heroId)
          ? (msg.heroId as HeroId)
          : null;
      const validSkinId =
        typeof msg.skinId === 'string' && msg.skinId.length > 0 && msg.skinId.length <= 64 ? msg.skinId : null;
      if (validHeroId) {
        const conflict = this.seats.find(
          (s) =>
            s.uid !== cur.uid &&
            s.peerId !== null &&
            s.heroId === validHeroId &&
            (s.team === cur.team || !this.allowMirrorHeroes),
        );
        if (!conflict) {
          if (cur.heroId !== validHeroId && !validSkinId) {
            cur.skinId = 'classic';
          }
          cur.heroId = validHeroId;
          // Auto-rebalance any AI bot on the same team holding the chosen hero
          const botDup = this.seats.find(
            (s) => s.peerId === null && s.heroId === validHeroId && (s.team === cur.team || !this.allowMirrorHeroes),
          );
          if (botDup) {
            const used = new Set(this.seats.map((s) => s.heroId).filter(Boolean));
            const roleRec = ALL_ROLES.find((r) => r.role === botDup.role)?.rec ?? ALL_HEROES;
            const free = roleRec.find((h) => !used.has(h)) ?? ALL_HEROES.find((h) => !used.has(h));
            if (free) {
              botDup.heroId = free;
              botDup.skinId = 'classic';
              botDup.keystoneId = defaultKeystone(free);
            }
          }
        }
      }
      if (validSkinId) cur.skinId = validSkinId;
      if (msg.secondarySummoner === 'ignite' || msg.secondarySummoner === 'heal' || msg.secondarySummoner === 'smite') {
        cur.secondarySummoner = msg.secondarySummoner;
      }
      if (typeof msg.keystoneId === 'string' && Object.prototype.hasOwnProperty.call(KEYSTONE_BY_ID, msg.keystoneId)) {
        cur.keystoneId = msg.keystoneId as KeystoneId;
      }
      if (typeof msg.locked === 'boolean' && cur.heroId) cur.locked = msg.locked;
      this.broadcastRoomState();

      // Auto-launch once all human players picked & locked in!
      const humans = this.seats.filter((s) => s.peerId !== null);
      if (humans.length > 0 && humans.every((h) => h.locked && h.heroId)) {
        this.launchMatchNow();
      }
      return;
    }

    if (msg.type === 'launch_match' && isHost) {
      this.launchMatchNow();
      return;
    }

    if (msg.type === 'return_to_room' && isHost) {
      this.phase = 'room';
      for (const s of this.seats) {
        if (s.peerId !== null) {
          s.locked = false;
          s.ready = s.peerId === this.hostPeerId;
          // Clean up offline ghosts who never came back
          if (!this.connectedPeers.has(s.peerId)) {
            this.resetSeatToBot(s);
          }
        }
      }
      this.broadcastRoomState();
      return;
    }

    if (msg.type === 'guest_cmd' && !isHost && this.phase === 'playing') {
      if (!msg.cmd || typeof msg.cmd !== 'object') return;
      const seat = this.seats.find((s) => s.peerId === fromPeerId);
      if (!seat) return;
      this.sendToPeer(this.hostPeerId, {
        type: 'guest_cmd',
        fromPeerId,
        uid: seat.uid,
        cmd: msg.cmd,
      });
    }
  }

  private launchMatchNow(): void {
    this.phase = 'playing';
    // Guarantee every single human & AI seat has a valid non-duplicate hero before launch
    for (const team of ['blue', 'red'] as const) {
      const teamUsed = new Set<HeroId>(
        this.seats.filter((s) => s.team === team && s.heroId).map((s) => s.heroId!),
      );
      for (const s of this.seats.filter((seat) => seat.team === team)) {
        if (!s.heroId) {
          const roleRec = ALL_ROLES.find((r) => r.role === s.role)?.rec ?? ALL_HEROES;
          const fallback = roleRec.find((h) => !teamUsed.has(h)) ?? ALL_HEROES.find((h) => !teamUsed.has(h)) ?? 'yasuo';
          s.heroId = fallback;
          s.keystoneId = defaultKeystone(fallback);
          teamUsed.add(fallback);
        }
        if (s.peerId !== null) s.locked = true;
      }
    }

    const payload = this.buildLaunchPayload();
    for (const peerId of this.connectedPeers.keys()) {
      this.sendToPeer(peerId, { type: 'match_launch', payload });
    }
    this.broadcastRoomState();
  }

  private buildLaunchPayload(): MatchLaunchPayload {
    let activeSeats = this.seats;
    if (this.mode === 'aram_duel') {
      const extraHuman = this.seats.slice(2).some((s) => s.peerId !== null);
      if (!extraHuman) activeSeats = this.seats.slice(0, 2);
    }
    return {
      roomCode: this.roomCode,
      mode: this.mode,
      mapTheme: this.mapTheme,
      hostPeerId: this.hostPeerId,
      roster: activeSeats.map((s) => ({
        uid: s.uid,
        displayName: s.displayName,
        team: s.team,
        role: s.role,
        lane: s.lane,
        heroId: s.heroId ?? 'yasuo',
        isHuman: s.peerId !== null,
        peerId: s.peerId ?? undefined,
        skinId: s.skinId,
        secondarySummoner: this.mapTheme === 'aram' && s.secondarySummoner === 'smite' ? 'ignite' : s.secondarySummoner,
        keystoneId: s.keystoneId,
      })),
    };
  }

  private assignSeat(peerId: string, nickname: string, preferredRole?: RoleSlotId): RoomSeat | null {
    const wantRole = preferredRole ?? this.preferredRoles.get(peerId);
    if (wantRole) {
      this.preferredRoles.set(peerId, wantRole);
    }

    const existing = this.seats.find((s) => s.peerId === peerId);
    if (existing) {
      existing.displayName = nickname;
      existing.connected = true;
      return existing;
    }

    let candidate: RoomSeat | undefined;
    if (this.mode === 'custom_5v5' || this.mode === 'aram_duel') {
      const blueHumans = this.seats.filter((s) => s.team === 'blue' && s.peerId !== null).length;
      const redHumans = this.seats.filter((s) => s.team === 'red' && s.peerId !== null).length;
      const preferTeam = blueHumans > redHumans ? 'red' : 'blue';
      candidate =
        (wantRole
          ? this.seats.find((s) => s.team === preferTeam && s.role === wantRole && s.peerId === null)
          : undefined) ||
        this.seats.find((s) => s.team === preferTeam && s.role === 'mid' && s.peerId === null) ||
        this.seats.find((s) => s.team === preferTeam && s.peerId === null) ||
        (wantRole ? this.seats.find((s) => s.role === wantRole && s.peerId === null) : undefined) ||
        this.seats.find((s) => s.peerId === null);
    } else {
      candidate =
        (wantRole
          ? this.seats.find((s) => s.team === 'blue' && s.role === wantRole && s.peerId === null)
          : undefined) ||
        this.seats.find((s) => s.team === 'blue' && s.role === 'mid' && s.peerId === null) ||
        this.seats.find((s) => s.team === 'blue' && s.peerId === null) ||
        this.seats.find((s) => s.peerId === null);
    }
    if (!candidate) return null;
    candidate.peerId = peerId;
    candidate.displayName = nickname;
    candidate.ready = peerId === this.hostPeerId;
    candidate.locked = false;
    candidate.connected = true;
    return candidate;
  }

  private resetSeatToBot(seat: RoomSeat): void {
    seat.peerId = null;
    seat.displayName = `AI·${BOT_NAMES[seat.seatIndex % BOT_NAMES.length]}`;
    seat.skinId = 'classic';
    seat.ready = true;
    seat.locked = true;
    seat.connected = false;
    if (!seat.heroId) {
      const roleRec = ALL_ROLES.find((r) => r.role === seat.role)?.rec ?? ALL_HEROES;
      const used = new Set(this.seats.map((s) => s.heroId).filter(Boolean));
      seat.heroId = roleRec.find((h) => !used.has(h)) ?? ALL_HEROES[0];
      seat.keystoneId = defaultKeystone(seat.heroId);
    }
  }

  private pushSystemChat(text: string): void {
    this.chat.push({ id: this.chatSeq++, sender: '系统', text, ts: Date.now() });
    if (this.chat.length > 30) this.chat.shift();
  }

  private broadcastRoomState(): void {
    const snap = this.getSnapshot();
    for (const peerId of this.connectedPeers.keys()) {
      this.sendToPeer(peerId, { type: 'room_state', state: snap, yourPeerId: peerId });
    }
  }
}
