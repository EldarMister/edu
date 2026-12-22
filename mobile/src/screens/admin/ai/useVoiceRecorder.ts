// Port of PWA features/admin/pages/ai/useVoiceRecorder.ts on expo-audio, the module the app already ships.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import {
  getRecordingPermissionsAsync, requestRecordingPermissionsAsync, useAudioRecorder, AudioQuality, IOSOutputFormat,
  type RecordingOptions,
} from 'expo-audio';
import { useRadioOverlayBlocker } from '@/features/ptt/radioVisibility';
import { configureAudioRecording } from '@/lib/sound';
import { deleteTempFile } from '@/lib/ttsFile';
import { aiVoiceLevel } from '@/utils/eduAi';

/** AAC in m4a: both systems write it and the server accepts it. One channel is enough for speech. */
const FORMAT: RecordingOptions = {
  extension: '.m4a', sampleRate: 44100, numberOfChannels: 1, bitRate: 64_000, isMeteringEnabled: true,
  android: { outputFormat: 'mpeg4', audioEncoder: 'aac' },
  ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.HIGH, linearPCMBitDepth: 16, linearPCMIsBigEndian: false, linearPCMIsFloat: false },
  web: { mimeType: 'audio/webm', bitsPerSecond: 64_000 },
};
const MIN_MS = 500;
/** iOS reports the average power like the PWA's RMS; Android the peak, about three times higher. */
const LEVEL_GAIN = Platform.OS === 'ios' ? 5 : 1.6;

export type VoiceProblem = 'denied' | 'short' | 'failed';
export interface VoiceRecording { uri: string; durationMs: number }

/**
 * Voice for the input field. The microphone is on only while recording and is released right after it, when the field is
 * gone and when the app goes to the background. The radio is closed meanwhile: they would share one microphone.
 * onLevel gets the loudness 0–1 for the wave on the screen. The caller deletes the file it is given.
 */
export function useVoiceRecorder({ maxSeconds, onDone, onProblem, onLevel }: {
  maxSeconds: number; onDone: (recording: VoiceRecording) => void; onProblem: (problem: VoiceProblem) => void; onLevel: (level: number) => void;
}) {
  const [state, setState] = useState<'idle' | 'starting' | 'recording'>('idle');
  const [seconds, setSeconds] = useState(0);
  const handlers = useRef({ onDone, onProblem, onLevel, maxSeconds });
  handlers.current = { onDone, onProblem, onLevel, maxSeconds };
  const session = useRef<{ started: number; timer: ReturnType<typeof setInterval>; keep: boolean } | null>(null);
  /** The recording being closed: «Отменить» may still come before its file is ready. */
  const closing = useRef<{ keep: boolean } | null>(null);
  /** The number of the attempt: a cancel before the answer about the microphone must not start the recording. */
  const attempt = useRef(0);
  /** Starting and closing go one after another, so an old closing never switches off a new recording's audio mode. */
  const queue = useRef<Promise<void>>(Promise.resolve());
  const finishRef = useRef<(keep: boolean) => void>(() => undefined);
  // Declared before the recorder: on unmount the recording is stopped first and the recorder released after it.
  useEffect(() => () => finishRef.current(false), []);

  const recorder = useAudioRecorder(FORMAT, (status) => {
    if (!status.hasError || !session.current) return;
    finishRef.current(false);
    handlers.current.onProblem('failed');
  });

  const enqueue = useCallback((job: () => Promise<void>) => {
    queue.current = queue.current.then(job).catch(() => undefined);
  }, []);

  const finish = useCallback((keep: boolean) => {
    attempt.current++;
    const current = session.current;
    if (!current) {
      if (closing.current && !keep) closing.current.keep = false;
      if (!closing.current || !keep) setState('idle');
      return;
    }
    session.current = null;
    current.keep = keep;
    closing.current = current;
    clearInterval(current.timer);
    const durationMs = Math.round(Date.now() - current.started);
    if (!keep) setState('idle');
    let stopped: Promise<unknown>;
    try { stopped = recorder.stop(); } catch (error) { stopped = Promise.reject(error); }
    const done = stopped.then(() => true, () => false);
    enqueue(async () => {
      const saved = await done;
      let uri: string | null = null;
      try { uri = recorder.uri; } catch { /* the recorder is gone together with the field */ }
      await configureAudioRecording(false).catch(() => undefined);
      if (closing.current === current) closing.current = null;
      setState('idle');
      if (current.keep && saved && uri && durationMs >= MIN_MS) {
        handlers.current.onDone({ uri, durationMs });
        return;
      }
      if (uri) void deleteTempFile(uri);
      if (current.keep) handlers.current.onProblem(durationMs < MIN_MS ? 'short' : 'failed');
    });
  }, [enqueue, recorder]);
  finishRef.current = finish;

  const start = useCallback(() => {
    if (session.current || closing.current) return;
    const mine = ++attempt.current;
    setSeconds(0);
    setState('starting');
    enqueue(async () => {
      let opened = false;
      const cancelled = () => mine !== attempt.current;
      try {
        if (cancelled()) return;
        let permission = await getRecordingPermissionsAsync();
        if (!permission.granted && !cancelled()) permission = await requestRecordingPermissionsAsync();
        if (cancelled()) return;
        if (!permission.granted) { setState('idle'); handlers.current.onProblem('denied'); return; }
        opened = true;
        await configureAudioRecording(true);
        if (cancelled()) return;
        await recorder.prepareToRecordAsync();
        if (cancelled()) return;
        recorder.record();
        const started = Date.now();
        const timer = setInterval(() => {
          const passed = (Date.now() - started) / 1000;
          setSeconds(Math.floor(passed));
          if (passed >= handlers.current.maxSeconds) { finishRef.current(true); return; }
          // The wave is an ornament: the recording goes on without it.
          try { handlers.current.onLevel(aiVoiceLevel(recorder.getStatus().metering, LEVEL_GAIN)); } catch { /* no level */ }
        }, 70);
        session.current = { started, timer, keep: false };
        setState('recording');
      } catch {
        if (!cancelled()) { setState('idle'); handlers.current.onProblem('failed'); }
      } finally {
        if (opened && !session.current) {
          let uri: string | null = null;
          try { await recorder.stop(); } catch { /* nothing was recorded */ }
          try { uri = recorder.uri; } catch { /* the recorder is gone together with the field */ }
          if (uri) void deleteTempFile(uri);
          await configureAudioRecording(false).catch(() => undefined);
        }
      }
    });
  }, [enqueue, recorder]);

  // In the background the microphone is off; what was said before that is recognised. The system's own question about the
  // microphone sends Android's app to the background too, but nothing is being recorded at that moment yet.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'background' && session.current) finishRef.current(true);
    });
    return () => subscription.remove();
  }, []);
  useRadioOverlayBlocker(state !== 'idle');

  return { state, seconds, start, stop: () => finish(true), cancel: () => finish(false) };
}
