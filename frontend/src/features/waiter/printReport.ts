import { displayOrderNumber, money } from '@/lib/format';
import { translate } from '@/lib/i18n';
import { receiptDateTime } from '@/lib/receipt';
import { useLocale } from '@/store/locale';
import {
  averageCheck, cancellationPlace, kindLabel, openGroups, reportMoment, reportPayments, reportStamp, reportSummary, reportTitle,
  stationLabel, stationTotals, type TerminalReportData,
} from './reportData';

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Opens the print dialog with the cashier's report laid out for a 58–80 mm receipt printer. */
export function printTerminalReport(
  report: TerminalReportData, { printedBy, stations, cafeName, cashier, byProduct }: {
    printedBy: string; stations?: { id: string; name: string }[]; cafeName: string; cashier: string; byProduct: boolean;
  },
) {
  const locale = useLocale.getState().locale;
  const raw = (label: string) => translate(locale, label);
  const t = (label: string) => escapeHtml(raw(label));
  const pair = (label: string, value: string, kind: '' | 'strong' | 'sub' = '') =>
    `<div class="pair${kind ? ` ${kind}` : ''}"><span>${label}</span><span>${escapeHtml(value)}</span></div>`;
  const note = (text: string) => `<div class="note">${text}</div>`;
  /** A figure with a dotted line to its value, as on the screen. */
  const leader = (label: string, value: string, kind: '' | 'strong' | 'indent' | 'total' = '') =>
    `<div class="leader${kind ? ` ${kind}` : ''}"><span>${label}</span><i></i><span>${escapeHtml(value)}</span></div>`;
  const summary = reportSummary(report.totals);
  const lastMinute = new Date(new Date(report.range.to).getTime() - 60_000).toISOString();
  const products = byProduct && report.products?.length
    ? `<table class="products"><thead><tr><th>${t('Наименование')}</th><th>${t('Кол-во')}</th><th>${t('Цена')}</th><th>${t('Итого')}</th></tr></thead><tbody>${
      report.products.map((row) => `<tr><td class="name">${escapeHtml(row.name)}</td><td>${row.quantity}</td><td>${money(row.price)}</td><td>${money(row.amount)}</td></tr>`).join('')
    }</tbody></table>` : '';
  const { totals, open } = report;
  const withService = totals.service > 0 || report.waiters.some((row) => (row.service ?? 0) > 0);

  // A waiter's service is a second line under the name: a fifth column does not fit on the tape.
  const waiters = report.waiters.map((row) => `<tr><td class="name">${t(row.name)}${withService
    ? `<div class="note">${t('Обсл.')}: ${escapeHtml(money(row.service ?? 0))}</div>` : ''}</td>
    <td>${row.checks}</td><td>${money(row.amount)}</td><td>${money(row.salary)}</td></tr>`).join('');

  const openBlock = open.orders
    ? openGroups(open).map(({ label, group }) => `<h3>${t(label)}</h3>${group.orders
      ? group.waiters.map((row) => pair(`${t(row.name)} · ${row.orders}`, money(row.amount))).join('')
        + pair(`${t('Сумма')} · ${group.orders}`, money(group.amount), 'sub')
      : note(t('Нет'))}`).join('') + pair(`${t('Всего открыто')} · ${open.orders}`, money(open.amount), 'strong')
    : note(t('Открытых заказов нет'));

  const sums = stationTotals(report.stations);
  const stationDiscounts = report.stations.every((row) => row.gross !== undefined) && sums.discount > 0;
  const stationBlock = !report.stations.length ? '' : `<div class="dash"></div><h2>${t('По цехам')}</h2>${stationDiscounts
    ? `<table><thead><tr><th>${t('Цех')}</th><th>${t('Сумма')}</th><th>${t('Скидка')}</th><th>${t('Итого')}</th></tr></thead><tbody>${
      report.stations.map((row) => `<tr><td class="name">${t(stationLabel(row.station, stations))}</td><td>${money(row.gross ?? row.amount)}</td>
        <td>${row.discount ? `−${money(row.discount)}` : '—'}</td><td>${money(row.amount)}</td></tr>`).join('')}</tbody></table>
      ${pair(t('Сумма по цехам'), money(sums.gross))}${pair(t('Скидка'), `−${money(sums.discount)}`)}${pair(t('Итого'), money(sums.amount), 'strong')}`
    : report.stations.map((row) => pair(t(stationLabel(row.station, stations)), money(row.amount))).join('')
      + pair(t('Итого'), money(sums.amount), 'strong')}`;

  const cancellations = report.cancellations;
  const cancelBlock = !cancellations ? '' : `<div class="dash"></div><h2>${t('Отмены')}</h2>${cancellations.rows.length
    ? cancellations.rows.map((row) => `<div class="cancel">
        ${pair(`${escapeHtml(row.name)} −${row.quantity}`, money(row.amount))}
        ${note([reportMoment(row.at, report.range), `№${displayOrderNumber(row.orderNumber)}`, cancellationPlace(row, raw), raw(row.waiter)]
          .map(escapeHtml).join(' · '))}
        ${row.by && row.by !== row.waiter ? note(`${t('Отменил')}: ${escapeHtml(row.by)}`) : ''}
        ${row.reason ? note(`${t('Причина')}: ${escapeHtml(row.reason)}`) : ''}
      </div>`).join('') + pair(`${t('Итого')} · ${cancellations.quantity} ${t('шт')}`, money(cancellations.amount), 'strong')
    : note(t('За период отмен нет'))}`;

  const html = `<!doctype html><html lang="${locale}"><head><meta charset="utf-8">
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
      <dt>${t('Заканчивая')}</dt><dd>${escapeHtml(reportStamp(lastMinute))}</dd>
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
      <tfoot><tr><td class="name">${t('Итого')}${withService ? `<div class="note">${t('Обсл.')}: ${escapeHtml(money(totals.service))}</div>` : ''}</td>
        <td>${totals.checks}</td><td>${money(totals.revenue)}</td><td>${money(totals.salary)}</td></tr></tfoot></table>`
      : note(t('За период нет закрытых чеков'))}
    <div class="dash"></div>
    <h2>${t('По типам заказов')}</h2>
    ${report.kinds.map((row) => pair(`${t(kindLabel(row.kind))} · ${row.checks}`, money(row.amount))).join('')}
    ${pair(`${t('Итого')} · ${totals.checks}`, money(totals.revenue), 'strong')}
    ${stationBlock}
    ${cancelBlock}
    <div class="dash"></div>
    <div class="center muted">${t('Напечатан')}: ${escapeHtml(receiptDateTime(new Date().toISOString()))}${printedBy ? ` · ${escapeHtml(printedBy)}` : ''}</div>
  </body></html>`;

  const target = window.open('', '_blank', 'width=380,height=640');
  if (!target) return;
  target.document.write(html);
  target.document.close();
  target.focus();
  setTimeout(() => { if (!target.closed) target.print(); }, 300);
}
