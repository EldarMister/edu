import { ReportPeriodFilter, type PeriodPreset } from './warehouse/ReportPeriodFilter';
import { warehouseDay, warehousePeriodRange } from './warehouse/warehouse-period';
import { useState } from 'react';
import { Select } from '@/components/Select';
import { WorkspacePending } from '../components/WorkspacePending';
import { timeHM } from '@/lib/format';
import { useT } from '@/lib/i18n';
import { useAuditLogs, useAuditFilters, type AuditLogEntry } from '../api';

/** Человекочитаемые названия типов действий. */
const ACTION_LABELS: Record<string, string> = {
  ORDER_CREATED: 'Создание заказа',
  ORDER_CANCELLED: 'Отмена заказа',
  ORDER_UPDATED: 'Изменение заказа',
  ORDER_PAID: 'Оплата',
  ORDER_REFUND: 'Возврат оплаты',
  ORDER_PAYMENT_METHOD_CHANGED: 'Смена способа оплаты',
  ORDER_ITEM_ADDED: 'Добавление блюда',
  ORDER_ITEM_REMOVED: 'Удаление блюда',
  ORDER_ITEM_QUANTITY_CHANGED: 'Изменение количества',
  ORDER_ITEMS_MOVED: 'Перенос блюд на другой стол',
  TABLE_CREATED: 'Добавление стола',
  TABLE_UPDATED: 'Изменение стола',
  TABLE_CLOSED: 'Закрытие стола',
  TABLE_MOVED: 'Перенос стола',
  TABLE_TRANSFERRED: 'Передача стола',
  MENU_ITEM_CREATED: 'Добавление блюда (меню)',
  MENU_ITEM_UPDATED: 'Изменение меню',
  MENU_ITEM_DELETED: 'Удаление блюда (меню)',
  MENU_ITEM_PRICE_CHANGED: 'Изменение цены',
  CATEGORY_CREATED: 'Добавление категории',
  CATEGORY_UPDATED: 'Изменение категории',
  CATEGORY_DELETED: 'Удаление категории',
  CATEGORY_RESTORED: 'Восстановление категории',
  WAREHOUSE_WRITEOFF_EDITED: 'Редактирование проведённого списания',
  WAREHOUSE_WRITEOFF_DELETED: 'Удаление списания',
  WAREHOUSE_WRITEOFF_RESTORED: 'Восстановление списания',
  STAFF_CREATED: 'Добавление сотрудника',
  STAFF_UPDATED: 'Изменение сотрудника',
  STAFF_DELETED: 'Удаление сотрудника',
  STAFF_SHIFT_CHANGED: 'Изменение рабочей смены',
  POSITION_CREATED: 'Добавление должности',
  POSITION_UPDATED: 'Изменение должности',
  POSITION_DELETED: 'Удаление должности',
  FINANCE_TRANSACTION_UPDATED: 'Изменение транзакции',
  FINANCE_ACCOUNT_ARCHIVED: 'Счёт перемещён в корзину',
  FINANCE_ACCOUNT_RESTORED: 'Счёт восстановлен',
  SALARY_ACCRUAL_UPDATED: 'Исправление начисления зарплаты',
  SALARY_ACCRUAL_CANCELLED: 'Отмена начисления зарплаты',
  SALARY_PAYMENT_REVERSED: 'Отмена выплаты зарплаты',
  SETTINGS_UPDATED: 'Изменение настроек',
  PROMOTION_UPDATED: 'Изменение скидок и акций',
  LOYALTY_UPDATED: 'Изменение клиентов и лояльности',
};

const ENTITY_LABELS: Record<string, string> = {
  ORDER: 'Заказ',
  TABLE: 'Стол',
  MENU_ITEM: 'Позиция меню',
  CATEGORY: 'Категория',
  STAFF: 'Сотрудник',
  STAFF_SHIFT: 'Рабочая смена',
  POSITION: 'Должность',
  SETTINGS: 'Настройки',
  PROMOTION: 'Акция',
  LOYALTY: 'Лояльность',
  FINANCE_TRANSACTION: 'Транзакция',
  FINANCE_ACCOUNT: 'Счёт',
  SALARY_ACCRUAL: 'Начисление зарплаты',
  WAREHOUSE_DOCUMENT: 'Складской документ',
};

