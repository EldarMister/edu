import type { RemoteTrack, Room } from 'livekit-client';
import { PTT_START_SOUND, playPttCue } from './sounds';

/** Plays every subscribed microphone track through a hidden audio element. */
export function attachRemoteAudio(room: Room, { RoomEvent, Track }: typeof import('livekit-client')) {
  const elements = new Map<RemoteTrack, HTMLMediaElement>();
  const detach = (track: RemoteTrack) => {
    const element = elements.get(track);
    if (!element) return;
    track.detach(element);
    element.remove();
    elements.delete(track);
  };
  const onTrack = (track: RemoteTrack) => {
    if (track.kind !== Track.Kind.Audio || elements.has(track)) return;
    const receiver = track.receiver as (RTCRtpReceiver & { jitterBufferTarget?: number }) | undefined;
    if (receiver && 'jitterBufferTarget' in receiver) receiver.jitterBufferTarget = 120;
    else if (receiver && 'playoutDelayHint' in receiver) track.setPlayoutDelay(0.12);
    const element = document.createElement('audio');
    element.hidden = true;
    document.body.append(element);
    elements.set(track, element);
    track.attach(element);
  };
  // Browsers keep audio muted until the first gesture on the page.
  const unlock = () => { void room.startAudio().catch(() => undefined); };
  room.on(RoomEvent.TrackSubscribed, onTrack);
  room.on(RoomEvent.TrackUnsubscribed, detach);
  document.addEventListener('pointerdown', unlock, true);
  document.addEventListener('keydown', unlock, true);
  return () => {
    room.off(RoomEvent.TrackSubscribed, onTrack);
    room.off(RoomEvent.TrackUnsubscribed, detach);
    document.removeEventListener('pointerdown', unlock, true);
    document.removeEventListener('keydown', unlock, true);
    elements.forEach((_, track) => detach(track));
  };
}

export function observeRadioInterruption(interrupt: () => void) {
  const visibility = () => { if (document.hidden) interrupt(); };
  document.addEventListener('visibilitychange', visibility);
  window.addEventListener('pagehide', interrupt);
  return () => {
    document.removeEventListener('visibilitychange', visibility);
    window.removeEventListener('pagehide', interrupt);
  };
}

export function prepareRadioCue() {
  void fetch(PTT_START_SOUND).catch(() => undefined);
}

export function radioCue(side: 'sender' | 'receiver', signal?: AbortSignal) {
  return playPttCue('start', side, { signal, timeoutMs: 425 });
}
