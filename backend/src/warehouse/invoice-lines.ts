import type { InvoicePackaging, InvoiceStock } from './invoice-packaging';

export interface InvoiceLineMatch {
  ingredientId: string | null;
  confidence: number;
  /** confirmed — пользователь уже подтверждал такое соответствие; name — совпадение по названию. */
  source: 'confirmed' | 'exact' | 'name' | null;
  candidates: { ingredientId: string; name: string; score: number }[];
}
export interface InvoiceLine {
  /** Название так, как оно напечатано в накладной. */
  name: string;
  /** Название без фасовки и служебных слов. */
  normalizedName?: string;
  unit: string;
  quantity: number | null;
  price: number | null;
  total: number | null;
  discount?: number | null;
  rowNumber?: number;
  packaging?: InvoicePackaging | null;
  stock?: InvoiceStock | null;
  /** 0…1: насколько строка прочитана надёжно. */
  confidence?: number;
  match?: InvoiceLineMatch;
  details?: string;
  tax?: { rate: number | null; amount: number | null; totalWithTax: number | null; needsReview: boolean };
  /** Страница документа (с 1), с которой прочитана строка. У таблиц не заполняется. */
  page?: number;
}
export interface InvoiceIssue {
  code: string;
  severity: 'critical' | 'warning';
  /** Индекс строки в lines, если замечание относится к позиции. */
  line?: number;
  message: string;
}
export interface InvoicePreview {
  lines: InvoiceLine[];
  supplier: string;
  /** Поставщик заведения, найденный по названию из накладной. Заполняет сервер после распознавания. */
  supplierId?: string | null;
  invoiceDate: string;
  number: string;
  currency: string;
  total: number | null;
  /** «Всего наименований: N» из документа. */
  lineCount: number | null;
  discount: number | null;
  warnings: string[];
  issues: InvoiceIssue[];
  /** Чем прочитан документ и сколько попыток понадобилось. */
  method?: 'table' | 'pdf-text' | 'ocr';
  attempts?: number;
  /** Сколько страниц в документе и на каких из них не найдено ни одной позиции. */
  pageCount?: number;
  emptyPages?: number[];
}

export const newInvoicePreview = (): InvoicePreview => ({
  lines: [], supplier: '', invoiceDate: '', number: '', currency: '', total: null, lineCount: null, discount: null, warnings: [], issues: [],
});

