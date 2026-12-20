/**
 * The cashier's report of the terminal — порт PWA features/waiter/reportData + printReport.
 * Pure: the screen and the tests share it, so it imports nothing at run time.
 */

type OrderKind = 'dine_in' | 'delivery' | 'pickup';
/** Open orders by waiter: how many each has and their sum. */
export interface TerminalReportOpenGroup {
  orders: number;
  amount: number;
  waiters: { id: string; name: string; orders: number; amount: number }[];
}

/** The cashier's report for a period, as the terminal API returns it. All sums are net of refunds. */
export interface TerminalReportData {
  range: { from: string; to: string };
  totals: {
    revenue: number; checks: number; cash: number; card: number; qr: number; other: number;
    discount: number; service: number; refunded: number; deliveryFee: number; salary: number;
  };
  /** `salary` is what the employee earned from the orders by the percent rates of the payroll. */
  waiters: { id: string; name: string; checks: number; amount: number; service?: number; salary: number }[];
  kinds: { kind: OrderKind; checks: number; amount: number }[];
  /** `gross` is before discounts, `amount` after them: what the station's dishes brought in. */
  stations: { station: string; amount: number; gross?: number; discount?: number }[];
  /** «Продажи по товарам»: every dish at its menu price, returns taken off. A server older than the list has none. */
  products?: { name: string; quantity: number; price: number; amount: number }[];
  /** Promotions of «Скидки и акции»: part of `totals.discount`, by name. A server older than promotions has none. */
  promotions?: { name: string; checks: number; amount: number }[];
  /** All open orders; `working` are still in work, `awaiting` are sent to payment. A server older than the split has neither. */
  open: TerminalReportOpenGroup & { working?: TerminalReportOpenGroup; awaiting?: TerminalReportOpenGroup };
  cancellations?: {
    quantity: number;
    amount: number;
    rows: {
      at: string; orderNumber: string; kind: OrderKind; table: { number: number; name: string | null } | null; waiter: string; by: string;
      name: string; quantity: number; amount: number; reason: string;
    }[];
  };
}

/** PWA: whole days from 00:00 of the first to 23:59 of the last; «Заканчивая 23:59» takes in the whole last minute. */
export const REPORT_PRESETS = [
  { key: 'today', label: 'Сегодня', from: 0, to: 0 },
  { key: 'yesterday', label: 'Вчера', from: -1, to: -1 },
  { key: 'week', label: '7 дней', from: -6, to: 0 },
] as const;
export type ReportPreset = (typeof REPORT_PRESETS)[number]['key'];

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

