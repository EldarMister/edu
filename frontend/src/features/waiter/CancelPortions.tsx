import { money, orderItemDisplayName } from '@/lib/format';
import { useT } from '@/lib/i18n';
import type { Order } from '@/types';

type Item = Order['items'][number];
/** Блюдо и сколько его порций отменить. */
export type CancelLine = { item: Item; quantity: number };
type Counts = Record<string, number>;

/** Одно блюдо — отменяют по одной порции, пока не выбрано больше; несколько отмеченных — целиком. */
export function cancelLines(items: Item[], counts: Counts = {}): CancelLine[] {
  return items.map((item) => ({ item, quantity: Math.min(counts[item.id] ?? (items.length > 1 ? item.quantity : 1), item.quantity) }));
}

export const hasPortions = (lines: CancelLine[]) => lines.some(({ item }) => item.quantity > 1);

/** Для сервера: часть порций идёт с числом, которое видел сотрудник, — повтор запроса не отменит ещё одну. */
export const cancelledPart = ({ item, quantity }: CancelLine) => (quantity < item.quantity ? { quantity, expectedQuantity: item.quantity } : {});

/** «Отменить 1 из 3», «Отменить блюдо», «Отменить блюда». */
export function cancelLabel(lines: CancelLine[], t: (text: string) => string) {
  if (lines.length !== 1) return t('Отменить блюда');
  const [{ item, quantity }] = lines;
  return quantity < item.quantity ? portionsText(t('Отменить {count} из {total}'), lines[0]) : t('Отменить блюдо');
}

export const portionsText = (text: string, { item, quantity }: CancelLine) => text.replace('{count}', String(quantity)).replace('{total}', String(item.quantity));

/** «Сколько отменить?» — − N + у каждого блюда, которого в заказе несколько. */
export function CancelPortions({ lines, disabled, onChange }: { lines: CancelLine[]; disabled?: boolean; onChange: (counts: Counts) => void }) {
  const t = useT();
  const whole = lines.every(({ item, quantity }) => quantity === item.quantity);
  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-text-secondary">{t('Сколько отменить?')}</p>
        <button type="button" className="cancel-all -my-2 -mr-2 rounded-lg px-2 py-2 text-sm font-medium text-primary disabled:opacity-40" disabled={disabled || whole}
          onClick={() => onChange(Object.fromEntries(lines.map(({ item }) => [item.id, item.quantity])))}>{t('Все')}</button>
      </div>
      <ul className="space-y-2">
        {lines.map(({ item, quantity }) => {
          const name = orderItemDisplayName(item);
          return (
            <li key={item.id} className="packaging-row flex min-h-14 items-center gap-3 rounded-xl border border-border px-3 py-2">
              <span className="min-w-0 flex-1 text-left">
                <span className="block truncate text-[15px] font-medium text-text-primary">{name}</span>
                <span className="block text-sm text-text-muted">×{item.quantity} · {money(item.finalPrice)}</span>
              </span>
              {item.quantity > 1 && <>
                <button type="button" aria-label={`${t('Меньше')}: ${name}`} disabled={disabled || quantity <= 1}
                  className="packaging-step flex size-10 shrink-0 items-center justify-center rounded-lg border border-border text-lg text-text-secondary disabled:opacity-40"
                  onClick={() => onChange({ [item.id]: quantity - 1 })}>−</button>
                <output aria-label={`${t('Количество')}: ${name}`} className="w-7 shrink-0 text-center text-[17px] font-semibold tabular-nums text-text-primary">{quantity}</output>
                <button type="button" aria-label={`${t('Больше')}: ${name}`} disabled={disabled || quantity >= item.quantity}
                  className="packaging-step packaging-step--add flex size-10 shrink-0 items-center justify-center rounded-lg border border-border text-lg text-primary disabled:opacity-40"
                  onClick={() => onChange({ [item.id]: quantity + 1 })}>+</button>
              </>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
