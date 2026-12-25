import QRCode from 'qrcode';
import type { Receipt } from '@/types';
import { discountLines, displayOrderNumber, money, orderItemDisplayName, paymentMethodLabel, receiptModifierLines, taxRateLabel } from '@/lib/format';
import { translate, type TFunc } from '@/lib/i18n';
import { receiptDateTime, receiptFooterText, receiptHeader, receiptPaymentParts, receiptPrintSettings } from '@/lib/receipt';

/** Данные фискального чека от ККМ — если переданы, печатается фискальный чек, а не товарный. */
export interface FiscalPrintData {
  simulated?: boolean;
  receiptNumber?: string;
  sign?: string;
  /** QR ГНС: data URL картинки или строка/ссылка для проверки (тогда QR рисуется локально). */
  qrCode?: string;
}

/**
 * Открывает окно печати с чеком для термопринтера 58–80 мм.
 * `preliminary: true` печатает счёт — без блока оплаты, с пометкой, что это не фискальный документ.
 * `fiscal` задан — печатается фискальный чек (заголовок, номер, ФП и QR ГНС) вместо товарного.
 */
export async function printReceipt(
  r: Receipt,
  targetWindow?: Window | null,
  opts: { preliminary?: boolean; fiscal?: FiscalPrintData; onAfterPrint?: () => void } = {},
) {
  const preliminary = opts.preliminary ?? false;
  const fiscal = preliminary ? undefined : opts.fiscal;
  const { receiptLanguage } = receiptPrintSettings(r);
  const t: TFunc = (label) => translate(receiptLanguage, label);
  const header = receiptHeader(r, !!fiscal && !fiscal.simulated);
  const dateStr = receiptDateTime(r.date);
  const orderNumber = displayOrderNumber(r.orderNumber);
  const receiptKind = t(preliminary ? 'Счёт' : fiscal?.simulated ? 'Тестовый чек' : fiscal ? 'Фискальный чек' : 'Товарный чек');
  const orderPlace = r.source === 'delivery' || r.source === 'pickup' ? t(r.source === 'pickup' ? 'Самовывоз' : 'Доставка') : `${t('Стол')} ${r.tableNumber}`;
  const waiter = r.source === 'delivery' && r.waiter === 'Онлайн-заказ' ? t(r.waiter) : r.waiter;
  const itemRow = (it: Receipt['items'][number]) =>
    `<tr><td class="item-name">${[orderItemDisplayName(it), ...receiptModifierLines(it)].map(escapeHtml).join('<br>')}</td><td class="c">${it.quantity}</td><td class="r">${money(
      it.priceSnapshot,
    )}</td><td class="r">${money(it.finalPrice)}</td></tr>`;
  // Гостевая система: у стола несколько гостей — блюда каждого под его именем и с его суммой.
  const guests = [...new Set(r.items.map((it) => it.guestNumber ?? 1))].sort((left, right) => left - right);
  const rows = guests.length > 1 && r.items.some((it) => it.guestNumber)
    ? guests.map((guest) => {
      const own = r.items.filter((it) => (it.guestNumber ?? 1) === guest);
      const sum = own.reduce((total, it) => total + Number(it.finalPrice), 0);
      return `<tr class="guest"><td colspan="3">${t('Гость')} ${guest}</td><td class="r">${money(sum)}</td></tr>${own.map(itemRow).join('')}`;
    }).join('')
    : r.items.map(itemRow).join('');

  // Блок фискального чека: номер, фискальный признак и QR ГНС (рисуем локально из ссылки/строки).
  const fiscalBlock = fiscal ? await buildFiscalBlock(fiscal, t) : '';

  const html = `<!doctype html><html lang="${receiptLanguage}"><head><meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${receiptKind} ${escapeHtml(orderNumber)}</title>
  <style>
    @page { size: auto; margin: 0; }
    * { box-sizing: border-box; }
    body { width: 80mm; max-width: 100%; margin: 0 auto; padding: 6mm 3mm 7mm; color: #000; background: #fff; font-family: Arial, sans-serif; font-size: 13px; font-weight: 400; line-height: 1.28; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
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
    ${r.receiptLogoData ? `<img class="receipt-logo" src="${escapeHtml(r.receiptLogoData)}" alt="${t('Логотип на чеке')}" />` : ''}
    ${header.cafeName ? `<h1>${escapeHtml(header.cafeName)}</h1>` : ''}
    <div class="receipt-kind">${receiptKind}</div>
    ${header.address ? `<div class="center muted">${escapeHtml(header.address)}</div>` : ''}
    ${header.phones ? `<div class="center muted">${escapeHtml(header.phones)}</div>` : ''}
    ${r.instagram ? `<div class="center muted">Instagram: ${escapeHtml(r.instagram)}</div>` : ''}
    ${r.website ? `<div class="center muted">${t('Сайт')}: ${escapeHtml(r.website)}</div>` : ''}
    <div class="center muted">${dateStr}</div>
    <div class="dash"></div>
    <div class="order-meta">${escapeHtml(orderNumber)} · ${escapeHtml(orderPlace)} · ${escapeHtml(waiter)}</div>
    <div class="dash"></div>
    <table><colgroup><col style="width:48%"><col style="width:14%"><col style="width:18%"><col style="width:20%"></colgroup><thead><tr><th>${t('Наименование')}</th><th class="c">${t('Кол-во')}</th><th class="r">${t('Цена')}</th><th class="r">${t('Сумма')}</th></tr></thead><tbody>${rows}</tbody></table>
    <div class="solid"></div>
    ${Number(r.discountAmount) > 0 ? `<div class="pair"><span>${t('Сумма')}</span><span>${money(r.totalAmount)}</span></div>` : ''}
    ${discountLines(r).map(({ name, label, amount }) => `<div class="pair"><span>${escapeHtml(name ?? t(label))}</span><span>−${money(amount)}</span></div>`).join('')}
    ${Number(r.serviceChargeAmount) > 0 ? `<div class="pair"><span>${t('Обслуживание')}</span><span>${money(r.serviceChargeAmount)}</span></div>` : ''}
    ${Number(r.deliveryFee) > 0 ? `<div class="pair"><span>${t('Доставка')}</span><span>${money(r.deliveryFee ?? 0)}</span></div>` : ''}
    ${(r.packagingCharges ?? []).map((line) => `<div class="pair"><span>${t('Упаковка')}: ${escapeHtml(line.name)} × ${Number(line.quantity)}</span><span>${money(line.amount)}</span></div>`).join('')}
    ${Number(r.roundingAmount) > 0 ? `<div class="pair"><span>${t('Округление')}</span><span>−${money(r.roundingAmount ?? 0)}</span></div>` : ''}
    <div class="total"><span>${t('Итого')}</span><span>${money(r.finalAmount)}</span></div>
    ${!preliminary && !fiscal && r.receiptPrintTaxTotals ? (r.taxes ?? []).map((tax) =>
      `<div class="pair"><span>${t('Продажи по налогу')} · ${escapeHtml(tax.name)} (${taxRateLabel(tax.rate)})</span><span>${money(tax.salesAmount)}</span></div>`
    ).join('') : ''}
    ${preliminary || fiscal ? '' : (r.taxes ?? []).map((tax) =>
      `<div class="pair"><span>${t('В т. ч.')} ${escapeHtml(tax.name)} (${taxRateLabel(tax.rate)})</span><span>${money(tax.amount)}</span></div>`
    ).join('')}
    <div class="solid"></div>
    ${preliminary ? '' : paymentBlock(r, t)}
    ${!preliminary && r.loyalty ? `<div class="pair"><span>${t('Клиент')}</span><span>${escapeHtml(r.loyalty.client)}</span></div>${
      Number(r.loyalty.earned) > 0 ? `<div class="pair"><span>${t('Начислено бонусов')}</span><span>+${money(r.loyalty.earned)}</span></div>` : ''}` : ''}
    ${fiscalBlock}
    ${!preliminary && !fiscal && r.receiptPrintComment && r.comment?.trim() ?
      `<div style="white-space:pre-wrap;overflow-wrap:anywhere">${t('Комментарий')}: ${escapeHtml(r.comment.trim())}</div>` : ''}
    <div class="dash"></div>
    <div class="center footer">${preliminary ? t('Счёт. Не является фискальным документом.') : escapeHtml(receiptFooterText(r.thanks, receiptLanguage))}</div>
  </body></html>`;

  const w = targetWindow ?? window.open('', '_blank', 'width=380,height=640');
  if (!w) return;
  w.document.write(html);
  w.document.close();
  let afterPrintHandled = false;
  const handleAfterPrint = () => {
    if (afterPrintHandled) return;
    afterPrintHandled = true;
    opts.onAfterPrint?.();
  };
  w.addEventListener?.('afterprint', handleAfterPrint, { once: true });
  w.focus();
  setTimeout(async () => {
    if (w.closed) return;
    await Promise.allSettled(Array.from(w.document.images ?? []).map((image) => image.decode?.()));
    if (!w.closed) w.print();
  }, 300);
}

