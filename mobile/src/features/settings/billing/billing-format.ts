// Port of PWA features/settings/billing/billing-format.ts: labels, dates and the printable invoice.
import { money } from '@/utils/format';
import type {
  BillingInvoice, BillingPayer, BillingPayment, InvoiceStatus, Ownership, PlanState, ProductState,
} from '@/services/api/billing';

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

/** An unknown state from a newer server reads as a grey label instead of crashing the page. */
export function planState(state: PlanState) {
  return PLAN_STATE[state] ?? { label: state, tone: 'muted' as const };
}

export function productState(state: ProductState) {
  return PRODUCT_STATE[state] ?? { label: state, tone: 'muted' as const };
}

export function invoiceStatus(invoice: Pick<BillingInvoice, 'status' | 'overdue'>): { label: string; tone: BillingTone } {
  const map: Record<InvoiceStatus, { label: string; tone: BillingTone }> = {
    pending: invoice.overdue ? { label: 'Просрочен', tone: 'danger' } : { label: 'Ожидает оплаты', tone: 'warning' },
    paid: { label: 'Оплачен', tone: 'success' },
    cancelled: { label: 'Отменён', tone: 'muted' },
  };
  return map[invoice.status] ?? { label: invoice.status, tone: 'muted' };
}

/** 12 декабря 2026 г. */
export function longDate(iso: string | null | undefined) {
  return iso ? new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : '—';
}

/** 12.12.2026 */
export function shortDate(iso: string | null | undefined) {
  return iso ? new Date(iso).toLocaleDateString('ru-RU') : '—';
}

/** The end of the chosen day in local time: an invoice or a trial is valid through that day. */
export function endOfDayIso(date: string) {
  return new Date(`${date}T23:59:59`).toISOString();
}

/** ISO → YYYY-MM-DD in local time, for a date field. */
export function dateInputValue(iso: string | null | undefined) {
  if (!iso) return '';
  const date = new Date(iso);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function periodLabel(from: string, to: string) {
  return `${shortDate(from)} — ${shortDate(to)}`;
}

/** «Бесплатно» или «1 500 с/мес». */
export function monthlyPrice(price: string | null | undefined) {
  return !price || Number(price) <= 0 ? 'Бесплатно' : `${money(price)}/мес`;
}

/**
 * Fills «{name}» slots of a translated phrase. The Russian text is the PWA's («Оплатить до 12 декабря 2026 г.»); the slot lets
 * the Kyrgyz phrase put the date where its grammar wants it («… чейин»).
 */
export function fill(template: string, values: Record<string, string>) {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => values[name] ?? slot);
}

export function monthsLabel(months: number) {
  const rest10 = months % 10;
  const rest100 = months % 100;
  const word = rest10 === 1 && rest100 !== 11 ? 'месяц'
    : rest10 >= 2 && rest10 <= 4 && (rest100 < 12 || rest100 > 14) ? 'месяца' : 'месяцев';
  return `${months} ${word}`;
}

/** «Оплата по счёту № 100001, Кафе» — the payment purpose the manager matches the transfer by. */
export function paymentPurpose(invoice: Pick<BillingInvoice, 'number'>, cafeName: string, label = 'Оплата по счёту №') {
  return `${label} ${invoice.number}, ${cafeName}`;
}

/** The manager's phone as a tel: link: digits and «+» only. */
export function telLink(phone: string) {
  return `tel:${phone.replace(/[^\d+]/g, '')}`;
}

const somFormatter = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const som = (value: string | number) => `${somFormatter.format(Number(value))} сом`;
const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (char) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));

