import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { DatePicker } from '@/components/DatePicker';
import { Select } from '@/components/Select';
import { IconTrash } from '../../components/icons';
import type { PurchasePayment, PurchasePaymentInput } from './api';
import { balanceMoney } from './balance-format';
import { inventoryLocalTime, inventoryTimeIso } from './inventory-time';
import { roundPurchaseMoney } from './purchase-form-values';

type PaymentAccount = { id: string; name: string };

export type PaymentRow = {
  key: string;
  original?: PurchasePayment;
  accountId: string;
  amount: string;
  date: string;
  time: string;
  startedAt?: string;
  dateValid: boolean;
};

export function recordedPaymentRows(payments: PurchasePayment[] = []): PaymentRow[] {
  return payments.filter(payment => !payment.reversedAt).map(payment => {
    const [date, time] = inventoryLocalTime(payment.occurredAt).split('T');
    return { key: payment.id, original: payment, accountId: payment.accountId,
      amount: String(payment.amount), date, time, dateValid: true };
  });
}

function paymentChanged(row: PaymentRow) {
  return !row.original || row.accountId !== row.original.accountId || Number(row.amount) !== row.original.amount ||
    !row.dateValid || `${row.date}T${row.time}` !== inventoryLocalTime(row.original.occurredAt);
}

export function paymentDraft(rows: PaymentRow[], initialRows: PaymentRow[]) {
  const changed = rows.filter(paymentChanged);
  const changedIds = new Set(changed.map(row => row.key));
  const unchangedIds = new Set(rows.filter(row => !changedIds.has(row.key)).map(row => row.key));
  const reversePayments = initialRows.filter(row => !unchangedIds.has(row.key)).map(row => row.key);
  const errors = new Map<string, string>();
  const payments: PurchasePaymentInput[] = [];
  for (const row of changed) {
    const amount = Number(row.amount);
    const local = `${row.date}T${row.time}`;
    const occurredAt = row.original && inventoryLocalTime(row.original.occurredAt) === local
      ? row.original.occurredAt : local === row.startedAt ? undefined : inventoryTimeIso(local);
    if (!row.accountId) errors.set(row.key, 'Выберите счёт.');
    else if (!Number.isFinite(amount) || amount <= 0 || Math.abs(amount - roundPurchaseMoney(amount)) > 1e-8)
      errors.set(row.key, 'Введите сумму больше нуля с точностью до сотых.');
    else if (!row.dateValid || !occurredAt && local !== row.startedAt || occurredAt && Date.parse(occurredAt) > Date.now())
      errors.set(row.key, 'Укажите дату и время оплаты не позже текущего.');
    else payments.push({ accountId: row.accountId, amount, occurredAt, note: row.original?.note ?? undefined });
  }
  const amountChange = roundPurchaseMoney(rows.reduce((sum, row) => {
    const amount = Number(row.amount);
    return sum + (Number.isFinite(amount) && amount > 0 ? roundPurchaseMoney(amount) : 0);
  }, 0) - initialRows.reduce((sum, row) => sum + Number(row.amount), 0));
  return { payments, reversePayments, errors, amountChange, dirty: changed.length > 0 || reversePayments.length > 0 };
}