/** Подписи для полей подробностей; неизвестные ключи показываются как есть. */
const FIELD_LABELS: Record<string, string> = {
  amount: 'Сумма', finalAmount: 'Итог заказа', method: 'Способ оплаты', reason: 'Причина', tableNumber: 'Стол',
  itemsCount: 'Позиций', source: 'Источник', dishName: 'Блюдо', variantName: 'Вариант', price: 'Цена', name: 'Название',
  quantity: 'Количество', seats: 'Мест', number: 'Номер', isActive: 'Активен', role: 'Роль', phone: 'Телефон',
  passwordChanged: 'Пароль изменён', historyRetained: 'История сохранена', hadOrderHistory: 'Была история заказов',
  cashHanded: 'Сдано наличных', date: 'Дата', previous: 'Было', revision: 'Ревизия', strategy: 'Способ',
  dishes: 'Блюда', moved: 'Перенесено', children: 'Подкатегории', transferred: 'Передано', items: 'Позиции',
  status: 'Статус', comment: 'Комментарий', note: 'Комментарий', description: 'Описание', categoryId: 'Категория',
};

const VALUE_LABELS: Record<string, string> = {
  cash: 'Наличные', card: 'Карта', qr: 'QR-код', mixed: 'Смешанная', waiter: 'Официант', delivery: 'Доставка',
  pickup: 'Самовывоз', food_cost: 'Фудкост', delete: 'Удалить', move: 'Перенести',
  OWNER: 'Владелец', ADMIN: 'Администратор', WAITER: 'Официант', KITCHEN: 'Кухня', BAR: 'Бар',
};

/** Цветовой тон по типу действия (важные/деструктивные — красным). */
function actionTone(action: string): string {
  if (action.includes('CANCELLED') || action.includes('DELETED') || action.includes('REMOVED')) {
    return 'bg-danger/10 text-danger';
  }
  if (action.includes('PAID')) return 'bg-success/10 text-success';
  if (action.includes('PRICE') || action.includes('TRANSFERRED') || action.includes('MOVED')) {
    return 'bg-warning/10 text-warning';
  }
  if (action.includes('CREATED')) return 'bg-primary/10 text-primary';
  return 'bg-background text-text-secondary';
}

const ROLE_LABELS: Record<string, string> = {
  OWNER: 'Владелец',
  ADMIN: 'Администратор',
  WAITER: 'Официант',
  KITCHEN: 'Кухня',
  BAR: 'Бар',
};

