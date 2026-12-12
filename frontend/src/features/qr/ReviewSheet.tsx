import { useEffect, useState } from 'react';
import { apiError } from '@/lib/api';
import { useSendReview } from './api';
import { useQrT } from './i18n';
import { IconCheck, IconStar } from './icons';
import { AccentButton, BottomSheet } from './ui';

/** Шторка отзыва: оценка звёздами, текст и имя по желанию. Отзыв с текстом виден гостям на экране «Отзывы». */
export function ReviewSheet({ token, open, onClose }: { token: string; open: boolean; onClose: () => void }) {
  const { t } = useQrT();
  const send = useSendReview(token);
  const [rating, setRating] = useState(0);
  const [text, setText] = useState('');
  const [name, setName] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Каждое открытие — чистая форма.
  useEffect(() => {
    if (!open) return;
    setRating(0);
    setText('');
    setName('');
    setDone(false);
    setError(null);
  }, [open]);

  const submit = async () => {
    setError(null);
    try {
      await send.mutateAsync({ rating, text: text.trim() || undefined, authorName: name.trim() || undefined });
      setDone(true);
    } catch (cause) {
      setError(apiError(cause));
    }
  };

  return (
    <BottomSheet open={open} onClose={onClose}>
      {done ? (
        <div className="flex flex-col items-center bg-qr-surface px-7 pb-[max(18px,env(safe-area-inset-bottom))] pt-12 text-center">
          <span className="qr-pop flex h-16 w-16 items-center justify-center rounded-full bg-qr-offer-soft text-qr-offer">
            <IconCheck size={32} strokeWidth={2.4} />
          </span>
          <h2 className="qr-display mt-4 text-[26px] leading-8 tracking-[-0.5px]">{t('Спасибо за отзыв!')}</h2>
          <p className="mt-1 text-[14px] leading-5 text-qr-muted">{t('Мы обязательно его прочитаем.')}</p>
          <AccentButton onClick={onClose} className="mt-6 w-full">
            {t('Готово')}
          </AccentButton>
        </div>
      ) : (
        <>
          <div className="qr-scroll flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto overscroll-contain">
            {/* Верхняя карточка — оценка, как сводка рейтинга в панели отзывов. */}
            <div className="flex flex-col items-center gap-[7px] rounded-b-[24px] bg-qr-surface pb-6 pt-[31px]">
              <p className="text-[32px] font-bold leading-10">{rating === 0 ? '—' : `${rating}.0`}</p>
              <div className="flex gap-0.5" role="radiogroup" aria-label={t('Поставьте оценку')}>
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={rating === value}
                    aria-label={String(value)}
                    onClick={() => setRating(value)}
                    className={`qr-press flex h-11 w-11 items-center justify-center ${value <= rating ? 'text-[#ffbe12]' : 'text-qr-line'}`}
                  >
                    <IconStar size={36} filled={value <= rating} />
                  </button>
                ))}
              </div>
              <p className="text-[12px] leading-[18px] text-qr-muted">{t(rating === 0 ? 'Поставьте оценку' : 'Ваша оценка')}</p>
            </div>
            <div className="flex-1 rounded-t-[24px] bg-qr-surface px-4 pb-4">
              <h2 className="qr-display pb-[17px] pt-[18px] text-[26px] leading-8 tracking-[-0.5px]">{t('Как вам у нас?')}</h2>
              <textarea
                className="qr-field block resize-none"
                rows={4}
                maxLength={1000}
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder={t('Расскажите, что понравилось или что стоит улучшить')}
              />
              <input
                className="qr-field mt-2"
                maxLength={60}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder={t('Ваше имя (необязательно)')}
                autoComplete="given-name"
              />
              <p className="mt-3 text-[12px] leading-[18px] text-qr-muted">{t('Отзыв увидят другие гости.')}</p>
            </div>
          </div>
          <div className="shrink-0 bg-qr-surface px-3 pb-[max(14px,env(safe-area-inset-bottom))] pt-2.5">
            {error && <p className="mb-2 text-center text-[13px] leading-[19px] text-[#c74747]">{error}</p>}
            <AccentButton onClick={submit} disabled={rating === 0 || send.isPending} className="w-full">
              {t(send.isPending ? 'Отправляем…' : 'Отправить отзыв')}
            </AccentButton>
          </div>
        </>
      )}
    </BottomSheet>
  );
}
