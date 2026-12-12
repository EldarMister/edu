import type { UnitCode } from './units';

/** Фасовка из накладной: «бутылка 1 л», «мешок 30 кг». */
export interface InvoicePackaging {
  /** Вид упаковки; пустая строка, когда товар отпущен прямо в кг, л или штуках. */
  type: string;
  /** Вес, объём или число штук в одной фасовке. */
  size: number;
  unit: UnitCode;
}
/** Количество строки в базовых единицах складского учёта. */
export interface InvoiceStock {
  unit: 'g' | 'ml' | 'pcs';
  quantity: number;
}

const measures: [RegExp, UnitCode][] = [
  [/^(?:кг|kg|килограмм[а-я]*|кило)$/iu, 'kg'], [/^(?:г|гр|g|gr|грамм[а-я]*)$/iu, 'g'],
  [/^(?:л|l|литр[а-я]*)$/iu, 'l'], [/^(?:мл|ml|миллилитр[а-я]*)$/iu, 'ml'],
  [/^(?:шт|штук[аи]?|pcs|pc|ед|даана)$/iu, 'pcs'],
];
const base: Record<UnitCode, { unit: InvoiceStock['unit']; factor: number }> = {
  g: { unit: 'g', factor: 1 }, kg: { unit: 'g', factor: 1000 }, ml: { unit: 'ml', factor: 1 }, l: { unit: 'ml', factor: 1000 }, pcs: { unit: 'pcs', factor: 1 },
};
const packTypes: [RegExp, string][] = [
  [/^(?:бут(?:ылк[аиуе]|ылок)?|пэт)$/iu, 'бутылка'], [/^(?:уп(?:ак(?:овк[аиуе]|овок)?)?)$/iu, 'упаковка'],
  [/^(?:пач(?:к[аиуе]|ек)?)$/iu, 'пачка'], [/^(?:меш(?:ок|к[аи]|ков)?)$/iu, 'мешок'],
  [/^(?:кор(?:обк[аиуе]|обок)?)$/iu, 'коробка'], [/^(?:ящ(?:ик[аи]?|иков)?)$/iu, 'ящик'],
  [/^(?:бан(?:к[аиуе]|ок)?|ж\/б|ст\/б)$/iu, 'банка'], [/^(?:пак(?:ет[аы]?|етов)?)$/iu, 'пакет'],
  [/^(?:канистр[аыуе]?)$/iu, 'канистра'], [/^(?:в[её]д(?:р[оа]|ер))$/iu, 'ведро'], [/^(?:рулон[аы]?|рул)$/iu, 'рулон'],
  [/^(?:блок[аи]?)$/iu, 'блок'], [/^(?:лот(?:ок|к[аи]))$/iu, 'лоток'], [/^(?:флакон[аы]?|фл)$/iu, 'флакон'],
  [/^(?:туб[аыуе]?|тюбик[аи]?)$/iu, 'туба'], [/^(?:брикет[аы]?)$/iu, 'брикет'], [/^(?:бочк[аи]|бочонок)$/iu, 'бочка'],
];
const clean = (word: string) => word.replace(/[.,;:()]+$/u, '').replace(/^[(]+/u, '');
export const measureOf = (word: string) => measures.find(([pattern]) => pattern.test(clean(word)))?.[1];
export const packTypeOf = (word: string) => packTypes.find(([pattern]) => pattern.test(clean(word)))?.[1];

const measureWords = '(кг|kg|килограмм[а-я]*|г|гр|g|грамм[а-я]*|л|l|литр[а-я]*|мл|ml|шт|штук[аи]?|pcs)';
const size = new RegExp(`(?:(\\d{1,4})\\s*[x×х*]\\s*)?(\\d+(?:[.,]\\d+)?)\\s*${measureWords}(?![\\p{L}\\d])\\.?`, 'giu');

type Size = { index: number; end: number; size: number; unit: UnitCode; pack: string };
function sizes(text: string): Size[] {
  const found: Size[] = [];
  for (const match of text.matchAll(size)) {
    const unit = measureOf(match[3]);
    const value = Number(match[2].replace(',', '.')) * (match[1] ? Number(match[1]) : 1);
    if (!unit || !(value > 0) || !Number.isFinite(value)) continue;
    // «1-го сорта», «3,2%» and digits glued to letters are not a pack size.
    if (/[\p{L}\d.,-]$/u.test(text.slice(0, match.index))) continue;
    const before = text.slice(0, match.index).trim().split(/\s+/u);
    const after = text.slice(match.index + match[0].length).replace(/^[\s,;:(]+/u, '').split(/\s+/u)[0] ?? '';
    found.push({ index: match.index, end: match.index + match[0].length, size: value, unit,
      pack: packTypeOf((/^по$/iu.test(before.at(-1) ?? '') ? before.at(-2) : before.at(-1)) ?? '') ?? packTypeOf(after) ?? '' });
  }
  return found;
}

export interface InvoicePackagingResult {
  normalizedName: string;
  packaging: InvoicePackaging | null;
  stock: InvoiceStock | null;
  /** Единица напечатана, но перевести её в складской учёт нельзя (например, «уп.» без веса). */
  unclear: boolean;
}

/**
 * Отделяет фасовку от названия и считает количество в базовых единицах.
 * Количество в накладной — число фасовок, если в графе единицы стоит «шт», «уп», «мешок»;
 * если там кг, г, л или мл — это сразу вес или объём, и размер из названия его не меняет.
 */
export function invoicePackaging(name: string, unitText: string, quantity: number | null): InvoicePackagingResult {
  const unitWords = unitText.trim().split(/\s+/u).filter(Boolean);
  const unitMeasure = unitWords.length === 1 ? measureOf(unitWords[0]) : undefined;
  const unitPack = unitWords.map(packTypeOf).find(Boolean) ?? '';
  const inUnit = sizes(unitText).at(-1);
  const inName = sizes(name);
  const withPack = inName.filter(entry => entry.pack);
  const weighed = inName.filter(entry => entry.unit !== 'pcs');
  // A size named next to a pack word wins; otherwise the last weight or volume in the name.
  const named = withPack.at(-1) ?? weighed.at(-1) ?? (unitPack ? inName.at(-1) : undefined);

  let packaging: InvoicePackaging | null = null;
  let stripped = name;
  if (unitMeasure && unitMeasure !== 'pcs') packaging = { type: '', size: 1, unit: unitMeasure };
  else if (inUnit) packaging = { type: unitPack || inUnit.pack, size: inUnit.size, unit: inUnit.unit };
  else if (named) packaging = { type: named.pack || unitPack, size: named.size, unit: named.unit };
  else if (unitMeasure === 'pcs') {
    // «упаковка 20» with the unit lost: the pack has a size, but it cannot be told what it is.
    const dangling = /(?:^|[\s,(])([\p{L}/]+\.?)\s+(?:по\s+)?\d+(?:[.,]\d+)?[\s,.;)]*$/u.exec(name);
    if (!dangling || !packTypeOf(dangling[1])) packaging = { type: '', size: 1, unit: 'pcs' };
  }
  if (named) {
    // Remove «, мешок 30 кг» together with the pack word that stands beside the size.
    let from = named.index;
    let to = named.end;
    const head = name.slice(0, from);
    const lead = /(?:^|[\s,(])((?:в\s+)?(?:по\s+)?[\p{L}/]+\.?\s*(?:по\s+)?)$/u.exec(head);
    if (lead && packTypeOf(lead[1].trim().replace(/^в\s+/iu, '').replace(/\s*по$/iu, '').replace(/^по\s+/iu, ''))) from = head.length - lead[1].length;
    const trail = /^[\s,;]*([\p{L}/]+\.?)/u.exec(name.slice(to));
    if (trail && packTypeOf(trail[1])) to += trail[0].length;
    stripped = name.slice(0, from) + ' ' + name.slice(to);
  }
  const normalizedName = stripped.replace(/\(\s*\)/gu, ' ').replace(/\s+/gu, ' ').replace(/\s+([,.;:])/gu, '$1')
    .replace(/^[\s,.;:–—-]+|[\s,.;:–—(-]+$/gu, '').trim() || name.trim();
  const stock = packaging && quantity !== null && Number.isFinite(quantity)
    ? { unit: base[packaging.unit].unit, quantity: Math.round(quantity * packaging.size * base[packaging.unit].factor * 1000) / 1000 } : null;
  return { normalizedName, packaging, stock, unclear: !packaging && !!unitText.trim() };
}
