import type { Ingredient } from '@/services/api/warehouse';
import { ALL_UNITS, type UnitCode } from '@/services/api/warehouseUnits';
import { INVOICE_PACK_UNIT, invoicePackBase, purchaseNumber, purchasePriceFromTotal, type InvoicePackOffer, type InvoicePackaging, type InvoiceStock, type PurchaseFormLine } from './warehousePurchaseForm';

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
  details?: string;
  /** Pack printed on the invoice and the same amount in stock units. */
  packaging?: InvoicePackaging | null;
  stock?: InvoiceStock | null;
  confidence?: number;
  /** Catalogue match made by the server: synonyms, abbreviations and names confirmed in earlier supplies. */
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
  warnings: string[];
  issues?: InvoiceIssue[];
  method?: 'table' | 'pdf-text' | 'ocr';
}

type CatalogEntry = Pick<Ingredient, 'id' | 'name' | 'unitType' | 'isActive' | 'preparationMode'> &
  Partial<Pick<Ingredient, 'displayUnit' | 'purchaseUnits' | 'purchaseUnit' | 'purchaseFactor'>>;
type PackageEntry = { id: string; name: string; unit: UnitCode; quantity: number; isActive: boolean };

function words(value: string) {
  return value.toLowerCase().normalize('NFKC').replace(/ё/g, 'е').replace(/[^\p{L}\d]+/gu, ' ').trim();
}

/** A supplier is chosen automatically only when exactly one directory entry has the same name. */
export function invoiceSupplierMatch<T extends { name: string }>(name: string, suppliers: readonly T[]) {
  const normalized = words(name);
  if (!normalized) return undefined;
  const matches = suppliers.filter((supplier) => words(supplier.name) === normalized);
  return matches.length === 1 ? matches[0] : undefined;
}

function matchName(name: string, items: CatalogEntry[]) {
  const normalized = words(name);
  const exact = items.filter((item) => words(item.name) === normalized);
  if (exact.length === 1) return exact[0];
  if (exact.length || !normalized) return undefined;
  const matches = items.filter((item) => {
    const catalogName = words(item.name);
    return catalogName.length >= 4 && (' ' + normalized + ' ').includes(' ' + catalogName + ' ');
  });
  return matches.length === 1 ? matches[0] : undefined;
}

const recognizedUnits: Record<string, UnitCode> = {
  г: 'g', гp: 'g', гр: 'g', g: 'g', кг: 'kg', kg: 'kg', kr: 'kg', кr: 'kg', kг: 'kg', л: 'l', литр: 'l', l: 'l',
  мл: 'ml', ml: 'ml', шт: 'pcs', штук: 'pcs', pcs: 'pcs', pc: 'pcs',
};

/** The invoice unit, when it is of the product's unit type; empty asks the user to choose. */
export function invoiceUnit(unit: string, item?: CatalogEntry): string {
  const code = recognizedUnits[words(unit)];
  const type = ALL_UNITS.find((entry) => entry.code === code)?.type;
  return item && code && type === item.unitType ? code : '';
}

const unitDef = (unit: UnitCode) => ALL_UNITS.find((entry) => entry.code === unit);
const factorOf = (unit: UnitCode) => unitDef(unit)?.factor ?? 0;
const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
const sizeText = (value: number) => String(Number(value.toFixed(3))).replace('.', ',');
const shortUnit = (unit: UnitCode) => unitDef(unit)?.label ?? unit;

/** «Мешок 30 кг»: the pack named the way the invoice names it. */
export function invoicePackName(packaging: InvoicePackaging) {
  const type = packaging.type.trim() || 'Упаковка';
  return `${type[0].toUpperCase()}${type.slice(1)} ${sizeText(packaging.size)} ${shortUnit(packaging.unit)}`;
}

export interface InvoiceUnitChoice { unit: string; quantity: number | null; packOffer?: InvoicePackOffer }
/**
 * Unit and quantity of a form row for the pack read from the invoice. The stock amount never changes:
 * 10 packs of 20 g are 10 × the existing «20 г» pack, or 10 × the pack of the invoice while there is no such pack.
 */
export function invoiceUnitChoice(line: Pick<InvoiceLine, 'unit' | 'quantity' | 'packaging' | 'stock'>, item: CatalogEntry | undefined,
  packages: readonly PackageEntry[] = []): InvoiceUnitChoice {
  const { packaging, stock, quantity } = line;
  if (!item) return { unit: '', quantity };
  if (!packaging || !stock || quantity == null || unitDef(stock.unit)?.type !== item.unitType) return { unit: invoiceUnit(line.unit, item), quantity };
  const packBase = packaging.size * factorOf(packaging.unit);
  // The unit column is a weight, a volume or pieces: nothing to convert.
  if (!packaging.type && near(packaging.size, 1)) return { unit: packaging.unit, quantity };
  const known = packages.filter((pack) => pack.isActive && unitDef(pack.unit)?.type === item.unitType && near(pack.quantity * factorOf(pack.unit), packBase));
  const type = words(packaging.type).slice(0, 4);
  const pack = known.find((entry) => type && words(entry.name).includes(type)) ?? known[0];
  if (pack) return { unit: `package:${pack.id}`, quantity };
  const own = item.purchaseUnits?.length ? item.purchaseUnits
    : item.purchaseUnit && item.purchaseFactor ? [{ name: item.purchaseUnit, factor: item.purchaseFactor }] : [];
  const ownIndex = item.displayUnit ? own.findIndex((entry) => near(entry.factor * factorOf(item.displayUnit!), packBase)) : -1;
  if (ownIndex >= 0) return { unit: `custom:${ownIndex}`, quantity };
  // No such pack in the directory: the row is counted in the pack of the invoice, as the paper says.
  // Nothing is added to the directory until the user asks for it.
  return { unit: INVOICE_PACK_UNIT, quantity, packOffer: { name: invoicePackName(packaging), unit: packaging.unit, quantity: packaging.size, count: quantity } };
}

