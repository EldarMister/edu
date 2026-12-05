import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Server, Socket } from 'socket.io';
import { getJwtAccessSecret } from '../auth/jwt.config';
import { PrismaService } from '../prisma/prisma.service';
import { assertCafeActive } from '../platform/cafe-status';
import { liveKitRadio, radioPublishPermission, radioRoom, radioToken } from './ptt-livekit';

const PTT_CHANNELS = ['general', 'waiters', 'kitchen', 'admin'] as const;
type PttChannel = (typeof PTT_CHANNELS)[number];

const PTT_EVENTS = {
  JOIN: 'ptt_join',
  START_TALK: 'ptt_start_talk',
  STOP_TALK: 'ptt_stop_talk',
  CHANNEL_BUSY: 'ptt_channel_busy',
  CHANNEL_FREE: 'ptt_channel_free',
  TALK_DENIED: 'ptt_talk_denied',
  PRESENCE: 'ptt_presence',
  LIVEKIT_CONNECT: 'ptt_livekit_connect',
  LIVEKIT_READY: 'ptt_livekit_ready',
  LIVEKIT_TRACK_READY: 'ptt_livekit_track_ready',
  LIVEKIT_WAIT_TRACK: 'ptt_livekit_wait_track',
  LIVEKIT_KEEPALIVE: 'ptt_livekit_keepalive',
} as const;

const LIVEKIT_IDLE_MS = 9000;
const CAPABILITY_CHECK_TIMEOUT_MS = 200;
const TALK_ID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

interface SocketUser {
  id: string;
  role: string;
  name?: string;
  cafeId: string | null;
}

type AuthenticatedSocketUser = SocketUser & { cafeId: string };

interface TalkLock {
  socketId: string;
  userId: string;
  startedAt: string;
  role: string;
  name?: string;
  live: {
    id: string;
    liveKit: {
      grant: Promise<unknown>;
      /** The speaker keeps its publish right and a paused track between talks (see readyLiveKit). */
      warm: boolean;
      closing: boolean;
      listeners: Set<string>;
      subscribed: Map<string, string>;
    };
    timeout: NodeJS.Timeout;
  };
}

interface JoinBody {
  channel?: PttChannel | null;
}

interface TalkBody {
  channel?: PttChannel;
  talkId?: string;
  codec?: string;
}

