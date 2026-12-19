import { money } from '@/lib/format';
import type {
  BillingInvoice, BillingPayer, BillingPayment, InvoiceStatus, Ownership, PlanState, ProductState,
} from './billing-api';

/** Тон метки статуса: info — синяя, как «Пробный период» у Poster. */
export type BillingTone = 'info' | 'success' | 'warning' | 'danger' | 'muted';

export const PLAN_STATE: Record<PlanState, { label: string; tone: BillingTone }> = {
  lifetime: { label: 'Лицензия навсегда', tone: 'success' },
  trial: { label: 'Пробный период', tone: 'info' },
  trial_ended: { label: 'Пробный период завершён', tone: 'warning' },
  active: { label: 'Активна', tone: 'success' },
  expired: { label: 'Не оплачена', tone: 'danger' },
  suspended: { label: 'Приостановлена', tone: 'danger' },
};

export const PRODUCT_STATE: Record<ProductState, { label: string; tone: BillingTone }> = {
  trial: { label: 'Пробный период', tone: 'info' },
  trial_ended: { label: 'Пробный период завершён', tone: 'warning' },
  active: { label: 'Активна', tone: 'success' },
  disabled: { label: 'Отключена', tone: 'muted' },
  not_connected: { label: 'Не подключена', tone: 'muted' },
  soon: { label: 'Скоро', tone: 'muted' },
};

export const OWNERSHIP_LABEL: Record<Ownership, string> = {
  subscription: 'Подписка',
  lifetime: 'Лицензия навсегда',
};

export function invoiceStatus(invoice: Pick<BillingInvoice, 'status' | 'overdue'>): { label: string; tone: BillingTone } {
  const map: Record<InvoiceStatus, { label: string; tone: BillingTone }> = {
    pending: invoice.overdue ? { label: 'Просрочен', tone: 'danger' } : { label: 'Ожидает оплаты', tone: 'warning' },
    paid: { label: 'Оплачен', tone: 'success' },
    cancelled: { label: 'Отменён', tone: 'muted' },
  };
  return map[invoice.status];
}

/** 12 декабря 2026 г. */
export function longDate(iso: string | null | undefined) {
  return iso ? new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';
}

/** 12.12.2026 */
export function shortDate(iso: string | null | undefined) {
  return iso ? new Date(iso).toLocaleDateString('ru-RU') : '—';
}

export function periodLabel(from: string, to: string) {
  return `${shortDate(from)} — ${shortDate(to)}`;
}

/** «Бесплатно» или «1 500 с/мес». */
export function monthlyPrice(price: string | null | undefined) {
  return !price || Number(price) <= 0 ? 'Бесплатно' : `${money(price)}/мес`;
}

export function monthsLabel(months: number) {
  const rest10 = months % 10;
  const rest100 = months % 100;
  const word = rest10 === 1 && rest100 !== 11 ? 'месяц'
    : rest10 >= 2 && rest10 <= 4 && (rest100 < 12 || rest100 > 14) ? 'месяца' : 'месяцев';
  return `${months} ${word}`;
}

/** Дата из поля выбора (ГГГГ-ММ-ДД) — конец этого дня по местному времени, в ISO. */
export function endOfDayIso(date: string) {
  return new Date(`${date}T23:59:59`).toISOString();
}

