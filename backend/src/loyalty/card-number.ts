import { randomInt } from 'node:crypto';

/** The Luhn check digit: a cashier who mistypes one digit gets «not found», not somebody else's card. */
function checkDigit(digits: string) {
  let sum = 0;
  for (let index = digits.length - 1, double = true; index >= 0; index -= 1, double = !double) {
    const value = Number(digits[index]) * (double ? 2 : 1);
    sum += value > 9 ? value - 9 : value;
  }
  return String((10 - (sum % 10)) % 10);
}

/** An ordo + card: seven random digits and a check digit. It never starts with zero, so a spreadsheet keeps it whole. */
export function newCardNumber() {
  const body = String(randomInt(1_000_000, 10_000_000));
  return body + checkDigit(body);
}

export function isOrdoCard(value: string) {
  return /^\d{8}$/.test(value) && checkDigit(value.slice(0, 7)) === value[7];
}

/** What was scanned or typed: «4182 0937» and «4182-0937» are the same card. */
export const cardDigits = (value: string) => value.replace(/[\s-]/g, '');