@WebSocketGateway({
  cors: {
    origin: (process.env.CORS_ORIGIN ?? 'http://localhost:5173').split(',').map((s) => s.trim()),
    credentials: true,
  },
})
export class PttGateway implements OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger('PttGateway');
  private readonly locks = new Map<string, TalkLock>();
  private readonly joining = new WeakMap<Socket, Promise<unknown>>();
  /**
   * listener socket → publisher socket → the publisher's track the listener is subscribed to. A warm speaker's
   * track is published long before a talk, so its listeners report it outside any talk; the talk then starts
   * with them already counted instead of waiting for a fresh subscription.
   */
  private readonly subscriptions = new Map<string, Map<string, string>>();

  constructor(
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  handleDisconnect(client: Socket) {
    const channel = client.data.pttChannel as PttChannel | undefined;
    this.subscriptions.delete(client.id);
    this.releaseTalker(client);
    this.leaveLiveKit(client);
    if (channel) {
      void this.emitPresence(client, channel);
    }
  }

  @SubscribeMessage(PTT_EVENTS.JOIN)
  async handleJoin(@ConnectedSocket() client: Socket, @MessageBody() body: JoinBody) {
    const previous = this.joining.get(client);
    const joining = Promise.resolve(previous).catch(() => undefined).then(() => this.updateMembership(client, body));
    this.joining.set(client, joining);
    try {
      return await joining;
    } finally {
      if (this.joining.get(client) === joining) this.joining.delete(client);
    }
  }

  private async updateMembership(client: Socket, body: JoinBody) {
    if (!client.connected) return { ok: false, reason: 'disconnected' };
    const user = await this.getUser(client);
    if (!user) return this.deny(client, undefined, 'unauthorized');

    const nextChannel = body?.channel ?? null;
    if (nextChannel === null) {
      this.releaseTalker(client);
      await client.leave(this.accountRoom(user));
      this.leaveLiveKit(client);
      await this.leaveCurrentChannel(client);
      return { ok: true, channel: null };
    }
    if (!this.isChannel(nextChannel)) return this.deny(client, undefined, 'invalid_channel');

    const onlineCount = await this.joinChannel(client, user, nextChannel);
    return { ok: true, channel: nextChannel, onlineCount, media: 'livekit' };
  }

  @SubscribeMessage(PTT_EVENTS.LIVEKIT_CONNECT)
  async connectLiveKit(@ConnectedSocket() client: Socket, @MessageBody() body: JoinBody) {
    const config = liveKitRadio();
    if (!config) return { ok: false, reason: 'unavailable' };
    const channel = body?.channel;
    if (!this.isChannel(channel) || client.data.pttChannel !== channel) return { ok: false, reason: 'not_in_channel' };
    const user = await this.hydrateUserFromToken(client);
    if (!user || !client.connected || client.data.pttChannel !== channel) return { ok: false, reason: 'not_in_channel' };
    const channels = channel === 'general' ? [channel] : ['general', channel] as const;
    const credentials = await Promise.all(channels.map(async (name) => ({
      channel: name, token: await radioToken(config, radioRoom(user.cafeId, name), client.id),
    })));
    if (!client.connected || client.data.pttChannel !== channel) return { ok: false, reason: 'not_in_channel' };
    client.data.pttLiveKitChannel = channel;
    client.data.pttLiveKitReady = false;
    // New room connections start listen-only (the token): a warm client asks again once connected.
    client.data.pttLiveKitWarm = false;
    return { ok: true, url: config.url, channels: credentials };
  }

  /**
   * `warm: true` (apps from 0.3.17): the client keeps a paused microphone track published in its channel's room,
   * so pressing the button only takes the channel and resumes the track (about 0.5 s instead of 2). The publish
   * right is granted here once and kept between talks; who may talk is still decided by the channel lock, and
   * an honest client sends audio only while it holds it. Older clients never ask and keep the per-talk grant.
   */
  @SubscribeMessage(PTT_EVENTS.LIVEKIT_READY)
  readyLiveKit(@ConnectedSocket() client: Socket, @MessageBody() body: JoinBody & { ready?: boolean; warm?: boolean }) {
    if (!this.isChannel(body?.channel) || body.channel !== client.data.pttLiveKitChannel
      || body.channel !== client.data.pttChannel) return { ok: false };
    client.data.pttLiveKitReady = body.ready === true;
    if (!client.data.pttLiveKitReady) client.data.pttLiveKitWarm = false;
    const user = this.getCachedUser(client);
    const lock = user && this.locks.get(this.lockKey(user.cafeId, body.channel));
    if (!client.data.pttLiveKitReady && lock) this.releaseTalker(client, body.channel);
    if (client.data.pttLiveKitReady && body.warm === true && user) return this.warmLiveKit(client, user, body.channel);
    return { ok: true, warm: client.data.pttLiveKitWarm === true };
  }

  private async warmLiveKit(client: Socket, user: AuthenticatedSocketUser, channel: PttChannel) {
    const config = liveKitRadio();
    if (!config) return { ok: true, warm: false };
    try {
      await config.rooms.updateParticipant(radioRoom(user.cafeId, channel), client.id, { permission: radioPublishPermission(true) });
    } catch {
      return { ok: true, warm: false };
    }
    if (!client.connected || client.data.pttLiveKitChannel !== channel || client.data.pttLiveKitReady !== true) {
      return { ok: false };
    }
    client.data.pttLiveKitWarm = true;
    return { ok: true, warm: true };
  }

  @SubscribeMessage(PTT_EVENTS.LIVEKIT_KEEPALIVE)
  keepLiveKitTalk(@ConnectedSocket() client: Socket, @MessageBody() body: TalkBody) {
    const user = this.getCachedUser(client);
    const channel = body?.channel;
    if (!user || !this.isChannel(channel) || channel !== client.data.pttChannel) return { ok: false };
    const lock = this.locks.get(this.lockKey(user.cafeId, channel));
    if (lock?.socketId !== client.id || lock.live.liveKit.closing
      || lock.live.id !== body.talkId) return { ok: false };
    lock.live.timeout.refresh();
    return { ok: true };
  }

  @SubscribeMessage(PTT_EVENTS.LIVEKIT_TRACK_READY)
  subscribedLiveKit(@ConnectedSocket() client: Socket, @MessageBody() body: TalkBody & { publisher?: string; trackSid?: string }) {
    const user = this.getCachedUser(client);
    if (!user || !this.isChannel(body?.channel) || !this.isTrackSid(body.trackSid)) return { ok: false };
    if (client.data.pttLiveKitReady === true && typeof body.publisher === 'string' && body.publisher.length <= 64) {
      const seen = this.subscriptions.get(client.id) ?? new Map<string, string>();
      seen.set(body.publisher, body.trackSid);
      this.subscriptions.set(client.id, seen);
    }
    const lock = this.locks.get(this.lockKey(user.cafeId, body.channel));
    const live = lock?.live.liveKit;
    if (!live || live.closing || lock.socketId !== body.publisher || !live.listeners.has(client.id)) return { ok: false };
    live.subscribed.set(client.id, body.trackSid);
    return { ok: true };
  }

  @SubscribeMessage(PTT_EVENTS.LIVEKIT_WAIT_TRACK)
  async waitForLiveKitTrack(@ConnectedSocket() client: Socket, @MessageBody() body: TalkBody & { trackSid?: string }) {
    const user = this.getCachedUser(client);
    if (!user || !this.isChannel(body?.channel) || !this.isTrackSid(body.trackSid)) return { ok: false };
    const lock = this.locks.get(this.lockKey(user.cafeId, body.channel));
    const live = lock?.live.liveKit;
    if (!live || lock.socketId !== client.id || lock.live.id !== body.talkId) return { ok: false };
    const deadline = Date.now() + 950;
    while (!live.closing && client.connected) {
      if (Array.from(live.listeners).every((listener) => live.subscribed.get(listener) === body.trackSid)) return { ok: true };
      if (Date.now() >= deadline) {
        // A late subscriber may join during the talk. Give the ready listeners a
        // live transmission instead of holding everyone behind that connection.
        return { ok: Array.from(live.subscribed.values()).includes(body.trackSid) };
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 25));
    }
    return { ok: false };
  }

  private isTrackSid(value: unknown): value is string {
    return typeof value === 'string' && /^TR_[a-zA-Z0-9]+$/.test(value) && value.length <= 64;
  }

  @SubscribeMessage(PTT_EVENTS.START_TALK)
  async handleStartTalk(@ConnectedSocket() client: Socket, @MessageBody() body: TalkBody) {
    const user = await this.getUser(client);
    if (!user) return this.deny(client, body?.channel, 'unauthorized');

    const channel = await this.resolveChannel(client, user, body, false);
    if (!channel) return this.deny(client, undefined, 'not_in_channel');

    if (!client.connected) return { ok: false, reason: 'disconnected' };
    const id = body?.talkId;
    // Radio audio travels only through LiveKit; older clients that stream over the socket are refused.
    if (body?.codec !== 'livekit') return this.deny(client, channel, 'update_required');
    if (typeof id !== 'string' || !TALK_ID.test(id)) return { ok: false, reason: 'invalid_talk_id' };
    return this.startLiveKitTalk(client, user, channel, id);
  }

  private async startLiveKitTalk(client: Socket, user: AuthenticatedSocketUser, channel: PttChannel, talkId: string) {
    const config = liveKitRadio();
    if (!config) return { ok: false, reason: 'unavailable' };
    if (client.data.pttLiveKitChannel !== channel || client.data.pttLiveKitReady !== true) {
      return { ok: false, reason: 'not_ready' };
    }
    const rooms = this.broadcastRooms(user.cafeId, channel);
    // The speaker waits only for listeners whose LiveKit rooms are connected.
    const audience = await this.radioListeners(rooms) ?? [];
    const listeners = audience.filter((socket) => socket.id !== client.id && socket.data.pttLiveKitReady === true);
    if (!client.connected || client.data.pttChannel !== channel || client.data.pttLiveKitReady !== true) {
      return { ok: false, reason: 'disconnected' };
    }
    const current = this.findBlockingLock(user.cafeId, channel);
    if (current) {
      if (current.socketId === client.id && current.live.id === talkId) return { ok: true, channel, talkId, codec: 'livekit' };
      return this.deny(client, channel, 'busy', current.userId);
    }
    const key = this.lockKey(user.cafeId, channel);
    const timeout = setTimeout(() => {
      client.emit(PTT_EVENTS.TALK_DENIED, { channel, talkId, reason: 'audio_timeout' });
      this.releaseTalker(client, channel, talkId);
    }, LIVEKIT_IDLE_MS);
    timeout.unref();
    const warm = client.data.pttLiveKitWarm === true;
    const grant = config.rooms.updateParticipant(radioRoom(user.cafeId, channel), client.id, {
      permission: radioPublishPermission(true),
    });
    // A warm speaker already holds the right: the call only restores it if the media server lost it, and the
    // talk does not wait for it.
    if (warm) grant.catch(() => undefined);
    const subscribed = new Map<string, string>();
    for (const socket of listeners) {
      const track = this.subscriptions.get(socket.id)?.get(client.id);
      if (track) subscribed.set(socket.id, track);
    }
    const lock: TalkLock = {
      socketId: client.id, userId: user.id, role: user.role, name: user.name, startedAt: new Date().toISOString(),
      live: {
        id: talkId, timeout,
        liveKit: { grant, warm, closing: false, listeners: new Set(listeners.map((socket) => socket.id)), subscribed },
      },
    };
    this.locks.set(key, lock);
    try {
      if (!warm) await grant;
      if (lock.live.liveKit.closing || !client.connected || client.data.pttChannel !== channel) {
        this.releaseTalker(client, channel, talkId);
        return { ok: false, reason: 'disconnected' };
      }
      this.server.to(rooms).emit(PTT_EVENTS.CHANNEL_BUSY, this.talker(channel, lock));
      return { ok: true, channel, talkId, codec: 'livekit' };
    } catch {
      // A timed-out request may still have changed permissions on the media server.
      this.releaseTalker(client, channel, talkId);
      return { ok: false, reason: 'media_unavailable' };
    }
  }

  private talker(channel: PttChannel, lock: TalkLock) {
    return {
      channel, talkId: lock.live.id, codec: 'livekit',
      speaker: { id: lock.userId, role: lock.role, name: lock.name }, startedAt: lock.startedAt,
    };
  }

  private async radioListeners(rooms: string | string[]) {
    let timer: NodeJS.Timeout | undefined;
    try {
      const deadline = new Promise<null>((resolve) => {
        timer = setTimeout(resolve, CAPABILITY_CHECK_TIMEOUT_MS, null);
      });
      return await Promise.race([this.server.in(rooms).fetchSockets(), deadline]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  @SubscribeMessage(PTT_EVENTS.STOP_TALK)
  async handleStopTalk(@ConnectedSocket() client: Socket, @MessageBody() body: TalkBody) {
    const user = await this.getUser(client);
    const channel = user ? await this.resolveChannel(client, user, body, false) : null;
    this.releaseTalker(client, channel, body?.talkId ?? null);
    return { ok: true };
  }

  private getCachedUser(client: Socket): AuthenticatedSocketUser | null {
    const user = client.data.user as SocketUser | undefined;
    if (!user?.id || !user.role || !user.cafeId) return null;
    return user as AuthenticatedSocketUser;
  }

  private async resolveChannel(
    client: Socket,
    user: AuthenticatedSocketUser,
    body: TalkBody | undefined,
    autoJoin: boolean,
  ): Promise<PttChannel | null> {
    const bodyChannel = body?.channel;
    const joinedChannel = client.data.pttChannel as PttChannel | undefined;
    if (bodyChannel && this.isChannel(bodyChannel) && bodyChannel === joinedChannel) return bodyChannel;
    if (!bodyChannel && joinedChannel && this.isChannel(joinedChannel)) return joinedChannel;
    if (autoJoin && bodyChannel && this.isChannel(bodyChannel)) {
      await this.joinChannel(client, user, bodyChannel);
      return bodyChannel;
    }
    return null;
  }

  private async joinChannel(
    client: Socket,
    user: AuthenticatedSocketUser,
    nextChannel: PttChannel,
  ): Promise<number> {
    const previous = client.data.pttChannel as PttChannel | undefined;
    if (previous && previous !== nextChannel) {
      this.releaseTalker(client);
      this.leaveLiveKit(client, nextChannel);
      client.data.pttChannel = undefined;
      await this.leaveRooms(client, user.cafeId, previous);
      await this.emitPresenceFor(user.cafeId, previous);
    }

    await client.join([this.room(user.cafeId, nextChannel), this.accountRoom(user)]);
    client.data.pttChannel = nextChannel;
    const general = this.locks.get(this.lockKey(user.cafeId, 'general'));
    const active = general ?? this.locks.get(this.lockKey(user.cafeId, nextChannel));
    if (active) client.emit(PTT_EVENTS.CHANNEL_BUSY, this.talker(general ? 'general' : nextChannel, active));
    return this.emitPresenceFor(user.cafeId, nextChannel);
  }

  private async leaveCurrentChannel(client: Socket) {
    const user = this.getCachedUser(client);
    const channel = client.data.pttChannel as PttChannel | undefined;
    if (!user || !channel) return;
    client.data.pttChannel = undefined;
    await this.leaveRooms(client, user.cafeId, channel);
    void this.emitPresence(client, channel);
  }

  private async leaveRooms(client: Socket, cafeId: string, channel: PttChannel) {
    await client.leave(this.room(cafeId, channel));
  }

  private leaveLiveKit(client: Socket, nextChannel?: PttChannel) {
    const previous = client.data.pttLiveKitChannel;
    client.data.pttLiveKitChannel = undefined;
    client.data.pttLiveKitReady = false;
    client.data.pttLiveKitWarm = false;
    const user = this.getCachedUser(client);
    const config = liveKitRadio();
    if (!user || !config || !this.isChannel(previous)) return;
    const rooms = previous === 'general' ? [previous] : ['general', previous];
    for (const room of rooms) {
      if (nextChannel && (room === 'general' || room === nextChannel)) continue;
      void config.rooms.removeParticipant(radioRoom(user.cafeId, room), client.id).catch(() => undefined);
    }
  }

  private releaseTalker(client: Socket, preferredChannel?: PttChannel | null, expectedTalkId?: string | null) {
    const user = this.getCachedUser(client);
    if (!user) return;
    const channels = preferredChannel ? [preferredChannel] : PTT_CHANNELS;
    for (const channel of channels) {
      const key = this.lockKey(user.cafeId, channel);
      const lock = this.locks.get(key);
      if (!lock || lock.socketId !== client.id) continue;
      if (expectedTalkId !== undefined && lock.live.id !== expectedTalkId) continue;
      if (lock.live.liveKit.closing) continue;
      clearTimeout(lock.live.timeout);
      lock.live.liveKit.closing = true;
      void this.revokeLiveKitTalk(user, channel, lock).finally(() => this.freeTalk(user, channel, lock));
    }
  }

  private async revokeLiveKitTalk(user: AuthenticatedSocketUser, channel: PttChannel, lock: TalkLock) {
    // A warm speaker keeps its paused track published for the next talk; freeing the channel waits for nothing.
    if (lock.live.liveKit.warm) return;
    await lock.live.liveKit.grant.catch(() => undefined);
    const config = liveKitRadio();
    if (!config) return;
    const room = radioRoom(user.cafeId, channel);
    try {
      await config.rooms.updateParticipant(room, lock.socketId, { permission: radioPublishPermission(false) });
    } catch {
      await config.rooms.removeParticipant(room, lock.socketId).catch(() => undefined);
    }
  }

  private freeTalk(user: AuthenticatedSocketUser, channel: PttChannel, lock: TalkLock) {
    const key = this.lockKey(user.cafeId, channel);
    if (this.locks.get(key) !== lock) return;
    this.locks.delete(key);
    this.server.to(this.broadcastRooms(user.cafeId, channel)).emit(PTT_EVENTS.CHANNEL_FREE, {
      channel, talkId: lock.live.id, speakerId: user.id, freedAt: new Date().toISOString(),
    });
  }

  private async emitPresence(client: Socket, channel: PttChannel): Promise<number> {
    const user = this.getCachedUser(client);
    if (!user) return 0;
    return this.emitPresenceFor(user.cafeId, channel);
  }

  private async emitPresenceFor(cafeId: string, channel: PttChannel): Promise<number> {
    const counts = await Promise.all((channel === 'general' ? ['general'] as const : [channel, 'general'] as const)
      .map((target) => this.announceListeners(cafeId, target)));
    return counts[0];
  }

  private async announceListeners(cafeId: string, channel: PttChannel): Promise<number> {
    const room = this.room(cafeId, channel);
    const sockets = await this.server.in(this.broadcastRooms(cafeId, channel)).fetchSockets();
    const uniqueUsers = new Set<string>();
    for (const socket of sockets) {
      const socketUser = socket.data.user as SocketUser | undefined;
      if (socketUser?.id && socketUser.cafeId === cafeId) uniqueUsers.add(socketUser.id);
    }
    const onlineCount = uniqueUsers.size;
    this.server.to(room).emit(PTT_EVENTS.PRESENCE, { channel, onlineCount });
    return onlineCount;
  }

  private async hydrateUserFromToken(client: Socket): Promise<AuthenticatedSocketUser | null> {
    const token =
      (client.handshake.auth?.token as string) ||
      (client.handshake.headers?.authorization as string | undefined)?.replace('Bearer ', '');
    if (!token) return null;
    try {
      const payload = await this.jwt.verifyAsync<{ sub: string; role: string }>(token, {
        secret: getJwtAccessSecret(),
      });
      const dbUser = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, role: true, name: true, cafeId: true, isActive: true },
      });
      if (!dbUser?.isActive || !dbUser.cafeId) return null;
      await assertCafeActive(this.prisma, dbUser.cafeId);
      const user: AuthenticatedSocketUser = {
        id: dbUser.id,
        role: dbUser.role,
        name: dbUser.name,
        cafeId: dbUser.cafeId,
      };
      client.data.user = user;
      return user;
    } catch {
      return null;
    }
  }

  private async getUser(client: Socket): Promise<AuthenticatedSocketUser | null> {
    const cached = this.getCachedUser(client);
    if (cached) return cached;
    return this.hydrateUserFromToken(client);
  }

  private deny(client: Socket, channel: PttChannel | undefined, reason: string, speakerId?: string) {
    client.emit(PTT_EVENTS.TALK_DENIED, { channel, reason, speakerId });
    if (reason !== 'busy') {
      this.logger.warn(`PTT denied ${client.id}: ${reason}`);
    }
    return { ok: false, reason, speakerId };
  }

  private isChannel(value: unknown): value is PttChannel {
    return typeof value === 'string' && PTT_CHANNELS.includes(value as PttChannel);
  }

  private findBlockingLock(cafeId: string, channel: PttChannel): TalkLock | undefined {
    if (channel === 'general') {
      for (const candidate of PTT_CHANNELS) {
        const lock = this.locks.get(this.lockKey(cafeId, candidate));
        if (lock) return lock;
      }
      return undefined;
    }
    return this.locks.get(this.lockKey(cafeId, 'general')) ?? this.locks.get(this.lockKey(cafeId, channel));
  }

  private broadcastRooms(cafeId: string, channel: PttChannel) {
    return channel === 'general' ? PTT_CHANNELS.map((candidate) => this.room(cafeId, candidate)) : this.room(cafeId, channel);
  }

  private room(cafeId: string, channel: PttChannel) {
    return `restaurant_${cafeId}_${channel}`;
  }

  private accountRoom(user: AuthenticatedSocketUser) {
    return `ptt:account:${user.cafeId}:${user.id}`;
  }

  private lockKey(cafeId: string, channel: PttChannel) {
    return `${cafeId}:${channel}`;
  }
}
