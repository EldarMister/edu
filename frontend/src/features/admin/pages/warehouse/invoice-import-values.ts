import type { Ingredient } from './api';
import { convertPurchasePrice, purchasePriceFromTotal, roundPurchaseQuantity } from './purchase-form-values';
import { ALL_UNITS, unitLabel, unitTypeOf, type UnitCode } from './units';

export interface InvoicePackaging { type: string; size: number; unit: UnitCode }
export interface InvoiceStock { unit: 'g' | 'ml' | 'pcs'; quantity: number }
export interface InvoiceLineMatch {
  ingredientId: string | null;
  confidence: number;
  source: 'confirmed' | 'exact' | 'name' | null;
  candidates: { ingredientId: string; name: string; score: number }[];
}
export interface InvoiceLine {
  name: string;
  normalizedName?: string;
  unit: string;
  quantity: number | null;
  price: number | null;
  total: number | null;
  discount?: number | null;
  rowNumber?: number;
  packaging?: InvoicePackaging | null;
  stock?: InvoiceStock | null;
  confidence?: number;
  match?: InvoiceLineMatch;
  tax?: { rate: number | null; amount: number | null; totalWithTax: number | null; needsReview: boolean };
}
export interface InvoiceIssue { code: string; severity: 'critical' | 'warning'; line?: number; message: string }
export interface InvoicePreview {
  lines: InvoiceLine[];
  supplier: string;
  supplierId?: string | null;
  invoiceDate: string;
  number?: string;
  currency?: string;
  total: number | null;
  lineCount?: number | null;
  discount?: number | null;
  warnings: string[];
  issues?: InvoiceIssue[];
  method?: 'table' | 'pdf-text' | 'ocr';
  attempts?: number;
}
/** Фасовка из накладной, которой ещё нет в справочнике: создаётся только по нажатию пользователя. */
export interface InvoicePackOffer { name: string; unit: UnitCode; quantity: number; count: number }

export async function invoiceFileIds(files: readonly File[]) {
  return Promise.all(files.map(async (file) => {
    if (!crypto.subtle) return JSON.stringify([file.name, file.size, file.lastModified]);
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }));
}

type CatalogEntry = Pick<Ingredient, 'id' | 'name' | 'unitType' | 'isActive' | 'preparationMode'> &
  Partial<Pick<Ingredient, 'displayUnit' | 'purchaseUnits' | 'purchaseUnit' | 'purchaseFactor'>>;
type PackageEntry = { id: string; name: string; unit: UnitCode; quantity: number; isActive: boolean };

function words(value: string) {
  return value.toLowerCase().normalize('NFKC').replace(/ё/g, 'е').replace(/[^\p{L}\d]+/gu, ' ').trim();
}
export function invoiceSupplierMatch<T extends { name: string }>(name: string, suppliers: readonly T[]) {
  const normalized = words(name);
  if (!normalized) return undefined;
  const matches = suppliers.filter(supplier => words(supplier.name) === normalized);
  return matches.length === 1 ? matches[0] : undefined;
}

function matchName(name: string, items: CatalogEntry[]) {
  const normalized = words(name);
  const exact = items.filter(item => words(item.name) === normalized);
  if (exact.length === 1) return exact[0];
  if (exact.length || !normalized) return undefined;
  const matches = items.filter(item => {
    const catalogName = words(item.name);
    return catalogName.length >= 4 && (' ' + normalized + ' ').includes(' ' + catalogName + ' ');
  });
  return matches.length === 1 ? matches[0] : undefined;
}
const recognizedUnits: Record<string, UnitCode> = {
  г: 'g', гp: 'g', гр: 'g', g: 'g', кг: 'kg', kg: 'kg', kr: 'kg', кr: 'kg', kг: 'kg', л: 'l', литр: 'l', l: 'l',
  мл: 'ml', ml: 'ml', шт: 'pcs', штук: 'pcs', pcs: 'pcs', pc: 'pcs',
};
export function invoiceUnit(unit: string, item?: CatalogEntry) {
  const code = recognizedUnits[words(unit)];
  return item && code && unitTypeOf(code) === item.unitType ? code : '';
}

const factorOf = (unit: UnitCode) => ALL_UNITS.find(entry => entry.code === unit)?.factor ?? 0;
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
const sizeText = (value: number) => String(Number(value.toFixed(3))).replace('.', ',');

/** «Мешок 30 кг» — название фасовки так, как она названа в накладной. */
export function invoicePackName(packaging: InvoicePackaging) {
  const type = packaging.type.trim() || 'Упаковка';
  return `${type[0].toUpperCase()}${type.slice(1)} ${sizeText(packaging.size)} ${unitLabel(packaging.unit)}`;
}

