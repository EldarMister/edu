import { AndroidAudioTypePresets, AudioSession } from '@livekit/react-native';
import { AppState, Platform } from 'react-native';
import type { Room } from 'livekit-client';
import { Asset } from 'expo-asset';
import type { AudioBuffer } from 'react-native-audio-api';
import { PTT_START_SOUND, playPttCue } from './sounds';

let startCueBuffer: Promise<AudioBuffer | undefined> | undefined;

/** Decodes the start cue once, so it can play without taking the WebRTC audio focus. */
function loadRadioStartCue() {
  startCueBuffer ??= (async () => {
    const asset = await Asset.fromModule(PTT_START_SOUND).downloadAsync();
    if (!asset.localUri) return undefined;
    const { OfflineAudioContext, AudioManager } = require('react-native-audio-api') as typeof import('react-native-audio-api');
    const context = new OfflineAudioContext(1, 1, AudioManager.getDevicePreferredSampleRate());
    return context.decodeAudioDataSource(asset.localUri);
  })().catch(() => {
    startCueBuffer = undefined;
    return undefined;
  });
  return startCueBuffer;
}

let sessions = 0;
let audioMode = Promise.resolve();

export async function activateRadioAudio() {
  sessions++;
  if (sessions === 1) {
    audioMode = audioMode.catch(() => undefined).then(async () => {
      // Media playback, like a voice message in a messenger: the media volume and the full loudspeaker level.
      // The call preset (inCommunication / voiceCall stream) played the radio at the quieter call volume, even
      // with the phone's volume at maximum. The radio is half-duplex: nothing plays while this phone talks, so
      // the call mode's echo handling is not needed.
      await AudioSession.configureAudio({
        android: {
          audioTypeOptions: AndroidAudioTypePresets.media,
          preferredOutputList: ['bluetooth', 'headset', 'speaker'],
        },
      });
      await AudioSession.startAudioSession();
    });
  }
  const release = () => {
    sessions--;
    if (sessions === 0) {
      audioMode = audioMode.catch(() => undefined).then(() => AudioSession.stopAudioSession());
      void audioMode.catch(() => undefined);
    }
  };
  try {
    await audioMode;
    prepareRadioCue();
    return release;
  } catch (error) {
    release();
    throw error;
  }
}

// The native WebRTC audio device renders subscribed tracks directly.
export function attachRemoteAudio(_room: Room) {
  return () => {};
}

export function observeRadioInterruption(interrupt: () => void) {
  const subscription = AppState.addEventListener('change', (state) => {
    if (state !== 'active') interrupt();
  });
  return () => subscription.remove();
}

export function prepareRadioCue() {
  if (Platform.OS === 'android') void loadRadioStartCue();
}

const CUE_TIMEOUT_MS = 425;

export async function radioCue(_side: 'sender' | 'receiver', signal?: AbortSignal) {
  if (signal?.aborted) return;
  if (Platform.OS !== 'android') {
    await playPttCue('start', signal, { configureMode: false, timeoutMs: CUE_TIMEOUT_MS });
    return;
  }

  // Use local PCM playback without Expo AV taking the WebRTC audio focus.
  let expired = false;
  let context: import('react-native-audio-api').AudioContext | undefined;
  let finish = () => {};
  const done = new Promise<void>(resolve => { finish = resolve; });
  const timer = setTimeout(finish, CUE_TIMEOUT_MS);
  signal?.addEventListener('abort', finish, { once: true });
  void loadRadioStartCue().then(buffer => {
    if (!buffer || expired) { finish(); return; }
    const { AudioContext } = require('react-native-audio-api') as typeof import('react-native-audio-api');
    context = new AudioContext();
    const source = context.createBufferSource();
    const volume = context.createGain();
    volume.gain.value = 0.45;
    source.buffer = buffer;
    source.connect(volume);
    volume.connect(context.destination);
    source.onEnded = finish;
    source.start();
  }).catch(finish);
  try {
    await done;
  } finally {
    expired = true;
    clearTimeout(timer);
    signal?.removeEventListener('abort', finish);
    await context?.close().catch(() => undefined);
  }
}