export function PurchasePaymentFields({ rows, setRows, accounts, pending, loadError, onRetry, amountDue, disabled, editing, autoAdd, errors, validationError }: {
  rows: PaymentRow[];
  setRows: Dispatch<SetStateAction<PaymentRow[]>>;
  accounts: PaymentAccount[];
  pending: boolean;
  loadError: boolean;
  onRetry: () => void;
  amountDue: number | null | undefined;
  editing: boolean;
  disabled: boolean;
  autoAdd: boolean;
  errors?: ReadonlyMap<string, string>;
  validationError?: string;
}) {
  const autoAdded = useRef(false);
  const accountId = accounts[0]?.id;
  const remaining = amountDue ?? 0;
  const canAdd = editing && !!accountId && (remaining > 0 || !rows.length) && rows.filter(paymentChanged).length < 20;

  useEffect(() => {
    if (!autoAdd || autoAdded.current || !canAdd || !accountId || disabled) return;
    autoAdded.current = true;
    const row = newPaymentRow(accountId, remaining);
    setRows(current => [...current, row]);
  }, [autoAdd, canAdd, accountId, disabled, remaining, setRows]);

  function updateRow(key: string, patch: Partial<PaymentRow>) {
    setRows(current => current.map(row => row.key === key ? { ...row, ...patch } : row));
  }

  if (!rows.length && !editing) return <span className="poster-readonly">Без оплаты</span>;
  return <div className="supply-payment-fields">
    {!!rows.length && <table className="supply-payment-table" aria-label="Платежи поставки">
      <colgroup><col /><col /><col /><col /><col /></colgroup>
      <thead><tr>
        <th scope="col">Счёт</th><th scope="col">Дата оплаты</th><th scope="col">Время</th>
        <th scope="col">Сумма, с</th><th scope="col" aria-label="Действия" />
      </tr></thead>
      <tbody>{rows.map((row, index) => {
        const number = index + 1;
        const editable = editing && (!row.original || row.original.reversible);
        const locked = !editable || disabled;
        const options = accounts.map(account => ({ value: account.id, label: account.name }));
        if (row.original && !options.some(option => option.value === row.original?.accountId))
          options.push({ value: row.original.accountId, label: row.original.accountName });
        const error = errors?.get(row.key);
        return <tr key={row.key} aria-description={editable || !editing ? undefined : 'Платёж закрыт для изменений'}>
          <td>
            <span className="supply-payment-mobile-label">Счёт</span>
            <Select ariaLabel={`Счёт ${number}`} className="supply-payment-control" options={options}
              value={row.accountId} disabled={locked} onChange={value => updateRow(row.key, { accountId: value })} />
            {error && <p role="alert" className="mt-1 text-xs text-danger">{error}</p>}
          </td>
          <td>
            <span className="supply-payment-mobile-label">Дата оплаты</span>
            <DatePicker aria-label={`Дата оплаты ${number}`} className="input supply-payment-control"
              value={row.date} max={inventoryLocalTime().slice(0, 10)} required disabled={locked}
              onChange={date => updateRow(row.key, { date })}
              onValidityChange={locked ? undefined : valid => { if (row.dateValid !== valid) updateRow(row.key, { dateValid: valid }); }} />
          </td>
          <td>
            <span className="supply-payment-mobile-label">Время</span>
            <input type="text" inputMode="numeric" placeholder="ЧЧ:ММ" aria-label={`Время оплаты ${number}`}
              className="input supply-payment-control" value={row.time} disabled={locked}
              onChange={event => updateRow(row.key, { time: paymentClockText(event.currentTarget.value) })} />
          </td>
          <td>
            <span className="supply-payment-mobile-label">Сумма, с</span>
            <input type="number" step="0.01" min="0.01" inputMode="decimal" aria-label={`Сумма платежа ${number}`}
              className="input supply-payment-control" value={row.amount} disabled={locked}
              onChange={event => updateRow(row.key, { amount: event.currentTarget.value })} />
          </td>
          <td className="supply-payment-remove">
            {editable && <button type="button" className="supply-remove" disabled={disabled} aria-label={`Удалить платёж ${number}`}
              onClick={() => setRows(current => current.filter(entry => entry.key !== row.key))}>
              <IconTrash className="h-4 w-4" aria-hidden="true" />
            </button>}
          </td>
        </tr>;
      })}</tbody>
    </table>}
    {editing && canAdd && <div className={rows.length ? 'supply-payment-actions' : undefined}>
      <button type="button" className={rows.length ? 'supply-payment-link' : 'supply-payment-add'} disabled={disabled}
        onClick={() => {
          if (!accountId) return;
          const row = newPaymentRow(accountId, remaining);
          setRows(current => [...current, row]);
        }}>+ Добавить платёж</button>
      {!!rows.length && remaining > 0 && <span className="text-text-muted">К оплате: <strong className="text-text-primary">{balanceMoney(remaining)}</strong></span>}
    </div>}
    {editing && pending && <p role="status" className="text-xs text-text-muted">Загрузка счетов…</p>}
    {editing && loadError && <p role="alert" className="text-sm text-danger">Не удалось загрузить счета.{' '}
      <button type="button" className="text-primary" onClick={onRetry}>Повторить</button></p>}
    {editing && !pending && !loadError && !accounts.length && <p className="text-sm text-text-muted">Доступных счетов нет.</p>}
    {validationError && <p role="alert" className="mt-1 text-sm text-danger">{validationError}</p>}
  </div>;
}

function newPaymentRow(accountId: string, amount: number): PaymentRow {
  const startedAt = inventoryLocalTime();
  const [date, time] = startedAt.split('T');
  return { key: crypto.randomUUID(), accountId, amount: String(amount), date, time, dateValid: true, startedAt };
}

function paymentClockText(value: string) {
  const digits = value.replace(/\D/g, '').slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, 2)}:${digits.slice(2)}` : digits;
}
