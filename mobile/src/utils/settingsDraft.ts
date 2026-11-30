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
