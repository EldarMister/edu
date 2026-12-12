import type { InvoiceLine, InvoiceLineMatch } from './invoice-lines';
import { measureOf, packTypeOf } from './invoice-packaging';

export interface MatchCatalogItem { id: string; name: string; unitType: 'mass' | 'volume' | 'count' }
/** Соответствие, которое пользователь уже подтвердил проведённой поставкой. supplierKey '' — для любого поставщика. */
export interface ConfirmedAlias { nameKey: string; supplierKey: string; ingredientId: string; hits: number }

// Сокращения из накладных. Заменяются до разбора на слова, пока точки и дроби ещё на месте.
const abbreviations: [RegExp, string][] = [
  [/(?<![\p{L}\d])в\s*\/\s*с(?![\p{L}\d])/giu, ' высший сорт '], [/(?<![\p{L}\d])раст\./giu, ' растительное '],
  [/(?<![\p{L}\d])подсолн\./giu, ' подсолнечное '], [/(?<![\p{L}\d])раф\./giu, ' рафинированное '],
  [/(?<![\p{L}\d])пшен\./giu, ' пшеничная '], [/(?<![\p{L}\d])слив\./giu, ' сливочное '],
  [/(?<![\p{L}\d])кур\./giu, ' куриное '], [/(?<![\p{L}\d])гов\./giu, ' говядина '],
  [/(?<![\p{L}\d])св\./giu, ' свежий '], [/(?<![\p{L}\d])зам\./giu, ' замороженный '],
  [/(?<![\p{L}\d])охл\./giu, ' охлажденный '], [/(?<![\p{L}\d])сух\./giu, ' сухие '],
  [/(?<![\p{L}\d])йод\./giu, ' йодированная '], [/(?<![\p{L}\d])пищ\./giu, ' пищевая '],
  // Кыргызские названия, которые встречаются в накладных местных поставщиков.
  [/(?<![\p{L}])күн\s*карама\s+майы?(?![\p{L}])/giu, ' масло подсолнечное '], [/(?<![\p{L}])өсүмдүк\s+майы?(?![\p{L}])/giu, ' масло растительное '],
  [/(?<![\p{L}])сары\s+май(?![\p{L}])/giu, ' масло сливочное '], [/(?<![\p{L}])уй\s+эти(?![\p{L}])/giu, ' говядина '],
  [/(?<![\p{L}])кой\s+эти(?![\p{L}])/giu, ' баранина '], [/(?<![\p{L}])тоок\s+эти(?![\p{L}])/giu, ' курица '],
  [/(?<![\p{L}])кум\s*шекер(?![\p{L}])/giu, ' сахар '],
];
const kyrgyz: Record<string, string> = {
  ун: 'мука', туз: 'соль', шекер: 'сахар', сүт: 'молоко', жумуртка: 'яйцо', күрүч: 'рис', пияз: 'лук', сабиз: 'морковь',
  ачыткы: 'дрожжи', нан: 'хлеб', суу: 'вода', кызылча: 'свекла', бадыраң: 'огурец', сарымсак: 'чеснок', алма: 'яблоко',
  каймак: 'сметана', калемпир: 'перец', быштак: 'сыр', эт: 'мясо',
};
// Слова, которые описывают один и тот же товар. Только безопасные пары: «оливковое» сюда не входит.
const synonymGroups = [['подсолнечное', 'растительное'], ['картошка', 'картофель'], ['томат', 'помидор'], ['свекла', 'буряк']];
const noise = new Set(['и', 'в', 'на', 'для', 'из', 'с', 'по', 'от', 'гост', 'ту', 'фас', 'фасованный', 'фасованная', 'вес', 'весовой', 'весовая',
  'пищевая', 'пищевой', 'пищевое', 'натуральный', 'натуральная', 'натуральное', 'товар', 'продукт', 'шт', 'ед']);

const endings = ['иями', 'ями', 'ами', 'ией', 'ого', 'его', 'ому', 'ему', 'ыми', 'ими', 'ая', 'яя', 'ое', 'ее', 'ые', 'ие', 'ый', 'ий', 'ой',
  'ую', 'юю', 'ом', 'ем', 'ам', 'ям', 'ах', 'ях', 'ов', 'ев', 'ей', 'а', 'я', 'о', 'е', 'ы', 'и', 'у', 'ю', 'ь', 'й'];
function stem(word: string) {
  for (const ending of endings) if (word.length - ending.length >= 3 && word.endsWith(ending)) return word.slice(0, -ending.length);
  return word;
}
const synonyms = new Map<string, string>();
for (const group of synonymGroups) for (const word of group) synonyms.set(stem(word), stem(group[0]));

