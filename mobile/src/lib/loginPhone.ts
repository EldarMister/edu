/**
 * The phone on the login screen: a country (Kyrgyzstan or Russia) and the local digits, shown with the
 * country's mask. What the server receives is the full number (+996XXXXXXXXX / +7XXXXXXXXXX); the server
 * also finds accounts saved without the international prefix.
 */
export type LoginCountry = {
  id: 'KG' | 'RU';
  code: '+996' | '+7';
  name: string;
  /** Local digits after the code. */
  digits: number;
  /** X marks a digit. */
  mask: string;
};

export const LOGIN_COUNTRIES: readonly LoginCountry[] = [
  { id: 'KG', code: '+996', name: 'Кыргызстан', digits: 9, mask: '(XXX) XXX XXX' },
  { id: 'RU', code: '+7', name: 'Россия', digits: 10, mask: '(XXX) XXX-XX-XX' },
];

export function loginCountry(id: LoginCountry['id']): LoginCountry {
  return LOGIN_COUNTRIES.find((country) => country.id === id) ?? LOGIN_COUNTRIES[0];
}

/** The local digits with the mask, as far as they go: "5551" → "(555) 1". */
export function formatLoginPhone(digits: string, country: LoginCountry): string {
  let out = '';
  let next = 0;
  for (const symbol of country.mask) {
    if (next >= digits.length) break;
    if (symbol === 'X') out += digits[next++];
    else out += symbol;
  }
  return out;
}

/**
 * Reads what was typed or pasted into the number field. A full number with its code (+996…, 996…, +7…, 8…)
 * or a Kyrgyz number with the leading 0 picks the country itself; anything else stays in `current`.
 */
export function parseLoginPhone(text: string, current: LoginCountry): { country: LoginCountry; digits: string } {
  const plus = text.trim().startsWith('+');
  const all = text.replace(/\D/g, '');
  const kg = loginCountry('KG');
  const ru = loginCountry('RU');
  if ((plus || all.length > kg.digits) && /^996\d{9}$/.test(all)) return { country: kg, digits: all.slice(3) };
  if ((plus || all.length > ru.digits) && /^7\d{10}$/.test(all)) return { country: ru, digits: all.slice(1) };
  if (!plus && /^8\d{10}$/.test(all)) return { country: ru, digits: all.slice(1) };
  if (!plus && current.id === 'KG' && /^0\d{9}$/.test(all)) return { country: kg, digits: all.slice(1) };
  return { country: current, digits: all.slice(0, current.digits) };
}

/** True once every digit of the country's number is there. */
export function loginPhoneComplete(digits: string, country: LoginCountry): boolean {
  return digits.length === country.digits;
}

/**
 * The login sent to the server: the full international number, or the digits alone while the number is
 * shorter than the country's (older accounts with a short login keep working).
 */
export function loginPhoneValue(digits: string, country: LoginCountry): string {
  return loginPhoneComplete(digits, country) ? country.code + digits : digits;
}
