/**
 * The cashier's report of the terminal — порт PWA features/waiter/reportData + printReport.
 * Pure: the screen and the tests share it, so it imports nothing at run time.
 */

/** The cashier's report for a period, as the terminal API returns it. All sums are net of refunds. */
export interface TerminalReportData {
  range: { from: string; to: string };
  totals: {
    revenue: number; checks: number; cash: number; card: number; qr: number; other: number;
    discount: number; service: number; refunded: number; deliveryFee: number; salary: number;
  };
  /** `salary` is what the employee earned from the orders by the percent rates of the payroll. */
  waiters: { id: string; name: string; checks: number; amount: number; salary: number }[];
  kinds: { kind: 'dine_in' | 'delivery' | 'pickup'; checks: number; amount: number }[];
  stations: { station: string; amount: number }[];
  open: { orders: number; amount: number; waiters: { id: string; name: string; orders: number; amount: number }[] };
}

export const REPORT_PRESETS = [
  { key: 'today', label: 'Сегодня', from: 0, to: 1 },
  { key: 'yesterday', label: 'Вчера', from: -1, to: 0 },
  { key: 'week', label: '7 дней', from: -6, to: 1 },
] as const;
export type ReportPreset = (typeof REPORT_PRESETS)[number]['key'] | 'custom';

const pad = (value: number) => String(value).padStart(2, '0');

/** A moment as the period field keeps it (`YYYY-MM-DDTHH:mm`), in the phone's own time. */
export const reportInputValue = (date: Date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;

/** Midnight of today moved by whole days. */
export const reportDayStart = (offset: number, now = new Date()) => {
  const date = new Date(now.getTime());
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + offset);
  return date;
};

/**
 * The moment a period field holds, or null while it is typed or wrong. Read by hand, not by `Date.parse`:
 * the time is typed as free text, and a half-typed «9:3» must not turn into some other moment.
 */
export const reportDate = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  if (month < 1 || month > 12 || hour > 23 || minute > 59) return null;
  const date = new Date(year, month - 1, day, hour, minute, 0, 0);
  // 31 February rolls over to March: the day typed is not the day meant.
  return date.getMonth() === month - 1 && date.getDate() === day ? date : null;
};

const KIND_LABELS = { dine_in: 'В зале', delivery: 'Доставка', pickup: 'Самовывоз' } as const;
export const kindLabel = (kind: TerminalReportData['kinds'][number]['kind']) => KIND_LABELS[kind];

/** The name of a preparation station as the cafe named it; dishes sent to no station are one row. */
export const stationLabel = (station: string, stations: { id: string; name: string }[] = []) => station === 'none' ? 'Без цеха'
  : stations.find(({ id }) => id === station)?.name ?? (station === 'kitchen' ? 'Кухня' : station === 'bar' ? 'Бар' : station);

/** Payment methods of the report, in the order they are shown and printed. */
export const reportPayments = (totals: TerminalReportData['totals']) => [
  { label: 'Наличные', amount: totals.cash },
  { label: 'Карта', amount: totals.card },
  { label: 'QR', amount: totals.qr },
  ...(totals.other ? [{ label: 'Другое', amount: totals.other }] : []),
];

