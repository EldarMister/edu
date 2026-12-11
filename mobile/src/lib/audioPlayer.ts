import { createAudioPlayer, type AudioSource, type AudioStatus } from 'expo-audio';

export type Sound = {
  setStatusListener(listener: ((status: AudioStatus) => void) | null): void;
  play(): void;
  /** Plays from the start again, also after the sound has ended. */
  restart(): void;
  pause(): void;
  release(): void;
};

export async function createSound(source: AudioSource, rate = 1): Promise<Sound> {
  const player = createAudioPlayer(source, { updateInterval: 100 });
  let subscription: ReturnType<typeof player.addListener> | undefined;
  let released = false;
  const setStatusListener: Sound['setStatusListener'] = (listener) => {
    subscription?.remove();
    subscription = listener && !released ? player.addListener('playbackStatusUpdate', listener) : undefined;
  };
  const release = () => {
    if (released) return;
    released = true;
    setStatusListener(null);
    player.release();
  };

  try {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    await new Promise<void>((resolve, reject) => {
      timeout = setTimeout(() => reject(new Error('Audio loading timed out')), 10_000);
      const loaded = (status: AudioStatus) => {
        if (status.error) reject(new Error(status.error));
        else if (status.isLoaded) resolve();
      };
      setStatusListener(loaded);
      loaded(player.currentStatus);
    }).finally(() => clearTimeout(timeout));
    setStatusListener(null);
    if (rate !== 1) player.setPlaybackRate(rate, 'medium');
    const restart = () => {
      void player.seekTo(0).catch(() => undefined);
      player.play();
    };
    return { setStatusListener, play: () => player.play(), restart, pause: () => player.pause(), release };
  } catch (error) {
    release();
    throw error;
  }
}