/** Row unit «the pack printed on the invoice»: counted in packs while the pack is not in the directory. */
export const INVOICE_PACK_UNIT = 'invoice-pack';
/** Base units (g, ml, pcs) in one pack of the invoice. */
export const invoicePackBase = (offer: Pick<InvoicePackOffer, 'unit' | 'quantity'>) => offer.quantity * factorOf(offer.unit);

export interface InvoiceUnitChoice { unit: string; quantity: number | null; packOffer?: InvoicePackOffer }
/**
 * Единица и количество строки формы по распознанной фасовке. Количество на складе не меняется:
 * 10 упаковок по 20 г — это 10 × существующая фасовка «20 г» либо 200 г, если такой фасовки ещё нет.
 */
export function invoiceUnitChoice(line: Pick<InvoiceLine, 'unit' | 'quantity' | 'packaging' | 'stock'>, item: CatalogEntry | undefined,
  packages: readonly PackageEntry[] = []): InvoiceUnitChoice {
  const { packaging, stock, quantity } = line;
  if (!item) return { unit: '', quantity };
  if (!packaging || !stock || quantity == null || unitTypeOf(stock.unit) !== item.unitType) return { unit: invoiceUnit(line.unit, item), quantity };
  const packBase = packaging.size * factorOf(packaging.unit);
  // The unit column is a weight, a volume or pieces: nothing to convert.
  if (!packaging.type && near(packaging.size, 1)) return { unit: packaging.unit, quantity };
  const known = packages.filter(pack => pack.isActive && unitTypeOf(pack.unit) === item.unitType && near(pack.quantity * factorOf(pack.unit), packBase));
  const type = words(packaging.type).slice(0, 4);
  const pack = known.find(entry => type && words(entry.name).includes(type)) ?? known[0];
  if (pack) return { unit: `package:${pack.id}`, quantity };
  const own = item.purchaseUnits?.length ? item.purchaseUnits
    : item.purchaseUnit && item.purchaseFactor ? [{ name: item.purchaseUnit, factor: item.purchaseFactor }] : [];
  const ownIndex = item.displayUnit ? own.findIndex(entry => near(entry.factor * factorOf(item.displayUnit!), packBase)) : -1;
  if (ownIndex >= 0) return { unit: `pack:${ownIndex}`, quantity };
  // No such pack in the directory: the row is counted in the pack of the invoice, as the paper says.
  // Nothing is added to the directory until the user asks for it.
  return { unit: INVOICE_PACK_UNIT, quantity, packOffer: { name: invoicePackName(packaging), unit: packaging.unit, quantity: packaging.size, count: quantity } };
}

export function invoiceRows(lines: InvoiceLine[], catalog: CatalogEntry[], taxes: { id: string; rate: number | string }[] = [],
  packages: readonly PackageEntry[] = [], issues: readonly InvoiceIssue[] = []) {
  const items = catalog.filter(item => item.isActive && item.preparationMode !== 'virtual');
  const byId = new Map(items.map(item => [item.id, item]));
  return lines.map((line, index) => {
    // The server matches by synonyms and confirmed names; an older server sends no match at all.
    const item = line.match ? byId.get(line.match.ingredientId ?? '') : matchName(line.name, items);
    const choice = invoiceUnitChoice(line, item, packages);
    const quantity = choice.quantity == null ? '' : String(choice.quantity);
    const net = line.total == null ? undefined : String(line.total);
    const computedPrice = net === undefined ? '' : purchasePriceFromTotal(quantity, net);
    // Without a line sum the printed price is for the invoice unit: recalculate it for the chosen one, the amount stays.
    const printedPrice = line.price == null ? '' : line.quantity != null && choice.quantity != null && choice.quantity > 0 && choice.quantity !== line.quantity
      ? String(Number((line.price * line.quantity / choice.quantity).toFixed(8))) : String(line.price);
    const disagreement = line.price !== null && line.total !== null && line.quantity !== null &&
      Math.abs(line.price * line.quantity - line.total - (line.discount ?? 0)) > 0.011;
    const sourceTax = line.tax;
    const matches = sourceTax?.rate == null || sourceTax.needsReview ? [] : taxes.filter(t => Number(t.rate) === sourceTax.rate);
    const taxId = matches.length === 1 ? matches[0].id : null;
    const taxReview = !!sourceTax && (sourceTax.needsReview || (!taxId && sourceTax.rate !== 0));
    const review = issues.filter(issue => issue.line === index && issue.severity === 'critical').map(issue => issue.message);
    const notes = issues.filter(issue => issue.line === index && issue.severity !== 'critical').map(issue => issue.message);
    return { key: crypto.randomUUID(), ingredientId: item?.id ?? '', quantity, unit: choice.unit,
      price: net !== undefined ? computedPrice : printedPrice, total: net,
      sourceName: line.name, normalizedName: line.normalizedName ?? line.name, sourceUnit: line.unit, sourcePrice: disagreement ? line.price : null, sourceTax, taxId, taxReview,
      sourceQuantity: line.quantity, packaging: line.packaging ?? null, stock: line.stock ?? null, packOffer: choice.packOffer,
      confidence: line.confidence, matchSource: line.match?.source ?? null,
      candidates: (line.match?.candidates ?? []).filter(entry => byId.has(entry.ingredientId)).map(entry => entry.ingredientId),
      ...(review.length ? { review } : {}), ...(notes.length ? { notes } : {}) };
  });
}

