import { money } from '@/lib/format';
import { translate } from '@/lib/i18n';
import { receiptDateTime } from '@/lib/receipt';
import { useLocale } from '@/store/locale';
import { kindLabel, reportPayments, stationLabel, type TerminalReportData } from './reportData';

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Opens the print dialog with the cashier's report laid out for a 58–80 mm receipt printer. */
export function printTerminalReport(
  report: TerminalReportData, { cashier, stations }: { cashier: string; stations?: { id: string; name: string }[] },
) {
  const locale = useLocale.getState().locale;
  const t = (label: string) => escapeHtml(translate(locale, label));
  const pair = (label: string, value: string, strong = false) =>
    `<div class="pair${strong ? ' strong' : ''}"><span>${label}</span><span>${escapeHtml(value)}</span></div>`;
  const { totals, open } = report;

  const waiters = report.waiters.map((row) =>
    `<tr><td class="name">${t(row.name)}</td><td>${row.checks}</td><td>${money(row.amount)}</td><td>${money(row.salary)}</td></tr>`).join('');

  const html = `<!doctype html><html lang="${locale}"><head><meta charset="utf-8">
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
    <div class="center muted">${t('Напечатан')}: ${escapeHtml(receiptDateTime(new Date().toISOString()))}${cashier ? ` · ${escapeHtml(cashier)}` : ''}</div>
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
      <tfoot><tr><td class="name">${t('Итого')}</td><td>${totals.checks}</td><td>${money(totals.revenue)}</td><td>${money(totals.salary)}</td></tr></tfoot></table>`
      : `<div class="muted">${t('За период нет закрытых чеков')}</div>`}
    <div class="dash"></div>
    <h2>${t('По типам заказов')}</h2>
    ${report.kinds.map((row) => pair(`${t(kindLabel(row.kind))} · ${row.checks}`, money(row.amount))).join('')}
    ${report.stations.length ? `<div class="dash"></div><h2>${t('По цехам')}</h2>
      ${report.stations.map((row) => pair(t(stationLabel(row.station, stations)), money(row.amount))).join('')}` : ''}
  </body></html>`;

  const target = window.open('', '_blank', 'width=380,height=640');
  if (!target) return;
  target.document.write(html);
  target.document.close();
  target.focus();
  setTimeout(() => { if (!target.closed) target.print(); }, 300);
}