/** Фискальный блок чека: номер, ФП и QR ГНС (картинка генерируется из ссылки/строки). */
async function buildFiscalBlock(fiscal: FiscalPrintData, t: TFunc): Promise<string> {
  const lines: string[] = ['<div class="dash"></div>'];
  if (fiscal.receiptNumber) {
    lines.push(`<div class="pair"><span>${t(fiscal.simulated ? 'Тестовый чек №' : 'Фискальный чек №')}</span><span>${escapeHtml(fiscal.receiptNumber)}</span></div>`);
  }
  if (fiscal.sign) {
    lines.push(`<div class="pair"><span>${t('ФП')}</span><span>${escapeHtml(fiscal.sign)}</span></div>`);
  }
  const qrSrc = fiscal.simulated ? null : await fiscalQrSrc(fiscal.qrCode);
  if (qrSrc) {
    lines.push(`<img class="fiscal-qr" src="${escapeHtml(qrSrc)}" alt="${t('QR-код проверки фискального чека')}"/>`);
  }
  return lines.join('');
}

/** Готовый src картинки QR: data URL — как есть; ссылка/строка — рисуем QR локально. */
async function fiscalQrSrc(qrCode?: string): Promise<string | null> {
  if (!qrCode) return null;
  if (qrCode.startsWith('data:image')) return qrCode;
  try {
    return await QRCode.toDataURL(qrCode, { margin: 1, width: 300 });
  } catch {
    return null;
  }
}

/** Для каждой части оплаты выделена строка, чтобы суммы поместились на термоленте. */
function paymentBlock(r: Receipt, t: TFunc): string {
  const rows = receiptPaymentParts(r).map(({ method, amount }) =>
    `<div class="pair payment"><span>${escapeHtml(t(paymentMethodLabel(method)))}</span><span>${money(amount)}</span></div>`).join('');
  return rows ? `<div class="muted">${t('Оплата')}</div>${rows}`
    : `<div class="pair payment"><span>${t('Оплата')}</span><span>—</span></div>`;
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}