/** Значимые слова названия: без фасовки, единиц и служебных слов, в начальной форме. */
export function invoiceNameTokens(name: string): string[] {
  let text = name.toLowerCase().normalize('NFKC').replace(/ё/g, 'е');
  for (const [pattern, full] of abbreviations) text = text.replace(pattern, full);
  text = text
    // Сорт и жирность различают товары, поэтому остаются отдельными словами.
    .replace(/(?:высш[а-я]*|экстра)\s+сорт[а-я]*/gu, ' сортвысш ').replace(/перв[а-я]+\s+сорт[а-я]*/gu, ' сорт1 ')
    .replace(/втор[а-я]+\s+сорт[а-я]*/gu, ' сорт2 ').replace(/(\d)\s*-?\s*(?:го|й|ый|ой)?\s*сорт[а-я]*/gu, ' сорт$1 ')
    .replace(/(\d+)(?:[.,](\d+))?\s*%/gu, (_, whole: string, part?: string) => ` п${whole}${part ? 'д' + part : ''} `);
  const tokens: string[] = [];
  for (const raw of text.split(/[^\p{L}\d]+/u)) {
    if (!raw || /^\d+$/u.test(raw) || noise.has(raw) || measureOf(raw) || packTypeOf(raw)) continue;
    if (raw.length < 2 && !/\d/u.test(raw)) continue;
    const glued = /^\d+(\p{L}+)$/u.exec(raw); // «50кг»
    if (glued && measureOf(glued[1])) continue;
    const word = kyrgyz[raw] ?? raw;
    const stemmed = /^(?:сорт|п\d)/u.test(word) ? word : stem(word);
    const token = synonyms.get(stemmed) ?? stemmed;
    if (!tokens.includes(token)) tokens.push(token);
  }
  return tokens;
}
/** Ключ, под которым запоминается подтверждённое соответствие названия из накладной. */
export const invoiceNameKey = (name: string) => invoiceNameTokens(name).join(' ').slice(0, 240);

function typoDistance(a: string, b: string, limit: number) {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previous = row;
  }
  return previous[b.length];
}
/** 1 — то же слово, 0.85 — опечатка в длинном слове, 0 — разные слова. Короткие слова сравниваются строго. */
function sameWord(a: string, b: string) {
  if (a === b) return 1;
  if (/\d/u.test(a) || /\d/u.test(b) || Math.min(a.length, b.length) < 5) return 0;
  return typoDistance(a, b, 1) <= 1 ? 0.85 : 0;
}

function score(catalog: string[], invoice: string[]) {
  if (!catalog.length || !invoice.length) return 0;
  let covered = 0;
  let exact = true;
  for (const word of catalog) {
    const best = Math.max(...invoice.map(other => sameWord(word, other)));
    if (!best) return 0; // Every word of the catalogue name must be on the invoice: «Масло сливочное» is not «Масло растительное».
    if (best < 1) exact = false;
    covered += 1;
  }
  if (exact && covered === invoice.length) return 1;
  // A likely typo is offered to the user but never chosen for them: «Лимонная кислота» is not «Лимон».
  return exact ? Math.round((0.75 + 0.25 * covered / invoice.length) * 100) / 100 : 0.6;
}

const automatic = 0.7;
const margin = 0.05;

/**
 * Сопоставляет строку накладной с номенклатурой. Автоматически выбирает товар только при одном
 * уверенном кандидате; при нескольких равных отдаёт варианты, при отсутствии — оставляет выбор человеку.
 */
export function matchInvoiceLine(line: Pick<InvoiceLine, 'name' | 'normalizedName' | 'stock'>, catalog: MatchCatalogItem[],
  aliases: ConfirmedAlias[] = [], supplierKey = ''): InvoiceLineMatch {
  const tokens = invoiceNameTokens(line.normalizedName || line.name);
  const key = tokens.join(' ');
  const byId = new Map(catalog.map(item => [item.id, item]));
  const remembered = aliases.filter(alias => alias.nameKey === key && byId.has(alias.ingredientId));
  const own = remembered.filter(alias => supplierKey && alias.supplierKey === supplierKey);
  const pool = own.length ? own : remembered;
  const confirmedIds = [...new Set(pool.map(alias => alias.ingredientId))];
  if (key && confirmedIds.length === 1) {
    return { ingredientId: confirmedIds[0], confidence: 1, source: 'confirmed',
      candidates: [{ ingredientId: confirmedIds[0], name: byId.get(confirmedIds[0])!.name, score: 1 }] };
  }
  const stockType = line.stock ? ({ g: 'mass', ml: 'volume', pcs: 'count' } as const)[line.stock.unit] : undefined;
  const candidates = catalog.map(item => ({ item, score: score(invoiceNameTokens(item.name), tokens) }))
    .filter(entry => entry.score > 0)
    // Equal names: prefer the product kept in the same kind of unit as the invoice line.
    .sort((a, b) => b.score - a.score || Number(b.item.unitType === stockType) - Number(a.item.unitType === stockType) || a.item.name.localeCompare(b.item.name, 'ru'))
    .slice(0, 5);
  // Different suppliers confirmed different products for this name: offer them instead of guessing.
  for (const id of confirmedIds) if (!candidates.some(entry => entry.item.id === id)) candidates.unshift({ item: byId.get(id)!, score: 0.9 });
  const listed = candidates.map(entry => ({ ingredientId: entry.item.id, name: entry.item.name, score: entry.score }));
  const [best, second] = candidates;
  const unique = best && confirmedIds.length < 2 && best.score >= automatic
    && (!second || best.score - second.score >= margin || (best.score === second.score && best.item.unitType === stockType && second.item.unitType !== stockType));
  return unique ? { ingredientId: best.item.id, confidence: best.score, source: best.score === 1 ? 'exact' : 'name', candidates: listed }
    : { ingredientId: null, confidence: 0, source: null, candidates: listed };
}
