import { useRef, useState, type ReactNode } from 'react';
import { Select, type SelectOption } from '@/components/Select';
import { useT } from '@/lib/i18n';
import { ColumnPopover } from './ColumnPopover';
import { IconCheck, IconSliders, IconX } from './icons';
import './filter-visibility.css';
import './orders-filter-panel.css';
import { ORDER_TYPES } from '@/features/waiter/OrderFulfillmentFields';

export type OrderSort = 'default' | 'date_desc' | 'date_asc' | 'amount_desc' | 'amount_asc';

const STATUS_OPTIONS = [
  { value: 'paid', label: 'Оплачен' },
  { value: 'active', label: 'Не оплачен' },
  { value: 'cancelled', label: 'Отменён' },
];

const PAYMENT_OPTIONS = [
  { value: 'cash', label: 'Наличные' },
  { value: 'qr', label: 'QR' },
  { value: 'mixed', label: 'Смешанная' },
  { value: 'card', label: 'Карта' },
];

const COMMENT_OPTIONS = [
  { value: 'with', label: 'С комментарием' },
  { value: 'without', label: 'Без комментария' },
];

/**
 * A filter kept in the address as a comma-separated list, in the order of its options.
 * Unknown values are dropped; choosing every option is the same as choosing none.
 */
function listOf(value: string, options: readonly { value: string }[]) {
  const picked = new Set(value.split(','));
  const values = options.map((option) => option.value).filter((option) => picked.has(option));
  return values.length === options.length ? [] : values;
}

export const orderStatuses = (value: string) => listOf(value, STATUS_OPTIONS);
export const orderTypes = (value: string) => listOf(value, ORDER_TYPES);
export const orderPaymentMethods = (value: string) => listOf(value, PAYMENT_OPTIONS);
export const orderComments = (value: string) => listOf(value, COMMENT_OPTIONS);

const SORT_OPTIONS: { value: OrderSort; label: string }[] = [
  { value: 'default', label: 'По умолчанию' },
  { value: 'date_desc', label: 'Дата: новые → старые' },
  { value: 'date_asc', label: 'Дата: старые → новые' },
  { value: 'amount_desc', label: 'Сумма: больше → меньше' },
  { value: 'amount_asc', label: 'Сумма: меньше → больше' },
];

export type OrderFilter = 'period' | 'status' | 'type' | 'payment' | 'waiter' | 'source' | 'comments' | 'sort';

type Props = {
  scope: 'admin' | 'terminal';
  receipts?: boolean;
  periodFilter: ReactNode;
  periodActive: boolean;
  onClearFilters: (filters: OrderFilter[]) => void;
  statuses: string[];
  orderTypes: string[];
  paymentMethods: string[];
  comments: string[];
  waiterIds: string[];
  /** Waiters who took orders, without an «all» entry. */
  waiterOptions: SelectOption[];
  sourceNames: string[];
  /** Order source names (named order sources), without an «all» entry. */
  sourceOptions: SelectOption[];
  onSourceNamesChange: (values: string[]) => void;
  sort: OrderSort;
  search: string;
  onStatusesChange: (values: string[]) => void;
  onOrderTypesChange: (values: string[]) => void;
  onPaymentMethodsChange: (values: string[]) => void;
  onCommentsChange: (values: string[]) => void;
  onWaiterIdsChange: (values: string[]) => void;
  onSortChange: (value: OrderSort) => void;
  onSearchChange: (value: string) => void;
};

type FilterGroup = { key: OrderFilter; label: string; allLabel: string; values: string[]; options: SelectOption[]; onChange: (values: string[]) => void };

/**
 * The period, the waiters and the sort order sit in the toolbar. Status, order type, payment, source name and comments are
 * chosen in the «Фильтры» panel, several values per group: a tap applies at once, «Все …» clears the group.
 */
