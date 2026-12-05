import { useCallback, useEffect, useRef, useState } from 'react';
import { LocalAudioTrack, Room, RoomEvent, Track } from 'livekit-client';
import { randomUUID } from 'expo-crypto';
import { getSocket } from '@/services/socket';
import { PTT_EVENTS, type PttBusyPayload, type PttChannel, type PttDeniedPayload } from './types';
import { activateRadioAudio, attachRemoteAudio, observeRadioInterruption, prepareRadioCue, radioCue } from './liveKitAudio';

type ChannelToken = { channel: PttChannel; token: string };
type ConnectionAck = { ok: boolean; reason?: string; url?: string; channels?: ChannelToken[] };
type TalkAck = { ok: boolean; reason?: string; codec?: string };
type Session = { rooms: Map<PttChannel, Room>; close(): void };
type Attempt = { id: string; room: Room; released: boolean; active: boolean; cue: AbortController; keepalive?: ReturnType<typeof setInterval> };

// Keep sending a short tail after release, then wait for it to reach listeners before freeing the channel.
const TAIL_CAPTURE_MS = 200;
const TAIL_DELIVERY_MS = 450;
const MICROPHONE_OPTIONS = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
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
  const session = useRef<Session | null>(null);
  const microphone = useRef<LocalAudioTrack | null>(null);
  const micRequest = useRef<Promise<LocalAudioTrack | null> | null>(null);
  const releaseStream = useRef<(() => void) | null>(null);
  const attempt = useRef<Attempt | null>(null);
  const panelOpen = useRef(open);
  panelOpen.current = open;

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

  const stopMicrophone = useCallback(() => {
    micRequest.current = null;
    microphone.current?.stop();
    microphone.current = null;
    releaseStream.current?.();
    releaseStream.current = null;
  }, []);

  const finish = useCallback((talk: Attempt, socket = getSocket()) => {
    if (attempt.current !== talk) return;
    attempt.current = null;
    clearInterval(talk.keepalive);
    talk.cue.abort();
    const mic = microphone.current;
    if (mic) mic.mediaStreamTrack.enabled = false;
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
      void prepareMicrophone().catch(() => undefined);
    }
  }, [open, ready, prepareMicrophone]);

  useEffect(() => {
    if (!enabled) return;
    const socket = getSocket();
    let generation = 0;
    let disposed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let connecting = false;
    let lastCueId: string | undefined;
    const unobserve = observeRadioInterruption(interrupt);

    function forget() {
      generation++;
      connecting = false;
      clearTimeout(retry);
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

    async function connect(attemptsLeft = 6) {
      if (disposed || connecting || !socket.connected || session.current) return;
      connecting = true;
      const ticket = generation;
      const current = () => !disposed && ticket === generation && socket.connected;
      const again = (ms: number) => {
        if (current() && attemptsLeft > 0) retry = setTimeout(() => void connect(attemptsLeft - 1), ms);
      };
      let setup: Session | undefined;
      try {
        const response: ConnectionAck = await socket.timeout(2500).emitWithAck(PTT_EVENTS.LIVEKIT_CONNECT, { channel });
        if (!current()) return;
        if (!response.ok || !response.url || !response.channels) {
          if (response.reason === 'not_in_channel') again(350);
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
        const ack = await socket.timeout(2000).emitWithAck(PTT_EVENTS.LIVEKIT_READY, { channel, ready: true });
        if (!ack?.ok || !current()) return;
        session.current = candidate;
        setup = undefined;
        const changed = () => {
          if (session.current !== candidate || !socket.connected) return;
          const connected = Array.from(rooms.values()).every((room) => room.state === 'connected');
          if (!connected && attempt.current) finish(attempt.current, socket);
          setReady(connected);
          socket.emit(PTT_EVENTS.LIVEKIT_READY, { channel, ready: connected });
        };
        for (const room of rooms.values()) {
          room.on(RoomEvent.ConnectionStateChanged, changed);
          room.on(RoomEvent.Disconnected, () => {
            if (session.current !== candidate) return;
            invalidate();
            retry = setTimeout(() => void connect(), 1500);
          });
        }
        setReady(true);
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
    function reconnect() { void connect(); }
    socket.on('connect', reconnect);
    socket.on('disconnect', invalidate);
    socket.on(PTT_EVENTS.TALK_DENIED, denied);
    socket.on(PTT_EVENTS.CHANNEL_BUSY, busy);
    void connect();
    return () => {
      disposed = true;
      interrupt();
      if (socket.connected) socket.emit(PTT_EVENTS.LIVEKIT_READY, { channel, ready: false });
      forget();
      unobserve();
      socket.off('connect', reconnect);
      socket.off('disconnect', invalidate);
      socket.off(PTT_EVENTS.TALK_DENIED, denied);
      socket.off(PTT_EVENTS.CHANNEL_BUSY, busy);
    };
  }, [channel, enabled, finish, interrupt, userId]);

  const start = async () => {
    if (!enabled || attempt.current) return false;
    setDeniedReason(null);
    const room = session.current?.rooms.get(channel);
    if (!room || room.state !== 'connected') {
      setDeniedReason('Рация подключается. Попробуйте ещё раз');
      return false;
    }

    const socket = getSocket();
    const talk: Attempt = { id: randomUUID(), room, released: false, active: false, cue: new AbortController() };
    attempt.current = talk;
    setStarting(true);
    const micReady = prepareMicrophone().catch((error: unknown) => {
      if ((error as { name?: string } | null)?.name === 'NotAllowedError') throw error;
      return null;
    });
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

      const track = await micReady;
      if (attempt.current !== talk) return false;
      if (!track) throw new Error('Microphone unavailable');
      const cutoff = Date.now() + 1800;
      while (attempt.current === talk && !room.localParticipant.permissions?.canPublish && Date.now() < cutoff) {
        await delay(20);
      }
      if (attempt.current !== talk) return false;
      if (!room.localParticipant.permissions?.canPublish) throw new Error('Media publishing grant timed out');

      // Negotiate with silence so the listeners are already playing before speech.
      track.mediaStreamTrack.enabled = false;
      const publication = await room.localParticipant.publishTrack(track, {
        source: Track.Source.Microphone, audioPreset: { maxBitrate: 24000 }, forceStereo: false, dtx: false, red: true,
      });
      if (attempt.current !== talk) return false;
      const reception = await socket.timeout(1500).emitWithAck(PTT_EVENTS.LIVEKIT_WAIT_TRACK, {
        channel, talkId: talk.id, trackSid: publication.trackSid,
      });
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

  return { start, stop, ready, talking, preparing: starting, deniedReason };
}
