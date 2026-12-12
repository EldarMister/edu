import { useEffect, useMemo, useState } from 'react';
import { Spinner } from '@/components/Spinner';
import { useGuestReviews, type GuestReview, type ReviewsSource } from './api';
import { useQrT, type QrLanguage } from './i18n';
import { IconCheck, IconChevron, IconStar } from './icons';
import { plural } from './plural';
import { AccentButton, BottomSheet } from './ui';

type ReviewSort = 'default' | 'newest' | 'highest' | 'lowest';

const SORTS: { id: ReviewSort; label: string }[] = [
  { id: 'default', label: 'По умолчанию' },
  { id: 'newest', label: 'Сначала новые' },
  { id: 'highest', label: 'Сначала хорошие' },
  { id: 'lowest', label: 'Сначала плохие' },
];

type Forms = Record<QrLanguage, [string, string, string]>;
const RATING_FORMS: Forms = {
  ru: ['оценка', 'оценки', 'оценок'],
  ky: ['баа', 'баа', 'баа'],
  en: ['rating', 'ratings', 'ratings'],
};
const REVIEW_FORMS: Forms = {
  ru: ['отзыв', 'отзыва', 'отзывов'],
  ky: ['пикир', 'пикир', 'пикир'],
  en: ['review', 'reviews', 'reviews'],
};

function counted(language: QrLanguage, n: number, forms: Forms) {
  const set = forms[language];
  return `${n} ${language === 'en' ? (n === 1 ? set[0] : set[1]) : plural(n, set)}`;
}

function sorted(items: GuestReview[], sort: ReviewSort) {
  const result = [...items];
  if (sort === 'newest') result.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  if (sort === 'highest') result.sort((a, b) => b.rating - a.rating);
  if (sort === 'lowest') result.sort((a, b) => a.rating - b.rating);
  return result;
}

/**
 * Экран «Отзывы»: оценка заведения, число оценок и отзывы гостей с сортировкой.
 * Открывается из шапки меню — и в меню стола, и в онлайн-меню. В онлайн-меню только просмотр;
 * в меню стола после заказа внизу есть «Оставить отзыв» (onLeave).
 */
