import { useState } from 'react';
import { Modal } from '@/components/Modal';
import { Toggle } from '@/components/Toggle';
import { SettingsGate } from '@/features/settings/SettingsLayout';
import { useT } from '@/lib/i18n';
import { useDeleteQrReview, useQrAdminSettings, useQrReviews, useUpdateQrSettings, type QrReview } from './api';
import { useQrEditable, useQrNotify } from './useQrSettingsDraft';

function Stars({ rating, size = 16 }: { rating: number; size?: number }) {
  return (
    <span className="qr-stars" role="img" aria-label={`${rating} / 5`}>
      {[1, 2, 3, 4, 5].map((value) => (
        <svg key={value} width={size} height={size} viewBox="0 0 24 24" fill="currentColor" data-off={value > Math.round(rating)} aria-hidden>
          <path d="m12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8L12 2.8Z" />
        </svg>
      ))}
    </span>
  );
}

const reviewDate = (value: string) =>
  new Date(value).toLocaleString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** «Отзывы»: включить сбор отзывов на странице гостя и читать их здесь. */
export function QrReviewsPage() {
  const t = useT();
  const editable = useQrEditable();
  const settings = useQrAdminSettings();
  const update = useUpdateQrSettings();
  const reviews = useQrReviews();
  const remove = useDeleteQrReview();
  const notify = useQrNotify();
  const [pending, setPending] = useState<QrReview | null>(null);

  return (
    <SettingsGate query={settings}>
      {() => {
        const enabled = settings.data?.reviewsEnabled ?? false;
        const data = reviews.data;
        return (
          <div className="space-y-5">
            <div className="flex max-w-[903px] items-start gap-3">
              <Toggle
                checked={enabled}
                disabled={!editable || update.isPending}
                ariaLabel={t('Собирать отзывы')}
                onChange={(reviewsEnabled) => update.mutate({ reviewsEnabled }, { onError: notify.error })}
              />
              <div className="min-w-0 text-sm leading-5">
                <p className="font-medium">{t('Собирать отзывы')}</p>
                <p className="text-text-muted">
                  {t('Гость может поставить оценку и написать отзыв со страницы меню. Отзывы видите только вы — они нигде не публикуются.')}
                </p>
              </div>
            </div>

            {reviews.isPending ? null : !data || data.total === 0 ? (
              <p className="qr-empty">
                <b>{t('Отзывов пока нет')}</b>
                {t(enabled ? 'Они появятся здесь, как только гости начнут их оставлять.' : 'Включите сбор отзывов, чтобы гости могли их оставлять.')}
              </p>
            ) : (
              <>
                <div className="qr-reviews-summary">
                  <div>
                    <div className="qr-reviews-score">{data.average.toFixed(1).replace('.', ',')}</div>
                    <Stars rating={data.average} size={18} />
                    <div className="mt-1 text-sm text-text-muted">{`${t('Отзывов')}: ${data.total}`}</div>
                  </div>
                  <div className="qr-rating-bars">
                    {[5, 4, 3, 2, 1].map((value) => {
                      const amount = data.counts[value - 1] ?? 0;
                      return (
                        <div key={value}>
                          <span>{value}</span>
                          <i><b style={{ width: `${(amount / data.total) * 100}%` }} /></i>
                          <span>{amount}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div>
                  {data.items.map((review) => (
                    <article key={review.id} className="qr-review">
                      <div className="qr-review-head">
                        <Stars rating={review.rating} />
                        <span className="font-medium">{review.authorName || t('Гость')}</span>
                        <span className="qr-review-meta">
                          {[review.tableNumber != null ? `${t('Стол')} ${review.tableNumber}` : null, reviewDate(review.createdAt)].filter(Boolean).join(' · ')}
                        </span>
                        {editable && (
                          <button type="button" className="settings-link ml-auto text-sm text-danger" onClick={() => setPending(review)}>
                            {t('Удалить')}
                          </button>
                        )}
                      </div>
                      {review.text && <p className="qr-review-text">{review.text}</p>}
                    </article>
                  ))}
                </div>
              </>
            )}

            <Modal open={!!pending} onClose={() => setPending(null)} title={t('Удалить отзыв?')}>
              <p className="text-sm text-text-secondary">{t('Отзыв исчезнет из списка и перестанет учитываться в средней оценке. Вернуть его нельзя.')}</p>
              <div className="mt-5 grid grid-cols-2 gap-3">
                <button type="button" className="btn-secondary btn-md" onClick={() => setPending(null)}>{t('Отмена')}</button>
                <button
                  type="button"
                  className="btn-danger btn-md"
                  disabled={remove.isPending}
                  onClick={() => pending && remove.mutate(pending.id, { onError: notify.error, onSettled: () => setPending(null) })}
                >
                  {t('Удалить')}
                </button>
              </div>
            </Modal>
          </div>
        );
      }}
    </SettingsGate>
  );
}