/** «10 × 20 г = 200 г» — как фасовка из накладной пересчитана в складские единицы. */
export function invoicePackHint(row: { sourceQuantity?: number | null; packaging?: InvoicePackaging | null; stock?: InvoiceStock | null;
  unit?: string; quantity?: string; packOffer?: InvoicePackOffer }) {
  if (row.unit === INVOICE_PACK_UNIT && row.packOffer) {
    // The row is counted in packs: the note follows the quantity the user sees.
    const count = Number(row.quantity);
    if (!row.quantity?.trim() || !(count > 0)) return '';
    const base = count * invoicePackBase(row.packOffer);
    const type = unitTypeOf(row.packOffer.unit);
    const large = type !== 'count' && base >= 1000;
    const total = large ? `${sizeText(base / 1000)} ${type === 'mass' ? 'кг' : 'л'}` : `${sizeText(base)} ${type === 'mass' ? 'г' : type === 'count' ? 'шт' : 'мл'}`;
    return `${sizeText(count)} × ${sizeText(row.packOffer.quantity)} ${unitLabel(row.packOffer.unit)} = ${total}`;
  }
  const { packaging, stock, sourceQuantity } = row;
  if (!packaging || !stock || sourceQuantity == null || (!packaging.type && near(packaging.size, 1))) return '';
  const large = stock.unit !== 'pcs' && stock.quantity >= 1000;
  const total = large ? `${sizeText(stock.quantity / 1000)} ${stock.unit === 'g' ? 'кг' : 'л'}` : `${sizeText(stock.quantity)} ${unitLabel(stock.unit)}`;
  return `${sizeText(sourceQuantity)} × ${sizeText(packaging.size)} ${unitLabel(packaging.unit)} = ${total}`;
}

type PackRow = { unit: string; quantity: string; price: string; packOffer?: InvoicePackOffer; invoicePack?: boolean };
/**
 * A draft row as it is stored: a row counted in the pack of the invoice is written in plain units,
 * so every client that reads drafts understands it; `invoicePack` lets this editor show the pack again.
 */
export function invoicePackWireRow<T extends PackRow>(row: T): T {
  if (row.unit !== INVOICE_PACK_UNIT || !row.packOffer) return row;
  const count = Number(row.quantity);
  return { ...row, unit: row.packOffer.unit, invoicePack: true,
    quantity: row.quantity.trim() && Number.isFinite(count) ? String(roundPurchaseQuantity(count * row.packOffer.quantity)) : row.quantity,
    price: convertPurchasePrice(row.price, row.packOffer.quantity, 1) };
}
/** The reverse of {@link invoicePackWireRow}; a quantity that is no longer a whole number of thousandths of a pack stays in plain units. */
export function invoicePackEditorRow<T extends PackRow>(row: T): T {
  const offer = row.packOffer;
  if (!row.invoicePack || !offer || row.unit !== offer.unit || !(offer.quantity > 0)) return row;
  const count = Number(row.quantity) / offer.quantity;
  if (row.quantity.trim() && !(Number.isFinite(count) && near(count, roundPurchaseQuantity(count)))) return row;
  return { ...row, unit: INVOICE_PACK_UNIT, quantity: row.quantity.trim() ? String(roundPurchaseQuantity(count)) : row.quantity,
    price: convertPurchasePrice(row.price, 1, offer.quantity) };
}

/** Critical findings about the whole document (missing rows, wrong total) that the form itself cannot disprove. */
export function invoiceOpenIssues(preview: Pick<InvoicePreview, 'issues' | 'total'> | undefined, formTotal: number, entireInvoice: boolean) {
  const documentIssues = (preview?.issues ?? []).filter(issue => issue.severity === 'critical' && issue.line === undefined);
  // The form adds up to the total printed on the invoice: nothing was lost or doubled.
  const agrees = entireInvoice && preview?.total != null && Math.abs(formTotal - preview.total) < 0.009;
  return agrees ? [] : documentIssues;
}