export function ReviewsSheet({ open, source, summary, onClose, onLeave }: {
  open: boolean;
  source: ReviewsSource;
  /** Оценка из данных меню — показывается сразу, пока список загружается. */
  summary?: { average: number; ratings: number } | null;
  onClose: () => void;
  onLeave?: () => void;
}) {
  const { t, language, locale } = useQrT();
  const query = useGuestReviews(source, open);
  const [sort, setSort] = useState<ReviewSort>('default');
  const [sortOpen, setSortOpen] = useState(false);

  useEffect(() => {
    if (!open) setSortOpen(false);
  }, [open]);

  const items = useMemo(() => sorted(query.data?.items ?? [], sort), [query.data, sort]);
  const average = query.data?.average ?? summary?.average ?? 0;
  const ratings = query.data?.ratings ?? summary?.ratings ?? 0;
  const date = (value: string) => {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? '' : parsed.toLocaleDateString(locale, { day: 'numeric', month: 'long' });
  };

  return (
    <BottomSheet open={open} onClose={onClose} tall>
      <div className="flex min-h-0 flex-1 flex-col gap-1.5">
        <div className="flex shrink-0 flex-col items-center gap-[7px] rounded-b-[24px] bg-qr-surface pb-6 pt-[31px]">
          <p className="text-[32px] font-bold leading-10">{ratings > 0 ? average.toFixed(1) : '—'}</p>
          <p className="text-[12px] leading-[18px] text-qr-muted">
            {counted(language, ratings, RATING_FORMS)}
            {query.data ? ` · ${counted(language, items.length, REVIEW_FORMS)}` : ''}
          </p>
        </div>

        <div className="flex min-h-0 flex-1 flex-col rounded-t-[24px] bg-qr-surface px-4">
          <div className="relative flex shrink-0 items-center justify-between gap-3 pb-[17px] pt-[18px]">
            <h2 className="qr-display text-[26px] leading-8 tracking-[-0.5px]">{t('Отзывы')}</h2>
            <button
              type="button"
              aria-label={t('Сортировка отзывов')}
              aria-haspopup="menu"
              aria-expanded={sortOpen}
              onClick={() => setSortOpen((value) => !value)}
              className="qr-press flex shrink-0 items-center gap-[3px] rounded-[19px] bg-qr-pill px-2.5 py-[9px] text-[12px] leading-[17px]"
            >
              {t(SORTS.find((item) => item.id === sort)!.label)}
              <IconChevron size={14} className={sortOpen ? '-rotate-90' : 'rotate-90'} />
            </button>
            {sortOpen && (
              <>
                <button type="button" aria-hidden tabIndex={-1} className="fixed inset-0 z-10 cursor-default" onClick={() => setSortOpen(false)} />
                <div
                  role="menu"
                  className="qr-pop absolute -right-1 top-full z-20 -mt-1 w-[232px] max-w-[80vw] overflow-hidden rounded-[24px] border border-qr-rule bg-qr-surface shadow-[0_5px_24px_rgba(0,0,0,0.18)]"
                >
                  {SORTS.map((item, index) => (
                    <button
                      key={item.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={item.id === sort}
                      onClick={() => {
                        setSort(item.id);
                        setSortOpen(false);
                      }}
                      className={`flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-[13px] text-left text-[14px] leading-5 ${
                        index > 0 ? 'border-t border-qr-rule' : ''
                      }`}
                    >
                      {t(item.label)}
                      {item.id === sort && <IconCheck size={22} strokeWidth={2.2} className="shrink-0" />}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          <div className="qr-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain pb-8">
            {query.isLoading ? (
              <div className="flex justify-center py-9 text-qr-muted">
                <Spinner className="h-6 w-6" />
              </div>
            ) : query.isError ? (
              <div className="flex flex-col items-center gap-2.5 border-t border-qr-rule py-9 text-center">
                <p className="text-[18px] font-semibold leading-6">{t('Не удалось загрузить отзывы')}</p>
                <button type="button" onClick={() => void query.refetch()} className="qr-press rounded-[14px] bg-qr-pill px-4 py-2.5 text-[14px] font-medium leading-5">
                  {t('Повторить')}
                </button>
              </div>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center gap-2.5 border-t border-qr-rule py-9 text-center">
                <p className="text-[18px] font-semibold leading-6">{t('Отзывов пока нет')}</p>
                <p className="text-[14px] leading-5 text-qr-muted">{t('Здесь появятся отзывы гостей о заведении.')}</p>
              </div>
            ) : (
              items.map((review) => (
                <article key={review.id} className="border-t border-qr-rule pb-[22px] pt-[26px]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-semibold leading-5">{review.authorName || t('Гость')}</p>
                      <p className="mt-px text-[12px] leading-[18px] text-qr-muted">{date(review.createdAt)}</p>
                    </div>
                    <div className="flex shrink-0 gap-0.5" role="img" aria-label={`${review.rating} ${t('из 5')}`}>
                      {[1, 2, 3, 4, 5].map((value) => (
                        <IconStar key={value} size={20} filled={value <= review.rating} className={value <= review.rating ? 'text-[#ffbe12]' : 'text-qr-line'} />
                      ))}
                    </div>
                  </div>
                  <p className="mt-2 whitespace-pre-line break-words text-[15px] leading-[22px]">{review.text}</p>
                </article>
              ))
            )}
          </div>
        </div>

        {onLeave && (
          <div className="-mt-1.5 shrink-0 bg-qr-surface px-3 pb-[max(14px,env(safe-area-inset-bottom))] pt-2.5">
            <AccentButton onClick={onLeave} className="w-full">
              {t('Оставить отзыв')}
            </AccentButton>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
