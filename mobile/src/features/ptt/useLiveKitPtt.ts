import { useCallback, useEffect, useRef, useState } from 'react';
import { LocalAudioTrack, Room, RoomEvent, Track, type LocalTrackPublication } from 'livekit-client';
import { randomUUID } from 'expo-crypto';
import { getSocket } from '@/services/socket';
import { PTT_EVENTS, type PttBusyPayload, type PttChannel, type PttDeniedPayload } from './types';
import { activateRadioAudio, attachRemoteAudio, observeRadioInterruption, prepareRadioCue, radioCue } from './liveKitAudio';

type ChannelToken = { channel: PttChannel; token: string };
type ConnectionAck = { ok: boolean; reason?: string; url?: string; channels?: ChannelToken[] };
type TalkAck = { ok: boolean; reason?: string; codec?: string };
type Session = { rooms: Map<PttChannel, Room>; close(): void };
type Attempt = { id: string; room: Room; released: boolean; active: boolean; cue: AbortController; keepalive?: ReturnType<typeof setInterval>; warm?: Warm };
/** The microphone track published ahead of a talk with its upstream paused (servers that allow it, see warmUp). */
type Warm = { room: Room; track: LocalAudioTrack; publication: LocalTrackPublication };

// Keep sending a short tail after release, then wait for it to reach listeners before freeing the channel.
const TAIL_CAPTURE_MS = 200;
const TAIL_DELIVERY_MS = 450;
const MICROPHONE_OPTIONS = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
const PUBLISH_OPTIONS = { source: Track.Source.Microphone, audioPreset: { maxBitrate: 24000 }, forceStereo: false, dtx: false, red: true };
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const DENIED: Record<string, string> = {
  busy: 'Канал занят',
  unavailable: 'Рация не настроена на сервере',
  update_required: 'Обновите приложение EDU POS, чтобы включить рацию',
};

/**
 * Radio over LiveKit: the socket only takes and frees the channel, the voice travels as WebRTC audio.
 * `enabled` means this socket has joined `channel`, so the server can issue room tokens.
 */