/** ISO → ГГГГ-ММ-ДД по местному времени, для поля выбора даты. */
export function dateInputValue(iso: string | null | undefined) {
  if (!iso) return '';
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const somFormatter = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const som = (value: string | number) => `${somFormatter.format(Number(value))} сом`;

/**
 * «Скачать счёт»: счёт на оплату в новом окне с диалогом печати — там же его сохраняют в PDF.
 * Текст ставится через textContent, разметку из данных не вставляем.
 */
export function printBillingInvoice(invoice: BillingInvoice, context: { cafeName: string; payer: BillingPayer; payment: BillingPayment }) {
  const popup = window.open('', '_blank', 'width=900,height=1000');
  if (!popup) return false;
  popup.opener = null;
  const doc = popup.document;
  doc.title = `Счёт № ${invoice.number}`;
  const style = doc.createElement('style');
  style.textContent = [
    '@page { size: A4; margin: 16mm; }',
    'body { margin: 24px; color: #111; font: 13px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }',
    'h1 { margin: 0 0 4px; font-size: 22px; } .muted { color: #555; }',
    '.parties { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin: 22px 0; }',
    '.parties h2 { margin: 0 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: #555; }',
    '.parties p { margin: 0 0 2px; }',
    // Окно без doctype — режим совместимости: таблица сама не наследует размер шрифта.
    'table { width: 100%; border-collapse: collapse; font-size: inherit; } th, td { padding: 8px; border: 1px solid #bbb; text-align: left; vertical-align: top; }',
    'th { background: #f2f2f2; font-weight: 600; } td.num, th.num { text-align: right; white-space: nowrap; }',
    '.total { margin-top: 14px; text-align: right; font-size: 16px; font-weight: 700; }',
    '.status { display: inline-block; margin-top: 10px; padding: 3px 10px; border: 1px solid #111; border-radius: 999px; font-weight: 600; }',
    '.note { margin-top: 18px; }',
  ].join('\n');
  doc.head.append(style);

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, className?: string) => {
    const node = doc.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const party = (title: string, lines: (string | null | undefined)[]) => {
    const box = el('div');
    box.append(el('h2', title));
    for (const line of lines) if (line) box.append(el('p', line));
    return box;
  };

  const { payment, payer } = context;
  doc.body.append(
    el('h1', `Счёт на оплату № ${invoice.number}`),
    el('p', `от ${longDate(invoice.issuedAt)} · период ${periodLabel(invoice.periodStart, invoice.periodEnd)}`, 'muted'),
  );
  const parties = el('div', undefined, 'parties');
  parties.append(
    party('Поставщик', [
      payment.recipientName ?? 'EDU POS',
      payment.recipientInn && `ИНН ${payment.recipientInn}`,
      payment.bankName && `Банк: ${payment.bankName}`,
      payment.bankBik && `БИК ${payment.bankBik}`,
      payment.bankAccount && `Р/с ${payment.bankAccount}`,
    ]),
    party('Покупатель', [
      payer.name || context.cafeName,
      payer.name && payer.name !== context.cafeName ? `Заведение: ${context.cafeName}` : null,
      payer.inn && `ИНН ${payer.inn}`,
      payer.address,
      payer.email,
      payer.phone,
    ]),
  );
  doc.body.append(parties);

  const table = el('table');
  const head = table.createTHead().insertRow();
  ['№', 'Наименование', 'Кол-во', 'Цена', 'Сумма'].forEach((title, index) => {
    head.append(el('th', title, index >= 2 ? 'num' : undefined));
  });
  const body = table.createTBody();
  invoice.lines.forEach((line, index) => {
    const row = body.insertRow();
    row.append(
      el('td', String(index + 1)),
      el('td', line.kind === 'custom' ? line.title : `${line.title} (${periodLabel(invoice.periodStart, invoice.periodEnd)})`),
      el('td', line.kind === 'custom' ? '1' : `${line.months} мес.`, 'num'),
      el('td', som(line.unitPrice), 'num'),
      el('td', som(line.amount), 'num'),
    );
  });
  doc.body.append(table, el('p', `Итого к оплате: ${som(invoice.total)}`, 'total'));
  doc.body.append(el('p', invoice.status === 'paid'
    ? `Оплачен ${longDate(invoice.paidAt)}`
    : invoice.status === 'cancelled' ? 'Счёт отменён' : `Оплатить до ${longDate(invoice.dueDate)}`, 'status'));
  doc.body.append(el('p', `В назначении платежа укажите: «Оплата по счёту № ${invoice.number}, ${context.cafeName}».`, 'note'));
  if (invoice.comment) doc.body.append(el('p', invoice.comment, 'note muted'));

  popup.addEventListener('afterprint', () => popup.close(), { once: true });
  popup.focus();
  popup.print();
  return true;
}
