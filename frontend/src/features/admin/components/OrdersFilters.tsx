import { useRef, useState, type ReactNode } from 'react';
import type { SelectOption } from '@/components/Select';
import { useT } from '@/lib/i18n';
import { ColumnPopover } from './ColumnPopover';
import { IconCheck, IconSliders, IconX } from './icons';
import './orders-filter-panel.css';
import { ORDER_TYPES } from '@/features/waiter/OrderFulfillmentFields';

export type OrderSort = 'default' | 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';

const STATUS_OPTIONS = [
  { value: 'all', label: 'Все статусы' },
  { value: 'paid', label: 'Оплачен' },
  { value: 'active', label: 'Не оплачен' },
  { value: 'cancelled', label: 'Отменён' },
];

const PAYMENT_OPTIONS = [
  { value: '', label: 'Все способы оплаты' },
  { value: 'cash', label: 'Наличные' },
  { value: 'qr', label: 'QR' },
  { value: 'mixed', label: 'Смешанная' },
  { value: 'card', label: 'Карта' },
];

const COMMENT_OPTIONS = [
  { value: '', label: 'Комментарии' },
  { value: 'with', label: 'С комментарием' },
  { value: 'without', label: 'Без комментария' },
];

export function normalizeOrderPaymentMethod(value: string) {
  return PAYMENT_OPTIONS.some((option) => option.value === value) ? value : '';
}

const SORT_OPTIONS: { value: OrderSort; label: string }[] = [
  { value: 'default', label: 'По умолчанию' },
  { value: 'date_desc', label: 'Дата: новые → старые' },
  { value: 'date_asc', label: 'Дата: старые → новые' },
  { value: 'amount_desc', label: 'Сумма: больше → меньше' },
  { value: 'amount_asc', label: 'Сумма: меньше → больше' },
];

export type OrderFilter = 'period' | 'status' | 'type' | 'payment' | 'waiter' | 'source' | 'comments' | 'sort';

const PANEL_FILTERS: OrderFilter[] = ['status', 'type', 'payment', 'waiter', 'source', 'comments', 'sort'];

type Props = {
  scope: 'admin' | 'terminal';
  periodFilter: ReactNode;
  periodActive: boolean;
  onClearFilters: (filters: OrderFilter[]) => void;
  orderType: string;
  onOrderTypeChange: (value: string) => void;
  tab: string;
  paymentMethod: string;
  waiterId: string;
  comments: string;
  waiterOptions: SelectOption[];
  sourceName: string;
  sourceOptions: SelectOption[];
  onSourceNameChange: (value: string) => void;
  sort: OrderSort;
  search: string;
  onTabChange: (value: string) => void;
  onPaymentMethodChange: (value: string) => void;
  onWaiterChange: (value: string) => void;
  onCommentsChange: (value: string) => void;
  onSortChange: (value: OrderSort) => void;
  onSearchChange: (value: string) => void;
};

type FilterGroup = { key: OrderFilter; label: string; value: string; options: SelectOption[]; onChange: (value: string) => void };

/**
 * The period stays beside the search: it needs its calendar. Every other filter is chosen in the panel itself:
 * a tap applies the value at once, without a separate list appearing in the toolbar first.
 */
export function OrdersFilters(props: Props) {
  const tr = useT();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const translated = (options: SelectOption[]) => options.map((option) => ({ ...option, label: tr(String(option.label)) }));
  const groups: FilterGroup[] = [
    { key: 'status', label: 'Статус заказа', value: props.tab, options: translated(STATUS_OPTIONS), onChange: props.onTabChange },
    { key: 'type', label: 'Тип заказа', value: props.orderType, onChange: props.onOrderTypeChange,
      options: [{ value: '', label: tr('Все типы заказов') }, ...translated([...ORDER_TYPES])] },
    { key: 'payment', label: 'Способ оплаты', value: props.paymentMethod, options: translated(PAYMENT_OPTIONS), onChange: props.onPaymentMethodChange },
    { key: 'waiter', label: 'Официант', value: props.waiterId, options: props.waiterOptions, onChange: props.onWaiterChange },
    { key: 'source', label: 'Название источника', value: props.sourceName, options: props.sourceOptions, onChange: props.onSourceNameChange },
    { key: 'comments', label: 'Комментарии к чекам', value: props.comments, onChange: props.onCommentsChange,
      options: translated([{ value: '', label: 'Все чеки' }, ...COMMENT_OPTIONS.slice(1)]) },
    { key: 'sort', label: 'Сортировка', value: props.sort, options: translated(SORT_OPTIONS), onChange: (value) => props.onSortChange(value as OrderSort) },
  ];
  const active = groups.filter(({ value, options }) => value !== options[0]?.value).length;
  const title = tr('Фильтры');
  return (
    <div className="orders-filters">
      <button type="button" className="filter-visibility-trigger orders-filter-trigger" title={title}
        aria-label={active ? `${title}: ${active}` : title} aria-haspopup="dialog" aria-expanded={anchor !== null}
        onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}>
        <IconSliders aria-hidden="true" />
        {active > 0 && <span className="orders-filter-count" aria-hidden="true">{active}</span>}
      </button>
      <div className="orders-period-filter">{props.periodFilter}</div>
      <OrdersSearchField value={props.search} onChange={props.onSearchChange} />
      {anchor && <ColumnPopover anchor={anchor} title={title} align="start" onClose={() => setAnchor(null)}
        onReset={active ? () => props.onClearFilters(PANEL_FILTERS) : undefined}>
        {groups.map((group) => <div key={group.key} role="radiogroup" aria-label={tr(group.label)} className="orders-filter-group">
          <p className="orders-filter-group-title">{tr(group.label)}</p>
          {group.options.map((option) => {
            const selected = option.value === group.value;
            return <button key={option.value} type="button" role="radio" aria-checked={selected}
              className="orders-filter-option" onClick={() => { if (!selected) group.onChange(option.value); }}>
              <span>{option.label}</span>
              {selected && <IconCheck className="h-4 w-4" aria-hidden="true" />}
            </button>;
          })}
        </div>)}
      </ColumnPopover>}
    </div>
  );
}

function OrdersSearchField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const tr = useT();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className={`orders-search-wrap${value ? ' has-value' : ''}`}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="10.8" cy="10.8" r="6.8" />
        <path d="m16 16 4.5 4.5" />
      </svg>
      <input ref={input} type="search" className="orders-filter-control orders-search-input" placeholder={tr('Номер чека, блюдо или сотрудник')}
        aria-label={tr('Поиск по заказам')} value={value} onChange={(event) => onChange(event.target.value)} />
      {value && <button type="button" className="orders-search-clear" aria-label={tr('Очистить поиск')} onClick={() => {
        onChange('');
        input.current?.focus();
      }}><IconX className="h-4 w-4" aria-hidden="true" /></button>}
    </div>
  );
}
