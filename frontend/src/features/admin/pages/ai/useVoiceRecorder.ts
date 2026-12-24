import { useCallback, useEffect, useRef, useState } from 'react';

/** Форматы по предпочтению: Chrome и Firefox пишут webm, Safari и iPhone — mp4. */
const FORMATS = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
const MIN_MS = 500;

export type VoiceProblem = 'denied' | 'missing' | 'unsupported' | 'short' | 'failed';
export interface VoiceRecording { audio: Blob; durationMs: number }

export const voiceSupported = () => typeof window !== 'undefined' && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

/**
 * Запись голоса для поля ввода. Микрофон включается только на время записи и отпускается сразу после неё;
 * onLevel получает громкость 0–1 для волны на экране.
 */
export function useVoiceRecorder({ maxSeconds, onDone, onProblem, onLevel }: {
  maxSeconds: number; onDone: (recording: VoiceRecording) => void; onProblem: (problem: VoiceProblem) => void; onLevel: (level: number) => void;
}) {
  const [state, setState] = useState<'idle' | 'starting' | 'recording'>('idle');
  const [seconds, setSeconds] = useState(0);
  const handlers = useRef({ onDone, onProblem, onLevel });
  handlers.current = { onDone, onProblem, onLevel };
  const session = useRef<{ recorder: MediaRecorder; release: () => void; keep: boolean } | null>(null);
  /** Номер попытки: отмена до ответа браузера о доступе к микрофону не должна включить запись. */
  const attempt = useRef(0);

  const finish = useCallback((keep: boolean) => {
    attempt.current++;
    const current = session.current;
    if (!current) { setState('idle'); return; }
    current.keep = keep;
    if (current.recorder.state !== 'inactive') current.recorder.stop();
    else current.release();
  }, []);

  const start = useCallback(async () => {
    if (session.current) return;
    if (!voiceSupported()) { handlers.current.onProblem('unsupported'); return; }
    const mine = ++attempt.current;
    setSeconds(0);
    setState('starting');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
    } catch (error) {
      if (mine !== attempt.current) return;
      setState('idle');
      const name = error instanceof DOMException ? error.name : '';
      handlers.current.onProblem(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : name === 'NotFoundError' || name === 'OverconstrainedError' ? 'missing' : 'failed');
      return;
    }
    if (mine !== attempt.current) { stream.getTracks().forEach((track) => track.stop()); return; }

    const mimeType = FORMATS.find((format) => MediaRecorder.isTypeSupported(format));
    const chunks: Blob[] = [];
    let context: AudioContext | null = null, frame = 0;
    try {
      const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 48_000 });
      const started = performance.now();
      const timer = window.setInterval(() => {
        const passed = (performance.now() - started) / 1000;
        setSeconds(Math.floor(passed));
        if (passed >= maxSeconds) finish(true);
      }, 250);
      const release = () => {
        window.clearInterval(timer);
        cancelAnimationFrame(frame);
        void context?.close().catch(() => undefined);
        stream.getTracks().forEach((track) => track.stop());
        session.current = null;
        setState('idle');
      };
      session.current = { recorder, release, keep: false };
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onerror = () => { release(); handlers.current.onProblem('failed'); };
      recorder.onstop = () => {
        const keep = session.current?.keep ?? false;
        const durationMs = Math.round(performance.now() - started);
        release();
        if (!keep) return;
        if (durationMs < MIN_MS || !chunks.length) { handlers.current.onProblem('short'); return; }
        handlers.current.onDone({ audio: new Blob(chunks, { type: recorder.mimeType || mimeType || 'audio/webm' }), durationMs });
      };
      recorder.start(1000);
      setState('recording');
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      session.current = null;
      setState('idle');
      handlers.current.onProblem('failed');
      return;
    }
    // Волна — украшение: без AudioContext запись всё равно идёт.
    try {
      context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      let shown = 0;
      const tick = (now: number) => {
        frame = requestAnimationFrame(tick);
        if (now - shown < 70) return;
        shown = now;
        analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) sum += ((sample - 128) / 128) ** 2;
        handlers.current.onLevel(Math.min(1, Math.sqrt(sum / samples.length) * 5));
      };
      frame = requestAnimationFrame(tick);
    } catch { /* громкость не показываем */ }
  }, [finish, maxSeconds]);

  useEffect(() => () => finish(false), [finish]);

  return { state, seconds, start, stop: () => finish(true), cancel: () => finish(false) };
}
