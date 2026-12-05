import { setAudioModeAsync } from 'expo-audio';
import { Asset } from 'expo-asset';
import { Platform } from 'react-native';
import { createSound, type Sound } from './audioPlayer';

export type SoundKind = 'notify' | 'newOrder' | 'payment' | 'accept';

const SOURCES: Record<SoundKind, number> = {
  notify: require('../../assets/sounds/notify.mp3'),
  newOrder: require('../../assets/sounds/new_order.mp3'),
  payment: require('../../assets/sounds/payment_sound.mp3'),
  accept: require('../../assets/sounds/accept.mp3'),
};

const activeSounds = new Set<Sound>();
const loadedAssets: Partial<Record<SoundKind, Asset>> = {};
let recording = false;
let modeChange: Promise<void> = Promise.resolve();

export function configureAudioPlayback() {
  // Notification/TTS playback must not disable an in-flight iOS microphone session.
  modeChange = modeChange.catch(() => undefined).then(() => setAudioModeAsync({
    allowsRecording: recording,
    playsInSilentMode: true,
    shouldPlayInBackground: true,
    interruptionMode: Platform.OS === 'android' ? (recording ? 'doNotMix' : 'duckOthers') : 'mixWithOthers',
    shouldRouteThroughEarpiece: false,
  }));
  return modeChange;
}

export function configureAudioRecording(active: boolean) {
  recording = active;
  return configureAudioPlayback();
}

function startPlayback(sound: Sound, signal?: AbortSignal) {
  const release = () => {
    activeSounds.delete(sound);
    signal?.removeEventListener('abort', release);
    sound.release();
  };
  if (signal?.aborted) {
    release();
    return false;
  }
  activeSounds.add(sound);
  signal?.addEventListener('abort', release, { once: true });
  try {
    sound.setStatusListener((status) => {
      if (status.error || status.didJustFinish) release();
    });
    sound.play();
  } catch (error) {
    release();
    throw error;
  }
  return true;
}

export async function beep(kind: SoundKind = 'notify', signal?: AbortSignal): Promise<boolean> {
  try {
    await configureAudioPlayback();
    if (signal?.aborted) return false;

    return startPlayback(await createSound(SOURCES[kind]), signal);
  } catch {
    if (signal?.aborted) return false;
    try {
      const asset = loadedAssets[kind] ?? Asset.fromModule(SOURCES[kind]);
      if (!asset.localUri) await asset.downloadAsync();
      loadedAssets[kind] = asset;
      if (signal?.aborted) return false;

      return startPlayback(await createSound({ uri: asset.localUri ?? asset.uri }), signal);
    } catch (fallbackErr) {
      // Звук не должен ломать основной сценарий.
      console.warn('[sound] Не удалось воспроизвести звук:', fallbackErr);
      return false;
    }
  }
}
