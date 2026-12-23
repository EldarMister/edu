/** «31052001», as it is being typed → «31.05.2001». */
export const birthdayMask = (typed: string) =>
  typed.replace(/\D/g, '').slice(0, 8).replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2}\.\d{2})(\d)/, '$1.$2');

/** «31.05.2001» → «2001-05-31»; null — no such day, before 1900 or not yet come. */
export function birthdayOf(text: string, today = new Date()) {
  const match = text.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (!match) return null;
  const [day, month, year] = match.slice(1).map(Number);
  const date = new Date(year, month - 1, day);
  const real = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  return real && year >= 1900 && date <= today ? `${match[3]}-${match[2]}-${match[1]}` : null;
}

export const birthdayText = (iso: string) => iso.split('-').reverse().join('.');