export function amount(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null;
  const raw = String(value ?? '').trim().replace(/\s*(?:KGS|сом(?:ов|а)?|с\.?|руб\.?|р\.?|₽|тг\.?|₸)$/iu, '').replace(/[\s  ]/g, '');
  if (!/^\d+(?:[.,]\d+)?$/.test(raw)) return null;
  const parsed = Number(raw.replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : null;
}

const headerNames = {
  name: /^(?:наименование|название|номенклатура|товар|продукт|ингредиент|описание|аталышы|товардын|item|product|name|description)/iu,
  unit: /^(?:ед(?:иниц|\s|\.|$)|фасовк|өлч|бирдик|unit|uom)/iu,
  quantity: /^(?:кол(?:ич|\s*[-–.]?\s*во)|кол\.?$|саны|qty|quantity|amount of)/iu,
  price: /^(?:цена|закупочная цена|стоимость за|баасы|баа$|price|unit price|unit cost)/iu,
  total: /^(?:сумма|общая сумма|стоимость|всего|итого|суммасы|amount|total|line total)/iu,
};
const numberHeading = /^(?:№|n[o°º]?\.?|#|п\s*\/?\s*п\.?|№\s*п\s*\/?\s*п\.?)$/iu;
const discountWord = /скидк|discount|арзандат/iu;
/** «Скидка», «Сумма скидки» — колонка скидки; «Сумма со скидкой» — уже итог строки. */
const discountHeading = { test: (value: string) => discountWord.test(value) && !/(?:со|с уч[её]том|после|без|with|after)\s+(?:скидк|discount)/iu.test(value) };
const footer = /^(?:всего|итог[оа]?|к оплате|сумма (?:накладной|к оплате)|жалпы|бардыгы|жыйынтыгы|grand total|total)(?:\s|:|$)/iu;
const skip = /^(?:в т\.?\s?ч|без\s+ндс|ндс|vat|всего наименований|всего позиций|товар отпустил|отпустил|получил|принял|скидка|подпись|сумма прописью)(?:[.:\s]|$)/iu;
const taxWord = /ндс|налог|vat|tax/iu;
const excludesTax = /без\s+(?:ндс|налог)|(?:excl|before|net).*?(?:vat|tax)|(?:vat|tax)\s*exclusive/iu;
const includesTax = /(?:^|\s)(?:с|вкл(?:ючая)?\.?)\s*(?:ндс|налог)|(?:incl|after|with).*?(?:vat|tax)|(?:vat|tax)\s*inclusive/iu;
const money = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

const ocrUnits = new Map([
  ['kr', 'кг'], ['кr', 'кг'], ['kг', 'кг'], ['кг', 'кг'],
  ['n', 'л'], ['wt', 'шт'], ['wт', 'шт'], ['wr', 'шт'], ['шт', 'шт'],
]);

export function checkInvoiceAmounts(preview: InvoicePreview, fromOcr: boolean) {
  if (fromOcr) for (const line of preview.lines) {
    line.unit = ocrUnits.get(line.unit.toLowerCase().replace(/\.$/u, '')) ?? line.unit;
  }
  const discrepancies = preview.lines.flatMap(line => {
    if (line.tax || line.quantity === null || line.price === null || line.total === null) return [];
    const expected = money(line.quantity * line.price - (line.discount ?? 0));
    return expected === money(line.total) ? [] : [{ line, expected, observed: line.total }];
  });
  if (fromOcr && discrepancies.length === 1 && preview.total !== null &&
    preview.lines.every(line => !line.tax && line.total !== null)) {
    const [{ line, expected, observed }] = discrepancies;
    const recognizedTotal = preview.lines.reduce((sum, row) => sum + (row.total ?? 0), 0);
    // A dropped decimal separator is recoverable only when the unit calculation and printed document total agree.
    if (Number.isInteger(observed) && observed / 100 === expected &&
      money(recognizedTotal - observed + expected) === money(preview.total)) {
      line.total = expected;
      preview.warnings.push(`«${line.name}» — восстановлен разделитель в сумме (${observed} → ${expected}) по цене, количеству и итогу накладной.`);
      return;
    }
  }
  for (const { line, expected, observed } of discrepancies) {
    preview.warnings.push(`«${line.name}» — цена × количество дают ${expected}, в строке указано ${observed}. Сверьте сумму с накладной.`);
  }
}

function sheetColumns(headers: string[]) {
  const ordinary = Object.fromEntries(Object.entries(headerNames).map(([key, regex]) => [key,
    headers.findIndex(value => regex.test(value) && !(key === 'unit' && /unit (price|cost)/i.test(value))
      && !((key === 'price' || key === 'total') && taxWord.test(value))
      && !((key === 'price' || key === 'total') && discountHeading.test(value)))])) as Record<keyof typeof headerNames, number>;
  return { ...ordinary, netPrice: headers.findIndex(v => headerNames.price.test(v) && excludesTax.test(v)),
    net: headers.findIndex(v => headerNames.total.test(v) && excludesTax.test(v)),
    grossPrice: headers.findIndex(v => headerNames.price.test(v) && includesTax.test(v)),
    gross: headers.findIndex(v => headerNames.total.test(v) && includesTax.test(v)),
    taxAmount: headers.findIndex(v => taxWord.test(v) && !excludesTax.test(v) && !includesTax.test(v)
      && /сумм|amount/iu.test(v)),
    taxRate: headers.findIndex(v => taxWord.test(v) && !excludesTax.test(v) && !includesTax.test(v)
      && /%|процент|ставк|rate/iu.test(v)),
    unspecifiedTax: headers.findIndex(v => /^(?:ндс|vat|налог|tax)$/iu.test(v)),
    rowNumber: headers.findIndex(v => numberHeading.test(v)),
    discount: headers.findIndex(v => discountHeading.test(v) && !/%|процент/iu.test(v)),
  };
}

function taxedLine(row: unknown[], cols: ReturnType<typeof sheetColumns>, line: InvoiceLine) {
  const netPrice = amount(row[cols.netPrice]);
  const suppliedNet = amount(row[cols.net]);
  const grossPrice = amount(row[cols.grossPrice]);
  const printedGross = amount(row[cols.gross]);
  const printedTax = amount(row[cols.taxAmount]);
  const unspecified = String(row[cols.unspecifiedTax] ?? '').trim();
  const rateText = String(row[cols.taxRate] ?? (/%|без\s/iu.test(unspecified) ? unspecified : '')).trim();
  let rate = /без\s+(?:ндс|налога)|exempt/iu.test(rateText) ? 0 : amount(rateText.replace(/%\s*$/u, ''));
  if (rate !== null && rate > 100) rate = null;
  const qty = line.quantity;
  const gross = printedGross ?? (grossPrice !== null && qty !== null ? money(grossPrice * qty) : null);
  let net = suppliedNet ?? (netPrice !== null && qty !== null ? money(netPrice * qty) : null);
  if (net === null && gross !== null) {
    if (printedTax !== null && printedTax <= gross) net = money(gross - printedTax);
    else if (rate !== null) net = money(gross / (1 + rate / 100));
  }
  if (net === null && rate === 0) net = line.total;
  const tax = printedTax ?? (gross !== null && net !== null && gross >= net ? money(gross - net) : null);
  if (rate === null && tax !== null && net !== null && net > 0) rate = money(100 * tax / net);
  const needsReview = (gross !== null && net !== null && tax !== null && Math.abs(net + tax - gross) > 0.011)
    || (rate !== null && tax !== null && net !== null && Math.abs(money(net * rate / 100) - tax) > 0.011)
    || (net === null && netPrice === null) || ((cols.taxRate >= 0 || !!unspecified) && rate === null);
  return { ...line, price: netPrice ?? (net !== null && qty ? net / qty : rate === 0 ? line.price : null), total: net,
    tax: { rate, amount: tax, totalWithTax: gross, needsReview } };
}

const months = ['январ', 'феврал', 'март', 'апрел', 'ма[йя]', 'июн', 'июл', 'август', 'сентябр', 'октябр', 'ноябр', 'декабр'];
const monthDate = new RegExp(`(?:^|[^\\d])(\\d{1,2})\\s+(${months.join('|')})[а-яё]*\\.?\\s+(\\d{4})`, 'iu');
const currencies: [RegExp, string][] = [
  [/(?:^|[^\p{L}])(?:kgs|сом(?:ов|а)?)(?![\p{L}])/iu, 'KGS'], [/(?:^|[^\p{L}])(?:rub|руб(?:л[а-я]*)?\.?)(?![\p{L}])|₽/iu, 'RUB'],
  [/(?:^|[^\p{L}])(?:kzt|тенге|тг\.?)(?![\p{L}])|₸/iu, 'KZT'], [/(?:^|[^\p{L}])usd(?![\p{L}])|\$/iu, 'USD'],
];

function isoDate(year: string, month: number, day: string) {
  const iso = [year, String(month).padStart(2, '0'), day.padStart(2, '0')].join('-');
  const stamp = new Date(iso + 'T00:00:00Z');
  return Number.isFinite(stamp.getTime()) && stamp.toISOString().startsWith(iso) ? iso : '';
}

function metadata(preview: InvoicePreview, source: string) {
  const supplier = /^(?:поставщик|продавец|отправитель|жөнөтүүчү|сатуучу|supplier|vendor)\s*[:\s]\s*(.+)/iu.exec(source);
  if (supplier && !preview.supplier) preview.supplier = supplier[1].replace(/^[\s—–\-:|.]+/u, '').trim().slice(0, 160);
  const date = /(?:дата|накладн[а-я]+|invoice|\bот)\s*.{0,40}?(\d{2})[./-](\d{2})[./-](\d{4})/iu.exec(source);
  if (date && !preview.invoiceDate) preview.invoiceDate = isoDate(date[3], Number(date[2]), date[1]);
  const worded = preview.invoiceDate ? null : monthDate.exec(source);
  if (worded) preview.invoiceDate = isoDate(worded[3], months.findIndex(month => new RegExp('^' + month, 'iu').test(worded[2])) + 1, worded[1]);
  if (!preview.number) {
    const number = /(?:накладн[а-я]*|сч[её]т[а-я\s-]*|фактура|invoice|ттн|акт)[^№#\d]{0,40}(?:№|#|n[o°º]\.?)\s*([\p{L}\d][\p{L}\d/-]{0,30})/iu.exec(source)
      ?? /^(?:№|#)\s*([\p{L}\d][\p{L}\d/-]{0,30})$/u.exec(source.trim());
    if (number) preview.number = number[1];
  }
  if (!preview.currency) {
    const named = /валюта\s*[:\s]\s*([A-Za-z]{3})(?![\p{L}])/iu.exec(source);
    preview.currency = named ? named[1].toUpperCase() : currencies.find(([pattern]) => pattern.test(source))?.[1] ?? '';
  }
  const count = /всего\s+(?:наименований|позиций)\s*[:\s]\s*(\d{1,4})(?!\d)/iu.exec(source);
  if (count) preview.lineCount = Number(count[1]);
  const discount = /^скидка\b.*?(\d[\d\s ]*(?:[.,]\d+)?)\s*(?:сом|kgs|с)?\.?\s*$/iu.exec(source);
  if (discount && !/%\s*$/u.test(source) && amount(discount[1]) !== null) preview.discount = amount(discount[1]);
}

const detailsHeading = /^(?:детали|примечание|комментарий|details|note)$/iu;

export function addSheet(preview: InvoicePreview, cells: unknown[][], writeoff = false, confidence?: (number | undefined)[]): boolean {
  let columns: ReturnType<typeof sheetColumns> | undefined;
  let detailsColumn = -1;
  cells.forEach((row, rowIndex) => {
    const values = row.map((value) => String(value ?? '').trim());
    if (!values.some(Boolean)) return;
    const first = values.find(Boolean) ?? '';
    const text = values.filter(Boolean).join(' ');
    metadata(preview, text);
    const detected = sheetColumns(values);
    if (detected.name >= 0 && detected.quantity >= 0 && (writeoff || [detected.price, detected.total, detected.netPrice, detected.net, detected.grossPrice, detected.gross].some(n => n >= 0))) {
      columns = detected;
      detailsColumn = writeoff ? values.findIndex((value) => detailsHeading.test(value)) : -1;
      return;
    }
    if (!columns) return;
    if (skip.test(first) || skip.test(text)) return;
    if (footer.test(first) || footer.test(values[columns.name] ?? '')) {
      if (excludesTax.test(first) && columns.gross >= 0) return;
      const printed = amount(row[columns.gross]) ?? values.map(amount).filter((value): value is number => value !== null).at(-1);
      if (printed !== undefined) preview.total = printed;
      return;
    }
    const name = values[columns.name];
    if (!name) {
      if ([columns.quantity, columns.price, columns.total].some(index => amount(row[index]) !== null)) preview.warnings.push(text.slice(0, 240));
      return;
    }
    if (!writeoff && ![columns.quantity, columns.price, columns.total].some(index => amount(row[index]) !== null)) {
      if (text !== name || row[columns.quantity] || row[columns.price] || row[columns.total]) preview.warnings.push(text.slice(0, 240));
      return;
    }
    const line: InvoiceLine = { name: name.slice(0, 240), unit: (values[columns.unit] ?? '').slice(0, 40),
      quantity: amount(row[columns.quantity]), price: amount(row[columns.price]), total: amount(row[columns.total]) };
    if (writeoff) {
      if (/\p{L}/u.test(name)) preview.lines.push({ ...line, details: values[detailsColumn]?.slice(0, 300) });
      return;
    }
    const rowNumber = /^\d{1,4}[.)]?$/u.test(values[columns.rowNumber] ?? '') ? parseInt(values[columns.rowNumber], 10) : undefined;
    if (rowNumber !== undefined) line.rowNumber = rowNumber;
    const discount = amount(row[columns.discount]);
    if (discount) line.discount = discount;
    if (confidence?.[rowIndex] !== undefined) line.confidence = confidence[rowIndex];
    const taxed = [columns.taxRate, columns.taxAmount, columns.unspecifiedTax, columns.grossPrice, columns.gross].some(n => n >= 0);
    preview.lines.push(taxed ? taxedLine(row, columns, line) : { ...line,
      price: amount(row[columns.netPrice]) ?? line.price, total: amount(row[columns.net]) ?? line.total });
  });
  return !!columns;
}

const unitToken = /^(?:шт\.?|кг|г|гр\.?|л|мл|уп\.?|упак\.?|кор\.?|пач\.?|бут\.?|бан\.?|меш\.?|мешок|даана|kg|pcs|ml|g|l)$/iu;
const numberToken = /^\d+(?:[.,]\d+)?$/u;

type Grouped = { value: number; tokens: number };
/** «1 050,00» в тексте — два слова. Перечисляет способы собрать числа из хвоста строки. */
function groupings(tokens: string[]): Grouped[][] {
  if (!tokens.length) return [[]];
  const result: Grouped[][] = [];
  const single = amount(tokens[0]);
  if (single !== null) for (const rest of groupings(tokens.slice(1))) result.push([{ value: single, tokens: 1 }, ...rest]);
  if (/^\d{1,3}$/u.test(tokens[0])) {
    for (let end = 1; end < tokens.length && end <= 3; end++) {
      const last = /^\d{3}(?:[.,]\d+)?$/u.test(tokens[end]);
      if (last) {
        const merged = amount(tokens.slice(0, end + 1).join(''));
        if (merged !== null) for (const rest of groupings(tokens.slice(end + 1))) result.push([{ value: merged, tokens: end + 1 }, ...rest]);
      }
      if (!/^\d{3}$/u.test(tokens[end])) break;
    }
  }
  return result;
}

/** Разбирает хвост строки «… количество [ед.] цена сумма». Арифметика выбирает верную группировку разрядов. */
function textRow(line: string) {
  const tokens = line.replace(/\s*(?:сом(?:ов|а)?|KGS|с\.?)$/iu, '').split(' ');
  let start = tokens.length;
  while (start > 0 && numberToken.test(tokens[start - 1]) && tokens.length - start < 8) start--;
  if (start === tokens.length) return null;
  const tail = tokens.slice(start);
  const options = groupings(tail);
  const plain = options.find(option => option.every(group => group.tokens === 1)) ?? options[0];
  const consistent = (q: number, p: number, t: number) => Math.abs(money(q * p) - money(t)) < 0.011;
  type Pick = { numbers: Grouped[]; skipped: number };
  const picks: Pick[] = options.flatMap(option => [3, 2].filter(size => option.length >= size).map(size => ({
    numbers: option.slice(-size), skipped: option.slice(0, -size).reduce((sum, group) => sum + group.tokens, 0) })));
  const exact = picks.filter(pick => pick.numbers.length === 3 && consistent(pick.numbers[0].value, pick.numbers[1].value, pick.numbers[2].value))
    .sort((a, b) => a.skipped - b.skipped)[0];
  // «Молоко 3 л 16,00 48,00»: the unit stands between the quantity and the price.
  if (!exact && start >= 2 && unitToken.test(tokens[start - 1]) && numberToken.test(tokens[start - 2])) {
    const quantity = amount(tokens[start - 2]);
    const fits = options.find(option => option.length === 2 && quantity !== null && consistent(quantity, option[0].value, option[1].value));
    const chosen = fits ?? (plain.length <= 2 ? plain : undefined);
    if (chosen) return { prefix: tokens.slice(0, start - 2).join(' '), unit: tokens[start - 1], quantity,
      price: chosen[0].value, total: chosen[1]?.value ?? null };
  }
  const legacy = plain.length >= 2 ? { numbers: plain.slice(-Math.min(3, plain.length)), skipped: Math.max(0, plain.length - 3) } : undefined;
  const chosen = exact ?? legacy ?? picks[0];
  if (!chosen) return null;
  return { prefix: tokens.slice(0, start + chosen.skipped).join(' '), unit: '',
    quantity: chosen.numbers[0].value, price: chosen.numbers[1].value, total: chosen.numbers[2]?.value ?? null };
}

// On paper invoices most rows end with quantity, unit price and line total. Keep the printed
// amounts independent so a discount or OCR disagreement is visible during review.
export function addInvoiceText(preview: InvoicePreview, text: string) {
  const uncertainTax = taxWord.test(text.replace(/без\s+(?:ндс|налог[а-я]*)/giu, ''));
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/[|¦]/g, ' ').replace(/\s+/g, ' ').trim();
    if (!line) continue;
    metadata(preview, line);
    if (skip.test(line)) continue;
    if (footer.test(line)) {
      const match = /([\d][\d\s]*(?:[,.]\d+)?)\s*(?:сом|KGS|с)?\s*$/iu.exec(line);
      if (match && amount(match[1]) !== null) preview.total = amount(match[1]);
      continue;
    }
    if (/^(?:дата|сч[её]т|накладная|поставщик|получатель|телефон|инн|итого|invoice|supplier|vendor)/iu.test(line)) continue;
    const tail = textRow(line);
    if (!tail) {
      if (/\p{L}/u.test(line) && /\s\d+[.,]\d+\s*$/u.test(line)) preview.warnings.push(line.slice(0, 240));
      continue;
    }
    const numbered = /^(\d{1,4})[.)]?\s+(?=\S)/u.exec(tail.prefix);
    const prefix = tail.prefix.trim().replace(/^\d+[.)]?\s+/u, '');
    // «Вода 5 л» ends with the size of one bottle, not with the unit column.
    const suffix = /(?:^|\s)(шт\.?|кг|г|л|мл|уп\.?|кор\.?|мешок|kg|pcs|ml|g|l)\s*$/iu.exec(prefix);
    const unit = suffix && !/\d\s*$/u.test(prefix.slice(0, suffix.index)) ? suffix : null;
    const name = (unit ? prefix.slice(0, unit.index) : prefix).trim();
    if (!/\p{L}/u.test(name)) continue;
    const row: InvoiceLine = { name: name.slice(0, 240), unit: unit?.[1] ?? tail.unit,
      quantity: tail.quantity, price: tail.price, total: tail.total };
    if (numbered && /\p{L}/u.test(prefix)) row.rowNumber = Number(numbered[1]);
    if (uncertainTax) {
      preview.warnings.push('Проверьте количество и суммы с налогом: ' + line.slice(0, 200));
      preview.lines.push({ ...row, quantity: null, price: null, total: null,
        tax: { rate: null, amount: null, totalWithTax: null, needsReview: true } });
    } else preview.lines.push(row);
  }
}

