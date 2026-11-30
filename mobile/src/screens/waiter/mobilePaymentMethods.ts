/** Порт PWA mobilePaymentMethods: какие способы показать в мобильном листе оплаты. */
const MOBILE_METHODS = [
  { value: 'qr', label: 'QR-код' },
  { value: 'cash', label: 'Наличные' },
  { value: 'card', label: 'Карта' },
  { value: 'mixed', label: 'Смешанная' },
] as const;

export type MobilePaymentMethod = typeof MOBILE_METHODS[number]['value'];

/** Карта показывается отдельной кнопкой, только если нет наличных и рабочего QR. */
export function mobilePaymentMethods(enabled: readonly string[], hasQr: boolean, allowMixed: boolean) {
  const hasDirectOption = enabled.includes('cash') || (enabled.includes('qr') && hasQr);
  return MOBILE_METHODS.filter(({ value }) => {
    if (value === 'mixed') return allowMixed;
    if (value === 'card') return !hasDirectOption && enabled.includes(value);
    return enabled.includes(value);
  });
}
