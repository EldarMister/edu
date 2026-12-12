import { checkInvoiceAmounts, type InvoiceIssue, type InvoicePreview } from './invoice-lines';
import { invoicePackaging } from './invoice-packaging';

const money = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const som = (value: number) => money(value).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const same = (a: number, b: number) => Math.abs(money(a) - money(b)) < 0.011;

/**
 * Программная сверка распознанной накладной. Ничего не дописывает и не исправляет:
 * только сообщает, где прочитанное не сходится само с собой или с итогами документа.
 */
export function validateInvoice(preview: InvoicePreview): InvoiceIssue[] {
  const issues: InvoiceIssue[] = [];
  const critical = (code: string, message: string, line?: number) => issues.push({ code, severity: 'critical', message, ...(line === undefined ? {} : { line }) });
  const warning = (code: string, message: string, line?: number) => issues.push({ code, severity: 'warning', message, ...(line === undefined ? {} : { line }) });

  preview.lines.forEach((line, index) => {
    const title = `«${line.name}»`;
    if (line.tax) {
      if (line.tax.needsReview) warning('tax_review', `${title} — сверьте налог и сумму с накладной.`, index);
    } else {
      if (line.quantity === null) critical('quantity_missing', `${title} — не удалось прочитать количество.`, index);
      else if (!(line.quantity > 0)) critical('quantity_invalid', `${title} — количество должно быть больше нуля.`, index);
      if (line.total === null && line.price === null) critical('amount_missing', `${title} — не удалось прочитать цену и сумму.`, index);
      if (line.quantity !== null && line.price !== null && line.total !== null &&
        !same(line.quantity * line.price - (line.discount ?? 0), line.total)) {
        critical('line_sum_mismatch', `${title} — ${line.quantity} × ${som(line.price)} дают ${som(line.quantity * line.price - (line.discount ?? 0))}, а в строке указано ${som(line.total)}.`, index);
      }
    }
    if (!line.unit.trim() && !line.packaging) warning('unit_missing', `${title} — в накладной не указана единица измерения.`, index);
    else if (!line.stock && line.quantity !== null) warning('unit_unclear', `${title} — единица «${line.unit}» без веса или объёма: выберите фасовку вручную.`, index);
  });

  const seen = new Map<string, number>();
  preview.lines.forEach((line, index) => {
    const key = JSON.stringify([(line.normalizedName ?? line.name).toLowerCase(), line.unit.toLowerCase(), line.quantity, line.price, line.total]);
    const first = seen.get(key);
    if (first === undefined) seen.set(key, index);
    else warning('duplicate_line', `«${line.name}» — такая же строка уже есть в позиции ${first + 1}. Проверьте, не прочитана ли она дважды.`, index);
  });

  const numbered = preview.lines.flatMap(line => line.rowNumber === undefined ? [] : [line.rowNumber]);
  if (numbered.length >= 2 && numbered.length * 2 >= preview.lines.length) {
    const repeated = [...new Set(numbered.filter((value, i) => numbered.indexOf(value) !== i))];
    if (repeated.length) critical('rows_duplicated', `Строки № ${repeated.join(', ')} прочитаны больше одного раза.`);
    const missing: number[] = [];
    const unique = [...new Set(numbered)].sort((a, b) => a - b);
    for (let value = unique[0] + 1; value < unique.at(-1)! && missing.length < 20; value++) if (!unique.includes(value)) missing.push(value);
    if (missing.length) critical('rows_missing', `В таблице не прочитаны строки № ${missing.join(', ')}.`);
  }
  if (preview.lineCount !== null && preview.lineCount !== preview.lines.length) {
    critical('line_count_mismatch', `В накладной указано наименований — ${preview.lineCount}, распознано — ${preview.lines.length}.`);
  }

  const amounts = preview.lines.map(line => line.tax ? line.tax.totalWithTax ?? line.total : line.total);
  if (preview.lines.length && amounts.every((value): value is number => value !== null)) {
    const sum = money(amounts.reduce((total, value) => total + value, 0));
    const net = money(preview.lines.reduce((total, line) => total + (line.total ?? 0), 0));
    if (preview.total === null) warning('total_missing', 'В документе не найдена итоговая сумма — сверьте её вручную.');
    else if (![sum, net, sum - (preview.discount ?? 0), net - (preview.discount ?? 0)].some(value => same(value, preview.total!))) {
      critical('total_mismatch', `Сумма позиций ${som(sum)} не совпадает с итогом накладной ${som(preview.total)}. Разница — ${som(Math.abs(sum - preview.total))}.`);
    }
  }
  return issues;
}

/** Меньше — лучше: сначала критические расхождения, затем число прочитанных строк и предупреждений. */
export function invoiceQuality(preview: InvoicePreview): [number, number, number] {
  const critical = preview.issues.filter(issue => issue.severity === 'critical').length;
  return [preview.lines.length ? critical : Number.MAX_SAFE_INTEGER, -preview.lines.length, preview.issues.length - critical];
}
export function betterInvoice(a: InvoicePreview, b: InvoicePreview) {
  const [x, y] = [invoiceQuality(a), invoiceQuality(b)];
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? a : b;
  return a;
}

/** Достраивает разбор: единицы после OCR, фасовки, пересчёт в базовые единицы, сверка и уверенность. */
export function finishInvoice(preview: InvoicePreview, fromOcr: boolean): InvoicePreview {
  checkInvoiceAmounts(preview, fromOcr);
  for (const line of preview.lines) {
    const packed = invoicePackaging(line.name, line.unit, line.quantity);
    line.normalizedName = packed.normalizedName;
    line.packaging = packed.packaging;
    line.stock = packed.stock;
  }
  preview.issues = validateInvoice(preview);
  const documentPenalty = preview.issues.some(issue => issue.line === undefined && issue.severity === 'critical') ? 0.9 : 1;
  preview.lines.forEach((line, index) => {
    const own = preview.issues.filter(issue => issue.line === index);
    const read = line.confidence ?? (fromOcr ? 0.8 : 1);
    const checked = own.some(issue => issue.severity === 'critical') ? Math.min(read, 0.3) : own.length ? read * 0.8 : read;
    line.confidence = Math.round(checked * documentPenalty * 100) / 100;
  });
  return preview;
}
