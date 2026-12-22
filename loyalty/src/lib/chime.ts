import { useCallback, useEffect } from 'react';
import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';

/** The sound of a successful purchase and the tap that goes with it. A phone on silent only taps. */
export function useChime() {
  const player = useAudioPlayer(require('../../assets/success.mp3') as number);
  useEffect(() => {
    // Music that is playing goes on.
    void setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }).catch(() => {});
  }, []);
  return useCallback(() => {
    // Neither is worth an error: the screen says everything by itself.
    try { player.play(); } catch { /* no sound */ }
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  }, [player]);
}