export function OrdersFilters(props: Props) {
  const tr = useT();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const translated = (options: readonly SelectOption[]) => options.map((option) => ({ ...option, label: tr(String(option.label)) }));
  const filterGroups: FilterGroup[] = [
    { key: 'status', label: 'Статус заказа', allLabel: 'Все статусы', values: props.statuses, options: translated(STATUS_OPTIONS), onChange: props.onStatusesChange },
    { key: 'type', label: 'Тип заказа', allLabel: 'Все типы заказов', values: props.orderTypes, options: translated(ORDER_TYPES), onChange: props.onOrderTypesChange },
    { key: 'payment', label: 'Способ оплаты', allLabel: 'Все способы оплаты', values: props.paymentMethods, options: translated(PAYMENT_OPTIONS), onChange: props.onPaymentMethodsChange },
    { key: 'source', label: 'Название источника', allLabel: 'Все источники', values: props.sourceNames, options: props.sourceOptions, onChange: props.onSourceNamesChange },
    { key: 'comments', label: 'Комментарии к чекам', allLabel: 'Все чеки', values: props.comments, options: translated(COMMENT_OPTIONS), onChange: props.onCommentsChange },
  ];
  const groups = props.receipts ? filterGroups.filter(({ key }) => key !== 'status') : filterGroups;
  const active = groups.filter(({ values }) => values.length > 0).length;
  const title = tr('Фильтры');
  return (
    <div className="orders-filters">
      <button type="button" className="filter-visibility-trigger orders-filter-trigger" title={title}
        aria-label={active ? `${title}: ${active}` : title} aria-haspopup="dialog" aria-expanded={anchor !== null}
        onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}>
        <IconSliders aria-hidden="true" />
        {active > 0 && <span className="orders-filter-count" aria-hidden="true">{active}</span>}
      </button>
      {props.periodFilter && <div className="orders-period-filter">{props.periodFilter}</div>}
      <WaiterFilter values={props.waiterIds} options={props.waiterOptions} onChange={props.onWaiterIdsChange} />
      <Select className="orders-filter-control orders-sort-select" ariaLabel={tr('Сортировка')} value={props.sort}
        options={translated(SORT_OPTIONS)} onChange={(value) => props.onSortChange(value as OrderSort)} />
      <OrdersSearchField value={props.search} onChange={props.onSearchChange} receipts={props.receipts} />
      {anchor && <ColumnPopover anchor={anchor} title={title} align="start" onClose={() => setAnchor(null)}
        onReset={active ? () => props.onClearFilters(groups.map(({ key }) => key)) : undefined}>
        {groups.map((group) => <ChoiceGroup key={group.key} label={tr(group.label)} allLabel={tr(group.allLabel)}
          values={group.values} options={group.options} onChange={group.onChange} />)}
      </ColumnPopover>}
    </div>
  );
}

/** «Все …» first, then the values; any number of them may be ticked. */
function ChoiceGroup({ label, allLabel, values, options, onChange, showTitle = true }: {
  label: string; allLabel: string; values: string[]; options: SelectOption[]; onChange: (values: string[]) => void; showTitle?: boolean;
}) {
  const toggle = (value: string) => {
    const next = values.includes(value) ? values.filter((item) => item !== value) : [...values, value];
    const ordered = options.map((option) => option.value).filter((option) => next.includes(option));
    onChange(ordered.length === options.length ? [] : ordered);
  };
  return (
    <div role="group" aria-label={label} className="orders-filter-group">
      {showTitle && <p className="orders-filter-group-title">{label}</p>}
      <ChoiceOption label={allLabel} checked={values.length === 0} onClick={() => { if (values.length) onChange([]); }} />
      {options.map((option) => <ChoiceOption key={option.value} label={option.label}
        checked={values.includes(option.value)} onClick={() => toggle(option.value)} />)}
    </div>
  );
}

function ChoiceOption({ label, checked, onClick }: { label: string; checked: boolean; onClick: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} className="orders-filter-option" onClick={onClick}>
      <span>{label}</span>
      {checked && <IconCheck className="h-4 w-4" aria-hidden="true" />}
    </button>
  );
}

/** Waiters in the toolbar: several may be chosen at once. */
function WaiterFilter({ values, options, onChange }: { values: string[]; options: SelectOption[]; onChange: (values: string[]) => void }) {
  const tr = useT();
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const chosen = options.filter((option) => values.includes(option.value));
  const label = chosen.length === 0 ? tr('Все официанты')
    : chosen.length === 1 ? chosen[0].label : `${tr('Официанты')}: ${chosen.length}`;
  return (
    <>
      <button type="button" className={`orders-filter-control orders-waiter-trigger${anchor ? ' is-open' : ''}`}
        aria-label={`${tr('Официант')}: ${label}`} aria-haspopup="dialog" aria-expanded={anchor !== null}
        onClick={(event) => setAnchor(anchor ? null : event.currentTarget)}>
        <span>{label}</span>
        <span className="orders-trigger-caret" aria-hidden="true" />
      </button>
      {anchor && <ColumnPopover anchor={anchor} title={tr('Официанты')} align="start" onClose={() => setAnchor(null)}
        onReset={values.length ? () => onChange([]) : undefined}>
        <ChoiceGroup label={tr('Официанты')} allLabel={tr('Все официанты')} values={chosen.map((option) => option.value)}
          options={options} onChange={onChange} showTitle={false} />
      </ColumnPopover>}
    </>
  );
}

function OrdersSearchField({ value, onChange, receipts }: { value: string; onChange: (value: string) => void; receipts?: boolean }) {
  const tr = useT();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className={`orders-search-wrap${value ? ' has-value' : ''}`}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="10.8" cy="10.8" r="6.8" />
        <path d="m16 16 4.5 4.5" />
      </svg>
      <input ref={input} type="search" className="orders-filter-control orders-search-input" placeholder={tr('Номер чека, блюдо или сотрудник')}
        aria-label={tr(receipts ? 'Поиск по чекам' : 'Поиск по заказам')} value={value} onChange={(event) => onChange(event.target.value)} />
      {value && <button type="button" className="orders-search-clear" aria-label={tr('Очистить поиск')} onClick={() => {
        onChange('');
        input.current?.focus();
      }}><IconX className="h-4 w-4" aria-hidden="true" /></button>}
    </div>
  );
}
