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

const WHEEL_TICK = require('../../assets/sounds/wheel_tick.wav');
/** A wheel passes rows quicker than one player starts over, so a few take turns. */
const TICK_PLAYERS = 4;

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

let tickPlayers: Promise<Sound[]> | null = null;
let tickReady: Sound[] = [];
let tickTurn = 0;
let lastTickAt = 0;

async function loadTickPlayers(): Promise<Sound[]> {
  await configureAudioPlayback();
  try {
    return await Promise.all(Array.from({ length: TICK_PLAYERS }, () => createSound(WHEEL_TICK)));
  } catch {
    const asset = Asset.fromModule(WHEEL_TICK);
    if (!asset.localUri) await asset.downloadAsync();
    return Promise.all(Array.from({ length: TICK_PLAYERS }, () => createSound({ uri: asset.localUri ?? asset.uri })));
  }
}

/** Loads the click of the picker wheels ahead of the first row, so the first click is not late. */
export function prepareWheelTick() {
  tickPlayers ??= loadTickPlayers().then((players) => {
    tickReady = players;
    return players;
  }).catch((error) => {
    // Звук не должен ломать основной сценарий; the next picker tries again.
    console.warn('[sound] Не удалось загрузить щелчок колеса:', error);
    tickPlayers = null;
    return [];
  });
}

/** The click of a picker wheel passing a row, as in a phone's alarm clock (PWA lib/sound wheelTick). */
export function wheelTick() {
  // The microphone of the radio is open: a click would cut into the talk.
  if (recording) return;
  // A fast spin passes rows quicker than separate clicks can be told apart.
  const now = Date.now();
  if (now - lastTickAt < 28) return;
  lastTickAt = now;
  if (!tickReady.length) {
    prepareWheelTick();
    return;
  }
  try {
    tickReady[tickTurn++ % tickReady.length].restart();
  } catch {
    /* звук не критичен */
  }
}