/** Date and time of a receipt, by the cafe's clock (Bishkek, UTC+6 all year): «11.12.2026, 14:05». */
export function receiptDateTime(value: string) {
  const date = new Date(new Date(value).getTime() + 6 * 3_600_000);
  return `${pad(date.getUTCDate())}.${pad(date.getUTCMonth() + 1)}.${date.getUTCFullYear()}, ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The report laid out for a 58–80 mm receipt printer, as the PWA prints it. */
export function terminalReportHtml(
  report: TerminalReportData,
  { cashier, stations, locale, translate, money, printedAt }: {
    cashier: string;
    stations?: { id: string; name: string }[];
    locale: string;
    translate: (label: string) => string;
    money: (value: number) => string;
    printedAt: string;
  },
) {
  const t = (label: string) => escapeHtml(translate(label));
  const sum = (value: number) => escapeHtml(money(value));
  const pair = (label: string, value: string, strong = false) =>
    `<div class="pair${strong ? ' strong' : ''}"><span>${label}</span><span>${escapeHtml(value)}</span></div>`;
  const { totals, open } = report;

  const waiters = report.waiters.map((row) =>
    `<tr><td class="name">${t(row.name)}</td><td>${row.checks}</td><td>${sum(row.amount)}</td><td>${sum(row.salary)}</td></tr>`).join('');

  return `<!doctype html><html lang="${escapeHtml(locale)}"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${t('Отчёт за период')}</title>
  <style>
    @page { size: auto; margin: 0; }
    * { box-sizing: border-box; }
    body { width: 80mm; max-width: 100%; margin: 0 auto; padding: 6mm 3mm 7mm; color: #000; background: #fff; font-family: Arial, sans-serif; font-size: 13px; line-height: 1.28; }
    h1 { margin: 0 0 5px; font-size: 17px; font-weight: 700; text-align: center; }
    h2 { margin: 0 0 4px; font-size: 13px; font-weight: 700; }
    .center { text-align: center; }
    .muted { font-size: 12px; }
    .dash { border-top: 1px dashed #111; margin: 9px 0; }
    .pair { display: flex; justify-content: space-between; gap: 10px; margin: 4px 0; }
    .pair > :last-child { text-align: right; white-space: nowrap; }
    .strong { font-size: 16px; font-weight: 700; }
    table { width: 100%; border-collapse: collapse; }
    th { padding: 0 0 4px; border-bottom: 1px solid #111; font-size: 10px; font-weight: 700; text-align: right; white-space: nowrap; }
    td { padding: 4px 0; border-bottom: 1px dashed #777; text-align: right; white-space: nowrap; }
    th:first-child, td.name { text-align: left; white-space: normal; overflow-wrap: anywhere; }
    th + th, td + td { padding-left: 5px; }
    tfoot td { border-bottom: 0; font-weight: 700; }
  </style></head><body>
    <h1>${t('Отчёт за период')}</h1>
    <div class="center muted">${escapeHtml(receiptDateTime(report.range.from))} — ${escapeHtml(receiptDateTime(report.range.to))}</div>
    <div class="center muted">${t('Напечатан')}: ${escapeHtml(receiptDateTime(printedAt))}${cashier ? ` · ${escapeHtml(cashier)}` : ''}</div>
    <div class="dash"></div>
    <h2>${t('Выручка')}</h2>
    ${reportPayments(totals).map(({ label, amount }) => pair(t(label), money(amount))).join('')}
    ${pair(t('Итого'), money(totals.revenue), true)}
    ${pair(t('Чеков'), String(totals.checks))}
    ${totals.service > 0 ? pair(t('Обслуживание'), money(totals.service)) : ''}
    ${totals.deliveryFee > 0 ? pair(t('Доставка'), money(totals.deliveryFee)) : ''}
    ${totals.discount > 0 ? pair(t('Скидки'), `−${money(totals.discount)}`) : ''}
    ${totals.refunded > 0 ? pair(t('Возвраты'), `−${money(totals.refunded)}`) : ''}
    <div class="dash"></div>
    <h2>${t('Сейчас открыто')}</h2>
    ${open.orders
      ? open.waiters.map((row) => pair(`${t(row.name)} · ${row.orders}`, money(row.amount))).join('')
        + pair(`${t('Итого')} · ${open.orders}`, money(open.amount), true)
      : `<div class="muted">${t('Открытых заказов нет')}</div>`}
    <div class="dash"></div>
    <h2>${t('По официантам')}</h2>
    ${waiters ? `<table><thead><tr><th>${t('Официант')}</th><th>${t('Чеков')}</th><th>${t('Сумма')}</th><th>${t('ЗП')}</th></tr></thead>
      <tbody>${waiters}</tbody>
      <tfoot><tr><td class="name">${t('Итого')}</td><td>${totals.checks}</td><td>${sum(totals.revenue)}</td><td>${sum(totals.salary)}</td></tr></tfoot></table>`
      : `<div class="muted">${t('За период нет закрытых чеков')}</div>`}
    <div class="dash"></div>
    <h2>${t('По типам заказов')}</h2>
    ${report.kinds.map((row) => pair(`${t(kindLabel(row.kind))} · ${row.checks}`, money(row.amount))).join('')}
    ${report.stations.length ? `<div class="dash"></div><h2>${t('По цехам')}</h2>
      ${report.stations.map((row) => pair(t(stationLabel(row.station, stations)), money(row.amount))).join('')}` : ''}
  </body></html>`;
}