export function AuditPage() {
  const tr = useT();
  const today = warehouseDay();
  const [period, setPeriod] = useState<PeriodPreset>('all');
  const [range, setRange] = useState({ from: '', to: '' });
  const { dateFrom: from = '', dateTo: to = '' } = warehousePeriodRange(period, today, range.from, range.to);
  const [userId, setUserId] = useState('');
  const [actionType, setActionType] = useState('');
  const [page, setPage] = useState(1);

  const filtersQ = useAuditFilters();
  const logsQ = useAuditLogs({ from, to, userId, actionType, page });
  const data = logsQ.data;

  function resetTo1<T>(setter: (v: T) => void) {
    return (v: T) => {
      setter(v);
      setPage(1);
    };
  }

  function clearFilters() {
    setPeriod('all');
    setRange({ from: '', to: '' });
    setUserId('');
    setActionType('');
    setPage(1);
  }

  const hasFilters = !!(from || to || userId || actionType);

  return (
    <div className="space-y-4">
      {/* Фильтры */}
      <div className="card flex flex-col gap-3 p-4 sm:flex-row sm:flex-wrap sm:items-end">
        <Field label={tr('Период')}>
          <ReportPeriodFilter preset={period} today={today} label={tr('Период журнала')} range={{ dateFrom: from, dateTo: to }}
            onPreset={resetTo1(setPeriod)} onRange={(start, end) => {
              setRange({ from: start, to: end });
              setPeriod('custom');
              setPage(1);
            }} />
        </Field>
        <Field label={tr('Сотрудник')}>
          <Select ariaLabel={tr('Сотрудник')} className="h-9 w-full rounded-lg text-sm sm:w-56" searchable value={userId}
            onChange={resetTo1(setUserId)}
            options={[{ value: '', label: tr('Все сотрудники') },
              ...(filtersQ.data?.users ?? []).map((u) => ({ value: u.id, label: u.name }))]} />
        </Field>
        <Field label={tr('Тип действия')}>
          <Select ariaLabel={tr('Тип действия')} className="h-9 w-full rounded-lg text-sm sm:w-72" searchable value={actionType}
            onChange={resetTo1(setActionType)}
            options={[{ value: '', label: tr('Все действия') },
              ...(filtersQ.data?.actionTypes ?? []).map((a) => ({ value: a, label: tr(ACTION_LABELS[a] ?? a) }))]} />
        </Field>
        {hasFilters && (
          <button className="btn-secondary btn-md h-9 rounded-lg" onClick={clearFilters}>
            {tr('Сбросить')}
          </button>
        )}
      </div>

      {/* Список */}
      <div className="card overflow-hidden">
        {logsQ.isLoading ? (
          <WorkspacePending />
        ) : !data || data.items.length === 0 ? (
          <p className="py-12 text-center text-text-muted">{tr('Записей не найдено')}</p>
        ) : (
          <>
            <ul className="workspace-enter divide-y divide-border">
              {data.items.map((log) => (
                <AuditRow key={log.id} log={log} />
              ))}
            </ul>
            <div className="flex items-center justify-between border-t border-border px-4 py-3 text-sm">
              <span className="text-text-muted">
                {tr('Всего')}: {data.total} · {data.page} / {data.pages}
              </span>
              <div className="flex gap-2">
                <button
                  className="btn-secondary btn-md"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  {tr('Назад')}
                </button>
                <button
                  className="btn-secondary btn-md"
                  disabled={page >= data.pages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  {tr('Вперёд')}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

function formatValue(value: unknown, key?: string): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Да' : 'Нет';
  if (typeof value === 'number') {
    return ['amount', 'finalAmount', 'price', 'cashHanded', 'previous'].includes(key ?? '')
      ? `${value.toLocaleString('ru-RU')} с` : value.toLocaleString('ru-RU');
  }
  if (typeof value === 'string') {
    if (VALUE_LABELS[value]) return VALUE_LABELS[value];
    if (/^\d{4}-\d{2}-\d{2}T/.test(value)) return new Date(value).toLocaleString('ru-RU', { timeZone: 'Asia/Bishkek' });
    return value;
  }
  if (Array.isArray(value)) {
    if (value.every((entry) => typeof entry !== 'object' || entry === null)) return value.map((entry) => formatValue(entry)).join(', ');
    return `${value.length} шт.`;
  }
  if (isRecord(value)) {
    return Object.entries(value).map(([k, v]) => `${FIELD_LABELS[k] ?? k}: ${formatValue(v, k)}`).join(', ');
  }
  return String(value);
}

// Technical identifiers are noise in a journal meant for people.
const hiddenKey = (key: string) => /(^id$|Id$|Ids$|^cafeId$|^updatedAt$|^createdAt$)/.test(key);

/** Поля, которые изменились: было → стало. */
function changesOf(oldValue: unknown, newValue: unknown) {
  if (!isRecord(oldValue) && !isRecord(newValue)) {
    if (oldValue === undefined && newValue === undefined) return [];
    if (oldValue === null && newValue === null) return [];
    return [{ key: 'value', label: 'Значение', from: formatValue(oldValue), to: formatValue(newValue) }];
  }
  const before = isRecord(oldValue) ? oldValue : {};
  const after = isRecord(newValue) ? newValue : {};
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => !hiddenKey(key) && JSON.stringify(before[key]) !== JSON.stringify(after[key]))
    .map((key) => ({ key, label: FIELD_LABELS[key] ?? key, from: formatValue(before[key], key), to: formatValue(after[key], key) }));
}

function AuditRow({ log }: { log: AuditLogEntry }) {
  const tr = useT();
  const [open, setOpen] = useState(false);
  const date = new Date(log.createdAt);
  const amount = typeof log.metadata?.amount === 'number' ? (log.metadata.amount as number) : null;
  const changes = changesOf(log.oldValue, log.newValue);
  const details = Object.entries(log.metadata ?? {}).filter(([key, value]) => !hiddenKey(key) && value !== null && value !== undefined && value !== '');

  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)}
        className="flex w-full flex-col gap-1.5 p-4 text-left transition-colors hover:bg-background/60 sm:flex-row sm:items-start sm:gap-4">
        <div className="shrink-0 text-sm text-text-muted sm:w-32">
          <div>{date.toLocaleDateString('ru-RU')}</div>
          <div className="font-medium text-text-secondary">{timeHM(log.createdAt)}</div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${actionTone(log.actionType)}`}>
              {tr(ACTION_LABELS[log.actionType] ?? log.actionType)}
            </span>
            <span className="text-sm font-medium text-text-primary">{log.userName ?? '—'}</span>
            {log.userRole && (
              <span className="text-xs text-text-muted">
                {tr(ROLE_LABELS[log.userRole] ?? log.userRole)}
              </span>
            )}
            {changes.length > 0 && <span className="rounded-md bg-background px-1.5 py-0.5 text-[11px] text-text-muted">
              {tr('Изменено полей')}: {changes.length}
            </span>}
          </div>
          <p className="mt-1 text-sm text-text-secondary">{log.description ?? '—'}</p>
        </div>
        <div className="flex shrink-0 items-center gap-3 sm:w-36 sm:justify-end">
          {amount !== null && <span className="text-sm font-semibold text-text-primary">{amount.toLocaleString('ru-RU')} с</span>}
          <svg className={`h-4 w-4 text-text-muted transition-transform duration-200 ${open ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="none"
            stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
        </div>
      </button>
      {open && <div className="workspace-enter mx-4 mb-4 grid gap-3 rounded-xl border border-border bg-background/50 p-3 text-sm sm:ml-40">
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
          <dt className="text-text-muted">{tr('Время')}</dt>
          <dd>{date.toLocaleString('ru-RU', { timeZone: 'Asia/Bishkek', dateStyle: 'long', timeStyle: 'medium' })}</dd>
          <dt className="text-text-muted">{tr('Объект')}</dt>
          <dd>{tr(ENTITY_LABELS[log.entityType] ?? log.entityType)}</dd>
        </dl>
        {changes.length > 0 && <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-text-muted">{tr('Что изменилось')}</p>
          <ul className="grid gap-1">
            {changes.map((change) => <li key={change.key} className="grid gap-x-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
              <span className="text-text-muted">{tr(change.label)}</span>
              <span className="min-w-0 break-words">
                <span className="text-danger line-through decoration-danger/50">{change.from}</span>
                <span className="mx-1.5 text-text-muted">→</span>
                <span className="font-medium text-success">{change.to}</span>
              </span>
            </li>)}
          </ul>
        </div>}
        {details.length > 0 && <div>
          <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-text-muted">{tr('Подробности')}</p>
          <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[10rem_minmax(0,1fr)]">
            {details.map(([key, value]) => <div key={key} className="contents">
              <dt className="text-text-muted">{tr(FIELD_LABELS[key] ?? key)}</dt>
              <dd className="min-w-0 break-words">{formatValue(value, key)}</dd>
            </div>)}
          </dl>
        </div>}
        {!changes.length && !details.length && <p className="text-text-muted">{tr('Дополнительных данных нет')}</p>}
      </div>}
    </li>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1 text-xs text-text-muted">
      {label}
      {children}
    </div>
  );
}