/** Слово документа с координатами: из текстового слоя PDF или из OCR. */
export type LayoutWord = { x: number; right: number; centerY: number; height: number; value: string; confidence?: number };
/** Колонки таблицы, найденные на странице. Нужны, чтобы продолжить таблицу на следующей странице без шапки. */
export type InvoiceLayout = { headings: string[]; starts: number[] };

export function tsvWords(tsv: string | null): LayoutWord[] {
  const words: LayoutWord[] = [];
  for (const line of (tsv ?? '').split('\n')) {
    const fields = line.split('\t');
    if (fields[0] !== '5' || !fields[11]?.trim()) continue;
    const [x, y, width, height] = fields.slice(6, 10).map(Number);
    const confidence = Number(fields[10]);
    words.push({ x, right: x + width, centerY: y + height / 2, height, value: fields[11].trim(),
      confidence: Number.isFinite(confidence) && confidence >= 0 ? confidence / 100 : undefined });
  }
  return words;
}

const headerContinuation = /^(?:(?:без|с|ндс|налога?|ставка|%|за|единицу|ед\.?|изм\.?|измерения|товара|продукта|сом|kgs|руб\.?|vat|tax|incl\.?|excl\.?)[\s,.]*)*$/iu;

function textLines(words: LayoutWord[]) {
  const rows: LayoutWord[][] = [];
  for (const word of [...words].sort((a, b) => a.centerY - b.centerY)) {
    const previous = rows.at(-1);
    if (previous && Math.abs(previous[0].centerY - word.centerY) < Math.max(4, Math.max(previous[0].height, word.height) * 0.6)) previous.push(word);
    else rows.push([word]);
  }
  rows.forEach(row => row.sort((a, b) => a.x - b.x));
  return rows;
}

