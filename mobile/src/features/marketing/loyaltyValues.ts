// Port of PWA features/admin/pages/marketing/loyalty-values.ts, and the reading of a CSV that the PWA leaves to SheetJS.
export const percentText = (value: number) => value.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + '%';
/** 12345678 → 1234 5678, as on the guest's phone. */
export const cardText = (card: string | null) => card?.length === 8 ? card.slice(0, 4) + ' ' + card.slice(4) : card ?? '';
export const validCard = (card: string) => /^[\d\s-]{4,30}$/.test(card);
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
  group: ['группа', 'группа клиента', 'группа клиентов'],
  balance: ['бонусы', 'баланс', 'бонусный баланс', 'накоплено бонусов', 'бонусы, с'],
};
type Field = keyof typeof headings;
type Row = { name: string; cardNumber?: string; group?: string; balance?: number };
export type ClientTable = { rows: Row[]; errors: { row: number; message: string }[] };

/** Rows of a table (first row — headings) as clients, and what is wrong with it. Row numbers are those of the table. */
export function clientRows(table: unknown[][]): ClientTable {
  const text = (value: unknown) => String(value ?? '').trim();
  const titles = (table[0] ?? []).map((value) => text(value).toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' '));
  const at = Object.fromEntries((Object.keys(headings) as Field[]).map((field) =>
    [field, titles.findIndex((title) => headings[field].includes(title))])) as Record<Field, number>;
  if (at.name < 0) return { rows: [], errors: [{ row: 1, message: 'Нет столбца «ФИО». Скачайте шаблон и перенесите в него свой список' }] };
  const rows: Row[] = [], errors: ClientTable['errors'] = [];
  table.slice(1).forEach((line, index) => {
    const value = (field: Field) => at[field] < 0 ? '' : text(line[at[field]]);
    const name = value('name'), cardNumber = value('cardNumber'), group = value('group');
    const balance = value('balance').replace(/[\s\u00a0\u202f]|с$/g, '').replace(',', '.');
    if (![name, cardNumber].some(Boolean) || name.toLowerCase() === 'итого') return;
    const problem = !name ? 'не указано имя' : name.length > 100 ? 'слишком длинное имя'
      : cardNumber && !validCard(cardNumber) ? 'номер карты должен состоять из цифр'
      : balance && !(Number(balance) >= 0) ? 'бонусы — число не меньше нуля' : '';
    if (problem) { errors.push({ row: index + 2, message: problem }); return; }
    rows.push({ name, ...(cardNumber && { cardNumber }), ...(group && { group }),
      ...(balance && Number(balance) > 0 && { balance: Math.round(Number(balance) * 100) / 100 }) });
  });
  return { rows, errors };
}

/** The most clients the server takes at a time. */
export const IMPORT_LIMIT = 2000;
/** What the import window says instead of the rows: too many of them or none. `t` keeps the figures out of the dictionary. */
export function importProblem({ rows, errors }: ClientTable, t: (text: string) => string = (text) => text) {
  if (rows.length > IMPORT_LIMIT) {
    return t('В таблице {count} клиентов. Загрузите её частями, до {limit} за раз').replace('{count}', String(rows.length)).replace('{limit}', String(IMPORT_LIMIT));
  }
  return !rows.length && !errors.length ? t('В таблице нет клиентов') : '';
}
/** Groups of the table that the cafe does not have. */
export function unknownGroups(rows: Row[], groups: { name: string }[]) {
  const names = new Set(groups.map(({ name }) => name.toLowerCase()));
  return [...new Set(rows.flatMap(({ group }) => group && !names.has(group.toLowerCase()) ? [group] : []))];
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
/** The step of the chart until one is chosen: long periods are shown by weeks and months. */
export function defaultStep({ from, to }: { from: string; to: string }): Step {
  const span = (Date.parse(to) - Date.parse(from)) / 86_400_000;
  return span > 120 ? 'month' : span > 45 ? 'week' : 'day';
}

// Windows-1251 from 0x80 to 0xBF; 0xC0–0xFF are «А»–«я» in a row.
const CYRILLIC = 'ЂЃ‚ѓ„…†‡€‰Љ‹ЊЌЋЏђ‘’“”•–—\u0098™љ›њќћџ\u00a0ЎўЈ¤Ґ¦§Ё©Є«¬\u00ad®Ї°±Ііґµ¶·ё№є»јЅѕї';

/** UTF-8, or null when the bytes are not that. Hermes has no TextDecoder that refuses a wrong byte. */
function utf8(bytes: Uint8Array) {
  const text: string[] = [];
  for (let at = 0; at < bytes.length;) {
    const first = bytes[at++];
    const more = first < 0x80 ? 0 : first >= 0xc2 && first < 0xe0 ? 1 : first >= 0xe0 && first < 0xf0 ? 2 : first >= 0xf0 && first < 0xf5 ? 3 : -1;
    if (more < 0 || at + more > bytes.length) return null;
    let code = more ? first & (0x3f >> more) : first;
    for (let step = 0; step < more; step++) {
      const next = bytes[at++];
      if ((next & 0xc0) !== 0x80) return null;
      code = (code << 6) | (next & 0x3f);
    }
    text.push(String.fromCodePoint(code));
  }
  return text.join('');
}

/** A CSV file as rows of cells. Excel in Russian saves tables in the old encoding, with «;» between the cells. */
export function csvTable(bytes: Uint8Array): string[][] {
  const text = (utf8(bytes) ?? Array.from(bytes, (byte) => byte < 0x80 ? String.fromCharCode(byte)
    : byte < 0xc0 ? CYRILLIC[byte - 0x80] : String.fromCharCode(0x410 + byte - 0xc0)).join('')).replace(/^\ufeff/, '');
  const [heading] = text.replace(/"[^"]*"/g, '').split(/\r?\n|\r/, 1);
  const count = (separator: string) => heading.split(separator).length;
  // A heading may hold a comma itself («Бонусы, с»), so it is the last to be believed.
  const separator = [';', '\t', ','].reduce((best, next) => count(next) > count(best) ? next : best);
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const endRow = () => { rows.push([...row, cell]); row = []; cell = ''; };
  for (let at = 0; at < text.length; at++) {
    const character = text[at];
    if (quoted) {
      if (character !== '"') cell += character;
      else if (text[at + 1] === '"') { cell += '"'; at++; }
      else quoted = false;
    } else if (character === '"' && !cell.trim()) { quoted = true; cell = ''; }
    else if (character === separator) { row.push(cell); cell = ''; }
    else if (character === '\n' || character === '\r') {
      if (character === '\r' && text[at + 1] === '\n') at++;
      endRow();
    } else cell += character;
  }
  if (cell || row.length) endRow();
  return rows;
}
