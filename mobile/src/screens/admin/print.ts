import * as Print from 'expo-print';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import QRCode from 'qrcode';
import type { Receipt } from '@/types';
import type { FiscalResult } from '@/services/api/admin';
import { translate } from '@/lib/i18n';
import { receiptDateTime, receiptFooterText, receiptHeader, receiptPaymentParts, receiptPrintSettings, receiptTaxTotals } from '@/lib/receipt';
import { discountLines, displayOrderNumber, money, orderItemDisplayName, paymentMethodLabel, receiptModifierLines, taxRateLabel } from '@/utils/format';
import { waitForNativePrintReturn } from './nativePrintLifecycle';

const escape = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export async function printNativeTestReceipt(title: string) {
  const text = escape(title);
  const html = '<!doctype html><meta charset="utf-8"><title>' + text
    + '</title><p style="width:48mm;margin:5mm auto;font:14px sans-serif">EDU POS · ' + text + '</p>';
  await waitForNativePrintReturn(() => Print.printAsync({ html }));
}

const imageData = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

function fiscalQr(value: string | undefined): string {
  if (!value) return '';
  if (imageData.test(value)) return `<img width="140" height="140" src="${escape(value)}">`;
  const { modules } = QRCode.create(value, { errorCorrectionLevel: 'M' });
  const path: string[] = [];
  for (let row = 0; row < modules.size; row += 1) {
    for (let column = 0; column < modules.size; column += 1) {
      if (modules.get(row, column)) path.push(`M${column + 4},${row + 4}h1v1h-1z`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 ${modules.size + 8} ${modules.size + 8}"><rect width="100%" height="100%" fill="white"/><path d="${path.join('')}" fill="black"/></svg>`;
}

export async function printNativeReceipt(r: Receipt, preliminary = false, result?: FiscalResult | null, signal?: AbortSignal) {
  const fiscal = !preliminary && result?.success ? result : undefined;
  const receiptLanguage = receiptPrintSettings(r).receiptLanguage;
  const t = (label: string) => escape(translate(label, receiptLanguage));
  const header = receiptHeader(r, !!fiscal && !fiscal.simulated);
  const dateStr = receiptDateTime(r.date);
  const orderNumber = displayOrderNumber(r.orderNumber);
  const receiptKind = t(preliminary ? 'Счёт' : fiscal?.simulated ? 'Тестовый чек' : fiscal ? 'Фискальный чек' : 'Товарный чек');
  const orderPlace = (r.source === 'delivery' || r.source === 'pickup') ? translate(r.source === 'pickup' ? 'Самовывоз' : 'Доставка', receiptLanguage) : `${translate('Стол', receiptLanguage)} ${r.tableNumber}`;
  const waiter = r.source === 'delivery' && r.waiter === 'Онлайн-заказ' ? translate(r.waiter, receiptLanguage) : r.waiter;
  const itemRow = (item: Receipt['items'][number]) => (
    `<tr><td class="item-name">${[orderItemDisplayName(item), ...receiptModifierLines(item)].map(escape).join('<br>')}</td><td class="c">${item.quantity}</td>
      <td class="r">${money(item.priceSnapshot)}</td><td class="r">${money(item.finalPrice)}</td></tr>`
  );
  // Guest system: with several guests each one's dishes stand under the guest's name and sum.
  const guests = [...new Set(r.items.map((item) => item.guestNumber ?? 1))].sort((left, right) => left - right);
  const rows = guests.length > 1 && r.items.some((item) => item.guestNumber)
    ? guests.map((guest) => {
      const own = r.items.filter((item) => (item.guestNumber ?? 1) === guest);
      const sum = own.reduce((total, item) => total + Number(item.finalPrice), 0);
      return `<tr class="guest"><td colspan="3">${t('Гость')} ${guest}</td><td class="r">${money(sum)}</td></tr>${own.map(itemRow).join('')}`;
    }).join('')
    : r.items.map(itemRow).join('');
  const fiscalBlock = fiscal ? `<div class="dash"></div><div class="pair"><span>${t(fiscal.simulated ? 'Тестовый чек №' : 'Фискальный чек №')}</span>
    <span>${escape(fiscal.fiscalReceiptNumber)}</span></div><div class="pair"><span>${t('ФП')}</span><span>${escape(fiscal.fiscalSign)}</span></div>
    ${fiscal.simulated ? '' : fiscalQr(fiscal.qrCode)}` : '';
  // A row per part, so the amounts fit the tape.
  const paymentRows = receiptPaymentParts(r).map(({ method, amount }) =>
    `<div class="pair payment"><span>${t(paymentMethodLabel(method))}</span><span>${money(amount)}</span></div>`).join('');
  const payment = paymentRows ? `<div class="muted">${t('Оплата')}</div>${paymentRows}`
    : `<div class="pair payment"><span>${t('Оплата')}</span><span>—</span></div>`;
  const html = `<!doctype html><html lang="${receiptLanguage}"><head><meta charset="utf-8"><title>${receiptKind} ${escape(orderNumber)}</title>
  <style>
    @page { size: 80mm auto; margin: 0; }
    * { box-sizing: border-box; }
    body { width: 80mm; margin: 0 auto; padding: 6mm 3mm 7mm; color: #000; background: #fff; font-family: Arial, sans-serif; font-size: 13px; font-weight: 400; line-height: 1.28; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    h1 { font-family: Arial, sans-serif; font-size: 21px; line-height: 1.1; text-align: center; margin: 0 0 5px; font-weight: 700; letter-spacing: -0.4px; }
    .receipt-logo { display: block; max-width: 45mm; max-height: 20mm; width: auto; height: auto; margin: 0 auto 7px; object-fit: contain; }
    .receipt-kind { text-align: center; font-family: Arial, sans-serif; font-size: 15px; font-weight: 700; margin: 0 0 5px; }
    .muted { font-size: 12px; font-weight: 400; }
    .center { text-align: center; }
    .dash { border: 0; border-top: 1px dashed #111; margin: 9px 0; height: 0; }
    .solid { border: 0; border-top: 1px solid #111; margin: 8px 0; height: 0; }
    table { width: 100%; border-collapse: collapse; }
    th { border-bottom: 1px solid #111; padding: 0 0 6px; font-family: Arial, sans-serif; font-size: 10px; font-weight: 700; text-align: left; white-space: nowrap; }
    td { border-bottom: 1px dashed #777; padding: 6px 0; vertical-align: top; font-weight: 400; }
    tbody tr:last-child td { border-bottom: 0; }
    .item-name { padding-right: 5px; overflow-wrap: anywhere; }
    tr.guest td { padding-top: 7px; font-weight: 700; }
    .c { text-align: center; width: 14%; white-space: nowrap; }
    .r { text-align: right; white-space: nowrap; }
    .order-meta { font-size: 13px; text-align: center; font-weight: 400; }
    .total { display: flex; justify-content: space-between; align-items: baseline; font-family: Arial, sans-serif; font-size: 20px; font-weight: 700; letter-spacing: -0.1px; }
    .pair { display: flex; justify-content: space-between; gap: 10px; margin: 5px 0; font-weight: 400; }
    .pair > :last-child { text-align: right; }
    .payment { gap: 5px; font-size: 11px; break-inside: avoid; }
    .fiscal-qr { display: block; width: 142px; height: 142px; margin: 11px auto 2px; image-rendering: pixelated; }
    .footer { margin-top: 11px; font-size: 13px; font-weight: 400; }
  </style></head><body>
    ${r.receiptLogoData && imageData.test(r.receiptLogoData) ? `<img class="receipt-logo" src="${escape(r.receiptLogoData)}" alt="${t('Логотип на чеке')}" />` : ''}
    ${header.cafeName ? `<h1>${escape(header.cafeName)}</h1>` : ''}
    <div class="receipt-kind">${receiptKind}</div>
    ${header.address ? `<div class="center muted">${escape(header.address)}</div>` : ''}
    ${header.phones ? `<div class="center muted">${escape(header.phones)}</div>` : ''}
    ${r.instagram ? `<div class="center muted">Instagram: ${escape(r.instagram)}</div>` : ''}
    ${r.website ? `<div class="center muted">${t('Сайт')}: ${escape(r.website)}</div>` : ''}
    <div class="center muted">${dateStr}</div>
    <div class="dash"></div>
    <div class="order-meta">${escape(orderNumber)} · ${escape(orderPlace)} · ${escape(waiter)}</div>
    <div class="dash"></div>
    <table><colgroup><col style="width:48%"><col style="width:14%"><col style="width:18%"><col style="width:20%"></colgroup><thead><tr><th>${t('Наименование')}</th><th class="c">${t('Кол-во')}</th><th class="r">${t('Цена')}</th><th class="r">${t('Сумма')}</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="solid"></div>
    ${Number(r.discountAmount) > 0 ? `<div class="pair"><span>${t('Сумма')}</span><span>${money(r.totalAmount)}</span></div>` : ''}
    ${discountLines(r).map(({ name, label, amount }) => `<div class="pair"><span>${escape(name ?? t(label))}</span><span>−${money(amount)}</span></div>`).join('')}
    ${Number(r.serviceChargeAmount) > 0 ? `<div class="pair"><span>${t('Обслуживание')}</span><span>${money(r.serviceChargeAmount)}</span></div>` : ''}
    ${Number(r.deliveryFee) > 0 ? `<div class="pair"><span>${t('Доставка')}</span><span>${money(r.deliveryFee ?? 0)}</span></div>` : ''}
    ${(r.packagingCharges ?? []).map((line) => `<div class="pair"><span>${t('Упаковка')}: ${escape(line.name)} × ${Number(line.quantity)}</span><span>${money(line.amount)}</span></div>`).join('')}
    ${Number(r.roundingAmount) > 0 ? `<div class="pair"><span>${t('Округление')}</span><span>−${money(r.roundingAmount ?? 0)}</span></div>` : ''}
    <div class="total"><span>${t('Итого')}</span><span>${money(r.finalAmount)}</span></div>
    ${preliminary || fiscal ? '' : receiptTaxTotals(r).map((tax) =>
      `<div class="pair"><span>${t('Продажи по налогу')} · ${escape(tax.name)} (${taxRateLabel(tax.rate)})</span><span>${money(tax.salesAmount ?? 0)}</span></div>`
    ).join('')}
    ${preliminary || fiscal ? '' : (r.taxes ?? []).map((tax) =>
      `<div class="pair"><span>${t('В т. ч.')} ${escape(tax.name)} (${taxRateLabel(tax.rate)})</span><span>${money(tax.amount)}</span></div>`
    ).join('')}
    <div class="solid"></div>
    ${preliminary ? '' : payment}
    ${!preliminary && r.loyalty ? `<div class="pair"><span>${t('Клиент')}</span><span>${escape(r.loyalty.client)}</span></div>${
      Number(r.loyalty.earned) > 0 ? `<div class="pair"><span>${t('Начислено бонусов')}</span><span>+${money(r.loyalty.earned)}</span></div>` : ''}` : ''}
    ${fiscalBlock}
    ${!preliminary && !fiscal && r.receiptPrintComment && r.comment?.trim()
      ? `<div style="white-space:pre-wrap;overflow-wrap:anywhere">${t('Комментарий')}: ${escape(r.comment.trim())}</div>` : ''}
    <div class="dash"></div>
    <div class="center footer">${preliminary ? t('Счёт. Не является фискальным документом.') : escape(receiptFooterText(r.thanks, receiptLanguage))}</div>
  </body></html>`;

  await waitForNativePrintReturn(() => Print.printAsync({ html }), signal);
}

export async function shareCsv(filename: string, rows: (string | number | null)[][]) {
  const csv = rows.map((row) => row.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  await shareCsvText(filename, csv);
}

export async function shareCsvText(filename: string, csv: string, signal?: AbortSignal) {
  const directory = FileSystem.cacheDirectory;
  if (!directory) throw new Error('Не удалось создать файл отчёта');
  if (!(await Sharing.isAvailableAsync())) throw new Error('Экспорт файлов недоступен на этом устройстве');
  if (signal?.aborted) return;
  const path = `${directory}${filename.replace(/[^\p{L}\p{N}._-]/gu, '_')}.csv`;
  const content = csv.startsWith('\ufeff') ? csv : '\ufeff' + csv;
  await FileSystem.writeAsStringAsync(path, content, { encoding: FileSystem.EncodingType.UTF8 });
  if (signal?.aborted) return;
  await Sharing.shareAsync(path, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: 'Экспорт отчёта' });
}