/** The period fields of a preset: its first day from 00:00, its last day until 23:59. */
export const presetPeriod = (key: ReportPreset, now = new Date()) => {
  const preset = REPORT_PRESETS.find((item) => item.key === key)!;
  return {
    from: reportInputValue(reportDayStart(preset.from, now)),
    to: `${reportInputValue(reportDayStart(preset.to, now)).slice(0, 10)}T23:59`,
  };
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

/** The range the server is asked for: «Заканчивая» takes in its whole minute. Null while the period is wrong. */
export const reportRange = (from: string, to: string) => {
  const fromDate = reportDate(from);
  const lastMinute = reportDate(to);
  const toDate = lastMinute && new Date(lastMinute.getTime() + 60_000);
  return fromDate && toDate && fromDate < toDate ? { from: fromDate.toISOString(), to: toDate.toISOString() } : null;
};

const KIND_LABELS = { dine_in: 'В зале', delivery: 'Доставка', pickup: 'Самовывоз' } as const;
export const kindLabel = (kind: OrderKind) => KIND_LABELS[kind];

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

/** The bottom line of the report: before discounts and returns, what they took off, and what is left (the revenue). */
export const reportSummary = (totals: TerminalReportData['totals']) => ({
  gross: totals.revenue + totals.discount + totals.refunded, discount: totals.discount, refunded: totals.refunded,
});

// PWA: Intl ru-RU «20 декабря 2026»; written out so a phone without Russian locale data shows the same.
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
/** «20 декабря 2026». */
export const reportDay = (iso: string) => {
  const date = new Date(iso);
  return `${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`;
};
/** «20 декабря 2026 00:00». */
export const reportStamp = (iso: string) => {
  const date = new Date(iso);
  return `${reportDay(iso)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
};
/** «Отчёт за 20 декабря 2026», or a span of days when the period is longer; the end of the range is not part of it. */
export const reportTitle = (range: TerminalReportData['range'], t: (text: string) => string) => {
  const first = reportDay(range.from);
  const last = reportDay(new Date(new Date(range.to).getTime() - 1).toISOString());
  return first === last ? `${t('Отчёт за')} ${first}` : `${t('Отчёт за')} ${first} — ${last}`;
};
/** The last minute of the range, as «Заканчивая» shows it. */
export const reportLastMinute = (range: TerminalReportData['range']) => new Date(new Date(range.to).getTime() - 60_000).toISOString();
/** The average check of the period; nothing when there are no checks. */
export const averageCheck = (totals: TerminalReportData['totals']) => totals.checks ? totals.revenue / totals.checks : 0;
/** The open orders in the two groups of the report, or all of them as one when the server does not split them. */
export const openGroups = (open: TerminalReportData['open']) => open.working && open.awaiting
  ? [{ key: 'working', label: 'В работе', group: open.working }, { key: 'awaiting', label: 'Ждут оплату', group: open.awaiting }]
  : [{ key: 'all', label: 'Открыты', group: open }];
/** Totals of the stations: before discounts, the discounts, and what is left. */
export const stationTotals = (stations: TerminalReportData['stations']) => {
  const amount = stations.reduce((sum, row) => sum + row.amount, 0);
  const discount = stations.reduce((sum, row) => sum + (row.discount ?? 0), 0);
  return { gross: amount + discount, discount, amount };
};
/** Before and after discounts only when the server knows the first and there was something to take off. */
export const stationDiscounts = (stations: TerminalReportData['stations']) =>
  stations.every((row) => row.gross !== undefined) && stationTotals(stations).discount > 0;
/** The waiters' table has a service column when anybody earned service. */
export const reportWithService = (report: TerminalReportData) =>
  report.totals.service > 0 || report.waiters.some((row) => (row.service ?? 0) > 0);
/** The time of an event in the report; with the date too when the period is longer than one day. */
export const reportMoment = (iso: string, range: TerminalReportData['range']) => {
  const date = new Date(iso);
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const long = new Date(range.to).getTime() - new Date(range.from).getTime() > 86_400_000;
  return long ? `${pad(date.getDate())}.${pad(date.getMonth() + 1)} ${clock}` : clock;
};
type CancellationRow = NonNullable<TerminalReportData['cancellations']>['rows'][number];
/** Where a cancelled dish was: the table, or delivery and pickup by name. */
export const cancellationPlace = (row: CancellationRow, t: (text: string) => string) =>
  row.table ? row.table.name || `${t('Стол')} ${row.table.number}` : t(kindLabel(row.kind));
/** PWA lib/format displayOrderNumber: «000123» → «123». */
export const reportOrderNumber = (value: string) => value.replace(/^(\D*)0+(\d+)$/, (_, prefix: string, digits: string) =>
  `${prefix}${digits.replace(/^0+/, '') || '0'}`);

/** Date and time of a receipt, by the cafe's clock (Bishkek, UTC+6 all year): «11.12.2026, 14:05». */
export function receiptDateTime(value: string) {
  const date = new Date(new Date(value).getTime() + 6 * 3_600_000);
  return `${pad(date.getUTCDate())}.${pad(date.getUTCMonth() + 1)}.${date.getUTCFullYear()}, ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** The report laid out for a 58–80 mm receipt printer, as the PWA prints it (printReport.ts). */
export function terminalReportHtml(
  report: TerminalReportData,
  { printedBy, stations, cafeName, cashier, byProduct, locale, translate, money, printedAt }: {
    printedBy: string;
    stations?: { id: string; name: string }[];
    cafeName: string;
    cashier: string;
    byProduct: boolean;
    locale: string;
    translate: (label: string) => string;
    money: (value: number) => string;
    printedAt: string;
  },
) {
  const raw = translate;
  const t = (label: string) => escapeHtml(raw(label));
  const sum = (value: number) => escapeHtml(money(value));
  const pair = (label: string, value: string, kind: '' | 'strong' | 'sub' = '') =>
    `<div class="pair${kind ? ` ${kind}` : ''}"><span>${label}</span><span>${escapeHtml(value)}</span></div>`;
  const note = (text: string) => `<div class="note">${text}</div>`;
  /** A figure with a dotted line to its value, as on the screen. */
  const leader = (label: string, value: string, kind: '' | 'strong' | 'indent' | 'total' = '') =>
    `<div class="leader${kind ? ` ${kind}` : ''}"><span>${label}</span><i></i><span>${escapeHtml(value)}</span></div>`;
  const summary = reportSummary(report.totals);
  const products = byProduct && report.products?.length
    ? `<table class="products"><thead><tr><th>${t('Наименование')}</th><th>${t('Кол-во')}</th><th>${t('Цена')}</th><th>${t('Итого')}</th></tr></thead><tbody>${
      report.products.map((row) => `<tr><td class="name">${escapeHtml(row.name)}</td><td>${row.quantity}</td><td>${sum(row.price)}</td><td>${sum(row.amount)}</td></tr>`).join('')
    }</tbody></table>` : '';
  const { totals, open } = report;
  const withService = reportWithService(report);

  // A waiter's service is a second line under the name: a fifth column does not fit on the tape.
  const waiters = report.waiters.map((row) => `<tr><td class="name">${t(row.name)}${withService
    ? `<div class="note">${t('Обсл.')}: ${sum(row.service ?? 0)}</div>` : ''}</td>
    <td>${row.checks}</td><td>${sum(row.amount)}</td><td>${sum(row.salary)}</td></tr>`).join('');

  const openBlock = open.orders
    ? openGroups(open).map(({ label, group }) => `<h3>${t(label)}</h3>${group.orders
      ? group.waiters.map((row) => pair(`${t(row.name)} · ${row.orders}`, money(row.amount))).join('')
        + pair(`${t('Сумма')} · ${group.orders}`, money(group.amount), 'sub')
      : note(t('Нет'))}`).join('') + pair(`${t('Всего открыто')} · ${open.orders}`, money(open.amount), 'strong')
    : note(t('Открытых заказов нет'));

  const sums = stationTotals(report.stations);
  const stationBlock = !report.stations.length ? '' : `<div class="dash"></div><h2>${t('По цехам')}</h2>${stationDiscounts(report.stations)
    ? `<table><thead><tr><th>${t('Цех')}</th><th>${t('Сумма')}</th><th>${t('Скидка')}</th><th>${t('Итого')}</th></tr></thead><tbody>${
      report.stations.map((row) => `<tr><td class="name">${t(stationLabel(row.station, stations))}</td><td>${sum(row.gross ?? row.amount)}</td>
        <td>${row.discount ? `−${sum(row.discount)}` : '—'}</td><td>${sum(row.amount)}</td></tr>`).join('')}</tbody></table>
      ${pair(t('Сумма по цехам'), money(sums.gross))}${pair(t('Скидка'), `−${money(sums.discount)}`)}${pair(t('Итого'), money(sums.amount), 'strong')}`
    : report.stations.map((row) => pair(t(stationLabel(row.station, stations)), money(row.amount))).join('')
      + pair(t('Итого'), money(sums.amount), 'strong')}`;

  const cancellations = report.cancellations;
  const cancelBlock = !cancellations ? '' : `<div class="dash"></div><h2>${t('Отмены')}</h2>${cancellations.rows.length
    ? cancellations.rows.map((row) => `<div class="cancel">
        ${pair(`${escapeHtml(row.name)} −${row.quantity}`, money(row.amount))}
        ${note([reportMoment(row.at, report.range), `№${reportOrderNumber(row.orderNumber)}`, cancellationPlace(row, raw), raw(row.waiter)]
          .map(escapeHtml).join(' · '))}
        ${row.by && row.by !== row.waiter ? note(`${t('Отменил')}: ${escapeHtml(row.by)}`) : ''}
        ${row.reason ? note(`${t('Причина')}: ${escapeHtml(row.reason)}`) : ''}
      </div>`).join('') + pair(`${t('Итого')} · ${cancellations.quantity} ${t('шт')}`, money(cancellations.amount), 'strong')
    : note(t('За период отмен нет'))}`;

  return `<!doctype html><html lang="${escapeHtml(locale)}"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(reportTitle(report.range, raw))}</title>
  <style>
    @page { size: auto; margin: 0; }
    * { box-sizing: border-box; }
    body { width: 80mm; max-width: 100%; margin: 0 auto; padding: 6mm 3mm 7mm; color: #000; background: #fff; font-family: Arial, sans-serif; font-size: 13px; line-height: 1.28; }
    h1 { margin: 0 0 5px; font-size: 17px; font-weight: 700; text-align: center; }
    h2 { margin: 0 0 4px; font-size: 13px; font-weight: 700; }
    h3 { margin: 7px 0 2px; font-size: 12px; font-weight: 700; text-transform: uppercase; }
    .center { text-align: center; }
    .muted { font-size: 12px; }
    .note { font-size: 11px; overflow-wrap: anywhere; }
    .dash { border-top: 1px dashed #111; margin: 9px 0; }
    .pair { display: flex; justify-content: space-between; gap: 10px; margin: 4px 0; }
    .pair > :first-child { overflow-wrap: anywhere; }
    .pair > :last-child { text-align: right; white-space: nowrap; }
    .strong { font-size: 16px; font-weight: 700; }
    .sub { font-weight: 700; border-top: 1px dotted #555; padding-top: 3px; }
    .cancel { padding: 3px 0 4px; border-bottom: 1px dashed #777; }
    .cancel .pair { margin: 0 0 1px; }
    table { width: 100%; border-collapse: collapse; }
    th { padding: 0 0 4px; border-bottom: 1px solid #111; font-size: 10px; font-weight: 700; text-align: right; white-space: nowrap; }
    td { padding: 4px 0; border-bottom: 1px dashed #777; text-align: right; white-space: nowrap; vertical-align: top; }
    th:first-child, td.name { text-align: left; white-space: normal; overflow-wrap: anywhere; }
    th + th, td + td { padding-left: 5px; }
    tfoot td { border-bottom: 0; font-weight: 700; }
    h1.title { font-size: 21px; line-height: 1.1; text-align: left; margin: 0 0 9px; }
    .facts { display: grid; grid-template-columns: auto 1fr; gap: 3px 10px; font-size: 12px; }
    .facts dt { font-weight: 700; } .facts dd { margin: 0; }
    table.products { margin-top: 10px; }
    table.products td { padding-top: 6px; padding-bottom: 6px; }
    table.products th + th, table.products td + td { padding-left: 8px; }
    table.products th:nth-child(2), table.products td:nth-child(2) { text-align: center; }
    .leader { display: flex; align-items: baseline; gap: 6px; margin: 7px 0; }
    .leader i { flex: 1; border-bottom: 1px dashed #111; transform: translateY(-3px); }
    .leader > span:last-child { font-weight: 700; white-space: nowrap; }
    .leader.indent { padding-left: 14px; }
    .leader.total > span:last-child { font-size: 20px; }
  </style></head><body>
    <h1 class="title">${escapeHtml(reportTitle(report.range, raw))}</h1>
    <dl class="facts">
      ${cafeName ? `<dt>${t('Заведение')}</dt><dd>${escapeHtml(cafeName)}</dd>` : ''}
      <dt>${t('Кассир')}</dt><dd>${escapeHtml(cashier)}</dd>
      <dt>${t('Начиная с')}</dt><dd>${escapeHtml(reportStamp(report.range.from))}</dd>
      <dt>${t('Заканчивая')}</dt><dd>${escapeHtml(reportStamp(reportLastMinute(report.range)))}</dd>
    </dl>
    ${products}
    <div class="dash"></div>
    ${leader(t('Кол-во заказов'), String(totals.checks))}
    ${leader(t('Итого'), money(summary.gross))}
    ${leader(t('Скидки'), money(summary.discount), 'indent')}
    ${summary.refunded > 0 ? leader(t('Возвраты'), money(summary.refunded), 'indent') : ''}
    ${leader(t('С учётом скидок'), money(totals.revenue), 'total')}
    <div class="dash"></div>
    <h2>${t('Оплаты')}</h2>
    ${reportPayments(totals).map(({ label, amount }) => pair(t(label), money(amount))).join('')}
    ${totals.checks > 0 ? pair(t('Средний чек'), money(averageCheck(totals))) : ''}
    ${totals.service > 0 ? pair(t('Обслуживание'), money(totals.service)) : ''}
    ${totals.deliveryFee > 0 ? pair(t('Доставка'), money(totals.deliveryFee)) : ''}
    ${(report.promotions ?? []).map((row) => pair(`${t('Акция')} «${escapeHtml(row.name)}» · ${row.checks}`, `−${money(row.amount)}`)).join('')}
    <div class="dash"></div>
    <h2>${t('Сейчас открыто')}</h2>
    ${openBlock}
    <div class="dash"></div>
    <h2>${t('По официантам')}</h2>
    ${waiters ? `<table><thead><tr><th>${t('Официант')}</th><th>${t('Чеков')}</th><th>${t('Сумма')}</th><th>${t('ЗП')}</th></tr></thead>
      <tbody>${waiters}</tbody>
      <tfoot><tr><td class="name">${t('Итого')}${withService ? `<div class="note">${t('Обсл.')}: ${sum(totals.service)}</div>` : ''}</td>
        <td>${totals.checks}</td><td>${sum(totals.revenue)}</td><td>${sum(totals.salary)}</td></tr></tfoot></table>`
      : note(t('За период нет закрытых чеков'))}
    <div class="dash"></div>
    <h2>${t('По типам заказов')}</h2>
    ${report.kinds.map((row) => pair(`${t(kindLabel(row.kind))} · ${row.checks}`, money(row.amount))).join('')}
    ${pair(`${t('Итого')} · ${totals.checks}`, money(totals.revenue), 'strong')}
    ${stationBlock}
    ${cancelBlock}
    <div class="dash"></div>
    <div class="center muted">${t('Напечатан')}: ${escapeHtml(receiptDateTime(printedAt))}${printedBy ? ` · ${escapeHtml(printedBy)}` : ''}</div>
  </body></html>`;
}
