import { useEffect, useRef, useState } from 'react';
import { useT } from '@/lib/i18n';

type Phase = 'idle' | 'playing' | 'loading' | 'failed';

/**
 * Видео о приложении. До нажатия грузится только обложка. Хостинг сайта не всегда отдаёт файл частями, а Safari без
 * этого видео не открывает, поэтому при ошибке файл скачивается целиком и запускается с устройства.
 */
export function AppVideo({ src, poster, title }: { src: string; poster: string; title: string }) {
  const t = useT();
  const video = useRef<HTMLVideoElement>(null);
  const download = useRef<AbortController | null>(null);
  const local = useRef<string | null>(null);
  const [phase, setPhase] = useState<Phase>('idle');

  useEffect(() => () => {
    download.current?.abort();
    if (local.current) URL.revokeObjectURL(local.current);
  }, []);

  function play() {
    const player = video.current;
    if (!player) return;
    setPhase('playing');
    if (player.error) player.load();
    // Отказ в запуске не ошибка файла: на экране остаются кнопки самого проигрывателя.
    player.play().catch(() => undefined);
  }

  async function playWhole() {
    const player = video.current;
    if (!player || download.current) return;
    if (local.current) {
      setPhase('failed');
      return;
    }
    setPhase('loading');
    const request = new AbortController();
    download.current = request;
    try {
      const response = await fetch(src, { signal: request.signal });
      if (!response.ok) throw new Error(String(response.status));
      local.current = URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: 'video/mp4' }));
      player.src = local.current;
      play();
    } catch {
      if (!request.signal.aborted) setPhase('failed');
    } finally {
      download.current = null;
    }
  }

  return (
    <div className="app-info-video">
      <video
        ref={video} src={src} poster={poster} preload="none" playsInline controls={phase === 'playing'}
        aria-label={title} onError={() => void playWhole()}
      />
      {phase !== 'playing' && (
        <button type="button" disabled={phase === 'loading'} aria-label={t('Смотреть видео')} onClick={play}>
          <span className={phase === 'loading' ? 'app-info-video-wait' : undefined}>
            {phase !== 'loading' && <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor" aria-hidden><path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l11-6.8a.8.8 0 0 0 0-1.4l-11-6.8a.8.8 0 0 0-1.2.7Z" /></svg>}
          </span>
        </button>
      )}
      {phase === 'loading' && <p role="status">{t('Загружаем видео…')}</p>}
      {phase === 'failed' && <p role="alert">{t('Видео не загрузилось. Проверьте интернет и нажмите ещё раз.')}</p>}
    </div>
  );
}
