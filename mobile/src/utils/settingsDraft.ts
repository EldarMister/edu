/** Send only locally changed fields, preserving newer server values elsewhere. */
export function changedSettingsFields<T extends object>(draft: T, baseline: T): Partial<T> {
  const patch: Partial<T> = {};
  for (const key of Object.keys(draft) as (keyof T)[]) {
    if (!Object.is(draft[key], baseline[key])) patch[key] = draft[key];
  }
  return patch;
}

/** PWA SettingsPage: card/QR processing fee, 0–100 % with up to four decimals; empty means 0, invalid → null. */
export function parseProcessingFeeRate(text: string): number | null {
  const normalized = text.trim().replace(',', '.');
  if (!normalized) return 0;
  if (!/^\d{1,3}(?:\.\d{1,4})?$/.test(normalized)) return null;
  const rate = Number(normalized);
  return rate <= 100 ? rate : null;
}

/** A save response must preserve edits entered while the request was in flight. */
export function mergeSavedSettingsDraft<T extends object>(submitted: T, current: T, saved: T) {
  const pendingEdits = changedSettingsFields(current, submitted);
  return { form: { ...saved, ...pendingEdits }, dirty: Object.keys(pendingEdits).length > 0 };
}

/** PWA ReceiptSettingsPage: logoTypes / logoLimit. */
export const RECEIPT_LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export const RECEIPT_LOGO_LIMIT = 500 * 1024;

/** Native pickers may omit the MIME type; fall back to the file extension. */
export function receiptLogoMime(mimeType?: string | null, name?: string | null): string | null {
  if (mimeType) return mimeType.toLowerCase();
  const extension = name?.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  return extension === 'png' ? 'image/png' : extension === 'jpg' || extension === 'jpeg' ? 'image/jpeg'
    : extension === 'webp' ? 'image/webp' : null;
}

/** PWA chooseLogo: PNG, JPG or WEBP up to 500 KB (an unknown size is checked after reading). */
export function receiptLogoAllowed(mime: string, size?: number | null): boolean {
  return (RECEIPT_LOGO_TYPES as readonly string[]).includes(mime) && (size == null || size <= RECEIPT_LOGO_LIMIT);
}

/** PWA captureLocation stores coordinates rounded to six decimals. */
export function geoCoordinate(value: number): number {
  return Number(value.toFixed(6));
}