/** Recognized lines become rows to check; a product, unit and tax are filled only when unambiguous. */
export function invoiceRows(lines: InvoiceLine[], catalog: CatalogEntry[], taxes: { id: string; rate: number | string }[] = [],
  newKey: () => string, packages: readonly PackageEntry[] = [], issues: readonly InvoiceIssue[] = []): PurchaseFormLine[] {
  const items = catalog.filter((item) => item.isActive && item.preparationMode !== 'virtual');
  const byId = new Map(items.map((item) => [item.id, item]));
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
    const matches = sourceTax?.rate == null || sourceTax.needsReview ? [] : taxes.filter((tax) => Number(tax.rate) === sourceTax.rate);
    const taxId = matches.length === 1 ? matches[0].id : null;
    const taxReview = !!sourceTax && (sourceTax.needsReview || (!taxId && sourceTax.rate !== 0));
    const review = issues.filter((issue) => issue.line === index && issue.severity === 'critical').map((issue) => issue.message);
    const notes = issues.filter((issue) => issue.line === index && issue.severity !== 'critical').map((issue) => issue.message);
    return { key: newKey(), ingredientId: item?.id ?? '', quantity, unit: choice.unit,
      price: net !== undefined ? computedPrice : printedPrice, gross: net,
      sourceName: line.name, normalizedName: line.normalizedName ?? line.name, sourceUnit: line.unit,
      sourcePrice: disagreement ? line.price : null, sourceTax, taxId, taxReview,
      sourceQuantity: line.quantity, packaging: line.packaging ?? null, stock: line.stock ?? null, packOffer: choice.packOffer,
      confidence: line.confidence, matchSource: line.match?.source ?? null,
      candidates: (line.match?.candidates ?? []).filter((entry) => byId.has(entry.ingredientId)).map((entry) => entry.ingredientId),
      ...(review.length ? { review } : {}), ...(notes.length ? { notes } : {}) };
  });
}

/** «10 × 20 г = 200 г»: how the pack of the invoice was converted to stock units. */
export function invoicePackHint(row: Pick<PurchaseFormLine, 'sourceQuantity' | 'packaging' | 'stock'> & Partial<Pick<PurchaseFormLine, 'unit' | 'quantity' | 'packOffer'>>) {
  if (row.unit === INVOICE_PACK_UNIT && row.packOffer) {
    // The row is counted in packs: the note follows the quantity the user sees.
    const count = purchaseNumber(row.quantity ?? '');
    if (!(count > 0)) return '';
    const base = count * invoicePackBase(row.packOffer);
    const type = unitDef(row.packOffer.unit)?.type;
    const large = type !== 'count' && base >= 1000;
    const total = large ? `${sizeText(base / 1000)} ${type === 'mass' ? 'кг' : 'л'}` : `${sizeText(base)} ${type === 'mass' ? 'г' : type === 'count' ? 'шт' : 'мл'}`;
    return `${sizeText(count)} × ${sizeText(row.packOffer.quantity)} ${shortUnit(row.packOffer.unit)} = ${total}`;
  }
  const { packaging, stock, sourceQuantity } = row;
  if (!packaging || !stock || sourceQuantity == null || (!packaging.type && near(packaging.size, 1))) return '';
  const large = stock.unit !== 'pcs' && stock.quantity >= 1000;
  const total = large ? `${sizeText(stock.quantity / 1000)} ${stock.unit === 'g' ? 'кг' : 'л'}` : `${sizeText(stock.quantity)} ${shortUnit(stock.unit)}`;
  return `${sizeText(sourceQuantity)} × ${sizeText(packaging.size)} ${shortUnit(packaging.unit)} = ${total}`;
}

/** Critical findings about the whole document (missing rows, wrong total) that the form itself cannot disprove. */
export function invoiceOpenIssues(invoice: { issues?: InvoiceIssue[]; total: number | null } | undefined, formTotal: number, entireInvoice: boolean) {
  const documentIssues = (invoice?.issues ?? []).filter((issue) => issue.severity === 'critical' && issue.line === undefined);
  // The form adds up to the total printed on the invoice: nothing was lost or doubled.
  const agrees = entireInvoice && invoice?.total != null && Math.abs(formTotal - invoice.total) < 0.009;
  return agrees ? [] : documentIssues;
}
