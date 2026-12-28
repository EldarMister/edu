import { useEffect, useRef, useState } from 'react';
import { ActionCancelled, apiError } from '@/lib/api';
import { useNotifications } from '@/store/notifications';
import type { ShiftRequestStatus } from '@/features/settings/work-shift-request';

type Phase = 'idle' | 'loading' | 'success';

/** Тайминги — как в mobile ShiftRequiredScreen (референс designe/Смена не начата). */
const MIN_LOADING_MS = 1450;
const SUCCESS_HOLD_MS = 680;
const FADE_MS = 260;

/** Размер кругового индикатора загрузки. */
const RING_SIZE = 188;
const RING_STROKE = 4;
const RING_R = (RING_SIZE - RING_STROKE) / 2;
const RING_C = 2 * Math.PI * RING_R;

const TEXT: Record<Phase, { title: string; subtitle: string }> = {
  idle: { title: 'Смена не начата', subtitle: 'Начните смену, чтобы принимать заказы.' },
  loading: { title: 'Проверяем данные…', subtitle: 'Это займёт несколько секунд' },
  success: { title: 'Смена начата', subtitle: '' },
};

/**
 * Экран «Смена не начата» (по референсу designe/Смена не начата):
 * idle — логотип EP + мягкая пульсация фона (размытые круги «дышат»);
 * loading — круговой индикатор заполняется по часовой стрелке;
 * success — галочка в синем круге, затем плавный переход в раздел.
 * onBusyChange(true) — запуск пошёл: родитель удерживает оверлей до конца анимации.
 */
export function ShiftRequiredScreen({ onBusyChange, startShift, request, idleSubtitle = TEXT.idle.subtitle }: {
  onBusyChange: (busy: boolean) => void;
  startShift: () => Promise<object | null>;
  request?: ShiftRequestStatus;
  idleSubtitle?: string;
}) {
  const push = useNotifications((s) => s.push);
  const [phase, setPhase] = useState<Phase>('idle');
  const [fadingOut, setFadingOut] = useState(false);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
    },
    [],
  );

  // Успех: показать галочку, выдержать паузу и плавно убрать экран.
  useEffect(() => {
    if (phase !== 'success') return;
    const hold = setTimeout(() => setFadingOut(true), SUCCESS_HOLD_MS);
    return () => clearTimeout(hold);
  }, [phase]);

  useEffect(() => {
    if (!fadingOut) return;
    const done = setTimeout(() => onBusyChange(false), FADE_MS);
    return () => clearTimeout(done);
  }, [fadingOut, onBusyChange]);

  async function onStart() {
    if (phase !== 'idle') return;
    onBusyChange(true);
    setPhase('loading');
    const startedAt = Date.now();
    try {
      if (!await startShift()) {
        setPhase('idle');
        onBusyChange(false);
        return;
      }
      const remaining = Math.max(MIN_LOADING_MS - (Date.now() - startedAt), 0);
      successTimerRef.current = setTimeout(() => {
        successTimerRef.current = null;
        setPhase('success');
      }, remaining);
    } catch (err) {
      setPhase('idle');
      onBusyChange(false);
      if (!(err instanceof ActionCancelled)) push({ message: apiError(err), type: 'error', at: new Date().toISOString() });
    }
  }

  const waiting = phase === 'idle' && request === 'pending';
  const title = waiting ? 'Ожидается подтверждение' : TEXT[phase].title;
  const subtitle = waiting ? 'Запрос отправлен ответственному за смены.' : phase !== 'idle' ? TEXT[phase].subtitle
    : request === 'rejected' ? 'Запрос отклонён. Можно отправить его снова.' : idleSubtitle;

  return (
    <div
      className="flex h-full flex-col bg-white transition-opacity"
      style={{ opacity: fadingOut ? 0 : 1, transitionDuration: `${FADE_MS}ms` }}
    >
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-8">
        {/* Зона анимации: волны наружу + полупрозрачный круг с дышащим свечением внутри */}
        <div className="relative flex h-[280px] w-[280px] items-center justify-center">
          {phase !== 'success' && (
            <div className="absolute inset-0" aria-hidden>
              <span className="shift-wave" />
              <span className="shift-wave shift-wave-2" />
              <span className="shift-glow" />
            </div>
          )}

          {/* Круговой индикатор загрузки (по часовой стрелке, старт сверху) */}
          <div
            className={`absolute -rotate-90 transition-opacity duration-200 ${
              phase === 'loading' ? 'opacity-100' : 'opacity-0'
            }`}
            aria-hidden
          >
            <svg width={RING_SIZE} height={RING_SIZE}>
              <circle
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RING_R}
                stroke="rgba(0, 91, 255, 0.12)"
                strokeWidth={RING_STROKE}
                fill="none"
              />
              {phase === 'loading' && (
                <circle
                  cx={RING_SIZE / 2}
                  cy={RING_SIZE / 2}
                  r={RING_R}
                  stroke="#005BFF"
                  strokeWidth={RING_STROKE}
                  strokeLinecap="round"
                  fill="none"
                  strokeDasharray={RING_C}
                  strokeDashoffset={RING_C}
                  className="animate-shift-ring-fill"
                />
              )}
            </svg>
          </div>

          {/* Полупрозрачный круг со знаком edupos (синяя e) — свечение просвечивает сквозь него */}
          {phase !== 'success' && (
            <div className="animate-card-pop relative flex h-[172px] w-[172px] items-center justify-center rounded-full bg-white/55">
              <img src="/brand/edupos-mark.svg" alt="edupos" className="h-[54px] w-[54px] object-contain" />
            </div>
          )}

          {/* Успех: белая галочка в синем круге */}
          {phase === 'success' && (
            <div className="animate-check-pop relative flex h-24 w-24 items-center justify-center rounded-full bg-primary">
              <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
                <path d="M6 12.5 10 16.5 18 8" />
              </svg>
            </div>
          )}
        </div>

        <h2 aria-live="polite" className="mt-8 text-center text-[22px] font-bold text-text-primary">{title}</h2>
        {subtitle && <p className="mt-2 text-center text-[15px] leading-6 text-text-muted">{subtitle}</p>}
      </div>

      <div className="mx-auto w-full max-w-sm shrink-0 px-4 pb-6" style={{ minHeight: 48 + 24 }}>
        {phase === 'idle' && !waiting && (
          <button className="btn-primary btn-lg w-full font-semibold" onClick={onStart}>
            Начать смену
          </button>
        )}
      </div>
    </div>
  );
}
