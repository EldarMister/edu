/**
 * One person — one spelling: «0555 12-34-56», «996555123456» and «+996 555 123 456» are the same number, so the search and
 * the import recognise it. A number of another country is kept with its own code.
 */
export function phoneNumber(value: string | null | undefined) {
  const digits = (value ?? '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length === 9) return `+996${digits}`;
  if (digits.length === 10 && digits.startsWith('0')) return `+996${digits.slice(1)}`;
  return `+${digits}`;
}

/** The digits to look for in a saved number: a cashier starts typing with the zero, which is not saved. */
export const phoneSearch = (digits: string) => digits.replace(/^(996|0)/, '');