export function useLiveKitPtt(channel: PttChannel, enabled: boolean, open: boolean, userId?: string) {
  const [ready, setReady] = useState(false);
  const [starting, setStarting] = useState(false);
  const [talking, setTalking] = useState(false);
  const [deniedReason, setDeniedReason] = useState<string | null>(null);
  // A press that came before the voice connection: it waits for the room instead of failing straight away.
  const [connecting, setConnecting] = useState(false);
  const press = useRef<{ released: boolean } | null>(null);
  const reconnectNow = useRef<(() => void) | null>(null);
  const unavailable = useRef(false);
  const session = useRef<Session | null>(null);
  const microphone = useRef<LocalAudioTrack | null>(null);
  const micRequest = useRef<Promise<LocalAudioTrack | null> | null>(null);
  const releaseStream = useRef<(() => void) | null>(null);
  const attempt = useRef<Attempt | null>(null);
  const panelOpen = useRef(open);
  panelOpen.current = open;
  // Warm mode: the server lets this client keep a publish right, so the track is published, paused, as soon as
  // the panel opens. A press then only takes the channel and resumes the track: no WebRTC negotiation and no
  // wait for listeners to subscribe, about 0.5 s from press to the cue instead of 2.
  const warmAllowed = useRef(false);
  const warm = useRef<Warm | null>(null);
  const warming = useRef<Promise<Warm | null> | null>(null);

  const prepareMicrophone = useCallback(() => {
    if (microphone.current?.mediaStreamTrack.readyState === 'live') return Promise.resolve(microphone.current);
    if (micRequest.current) return micRequest.current;
    const pending = navigator.mediaDevices.getUserMedia({ audio: MICROPHONE_OPTIONS }).then(async (stream) => {
      // react-native-webrtc keeps the native capture until the stream is released.
      const release = () => (stream as MediaStream & { release?: () => void }).release?.();
      const raw = stream.getAudioTracks()[0];
      if (!raw) {
        release();
        throw new Error('Microphone unavailable');
      }
      if (micRequest.current !== pending || !panelOpen.current) {
        raw.stop();
        release();
        return null;
      }
      // Keep the source user-provided so the SDK cannot reopen a stopped mic.
      raw.enabled = false;
      const track = new LocalAudioTrack(raw, MICROPHONE_OPTIONS);
      // The SDK synchronizes `enabled` asynchronously during construction.
      await delay(0);
      if (micRequest.current !== pending || !panelOpen.current) {
        track.stop();
        release();
        return null;
      }
      raw.enabled = false;
      microphone.current?.stop();
      releaseStream.current?.();
      releaseStream.current = release;
      microphone.current = track;
      return track;
    }).finally(() => {
      if (micRequest.current === pending) {
        micRequest.current = null;
      }
    });
    micRequest.current = pending;
    return pending;
  }, []);

  const coolDown = useCallback(() => {
    warming.current = null;
    const current = warm.current;
    warm.current = null;
    if (current && current.room.state === 'connected') {
      void current.room.localParticipant.unpublishTrack(current.track, false).catch(() => undefined);
    }
  }, []);

  const stopMicrophone = useCallback(() => {
    coolDown();
    micRequest.current = null;
    microphone.current?.stop();
    microphone.current = null;
    releaseStream.current?.();
    releaseStream.current = null;
  }, [coolDown]);

  /** Publishes `track` once the server's publish right has reached the room. Sends silence until enabled. */
  const publish = useCallback(async (room: Room, track: LocalAudioTrack, still: () => boolean) => {
    const cutoff = Date.now() + 1800;
    while (still() && !room.localParticipant.permissions?.canPublish && Date.now() < cutoff) await delay(20);
    if (!still()) return null;
    if (!room.localParticipant.permissions?.canPublish) throw new Error('Media publishing grant timed out');
    track.mediaStreamTrack.enabled = false;
    return room.localParticipant.publishTrack(track, PUBLISH_OPTIONS);
  }, []);

  /** The published, paused track for the current room; publishes it first when needed. Null without warm mode. */
  const warmUp = useCallback((): Promise<Warm | null> => {
    const room = session.current?.rooms.get(channel);
    if (!warmAllowed.current || !room || room.state !== 'connected' || !panelOpen.current) return Promise.resolve(null);
    const current = warm.current;
    if (current && current.room === room && current.track === microphone.current
      && current.track.mediaStreamTrack.readyState === 'live'
      && room.localParticipant.getTrackPublication(Track.Source.Microphone) === current.publication) {
      return Promise.resolve(current);
    }
    if (warming.current) return warming.current;
    const pending: Promise<Warm | null> = (async () => {
      const still = () => warming.current === pending && panelOpen.current && room.state === 'connected';
      const track = await prepareMicrophone();
      if (!track || !still()) return null;
      if (current?.room === room) await room.localParticipant.unpublishTrack(current.track, false).catch(() => undefined);
      const publication = await publish(room, track, still);
      if (!publication) return null;
      // Nothing leaves the phone until a talk resumes it; listeners stay subscribed to the paused track.
      if (!attempt.current?.active) await track.pauseUpstream();
      if (!still()) {
        await room.localParticipant.unpublishTrack(track, false).catch(() => undefined);
        return null;
      }
      const next = { room, track, publication };
      warm.current = next;
      return next;
    })().catch((error: unknown) => {
      console.warn('[ptt] warm-up failed:', error);
      return null;
    }).finally(() => {
      if (warming.current === pending) warming.current = null;
    });
    warming.current = pending;
    return pending;
  }, [channel, prepareMicrophone, publish]);

  const finish = useCallback((talk: Attempt, socket = getSocket()) => {
    if (attempt.current !== talk) return;
    attempt.current = null;
    clearInterval(talk.keepalive);
    talk.cue.abort();
    const mic = microphone.current;
    if (mic) mic.mediaStreamTrack.enabled = false;
    // A warm track goes back to paused: no uplink until the next talk. On a warm server the publish right stays,
    // so a track published per talk (warm-up had failed) is paused too and the next warm-up adopts it.
    const paused = talk.warm?.track ?? (warmAllowed.current ? mic : null);
    if (paused) void paused.pauseUpstream().catch(() => undefined);
    if (socket.connected) socket.emit(PTT_EVENTS.STOP_TALK, { channel, talkId: talk.id });
    setStarting(false);
    setTalking(false);
  }, [channel]);

  const interrupt = useCallback(() => {
    if (attempt.current) finish(attempt.current);
    stopMicrophone();
  }, [finish, stopMicrophone]);

  useEffect(() => {
    if (!open) interrupt();
  }, [open, interrupt]);

  useEffect(() => {
    if (open && ready) {
      prepareRadioCue();
      void prepareMicrophone().then(() => warmUp()).catch(() => undefined);
    }
  }, [open, ready, prepareMicrophone, warmUp]);

  useEffect(() => {
    if (!enabled) return;
    const socket = getSocket();
    let generation = 0;
    let disposed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let connecting = false;
    let failures = 0;
    let lastCueId: string | undefined;
    const unobserve = observeRadioInterruption(interrupt);

    function forget() {
      generation++;
      connecting = false;
      clearTimeout(retry);
      warmAllowed.current = false;
      warming.current = null;
      warm.current = null;
      const current = session.current;
      session.current = null;
      current?.close();
      setReady(false);
    }

    function invalidate() {
      const current = attempt.current;
      if (current) finish(current, socket);
      forget();
    }

    // Keeps trying for as long as the socket is up: the pause doubles up to 5 s and resets once connected.
    function schedule(ms: number) {
      if (disposed || !socket.connected) return;
      clearTimeout(retry);
      retry = setTimeout(() => void connect(), Math.min(5000, ms * 2 ** Math.min(failures++, 4)));
    }

    /** Warm mode is asked for apart from readiness, so a slow grant never holds the radio up. */
    function askWarm(candidate: Session, triesLeft: number) {
      // Servers without warm mode answer warm: false and stay per-talk.
      socket.timeout(5000).emitWithAck(PTT_EVENTS.LIVEKIT_READY, { channel, ready: true, warm: true }).then(
        (reply: { ok?: boolean; warm?: boolean } | undefined) => {
          if (session.current !== candidate || !reply?.ok || reply.warm !== true) return;
          warmAllowed.current = true;
          if (panelOpen.current) void warmUp();
        },
        () => {
          // A timed-out request may still have been granted: ask again so this client knows about it.
          if (session.current === candidate && triesLeft > 1) setTimeout(() => askWarm(candidate, triesLeft - 1), 1500);
        },
      );
    }

    async function connect() {
      if (disposed || connecting || !socket.connected || session.current) return;
      connecting = true;
      const ticket = generation;
      const current = () => !disposed && ticket === generation && socket.connected;
      const again = (ms: number) => {
        if (current()) schedule(ms);
      };
      let setup: Session | undefined;
      try {
        const response: ConnectionAck = await socket.timeout(2500).emitWithAck(PTT_EVENTS.LIVEKIT_CONNECT, { channel });
        if (!current()) return;
        unavailable.current = response.reason === 'unavailable';
        if (!response.ok || !response.url || !response.channels) {
          if (!unavailable.current) again(350);
          return;
        }
        const releaseAudio = await activateRadioAudio();
        if (!current()) {
          releaseAudio();
          return;
        }
        const rooms = new Map<PttChannel, Room>();
        const detach = new Map<PttChannel, () => void>();
        setup = {
          rooms,
          close() {
            for (const unbind of detach.values()) unbind();
            void Promise.allSettled(Array.from(rooms.values(), (room) => room.disconnect())).finally(releaseAudio);
          },
        };
        for (const entry of response.channels) {
          const room = new Room({ stopLocalTrackOnUnpublish: false });
          room.on(RoomEvent.TrackSubscribed, (track, publication, participant) => {
            if (current() && track.kind === Track.Kind.Audio) socket.emit(PTT_EVENTS.LIVEKIT_TRACK_READY, {
              channel: entry.channel, publisher: participant.identity, trackSid: publication.trackSid,
            });
          });
          rooms.set(entry.channel, room);
          detach.set(entry.channel, attachRemoteAudio(room));
        }
        const candidate = setup;
        await Promise.all(Array.from(rooms, ([name, room]) => {
          const token = response.channels!.find((entry) => entry.channel === name)!.token;
          return room.connect(response.url!, token, { autoSubscribe: true });
        }));
        if (!current() || !rooms.has(channel)) return;
        const ack = await socket.timeout(2500).emitWithAck(PTT_EVENTS.LIVEKIT_READY, { channel, ready: true });
        if (!current()) return;
        if (!ack?.ok) {
          again(350);
          return;
        }
        failures = 0;
        session.current = candidate;
        setup = undefined;
        const changed = () => {
          if (session.current !== candidate || !socket.connected) return;
          const connected = Array.from(rooms.values()).every((room) => room.state === 'connected');
          if (!connected && attempt.current) finish(attempt.current, socket);
          setReady(connected);
          if (!connected) warm.current = null;
          socket.emit(PTT_EVENTS.LIVEKIT_READY, { channel, ready: connected, warm: connected && warmAllowed.current });
        };
        for (const room of rooms.values()) {
          room.on(RoomEvent.ConnectionStateChanged, changed);
          room.on(RoomEvent.Disconnected, () => {
            if (session.current !== candidate) return;
            invalidate();
            schedule(1000);
          });
        }
        setReady(true);
        askWarm(candidate, 3);
      } catch (error) {
        console.warn('[ptt] LiveKit connection failed:', error);
        again(1500);
      } finally {
        setup?.close();
        if (ticket === generation) connecting = false;
      }
    }

    function busy(payload: PttBusyPayload) {
      if (!payload.talkId || payload.talkId === lastCueId || !payload.speaker?.id
        || payload.speaker.id === userId || !session.current) return;
      if (payload.channel !== channel && payload.channel !== 'general') return;
      lastCueId = payload.talkId;
      void radioCue('receiver');
    }
    function denied(payload: PttDeniedPayload) {
      if (!attempt.current || payload.talkId !== attempt.current.id) return;
      setDeniedReason('Передача прервалась. Повторите фразу');
      finish(attempt.current, socket);
    }
    function reconnect() {
      failures = 0;
      void connect();
    }
    // A press while there is no voice connection: try now instead of waiting out the pause.
    reconnectNow.current = () => {
      if (session.current || connecting) return;
      clearTimeout(retry);
      reconnect();
    };
    socket.on('connect', reconnect);
    socket.on('disconnect', invalidate);
    socket.on(PTT_EVENTS.TALK_DENIED, denied);
    socket.on(PTT_EVENTS.CHANNEL_BUSY, busy);
    void connect();
    return () => {
      disposed = true;
      reconnectNow.current = null;
      interrupt();
      if (socket.connected) socket.emit(PTT_EVENTS.LIVEKIT_READY, { channel, ready: false });
      forget();
      unobserve();
      socket.off('connect', reconnect);
      socket.off('disconnect', invalidate);
      socket.off(PTT_EVENTS.TALK_DENIED, denied);
      socket.off(PTT_EVENTS.CHANNEL_BUSY, busy);
    };
  }, [channel, enabled, finish, interrupt, userId, warmUp]);

  const connectedRoom = useCallback(() => {
    const room = session.current?.rooms.get(channel);
    return room?.state === 'connected' ? room : null;
  }, [channel]);

  /** Waits up to 8 s for the voice connection while the button is held. Null when released or still offline. */
  const waitForRoom = async () => {
    const held = { released: false };
    press.current = held;
    setConnecting(true);
    reconnectNow.current?.();
    const cutoff = Date.now() + 8000;
    let room = connectedRoom();
    while (!room && !held.released && panelOpen.current && Date.now() < cutoff) {
      await delay(100);
      room = connectedRoom();
    }
    if (press.current === held) press.current = null;
    setConnecting(false);
    if (held.released || !panelOpen.current) return null;
    if (!room) {
      setDeniedReason(unavailable.current ? DENIED.unavailable : 'Нет связи с рацией. Проверьте интернет');
    }
    return room;
  };

  const start = async () => {
    if (!enabled || attempt.current || press.current) return false;
    setDeniedReason(null);
    const room = connectedRoom() ?? await waitForRoom();
    if (!room || attempt.current) return false;

    const socket = getSocket();
    const talk: Attempt = { id: randomUUID(), room, released: false, active: false, cue: new AbortController() };
    attempt.current = talk;
    setStarting(true);
    const micReady = prepareMicrophone().catch((error: unknown) => {
      if ((error as { name?: string } | null)?.name === 'NotAllowedError') throw error;
      return null;
    });
    // Runs alongside the channel request: usually the paused track is already there.
    const warmReady = micReady.then(() => warmUp()).catch(() => null);
    try {
      const result: TalkAck = await socket.timeout(3200).emitWithAck(PTT_EVENTS.START_TALK, {
        channel, talkId: talk.id, codec: 'livekit',
      });
      if (attempt.current !== talk) {
        if (result.ok && socket.connected) socket.emit(PTT_EVENTS.STOP_TALK, { channel, talkId: talk.id });
        return false;
      }
      if (!result.ok || result.codec !== 'livekit') {
        finish(talk, socket);
        setDeniedReason(DENIED[result.reason ?? ''] ?? 'Рация переподключается. Попробуйте ещё раз');
        return false;
      }
      talk.keepalive = setInterval(() => {
        if (socket.connected) socket.emit(PTT_EVENTS.LIVEKIT_KEEPALIVE, { channel, talkId: talk.id });
      }, 2000);

      const ready = await warmReady;
      if (attempt.current !== talk) return false;
      const warmTrack = ready?.room === room ? ready : null;
      let track: LocalAudioTrack;
      let publication: LocalTrackPublication;
      if (warmTrack) {
        track = warmTrack.track;
        publication = warmTrack.publication;
        talk.warm = warmTrack;
      } else {
        // Per-talk path (servers without warm mode): negotiate with silence so the listeners are already playing
        // before speech.
        const mic = await micReady;
        if (attempt.current !== talk) return false;
        if (!mic) throw new Error('Microphone unavailable');
        track = mic;
        const published = await publish(room, mic, () => attempt.current === talk);
        if (!published || attempt.current !== talk) return false;
        publication = published;
      }
      // A warm track resumes while the server checks the listeners (one round trip saved). It carries silence
      // until the cue has played, so the listeners' playback is already running before the first word.
      const [reception] = await Promise.all([
        socket.timeout(1500).emitWithAck(PTT_EVENTS.LIVEKIT_WAIT_TRACK, {
          channel, talkId: talk.id, trackSid: publication.trackSid,
        }),
        warmTrack ? track.resumeUpstream() : Promise.resolve(),
      ]);
      if (attempt.current !== talk) return false;
      if (!reception?.ok) throw new Error('No listening client received the audio track');
      await radioCue('sender', talk.cue.signal);
      if (attempt.current !== talk) return false;
      if (track.mediaStreamTrack.readyState !== 'live' || room.state !== 'connected') {
        throw new Error('Microphone connection changed');
      }
      track.mediaStreamTrack.enabled = true;
      talk.active = true;
      setStarting(false);
      setTalking(true);
      return true;
    } catch (error) {
      if (attempt.current === talk) {
        setDeniedReason((error as { name?: string } | null)?.name === 'NotAllowedError'
          ? 'Разрешите доступ к микрофону'
          : 'Не удалось открыть голосовой канал. Попробуйте ещё раз');
        finish(talk, socket);
      }
      return false;
    }
  };

  const stop = useCallback(() => {
    if (press.current) {
      press.current.released = true;
      press.current = null;
      setConnecting(false);
    }
    const talk = attempt.current;
    if (!talk || talk.released) return;
    talk.released = true;
    if (!talk.active) {
      finish(talk);
      return;
    }
    void (async () => {
      // Send a short tail, then silence. A LiveKit mute would also cut off
      // speech still sitting in the listeners' jitter buffers.
      await delay(TAIL_CAPTURE_MS);
      if (attempt.current !== talk) return;
      const track = microphone.current;
      if (track) track.mediaStreamTrack.enabled = false;
      setTalking(false);
      await delay(TAIL_DELIVERY_MS);
      if (attempt.current === talk) finish(talk);
    })();
  }, [finish]);

  return { start, stop, ready, talking, preparing: starting, connecting, deniedReason };
}