/** Граница между колонками — самая широкая пустая полоса между их заголовками в строках таблицы. */
function columnStarts(columns: LayoutWord[], body: LayoutWord[]) {
  const height = body.length ? [...body].sort((a, b) => a.height - b.height)[body.length >> 1].height : 0;
  return columns.map((column, i) => {
    if (!i) return -Infinity;
    const previous = columns[i - 1];
    const fallback = (previous.right + column.x) / 2;
    const low = (previous.x + previous.right) / 2;
    const high = (column.x + column.right) / 2;
    const spans = body.filter(word => word.right > low && word.x < high).sort((a, b) => a.x - b.x);
    let cursor = low;
    let best: [number, number] | undefined;
    for (const span of [...spans, { x: high, right: high }]) {
      if (span.x - cursor > (best ? best[1] - best[0] : 0)) best = [cursor, span.x];
      cursor = Math.max(cursor, span.right);
    }
    return best && best[1] - best[0] >= Math.max(2, height * 0.5) ? (best[0] + best[1]) / 2 : fallback;
  });
}

/** Real invoices often put prices, totals and units in a different order. Use the
 * printed column headings and word coordinates whenever the page has a table.
 * Returns the table layout so a continuation page without a heading can reuse it. */
export function addInvoiceLayout(preview: InvoicePreview, source: LayoutWord[], text: string, writeoff = false,
  inherited?: InvoiceLayout): InvoiceLayout | undefined {
  const fallback = () => {
    if (!writeoff) { addInvoiceText(preview, text); return undefined; }
    for (const raw of text.split(/\r?\n/u)) {
      const line = raw.trim().replace(/^\d+[.)]?\s+/u, '');
      if (skip.test(line) || footer.test(line)) continue;
      const match = /^(.+?)\s+(\d+(?:[.,]\d+)?)\s+(шт\.?|кг|г|мл|л|порц\.?|kg|pcs|ml|g|l)\s*$/iu.exec(line);
      if (match && /\p{L}/u.test(match[1])) preview.lines.push({
        name: match[1].slice(0, 240), quantity: amount(match[2]), unit: match[3], price: null, total: null,
      });
    }
    return undefined;
  };
  // Table rulings reach OCR as stray bars and dashes; they are not cell content.
  const words = source.map(word => ({ ...word, value: word.value.replace(/^[|¦\[\]]+|[|¦\[\]]+$/gu, '') }))
    .filter(word => word.value && !/^[_—–\-=.·•:;'"`~]+$/u.test(word.value));
  const rows = textLines(words);
  const headerIndex = rows.findIndex(row => {
    const has = (pattern: RegExp) => row.some(word => pattern.test(word.value));
    return has(headerNames.name) && has(headerNames.quantity) && (writeoff || has(headerNames.price) || has(headerNames.total));
  });
  if (headerIndex < 0 && !inherited) return fallback();
  let headings: string[];
  let starts: number[];
  let bodyRows = rows;
  if (headerIndex >= 0) {
    // Printed Cyrillic «НДС» is often read as Latin HOC or HAC. Normalize only table headings.
    const header = rows[headerIndex].map(word => /^[нh][дaаoо][сc][.:,]?$/iu.test(word.value) ? { ...word, value: 'НДС' } : word);
    const columns: LayoutWord[] = [];
    for (const word of header) {
      const previous = columns.at(-1);
      const close = previous && word.x - previous.right < Math.max(10, word.height * 1.3);
      const startsColumn = Object.values(headerNames).some(pattern => pattern.test(word.value))
        || (writeoff && detailsHeading.test(word.value)) || discountHeading.test(word.value)
        || /^(?:№|n[o°º]|#|код|артикул|barcode|sku|ндс|налог|vat|tax|ставка)$/iu.test(word.value);
      const continues = previous && (/^(?:ндс|налог|vat|tax)$/iu.test(word.value)
        && /(?:без|(?:^|\s)с|сумма|ставка|incl\.?|excl\.?|rate|with)$/iu.test(previous.value)
        || /^(?:товара|продукта|ингредиента|единицу)$/iu.test(word.value) && /^(?:наименование|название|цена\s+за)$/iu.test(previous.value));
      if (previous && close && (!startsColumn || continues)) {
        previous.value += ' ' + word.value;
        previous.right = word.right;
      } else if (startsColumn) columns.push({ ...word });
    }
    bodyRows = rows.slice(headerIndex + 1);
    const tableEnd = bodyRows.findIndex(row => footer.test(row.map(word => word.value).join(' ')));
    starts = columnStarts(columns, (tableEnd < 0 ? bodyRows : bodyRows.slice(0, tableEnd)).flat());
    headings = columns.map(word => word.value.replace(/[,;:]+$/u, ''));
  } else ({ headings, starts } = { headings: [...inherited!.headings], starts: inherited!.starts });

  type Line = { y: number; height: number; values: string[]; confidence: number[] };
  const lines: Line[] = bodyRows.map(row => {
    const values = Array<string>(headings.length).fill('');
    for (const word of row) {
      let column = 0;
      const center = (word.x + word.right) / 2;
      while (column + 1 < starts.length && center >= starts[column + 1]) column++;
      values[column] += (values[column] ? ' ' : '') + word.value;
    }
    return { y: row.reduce((sum, word) => sum + word.centerY, 0) / row.length, height: Math.max(...row.map(word => word.height)), values,
      confidence: row.flatMap(word => word.confidence === undefined ? [] : [word.confidence]) };
  });
  if (headerIndex >= 0) {
    // A second heading line («товара», «изм.», «сом») and the «1 2 3 4…» column numbering belong to the heading.
    while (lines[0]?.values.some(Boolean) && lines[0].values.every(value => headerContinuation.test(value))) {
      lines.shift()!.values.forEach((value, i) => { if (value) headings[i] += ' ' + value; });
    }
    const numbering = lines[0]?.values.filter(Boolean) ?? [];
    if (numbering.length >= 3 && numbering.every((value, i) => value === String(i + 1))) lines.shift();
  }
  const detected = sheetColumns(headings);
  const numeric = [detected.quantity, detected.price, detected.total, detected.netPrice, detected.net, detected.grossPrice,
    detected.gross, detected.taxAmount].filter(index => index >= 0);
  const textOf = (line: Line) => line.values.filter(Boolean).join(' ');
  const barrier = (line: Line) => {
    const first = line.values.find(Boolean) ?? '';
    return footer.test(first) || skip.test(first) || skip.test(textOf(line));
  };
  const anchor = (line: Line) => numeric.some(index => amount(line.values[index]) !== null);

  // One printed row can take several text lines: a long name wraps while the numbers stay on one line.
  // The lines between two rows are divided at the widest vertical gap; with equal gaps they stay with the row above,
  // because a name usually continues under its numbers.
  const owner = lines.map((line, i) => !barrier(line) && anchor(line) ? i : -1);
  const stacked = (a: Line, b: Line) => Math.abs(a.y - b.y) <= Math.max(a.height, b.height) * 1.9;
  for (let i = 0; i < lines.length; i++) {
    if (owner[i] >= 0 || barrier(lines[i])) continue;
    let end = i;
    while (end + 1 < lines.length && owner[end + 1] < 0 && !barrier(lines[end + 1])) end++;
    const above = i > 0 && owner[i - 1] === i - 1 ? i - 1 : -1;
    const below = end + 1 < lines.length && owner[end + 1] === end + 1 ? end + 1 : -1;
    // split — the first line of the run that belongs to the row below.
    let split = end + 1;
    let widest = below >= 0 ? lines[below].y - lines[end].y : Infinity;
    for (let k = end; k >= i; k--) {
      const gap = k > i ? lines[k].y - lines[k - 1].y : above >= 0 ? lines[k].y - lines[above].y : Infinity;
      if (gap > widest) { widest = gap; split = k; }
    }
    // A row number printed beside a wrapped name marks the first line of the next row.
    for (let k = i; k <= end && detected.rowNumber >= 0; k++) if (/^\d{1,4}[.)]?$/u.test(lines[k].values[detected.rowNumber])) { split = k; break; }
    for (let k = i, previous = above; k < split && previous >= 0 && stacked(lines[previous], lines[k]); previous = k, k++) owner[k] = above;
    for (let k = end, next = below; k >= split && next >= 0 && stacked(lines[next], lines[k]); next = k, k--) owner[k] = below;
    i = end;
  }
  const cells: string[][] = [];
  const confidence: (number | undefined)[] = [undefined];
  const lastRow = owner.reduce((last, value, index) => value === index ? index : last, -1);
  const tableEnd = lines.findIndex((line, index) => index > lastRow && footer.test(line.values.find(Boolean) ?? ''));
  lines.forEach((line, index) => {
    if (owner[index] >= 0 && owner[index] !== index) return;
    // Text under the closing total (signatures, notes) is not part of the table.
    if (tableEnd >= 0 && index > tableEnd && !barrier(line)) return;
    const group = owner[index] === index ? lines.filter((_, k) => owner[k] === index) : [line];
    cells.push(headings.map((_, column) => group.map(part => part.values[column]).filter(Boolean).join(' ')
      .replace(/(\p{L})- (?=\p{Ll})/gu, '$1-')));
    const scores = group.flatMap(part => part.confidence);
    confidence.push(scores.length ? Math.round(scores.reduce((sum, value) => sum + value, 0) / scores.length * 100) / 100 : undefined);
  });
  const page = newInvoicePreview();
  addSheet(page, [headings, ...cells], writeoff, confidence);
  if (!page.lines.length && headerIndex >= 0) return fallback();
  for (const row of rows.slice(0, Math.max(0, headerIndex))) metadata(preview, row.map(word => word.value).join(' '));
  preview.lines.push(...page.lines);
  preview.warnings.push(...page.warnings);
  for (const key of ['supplier', 'invoiceDate', 'number', 'currency'] as const) if (!preview[key] && page[key]) preview[key] = page[key];
  if (page.total !== null) preview.total = page.total;
  if (page.lineCount !== null) preview.lineCount = page.lineCount;
  if (page.discount !== null) preview.discount = page.discount;
  return { headings, starts };
}

export function addInvoicePage(preview: InvoicePreview, text: string, tsv: string | null, writeoff = false, inherited?: InvoiceLayout) {
  return addInvoiceLayout(preview, tsvWords(tsv), text, writeoff, inherited);
}
