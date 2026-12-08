import { useEffect, useState } from 'react';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { apiError } from '@/lib/api';
import { useT } from '@/lib/i18n';
import { useOrderPackaging, useUpdateOrderPackaging } from './api';
import { PackagingSteppers, stepCount } from './PackagingModal';

/**
 * «Упаковка заказа»: то, что кладут на весь заказ, а не на блюдо, — например, внешний пакет доставки.
 * По умолчанию для доставки и самовывоза — упаковки «на каждый заказ» из карточек; кассир может изменить.
 * Фольга и контейнеры на блюда списываются отдельно — по техкартам и кнопке «Упаковать».
 */
export function OrderPackagingRow({ orderId, disabled }: { orderId: string; disabled?: boolean }) {
  const t = useT();
  const query = useOrderPackaging(orderId);
  const update = useUpdateOrderPackaging();
  const [open, setOpen] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!open || !query.data) return;
    setCounts(Object.fromEntries(query.data.selected.map(({ ingredientId, quantity }) => [ingredientId, quantity])));
  }, [open, query.data]);

  const data = query.data;
  if (!data?.options.length) return null;
  const names = new Map(data.options.map((option) => [option.id, option]));
  const summary = data.selected.length
    ? data.selected.map(({ ingredientId, quantity }) => `${names.get(ingredientId)?.name ?? '—'} × ${quantity}`).join(', ')
    : t('Без упаковки');
  const chosen = data.options.flatMap(({ id }) => (counts[id] ?? 0) > 0 ? [{ ingredientId: id, quantity: counts[id] }] : []);
  const save = (packaging: typeof chosen | null) => update.mutate({ orderId, packaging }, { onSuccess: () => setOpen(false) });

  return (
    <>
      <button type="button" disabled={disabled} onClick={() => { update.reset(); setOpen(true); }}
        className="mb-2 flex w-full items-center gap-2 rounded-lg border border-border px-3 py-2 text-left text-sm disabled:opacity-60">
        <span className="shrink-0 text-text-secondary">{t('Упаковка заказа')}</span>
        <span className="min-w-0 flex-1 truncate text-right text-text-primary">{summary}</span>
        <span className="shrink-0 text-primary">{t('Изменить')}</span>
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={t('Упаковка заказа')} panelClassName="max-w-md"
        footer={<div className="flex gap-2">
          {!data.auto && <button type="button" className="btn-secondary btn-lg flex-1" disabled={update.isPending}
            onClick={() => save(null)}>{t('По умолчанию')}</button>}
          <button type="button" className="btn-primary btn-lg flex-1 font-semibold" disabled={update.isPending}
            onClick={() => save(chosen)}>{update.isPending ? <Spinner /> : t('Сохранить')}</button>
        </div>}>
        <div className="space-y-3">
          <p className="text-sm text-text-secondary">
            {t('На весь заказ, например пакет для доставки. Фольга и контейнеры на блюда списываются по техкартам и кнопке «Упаковать».')}
          </p>
          <PackagingSteppers options={data.options} counts={counts} disabled={update.isPending}
            onChange={(id, delta) => setCounts((current) => stepCount(current, id, delta))} />
          {update.isError && <p role="alert" className="text-sm text-danger">{apiError(update.error)}</p>}
          <p className="text-xs text-text-muted">{t('Выбранные упаковки спишутся со склада.')}</p>
        </div>
      </Modal>
    </>
  );
}