const INVOICE_STYLE = [
  '@page { size: A4; margin: 16mm; }',
  'body { margin: 24px; color: #111; font: 13px/1.45 system-ui, -apple-system, "Segoe UI", sans-serif; }',
  'h1 { margin: 0 0 4px; font-size: 22px; } .muted { color: #555; }',
  '.parties { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; margin: 22px 0; }',
  '.parties h2 { margin: 0 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: #555; }',
  '.parties p { margin: 0 0 2px; }',
  'table { width: 100%; border-collapse: collapse; font-size: inherit; } th, td { padding: 8px; border: 1px solid #bbb; text-align: left; vertical-align: top; }',
  'th { background: #f2f2f2; font-weight: 600; } td.num, th.num { text-align: right; white-space: nowrap; }',
  '.total { margin-top: 14px; text-align: right; font-size: 16px; font-weight: 700; }',
  '.status { display: inline-block; margin-top: 10px; padding: 3px 10px; border: 1px solid #111; border-radius: 999px; font-weight: 600; }',
  '.note { margin-top: 18px; }',
].join('\n');

/**
 * «Скачать счёт» (PWA printBillingInvoice): the invoice as an A4 page for the system print dialog, where it is also
 * saved as PDF. Every value is escaped: no markup from the data gets into the page.
 */
export function billingInvoiceHtml(invoice: BillingInvoice, context: { cafeName: string; payer: BillingPayer; payment: BillingPayment }) {
  const tag = (name: string, text: string, className?: string) =>
    `<${name}${className ? ` class="${className}"` : ''}>${escapeHtml(text)}</${name}>`;
  const party = (title: string, lines: (string | null | undefined)[]) =>
    `<div>${tag('h2', title)}${lines.filter((line): line is string => !!line).map((line) => tag('p', line)).join('')}</div>`;
  const { payment, payer } = context;
  const period = periodLabel(invoice.periodStart, invoice.periodEnd);
  const head = ['№', 'Наименование', 'Кол-во', 'Цена', 'Сумма']
    .map((title, index) => tag('th', title, index >= 2 ? 'num' : undefined)).join('');
  const rows = invoice.lines.map((line, index) => `<tr>${[
    tag('td', String(index + 1)),
    tag('td', line.kind === 'custom' ? line.title : `${line.title} (${period})`),
    tag('td', line.kind === 'custom' ? '1' : `${line.months} мес.`, 'num'),
    tag('td', som(line.unitPrice), 'num'),
    tag('td', som(line.amount), 'num'),
  ].join('')}</tr>`).join('');
  const status = invoice.status === 'paid'
    ? `Оплачен ${longDate(invoice.paidAt)}`
    : invoice.status === 'cancelled' ? 'Счёт отменён' : `Оплатить до ${longDate(invoice.dueDate)}`;
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${escapeHtml(`Счёт № ${invoice.number}`)}</title>`
    + `<style>${INVOICE_STYLE}</style></head><body>`
    + tag('h1', `Счёт на оплату № ${invoice.number}`)
    + tag('p', `от ${longDate(invoice.issuedAt)} · период ${period}`, 'muted')
    + `<div class="parties">${party('Поставщик', [
      payment.recipientName ?? 'EDU POS',
      payment.recipientInn && `ИНН ${payment.recipientInn}`,
      payment.bankName && `Банк: ${payment.bankName}`,
      payment.bankBik && `БИК ${payment.bankBik}`,
      payment.bankAccount && `Р/с ${payment.bankAccount}`,
    ])}${party('Покупатель', [
      payer.name || context.cafeName,
      payer.name && payer.name !== context.cafeName ? `Заведение: ${context.cafeName}` : null,
      payer.inn && `ИНН ${payer.inn}`,
      payer.address,
      payer.email,
      payer.phone,
    ])}</div>`
    + `<table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table>`
    + tag('p', `Итого к оплате: ${som(invoice.total)}`, 'total')
    + tag('p', status, 'status')
    + tag('p', `В назначении платежа укажите: «Оплата по счёту № ${invoice.number}, ${context.cafeName}».`, 'note')
    + (invoice.comment ? tag('p', invoice.comment, 'note muted') : '')
    + '</body></html>';
}
