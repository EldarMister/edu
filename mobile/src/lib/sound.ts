import { Audio } from 'expo-av';
import { Asset } from 'expo-asset';

export type SoundKind = 'notify' | 'newOrder' | 'payment' | 'accept' | 'administratorPrompt';

const SOURCES: Record<SoundKind, number> = {
  notify: require('../../assets/sounds/notify.mp3'),
  newOrder: require('../../assets/sounds/new_order.mp3'),
  payment: require('../../assets/sounds/payment_sound.mp3'),
  accept: require('../../assets/sounds/accept.mp3'),
  administratorPrompt: require('../../assets/sounds/call-administrator.mp3'),
};

const activeSounds = new Set<Audio.Sound>();
const loadedAssets: Partial<Record<SoundKind, Asset>> = {};
let recording = false;
let modeChange: Promise<void> = Promise.resolve();

export function configureAudioPlayback() {
  // Notification/TTS playback must not disable an in-flight iOS microphone session.
  modeChange = modeChange.catch(() => undefined).then(() => Audio.setAudioModeAsync({
    allowsRecordingIOS: recording,
    playsInSilentModeIOS: true,
    staysActiveInBackground: true,
    shouldDuckAndroid: !recording,
    playThroughEarpieceAndroid: false,
  }));
  return modeChange;
}

export function configureAudioRecording(active: boolean) {
  recording = active;
  return configureAudioPlayback();
}

function trackPlayback(sound: Audio.Sound, signal?: AbortSignal) {
  const release = () => {
    activeSounds.delete(sound);
    signal?.removeEventListener('abort', release);
    sound.setOnPlaybackStatusUpdate(null);
    void sound.unloadAsync().catch(() => undefined);
  };
  if (signal?.aborted) {
    release();
    return false;
  }
  activeSounds.add(sound);
  signal?.addEventListener('abort', release, { once: true });
  sound.setOnPlaybackStatusUpdate((status) => {
    if (!status.isLoaded || status.didJustFinish) release();
  });
  return true;
}

export async function beep(kind: SoundKind = 'notify', signal?: AbortSignal): Promise<boolean> {
  let sound: Audio.Sound | null = null;
  try {
    await configureAudioPlayback();
    if (signal?.aborted) return false;

    const created = await Audio.Sound.createAsync(
      SOURCES[kind],
      {
        shouldPlay: true,
        volume: 1,
        rate: 1,
        progressUpdateIntervalMillis: 100,
      },
      undefined,
      true,
    );
    sound = created.sound;
    return trackPlayback(sound, signal);
  } catch (err) {
    if (sound) {
      activeSounds.delete(sound);
      await sound.unloadAsync().catch(() => undefined);
    }
    if (signal?.aborted) return false;
    try {
      const asset = loadedAssets[kind] ?? Asset.fromModule(SOURCES[kind]);
      if (!asset.localUri) await asset.downloadAsync();
      loadedAssets[kind] = asset;
      if (signal?.aborted) return false;

      const created = await Audio.Sound.createAsync(
        { uri: asset.localUri ?? asset.uri },
        {
          shouldPlay: true,
          volume: 1,
          rate: 1,
          progressUpdateIntervalMillis: 100,
        },
      );
      return trackPlayback(created.sound, signal);
    } catch (fallbackErr) {
      // Звук не должен ломать основной сценарий.
      console.warn('[sound] Не удалось воспроизвести звук:', fallbackErr);
      return false;
    }
  }
}
