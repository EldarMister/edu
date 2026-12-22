/** «12,5» → 12.5; null — not a percent from 0 to 100 with up to two decimals. */
export function parsePercent(value: string) {
  const text = value.trim().replace(',', '.');
  if (!/^\d{1,3}(?:\.\d{1,2})?$/.test(text) || Number(text) > 100) return null;
  return Number(text);
}

/** The columns of a table with clients, however the cafe or another POS calls them. */
const headings = {
  name: ['фио', 'имя', 'клиент', 'имя клиента', 'фамилия и имя'],
  cardNumber: ['номер карты', 'карта', '№ карты', 'штрихкод', 'номер карточки'],
  phone: ['телефон', 'номер телефона', 'моб. телефон', 'мобильный телефон'],
  group: ['группа', 'группа клиента', 'группа клиентов'],
  balance: ['бонусы', 'баланс', 'бонусный баланс', 'накоплено бонусов', 'бонусы, с'],
};
type Field = keyof typeof headings;
type Row = { name: string; cardNumber?: string; phone?: string; group?: string; balance?: number };

/** Rows of a table (first row — headings) as clients, and what is wrong with it. Row numbers are those of the table. */
export function clientRows(table: unknown[][]): { rows: Row[]; errors: { row: number; message: string }[] } {
  const text = (value: unknown) => String(value ?? '').trim();
  const titles = (table[0] ?? []).map((value) => text(value).toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' '));
  const at = Object.fromEntries((Object.keys(headings) as Field[]).map((field) =>
    [field, titles.findIndex((title) => headings[field].includes(title))])) as Record<Field, number>;
  if (at.name < 0) return { rows: [], errors: [{ row: 1, message: 'Нет столбца «ФИО». Скачайте шаблон и перенесите в него свой список' }] };
  const rows: Row[] = [], errors: { row: number; message: string }[] = [];
  table.slice(1).forEach((line, index) => {
    const value = (field: Field) => at[field] < 0 ? '' : text(line[at[field]]);
    const name = value('name'), cardNumber = value('cardNumber'), phone = value('phone'), group = value('group');
    const balance = value('balance').replace(/[\s\u00a0\u202f]|с$/g, '').replace(',', '.');
    if (![name, cardNumber, phone].some(Boolean) || name.toLowerCase() === 'итого') return;
    const problem = !name ? 'не указано имя' : name.length > 100 ? 'слишком длинное имя'
      : cardNumber && !/^[\d\s-]{4,30}$/.test(cardNumber) ? 'номер карты должен состоять из цифр'
      : balance && !(Number(balance) >= 0) ? 'бонусы — число не меньше нуля' : '';
    if (problem) { errors.push({ row: index + 2, message: problem }); return; }
    rows.push({ name, ...(cardNumber && { cardNumber }), ...(phone && { phone }), ...(group && { group }),
      ...(balance && Number(balance) > 0 && { balance: Math.round(Number(balance) * 100) / 100 }) });
  });
  return { rows, errors };
}

type Figures = { day: string; revenue: number; profit: number | null; checks: number; spent: number; earned: number };
export type Step = 'day' | 'week' | 'month';

/** Days of the report added up by weeks (from Monday) or months. */
export function grouped(days: Figures[], step: Step): (Figures & { avgCheck: number })[] {
  const groups = new Map<string, Figures>();
  for (const row of days) {
    let key = row.day;
    if (step === 'month') key = row.day.slice(0, 7) + '-01';
    if (step === 'week') {
      const date = new Date(row.day + 'T00:00:00Z');
      date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
      key = date.toISOString().slice(0, 10);
    }
    const sum = groups.get(key);
    if (!sum) groups.set(key, { ...row, day: key });
    else {
      sum.revenue += row.revenue;
      if (sum.profit != null) sum.profit += row.profit ?? 0;
      sum.checks += row.checks;
      sum.spent += row.spent;
      sum.earned += row.earned;
    }
  }
  return [...groups.values()].map((row) => ({ ...row, avgCheck: row.checks ? row.revenue / row.checks : 0 }));
}
