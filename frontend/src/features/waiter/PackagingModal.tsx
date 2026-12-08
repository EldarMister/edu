import { useEffect, useState } from 'react';
import { Modal } from '@/components/Modal';
import { Spinner } from '@/components/Spinner';
import { apiError } from '@/lib/api';
import { money, orderItemDisplayName } from '@/lib/format';
import { useT } from '@/lib/i18n';
import type { Order } from '@/types';
import { useItemsPackaging, type PackagingChoice } from './api';

type Item = Order['items'][number];
type Option = { id: string; name: string; unit: string };

/** Список упаковок со счётчиками −/+ (блюдо и заказ целиком). */
export function PackagingSteppers({ options, counts, disabled, onChange }: {
  options: Option[];
  counts: Record<string, number>;
  disabled?: boolean;
  onChange: (id: string, delta: number) => void;
}) {
  const t = useT();
  return (
    <div className="space-y-2" role="list" aria-label={t('Упаковки')}>
      {options.map((option) => {
        const count = counts[option.id] ?? 0;
        return (
          <div key={option.id} role="listitem"
            className={`flex items-center gap-3 rounded-xl border px-3 py-2 transition-colors ${count > 0 ? 'border-primary bg-primary/5' : 'border-border'}`}>
            <span className="min-w-0 flex-1 truncate text-[15px] text-text-primary">{option.name}</span>
            <button type="button" aria-label={`${t('Убрать')}: ${option.name}`} disabled={count <= 0 || disabled}
              className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border text-lg text-text-secondary disabled:opacity-40"
              onClick={() => onChange(option.id, -1)}>−</button>
            <span className="w-14 shrink-0 text-center text-[15px] font-medium tabular-nums text-text-primary">
              {count} <span className="text-xs font-normal text-text-muted">{option.unit}</span>
            </span>
            <button type="button" aria-label={`${t('Добавить')}: ${option.name}`} disabled={disabled}
              className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border text-lg text-primary"
              onClick={() => onChange(option.id, 1)}>+</button>
          </div>
        );
      })}
    </div>
  );
}

/** Целые штуки: упаковку не делят. */
export function stepCount(current: Record<string, number>, id: string, delta: number) {
  return { ...current, [id]: Math.max(0, Math.round((current[id] ?? 0) + delta)) };
}

/**
 * «Упаковать»: официант выбирает одну или несколько упаковок (разные размеры контейнеров, пакеты, коробки)
 * и их количество. Предзаполнено прежним выбором или упаковками из техкарт. Выбранное списывается со склада.
 * Несколько блюд — в одну упаковку: выбранное спишется один раз на все отмеченные блюда.
 */
export function PackagingModal({ orderId, items, submitting, onClose, onSubmit }: {
  orderId: string;
  items: Item[];
  submitting: boolean;
  onClose: () => void;
  onSubmit: (items: Item[], patch: { packed: boolean; packaging?: PackagingChoice[] }) => void;
}) {
  const t = useT();
  const query = useItemsPackaging(orderId, items.map((item) => item.id));
  const [counts, setCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    if (!query.data) return;
    setCounts(Object.fromEntries(query.data.selected.map(({ ingredientId, quantity }) => [ingredientId, quantity])));
  }, [query.data]);

  const options = query.data?.options ?? [];
  const chosen = options.flatMap(({ id }) => (counts[id] ?? 0) > 0 ? [{ ingredientId: id, quantity: counts[id] }] : []);
  const change = (id: string, delta: number) => setCounts((current) => stepCount(current, id, delta));
  const anyPacked = items.some((item) => item.packed);
  const allPacked = items.length > 0 && items.every((item) => item.packed);

  return (
    <Modal open={items.length > 0} onClose={onClose} title={t(items.length > 1 ? 'Упаковать вместе' : 'Упаковать')} panelClassName="max-w-md"
      footer={items.length > 0 && <div className="flex gap-2">
        {anyPacked && <button type="button" className="btn-secondary btn-lg flex-1" disabled={submitting}
          onClick={() => onSubmit(items, { packed: false })}>
          {t('Снять упаковку')}
        </button>}
        <button type="button" className="btn-primary btn-lg flex-1 font-semibold" disabled={submitting || query.isPending}
          onClick={() => onSubmit(items, { packed: true, packaging: chosen })}>
          {submitting ? <Spinner /> : t(allPacked ? 'Сохранить' : 'Упаковать')}
        </button>
      </div>}>
      {items.length > 0 && <div className="space-y-3">
        <div className="space-y-1 rounded-xl border border-border bg-background px-3 py-2">
          {items.map((item) => <p key={item.id} className="flex justify-between gap-3 text-sm">
            <span className="min-w-0 truncate font-medium text-text-primary">{orderItemDisplayName(item)}</span>
            <span className="shrink-0 text-text-muted">×{item.quantity} · {money(item.finalPrice)}</span>
          </p>)}
        </div>
        {query.isPending ? <div className="flex justify-center py-6"><Spinner /></div>
          : query.isError ? <p role="alert" className="text-sm text-danger">{apiError(query.error)}</p>
            : !options.length ? <p className="rounded-xl bg-background px-3 py-3 text-sm text-text-secondary">
              {t('Упаковки не заведены. Добавьте их в админке: Меню → Упаковки. Блюдо будет отмечено упакованным без списания.')}
            </p>
              : <div className="space-y-2">
                <PackagingSteppers options={options} counts={counts} disabled={submitting} onChange={change} />
                <p className="text-xs text-text-muted">{t(items.length > 1
                  ? 'Блюда упакуются вместе: выбранные упаковки спишутся со склада один раз.'
                  : 'Выбранные упаковки спишутся со склада.')}</p>
              </div>}
      </div>}
    </Modal>
  );
}
